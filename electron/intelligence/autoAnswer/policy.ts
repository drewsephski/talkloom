/**
 * Auto Answer's timings and its answer / stay quiet policy.
 *
 * The bias is deliberate: in an interview a question left unanswered costs more
 * than one answer too many, so doubt is settled towards answering anything
 * addressed to the user. Plain statements still stay quiet.
 */
import type { AutoAnswerThresholds } from '../../premium/autoAnswer';
import type { JudgeVerdict } from './judge';
import type { RuleVerdict } from './rules';

export const TIMING = {
    /** After a recogniser's end-of-turn event, or a local stop with the words already final. */
    endpointConfirmMs: 300,
    /** After a local stop while the last line is still being recognised. */
    danglingConfirmMs: 500,
    /** A final that arrived after the speech had already ended (REST and on-device recognisers). */
    batchFinalConfirmMs: 120,
    /** No signal at all: this long without new words ends the turn. */
    quietMs: 800,
    /** The same when the sentence stops on "and", "the", "for example…". */
    unfinishedMs: 1800,
    /** Head start for the answer inside the quiet window. */
    prefetchAfterMs: 300,
    /** A clear ask is judged by now, however much the recogniser keeps touching it up. */
    hardCapMs: 2500,
    /** …and by now even while the person keeps talking after it. */
    talkingCapMs: 10_000,
    /** A local "speaking" edge with no new words stops holding the turn open after this. */
    speakingGraceMs: 3000,
    judgeDeadlineMs: 1200,
    /** How long the judge's "not finished" waits for the rest. */
    judgeWaitMs: 2000,
    /** A speech-end signal still speaks for a final this much later. */
    batchHintMs: 15_000,
    endpointHintMs: 700,
    /** While a question waits for the answer on screen. */
    holdPollMs: 250,
    holdTtlMs: 60_000,
    /** A new question replaces our own running answer after waiting this long… */
    supersedeAfterMs: 4000,
    /** …or this long when the user is reading that answer aloud. */
    supersedeWhileReadingMs: 8000,
    readingWindowMs: 1500,
    /** Words that follow a dispatched question this soon still belong to it. */
    continuationMs: 3000,
    /** IntelligenceEngine ignores a similar question for 3 s after the last one. */
    sameQuestionCooldownMs: 3100,
    /** The same question again within this window is already on screen. */
    repeatMs: 25_000,
    /** The finished line of speech that was already answered from its interim. */
    absorbMs: 8000,
    /** Words from earlier in the same monologue still explain the question after it. */
    preludeMs: 12_000,
    /** A manual press this soon after an automatic answer replaces it. */
    feedbackMs: 20_000,
    pressTtlMs: 60_000,
} as const;

/** Lectures and seminars: most questions there are not for the user. */
export function isListeningMode(t: AutoAnswerThresholds): boolean {
    return t.autoThreshold >= 0.95;
}

/** Enough of an ask to answer when the judge has nothing useful to say. */
const CUE_WITHOUT_JUDGE = 0.35;
const CUE_WITHOUT_JUDGE_LISTENING = 0.9;
/** A "no" below this is not a decision. */
const CONFIDENT_NO = 0.6;
const LISTENING_YES = 0.8;

export type JudgeOutcome = { kind: 'verdict'; verdict: JudgeVerdict } | { kind: 'timeout' | 'error' | 'unparseable' | 'none' };

export interface Decision { action: 'answer' | 'silent' | 'wait'; confidence: number; reason: string; }

export function decideAfterJudge(rule: RuleVerdict, outcome: JudgeOutcome, listening: boolean): Decision {
    const floor = listening ? CUE_WITHOUT_JUDGE_LISTENING : CUE_WITHOUT_JUDGE;
    const fallback = (why: string): Decision => rule.cue >= floor
        ? { action: 'answer', confidence: Math.max(0.5, rule.cue), reason: why }
        : { action: 'silent', confidence: 1 - rule.cue, reason: why };

    if (outcome.kind !== 'verdict') return fallback(`judge_${outcome.kind}`);
    const v = outcome.verdict;
    if (!v.complete && !rule.complete) return { action: 'wait', confidence: v.confidence, reason: 'judge_unfinished' };
    if (v.answer) {
        if (listening && v.confidence < LISTENING_YES) return { action: 'silent', confidence: v.confidence, reason: 'judge_weak_yes' };
        return { action: 'answer', confidence: Math.max(0.5, v.confidence), reason: 'judge_yes' };
    }
    if (v.confidence >= CONFIDENT_NO) return { action: 'silent', confidence: v.confidence, reason: 'judge_no' };
    return fallback('judge_unsure');
}
