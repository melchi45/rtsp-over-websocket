/**
 * Type declarations for the vendored mux.js-derived fragmented-MP4 box
 * builder (the legacy player’s Util/mp4Generator.js, copied verbatim — not
 * rewritten, matching this migration's treatment of ffmpeg.js/ffmpegAAC.js/
 * minizip-asm.js). Shapes below reflect what videoTagPlayer.js actually
 * passes in, not the full internal box-building surface.
 */
export interface Mp4TimeStamp {
  rtpTimestamp?: number | string;
  timestamp?: number;
  timestamp_usec?: number;
  timezone?: number;
  utcTimeStamp?: number;
  mode?: string;
}

export interface Mp4Sample {
  size: number;
  frameData: Uint8Array;
  frameInfo?: unknown;
  timeStamp: Mp4TimeStamp;
  frameDuration?: number;
  duration?: number;
  rtpTimestamp?: number;
  /** trun sample_composition_time_offset (PTS - DTS). Only honored on the `frameDuration`-based
   * video trun path (videoTagPlayer.ts's live-mode samples) — see mp4Generator.js's videoTrun(). */
  compositionTimeOffset?: number;
}

export interface Mp4VideoTrackInfo {
  id: number;
  width: number;
  height: number;
  type: 'video';
  codecType: string;
  /** H264/H265 only. Must be omitted (not `[undefined]`) for every other codecType — mp4Generator.js's
   * videoSample() only skips its NAL-length-prefixed SPS/PPS/VPS pre-processing when the field is
   * literally absent (`track.sps || []`); a present-but-`[undefined]`-element array still iterates and
   * crashes reading `.byteLength` off that `undefined` element. */
  sps?: (Uint8Array | undefined)[];
  pps?: (Uint8Array | undefined)[];
  profileIdc?: number;
  profileCompatibility?: number;
  levelIdc?: number;
  profileTierLevel?: number[];
  vps?: (Uint8Array | undefined)[];
  /** Shared by VP9 (`vpcC`) and AV1 (`av1C`) — the codec's own sequence/frame profile number. */
  profile?: number;
  /** VP9 only (`vpcC`) — from `VP9HeaderParser`'s `VP9FrameHeader`. */
  bitDepth?: number;
  colorSpace?: number;
  colorRange?: number;
  subsamplingX?: number;
  subsamplingY?: number;
  /** AV1 only (`av1C`) — from `AV1HeaderParser`'s `AV1FrameHeader`. */
  seqLevelIdx0?: number;
  seqTier0?: number;
  highBitdepth?: number;
  twelveBit?: number;
  monoChrome?: number;
  chromaSubsamplingX?: number;
  chromaSubsamplingY?: number;
  chromaSamplePosition?: number;
  /** AV1 only — the raw Sequence Header OBU bytes (`AV1FrameHeader.obuStart`/`obuEnd` slice of the source frame data), used verbatim as `av1C`'s `configOBUs`. */
  configObu?: Uint8Array;
}

export interface Mp4AudioTrackInfo {
  id: number;
  channelcount: number;
  samplesize: number;
  type: 'audio';
  codecType: string;
  audioobjecttype: number;
  samplingfrequencyindex: number;
  samplingDuration: number;
  interleavedId: number;
}

export interface Mp4BoxInfo {
  id: number;
  samples: Mp4Sample[];
  baseMediaDecodeTime: number;
  type: 'video' | 'audio';
  defaultSampleDuration?: number;
  /** Video: mark key frames by each sample's `frameInfo.frameType` (REQ-PLY-159). Without it the first sample counts as one. */
  hasKeyFrameFlags?: boolean;
}

export function initSegment(tracks: (Mp4VideoTrackInfo | Mp4AudioTrackInfo)[]): Uint8Array;
export function mediaSegment(sequenceNumber: number, tracks: [Mp4BoxInfo], data: Uint8Array): Uint8Array;
export function dualTrackMediaSegment(sequenceNumber: number, tracks: [Mp4BoxInfo, Mp4BoxInfo], data: [Uint8Array, Uint8Array]): Uint8Array;
