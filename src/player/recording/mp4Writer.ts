// REQ-PLY-166, from wisenet-camera-discovery like samples.ts: an MP4 file, piece by piece, from the samples that
// the player gives. DOM-free. Nothing is encoded again.
//
// While it is written the file is fragmented (`moov`, then `moof` + `mdat` again and
// again), so it plays up to the last piece after a power cut. finish() appends a
// complete `moov` and turns a placeholder at the start into the header of one `mdat`
// around everything before it: then it is an ordinary MP4 file that every player
// can seek in.

import {
  box, boxesOf, emptyMoov, find, fullBox, join, nameOf, numbers, pieceOf, readU32, SampleWriter, u16, u32, u64, withU32, type Track,
} from './samples';
import type { MediaSample } from '../mediaSession/mediaData';

/** What finish() returns: append the first, then write the second over the bytes at `offset`. */
export interface FileEnd { append: Uint8Array; patch: Uint8Array; offset: number }

/** A piece without a key frame ends after this many seconds. */
const MAX_PIECE_S = 1;

/** Equal neighbours as [count, value]. */
function runs(values: readonly number[]): [number, number][] {
  const found: [number, number][] = [];
  for (const value of values) {
    const last = found[found.length - 1];
    if (last !== undefined && last[1] === value) last[0]++;
    else found.push([1, value]);
  }
  return found;
}

function pairs(entries: readonly (readonly [number, number])[]): Uint8Array {
  const table = new Uint8Array(entries.length * 8);
  const view = new DataView(table.buffer);
  entries.forEach(([a, b], i) => {
    view.setUint32(i * 8, a);
    view.setUint32(i * 8 + 4, b >>> 0);
  });
  return table;
}

/** Of `movieTimescale` in `mvhd`; the player uses one for all. */
const durationIn = (track: Track, timescale: number): number => Math.round((track.durations.reduce((sum, value) => sum + value, 0) * timescale) / track.timescale);

export class Mp4Writer extends SampleWriter<Uint8Array> {
  /** Write this first. */
  readonly head: Uint8Array;
  private readonly placeholderAt: number;
  private position: number;
  private sequence = 1;

  constructor(init: Uint8Array, withAudio: boolean, created: Date) {
    super(init, withAudio, created);
    this.head = join([this.ftyp, box('free', new Uint8Array(8)), emptyMoov(this.mvhd, this.tracks)]);
    this.placeholderAt = this.ftyp.length;
    this.position = this.head.length;
  }

  /** Bytes given out so far. */
  get size(): number {
    return this.position;
  }

  protected isEnd({ isKeyFrame }: MediaSample, length: number): boolean {
    return isKeyFrame || length >= MAX_PIECE_S;
  }

  protected flush(): Uint8Array[] {
    const tracks = this.tracks.filter(({ waiting }) => waiting.length > 0);
    if (tracks.length === 0) return [];
    const { moof, mdat } = pieceOf(this.sequence++, tracks);
    let at = this.position + moof.length + 8;
    for (const track of tracks) {
      track.chunks.push({ offset: at, count: track.waiting.length });
      at += track.waiting.reduce((sum, { sample }) => sum + sample.data.length, 0);
      track.waiting = [];
    }
    this.position += moof.length + mdat.length;
    return [moof, mdat];
  }

  /** null when there was no picture. */
  finish(): FileEnd | null {
    if (this.origin === null) return null;
    const rest = join(this.flush());
    const movie = this.mvhd.subarray(8);
    const timescaleAt = movie[0] === 1 ? 20 : 12;
    const timescale = readU32(movie, timescaleAt);
    const tracks = this.tracks.filter(({ sizes }) => sizes.length > 0);
    const delayOf = (track: Track): number => Math.round((track.start! * timescale) / track.timescale);
    const longest = Math.max(...tracks.map((track) => delayOf(track) + durationIn(track, timescale)));
    const moov = box('moov', withU32(this.mvhd, 8 + (movie[0] === 1 ? 28 : 16), longest), ...tracks.map((track) => this.trakOf(track, timescale, delayOf(track))));
    const size = this.position - this.placeholderAt;
    return { append: join([rest, moov]), patch: join([u32(1), nameOf('mdat'), u64(size)]), offset: this.placeholderAt };
  }

  private trakOf(track: Track, timescale: number, delay: number): Uint8Array {
    const inside = boxesOf(boxesOf(track.trak)[0].content);
    const mdia = boxesOf(find(inside, 'mdia').content);
    const minf = boxesOf(find(mdia, 'minf').content);
    const stsd = find(boxesOf(find(minf, 'stbl').content), 'stsd').bytes;
    const tkhd = find(inside, 'tkhd').bytes;
    const mdhd = find(mdia, 'mdhd').bytes;
    const duration = durationIn(track, timescale);
    const parts: Uint8Array[] = [withU32(tkhd, 8 + (tkhd[8] === 1 ? 32 : 20), delay + duration)];
    // Sound that begins after the picture: an empty stretch first.
    if (delay > 0) parts.push(box('edts', fullBox('elst', 0, 0, u32(2), u32(delay), u32(0xffffffff), u16(1), u16(0), u32(duration), u32(0), u16(1), u16(0))));
    const chunkRuns = track.chunks.map(({ count }, i): [number, number] => [i + 1, count]).filter(([, count], i, list) => i === 0 || list[i - 1][1] !== count);
    const stbl: Uint8Array[] = [
      stsd,
      fullBox('stts', 0, 0, u32(runs(track.durations).length), pairs(runs(track.durations))),
      fullBox('stsc', 0, 0, u32(chunkRuns.length), numbers(chunkRuns.flatMap(([first, count]) => [first, count, 1]))),
      fullBox('stsz', 0, 0, u32(0), u32(track.sizes.length), numbers(track.sizes)),
      fullBox('co64', 0, 0, u32(track.chunks.length), pairs(track.chunks.map(({ offset }) => [Math.floor(offset / 2 ** 32), offset % 2 ** 32]))),
    ];
    if (track.offsets.some((offset) => offset !== 0)) stbl.push(fullBox('ctts', 1, 0, u32(runs(track.offsets).length), pairs(runs(track.offsets))));
    if (track.keys.length < track.sizes.length) stbl.push(fullBox('stss', 0, 0, u32(track.keys.length), numbers(track.keys)));
    parts.push(box('mdia',
      withU32(mdhd, 8 + (mdhd[8] === 1 ? 28 : 16), durationIn(track, track.timescale)), find(mdia, 'hdlr').bytes,
      box('minf', ...minf.filter(({ name }) => name !== 'stbl').map(({ bytes }) => bytes), box('stbl', ...stbl))));
    return box('trak', ...parts);
  }
}
