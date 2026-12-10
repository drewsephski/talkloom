/**
 * The Auto Answer that ships with the source: the engine, its rules and judge
 * prompt, for every install, with no licence and no account.
 *
 * Loaded through electron/premium/autoAnswer.ts, which prefers the private
 * premium module when that is checked out. What this module does NOT have stays
 * inert (the stand-in's own no-ops): the paid on-device model and its download,
 * the savings card, usage rows, and transcript sharing. Nothing here uploads
 * speech: access always says `uploads: false`, and there is no uploader.
 *
 * No platform branches: macOS and Windows differ only in what feeds it.
 */
// Types only: a build without premium/ leaves every '../premium/' path it meets
// at run time unresolved (scripts/build-electron.js, NATIVELY_CORE_SMOKE).
import type {
    AutoAnswerAccess, AutoAnswerDecider, AutoAnswerDeciderOptions, AutoAnswerEngineHost, AutoAnswerPremium, AutoAnswerThresholds,
} from '../../premium/autoAnswer';
import { CoreAutoAnswerEngine } from './engine';
import { buildJudgePrompt } from './judge';
import { acceptsLocalSpeechEndHint } from './sttHints';

export { CoreAutoAnswerEngine, type AutoAnswerClock } from './engine';
export { buildJudgePrompt, parseJudgeVerdict, type JudgeRequest, type JudgeVerdict } from './judge';
export { decideAfterJudge, isListeningMode, TIMING } from './policy';
export { continuesPrevious, looksUnfinished, readTurn, type RuleContext, type RuleVerdict } from './rules';
export { acceptsLocalSpeechEndHint } from './sttHints';

/** `inert` is the loader's stand-in: what the core module does not do, it does nothing for. */
export const createCoreAutoAnswer = (inert: AutoAnswerPremium): AutoAnswerPremium => Object.freeze({
    ...inert,
    available: true,
    createEngine: (host: AutoAnswerEngineHost, thresholds: AutoAnswerThresholds) => new CoreAutoAnswerEngine(host, thresholds),
    buildJudgePrompt,
    acceptsLocalSpeechEndHint,
    autoAnswerAccess: (): AutoAnswerAccess => ({ allowed: true, basis: 'local', uploads: false }),
    createDecider: (o: AutoAnswerDeciderOptions): AutoAnswerDecider => ({
        judgeCandidate: (req, signal) => o.llmJudge(req, signal),
        warmUp: () => { /* no model to load */ },
        dispose: () => { /* nothing held */ },
    }),
});
