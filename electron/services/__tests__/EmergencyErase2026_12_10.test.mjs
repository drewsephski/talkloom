// Emergency erase (Cmd/Ctrl+Shift+E): the running session is forgotten, what
// was saved before it is not. The real state machine, file sweep, database and
// keybind manager, with electron stubbed and a throwaway userData folder.
//   ELECTRON_RUN_AS_NODE=1 npx electron --test <this file>
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const dist = (p) => path.join(REPO, 'dist-electron/electron', p);
const { EmergencyErase, UNDO_MS, sessionFolders, eraseSessionFiles } = require(dist('services/meeting/emergencyErase.js'));

function rig({ hide } = {}) {
  const log = [];
  let timer = null;
  const e = new EmergencyErase({
    hide: () => { log.push('hide'); hide?.(); },
    restore: () => log.push('restore'),
    erase: () => log.push('erase'),
    setTimeout: (fn, ms) => { timer = { fn, ms }; return timer; },
    clearTimeout: (t) => { if (timer === t) timer = null; },
  });
  return { e, log, fire: () => { const t = timer; timer = null; t?.fn(); }, timer: () => timer };
}

describe('the press', () => {
  test('hides at once, erases after the undo time, exactly once', () => {
    const r = rig();
    r.e.press();
    assert.deepEqual(r.log, ['hide']);
    assert.equal(r.timer().ms, UNDO_MS);
    assert.equal(r.e.active, true);
    r.fire();
    assert.deepEqual(r.log, ['hide', 'erase']);
    r.e.finish();
    r.e.press();
    assert.deepEqual(r.log, ['hide', 'erase'], 'nothing runs twice');
  });

  test('Show/Hide in time brings everything back, and the shortcut works again after', () => {
    const r = rig();
    assert.equal(r.e.undo(), false, 'nothing to undo');
    r.e.press();
    assert.equal(r.e.undo(), true);
    assert.equal(r.e.active, false);
    assert.equal(r.timer(), null, 'the erase is called off');
    r.e.press();
    r.fire();
    assert.deepEqual(r.log, ['hide', 'restore', 'hide', 'erase']);
    assert.equal(r.e.undo(), false, 'too late');
  });

  test('a held key (Windows repeats it) is one press', () => {
    const r = rig();
    for (let i = 0; i < 20; i++) r.e.press();
    assert.deepEqual(r.log, ['hide']);
  });

  test('quitting inside the undo time erases now', () => {
    const r = rig();
    r.e.press();
    r.e.finish();
    assert.deepEqual(r.log, ['hide', 'erase']);
    assert.equal(r.timer(), null);
  });

  test('a window that cannot be hidden does not keep the session', () => {
    const r = rig({ hide: () => { throw new Error('window gone'); } });
    assert.throws(() => r.e.press());
    r.fire();
    assert.deepEqual(r.log, ['hide', 'erase']);
  });
});

describe('the files', () => {
  let root;
  before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'erase files ')); });
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  test('this session\'s pictures go, older ones and everything else stay', () => {
    const ud = path.join(root, 'User Data é');
    const tmp = path.join(root, 'temp');
    const dirs = sessionFolders(ud, tmp, path.join(root, 'logs', 'context-debug'));
    assert.equal(dirs.length, 6);
    const start = Date.now() - 60_000;
    const put = (file, at) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'x');
      fs.utimesSync(file, at / 1000, at / 1000);
      return file;
    };
    const fresh = dirs.map((d) => put(path.join(d, 'now 1.png'), start + 5_000));
    const old = dirs.map((d) => put(path.join(d, 'yesterday.png'), start - 86_400_000));
    const queuedOld = put(path.join(ud, 'screenshots', 'attached before the meeting.png'), start - 600_000);
    const settings = put(path.join(ud, 'settings.json'), start + 5_000);
    assert.deepEqual(eraseSessionFiles(dirs, [queuedOld, path.join(ud, 'never existed.png')], start), []);
    for (const f of [...fresh, queuedOld]) assert.equal(fs.existsSync(f), false, f);
    for (const f of [...old, settings]) assert.equal(fs.existsSync(f), true, f);
  });
});

describe('the database and the live meeting', () => {
  let userData;
  let DatabaseManager;
  let MeetingPersistence;
  const realLoad = Module._load;
  const SECRET = 'zebra-quartz-pineapple';
  before(() => {
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'erase-db-'));
    process.env.NATIVELY_TEST_USERDATA = userData;
    const stub = {
      app: { getPath: () => userData, isPackaged: false, isReady: () => true, getVersion: () => '0.0.0', on() {}, whenReady: () => Promise.resolve() },
      BrowserWindow: { getAllWindows: () => [] },
      safeStorage: { isEncryptionAvailable: () => false },
      shell: {}, ipcMain: { handle() {}, on() {} },
      Notification: class { static isSupported() { return false; } on() {} show() {} },
    };
    Module._load = function (request, ...rest) {
      if (request === 'electron') return stub;
      return realLoad.call(this, request, ...rest);
    };
    ({ DatabaseManager } = require(dist('db/DatabaseManager.js')));
    ({ MeetingPersistence } = require(dist('MeetingPersistence.js')));
  });
  after(() => {
    Module._load = realLoad;
    try { DatabaseManager.getInstance().close(); } catch { /* closed by the test */ }
    fs.rmSync(userData, { recursive: true, force: true });
  });

  test('the session leaves no row and no text on disk; a saved meeting keeps all of its own', () => {
    const db = DatabaseManager.getInstance();
    const start = Date.now() - 60_000;
    db.saveMeeting({
      id: 'saved-1', title: 'Last week', date: new Date(start - 7 * 86_400_000).toISOString(), duration: '2:00', summary: 'kept-summary',
      detailedSummary: { actionItems: [], keyPoints: [] }, transcript: [{ speaker: 'user', text: 'kept-line', timestamp: start - 7 * 86_400_000 }], usage: [], isProcessed: true,
    }, start - 7 * 86_400_000, 120_000);

    let lines = [];
    let usage = [];
    const session = {
      flushInterimTranscript() {}, getSessionStartTime: () => start, markMeetingStart() {},
      getMeetingMetadata: () => ({ title: 'Live' }), setUsageOverflowSink() {},
      getPersistableTranscript: () => lines, getPersistableUsage: () => usage, getFullSessionContext: () => '',
      reset() { lines = []; usage = []; },
    };
    const mp = new MeetingPersistence(session, {});
    const liveId = mp.beginLiveMeeting(start);
    for (let i = 0; i < 200; i++) lines.push({ speaker: 'interviewer', text: `${SECRET} question ${i}`, timestamp: start + i, origin: 'stt', final: true });
    usage.push({ type: 'assist', timestamp: start, question: 'q', answer: `${SECRET} answer` });
    assert.equal(mp.flushLiveMeeting('quit'), true);
    // Rewritten smaller and larger, as a running meeting is: freed pages count too.
    lines = lines.slice(0, 20);
    mp.flushLiveMeeting('quit');
    const bytes = () => ['natively.db', 'natively.db-wal'].map((f) => path.join(userData, f)).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'latin1')).join('');
    assert.ok(bytes().includes(SECRET), 'control: the text was on disk');

    const live = mp.discardLiveMeeting();
    assert.deepEqual(live, { meetingId: liveId, startedAt: start });
    assert.equal(mp.flushLiveMeeting('quit'), false, 'the quit that follows has nothing to write');
    db.eraseLiveSession(live.meetingId, live.startedAt);

    assert.equal(bytes().includes(SECRET), false, 'no trace in the file or its write-ahead log');
    const kept = db.getMeetingDetails('saved-1');
    assert.equal(kept.title, 'Last week');
    assert.equal(kept.transcript[0].text, 'kept-line');
    assert.equal(db.getRecentMeetings(10).some((m) => m.id === liveId), false);
  });

  test('the live search index drops its queue without a final flush', () => {
    const { LiveRAGIndexer } = require(dist('rag/LiveRAGIndexer.js'));
    const written = [];
    const store = new Proxy({}, { get: (_, k) => (...a) => { written.push([k, a]); return []; } });
    const ix = new LiveRAGIndexer(store, { isReady: () => false });
    ix.start('live-meeting-current');
    ix.feedSegments([{ speaker: 'interviewer', text: SECRET, timestamp: Date.now() }]);
    const before = written.length;
    ix.abandon();
    assert.equal(ix.isRunning?.() ?? false, false);
    assert.equal(written.length, before);
    assert.equal(JSON.stringify(Object.values(ix).filter(Array.isArray)).includes(SECRET), false);
  });
});

describe('the shortcut', () => {
  const ID = 'general:emergency-erase';
  const { DEFAULT_KEYBINDS } = require(dist('services/KeybindManager.js'));

  test('Cmd/Ctrl+Shift+E, global, and no other default uses it', () => {
    const kb = DEFAULT_KEYBINDS.find((k) => k.id === ID);
    assert.equal(kb.defaultAccelerator, 'CommandOrControl+Shift+E');
    assert.equal(kb.isGlobal, true);
    const taken = DEFAULT_KEYBINDS.filter((k) => k.accelerator && k.accelerator === kb.accelerator);
    assert.deepEqual(taken.map((k) => k.id), [ID]);
  });

  test('taken from other apps only while a meeting runs, on both platforms', () => {
    const { acceleratorToWin32Chord } = require(dist('services/winChord.js'));
    assert.ok(acceleratorToWin32Chord('CommandOrControl+Shift+E', ID), 'the Windows hook can hold it');
    const km = fs.readFileSync(path.join(REPO, 'electron/services/KeybindManager.ts'), 'utf8');
    const gate = km.slice(km.indexOf('shouldRegister('));
    assert.equal(gate.slice(0, 1200).includes(ID), false, 'no launcher-mode exception for it');
  });

  test('main: the quit path finishes an erase instead of saving, and Show/Hide undoes it', () => {
    const main = fs.readFileSync(path.join(REPO, 'electron/main.ts'), 'utf8');
    const flush = main.slice(main.indexOf('    flush: (endedBy) => {'));
    assert.ok(flush.indexOf('emergencyErase.finish()') < flush.indexOf('flushLiveMeeting(endedBy)'));
    assert.match(main, /emergencyErase\.active\) \{[^}]*'general:toggle-visibility'\) this\.emergencyErase\.undo\(\)/s);
  });
});
