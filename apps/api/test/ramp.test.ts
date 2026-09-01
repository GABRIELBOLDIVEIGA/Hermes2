import { canSendMedia, chipAgeDays, effectiveDailyLimit, RAMP_FLOOR } from '../src/common/ramp';

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
const chip = (
  days: number | null,
  over: Partial<{ maxMessagesPerDay: number; rampDays: number; mediaMinAgeDays: number }> = {},
) => ({
  maxMessagesPerDay: 60,
  rampDays: 21,
  mediaMinAgeDays: 3,
  firstConnectedAt: days === null ? null : daysAgo(days),
  ...over,
});

let fails = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const ok = String(actual) === String(expected);
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${actual}${ok ? '' : ` (esperado ${expected})`}`);
};

check('idade de chip novo', chipAgeDays(chip(0)), 0);
check('idade de 10 dias', chipAgeDays(chip(10)), 10);
check('idade sem conexao', chipAgeDays(chip(null)), 0);

// 60 msgs em 21 dias: dia 0 vale 3, mas o piso segura em 5
check('dia 0 respeita o piso', effectiveDailyLimit(chip(0)), RAMP_FLOOR);
check('dia 1 mal sai do piso', effectiveDailyLimit(chip(1)), 6);
check('dia 6 ja acima do piso', effectiveDailyLimit(chip(6)), 20);
check('dia 10 na metade', effectiveDailyLimit(chip(10)), 31);
check('ultimo dia da rampa', effectiveDailyLimit(chip(20)), 60);
check('depois da rampa', effectiveDailyLimit(chip(30)), 60);

// a rampa nunca ultrapassa nem contraria o teto configurado
check('rampa desligada', effectiveDailyLimit(chip(0, { rampDays: 0 })), 60);
check('sem primeira conexao', effectiveDailyLimit(chip(null)), 60);
check('teto abaixo do piso', effectiveDailyLimit(chip(0, { maxMessagesPerDay: 3 })), 3);
check('nunca passa do teto', effectiveDailyLimit(chip(100)), 60);

// midia so depois da idade minima: foi um chip de dia 0 que levou ban
check('dia 0 nao manda midia', canSendMedia(chip(0)), false);
check('dia 2 ainda nao', canSendMedia(chip(2)), false);
check('dia 3 libera', canSendMedia(chip(3)), true);
check('dia 30 libera', canSendMedia(chip(30)), true);
check('sem conexao nao manda', canSendMedia(chip(null)), false);
check('piso zerado libera no dia 0', canSendMedia(chip(0, { mediaMinAgeDays: 0 })), true);

console.log(fails ? `\n${fails} falha(s)` : '\ntodos os casos passaram');
process.exit(fails ? 1 : 0);
