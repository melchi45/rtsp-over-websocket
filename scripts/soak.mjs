#!/usr/bin/env node
// Plays for a long time and looks at what grows: memory of the page, delay, lost pictures.
// Needs a running demo server (npm run start:server:http) and Chrome (CHROME_BIN).
// Usage: node scripts/soak.mjs [minutes, default 60] [http://127.0.0.1:4000]   (RTSP_WS_API_KEY if the server asks for a key)
// One line per minute; ends with an error if something grew or broke.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const minutes = Number(process.argv[2] ?? 60);
const base = process.argv[3] ?? 'http://127.0.0.1:4000';
assert.ok(minutes >= 10, 'at least 10 minutes: the first ones are not counted');
const WARM_UP = Math.max(3, Math.min(10, minutes / 5));
/** Allowed after the warm-up. A leak of one picture per second would be far more. */
const MAX_HEAP_MB_PER_HOUR = 12;
const MAX_PROCESS_MB_PER_HOUR = 120;
const MAX_LATER_SECONDS = 1;

const headers = { 'Content-Type': 'application/json', ...(process.env.RTSP_WS_API_KEY ? { Authorization: `Bearer ${process.env.RTSP_WS_API_KEY}` } : {}) };
const api = async (route, options = {}) => {
  const response = await fetch(base + route, { ...options, headers });
  const text = await response.text();
  assert.ok(response.ok, `${route}: ${response.status} ${text}`);
  return text && JSON.parse(text);
};
const PLAYERS = [
  { videoCodec: 'H264', type: 'video' },
  { videoCodec: 'H264', type: 'canvas' },
  { videoCodec: 'MJPEG', type: null }
];

/** Growth per hour of a series of [minute, value], by least squares: single peaks do not decide. */
function slope(points) {
  const n = points.length;
  const [mx, my] = [0, 1].map((k) => points.reduce((sum, point) => sum + point[k], 0) / n);
  return (60 * points.reduce((sum, [x, y]) => sum + (x - mx) * (y - my), 0)) / points.reduce((sum, [x]) => sum + (x - mx) ** 2, 0);
}

const sessions = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const used = new Set((await api('/api/sessions')).map(({ channel }) => channel));
  let channel = 0;
  for (const player of PLAYERS) {
    while (used.has(channel)) channel++;
    player.channel = channel++;
    const { id } = await api('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ youtubeUrl: 'test:pattern', resolutionHeight: 360, videoCodec: player.videoCodec, audioCodec: 'AAC', audioBitrateKbps: 64, username: 'soak', password: 'soak', channel: player.channel })
    });
    sessions.push(id);
    for (let status; status !== 'live'; await new Promise((resolve) => setTimeout(resolve, 500))) {
      const session = await api(`/api/sessions/${id}`);
      assert.notEqual(session.status, 'failed', session.error);
      status = session.status;
    }
  }
  const page = await browser.newPage();
  await page.goto(`${base}/health`);
  await page.evaluate(async ({ players, host, port }) => {
    await import('/player/rtsp-over-websocket.esm.js');
    window.broken = [];
    window.players = players.map(({ channel, type }, n) => {
      const player = document.createElement('rtsp-over-websocket');
      const settings = { id: `p${n}`, hostname: host, port, device: 'nvr', username: 'soak', password: 'soak', channel: channel + 1, profile: 'H.264', width: 320, height: 180 };
      for (const [name, value] of Object.entries(settings)) player.setAttribute(name, value);
      if (type !== null) player.type = type;
      document.body.append(player);
      player.stallTimeout = 15;
      player.observe(({ type, detail }) => {
        if (['stalled', 'reconnecting', 'error'].includes(type)) window.broken.push(`${new Date().toISOString()} ${player.id} ${type} ${detail.message ?? ''}`);
      });
      player.play();
      return player;
    });
  }, { players: PLAYERS, host: new URL(base).hostname, port: new URL(base).port });

  const cdp = await page.context().newCDPSession(page);
  const processes = () => {
    if (process.platform === 'win32') return 0;
    // Renderers of this browser only. The page's workers and the WebAssembly memory are in them, not in the heap below.
    const lines = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,args='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').map((line) => /^ *(\d+) +(\d+) +(\d+) (.*)$/.exec(line)).filter(Boolean);
    const family = new Set([String(process.pid)]);
    for (let size = 0; size !== family.size; ) {
      size = family.size;
      for (const [, pid, parent] of lines) if (family.has(parent)) family.add(pid);
    }
    return lines.filter(([, pid, , , args]) => family.has(pid) && args.includes('--type=renderer')).reduce((sum, [, , , rss]) => sum + Number(rss) / 1024, 0);
  };
  const series = [];
  let before = null;
  const start = Date.now();
  for (let minute = 1; minute <= minutes; minute++) {
    await new Promise((resolve) => setTimeout(resolve, start + minute * 60000 - Date.now()));
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = (await page.evaluate(() => performance.memory.usedJSHeapSize)) / 1048576;
    const now = await page.evaluate(() => window.players.map((player) => {
      const video = player.querySelector('video');
      return { pictures: player.getDiagnostics().now.pictures, behind: video?.buffered.length ? video.buffered.end(video.buffered.length - 1) - video.currentTime : 0, elements: document.querySelectorAll('*').length };
    }));
    const fps = now.map(({ pictures }, n) => (before === null ? 0 : (pictures - before[n].pictures) / 60));
    before = now;
    const entry = { minute, heap, memory: processes(), behind: Math.max(...now.map(({ behind }) => behind)), fps, elements: now[0].elements };
    series.push(entry);
    console.log(`${String(minute).padStart(4)} min  heap ${heap.toFixed(1)} MB  process ${entry.memory.toFixed(0)} MB  behind ${entry.behind.toFixed(2)} s  fps ${fps.map((value) => value.toFixed(1)).join(' / ')}  elements ${entry.elements}`);
  }
  const counted = series.filter(({ minute }) => minute > WARM_UP);
  const grows = (key) => slope(counted.map((entry) => [entry.minute, entry[key]]));
  const [heap, memory] = [grows('heap'), grows('memory')];
  const later = counted.at(-1).behind - counted[0].behind;
  console.log(`per hour: heap ${heap.toFixed(1)} MB, process ${memory.toFixed(0)} MB; ${later.toFixed(2)} s later than at the start; slowest minute ${Math.min(...counted.flatMap(({ fps }) => fps)).toFixed(1)} fps`);
  assert.deepEqual(await page.evaluate(() => window.broken), []);
  assert.ok(heap < MAX_HEAP_MB_PER_HOUR, `the heap grows: ${heap.toFixed(1)} MB per hour`);
  assert.ok(memory < MAX_PROCESS_MB_PER_HOUR, `the process grows: ${memory.toFixed(0)} MB per hour`);
  assert.ok(later < MAX_LATER_SECONDS, `it falls behind: ${later.toFixed(2)} s`);
  assert.equal(counted.at(-1).elements, counted[0].elements, 'the page gets more elements');
  console.log(`ok - ${minutes} minutes`);
} finally {
  await browser.close();
  for (const id of sessions) await api(`/api/sessions/${id}`, { method: 'DELETE' }).catch(() => {});
}
