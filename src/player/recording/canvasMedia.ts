import type { AudioInfo, AudioStreamData, VideoInfo, VideoStreamData } from '../mediaSession';
import type { MediaCallback, MediaData, MediaSample } from '../mediaSession/mediaData';
import { declareNoReorderInSample } from '../util/h264NoReorder';
import { initSegment, type Mp4AudioTrackInfo, type Mp4VideoTrackInfo } from '../vendor/mp4Generator';
import { mp4VideoTrack, startCodesToLengths } from './mp4Track';

/** As in VideoTagPlayer; camera times are in milliseconds. */
const TIME_SCALE = 10000;
const PER_MS = 10;
/** The camera's clock was set, or the recording of a recorder has a gap. */
const MAX_STEP_BACK = 2 * TIME_SCALE;
const MAX_STEP = 10 * TIME_SCALE;
const AAC_SAMPLES = 1024;
const OPUS_SAMPLES = 960;

const CODECS = ['H264', 'H265', 'VP9', 'AV1'];

const areEqual = (a: Uint8Array | null, b: Uint8Array): boolean => a !== null && a.length === b.length && a.every((byte, i) => byte === b[i]);

/**
 * REQ-PLY-165: `mediaCallback` for a stream that is drawn on a `<canvas>`. Nobody else makes MP4 samples of it: the frames go to the decoder
 * as they come. H.264, H.265, VP9 and AV1, with AAC or Opus sound. Without a callback it only remembers the audio format.
 */
export class CanvasMedia {
  private callback: MediaCallback | null = null;
  private video: Mp4VideoTrackInfo | null = null;
  private audio: Mp4AudioTrackInfo | null = null;
  private init: Uint8Array | null = null;
  /** The camera's time that is 0 here. */
  private base: number | null = null;
  /** The latest picture so far; one with B-frames after it comes earlier. */
  private latest = 0;
  /** Its duration is known when the next one comes. */
  private waiting: { sample: MediaSample; time: number } | null = null;
  private audioTime: number | null = null;

  setCallback(callback: MediaCallback | null): void {
    this.callback = callback;
    this.waiting = null;
    if (this.init !== null) this.tell({ type: 'init', data: this.init });
  }

  /** Another stream begins. */
  reset(): void {
    this.video = this.audio = this.init = this.base = this.waiting = this.audioTime = null;
    this.latest = 0;
  }

  /** Does not change `stream`. */
  onVideo({ codecType, frameData, timeStamp }: VideoStreamData, info: VideoInfo): void {
    if (this.callback === null || !CODECS.includes(codecType)) return;
    const isKeyFrame = info.frameType === 'I';
    if (isKeyFrame) {
      const track = trackOf(codecType, info);
      if (track !== null) this.video = track;
      this.tellInit();
    }
    if (this.init === null) return;

    const data = frameData.slice();
    const isNal = codecType === 'H264' || codecType === 'H265';
    if (isNal) startCodesToLengths(data);

    const clock = Number(timeStamp.rtpTimestamp) * PER_MS;
    if (!Number.isFinite(clock)) return;
    this.base ??= clock;
    const step = clock - this.base - this.latest;
    if (step < -MAX_STEP_BACK || step > MAX_STEP) this.base = clock - this.latest - TIME_SCALE / 25;
    const shownAt = clock - this.base;
    this.latest = Math.max(this.latest, shownAt);
    const time = Math.max(this.latest, this.waiting === null ? 0 : this.waiting.time + 1);
    this.flush(time);
    this.waiting = {
      time,
      sample: { data: codecType === 'H264' ? declareNoReorderInSample(data) : data, duration: 0, compositionTimeOffset: shownAt - time, isKeyFrame }
    };
  }

  onAudio({ codecType, frameData }: AudioStreamData, info: AudioInfo): void {
    if (codecType !== 'AAC' && codecType !== 'OPUS') return;
    const isAac = codecType === 'AAC';
    const rate = info.sampleRate ?? (isAac ? 16000 : 48000);
    const duration = Math.round(((isAac ? AAC_SAMPLES : OPUS_SAMPLES) / rate) * TIME_SCALE);
    const audio: Mp4AudioTrackInfo = {
      id: 2, type: 'audio', codecType, channelcount: info.channelCount ?? 1, samplesize: 8, audioobjecttype: isAac ? 2 : 0,
      samplingfrequencyindex: isAac ? info.samplingFrequencyIndex ?? 8 : 0, samplingDuration: duration, interleavedId: 0
    };
    if (this.audio === null || this.audio.codecType !== codecType || this.audio.channelcount !== audio.channelcount || this.audio.samplingfrequencyindex !== audio.samplingfrequencyindex) {
      this.audio = audio; // also without a callback: a recording that begins later has one init segment then
      if (this.callback !== null && this.video !== null) this.tellInit();
    }
    if (this.callback === null || this.init === null || this.base === null) return;
    // By the time it came: the camera's two clocks need not agree (REQ-PLY-151). Then one after the other.
    if (this.audioTime === null || Math.abs(this.audioTime - this.latest) > TIME_SCALE / 2) this.audioTime = this.latest;
    this.tell({ type: 'audio', timescale: TIME_SCALE, decodeTime: this.audioTime, samples: [{ data: frameData.slice(), duration, compositionTimeOffset: 0, isKeyFrame: true }] });
    this.audioTime += duration;
  }

  private flush(until: number): void {
    if (this.waiting === null) return;
    const { sample, time } = this.waiting;
    this.waiting = null;
    this.tell({ type: 'video', timescale: TIME_SCALE, decodeTime: time, samples: [{ ...sample, duration: until - time }] });
  }

  private tellInit(): void {
    if (this.video === null) return;
    const init = initSegment(this.audio === null ? [this.video] : [this.video, this.audio]);
    if (areEqual(this.init, init)) return;
    this.init = init;
    this.waiting = null;
    this.tell({ type: 'init', data: init });
  }

  private tell(media: MediaData): void {
    try {
      this.callback?.(media);
    } catch (error) {
      console.error('mediaCallback failed:', error); // the host's mistake must not stop the video
    }
  }
}

/** null: the key frame came without what a track needs. */
function trackOf(codecType: string, info: VideoInfo): Mp4VideoTrackInfo | null {
  const { spsPayload: sps, ppsPayload: pps, width, height } = info;
  if (!width || !height) return null;
  if (codecType === 'H264') {
    if (!sps || !pps) return null;
    return mp4VideoTrack(codecType, { ...info, profileIdc: sps[1], levelIdc: sps[3] }, width, height);
  }
  if (codecType === 'H265' && (!sps || !pps || !info.vpsPayload || !info.profileTierLevel)) return null;
  return mp4VideoTrack(codecType, info, width, height);
}
