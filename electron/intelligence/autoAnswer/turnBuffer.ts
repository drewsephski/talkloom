import { cleanText, joinSpeech, tailOf, wordsOf } from './text';

/** Long enough for a spoken task statement of about a minute and a half. */
const MAX_TURN_CHARS = 2400;

/**
 * The other person's speech since the last decision: finished lines plus the
 * line still being recognised. Each interim replaces the one before it.
 */
export class TurnBuffer {
    private finals = '';
    private interim = '';
    private glueNext = false;
    private lastFinal = { key: '', at: -Infinity };
    /** When this turn's first words arrived. */
    startedAt = 0;
    /** When the words last changed. */
    changedAt = 0;
    punctuationSource: string | undefined;

    /** @returns whether the turn's words changed */
    add(raw: string, isFinal: boolean, now: number, punctuationSource?: string): boolean {
        const text = cleanText(raw);
        if (wordsOf(text).length === 0) {
            return false;
        }
        const before = this.text();
        if (isFinal) {
            const key = wordsOf(text).join(' ');
            // A reconnect flushes the same final twice.
            if (key === this.lastFinal.key && now - this.lastFinal.at < 3000 && key.includes(' ')) {
                this.interim = '';
                return this.text() !== before;
            }
            const glue = this.glueNext;
            // Some relays cut a final in the middle of a word: the interim it
            // replaces runs straight on ("…a hash ma|p"), so the rest is glued.
            const shown = this.interim;
            this.glueNext = shown.length > text.length && shown.startsWith(text) && /[\p{L}\p{N}']$/u.test(text) && /^[\p{L}\p{N}']/u.test(shown.slice(text.length));
            this.finals = tailOf(joinSpeech(this.finals, text, glue), MAX_TURN_CHARS);
            this.interim = '';
            this.lastFinal = { key, at: now };
        } else {
            this.interim = text;
        }
        this.punctuationSource = punctuationSource;
        const after = this.text();
        if (!before) this.startedAt = now;
        if (after !== before) this.changedAt = now;
        return after !== before;
    }

    text(): string {
        return joinSpeech(this.finals, this.interim, this.glueNext && this.interim !== '');
    }

    get empty(): boolean { return !this.finals && !this.interim; }
    /** The last line is still being recognised. */
    get dangling(): boolean { return this.interim !== ''; }
    get interimText(): string { return this.interim; }

    /** Puts speech back in front of whatever has been heard since. */
    prepend(text: string, now: number): void {
        if (!cleanText(text)) return;
        if (this.empty) { this.startedAt = now; this.changedAt = now; }
        this.finals = tailOf(joinSpeech(cleanText(text), this.finals), MAX_TURN_CHARS);
    }

    clear(): void {
        this.finals = '';
        this.interim = '';
        this.glueNext = false;
        this.startedAt = 0;
        this.changedAt = 0;
        this.punctuationSource = undefined;
    }
}
