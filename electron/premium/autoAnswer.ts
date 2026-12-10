/**
 * Auto Answer's contract, and the one place it is loaded.
 *
 * Two implementations: the private premium submodule (premium/electron/autoAnswer:
 * its own engine, the on-device decision model and its paid download, the
 * savings card, usage rows and transcript sharing), and the core module in this
 * repository (electron/intelligence/autoAnswer: the engine and the LLM judge).
 * loadAutoAnswerPremium() takes premium when it is checked out and core
 * otherwise. main.ts, ipcHandlers.ts, preload.ts and MeetingPersistence.ts only
 * see the structural types here.
 *
 * The core module needs no licence and never uploads anything: its access basis
 * is 'local' and its uploader does nothing. The inert stand-in below is only
 * for the case that neither module loads. Nothing here branches on the platform.
 *
 * premium/electron/autoAnswer/index.ts declares its export as
 * AutoAnswerPremium, so `npm run typecheck:premium` fails when the two drift.
 */
import type { TranscriptSegment } from '../SessionTracker';
import type { TranscriptTurn } from '../llm/transcriptCleaner';
import type { UsageEventInput } from '../services/UsageOutbox';
import type { resolveAutoAnswerThresholds } from '../context-intelligence/policies/mode-policy-registry';

export type AutoAnswerThresholds = ReturnType<typeof resolveAutoAnswerThresholds>;

// ─── Access ──────────────────────────────────────────────────────────────────

export interface TrainingConsent {
    version: number;
    grantedAt: string;
}

export type AutoAnswerAccess =
    | { allowed: true; basis: 'pro'; uploads: boolean }
    | { allowed: true; basis: 'sharing'; uploads: true }
    /** The core module: this install's own Auto Answer, no licence, nothing uploaded. */
    | { allowed: true; basis: 'local'; uploads: false }
    | { allowed: false; basis: 'none'; uploads: false; error: 'auto_answer_access_required' | 'auto_answer_unavailable' };

// ─── Engine ──────────────────────────────────────────────────────────────────

/** The question the engine hands to the answer pipeline (IntelligenceEngine.runAutoAnswer). */
export interface AutoAnswerQuestion {
    id: string;
    text: string;
    confidence: number;
    answerability: number;
    dialogueAct: string;
    isFollowUp: boolean;
    endpointSource?: string;
    candidateGeneration: number;
}

/** auto_answer_* events: enums and numbers, never text. Only the fields the app reads are named. */
export interface AutoAnswerTelemetryEvent {
    name: string;
    meetingGeneration: number;
    provider?: string;
}

/** The judge's request: built and read only by the module that made it. */
export type AutoAnswerJudgeRequest = object;

export interface AutoAnswerEngineHost {
    isEnabled(): boolean;
    isMeetingActive(): boolean;
    meetingGeneration(): number;
    engineAccepting(): boolean;
    answerStreamActive?(): boolean;
    recentTurns(): TranscriptTurn[];
    dispatch(question: AutoAnswerQuestion, options: { reuseSpeculative: boolean }): void | Promise<unknown>;
    cancelAutomaticAnswer?(reason: 'user_barge_in'): boolean;
    judgeCandidate?(req: AutoAnswerJudgeRequest, signal?: AbortSignal): Promise<string | null>;
    noteCandidate?(questionId: string, candidateGeneration: number): void;
    speculativeSnapshot?(): { questionId: string | null; text: string | null };
    prefetchAnswer?(questionId: string, text: string): void;
    warmQuery?(text: string): void;
    modeName?(): string | null;
    userName?(): string | null;
    telemetry?(event: AutoAnswerTelemetryEvent): void;
    log?(line: string): void;
    logContent?(label: string, text: string): void;
}

export interface AutoAnswerEngine {
    setThresholds(t: AutoAnswerThresholds): void;
    onMeetingStart(): void;
    /** The meeting's mode changed: drop speech held under the old mode (F-CTX-03). */
    onModeChanged(): void;
    onMeetingStop(): void;
    onEngineIdle(): void;
    onProviderEndpoint(): void;
    onLocalSpeechEnd(): void;
    /** A stop from a provider whose final follows it (REST, local): a hint for that final, not an endpoint (F-LAT-07). */
    onLocalSpeechEndBeforeFinal(): void;
    onLocalSpeechStart(): void;
    /**
     * `answersHeardSpeech`: a What-to-Answer press, which answers the interviewer
     * speech heard so far. Returns the press number for onManualPressOutcome.
     */
    onManualAnswerStarted(options?: { answersHeardSpeech?: boolean }): number | void;
    /** How that press ended. `answered` false hands the speech it took back to Auto Answer. */
    onManualPressOutcome(press: number, answered: boolean): void;
    ingest(segment: TranscriptSegment): void;
}

// ─── Usage telemetry (one row per meeting, counts and labels only) ───────────

export interface AutoAnswerUsageDeps {
    sink(row: UsageEventInput): void;
    mode(): string | null;
    answerModel(): { provider?: string; model?: string } | null;
}

export interface AutoAnswerUsage {
    meetingStarted(): void;
    meetingEnded(): void;
    observe(event: AutoAnswerTelemetryEvent): void;
    answerShown(): void;
    stopAwaitingAnswer(): void;
}

// ─── On-device decision model ────────────────────────────────────────────────

export interface AutoAnswerDeciderTelemetry {
    name: string;
    decisionMode: string;
    decisionBackend: string;
    escalated: boolean;
}

export interface AutoAnswerDeciderOptions {
    platform: NodeJS.Platform;
    env: Record<string, string | undefined>;
    isPackaged: boolean;
    installedModelDir: () => string | null;
    llmJudge(req: AutoAnswerJudgeRequest, signal?: AbortSignal): Promise<string | null>;
    telemetry?(event: AutoAnswerDeciderTelemetry): void;
}

export interface AutoAnswerDecider {
    judgeCandidate(req: AutoAnswerJudgeRequest, signal?: AbortSignal): Promise<string | null>;
    warmUp(): void;
    dispose(): void;
}

export type AutoAnswerModelCredential =
    | { kind: 'api_key'; key: string }
    | { kind: 'pro'; key: string; provider: 'dodo' | 'gumroad' };

/** The Settings card's install state (mirrored for the renderer in src/types/electron.d.ts). */
export type AutoAnswerModelInstall =
    | { state: 'unsupported' }
    | { state: 'not_entitled' }
    | { state: 'available'; variant: string; bytes: number }
    | { state: 'downloading'; variant: string; received: number; total: number }
    | { state: 'installed'; variant: string; version: string; dir: string }
    | { state: 'error'; variant: string; error: string; retryable: boolean };

export interface AutoAnswerModelInstallerDeps {
    /** resources/models/auto-answer-decider: the shipped manifest + tokenizer. */
    bundledDir: string;
    /** <userData>/models/auto-answer-decider */
    installRoot: string;
    /** process.platform / process.arch / os.release(): premium picks the graph. */
    platform: NodeJS.Platform;
    arch: string;
    release: string;
    credential(): AutoAnswerModelCredential | null;
    apiBase: string;
    log?: { info?(m: string): void; warn?(m: string): void };
}

export interface AutoAnswerModelInstaller {
    installedDir(): string | null;
    status(): AutoAnswerModelInstall;
    install(onProgress?: (s: AutoAnswerModelInstall) => void, signal?: AbortSignal): Promise<AutoAnswerModelInstall>;
    remove(): void;
}

export interface AutoAnswerModelSavings {
    installedAt: string | null;
    before: { days: number; judgeCalls: number; tokens: number; usd: number };
    after: { days: number; moments: number; local: number; judged: number; tokensSaved: number; usdSaved: number; tokensSpent: number; usdSpent: number } | null;
    projection: { localShare: number; judgeCallsSaved: number; tokensSaved: number; usdSaved: number } | null;
    reference: { model: string; inPerM: number; outPerM: number; outTokensPerCall: number; charsPerToken: number };
}

export interface AutoAnswerSavingsLedger {
    recordJudgeCall(promptChars: number): void;
    recordLocalDecision(): void;
    markInstalled(): void;
    markRemoved(): void;
    flush(): void;
    summary(): AutoAnswerModelSavings;
}

// ─── Transcript sharing ──────────────────────────────────────────────────────

export interface TrainingOfferedMeeting {
    meetingId: string;
    startTime: number;
    durationMs: number;
    mode: string | null;
    transcript: Array<{ speaker: string; text: string; timestamp: number; final?: boolean }>;
    knownNames?: string[];
}

export interface TrainingUploaderDeps {
    dir: string;
    apiBase: () => string;
    installId: () => string | undefined;
    callerHeaders: () => Promise<Record<string, string>>;
    appVersion: string;
    platform: string;
    access: () => { allowed: boolean; basis: 'pro' | 'sharing' | 'local' | 'none'; uploads: boolean };
    consent: () => TrainingConsent | null | undefined;
}

export interface TrainingUploader {
    meetingStarted(): void;
    noteAutoAnswerRan(): void;
    offerMeeting(m: TrainingOfferedMeeting): void;
    start(): void;
    stop(): void;
    flush(): Promise<void>;
    withdraw(): void;
}

// ─── The module ──────────────────────────────────────────────────────────────

export interface AutoAnswerPremium {
    /** False only in the stand-in below. */
    readonly available: boolean;
    createEngine(host: AutoAnswerEngineHost, thresholds: AutoAnswerThresholds): AutoAnswerEngine;
    createUsageTelemetry(deps: AutoAnswerUsageDeps): AutoAnswerUsage;
    buildJudgePrompt(req: AutoAnswerJudgeRequest): string;
    acceptsLocalSpeechEndHint(sttProvider: string): boolean;
    autoAnswerAccess(input: { proOrTrial: boolean; consent: unknown }): AutoAnswerAccess;
    newTrainingConsent(now?: Date): TrainingConsent;
    createDecider(o: AutoAnswerDeciderOptions): AutoAnswerDecider;
    createModelInstaller(deps: AutoAnswerModelInstallerDeps): AutoAnswerModelInstaller;
    createSavingsLedger(o: { file: string | null }): AutoAnswerSavingsLedger;
    createTrainingUploader(deps: TrainingUploaderDeps): TrainingUploader;
    setTrainingMeetingSink(fn: ((m: TrainingOfferedMeeting) => void) | null): void;
    offerTrainingMeeting(m: TrainingOfferedMeeting): void;
}

// ─── Stand-in: does nothing (last resort, and the core module's inert parts) ──

const noop = (): void => { /* not part of this build */ };

export const UNAVAILABLE_AUTO_ANSWER: AutoAnswerPremium = Object.freeze({
    available: false,
    createEngine: (): AutoAnswerEngine => ({
        setThresholds: noop, onMeetingStart: noop, onModeChanged: noop, onMeetingStop: noop, onEngineIdle: noop,
        onProviderEndpoint: noop, onLocalSpeechEnd: noop, onLocalSpeechEndBeforeFinal: noop, onLocalSpeechStart: noop,
        onManualAnswerStarted: noop, onManualPressOutcome: noop, ingest: noop,
    }),
    createUsageTelemetry: (): AutoAnswerUsage => ({
        meetingStarted: noop, meetingEnded: noop, observe: noop, answerShown: noop, stopAwaitingAnswer: noop,
    }),
    buildJudgePrompt: () => '',
    acceptsLocalSpeechEndHint: () => false,
    autoAnswerAccess: (): AutoAnswerAccess => ({ allowed: false, basis: 'none', uploads: false, error: 'auto_answer_unavailable' }),
    newTrainingConsent: (now: Date = new Date()): TrainingConsent => ({ version: 1, grantedAt: now.toISOString() }),
    createDecider: (): AutoAnswerDecider => ({ judgeCandidate: async () => null, warmUp: noop, dispose: noop }),
    createModelInstaller: (): AutoAnswerModelInstaller => ({
        installedDir: () => null,
        status: () => ({ state: 'unsupported' }),
        install: async () => ({ state: 'unsupported' }),
        remove: noop,
    }),
    createSavingsLedger: (): AutoAnswerSavingsLedger => ({
        recordJudgeCall: noop, recordLocalDecision: noop, markInstalled: noop, markRemoved: noop, flush: noop,
        summary: () => ({
            installedAt: null,
            before: { days: 7, judgeCalls: 0, tokens: 0, usd: 0 },
            after: null,
            projection: null,
            reference: { model: '', inPerM: 0, outPerM: 0, outTokensPerCall: 0, charsPerToken: 4 },
        }),
    }),
    createTrainingUploader: (): TrainingUploader => ({
        meetingStarted: noop, noteAutoAnswerRan: noop, offerMeeting: noop, start: noop, stop: noop,
        flush: async () => { /* nothing to send */ }, withdraw: noop,
    }),
    setTrainingMeetingSink: noop,
    offerTrainingMeeting: noop,
});

let loaded: AutoAnswerPremium | null = null;

type PremiumModule = { autoAnswerPremium?: AutoAnswerPremium } | null;
type CoreModule = { createCoreAutoAnswer(inert: AutoAnswerPremium): AutoAnswerPremium };

/**
 * The premium Auto Answer module when it is checked out, else the core one,
 * else the stand-in. Loaded once. `load` stands in for the premium require in
 * tests; production uses the bundled one (esbuild inlines premium/ when it is
 * there). The premium require stays written inside its try: that is what lets
 * esbuild build without premium/.
 */
export function loadAutoAnswerPremium(load?: () => unknown): AutoAnswerPremium {
    if (loaded && !load) return loaded;
    let mod: AutoAnswerPremium | null = null;
    try {
        const m = (load ? load() : require('../../premium/electron/autoAnswer')) as PremiumModule;
        if (m?.autoAnswerPremium?.available) mod = m.autoAnswerPremium;
    } catch { /* no premium/ in this build: the core module below */ }
    if (!mod) {
        try {
            mod = (require('../intelligence/autoAnswer') as CoreModule).createCoreAutoAnswer(UNAVAILABLE_AUTO_ANSWER);
        } catch (error) {
            console.warn('[AutoAnswer] could not load: it is off in this run.', (error as Error)?.message);
        }
    }
    const result = mod ?? UNAVAILABLE_AUTO_ANSWER;
    if (!load) loaded = result;
    return result;
}
