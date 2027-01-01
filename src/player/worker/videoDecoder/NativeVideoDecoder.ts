import { startCodesToLengths } from '../../recording/mp4Track';
import { declareNoReorderInSample } from '../../util/h264NoReorder';

export interface NativeFrame {
  frameType: string;
  frameData: Uint8Array;
  width?: number;
  height?: number;
  /** With a key frame: `avc1...` or `hvc1...`. */
  codecInfo?: string | null;
}

/** More pictures than this inside: the decoder holds them back, or is too slow. */
const MAX_INSIDE = 16;

/**
 * REQ-PLY-169: H.264 and H.265 for the canvas with the browser's own decoder, which uses the graphics card where it can. Pictures come when
 * they are ready, each with the frame it belongs to. `onFail` once, when it cannot go on: with the frames since the last key frame, for another decoder.
 */
export class NativeVideoDecoder<Frame extends NativeFrame> {
  private decoder: VideoDecoder | null = null;
  private codec = '';
  private sinceKey: Frame[] = [];
  /** Frames that came while the configuration was checked. */
  private early: Frame[] | null = null;
  private readonly inside = new Map<number, Frame>();
  private timestamp = 0;
  private output: Promise<void> = Promise.resolve();
  private isEnded = false;

  constructor(
    private readonly codecType: string,
    private readonly onPicture: (i420: Uint8Array, frame: Frame) => void,
    private readonly onFail: (frames: Frame[], reason: string) => void
  ) {}

  static get isAvailable(): boolean {
    return typeof VideoDecoder !== 'undefined';
  }

  decode(frame: Frame): void {
    if (this.isEnded) return;
    if (frame.frameType === 'I') {
      this.sinceKey = [];
      if (frame.codecInfo !== undefined && frame.codecInfo !== null && frame.codecInfo !== this.codec && this.early === null) void this.configure(frame.codecInfo);
    } else if (this.sinceKey.length === 0) return; // nothing to build on
    this.sinceKey.push(frame);
    if (this.early !== null) this.early.push(frame);
    else this.submit(frame);
  }

  close(): void {
    this.isEnded = true;
    this.inside.clear();
    this.sinceKey = [];
    if (this.decoder !== null && this.decoder.state !== 'closed') this.decoder.close();
  }

  private async configure(codecInfo: string): Promise<void> {
    this.early = [];
    this.codec = codecInfo;
    // `hev1`: the parameter sets are inside the frames. No `description`: the frames have start codes.
    const config: VideoDecoderConfig = { codec: codecInfo.replace(/^hvc1/, 'hev1'), optimizeForLatency: true };
    const isSupported = await VideoDecoder.isConfigSupported(config).then(({ supported }) => supported === true, () => false);
    if (this.isEnded) return;
    if (!isSupported) return this.fail(`${config.codec} is not supported`);
    try {
      this.decoder ??= new VideoDecoder({ output: (picture) => this.take(picture), error: (error) => this.fail(String(error)) });
      this.decoder.configure(config);
    } catch (error) {
      return this.fail(String(error));
    }
    const early = this.early;
    this.early = null;
    early.forEach((frame) => this.submit(frame));
  }

  private submit(frame: Frame): void {
    if (this.isEnded || this.decoder === null) return;
    if (this.inside.size >= MAX_INSIDE) return this.fail('pictures do not come out');
    const timestamp = this.timestamp++;
    this.inside.set(timestamp, frame);
    try {
      this.decoder.decode(new EncodedVideoChunk({ type: frame.frameType === 'I' ? 'key' : 'delta', timestamp, data: this.dataOf(frame) }));
    } catch (error) {
      this.fail(String(error));
    }
  }

  /** REQ-PLY-152: an H.264 header that leaves it open makes the decoder hold pictures back. */
  private dataOf({ frameType, frameData }: Frame): Uint8Array<ArrayBuffer> {
    const data = frameData as Uint8Array<ArrayBuffer>;
    if (this.codecType !== 'H264' || frameType !== 'I') return data;
    const sample = data.slice();
    startCodesToLengths(sample);
    const changed = declareNoReorderInSample(sample) as Uint8Array<ArrayBuffer>;
    const view = new DataView(changed.buffer, changed.byteOffset, changed.byteLength);
    for (let at = 0; at + 4 <= changed.length;) {
      const length = view.getUint32(at);
      view.setUint32(at, 1);
      at += 4 + length;
    }
    return changed;
  }

  private take(picture: VideoFrame): void {
    const frame = this.inside.get(picture.timestamp);
    this.inside.delete(picture.timestamp);
    if (frame === undefined || this.isEnded) return picture.close();
    // One after the other: copies can end in another order.
    this.output = this.output.then(async () => {
      try {
        const i420 = await toI420(picture, frame.width ?? picture.displayWidth, frame.height ?? picture.displayHeight);
        if (!this.isEnded) this.onPicture(i420, frame);
      } catch (error) {
        this.fail(String(error));
      } finally {
        picture.close();
      }
    });
  }

  private fail(reason: string): void {
    if (this.isEnded) return;
    const frames = this.sinceKey;
    this.close();
    this.onFail(frames, reason);
  }
}

/** The left upper `width` x `height` of the picture, without gaps, as the canvas draws it. */
async function toI420(picture: VideoFrame, width: number, height: number): Promise<Uint8Array> {
  const luma = width * height;
  const chroma = (width >> 1) * (height >> 1);
  const data = new Uint8Array(luma + 2 * chroma);
  const rect = { x: 0, y: 0, width, height };
  if (picture.format === 'I420') {
    await picture.copyTo(data, { rect, layout: [{ offset: 0, stride: width }, { offset: luma, stride: width >> 1 }, { offset: luma + chroma, stride: width >> 1 }] });
    return data;
  }
  if (picture.format !== 'NV12') throw new Error(`pixel format ${picture.format}`);
  // The graphics card gives the two colors in turn.
  const mixed = new Uint8Array(luma + 2 * chroma);
  await picture.copyTo(mixed, { rect, layout: [{ offset: 0, stride: width }, { offset: luma, stride: width }] });
  data.set(mixed.subarray(0, luma));
  for (let i = 0, from = luma, u = luma, v = luma + chroma; i < chroma; i++) {
    data[u++] = mixed[from++];
    data[v++] = mixed[from++];
  }
  return data;
}
