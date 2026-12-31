/** What a `<video>` player gives to its `SourceBuffer`, for a host that records it (REQ-PLY-153). */
export interface MediaSample {
  /** H.264 and H.265 with 4-byte lengths, as in an MP4 file. Shared with the player: do not change it. */
  data: Uint8Array;
  /** In units of `timescale`. */
  duration: number;
  compositionTimeOffset: number;
  isKeyFrame: boolean;
}

export type MediaData =
  /** `ftyp` and `moov`. Comes again when the video or audio format changes. */
  | { type: 'init'; data: Uint8Array }
  /** In decoding order. `decodeTime` is that of the first sample, on one clock for video and audio; it starts again with a new session. Audio also has the silence that the player adds when the camera sends no sound. */
  | { type: 'video' | 'audio'; timescale: number; decodeTime: number; samples: MediaSample[] };

export type MediaCallback = (media: MediaData) => void;
