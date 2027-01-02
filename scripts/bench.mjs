#!/usr/bin/env node
// Measures a build of the player: processor, memory and pictures with several channels, and the time from
// play() to the first picture. Needs a running demo server (npm run start:server:http) and Chrome (CHROME_BIN).
//
//   node scripts/bench.mjs                                 this build
//   node scripts/bench.mjs --player <folder> --label old   another build: a folder with rtsp-over-websocket.esm.js
//   options: --server http://127.0.0.1:4000  --channels 1,4,9,16  --types video,canvas  --starts 12  --seconds 20
//            --decoder auto|wasm   `videoDecoder` of the player, for canvas
//
// Numbers of two runs can only be compared on the same computer with nothing else running. All players show one
// session, so that the server's encoder does not take part more with more channels.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';

const { values: options } = parseArgs({
  options: {
    player: { type: 'string', default: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/player') },
    label: { type: 'string', default: 'this build' },
    server: { type: 'string', default: 'http://127.0.0.1:4000' },
    channels: { type: 'string', default: '1,4,9,16' },
    types: { type: 'string', default: 'video,canvas' },
    starts: { type: 'string', default: '12' },
    seconds: { type: 'string', default: '20' },
    decoder: { type: 'string', default: '' }
  }
});
assert.notEqual(process.platform, 'win32', 'the processor time is read with ps');
const headers = { 'Content-Type': 'application/json', ...(process.env.RTSP_WS_API_KEY ? { Authorization: `Bearer ${process.env.RTSP_WS_API_KEY}` } : {}) };
const api = async (route, more = {}) => {
  const response = await fetch(options.server + route, { ...more, headers });
  const text = await response.text();
  assert.ok(response.ok, `${route}: ${response.status} ${text}`);
  return text && JSON.parse(text);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Seconds of processor time and megabytes of this script's browser, all of its processes. */
function usage() {
  const lines = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,time=,args='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').map((line) => /^ *(\d+) +(\d+) +(\d+) +(\S+) (.*)$/.exec(line)).filter(Boolean);
  const family = new Set([String(process.pid)]);
  for (let size = 0; size !== family.size; ) {
    size = family.size;
    for (const [, pid, parent] of lines) if (family.has(parent)) family.add(pid);
  }
  family.delete(String(process.pid));
  let [cpu, memory] = [0, 0];
  for (const [, pid, , rss, time, args] of lines) {
    if (!family.has(pid) || args.startsWith('ps ')) continue;
    // Whole seconds only in `time`; /proc has hundredths.
    const stat = fs.existsSync(`/proc/${pid}/stat`) ? fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ') : null;
    cpu += stat ? (Number(stat[11]) + Number(stat[12])) / 100 : time.split(/[-:]/).reduce((sum, part) => sum * 60 + Number(part), 0);
    memory += Number(rss) / 1024;
  }
  return { cpu, memory };
}

const TYPES = { '.js': 'text/javascript', '.wasm': 'application/wasm' };
const root = path.resolve(options.player);
assert.ok(fs.existsSync(path.join(root, 'rtsp-over-websocket.esm.js')), `no player in ${root}`);
const pages = http.createServer((request, response) => {
  const name = new URL(request.url, 'http://x').pathname;
  if (name === '/') return response.setHeader('Content-Type', 'text/html').end('<!DOCTYPE html><title>bench</title><body style="margin:0">');
  const file = path.join(root, path.normalize(name.replace(/^\/player/, '')));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return response.writeHead(404).end();
  return response.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream').end(fs.readFileSync(file));
});
await new Promise((resolve) => pages.listen(0, '127.0.0.1', resolve));

const used = new Set((await api('/api/sessions')).map(({ channel }) => channel));
let channel = 0;
while (used.has(channel)) channel++;
const { id } = await api('/api/sessions', {
  method: 'POST',
  body: JSON.stringify({ youtubeUrl: 'test:pattern', resolutionHeight: 360, videoCodec: 'H264', audioCodec: 'AAC', audioBitrateKbps: 64, username: 'bench', password: 'bench', channel })
});
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  while ((await api(`/api/sessions/${id}`)).status !== 'live') await sleep(300);
  const server = new URL(options.server);
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    // When the first key frame (H.264) arrives; sound comes before it: the time before it is the source's, the time after it the player's.
    await page.addInitScript(() => {
      const Socket = window.WebSocket;
      window.WebSocket = class extends Socket {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', ({ data }) => {
            if (window.firstData !== undefined || !(data instanceof ArrayBuffer) || data.byteLength < 18) return;
            const bytes = new Uint8Array(data);
            const unit = bytes[16] & 31;
            if (bytes[0] === 0x24 && bytes[1] === 0 && (unit === 5 || (unit === 28 && (bytes[17] & 31) === 5))) window.firstData = performance.now();
          });
        }
      };
    });
    await page.goto(`http://127.0.0.1:${pages.address().port}/`);
    await page.evaluate(async ({ hostname, port, channel, decoder }) => {
      await import('/player/rtsp-over-websocket.esm.js');
      let n = 0;
      window.make = (type, width) => {
        const player = document.createElement('rtsp-over-websocket');
        const settings = { id: `p${n++}`, hostname, port, device: 'nvr', username: 'bench', password: 'bench', channel: channel + 1, profile: 'H.264', width, height: (width * 9) / 16 };
        for (const [name, value] of Object.entries(settings)) player.setAttribute(name, value);
        player.type = type;
        if (decoder) player.videoDecoder = decoder;
        player.drawn = 0;
        player.style.display = 'inline-block';
        player.parentElement?.remove();
        document.body.append(player);
        return player;
      };
      // Both renderers, and older builds too: no function of the player is used for it.
      window.pictures = (player) => {
        const video = player.querySelector('video');
        return video ? video.getVideoPlaybackQuality().totalVideoFrames : player.drawn;
      };
      document.addEventListener('rtspframedrawn', ({ target }) => { const player = target.closest('rtsp-over-websocket'); if (player) player.drawn++; }, true);
    }, { hostname: server.hostname, port: server.port, channel, decoder: options.decoder });
    return page;
  };

  console.log(`\n${options.label}: ${(fs.statSync(path.join(root, 'rtsp-over-websocket.esm.js')).size / 1e6).toFixed(2)} MB`);
  for (const type of options.types.split(',')) {
    const page = await open();
    const starts = [];
    for (let n = 0; n < Number(options.starts); n++) {
      await sleep(Math.random() * 1000); // somewhere between two key frames
      starts.push(await page.evaluate(async (type) => {
        const player = window.make(type, 640);
        const begin = performance.now();
        window.firstData = undefined;
        player.play();
        while (window.pictures(player) === 0) {
          if (performance.now() - begin > 15000) throw new Error('no picture');
          await new Promise((resolve) => setTimeout(resolve, 4));
        }
        const picture = performance.now() - begin;
        const data = window.firstData - begin;
        player.stop();
        await new Promise((resolve) => setTimeout(resolve, 300));
        player.remove();
        return { picture, data, own: picture - data };
      }, type));
    }
    const median = (key) => starts.map((start) => start[key]).sort((a, b) => a - b)[Math.floor(starts.length / 2)];
    const worst = Math.max(...starts.map(({ picture }) => picture));
    console.log(`${type}: first picture after ${median('picture').toFixed(0)} ms (slowest ${worst.toFixed(0)}): ${median('data').toFixed(0)} ms until the source sends a key frame, then ${median('own').toFixed(0)} ms in the player`);
    await page.close();

    for (const count of options.channels.split(',').map(Number)) {
      const page = await open();
      const columns = Math.ceil(Math.sqrt(count));
      await page.evaluate(({ type, count, width }) => { window.players = Array.from({ length: count }, () => window.make(type, width)); for (const player of window.players) player.play(); }, { type, count, width: Math.floor(1270 / columns) });
      await sleep(6000);
      const look = () => page.evaluate(() => window.players.map((player) => window.pictures(player)));
      const [from, first, begin] = [usage(), await look(), Date.now()];
      await sleep(Number(options.seconds) * 1000);
      const [to, last, seconds] = [usage(), await look(), (Date.now() - begin) / 1000];
      const fps = last.map((value, n) => (value - first[n]) / seconds);
      console.log(`${type} ${String(count).padStart(2)} channels: processor ${(((to.cpu - from.cpu) / seconds) * 100).toFixed(0).padStart(4)} %  memory ${to.memory.toFixed(0).padStart(5)} MB  pictures ${(fps.reduce((a, b) => a + b) / count).toFixed(1)}/s (slowest ${Math.min(...fps).toFixed(1)})`);
      await page.close();
    }
  }
} finally {
  await browser.close();
  pages.close();
  await api(`/api/sessions/${id}`, { method: 'DELETE' }).catch(() => {});
}
