// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { RTSPOverWebSocket } from './RTSPOverWebSocket';

type Internals = {
  _localTimestamp: string | null;
  _currentTimestamp: string | null;
  _timestampsSuspended: boolean;
  player: { control: (info: unknown) => void } | null;
  onRTSPOverWebSocketTimestamp(time: unknown): void;
};

/** A timestamp event as the player delivers it: seconds + microseconds, true UTC. */
const frameAt = (iso: string) => {
  const ms = Date.parse(iso);
  return { timestamp: Math.floor(ms / 1000), timestamp_usec: ms % 1000, mode: 'playback' };
};

describe('issue #7: timestamps after stop() do not refill the resume position', () => {
  function makePlayer(): RTSPOverWebSocket & Internals {
    const el = new RTSPOverWebSocket() as RTSPOverWebSocket & Internals;
    el.GMT = 9;
    el.player = { control: vi.fn() };
    // stop() builds an RTSP URL unless a source is set; any URL will do here.
    (el as unknown as { _source: string })._source = 'rtsp://127.0.0.1/profile1/media.smp';
    return el;
  }

  it('drops a late frame after stop(), keeps startTime, and reports positions again after play()', () => {
    const el = makePlayer();
    el.onRTSPOverWebSocketTimestamp(frameAt('2026-12-18T16:48:15.000Z'));
    expect(el._localTimestamp).not.toBeNull();

    el.stop();
    expect(el._localTimestamp).toBeNull();
    el.startTime = '2026-12-18T18:36:32.000Z';

    const timestamps: unknown[] = [];
    el.addEventListener('timestamp', (e: Event) => timestamps.push((e as CustomEvent).detail));
    el.onRTSPOverWebSocketTimestamp(frameAt('2026-12-18T16:48:16.000Z')); // late frame of the stopped session
    expect(el._localTimestamp).toBeNull();
    expect(el.currentTimestamp).toBe(el.startTime);
    expect(timestamps).toHaveLength(0);

    // A new session clears the suspension (play() itself needs a real transport, so set what it sets).
    el._timestampsSuspended = false;
    el.onRTSPOverWebSocketTimestamp(frameAt('2026-12-18T18:36:33.000Z'));
    expect(el._localTimestamp).not.toBeNull();
    expect(timestamps).toHaveLength(1);
  });
});
