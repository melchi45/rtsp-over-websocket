export type VideoCodec = 'MJPEG' | 'H264' | 'H265' | 'AV1' | 'VP8' | 'VP9';
export type AudioCodec = 'OPUS' | 'AAC' | 'G711' | 'G726';

export interface ResolutionOption {
  /** Human label, e.g. "8K", "1080p". */
  label: string;
  height: number;
  /** 16:9 width derived from height; informational only — ffmpeg scales by height. */
  width: number;
}

/** Full ladder this server is willing to offer, independent of what any
 * particular source video actually has available (see YoutubeProbeResult.
 * availableResolutions for the intersection with the real source). */
export const RESOLUTION_LADDER: ResolutionOption[] = [
  { label: '8K', height: 4320, width: 7680 },
  { label: '4K', height: 2160, width: 3840 },
  { label: '1440p', height: 1440, width: 2560 },
  { label: '1080p', height: 1080, width: 1920 },
  { label: '720p', height: 720, width: 1280 },
  { label: '480p', height: 480, width: 854 },
  { label: '360p', height: 360, width: 640 },
  { label: '240p', height: 240, width: 426 },
  { label: '144p', height: 144, width: 256 }
];

/** `youtubeUrl` value that selects ffmpeg's own generated picture and tone instead of a YouTube
 * video: no internet, no yt-dlp, never ends. Made for testing. */
export const TEST_PATTERN_URL = 'test:pattern';

export interface YoutubeProbeResult {
  youtubeUrl: string;
  videoId: string;
  title: string;
  durationSec: number | null;
  maxHeight: number;
  /** RESOLUTION_LADDER entries whose height is <= maxHeight (upscaling past
   * the source is still allowed at session-creation time; this list is just
   * "what the source actually has natively"). */
  availableResolutions: ResolutionOption[];
  sourceVideoCodecs: string[];
  sourceAudioCodecs: string[];
}

export interface CodecAvailability {
  codec: VideoCodec | AudioCodec;
  ffmpegEncoder: string;
  available: boolean;
  reason?: string;
}

export interface CreateSessionRequest {
  /** An http(s) YouTube URL, TEST_PATTERN_URL, or `file:<path>` / `camera:<name>` from the
   * server's own list (services/sources.ts). */
  youtubeUrl: string;
  resolutionHeight: number;
  videoCodec: VideoCodec;
  audioCodec: AudioCodec;
  /** kbps */
  audioBitrateKbps: number;
  /** RTSP-over-WebSocket digest credentials this session will accept. Both
   * empty strings means the session requires no auth at all — the bridge
   * (rtspOverWebSocket/server.ts) skips the Digest challenge entirely for
   * such a session. Must be both-empty or both-non-empty; one empty and the
   * other not is rejected at request-validation time (sessionRoutes.ts). */
  username: string;
  password: string;
  /** H264/H265 only — whether x264/x265 may emit B-frames (default true, ffmpeg's own default).
   * The player's VideoTagPlayer (Renderer Type "video") now writes real composition-time-offsets
   * for B-frame content, so this defaults on; set false to force an IPPP-only, camera-like
   * stream (e.g. for comparing against Renderer Type "canvas", whose WASM decoder reorders
   * B-frames internally either way and was never affected). Ignored for MJPEG/AV1/VP8/VP9, which
   * have no B-frame concept in this server's encoder args. */
  bFrames?: boolean;
  /** RTSP Digest algorithm this session's bridge (rtspOverWebSocket/server.ts) challenges with —
   * default 'MD5' when omitted, matching every real camera this player has been tested against
   * (see MEMORY.md). 'SHA-256' makes the bridge send an unquoted `algorithm=SHA-256` in its
   * WWW-Authenticate challenge (RFC 7616 §3.3) and verify the response with SHA-256 instead of
   * MD5 (rtspOverWebSocket/digest.ts) — since no real device available for testing offers
   * RFC 7616's SHA-256 mode, this is this repo's only way to exercise the player's SHA-256 digest
   * path (util/DigestGenerator.ts) end-to-end against a real Digest exchange. Ignored entirely
   * when `username`/`password` are empty (no-auth session) — there is no challenge to choose an
   * algorithm for. */
  digestAlgorithm?: 'MD5' | 'SHA-256';
  /** Start again when the source ends. A file goes on without a break; for a YouTube video the
   * stream is started again, so viewers are disconnected and have to connect again. */
  repeat?: boolean;
}

export type SessionStatus = 'starting' | 'live' | 'stopped' | 'failed';

export interface Session {
  id: string;
  /** Numeric channel this session is reachable at over RTSP-over-WebSocket —
   * matches the channel segment RtspClient.ts embeds in its request URI
   * (device="nvr" mode: /LiveChannel/<channel>/media.smp/...). 0-based here
   * (the wire value) — the <rtsp-over-websocket> `channel` attribute/UI
   * fields are 1-based; RtspClient.ts subtracts 1 before building the URI. */
  channel: number;
  status: SessionStatus;
  request: CreateSessionRequest;
  probe: Pick<YoutubeProbeResult, 'title' | 'durationSec' | 'maxHeight'>;
  /** MediaMTX publish path this session's ffmpeg process pushes to. */
  mediaMtxPath: string;
  createdAt: string;
  /** When it became `stopped` or `failed`. */
  finishedAt?: string;
  error?: string;
}

export interface PublicSession extends Omit<Session, 'request'> {
  request: Omit<CreateSessionRequest, 'password'>;
  /** Whether this session's ffmpeg child process is actually alive right
   * now (transcodeSession.ts's isRunning()) — distinct from `status`:
   * 'starting' covers the async yt-dlp-resolve-then-spawn window before
   * ffmpeg exists yet, and 'live'/'failed' can both lag behind an ffmpeg
   * process exiting until the next status poll notices. */
  isRunning: boolean;
}
