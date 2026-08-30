import { DateTime } from 'luxon';

export interface WindowConfig {
  windowStart: number;
  windowEnd: number;
  timezone: string;
}

/**
 * A janela e [windowStart, windowEnd) na hora local da sessao.
 * Suporta janela que cruza a meia-noite (ex.: 22 -> 6).
 */
export function isInsideWindow(cfg: WindowConfig, at: Date = new Date()): boolean {
  const local = DateTime.fromJSDate(at, { zone: cfg.timezone });
  const minutes = local.hour * 60 + local.minute;
  const start = cfg.windowStart * 60;
  const end = cfg.windowEnd * 60;
  if (start === end) return true; // 24h
  if (start < end) return minutes >= start && minutes < end;
  return minutes >= start || minutes < end; // cruza meia-noite
}

/**
 * Retorna o primeiro instante >= `at` que cai dentro da janela.
 * Se `at` ja esta dentro, devolve o proprio `at`.
 */
export function nextInsideWindow(cfg: WindowConfig, at: Date = new Date()): Date {
  if (isInsideWindow(cfg, at)) return at;

  const local = DateTime.fromJSDate(at, { zone: cfg.timezone });
  let candidate = local.set({ hour: cfg.windowStart, minute: 0, second: 0, millisecond: 0 });
  if (candidate <= local) candidate = candidate.plus({ days: 1 });
  return candidate.toJSDate();
}

/**
 * Empurra `at` para dentro da janela e, quando precisou empurrar, espalha o
 * horario nos primeiros `jitterMinutes` para varias sessoes nao dispararem
 * todas exatamente as 07:00.
 */
export function clampToWindow(
  cfg: WindowConfig,
  at: Date,
  jitterMinutes = 0,
  jitter: (min: number, max: number) => number = () => 0,
): Date {
  const inside = nextInsideWindow(cfg, at);
  if (inside.getTime() === at.getTime()) return at;
  if (jitterMinutes <= 0) return inside;
  return new Date(inside.getTime() + jitter(0, jitterMinutes) * 60_000);
}
