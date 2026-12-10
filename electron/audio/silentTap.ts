// What to do about a system-audio capture that has heard nothing yet (macOS).
//
// The Core Audio tap needs the System Audio Recording grant, and macOS gives
// no error when it is missing. Until the question is answered it holds the
// tap's start (for up to 90 s); afterwards the tap can run without ever
// delivering a buffer, or deliver only zeros. The native module already lets
// ScreenCaptureKit take over a start that is held (speaker/macos.rs) when
// Screen Recording is allowed. This covers the rest: tell the user about the
// question, use ScreenCaptureKit for a tap that opened but is dead, reopen a
// dead tap once the grant arrives, and say so when nothing helps.
//
// A quiet Mac looks much like a dead tap, so silence alone changes nothing:
// another app must be playing, and the grant must not be there.
//
// macOS only. Windows captures through WASAPI loopback, which needs no grant,
// fills its idle gaps itself and reports its own failures.

export const SILENT_TAP_TICK_MS = 2_000;
/** A tap that works delivers its first buffer within a second of opening. */
export const DEAD_TAP_MS = 6_000;
/** Buffers arrive but hold only zeros while another app plays and the grant is missing. */
export const ZERO_TAP_MS = 20_000;
/** Nothing heard on ScreenCaptureKit either, or it is not allowed. */
export const STILL_SILENT_MS = 45_000;

export interface SilentTapReading {
  nowMs: number;
  /** '' while starting, then 'coreaudio' or 'sck'. */
  backend: string;
  /** The native module says macOS is holding the tap's start. */
  startBlocked: boolean;
  chunks: number;
  heardSignal: boolean;
  /** getSystemAudioRecordingPermission(): 'granted' | 'denied' | 'unknown'. */
  permission: string;
  /** Another process is playing audio; null when the OS cannot say. */
  otherAppPlaying: boolean | null;
  screenRecordingGranted: boolean;
}

export type SilentTapAction =
  | 'none'
  /** Tell the user macOS is waiting for an answer. */
  | 'ask-user-to-allow'
  /** Rebuild the capture on ScreenCaptureKit. */
  | 'use-screencapturekit'
  /** The grant has arrived: reopen the tap. */
  | 'reopen-tap'
  /** Still nothing: tell the user where to look. */
  | 'tell-user-silent'
  /** Audio is arriving; stop watching. */
  | 'done';

export class SilentTapWatch {
  private openedAtMs: number | null = null;
  private playingSinceMs: number | null = null;
  private asked = false;
  private told = false;
  private grantMissing = false;

  constructor(private readonly platform: NodeJS.Platform) {}

  tick(r: SilentTapReading): SilentTapAction {
    if (this.platform !== 'darwin' || r.heardSignal) return 'done';
    if (r.permission !== 'granted') this.grantMissing = true;

    if (r.startBlocked && !this.asked && r.permission === 'unknown') {
      this.asked = true;
      return 'ask-user-to-allow';
    }
    if (!r.backend) return 'none';
    this.openedAtMs ??= r.nowMs;
    const openMs = r.nowMs - this.openedAtMs;
    this.playingSinceMs = r.otherAppPlaying ? (this.playingSinceMs ?? r.nowMs) : null;
    const playingMs = this.playingSinceMs === null ? 0 : r.nowMs - this.playingSinceMs;

    if (r.backend === 'coreaudio') {
      if (this.grantMissing && r.permission === 'granted') return 'reopen-tap';
      const dead = r.chunks === 0 && openMs >= DEAD_TAP_MS && playingMs > 0;
      const zeros = r.permission !== 'granted' && playingMs >= ZERO_TAP_MS;
      if ((dead || zeros) && r.screenRecordingGranted) return 'use-screencapturekit';
    }
    if (!this.told && playingMs >= STILL_SILENT_MS) {
      this.told = true;
      return 'tell-user-silent';
    }
    return 'none';
  }
}
