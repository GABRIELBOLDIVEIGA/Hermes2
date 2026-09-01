import { useCallback, useEffect, useState } from 'react';
import { api, Conversation, GraphData, Session } from './api';
import Galeria from './Galeria';
import { Graph } from './Graph';

const STATUS_COLORS: Record<string, string> = {
  WORKING: '#16a34a',
  SCAN_QR_CODE: '#d97706',
  STARTING: '#0284c7',
  STOPPED: '#64748b',
  FAILED: '#dc2626',
};

function warmupLabel(session: Session): string {
  if (!session.warmupUntil) return '—';
  const remaining = new Date(session.warmupUntil).getTime() - Date.now();
  if (remaining <= 0) return 'pronta';
  return `${Math.ceil(remaining / 60000)} min`;
}

function SessionRow({ session, onChange }: { session: Session; onChange: () => void }) {
  const [draft, setDraft] = useState(session);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setDraft(session), [session]);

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

  const num = (key: keyof Session) => ({
    type: 'number' as const,
    value: draft[key] as number,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setDraft({ ...draft, [key]: Number(e.target.value) }),
    style: { width: 60 },
  });

  return (
    <div className="card">
      <div className="row">
        <strong>{session.label || session.name}</strong>
        <span className="badge" style={{ background: STATUS_COLORS[session.status] }}>
          {session.status}
        </span>
        <span className="muted">{session.phone ?? 'sem numero'}</span>
        <span className="muted">aquecimento: {warmupLabel(session)}</span>
      </div>

      <div className="row">
        <label>
          janela{' '}
          <input {...num('windowStart')} />h –<input {...num('windowEnd')} />h
        </label>
        <label>
          resposta <input {...num('replyMinMinutes')} />–<input {...num('replyMaxMinutes')} /> min
        </label>
        <label>
          warmup <input {...num('warmupMinMinutes')} />–<input {...num('warmupMaxMinutes')} /> min
        </label>
        <label>
          max/dia <input {...num('maxMessagesPerDay')} />
        </label>
        <label>
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
          />{' '}
          ativa
        </label>
      </div>

      <div className="row">
        <button
          disabled={busy}
          onClick={() =>
            run(() =>
              api.updateSession(session.id, {
                enabled: draft.enabled,
                windowStart: draft.windowStart,
                windowEnd: draft.windowEnd,
                replyMinMinutes: draft.replyMinMinutes,
                replyMaxMinutes: draft.replyMaxMinutes,
                warmupMinMinutes: draft.warmupMinMinutes,
                warmupMaxMinutes: draft.warmupMaxMinutes,
                maxMessagesPerDay: draft.maxMessagesPerDay,
              }),
            )
          }
        >
          salvar
        </button>
        <button disabled={busy} onClick={() => run(() => api.startSession(session.id))}>
          iniciar
        </button>
        <button disabled={busy} onClick={() => run(() => api.stopSession(session.id))}>
          parar
        </button>
        <button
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
          disabled={busy}
          className="danger"
          onClick={() => confirm(`Remover a sessao ${session.name}?`) && run(() => api.removeSession(session.id))}
        >
          remover
        </button>
      </div>

      {qr && (
        <div className="row">
          <img src={qr} alt="QR code" width={220} height={220} />
          <button onClick={() => setQr(null)}>fechar</button>
        </div>
      )}
    </div>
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
  return (
    <nav className="row">
      <a href="#/" className={route === 'painel' ? 'active' : undefined}>
        painel
      </a>
      <a href="#/galeria" className={route === 'galeria' ? 'active' : undefined}>
        galeria
      </a>
    </nav>
  );
}

export default function App() {
  const route = useRoute();
  return route === 'galeria' ? (
    <main>
      <header>
        <h1>Galeria</h1>
        <Nav route={route} />
      </header>
      <Galeria />
    </main>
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

  return (
    <main>
      <header>
        <h1>Hermes2</h1>
        <Nav route={route} />
        <span className="muted">
          {sessions.filter((s) => s.status === 'WORKING').length}/{sessions.length} conectadas ·{' '}
          {conversations.filter((c) => c.status === 'ACTIVE').length} conversas ativas · {scriptCount} roteiros
        </span>
      </header>

      {error && <div className="error">{error}</div>}

      <section>
        <div className="row">
          <input
            placeholder="nome da sessao (ex.: chip-01)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
          />
          <button onClick={create}>criar sessao</button>
          <button onClick={() => api.sync().then(load)}>sincronizar com WAHA</button>
          <button onClick={() => api.rotate().then(load)}>forcar rodada</button>
        </div>
      </section>

      <section>
        <h2>Quem conversa com quem</h2>
        <Graph data={graph} />
      </section>

      <section>
        <h2>Sessoes</h2>
        {sessions.length === 0 && <p className="muted">Nenhuma sessao. Crie uma acima e leia o QR code.</p>}
        {sessions.map((s) => (
          <SessionRow key={s.id} session={s} onChange={load} />
        ))}
      </section>

      <section>
        <h2>Conversas</h2>
        <table>
          <thead>
            <tr>
              <th>par</th>
              <th>roteiro</th>
              <th>progresso</th>
              <th>status</th>
              <th>ultima msg</th>
            </tr>
          </thead>
          <tbody>
            {conversations.map((c) => (
              <tr key={c.id}>
                <td>
                  {c.sessionA.name} ↔ {c.sessionB.name}
                </td>
                <td className="muted">{c.script.name}</td>
                <td>
                  {c.cursor}/{c.script._count.lines}
                </td>
                <td>{c.status}</td>
                <td className="muted">{c.lastMessageAt ? new Date(c.lastMessageAt).toLocaleString('pt-BR') : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
