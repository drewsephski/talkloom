// A Core Audio tap that hears nothing because macOS is still asking for, or was
// never given, the System Audio Recording grant (audio/silentTap.ts), and when
// that question is asked ahead of the first meeting.
//
// Run: node scripts/build-electron.js && ELECTRON_RUN_AS_NODE=1 npx electron --test electron/audio/__tests__/SilentTap2026_12_10.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const { SilentTapWatch, SILENT_TAP_TICK_MS } = require(path.join(root, 'dist-electron/electron/audio/silentTap.js'));
const { shouldAskForSystemAudio } = require(path.join(root, 'dist-electron/electron/audio/systemAudioPermission.js'));

const quiet = {
  backend: 'coreaudio', startBlocked: false, chunks: 0, heardSignal: false,
  permission: 'unknown', otherAppPlaying: true, screenRecordingGranted: true,
};

/** Runs the watch for `seconds`, returning [second, action] for everything but 'none'. */
function run(platform, seconds, readingAt) {
  const watch = new SilentTapWatch(platform);
  const seen = [];
  for (let ms = 0; ms <= seconds * 1000; ms += SILENT_TAP_TICK_MS) {
    const action = watch.tick({ ...quiet, ...readingAt(ms / 1000), nowMs: 1_000_000 + ms });
    if (action === 'done') { seen.push([ms / 1000, action]); break; }
    if (action !== 'none') seen.push([ms / 1000, action]);
  }
  return seen;
}

test('macOS holding the start: the user is told once, and nothing is rebuilt while it starts', () => {
  const seen = run('darwin', 30, (s) => ({ backend: '', startBlocked: s >= 4 }));
  assert.deepEqual(seen, [[4, 'ask-user-to-allow']]);
});

test('a tap that opened but delivers no buffer while another app plays goes to ScreenCaptureKit', () => {
  const [first] = run('darwin', 20, () => ({}));
  assert.deepEqual(first, [6, 'use-screencapturekit']);
});

test('a quiet Mac is left alone, however long it is quiet', () => {
  assert.deepEqual(run('darwin', 600, () => ({ otherAppPlaying: false })), []);
  assert.deepEqual(run('darwin', 600, () => ({ otherAppPlaying: null })), [], 'macOS cannot say');
  assert.deepEqual(
    run('darwin', 40, (s) => ({ chunks: s * 20, permission: 'granted' })), [],
    'the grant is there and buffers arrive: zeros are real silence',
  );
});

test('zeros without the grant also move to ScreenCaptureKit, but only after 20 s of playback', () => {
  const [first] = run('darwin', 40, (s) => ({ chunks: 1 + s * 20, permission: 'denied' }));
  assert.deepEqual(first, [20, 'use-screencapturekit']);
});

test('without Screen Recording there is no stand-in: the grant reopens the tap, or the user is told', () => {
  const allowed = run('darwin', 12, (s) => ({ screenRecordingGranted: false, permission: s >= 10 ? 'granted' : 'unknown' }));
  assert.equal(allowed[0][0], 10);
  assert.equal(allowed[0][1], 'reopen-tap');
  assert.deepEqual(run('darwin', 120, () => ({ screenRecordingGranted: false })), [[46, 'tell-user-silent']]);
});

test('ScreenCaptureKit hearing nothing either is reported once, and never rebuilt', () => {
  assert.deepEqual(run('darwin', 120, (s) => ({ backend: 'sck', chunks: s * 20 })), [[46, 'tell-user-silent']]);
});

test('the watch ends with the first real sound', () => {
  assert.deepEqual(run('darwin', 60, (s) => ({ heardSignal: s >= 2 })), [[2, 'done']]);
});

test('Windows: WASAPI loopback is never touched', () => {
  assert.deepEqual(run('win32', 600, () => ({ backend: 'wasapi', permission: 'unknown', startBlocked: true })), [[0, 'done']]);
});

test('the question is asked early on macOS 14.2+ once the microphone is allowed, never on Windows', () => {
  const base = { platform: 'darwin', osVersion: '26.5', audioRecording: 'unknown', microphone: 'granted' };
  assert.equal(shouldAskForSystemAudio(base), true);
  assert.equal(shouldAskForSystemAudio({ ...base, audioRecording: 'granted' }), false);
  assert.equal(shouldAskForSystemAudio({ ...base, audioRecording: 'denied' }), false, 'an answer stands');
  assert.equal(shouldAskForSystemAudio({ ...base, microphone: 'not-determined' }), false, 'one question at a time');
  assert.equal(shouldAskForSystemAudio({ ...base, osVersion: '13.6' }), false, 'no such grant');
  assert.equal(shouldAskForSystemAudio({ ...base, platform: 'win32', osVersion: '10.0.26100' }), false);
});
