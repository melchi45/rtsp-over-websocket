// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoTagPlayer } from './VideoTagPlayer';

interface Internals {
  segmentArray: Uint8Array[];
  appended: Uint8Array[];
  audioCodecHint?: string;
  videoSamples: object[];
  createInitSegment(): void;
  createVideoSegment(boxSize?: number): void;
  setAudioInfo(info: object): void;
}

/** Ready to append, as after `sourceopen`. */
function newPlayer(audioCodecHint?: string): Internals {
  vi.stubGlobal('VTTCue', class {});
  const appended: Uint8Array[] = [];
  return Object.assign(Object.create(VideoTagPlayer.prototype) as Internals, {
    appended, audioCodecHint, audioFormatTimer: null, audioCodecInfo: { codecType: 0, bitrate: 0 }, videoSegments: new WeakSet(), realAacActive: false, opusActive: false, sourceBufferAudioIsOpus: false,
    playbackFlag: false, videoSamples: [], audioSamples: [], segmentArray: [], boxStartTime: [], baseVideoTime: 0, baseAudioTime: 0, sequenseNum: 1,
    mediaCallback: null, lastInitSegment: null, timestampTextTrackId: 0, videoElement: { textTracks: [{ addCue: () => {} }] },
    sourceBuffer: { updating: false, appendBuffer: (data: Uint8Array) => appended.push(data) }, isSourceBufferDetached: () => false, resetBaseDecodingTime: () => undefined,
    videoInfoBox: { id: 1, width: 64, height: 48, type: 'video', codecType: 'H264', sps: [Uint8Array.of(0x67, 0x42, 0, 0x1e)], pps: [Uint8Array.of(0x68, 0xce)], profileIdc: 66, profileCompatibility: 0, levelIdc: 30 },
    audioInfo: { id: 2, channelcount: 1, samplesize: 8, type: 'audio', codecType: 'AAC', audioobjecttype: 2, samplingfrequencyindex: 11, samplingDuration: 1280, interleavedId: 2 }
  });
}
function addKeyFrame(player: Internals): void {
  player.videoSamples = [{ size: 1, frameData: Uint8Array.of(7), frameInfo: { frameType: 'I' }, timeStamp: { rtpTimestamp: 1 }, frameDuration: 400 }];
  player.createVideoSegment(1);
}
const kinds = (segments: Uint8Array[]) => segments.map((segment) => String.fromCharCode(...segment.subarray(4, 8)));

describe('REQ-PLY-174: the first segments and the audio format', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('waits for it, and then gives one init segment and the key frame', () => {
    const player = newPlayer('AAC');
    player.createInitSegment();
    addKeyFrame(player);
    expect(player.appended).toEqual([]);
    player.setAudioInfo({ codecType: 'AAC', bitrate: 64, interleavedId: 2, channelCount: 2, samplingFrequencyIndex: 3, sampleRate: 48000 });
    expect(kinds([...player.appended, ...player.segmentArray])).toEqual(['ftyp', 'moof']);
    expect(player.appended).toHaveLength(1);
  });

  it('does not wait for ever', () => {
    const player = newPlayer('AAC');
    player.createInitSegment();
    addKeyFrame(player);
    vi.advanceTimersByTime(300);
    expect(kinds(player.appended)).toEqual(['ftyp']);
  });

  it.each([undefined, 'G711'])('does not wait at all without such sound (%s)', (hint) => {
    const player = newPlayer(hint);
    player.createInitSegment();
    expect(player.appended).toHaveLength(1);
  });
});
