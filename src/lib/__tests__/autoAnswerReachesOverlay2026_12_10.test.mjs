// What could still lose an automatic answer once main has sent it: the
// overlay's own guards. One live lane, one intent, several answers in a row.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveLiveAnswerBatch, startsNewLiveAnswer } from '../chatStreamGuard.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const overlay = read('src/components/NativelyInterface.tsx');
const main = read('electron/main.ts');
const ipc = read('electron/ipcHandlers.ts');

test('a newer answer is told apart from more of the same one', () => {
  assert.equal(startsNewLiveAnswer(5, 6), true);
  assert.equal(startsNewLiveAnswer(5, 5), false);
  assert.equal(startsNewLiveAnswer(6, 5), false, 'a late batch of a replaced answer is dropped, not settled');
  assert.equal(startsNewLiveAnswer(null, 6), false, 'nothing on screen belongs to an earlier one');
  assert.equal(startsNewLiveAnswer(5, undefined), false, 'id-less streams (code hint) stay as they were');
  assert.equal(startsNewLiveAnswer(Number.MAX_SAFE_INTEGER, 6), false);
});

test('the answer on screen is committed before a newer one paints, for tokens and for a final with none', () => {
  for (const from of ['window.electronAPI.onIntelligenceSuggestedAnswer((data) => {', 'window.electronAPI.onIntelligenceTokenBatch((data) => {']) {
    const body = overlay.slice(overlay.indexOf(from), overlay.indexOf(from) + 2400);
    const settle = body.indexOf('settlePreviousLiveAnswer(');
    const adopt = body.indexOf('liveAnswerGenIdRef.current = decision.activeId');
    assert.ok(settle > 0 && settle < adopt, from);
  }
});

test('after a finished Direct Assist turn, an automatic answer opens the live lane again', () => {
  const at = overlay.indexOf('onIntelligenceAutoAnswerStarted?.(() => {');
  assert.ok(at > 0);
  const body = overlay.slice(at, at + 700);
  assert.match(body, /if \(direct && !direct\.completed\) return;/, 'a Direct answer still being written keeps the lane');
  assert.match(body, /legacyIntelligenceTombstonedRef\.current = false;\s*liveAnswerGenIdRef\.current = null;/);
  // With the id Direct Assist leaves behind, every later generation is refused.
  assert.equal(resolveLiveAnswerBatch(Number.MAX_SAFE_INTEGER, 7).accept, false);
  assert.equal(resolveLiveAnswerBatch(null, 7).accept, true);
});

test('main announces the answer before it runs, and waits for a typed or Direct answer to finish', () => {
  const host = main.slice(main.indexOf('loadAutoAnswerPremium().createEngine({'), main.indexOf('resolveAutoAnswerThresholds(null));'));
  assert.match(host, /canAutoAnswer\(\) && !this\._overlayAnswerStreaming\(\)/);
  const started = host.indexOf("'intelligence-auto-answer-started'");
  assert.ok(started > 0 && started < host.indexOf('this.intelligenceManager.runAutoAnswer('));
  assert.match(ipc, /setOverlayAnswerStreamingProbe\?\.\(/);
  assert.match(read('electron/preload.ts'), /ipcRenderer\.on\('intelligence-auto-answer-started'/);
});

test('a Direct "what to say" press takes the heard speech, and hands it back if it gives nothing', () => {
  const handler = ipc.slice(ipc.indexOf("safeHandle('direct-assist-stream'"), ipc.indexOf("'direct-assist-cancel'"));
  assert.match(handler, /if \(request\.source !== 'typed'\) \{\s*try \{ autoAnswerPress = appState\.onManualWhatToAnswer/);
  assert.match(handler, /onManualWhatToAnswerEnded\?\.\(autoAnswerPress, fullText\.trim\(\) \? 'answered' : controller\.signal\.aborted \? 'empty' : 'failed'\)/);
});
