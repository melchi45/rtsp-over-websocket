// What the start scripts need from the operating system, for Linux, macOS and Windows.
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const isWindows = process.platform === 'win32';

/** Full path of a program on PATH, or null. Does the work of `which`, which Windows does not have. */
function which(name, env = process.env, windows = isWindows) {
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  const endings = windows ? (env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';') : [''];
  for (const dir of ((key && env[key]) || '').split(windows ? ';' : ':')) {
    if (!dir) continue;
    for (const ending of endings) {
      const file = path.join(dir.replace(/^"|"$/g, ''), name + ending);
      try {
        if (!fs.statSync(file).isFile()) continue;
        if (!windows) fs.accessSync(file, fs.constants.X_OK);
        return file;
      } catch {
        // not here
      }
    }
  }
  return null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const run = (command, args) => {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  } catch {
    return ''; // also when nothing was found: lsof and ps then end with an error
  }
};

/** Process ids in the output of `netstat -ano -p TCP`. The state is translated on some Windows
 * versions, so a listening socket is known by its remote address: port 0. */
function parseNetstat(output, port) {
  const pids = new Set();
  for (const line of output.split(/\r?\n/)) {
    const [protocol, local, remote, ...rest] = line.trim().split(/\s+/);
    if (protocol !== 'TCP' || !local.endsWith(`:${port}`) || !/:0$/.test(remote)) continue;
    const pid = Number(rest[rest.length - 1]);
    if (pid > 0) pids.add(pid);
  }
  return [...pids];
}

/** Ids of the processes that listen on a TCP port. */
function pidsListeningOn(port) {
  if (isWindows) return parseNetstat(run('netstat', ['-ano']), port);
  return run('lsof', [`-ti:${port}`, '-sTCP:LISTEN']).split('\n').map(Number).filter(Boolean);
}

/** Name of a process, or null if there is none with this id. */
function processName(pid) {
  if (!isWindows) return run('ps', ['-p', String(pid), '-o', 'comm=']).trim() || null;
  const match = run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']).match(/^"([^"]+)","(\d+)"/m);
  return match && Number(match[2]) === Number(pid) ? match[1] : null;
}

/** Ends a process. Windows has no SIGTERM, so the process cannot end its own ffmpeg there: the whole tree is ended. */
function endProcess(pid, signal = 'SIGTERM') {
  if (isWindows) {
    run('taskkill', ['/PID', String(pid), '/T', '/F']);
    return;
  }
  try {
    process.kill(pid, signal);
  } catch {
    // already gone
  }
}

/** Where ensure-yt-dlp.js installs yt-dlp; src/server/config.ts looks at the same place. */
const LOCAL_YT_DLP = path.join(os.homedir(), '.local', 'bin', isWindows ? 'yt-dlp.exe' : 'yt-dlp');

module.exports = { isWindows, which, sleep, parseNetstat, pidsListeningOn, processName, endProcess, LOCAL_YT_DLP };
