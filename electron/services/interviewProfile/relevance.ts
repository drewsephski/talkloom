// Which parts of a long résumé, project write-up or job description belong to
// this question. Only used when the whole profile does not fit the model's
// budget. Plain word matching over chunks cut once per save: no model, no disk,
// no network, a millisecond or two per question.
//
// Speech recognition mis-hears names ("tock loom" for Talkloom), so a question
// word nobody wrote is also matched by sound against the names in the text.

export interface TextChunk {
  text: string;
  /** Position in the source, so picked chunks go out in the order they were written. */
  index: number;
  words: Set<string>;
}

export interface TextIndex {
  chunks: TextChunk[];
  /** How many chunks hold each word. */
  frequency: Map<string, number>;
  /** Names in the text (capitalised or mixed-case words), by how they sound. */
  bySound: Map<string, Set<string>>;
}

const CHUNK_CHARS = 700;
const STOP = new Set(('a an and are as at be been but by can could did do does for from had has have how i if in into is it its me my '
  + 'of on or our so than that the their them then there these they this those to was we were what when where which who why will with '
  + 'would you your about tell us just like also get got any some one use used using work worked working way make made').split(' '));

/** Lower-case words, crudely stemmed so "deployments" meets "deploy". */
function stem(word: string): string {
  if (word.length <= 4) return word;
  return word.replace(/(?:ations?|ments?|ings?|ers?|ies|ed|es|s)$/, '') || word;
}

export function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#.]*/gu) ?? [])
    .map((w) => w.replace(/\.+$/, ''))
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

/** A rough sound key: the consonants, with the ones that get mixed up folded together. '' when too short to mean anything. */
export function soundKey(word: string): string {
  const key = word.toLowerCase().replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f').replace(/[ckq]+|x/g, 'k').replace(/[zs]+/g, 's').replace(/[dt]+/g, 't').replace(/[bp]+/g, 'p').replace(/[vf]+/g, 'f').replace(/[gj]+/g, 'j')
    .replace(/[aeiouhwy]/g, '').replace(/(.)\1+/g, '$1');
  return key.length >= 3 ? key : '';
}

/** Cut at blank lines, then at lines, so a chunk is a role, a project or a paragraph. A single long line is cut at sentences. */
export function chunkText(text: string): string[] {
  const out: string[] = [];
  let current = '';
  const flush = () => { if (current.trim()) out.push(current.trim()); current = ''; };
  const add = (piece: string, joiner: string) => {
    if (current && current.length + joiner.length + piece.length > CHUNK_CHARS) flush();
    current = current ? `${current}${joiner}${piece}` : piece;
  };
  for (const paragraph of text.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    if (!paragraph.trim()) continue;
    if (paragraph.length <= CHUNK_CHARS) { add(paragraph.trim(), '\n\n'); continue; }
    flush();
    for (const line of paragraph.split('\n')) {
      if (line.length <= CHUNK_CHARS) { add(line.trimEnd(), '\n'); continue; }
      flush();
      for (const sentence of line.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)|\S+/g) ?? [line]) {
        for (let i = 0; i < sentence.length; i += CHUNK_CHARS) add(sentence.slice(i, i + CHUNK_CHARS).trim(), ' ');
      }
    }
    flush();
  }
  flush();
  return out;
}

export function buildIndex(texts: readonly string[]): TextIndex {
  const frequency = new Map<string, number>();
  const bySound = new Map<string, Set<string>>();
  const chunks = texts.map((text, index): TextChunk => {
    const words = new Set(wordsOf(text));
    for (const w of words) frequency.set(w, (frequency.get(w) ?? 0) + 1);
    for (const name of text.match(/\b(?:[A-Z][A-Za-z0-9]{2,}|[a-z]+[A-Z][A-Za-z0-9]*)\b/g) ?? []) {
      const key = soundKey(name);
      if (!key) continue;
      const names = bySound.get(key) ?? new Set<string>();
      names.add(stem(name.toLowerCase()));
      bySound.set(key, names);
    }
    return { text, index, words };
  });
  return { chunks, frequency, bySound };
}

/** The question's words (weight 1) and the recent conversation's (weight 0.3), with mis-heard names added. */
export function queryTerms(index: TextIndex, question: string, conversation = ''): Map<string, number> {
  const terms = new Map<string, number>();
  const raise = (word: string, weight: number) => { if ((terms.get(word) ?? 0) < weight) terms.set(word, weight); };
  for (const w of wordsOf(conversation.slice(-600))) raise(w, 0.3);
  for (const w of wordsOf(question)) raise(w, 1);
  // "cube flow" → Kubeflow: single words and neighbouring pairs, only the ones nobody wrote.
  const heard = question.match(/[A-Za-z]+/g) ?? [];
  for (let i = 0; i < heard.length; i++) {
    for (const spoken of [heard[i], heard[i] + (heard[i + 1] ?? '')]) {
      if (spoken.length < 4 || index.frequency.has(stem(spoken.toLowerCase()))) continue;
      for (const name of index.bySound.get(soundKey(spoken)) ?? []) raise(name, 0.9);
    }
  }
  return terms;
}

export interface RankedChunk { chunk: TextChunk; score: number }

/**
 * Best match first. The first chunk of a document (a résumé's name and
 * headline, a write-up's title) breaks ties, and leads when nothing matches.
 */
export function rankChunks(index: TextIndex, terms: ReadonlyMap<string, number>): RankedChunk[] {
  const n = index.chunks.length;
  return index.chunks.map((chunk) => {
    let score = 0;
    for (const [word, weight] of terms) {
      if (chunk.words.has(word)) score += weight * Math.log(1 + n / (index.frequency.get(word) ?? 1));
    }
    return { chunk, score };
  }).sort((a, b) => b.score - a.score || a.chunk.index - b.chunk.index);
}

/** What joining a chunk to its neighbour can cost, at most. */
export const CHUNK_JOIN_CHARS = 4;

/** The best chunks that fit `maxChars`, in the order they were written. */
export function pickChunks(index: TextIndex, terms: ReadonlyMap<string, number>, maxChars: number): TextChunk[] {
  const picked: TextChunk[] = [];
  let used = 0;
  for (const { chunk } of rankChunks(index, terms)) {
    const cost = chunk.text.length + CHUNK_JOIN_CHARS;
    if (used + cost > maxChars) continue;
    picked.push(chunk);
    used += cost;
  }
  return picked.sort((a, b) => a.index - b.index);
}
