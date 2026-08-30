import { ConfigService } from '@nestjs/config';
import { PresenceLockService } from '../src/conversations/presence-lock.service';

/**
 * Verifica a exclusao mutua da presenca: uma sessao nunca pode aparecer
 * digitando (ou marcando como lido) em duas conversas ao mesmo tempo.
 */
async function main() {
  // Redis do Hermes2, nunca a porta 6379 padrao: esta maquina roda outras
  // stacks em producao e o teste escreve chaves reais.
  const host = process.env.REDIS_HOST ?? 'localhost';
  const port = process.env.REDIS_PORT ?? '6382';
  if (port === '6379' && !process.env.ALLOW_DEFAULT_REDIS) {
    throw new Error('Recusando rodar contra o Redis da porta 6379 (compartilhado). Defina REDIS_PORT.');
  }
  console.log(`Redis de teste: ${host}:${port}`);

  const config = new ConfigService({ REDIS_HOST: host, REDIS_PORT: port });
  const lock = new PresenceLockService(config);

  let fails = 0;
  const check = (label: string, actual: unknown, expected: unknown) => {
    const ok = String(actual) === String(expected);
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${actual}${ok ? '' : ` (esperado ${expected})`}`);
  };

  const sessionA = `teste-a-${Date.now()}`;
  const sessionB = `teste-b-${Date.now()}`;

  // conversa 1 toma a presenca da sessao A
  const first = await lock.acquire(sessionA, 5_000);
  check('primeira conversa obtem a presenca', first !== null, true);

  // conversa 2, mesma sessao, no mesmo instante: precisa ser recusada
  const second = await lock.acquire(sessionA, 5_000);
  check('segunda conversa da MESMA sessao e recusada', second, null);

  // outra sessao nao e afetada
  const other = await lock.acquire(sessionB, 5_000);
  check('outra sessao obtem a propria presenca', other !== null, true);

  // liberou: a proxima conversa consegue
  await lock.release(sessionA, first!);
  const third = await lock.acquire(sessionA, 5_000);
  check('apos liberar, outra conversa assume', third !== null, true);

  // release com token errado nao pode roubar o lock de quem o detem
  await lock.release(sessionA, 'token-invalido');
  const stolen = await lock.acquire(sessionA, 5_000);
  check('release com token errado nao libera', stolen, null);

  // holdFor mantem a presenca ocupada no intervalo entre conversas
  await lock.holdFor(sessionA, third!, 1_200);
  await new Promise((r) => setTimeout(r, 300));
  check('durante o hold a sessao segue ocupada', await lock.acquire(sessionA, 1_000), null);

  await new Promise((r) => setTimeout(r, 1_100));
  const afterHold = await lock.acquire(sessionA, 1_000);
  check('expirado o hold, a sessao libera sozinha', afterHold !== null, true);

  await lock.release(sessionA, afterHold!);
  await lock.release(sessionB, other!);
  await lock.onModuleDestroy();

  console.log(fails ? `\n${fails} falha(s)` : '\ntodos os casos passaram');
  process.exit(fails ? 1 : 0);
}

main();
