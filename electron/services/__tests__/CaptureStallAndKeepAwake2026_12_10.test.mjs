// A capture that goes quiet mid-meeting without an error is rebuilt; the
// display stays awake while a meeting runs; a failed "screenshot and answer"
// says so. Clocks and platform injected.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const dist = (p) => path.join(REPO, 'dist-electron/electron', p);
const { CaptureStallMonitor, CAPTURE_STALL_MS } = require(dist('audio/captureStall.js'));
const { MeetingKeepAwake } = require(dist('services/meeting/keepAwake.js'));
const { describeScreenshotFailure } = require(dist('services/pageCaptureFallback.js'));

function rig() {
  let now = 1_000_000;
  let timer = null;
  const stalls = [];
  const m = new CaptureStallMonitor((ms) => stalls.push(ms), {
    now: () => now,
    setInterval: (fn, ms) => (timer = { fn, ms }),
    clearInterval: (t) => { if (timer === t) timer = null; },
  });
  /** Time passes; `chunks` arrive every 100 ms, as both captures send them. */
  const run = (ms, { chunks }) => {
    const end = now + ms;
    let nextTick = now + (timer?.ms ?? Infinity);
    while (now < end) {
      now += 100;
      if (chunks) m.noteChunk(now);
      if (timer && now >= nextTick) { nextTick = now + timer.ms; timer.fn(); }
    }
  };
  return { m, stalls, run, sleep: (ms) => { now += ms; timer?.fn(); }, running: () => timer !== null };
}

describe('a capture that stops sending', () => {
  test('is reported once, about 15 s after its last chunk', () => {
    const r = rig();
    r.m.start();
    r.run(60_000, { chunks: true });
    assert.deepEqual(r.stalls, []);
    r.run(CAPTURE_STALL_MS - 1_000, { chunks: false });
    assert.deepEqual(r.stalls, []);
    r.run(5_000, { chunks: false });
    assert.equal(r.stalls.length, 1);
    assert.ok(r.stalls[0] >= CAPTURE_STALL_MS && r.stalls[0] < CAPTURE_STALL_MS + 3_100);
    r.run(60_000, { chunks: false });
    assert.equal(r.stalls.length, 1);
    assert.equal(r.running(), false);
  });

  test('never for one that has sent nothing yet (the start-up watchdog has that)', () => {
    const r = rig();
    r.m.start();
    r.run(120_000, { chunks: false });
    assert.deepEqual(r.stalls, []);
  });

  test('not after the computer slept: waking restarts capture itself', () => {
    const r = rig();
    r.m.start();
    r.run(10_000, { chunks: true });
    r.sleep(3_600_000);
    assert.deepEqual(r.stalls, []);
    r.run(CAPTURE_STALL_MS + 4_000, { chunks: false });
    assert.equal(r.stalls.length, 1, 'but a stream that stays dead after waking is');
  });

  test('not once stopped', () => {
    const r = rig();
    r.m.start();
    r.run(10_000, { chunks: true });
    r.m.stop();
    r.run(60_000, { chunks: false });
    assert.deepEqual(r.stalls, []);
  });

  test('main: both captures use it, through the recovery their errors already have', () => {
    const main = fs.readFileSync(path.join(REPO, 'electron/main.ts'), 'utf8');
    for (const [fn, next] of [['private wireSystemCapture(', 'private wireMicCapture('], ['private wireMicCapture(', 'setupMicRecoveryHandler();']]) {
      const body = main.slice(main.indexOf(fn), main.indexOf(next, main.indexOf(fn) + 10));
      assert.match(body, /new CaptureStallMonitor\(/);
      assert.match(body, /stall\.start\(\)/);
      assert.match(body, /stall\.stop\(\)/);
      assert.match(body, /stall\.noteChunk\(now\)/);
      assert.match(body, /capture\.emit\('error'/);
    }
  });
});

describe('awake during a meeting', () => {
  const blocker = () => {
    const on = new Map();
    let id = 0;
    return { on, start: (t) => { on.set(++id, t); return id; }, stop: (i) => on.delete(i), isStarted: (i) => on.has(i) };
  };
  test('one blocker for the meeting, gone with it, on either platform', () => {
    const b = blocker();
    const k = new MeetingKeepAwake(b);
    k.set(false);
    assert.equal(b.on.size, 0);
    k.set(true);
    k.set(true);
    assert.deepEqual([...b.on.values()], ['prevent-display-sleep']);
    k.set(false);
    k.set(false);
    assert.equal(b.on.size, 0);
    k.set(true);
    assert.equal(b.on.size, 1);
  });
  test('a blocker that throws never breaks a meeting', () => {
    const k = new MeetingKeepAwake({ start: () => { throw new Error('no'); }, stop() {}, isStarted: () => false });
    assert.doesNotThrow(() => { k.set(true); k.set(false); });
  });
  test('main: it follows every change of isMeetingActive', () => {
    const main = fs.readFileSync(path.join(REPO, 'electron/main.ts'), 'utf8');
    for (const v of ['true', 'false']) {
      const sets = main.match(new RegExp(`this\\.isMeetingActive = ${v};\\n\\s*this\\.keepAwake\\.set\\(${v}\\);`, 'g')) ?? [];
      const all = main.match(new RegExp(`this\\.isMeetingActive = ${v};`, 'g')) ?? [];
      assert.ok(all.length > 0);
      assert.equal(sets.length, all.length);
    }
  });
});

describe('screenshot and answer that could not take the screenshot', () => {
  test('says so, with the right advice for each platform', () => {
    const mac = describeScreenshotFailure(new Error('Failed to capture screen'), 'darwin');
    const win = describeScreenshotFailure(new Error('Failed to capture screen'), 'win32');
    assert.match(mac.label, /failed/i);
    assert.match(mac.detail, /Screen Recording/);
    assert.match(win.detail, /Protected/);
    assert.doesNotMatch(win.detail, /Screen Recording/);
    assert.equal(describeScreenshotFailure(undefined, 'win32').reason, 'unknown');
  });

  test('the overlay reads the new screenshot before its first await', () => {
    const ui = fs.readFileSync(path.join(REPO, 'src/components/NativelyInterface.tsx'), 'utf8');
    const body = ui.slice(ui.indexOf('const handleWhatToSay = async'));
    const read = body.indexOf('pendingCaptureRef.current');
    assert.ok(read > 0 && read < body.indexOf('await '));
  });
});
