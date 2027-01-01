/** When the element connects again after a lost stream (REQ-PLY-157). Holds no timer. */

/** The second attempt waits this long; each further one twice as long, up to `maxDelay`. */
const FIRST_DELAY_MS = 1000;
/** A stream that played at least this long was a working one: the next loss starts from the beginning. */
const STABLE_MS = 10000;

export const DEFAULT_RECONNECT_MAX_DELAY_MS = 10000;

export interface ReconnectAttempt {
  /** 1 for the first one after a working stream. */
  attempt: number;
  /** Milliseconds to wait before it. */
  delay: number;
}

export class ReconnectPolicy {
  /** 0: no limit. */
  maxAttempts = 0;
  maxDelay = DEFAULT_RECONNECT_MAX_DELAY_MS;
  private attempts = 0;
  private playingSince: number | null = null;

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Attempts since the last working stream. */
  get count(): number {
    return this.attempts;
  }

  /** The stream plays. */
  onPlaying(): void {
    this.playingSince ??= this.now();
  }

  /** The caller started or stopped: nothing before that counts. */
  reset(): void {
    this.attempts = 0;
    this.playingSince = null;
  }

  /** The stream was lost. null: no attempt is left. The first attempt is immediate, as it always was. */
  next(): ReconnectAttempt | null {
    if (this.playingSince !== null && this.now() - this.playingSince >= STABLE_MS) this.attempts = 0;
    this.playingSince = null;
    if (this.maxAttempts > 0 && this.attempts >= this.maxAttempts) return null;
    this.attempts += 1;
    const delay = this.attempts === 1 ? 0 : FIRST_DELAY_MS * 2 ** Math.min(this.attempts - 2, 30);
    return { attempt: this.attempts, delay: Math.min(delay, this.maxDelay) };
  }
}
