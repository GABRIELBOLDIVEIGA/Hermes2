export interface Turn {
  speaker: string;
  text: string;
}

export interface ParseOptions {
  minLines?: number;
  maxLines?: number;
  maxChars?: number;
}

/**
 * Linha do tipo "SHREK", "MAN1", "PINÓQUIO" — nome de personagem.
 * Usa classes Unicode em vez de A-Z: em portugues os nomes trazem acento
 * ("PINÓQUIO", "ANÃO", "CONGREGAÇÃO") e o intervalo ASCII os descartaria.
 */
export function isSpeakerLine(line: string): boolean {
  if (!line || line.length > 32) return false;
  // pode comecar com digito ("3 PORQUINHOS"), mas precisa conter letras
  if (!/^[\p{Lu}\p{N}][\p{Lu}\p{N}'()#. -]*$/u.test(line)) return false;
  return /\p{Lu}{2,}/u.test(line);
}

/**
 * Extrai turnos de dialogo do roteiro. Cada bloco (separado por linha em branco)
 * que comeca com um nome de personagem vira uma fala; rubricas de cena ficam de
 * fora. Falas consecutivas do mesmo personagem sao fundidas para que o roteiro
 * alterne de verdade entre dois interlocutores.
 */
export function parseTurns(raw: string, maxChars = 700): Turn[] {
  const blocks = raw
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length > 0);

  const turns: Turn[] = [];
  for (const block of blocks) {
    if (block.length < 2 || !isSpeakerLine(block[0])) continue;

    const speaker = block[0].replace(/\([^)]*\)/g, '').trim();
    const text = block
      .slice(1)
      .join(' ')
      .replace(/\([^)]*\)/g, ' ') // remove rubricas no meio da fala
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (text.length < 2) continue;
    turns.push({ speaker, text: text.slice(0, maxChars) });
  }

  const merged: Turn[] = [];
  for (const turn of turns) {
    const last = merged[merged.length - 1];
    if (last && last.speaker === turn.speaker) {
      last.text = `${last.text} ${turn.text}`.slice(0, maxChars);
    } else {
      merged.push({ ...turn });
    }
  }
  return merged;
}

/**
 * Quebra a sequencia em roteiros curtos com exatamente dois personagens —
 * o que mapeia direto para um par de sessoes.
 */
export function buildScripts(turns: Turn[], options: ParseOptions = {}): Turn[][] {
  const minLines = options.minLines ?? 6;
  const maxLines = options.maxLines ?? 14;

  const scripts: Turn[][] = [];
  let current: Turn[] = [];

  const flush = () => {
    if (current.length >= minLines) scripts.push(current);
    current = [];
  };

  for (const turn of turns) {
    if (current.length === 0) {
      current = [turn];
      continue;
    }
    const speakers = new Set(current.map((t) => t.speaker));
    if (!speakers.has(turn.speaker) && speakers.size >= 2) {
      flush();
      current = [turn];
      continue;
    }
    current.push(turn);
    if (current.length >= maxLines) flush();
  }
  flush();

  return scripts.filter((s) => new Set(s.map((t) => t.speaker)).size === 2);
}
