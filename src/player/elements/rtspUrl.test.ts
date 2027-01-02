import { describe, expect, it } from 'vitest';
import { buildRtspUrl, type RtspUrlSettings } from './rtspUrl';

const none: RtspUrlSettings = {
  device: 'camera', mode: 'live', channelIndex: 0, channel: 1, id: 'a', multicast: false, profile: null, profileNumber: null, profileUsage: null, android: false,
  startTime: null, endTime: null, seekingTime: null, localTimestamp: null, gmt: 0, overlappedId: null, sessionKey: null, bestshotFilter: null, useSubstream: null,
  camChannel: null, codec: null, limitWidth: null, limitHeight: null, iframe: false
};
const url = (settings: Partial<RtspUrlSettings>) => buildRtspUrl({ ...none, ...settings }).url;
const times = { startTime: '2027-01-01T00:00:00.000Z', endTime: '2027-01-01T05:00:00.000Z', overlappedId: '1' };

describe('the RTSP address (the same as 1.1.34 made)', () => {
  it('of a camera', () => {
    expect(url({ profile: 'H.264' })).toBe('0/H.264/media.smp');
    expect(url({ profileNumber: 2, multicast: true, channelIndex: 3 })).toBe('3/multicast/profile2/media.smp');
    expect(url({ ...times, mode: 'playback', gmt: 9 })).toBe('0/recording/20270101090000-20270101140000/OverlappedID=1/play.smp');
    expect(url({ ...times, mode: 'playback', gmt: 9, seekingTime: '2027-01-01T01:02:03Z', endTime: null })).toBe('0/recording/20270101100203/OverlappedID=1/play.smp');
    expect(url({ ...times, mode: 'playback', localTimestamp: '2027-01-01T02:00:00.5Z' })).toBe('0/recording/20270101020000-20270101050000/OverlappedID=1/play.smp');
    expect(url({ ...times, mode: 'backup' })).toBe('0/recording/20270101000000-20270101050000/OverlappedID=1/backup.smp');
  });

  it('of a recorder', () => {
    const nvr = { device: 'nvr', sessionKey: '77' };
    expect(url({ ...nvr, profile: 'H.264', codec: 'H265', limitWidth: 640, iframe: true })).toBe('LiveChannel/0/media.smp?device=nvr&session=77&profile=H.264&codec=H265&limitWidth=640&iframe');
    expect(url({ ...nvr, ...times, mode: 'playback', gmt: 9 })).toBe('PlaybackChannel/0/media.smp?device=nvr&session=77&start=20270101T000000Z&end=20270101T050000Z&overlap=1');
    expect(buildRtspUrl({ ...none, ...nvr, ...times, mode: 'playback' }).bestshot).toBe(false);
    expect(buildRtspUrl({ ...none, ...nvr, ...times, mode: 'playback', bestshotFilter: 0 })).toMatchObject({ bestshot: true, url: expect.stringContaining('&BestshotFilter=') });
  });

  it('says what is missing', () => {
    for (const wrong of [{}, { profile: 'a', profileNumber: 1 }, { device: null }, { mode: 'x' }, { device: 'nvr', channelIndex: null }, { device: 'nvr', mode: 'playback', endTime: times.endTime }]) {
      expect(() => url(wrong)).toThrow();
    }
  });
});
