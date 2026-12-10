// A capture that delivered audio and then went quiet without an error.
//
// Both captures send a steady stream on macOS and Windows, silence included
// (zero-filled batches; on Windows the WASAPI idle wait fills the gaps), so no
// chunk at all for this long means the stream died underneath us. The native
// module reports most deaths as an 'error', which main.ts already recovers
// from. This covers the ones it can't see: a CoreAudio tap has no stop
// callback, and a wedged driver simply stops calling back.
//
// A capture that never delivered anything is the 12 s start-up watchdog's
// business, not this one's: rebuilding it would loop on a missing permission.

/** Menace Agent's value for the same check on its system-audio helper. */
export const CAPTURE_STALL_MS = 15_000;
const TICK_MS = 3_000;

interface StallClock {
  now(): number;
  setInterval(fn: () => void, ms: number): NodeJS.Timeout;
  clearInterval(timer: NodeJS.Timeout): void;
}

const realClock: StallClock = {
  now: () => Date.now(),
  setInterval: (fn, ms) => {
    const timer = setInterval(fn, ms);
    timer.unref?.();
    return timer;
  },
  clearInterval: (timer) => clearInterval(timer),
};

export class CaptureStallMonitor {
  private timer: NodeJS.Timeout | null = null;
  private lastChunkAt = 0;
  private lastTickAt = 0;

  /** `onStall` runs at most once per start(), with how long the stream has been dead. */
  constructor(
    private readonly onStall: (quietMs: number) => void,
    private readonly clock: StallClock = realClock,
  ) {}

  start(): void {
    this.stop();
    this.lastTickAt = this.clock.now();
    this.timer = this.clock.setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    if (this.timer) this.clock.clearInterval(this.timer);
    this.timer = null;
    this.lastChunkAt = 0;
  }

  noteChunk(now: number = this.clock.now()): void {
    this.lastChunkAt = now;
  }

  private tick(): void {
    const now = this.clock.now();
    // A late tick means this process was asleep or blocked, not that the stream
    // died. Waking has its own full restart (main.ts, powerMonitor 'resume').
    const wasSuspended = now - this.lastTickAt > TICK_MS * 2;
    this.lastTickAt = now;
    if (!this.lastChunkAt) return;
    if (wasSuspended) {
      this.lastChunkAt = now;
      return;
    }
    const quietMs = now - this.lastChunkAt;
    if (quietMs < CAPTURE_STALL_MS) return;
    this.stop();
    this.onStall(quietMs);
  }
}
