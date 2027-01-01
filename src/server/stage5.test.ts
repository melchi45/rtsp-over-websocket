import fs from 'node:fs';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';

const LIMIT = 1024 * 1024;
const { folder } = vi.hoisted(() => {
  const { mkdtempSync } = require('node:fs') as typeof import('node:fs');
  const folder = mkdtempSync(`${(require('node:os') as typeof import('node:os')).tmpdir()}/rtsp-ws-media-`);
  process.env.RTSP_WS_API_KEY = 'a key';
  process.env.RTSP_WS_MEDIA_DIR = folder;
  process.env.RTSP_WS_CAMERAS = 'front=rtsp://admin:se%20cret@192.0.2.1:554/profile1';
  process.env.RTSP_WS_VIEWER_BUFFER_MB = '1';
  process.env.MEDIAMTX_RTSP_PORT = '18554';
  return { folder };
});

import { requireApiKey } from './api/auth';
import { validateCreateRequest } from './api/sessionRoutes';
import { attachRtspOverWebSocketServer } from './rtspOverWebSocket/server';
import { SlowViewerGuard } from './rtspOverWebSocket/slowViewer';
import * as sessionStore from './services/sessionStore';
import { findFile, hideCredentials, isKnownSource, listSources, parseCameras } from './services/sources';
import { inputArgs } from './services/transcodeSession';
import type { CreateSessionRequest, Session } from './types';

const request: CreateSessionRequest = {
  youtubeUrl: 'test:pattern', resolutionHeight: 360, videoCodec: 'H264', audioCodec: 'AAC', audioBitrateKbps: 64, username: '', password: ''
};
const newSession = (): Session => sessionStore.createSession(request, { title: '', durationSec: null, maxHeight: 360 } as never);
const until = async (check: () => boolean): Promise<void> => {
  for (let n = 0; !check(); n++) {
    if (n > 500) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('REQ-SRV-022: key for the REST API', () => {
  const ask = async (key: string | undefined, authorization?: string): Promise<number> => {
    const server = http.createServer(express().use('/api', requireApiKey(key)).get('/api/x', (_req, res) => res.json(1)).get('/health', (_req, res) => res.json(1)));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const { status } = await fetch(`${base}/api/x`, { headers: authorization ? { Authorization: authorization } : {} });
    expect((await fetch(`${base}/health`)).status).toBe(200);
    server.close();
    return status;
  };

  it('is asked for only when it is set, and has to be the right one', async () => {
    expect(await ask(undefined)).toBe(200);
    expect(await ask('secret', 'Bearer secret')).toBe(200);
    for (const wrong of [undefined, 'Bearer', 'Bearer secre', 'Bearer secrets', 'Basic secret', 'secret']) expect(await ask('secret', wrong)).toBe(401);
  });
});

describe('REQ-SRV-018, 021: files and cameras', () => {
  beforeAll(() => {
    fs.mkdirSync(path.join(folder, 'sub'));
    for (const name of ['a b.mp4', 'sub/c.MKV', 'notes.txt']) fs.writeFileSync(path.join(folder, name), 'x');
  });

  it('lists names, without addresses', async () => {
    const text = JSON.stringify(await listSources());
    expect((await listSources()).map(({ source }) => source)).toEqual(['test:pattern', 'camera:front', 'file:a b.mp4', 'file:sub/c.MKV']);
    expect(text).not.toMatch(/192|cret|rtsp/);
  });

  it('finds nothing outside the folder', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'rtsp-ws-outside-'));
    const secret = path.join(outside, 'secret.mp4');
    fs.writeFileSync(secret, 'x');
    expect(findFile('a b.mp4', folder)).toBe(fs.realpathSync(path.join(folder, 'a b.mp4')));
    for (const name of [secret, path.relative(folder, secret), '../x.mp4', 'notes.txt', 'missing.mp4', '', '.', 'sub', 'a b.mp4\0.mp4']) {
      expect(findFile(name, folder), name).toBeNull();
    }
    if (process.platform !== 'win32') { // making a link needs a right there
      fs.symlinkSync(secret, path.join(folder, 'link.mp4'));
      expect(findFile('link.mp4', folder)).toBeNull();
      fs.unlinkSync(path.join(folder, 'link.mp4'));
    }
    expect(findFile('a b.mp4', undefined)).toBeNull();
    fs.rmSync(outside, { recursive: true });
  });

  it('accepts listed sources only', () => {
    const check = (youtubeUrl: string) => 'error' in validateCreateRequest({ ...request, youtubeUrl });
    for (const name of ['file:a b.mp4', 'camera:front', 'test:pattern', 'https://youtu.be/x']) expect(check(name), name).toBe(false);
    for (const name of ['file:/etc/passwd', 'file:../x.mp4', 'camera:back', 'camera:', 'rtsp://192.0.2.1/', 'concat:a.mp4']) expect(check(name), name).toBe(true);
    expect(isKnownSource('camera:constructor')).toBe(false);
  });

  it('gives ffmpeg the file, repeated when asked, or the camera; sound is optional', () => {
    expect(inputArgs('file:a b.mp4', 360, false)).not.toContain('-stream_loop');
    expect(inputArgs('file:a b.mp4', 360, true).slice(0, 2)).toEqual(['-stream_loop', '-1']);
    expect(inputArgs('camera:front', 360)).toEqual(['-rtsp_transport', 'tcp', '-i', 'rtsp://admin:se%20cret@192.0.2.1:554/profile1', '-map', '0:v:0', '-map', '0:a:0?']);
  });

  it('leaves out wrong camera entries and hides passwords', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect([...parseCameras(' a=rtsp://h/1\n b=http://h/ =rtsp://u:pw@h/ c=rtsps://h/2').keys()]).toEqual(['a', 'c']);
    expect(warn.mock.calls.flat().join()).not.toContain('pw');
    warn.mockRestore();
    expect(hideCredentials('x rtsp://u:p@ss@h:1/a@b y rtsp://h/ z')).toBe('x rtsp://***@h:1/a@b y rtsp://h/ z');
  });
});

describe('REQ-SRV-019, 037: finished sessions and repeating', () => {
  it('removes a finished session after a while, never one that runs', () => {
    const [live, old, fresh] = [newSession(), newSession(), newSession()];
    sessionStore.updateStatus(live.id, 'live');
    sessionStore.updateStatus(old.id, 'failed', 'x');
    sessionStore.updateStatus(fresh.id, 'stopped');
    old.finishedAt = new Date(Date.now() - 61000).toISOString();
    expect(sessionStore.removeFinished(60000)).toBe(1);
    expect(sessionStore.listSessions().map(({ id }) => id)).toEqual([live.id, fresh.id]);
    sessionStore.updateStatus(fresh.id, 'starting'); // repeated
    expect(fresh.finishedAt).toBeUndefined();
    for (const { id } of [live, fresh]) sessionStore.deleteSession(id);
  });

  it('"repeat" is a boolean, false by default', () => {
    expect(validateCreateRequest(request)).toMatchObject({ value: { repeat: false } });
    expect(validateCreateRequest({ ...request, repeat: true })).toMatchObject({ value: { repeat: true } });
    expect(validateCreateRequest({ ...request, repeat: 'yes' })).toHaveProperty('error');
  });
});

describe('REQ-SRV-048: a slow viewer', () => {
  it('leaves out from the limit to half of it, and gives up when nothing moves', () => {
    const guard = new SlowViewerGuard(100, 1000);
    expect([100, 101, 90, 51, 50, 100].map((waiting, n) => guard.check(waiting, n))).toEqual(['send', 'drop', 'drop', 'drop', 'send', 'send']);
    expect(guard.check(200, 0)).toBe('drop');
    expect(guard.check(199, 1000)).toBe('drop');
    expect(guard.check(199, 2000)).toBe('drop');
    expect(guard.check(199, 2001)).toBe('close');
  });

  it('does not fill the memory, and goes on with a key frame', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // One H.264 packet in interleaved framing. 5: key frame, 1: other picture. `seq` is in the RTP header.
    const packet = (nal: number, seq: number, size = 60000): Buffer => {
      const frame = Buffer.alloc(4 + 12 + size);
      frame[0] = 0x24;
      frame.writeUInt16BE(12 + size, 2);
      frame[4] = 0x80;
      frame[5] = 96;
      frame.writeUInt16BE(seq, 6);
      frame[16] = 0x60 | nal;
      return frame;
    };
    let camera: net.Socket | undefined;
    const backend = net.createServer((socket) => {
      camera = socket;
      socket.on('error', () => {});
      socket.on('data', (data) => {
        const cseq = /CSeq: (\d+)/.exec(data.toString())![1];
        if (data.toString().startsWith('DESCRIBE')) {
          const sdp = 'v=0\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=control:trackID=0\r\n';
          socket.write(`RTSP/1.0 200 OK\r\nCSeq: ${cseq}\r\nContent-Length: ${sdp.length}\r\n\r\n${sdp}`);
        } else socket.write(`RTSP/1.0 200 OK\r\nCSeq: ${cseq}\r\nTransport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n\r\n`);
      });
    });
    await new Promise<void>((resolve) => backend.listen(18554, '127.0.0.1', resolve));
    const server = http.createServer();
    const bridge = attachRtspOverWebSocketServer(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const session = newSession();
    sessionStore.updateStatus(session.id, 'live');

    const viewer = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/StreamingServer`);
    const answers: string[] = [];
    const pictures: { nal: number; seq: number }[] = [];
    viewer.on('message', (data: Buffer) => {
      if (data[0] === 0x24) pictures.push({ nal: data[16] & 31, seq: data.readUInt16BE(6) });
      else answers.push(data.toString());
    });
    await new Promise((resolve) => viewer.once('open', resolve));
    const url = `rtsp://x/LiveChannel/${session.channel}/media.smp`;
    viewer.send(`DESCRIBE ${url} RTSP/1.0\r\nCSeq: 1\r\n\r\n`);
    await until(() => answers.length === 1);
    viewer.send(`SETUP ${url}/trackID=0 RTSP/1.0\r\nCSeq: 2\r\n\r\n`);
    await until(() => answers.length === 2);

    let seq = 0;
    camera!.write(packet(5, seq++));
    await until(() => pictures.length === 1);

    viewer.pause();
    const [waiting] = [...bridge.clients];
    let highest = 0;
    for (let n = 0; n < 600; n++) { // 36 MB
      if (!camera!.write(packet(1, seq++))) await new Promise((resolve) => camera!.once('drain', resolve));
      highest = Math.max(highest, waiting.bufferedAmount);
    }
    await until(() => warn.mock.calls.flat().join().includes('too slow'));
    expect(highest).toBeGreaterThan(LIMIT / 2);
    expect(highest).toBeLessThan(LIMIT + 200000);

    viewer.resume();
    await until(() => waiting.bufferedAmount === 0);
    const last = pictures[pictures.length - 1].seq;
    expect(last).toBeLessThan(600); // pictures were left out
    camera!.write(packet(1, seq++, 100)); // needs pictures that were left out
    const key = seq;
    camera!.write(packet(5, seq++, 100));
    camera!.write(packet(1, seq++, 100));
    await until(() => pictures[pictures.length - 1].seq === seq - 1);
    expect(pictures.filter((picture) => picture.seq > last)).toEqual([{ nal: 5, seq: key }, { nal: 1, seq: key + 1 }]);

    viewer.terminate();
    camera!.destroy();
    server.close();
    backend.close();
    vi.restoreAllMocks();
  }, 20000);
});
