#!/usr/bin/env node
// Checks a running demo server from outside: starts a test pattern session, receives its video over the
// WebSocket as a player does, and deletes it. For the Docker image and for Windows.
// Usage: node scripts/smoke.mjs [http://127.0.0.1:4000]   (RTSP_WS_API_KEY if the server asks for a key)
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const base = process.argv[2] ?? 'http://127.0.0.1:4000';
const headers = { 'Content-Type': 'application/json' };
if (process.env.RTSP_WS_API_KEY) headers.Authorization = `Bearer ${process.env.RTSP_WS_API_KEY}`;

async function until(what, check, timeoutMs) {
  for (const end = Date.now() + timeoutMs; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 300))) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`timed out: ${what}`);
}

const api = async (route, options = {}) => {
  const response = await fetch(base + route, { ...options, headers });
  const text = await response.text();
  assert.ok(response.ok, `${route}: ${response.status} ${text}`);
  return text && JSON.parse(text);
};

// With a time limit: a connection that is closed at once (a container that is just starting) leaves fetch() of
// Node.js 20 without an answer for ever, and the program would end without a word.
const isUp = () => Promise.race([
  fetch(`${base}/health`).then((r) => r.ok, () => false),
  new Promise((resolve) => setTimeout(() => resolve(false), 2000))
]);
await until('the server answers', isUp, 60000);
assert.match(await (await fetch(base)).text(), /<html/i);
const { id, channel } = await api('/api/sessions', {
  method: 'POST',
  body: JSON.stringify({ youtubeUrl: 'test:pattern', resolutionHeight: 360, videoCodec: 'H264', audioCodec: 'AAC', audioBitrateKbps: 64, username: '', password: '' })
});
await until('the session is live', async () => {
  const { status, error } = await api(`/api/sessions/${id}`);
  assert.notEqual(status, 'failed', error);
  return status === 'live';
}, 30000);

const socket = new WebSocket(`${base.replace(/^http/, 'ws')}/StreamingServer`);
const url = `rtsp://x/LiveChannel/${channel}/media.smp`;
let bytes = 0;
let answer = null;
socket.on('message', (data) => {
  if (data[0] === 0x24) bytes += data.length;
  else answer = data.toString();
});
await new Promise((resolve, reject) => socket.once('open', resolve).once('error', reject));
let cseq = 0;
const ask = async (method, target, more = '') => {
  answer = null;
  socket.send(`${method} ${target} RTSP/1.0\r\nCSeq: ${++cseq}\r\n${more}\r\n`);
  const text = await until(`${method} is answered`, () => answer, 20000);
  assert.match(text, /^RTSP\/1\.0 200/);
  return text;
};
const sdp = await ask('DESCRIBE', url, 'Accept: application/sdp\r\n');
const control = /m=video[\s\S]*?a=control:(\S+)/.exec(sdp)[1];
const setup = await ask('SETUP', `${url}/${control.replace(/^rtsp:.*\//, '')}`, 'Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n');
await ask('PLAY', url, `Session: ${/Session: *([^;\r]+)/.exec(setup)[1]}\r\n`);
await until('video arrives', () => bytes > 100000, 20000);
socket.terminate();
await api(`/api/sessions/${id}`, { method: 'DELETE' });
console.log(`ok - ${base}: a session was live and sent ${bytes} bytes`);
