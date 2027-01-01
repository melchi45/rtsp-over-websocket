import type { MediaData } from '../mediaSession/mediaData';
import { Mp4Writer } from './mp4Writer';

/** One finished MP4 file. */
export interface RecordedFile {
  blob: Blob;
  /** Of video. */
  seconds: number;
  startedAt: Date;
}

export interface RecordingOptions {
  /** Default true. */
  audio?: boolean;
  /** The recording ends by itself here: it is kept in the browser. Default 1 GiB. */
  maxBytes?: number;
}

const DEFAULT_MAX_BYTES = 1024 ** 3;
/** Pieces are handed to the browser as a Blob in portions: it can put those on the disk. */
const PORTION = 16 * 1024 ** 2;
/** The audio format is known shortly after the first picture. What came before that is not worth a file. */
const MIN_SECONDS = 2;

const areEqual = (a: Uint8Array | null, b: Uint8Array): boolean => a !== null && a.length === b.length && a.every((byte, i) => byte === b[i]);

/** REQ-PLY-166: MP4 files in memory from what `mediaCallback` gives. Another format or a long gap begins another file. */
export class Recorder {
  readonly files: RecordedFile[] = [];
  private init: Uint8Array | null = null;
  private writer: Mp4Writer | null = null;
  private parts: Blob[] = [];
  private pieces: Uint8Array<ArrayBuffer>[] = [];
  private portion = 0;
  private startedAt = new Date();
  private finishedBytes = 0;
  private isFull = false;

  /** `onFull`: once, when `maxBytes` is reached. */
  constructor(private readonly options: RecordingOptions = {}, private readonly onFull: () => void = () => undefined) {}

  get seconds(): number {
    return this.files.reduce((sum, { seconds }) => sum + seconds, this.writer?.seconds ?? 0);
  }

  readonly take = (media: MediaData): void => {
    if (this.isFull) return;
    if (media.type === 'init') {
      if (areEqual(this.init, media.data)) return;
      this.endFile(MIN_SECONDS);
      this.init = media.data.slice();
      return;
    }
    if (this.writer !== null && !this.writer.follows(media)) this.endFile();
    if (this.writer === null) {
      if (this.init === null || media.type !== 'video' || !media.samples.some(({ isKeyFrame }) => isKeyFrame)) return;
      this.startedAt = new Date();
      this.writer = new Mp4Writer(this.init, this.options.audio ?? true, this.startedAt);
      this.put(this.writer.head.slice());
    }
    this.writer.add(media).forEach((piece) => this.put(piece));
    if (this.finishedBytes + this.writer.size >= (this.options.maxBytes ?? DEFAULT_MAX_BYTES)) {
      this.isFull = true;
      this.endFile();
      this.onFull();
    }
  };

  /** Ends it. Empty when there was no picture. */
  finish(): RecordedFile[] {
    this.endFile();
    this.isFull = true;
    return this.files;
  }

  private put(piece: Uint8Array): void {
    this.pieces.push(piece as Uint8Array<ArrayBuffer>);
    this.portion += piece.length;
    if (this.portion < PORTION) return;
    this.parts.push(new Blob(this.pieces));
    this.pieces = [];
    this.portion = 0;
  }

  private endFile(minSeconds = 0): void {
    const writer = this.writer;
    if (writer === null) return;
    this.writer = null;
    const { seconds } = writer;
    const end = writer.finish();
    if (end !== null && seconds >= minSeconds) {
      this.put(end.append);
      const all = new Blob([...this.parts, ...this.pieces]);
      const patch = end.patch as Uint8Array<ArrayBuffer>;
      this.files.push({
        blob: new Blob([all.slice(0, end.offset), patch, all.slice(end.offset + patch.length)], { type: 'video/mp4' }),
        seconds,
        startedAt: this.startedAt
      });
      this.finishedBytes += all.size;
    }
    this.parts = [];
    this.pieces = [];
    this.portion = 0;
  }
}
