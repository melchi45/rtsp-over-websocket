// A stand-in for a camera with recordings, for the end-to-end test: RTSP over WebSocket, H.264, recording
// times in the replay header extension, PAUSE, and PLAY with Range and Scale. Its channels behave
// differently on purpose (`channels`). It shows that the player's requests and times fit together, not that a
// real device behaves like this.
import { spawnSync } from 'node:child_process';
import { WebSocketServer } from 'ws';

const FPS = 10;
const GOP = 10;

/** One GOP of pictures, each a list of NAL units. Every GOP is the same: the time is in the header, not in the picture. */
function makeGop() {
  const { stdout, stderr, status } = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=320x180:rate=${FPS}`, '-frames:v', String(GOP),
    '-c:v', 'libx264', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-g', String(GOP), '-x264-params', 'aud=1:slices=1', '-f', 'h264', 'pipe:1'], { maxBuffer: 1 << 26 });
  if (status !== 0) throw new Error(stderr.toString());
  const starts = [];
  for (let at = stdout.indexOf('\0\0\x01'); at !== -1; at = stdout.indexOf('\0\0\x01', at + 3)) starts.push(at);
  const pictures = [];
  starts.forEach((at, n) => {
    let end = starts[n + 1] ?? stdout.length;
    while (n + 1 < starts.length && stdout[end - 1] === 0) end--;
    const nal = stdout.subarray(at + 3, end);
    if ((nal[0] & 31) === 9) pictures.push([]);
    else if ([1, 5, 7, 8].includes(nal[0] & 31)) pictures.at(-1).push(nal);
  });
  return pictures;
}

const parseClock = (text) => {
  const [, y, mo, d, h, mi, s] = /(\d{4})(\d\d)(\d\d)T?(\d\d)(\d\d)(\d\d)/.exec(text);
  return Date.UTC(y, mo - 1, d, h, mi, s);
};

/** `channels`: for each channel `{ delay, pace }`: ms until the first picture, and how fast it is sent (1: as it should be). */
export function startFakeRecorder(server, channels) {
  const gop = makeGop();
  /** Connections opened before `freezeUntil` send data that never becomes a picture. */
  const control = { freezeUntil: 0 };
  const requests = [];
  const sockets = new WebSocketServer({ server });
  sockets.on('connection', (ws) => {
    let clock = 0;
    let scale = 1;
    let channel = 0;
    let sequence = 0;
    let rtpTime = 0;
    let picture = 0;
    let timer = null;
    let start = null;
    let due = 0;
    const openedAt = Date.now();

    const sendPicture = () => {
      const nals = gop[picture % GOP];
      const extension = Buffer.alloc(16);
      extension.writeUInt16BE(0xabac, 0);
      extension.writeUInt16BE(3, 2);
      extension.writeUInt32BE(Math.floor(clock / 1000) + 2208988800, 4);
      extension.writeUInt32BE(Math.floor(((clock % 1000) / 1000) * 0xffffffff), 8);
      nals.forEach((nal, n) => {
        const pieces = [];
        if (nal.length <= 1300) pieces.push(nal);
        else {
          for (let at = 1; at < nal.length; at += 1300) {
            const last = at + 1300 >= nal.length;
            pieces.push(Buffer.concat([Buffer.from([(nal[0] & 0x60) | 28, (at === 1 ? 0x80 : 0) | (last ? 0x40 : 0) | (nal[0] & 31)]), nal.subarray(at, at + 1300)]));
          }
        }
        pieces.forEach((piece, k) => {
          const header = Buffer.alloc(16);
          header[0] = 0x24;
          header.writeUInt16BE(12 + 16 + piece.length, 2);
          header[4] = 0x90; // version 2, with an extension
          header[5] = 96 | (n === nals.length - 1 && k === pieces.length - 1 ? 0x80 : 0);
          header.writeUInt16BE(sequence++ & 0xffff, 6);
          header.writeUInt32BE(rtpTime >>> 0, 8);
          header.writeUInt32BE(channel + 1, 12);
          // Frozen: middle pieces of a picture that never begins and never ends.
          const isFrozen = openedAt < control.freezeUntil;
          if (isFrozen) header[5] = 96;
          ws.send(Buffer.concat([header, extension, isFrozen ? Buffer.concat([Buffer.from([0x7c, 0x01]), Buffer.alloc(piece.length)]).subarray(0, piece.length) : piece]));
        });
      });
      picture++;
      clock += (1000 / FPS) * Math.sign(scale);
      rtpTime += 90000 / FPS;
    };
    const run = () => {
      const step = 1000 / FPS / Math.abs(scale) / channels[channel].pace;
      due = Date.now();
      timer = setInterval(() => {
        for (; due <= Date.now(); due += step) sendPicture();
      }, 10);
    };
    const halt = () => {
      clearInterval(timer);
      clearTimeout(start);
      timer = null;
    };
    ws.on('close', halt);
    ws.on('message', (data) => {
      if (process.env.E2E_VERBOSE) console.log('<', data.toString().slice(0, 300));
      const text = data.toString();
      const [method, url] = text.split(' ');
      const cseq = /CSeq: *(\d+)/i.exec(text)?.[1];
      if (cseq === undefined) return; // not a request
      const reply = (more = '', body = '') => ws.send(Buffer.from(`RTSP/1.0 200 OK\r\nCSeq: ${cseq}\r\n${more}${body ? `Content-Type: application/sdp\r\nContent-Length: ${body.length}\r\n` : ''}\r\n${body}`));
      if (method === 'DESCRIBE') {
        channel = Number(/\/(\d+)\/recording\//.exec(url)[1]);
        clock = parseClock(/recording\/(\d{14})/.exec(url)[1]);
        const sets = gop[0].filter((nal) => [7, 8].includes(nal[0] & 31)).map((nal) => nal.toString('base64')).join(',');
        reply(`Content-Base: ${url}/\r\n`, `v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=recording\r\nt=0 0\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 packetization-mode=1;profile-level-id=${gop[0][0].subarray(1, 4).toString('hex')};sprop-parameter-sets=${sets}\r\na=framerate:${FPS}\r\na=control:trackID=v\r\n`);
      } else if (method === 'SETUP') reply('Session: 1;timeout=60\r\nTransport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n');
      else if (method === 'PLAY') {
        requests.push({ channel, method, range: /Range: *(.*?)\r/.exec(text)?.[1], scale: Number(/Scale: *([-\d.]+)/.exec(text)?.[1] ?? 1) });
        const isFirst = sequence === 0;
        halt();
        scale = requests.at(-1).scale;
        const from = /clock=(\d{8}T?\d{6})/.exec(text)?.[1];
        if (from) clock = parseClock(from);
        picture = 0; // from a key frame
        reply('Session: 1\r\n');
        start = setTimeout(run, isFirst ? channels[channel].delay : 50);
      } else if (method === 'PAUSE') {
        requests.push({ channel, method });
        halt();
        reply('Session: 1\r\n');
      } else {
        reply(method === 'OPTIONS' ? 'Public: OPTIONS, DESCRIBE, SETUP, PLAY, PAUSE, TEARDOWN\r\n' : 'Session: 1\r\n');
        if (method === 'TEARDOWN') halt();
      }
    });
  });
  return Object.assign(requests, { control });
}
