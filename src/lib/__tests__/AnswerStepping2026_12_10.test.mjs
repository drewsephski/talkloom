// Previous / next answer, and the overlay's text size.
//   node --test src/lib/__tests__/AnswerStepping2026_12_10.test.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerAtTop, answerPosition, isAnswerRow, stepAnswer } from '../answerStepping.mjs';
import { OVERLAY_TEXT_SIZES, parseOverlayTextSize, readOverlayTextSize } from '../overlayTextSize.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');

describe('which rows are answers', () => {
  test('answers, also one still being written or cut short', () => {
    assert.ok(isAnswerRow({ role: 'system', text: 'Use a hash map.' }));
    assert.ok(isAnswerRow({ role: 'system', text: '', isStreaming: true }));
    assert.ok(isAnswerRow({ role: 'system', text: 'Half of', failure: { partial: true } }));
  });
  test('not questions, hints, notices or failures', () => {
    assert.equal(isAnswerRow({ role: 'user', text: 'What should I say?' }), false);
    assert.equal(isAnswerRow({ role: 'system', text: 'Busy', hint: true }), false);
    assert.equal(isAnswerRow({ role: 'system', text: 'x', note: { alone: true } }), false);
    assert.equal(isAnswerRow({ role: 'system', text: 'No key', failure: {} }), false);
    assert.equal(isAnswerRow({ role: 'system', text: '  ' }), false);
    assert.equal(isAnswerRow(undefined), false);
  });
});

describe('stepping', () => {
  test('stops at both ends', () => {
    assert.equal(stepAnswer({ total: 3, current: 2, direction: -1 }), 1);
    assert.equal(stepAnswer({ total: 3, current: 0, direction: -1 }), null);
    assert.equal(stepAnswer({ total: 3, current: 1, direction: 1 }), 2);
    assert.equal(stepAnswer({ total: 3, current: 2, direction: 1 }), null);
  });
  test('after scrolling by hand, it starts from the answer on screen', () => {
    const rows = [{ bottom: 100 }, { bottom: 300 }, { bottom: 900 }];
    assert.equal(answerAtTop(rows, 0), 0);
    assert.equal(answerAtTop(rows, 100), 1);
    assert.equal(answerAtTop(rows, 5_000), 2);
  });
  test('the indicator: position, and that a new answer arrived while reading', () => {
    assert.equal(answerPosition({ ids: ['a', 'b'], view: null }), null);
    const view = { id: 'a', newestId: 'b' };
    assert.deepEqual(answerPosition({ ids: ['a', 'b'], view }), { number: 1, total: 2, hasNew: false });
    assert.deepEqual(answerPosition({ ids: ['a', 'b', 'c'], view }), { number: 1, total: 3, hasNew: true });
    assert.equal(answerPosition({ ids: ['x'], view }), null, 'a cleared chat');
  });
});

describe('the shortcuts are wired end to end', () => {
  const km = read('electron/services/KeybindManager.ts');
  const hook = read('src/hooks/useShortcuts.ts');
  const main = read('electron/main.ts');
  for (const [id, action, key] of [
    ['chat:previousAnswer', 'previousAnswer', '['],
    ['chat:nextAnswer', 'nextAnswer', ']'],
    ['general:emergency-erase', 'emergencyErase', 'Shift+E'],
  ]) {
    test(id, () => {
      assert.ok(km.includes(`{ id: '${id}'`) && km.includes(`accelerator: 'CommandOrControl+${key}', isGlobal: true`));
      assert.ok(hook.includes(`'${id}': '${action}'`), 'read back from the manager');
      assert.ok(hook.includes(`case '${action}': backendId = '${id}'; break;`), 'saved to the manager');
      assert.ok(main.includes(`'${id}'`), 'dispatched by main');
      assert.ok(read('src/components/SettingsOverlay.tsx').includes(action), 'rebindable in Settings');
    });
  }
  test('an automatic answer is never what lifts the reader\'s place', () => {
    const ui = read('src/components/NativelyInterface.tsx');
    const step = ui.slice(ui.indexOf('const stepToAnswer'), ui.indexOf('// Mark the answer the shortcuts brought up'));
    assert.match(step, /armAutoScrollInterrupt\(\)/);
    assert.match(step, /scrollToLatest\(\)/);
  });
});

describe('overlay text size', () => {
  test('one of the sizes offered, else the default', () => {
    for (const s of OVERLAY_TEXT_SIZES) assert.equal(parseOverlayTextSize(String(s.value)), s.value);
    for (const bad of [null, undefined, '', 'huge', '9', '0', '-1', 'NaN']) assert.equal(parseOverlayTextSize(bad), 1);
    assert.equal(readOverlayTextSize({ getItem: () => { throw new Error('blocked'); } }), 1);
  });
  test('the chat rows follow it', () => {
    assert.match(read('src/index.css'), /\.ov-chat-row \{\s*zoom: var\(--overlay-text-size, 1\);/);
    assert.ok(read('src/components/NativelyInterface.tsx').includes("'--overlay-text-size'"));
  });
});
