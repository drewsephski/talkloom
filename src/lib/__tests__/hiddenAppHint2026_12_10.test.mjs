// Undetectable is the default, so a fresh user must be told how to bring back
// a window that has no Dock icon (macOS) or taskbar button (Windows).
import test from 'node:test';
import assert from 'node:assert/strict';
import { HIDDEN_APP_HINT_KEY, hiddenAppHint, hiddenAppHintClosed } from '../hiddenAppHint.mjs';

test('macOS names the Dock and the Mac keys', () => {
  const text = hiddenAppHint({ isMac: true, shortcut: ['⌘', 'B'] });
  assert.match(text, /no Dock icon\. Press ⌘B to show or hide this window, or open Talkloom again from Applications\./);
  assert.doesNotMatch(text, /taskbar|Start menu|Ctrl/);
});

test('Windows names the taskbar and the Windows keys', () => {
  const text = hiddenAppHint({ isMac: false, shortcut: ['Ctrl', 'B'] });
  assert.match(text, /no taskbar button or tray icon\. Press Ctrl\+B to show or hide this window, or open Talkloom again from the Start menu\./);
  assert.doesNotMatch(text, /Dock|⌘/);
});

test('with the shortcut removed it does not name a key that does nothing', () => {
  assert.doesNotMatch(hiddenAppHint({ isMac: false, shortcut: [] }), /Press/);
});

test('closed is remembered, and a blocked storage shows it', () => {
  assert.equal(hiddenAppHintClosed({ getItem: (k) => (k === HIDDEN_APP_HINT_KEY ? '1' : null) }), true);
  assert.equal(hiddenAppHintClosed({ getItem: () => { throw new Error('blocked'); } }), false);
});
