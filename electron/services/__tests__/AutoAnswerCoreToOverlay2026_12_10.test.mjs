// From the interviewer's words to the events the overlay renders: the core Auto
// Answer engine (as loadAutoAnswerPremium hands it out) driving the real
// compiled IntelligenceEngine, with only the model stream faked.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../dist-electron/electron');
const { IntelligenceEngine } = require(path.join(dist, 'IntelligenceEngine.js'));
const { SessionTracker } = require(path.join(dist, 'SessionTracker.js'));
const { loadAutoAnswerPremium } = require(path.join(dist, 'premium/autoAnswer.js'));
const autoAnswerPremium = loadAutoAnswerPremium(() => null); // the core one, whatever is checked out

const QUESTION = 'Why did you choose PostgreSQL over the alternatives for this service?';
const ANSWER = 'I picked PostgreSQL for the ecosystem and the tooling around it, and because the team already knew it well.';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, ms = 8000) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) return false; await wait(20); }
  return true;
}

/** `replies[n]` is what the model streams on its nth call: text, '' or an Error. The last repeats. */
function rig({ replies = [ANSWER], firstTokenMs = 50, realPlanner = false, judge } = {}) {
  const session = new SessionTracker();
  const answers = new IntelligenceEngine({ setNegotiationCoachingHandler() {} }, session);
  answers.lastTriggerTime = 0;
  const calls = [];
  answers.whatToAnswerLLM = {
    async *generateStream() {
      const reply = replies[Math.min(calls.length, replies.length - 1)];
      calls.push(Date.now());
      await wait(firstTokenMs);
      if (reply instanceof Error) throw reply;
      for (const part of reply.match(/.{1,40}/gs) ?? []) { yield part; await wait(5); }
    },
  };
  if (!realPlanner) answers.planSuggestionTrigger = async () => ({ kind: 'answer', reason: 'answerable_question', confidence: 0.9 });
  const finals = []; const tokens = []; const errors = []; const dispatched = [];
  answers.on('suggested_answer', (answer, question) => finals.push({ answer, question, at: Date.now() }));
  answers.on('suggested_answer_token', (token) => tokens.push({ token, at: Date.now() }));
  answers.on('error', (e) => errors.push(e));
  // The same wiring as main.ts.
  const auto = autoAnswerPremium.createEngine({
    isEnabled: () => true, isMeetingActive: () => true, meetingGeneration: () => 1,
    engineAccepting: () => answers.canAutoAnswer(),
    answerStreamActive: () => answers.isAnswerStreaming(),
    recentTurns: () => [],
    dispatch: (question, { reuseSpeculative }) => {
      dispatched.push({ text: question.text, reuseSpeculative });
      return answers.runAutoAnswer(question, { reuseSpeculative, context: session.getFormattedContext(120) }).catch(() => {});
    },
    cancelAutomaticAnswer: (reason) => answers.cancelAutomaticAnswer(reason),
    noteCandidate: (id, gen) => answers.noteAutoAnswerCandidate(id, gen),
    speculativeSnapshot: () => answers.getSpeculativeSnapshot(),
    prefetchAnswer: (id, text) => answers.prefetchAutoAnswer(id, text),
    ...(judge ? { judgeCandidate: judge } : {}),
  }, { autoThreshold: 0.94, offerThreshold: 0.75, speculationThreshold: 0.88 });
  answers.on('mode_changed', (mode) => { if (mode === 'idle') auto.onEngineIdle(); });
  const say = (speaker, text) => {
    const segment = { speaker, text, timestamp: Date.now(), final: true, confidence: 1, origin: 'stt', sttProvider: 'deepgram', punctuationSource: 'provider_final' };
    session.handleTranscript(segment);
    auto.ingest(segment);
  };
  return { auto, answers, session, finals, tokens, errors, dispatched, calls, say, end: () => { auto.onMeetingStop(); answers.reset(); } };
}

describe('the interviewer asks, the overlay gets an answer', () => {
  test('one question: one answer, streamed, from one model call', async () => {
    const r = rig();
    r.say('interviewer', QUESTION);
    r.auto.onProviderEndpoint();
    assert.ok(await until(() => r.finals.length === 1), 'nothing reached the overlay');
    assert.equal(r.finals[0].answer, ANSWER);
    assert.equal(r.finals[0].question, QUESTION);
    assert.equal(r.tokens.map((t) => t.token).join(''), ANSWER);
    assert.equal(r.dispatched[0].reuseSpeculative, true, 'the draft started while confirming is the answer');
    assert.equal(r.calls.length, 1, 'and it is not generated twice');
    r.end();
  });

  test('the head start is real: with a slow model the first words come sooner than confirm + model', async () => {
    const r = rig({ firstTokenMs: 1000 });
    const t0 = Date.now();
    r.say('interviewer', QUESTION);                      // no endpoint: the 800 ms quiet window
    assert.ok(await until(() => r.tokens.length > 0));
    const first = r.tokens[0].at - t0;
    assert.ok(first < 1700, `first words after ${first} ms`); // 800 + 1000 without the prefetch
    r.end();
  });

  test('the real planner lets an unpunctuated imperative through', async () => {
    const r = rig({ realPlanner: true });
    r.say('interviewer', 'Tell me about a time you disagreed with your manager.');
    assert.ok(await until(() => r.finals.length === 1, 15_000), 'the planner swallowed it');
    r.end();
  });

  for (const [name, replies] of [
    ['finishes with nothing to say', ['Nothing actionable right now.', ANSWER]],
    ['fails', [new Error('provider 500'), ANSWER]],
  ]) {
    test(`a draft that ${name} does not cost the user the answer`, async () => {
      const r = rig({ replies, firstTokenMs: 700 });
      r.say('interviewer', QUESTION);
      r.auto.onProviderEndpoint();
      assert.ok(await until(() => r.finals.some((f) => f.answer === ANSWER)), `finals: ${JSON.stringify(r.finals)}`);
      assert.equal(r.finals.filter((f) => f.answer === ANSWER).length, 1);
      r.end();
    });
  }

  test('a draft that comes back empty says so (the stream\'s own retry needs the real provider)', async () => {
    const r = rig({ replies: [''], firstTokenMs: 700 });
    r.say('interviewer', QUESTION);
    r.auto.onProviderEndpoint();
    assert.ok(await until(() => r.finals.length === 1), 'silence');
    assert.match(r.finals[0].answer, /No answer came back/);
    r.end();
  });

  test('a second question asked while the first is being answered is answered too', async () => {
    const r = rig({ replies: [ANSWER.repeat(40), 'I left because the team was moving to another city and I wanted to stay here.'] });
    r.say('interviewer', QUESTION);
    r.auto.onProviderEndpoint();
    assert.ok(await until(() => r.tokens.length > 3));
    r.say('user', 'So we had a small team at the time and I ran the evaluation.');
    await wait(100);
    r.say('interviewer', 'And why did you leave your last company?');
    r.auto.onProviderEndpoint();
    assert.ok(await until(() => r.finals.length === 2, 12_000), `${r.finals.length} answers`);
    assert.equal(r.finals[0].question, QUESTION);
    assert.match(r.finals[1].question, /leave your last company/);
    r.end();
  });

  test('small talk and a busy notice produce nothing, not even a hidden model call', async () => {
    const r = rig();
    r.say('interviewer', 'Hi, how are you?');
    await wait(1000);
    r.say('interviewer', 'One second, let me share my screen.');
    await wait(1200);
    assert.equal(r.calls.length, 0);
    assert.equal(r.finals.length, 0);
    r.end();
  });
});
