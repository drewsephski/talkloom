// Emergency erase: one global shortcut that takes the app off the screen and
// forgets the running session.
//
// Menace's version (src/utils/window.js, emergencyErase) hides the window on a
// single press, closes its session, clears ALL of its stored data and quits
// 300 ms later, with no question asked. This one keeps the single press and the
// missing dialog — a dialog is the last thing to show at that moment — but
// erases only the running session: saved meetings, settings, keys and profiles
// stay.
//
// The guard against a slip is time, not a question. The press hides every
// window and silences both channels at once; the erasing and quitting follow
// UNDO_MS later. In between, the Show/Hide shortcut brings everything back.
// VS Code opens its file list with the same keys, which is a likely slip in a
// coding interview, and a lost transcript cannot be rebuilt. The shortcut is
// also registered only while a meeting runs (KeybindManager.shouldRegister), so
// outside one the keys belong to the app in front.
//
// Pure: no electron import, timers injected, the same on macOS and Windows
// (EmergencyErase2026_12_10.test.mjs).

import fs from 'node:fs';
import path from 'node:path';

export const UNDO_MS = 2_000;

export interface EmergencyEraseDeps {
  /** Every window off the screen and both channels silent, synchronously. */
  hide: () => void;
  /** Undo `hide`: the windows and the sound as they were. */
  restore: () => void;
  /** Forget the session and quit. Runs once. */
  erase: () => void;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

export class EmergencyErase {
  private phase: 'idle' | 'hidden' | 'erased' = 'idle';
  private timer: unknown = null;

  constructor(private readonly deps: EmergencyEraseDeps, private readonly undoMs: number = UNDO_MS) {}

  /** A held key repeats on Windows: only the first press counts. */
  press(): void {
    if (this.phase !== 'idle') return;
    this.phase = 'hidden';
    // Armed first: a hide that throws must not leave the session behind.
    this.timer = (this.deps.setTimeout ?? setTimeout)(() => this.finish(), this.undoMs);
    this.deps.hide();
  }

  /** The Show/Hide shortcut. True when it undid an erase and is used up. */
  undo(): boolean {
    if (this.phase !== 'hidden') return false;
    this.cancelTimer();
    this.phase = 'idle';
    this.deps.restore();
    return true;
  }

  /** The app quits (or the system ends the session) before the delay is over: erase now. */
  finish(): void {
    if (this.phase !== 'hidden') return;
    this.cancelTimer();
    this.phase = 'erased';
    this.deps.erase();
  }

  /** Hidden and about to erase, or done: nothing may be saved for this session. */
  get active(): boolean {
    return this.phase !== 'idle';
  }

  private cancelTimer(): void {
    if (this.timer === null) return;
    (this.deps.clearTimeout ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>)))(this.timer);
    this.timer = null;
  }
}

/** The folders a session leaves pictures and debug records in. */
export function sessionFolders(userDataDir: string, tempDir: string, contextDebugDir?: string | null): string[] {
  return [
    path.join(userDataDir, 'screenshots'),
    path.join(userDataDir, 'extra_screenshots'),
    path.join(userDataDir, 'screen-share-frames'),
    path.join(userDataDir, 'prompt-debug'),
    path.join(tempDir, 'natively-vision-optimized'),
    ...(contextDebugDir ? [contextDebugDir] : []),
  ];
}

/**
 * Deletes the files written since the session started, directly inside `dirs`,
 * plus `files` whatever their age (the attachment queue). A file in use on
 * Windows is emptied when it cannot be removed. Returns what is left.
 */
export function eraseSessionFiles(dirs: string[], files: string[], sinceMs: number): string[] {
  const targets = new Set(files);
  for (const dir of dirs) {
    let names: string[] = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      const file = path.join(dir, name);
      try {
        const st = fs.lstatSync(file);
        // A filesystem may round the time down to two seconds (FAT, exFAT).
        if (st.isFile() && st.mtimeMs >= sinceMs - 2_000) targets.add(file);
      } catch { /* gone already */ }
    }
  }
  const left: string[] = [];
  for (const file of targets) {
    try { fs.rmSync(file, { force: true }); } catch {
      try { fs.truncateSync(file, 0); } catch { left.push(file); }
    }
  }
  return left;
}
