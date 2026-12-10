// electron/premium/autoAnswer.ts is the app's side of the Auto Answer boundary:
// a contract and a loader. The private premium module wins when it is checked
// out; otherwise the engine in electron/intelligence/autoAnswer runs, for
// everyone, sharing nothing; an inert stand-in is the last resort. These tests
// pin all three: the choice, the core module's access, and that every stand-in
// call is safe and offers exactly what the real modules do.
//
// No platform branches on either side of the boundary; the premium module's own
// macOS / Windows choices are tested in premium/electron/autoAnswer/__tests__.
//
// Run: npm run build:electron && node --test electron/services/__tests__/AutoAnswerPremiumBoundary2026_11_13.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const B = require(path.join(root, 'dist-electron/electron/premium/autoAnswer.js'));
const noPremium = () => { throw new Error("Cannot find module '../../premium/electron/autoAnswer'"); };
const core = B.loadAutoAnswerPremium(noPremium);
const premiumIndex = path.join(root, 'dist-electron/premium/electron/autoAnswer/index.js');
const premiumBuilt = fs.existsSync(premiumIndex) ? false : 'premium not checked out or not built';

test('without premium: the core engine runs, for everyone, and shares nothing', async () => {
  const m = B.loadAutoAnswerPremium(noPremium);
  assert.equal(m.available, true);
  assert.notEqual(m, B.UNAVAILABLE_AUTO_ANSWER);
  // No licence, no trial, no agreement; and an old agreement still uploads nothing.
  for (const proOrTrial of [true, false]) for (const consent of [null, undefined, { version: 99, grantedAt: new Date().toISOString() }]) {
    assert.deepEqual(m.autoAnswerAccess({ proOrTrial, consent }), { allowed: true, basis: 'local', uploads: false });
  }
  // The parts that would send or store anything are the stand-in's no-ops.
  for (const k of ['createTrainingUploader', 'offerTrainingMeeting', 'setTrainingMeetingSink', 'createUsageTelemetry', 'createModelInstaller', 'createSavingsLedger']) {
    assert.equal(m[k], B.UNAVAILABLE_AUTO_ANSWER[k], k);
  }
  // Its decider is the LLM judge, untouched.
  const controller = new AbortController();
  const seen = [];
  const decider = m.createDecider({ platform: 'win32', env: {}, isPackaged: true, installedModelDir: () => null, llmJudge: async (...a) => { seen.push(a); return 'raw'; } });
  const req = { candidate: 'x' };
  decider.warmUp();
  assert.equal(await decider.judgeCandidate(req, controller.signal), 'raw');
  assert.deepEqual(seen, [[req, controller.signal]]);
  decider.dispose();
});

test('core: offers exactly the contract the stand-in does', () => {
  assert.deepEqual(Object.keys(core).sort(), Object.keys(B.UNAVAILABLE_AUTO_ANSWER).sort());
  for (const [k, v] of Object.entries(B.UNAVAILABLE_AUTO_ANSWER)) assert.equal(typeof core[k], typeof v, k);
  const idle = { isEnabled: () => false, isMeetingActive: () => false, meetingGeneration: () => 0, engineAccepting: () => true, recentTurns: () => [], dispatch: async () => {} };
  const engine = core.createEngine(idle, { autoThreshold: 0.94, offerThreshold: 0.75, speculationThreshold: 0.88 });
  for (const k of Object.keys(B.UNAVAILABLE_AUTO_ANSWER.createEngine({}, {}))) assert.equal(typeof engine[k], 'function', k);
});

test('core: a local speech end is the end of the words only for recognisers that stream them', () => {
  for (const p of ['natively', 'deepgram', 'soniox', 'qwen', 'elevenlabs', 'nvidia_nim', 'google']) assert.equal(core.acceptsLocalSpeechEndHint(p), true, p);
  for (const p of ['groq', 'openai', 'azure', 'ibmwatson', 'local-whisper', 'apple-speech', '', undefined]) assert.equal(core.acceptsLocalSpeechEndHint(p), false, String(p));
});

test('the stand-in refuses, never allows', () => {
  const m = B.UNAVAILABLE_AUTO_ANSWER;
  assert.equal(m.available, false);
  for (const proOrTrial of [true, false]) {
    const a = m.autoAnswerAccess({ proOrTrial, consent: { version: 1, grantedAt: new Date().toISOString() } });
    assert.deepEqual(a, { allowed: false, basis: 'none', uploads: false, error: 'auto_answer_unavailable' });
  }
});

test('the stand-in: every object main.ts builds is safe to call', async () => {
  const m = B.UNAVAILABLE_AUTO_ANSWER;
  const engine = m.createEngine({}, {});
  for (const k of ['setThresholds', 'onMeetingStart', 'onModeChanged', 'onMeetingStop', 'onEngineIdle', 'onProviderEndpoint',
    'onLocalSpeechEnd', 'onLocalSpeechStart', 'onManualAnswerStarted', 'onManualPressOutcome']) assert.equal(engine[k](), undefined, k);
  assert.equal(engine.ingest({ speaker: 'interviewer', text: 'what is a closure?', timestamp: 1, final: true }), undefined);

  const usage = m.createUsageTelemetry({ sink() { throw new Error('no rows without premium'); }, mode: () => null, answerModel: () => null });
  usage.meetingStarted(); usage.observe({ name: 'auto_answer_dispatched', meetingGeneration: 1 }); usage.answerShown(); usage.meetingEnded();

  const decider = m.createDecider({ platform: 'darwin', env: {}, isPackaged: true, installedModelDir: () => null, llmJudge: async () => 'x' });
  assert.equal(await decider.judgeCandidate({}), null);

  const installer = m.createModelInstaller({ bundledDir: '', installRoot: '', platform: 'win32', arch: 'x64', release: '10.0.26100', credential: () => null, apiBase: '' });
  assert.deepEqual(installer.status(), { state: 'unsupported' });
  assert.deepEqual(await installer.install(), { state: 'unsupported' });
  assert.equal(installer.installedDir(), null);

  const s = m.createSavingsLedger({ file: null }).summary();
  assert.equal(s.installedAt, null);
  assert.equal(s.after, null);
  assert.equal(s.projection, null);

  const up = m.createTrainingUploader({});
  up.meetingStarted(); up.noteAutoAnswerRan(); up.start(); up.stop(); up.withdraw();
  await up.flush();
  assert.equal(up.requestDeletion, undefined, 'no delete-shared-data call (removed 2026-11-14)');
  assert.equal(m.acceptsLocalSpeechEndHint('soniox'), false);
  m.offerTrainingMeeting({ meetingId: 'm', startTime: 0, durationMs: 0, mode: null, transcript: [] });
});

test('a module that loads but is not the real one is treated as absent', () => {
  assert.equal(B.loadAutoAnswerPremium(() => ({})).autoAnswerAccess({}).basis, 'local');
  assert.equal(B.loadAutoAnswerPremium(() => null).autoAnswerAccess({}).basis, 'local');
});

test('with premium: the real module loads and offers exactly the contract the stand-in does', { skip: premiumBuilt }, () => {
  const real = B.loadAutoAnswerPremium(() => require(premiumIndex));
  assert.equal(real.available, true);
  assert.notEqual(real, B.UNAVAILABLE_AUTO_ANSWER);
  assert.deepEqual(Object.keys(real).sort(), Object.keys(B.UNAVAILABLE_AUTO_ANSWER).sort());
  for (const [k, v] of Object.entries(B.UNAVAILABLE_AUTO_ANSWER)) assert.equal(typeof real[k], typeof v, k);
  // Same access rules the app enforced before the move (autoAnswerAccess.ts).
  assert.equal(real.autoAnswerAccess({ proOrTrial: true, consent: null }).allowed, true);
  assert.equal(real.autoAnswerAccess({ proOrTrial: false, consent: null }).error, 'auto_answer_access_required');
});

test('main.ts reaches Auto Answer only through the loader', () => {
  const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
  const ipc = fs.readFileSync(path.join(root, 'electron/ipcHandlers.ts'), 'utf8');
  for (const src of [main, ipc]) {
    assert.doesNotMatch(src, /(?:from|require\()\s*['"][./]*(?:intelligence\/autoAnswer|premium\/electron\/autoAnswer)/);
  }
  assert.match(main, /from "\.\/premium\/autoAnswer"/);
});

test('the app bundle itself carries the core engine, in a build without premium too', () => {
  // main.js is one bundle: a path left for run time would resolve from the
  // wrong folder there, and Auto Answer would silently be the stand-in.
  const main = fs.readFileSync(path.join(root, 'dist-electron/electron/main.js'), 'utf8');
  assert.match(main, /CoreAutoAnswerEngine = class|class _?CoreAutoAnswerEngine/);
  assert.doesNotMatch(main, /require\(["'](?:\.\.\/)+premium\/autoAnswer["']\)/);
});

test('on by default: only a saved false turns it off', () => {
  const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
  const settings = fs.readFileSync(path.join(root, 'src/components/SettingsOverlay.tsx'), 'utf8');
  assert.match(main, /settingsManager\.get\('autoAnswerEnabled'\) \?\? true/);
  assert.match(settings, /\[autoAnswerEnabled, setAutoAnswerEnabled\] = useState\(true\)/);
  // No card, sharing row or upgrade stands between a core install and the switch.
  assert.match(settings, /basis !== 'local' && !autoAnswerIntroSeen\(\)/);
  assert.match(settings, /basis !== 'none' && autoAnswerAccess\.basis !== 'local' \? \(/);
});

test('the core engine has nothing to agree to: consent is never recorded for it', () => {
  const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
  const body = main.slice(main.indexOf('public setAutoAnswerTrainingConsent('), main.indexOf('public setAutoAnswerEnabled('));
  const refuse = body.indexOf("basis === 'local') return false");
  assert.ok(refuse > 0 && refuse < body.indexOf(".set('autoAnswerTrainingConsent'"));
});
