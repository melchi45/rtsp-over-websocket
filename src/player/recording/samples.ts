// REQ-PLY-166: what an MP4 file is made of -- boxes, tracks, and the times of the samples. DOM-free.
// Taken from wisenet-camera-discovery (src/shared-v2/modules/recording), which has its own copy.

import type { MediaData, MediaSample } from '../mediaSession/mediaData';

export const VIDEO = 1;
export const AUDIO = 2;

// ---- Boxes ----

export type Part = Uint8Array | number[];

export const u16 = (value: number): number[] => [(value >>> 8) & 255, value & 255];
export const u32 = (value: number): number[] => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
export const u64 = (value: number): number[] => [...u32(Math.floor(value / 2 ** 32)), ...u32(value % 2 ** 32)];

export function join(parts: readonly Part[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

export const nameOf = (name: string): number[] => Array.from(name, (letter) => letter.charCodeAt(0));

export function box(name: string, ...parts: Part[]): Uint8Array {
  const size = 8 + parts.reduce((sum, part) => sum + part.length, 0);
  return join([u32(size), nameOf(name), ...parts]);
}
export const fullBox = (name: string, version: number, flags: number, ...parts: Part[]): Uint8Array =>
  box(name, [version, ...u32(flags).slice(1)], ...parts);

export interface Box { name: string; bytes: Uint8Array; content: Uint8Array }

/** The boxes that `data` consists of. Throws when a size is wrong. */
export function boxesOf(data: Uint8Array): Box[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const boxes: Box[] = [];
  for (let at = 0; at < data.length;) {
    let size = at + 8 <= data.length ? view.getUint32(at) : 0;
    let header = 8;
    if (size === 1 && at + 16 <= data.length) {
      size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12);
      header = 16;
    }
    if (size < header || at + size > data.length) throw new Error('not an MP4 box');
    boxes.push({ name: String.fromCharCode(...data.subarray(at + 4, at + 8)), bytes: data.subarray(at, at + size), content: data.subarray(at + header, at + size) });
    at += size;
  }
  return boxes;
}

export function find(boxes: readonly Box[], name: string): Box {
  const found = boxes.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
}

export const readU32 = (data: Uint8Array, at: number): number => new DataView(data.buffer, data.byteOffset).getUint32(at);

export function withU32(data: Uint8Array, at: number, value: number): Uint8Array {
  const copy = data.slice();
  new DataView(copy.buffer).setUint32(at, value);
  return copy;
}

// ---- Tracks ----

export interface Track {
  id: number;
  /** Its `trak` box, as the player made it. */
  trak: Uint8Array;
  timescale: number;
  /** In the file's time; null before the first sample. */
  start: number | null;
  nextTime: number;
  waiting: { sample: MediaSample; time: number }[];
  // For the final `moov`, one entry per sample or per piece.
  sizes: number[];
  durations: number[];
  offsets: number[];
  keys: number[];
  chunks: { offset: number; count: number }[];
}

function readTracks(init: Uint8Array): { ftyp: Uint8Array; mvhd: Uint8Array; tracks: Track[] } {
  const top = boxesOf(init);
  const moov = boxesOf(find(top, 'moov').content);
  const tracks = moov.filter(({ name }) => name === 'trak').map(({ bytes, content }): Track => {
    const inside = boxesOf(content);
    const mdhd = find(boxesOf(find(inside, 'mdia').content), 'mdhd').content;
    return {
      id: readU32(find(inside, 'tkhd').content, find(inside, 'tkhd').content[0] === 1 ? 20 : 12), trak: bytes, timescale: readU32(mdhd, mdhd[0] === 1 ? 20 : 12),
      start: null, nextTime: 0, waiting: [], sizes: [], durations: [], offsets: [], keys: [], chunks: [],
    };
  });
  return { ftyp: find(top, 'ftyp').bytes, mvhd: find(moov, 'mvhd').bytes, tracks };
}

export function numbers(values: readonly number[]): Uint8Array {
  const table = new Uint8Array(values.length * 4);
  const view = new DataView(table.buffer);
  values.forEach((value, i) => view.setUint32(i * 4, value));
  return table;
}

/** `moof` and `mdat` with the waiting samples of `tracks`. The data of each track is in one run, in their order. */
export function pieceOf(sequence: number, tracks: readonly Track[]): { moof: Uint8Array; mdat: Uint8Array } {
  const samplesOf = (track: Track): MediaSample[] => track.waiting.map(({ sample }) => sample);
  const moofWith = (dataAt: number): Uint8Array => {
    let at = dataAt;
    return box('moof', fullBox('mfhd', 0, 0, u32(sequence)), ...tracks.map((track) => {
      const samples = samplesOf(track);
      const run = numbers(samples.flatMap(({ data, duration, compositionTimeOffset, isKeyFrame }) =>
        [duration, data.length, isKeyFrame ? 0x02000000 : 0x01010000, compositionTimeOffset >>> 0]));
      const traf = box('traf',
        fullBox('tfhd', 0, 0x020000, u32(track.id)),
        fullBox('tfdt', 1, 0, u64(track.waiting[0].time)),
        fullBox('trun', 1, 0xf01, u32(samples.length), u32(at), run));
      at += samples.reduce((sum, { data }) => sum + data.length, 0);
      return traf;
    }));
  };
  return {
    moof: moofWith(moofWith(0).length + 8),
    mdat: box('mdat', ...tracks.flatMap((track) => samplesOf(track).map(({ data }) => data))),
  };
}

/** `moov` for pieces: no samples of its own. */
export const emptyMoov = (mvhd: Uint8Array, tracks: readonly Track[]): Uint8Array => box('moov', mvhd, ...tracks.map(({ trak }) => trak),
  box('mvex', ...tracks.map(({ id }) => fullBox('trex', 0, 0, u32(id), u32(1), u32(0), u32(0), u32(0)))));

/** Puts the player's samples on one clock that begins at the first key frame. */
export abstract class SampleWriter<Piece> {
  protected readonly ftyp: Uint8Array;
  protected readonly mvhd: Uint8Array;
  /** Video first. */
  protected readonly tracks: Track[];
  /** The player's time that is 0 in the file; null before the first key frame. */
  protected origin: number | null = null;
  /** The first picture's own offset. It is shown at 0, so all pictures get theirs without it. */
  private firstOffset = 0;

  constructor(init: Uint8Array, withAudio: boolean, created: Date) {
    const { ftyp, mvhd, tracks } = readTracks(init);
    this.ftyp = ftyp;
    // Seconds since 1904; the player leaves it at 1.
    const seconds = Math.floor(created.getTime() / 1000) + 2082844800;
    this.mvhd = mvhd[8] === 0 ? withU32(withU32(mvhd, 12, seconds), 16, seconds) : mvhd;
    this.tracks = tracks.filter(({ id }) => id === VIDEO || (withAudio && id === AUDIO)).sort((a, b) => a.id - b.id);
    if (this.tracks[0]?.id !== VIDEO) throw new Error('no video');
  }

  /** Seconds of video so far. */
  get seconds(): number {
    const video = this.tracks[0];
    return video.start === null ? 0 : (video.nextTime - video.start) / video.timescale;
  }

  /** Whether `media` goes on where the file is; else a new file must begin. */
  follows(media: MediaData): boolean {
    if (media.type !== 'video' || this.origin === null) return media.type !== 'init';
    const gap = media.decodeTime - this.origin - this.tracks[0].nextTime;
    return gap >= -media.timescale / 100 && gap <= 5 * media.timescale;
  }

  /** Whether a piece ends before this picture. `length`: of what waits, in seconds. */
  protected abstract isEnd(sample: MediaSample, length: number): boolean;
  /** What waits, as a piece. */
  protected abstract flush(): Piece[];

  /** What to write now; often nothing. */
  add(media: MediaData): Piece[] {
    if (media.type === 'init') return [];
    const track = this.tracks.find(({ id }) => id === (media.type === 'video' ? VIDEO : AUDIO));
    if (track === undefined || (this.origin === null && media.type === 'audio')) return [];
    const pieces: Piece[] = [];
    // Sound that was placed by the presentation clock moves with the pictures; from a player that let
    // the clocks drift apart (before 1.1.26) it was placed by the decode clock.
    const moved = media.type === 'audio' && Math.abs(this.firstOffset) <= media.timescale / 2 ? this.firstOffset : 0;
    let time = media.decodeTime - (this.origin ?? 0) - moved;
    for (const sample of media.samples) {
      const start = time;
      time += sample.duration;
      if (this.origin === null) {
        if (!sample.isKeyFrame) continue;
        this.origin = start;
        this.firstOffset = sample.compositionTimeOffset;
        this.append(track, this.shown(sample), 0);
        time = sample.duration;
        continue;
      }
      // Sound from before the first picture, or again after the player moved its clock back.
      if (media.type === 'audio' && start < track.nextTime - sample.duration / 2) continue;
      const at = Math.max(start, track.nextTime);
      this.stretch(track, at);
      if (media.type === 'video' && track.waiting.length > 0 && this.isEnd(sample, (at - track.waiting[0].time) / track.timescale)) pieces.push(...this.flush());
      this.append(track, media.type === 'video' ? this.shown(sample) : sample, at);
    }
    return pieces;
  }

  private shown(sample: MediaSample): MediaSample {
    return this.firstOffset === 0 ? sample : { ...sample, compositionTimeOffset: sample.compositionTimeOffset - this.firstOffset };
  }

  /** After a gap: the sample before lasts until `time`. */
  private stretch(track: Track, time: number): void {
    const gap = time - track.nextTime;
    if (track.start === null || gap <= 0) return;
    const before = track.waiting[track.waiting.length - 1];
    if (before !== undefined) before.sample = { ...before.sample, duration: before.sample.duration + gap };
    track.durations[track.durations.length - 1] += gap;
    track.nextTime = time;
  }

  private append(track: Track, sample: MediaSample, time: number): void {
    track.start ??= time;
    track.waiting.push({ sample, time });
    track.sizes.push(sample.data.length);
    track.durations.push(sample.duration);
    track.offsets.push(sample.compositionTimeOffset);
    if (sample.isKeyFrame) track.keys.push(track.sizes.length);
    track.nextTime = time + sample.duration;
  }
}
