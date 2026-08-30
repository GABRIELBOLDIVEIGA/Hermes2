import { DateTime } from 'luxon';
import { clampToWindow, isInsideWindow, nextInsideWindow } from '../src/common/time-window';

const tz = 'America/Sao_Paulo';
const cfg = { windowStart: 7, windowEnd: 21, timezone: tz };
const at = (iso: string) => DateTime.fromISO(iso, { zone: tz }).toJSDate();
const fmt = (d: Date) => DateTime.fromJSDate(d, { zone: tz }).toFormat('yyyy-LL-dd HH:mm');

let fails = 0;
const check = (label: string, actual: unknown, expected: unknown) => {
  const ok = String(actual) === String(expected);
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${actual}${ok ? '' : ` (esperado ${expected})`}`);
};

check('12:00 dentro', isInsideWindow(cfg, at('2026-08-30T12:00')), true);
check('06:59 fora', isInsideWindow(cfg, at('2026-08-30T06:59')), false);
check('07:00 dentro (borda)', isInsideWindow(cfg, at('2026-08-30T07:00')), true);
check('21:00 fora (borda)', isInsideWindow(cfg, at('2026-08-30T21:00')), false);
check('23:30 fora', isInsideWindow(cfg, at('2026-08-30T23:30')), false);

check('23:30 -> proxima abertura', fmt(nextInsideWindow(cfg, at('2026-08-30T23:30'))), '2026-08-31 07:00');
check('03:00 -> abertura do mesmo dia', fmt(nextInsideWindow(cfg, at('2026-08-30T03:00'))), '2026-08-30 07:00');
check('12:00 -> inalterado', fmt(nextInsideWindow(cfg, at('2026-08-30T12:00'))), '2026-08-30 12:00');

// janela cruzando meia-noite (22h -> 06h)
const night = { windowStart: 22, windowEnd: 6, timezone: tz };
check('noturna 23:00 dentro', isInsideWindow(night, at('2026-08-30T23:00')), true);
check('noturna 02:00 dentro', isInsideWindow(night, at('2026-08-30T02:00')), true);
check('noturna 12:00 fora', isInsideWindow(night, at('2026-08-30T12:00')), false);

// clamp nao mexe em horario ja valido, mesmo com jitter configurado
check('clamp dentro nao aplica jitter', fmt(clampToWindow(cfg, at('2026-08-30T12:00'), 45, () => 45)), '2026-08-30 12:00');
check('clamp fora aplica jitter', fmt(clampToWindow(cfg, at('2026-08-30T23:30'), 45, () => 30)), '2026-08-31 07:30');

console.log(fails ? `\n${fails} falha(s)` : '\ntodos os casos passaram');
process.exit(fails ? 1 : 0);
