import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import { buildScripts, parseTurns } from './parse-script';

const prisma = new PrismaClient();

const SOURCE = process.env.SCRIPT_SOURCE ?? path.resolve(__dirname, '../../../shrek.txt');

async function main() {
  if (!fs.existsSync(SOURCE)) {
    throw new Error(`Arquivo de roteiro nao encontrado: ${SOURCE}`);
  }

  const sourceName = path.basename(SOURCE);

  // O seed roda no boot do container: sem este guard, cada restart somaria
  // outros 40 roteiros aos que ja estao em uso por conversas.
  const existing = await prisma.script.count({ where: { source: sourceName } });
  if (existing > 0 && !process.env.SEED_FORCE) {
    console.log(`Ja existem ${existing} roteiros de ${sourceName}; nada a fazer (use SEED_FORCE=1 para refazer)`);
    return;
  }

  const raw = fs.readFileSync(SOURCE, 'utf8');
  const turns = parseTurns(raw);
  const scripts = buildScripts(turns);

  console.log(`Turnos extraidos: ${turns.length}; roteiros gerados: ${scripts.length}`);
  if (!scripts.length) throw new Error('Nenhum roteiro valido foi gerado');

  // remove apenas roteiros ainda nao usados por nenhuma conversa
  await prisma.script.deleteMany({ where: { source: sourceName, conversations: { none: {} } } });

  for (const [i, lines] of scripts.entries()) {
    const speakers = [...new Set(lines.map((l) => l.speaker))];
    await prisma.script.create({
      data: {
        name: `${sourceName} #${String(i + 1).padStart(3, '0')} (${speakers.join(' x ')})`,
        source: sourceName,
        lines: { create: lines.map((l, index) => ({ index, text: l.text })) },
      },
    });
  }

  console.log(`Roteiros gravados: ${scripts.length}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
