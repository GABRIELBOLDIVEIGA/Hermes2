import { useMemo, useState } from 'react';
import { GraphData, GraphEdge, GraphNode } from './api';

const EDGE_STYLE: Record<string, { color: string; dash?: string; label: string }> = {
  ACTIVE: { color: '#2563eb', label: 'conversa em andamento' },
  PENDING: { color: '#94a3b8', dash: '6 5', label: 'aberta, sem mensagem ainda' },
  COMPLETED: { color: '#475569', dash: '2 6', label: 'roteiro concluido' },
};

const NODE_COLOR: Record<string, string> = {
  WORKING: '#22c55e',
  SCAN_QR_CODE: '#d97706',
  STARTING: '#0284c7',
  STOPPED: '#64748b',
  FAILED: '#dc2626',
};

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
    return <p className="muted">Nenhuma sessao cadastrada ainda.</p>;
  }

  return (
    <div>
      <div className="row legend">
        {Object.entries(EDGE_STYLE).map(([key, style]) => (
          <span key={key} className="legend-item">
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
            {key} <span className="muted">— {style.label}</span>
          </span>
        ))}
      </div>

      <div className="row legend">
        <span className="legend-item">
          <svg width="16" height="16" aria-hidden>
            <circle cx="8" cy="8" r="6" fill="#22c55e" />
          </svg>
          conectada
        </span>
        <span className="legend-item">
          <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden>
            <circle cx="15" cy="15" r="6" fill="#22c55e" />
            <circle cx="15" cy="15" r="10" fill="none" stroke="#d97706" strokeWidth="1.5" strokeDasharray="3 3" />
          </svg>
          em aquecimento
        </span>
        <span className="legend-item">
          <svg width="16" height="16" aria-hidden>
            <circle cx="8" cy="8" r="6" fill="none" stroke="#64748b" strokeWidth="2" />
            <line x1="4" y1="12" x2="12" y2="4" stroke="#dc2626" strokeWidth="2" />
          </svg>
          desativada
        </span>
      </div>

      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="graph" role="img" aria-label="Grafo de conversas entre sessoes">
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
                <text x={mx} y={my + 4} className="edge-label" textAnchor="middle">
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
              <text x={pos.x} y={pos.y - 18} textAnchor="middle" className="node-label">
                {node.label || node.name}
              </text>
              <circle
                cx={pos.x}
                cy={pos.y}
                r={10}
                fill={node.enabled ? (NODE_COLOR[node.status] ?? '#64748b') : 'transparent'}
                stroke={node.enabled ? 'none' : NODE_COLOR[node.status] ?? '#64748b'}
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
                  stroke="#dc2626"
                  strokeWidth="2"
                />
              )}
              {node.warmupRemaining !== null && (
                // anel tracejado enquanto a sessao ainda esta em aquecimento
                <circle cx={pos.x} cy={pos.y} r={15} fill="none" stroke="#d97706" strokeWidth="1.5" strokeDasharray="3 3" />
              )}
            </g>
          );
        })}
      </svg>

      <details open={showTable} onToggle={(e) => setShowTable((e.target as HTMLDetailsElement).open)}>
        <summary>ver como tabela</summary>
        <table>
          <thead>
            <tr>
              <th>aresta</th>
              <th>status</th>
              <th>turnos</th>
              <th>conversas</th>
              <th>ultima mensagem</th>
            </tr>
          </thead>
          <tbody>
            {data.edges.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  Nenhum par conversou ainda.
                </td>
              </tr>
            )}
            {data.edges.map((edge) => (
              <tr key={`${edge.a}-${edge.b}`}>
                <td>
                  {byId.get(edge.a)?.name} ↔ {byId.get(edge.b)?.name}
                </td>
                <td style={{ color: EDGE_STYLE[edge.status].color }}>{edge.status}</td>
                <td>{edge.turns}</td>
                <td>{edge.conversations}</td>
                <td className="muted">
                  {edge.lastMessageAt ? new Date(edge.lastMessageAt).toLocaleString('pt-BR') : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
