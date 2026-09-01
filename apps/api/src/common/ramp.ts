/**
 * Rampa do limite diario por idade do chip.
 *
 * Um numero recem-pareado que acorda mandando o teto do dia e a assinatura mais
 * obvia de automacao que existe. A cota comeca baixa e sobe ao longo de
 * `rampDays`, sempre com um piso: abaixo dele o chip conversa de menos para
 * aquecer de verdade.
 */

/** Tudo que depende da idade parte daqui. */
export interface ChipAge {
  firstConnectedAt: Date | null;
}

export interface RampConfig extends ChipAge {
  maxMessagesPerDay: number;
  rampDays: number;
}

export interface MediaAgeConfig extends ChipAge {
  mediaMinAgeDays: number;
}

/** Piso da rampa; nunca ultrapassa o teto configurado. */
export const RAMP_FLOOR = 5;

const DAY_MS = 86_400_000;

/** Dias completos desde a primeira conexao. Chip que nunca conectou e dia 0. */
export function chipAgeDays(session: ChipAge, at: Date = new Date()): number {
  if (!session.firstConnectedAt) return 0;
  return Math.max(0, Math.floor((at.getTime() - session.firstConnectedAt.getTime()) / DAY_MS));
}

/**
 * Cota do dia. Cresce linearmente com a idade: no dia 0 vale uma fatia de
 * `rampDays`, no ultimo dia da rampa vale o teto inteiro. `rampDays = 0`
 * desliga a rampa; sem `firstConnectedAt` nao ha idade para medir.
 */
export function effectiveDailyLimit(session: RampConfig, at: Date = new Date()): number {
  const max = session.maxMessagesPerDay;
  if (session.rampDays <= 0 || !session.firstConnectedAt) return max;

  const days = chipAgeDays(session, at);
  if (days >= session.rampDays) return max;

  const share = Math.round((max * (days + 1)) / session.rampDays);
  return Math.min(max, Math.max(Math.min(RAMP_FLOOR, max), share));
}

/**
 * Se o chip ja tem idade para anexar foto ou video. Um numero recem-pareado
 * mandando midia e um padrao que o WhatsApp pune rapido — a probabilidade
 * sozinha nao protege, porque nao sabe a idade do chip.
 */
export function canSendMedia(session: MediaAgeConfig, at: Date = new Date()): boolean {
  if (session.mediaMinAgeDays <= 0) return true;
  if (!session.firstConnectedAt) return false;
  return chipAgeDays(session, at) >= session.mediaMinAgeDays;
}
