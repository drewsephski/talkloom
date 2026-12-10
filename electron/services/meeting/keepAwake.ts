// Keeps the display and the app awake while a meeting runs.
//
// 'prevent-display-sleep' also keeps the system from idling to sleep, on both
// platforms (IOPMAssertion on macOS, a display power request on Windows). It
// does not stop the user closing the lid or choosing Sleep.

export interface PowerBlocker {
  start(type: 'prevent-app-suspension' | 'prevent-display-sleep'): number;
  stop(id: number): unknown;
  isStarted(id: number): boolean;
}

export class MeetingKeepAwake {
  private id: number | null = null;

  constructor(private readonly blocker: PowerBlocker) {}

  /** Follows the meeting. Safe to call repeatedly with the same value; never throws. */
  set(meetingActive: boolean): void {
    try {
      if (meetingActive) {
        if (this.id !== null && this.blocker.isStarted(this.id)) return;
        this.id = this.blocker.start('prevent-display-sleep');
      } else if (this.id !== null) {
        const id = this.id;
        this.id = null;
        this.blocker.stop(id);
      }
    } catch (err) {
      console.warn('[KeepAwake] Could not change the power blocker:', err);
    }
  }
}
