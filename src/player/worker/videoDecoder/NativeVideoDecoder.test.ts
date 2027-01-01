import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NativeVideoDecoder, type NativeFrame } from './NativeVideoDecoder';

class FakeDecoder {
  static last: FakeDecoder;
  static isSupported = true;
  static isConfigSupported = async () => ({ supported: FakeDecoder.isSupported });
  state = 'configured';
  configs: { codec: string }[] = [];
  chunks: { type: string; timestamp: number }[] = [];
  constructor(readonly init: { output(picture: unknown): void; error(error: unknown): void }) { FakeDecoder.last = this; }
  configure(config: { codec: string }) { this.configs.push(config); }
  decode(chunk: { type: string; timestamp: number }) { this.chunks.push(chunk); }
  close() { this.state = 'closed'; }
  /** A 4x2 picture as the graphics card gives it. */
  show(timestamp: number) {
    this.init.output({
      timestamp, format: 'NV12', close: () => undefined,
      copyTo: async (to: Uint8Array) => to.set([1, 2, 3, 4, 5, 6, 7, 8, 20, 30, 21, 31])
    });
  }
}

const key = (codecInfo = 'hvc1.1.6.L63.B0'): NativeFrame => ({ frameType: 'I', frameData: new Uint8Array([0, 0, 0, 1, 1]), width: 4, height: 2, codecInfo });
const delta = (): NativeFrame => ({ frameType: 'P', frameData: new Uint8Array([0, 0, 0, 1, 2]), width: 4, height: 2 });
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('REQ-PLY-169: NativeVideoDecoder', () => {
  const onPicture = vi.fn();
  const onFail = vi.fn();
  const make = () => new NativeVideoDecoder('H265', onPicture, onFail);

  beforeEach(() => {
    vi.clearAllMocks();
    FakeDecoder.isSupported = true;
    vi.stubGlobal('VideoDecoder', FakeDecoder);
    vi.stubGlobal('EncodedVideoChunk', class { constructor(init: object) { Object.assign(this, init); } });
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('begins with a key frame, loses none while it is configured, and gives each picture with its frame', async () => {
    const decoder = make();
    const frames = [key(), delta(), delta()];
    decoder.decode(delta());
    frames.forEach((frame) => decoder.decode(frame));
    await settle();
    expect(FakeDecoder.last.configs.map(({ codec }) => codec)).toEqual(['hev1.1.6.L63.B0']);
    expect(FakeDecoder.last.chunks.map(({ type }) => type)).toEqual(['key', 'delta', 'delta']);
    FakeDecoder.last.show(1);
    await settle();
    expect(onPicture).toHaveBeenCalledOnce();
    expect([...onPicture.mock.calls[0][0]]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 20, 21, 30, 31]); // I420
    expect(onPicture.mock.calls[0][1]).toBe(frames[1]);
  });

  it('hands over the frames since the key frame when it is not supported, fails, or gives nothing', async () => {
    FakeDecoder.isSupported = false;
    const frames = [key(), delta()];
    const unsupported = make();
    frames.forEach((frame) => unsupported.decode(frame));
    await settle();
    expect(onFail).toHaveBeenCalledOnce();
    expect(onFail.mock.calls[0][0]).toEqual(frames);

    FakeDecoder.isSupported = true;
    const broken = make();
    broken.decode(key());
    await settle();
    FakeDecoder.last.init.error(new Error('x'));
    FakeDecoder.last.init.error(new Error('y'));
    expect(onFail).toHaveBeenCalledTimes(2);

    const stuck = make();
    stuck.decode(key());
    await settle();
    for (let n = 0; n < 20; n++) stuck.decode(delta());
    expect(onFail).toHaveBeenCalledTimes(3);
    expect(FakeDecoder.last.state).toBe('closed');
  });
});
