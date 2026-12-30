import { describe, expect, it } from 'vitest';
import { H264SPSParser } from './H264SPSParser';
import { declareNoReorder, declareNoReorderInSample } from './h264NoReorder';

const bytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

// 640x480, High, level 2.2, one reference frame, VUI with timing but no bitstream_restriction. From a real camera.
const CAMERA_SPS = bytes('27640016ac1b1a80a03dfe6e020202800001f400002710743003ff8001e84977971a1801ffc000f424bbcb85');
const CAMERA_SPS_CHANGED = bytes('27640016ac1b1a80a03dfe6e020202800001f400002710743003ff8001e84977971a1801ffc000f424bbcb87c2211a80');

const ue = (value: number): string => {
  const code = (value + 1).toString(2);
  return '0'.repeat(code.length - 1) + code;
};

/** A Main profile, level 3.0, 640x480 SPS; `vui` is the bit string after the frame cropping flag. */
function mainSps(refFrames: number, vui: string): Uint8Array {
  let bits = [ue(0), ue(0), ue(2), ue(refFrames), '0', ue(39), ue(29), '1', '1', '0', vui, '1'].join('');
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  return Uint8Array.from([0x67, 77, 0, 30, ...(bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2))]);
}

function parsed(sps: Uint8Array): H264SPSParser {
  const parser = new H264SPSParser();
  parser.parse(sps);
  return parser;
}

/** NAL units with 4-byte lengths. */
function sample(...nals: Uint8Array[]): Uint8Array {
  return Uint8Array.from(nals.flatMap((nal) => [0, 0, nal.length >> 8, nal.length & 0xff, ...nal]));
}

describe('declareNoReorder', () => {
  it('adds the missing information to the SPS of a camera and keeps the rest', () => {
    const changed = declareNoReorder(CAMERA_SPS);
    expect(changed).toEqual(CAMERA_SPS_CHANGED);

    const before = parsed(CAMERA_SPS);
    const after = parsed(changed);
    expect(before.getSpsValue('bitstream_restriction_flag')).toBe(0);
    expect(after.getSpsValue('bitstream_restriction_flag')).toBe(1);
    expect(after.getSpsValue('max_num_reorder_frames')).toBe(0);
    expect(after.getSizeInfo()).toEqual(before.getSizeInfo());
    expect(after.getCodecInfo()).toBe(before.getCodecInfo());
  });

  it('adds a VUI to an SPS that has none', () => {
    const sps = mainSps(1, '0');
    const after = parsed(declareNoReorder(sps));
    expect(after.getSpsValue('vui_parameters_present_flag')).toBe(1);
    expect(after.getSpsValue('max_num_reorder_frames')).toBe(0);
    expect(after.getSizeInfo()).toEqual(parsed(sps).getSizeInfo());
  });

  it('returns the same array when the SPS already says it', () => {
    expect(declareNoReorder(CAMERA_SPS_CHANGED)).toBe(CAMERA_SPS_CHANGED);
    // Reordering of 1 frame is declared: it must not be overruled.
    const reorders = mainSps(1, ['1', '00000000', '1', '1', ue(0), ue(0), ue(16), ue(16), ue(1), ue(1)].join(''));
    expect(declareNoReorder(reorders)).toBe(reorders);
  });

  it('returns the same array when the stream could have B-frames', () => {
    const sps = mainSps(2, '0');
    expect(declareNoReorder(sps)).toBe(sps);
  });

  it('returns the same array for anything it cannot read to the end', () => {
    for (let length = 0; length < CAMERA_SPS.length; length += 1) {
      const cut = CAMERA_SPS.slice(0, length);
      expect(declareNoReorder(cut)).toBe(cut);
    }
    const pps = bytes('28ee3cb0');
    expect(declareNoReorder(pps)).toBe(pps);
  });
});

describe('declareNoReorderInSample', () => {
  const pps = bytes('28ee3cb0');
  const slice = bytes('2588840102030405');

  it('changes the SPS and its length, and leaves the other NAL units', () => {
    expect(declareNoReorderInSample(sample(CAMERA_SPS, pps, slice))).toEqual(sample(CAMERA_SPS_CHANGED, pps, slice));
    expect(declareNoReorderInSample(sample(pps, CAMERA_SPS, slice))).toEqual(sample(pps, CAMERA_SPS_CHANGED, slice));
  });

  it('returns the same array when there is nothing to change', () => {
    for (const input of [sample(slice), sample(CAMERA_SPS_CHANGED, pps, slice), bytes('ffffffff27640016'), bytes('')]) {
      expect(declareNoReorderInSample(input)).toBe(input);
    }
  });
});
