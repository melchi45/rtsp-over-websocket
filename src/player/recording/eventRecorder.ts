import type { MediaData } from '../mediaSession/mediaData';
import { Recorder, type RecordedFile, type RecordingOptions } from './recorder';

export interface EventRecordingOptions extends RecordingOptions {
  /** Video from before the event, in seconds: this much, back to a key frame. Default 5. */
  before?: number;
  /** How long it goes on after the event, in seconds. Default 10. */
  after?: number;
  /** Only these; without it all. */
  events?: readonly RecordingEvent[];
}

/** What can start one. `manual`: `triggerRecording()`. */
export type RecordingEvent = 'motion' | 'fire' | 'temperature' | 'digitalInput' | 'relay' | 'audio' | 'manual';

export interface EventRecording extends RecordedFile {
  /** What it was made for, each once. */
  events: RecordingEvent[];
}

/** A state that is on and not repeated counts for this long: some cameras never say "off". */
const MAX_HOLD_MS = 5 * 60 * 1000;
const MAX_KEPT_BYTES = 64 * 1024 ** 2;

interface Group { media: MediaData[]; start: number; bytes: number }

/** The last seconds of a stream, from a key frame on. */
class BeforeBuffer {
  private groups: Group[] = [];
  constructor(private readonly seconds: number) {}

  add(media: MediaData): void {
    if (media.type === 'init') return;
    const last = this.groups.at(-1);
    const bytes = media.samples.reduce((sum, { data }) => sum + data.length, 0);
    const start = media.decodeTime / media.timescale;
    if (media.type === 'video' && media.samples.some(({ isKeyFrame }) => isKeyFrame)) {
      if (last !== undefined && (start < last.start || start - last.start > 600)) this.groups = []; // the camera's clock was set
      this.groups.push({ media: [media], start, bytes });
    } else if (last !== undefined) {
      last.media.push(media);
      last.bytes += bytes;
    }
    if (media.type !== 'video') return;
    while (this.groups.length > 1 && start - this.groups[1].start >= this.seconds) this.groups.shift();
    while (this.groups.reduce((sum, group) => sum + group.bytes, 0) > MAX_KEPT_BYTES) this.groups.shift();
  }

  clear(): void {
    this.groups = [];
  }

  take(): MediaData[] {
    const media = this.groups.flatMap((group) => group.media);
    this.clear();
    return media;
  }
}

/** REQ-PLY-168: a file around each event. Times in milliseconds. */
export class EventRecorder {
  private readonly buffer: BeforeBuffer;
  private init: MediaData | null = null;
  private recorder: Recorder | null = null;
  private until = 0;
  /** States that are on, with the time of their last message. */
  private readonly on = new Map<string, number>();
  private events = new Set<RecordingEvent>();

  constructor(private readonly options: EventRecordingOptions, private readonly onFile: (file: EventRecording) => void, private readonly now: () => number = () => Date.now()) {
    this.buffer = new BeforeBuffer(options.before ?? 5);
  }

  get isRecording(): boolean {
    return this.recorder !== null;
  }

  /** `key`: one window, rule or input; null with `isActive` false: all of this kind. */
  note(event: RecordingEvent, key: string | null, isActive: boolean): void {
    if (this.options.events !== undefined && event !== 'manual' && !this.options.events.includes(event)) return;
    const now = this.now();
    if (!isActive) {
      const ended = [...this.on.keys()].filter((name) => (key === null ? name.startsWith(`${event}|`) : name === `${event}|${key}`));
      ended.forEach((name) => this.on.delete(name));
      if (ended.length === 0) return;
    } else if (key !== null) this.on.set(`${event}|${key}`, now);
    this.until = now + (this.options.after ?? 10) * 1000;
    if (isActive) this.events.add(event);
  }

  readonly take = (media: MediaData): void => {
    if (media.type === 'init') {
      this.init = media;
      if (this.recorder === null) this.buffer.clear();
      this.recorder?.take(media);
      return;
    }
    const now = this.now();
    for (const [name, heard] of this.on) if (now - heard > MAX_HOLD_MS) this.on.delete(name);
    const isWanted = this.on.size > 0 || now < this.until;
    if (isWanted && this.recorder === null && this.init !== null) {
      this.recorder = new Recorder(this.options, () => this.end());
      this.recorder.take(this.init);
      this.buffer.take().forEach(this.recorder.take);
    } else if (!isWanted && this.recorder !== null) this.end();
    if (this.recorder !== null) this.recorder.take(media);
    else this.buffer.add(media);
  };

  /** Ends the file that is being made. */
  end(): void {
    const recorder = this.recorder;
    this.recorder = null;
    const events = [...this.events];
    this.events = new Set([...this.on.keys()].map((name) => name.split('|')[0] as RecordingEvent));
    recorder?.finish().forEach((file) => this.onFile({ ...file, events }));
  }
}
