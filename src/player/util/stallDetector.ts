/** REQ-PLY-180: a stream that is connected and sends, but whose picture does not change. Holds no timer. */

/** Data must have come within this time, or the connection is the problem, or a recording has a gap. */
const RECENT_MS = 3000;
/** Without a picture between them, each further restart waits twice as long, up to this. */
const MAX_TIMEOUT_MS = 300000;

export class StallDetector {
  /** Milliseconds without a new picture; 0: off. */
  timeout = 0;
  private since = 0;
  private picture: number | null = null;
  private data: number | null = null;
  private dataAt = -Infinity;
  private restarts = 0;

  /** Counts from now: the stream starts, goes on, or nobody could have seen a picture (hidden page). */
  reset(now: number): void {
    this.since = now;
    this.picture = null;
    this.data = null;
    this.dataAt = -Infinity;
  }

  /** The caller started or stopped the stream: earlier restarts do not count. */
  forget(): void {
    this.restarts = 0;
  }

  /** Milliseconds since the last new picture. */
  age(now: number): number {
    return now - this.since;
  }

  /** `picture` changes with every picture shown, `data` with everything received. true: restart it. */
  check(now: number, picture: number, data: number): boolean {
    if (this.picture === null) this.picture = picture;
    else if (picture !== this.picture) {
      this.picture = picture;
      this.since = now;
      this.restarts = 0;
    }
    if (this.data !== null && data !== this.data) this.dataAt = now;
    this.data = data;
    if (this.timeout <= 0 || now - this.dataAt > RECENT_MS) return false;
    if (this.age(now) < Math.min(this.timeout * 2 ** Math.min(this.restarts, 30), Math.max(this.timeout, MAX_TIMEOUT_MS))) return false;
    this.restarts += 1;
    return true;
  }
}
