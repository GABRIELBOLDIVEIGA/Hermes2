const BASE = '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${res.status}: ${body}`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export interface Session {
  id: string;
  name: string;
  label?: string;
  phone?: string;
  chatId?: string;
  status: 'STOPPED' | 'STARTING' | 'SCAN_QR_CODE' | 'WORKING' | 'FAILED';
  enabled: boolean;
  windowStart: number;
  windowEnd: number;
  timezone: string;
  replyMinMinutes: number;
  replyMaxMinutes: number;
  warmupMinMinutes: number;
  warmupMaxMinutes: number;
  warmupUntil?: string;
  updatedAt: string;
  maxMessagesPerDay: number;
  mediaChancePercent: number;
  rampDays: number;
  mediaMinAgeDays: number;
  firstConnectedAt?: string;
  // derivados pela API a partir da idade do chip
  chipAgeDays: number;
  effectiveDailyLimit: number;
  canSendMedia: boolean;
}

/** O que o formulario de sessao edita; tambem e o formato dos padroes de sessao nova. */
export const CONFIG_KEYS = [
  'enabled',
  'windowStart',
  'windowEnd',
  'replyMinMinutes',
  'replyMaxMinutes',
  'warmupMinMinutes',
  'warmupMaxMinutes',
  'maxMessagesPerDay',
  'mediaChancePercent',
  'mediaMinAgeDays',
  'rampDays',
] as const;
export type SessionConfig = Pick<Session, (typeof CONFIG_KEYS)[number]>;

export const pickConfig = (d: SessionConfig): SessionConfig =>
  Object.fromEntries(CONFIG_KEYS.map((k) => [k, d[k]])) as unknown as SessionConfig;

export interface Conversation {
  id: string;
  status: string;
  cursor: number;
  lastMessageAt?: string;
  sessionA: { id: string; name: string };
  sessionB: { id: string; name: string };
  script: { id: string; name: string; _count: { lines: number } };
  // proxima mensagem agendada; vazio quando nao ha turno na fila
  messages: { scheduledFor: string; text: string; fromSession: { name: string } | null }[];
}

export interface GraphNode {
  id: string;
  name: string;
  label?: string;
  status: string;
  enabled: boolean;
  warmupRemaining: number | null;
  degree: number;
}

export interface GraphEdge {
  a: string;
  b: string;
  status: 'ACTIVE' | 'PENDING' | 'COMPLETED';
  turns: number;
  conversations: number;
  lastMessageAt: string | null;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface MediaItem {
  name: string;
  url: string;
  type: 'image' | 'video';
  size: number;
  uploadedAt: string;
}

export const api = {
  sessions: () => request<Session[]>('/sessions'),
  createSession: (name: string, label?: string) =>
    request<Session>('/sessions', { method: 'POST', body: JSON.stringify({ name, label }) }),
  updateSession: (id: string, patch: Partial<Session>) =>
    request<Session>(`/sessions/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  startSession: (id: string) => request<Session>(`/sessions/${id}/start`, { method: 'POST' }),
  stopSession: (id: string) => request<Session>(`/sessions/${id}/stop`, { method: 'POST' }),
  removeSession: (id: string) => request<void>(`/sessions/${id}`, { method: 'DELETE' }),
  qr: (id: string) => request<{ image: string }>(`/sessions/${id}/qr`),
  defaults: () => request<SessionConfig>('/sessions/defaults'),
  updateDefaults: (cfg: SessionConfig) =>
    request<SessionConfig>('/sessions/defaults', { method: 'PUT', body: JSON.stringify(cfg) }),
  sync: () => request<Session[]>('/sessions/sync', { method: 'POST' }),

  conversations: () => request<Conversation[]>('/conversations'),
  messages: (id: string) => request<any[]>(`/conversations/${id}/messages`),
  graph: () => request<GraphData>('/conversations/graph'),
  rotate: () => request<{ created: number }>('/conversations/rotate', { method: 'POST' }),

  scripts: () => request<any[]>('/scripts'),

  media: () => request<MediaItem[]>('/media'),
  // multipart: sem Content-Type manual, o browser define o boundary
  uploadMedia: async (file: File) => {
    const body = new FormData();
    body.append('file', file);
    const res = await fetch(`${BASE}/media`, { method: 'POST', body });
    if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
    return (await res.json()) as MediaItem;
  },
  removeMedia: (name: string) => request<{ ok: true }>(`/media/${name}`, { method: 'DELETE' }),
};
