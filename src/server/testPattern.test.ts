import { describe, expect, it } from 'vitest';
import { validateCreateRequest } from './api/sessionRoutes';
import { inputArgs } from './services/transcodeSession';
import { probeYoutubeVideo } from './services/youtubeProbe';
import { TEST_PATTERN_URL } from './types';

const request = (youtubeUrl: unknown) => validateCreateRequest({
  youtubeUrl, resolutionHeight: 360, videoCodec: 'H264', audioCodec: 'AAC', audioBitrateKbps: 64, username: '', password: ''
});

describe('REQ-SRV-012: the test pattern source', () => {
  it('is accepted by name; other values still have to be an http(s) address', () => {
    expect(request(TEST_PATTERN_URL)).not.toHaveProperty('error');
    expect(request('https://www.youtube.com/watch?v=x')).not.toHaveProperty('error');
    for (const url of ['test:other', 'file:///etc/passwd', 'rtsp://x/', '', null]) expect(request(url)).toHaveProperty('error');
  });

  it('is probed without yt-dlp, and has no end', async () => {
    const probe = await probeYoutubeVideo(TEST_PATTERN_URL);
    expect(probe.durationSec).toBeNull();
    expect(probe.availableResolutions.length).toBeGreaterThan(1);
  });

  it('makes its own picture and tone, in the asked size; a video comes from yt-dlp on stdin', () => {
    const args = inputArgs(TEST_PATTERN_URL, 360);
    expect(args.join(' ')).toContain('testsrc2=size=640x360');
    expect(args).not.toContain('pipe:0');
    expect(inputArgs('https://youtu.be/x', 360)).toContain('pipe:0');
  });
});
