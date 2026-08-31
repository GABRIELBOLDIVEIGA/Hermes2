import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import { buildScripts, keepFrequentPairs, pairKey, parseTurns, toLines } from './parse-script';

const prisma = new PrismaClient();

const SOURCE = process.env.SCRIPT_SOURCE ?? path.resolve(__dirname, '../../../shrek.txt');

async function main() {
  if (!fs.existsSync(SOURCE)) {
    throw new Error(`Arquivo de roteiro nao encontrado: ${SOURCE}`);
  }

  const sourceName = path.basename(SOURCE);

  // O seed roda no boot do container: sem este guard, cada restart somaria
  // outros roteiros aos que ja estao em uso por conversas.
  const existing = await prisma.script.count({ where: { source: sourceName } });
  if (existing > 0 && !process.env.SEED_FORCE) {
    console.log(`Ja existem ${existing} roteiros de ${sourceName}; nada a fazer (use SEED_FORCE=1 para refazer)`);
    return;
  }

  const raw = fs.readFileSync(SOURCE, 'utf8');
  const turns = parseTurns(raw);
  const candidates = buildScripts(turns);
  const scripts = keepFrequentPairs(candidates);

  const dropped = candidates.length - scripts.length;
  console.log(
    `Turnos: ${turns.length} | roteiros: ${candidates.length} | descartados por par raro: ${dropped} | mantidos: ${scripts.length}`,
  );
  if (!scripts.length) throw new Error('Nenhum roteiro valido foi gerado');

  // remove apenas roteiros ainda nao usados por nenhuma conversa
  await prisma.script.deleteMany({ where: { source: sourceName, conversations: { none: {} } } });

  let totalLines = 0;
  for (const [i, script] of scripts.entries()) {
    const lines = toLines(script);
    totalLines += lines.length;

    await prisma.script.create({
      data: {
        name: `${sourceName} #${String(i + 1).padStart(3, '0')} (${pairKey(script)})`,
        source: sourceName,
        lines: {
          create: lines.map((l) => ({ index: l.index, speaker: l.speaker, text: l.text })),
        },
      },
    });
  }

  console.log(`Roteiros gravados: ${scripts.length} | mensagens: ${totalLines}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
