export interface Turn {
  speaker: string;
  text: string;
}

/** Uma mensagem pronta para envio, ja atribuida a um dos dois interlocutores. */
export interface ScriptLineOut {
  index: number;
  /** 0 = primeiro personagem do roteiro, 1 = segundo */
  speaker: number;
  text: string;
}

export interface ParseOptions {
  minTurns?: number;
  maxTurns?: number;
  /** acima disso a fala vira varias mensagens seguidas */
  maxMessageChars?: number;
  /** so mantem roteiros cujo par de personagens aparece pelo menos N vezes */
  minScriptsPerPair?: number;
}

const DEFAULTS = {
  minTurns: 6,
  maxTurns: 14,
  maxMessageChars: 300,
  minScriptsPerPair: 3,
};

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
export function parseTurns(raw: string): Turn[] {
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
    turns.push({ speaker, text });
  }

  const merged: Turn[] = [];
  for (const turn of turns) {
    const last = merged[merged.length - 1];
    if (last && last.speaker === turn.speaker) {
      last.text = `${last.text} ${turn.text}`;
    } else {
      merged.push({ ...turn });
    }
  }
  return merged;
}

/**
 * Quebra uma fala longa em mensagens de tamanho conversavel, sempre em fim de
 * frase — ninguem manda 700 caracteres num unico balao de WhatsApp, e cortar no
 * meio da palavra deixava a ultima mensagem truncada.
 */
export function splitIntoMessages(text: string, maxChars = DEFAULTS.maxMessageChars): string[] {
  const clean = text.trim();
  if (clean.length <= maxChars) return [clean];

  // mantem o delimitador junto da frase
  const sentences = clean.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) ?? [clean];

  const messages: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;

    if (!current) {
      current = piece;
    } else if (`${current} ${piece}`.length <= maxChars) {
      current = `${current} ${piece}`;
    } else {
      messages.push(current);
      current = piece;
    }

    // frase unica maior que o limite: quebra por palavra, sem cortar no meio
    while (current.length > maxChars) {
      const cut = current.lastIndexOf(' ', maxChars);
      const at = cut > maxChars * 0.5 ? cut : maxChars;
      messages.push(current.slice(0, at).trim());
      current = current.slice(at).trim();
    }
  }

  if (current) messages.push(current);
  return messages.filter(Boolean);
}

/**
 * Quebra a sequencia em roteiros curtos com exatamente dois personagens —
 * o que mapeia direto para um par de sessoes.
 */
export function buildScripts(turns: Turn[], options: ParseOptions = {}): Turn[][] {
  const minTurns = options.minTurns ?? DEFAULTS.minTurns;
  const maxTurns = options.maxTurns ?? DEFAULTS.maxTurns;

  const scripts: Turn[][] = [];
  let current: Turn[] = [];

  const flush = () => {
    if (current.length >= minTurns) scripts.push(current);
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
    if (current.length >= maxTurns) flush();
  }
  flush();

  return scripts.filter((s) => new Set(s.map((t) => t.speaker)).size === 2);
}

/** Identidade do par de personagens, independente da ordem. */
export function pairKey(script: Turn[]): string {
  return [...new Set(script.map((t) => t.speaker))].sort().join(' x ');
}

/**
 * Mantem apenas os roteiros de pares recorrentes. Duplas de cena de multidao
 * (um guarda e um figurante que trocam quatro frases) rendem dialogo
 * transacional, que lido fora de contexto nao passa por conversa real.
 */
export function keepFrequentPairs(scripts: Turn[][], options: ParseOptions = {}): Turn[][] {
  const min = options.minScriptsPerPair ?? DEFAULTS.minScriptsPerPair;

  const counts = new Map<string, number>();
  for (const script of scripts) {
    const key = pairKey(script);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return scripts.filter((s) => (counts.get(pairKey(s)) ?? 0) >= min);
}

/**
 * Converte um roteiro em mensagens prontas: cada fala longa vira varias
 * mensagens seguidas do mesmo personagem, e cada mensagem carrega o indice do
 * interlocutor (0 ou 1) para o envio nao depender de alternancia rigida.
 */
export function toLines(script: Turn[], options: ParseOptions = {}): ScriptLineOut[] {
  const maxChars = options.maxMessageChars ?? DEFAULTS.maxMessageChars;

  const order: string[] = [];
  const speakerIndex = (name: string) => {
    if (!order.includes(name)) order.push(name);
    return order.indexOf(name);
  };

  const lines: ScriptLineOut[] = [];
  for (const turn of script) {
    const speaker = speakerIndex(turn.speaker);
    for (const text of splitIntoMessages(turn.text, maxChars)) {
      lines.push({ index: lines.length, speaker, text });
    }
  }
  return lines;
}
