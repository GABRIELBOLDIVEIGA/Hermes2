import { useCallback, useEffect, useRef, useState } from 'react';
import { api, Conversation, GraphData, pickConfig, Session, SessionConfig } from './api';
import Galeria from './Galeria';
import { Graph } from './Graph';

// cada estado ganha um tom da paleta: verde so para o que esta de pe, ameixa
// para a pausa deliberada, vermelho reservado a falha de verdade
const STATUS_TONE: Record<string, { text: string; border: string; dot: string }> = {
  WORKING: { text: 'text-forest', border: 'border-forest/40', dot: 'bg-forest' },
  SCAN_QR_CODE: { text: 'text-champagne-100', border: 'border-champagne/50', dot: 'bg-champagne' },
  STARTING: { text: 'text-smoke', border: 'border-platinum', dot: 'bg-smoke' },
  STOPPED: { text: 'text-amethyst', border: 'border-amethyst/40', dot: 'bg-amethyst' },
  FAILED: { text: 'text-signal', border: 'border-signal/40', dot: 'bg-signal' },
};

function durationLabel(minutes: number): string {
  if (minutes < 60) return `${Math.ceil(minutes)} min`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h`;
  return `${Math.round((minutes / 1440) * 10) / 10} d`;
}

const UNITS = { min: 1, h: 60, d: 1440 } as const;
type Unit = keyof typeof UNITS;

/** A maior unidade que representa os dois valores sem fracao. */
function pickUnit(...minutes: number[]): Unit {
  const divisible = (f: number) => minutes.every((m) => m % f === 0);
  if (divisible(UNITS.d)) return 'd';
  if (divisible(UNITS.h)) return 'h';
  return 'min';
}

function warmupLabel(session: Session): string {
  if (!session.warmupUntil) return '—';
  const remaining = new Date(session.warmupUntil).getTime() - Date.now();
  if (remaining <= 0) return 'pronta';
  return durationLabel(remaining / 60000);
}

function rampLabel(session: Session): string {
  if (session.rampDays <= 0) return `${session.maxMessagesPerDay}/dia (rampa off)`;
  if (!session.firstConnectedAt) return 'aguarda 1a conexao';
  const done = session.chipAgeDays >= session.rampDays;
  return (
    `dia ${session.chipAgeDays} · ${session.effectiveDailyLimit}/dia` +
    (done ? ' (teto)' : ` de ${session.maxMessagesPerDay}`)
  );
}

function mediaLabel(session: Session): string {
  if (session.mediaChancePercent <= 0) return 'desligada';
  if (session.canSendMedia) return `${session.mediaChancePercent}%`;
  const falta = session.mediaMinAgeDays - session.chipAgeDays;
  return session.firstConnectedAt ? `travada (${falta}d)` : 'travada';
}

/** Campo numerico curto: acompanha o digito, nao a largura do formulario. */
const NUM_FIELD =
  'w-16 bg-pearl border border-platinum/80 rounded-sharp px-2 py-1 text-sm font-mono ' +
  'text-onyx tabular-nums focus:border-onyx focus:outline-none transition-colors duration-150';

const FIELD_LABEL = 'inline-flex items-center gap-1.5 text-2xs uppercase tracking-micro text-smoke font-medium';

/** Quando sai e quem envia o proximo turno; o texto aparece ao passar o mouse. */
function NextMessage({ next }: { next?: Conversation['messages'][number] }) {
  if (!next) return <span className="text-smoke">—</span>;
  const at = new Date(next.scheduledFor);
  const mins = (at.getTime() - Date.now()) / 60000;
  return (
    <span className="whitespace-nowrap" title={next.text}>
      <span className="text-onyx tabular-nums">{at.toLocaleString('pt-BR')}</span>
      <span className="text-smoke">
        {' '}
        · {mins > 0 ? `em ${durationLabel(mins)}` : 'saindo'} · {next.fromSession?.name ?? '?'}
      </span>
    </span>
  );
}

function Metric({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <span className="inline-flex items-baseline gap-1.5" title={title}>
      <span className="label-eyebrow">{label}</span>
      <span className="text-sm text-onyx tabular-nums">{value}</span>
    </span>
  );
}

/** Explicacao de cada campo, mostrada pelo "?" do modal de padroes. */
const HELP = {
  janela:
    'Horario local (fuso da sessao) em que ela pode enviar. Turno que cai fora e adiado para a proxima abertura. Ex.: 7 a 21 = das 07:00 as 20:59.',
  resposta:
    'Atraso sorteado entre o minimo e o maximo antes de cada mensagem da conversa. Faixa mais larga parece mais humana.',
  warmup:
    'Espera depois que o chip conecta, antes de entrar em conversas. O tempo e sorteado nessa faixa; nesse periodo a sessao nao envia nem recebe mensagens do sistema.',
  maxDia: 'Teto de mensagens enviadas por dia. Com a rampa ligada, so e atingido no fim da rampa.',
  midia: 'Chance de anexar uma foto ou video da galeria ao fim de uma fala. 0 desliga o envio de midia.',
  midiaIdade:
    'Idade minima do chip, em dias desde a primeira conexao, para enviar midia. Chip novo mandando video e bloqueado com mais facilidade. 0 libera desde o primeiro dia.',
  rampa:
    'Dias ate o limite diario chegar ao max/dia. Comeca baixo (no minimo 5 por dia) e sobe a cada dia. 0 desliga a rampa e libera o maximo desde o dia 1.',
  ativa: 'Se a sessao entra no pareamento automatico. Desmarcada, ela continua conectada mas nao conversa.',
};

/** "?" com a explicacao num balao ao passar o mouse ou focar com o teclado. */
function Help({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex normal-case tracking-normal">
      <span
        tabIndex={0}
        role="img"
        aria-label={text}
        className="inline-flex size-4 items-center justify-center rounded-full border border-platinum-100 text-[10px] leading-none text-smoke cursor-help group-hover:border-onyx group-hover:text-onyx"
      >
        ?
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-0 z-10 mb-2 hidden w-64 rounded-sharp bg-onyx px-3 py-2 text-xs font-normal leading-snug text-pearl shadow-lift group-hover:block group-focus-within:block"
      >
        {text}
      </span>
    </span>
  );
}

/** Campos de configuracao de sessao: usados no cartao de cada sessao e no modal de padroes. */
function SessionFields<T extends SessionConfig>({
  draft,
  edit,
  help = false,
}: {
  draft: T;
  edit: (next: T) => void;
  /** mostra o "?" explicativo em cada campo */
  help?: boolean;
}) {
  const [unit, setUnit] = useState<Unit>(pickUnit(draft.warmupMinMinutes, draft.warmupMaxMinutes));

  // o backend guarda minutos; o painel edita inteiros na unidade escolhida
  const inUnit = (key: 'warmupMinMinutes' | 'warmupMaxMinutes') => ({
    type: 'number' as const,
    step: 1,
    min: 0,
    className: NUM_FIELD,
    value: Math.round((draft[key] as number) / UNITS[unit]),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      edit({ ...draft, [key]: Math.max(0, Math.round(Number(e.target.value))) * UNITS[unit] }),
  });

  // trocar a unidade ja arredonda o rascunho: o que aparece e o que sera salvo.
  // um valor positivo nunca vira zero na conversao — 10 min em "dias" e 1 dia,
  // nao "sem aquecimento"
  const toUnit = (minutes: number, next: Unit) => {
    if (minutes <= 0) return 0;
    return Math.max(1, Math.round(minutes / UNITS[next])) * UNITS[next];
  };

  const changeUnit = (next: Unit) => {
    setUnit(next);
    edit({
      ...draft,
      warmupMinMinutes: toUnit(draft.warmupMinMinutes, next),
      warmupMaxMinutes: toUnit(draft.warmupMaxMinutes, next),
    });
  };

  const num = (key: keyof SessionConfig) => ({
    type: 'number' as const,
    className: NUM_FIELD,
    value: draft[key] as number,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      edit({ ...draft, [key]: Number(e.target.value) }),
  });

  return (
    <div className="mt-5 pt-5 border-t hairline flex flex-wrap items-center gap-x-6 gap-y-4">
      <label className={FIELD_LABEL}>
        janela {help && <Help text={HELP.janela} />}
        <input {...num('windowStart')} />h – <input {...num('windowEnd')} />h
      </label>
      <label className={FIELD_LABEL}>
        resposta {help && <Help text={HELP.resposta} />}
        <input {...num('replyMinMinutes')} />–<input {...num('replyMaxMinutes')} /> min
      </label>
      <label className={FIELD_LABEL} title="espera apos conectar, antes da sessao entrar em conversas">
        warmup {help && <Help text={HELP.warmup} />}
        <input {...inUnit('warmupMinMinutes')} />–<input {...inUnit('warmupMaxMinutes')} />
        <select
          value={unit}
          onChange={(e) => changeUnit(e.target.value as Unit)}
          className="bg-pearl border border-platinum/80 rounded-sharp px-2 py-1 text-2xs uppercase tracking-micro text-onyx focus:border-onyx focus:outline-none"
        >
          <option value="min">min</option>
          <option value="h">horas</option>
          <option value="d">dias</option>
        </select>
      </label>
      <label className={FIELD_LABEL}>
        max/dia {help && <Help text={HELP.maxDia} />} <input {...num('maxMessagesPerDay')} />
      </label>
      <label className={FIELD_LABEL} title="chance de anexar uma midia da galeria ao fim de uma fala">
        midia {help && <Help text={HELP.midia} />} <input {...num('mediaChancePercent')} />%
      </label>
      <label
        className={FIELD_LABEL}
        title="idade minima do chip para anexar foto ou video; 0 libera desde o dia 1"
      >
        midia a partir de {help && <Help text={HELP.midiaIdade} />} <input {...num('mediaMinAgeDays')} /> dias
      </label>
      <label className={FIELD_LABEL} title="dias ate o limite diario chegar ao teto; 0 desliga a rampa">
        rampa {help && <Help text={HELP.rampa} />} <input {...num('rampDays')} /> dias
      </label>
      <label className={`${FIELD_LABEL} cursor-pointer`}>
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) => edit({ ...draft, enabled: e.target.checked })}
          className="accent-onyx size-3.5"
        />
        ativa {help && <Help text={HELP.ativa} />}
      </label>
    </div>
  );
}

/** Modal com os padroes que toda sessao nova copia ao ser criada. */
function DefaultsDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<SessionConfig | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // dialog nativo: showModal ja traz foco preso, Esc e backdrop
    if (!ref.current?.open) ref.current?.showModal();
    api.defaults().then(setDraft).catch((err) => alert(String(err)));
  }, []);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      await api.updateDefaults(pickConfig(draft));
      onClose();
    } catch (err) {
      alert(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="surface-card m-auto w-full max-w-3xl overflow-visible p-6 backdrop:bg-onyx/40"
      aria-labelledby="defaults-title"
    >
      <h2 id="defaults-title" className="display text-2xl text-onyx">
        Configuracoes de nova sessao
      </h2>
      <p className="mt-1 text-sm text-smoke">
        Toda sessao criada a partir de agora comeca com estes valores. As sessoes existentes nao mudam.
      </p>
      {draft ? <SessionFields draft={draft} edit={setDraft} help /> : <p className="mt-5 text-sm text-smoke">carregando…</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn-secondary" onClick={onClose}>
          cancelar
        </button>
        <button className="btn-primary" disabled={!draft || busy} onClick={save}>
          salvar padroes
        </button>
      </div>
    </dialog>
  );
}

function SessionRow({ session, onChange }: { session: Session; onChange: () => void }) {
  const [draft, setDraft] = useState(session);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // o painel recarrega a cada 10s: com edicao pendente o rascunho fica como esta,
  // senao o polling (ou uma troca de status) apagaria o que ainda nao foi salvo
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setDraft(session);
  }, [session, dirty]);
  const edit = (next: Session) => {
    setDirty(true);
    setDraft(next);
  };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      onChange();
    } catch (err) {
      alert(String(err));
    } finally {
      setBusy(false);
    }
  };


  const tone = STATUS_TONE[session.status] ?? STATUS_TONE.STARTING;

  return (
    <article className="surface-card p-6">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <h3 className="display text-xl text-onyx">{session.label || session.name}</h3>
        <span className={`chip ${tone.text} ${tone.border}`}>
          <span className={`size-1.5 rounded-full ${tone.dot}`} aria-hidden />
          {session.status}
        </span>
        <span className="text-sm font-mono text-smoke">{session.phone ?? 'sem numero'}</span>

        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2 ml-auto">
          <Metric label="aquecimento" value={warmupLabel(session)} />
          <Metric label="rampa" value={rampLabel(session)} title="limite diario efetivo pela idade do chip" />
          <Metric
            label="midia"
            value={mediaLabel(session)}
            title="midia so e enviada depois da idade minima do chip"
          />
        </div>
      </div>

      <SessionFields draft={draft} edit={edit} />

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button
          className="btn-primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api.updateSession(session.id, pickConfig(draft));
              setDirty(false);
            })
          }
        >
          salvar
        </button>
        {dirty && <span className="text-2xs uppercase tracking-micro text-champagne-100">alteracoes nao salvas</span>}
        <button className="btn-secondary" disabled={busy} onClick={() => run(() => api.startSession(session.id))}>
          iniciar
        </button>
        <button className="btn-secondary" disabled={busy} onClick={() => run(() => api.stopSession(session.id))}>
          parar
        </button>
        <button
          className="btn-secondary"
          disabled={busy}
          onClick={async () => {
            try {
              setQr((await api.qr(session.id)).image);
            } catch (err) {
              alert(String(err));
            }
          }}
        >
          QR code
        </button>
        <button
          className="btn-ghost ml-auto text-signal hover:text-signal"
          disabled={busy}
          onClick={() => confirm(`Remover a sessao ${session.name}?`) && run(() => api.removeSession(session.id))}
        >
          remover
        </button>
      </div>

      {qr && (
        <div className="mt-5 pt-5 border-t hairline flex items-center gap-5">
          <img src={qr} alt="QR code" width={220} height={220} className="border border-platinum/60 rounded-sharp" />
          <button className="btn-ghost" onClick={() => setQr(null)}>
            fechar
          </button>
        </div>
      )}
    </article>
  );
}

type Route = 'painel' | 'galeria';

function useRoute(): Route {
  // roteamento minimo por hash: nao vale puxar um router para duas telas
  const [route, setRoute] = useState<Route>(
    window.location.hash === '#/galeria' ? 'galeria' : 'painel',
  );
  useEffect(() => {
    const onHash = () => setRoute(window.location.hash === '#/galeria' ? 'galeria' : 'painel');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}

function Nav({ route }: { route: Route }) {
  const link = (active: boolean) =>
    `text-2xs uppercase tracking-micro font-medium transition-colors duration-200 ${
      active ? 'text-onyx' : 'text-smoke hover:text-onyx'
    }`;

  return (
    <nav className="flex items-center gap-5">
      <a href="#/" className={link(route === 'painel')}>
        painel
      </a>
      <a href="#/galeria" className={link(route === 'galeria')}>
        galeria
      </a>
    </nav>
  );
}

function Shell({ title, route, children }: { title: string; route: Route; children: React.ReactNode }) {
  return (
    <div className="min-h-full bg-pearl bg-grain">
      <main className={`mx-auto ${route === 'painel' ? 'max-w-[1800px]' : 'max-w-6xl'} px-8 pt-12 pb-24`}>
        <header className="flex flex-wrap items-baseline gap-x-6 gap-y-3 pb-6 border-b hairline">
          <h1 className="display text-4xl text-onyx">{title}</h1>
          <Nav route={route} />
        </header>
        {children}
      </main>
    </div>
  );
}

function Section({ title, className = 'mt-12', children }: { title: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={className}>
      <h2 className="label-eyebrow">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default function App() {
  const route = useRoute();
  return route === 'galeria' ? (
    <Shell title="Galeria" route={route}>
      <Galeria />
    </Shell>
  ) : (
    <Painel route={route} />
  );
}

function Painel({ route }: { route: Route }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [scriptCount, setScriptCount] = useState(0);
  const [graph, setGraph] = useState<GraphData>({ nodes: [], edges: [] });
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showDefaults, setShowDefaults] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, c, sc, g] = await Promise.all([api.sessions(), api.conversations(), api.scripts(), api.graph()]);
      setSessions(s);
      setConversations(c);
      setScriptCount(sc.length);
      setGraph(g);
      setError(null);
    } catch (err) {
      setError(String(err));
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, [load]);

  const create = async () => {
    if (!name.trim()) return;
    try {
      await api.createSession(name.trim());
      setName('');
      load();
    } catch (err) {
      alert(String(err));
    }
  };

  const conectadas = sessions.filter((s) => s.status === 'WORKING').length;
  const ativas = conversations.filter((c) => c.status === 'ACTIVE').length;

  return (
    <Shell title="Hermes2" route={route}>
      {showDefaults && <DefaultsDialog onClose={() => setShowDefaults(false)} />}
      {/* esquerda: controles, grafo e conversas; direita: sessoes. Empilha abaixo de lg */}
      <div className="lg:grid lg:grid-cols-2 lg:gap-x-10 lg:items-start">
        <div className="min-w-0">
          <div className="mt-5 flex flex-wrap items-baseline gap-x-8 gap-y-2">
            <Metric label="conectadas" value={`${conectadas}/${sessions.length}`} />
            <Metric label="conversas ativas" value={String(ativas)} />
            <Metric label="roteiros" value={String(scriptCount)} />
          </div>

          {error && (
            <div className="mt-6 border border-signal/40 bg-signal/5 text-signal rounded-sharp px-4 py-3 text-sm">
              {error}
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center gap-2">
            <input
              className="input-base max-w-xs"
              placeholder="nome da sessao (ex.: chip-01)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && create()}
            />
            <button className="btn-primary" onClick={create}>
              criar sessao
            </button>
            <button className="btn-secondary" onClick={() => api.sync().then(load)}>
              sincronizar com WAHA
            </button>
            <button className="btn-secondary" onClick={() => api.rotate().then(load)}>
              forcar rodada
            </button>
            <button className="btn-secondary" onClick={() => setShowDefaults(true)}>
              configuracoes
            </button>
          </div>

          <Section title="Quem conversa com quem">
            <Graph data={graph} />
          </Section>

          <Section title="Conversas">
            <div className="surface-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b hairline">
                    <th className="label-eyebrow text-left px-5 py-3">par</th>
                    <th className="label-eyebrow text-left px-5 py-3">roteiro</th>
                    <th className="label-eyebrow text-left px-5 py-3">progresso</th>
                    <th className="label-eyebrow text-left px-5 py-3">status</th>
                    <th className="label-eyebrow text-left px-5 py-3">ultima msg</th>
                    <th className="label-eyebrow text-left px-5 py-3">proxima msg</th>
                  </tr>
                </thead>
                <tbody>
                  {conversations.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-4 text-smoke">
                        Nenhuma conversa ainda.
                      </td>
                    </tr>
                  )}
                  {conversations.map((c) => (
                    <tr key={c.id} className="border-b hairline last:border-0">
                      <td className="px-5 py-3 text-onyx">
                        {c.sessionA.name} ↔ {c.sessionB.name}
                      </td>
                      <td className="px-5 py-3 text-smoke">{c.script.name}</td>
                      <td className="px-5 py-3 font-mono tabular-nums text-onyx">
                        {c.cursor}/{c.script._count.lines}
                      </td>
                      <td className="px-5 py-3">{c.status}</td>
                      <td className="px-5 py-3 text-smoke">
                        {c.lastMessageAt ? new Date(c.lastMessageAt).toLocaleString('pt-BR') : '—'}
                      </td>
                      <td className="px-5 py-3">
                        <NextMessage next={c.messages[0]} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        </div>

        <Section title="Sessoes" className="mt-12 lg:mt-5 min-w-0">
          {sessions.length === 0 && (
            <p className="text-sm text-smoke">Nenhuma sessao. Crie uma e leia o QR code.</p>
          )}
          <div className="flex flex-col gap-3">
            {sessions.map((s) => (
              <SessionRow key={s.id} session={s} onChange={load} />
            ))}
          </div>
        </Section>
      </div>
    </Shell>
  );
}
