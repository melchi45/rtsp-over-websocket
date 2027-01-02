import { describe, expect, it } from 'vitest';
import { Diagnostics } from './diagnostics';

const event = (type: string, detail: unknown) => new CustomEvent(type, { detail });

describe('REQ-PLY-179: the report', () => {
  it('has no secrets, whatever way they come in', () => {
    const log = new Diagnostics(() => ['admin', 'p@ss word', '192.168.0.10', null, '']);
    log.onEvent(event('rtsp', { message: 'DESCRIBE rtsp://192.168.0.10/0/H.264/media.smp/session=998877 RTSP/1.0\r\nCSeq: 2\r\nAuthorization: Digest username="admin", response="abcdef"\r\nUser-Agent: UWC[192.168.0.10]\r\n\r\n' }));
    log.onEvent(event('rtsp', { message: 'RTSP/1.0 401 Unauthorized\r\nCSeq: 2\r\nWWW-Authenticate: Digest realm="iPolis_AA", nonce="xyzzy"\r\n\r\n' }));
    log.onEvent(event('rtsp', { message: 'RTSP/1.0 200 OK\r\nCSeq: 3\r\nContent-Type: application/sdp\r\nContent-Base: rtsp://192.168.0.10/x/\r\n\r\nv=0\r\no=- 1 1 IN IP4 192.168.0.10\r\ns=Lobby camera\r\nc=IN IP4 192.168.0.10\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H265/90000\r\na=control:rtsp://192.168.0.10/trackID=v\r\n' }));
    log.onEvent(event('error', { error: 0x205, message: 'login of admin with p%40ss%20word at ws://192.168.0.10/StreamingServer failed, password=hunter2', place: 'x.ts:1' }));
    log.onEvent(event('meta', { json: 'a face' }));
    log.onEvent(event('constructor', {}));
    const text = JSON.stringify(log.report);
    for (const secret of ['admin', 'p@ss', 'p%40ss', '192.168', '998877', 'abcdef', 'xyzzy', 'iPolis', 'Lobby', 'hunter2', 'face', 'UWC']) expect(text, secret).not.toContain(secret);
    expect(log.report.events.map(({ type }) => type)).toEqual(['rtsp', 'rtsp', 'rtsp', 'error']);
    expect(log.report.events[1]).toMatchObject({ way: 'in', line: 'RTSP/1.0 401 Unauthorized', headers: ['CSeq: 2'] });
    expect(log.report.events[2].sdp).toEqual(['v=0', 'm=video 0 RTP/AVP 96', 'a=rtpmap:96 H265/90000', 'a=control:rtsp://…/trackID=v']);
    expect(log.report.events[3].error).toBe('0x0205');
  });

  it('leaves out what only keeps the connection, but not its failure', () => {
    const log = new Diagnostics(() => []);
    for (const [cseq, code] of [[7, '200 OK'], [8, '454 Session Not Found']]) {
      log.onEvent(event('rtsp', { message: `GET_PARAMETER rtsp://h/ RTSP/1.0\r\nCSeq: ${cseq}\r\n\r\n` }));
      log.onEvent(event('rtsp', { message: `RTSP/1.0 ${code}\r\nCSeq: ${cseq}\r\n\r\n` }));
    }
    expect(log.report.events.map(({ line }) => line)).toEqual(['RTSP/1.0 454 Session Not Found']);
  });

  it('does not grow for ever, and keeps the beginning', () => {
    const log = new Diagnostics(() => []);
    for (let n = 0; n < 2000; n++) {
      log.add('stalled', { n });
      log.addSample({ kbps: n, fps: 1 });
    }
    const { events, samples, counts } = log.report;
    expect([events.length, samples.length, counts.stalled]).toEqual([500, 1440, 2000]);
    expect([events[0].n, events.at(-1)!.n, samples.at(-1)!.kbps]).toEqual([0, 1999, 1999]);
  });
});
