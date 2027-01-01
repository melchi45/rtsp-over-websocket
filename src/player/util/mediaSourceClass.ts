/** REQ-PLY-173: `MediaSource`, or what an iPhone has in its place (Safari 17.1). undefined: neither. */
export function mediaSourceClass(): typeof MediaSource | undefined {
  const scope = globalThis as unknown as { MediaSource?: typeof MediaSource; ManagedMediaSource?: typeof MediaSource };
  return scope.MediaSource ?? scope.ManagedMediaSource;
}
