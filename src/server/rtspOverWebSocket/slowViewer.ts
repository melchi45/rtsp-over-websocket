/** Decides what happens with the next packet of a viewer, from the data that still waits for its
 * connection. Without it, `ws.send()` keeps everything in memory for as long as a viewer is slow. */
export class SlowViewerGuard {
  private dropping = false;
  private lowest = 0;
  private progressAt = 0;

  constructor(private readonly limitBytes: number, private readonly stallMs: number) {}

  /** `drop` from the limit down to half of it, so that it does not change with every packet.
   * `close` when the waiting data has not become less for `stallMs`: the viewer is gone. */
  check(waitingBytes: number, now: number): 'send' | 'drop' | 'close' {
    if (!this.dropping) {
      if (waitingBytes <= this.limitBytes) return 'send';
      this.dropping = true;
      this.lowest = waitingBytes;
      this.progressAt = now;
    }
    if (waitingBytes <= this.limitBytes / 2) {
      this.dropping = false;
      return 'send';
    }
    if (waitingBytes < this.lowest) {
      this.lowest = waitingBytes;
      this.progressAt = now;
    }
    return now - this.progressAt > this.stallMs ? 'close' : 'drop';
  }
}
