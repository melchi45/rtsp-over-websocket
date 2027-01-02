#!/usr/bin/env node
// End-to-end test of PlaybackGroup: three players in Chrome play from scripts/fake-recorder.mjs.
// Needs a build of the player, ffmpeg and Chrome (CHROME_BIN). Run with `npm run test:e2e:playback`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { startFakeRecorder } from './fake-recorder.mjs';

const ROOT = path.resolve(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), '..', 'dist');
const TYPES = { '.js': 'text/javascript', '.wasm': 'application/wasm' };
const PAGE = '<!DOCTYPE html><title>playback</title><body>';
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://x');
  if (url.pathname === '/') return response.setHeader('Content-Type', 'text/html').end(PAGE);
  const file = path.join(ROOT, path.normalize(url.pathname));
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) return response.writeHead(404).end();
  return response.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream').end(fs.readFileSync(file));
});
// The second comes late, the third is sent 4 % too fast.
const requests = startFakeRecorder(server, [{ delay: 0, pace: 1 }, { delay: 2500, pace: 1 }, { delay: 300, pace: 1.04 }]);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
try {
  const page = await browser.newPage();
  const log = [];
  page.on('console', (message) => log.push(message.text().slice(0, 200)));
  page.on('pageerror', (error) => log.push(`ERROR ${error.message}`));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.evaluate(async (port) => {
    const { PlaybackGroup } = await import('/player/rtsp-over-websocket.esm.js');
    const players = [0, 1, 2].map((channel) => {
      const player = document.createElement('rtsp-over-websocket');
      const settings = { id: `p${channel}`, hostname: '127.0.0.1', port, device: 'camera', username: 'u', password: 'p', channel: channel + 1, mode: 'playback', width: 320, height: 180 };
      for (const [name, value] of Object.entries(settings)) player.setAttribute(name, value);
      document.body.append(player);
      player.addEventListener('timestamp', ({ detail }) => { player.clockNow = detail.clock; });
      return player;
    });
    window.errors = [];
    window.group = new PlaybackGroup(players);
    window.group.addEventListener('membererror', ({ detail }) => window.errors.push(String(detail.error.message ?? detail.error)));
    window.players = players;
  }, port);
  const sleep = (ms) => page.waitForTimeout(ms);
  const times = () => page.evaluate(() => window.players.map((player) => player.clockNow ?? 0));
  /** Largest distance between the channels, looked at for `ms`. */
  const spread = async (ms) => {
    let most = 0;
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
      const now = await times();
      most = Math.max(most, Math.max(...now) - Math.min(...now));
    }
    return most;
  };
  const check = async (ok, text) => {
    if (!ok) {
      console.error(log.slice(-40).join('\n'));
      console.error(await page.evaluate(() => JSON.stringify({ errors: window.errors, state: window.group.state.map(({ time, held, silent }) => ({ time, held, silent })), ready: window.players.map((player) => player.readyState) })));
    }
    assert.ok(ok, text);
  };

  const from = Date.UTC(2027, 0, 1, 10);
  await page.evaluate((time) => window.group.play(new Date(time).toISOString()), from);
  await sleep(8000);
  let most = await spread(12000);
  await check(most <= 800 && (await times())[0] > from + 10000, `together: ${most} ms apart, ${await times()}`);
  assert.ok(!requests.some(({ channel, method }) => channel === 1 && method === 'PAUSE'), 'the slowest is never held');
  console.log(`ok - three channels play together, at most ${most} ms apart`);

  await page.evaluate(() => window.group.pause());
  await sleep(1500);
  const before = await times();
  await sleep(1500);
  assert.deepEqual(await times(), before);
  await page.evaluate(() => window.group.resume());
  await sleep(4000);
  most = await spread(4000);
  await check(most <= 800 && (await times()).every((time, n) => time > before[n] + 2000), `after the pause: ${most} ms, ${await times()}`);
  console.log(`ok - pause and go on, at most ${most} ms apart`);

  const later = from + 3600000;
  await page.evaluate((time) => window.group.seek(new Date(time).toISOString()), later);
  await sleep(4000);
  most = await spread(4000);
  await check(most <= 800 && (await times()).every((time) => time > later && time < later + 20000), `after the seek: ${most} ms, ${await times()}`);
  console.log(`ok - seek, at most ${most} ms apart`);

  const fast = await times();
  await page.evaluate(() => { window.group.speed = 2; });
  await sleep(4000);
  most = await spread(4000);
  await check(most <= 1600 && (await times())[0] > fast[0] + 12000, `twice as fast: ${most} ms, ${(await times())[0] - fast[0]}`);
  console.log(`ok - twice as fast, at most ${most} ms apart`);

  assert.deepEqual(await page.evaluate(() => window.errors), []);
  await page.evaluate(() => window.group.stop());

  // Data comes, but no picture: the player starts the stream again, and its report says so without secrets.
  await page.evaluate(() => {
    const [player] = window.players;
    player.username = 'secret-user';
    player.password = 'secret-password';
    player.stallTimeout = 4;
    window.seen = [];
    player.observe((event) => { if (['stalled', 'reconnecting'].includes(event.type)) window.seen.push(event.type); });
    player.playSpeed = 1;
    player.play();
  });
  await sleep(6000);
  assert.deepEqual(await page.evaluate(() => window.seen), [], 'nothing is wrong yet');
  requests.control.freezeUntil = Date.now();
  await page.waitForFunction(() => window.seen.join() === 'stalled,reconnecting', null, { timeout: 12000 }).catch(async (error) => {
    console.error(JSON.stringify(await page.evaluate(() => [window.seen, window.players[0].getDiagnostics()]), null, 1));
    throw error;
  });
  await sleep(7000);
  const report = await page.evaluate(() => window.players[0].getDiagnostics());
  if (process.env.E2E_VERBOSE) console.log(JSON.stringify(report, null, 1));
  assert.equal(await page.evaluate(() => window.seen.length), 2, 'it plays again');
  assert.ok(report.now.secondsSincePicture < 2 && report.samples.at(-1).fps > 5 && report.samples.at(-1).kbps > 0, JSON.stringify([report.now, report.samples]));
  assert.ok(report.counts.stalled === 1 && report.events.some(({ type, sdp }) => type === 'rtsp' && sdp?.some((line) => line.includes('H264'))));
  assert.doesNotMatch(JSON.stringify(report), /secret|127\.0\.0\.1/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.players[0].saveDiagnostics('report.json'))]);
  assert.equal(JSON.parse(fs.readFileSync(await download.path(), 'utf8')).format, 1);
  await page.evaluate(() => window.players[0].stop());
  console.log('ok - a stalled picture starts again; the report has it, without secrets');
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
process.exit(0);
