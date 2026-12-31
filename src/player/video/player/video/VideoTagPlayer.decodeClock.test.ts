// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CircularTypedArrayQueue } from '../../../util/CircularTypedArrayQueue';
import { VideoTagPlayer } from './VideoTagPlayer';

// REQ-PLY-155.
interface Sample { frameDuration: number; compositionTimeOffset: number }
interface Internals {
  videoSamples: Sample[];
  baseVideoTime: number;
  createSampleFrameData(): Uint8Array;
  createVideoSample(streamData: object, videoInfo: object): void;
}

/** Gives pictures at `times` (ms, in the order they arrive); returns decode time and offset of each, in ms. */
function play(times: number[]): { decode: number; offset: number; duration: number }[] {
  const player = Object.assign(Object.create(VideoTagPlayer.prototype) as Internals, {
    playbackFlag: false, videoSamples: [], baseVideoTime: 0, presentationBaseRtpTimestamp: null, recentCompositionOffsets: [], preVideoFrameData: null, rfpsValue: 20,
    localSpeedValue: 1, bVideoUnstableTimestamp: false, defaultDelay: 0, bufferedFrameCount: 1, networkWeight: 1, dummyAudio: false, boxsize: 1e9,
    videoTimestampIntervalQueue: new CircularTypedArrayQueue<number>(10, true), errorCallback: () => {}, createSampleFrameData: () => new Uint8Array(1)
  });
  return times.map((time) => {
    player.createVideoSample({ frameData: new Uint8Array(1), codecType: 'H264', timeStamp: { rtpTimestamp: time } }, { frameType: 'P' });
    const { frameDuration, compositionTimeOffset } = player.videoSamples.pop()!;
    const decode = player.baseVideoTime;
    player.baseVideoTime += frameDuration;
    return { decode: decode / 10, offset: compositionTimeOffset / 10, duration: frameDuration / 10 };
  });
}
const largest = (samples: { offset: number }[]): number => Math.max(...samples.map(({ offset }) => Math.abs(offset)));

describe('VideoTagPlayer decode clock', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves even pictures as they are', () => {
    const samples = play(Array.from({ length: 2000 }, (_, i) => 5000 + i * 40));
    expect(samples.slice(1).every(({ duration }) => duration === 40)).toBe(true);
    expect(largest(samples)).toBe(40); // the first sample has no duration here
  });

  it('keeps the offset small for an hour of uneven pictures', () => {
    let seed = 1;
    const random = (): number => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    let time = 0;
    const times = Array.from({ length: 78000 }, () => (time += random() < 0.6 ? 33.4 : 66.7)).map(Math.round);
    const samples = play(times);
    expect(times.at(-1)! - times[0]).toBeGreaterThan(3600000);
    expect(largest(samples)).toBeLessThan(400);
    // The picture is shown when it was before.
    expect(samples.every(({ decode, offset }, i) => Math.abs(decode + offset - (times[i] - times[0])) < 0.001)).toBe(true);
    expect(samples.slice(1).every(({ duration }) => duration > 0)).toBe(true);
  });

  it('catches up after a gap', () => {
    const times = Array.from({ length: 1000 }, (_, i) => i * 50 + (i >= 300 ? 8000 : 0));
    const samples = play(times);
    expect(samples[300].offset).toBeGreaterThan(6900);
    expect(largest(samples.slice(500))).toBeLessThan(200);
  });

  it('keeps the offsets of reordered pictures apart', () => {
    // Shown as I B B P, sent as I P B B.
    const times = Array.from({ length: 900 }, (_, i) => (i === 0 ? 0 : (Math.floor((i - 1) / 3) * 3 + [3, 1, 2][(i - 1) % 3]) * 50));
    const samples = play(times).slice(600);
    expect(largest(samples)).toBeLessThan(400);
    expect(new Set(samples.map(({ offset }) => Math.round(offset))).size).toBeGreaterThan(1);
  });

  it('does not follow a clock that jumped', () => {
    const times = Array.from({ length: 400 }, (_, i) => i * 50 + (i >= 200 ? 3600000 : 0));
    const samples = play(times);
    expect(samples.slice(210).every(({ duration }) => duration <= 100)).toBe(true);
  });
});
