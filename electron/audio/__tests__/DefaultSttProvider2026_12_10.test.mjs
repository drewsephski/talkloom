// A fresh install must transcribe without setup: which on-device provider it
// gets on each platform, and what is prepared before the first meeting.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const origLoad = Module._load;
Module._load = function patched(request) {
  if (request === 'electron') return { app: { getLocale: () => 'en-US', getAppPath: () => ROOT, getPath: () => ROOT, isPackaged: false } };
  return origLoad.apply(this, arguments);
};
const { resolveDefaultSttProvider, defaultLocalModel, wantedSttLocale, prepareDefaultStt } =
  require(path.join(ROOT, 'dist-electron/electron/audio/defaultSttProvider.js'));

const mac26 = { platform: 'darwin', osRelease: '25.5.0', appleHelperPresent: true, appleProbe: null, locale: 'en-US' };

test('macOS 26 with the helper uses Apple Speech, before and after the helper answered', () => {
  assert.equal(resolveDefaultSttProvider(mac26), 'apple-speech');
  assert.equal(resolveDefaultSttProvider({ ...mac26, appleProbe: { available: true, supported: ['en-US', 'de-DE'] } }), 'apple-speech');
  assert.equal(resolveDefaultSttProvider({ ...mac26, locale: 'en-PH', appleProbe: { available: true, supported: ['en-US'] } }), 'apple-speech', 'another region of a known language');
});

test('a Mac that cannot run Apple Speech uses a local model', () => {
  assert.equal(resolveDefaultSttProvider({ ...mac26, osRelease: '24.6.0' }), 'local-whisper', 'macOS 15');
  assert.equal(resolveDefaultSttProvider({ ...mac26, osRelease: '' }), 'local-whisper', 'unknown version');
  assert.equal(resolveDefaultSttProvider({ ...mac26, appleHelperPresent: false }), 'local-whisper', 'helper not built');
  assert.equal(resolveDefaultSttProvider({ ...mac26, appleProbe: { available: false, supported: [] } }), 'local-whisper', 'Intel Mac');
  assert.equal(resolveDefaultSttProvider({ ...mac26, locale: 'hi-IN', appleProbe: { available: true, supported: ['en-US'] } }), 'local-whisper', 'language Apple lacks');
});

test('Windows and Linux use a local model, whatever the release number looks like', () => {
  for (const platform of ['win32', 'linux']) {
    assert.equal(resolveDefaultSttProvider({ ...mac26, platform, osRelease: '26.0.0' }), 'local-whisper');
  }
});

test('the local model fits the computer and the language', () => {
  const en = { locale: 'en-GB' };
  assert.match(defaultLocalModel({ ...en, platform: 'darwin', arch: 'arm64', totalRamGb: 8 }), /moonshine-base/);
  assert.match(defaultLocalModel({ ...en, platform: 'darwin', arch: 'x64', totalRamGb: 32 }), /moonshine-tiny/);
  assert.match(defaultLocalModel({ ...en, platform: 'win32', arch: 'x64', totalRamGb: 16 }), /moonshine-base/);
  assert.match(defaultLocalModel({ ...en, platform: 'win32', arch: 'x64', totalRamGb: 8 }), /moonshine-tiny/);
  assert.match(defaultLocalModel({ platform: 'win32', arch: 'x64', totalRamGb: 16, locale: 'fr-FR' }), /whisper-base/);
  assert.match(defaultLocalModel({ platform: 'darwin', arch: 'arm64', totalRamGb: 4, locale: 'ja' }), /whisper-tiny/);
});

test('every default model is one Settings lists and can download', () => {
  const registry = fs.readdirSync(path.join(ROOT, 'electron/audio/whisper')).filter((f) => f.endsWith('.ts'))
    .map((f) => fs.readFileSync(path.join(ROOT, 'electron/audio/whisper', f), 'utf8')).join('\n');
  for (const locale of ['en-US', 'fr-FR']) for (const totalRamGb of [4, 16]) for (const platform of ['darwin', 'win32']) {
    const id = defaultLocalModel({ platform, arch: 'x64', totalRamGb, locale });
    assert.ok(registry.includes(id), id);
  }
});

test("'auto' follows the computer's language", () => {
  assert.equal(wantedSttLocale('auto', 'de-DE'), 'de-DE');
  assert.equal(wantedSttLocale('auto', ''), 'en-US');
});

function deps(over = {}) {
  const calls = { installed: [], saved: [], probe: undefined, asked: 0 };
  return {
    calls,
    deps: {
      chosen: false,
      languageKey: 'auto',
      locale: 'en-US',
      machine: { platform: 'darwin', arch: 'arm64', totalRamGb: 16 },
      provider: () => 'apple-speech',
      readLocales: async () => { calls.asked += 1; return { available: true, supported: ['en-US'], installed: ['en-US'] }; },
      installLocale: async (l) => { calls.installed.push(l); return { ok: true }; },
      localModelChosen: false,
      saveLocalModel: (id) => calls.saved.push(id),
      note: (p) => { calls.probe = p; },
      ...over,
    },
  };
}

test('a chosen provider is left alone: nothing asked, fetched or saved', async () => {
  const { calls, deps: d } = deps({ chosen: true, provider: () => 'none' });
  assert.equal(await prepareDefaultStt(d), 'none');
  assert.deepEqual([calls.asked, calls.installed, calls.saved], [0, [], []]);
});

test('Apple Speech: the language is fetched at launch only when it is missing', async () => {
  const ready = deps();
  await prepareDefaultStt(ready.deps);
  assert.deepEqual(ready.calls.installed, []);
  const missing = deps({ readLocales: async () => ({ available: true, supported: ['en-US'], installed: [] }) });
  await prepareDefaultStt(missing.deps);
  assert.deepEqual(missing.calls.installed, ['en-US']);
  assert.deepEqual(missing.calls.saved, [], 'no local model beside it');
});

test('a Mac the helper refuses moves to a local model in the same launch', async () => {
  let probe = null;
  const d = deps({
    readLocales: async () => { throw new Error('helper crashed'); },
    note: (p) => { probe = p; },
    provider: () => resolveDefaultSttProvider({ ...mac26, appleProbe: probe }),
  });
  assert.equal(await prepareDefaultStt(d.deps), 'local-whisper');
  assert.equal(d.calls.saved.length, 1);
  assert.match(d.calls.saved[0], /moonshine-base/);
});

test('Windows names a model to download, unless the user already picked one', async () => {
  const win = { provider: () => 'local-whisper', machine: { platform: 'win32', arch: 'x64', totalRamGb: 8 } };
  const fresh = deps(win);
  await prepareDefaultStt(fresh.deps);
  assert.match(fresh.calls.saved[0], /moonshine-tiny/);
  assert.equal(fresh.calls.asked, 0, 'the Apple helper is never asked');
  const picked = deps({ ...win, localModelChosen: true });
  await prepareDefaultStt(picked.deps);
  assert.deepEqual(picked.calls.saved, []);
});
