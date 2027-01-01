/**
 * Sources other than YouTube: the test pattern, video files and RTSP cameras.
 *
 * Callers can only choose from what the owner of the server has listed (RTSP_WS_MEDIA_DIR,
 * RTSP_WS_CAMERAS), by name. They never give a path or an address, so the server cannot be used to
 * read other files or to reach other devices of its network, and the password of a camera stays here.
 * Both need RTSP_WS_API_KEY: the API answers every website (CORS), so without a key any page open in a
 * browser on this network could look at the cameras.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { API_KEY, CAMERAS, MEDIA_DIR as CONFIGURED_MEDIA_DIR } from '../config';
import { RESOLUTION_LADDER, TEST_PATTERN_URL } from '../types';
import type { YoutubeProbeResult } from '../types';
import { probeYoutubeVideo } from './youtubeProbe';

const execFileAsync = promisify(execFile);
const VIDEO_FILE = /\.(mp4|m4v|mov|mkv|webm|avi|ts|mts|m2ts)$/i;
const MAX_LISTED_FILES = 500;
const MAX_DEPTH = 4;
const PROBE_TIMEOUT_MS = 15000;

export type Source = { kind: 'file'; path: string } | { kind: 'camera'; url: string };

/** `name=rtsp://... name2=rtsps://...`; entries that are not like this are left out with a warning. */
export function parseCameras(text: string): Map<string, string> {
  const cameras = new Map<string, string>();
  for (const entry of text.split(/\s+/).filter(Boolean)) {
    const match = /^([\w.-]+)=(rtsps?:\/\/\S+)$/i.exec(entry);
    if (match) cameras.set(match[1], match[2]);
    else console.warn(`[sources] RTSP_WS_CAMERAS: "${hideCredentials(entry)}" is not name=rtsp://address — left out`);
  }
  return cameras;
}

/** `rtsp://user:password@host` without the user and the password, anywhere in a text. */
export function hideCredentials(text: string): string {
  return text.replace(/(rtsps?:\/\/)[^\s/]*@/gi, '$1***@');
}

const MEDIA_DIR = API_KEY ? CONFIGURED_MEDIA_DIR : undefined;
const cameras = parseCameras(API_KEY ? CAMERAS : '');
if (!API_KEY && (CONFIGURED_MEDIA_DIR || CAMERAS)) console.warn('[sources] RTSP_WS_MEDIA_DIR and RTSP_WS_CAMERAS are not used: they need RTSP_WS_API_KEY');

/** The real path of a video in the folder, or null: also for one that leaves the folder, with `..` or as a link. */
export function findFile(name: string, folder: string | undefined): string | null {
  if (folder === undefined || !VIDEO_FILE.test(name) || name.includes('\0')) return null;
  try {
    const root = fs.realpathSync(folder);
    const file = fs.realpathSync(path.resolve(root, name));
    const inside = path.relative(root, file);
    if (inside === '' || inside.split(path.sep)[0] === '..' || path.isAbsolute(inside)) return null;
    return VIDEO_FILE.test(file) && fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

/** What `file:<path>` or `camera:<name>` stands for; null for everything else and for unknown names. */
export function resolveSource(name: string): Source | null {
  if (name.startsWith('file:')) {
    const file = findFile(name.slice(5), MEDIA_DIR);
    return file === null ? null : { kind: 'file', path: file };
  }
  if (name.startsWith('camera:')) {
    const url = cameras.get(name.slice(7));
    return url === undefined ? null : { kind: 'camera', url };
  }
  return null;
}

export const isKnownSource = (name: string): boolean => name === TEST_PATTERN_URL || resolveSource(name) !== null;

async function listFiles(folder: string, prefix = '', depth = 0, found: string[] = []): Promise<string[]> {
  for (const entry of await fs.promises.readdir(path.join(folder, prefix), { withFileTypes: true }).catch(() => [])) {
    if (found.length >= MAX_LISTED_FILES) break;
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory() && depth < MAX_DEPTH) await listFiles(folder, name, depth + 1, found);
    else if (entry.isFile() && VIDEO_FILE.test(entry.name)) found.push(name);
  }
  return found;
}

/** Answer of `GET /api/sources`: names only, no addresses. */
export async function listSources(): Promise<{ source: string; kind: 'test' | 'file' | 'camera' }[]> {
  const files = MEDIA_DIR === undefined ? [] : (await listFiles(MEDIA_DIR)).sort();
  return [
    { source: TEST_PATTERN_URL, kind: 'test' },
    ...Array.from(cameras.keys(), (name) => ({ source: `camera:${name}`, kind: 'camera' as const })),
    ...files.map((name) => ({ source: `file:${name}`, kind: 'file' as const }))
  ];
}

interface FfprobeAnswer {
  streams?: { codec_type?: string; codec_name?: string; height?: number }[];
  format?: { duration?: string };
}

async function probeWithFfprobe(name: string, source: Source): Promise<YoutubeProbeResult> {
  const input = source.kind === 'file' ? ['-i', `file:${source.path}`] : ['-rtsp_transport', 'tcp', '-i', source.url];
  let answer: FfprobeAnswer;
  try {
    const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,height:format=duration', '-of', 'json', ...input], {
      timeout: PROBE_TIMEOUT_MS,
      windowsHide: true
    });
    answer = JSON.parse(stdout);
  } catch (error) {
    // Not error.message: it holds the whole command, with the address.
    const { stderr, killed } = error as { stderr?: string; killed?: boolean };
    const reason = killed ? `no answer within ${PROBE_TIMEOUT_MS / 1000} s` : hideCredentials((stderr ?? '').trim().split('\n')[0] || 'ffprobe could not be run');
    throw new Error(`cannot read "${name}": ${reason}`);
  }
  const codecs = (type: string): string[] => [...new Set((answer.streams ?? []).filter((s) => s.codec_type === type && s.codec_name).map((s) => s.codec_name as string))];
  const maxHeight = Math.max(0, ...(answer.streams ?? []).filter((s) => s.codec_type === 'video').map((s) => s.height ?? 0));
  if (maxHeight === 0) throw new Error(`"${name}" has no video`);
  const duration = Number(answer.format?.duration);
  // A picture lower than every size on offer still has to be usable.
  const fitting = RESOLUTION_LADDER.filter((r) => r.height <= maxHeight);
  return {
    youtubeUrl: name,
    videoId: name,
    title: name.slice(name.indexOf(':') + 1),
    durationSec: source.kind === 'file' && duration > 0 ? duration : null,
    maxHeight,
    availableResolutions: fitting.length > 0 ? fitting : RESOLUTION_LADDER.slice(-1),
    sourceVideoCodecs: codecs('video'),
    sourceAudioCodecs: codecs('audio')
  };
}

/** Title, size and length of any source this server can play. */
export function probeSource(name: string): Promise<YoutubeProbeResult> {
  const source = resolveSource(name);
  return source === null ? probeYoutubeVideo(name) : probeWithFfprobe(name, source);
}
