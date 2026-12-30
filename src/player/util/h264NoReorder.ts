/**
 * Says "frames are shown in the order in which they arrive" in an H.264 SPS that leaves it open.
 *
 * Without `bitstream_restriction` in the VUI, a decoder has to assume the most reordering that the level
 * allows (`MaxDpbFrames`, ITU-T H.264 A.3.1 and E.2.1) and holds that many frames back before it shows one.
 * For a small picture that is a lot: 6 frames at 640x480 and level 2.2, so 0.6 s at 10 fps. In a live
 * `<video>` that is as long as the player's buffer, and frames then come out too late and are dropped.
 */

/** Profiles whose SPS has the chroma format and scaling list fields (7.3.2.1.1). */
const HIGH_PROFILES = [100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135];
const EXTENDED_SAR = 255;
const NAL_TYPE_SPS = 7;
const NAL_LENGTH_SIZE = 4;

class RbspBits {
  private position = 8; // after the NAL unit header

  constructor(private readonly bytes: number[]) {}

  get offset(): number {
    return this.position;
  }

  at(index: number): number {
    if (index >= this.bytes.length * 8) {
      throw new RangeError('SPS ends early');
    }
    return (this.bytes[index >> 3] >> (7 - (index & 7))) & 1;
  }

  flag(): boolean {
    return this.at(this.position++) === 1;
  }

  u(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i += 1) {
      value = value * 2 + this.at(this.position++);
    }
    return value;
  }

  ue(): number {
    let zeros = 0;
    while (!this.flag()) {
      zeros += 1;
      if (zeros > 32) {
        throw new RangeError('Not an Exp-Golomb code');
      }
    }
    return 2 ** zeros - 1 + this.u(zeros);
  }

  se(): number {
    const code = this.ue();
    return code % 2 === 1 ? (code + 1) / 2 : -code / 2;
  }

  /** Only `rbsp_trailing_bits()` is left: a one, then zeros. */
  atTrailingBits(): boolean {
    if (this.at(this.position) !== 1) {
      return false;
    }
    for (let i = this.position + 1; i < this.bytes.length * 8; i += 1) {
      if (this.at(i) !== 0) {
        return false;
      }
    }
    return true;
  }
}

function removeEmulationPrevention(nal: Uint8Array): number[] {
  const bytes: number[] = [];
  let zeros = 0;
  for (const byte of nal) {
    if (zeros >= 2 && byte === 3) {
      zeros = 0;
      continue;
    }
    bytes.push(byte);
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return bytes;
}

function toNal(bits: number[]): Uint8Array {
  const bytes: number[] = [];
  let zeros = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let k = 0; k < 8; k += 1) {
      byte = byte * 2 + (bits[i + k] ?? 0);
    }
    if (zeros >= 2 && byte <= 3) {
      bytes.push(3);
      zeros = 0;
    }
    bytes.push(byte);
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return Uint8Array.from(bytes);
}

function pushUe(bits: number[], value: number): void {
  const code = (value + 1).toString(2);
  for (let i = 1; i < code.length; i += 1) {
    bits.push(0);
  }
  for (const digit of code) {
    bits.push(Number(digit));
  }
}

function skipScalingLists(bits: RbspBits, count: number): void {
  for (let list = 0; list < count; list += 1) {
    if (!bits.flag()) {
      continue;
    }
    const size = list < 6 ? 16 : 64;
    let last = 8;
    let next = 8;
    for (let i = 0; i < size && next !== 0; i += 1) {
      next = (last + bits.se() + 256) % 256;
      last = next === 0 ? last : next;
    }
  }
}

function skipHrdParameters(bits: RbspBits): void {
  const count = bits.ue() + 1;
  bits.u(8); // bit_rate_scale, cpb_size_scale
  for (let i = 0; i < count; i += 1) {
    bits.ue();
    bits.ue();
    bits.flag();
  }
  bits.u(20); // four 5-bit lengths
}

/** Reads the SPS up to its VUI flag and returns `max_num_ref_frames`. */
function readToVui(bits: RbspBits): number {
  const profile = bits.u(8);
  bits.u(16); // constraint flags, level_idc
  bits.ue(); // seq_parameter_set_id
  if (HIGH_PROFILES.includes(profile)) {
    const chromaFormat = bits.ue();
    if (chromaFormat === 3) {
      bits.flag();
    }
    bits.ue();
    bits.ue();
    bits.flag();
    if (bits.flag()) {
      skipScalingLists(bits, chromaFormat === 3 ? 12 : 8);
    }
  }
  bits.ue(); // log2_max_frame_num_minus4
  const pocType = bits.ue();
  if (pocType === 0) {
    bits.ue();
  } else if (pocType === 1) {
    bits.flag();
    bits.se();
    bits.se();
    for (let count = bits.ue(); count > 0; count -= 1) {
      bits.se();
    }
  }
  const refFrames = bits.ue();
  bits.flag();
  bits.ue();
  bits.ue();
  if (!bits.flag()) {
    bits.flag(); // mb_adaptive_frame_field_flag
  }
  bits.flag();
  if (bits.flag()) {
    for (let i = 0; i < 4; i += 1) {
      bits.ue(); // cropping
    }
  }
  return refFrames;
}

/** Reads the VUI up to its `bitstream_restriction_flag`. */
function readToBitstreamRestriction(bits: RbspBits): void {
  if (bits.flag() && bits.u(8) === EXTENDED_SAR) {
    bits.u(32);
  }
  if (bits.flag()) {
    bits.flag(); // overscan
  }
  if (bits.flag()) {
    bits.u(4);
    if (bits.flag()) {
      bits.u(24);
    }
  }
  if (bits.flag()) {
    bits.ue(); // chroma sample location
    bits.ue();
  }
  if (bits.flag()) {
    bits.u(65); // timing
  }
  const nalHrd = bits.flag();
  if (nalHrd) {
    skipHrdParameters(bits);
  }
  const vclHrd = bits.flag();
  if (vclHrd) {
    skipHrdParameters(bits);
  }
  if (nalHrd || vclHrd) {
    bits.flag(); // low_delay_hrd_flag
  }
  bits.flag(); // pic_struct_present_flag
}

/**
 * Returns the SPS with `max_num_reorder_frames = 0`, or the same array when nothing should change:
 * the SPS already has a `bitstream_restriction`, it allows more than one reference frame (the stream
 * could then have B-frames), or it could not be read to its very end.
 */
export function declareNoReorder(sps: Uint8Array): Uint8Array {
  if ((sps[0] & 0x1f) !== NAL_TYPE_SPS) {
    return sps;
  }
  try {
    const bits = new RbspBits(removeEmulationPrevention(sps));
    const refFrames = readToVui(bits);
    if (refFrames > 1) {
      return sps;
    }
    const vuiFlagAt = bits.offset;
    const hasVui = bits.flag();
    if (hasVui) {
      readToBitstreamRestriction(bits);
    }
    const keep = hasVui ? bits.offset : vuiFlagAt;
    if (hasVui && bits.flag()) {
      return sps;
    }
    if (!bits.atTrailingBits()) {
      return sps;
    }

    const out: number[] = [];
    for (let i = 0; i < keep; i += 1) {
      out.push(bits.at(i));
    }
    if (!hasVui) {
      out.push(1, 0, 0, 0, 0, 0, 0, 0, 0); // a VUI with none of its other parts
    }
    out.push(1, 1); // bitstream_restriction_flag, motion_vectors_over_pic_boundaries_flag
    pushUe(out, 0); // max_bytes_per_pic_denom: no limit
    pushUe(out, 0); // max_bits_per_mb_denom: no limit
    pushUe(out, 16); // log2_max_mv_length_horizontal: the inferred value
    pushUe(out, 16); // log2_max_mv_length_vertical
    pushUe(out, 0); // max_num_reorder_frames
    pushUe(out, Math.max(1, refFrames)); // max_dec_frame_buffering
    out.push(1); // rbsp_stop_one_bit
    return toNal(out);
  } catch {
    return sps;
  }
}

/** {@link declareNoReorder} for every SPS inside a sample of length-prefixed NAL units. */
export function declareNoReorderInSample(sample: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let copiedTo = 0;
  let offset = 0;
  while (offset + NAL_LENGTH_SIZE < sample.length) {
    const start = offset + NAL_LENGTH_SIZE;
    const length = ((sample[offset] << 24) | (sample[offset + 1] << 16) | (sample[offset + 2] << 8) | sample[offset + 3]) >>> 0;
    const end = start + length;
    if (length === 0 || end > sample.length) {
      break;
    }
    if ((sample[start] & 0x1f) === NAL_TYPE_SPS) {
      const sps = sample.subarray(start, end);
      const changed = declareNoReorder(sps);
      if (changed !== sps) {
        const size = changed.length;
        parts.push(sample.subarray(copiedTo, offset), Uint8Array.of(size >>> 24, size >>> 16, size >>> 8, size), changed);
        copiedTo = end;
      }
    }
    offset = end;
  }
  if (parts.length === 0) {
    return sample;
  }
  parts.push(sample.subarray(copiedTo));
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let position = 0;
  for (const part of parts) {
    out.set(part, position);
    position += part.length;
  }
  return out;
}
