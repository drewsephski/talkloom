// getSttProvider(): no saved choice means the on-device default; a saved
// choice, 'none' included, always wins. Nothing about the default is written.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const COMPILED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../dist-electron/electron/services/CredentialsManager.js');
const ON_DEVICE = ['apple-speech', 'local-whisper'];

let userData = '';
const origLoad = Module._load;
Module._load = function patched(request) {
  if (request === 'electron') {
    return {
      app: { getPath: () => userData, getAppPath: () => userData, isPackaged: false, getVersion: () => '0.0.0-test', getLocale: () => 'en-US' },
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s) => Buffer.concat([Buffer.from('KR'), Buffer.from(s, 'utf8')]),
        decryptString: (b) => Buffer.from(b).subarray(2).toString('utf8'),
        getSelectedStorageBackend: () => 'basic_text',
      },
    };
  }
  return origLoad.apply(this, arguments);
};

function manager({ fresh = true } = {}) {
  if (fresh) userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stt unset '));
  delete require.cache[require.resolve(COMPILED)];
  delete globalThis.__nativelyCredentialsManagerV1__;
  const mod = require(COMPILED);
  mod.CredentialsManager.instance = undefined;
  const cm = mod.CredentialsManager.getInstance();
  cm.init();
  return cm;
}

test('a fresh install transcribes on this computer', () => {
  const cm = manager();
  assert.equal(cm.isSttProviderChosen(), false);
  assert.ok(ON_DEVICE.includes(cm.getSttProvider()), cm.getSttProvider());
  assert.equal(cm.getAllCredentials().sttProvider, undefined, 'reading the default must not save it');
});

test("a saved 'none' stays 'none', also after a restart", () => {
  const cm = manager();
  cm.setSttProvider('none');
  assert.equal(cm.getSttProvider(), 'none');
  const again = manager({ fresh: false });
  assert.equal(again.isSttProviderChosen(), true);
  assert.equal(again.getSttProvider(), 'none');
});

test('a saved provider wins over the default', () => {
  const cm = manager();
  cm.setSttProvider('deepgram');
  assert.equal(manager({ fresh: false }).getSttProvider(), 'deepgram');
});

test('the trial placeholder key does not take transcription off this computer', () => {
  const cm = manager();
  cm.setNativelyApiKey('__trial__');
  assert.equal(cm.isSttProviderChosen(), false);
  assert.ok(ON_DEVICE.includes(cm.getSttProvider()));
});

test('a refused Natively key goes back to the on-device default, not to silence', () => {
  const cm = manager();
  cm.setNativelyApiKey('sk-natively-real');
  assert.equal(cm.getSttProvider(), 'natively');
  cm.revertNativelyAutoDefaults();
  assert.equal(cm.isSttProviderChosen(), false);
  assert.ok(ON_DEVICE.includes(cm.getSttProvider()));
});

// Writes the credentials file the way an earlier version left it.
function managerFrom(saved) {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stt inherited '));
  fs.writeFileSync(path.join(userData, 'credentials.enc'), Buffer.concat([Buffer.from('KR'), Buffer.from(JSON.stringify(saved))]));
  return manager({ fresh: false });
}

test("a 'none' an earlier version left after a trial goes back to the on-device default", () => {
  const cm = managerFrom({ sttProvider: 'none', defaultModel: 'codex-cli' });
  assert.equal(cm.getDefaultModel(), 'codex-cli', 'the file was read');
  assert.equal(cm.isSttProviderChosen(), false);
  assert.ok(ON_DEVICE.includes(cm.getSttProvider()), cm.getSttProvider());
  // Still so after another setting is saved and the app restarts.
  cm.setDefaultModel('gemini-3.1-flash-lite');
  assert.ok(ON_DEVICE.includes(manager({ fresh: false }).getSttProvider()));
});

test('a provider chosen in an earlier version is not touched', () => {
  assert.equal(managerFrom({ sttProvider: 'deepgram' }).getSttProvider(), 'deepgram');
});
