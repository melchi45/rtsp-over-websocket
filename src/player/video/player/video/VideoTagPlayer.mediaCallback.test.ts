// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MediaData } from '../../../mediaSession/mediaData';
import { MediaRouter } from '../../../mediaSession/MediaRouter';
import { VideoTagPlayer } from './VideoTagPlayer';

// REQ-PLY-153.
interface Internals {
  videoSamples: object[];
  audioSamples: object[];
  segmentArray: Uint8Array[];
  setMediaCallback(callback: ((media: MediaData) => void) | null): void;
  createInitSegment(): void;
  createVideoSegment(boxSize?: number): void;
  createAudioSegment(boxSize?: number): void;
}

const video = (byte: number, frameType: string, frameDuration: number, compositionTimeOffset?: number): object => ({
  size: 2, frameData: Uint8Array.of(byte, byte), frameInfo: { frameType }, timeStamp: { rtpTimestamp: byte }, frameDuration, compositionTimeOffset
});

function newPlayer(): Internals {
  vi.stubGlobal('VTTCue', class { constructor(readonly startTime: number, readonly endTime: number, readonly text: string) {} });
  return Object.assign(Object.create(VideoTagPlayer.prototype) as Internals, {
    audioFormatTimer: null, audioCodecInfo: { codecType: 0, bitrate: 0 }, videoSegments: new WeakSet(),
    playbackFlag: false, videoSamples: [], audioSamples: [], segmentArray: [], boxStartTime: [], baseVideoTime: 500, baseAudioTime: 700, sequenseNum: 1,
    mediaCallback: null, lastInitSegment: null, sourceBuffer: null, timestampTextTrackId: 0, videoElement: { textTracks: [{ addCue: () => {} }] },
    videoInfoBox: { id: 1, width: 64, height: 48, type: 'video', codecType: 'H264', sps: [Uint8Array.of(0x67, 0x42, 0, 0x1e)], pps: [Uint8Array.of(0x68, 0xce)], profileIdc: 66, profileCompatibility: 0, levelIdc: 30 },
    audioInfo: { id: 2, channelcount: 1, samplesize: 8, type: 'audio', codecType: 'AAC', audioobjecttype: 2, samplingfrequencyindex: 11, samplingDuration: 1280, interleavedId: 2 }
  });
}

describe('VideoTagPlayer media callback', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gives the init segment and the samples that the browser gets', () => {
    const player = newPlayer();
    const told: MediaData[] = [];
    player.setMediaCallback((media) => told.push(media));
    expect(told).toEqual([]);
    player.createInitSegment();
    player.videoSamples = [video(1, 'P', 0), video(2, 'I', 400, -100), video(3, 'P', 410)];
    player.createVideoSegment(3);
    player.audioSamples = [{ size: 1, frameData: Uint8Array.of(9), frameInfo: {}, timeStamp: {}, duration: 1280 }];
    player.createAudioSegment(1);
    expect(told[0]).toEqual({ type: 'init', data: player.segmentArray[0] });
    expect(told[1]).toEqual({ type: 'video', timescale: 10000, decodeTime: 500, samples: [
      // A first sample without a duration takes that of the next one, as in the segment.
      { data: Uint8Array.of(1, 1), duration: 400, compositionTimeOffset: 0, isKeyFrame: false },
      { data: Uint8Array.of(2, 2), duration: 400, compositionTimeOffset: -100, isKeyFrame: true },
      { data: Uint8Array.of(3, 3), duration: 410, compositionTimeOffset: 0, isKeyFrame: false }
    ] });
    expect(told[2]).toEqual({ type: 'audio', timescale: 10000, decodeTime: 700, samples: [{ data: Uint8Array.of(9), duration: 1280, compositionTimeOffset: 0, isKeyFrame: true }] });
    expect(told).toHaveLength(3);
  });

  it('gives the init segment at once to a late callback, and nothing after null', () => {
    const player = newPlayer();
    player.createInitSegment();
    const callback = vi.fn();
    player.setMediaCallback(callback);
    expect(callback).toHaveBeenCalledTimes(1);
    player.setMediaCallback(null);
    player.videoSamples = [video(1, 'I', 400)];
    player.createVideoSegment();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(player.segmentArray).toHaveLength(2);
  });

  it('plays on when the callback throws, and tells samples whose segment a full queue drops', () => {
    const player = newPlayer();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const callback = vi.fn(() => { throw new Error('disk full'); });
    player.setMediaCallback(callback);
    player.segmentArray = Array.from({ length: 100000 }, () => new Uint8Array(0));
    player.videoSamples = [video(1, 'I', 400)];
    player.createVideoSegment();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(player.segmentArray).toHaveLength(100000);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });

  it('REQ-PLY-154: asks the MJPEG encoder for a key frame', () => {
    const encode = vi.fn();
    const player = Object.assign(newPlayer(), {
      mjpegEncoder: { isConfigured: true, encodeQueueSize: 0, encode }, mjpegAvcConfig: {}, mjpegFramesSinceKeyFrame: 3, mjpegNextTimestampUs: 0, mjpegPendingFrames: []
    }) as Internals & { submitMjpegFrame(streamData: object, videoInfo: object): void };
    const picture = (): unknown => {
      player.submitMjpegFrame({ frameData: Uint8Array.of(1) }, { width: 64, height: 48 });
      return encode.mock.lastCall?.[0].forceKeyFrame;
    };
    expect(picture()).toBe(false);
    player.setMediaCallback(() => {});
    expect([picture(), picture()]).toEqual([true, false]);
    player.setMediaCallback(null);
    expect(picture()).toBe(false);
  });

  it('reaches the running player and the next one', () => {
    const callback = vi.fn();
    const running = { setMediaCallback: vi.fn() };
    const router = Object.assign(Object.assign(Object.create(MediaRouter.prototype), { canvasMedia: { setCallback: () => undefined } }) as MediaRouter, { _videoPlayer: running });
    router.mediaCallback = callback;
    expect(running.setMediaCallback).toHaveBeenCalledWith(callback);
    router.mediaCallback = null;
    expect(running.setMediaCallback).toHaveBeenLastCalledWith(null);
  });
});
