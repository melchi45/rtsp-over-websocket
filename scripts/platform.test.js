// Run with `npm run test:scripts`, on every system the start scripts are for.
'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { which, parseNetstat, pidsListeningOn, processName, endProcess, sleep } = require('./platform');

test('REQ-SRV-065: finds a program on PATH', () => {
  assert.ok(fs.existsSync(which('node')));
  assert.equal(which('no-such-program'), null);
  assert.equal(which('node', {}), null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'with space '));
  fs.writeFileSync(path.join(dir, 'tool.EXE'), '');
  fs.writeFileSync(path.join(dir, 'tool'), '', { mode: 0o644 });
  assert.equal(which('tool', { Path: `C:\\nowhere;"${dir}"`, PATHEXT: '.COM;.EXE' }, true), path.join(dir, 'tool.EXE'));
  if (process.platform !== 'win32') assert.equal(which('tool', { PATH: dir }, false), null); // not executable
  fs.rmSync(dir, { recursive: true });
});

test('REQ-SRV-065: reads netstat, also with a translated state', () => {
  const output = [
    '  Proto  Local Address          Foreign Address        State           PID',
    '  TCP    0.0.0.0:4000           0.0.0.0:0              LISTENING       4242',
    '  TCP    [::]:4000              [::]:0                 ABH\u00d6REN        4242',
    '  TCP    127.0.0.1:4000         127.0.0.1:51000        ESTABLISHED     77',
    '  TCP    0.0.0.0:14000          0.0.0.0:0              LISTENING       88',
    '  TCP    127.0.0.1:51000        127.0.0.1:4000         TIME_WAIT       0',
    '  UDP    0.0.0.0:4000           *:*                                    99'
  ].join('\r\n');
  assert.deepEqual(parseNetstat(output, 4000), [4242]);
});

test('REQ-SRV-065: finds, names and ends the process on a port', async () => {
  const code = "require('net').createServer().listen(0, '127.0.0.1', function () { console.log(this.address().port); })";
  const child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = Number(await new Promise((resolve) => child.stdout.once('data', resolve)));
  assert.deepEqual(pidsListeningOn(port), [child.pid]);
  assert.match(processName(child.pid), /node/i);
  const ended = new Promise((resolve) => child.once('exit', resolve));
  endProcess(child.pid);
  await ended;
  await sleep(200);
  assert.deepEqual(pidsListeningOn(port), []);
  assert.equal(processName(child.pid), null);
  await new Promise((resolve) => net.createServer().listen(port, '127.0.0.1', function () { this.close(resolve); }));
});
