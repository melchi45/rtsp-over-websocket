import type { VideoInfo } from '../mediaSession';
import { declareNoReorder } from '../util/h264NoReorder';
import type { Mp4VideoTrackInfo } from '../vendor/mp4Generator';

/** The video track of an init segment, from what a key frame says about itself. */
export function mp4VideoTrack(codecType: string, info: VideoInfo, width: number, height: number): Mp4VideoTrackInfo {
  const track: Mp4VideoTrackInfo = {
    id: 1,
    width,
    height,
    type: 'video',
    codecType
  };

  if (codecType === 'H264') {
    track.sps = [info.spsPayload && declareNoReorder(info.spsPayload)];
    track.pps = [info.ppsPayload];
    track.profileIdc = info.profileIdc as number;
    track.profileCompatibility = 0;
    track.levelIdc = info.levelIdc as number;
  } else if (codecType === 'H265') {
    track.sps = [info.spsPayload];
    track.pps = [info.ppsPayload];
    track.profileTierLevel = info.profileTierLevel;
    track.vps = [info.vpsPayload as Uint8Array | undefined];
  } else if (codecType === 'VP9') {
    track.profile = info.profile;
    track.bitDepth = info.bitDepth;
    track.colorSpace = info.colorSpace;
    track.colorRange = info.colorRange;
    track.subsamplingX = info.subsamplingX;
    track.subsamplingY = info.subsamplingY;
  } else if (codecType === 'AV1') {
    track.profile = info.profile;
    track.seqLevelIdx0 = info.seqLevelIdx0;
    track.seqTier0 = info.seqTier0;
    track.highBitdepth = info.highBitdepth;
    track.twelveBit = info.twelveBit;
    track.monoChrome = info.monoChrome;
    track.chromaSubsamplingX = info.chromaSubsamplingX;
    track.chromaSubsamplingY = info.chromaSubsamplingY;
    track.chromaSamplePosition = info.chromaSamplePosition;
    track.configObu = info.configObu;
  }
  return track;
}

/** H.264 and H.265: writes the length of each NAL unit over the 4-byte start code before it, in place. */
export function startCodesToLengths(data: Uint8Array): void {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let unit = 0;
  for (let at = 4; at + 4 < data.length;) {
    if (view.getUint32(at) === 1) {
      view.setUint32(unit, at - unit - 4);
      unit = at;
      at += 4;
    } else at++;
  }
  view.setUint32(unit, data.length - unit - 4);
}
