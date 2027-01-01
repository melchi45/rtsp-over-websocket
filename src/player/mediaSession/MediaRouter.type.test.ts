import { afterEach, describe, expect, it, vi } from 'vitest';
import { MediaRouter } from './MediaRouter';

describe('REQ-PLY-158: `type` also decides for VP8, VP9 and AV1', () => {
  afterEach(() => void vi.unstubAllGlobals());

  const tagFor = (codec: string, type: string | null, hasSupport: boolean) => {
    vi.stubGlobal('MediaSource', { isTypeSupported: () => hasSupport });
    vi.stubGlobal('MediaStreamTrackGenerator', hasSupport ? class {} : undefined);
    const router = new MediaRouter();
    router.defaultVideoTagMode = type;
    try {
      router.selectVideoPlayer(0, 'Live', codec, 640 * 360, 30);
    } catch {
      // Making the real player needs a page; the choice is made before.
    }
    return (router as unknown as { tagMode: string }).tagMode;
  };

  it.each(['VP8', 'VP9', 'AV1'])('%s', (codec) => {
    expect(tagFor(codec, null, true)).toBe('video');
    expect(tagFor(codec, 'canvas', true)).toBe('canvas');
    expect(tagFor(codec, 'video', true)).toBe('video');
    expect(tagFor(codec, 'video', false)).toBe('canvas'); // a <video> could not play it
  });
});
