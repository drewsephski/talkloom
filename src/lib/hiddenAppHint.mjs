// Undetectable is on from the first launch, so the app has no Dock icon on
// macOS and no taskbar button or tray icon on Windows. Someone who covers or
// hides the window has nothing on screen to click, so Home says how to get it
// back until they close the line. Platform is a parameter: both run in tests.

export const HIDDEN_APP_HINT_KEY = 'talkloom_hidden_app_hint_closed';

/**
 * @param {{ isMac: boolean, shortcut: string[] }} input `shortcut` is the
 *   show/hide binding as keys; empty when the user removed it.
 * @returns {string}
 */
export function hiddenAppHint({ isMac, shortcut }) {
  const keys = (shortcut ?? []).join(isMac ? '' : '+');
  const missing = isMac ? 'no Dock icon' : 'no taskbar button or tray icon';
  const reopen = isMac ? 'open Talkloom again from Applications' : 'open Talkloom again from the Start menu';
  const how = keys
    ? `Press ${keys} to show or hide this window, or ${reopen}.`
    : `To bring this window back, ${reopen}.`;
  return `Talkloom is hidden from screen sharing, so it has ${missing}. ${how}`;
}

/** @param {Pick<Storage, 'getItem'> | undefined} storage */
export function hiddenAppHintClosed(storage) {
  try { return storage?.getItem(HIDDEN_APP_HINT_KEY) === '1'; } catch { return false; }
}
