import { useMemo, useState } from 'react';
import { GraphData, GraphEdge, GraphNode } from './api';

// os tokens do tema valem dentro do SVG: uma paleta so para a interface inteira
const EDGE_STYLE: Record<string, { color: string; dash?: string; label: string }> = {
  ACTIVE: { color: 'var(--color-onyx)', label: 'conversa em andamento' },
  PENDING: { color: 'var(--color-smoke)', dash: '6 5', label: 'aberta, sem mensagem ainda' },
  COMPLETED: { color: 'var(--color-platinum-100)', dash: '2 6', label: 'roteiro concluido' },
};

const NODE_COLOR: Record<string, string> = {
  WORKING: 'var(--color-forest)',
  SCAN_QR_CODE: 'var(--color-champagne)',
  STARTING: 'var(--color-smoke)',
  STOPPED: 'var(--color-amethyst)',
  FAILED: 'var(--color-signal)',
};

const WARMUP_RING = 'var(--color-champagne)';
const DISABLED_MARK = 'var(--color-signal)';

const WIDTH = 720;
const HEIGHT = 460;

/** Disposicao em circulo: previsivel, estavel entre atualizacoes e sem simulacao. */
function layout(nodes: GraphNode[]) {
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;
  const radius = Math.min(WIDTH, HEIGHT) / 2 - 70;

  const positions = new Map<string, { x: number; y: number }>();
  if (nodes.length === 1) {
    positions.set(nodes[0].id, { x: cx, y: cy });
    return positions;
  }
  nodes.forEach((node, i) => {
    // comeca no topo e gira no sentido horario
    const angle = (i / nodes.length) * Math.PI * 2 - Math.PI / 2;
    positions.set(node.id, { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) });
  });
  return positions;
}

function nodeTitle(node: GraphNode): string {
  const parts = [node.name, node.status];
  if (node.warmupRemaining !== null) parts.push(`aquecendo (${node.warmupRemaining} min)`);
  if (!node.enabled) parts.push('desativada');
  parts.push(`${node.degree} conversa(s) aberta(s)`);
  return parts.join(' · ');
}

export function Graph({ data }: { data: GraphData }) {
  const [hover, setHover] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);

  const nodes = data.nodes;
  const positions = useMemo(() => layout(nodes), [nodes.map((n) => n.id).join(',')]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // arestas concluidas poluem o grafo; ficam so na tabela
  const visibleEdges = data.edges.filter((e) => e.status !== 'COMPLETED');

  const isDimmed = (edge: GraphEdge) => hover !== null && edge.a !== hover && edge.b !== hover;
  const connected = (id: string) =>
    hover === null || hover === id || visibleEdges.some((e) => (e.a === hover && e.b === id) || (e.b === hover && e.a === id));

  if (!nodes.length) {
    return <p className="text-sm text-smoke">Nenhuma sessao cadastrada ainda.</p>;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {Object.entries(EDGE_STYLE).map(([key, style]) => (
          <span key={key} className="inline-flex items-center gap-2 text-2xs uppercase tracking-micro text-onyx font-medium">
            <svg width="26" height="10" aria-hidden>
              <line
                x1="1"
                y1="5"
                x2="25"
                y2="5"
                stroke={style.color}
                strokeWidth="2.5"
                strokeDasharray={style.dash}
              />
            </svg>
            {key} <span className="text-smoke normal-case tracking-normal">— {style.label}</span>
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <span className="inline-flex items-center gap-2 text-2xs uppercase tracking-micro text-onyx font-medium">
          <svg width="16" height="16" aria-hidden>
            <circle cx="8" cy="8" r="6" fill={NODE_COLOR.WORKING} />
          </svg>
          conectada
        </span>
        <span className="inline-flex items-center gap-2 text-2xs uppercase tracking-micro text-onyx font-medium">
          <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden>
            <circle cx="15" cy="15" r="6" fill={NODE_COLOR.WORKING} />
            <circle cx="15" cy="15" r="10" fill="none" stroke={WARMUP_RING} strokeWidth="1.5" strokeDasharray="3 3" />
          </svg>
          em aquecimento
        </span>
        <span className="inline-flex items-center gap-2 text-2xs uppercase tracking-micro text-onyx font-medium">
          <svg width="16" height="16" aria-hidden>
            <circle cx="8" cy="8" r="6" fill="none" stroke="var(--color-smoke)" strokeWidth="2" />
            <line x1="4" y1="12" x2="12" y2="4" stroke={DISABLED_MARK} strokeWidth="2" />
          </svg>
          desativada
        </span>
      </div>

      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block w-full max-w-2xl mx-auto h-auto my-4" role="img" aria-label="Grafo de conversas entre sessoes">
        {visibleEdges.map((edge) => {
          const from = positions.get(edge.a);
          const to = positions.get(edge.b);
          if (!from || !to) return null;
          const style = EDGE_STYLE[edge.status];
          // desloca o rotulo perpendicularmente a aresta para nao ficar sobre a linha
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const len = Math.hypot(dx, dy) || 1;
          const mx = (from.x + to.x) / 2 - (dy / len) * 10;
          const my = (from.y + to.y) / 2 + (dx / len) * 10;

          return (
            <g key={`${edge.a}-${edge.b}`} opacity={isDimmed(edge) ? 0.15 : 1}>
              <line
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={style.color}
                strokeWidth={edge.status === 'ACTIVE' ? 2.5 : 1.8}
                strokeDasharray={style.dash}
              >
                <title>
                  {byId.get(edge.a)?.name} ↔ {byId.get(edge.b)?.name} · {edge.turns} turnos
                </title>
              </line>
              {edge.turns > 0 && (
                <text x={mx} y={my + 4} className="fill-smoke text-[11px] font-mono" textAnchor="middle">
                  {edge.turns}
                </text>
              )}
            </g>
          );
        })}

        {nodes.map((node) => {
          const pos = positions.get(node.id)!;
          const dim = !connected(node.id);
          return (
            <g
              key={node.id}
              opacity={dim ? 0.25 : 1}
              onMouseEnter={() => setHover(node.id)}
              onMouseLeave={() => setHover(null)}
              style={{ cursor: 'pointer' }}
            >
              <text x={pos.x} y={pos.y - 18} textAnchor="middle" className="fill-onyx text-[13px] font-medium">
                {node.label || node.name}
              </text>
              <circle
                cx={pos.x}
                cy={pos.y}
                r={10}
                fill={node.enabled ? (NODE_COLOR[node.status] ?? NODE_COLOR.STARTING) : 'transparent'}
                stroke={node.enabled ? 'none' : (NODE_COLOR[node.status] ?? NODE_COLOR.STARTING)}
                strokeWidth={2.5}
              >
                <title>{nodeTitle(node)}</title>
              </circle>
              {/* sessao desativada: circulo vazado com um traço cruzando */}
              {!node.enabled && (
                <line
                  x1={pos.x - 7}
                  y1={pos.y + 7}
                  x2={pos.x + 7}
                  y2={pos.y - 7}
                  stroke={DISABLED_MARK}
                  strokeWidth="2"
                />
              )}
              {node.warmupRemaining !== null && (
                // anel tracejado enquanto a sessao ainda esta em aquecimento
                <circle cx={pos.x} cy={pos.y} r={15} fill="none" stroke={WARMUP_RING} strokeWidth="1.5" strokeDasharray="3 3" />
              )}
            </g>
          );
        })}
      </svg>

      <details open={showTable} onToggle={(e) => setShowTable((e.target as HTMLDetailsElement).open)}>
        <summary className="label-eyebrow cursor-pointer select-none hover:text-onyx transition-colors">
          ver como tabela
        </summary>
        <div className="mt-4 surface-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b hairline">
              <th className="label-eyebrow text-left px-5 py-3">aresta</th>
              <th className="label-eyebrow text-left px-5 py-3">status</th>
              <th className="label-eyebrow text-left px-5 py-3">turnos</th>
              <th className="label-eyebrow text-left px-5 py-3">conversas</th>
              <th className="label-eyebrow text-left px-5 py-3">ultima mensagem</th>
            </tr>
          </thead>
          <tbody>
            {data.edges.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-4 text-smoke">
                  Nenhum par conversou ainda.
                </td>
              </tr>
            )}
            {data.edges.map((edge) => (
              <tr key={`${edge.a}-${edge.b}`} className="border-b hairline last:border-0">
                <td className="px-5 py-3 text-onyx">
                  {byId.get(edge.a)?.name} ↔ {byId.get(edge.b)?.name}
                </td>
                <td className="px-5 py-3" style={{ color: EDGE_STYLE[edge.status].color }}>
                  {edge.status}
                </td>
                <td className="px-5 py-3 font-mono tabular-nums">{edge.turns}</td>
                <td className="px-5 py-3 font-mono tabular-nums">{edge.conversations}</td>
                <td className="px-5 py-3 text-smoke">
                  {edge.lastMessageAt ? new Date(edge.lastMessageAt).toLocaleString('pt-BR') : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </details>
    </div>
  );
}
