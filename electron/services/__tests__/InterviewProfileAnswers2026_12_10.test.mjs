// The interview profile in the prompts that are really sent (Settings ›
// Interview, 2026-12-10). Each path runs through the real engine or the real
// IPC handler with a stand-in model that records what it received, so a path
// that stops passing the profile on fails here. Everything is made up.
//
// No platform branches: prompts, the scope policy and IPC are the same code on
// macOS and Windows.
import { test, describe, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { askDirectAssist, askEngine, askTyped, handlers, launcherEvent, load, loadIpc, picker, quiet, stealth, whole } from './interviewProfileHarness.mjs';

quiet();
loadIpc();
const runtime = load('services/interviewProfile/runtime.js');
const { buildV3Prompt } = load('context-intelligence/orchestration/engine-bridge.js');
const { clearConversationState } = load('context-intelligence/question/conversation-state-store.js');
const DENY = 'NATIVELY_DENY_PROVIDER_SCOPES';
const V3 = 'NATIVELY_CONTEXT_INTELLIGENCE_V3';

const FACT = 'Quillfeather';
const STYLE = /# How the user wants to answer/;
const DATA = /<user_context source="interview_profile">/;
const blank = { interview: '', meeting: '', sales: '', negotiation: '', presentation: '', custom: '' };
const call = (channel, ...args) => handlers.get(`interview-profile:${channel}`)(launcherEvent, ...args);

async function useProfile(patch = {}) {
  await call('delete-all');
  const saved = await call('update', {
    enabled: true, sessionType: 'interview',
    resume: `Sam Rivera, senior engineer. At Northwind Parcel I built ${FACT}, the delivery tracking service, on Kafka.`,
    notes: 'Late alerts went from 9% to 2% after I split the consumers by region.',
    sessionContext: { type: 'interview', text: 'Backend role at Fernhill Systems. Event-driven design.' },
    voice: { samples: ['So the short version is, the queue fell over on Mondays.'], phrases: [], avoidPhrases: ['circle the wagons'] },
    ...patch,
  });
  assert.equal(saved.ok, true, saved.error);
}
const wipe = () => runtime.wipeInterviewProfileMemory();

beforeEach(async () => { delete process.env[DENY]; process.env[V3] = '1'; clearConversationState(); await useProfile(); });
after(() => { setImmediate(() => process.exit(process.exitCode ?? 0)); });

const QUESTION = 'Tell me about a service you built and what it changed.';
const seedAnswer = (session) => session.addAssistantMessage?.('I built a tracking service and it made alerts much faster for the whole team.');

/** Every way an answer is made. `style`: whether the user says the result aloud. */
const PATHS = [
  ['automatic answers and Cmd+1', { style: true, ask: async () => (await askEngine({ question: QUESTION })).captured }],
  ['answers prepared ahead (speculative)', { style: true, ask: async () => (await askEngine({ question: QUESTION, run: (e) => e.runWhatShouldISay(QUESTION, 0.9, undefined, { speculative: true, skipCooldown: true }) })).captured }],
  ['a screenshot press (Cmd+Enter, Cmd+Shift+Enter)', { style: true, ask: async () => (await askEngine({ question: QUESTION, run: (e) => e.runWhatShouldISay(QUESTION, 0.9, ['/nowhere/shot.png'], { skipCooldown: true }) })).captured }],
  ['Cmd+1 on the older prompt', { style: true, before: () => { process.env[V3] = '0'; }, ask: async () => (await askEngine({ question: QUESTION })).captured }],
  ['a manual question', { style: true, ask: async () => (await askEngine({ question: QUESTION, run: (e) => e.runManualAnswer(QUESTION) })).captured }],
  ['a manual question on the older prompt', { style: true, before: () => { process.env[V3] = '0'; }, ask: async () => (await askEngine({ question: QUESTION, run: (e) => e.runManualAnswer(QUESTION) })).captured }],
  ['typed in the overlay', { style: true, ask: async () => (await askTyped({ question: QUESTION })).captured }],
  ['typed in the overlay, older prompt', { style: true, before: () => { process.env[V3] = '0'; }, ask: async () => (await askTyped({ question: QUESTION })).captured }],
  ['typed in the main window', { style: false, ask: async () => (await askTyped({ question: QUESTION, surface: 'chat' })).captured }],
  ['Direct Assist', { style: true, ask: async () => (await askDirectAssist({ question: QUESTION })).requests.map((r) => ({ user: JSON.stringify(r) })) }],
];
/** Each ask is the first of its conversation: the app remembers earlier turns, and that is not what is compared here. */
const sentBy = async (path) => { path.before?.(); clearConversationState(); const calls = await path.ask(); assert.ok(calls.length > 0, 'the model was asked'); return calls.map(whole).join('\n====\n'); };

describe('every path carries the profile', () => {
  for (const [name, path] of PATHS) {
    test(name, async () => {
      const sent = await sentBy(path);
      assert.ok(sent.includes(FACT), 'the résumé');
      assert.ok(sent.includes('Fernhill Systems'), 'the job');
      assert.equal(STYLE.test(sent), path.style, 'the answer style');
    });
  }

  test('the profile is in the user message as fenced data, and the question is still last', async () => {
    const [sent] = (await askEngine({ question: QUESTION })).captured;
    assert.ok(!sent.system.includes(FACT));
    const prompt = `${sent.context}\n${sent.user}`;
    assert.match(prompt, DATA);
    assert.ok(prompt.indexOf(FACT) < prompt.lastIndexOf('Tell me about a service'));
  });

  test('the other person asks, the user answers', async () => {
    const [sent] = (await askEngine({ question: QUESTION, transcript: [{ speaker: 'system', text: 'Thanks for joining us today.' }, { speaker: 'user', text: 'Happy to be here, I read about your platform.' }] })).captured;
    const text = whole(sent);
    const said = (words) => text.split('\n').find((line) => line.includes(words)) ?? '';
    assert.doesNotMatch(said('Thanks for joining us today'), /^\W*(me|user)\b/i);
    assert.match(said('Happy to be here'), /\b(me|user)\b/i);
    assert.match(text, /the interviewer; the user is the candidate/);
  });
});

describe('reworking an answer and asking back', () => {
  const rework = () => askEngine({ run: async (engine, session) => { seedAnswer(session); return engine.runFollowUp('expand', 'give an example'); }, transcript: [{ speaker: 'system', text: QUESTION }] });
  const clarify = () => askEngine({ run: (engine) => engine.runClarify(), transcript: [{ speaker: 'system', text: 'How would you scale it?' }] });
  test('a follow-up gets a short profile and the true-facts rule', async () => {
    const { captured } = await rework();
    assert.ok(captured.length > 0);
    const sent = captured.map(whole).join('\n');
    assert.ok(sent.includes(FACT));
    assert.match(sent, /TRUE FACTS ONLY/);
    assert.doesNotMatch(sent, STYLE, 'no length of our own against "shorter"');
  });
  test('clarify knows the role', async () => {
    const { captured } = await clarify();
    assert.ok(captured.length > 0);
    assert.ok(captured.map(whole).join('\n').includes('Fernhill Systems'));
  });
  for (const [name, run] of [['a follow-up', rework], ['clarify', clarify]]) {
    test(`${name}: switched off is as if it did not exist, and privacy is kept`, async () => {
      await call('update', { enabled: false });
      const off = (await run()).captured;
      await wipe();
      assert.deepEqual(off, (await run()).captured);
      await useProfile();
      process.env[DENY] = 'profile_history';
      assert.ok(!(await run()).captured.map(whole).join('\n').includes(FACT));
    });
  }
});

/** Run-to-run noise that has nothing to do with the profile: clock times and request ids. */
const steady = (text) => text.replace(/\d{1,2}:\d{2}(:\d{2})?( ?[AP]M)?/gi, 'TIME').replace(/da-\d+/g, 'ID');

describe('switched off', () => {
  for (const [name, path] of PATHS) {
    test(`${name}: the same prompt, byte for byte, as with no profile at all`, async () => {
      await call('update', { enabled: false });
      const off = await sentBy(path);
      await wipe();
      const never = await sentBy(path);
      assert.equal(steady(off), steady(never));
      assert.doesNotMatch(off, STYLE);
      assert.ok(!off.includes(FACT));
    });
  }
});

describe('"Profile history" not shared with AI providers', () => {
  for (const [name, path] of PATHS) {
    test(`${name}: no profile text leaves; the style alone does`, async () => {
      process.env[DENY] = 'profile_history';
      const sent = await sentBy(path);
      for (const secret of [FACT, 'Fernhill', 'Late alerts', 'fell over on Mondays', 'circle the wagons']) assert.ok(!sent.includes(secret), `LEAK: ${secret}`);
      assert.equal(STYLE.test(sent), path.style);
    });
  }
  test('the preview says so, and shows none of it', async () => {
    process.env[DENY] = 'profile_history';
    const preview = await call('preview');
    assert.equal(preview.withheld, 'privacy');
    assert.ok(!preview.text.includes(FACT));
  });
});

describe('an empty profile', () => {
  beforeEach(async () => { await call('delete-all'); });
  test('still answers in the interview style, with nothing claimed to be a profile', async () => {
    const sent = whole((await askEngine({ question: QUESTION })).captured[0]);
    assert.match(sent, STYLE);
    assert.match(sent, /TRUE FACTS ONLY/);
    assert.doesNotMatch(sent, DATA);
  });
  test('the session type changes who the user is', async () => {
    await call('update', { sessionType: 'sales' });
    assert.match(whole((await askEngine({ question: QUESTION })).captured[0]), /The user is the seller/);
  });
});

describe('composed with modes and code (V3)', () => {
  let n = 0;
  const turn = (over = {}) => {
    n += 1;
    return buildV3Prompt({ surface: 'what-to-answer', question: QUESTION, modeTemplateType: 'general', requestId: `ip-${n}`, requestSequence: n, scope: { userId: 'local', sessionId: `ip-${n}` }, ...over });
  };
  test('General: the profile, the style, and the audit says profile data went out', async () => {
    const r = await turn();
    assert.match(r.user, DATA);
    assert.match(r.user, STYLE);
    assert.ok(r.packedDataScopes.includes('profile_history'));
  });
  for (const modeTemplateType of ['sales', 'technical-interview', 'team-meet', 'looking-for-work']) {
    test(`${modeTemplateType}: the mode says how to answer, the profile is data`, async () => {
      const r = await turn({ modeTemplateType });
      assert.ok(r.user.includes(FACT));
      assert.doesNotMatch(`${r.system}\n${r.user}`, STYLE);
    });
  }
  test('a coding question keeps the app\'s coding contract, untouched', async () => {
    const question = 'Write a function that reverses a linked list in Python.';
    const withProfile = await turn({ question, codingTask: true });
    await wipe();
    const without = await turn({ question, codingTask: true });
    assert.equal(withProfile.user, without.user);
    assert.equal(withProfile.system, without.system);
  });
  test('withheld by the privacy setting is recorded', async () => {
    process.env[DENY] = 'profile_history';
    const r = await turn();
    assert.ok(r.withheldDataScopes.includes('profile_history'));
    assert.ok(!r.packedDataScopes.includes('profile_history'));
  });
  test('the fixed part of the prompt does not change with the profile, so it can be cached', async () => {
    const a = await turn();
    await call('update', { resume: 'Another résumé altogether.' });
    const b = await turn();
    assert.equal(a.system, b.system);
  });
});

describe('the finished answer is left as the model said it', () => {
  const GROUNDED = `I built ${FACT} at Northwind Parcel, the service that tracks every delivery. Late alerts were at nine percent, so I split the consumers by region, and that took us down to two percent.`;
  test('a first-person answer from the profile is not cut or rewritten', async () => {
    const { returned, captured } = await askEngine({ question: QUESTION, reply: GROUNDED });
    assert.equal(returned.trim(), GROUNDED);
    assert.equal(captured.length, 1, 'no repair pass asked the model again');
  });
  test('typed: the same', async () => {
    const { answer, captured } = await askTyped({ question: QUESTION, reply: GROUNDED });
    assert.equal(answer.trim(), GROUNDED);
    assert.equal(captured.length, 1);
  });
  test('the private cue stays on its own last line', async () => {
    const reply = `${GROUNDED}\n\n[Add: your team size]`;
    assert.equal((await askEngine({ question: QUESTION, reply })).returned.trim(), reply);
    assert.equal((await askTyped({ question: QUESTION, reply })).answer.trim(), reply);
  });
  test('someone who built an assistant may say so', async () => {
    await useProfile({ notes: 'I built Wren, an AI assistant for warehouse staff.' });
    const reply = 'I built Wren, an AI assistant for warehouse staff, and it answers about two hundred stock questions a day.';
    assert.equal((await askEngine({ question: 'What did you build last?', reply })).returned.trim(), reply);
  });
});

describe('who may read it', () => {
  test('only the main window; the overlay and anything else is refused, and changes nothing', async () => {
    const channels = [...handlers.keys()].filter((c) => c.startsWith('interview-profile:'));
    assert.equal(channels.length, 11);
    for (const channel of channels) {
      for (const sender of [{ id: 7 }, undefined]) {
        const result = await handlers.get(channel)({ sender }, { resume: 'hijack' });
        assert.deepEqual(result, { ok: false, error: 'Not available here.' }, channel);
      }
    }
    assert.ok((await call('get')).profile.resume.includes(FACT));
  });
  test('the preview is what an answer carries', async () => {
    const preview = await call('preview');
    assert.equal(preview.ok, true);
    const sent = whole((await askEngine({ question: QUESTION })).captured[0]);
    for (const part of preview.text.split('\n\n')) assert.ok(sent.includes(part), part.slice(0, 60));
  });
  test('erased from memory, answers go out without it until it is opened again', async () => {
    await wipe();
    assert.ok(!whole((await askEngine({ question: QUESTION })).captured[0]).includes(FACT));
    clearConversationState();
    assert.ok((await call('get')).profile.resume.includes(FACT));
    assert.ok(whole((await askEngine({ question: QUESTION })).captured[0]).includes(FACT));
  });
});

describe('from a file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'résumé files '));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (name, data) => { picker.file = path.join(dir, name); fs.writeFileSync(picker.file, data); };
  const LINE = 'Sam Rivera built Quillfeather';
  const docx = async () => {
    const JSZip = createRequire(import.meta.url)('jszip');
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${LINE}</w:t></w:r></w:p></w:body></w:document>`);
    return zip.generateAsync({ type: 'nodebuffer' });
  };
  const pdf = () => {
    const stream = `BT /F1 12 Tf 72 720 Td (${LINE}) Tj ET`;
    const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
    let out = '%PDF-1.4\n';
    const at = objects.map((body, i) => { const offset = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return offset; });
    const xref = out.length;
    out += `xref\n0 6\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
    return Buffer.from(out, 'latin1');
  };
  for (const [name, make] of [['cv.txt', () => LINE], ['cv.md', () => `# CV\n${LINE}`], ['cv.docx', docx], ['cv.pdf', pdf]]) {
    test(`${name} becomes text for the box`, async () => {
      put(name, await make());
      const file = await call('read-file', 'document');
      assert.equal(file.ok, true, file.error);
      assert.equal(file.name, name);
      assert.ok(file.text.includes(LINE), file.text);
      assert.doesNotMatch(file.text, /\[Page \d+\]/);
    });
  }
  test('cancelled is nothing; an unreadable file is a plain sentence', async () => {
    picker.file = null;
    assert.equal(await call('read-file', 'document'), null);
    put('broken.pdf', 'not a pdf');
    const broken = await call('read-file', 'document');
    assert.equal(broken.ok, false);
    assert.match(broken.error, /paste the text instead/);
  });
  test('a Menace export is read as it is, and one far too large is not read', async () => {
    put('menace.json', '{"schema":"menace-personal-context/v1"}');
    assert.equal((await call('read-file', 'json')).text, '{"schema":"menace-personal-context/v1"}');
    put('huge.json', 'x'.repeat(800_001));
    assert.match((await call('read-file', 'json')).error, /too large/);
  });
  test('no file window opens while Undetectable is on', async () => {
    put('cv.txt', LINE);
    const before = picker.opened;
    stealth.on = true;
    try { assert.match((await call('read-file', 'document')).error, /Undetectable/); } finally { stealth.on = false; }
    assert.equal(picker.opened, before);
  });
});
