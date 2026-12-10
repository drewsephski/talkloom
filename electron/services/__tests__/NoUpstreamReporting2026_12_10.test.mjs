// Talkloom is a fork: nothing may be reported to the original project's servers.
// A packaged app is simulated on both platforms, with `fetch` recording every
// request, and each sender is asked to send.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'talkloom-no-upstream-'));
delete process.env.NATIVELY_REPORT_UPSTREAM;
delete process.env.NATIVELY_FUNNEL_ENDPOINT;

const realLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') {
    return {
      app: { getPath: () => userData, getAppPath: () => ROOT, isPackaged: true, isReady: () => true, getVersion: () => '9.9.9', on() {}, once() {}, whenReady: () => Promise.resolve() },
      safeStorage: { isEncryptionAvailable: () => false },
      BrowserWindow: { getAllWindows: () => [] },
      ipcMain: { handle() {}, on() {} },
      net: {}, shell: {}, powerMonitor: { on() {} },
    };
  }
  return realLoad.call(this, req, ...rest);
};

const requests = [];
globalThis.fetch = async (url) => { requests.push(String(url)); return new Response('{"ok":true}', { status: 200 }); };
beforeEach(() => { requests.length = 0; });
const load = (rel) => require(path.join(ROOT, 'dist-electron/electron', rel));

test('only an explicit opt-in reports upstream', () => {
  const { reportsToUpstream } = load('config/upstreamReporting.js');
  assert.equal(reportsToUpstream({}), false);
  assert.equal(reportsToUpstream({ NATIVELY_REPORT_UPSTREAM: '' }), false);
  assert.equal(reportsToUpstream({ NATIVELY_REPORT_UPSTREAM: '1' }), true);
});

test('a packaged first launch sends no install ping', async () => {
  await load('services/InstallPingManager.js').sendAnonymousInstallPing();
  assert.deepEqual(requests, []);
  assert.ok(!fs.existsSync(path.join(userData, 'install_ping_sent.txt')), 'nothing was marked as sent either');
});

test('usage events and the usage outbox are off in a packaged app', () => {
  assert.equal(load('services/FunnelTelemetry.js').funnelTelemetry.isEnabled(), false);
  assert.equal(load('services/UsageOutbox.js').usageOutbox.isEnabled(), false);
});

test('the review service never calls the server', async () => {
  const svc = load('services/ReviewService.js').ReviewService.getInstance();
  await svc.syncWithBackend('key', 'hwid');
  await svc.reportUsage('key', 'hwid', 1000);
  await svc.reportEvent('key', 'hwid', { type: 'dismissed' });
  assert.equal((await svc.getPromptState('key', 'hwid')).ok, false);
  assert.equal((await svc.submitReview('key', 'hwid', { rating: 5, review_text: null })).ok, false);
  assert.deepEqual(requests, []);
});

test('starting a meeting never signs the device up for a Natively trial', () => {
  const src = fs.readFileSync(path.join(ROOT, 'electron/ipcHandlers.ts'), 'utf8');
  const fn = src.slice(src.indexOf('const autoStartTrialForMeeting = async'));
  assert.ok(fn.indexOf('if (!reportsToUpstream()) return;') < fn.indexOf('startTrialFlow('), 'the gate comes before any trial call');
  assert.ok(fn.indexOf('if (!reportsToUpstream()) return;') > 0);
});
