// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { VideoTagPlayer } from './VideoTagPlayer';

// REQ-PLY-151. Only the timing fields: the constructor needs Workers, and the
// code under test reads nothing else.
const FIRST_VIDEO_MS = 1_798_440_051_358;

interface TimingFields {
  playbackFlag: boolean;
  baseNTPTimestamp: number;
  baseVideoTime: number;
  baseAudioTime: number;
  checkAudioTimestamp(timeStamp: { timestamp: number; timestamp_usec: number; utcTimeStamp?: number }): boolean;
}

function timing(fields: Partial<TimingFields> = {}): TimingFields {
  return Object.assign(Object.create(VideoTagPlayer.prototype) as TimingFields, {
    playbackFlag: false,
    baseNTPTimestamp: FIRST_VIDEO_MS,
    baseVideoTime: 8030,
    baseAudioTime: -1,
    ...fields
  });
}

/** An audio frame `offsetMs` after the first video frame, by the camera's clock. */
function audioAt(offsetMs: number): { timestamp: number; timestamp_usec: number; utcTimeStamp: number } {
  const utcTimeStamp = FIRST_VIDEO_MS + offsetMs;
  return { utcTimeStamp, timestamp: Math.trunc(utcTimeStamp / 1000), timestamp_usec: utcTimeStamp % 1000 };
}

describe('VideoTagPlayer audio start position', () => {
  it('Live: audio stamped 30 s before the video starts at the video position', () => {
    const player = timing();
    player.checkAudioTimestamp(audioAt(-29_139));
    expect(player.baseAudioTime).toBe(8030);
    // The next frame is accepted, not dropped for another 30 s.
    expect(player.checkAudioTimestamp(audioAt(-29_011))).toBe(true);
  });

  it('Live: audio stamped 30 s after the video starts at the video position', () => {
    const player = timing();
    player.checkAudioTimestamp(audioAt(30_000));
    expect(player.baseAudioTime).toBe(8030);
  });

  it('Live: a normal offset still places audio by the camera clock', () => {
    const player = timing();
    player.checkAudioTimestamp(audioAt(650));
    expect(player.baseAudioTime).toBe(6500);
  });

  it('Live: audio from just before the first video frame is still skipped', () => {
    const player = timing({ baseVideoTime: 2000 });
    player.checkAudioTimestamp(audioAt(-100));
    expect(player.baseAudioTime).toBe(-1000);
    player.checkAudioTimestamp(audioAt(28));
    expect(player.baseAudioTime).toBe(280);
  });

  it('Playback is unchanged', () => {
    const player = timing({ playbackFlag: true });
    player.checkAudioTimestamp(audioAt(-29_139));
    expect(player.baseAudioTime).toBe(-291_390);
  });
});
