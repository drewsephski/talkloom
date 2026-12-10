/**
 * Plain string helpers for Auto Answer. No state, no I/O, never throws.
 */

/** Straight apostrophes, collapsed spaces, and no "[music]" / "(inaudible)" style tags. */
export function cleanText(raw: unknown): string {
    return String(raw ?? '')
        .replace(/[‘’ʼ]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/\[[^\]]{0,40}\]|\*[^*]{1,40}\*|[♪♫]+/g, ' ')
        .replace(/\((?:inaudible|music|laughs?|laughter|applause|silence|noise|coughs?|background[^)]*)\)/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Lower-case words. "what's" stays one word; scripts without spaces fall out as one long word. */
export function wordsOf(text: string): string[] {
    return cleanText(text).toLowerCase().match(/[\p{L}\p{N}]+(?:['.+#-][\p{L}\p{N}]+)*[+#]*/gu) ?? [];
}

/** What two texts are compared by: their words, without case or punctuation. */
export function textKey(text: string): string {
    return wordsOf(text).join(' ');
}

export function sentencesOf(text: string): string[] {
    return cleanText(text).split(/(?<=[.?!。？！])\s+/).map((s) => s.trim()).filter(Boolean);
}

/** Share of `part`'s words that `whole` also has. */
export function coverage(part: string, whole: string): number {
    const want = wordsOf(part);
    if (want.length === 0) return 1;
    const have = new Set(wordsOf(whole));
    return want.filter((w) => have.has(w)).length / want.length;
}

/** Joins two pieces of one speaker's speech; a piece that only repeats the other is not added twice. */
export function joinSpeech(a: string, b: string, glue = false): string {
    const left = a.trim();
    const right = b.trim();
    if (!left) return right;
    if (!right) return left;
    if (glue) return left + right;
    const lk = textKey(left);
    const rk = textKey(right);
    if (rk && (lk === rk || ` ${lk} `.endsWith(` ${rk} `) && rk.split(' ').length >= 3)) return left;
    if (lk && rk.startsWith(`${lk} `)) return right;
    return `${left} ${right}`;
}

/** The end of a long text, cut at a word. */
export function tailOf(text: string, maxChars: number): string {
    if (text.length <= maxChars) return text;
    const cut = text.slice(text.length - maxChars);
    const space = cut.indexOf(' ');
    return space >= 0 ? cut.slice(space + 1) : cut;
}
