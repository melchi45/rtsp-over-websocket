import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The RTSP-over-WebSocket bridge (/StreamingServer) shares whichever of
// these ports is active — ws:// rides on HTTP_PORT, wss:// on HTTPS_PORT
// (see attachRtspOverWebSocketServer in index.ts) — no separate port.
export const HTTP_PORT = parseInt(process.env.RTSP_WS_HTTP_PORT || '4000', 10);
export const HTTPS_PORT = parseInt(process.env.RTSP_WS_HTTPS_PORT || '4001', 10);
/** Address the server listens on. Unset: every network interface. `127.0.0.1`: this computer only. */
export const LISTEN_HOST = process.env.RTSP_WS_HOST || undefined;
export const MEDIAMTX_RTSP_PORT = parseInt(process.env.MEDIAMTX_RTSP_PORT || '8554', 10);
export const MEDIAMTX_API_PORT = parseInt(process.env.MEDIAMTX_API_PORT || '9997', 10);
export const MEDIAMTX_HOST = '127.0.0.1';

/** bgutil-ytdlp-pot-provider's HTTP port (see scripts/ensure-bgutil-pot-provider.js
 * and transcodeSession.ts's ytDlpEnv()/mweb-client comment) — yt-dlp's own
 * plugin already defaults to this exact host:port, so this is only used
 * here to *check* reachability before deciding whether it's safe to force
 * the mweb player client. */
export const BGUTIL_POT_PROVIDER_PORT = parseInt(process.env.BGUTIL_POT_PROVIDER_PORT || '4416', 10);

// Same self-signed dev cert scripts/serve-dist.js generates/uses for the
// static player server, reused here so HTTPS/WSS work out of the box.
export const TLS_KEY_PATH = process.env.RTSP_WS_TLS_KEY || path.resolve(__dirname, '../../certs/dev-server.key');
export const TLS_CERT_PATH = process.env.RTSP_WS_TLS_CERT || path.resolve(__dirname, '../../certs/dev-server.crt');

/** Digest-auth realm sent in the WWW-Authenticate challenge — the client
 * (RtspClient.ts's DigestGenerator) reads this back from the challenge
 * itself, so any string works as long as server and verifyDigest() agree. */
export const REALM = 'rtsp-ws-youtube';

export const MAX_AUTH_ATTEMPTS = 3;
export const BACKEND_CONNECT_TIMEOUT_MS = 5000;
export const KEYFRAME_GATE_TIMEOUT_MS = 4000;
export const MAX_PENDING_RTSP_TEXT_BYTES = 1024 * 1024;

/** How long ffmpeg is given to report at least one encoded frame before a
 * session is declared failed-to-start. */
export const TRANSCODE_STARTUP_TIMEOUT_MS = 20000;

/** Key for the REST API (`Authorization: Bearer <key>`). Unset: everyone who reaches the port may use it. */
export const API_KEY = process.env.RTSP_WS_API_KEY || undefined;

/** Folder whose videos may be used as `file:<path in the folder>`. Unset: none. */
export const MEDIA_DIR = process.env.RTSP_WS_MEDIA_DIR ? path.resolve(process.env.RTSP_WS_MEDIA_DIR) : undefined;
/** Cameras that may be used as `camera:<name>`: `name=rtsp://...`, separated by spaces. */
export const CAMERAS = process.env.RTSP_WS_CAMERAS || '';

/** Minutes a finished session stays in the list. 0: until it is deleted. */
export const SESSION_KEEP_MINUTES = Number(process.env.RTSP_WS_SESSION_KEEP_MINUTES ?? 60);

/** More than this waits for a viewer: pictures and sound are left out until half of it is sent. */
export const VIEWER_BUFFER_LIMIT_BYTES = (Number(process.env.RTSP_WS_VIEWER_BUFFER_MB) || 8) * 1024 * 1024;
/** A viewer that takes nothing for this long while data waits is disconnected. */
export const VIEWER_STALL_TIMEOUT_MS = 30000;

// scripts/platform.js (LOCAL_YT_DLP) installs to the same place.
const LOCAL_YT_DLP_PATH = path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

/** Prefers a user-local ~/.local/bin/yt-dlp over whatever a bare 'yt-dlp'
 * would resolve to via PATH. This dev environment's distro package
 * (/usr/bin/yt-dlp) is stuck on a years-old release that YouTube's current
 * extraction/CDN behavior routinely rejects (see scripts/ensure-yt-dlp.js,
 * which installs an up-to-date standalone binary to this exact path), and
 * relying on PATH ordering to prefer it instead would silently break again
 * on any shell/environment where ~/.local/bin isn't listed first. Falls back
 * to a plain PATH lookup if no local install exists. */
export function resolveYtDlpBinary(): string {
  return fs.existsSync(LOCAL_YT_DLP_PATH) ? LOCAL_YT_DLP_PATH : 'yt-dlp';
}
