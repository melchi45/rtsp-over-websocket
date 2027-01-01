import { describe, expect, it, vi } from 'vitest';
import type { MediaData } from '../mediaSession/mediaData';
import { CanvasMedia } from './canvasMedia';
import { EventRecorder, type EventRecording } from './eventRecorder';
import { startCodesToLengths } from './mp4Track';
import { Recorder } from './recorder';
import { boxesOf, find } from './samples';

const SPS = [0x67, 0x64, 0, 0x1e, 0xac, 0xd9, 0x40, 0xa0, 0x2f, 0xf9, 0x70, 0x11, 0, 0, 3, 0, 1, 0, 0, 3, 0, 0x32, 0x0f, 0x16, 0x2d, 0x96];
const PPS = [0x68, 0xeb, 0xe3, 0xcb, 0x22, 0xc0];
const start = [0, 0, 0, 1];
const keyInfo = { frameType: 'I', width: 640, height: 360, spsPayload: Uint8Array.from(SPS), ppsPayload: Uint8Array.from(PPS) };
const frame = (rtpTimestamp: number) => ({ codecType: 'H264', frameData: Uint8Array.from([...start, 0x65, 1, 2, 3, 4]), timeStamp: { rtpTimestamp } });

/** Feeds pictures at these times (ms), the first of them a key frame. */
function pictures(times: number[], callback: (media: MediaData) => void, media = new CanvasMedia()): CanvasMedia {
  media.setCallback(callback);
  times.forEach((time, i) => media.onVideo(frame(time), i === 0 ? keyInfo : { frameType: 'P' }));
  return media;
}

/** The video samples of a stream with a picture each 100 ms and a key frame each second. */
function* stream(from: number, seconds: number): Generator<MediaData> {
  for (let n = from * 10; n < (from + seconds) * 10; n++) {
    yield { type: 'video', timescale: 10000, decodeTime: n * 1000, samples: [{ data: new Uint8Array(5), duration: 1000, compositionTimeOffset: 0, isKeyFrame: n % 10 === 0 }] };
  }
}
function initOf(): MediaData {
  let init: MediaData | null = null;
  pictures([0], (media) => { if (media.type === 'init') init = media; });
  return init!;
}

describe('REQ-PLY-165: samples of a canvas stream', () => {
  const collect = (times: number[]) => {
    const got: { time: number; duration: number; offset: number }[] = [];
    pictures(times, (media) => {
      if (media.type === 'video') got.push({ time: media.decodeTime, duration: media.samples[0].duration, offset: media.samples[0].compositionTimeOffset });
    });
    return got;
  };

  it('has the times of the camera', () => {
    expect(collect([5000, 5040, 5100, 5140])).toEqual([{ time: 0, duration: 400, offset: 0 }, { time: 400, duration: 600, offset: 0 }, { time: 1000, duration: 400, offset: 0 }]);
  });

  it('shows B-frames at their own time, and does not drift', () => {
    const times = Array.from({ length: 30 }, (_, group) => [3, 1, 2].map((n) => 40 * (group * 3 + n))).flat();
    const got = collect([0, ...times]);
    got.forEach(({ time, offset }, i) => expect(time + offset).toBe([0, ...times][i] * 10));
    got.slice(1).forEach(({ time }, i) => expect(time).toBeGreaterThan(got[i].time));
    expect(Math.max(...got.map(({ offset }) => Math.abs(offset)))).toBeLessThan(1000);
  });

  it('goes on when the camera clock is set', () => {
    const got = collect([1e9, 1e9 + 40, 10, 50]);
    expect(got.map(({ time }) => time)).toEqual([0, 400, 800]);
  });

  it('does not change the frame that goes to the decoder', () => {
    const stream = frame(0);
    const media = new CanvasMedia();
    media.setCallback(() => undefined);
    media.onVideo(stream, keyInfo);
    expect([...stream.frameData.slice(0, 4)]).toEqual(start);
  });

  it('has one init segment when the sound was there before the callback', () => {
    const media = new CanvasMedia();
    media.onAudio({ codecType: 'AAC', frameData: new Uint8Array(3), timeStamp: {} }, { sampleRate: 48000, channelCount: 2, samplingFrequencyIndex: 3 });
    const kinds: string[] = [];
    media.setCallback(({ type }) => kinds.push(type));
    media.onVideo(frame(0), keyInfo);
    media.onAudio({ codecType: 'AAC', frameData: new Uint8Array(3), timeStamp: {} }, { sampleRate: 48000, channelCount: 2, samplingFrequencyIndex: 3 });
    expect(kinds).toEqual(['init', 'audio']);
  });

  it('writes the length of each NAL unit', () => {
    const data = Uint8Array.from([...start, 9, 8, ...start, 7, 6, 5]);
    startCodesToLengths(data);
    expect([...data]).toEqual([0, 0, 0, 2, 9, 8, 0, 0, 0, 3, 7, 6, 5]);
  });
});

describe('REQ-PLY-166: Recorder', () => {
  it('makes one ordinary MP4 file, from the next key frame on', async () => {
    const recorder = new Recorder();
    recorder.take(initOf());
    for (const media of [...stream(0, 3)].slice(5)) recorder.take(media);
    const [file, ...more] = recorder.finish();
    expect(more).toEqual([]);
    expect(file.seconds).toBeCloseTo(2);
    const boxes = boxesOf(new Uint8Array(await file.blob.arrayBuffer()));
    expect(boxes.map(({ name }) => name)).toEqual(['ftyp', 'mdat', 'moov']);
    expect(find(boxesOf(boxes[2].content), 'trak')).toBeDefined();
  });

  it('begins another file after a long gap, and ends at maxBytes', () => {
    const recorder = new Recorder();
    recorder.take(initOf());
    for (const media of [...stream(0, 3), ...stream(20, 3)]) recorder.take(media);
    expect(recorder.finish().map(({ seconds }) => seconds)).toEqual([3, 3]);

    const onFull = vi.fn();
    const small = new Recorder({ maxBytes: 2000 }, onFull);
    small.take(initOf());
    for (const media of stream(0, 60)) small.take(media);
    expect(onFull).toHaveBeenCalledOnce();
    expect(small.finish()).toHaveLength(1);
  });
});

describe('REQ-PLY-168: EventRecorder', () => {
  function run(options: object, happen: (recorder: EventRecorder, second: number) => void): EventRecording[] {
    const files: EventRecording[] = [];
    let now = 0;
    const recorder = new EventRecorder(options, (file) => files.push(file), () => now);
    recorder.take(initOf());
    for (let second = 0; second < 60; second++) {
      now = second * 1000;
      happen(recorder, second);
      for (const media of stream(second, 1)) recorder.take(media);
    }
    return files;
  }

  it('has the seconds before and after', () => {
    const [file, ...more] = run({ before: 5, after: 10 }, (recorder, second) => second === 20 && recorder.note('manual', null, true));
    expect(more).toEqual([]);
    expect(file.events).toEqual(['manual']);
    expect(file.seconds).toBeGreaterThanOrEqual(15);
    expect(file.seconds).toBeLessThanOrEqual(17);
  });

  it('lasts as long as the state is on, and joins events that overlap', () => {
    const [file, ...more] = run({ before: 2, after: 3 }, (recorder, second) => {
      if (second === 10) recorder.note('motion', '0', true);
      if (second === 15) recorder.note('fire', 'rule', true);
      if (second === 18) recorder.note('motion', null, false);
      if (second === 25) recorder.note('fire', 'rule', false);
    });
    expect(more).toEqual([]);
    expect(file.events).toEqual(['motion', 'fire']);
    expect(file.seconds).toBeGreaterThanOrEqual(20);
    expect(file.seconds).toBeLessThanOrEqual(22);
  });

  it('leaves out the kinds that are not asked for, and an "off" without an "on"', () => {
    expect(run({ events: ['fire'] }, (recorder, second) => {
      if (second === 10) recorder.note('motion', '0', true);
      if (second === 20) recorder.note('fire', 'rule', false);
    })).toEqual([]);
  });
});
