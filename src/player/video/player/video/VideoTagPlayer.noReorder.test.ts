// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { VideoTagPlayer } from './VideoTagPlayer';

// REQ-PLY-152. The SPS reaches the browser twice, in the init segment and inside the I-frames, and both must
// say that nothing is reordered. The bit-level cases are in util/h264NoReorder.test.ts.
const bytes = (hex: string): number[] => (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
const SPS = bytes('27640016ac1b1a80a03dfe6e020202800001f400002710743003ff8001e84977971a1801ffc000f424bbcb85');
const SPS_CHANGED = bytes('27640016ac1b1a80a03dfe6e020202800001f400002710743003ff8001e84977971a1801ffc000f424bbcb87c2211a80');
const PPS = bytes('28ee3cb0');
const SLICE = bytes('2588840102030405');

interface SampleFields {
  playbackFlag: boolean;
  prefixSize: number;
  videoSamples: { size: number; frameData: Uint8Array }[];
  videoInfoBox: { sps: Uint8Array[]; pps: Uint8Array[] };
  createVideoSample(streamData: object, videoInfo: object): void;
  setVideoInfo(videoInfo: object, codecType: string): void;
}

function newPlayer(): SampleFields {
  return Object.assign(Object.create(VideoTagPlayer.prototype) as SampleFields, { playbackFlag: true, prefixSize: 4, videoSamples: [] });
}

const annexB = (...nals: number[][]): Uint8Array => Uint8Array.from(nals.flatMap((nal) => [0, 0, 0, 1, ...nal]));
const lengthPrefixed = (...nals: number[][]): Uint8Array => Uint8Array.from(nals.flatMap((nal) => [0, 0, 0, nal.length, ...nal]));

describe('VideoTagPlayer H.264 header', () => {
  it('changes the SPS inside a frame, and the sample size with it', () => {
    const player = newPlayer();
    player.createVideoSample({ frameData: annexB(SPS, PPS, SLICE), codecType: 'H264', timeStamp: { rtpTimestamp: 1 } }, { frameType: 'P' });
    const [sample] = player.videoSamples;
    expect(sample.frameData).toEqual(lengthPrefixed(SPS_CHANGED, PPS, SLICE));
    expect(sample.size).toBe(sample.frameData.byteLength);
  });

  it('changes the SPS of the init segment', () => {
    const player = newPlayer();
    player.setVideoInfo({ width: 640, height: 480, spsPayload: Uint8Array.from(SPS), ppsPayload: Uint8Array.from(PPS) }, 'H264');
    expect(player.videoInfoBox.sps[0]).toEqual(Uint8Array.from(SPS_CHANGED));
    expect(player.videoInfoBox.pps[0]).toEqual(Uint8Array.from(PPS));
  });

  it('leaves H.265 alone', () => {
    const player = newPlayer();
    // As H.264, the first byte would be an SPS.
    player.createVideoSample({ frameData: annexB(SPS), codecType: 'H265', timeStamp: { rtpTimestamp: 1 } }, { frameType: 'P' });
    expect(player.videoSamples[0].frameData).toEqual(lengthPrefixed(SPS));
  });
});
