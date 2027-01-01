#!/usr/bin/env node
// End-to-end test without YouTube: a test pattern session of the real server, MediaMTX, and the built
// player in a real Chrome. Plays, loses the server, and connects again.
// Needs ffmpeg, MediaMTX (MEDIAMTX_BIN or on PATH, or already running) and Chrome (CHROME_BIN, else the
// installed one). Run `npm run build:player && npm run build:server` first. Usage: npm run test:e2e
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = 4100;
const API = `http://127.0.0.1:${PORT}`;
const TYPES = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html' };
const PAGE = '<!DOCTYPE html><body><script type="module" src="/player/rtsp-over-websocket.esm.js"></script></body>';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what, check, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await sleep(200);
  }
}

const api = async (route, body) => {
  const response = await fetch(API + route, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await response.json();
  assert.ok(response.ok, `${route}: ${JSON.stringify(answer)}`);
  return answer;
};

let server = null;
async function startServer() {
  server = spawn(process.execPath, [path.join(DIST, 'server/index.js'), '--http'], {
    env: { ...process.env, RTSP_WS_HTTP_PORT: String(PORT), RTSP_WS_HOST: '127.0.0.1' },
    stdio: ['ignore', 'ignore', 'inherit']
  });
  await until('the server answers', () => fetch(`${API}/health`).then((r) => r.ok, () => false));
}

async function startSession(videoCodec, channel) {
  const { id } = await api('/api/sessions', {
    youtubeUrl: 'test:pattern', resolutionHeight: 360, videoCodec, audioCodec: 'AAC', audioBitrateKbps: 64,
    username: 'test', password: 'test', channel
  });
  await until(`${videoCodec} is live`, async () => {
    const session = await api(`/api/sessions/${id}`);
    assert.notEqual(session.status, 'failed', session.error);
    return session.status === 'live';
  });
}

/** SIGTERM: the server ends its ffmpeg processes too. */
function stopServer() {
  return new Promise((resolve) => {
    server.once('exit', resolve);
    server.kill('SIGTERM');
  });
}

const pages = http.createServer((request, response) => {
  const name = new URL(request.url, 'http://x').pathname;
  if (name === '/') return response.end(PAGE);
  const file = path.join(DIST, path.normalize(name));
  if (!file.startsWith(DIST) || !fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(response);
});

/** Adds a player for `channel` (1-based) and plays it in a `<video>` or a `<canvas>`; `window.seen` collects its events. */
const play = (page, channel, type = 'video', properties = {}) => page.evaluate(({ channel, port, type, properties }) => {
  document.querySelector('rtsp-over-websocket')?.remove();
  const el = document.createElement('rtsp-over-websocket');
  const attributes = { id: 'p', hostname: '127.0.0.1', port, device: 'camera', channel, profile: 'H.264', username: 'test', password: 'test', width: 640, height: 360, type };
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
  window.seen = [];
  for (const name of ['reconnecting', 'reconnectfailed', 'statechange', 'error']) {
    el.addEventListener(name, ({ detail }) => window.seen.push({ type: name, at: performance.now(), detail: JSON.parse(JSON.stringify(detail)) }));
  }
  document.body.append(el);
  Object.assign(el, properties);
  el.play();
}, { channel, port: PORT, type, properties });

/** Waits for a picture that moves on. */
async function plays(page, what) {
  const look = () => page.evaluate(() => {
    const video = document.querySelector('#p video');
    return video && { time: video.currentTime, width: video.videoWidth, frames: video.getVideoPlaybackQuality().totalVideoFrames,
      buffered: Array.from({ length: video.buffered.length }, (_, i) => [video.buffered.start(i), video.buffered.end(i)]), page: document.visibilityState };
  });
  try {
    const first = await until(`${what}: a picture`, async () => { const now = await look(); return now?.width > 0 && now.frames > 0 && now; });
    await until(`${what}: the picture moves on`, async () => { const now = await look(); return now && now.time > first.time + 1 && now.frames > first.frames + 10; });
    assert.equal(first.width, 640);
  } catch (error) {
    console.error(await look(), JSON.stringify(await page.evaluate(() => window.seen)).slice(0, 3000));
    throw error;
  }
  console.log(`ok - ${what}`);
}

async function showsInCanvas(page, what) {
  await until(what, () => page.evaluate(() => {
    const canvas = document.querySelector('#p canvas');
    if (!canvas?.width) return false;
    const copy = Object.assign(document.createElement('canvas'), { width: 64, height: 36 });
    const context = copy.getContext('2d');
    context.drawImage(canvas, 0, 0, 64, 36);
    return new Set(new Uint32Array(context.getImageData(0, 0, 64, 36).data.buffer)).size > 50;
  }));
  console.log(`ok - ${what}`);
}

function checkFile({ data, seconds }, codec, what) {
  const file = path.join(os.tmpdir(), 'rtsp-over-websocket-e2e.mp4');
  fs.writeFileSync(file, Uint8Array.from(data));
  const probe = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,nb_read_frames:format=duration', '-of', 'json', file], { encoding: 'utf8' });
  const { streams, format } = JSON.parse(probe.stdout);
  const decoded = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' });
  const report = JSON.stringify({ streams, format, seconds, errors: probe.stderr + decoded.stderr });
  assert.deepEqual(streams.map((stream) => stream.codec_name), [codec, 'aac'], report);
  assert.equal(probe.stderr + decoded.stderr, '', report);
  assert.ok(seconds > 3, report);
  assert.ok(Math.abs(Number(format.duration) - seconds) < 0.5, report);
  assert.ok(Math.abs(streams[0].nb_read_frames / seconds - 30) < 3, report);
  console.log(`ok - ${what} (${seconds.toFixed(1)} s, ${streams[0].nb_read_frames} pictures)`);
}

const seen = (page, type) => page.evaluate((type) => window.seen.filter((event) => event.type === type), type);

let browser = null;
try {
  spawnSync(process.execPath, [path.join(ROOT, 'scripts/ensure-mediamtx.js')], { stdio: 'inherit' });
  await new Promise((resolve) => pages.listen(0, '127.0.0.1', resolve));
  await startServer();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, channel: process.env.CHROME_BIN ? undefined : 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.log('# page error:', String(error.stack).slice(0, 600)));
  if (process.env.E2E_VERBOSE) page.on('console', (message) => console.log('#', message.text().slice(0, 300)));
  await page.goto(`http://127.0.0.1:${pages.address().port}/`);
  await page.evaluate(() => customElements.whenDefined('rtsp-over-websocket'));

  assert.ok(await page.evaluate(() => MediaSource.isTypeSupported('video/mp4; codecs="avc1.64001e"')), 'this Chrome has no H.264');
  await startSession('H264', 0);
  await play(page, 1);
  await plays(page, 'H.264 test pattern plays');

  await page.evaluate(() => document.querySelector('#p').stop());
  await play(page, 1, 'canvas');
  await showsInCanvas(page, 'H.264 test pattern plays in a canvas');
  // The canvas is playing: a green box over a known place has to be in the captured picture, at that place.
  for (const type of ['canvas', 'video']) {
    if (type === 'video') {
      await page.evaluate(() => document.querySelector('#p').stop());
      await play(page, 1);
      await plays(page, 'plays for a capture');
    }
    const found = await page.evaluate(async () => {
      const el = document.querySelector('#p');
      el.setAttribute('style', 'display:block;width:800px;height:360px'); // wider than the picture
      const layer = el.onvifOverlay.visibleLayers[0] ?? (el.onvifOverlay.setVisible(true), el.onvifOverlay.visibleLayers[0]);
      const box = Object.assign(document.createElement('div'), { textContent: 'x' });
      const wrapper = el.rtspOverWebSocketWrapperElement;
      const scale = Math.min(wrapper.clientWidth / 640, wrapper.clientHeight / 360);
      const left = (wrapper.clientWidth - 640 * scale) / 2 + 300 * scale, top = (wrapper.clientHeight - 360 * scale) / 2 + 150 * scale;
      box.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${40 * scale}px;height:${40 * scale}px;background:rgb(1,254,3);color:rgb(1,254,3)`;
      layer.append(box);
      const capture = (overlay) => new Promise((resolve) => {
        const listener = ({ detail }) => { el.removeEventListener('capture', listener); resolve(detail); };
        el.addEventListener('capture', listener);
        el.capture(undefined, { overlay });
      });
      const look = async ({ blob, overlay }) => {
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const green = (x, y) => { const [r, g, b] = context.getImageData(x, y, 1, 1).data; return r < 20 && g > 240 && b < 20; };
        return { size: [bitmap.width, bitmap.height], overlay, inside: [[305, 155], [335, 185]].every(([x, y]) => green(x, y)), outside: [[294, 170], [346, 170], [320, 144], [320, 196]].some(([x, y]) => green(x, y)) };
      };
      const answers = [await look(await capture(true)), await look(await capture(false))];
      box.remove();
      return answers;
    });
    assert.deepEqual(found[0], { size: [640, 360], overlay: true, inside: true, outside: false });
    assert.equal(found[1].inside, false);
    console.log(`ok - capture with the event boxes, ${type}`);
  }

  await page.evaluate(() => document.querySelector('#p').setAudioOutput(''));
  const refused = await page.evaluate(() => document.querySelector('#p').setAudioOutput('no-such-device').then(() => null, (error) => error.name));
  assert.ok(['NotFoundError', 'SecurityError'].includes(refused), refused);
  assert.equal(await page.evaluate(() => document.querySelector('#p').audioOutput), '');
  console.log('ok - an unknown speaker is refused and the old one stays');

  await page.evaluate(() => { const el = document.querySelector('#p'); el.shortcuts = true; el.focus(); });
  await page.keyboard.press('p');
  await until('picture-in-picture', () => page.evaluate(() => document.querySelector('#p').pictureInPicture), 5000);
  await page.keyboard.press('p');
  await until('no picture-in-picture', () => page.evaluate(() => !document.querySelector('#p').pictureInPicture), 5000);
  console.log('ok - picture-in-picture with a key');
  const muted = await page.evaluate(() => document.querySelector('#p').ismute);
  await page.keyboard.press('m');
  await until('the sound changes', () => page.evaluate((muted) => document.querySelector('#p').ismute !== muted, muted), 5000);
  console.log('ok - sound with a key');

  // No AV1: ffmpeg before 9.0 cannot send it to MediaMTX.
  for (const [index, codec] of ['VP8', 'VP9', 'MJPEG'].entries()) {
    await startSession(codec, index + 1);
    await page.evaluate(() => document.querySelector('#p').stop());
    await play(page, index + 2);
    await plays(page, `${codec} plays in a video`);
    await page.evaluate(() => document.querySelector('#p').stop());
    await play(page, index + 2, 'canvas');
    await showsInCanvas(page, `${codec} plays in a canvas when asked to`);
  }
  await page.evaluate(() => document.querySelector('#p').stop());
  await play(page, 1);
  await plays(page, 'plays in a video again');

  // Recording. ffmpeg reads the files: no error, the right length, and every picture.
  await startSession('H265', 4);
  for (const [channel, type, codec] of [[1, 'video', 'h264'], [1, 'canvas', 'h264'], [5, 'canvas', 'hevc'], [3, 'canvas', 'vp9']]) {
    await page.evaluate(() => document.querySelector('#p').stop());
    await play(page, channel, type);
    if (type === 'video') await plays(page, 'plays for a recording');
    else await showsInCanvas(page, `${codec} plays in a canvas for a recording`);
    const files = await page.evaluate(async () => {
      const el = document.querySelector('#p');
      const inits = [];
      el.mediaCallback = (media) => media.type === 'init' && inits.push(media.data.length); // the page's own must not notice the recorder

      el.startRecording();
      await new Promise((resolve) => setTimeout(resolve, 6000));
      const files = el.stopRecording();
      if (inits.length !== 1) throw new Error(`init segments: ${inits.length}`);
      el.mediaCallback = null;
      return Promise.all(files.map(async ({ blob, seconds }) => ({ seconds, data: Array.from(new Uint8Array(await blob.arrayBuffer())) })));
    });
    assert.equal(files.length, 1);
    checkFile(files[0], codec, `recording of ${codec} in a ${type}`);
  }

  await page.evaluate(() => {
    const el = document.querySelector('#p');
    window.recorded = null;
    el.addEventListener('recorded', async ({ detail }) => {
      window.recorded = { seconds: detail.seconds, events: detail.events, data: Array.from(new Uint8Array(await detail.blob.arrayBuffer())) };
    });
    el.startEventRecording({ before: 2, after: 2 });
  });
  await sleep(6000);
  await page.evaluate(() => document.querySelector('#p').triggerRecording());
  const recorded = await until('the recorded event', () => page.evaluate(() => window.recorded), 15000);
  assert.deepEqual(recorded.events, ['manual']);
  assert.ok(recorded.seconds > 3.5 && recorded.seconds < 8, `${recorded.seconds} s`);
  checkFile(recorded, 'vp9', 'recording around an event');
  await page.evaluate(() => document.querySelector('#p').stopEventRecording());

  // Which decoder draws the canvas. Chrome without H.265 shows the way to the built-in one.
  const warnings = [];
  page.on('console', (message) => message.text().includes('decoder cannot be used') && warnings.push(message.text()));
  for (const [channel, codec, name] of [[1, 'H264', 'avc1.42e01e'], [5, 'H265', 'hev1.1.6.L63.B0']]) {
    const isNative = await page.evaluate((codec) => VideoDecoder.isConfigSupported({ codec }).then(({ supported }) => supported, () => false), name);
    for (const decoder of ['auto', 'wasm']) {
      warnings.length = 0;
      await page.evaluate(() => document.querySelector('#p').stop());
      await play(page, channel, 'canvas', { videoDecoder: decoder });
      await showsInCanvas(page, `${codec} in a canvas, ${decoder}`);
      const rate = await page.evaluate(async () => {
        let count = 0;
        const look = () => count++;
        document.body.addEventListener('rtspframedrawn', look, true);
        await new Promise((resolve) => setTimeout(resolve, 3000));
        document.body.removeEventListener('rtspframedrawn', look, true);
        return count / 3;
      });
      assert.ok(rate > 25 && rate < 35, `${rate} pictures per second`);
      assert.equal(warnings.length, decoder === 'auto' && !isNative ? 1 : 0, `native ${isNative}: ${warnings}`);
      console.log(`ok - ${rate.toFixed(1)} pictures per second (${decoder === 'wasm' ? 'built-in' : isNative ? 'native' : 'native not there, built-in'})`);
    }
  }

  await page.evaluate(() => document.querySelector('#p').stop());
  await play(page, 1, 'video', { targetLatency: 1500 });
  const latency = () => page.evaluate(() => {
    const video = document.querySelector('#p video');
    return video?.buffered.length ? video.buffered.end(video.buffered.length - 1) - video.currentTime : null;
  });
  for (const target of [1.5, 0.5]) {
    await page.evaluate((target) => { document.querySelector('#p').targetLatency = target * 1000; }, target);
    await sleep(14000);
    const measured = [];
    for (let n = 0; n < 10; n++) { measured.push(await latency()); await sleep(200); }
    const middle = measured.sort((a, b) => a - b)[5];
    assert.ok(Math.abs(middle - target) < 0.3, `target ${target} s, measured ${measured}`);
    console.log(`ok - target latency ${target} s: ${middle.toFixed(2)} s`);
  }

  await page.evaluate(() => {
    const el = document.querySelector('#p');
    window.changes = [];
    el.addEventListener('suspended', ({ detail }) => window.changes.push(detail.suspended));
    el.suspendWhenHidden = true;
    el.style.marginTop = '5000px';
  });
  await until('suspended', () => page.evaluate(() => document.querySelector('#p').suspended && !document.querySelector('#p').isplay), 9000);
  await page.evaluate(() => { document.querySelector('#p').style.marginTop = ''; });
  await until('not suspended', () => page.evaluate(() => !document.querySelector('#p').suspended), 3000);
  await plays(page, 'plays again when it is seen');
  assert.deepEqual(await page.evaluate(() => window.changes), [true, false]);
  await page.evaluate(() => { document.querySelector('#p').suspendWhenHidden = false; });

  await page.evaluate(() => {
    const el = document.querySelector('#p');
    window.profiles = [];
    el.addEventListener('profilechange', ({ detail }) => window.profiles.push(detail.profile));
    el.style.width = '300px';
    el.setAutoProfile({ small: 'H.264', large: 'VP9', width: 500 }); // the demo server has one profile per channel: only the change is checked
    setTimeout(() => { el.style.width = '800px'; }, 2500);
  });
  await until('the larger profile', () => page.evaluate(() => window.profiles.length > 0), 8000);
  assert.deepEqual(await page.evaluate(() => window.profiles), ['VP9']);
  await page.evaluate(() => document.querySelector('#p').setAutoProfile(null));
  console.log('ok - changes the profile with the size');

  // As on an iPhone: no MediaSource, but ManagedMediaSource.
  const phone = await browser.newPage();
  await phone.addInitScript(() => { window.ManagedMediaSource = window.MediaSource; delete window.MediaSource; });
  await phone.goto(page.url());
  await phone.evaluate(() => customElements.whenDefined('rtsp-over-websocket'));
  await play(phone, 1);
  await plays(phone, 'plays with ManagedMediaSource');
  assert.ok(await phone.evaluate(() => { const video = document.querySelector('#p video'); return video.playsInline && video.disableRemotePlayback; }));
  await phone.close();
  await page.bringToFront();
  await page.evaluate(() => document.querySelector('#p').stop());
  await play(page, 3, 'canvas');
  await showsInCanvas(page, 'plays in a canvas for an analysis');

  for (const type of ['canvas', 'video']) {
    if (type === 'video') {
      await page.evaluate(() => document.querySelector('#p').stop());
      await play(page, 1);
      await plays(page, 'plays for an analysis');
    }
    const seenPictures = await page.evaluate(async () => {
      const el = document.querySelector('#p');
      const pictures = [];
      const canvas = new OffscreenCanvas(64, 36), context = canvas.getContext('2d', { willReadFrequently: true });
      el.setPictureCallback(({ bitmap, width, height }) => {
        context.drawImage(bitmap, 0, 0, 64, 36);
        pictures.push({ width, height, colors: new Set(new Uint32Array(context.getImageData(0, 0, 64, 36).data.buffer)).size });
      }, { fps: 5, width: 320 });
      await new Promise((resolve) => setTimeout(resolve, 3000));
      el.setPictureCallback(null);
      const count = pictures.length;
      await new Promise((resolve) => setTimeout(resolve, 600));
      return { pictures, count, after: pictures.length };
    });
    assert.ok(seenPictures.count >= 10 && seenPictures.count <= 19, `${seenPictures.count} pictures in 3 s`);
    assert.ok(seenPictures.after <= seenPictures.count + 1);
    for (const picture of seenPictures.pictures) assert.ok(picture.width === 320 && picture.height === 180 && picture.colors > 50, JSON.stringify(picture));
    console.log(`ok - pictures for an analysis, ${type}`);
  }

  await stopServer();
  const attempts = await until('four reconnect attempts', async () => { const list = await seen(page, 'reconnecting'); return list.length >= 4 && list; });
  assert.deepEqual(attempts.slice(0, 4).map((event) => event.detail.delay), [0, 1000, 2000, 4000]);
  console.log('ok - waits longer before each attempt while the server is away');
  await startServer();
  await startSession('H264', 0);
  await plays(page, 'plays again by itself when the server is back');

  await page.evaluate(() => document.querySelector('#p').stop());
  const before = (await seen(page, 'reconnecting')).length;
  await sleep(3000);
  assert.equal((await seen(page, 'reconnecting')).length, before);
  console.log('ok - stop() does not connect again');

  await play(page, 1);
  await plays(page, 'plays once more');
  await page.evaluate(() => { document.querySelector('#p').reconnectMaxAttempts = 2; });
  await stopServer();
  const [failed] = await until('reconnectfailed', async () => { const list = await seen(page, 'reconnectfailed'); return list.length > 0 && list; });
  assert.equal(failed.detail.attempts, 2);
  console.log('ok - gives up after reconnectMaxAttempts');
} finally {
  await browser?.close();
  if (server?.exitCode === null && server.signalCode === null) await stopServer();
  pages.close();
}
