/**
 * Auto Answer: when the other person asks something, start the answer.
 *
 * Only the interviewer channel makes candidates. Their words collect in one
 * turn until the recogniser, the local voice detector or a short silence says
 * the turn is over. Local rules settle the obvious cases at once (rules.ts);
 * only the rest costs a model call (judge.ts), under a deadline.
 *
 * While an answer is on screen:
 *  - The user talking never cancels it and never blocks the next question.
 *    They are usually reading it aloud.
 *  - A new question is held, with whatever is added to it, and answered as
 *    soon as the running answer ends. It replaces our OWN running answer when
 *    it has waited `supersedeAfterMs`, or `supersedeWhileReadingMs` while the
 *    user is mid-sentence: by then the interviewer has moved on and the text
 *    on screen is stale. An answer the user asked for by hand is never replaced.
 *  - The rest of the question just dispatched ("…and what you learned") joins
 *    it, and the whole question is asked again, unless the user has already
 *    started answering; then it waits its turn like any other question.
 *
 * Every entry point and timer re-checks the meeting, its generation and the
 * setting, and none of them throws into the host. Words go to `logContent`
 * only.
 */
import type {
    AutoAnswerEngine, AutoAnswerEngineHost, AutoAnswerTelemetryEvent, AutoAnswerThresholds,
} from '../../premium/autoAnswer';
import type { TranscriptSegment } from '../../SessionTracker';
import { MicEchoGuard } from '../../audio/micEchoGuard';
import { isCoveredByLive } from '../../audio/sttGapRecovery';
import { speculativeQuestionSimilarity } from '../../llm/speculativeSimilarity';
import { parseJudgeVerdict, type JudgeRequest } from './judge';
import { decideAfterJudge, isListeningMode, TIMING, type JudgeOutcome } from './policy';
import { continuesPrevious, readTurn, type RuleVerdict } from './rules';
import { cleanText, coverage, joinSpeech, tailOf, textKey, wordsOf } from './text';
import { TurnBuffer } from './turnBuffer';

export interface AutoAnswerClock {
    now(): number;
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
}

const SYSTEM_CLOCK: AutoAnswerClock = {
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

type EndpointSource = 'provider' | 'local' | 'batch_final' | 'quiet' | 'cap' | 'held' | 'press_returned';

interface Ask {
    id: string;
    text: string;
    /** The whole question when this is the rest of the one just dispatched. */
    merged?: string;
    confidence: number;
    act: string;
    followUp: boolean;
    source: EndpointSource;
    reason: string;
    /** When it started waiting, and when words were last added. */
    at: number;
    touchedAt: number;
    tries: number;
}

interface LiveAnswer { kind: 'auto' | 'manual'; at: number; seenStreaming: boolean; settled: boolean; graceMs: number; }
interface Press { text: string; at: number; generation: number; }

/** How long a dispatched answer may take to show up as a running stream. */
const START_GRACE_MS = 4000;
/** A press may read the screen before its stream starts. */
const PRESS_GRACE_MS = 20_000;
const MAX_QUESTION_CHARS = 2400;
const ECHO_WINDOW_MS = 12_000;
/** The user's copy must have begun this much earlier, or it is the interviewer heard through the mic. */
const ECHO_LEAD_MS = 300;

export class CoreAutoAnswerEngine implements AutoAnswerEngine {
    private generation = -1;
    private seq = 0;
    private candidateGeneration = 0;

    // The turn being heard.
    private readonly turn = new TurnBuffer();
    private turnId = '';
    private candidateReported = false;
    private prefetches = 0;
    private prefetchedKey = '';
    /** A key decided "stay quiet" whose line is still being recognised. */
    private settledKey: string | null = null;
    /** A key the judge called unfinished and that has had its extra wait. */
    private waitedKey: string | null = null;
    private ask: { firstAt: number; anchorAt: number; anchorWords: number } | null = null;
    /** This turn repeats and extends a question dispatched from its interim. */
    private extendsDispatched = false;
    private prelude: { text: string; at: number; scenario: boolean } | null = null;
    private absorb: { text: string; until: number; press?: number } | null = null;

    // End-of-speech signals.
    private endpoint: { at: number; source: 'provider' | 'local' } | null = null;
    private batchHintAt = -Infinity;
    private speaking = false;

    // Decisions in flight.
    private evalTimer: unknown = null;
    private prefetchTimer: unknown = null;
    private judging: { key: string; controller: AbortController } | null = null;

    // Answers.
    private held: Ask | null = null;
    private holdTimer: unknown = null;
    private idleTimer: unknown = null;
    private live: LiveAnswer | null = null;
    /** The last question the answer engine was given, and when (its same-question cooldown). */
    private lastAsked: { text: string; at: number; auto: boolean } | null = null;
    private answered: Array<{ text: string; at: number; press?: number }> = [];
    private feedback: { id: string; timer: unknown } | null = null;
    private presses = new Map<number, Press>();
    private pressSeq = 0;

    // The user's side.
    private userLines: Array<{ text: string; startAt: number; at: number; open: boolean }> = [];
    private userSpokeAt = -Infinity;
    private readonly micBleed = new MicEchoGuard();

    constructor(
        private readonly host: AutoAnswerEngineHost,
        private thresholds: AutoAnswerThresholds,
        private readonly clock: AutoAnswerClock = SYSTEM_CLOCK,
    ) { }

    // ── host entry points ────────────────────────────────────────────────────

    setThresholds(t: AutoAnswerThresholds): void { this.safely(() => { if (t) this.thresholds = t; }); }

    onMeetingStart(): void { this.safely(() => this.reset()); }
    onMeetingStop(): void { this.safely(() => this.reset()); }

    onModeChanged(): void {
        this.safely(() => {
            this.dropTurn();
            this.dropHeld();
            this.prelude = null;
            this.absorb = null;
        });
    }

    /**
     * The host calls this from inside the answer engine's own state change, so
     * nothing is started here: the running call finishes first.
     */
    onEngineIdle(): void {
        this.safely(() => {
            this.clear('idleTimer');
            this.idleTimer = this.later(60, () => {
                this.idleTimer = null;
                if (this.live && !this.streaming()) this.live = null;
                this.serveHeld();
            });
        });
    }

    onProviderEndpoint(): void { this.safely(() => this.speechEnded('provider')); }
    onLocalSpeechEnd(): void { this.safely(() => this.speechEnded('local')); }

    onLocalSpeechEndBeforeFinal(): void {
        this.safely(() => {
            if (!this.enter()) return;
            this.speaking = false;
            this.batchHintAt = this.clock.now();
            this.warm();
        });
    }

    onLocalSpeechStart(): void {
        this.safely(() => {
            if (!this.enter()) return;
            this.speaking = true;
            this.endpoint = null;
            this.batchHintAt = -Infinity;
            if (!this.turn.empty && this.evalTimer !== null) this.arm();
        });
    }

    ingest(segment: TranscriptSegment): void {
        this.safely(() => {
            if (!segment || !this.enter()) return;
            const text = cleanText(segment.text);
            if (wordsOf(text).length === 0) return;
            if (segment.speaker === 'user') this.hearUser(text, segment.final === true);
            else if (segment.speaker === 'interviewer') this.hear(text, segment.final === true, segment.punctuationSource);
        });
    }

    onManualAnswerStarted(options?: { answersHeardSpeech?: boolean }): number | void {
        let press: number | undefined;
        this.safely(() => {
            const now = this.clock.now();
            const notShownYet = this.live?.kind === 'auto' && this.host.answerStreamActive?.() === false;
            this.sendFeedback('superseded');
            if (!options?.answersHeardSpeech) {
                this.live = { kind: 'manual', at: now, seenStreaming: false, settled: false, graceMs: START_GRACE_MS };
                return;
            }
            press = ++this.pressSeq;
            if (!this.enter()) return;
            // Our own answer is still being planned: it must not start over the press.
            if (notShownYet) this.host.cancelAutomaticAnswer?.('user_barge_in');
            this.live = { kind: 'manual', at: now, seenStreaming: false, settled: false, graceMs: PRESS_GRACE_MS };
            const text = joinSpeech(this.held ? this.held.merged ?? this.held.text : '', this.turn.text());
            this.presses.set(press, { text, at: now, generation: this.generation });
            if (this.turn.dangling) this.absorb = { text: this.turn.interimText, until: now + TIMING.absorbMs, press };
            if (text) {
                this.answered.push({ text, at: now, press });
                this.lastAsked = { text, at: now, auto: false };
            }
            this.dropHeld();
            this.dropTurn();
            this.prelude = null;
        });
        return press;
    }

    onManualPressOutcome(press: number, answered: boolean): void {
        this.safely(() => {
            const taken = this.presses.get(press);
            this.presses.delete(press);
            if (this.live?.kind === 'manual' && press === this.pressSeq) this.live = null;
            if (!taken || !this.enter() || taken.generation !== this.generation) return;
            const now = this.clock.now();
            if (answered) { this.scheduleServe(TIMING.holdPollMs); return; }
            this.answered = this.answered.filter((a) => a.press !== press);
            if (this.absorb?.press === press) this.absorb = null;
            if (!taken.text || now - taken.at > TIMING.pressTtlMs) return;
            // The failed run may have just stamped the answer engine's cooldown.
            if (this.lastAsked) this.lastAsked.at = now;
            this.log('a press failed: its question is back with Auto Answer');
            this.turn.prepend(taken.text, now);
            this.settledKey = null;
            this.beginTurn();
            this.evaluateIn(50);
        });
    }

    // ── hearing ──────────────────────────────────────────────────────────────

    private hearUser(text: string, isFinal: boolean): void {
        const now = this.clock.now();
        // The interviewer coming out of the speakers and back through the mic is not the user.
        if (this.micBleed.isEcho(text, now)) return;
        const last = this.userLines[this.userLines.length - 1];
        if (last?.open && now - last.at < 4000) {
            last.text = text;
            last.at = now;
            last.open = !isFinal;
        } else {
            this.userLines.push({ text, startAt: now, at: now, open: !isFinal });
        }
        this.userLines = this.userLines.filter((l) => now - l.at <= ECHO_WINDOW_MS);
        if (wordsOf(text).length >= 3) this.userSpokeAt = now; // "yeah, okay" is not an answer
    }

    private hear(text: string, isFinal: boolean, punctuationSource?: string): void {
        const now = this.clock.now();
        this.micBleed.noteInterviewer(text, isFinal, now);
        let extending = false;
        if (this.absorb) {
            const fate = this.absorbLine(text, isFinal, now);
            if (fate === 'same') return;
            extending = fate === 'extends';
        }
        if (this.turn.empty) this.beginTurn();
        if (extending) this.extendsDispatched = true;
        this.turn.add(text, isFinal, now, punctuationSource);
        const key = textKey(this.turn.text());
        if (this.settledKey !== null) {
            if (key === this.settledKey) {
                // Its line has now finished: make room for the next one.
                if (!this.turn.dangling) this.dropTurn();
                return;
            }
            this.settledKey = null;
        }
        this.arm();
    }

    /** A line already answered (or taken by a press) from its interim: is this its finished form? */
    private absorbLine(text: string, isFinal: boolean, now: number): 'same' | 'extends' | 'other' {
        const a = this.absorb!;
        const same = now <= a.until && (coverage(a.text, text) >= 0.7 || coverage(text, a.text) >= 0.8);
        if (!same) { this.absorb = null; return 'other'; }
        const extra = wordsOf(text).length - wordsOf(a.text).length;
        if (a.press !== undefined) {
            // The press answers the finished line too (IntelligenceEngine, issue #774);
            // if it fails it hands back the fuller text.
            const p = this.presses.get(a.press);
            if (p && extra > 0) p.text = joinSpeech(p.text.slice(0, Math.max(0, p.text.length - a.text.length)), text);
            this.absorb = isFinal ? null : { ...a, text };
            return 'same';
        }
        if (extra >= 3) { this.absorb = null; return 'extends'; }
        this.absorb = isFinal ? null : a;
        return 'same';
    }

    private speechEnded(source: 'provider' | 'local'): void {
        if (!this.enter()) return;
        this.speaking = false;
        this.endpoint = { at: this.clock.now(), source };
        if (this.turn.empty || this.settledKey !== null) return;
        this.warm();
        this.arm();
    }

    private beginTurn(): void {
        this.turnId = `aa-${Math.max(0, this.generation)}-${++this.seq}`;
        this.candidateReported = false;
        this.prefetches = 0;
        this.prefetchedKey = '';
        this.waitedKey = null;
        this.ask = null;
        this.extendsDispatched = false;
    }

    /** Decides when the turn is over, given what is known now. */
    private arm(): void {
        const now = this.clock.now();
        const text = this.turn.text();
        const words = wordsOf(text).length;
        const rule = this.read(text);

        if (this.judging && this.judging.key !== textKey(text)) {
            // A touched-up word or two does not change the verdict; more speech does.
            const grew = Math.abs(words - this.judging.key.split(' ').length);
            if (grew >= 3 || coverage(this.judging.key, text) < 0.8) this.abortJudge();
            else return;
        }

        const isAsk = rule.kind === 'ask' && rule.complete;
        if (isAsk) {
            if (!this.ask) this.ask = { firstAt: now, anchorAt: now, anchorWords: words };
            else if (words - this.ask.anchorWords >= 3) { this.ask.anchorAt = now; this.ask.anchorWords = words; }
        }

        const ended = this.endpoint !== null && now - this.endpoint.at <= TIMING.endpointHintMs;
        const finalAfterStop = !this.turn.dangling && now - this.batchHintAt <= TIMING.batchHintMs;
        let delay: number;
        if (!rule.complete) delay = ended || finalAfterStop ? TIMING.unfinishedMs / 2 : TIMING.unfinishedMs;
        else if (finalAfterStop) delay = TIMING.batchFinalConfirmMs;
        else if (ended) delay = this.turn.dangling ? TIMING.danglingConfirmMs : TIMING.endpointConfirmMs;
        else delay = TIMING.quietMs;
        this.evaluateIn(Math.max(0, Math.min(delay, this.capAt() - now)));

        if (isAsk && this.mayPrefetch(rule)) {
            this.clear('prefetchTimer');
            this.prefetchTimer = this.later(ended || finalAfterStop ? 0 : TIMING.prefetchAfterMs, () => {
                this.prefetchTimer = null;
                if (!this.turn.empty) this.prefetch(this.questionText(this.turn.text(), this.read(this.turn.text())));
            });
        }
    }

    private capAt(): number {
        return this.ask ? Math.min(this.ask.anchorAt + TIMING.hardCapMs, this.ask.firstAt + TIMING.talkingCapMs) : Infinity;
    }

    private evaluateIn(ms: number): void {
        this.clear('evalTimer');
        this.evalTimer = this.later(ms, () => { this.evalTimer = null; this.evaluate(); });
    }

    // ── deciding ─────────────────────────────────────────────────────────────

    private read(text: string): RuleVerdict {
        const now = this.clock.now();
        return readTurn(text, {
            punctuationUnavailable: this.turn.punctuationSource === 'unavailable',
            midConversation: now - this.userSpokeAt <= 60_000 || this.answered.some((a) => now - a.at <= 60_000),
            userName: this.host.userName?.() ?? null,
        });
    }

    private evaluate(): void {
        const now = this.clock.now();
        if (this.turn.empty || this.settledKey !== null) return;
        const capped = now >= this.capAt();
        // Still talking, though no new words have come through yet.
        if (this.speaking && !capped && now - this.turn.changedAt < TIMING.speakingGraceMs) { this.evaluateIn(250); return; }

        const text = this.turn.text();
        const key = textKey(text);
        if (this.judging?.key === key) return;
        const rule = this.read(text);
        const source: EndpointSource = capped ? 'cap'
            : this.endpoint && now - this.endpoint.at <= 2000 ? this.endpoint.source
                : now - this.batchHintAt <= TIMING.batchHintMs ? 'batch_final' : 'quiet';
        const listening = isListeningMode(this.thresholds);

        if (this.echoesUser(text)) return this.stayQuiet('echo', rule, false);
        if (!this.extendsDispatched && this.alreadyAnswered(text)) return this.stayQuiet('repeat', rule, false);
        if (this.belongsToLastQuestion(text, rule)) return this.accept(rule, Math.max(0.7, rule.cue), source, 'continues_question', true);
        if (this.belongsToHeld(text, rule)) return this.accept(rule, rule.cue, source, 'continues_held');
        if (rule.kind === 'drop') return this.stayQuiet(rule.reason, rule, rule.reason === 'statement' || rule.reason === 'agenda');

        if (!this.candidateReported) {
            this.candidateReported = true;
            this.report({ name: 'auto_answer_candidate', questionId: this.turnId, endpointSource: source, route: rule.kind });
        }
        if (this.waitedKey === key) {
            // The rest never came. Enough of a question is answered as it stands.
            return rule.cue >= 0.35 && wordsOf(text).length >= 4 && !listening
                ? this.accept(rule, 0.5, source, 'unfinished_timeout')
                : this.stayQuiet('unfinished', rule, true);
        }
        if (rule.kind === 'ask' && rule.complete && !listening) return this.accept(rule, rule.cue, source, rule.reason);
        this.judge(text, key, rule, source, listening);
    }

    private judge(text: string, key: string, rule: RuleVerdict, source: EndpointSource, listening: boolean): void {
        this.abortJudge();
        if (rule.cue >= 0.5 && this.mayPrefetch(rule)) this.prefetch(this.questionText(text, rule));
        const ask = this.host.judgeCandidate;
        if (!ask) return this.ruled(rule, { kind: 'none' }, source, listening, 0);

        const controller = new AbortController();
        const run = { key, controller };
        this.judging = run;
        const startedAt = this.clock.now();
        const lead = this.freshPrelude();
        const request: JudgeRequest = {
            candidate: text,
            ...(lead ? { lead: lead.text } : {}),
            turns: this.recentTurns(),
            mode: this.host.modeName?.() ?? null,
            userName: this.host.userName?.() ?? null,
            hint: rule.reason,
        };
        let done = false;
        const finish = (outcome: JudgeOutcome): void => {
            if (done) return;
            done = true;
            this.clock.clearTimeout(deadline);
            if (this.judging !== run) return;
            this.judging = null;
            this.safely(() => {
                if (!this.enter() || this.turn.empty) return;
                this.ruled(this.read(this.turn.text()), outcome, source, listening, this.clock.now() - startedAt);
            });
        };
        const deadline = this.clock.setTimeout(() => { finish({ kind: 'timeout' }); controller.abort(); }, TIMING.judgeDeadlineMs);
        let reply: Promise<string | null>;
        try { reply = Promise.resolve(ask.call(this.host, request, controller.signal)); } catch { reply = Promise.reject(new Error('judge')); }
        reply.then(
            (raw) => {
                const verdict = parseJudgeVerdict(raw);
                finish(verdict ? { kind: 'verdict', verdict } : { kind: 'unparseable' });
            },
            () => finish({ kind: 'error' }),
        );
    }

    private ruled(rule: RuleVerdict, outcome: JudgeOutcome, source: EndpointSource, listening: boolean, tookMs: number): void {
        const decision = decideAfterJudge(rule, outcome, listening);
        const judgeOutcome = outcome.kind === 'verdict' ? decision.action : outcome.kind;
        this.report({ name: 'auto_answer_judged', questionId: this.turnId, judgeOutcome, latencyMs: Math.round(tookMs) });
        if (decision.action === 'answer') return this.accept(rule, decision.confidence, source, decision.reason);
        if (decision.action === 'wait') {
            this.waitedKey = textKey(this.turn.text());
            this.evaluateIn(TIMING.judgeWaitMs);
            return;
        }
        this.stayQuiet(decision.reason, rule, true);
    }

    /** Nothing to answer. `keep`: these words may still explain the question that follows. */
    private stayQuiet(reason: string, rule: RuleVerdict, keep: boolean): void {
        const now = this.clock.now();
        const text = this.turn.text();
        this.report({ name: 'auto_answer_decision', questionId: this.turnId, action: 'silent', reason });
        this.log(`quiet (${reason}, ${wordsOf(text).length} words)`);
        this.host.logContent?.(`quiet: ${reason}`, text);
        this.clear('evalTimer');
        this.clear('prefetchTimer');
        this.abortJudge();
        if (keep) {
            const before = this.freshPrelude();
            this.prelude = { text: tailOf(joinSpeech(before?.text ?? '', text), 1200), at: now, scenario: rule.reason === 'scenario' || before?.scenario === true };
        }
        if (this.turn.dangling) this.settledKey = textKey(text);
        else this.dropTurn();
    }

    /** The other person asked something. Answer it now, or as soon as that is possible. */
    private accept(rule: RuleVerdict, confidence: number, source: EndpointSource, reason: string, continues = false): void {
        const now = this.clock.now();
        const spoken = this.turn.text();
        const text = continues ? spoken : this.questionText(spoken, rule);
        const ask: Ask = {
            id: this.turnId, text, confidence, act: rule.act, followUp: rule.followUp || continues, source, reason,
            at: now, touchedAt: now, tries: 0,
            ...(continues && this.lastAsked ? { merged: tailOf(joinSpeech(this.lastAsked.text, spoken), MAX_QUESTION_CHARS) } : {}),
        };
        if (this.turn.dangling) this.absorb = { text: this.turn.interimText, until: now + TIMING.absorbMs };
        this.dropTurn();
        this.prelude = null;

        if (this.held) {
            const h = this.held;
            h.text = tailOf(joinSpeech(h.text, ask.text), MAX_QUESTION_CHARS);
            if (h.merged) h.merged = tailOf(joinSpeech(h.merged, ask.text), MAX_QUESTION_CHARS);
            h.touchedAt = now;
            h.confidence = Math.max(h.confidence, ask.confidence);
            this.report({ name: 'auto_answer_decision', questionId: h.id, action: 'merged', reason });
            this.serveHeld();
            return;
        }
        if (this.canAskNow(ask)) { this.send(ask); return; }
        this.held = ask;
        this.report({ name: 'auto_answer_decision', questionId: ask.id, action: 'held', reason });
        this.log(`held (${reason}): an answer is running`);
        this.scheduleServe(TIMING.holdPollMs);
    }

    // ── answering ────────────────────────────────────────────────────────────

    /** Whether an answer this engine knows about is still running. */
    private streaming(): boolean {
        const live = this.live;
        if (!live) return false;
        const now = this.clock.now();
        const active = this.host.answerStreamActive?.();
        if (active) {
            // The answer engine stamps its cooldown when the run starts.
            if (!live.seenStreaming) { live.seenStreaming = true; if (this.lastAsked && live.kind === 'auto') this.lastAsked.at = Math.max(this.lastAsked.at, Math.min(now, live.at + 300)); }
            return true;
        }
        const starting = !live.seenStreaming && !live.settled && now - live.at < live.graceMs;
        if (!starting) this.live = null;
        return starting;
    }

    /** The answer engine silently drops a similar question for 3 s after the last one. */
    private cooledDown(text: string): boolean {
        const last = this.lastAsked;
        if (!last || this.clock.now() - last.at >= TIMING.sameQuestionCooldownMs) return true;
        return Math.max(coverage(text, last.text), coverage(last.text, text)) < 0.45;
    }

    private canAskNow(ask: Ask): boolean {
        return !this.streaming() && this.host.engineAccepting() && this.cooledDown(ask.merged ?? ask.text);
    }

    /** Whether the waiting question may take the place of our own running answer. */
    private mayReplace(ask: Ask): boolean {
        if (this.live?.kind !== 'auto' || !this.streaming()) return false;
        const now = this.clock.now();
        if (!this.cooledDown(ask.merged ?? ask.text) || now - this.live.at < 1000) return false;
        if (ask.merged && this.userSpokeAt < this.live.at) return true;
        const waited = now - ask.at;
        const reading = now - this.userSpokeAt < TIMING.readingWindowMs;
        return waited >= (reading ? TIMING.supersedeWhileReadingMs : TIMING.supersedeAfterMs);
    }

    private scheduleServe(ms: number): void {
        this.clear('holdTimer');
        this.holdTimer = this.later(ms, () => { this.holdTimer = null; this.serveHeld(); });
    }

    private serveHeld(): void {
        const ask = this.held;
        if (!ask) return;
        const now = this.clock.now();
        if (now - ask.touchedAt > TIMING.holdTtlMs) {
            this.report({ name: 'auto_answer_decision', questionId: ask.id, action: 'expired', reason: 'hold_ttl' });
            this.log('a held question expired');
            this.held = null;
            return;
        }
        // Words still coming in may belong to the waiting question.
        const hearingMore = this.judging !== null || (!this.turn.empty && this.settledKey === null && now - this.turn.changedAt < TIMING.quietMs);
        const settling = hearingMore && now - ask.touchedAt < TIMING.talkingCapMs;
        if (!settling && (this.canAskNow(ask) || this.mayReplace(ask))) {
            this.held = null;
            this.send({ ...ask, source: 'held' });
            return;
        }
        this.scheduleServe(TIMING.holdPollMs);
    }

    private send(ask: Ask): void {
        const now = this.clock.now();
        // The rest of a question the user is already answering goes out alone when it can stand alone.
        const userStarted = this.lastAsked !== null && this.userSpokeAt > this.lastAsked.at;
        const text = ask.merged && !(userStarted && readTurn(ask.text).kind === 'ask') ? ask.merged : ask.text;
        const snapshot = this.host.speculativeSnapshot?.();
        // The same words are the same question, whoever started the draft.
        const reuseSpeculative = !!snapshot?.text && textKey(snapshot.text) === textKey(text);
        const live: LiveAnswer = { kind: 'auto', at: now, seenStreaming: false, settled: false, graceMs: START_GRACE_MS };
        this.live = live;
        this.lastAsked = { text, at: now, auto: true };
        const entry = { text, at: now };
        this.answered.push(entry);
        this.sendFeedback('kept');
        this.report({ name: 'auto_answer_decision', questionId: ask.id, action: 'auto', reason: ask.reason, endpointSource: ask.source, waitedMs: now - ask.at, prefetched: reuseSpeculative });
        this.feedback = { id: ask.id, timer: this.later(TIMING.feedbackMs, () => this.sendFeedback('kept')) };
        this.log(`answering (${ask.reason}, ${ask.source}, ${wordsOf(text).length} words, prefetched ${reuseSpeculative})`);
        this.host.logContent?.('answering', text);

        const failed = (): void => this.safely(() => {
            if (this.live !== live) return;
            this.live = null;
            this.answered = this.answered.filter((a) => a !== entry);
            if (ask.tries > 0 || this.held || !this.enter()) return;
            this.held = { ...ask, tries: ask.tries + 1, at: this.clock.now(), touchedAt: this.clock.now() };
            this.scheduleServe(1000);
        });
        const generation = ++this.candidateGeneration;
        try {
            this.host.noteCandidate?.(ask.id, generation);
            const run = this.host.dispatch({
                id: ask.id, text, confidence: ask.confidence, answerability: ask.confidence, dialogueAct: ask.act,
                isFollowUp: ask.followUp, endpointSource: ask.source, candidateGeneration: generation,
            }, { reuseSpeculative });
            Promise.resolve(run).then(() => { live.settled = true; }, failed);
        } catch { failed(); }
    }

    /** The answer gets a head start while the turn is confirmed or judged. */
    private prefetch(text: string): void {
        if (!this.host.prefetchAnswer || !text || this.held || this.streaming() || !this.host.engineAccepting()) return;
        const key = textKey(text);
        if (key === this.prefetchedKey || this.prefetches >= 3 || this.alreadyAnswered(text) || this.echoesUser(text)) return;
        this.prefetchedKey = key;
        this.prefetches += 1;
        this.host.noteCandidate?.(this.turnId, this.candidateGeneration);
        this.host.prefetchAnswer(this.turnId, text);
    }

    private mayPrefetch(rule: RuleVerdict): boolean {
        return !!this.host.prefetchAnswer && rule.complete && !isListeningMode(this.thresholds);
    }

    private warm(): void {
        const text = this.turn.text();
        if (wordsOf(text).length >= 4) this.host.warmQuery?.(text);
    }

    // ── what the words relate to ─────────────────────────────────────────────

    /** The question, with the set-up spoken just before it when it needs that to make sense. */
    private questionText(text: string, rule: RuleVerdict): string {
        const lead = this.freshPrelude();
        if (!lead) return text;
        const leans = wordsOf(text).length <= 14 && /\b(?:that|this|it|them|those|these|they|there|one)\b/i.test(text);
        return lead.scenario || rule.act === 'directive' || rule.followUp || leans
            ? tailOf(joinSpeech(lead.text, text), MAX_QUESTION_CHARS) : text;
    }

    private freshPrelude(): { text: string; at: number; scenario: boolean } | null {
        const p = this.prelude;
        if (!p) return null;
        const from = this.turn.empty ? this.clock.now() : this.turn.startedAt;
        if (from - p.at > TIMING.preludeMs || this.userSpokeAt > p.at) return null;
        return p;
    }

    /** "…and what you learned from it", said right after the question was dispatched. */
    private belongsToLastQuestion(text: string, rule: RuleVerdict): boolean {
        const last = this.lastAsked;
        if (!last?.auto || this.userSpokeAt > last.at) return false;
        if (!this.extendsDispatched && this.turn.startedAt - last.at > TIMING.continuationMs) return false;
        if (this.extendsDispatched) return true;
        if (wordsOf(text).length < 3 || (rule.kind === 'drop' && rule.reason !== 'statement')) return false;
        if (rule.kind === 'ask') return true;
        const punctuated = this.turn.punctuationSource !== 'unavailable';
        return continuesPrevious(punctuated ? text : text.charAt(0).toUpperCase() + text.slice(1));
    }

    /** A detail added to a question that is still waiting ("It should handle ten thousand users"). */
    private belongsToHeld(text: string, rule: RuleVerdict): boolean {
        return this.held !== null && this.turn.startedAt - this.held.touchedAt <= TIMING.continuationMs
            && wordsOf(text).length >= 3 && (rule.kind !== 'drop' || rule.reason === 'statement') && continuesPrevious(text);
    }

    private alreadyAnswered(text: string): boolean {
        const now = this.clock.now();
        this.answered = this.answered.filter((a) => now - a.at <= TIMING.repeatMs);
        const key = textKey(text);
        const words = wordsOf(text).length;
        return this.answered.some((a) => {
            const other = textKey(a.text);
            if (words < 4) return key === other && now - a.at < 3000;
            if (` ${other} `.includes(` ${key} `)) return true;
            return coverage(text, a.text) >= 0.85 && coverage(a.text, text) >= 0.85 && speculativeQuestionSimilarity(text, a.text) >= 0.8;
        });
    }

    /**
     * The user's own words coming back on the call's audio. The opposite case,
     * the interviewer picked up by the mic, looks the same except that the
     * mic's copy does not start first, so the user must have started earlier.
     */
    private echoesUser(text: string): boolean {
        if (wordsOf(text).length < 4) return false;
        const lines = this.userLines.filter((l) => l.startAt + ECHO_LEAD_MS <= this.turn.startedAt).map((l) => l.text);
        return lines.length > 0 && isCoveredByLive(text, lines, 0.8);
    }

    private recentTurns(): Array<{ role: string; text: string }> {
        try { return (this.host.recentTurns() ?? []).map((t) => ({ role: String(t.role), text: String(t.text ?? '') })); } catch { return []; }
    }

    // ── bookkeeping ──────────────────────────────────────────────────────────

    /** Follows the meeting. False, with nothing left pending, when there is nothing to do here. */
    private enter(): boolean {
        const generation = this.host.meetingGeneration();
        if (generation !== this.generation) {
            if (this.generation !== -1) this.reset();
            this.generation = generation;
        }
        if (this.host.isMeetingActive() && this.host.isEnabled()) return true;
        this.dropTurn();
        this.dropHeld();
        return false;
    }

    private reset(): void {
        this.sendFeedback('kept');
        this.dropTurn();
        this.dropHeld();
        this.clear('idleTimer');
        this.prelude = null;
        this.absorb = null;
        this.endpoint = null;
        this.batchHintAt = -Infinity;
        this.speaking = false;
        this.live = null;
        this.lastAsked = null;
        this.answered = [];
        this.presses.clear();
        this.userLines = [];
        this.userSpokeAt = -Infinity;
        this.micBleed.reset();
    }

    private dropTurn(): void {
        this.clear('evalTimer');
        this.clear('prefetchTimer');
        this.abortJudge();
        this.turn.clear();
        this.settledKey = null;
        this.waitedKey = null;
        this.ask = null;
        this.extendsDispatched = false;
    }

    private dropHeld(): void { this.held = null; this.clear('holdTimer'); }

    private abortJudge(): void {
        const run = this.judging;
        this.judging = null;
        run?.controller.abort();
    }

    private sendFeedback(feedback: 'kept' | 'superseded'): void {
        const open = this.feedback;
        if (!open) return;
        this.feedback = null;
        this.clock.clearTimeout(open.timer);
        this.report({ name: 'auto_answer_feedback', questionId: open.id, feedback });
    }

    /** Runs later only if the meeting it was set in is still the one running. */
    private later(ms: number, fn: () => void): unknown {
        const generation = this.generation;
        return this.clock.setTimeout(() => this.safely(() => {
            if (this.enter() && this.generation === generation) fn();
        }), ms);
    }

    private clear(name: 'evalTimer' | 'prefetchTimer' | 'holdTimer' | 'idleTimer'): void {
        if (this[name] !== null) this.clock.clearTimeout(this[name]);
        this[name] = null;
    }

    private report(event: { name: string } & Record<string, string | number | boolean>): void {
        try {
            const full: AutoAnswerTelemetryEvent = { meetingGeneration: this.generation, ...event };
            this.host.telemetry?.(full);
        } catch { /* counting never stops an answer */ }
    }

    private log(line: string): void {
        try { this.host.log?.(`[AutoAnswer] ${line}`); } catch { /* logging never stops an answer */ }
    }

    /** The host calls in from audio callbacks: nothing here may throw back. */
    private safely(fn: () => void): void {
        try { fn(); } catch (error) {
            this.log(`internal error: ${error instanceof Error ? error.name : 'unknown'}`);
        }
    }
}
