# Project memory

A log of non-obvious decisions and history for this repo — things that aren't visible just from reading the code,
kept here so future contributors (human or AI) don't have to rediscover them.

## Full rebrand from the predecessor codebase

This project started as part of an earlier, differently-named player framework. It has since been rebranded
**completely** — package name, build output filenames, every code identifier (classes, interfaces, methods, local
variables, test fixture strings), all provenance/doc comments, the expected legacy-parity submodule's path and the
file/export names test loaders look up inside it, and every Korean-language comment/doc and demo-page UI string
(all now English). Nothing in `src/`, `README.md`, `CLAUDE.md`, or the `.claude/skills/` files still names the old
project — check `git log`/`git blame` if you need the specific before/after identifier mapping for something.

Also deleted entirely: a legacy vendored player source file and a set of legacy static demo pages, both fully
superseded by the `src/player` TypeScript rewrite.

One consequence worth knowing: the legacy-parity test submodule (see "Testing strategy" in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)) isn't checked out in this environment, so none of those tests
actually run today (`ENOENT`) — the file/export names the test loaders now look for reflect the *new* naming, not
whatever the real historical submodule's files are actually called. If that submodule is ever added, expect to
have to reconcile the loader's expected names against its real contents at that time; that's a deliberate,
accepted trade-off rather than an oversight.

## Server: port architecture

`src/server` originally ran REST + the RTSP-over-WebSocket bridge on one plain HTTP port. It was later split into
four (http/https/ws/wss as separate ports), then **merged back down to two** on request: `HTTP_PORT` (default 4000)
serves both REST and `ws://.../StreamingServer`; `HTTPS_PORT` (default 4001) serves both REST and
`wss://.../StreamingServer`. `npm run start:server` can start either or both — via `--http`/`--https` CLI flags,
`RTSP_WS_PROTOCOL` env var, or (if run attached to a real TTY with neither given) an interactive prompt. When
neither a flag/env var is given AND there's no TTY (e.g. backgrounded), it defaults to starting both, so scripted
runs never block waiting on stdin.

`scripts/serve-dist.js` is a leftover standalone static file server for `dist/` (ports 4010/4011) — no longer
required since `src/server` serves `dist/index.html` directly via `express.static`, but kept as an option.

## Session lifecycle bug (fixed)

Sessions that finished naturally (video ended, ffmpeg crashed) transitioned to `stopped`/`failed` status but were
**never removed** from the in-memory session store — only an explicit `DELETE /api/sessions/:id` removed one. This
meant a finished session's channel stayed permanently reserved, and a later attempt to reuse that channel number
got a `409` even though nothing was actually still running. Fixed in `sessionRoutes.ts`: channel-reuse conflicts are
now only raised against `starting`/`live` (actually active) sessions; a `stopped`/`failed` session occupying the
requested channel is garbage-collected automatically when a new session claims that channel. A related client-side
bug was also fixed: the demo page's session poller stopped polling once a session reached `live`, so the UI (and
its Stop button state) could go stale forever if the session later finished/failed on its own — it now keeps
polling (at a slower interval) through `live` too.

## `src` attribute + interactive-auth redesign (fixed)

`<rtsp-over-websocket>` grew a `src` attribute (`RTSPOverWebSocket.ts`'s `applySrcAttribute()`) that
parses a bundled RTSP URL (`rtsp://user:pass@host:port/{channel}/{profile}/media.smp?device=camera&statistics&controls`)
into the equivalent individual attributes and auto-connects — a demo page can now offer a single
URL field instead of one input per attribute. It's deliberately **not** a parser for
`generateRTSPURL()`'s own output: that format is one-directional/server-bound and, for
nvr/playback/backup, isn't a real URL at all (bare `&key=value` with no leading `?`, plus a lossy
compact-digit timestamp encoding meant to be generated, not read back). `src` defines its own
standard-URL convention instead. See the new "RTSP URL" tab in `src/index.html` for exercising this
end to end, and `docs/SDD.md`'s `RTSPOverWebSocket` entry for the full parsing rules.

Building that surfaced a real bug in the credentials flow: `RTSPOverWebSocket.play()` used to throw
immediately if `username`/`password` were missing, before ever attempting a connection — but the
correct RTSP behavior is to connect first and only ask for credentials if the server actually
challenges with 401 (you can't know a stream needs auth, or what its realm/nonce even is, until
challenged). That precondition was removed, and `RtspClient.ts`'s 401 handling was redesigned to
match an interactive "ask a human for the password" flow: try the current credentials exactly once
automatically (the protocol's own normal round trip), and if still rejected, report an error and
**wait** — no more automatic retries with the same rejected credentials, and no closing/reopening
the connection. A caller with a fresh password calls the new `RTSPOverWebSocket.retryAuthentication()`
(→ `StreamPlayer.retryAuthentication()` → `RtspClient.retryWithCredentials()`), which re-answers the
same cached 401 challenge over the *same* still-open connection.

Getting there took three rounds of live testing against a real camera, each surfacing a distinct bug
in the original "retry up to 3 times automatically, then give up and reconnect" design (documented in
full in `docs/SDD.md`'s `RtspClient` entry): the retry-before-checking-the-strike-count send, the
`'close'` handler's unconditional (autoconnection-blind) `0x0005` retry trigger on the intentional
teardown, and — the one that actually explained the symptom ("keeps failing forever, eventually
account-locks the camera") — `unahtuorizedCount` never resetting on a fresh connection, so *any*
attempt after a single failure (even one with the *correct* password) died on its first,
protocol-mandatory 401 without ever trying it.

## `docs/player/` per-class reference docs, and VP8/VP9/AV1 video sessions

`docs/player/` (8 files + README, ~8K lines) is a from-scratch, per-class reference for
`src/player` — Structure/Method Analysis/Call Stack/RFC references/Relations & Data Flow for every
class, written by agents reading the real source against `src/player/README.md`/
`docs/ARCHITECTURE.md`. It's a separate, deeper document from `src/player/README.md` (which stays
the quick static class-relationship map) — see `docs/player/README.md` for how the two relate.
`CLAUDE.md` now has a standing rule to read the relevant `docs/player/*.md` section before
touching a documented class, and to update it in the same change afterward — do this for any
future `src/player` work, not just the codec addition below.

Added `VP8Session`/`VP9Session`/`AV1Session` (`mediaSession/videoSession/`) following the existing
`H264Session`/`H265Session` pattern (RFC 7741 for VP8, draft-ietf-payload-vp9 for VP9, the AOM AV1
RTP payload spec for AV1), wired through `RtpClient.sendSdpInfo`'s codec switch and
`RtspClient.ts`'s SDP `codecMime` acceptance list (previously just `JPEG`/`H264`/`H265` — this
gated DESCRIBE parsing itself, not only session creation). `docs/SRS.md`/`docs/DESIGN.md` already
anticipated these three as demo-server passthrough codecs (`REQ-SRV-053`) before any player-side
support existed.

**Scope boundary at the time this was written**: only the RTP depacketization layer was
implemented end-to-end; decode/render was unimplemented follow-up work. **That follow-up has since
landed** — see the "VP8/VP9/AV1 decode + render (WebCodecs)" entry below — VP8/VP9 now actually
play, confirmed live in a real browser.

## VP8/VP9/AV1 decode + render (WebCodecs) — VP8/VP9 confirmed live, AV1 unit-tested only

Closed the gap from the entry above: `MediaRouter`/`CanvasRenderer`/a new
`worker/videoDecoder/WebCodecsVideoDecoder.ts` now actually decode and render VP8/VP9/AV1, using
the browser's native WebCodecs `VideoDecoder` (chosen over extending `AssemblyDecoder`'s vendored
ffmpeg.wasm build, whose H264/H265 codec IDs are baked into the compiled WASM blob, not
extensible from TS). Full design/implementation detail lives in
`docs/player/03-mediaSession-core-video.md`'s VP8/VP9/AV1 section and
`docs/player/07-talk-backup-worker.md`'s `WebCodecsVideoDecoder` section — this entry is the
condensed "what happened and why it matters" version.

**New code**: `util/BitReader.ts` (shared MSB-first bit reader) + `util/VP8HeaderParser.ts`/
`VP9HeaderParser.ts`/`AV1HeaderParser.ts` (VP8/VP9/AV1's equivalent of `H264SPSParser`/
`H265SPSParser` — extract width/height/profile from each codec's own self-describing keyframe
header, since none of the three has a separate parameter-set concept) — plumbed into
`MediaRouter.getFrameSizeInfo`'s new `'VP8'|'VP9'|'AV1'` branch. This turned out to be **required**,
not optional: `CanvasRenderer`'s `YUVWebGLCanvas` allocates its GL textures at a fixed size once, at
first `setCanvas()` — a `0`-sized `videoInfo.width`/`height` (true before this fix) produces a
*permanently blank canvas*, not a visible error, so an earlier plan to skip this step (reasoning
that MJPEG-style reactive canvas-resize would cover it) was wrong and caught only by a design-review
pass before any code was written.

**Three real bugs found only by testing against a real live VP9 stream** (synthetic unit tests and
static analysis missed all three) — worth knowing about since each looks like expected/plausible
behavior rather than an obvious bug at first glance:

1. **`VP9Session.ts` threw on the VP9 scalability-structure (SS) descriptor bit** instead of
   parsing/skipping it, treating it as an unsupported feature (mirroring how `H264Session` throws on
   STAP-B/MTAP). Real encoders (confirmed: ffmpeg's `libvpx-vp9` RTP payloader) commonly set this
   bit on every keyframe even for an ordinary single, non-scalable layer, so the throw broke
   completely ordinary VP9 streams, not just genuinely multi-layer ones. Fixed by actually parsing
   `N_S`/`Y`/`G` and skipping the right number of bytes (the values aren't needed downstream, just
   correct skipping).
2. **`decoderWorker.ts`'s `onDecoderReady()` had a legacy guard** —
   `if (!(frameBuffer.length > 0 || playMode === 'Playback')) return;` — that left `isDecoderReady`
   permanently `false` (every frame buffered forever, zero errors) if the decoder became ready before
   any frame had queued. `AssemblyDecoder`'s WASM load (network fetch) is slow enough that this never
   triggered in practice; `WebCodecsVideoDecoder.configure()` resolves near-instantly and hit the
   empty-buffer trap on essentially every Live-mode session. Removed the guard entirely (its own
   asymmetry — Playback mode already bypassed it unconditionally — was the tell this was a latent bug
   the WASM path's timing happened to never trigger, not a deliberate invariant).
3. **`YUVWebGLCanvas.ts` never set WebGL's `UNPACK_ALIGNMENT`** (default: 4), silently assuming every
   pixel-data row is padded to a 4-byte boundary — true for H264/H265's macroblock-aligned widths,
   never violated before; false for a real 854px-wide VP9 stream (`854 % 4 == 2`). Every
   `texImage2D` call failed ("ArrayBufferView not big enough for request"), leaving the texture at
   its uninitialized state — visually a solid flat color (confirmed live: solid green), not the
   actual decoded frame, easy to mistake for a color-plane-alignment bug rather than a padding one.
   Fixed with one `gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)` call.

Also found and fixed, separately: `WebCodecsVideoDecoder`'s `VideoFrame.copyTo()` must be called
**without** an explicit `format` option — Chrome rejects any explicit non-RGB format outright
("copyTo() doesn't support explicit copy to non-RGB formats"), even when the frame is already in
that exact format (I420, confirmed the common case for 8-bit VP8/VP9-profile-0/AV1-profile-0). And
the destination buffer must be sized from `frame.displayWidth`/`displayHeight`, not
`frame.codedWidth`/`codedHeight` — the latter can be padded to the decoder's internal alignment
(confirmed live: 928×480 coded vs. 854×480 actually-encoded for the same real stream).

**Also fixed server-side** (`src/server/services/transcodeSession.ts`): added
`-force_key_frames expr:gte(t,n_forced*2)` to VP8/VP9/AV1's ffmpeg args, matching what H264/H265
already had. Without it, `libvpx`/`libaom`'s default GOP sizing produced *zero* keyframes in 15-20s
of test playback — found while debugging why the header parsers above never returned a non-null
result; a viewer connecting mid-stream could otherwise go a long time without a keyframe to size the
canvas from or a `VideoDecoder` could establish state from at all (stricter requirement here than
for H264/H265, which at least have out-of-band SDP parameter sets as a fallback).

**Verification**: VP8/VP9 confirmed end-to-end via Playwright + a real headless Chromium against
this repo's own demo server — actual decoded video frames (not a placeholder/solid color),
screenshot-verified. AV1 could not be tested the same way: this environment's `ffmpeg` cannot
publish AV1 over RTSP at all (separate, unrelated bug — see the entry below and `README.md`), so
`AV1HeaderParser.ts` is covered by hand-written unit tests against synthetic OBU fixtures
(`util/AV1HeaderParser.test.ts`) but the decode/render path itself is unverified against a real
encoder or in a real browser.

**How to apply**: if AV1 output ever becomes testable (ffmpeg gets AV1 RTP support, or a real AV1
RTSP source becomes available), re-verify `AV1HeaderParser`/`WebCodecsVideoDecoder` end-to-end the
same way VP8/VP9 were and update the "AV1 unverified" caveats in `docs/player/03-mediaSession-
core-video.md` and `docs/player/README.md` accordingly — don't just assume it works because VP8/VP9
did; AV1's OBU-walking parser is meaningfully more complex than VP8/VP9's and hasn't seen a real
bitstream yet.

## VP9/AV1 output transcoding (both now fixed — AV1 needed a real ffmpeg upgrade, not just a flag)

Live sessions with `videoCodec: 'VP9'` or `'AV1'` both failed with `ffmpeg` errors visible only in
the server console, not in the session's `error` field (it just said "ffmpeg exited with code 1").
Root-caused both, live, against this environment's ffmpeg and MediaMTX (1.19.3):

- **VP9 — fixed.** ffmpeg's RTP muxer marks its VP9 payloader experimental and refuses to write
  the output header without `-strict experimental` (`Packetizing VP9 is experimental ... Please
  set -strict experimental`). Added that flag to VP9's case in `transcodeSession.ts`'s
  `videoEncoderArgs`; confirmed live end-to-end through the real REST API (session reaches
  `status: "live"`).
- **AV1 — fixed as of ffmpeg 9.0** (`ppa:ubuntuhandbook1/ffmpeg9`); **not fixable on 4.4.2/7.1.1,
  no flag works around that.** First pass root-caused this on ffmpeg 4.4.2 (Ubuntu 22.04 apt) and
  *guessed* the cause was a missing `rtpenc_av1` payloader supposedly added in ffmpeg 6.0 — wrong,
  never actually verified at the time. Installing `ppa:ubuntuhandbook1/ffmpeg7` (7.1.1) to test that
  guess **failed identically** — same `Server returned 400 Bad Request` / MediaMTX `invalid SDP:
  media 1 is invalid: clock rate not found`. Re-investigated: dumped ffmpeg's actual SDP via
  `-loglevel debug` (bare `m=video 0 RTP/AVP 96`, **no `a=rtpmap` line**), confirmed via
  `strings libavformat.so.* | grep rtpmap` that 4.4.2/7.1.1 had rtpmap entries for H264, H265, VP8,
  VP9, JPEG, opus, etc. but **none for AV1** — concluded (at the time) this was unimplemented in
  ffmpeg entirely, version-independent.
  **That conclusion was itself wrong, corrected after the user upgraded to ffmpeg 9.0**: re-running
  the same `strings ... | grep rtpmap` check on 9.0 shows `a=rtpmap:%d AV1/90000` now present —
  ffmpeg added AV1 RTP-muxer support somewhere between 7.1.1 and 9.0 (ffmpeg 8 untested, exact
  version unconfirmed). With the rtpmap entry present, the *same* `-strict experimental` fix VP9
  already needed applies to AV1 too (it hadn't been tried on a version that *had* the entry — the
  4.4.2/7.1.1 "tried, doesn't help" note above was testing it against ffmpeg builds where the whole
  feature was simply absent, not against a build where only the experimental flag was missing).
  Added `-strict experimental` to AV1's case in `transcodeSession.ts`'s `videoEncoderArgs` (it
  already had `-force_key_frames` but not this); confirmed live end-to-end through the real REST
  API on ffmpeg 9.0 — session reaches `status: "live"`, publishes real AV1 frames to MediaMTX.
  Updated `README.md`'s "External tools" section and `CLAUDE.md`'s environment gotchas accordingly.
  **Lesson for next time (reaffirmed, now in both directions)**: verify a "needs version N+" *or* "no
  version will ever fix this" claim about a third-party tool by actually testing against that
  version before writing it into docs as settled fact — this is the second correction to the same
  AV1 claim (6.0-would-fix-it → nothing-will-fix-it → 9.0-actually-does), each time only caught by
  re-testing after a real upgrade rather than trusting the previous investigation's conclusion.
  **Open follow-up**: this unblocks the player-side "AV1 unverified" caveat in the entry below (AV1
  output can now actually reach a browser to test decode/render against) — that re-verification
  hasn't been done yet, don't assume it passes just because VP8/VP9 did.

Also improved failure diagnostics generally while investigating this: `transcodeSession.ts` now
captures the *first* ffmpeg stderr line that looks like a real error (not the *last* non-empty
line — a real failure's actual cause is followed by unrelated per-stream shutdown noise like
`[aac ...] N frames left in the queue on closing`, and capturing "last line" was surfacing that
noise instead of the cause) and folds it into the session's `error` message on a non-zero exit, so
future failures (of any codec) are diagnosable from the API/UI without grepping server logs.

## Canvas overflowed the `<rtsp-over-websocket>` box at the stream's native resolution (fixed)

Reported symptom: a host page sets `width="800" height="480"` on `<rtsp-over-websocket>`, but once
a 1920x1080 stream starts playing, the visible canvas renders far larger than its box (confirmed
live via a real DOM dump from the demo page — the canvas ended up showing only the top-left corner
of the frame, cropped by the browser viewport). Root cause, in two parts:

1. The canvas's `width`/`height` **attributes** are its intrinsic pixel-buffer size
   (`CanvasRenderer`/`WebGLCanvas` overwrite them to the real decoded resolution once frames
   arrive) — unrelated to on-screen display size, which needs a CSS size instead.
   `updateRendering()` (`RTSPOverWebSocket.ts`) didn't apply any such CSS when it first appends
   `this.video`; fixed by setting `width/height: 100%; display: block; margin-left/right: auto`
   there, matching what `onRTSPOverWebSocketVideoMode()` already did on a later tag swap.
2. **This alone wasn't enough — confirmed by testing against a real live stream**:
   `onRTSPOverWebSocketResize()` (`:3646-3663`) re-applies its own style on every real resolution
   change reported by `MediaRouter`, which fires on the stream's very first keyframe — i.e. it runs
   *after*, and overwrites, whatever `updateRendering()` set. Its styleText used to omit
   `width: 100%` specifically for canvas tagmode. With only `height: 100%` set, a replaced element
   like `<canvas>` auto-computes its displayed width from its *intrinsic* aspect ratio (from the
   width/height attributes in point 1) — for a 16:9 stream inside a 5:3 (800x480) host, that
   auto-computed width is wider than the host box, so the canvas overflows horizontally even with
   `updateRendering()`'s fix in place. This was the actual reason the first fix alone didn't resolve
   the user's report. Fixed by applying `width: 100%` unconditionally here too.

See `docs/player/01-elements-interface-exceptions.md`'s `updateRendering()`/
`onRTSPOverWebSocketVideoMode`/`onRTSPOverWebSocketResize` notes for full detail. **Lesson**: three
different call sites in this file independently build the same "fit canvas/video to parent"
styleText (`updateRendering()`, `onRTSPOverWebSocketVideoMode()`, `onRTSPOverWebSocketResize()`) —
if this needs changing again, check all three, not just whichever one looks like the entry point.

## MediaMTX lifecycle: auto-start/stop (added)

`src/server/index.ts` originally had a header comment claiming it deliberately never spawns MediaMTX because a
shared instance was "owned by the parent LTS server process" of an unrelated ("loitering_tracking") project — a
pre-rebrand leftover from the predecessor codebase (see "Full rebrand" above) that both violated the no-old-brand
rule and didn't match this repo's actual, standalone MediaMTX setup (a manually-installed `/opt/mediamtx` binary
per `README.md`'s "External tools" section — no parent project involved). Root-caused after a report that
Transcoding Settings failed with `ffmpeg exited with code 145 ... Connection refused` on `127.0.0.1:8554`: MediaMTX
simply wasn't running, and nothing started it automatically.

Fixed by adding `scripts/ensure-mediamtx.js` (same pattern as the existing `ensure-yt-dlp.js`), wired into every
`start:server*` npm script ahead of `ensure-yt-dlp.js`: if nothing already answers on
`MEDIAMTX_HOST:MEDIAMTX_RTSP_PORT` (127.0.0.1:8554), it starts `mediamtx` (binary from `MEDIAMTX_BIN` env, PATH, or
`/opt/mediamtx/mediamtx`; config from `MEDIAMTX_CONFIG` env or `/opt/mediamtx/mediamtx.yml`) and records its pid in
`$TMPDIR/rtsp-over-websocket-mediamtx.pid`. `scripts/stop-server.js` reads that same pid file and stops *only* that
process (after confirming via `ps -p <pid> -o comm=` that the pid is still actually `mediamtx`, guarding against a
stale/reused pid) — an instance that was already reachable before `ensure-mediamtx.js` ran (started manually, or
genuinely shared with something else) is never started or stopped by these scripts; it's left alone entirely, no
pid file is written for it. `src/server/index.ts`'s own `checkMediaMtxReachable()` startup check is unrelated and
unchanged — it only logs whether MediaMTX is up, it never spawned or managed it, in either the old or new behavior.

## `.env` support for `start:server*`/`stop:server` (added)

Added after a report that `npm run start:server` always prompts `Select which protocol(s) to start...` even
though `RTSP_WS_PROTOCOL` was already a supported way to skip it (`index.ts`'s `modeFromFlagsOrEnv()`) — the env
var just had no way to be set persistently without exporting it in every shell. Fixed with a minimal,
dependency-free `.env` loader (`.env.example` at repo root documents the keys; `.env` itself is gitignored,
machine-specific).

Non-obvious part: there are **two separate copies** of the loader, not one shared module —
`scripts/loadEnv.js` (plain CJS) and `src/server/loadEnv.ts` (compiled into `dist/server`) — because
`start:server*`'s `&&`-chained npm-script steps (`stop-server.js && ensure-mediamtx.js && ensure-yt-dlp.js &&
build:server && index.js`) each run as their **own OS process**; a `process.env` mutation made by one step is
invisible to the next, only real exported env vars survive across `&&`. Every step that reads a configurable env
var (`stop-server.js`, `ensure-mediamtx.js`, and `index.ts` via its `loadEnv` import, which must run before
`./config` since `config.ts` reads `process.env` at module-load time) therefore loads `.env` for itself.
`ensure-yt-dlp.js` was left alone — it has no configurable env vars to read.

## Environment gotchas hit during development

- **Broken `node_modules/.bin/*` shims**: in this environment, several bin shims (`tsc`, `vite`, `vitest` all hit
  this) were plain file copies instead of symlinks, which breaks their relative `require`/`import` of sibling files.
  Fixed by recreating them as real symlinks per the package's own `"bin"` field. If a fresh `npm install` ever
  regenerates proper symlinks, this class of error won't recur.
- **System default `node` is too old** (v12 in this environment) for this project's `tsc`(5.7)/`vite`(6) — they use
  syntax (`??`) that v12 can't parse. A modern Node (20+) needs to be ahead of it on `PATH`.
- **`yt-dlp` from `apt` goes stale fast** — YouTube changes its internal API often enough that a build more than a
  few months old can fail outright (`Precondition check failed`, `Unable to extract uploader id`). The official
  standalone binary (updated via `yt-dlp -U`) is more reliable long-term than relying on the distro package.
- **MediaMTX must be running** for sessions to ever reach `live` — `src/server` checks reachability at startup and
  warns (doesn't crash) if it's absent, but ffmpeg publish will fail with `Connection refused` until it's up. As of
  the "MediaMTX lifecycle" change above, `npm run start:server*` now starts one automatically if needed, so this
  should only bite when running `node dist/server/index.js` directly, bypassing the npm script.
- **The `legacy-player` submodule isn't checked out** in this environment — the large majority of `src/player`'s
  test suite (parity tests) fails with `ENOENT` as a result. This is expected/pre-existing, not a regression from
  any change described above.

## SUNAPI protocol clobbered by non-http(s) host page (fixed)

`SunapiManager.init()`, `SunapiClient`'s constructor, and `SunapiRestClient.init()` all unconditionally borrowed
`window.location.protocol` (and, for the latter two, `hostname`/`port` too) to resolve the device's SUNAPI
protocol whenever it differed from the page's own. That's a reasonable default for a normal http(s) tab, but none
of the three considered what happens when the *hosting page itself* isn't http(s) — concretely, a consumer using
this package's `dist/player/rtsp-over-websocket.esm.js` build embedded in a **Chrome extension page**
(`window.location.protocol` is `"chrome-extension:"` there, not `"http:"`/`"https:"`). `SunapiManager.init()` was
the one actually hit in practice: `RTSPOverWebSocket.updateSunapiManager()` had *already* resolved the correct
`device.protocol` from the element's `secure`/`https` attribute before calling `init()`, and `init()`'s
unconditional sync clobbered that correct value with the literal string `"chrome-extension"` — producing SUNAPI
`XMLHttpRequest`s against an unresolvable `chrome-extension://<host>/...` URL (Chrome's `net::ERR_FAILED` /
`chrome-extension://invalid/` fallback), reported as an opaque `SUNAPI Error` with no indication of the real cause.

Found by tracing a real consumer's bug report back through the published npm bundle's error `place:` string
(`"SunapiManager.ts:init"`) to this exact line. Fixed by gating all three borrowing sites on
`window.location.protocol` actually being `http:`/`https:`; behavior for a normal http(s) host is unchanged, and
non-http(s) hosts now fall back to the caller-provided device info (or, for `SunapiRestClient` specifically, whose
device-info type carries no `protocol` field to fall back to, that class's own `'http'` default) instead of the
page's own location. `SunapiRestClient` is confirmed unreachable from the live app today (see
`docs/player/02-network.md`'s `SunapiManager`/`SunapiRestClient` sections), so its fix is a public-API-surface
correctness fix rather than something that changes current runtime behavior. See those same doc sections for the
full per-class writeup.

## `SunapiManager`'s `joinAfterGet` bug (fixed — was intentionally-preserved, now a real problem)

`getSessionKey()`/`getStorageInfo()`/`getRecordingSetup()`/`getSearchRecordingPeriod()`/`getCalendarSearch()`/
`getOverlappedIdList()`/`getTimeline()`/`getAITimeline()` all called `sunapiClient.join()` right after
`sunapiClient.get(...)` — but `SunapiClient` never had a `join()` method (only `get`/`post`/`setTimeout`/
`getAuthInfo`), so that call always threw synchronously and rejected the promise via `request()`'s `try/catch`,
**regardless of whether the underlying GET actually succeeded**. This was a real bug in the legacy library too,
and was initially ported faithfully rather than silently fixed (per this codebase's general policy of preserving
legacy quirks/bugs that might be load-bearing for parity tests) — see the git history of `SunapiManager.ts`'s
class-level doc comment for how it used to read.

Actually fixed once a real consumer hit it against a real device: `getOverlappedIdList()` sent a well-formed
request, the camera responded with valid `OverlappedIDList`/`ChannelBasedOverlappedIDList` JSON, and the caller
still saw a hard failure (`0x0700`, "o.join is not a function") — because the promise had already rejected via the
`join()` throw before the GET's own `resolve`/`reject` callbacks ever got a chance to fire. Unlike the
`getAudioVolume()` investigation above (where the "bug" turned out to be correct, load-bearing behavior and the
real fix belonged in the *caller*), this one really was a bug in this library with no legitimate purpose — `join()`
was presumably meant to work against whichever backing client was in use (`SunapiRestClient` has a real, safe-to-
call `join()` — see its section in `docs/player/02-network.md`), but `SunapiManager` only ever constructs a
`SunapiClient`, which never had one. Fixed by removing the `join()` call and the `joinAfterGet` option entirely
from `SunapiManager.ts`; see `docs/player/02-network.md`'s `SunapiManager` section for the full per-method writeup.

## Vendor Emscripten/UMD bundles (ffmpeg.js, ffmpegAAC.transcoder.js, minizip-asm.js) base64-inlined into Worker chunks — broke under a real consumer's CSP (fixed)

`AssemblyDecoder.ts`/`AssemblyTranscoder.ts`/`zipWorker.ts` load their vendored Emscripten/UMD bundles via
`importScripts(new URL('../../vendor/xxx', import.meta.url).href)` inside their respective Worker chunks. Vite's
default behavior for an asset reference it can statically resolve *from inside a worker chunk* is to inline it as
a base64 `data:` URL directly in that chunk — confirmed empirically (Vite 6.4) that `build.assetsInlineLimit`
(even set to `0`) has **no effect** on this; it's a worker-specific code path, not the general asset pipeline.
Harmless in an unrestricted page, but a real consumer embedding `<rtsp-over-websocket>` in a Chrome extension hit
it for real: the extension's `script-src 'self' 'wasm-unsafe-eval'` CSP (MV3 extension_pages CSP can't be loosened
to allow arbitrary `data:` scripts) rejected the H264 decoder worker's
`importScripts('data:text/javascript;base64,...')` call outright — canvas-tag playback broke completely, reported
as a CSP violation console error, not an obviously-vendor-related one.

Fixed by moving the actual runtime-loaded vendor files (ffmpeg.js/.wasm, ffmpegAAC.transcoder.js/.wasm,
minizip-asm.js) into `vendor/runtime/` and pointing `vite.config.ts`'s `publicDir` at that folder, so they're
copied *verbatim* to `dist/player/` root instead of going through Vite's asset pipeline at all — then changing
each `new URL(...)` call from `'../../vendor/xxx'` (a path Vite's static analysis *could* resolve, which is
exactly the problem) to `'../xxx'` (deliberately unresolvable at build time — there's no `worker/xxx` or
`worker/videoDecoder/xxx` — so Vite logs a "doesn't exist at build time, remains unchanged" note and leaves the
call as plain runtime code, correctly resolving once actually deployed against the `publicDir` copy one directory
up from the worker chunk's own `assets/`). A same-origin `chrome-extension://<id>/ffmpeg.js`-style URL satisfies
`'self'` with zero CSP changes needed on the consumer's side. `vendor/`'s `.d.ts` files and `mp4Generator.js`
(normally `import`ed and directly bundled, not one of these classic-script loads) deliberately stay out of
`vendor/runtime/`, so `dist/player/` doesn't ship type declarations or test files alongside the real build output
either. See `vite.config.ts`'s `publicDir`/`worker` comments for the full mechanism writeup.

Two other approaches were tried and empirically failed before this one: `build.assetsInlineLimit: 0` (no effect,
confirmed above) and switching the imports to explicit `?url` suffixes (`import x from '../../vendor/xxx?url'`)
instead of `new URL(...)` — also still inlined (and doubled the chunk size, since it inlined *both* the `?url`
import's copy and the original `new URL(...)` call's copy). Worth knowing if this class of Vite worker-asset
behavior needs revisiting again in a future Vite version.

## `<canvas>`/`<video>` stretched instead of keeping aspect ratio (fixed)

`this.video`'s fit-to-host inline style (`width: 100%; height: 100%; display: block; margin: auto`) is written at
three independent points — `updateRendering()` (initial attach), `onRTSPOverWebSocketVideoMode()` (live
canvas↔video Renderer Type switch), `onRTSPOverWebSocketResize()` (every real resolution change from
`MediaRouter`, first firing on the stream's very first keyframe — in practice the *last* writer before real
playback, overwriting whatever the other two set) — and none of them included `object-fit`. `width/height: 100%`
alone *stretches* the element to exactly fill the host's box, distorting the picture whenever the host box's own
aspect ratio (from its CSS/attributes) doesn't match the decoded video's — reported by a real consumer using a
640x320 host showing a 640x480 stream, confirmed in both tag modes (screenshots showed the picture stretched
top-heavy in canvas mode, and — even after removing the consumer's own CSS class and clearing the element's
inline style entirely to rule those out — still not vertically centered in either mode, since without an explicit
CSS size at all a replaced element just renders at its intrinsic buffer size, top-left in its container, with no
scaling or centering of its own).

Fixed by adding `object-fit: contain` to all three style-writing points, unconditionally for both tag modes.
`object-fit` is supported on `<canvas>` the same as `<video>` in every Chromium/Firefox/Safari version this
player otherwise targets (both are CSS "replaced elements") — the element's own box still fills 100% of the
wrapper (so it doesn't overflow the host), but the actual picture inside that box now scales down to the largest
size that fits while preserving its real aspect ratio, and centers itself there by default (`object-position`'s
default is `50% 50%`) — letterboxing/pillarboxing as needed instead of stretching, regardless of tag mode or host
aspect ratio, and regardless of which of the three call sites last touched the style.

While fixing `onRTSPOverWebSocketVideoMode()` also cleaned up an adjacent, previously-preserved legacy bug (it
used to conditionally omit `width: 100%` via a comparison that actually compared a *function reference* to a
string and was therefore always `true` — i.e. always applied `width: 100%` regardless of the condition's real
intent — replaced with the unconditional style that bug always produced anyway, no behavior change beyond adding
`object-fit`). See `docs/player/01-elements-interface-exceptions.md`'s `updateRendering()`/
`onRTSPOverWebSocketVideoMode()`/`onRTSPOverWebSocketResize()` bullets for the full per-method writeup.

## H265Session missing Aggregation Packet (AP) support — "SPS payload is not available" (fixed)

`H265Session.ts` handled VPS(32)/SPS(33)/PPS(34)/AUD(35)/FU(49, Fragmentation Unit)/default, but not
RFC 7798 §4.4.2's Aggregation Packet type (48) — a real, previously-*documented* gap (this doc set's
own `03-mediaSession-core-video.md` already noted "unlike `H264Session`, there is no STAP-A-equivalent
aggregation handling in this class"). An AP bundles multiple NAL units (typically VPS+SPS+PPS+IDR
slice) into one RTP payload; falling into the `default` case buffered the whole thing as one opaque
blob without ever extracting the individual VPS/SPS/PPS NAL units bundled inside it — so
`vpsPayload`/`spsPayload`/`ppsPayload` were never populated, surfacing downstream as
`MediaRouter.spsParse()`'s "SPS payload is not available for channel … The encoder may be sending
SPS/PPS through an aggregation packet type that is not supported" — the exact failure mode that error
message already anticipated by name.

A real consumer hit this using this repo's own YouTube-to-RTSP transcoding demo server
(`src/server`) with the codec set to H.265: playback reached `State: PLAYING` and then immediately
threw that error. Real Hanwha devices apparently send VPS/SPS/PPS as separate single-NAL-unit
packets (confirmed working, unaffected) — at least ffmpeg's HEVC RTP payloader uses APs instead, so
this was purely a gap in the port for a *reachable* code path, not a camera-specific issue.

Fixed by porting `H264Session`'s already-working STAP-A handling (RFC 6184 §5.7.1) to HEVC's AP
format: after the AP's own 2-byte PayloadHdr, unpack a sequence of `{2-byte big-endian NALU size,
that many bytes of NALU data}` (no DONL field — this player never negotiates
`sprop-max-don-diff`), reading each individual NAL unit's own type from its own first two bytes.
Factored the "buffer this NAL, and for VPS/SPS/PPS also stash its payload" dispatch into a new
private `handleSingleNalUnit()`, shared between a standalone single-NAL-unit packet and each unit
an AP unpacks into, rather than duplicating it. Verified the byte-offset math against a synthetic
AP (VPS+SPS+PPS) in a throwaway script before considering it done, since no test harness exists for
this class in this environment (see "Environment gotchas" above re: the missing `legacy-player`
submodule). See `docs/player/03-mediaSession-core-video.md`'s `H265Session` section for the full
per-method writeup.

## H265Session rejected NAL type 0 (TRAIL_N) — a valid H.264-guard copy-pasted without adjusting for H.265 (fixed)

Immediately after fixing the AP gap above, the same consumer hit a second, distinct `H265Session`
bug on the very next thing the fixed AP-carried stream sent: `depacketize()` unconditionally threw
`0x0101` ("This NAL type does not support on this application. nal_type = 0") whenever
`nalType === 0`. `H264Session` has the identical-looking guard, and there it's correct — H.264 NAL
type 0 really is unused/reserved (RFC 6184 Table 7-1). But H.265 has an entirely different, wider
NAL type space (6 bits vs. H.264's 5), and type 0 there is `TRAIL_N` (RFC 7798 Table 1 / H.265
Table 7-1): an ordinary, common non-reference trailing-picture slice — not reserved, not invalid.
The guard was evidently copied from `H264Session` when `H265Session` was ported without adjusting
for that difference, silently rejecting every non-reference slice an H.265 encoder happened to mark
as `TRAIL_N`.

Fixed by removing the guard entirely — type-0 slices now fall through to the `default` case like
every other slice type already does (`TRAIL_R`=1, `IDR_W_RADL`=19, `CRA_NUT`=21, etc. never had
their own `switch` case either, so `default` is already the correct, exercised path for them).
Confirmed via the same YouTube-to-RTSP transcoding demo server as the AP fix (ffmpeg's H.265 output
uses `TRAIL_N`); real Hanwha devices apparently don't hit this either way — both H265Session bugs
were latent for real camera streams and only surfaced once ffmpeg-transcoded H.265 was actually
exercised.

## Canvas tag vs video tag decode paths — easy to chase into the wrong file (documented, not a bug)

Not a bug — a real wrong-turn taken while investigating one, worth recording so it doesn't happen
again. A report of low H.265 decode FPS (RTP arriving at the full 24fps, only ~7fps actually
decoded/displayed, confirmed via the demo page's statistics panel) was first investigated in
`decoderWorker.ts`/`AssemblyDecoder` (the WASM H.264/H.265 software decoder) — the wrong file: the
consumer was using Renderer Type `video`, not `canvas`, and `VideoTagPlayer` (the `video`-tag path)
**never touches `decoderWorker` or any vendored/WebCodecs decoder for H.264/H.265 at all** — it
remuxes RTP into fragmented MP4 and hands it to a real `<video>` element via MSE, so decode happens
entirely inside the browser's own internal pipeline, same as playing a local MP4 file.

The full split (now documented as a table at the top of `docs/player/05-video-player-rendering.md`,
read that first for anything decode-performance-or-codec-support related):
- `canvas` + H264/H265 → `decoderWorker` → `AssemblyDecoder` (vendored ffmpeg.wasm, **software**).
- `canvas` + VP8/VP9/AV1 → `decoderWorker` → `WebCodecsVideoDecoder` (browser-native, hardware-capable).
- `video` + H264/H265 → **no JS decoder** — real MSE, browser-native decode.
- `video` + VP8/VP9/AV1 → real MSE if `MediaSource.isTypeSupported()` accepts that codec's fMP4 box
  type, else `WebCodecsVideoDecoder` in `'bridge'` mode (decoded `VideoFrame`s piped into a
  `MediaStreamTrackGenerator` feeding the `<video>` element).

**The original FPS report is still open** — not root-caused or fixed yet. Since `video`-tag mode
for H.264/H.265 has no vendored decoder to blame, the next places to actually look are (a)
`VideoTagPlayer`'s fMP4-muxing/`SourceBuffer.appendBuffer()` cadence for an unrelated inefficiency,
or (b) the browser/hardware's own real decode ceiling for 1080p H.265 on whatever machine was
tested (`videoElement.webkitDroppedFrameCount`, which the reported "Drops" statistic is sourced
from, is a genuine browser-reported counter, not something this codebase computes/throttles
itself for the `video`-tag path the way `decoderWorker.ts`'s drop-frame heuristic does for
`canvas`) — not yet distinguished between the two.

## H.265 `video`-tag FPS drop root-caused: not decode throughput, but missing B-frame reordering (fixed at the source)

Follow-up to the entry above, which left the FPS report open. Root cause found via
`chrome://media-internals` (the user attached its live JSON dump): the H.265 YouTube-transcoding
demo session was using a **hardware** decoder (`VDAVideoDecoder`, `kIsPlatformVideoDecoder: true`)
the entire time — ruling out a decode-throughput ceiling — but logged, continuously for the whole
session, `Decoded frame with timestamp X s is out of order` immediately followed by
`Dropping frame with timestamp Y s, which is earlier than the last rendered frame`. The same
demo's H.264 session and the real camera's H.264 sessions in the same dump show neither message.

Real cause: `mp4Generator.d.ts`'s `Mp4Sample` has no composition-time-offset/PTS-vs-DTS field —
only a plain `duration` — so the fMP4 `VideoTagPlayer` builds can only represent decode order ===
display order for one linear sequence. `PlaybackBufferManager` (the H.265 reordering buffer
documented under `CanvasTagPlayer`) exists *only* for the `canvas`-tag path — `video`-tag mode has
no reordering of any kind. x265 (this repo's own transcoding demo server) uses B-frames by default
even at `-preset veryfast`; RTP packets for a B-frame stream arrive in decode order, each correctly
timestamped with its true presentation time, so the arrival-order timestamp sequence is inherently
non-monotonic — exactly what the muxer can't represent and what the browser's own frame-ordering
logic was rejecting almost every frame for. Real Hanwha camera encoders don't use B-frames for
low-latency streaming, which is why `video`-tag playback against a real camera was never affected
— matching this file's "Canvas tag vs video tag decode paths" entry's note that this was
demo/ffmpeg-specific.

**Superseded** — initially worked around at the source (`transcodeSession.ts` forcing
`bframes=0`), then fixed properly per explicit request: real B-frame content should just work in
`video`-tag mode, not only be avoidable. See this file's "VideoTagPlayer composition-time-offset
(CTS) support" entry below for the actual fix (real ISOBMFF composition-time-offsets) and the
source-side option this left behind.

## VideoTagPlayer composition-time-offset (CTS) support — real B-frame reordering, not just a workaround

Follow-up/supersedes the entry above. Once the `bframes=0` server-side workaround fixed the
reported symptom, the natural follow-up question was asked directly: shouldn't the *player* handle
B-frames too, not just avoid them for the one encoder this repo controls? Answered by tracing what
actually reorders B-frames for the `canvas`-tag path first: **not** `PlaybackBufferManager`/
`VideoBufferList` (read in full — it's a plain FIFO doubly-linked list, no timestamp sort, no
B-frame-specific logic anywhere) but the WASM decoder itself (`AssemblyDecoder`/ffmpeg.wasm),
which — like any standards-compliant H.264/H.265 decoder — reorders B-frames into display order
internally as ordinary decode semantics, for free, before any frame reaches this repo's own code.
`VideoTagPlayer` never decodes anything (it hands *encoded* NAL units to the browser via MSE), so
it never got that benefit — the reordering problem was entirely unaddressed there, and the
`bframes=0` fix just avoided ever needing to address it, rather than solving it.

Real fix requires ISOBMFF's actual mechanism for this: a per-sample **composition-time-offset**
(CTS) in the `trun` box (ISO/IEC 14496-12 §8.8.8), letting samples be written in *decode* order
(required — B-frame decode dependencies are baked into the encoded bitstream, you cannot just
reorder raw NAL units and expect them to decode) while each one separately declares its true
*display* time. `mp4Generator.d.ts`'s `Mp4Sample` had no such field, and `mp4Generator.js`'s
`videoTrun()` had only a vestigial, non-functional trace of CTS support (a `trunHeader`/`
compositionTimeOffset` flag-detection branch whose sample-writing loop never actually emitted CTS
bytes — dead code, not a working feature). This is genuinely additive to a vendored file this
project otherwise treats as copied-verbatim (per `mp4Generator.d.ts`'s own top comment) — justified
here since it's filling in real spec support the file gestured at but never finished, not a
rewrite.

Implementation, split across three files:
- `mp4Generator.js`: `videoTrun()` gained a third branch (alongside the existing
  no-`frameDuration`/has-`frameDuration` ones), selected when `samples[0].compositionTimeOffset !==
  undefined` — writes a version-1 (signed) `trun` with flags `0x000B05` (adds the
  composition-time-offset bit to the existing duration/size/first-sample-flags/data-offset set) and
  a `[duration, size, cts]` triple per sample, correctly extending the `data_offset` computation by
  the extra 4 bytes/sample this adds. When no sample carries a CTS (every existing/camera stream),
  output is byte-for-byte identical to before — confirmed via a dedicated regression test.
- `VideoTagPlayer.ts`: new `getVideoCompositionTimeOffset(streamData)` (live-mode only) computes
  `presentationTime - decodeTime` per sample without touching `getVideoFrameDuration()`'s existing
  (deliberately untouched — it also drives the live-edge jitter buffer) duration/delay logic at
  all: `presentationTime` = this sample's own `rtpTimestamp` relative to the stream's first sample
  (new field `presentationBaseRtpTimestamp`, reset in `initBaseNTPTimestamp()`); `decodeTime` =
  `baseVideoTime` plus the summed `frameDuration` of any not-yet-flushed buffered samples — i.e.
  this sample's own position on the decode-time clock that already exists. Both scaled identically
  (`* TEN`), so a non-reordered stream's two clocks track each other almost exactly and CTS
  evaluates to ~0 — no behavior change for camera streams, which this was always correct for.
- `src/server/services/transcodeSession.ts` / `types.ts` / `sessionRoutes.ts`: the earlier
  `bframes=0` hardcode became `CreateSessionRequest.bFrames` (default `true`, matching ffmpeg's own
  default) — a real opt-out for comparison/testing now that B-frames work, applied to both H264 and
  H265 (`bFramesArg` appended to `-x264-params`/`-x265-params` only when `bFrames === false`).
  `src/index.html`'s Transcoding Settings panel exposes it as a checkbox (`#yt-bframes`), enabled
  only for H264/H265, restored on session reflect, and shown in the session-status line.

Verified via `mp4Generator.test.ts`'s new CTS describe block (byte-level: version/flags, per-sample
duration/size/signed-CTS values including a negative one, and that `data_offset` still points
exactly at the unmodified mdat payload — the real regression risk was the offset arithmetic missing
the extra 4 bytes/sample) plus the existing regression test confirming the no-CTS path is
byte-for-byte unchanged. Not yet re-verified against a live browser session (no interactive browser
in this environment) — the original bug's diagnosis came from a `chrome://media-internals` dump the
user attached, and the actual "does Chrome now display B-frame H.265 smoothly" confirmation is
still pending a live test on their end. See `docs/player/05-video-player-rendering.md`'s
`VideoTagPlayer` section (replacing its former "Known gap: no B-frame reordering support" note)
for the full per-method writeup.

## VideoTagPlayer init-segment race: audio arriving before the first video I-frame — root-caused and fixed

Reported live: `video`-tag playback with VP9 (then also AV1) video + AAC audio (this repo's own
YouTube transcoding demo) reached `State: PLAYING`, then died with `onAudioData from mediaRouter:
errorcode [undefined], message [Cannot read properties of undefined (reading 'byteLength')]`,
alongside a `RtspClient.ts` "device refuse the connection ... 50x/40x" message and, after the
first fix attempt below, a further `Uncaught InvalidStateError: Failed to set the 'duration'
property on 'MediaSource'` — all part of one cascade, not independent bugs.

**First fix attempt was incomplete**: initially traced the `.byteLength` crash to
`VideoTagPlayer.createAudioSample()`'s `size: streamData.frameData.byteLength` and guarded it —
this didn't actually stop the crash (same VP9 repro, then confirmed AV1 too), because it wasn't
the real trigger. The real one is earlier in the same call chain: `onAudioData()` calls
`setAudioInfo()` *before* `createAudioSample()` whenever the audio codec is first learned or
changes, and `setAudioInfo()`'s codec-switch branch calls `createInitSegment()` — which
unconditionally did `initSegment([this.videoInfoBox as Mp4VideoTrackInfo, this.audioInfo])`.
`videoInfoBox` only gets set once, from `onVideoData()`'s first-I-frame block. If the first audio
RTP packet reaches the player *before* the first video I-frame does, `setAudioInfo()`'s
`createInitSegment()` call runs with `videoInfoBox` still `null`, force-cast past the type system
— `mp4Generator.js`'s box-concatenation code then hits an `undefined` child box (from the video
track's own never-actually-built config box) and throws exactly the reported `.byteLength` error,
which `MediaRouter.onAudioData`'s try/catch wraps as `RTSPOverWebSocketError 0x030B` and — per the
live report — cascades into tearing down the RTSP/WebSocket connection itself (the "device refuse
the connection" message) and, during that teardown/reconnect churn, a stale/late-firing
`'sourceopen'` event reaching `setSourceBuffer()` after the `MediaSource` had already moved on to
`'closed'`/`'ended'` (the `InvalidStateError` on `.duration`).

Not confirmed why audio-before-video-keyframe happens more readily for VP9/AV1 than H264/H265 in
this demo specifically (plausibly GOP/keyframe-interval or muxer-negotiation timing differences —
not chased further, since the fix doesn't depend on knowing why the race window opens, only that
it can).

Fixed with three changes, in order of how directly each addresses the cascade:
- `createInitSegment()` now returns early (no-op) if `this.videoInfoBox === null` — the actual
  fix. Free to defer: `onVideoData()`'s own `createInitSegment()` call, once the first I-frame
  does arrive, runs with whatever `this.audioInfo` is current by then anyway.
- `createAudioSample()`'s `streamData.frameData` falsy-guard (the first, incomplete attempt) was
  kept as defense-in-depth — a single bad/empty audio sample still shouldn't be able to kill video
  playback, regardless of cause.
- `setSourceBuffer()` now returns early unless `mediaSource.readyState === 'open'`, matching what
  the MSE spec actually requires before setting `.duration` — guards the stale-event tail of the
  cascade even if something else triggers session churn in the future.

See `docs/player/05-video-player-rendering.md`'s `VideoTagPlayer` Method Analysis
(`createInitSegment`/`createAudioSample`/`setSourceBuffer` bullets) for the full per-method
writeup.

**Update — this was not actually the (full) root cause.** The exact same crash persisted after
this fix shipped (1.0.10), reproduced with both VP9 and AV1. Confirmed the fix's build output was
correctly published/installed (grepped the compiled bundle for the guard) before looking further,
ruling out a stale-build red herring.

## VideoTagPlayer.setVideoInfo() — the real root cause: sps/pps set unconditionally for every codec

Static reading of `mp4Generator.js` didn't find this one — a live stack trace did. Since the user
couldn't get DevTools' console UI to reveal/expand the stack trace (tried several ways), added a
one-line temporary `console.error(err.stack)` at `MediaRouter.onAudioData`'s catch site, rebuilt,
had them reproduce, and read the plain-text stack trace it printed. That immediately pinpointed a
completely different function than either previous fix touched:

```
at t (mp4Generator's videoSample(), reading a[b].byteLength)
at Rz (stsd-adjacent box builder)
... (initSegment's box-tree call chain)
at rv.createInitSegment
at rv.setAudioInfo
```

`mp4Generator.js`'s `videoSample()` unconditionally NAL-length-prefixes `track.vps`/`.sps`/`.pps`
*before* its own `codecType === "H264"` branch check — `var a = track.sps || []` correctly no-ops
when `sps` is genuinely absent, but `VideoTagPlayer.setVideoInfo()` was setting
`videoInfoBox.sps = [videoinfo.spsPayload]` / `.pps = [videoinfo.ppsPayload]` **unconditionally for
every codec**, before the per-codec `if`/`else if` chain. For VP9/AV1/VP8/MJPEG (no SPS/PPS
concept at all), `spsPayload`/`ppsPayload` are always `undefined` — so `sps` ends up as `[undefined]`,
a *non-empty, truthy* array (the `|| []` fallback only ever triggers on a genuinely-absent
property, not a present array with an undefined element), and `videoSample()`'s loop crashes on
`a[0].byteLength` — well before ever reaching the `codecType` check that would have ignored it.
This is exactly why the previous entry's `createInitSegment()` null-guard fix (a real bug, kept)
didn't stop the crash: `videoInfoBox` was non-null and otherwise fine by the time this ran — its
`sps`/`.pps` fields were the malformed part, not its existence.

Fixed by moving the `sps`/`.pps` assignment into the `H264` and `H265` branches specifically
(mirroring how `vps` was already H265-only, correctly, in the same function) instead of the shared
base object literal — `Mp4VideoTrackInfo.sps`/`.pps` (`mp4Generator.d.ts`) became optional to
match, so for every other codec the fields are now genuinely absent rather than
present-with-undefined, and `videoSample()`'s existing `|| []` guard handles that correctly with
no change to the vendored file needed this time.

**Takeaway for next time a wrapped/generic error message (like `MediaRouter`'s "onAudioData from
mediaRouter: errorcode […], message […]") doesn't have an obvious cause from static reading of the
call chain**: a temporary `console.error(originalError.stack)` at the catch site, rebuilt and
reproduced once, is far faster and more reliable than guessing from symptom text alone — especially
when the user's browser DevTools UI resists giving up the stack trace through normal interaction
(tried: expanding the collapsed error group, clicking the message text, right-click copy — none
worked in this session's Edge browser). Remove the diagnostic once the real throw site is found;
don't ship it.

## AV1 av1C configObu boundary bug — real AV1 test material found a genuine gap in unverified code

Once VP9 started working (the `setVideoInfo()` sps/pps fix above), a live retest across VP8/VP9/
AV1/a real camera surfaced three more distinct findings in one report. This entry covers AV1
(still black screen, `TEARDOWN` + reconnect loop, `errorcode [778]` — `appendBuffer` failing
because `HTMLMediaElement.error` was already non-null from an earlier rejected segment). VP8
(video plays, no audio — a known, separate limitation, `setupBridge()`'s `MediaStream` has no
audio track since WebCodecs-bridge mode was only ever wired up for video) and the real camera's
H.264/OPUS stream freezing after a while (RTP still arriving, FPS drops to 0) are still open —
no diagnosis yet, need more information for both.

`docs/player/03-mediaSession-core-video.md` had explicitly flagged this exact risk beforehand:
"[AV1] could only be verified via unit tests... against the AV1 spec, not against a real encoder or
in a real browser. Treat it as implemented-and-spec-checked, not end-to-end-confirmed." That note
turned out to be exactly right — live AV1 material via this repo's own transcoding demo found a
real bug the synthetic-fixture-only test suite couldn't have caught.

Root cause: `parseAV1SequenceHeader` (`util/AV1HeaderParser.ts`) sets `obuEnd = frameData.length`
whenever the Sequence Header OBU it finds has no explicit `obu_size` field — spec-correct in
isolation ("runs to the end of the containing temporal unit"), but `AV1Session.ts`'s RTP
depacketizer routinely reconstructs exactly a Sequence-Header-then-Frame-OBU access unit where the
Sequence Header element itself has no size field (RTP framing delimited it instead) — so "end of
temporal unit" got treated as "end of `frameData`," wrongly folding the *following* Frame/Tile OBU
bytes into `videoInfo.configObu`. That oversized, invalid `configOBUs` value reaches
`mp4Generator.js`'s `av1C()` verbatim, and Chrome's AV1 decoder rejects the resulting init/config
segment — which is what actually threw the reported `errorcode [778]` on a *later* `appendBuffer`
call (the element's `error` was already set by then; that specific append wasn't the real failure,
just the next thing to trip over it).

Fixed by making `BitReader` expose `bytePosition()` (current cursor rounded up to the next byte —
what a `trailing_bits()` pad would leave it at) and, in the no-size-field case, recomputing
`obuEnd` from how many bytes `parseSequenceHeaderObu` actually consumed rather than trusting
`frameData.length`. Extended `parseSequenceHeaderObu` to read one more field
(`film_grain_params_present`, value unused) purely so the cursor lands at the OBU's true end
instead of stopping short after `color_config()`. Verified with a new test constructing exactly
this shape (size-less Sequence Header OBU + 4 bytes of stand-in trailing OBU data) — `obuEnd` now
correctly stops at the sequence header's own boundary instead of swallowing the trailing bytes; all
existing tests (which only use explicit-size-field fixtures, unaffected by this branch) still pass.
See `docs/player/03-mediaSession-core-video.md`'s `AV1HeaderParser` section for the full writeup,
including a correction to that section's own stale claim that the parser "doesn't parse
`color_config()`" (it does, and has for a while — the doc just hadn't been updated to match).

**Follow-up — the configObu fix alone wasn't enough.** After 1.0.12 shipped it, the exact same
symptom persisted on AV1 retest (black screen, `TEARDOWN`/reconnect loop). A temporary
`console.error` on `VideoTagPlayer`'s video-element `'error'` event (same diagnostic-injection
technique as the earlier `onAudioData` investigation — again faster than fighting the user's Edge
DevTools console UI) surfaced the real `MediaError`: `code=3 PIPELINE_ERROR_DECODE:
dav1d_send_data() failed with error -22` (EINVAL), on **inter frames**
(`is_key_frame=0`) specifically — a different bug from the configObu one (which only affects the
init segment's config record, built once from the first keyframe).

## AV1Session OBU normalization — RTP-framed OBUs lack the in-stream size field ISOBMFF requires

Root cause: `AV1Session.ts`'s depacketizer concatenated each RTP-level OBU element's raw bytes
into the access-unit buffer *exactly as the sender framed them* — preserving whatever
`obu_has_size_field` bit the original `obu_header` happened to have. RTP AV1 senders commonly
leave it `0`, since RTP-level length-prefixing/packet-boundary framing already delimits elements at
that layer — framing information that's lost the moment elements get concatenated into one flat
buffer. The AV1-ISOBMFF binding's "low overhead bitstream format" mandates
`obu_has_size_field == 1` on every contained OBU as a bitstream-conformance rule; without it, a
spec-conformant consumer (Chrome's dav1d-backed MSE decode path, which is what `VideoTagPlayer`'s
`av1C`/ISOBMFF route feeds) can't correctly delimit multiple OBUs (Frame header + Tile group, etc.)
within one access unit and rejects the sample outright. `WebCodecsVideoDecoder`'s canvas/bridge
tier never surfaced this — it tolerates missing per-OBU size fields, unlike ISOBMFF, which is
presumably why this went unnoticed until `VideoTagPlayer` (added later than the canvas/WebCodecs
paths) was live-tested against real AV1 material for the first time.

The obvious first fix attempt (rewrite each element to force `obu_has_size_field = 1` with a size
computed from `element.length`, as they arrive) turned out to be insufficient too: the observed
access units run 30-70KB, routinely exceeding one RTP packet's MTU, so a single OBU commonly
fragments across *several* packets (the RTP AV1 payload format's `Z`/continuation-fragment bit).
The true `obu_size` can only be known once an OBU is **fully** reassembled — computing it per
arriving fragment would just re-introduce a different wrong-size bug.

Fixed properly with a pending-OBU accumulator: `beginPendingObu`/`appendPendingObuPayload`/
`flushPendingObu` buffer one in-progress OBU's payload separately from `inputBuffer` (a
`setBuffer`-style grow-on-demand `Uint8Array`, not the shared access-unit buffer) until it's known
complete — the next non-continuation element starts, or the access unit ends (marker bit) — only
then writing `[header|leb128(realSize)|payload]` into `inputBuffer` in one shot. Verified with a
standalone reimplementation of the algorithm in a throwaway script (no test harness exists for
`*Session.ts` classes in this environment — same limitation noted elsewhere in this file):
a synthetic 3-packet-fragmented OBU followed by a fresh OBU reassembles with the correct leb128
size (confirmed by round-tripping the output through a generic OBU walker) and correct
`obu_has_size_field` on both. See `docs/player/03-mediaSession-core-video.md`'s `AV1Session`
section (the "OBU normalization" note) for the full writeup, including a correction to that
section's own now-stale claim that fragment reassembly "needs no special logic beyond correct
per-packet element splitting" — true for the raw bytes, not for their `obu_has_size_field` meaning.

## RTSPOverWebSocket had no `disconnectedCallback` — reconnecting without Stop left the old session running

Reported as what looked like three unrelated symptoms across this whole debugging arc: AV1→camera
switching producing `dav1d_send_data` errors on H.264 data (nonsensical — dav1d is AV1-only), and
a real camera's H.264/OPUS stream "freezing" (RTP still arriving, FPS dropping to 0). Both traced
to the same cause once asked directly: none of it happened when the user pressed Stop before
reconnecting with different settings; it only happened switching straight from one connection to
another.

Root cause: `RTSPOverWebSocket.ts` (the custom element) never implemented `disconnectedCallback` —
already flagged as a real gap in `docs/player/01-elements-interface-exceptions.md` before this
session touched it ("a consumer must call `stop()` itself before discarding the element"). This
repo's own demo's Connect button doesn't: its `disconnect()` helper does
`playerHost.removeChild(playerEl)` with no `stop()`/`close()` call of its own, then immediately
creates and mounts a *brand new* element for the new session. Removing the old element from the DOM
is a complete no-op as far as its internals are concerned with no `disconnectedCallback` to react
to it — the old instance's WebSocket connection, `MediaSource`/`SourceBuffer`, and RTP processing
all kept running in the background, now contending with the brand-new instance for the same tab's
resources. That explains both symptoms: a still-live old AV1 SourceBuffer's decoder context
receiving interleaved garbage explains a *nonsensical* codec-mismatched decode error more plausibly
than any single-codec bug could, and generic resource contention between two live sessions explains
an otherwise-inexplicable "RTP arrives, nothing renders" freeze on an otherwise-normal H.264 stream.

Fixed by finally implementing `disconnectedCallback()`: calls `stop()` if `this.player` exists,
using the exact same "only when there's actually a player to stop, catch since `stop()` throws
when there isn't" guard already used for the analogous case in the `src`-attribute reconnect path
(`applySrcAttribute`-adjacent code, `:4296-4322`). See
`docs/player/01-elements-interface-exceptions.md`'s updated class-level lifecycle-callback bullet
and new `disconnectedCallback()` Method Analysis bullet for the full writeup — that doc's own prior
note about the missing callback is what pointed straight at the fix once the root cause was known.

## Ported `XmlParser`/`AttributeService`/`ProfileConfig` from `react-wisenet-player`'s legacy jQuery services

`react-wisenet-player` (the Chrome-extension consumer this library's `react/Player.tsx` was
originally adapted from) still had a legacy, jQuery-dependent SUNAPI capability-flags layer
(`sunapi/XmlParser.jsx`/`AttributeService.jsx`/`ProfileConfig.jsx`) that had never been ported to
this repo's TypeScript rewrite. Ported all three into `src/player/network/http/` — `XmlParser.ts`
(native `DOMParser`/`querySelector` instead of jQuery's `$.parseXML`/`.find()`/`.attr()`, verified
the attribute-name CSS selectors translate directly with no behavior change), `AttributeService.ts`
(5,516 lines — the ~250-call capability-flag derivation service, plus ~17 `parse*CgiAttributes`
methods), and `ProfileConfig.ts` (a small static lookup table, unchanged). See
`docs/player/02-network.md`'s new `XmlParser`/`AttributeService`/`ProfileConfig` sections for the
full per-class writeup, including every preserve-vs-fix judgment call made during the port.

**One fix found and applied during porting, not just preserved**: legacy's local `paserXML` helper
(used by all 17 `parse*CgiAttributes` methods, ~2800 lines) was `function paserXML(obj, target) {
return paserXML(obj, target); }` — an unconditional self-recursive stub, reassigned nowhere
(confirmed via grep), that stack-overflows the instant any of those methods actually runs. Every
call site's arguments matched `XmlParser.parseCgiSection`'s signature exactly, so this port's
`private paserXML(...)` delegates there instead — the same judgment `SunapiManager.ts` already
applied to its own confirmed-dead `sunapiClient.join()` chain (see that entry above): faithfully
porting guaranteed-crash dead code would make 17 methods permanently unusable, not "a complete,
usable port." A few small, unambiguous bugs (two `initialize()` fetches silently skipped because
their callbacks were pushed as bare function references instead of being invoked; an
undeclared-`deferred`-variable reference in `getAppStatus` that wouldn't even compile in TS) were
fixed the same way. Angular-app-shell-dependent `login()`/`loginBypass()`/`checkInitPw()` were not
ported — no reachable equivalent exists in this pure network/protocol library.

**Not yet wired into anything live**: `AttributeService`/`XmlParser` exist as standalone,
constructible classes but aren't called from `SunapiManager`, `Player.tsx`, or
`RTSPOverWebSocket.ts` — `SunapiManager.getAttributes()` still returns raw, unparsed XML text to
any current caller (confirmed: real devices answer `/stw-cgi/attributes.cgi/attributes` with XML,
not JSON — `SunapiClient.parseResponse()` hands back the response text as-is whenever
`xhr.responseXML !== null`). Wiring this capability layer into the live connection flow is
deliberate follow-up work.

Alongside the port, added a manual/local-only live-device smoke test
(`network/http/SunapiManager.live.test.ts`, `@vitest-environment jsdom` override since
`SunapiClient` needs a real `XMLHttpRequest` global) covering `SunapiManager.init()` +
`getAttributes()` against a real camera — gated behind `RUN_LIVE_DEVICE_TEST=1` so it's skipped
(not failed) in every other environment, including CI. Credentials are never hardcoded in the
test file itself (it's committed to source control) — read from `RTSP_LIVE_TEST_HOSTNAME`/
`_USERNAME`/`_PASSWORD` env vars, loadable via a new `network/http/loadEnv.ts` (a copy of
`scripts/loadEnv.js`/`src/server/loadEnv.ts`'s minimal dependency-free `.env` parser, kept separate
because `src/player` compiles to ESM with no native `__dirname` — uses `import.meta.url` +
`fileURLToPath` instead). `.env.example` documents the new keys.

## `react/Player.tsx`'s raw-attribute SUNAPI path had a real login/`play()` race — fixed with an opt-in `useSunapi` flag

Live-tested against a real camera through `react-wisenet-player` (the Chrome-extension consumer):
the raw-attribute approach (`<rtsp-over-websocket password=... autoplay />`, relying entirely on
the element's own `connectedCallback()`) connected *intermittently* — sometimes fine, sometimes
"device refuse the connection" or corrupted RTSP/RTP data. Root cause: `connectedCallback()` calls
`updateSunapiManager()` (asynchronous — a real HTTP round trip) and, separately, `play()`
(synchronous, if the `autoplay` attribute is present) in the same pass — nothing sequences one
after the other, so `play()` routinely fires before the SUNAPI login it needs has actually
finished, racing an authenticated stream open against a login that's still in flight.

Fixed at the call site, not by changing `connectedCallback()`'s own timing (a broader, riskier
change): `react/Player.tsx` now does the SUNAPI login itself first (`SunapiManager.init()`),
assigns the result to `sunapiClient` only on success, and calls `play()` explicitly only after
that — removing the race by construction, matching how `react-wisenet-player`'s own `Player.tsx`
was subsequently fixed to match (that fix flowed the other direction: this library's already-
working `react/Player.tsx` was the reference implementation `react-wisenet-player`'s broken one was
brought in line with). Added `useSunapi?: boolean` (`IDevice`, default `true`) so a consumer can
still opt into the raw-attribute path deliberately (for comparison/testing — see `src/index.html`'s
React panel's "Connect via SUNAPI Manager" checkbox) without it being the default, race-prone
behavior. See `docs/player/01-elements-interface-exceptions.md`'s `Player` Method Analysis for the
full per-mode writeup.

Separately found in the same investigation: `statistics`/`https` were passed as the empty-string/
`undefined` "boolean HTML attribute" idiom (matching how `autoplay` is correctly handled), but
`RTSPOverWebSocket.ts` has *real* property setters for both (`set statistics(v: boolean)`/
`set https(v: boolean)`) that React assigns to directly rather than via `setAttribute` for a
custom element — and both throw `RTSPOverWebSocketError` ("this value need to a boolean type") on
anything that isn't strictly `typeof v === 'boolean'`. An empty string satisfied neither. Fixed by
passing real `!!`-coerced booleans for just those two props; `autoplay` correctly keeps the
bare-flag idiom, since it has no matching property setter and *is* read via `getAttribute`.

## Stale `StreamPlayer` never rebuilt after a late SUNAPI login — a second, independent bug behind "SUNAPI login succeeds, RTSP still 401s"

Follow-up to the entry above, found while porting the same SUNAPI-login-then-play pattern into
`src/index.html`'s demo panels (which — unlike `react/Player.tsx` — can legitimately call `play()`
more than once on the same element: an initial raw/unauthenticated attempt that gets challenged,
then a SUNAPI login supplied afterward in response). After that login succeeded and
`sunapiClient` was attached, the *next* `play()` still produced the exact same RTSP-level 401.

Root cause: `play()` only ever constructs `this.player` (`new StreamPlayer(info, sunapiClient)`)
once per element lifetime — `if (this.player === undefined || this.player === null)` — and
**nothing in `RTSPOverWebSocket.ts` ever resets it back to `null`**, not even `stop()` (which only
sends a close command through the existing player, keeping the reference). So the *first* `play()`
call permanently bakes in whatever `sunapiClient` was attached at that exact moment — if that was
before a SUNAPI login supplied credentials, every subsequent `play()` keeps reusing that same
no-sunapiClient `StreamPlayer`/`RtspClient`, answering the digest challenge without one regardless
of anything attached afterward. `react/Player.tsx` never hits this (it only ever calls `play()`
once, after login) — which is exactly why this second bug went unnoticed until the demo panels'
two-attempt flow exercised it.

Fixed at the `sunapiClient` setter: if `this.player` already exists when a client is attached,
stop it and discard the reference (`this.player = null`) so the next `play()` rebuilds one with
the client that was just attached. A no-op for the common (`react/Player.tsx`) case where
`this.player` is still null at that point. See
`docs/player/01-elements-interface-exceptions.md`'s `sunapiClient`-setter Method Analysis bullet
for the full writeup.

Same investigation also found `buildAbsoluteRTSPURL()` (the purely-for-display URL reflected onto
`src` and dispatched via `'generatertspurl'`) unconditionally included `username`/`password` in
the shown URL whenever they happened to be set on the element — misleading and an unnecessary
credential leak once a `sunapiClient` is attached, since SUNAPI-authenticated sessions answer the
RTSP challenge out of band and don't need (or want) plaintext credentials in a URL used only for
observation. Fixed by skipping that whole authority segment whenever `this.sunapiClient !== null`.

## `src/index.html` demo panels redesigned around a "SUNAPI-first" connect flow

Both the React and RTSP URL demo panels gained a "Connect via SUNAPI Manager" checkbox — in the
RTSP URL panel specifically, moved into the main connect form (decided *before* the first connect
attempt) rather than only appearing inside the post-401 "Credentials required" step, since the
whole point is to attempt the SUNAPI login *first*, not only as a fallback once plain RTSP auth
fails.

When checked, the RTSP URL panel no longer assigns `.src` directly (which unconditionally calls
`play()` immediately for an already-connected element — `applySrcAttribute()`'s
`if (this.isConnected) { ...; this.play(); }`, exactly the ordering this flow needs to avoid).
Instead it parses the pasted URL itself (`parseSrcUrl()`, a trimmed standalone reimplementation of
`applySrcAttribute()`'s path/query parsing — necessary since that method can't be invoked directly
and reflects `.src` as a side effect that would trigger the very `play()` call being avoided),
sets the non-credential attributes, and attempts a standalone `SunapiManager` login
(`attemptSunapiConnect()`) before ever calling `play()`. A URL with no (or wrong) credentials 401s
immediately — same "Credentials required" UI either way, whether reached via a SUNAPI REST 401 or
(SUNAPI unchecked) a real RTSP-level challenge; retrying re-runs the same `attemptSunapiConnect()`
with the entered username/password, using a `pendingSrcInfo` var to carry hostname/port/device
across from the initial parse (falling back to the element's own current attributes if the retry
is reached without that initial SUNAPI-first attempt having run — e.g. SUNAPI was only checked
after already hitting the default RTSP-level 401 path).

**A related, non-obvious JS gotcha found while wiring this up**: `SunapiManager.init()` isn't
declared `async`, so when it constructs its internal `SunapiClient` synchronously — which
validates username/password up front and throws `RTSPOverWebSocketError`/`AuthError` right there
for an empty one — that throw happens *before* there's a `Promise` to attach `.catch()` to at all.
It escaped as a plain uncaught synchronous exception (visible for the very first connect attempt,
most of the time, since the URL usually has no password yet) instead of being caught by the
`.catch()` chained onto `sunapiManager.init(...)`'s return value. Fixed by wrapping the `init(...)`
call itself in `try`/`catch` and funneling both the synchronous throw and the normal async
rejection into the same `Promise.reject(...)`-then-`.catch()` path, so "empty credentials" is
handled identically to a real 401 from the device.

## `.env` support extended to `src/player`'s live-device test

`network/http/SunapiManager.live.test.ts` (added alongside the port above) now loads
`RTSP_LIVE_TEST_HOSTNAME`/`_USERNAME`/`_PASSWORD`/`_PORT`/`_PROTOCOL` from the repo-root `.env` via
the new `network/http/loadEnv.ts`, matching the existing `.env` convention `src/server`/
`scripts/` already use (real env vars still win over `.env`, same as everywhere else). Kept as a
*third* copy of the minimal dependency-free loader (alongside `scripts/loadEnv.js`/
`src/server/loadEnv.ts`) rather than a shared module, for the same reason those two are already
separate: `src/player` is yet another distinct build target (ESM output, no native `__dirname` —
uses `import.meta.url`/`fileURLToPath` instead) that a CJS-assuming shared implementation
wouldn't work under.

**Follow-up bug, found immediately after wiring `.env` support up and confirmed live**: the
credentials guard (`if (!hostname || !username || !password) throw new Error(...)`) was written
assuming it only ran when actually opted in, guarded by sitting inside
`describeLive(...)`/`describe.skip(...)`'s callback — but Vitest (like Jest) still **calls that
callback synchronously during test collection even for `describe.skip`**, specifically so it can
discover the `it()`s inside to report them as skipped; only the `it()` *bodies* are actually
skipped. That means the guard threw unconditionally on every single `npm run test:player` run
anywhere `RTSP_LIVE_TEST_*` wasn't set — i.e. everywhere except a machine with real credentials
already configured — the exact opposite of "skipped by default," and silently contradicted this
file's own top comment plus the README/CLAUDE.md text describing it. Not caught immediately
because the failure *looked* identical to the intended "you opted in but forgot credentials"
error, just always active. Found via a real live-testing round-trip: the user filled in their own
`.env` for real (device `192.168.214.40`), which is what actually exposed the *next* bug this
guard had been masking (`runLive`-gated network attempt itself hanging against a device
unreachable from an agent sandbox, expected) — going back to verify the plain "skip, no `.env`"
path still worked (it didn't) is what surfaced this one. Fixed by gating the throw itself on
`runLive` (the same flag that picks `describe`/`describe.skip`), not just on being inside the
`describeLive(...)` call — confirmed via a temporary `.env` move-aside-and-restore round trip: 2
tests correctly skip (not fail) with no `.env` present, and correctly attempt a real connection
once it's back.

## Added a real `./react` export — the package had no import path for a consumer with its own React

Prompted by a plan to replace `react-wisenet-player`'s entire local, increasingly-redundant
`src/components/rtsp-over-websocket/` copy (Player.tsx, SunapiManager/SunapiClient/XmlParser/
AttributeService/ProfileConfig — all already superseded by ported equivalents in this repo) with
this package directly. Surfaced a real gap while planning that: **there was no way for an app with
its own React to actually import `react/Player.tsx`.** `main` (`dist/player/
rtsp-over-websocket.esm.js`) is the base library — `player/index.ts` never re-exports `react/` at
all. The *only* existing build of `react/index.ts` was `vite.react.config.ts`'s
`rtsp-over-websocket-react.esm.js`, deliberately built with React/ReactDOM bundled in (its own doc
comment: for `src/index.html`'s no-bundler `<script type="module">` demo). That bundle is exactly
wrong for a real app — it would load a second, independent copy of React alongside the app's own.

Added a *third* build of the same `react/index.ts` entry: `vite.react-lib.config.ts` →
`dist/react/index.js`, with `react`/`react-dom`/`react-dom/client`/`react/jsx-runtime` all
external rather than bundled. Exposed via a new `package.json` `"exports"` field (previously
absent — only bare `main`/`types`) as the `"./react"` subpath, alongside the existing default
export; `dist/types/react/index.d.ts` needed no new work, since `src/player/tsconfig.json`
already emits declarations for everything under `react/` as part of its ordinary `emitDeclarationOnly`
pass. Also widened `peerDependencies`/`peerDependenciesMeta` (already present, already optional)
from `"^18.2.0"` to `"^18.2.0 || ^19.0.0"` — `react-wisenet-player` is on React 19.

**One non-obvious build detail**: externalizing `'react-dom'` alone wasn't enough.
`react/index.ts` imports `createRoot` from the **subpath** `'react-dom/client'`, which Rollup
doesn't automatically treat as covered by an `external: ['react-dom']` entry — instead it inlined
a hand-reconstructed `createRoot`/`hydrateRoot` shim (built from `react-dom`'s own
`__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED`, mirroring what `react-dom/client`'s real
source does) that also carried in a raw, never-replaced `process.env.NODE_ENV` check — no
`process` global to read it from in a real browser bundle. Fixed by externalizing
`'react-dom/client'` explicitly too; confirmed by grepping the built output for
`process.env.NODE_ENV`/`__SECRET_INTERNALS` (zero matches after the fix, vs. present before it)
and checking the file's actual `import` lines resolve cleanly to `react`/`react-dom/client`/
`react/jsx-runtime` with no inlined interop glue.

Wired into `build:player` (existing `tsc -b && vite build && vite build --config
vite.react.config.ts` gained a fourth step); the two builds don't collide since
`vite.react.config.ts` still writes into `dist/player/` (`emptyOutDir: false`) while this one owns
its own `dist/react/` directory (`emptyOutDir: true`). Verified via `npm pack --dry-run` that the
new `dist/react/index.js` and `dist/types/react/*.d.ts` files are actually included in what gets
published (`files: ["dist"]` already covers them, no change needed there).

Publishing itself goes through the existing `.github/workflows/publish-player.yml` (triggered by
a GitHub Release or manual `workflow_dispatch`, using the workflow's own `GITHUB_TOKEN` against
GitHub Packages) rather than a local `npm publish` — it already runs this repo's own
`build:player` script, so it picks up the new build step automatically with no workflow changes
needed.

## `AACAudioDecoder`'s vendor script was never actually loaded — `Module` undefined on every real AAC-audio canvas-tag playback

Found while live-debugging `react-wisenet-player` (post-migration to this package's `react/`
export) reporting a black canvas with H264 video + AAC audio (`mpeg4-generic` RTP payload) RTP
packets flowing continuously but no visible frames. `AACAudioDecoder.ts`'s own doc comment already
flagged the gap: it "assumes `Module` is already loaded" and says wiring that load step into
`elements/RTSPOverWebSocket.ts` is that file's job, "not something this class does itself" — but
grepping the actual `RTSPOverWebSocket.ts` source turned up **no script-tag injection, no
`globalThis.Module` assignment, nothing** — the wiring was never actually written. `AudioPlayerGxx.
audioInit()`'s `'AAC'` branch (`src/player/listen/renderer/AudioPlayerGxx.ts:166-168`) constructs
`new AACAudioDecoder()` unconditionally for AAC audio, whose constructor calls `Module.cwrap(...)`
synchronously in the first line of its body — with `Module` never set, this throws immediately,
every single time, for every consumer, whenever the audio codec is AAC and the canvas tag (not
video-tag/MSE) path is active. `ffmpegAAC.decoder.js` (the vendor asm.js build this decoder wraps,
872KB, confirmed via `AACAudioDecoder.ts`'s own comment: "wraps the vendored ffmpegAAC.js asm.js
build") sat in `vendor/` as a plain file, outside `vendor/runtime/` (the directory `vite.config.ts`
copies verbatim into `dist/player/` via `publicDir`) — so even a correctly-written loader would
have had nothing to load.

Two-part fix: (1) moved `vendor/ffmpegAAC.decoder.js` → `vendor/runtime/ffmpegAAC.decoder.js` so
it's copied to `dist/player/ffmpegAAC.decoder.js`, same as `ffmpeg.js`/`ffmpegAAC.transcoder.js`;
(2) added `loadFfmpegAACDecoder()` to `elements/RTSPOverWebSocket.ts` — a page-wide-cached
(module-level `Promise`, not per-instance) loader that injects a real `<script src="...">` tag,
since unlike `ffmpeg.js`/`ffmpegAAC.transcoder.js` (each loaded inside their own **worker** thread
via `importScripts`, with an isolated `Module` global per worker) this decoder runs synchronously
on the **main thread** alongside `AudioPlayerGxx`, and needs a real document-level script element,
not `importScripts`. Called as the very first statement in `connectedCallback()` (fire-and-forget,
`.catch(console.error)`) — must start well before the RTSP session negotiates codecs and any AAC
frame could arrive, since `AACAudioDecoder`'s constructor has no async-ready gate the way the
WASM-based decoders do (`Module.onRuntimeInitialized`): asm.js has no separate WASM-compile step,
so `Module.cwrap` is expected to already be callable the instant the class is constructed.

Confirmed via rebuild: `new URL("./ffmpegAAC.decoder.js", import.meta.url)` gets the same "doesn't
exist at build time, remains unchanged to be resolved at runtime" Vite warning as the other three
vendor files (expected — same unresolvable-at-build-time pattern, satisfied by the `publicDir`
copy), and `dist/player/ffmpegAAC.decoder.js` exists post-build and is included in `npm pack
--dry-run`'s file list. **Not yet confirmed against the real camera** — this was found while
chasing a *different*, still-unexplained symptom (a recurring `onStateChanged` "Cannot find module
'chrome-extension://.../<hash>.js'" message tracing to the audio**transcoder** worker chunk, which
per source should only ever be constructed by `VideoTagPlayer`, yet the user confirmed only
`<canvas>` — not `<video>` — exists in the DOM, i.e. `CanvasTagPlayer` should be the active
renderer). That contradiction is still open; this AAC-decoder gap is a separate, independently-real
bug found along the way, not a confirmed fix for the black-canvas report itself.

## Unauthenticated sessions (added) — `src/player` needed zero changes, only `src/server` + the demo page did

Added support for creating/consuming an RTSP-over-WebSocket session with no username/password at all, requested
as: let `src/server` run sessions without credentials, add a Session Username "Use" toggle (default on) to the
demo page's Server panel that starts the session with no auth when switched off, and check whether `src/player`
can already connect without credentials.

The player answer turned out to be **yes, already, with no code change required** — tracing the actual connect
path (not just the one throw site that looks like a blocker) showed the whole chain was already credential-
optional:

- `elements/RTSPOverWebSocket.ts`'s `info.device` default is `username: '', password: ''` (never `undefined`)
  unless the `username`/`password` attributes are left unset, in which case they simply stay at that default.
- `StreamPlayer.ts`'s `open()` only throws its `0x0402` "username is empty" error when `info.device.username` is
  `undefined` — `typeof '' !== 'undefined'` is `true`, so an empty string sails through as a normal (if
  credential-less) username, never hitting that branch. The `0x0402` throw at `RTSPOverWebSocket.ts:5555` (inside
  `backup()`) is a *different*, stricter check (`_username === null`) — it's specific to the backup feature and
  irrelevant to ordinary live playback.
- `RtspClient.ts`'s `Authentication` header field starts `''` and is populated only reactively, inside the `401`
  response handler — never pre-emptively. `DigestGenerator` is likewise only ever invoked in response to a parsed
  `WWW-Authenticate` challenge. So the very first RTSP request a client sends never carries an `Authorization`
  header regardless of whether `username`/`password` are set — a server that never challenges is functionally
  indistinguishable, from the player's perspective, from one that challenged and got answered correctly.
- Confirmed via `docs/player/01-elements-interface-exceptions.md`'s existing note that `play()` "no longer
  validates username/password up front" (a prior redesign, unrelated to this change) — the `0x0403`/`0x0206`
  credential-related errors already only ever originate from an actual failed/missing challenge-response deeper in
  `RtspClient`, never from a synchronous precondition check in `play()` itself.

So the actual changes were entirely server + demo-page side:

- `src/server/api/sessionRoutes.ts`: `username`/`password` may now each be an empty string, but validated as an
  explicit **both-empty-or-both-set** pair — one empty and the other not is rejected with a `400` naming both
  fields. There's no partial-auth state.
- `src/server/rtspOverWebSocket/server.ts`: `handleConnection`'s per-connection state machine now branches on
  `session.request.username` truthiness before ever calling `parseDigestAuthorization`/`verifyDigest`/`challenge` —
  an empty-credentials session skips straight to `state = 'relaying'` on the first message, no `401` ever sent.
  Verified live (not just read) by opening a raw `ws` connection to `/StreamingServer` with no `Authorization`
  header against both an empty-credentials session (proceeded straight past auth to the live-wait/relay stage) and
  a normal-credentials session on the same running server (got the expected `401` + nonce) — see server log lines
  `session has no credentials — skipping digest auth, switching to relay` vs. the normal `digest auth OK` line.
- `src/index.html`: added a "Use" checkbox (`#yt-auth-toggle`, default checked) next to the Session Username field
  in the Server panel. Off sends empty `username`/`password` in `POST /api/sessions` regardless of what's still
  typed into the (now-disabled) Session Username/Password inputs, and disables those inputs plus the password
  show/hide button so a stale-but-ignored value can't confuse anyone reading the form. `reflectRunningSessionSettings()`
  and the "Fill Player tab connection info" button both mirror an already-running session's actual auth state back
  into the toggle/Player-tab fields (an empty `request.username` on a fetched session means it was started with
  the toggle off) rather than assuming the toggle's current UI state matches whatever session is actually live.
- Requirements/test-case docs updated to match: `docs/SRS.md` REQ-SRV-010 (validation rule) and new REQ-SRV-043a
  (challenge-skip carve-out on REQ-SRV-043), `docs/TC.md` TC-SRV-022a/022b/053a, `docs/DESIGN.md` §1.4's sequence
  diagram and §1.6, `docs/ARCHITECTURE.md`'s sequence diagram and key points, `README.md`'s live-session-flow
  steps 2 and 4.
- **Follow-up (2026-08-26): Player-tab "Connect" left a stray `username="" password=""` in the rendered DOM** for
  a no-auth session — reported by the user pasting the actual rendered `<rtsp-over-websocket>` markup. Cause:
  `src/index.html`'s `btnConnect` handler always did `playerEl.username = form.username.value` (and same for
  `password`) unconditionally; `RTSPOverWebSocket.ts`'s `set username(v)`/`set password(v)` are plain
  attribute-reflecting setters (`this.setAttribute('username', v)`, no empty-string guard — same pattern as every
  other attribute setter on the class, e.g. `device`), so assigning `''` still creates the attribute with an
  empty value rather than leaving it absent. Fixed at the demo-page call site only (`if (form.username.value)
  playerEl.username = ...`, same for `password`) — **not** in the element's setter itself, since that's a
  standard, consistently-applied attribute-reflection contract shared by every property on the class and changing
  it would be a much bigger, riskier surface than this one demo-page call site needed. Purely cosmetic/DOM-hygiene
  fix: leaving the attribute unset is functionally identical to setting it to `''` (`info.device.username`/
  `password` already default to `''`, and an unauthenticated session is never challenged either way — see the
  main entry above), confirmed by the investigation that led to the toggle feature in the first place.

## `yt-dlp` YouTube fetch failing in this dev environment — `deno` tried, ruled out, reverted; real cause is per-video server-side gating

While manually verifying the unauthenticated-session change above (creating a real session end-to-end), every
session on this box failed with `ffmpeg exited with code 183: ... Invalid data found when processing input` —
initially assumed related to the auth change, but reproduced identically with normal-auth sessions too, so
unrelated and pre-existing. This took **three** wrong-then-corrected explanations before landing on one backed by
real evidence; recording the full path (not just the ending) because each wrong step looked individually
plausible and was only caught by the user pushing back and asking to re-verify, twice.

1. First hypothesis: blanket YouTube CDN block. Wrong — `GET /api/youtube/probe` (`yt-dlp -j`, metadata-only)
   always succeeded and even listed the requested resolution correctly, which made "it's just blocked" look
   plausible at a glance but was actually just extraction working while the *download* step (a different, later
   `yt-dlp` operation) failed.
2. Second hypothesis: "no JS runtime → `403`, install `deno`". `deno` was installed user-locally (official
   installer → `~/.deno/bin`, added to `~/.bashrc`'s `PATH`) and genuinely does fix the `No supported JavaScript
   runtime could be found` warning and gets real JS-challenge (signature cipher) solving working — confirmed via
   `[youtube] [jsc:deno] Solving JS challenges using deno` in the log. **But re-testing the exact failing session
   after installing `deno` still 403'd.** Investigated further and found the fix hadn't even reached the running
   server process (its `/proc/<pid>/environ` showed no `~/.deno/bin` in `PATH` — a stale process from before the
   `.bashrc` edit) — fixed that too (verified via `/proc/<pid>/environ` this time, not just assumption) and
   re-tested with `deno` *confirmed* reachable by the actual failing process. **Still 403'd, identically**, with
   `[jsc:deno] Solving JS challenges using deno` right before the `403` in the same log — proof `deno` was never
   the fix for this specific symptom, only for the separate (real, but irrelevant here) "no JS runtime" warning.
   Per the user's explicit request, `deno` was fully reverted at this point: `rm -rf ~/.deno`, the `~/.bashrc`
   `PATH` addition removed, and the "install deno" instructions pulled from `README.md`/`CLAUDE.md`.
3. Real cause, found only after ruling out `deno`: tested three different video IDs directly with `yt-dlp`
   (`deno` absent this time, ruling it out as a factor). One older, long-popular video (`jNQXAC9IVRw`, "Me at the
   zoo") downloaded cleanly at every format tier including full DASH merge. Two different modern videos
   (`fZa5SwVMnGg`, `aqz-KE-bpKQ`) both `403`'d at **every** resolution tier tried, down to the lowest (`144p`
   DASH and even the legacy progressive `18`) — so it isn't a resolution/bitrate cutoff, and it isn't specific to
   the one video used throughout earlier testing (`fZa5SwVMnGg`) either. This points at YouTube-side, per-video
   gating (consistent with `yt-dlp`'s own PO-Token-required warnings on non-`android_vr` clients — `yt-dlp -v`
   shows `PO Token Providers: none`), not a local environment defect and not something a JS runtime fixes.

Practical upshot for next time this symptom shows up: **try a different `youtubeUrl` before assuming the
environment is broken** — some videos work, some don't, seemingly independent of resolution. If it turns out to
be consistently every video, that's the PO Token gate.

**Superseded by [[yt-dlp-po-token-provider-final-fix]] below**: the line that used to be here ("`deno` is *not*
part of the fix... don't reinstall it on this same assumption") was itself wrong, in the same way steps 1-2 above
were — it was true only in isolation (deno alone, without a PO Token provider, really doesn't fix this), but the
user pushed back a second time ("정말요? 확인해보세요") and asked for the PO Token provider to actually be set up,
which revealed deno **was** a necessary (if not sufficient) piece all along. Worth noting as its own lesson: a
correction that's true *in the specific context it was tested* can still mislead if that context (here: "without
a PO Token provider") isn't carried forward with it.

## yt-dlp-po-token-provider-final-fix — the actual working fix, both deno and a PO Token provider, plus a third necessary piece (forcing the right YouTube client)

Following directly from the section above: the user asked to set up a real PO Token provider rather than accept
the "not fixable from this repo" conclusion. This turned out to be the right call — it fully fixed real sessions
(confirmed live at 1080p, both `dQw4w9WgXcQ` and `9bZkp7q19f0`, through the actual REST API end-to-end,
`status: "live"` with continuous `frame=` progress) — but getting there needed a third piece beyond the two
already known, discovered only by actually testing rather than stopping once the PO Token layer worked:

1. **Installed [bgutil-ytdlp-pot-provider](https://github.com/Brainicism/bgutil-ytdlp-pot-provider) 1.3.2** — git
   cloned to `~/bgutil-ytdlp-pot-provider`, built the `server/` subdir with Node.js (requires **Node >=22**, a
   separate requirement from this repo's own pinned Node 20 — installed via `nvm install 22`, invoked by absolute
   path rather than changing this repo's own default Node), and installed the yt-dlp plugin via the "Manual" zip
   method (`~/.config/yt-dlp/plugins/bgutil-ytdlp-pot-provider.zip` — this repo's `yt-dlp` is the standalone
   binary, not `pip`/`pipx`, so the PyPI install method doesn't apply).
2. **Hit the same TLS-interception issue as before, twice more** — `npm ci`'s `canvas` native build failed
   (`SELF_SIGNED_CERT_IN_CHAIN` fetching Node headers from nodejs.org) until `NODE_EXTRA_CA_CERTS` pointed at
   `/etc/ssl/certs/ca-certificates.crt`; then the running provider's *own* outbound HTTPS (BotGuard challenge
   fetch from `google.com`) failed identically (`self-signed certificate in certificate chain`) until the same
   env var was set for the server process itself — a corporate root CA (`Somansa_Root_CA.crt`, a Korean DLP/
   security vendor — matches the Windows security-software paths visible in this WSL box's inherited `PATH`)
   trusted by the OS/curl but not by Node's own bundled CA store by default.
3. **First end-to-end retest still 403'd** — even with a real PO Token successfully generated (confirmed via a
   direct `POST /get_pot` call returning a token) and `deno` solving the JS challenge, `yt-dlp`'s *default*
   (unforced) client selection still ended up 403ing at every resolution. Root cause: `yt-dlp` merges formats
   from multiple YouTube "clients" by itag number, and for the app's `bestvideo[...][vcodec^=avc1]` selector it
   kept picking the `android_vr`-origin URL for a given itag over an equally-available `mweb`/`web`-origin one —
   and `android_vr`'s URLs 403 regardless of PO Token/JS runtime (`yt-dlp` doesn't even request it a token, per
   its own client-capability table). Explicitly forcing `--extractor-args youtube:player_client=mweb` fixed it:
   `mweb` (unlike the plain `web` client, which degrades to a 360p progressive-only fallback) exposes the full
   DASH ladder and, with PO Token + JS runtime both available, downloads cleanly at every resolution tested.
4. **Forcing `mweb` unconditionally would have been a regression**, caught by testing the *other* direction
   before shipping: with `deno`/the PO Token provider deliberately turned off, forcing `mweb` failed outright
   (`No video formats found!`) even for the one old video (`jNQXAC9IVRw`) that the *unforced* default had always
   handled fine throughout this whole investigation. So `transcodeSession.ts`'s `startTranscode()` checks
   `hasDeno()` + `potProviderReachable()` (a live HTTP check against `127.0.0.1:4416`) at the start of every
   session and only adds the `mweb` override when *both* are true — otherwise it falls back to the exact
   pre-existing unforced behavior, verified by killing the PO Token provider mid-session-testing and confirming
   the log correctly logged `player_client=default (...)` and did not add `--extractor-args`.

Final architecture, mirroring the existing `ensure-mediamtx.js`/`stop-server.js` pattern exactly: new
`scripts/ensure-bgutil-pot-provider.js` (leaves an already-reachable instance alone; otherwise auto-detects a
Node >=22 under `~/.nvm/versions/node/*` and the provider's build dir, starts it, pid-tracks it) wired into
`npm run start:server*`; `scripts/stop-server.js` extended to stop only the instance it started; new
`BGUTIL_POT_PROVIDER_PORT` config constant and `.env.example` entries for every override
(`BGUTIL_POT_PROVIDER_DIR`/`_NODE_BIN`/`_CA_CERTS`). Deliberately **not** part of this repo's own npm
scripts/install (unlike `yt-dlp` itself, which `ensure-yt-dlp.js` *does* auto-install) — the provider is a
real, separate long-running service with its own build step and Node version requirement, closer in shape to
MediaMTX (external, must already be running) than to `yt-dlp` (a single binary this repo happily fetches for
you). See `README.md`'s "External tools" section for the full manual setup steps, `CLAUDE.md`'s "Environment
gotchas" for the condensed troubleshooting version, and `docs/SRS.md`'s REQ-SRV-036 / `docs/TC.md`'s
TC-SRV-044/045 for the formal requirement and both directions (mweb forced when available; NOT forced when not)
tested.

## `applySrcAttribute()` never wrote the resolved `device` back to the actual attribute — real bug, unrelated to auth (fixed)

Reported as a follow-up to the unauthenticated-sessions work above: the user pasted a real
`RTSPOverWebSocketError` stack (`generateRTSPURL` -> `play` -> `applySrcAttribute` -> `attributeChangedCallback`
-> `set src`) with message `device attribute is not define.`, hit from the demo page's "RTSP URL" tab by typing a
plain nvr-shaped URL with no query string at all (`rtsp://localhost:4000/LiveChannel/0/media.smp` — no
`?device=nvr`) and clicking Connect. Asked to confirm whether this was actually a username/password issue — it
wasn't; a real, separate bug in `src/player/elements/RTSPOverWebSocket.ts`'s `applySrcAttribute()`.

Root cause: the method computes a local `deviceType` const with a sensible fallback chain
(`url.searchParams.get('device') ?? this.getAttribute('device') ?? 'camera'`), but the *only* place that gets
written back to the real `device` attribute is a generic `?query=value` passthrough loop earlier in the same
method — which only fires for params the `src` URL's query string actually contains. A `src` with no query
string, on a fresh element that never had `device` set any other way, left the real attribute (and
`_deviceType`, its backing field, default `null`) unset forever. `generateRTSPURL()` branches
`if (this._deviceType === 'camera') {...} else if (this._deviceType === 'nvr') {...} else { throw 0x0404 }` — a
`null` `_deviceType` hits that final `else` unconditionally, so `play()` always threw for exactly this URL
shape, regardless of credentials.

Fix: added `this.setAttribute('device', deviceType);` immediately after computing `deviceType`, so the resolved
value (URL param, or existing attribute, or the `'camera'` default) is always persisted to the real attribute —
not just used locally to decide how to parse the path segments below it. One-line fix, but the class of bug is
worth remembering: a value computed with a correct fallback chain isn't the same as that value actually being
reflected onto the attribute other code paths (`generateRTSPURL()`, `attributeChangedCallback`) read from — don't
assume a local variable and the backing attribute stay in sync just because they're derived from the same
inputs.

**Second, more consequential bug found while verifying the first fix actually made the user's exact URL work**
(traced the logic by hand with plain Node's `URL`, not just reasoning about it): even with the crash gone, a
`src` with no `?device=` query param still resolves to `'camera'` by default (the URL genuinely doesn't say
which device type it is — `?device=nvr` has to be explicit; added an nvr-shaped example to the demo page's RTSP
URL tab field-note/placeholder, which previously only showed a camera-shaped one, so this isn't confusing again).
But even *with* `?device=nvr` added, the channel never got parsed: `generateRTSPURL()`'s own nvr branch produces
`LiveChannel/<channel>/media.smp` (or `PlaybackChannel`/`BackupChannel`), but `applySrcAttribute()`'s channel-
segment parsing unconditionally read `segments[0]` — correct for camera mode (`{channel}/{profile}/media.smp`,
no prefix) but wrong for nvr mode, where `segments[0]` is the literal `LiveChannel` string and the channel is
`segments[1]`. `Number('LiveChannel')` is `NaN`, so the `channel` attribute silently never got set for *any*
nvr-shaped `src` — not a crash, just a silently-wrong connection (would attempt channel 0/whatever was already
set, not what the URL asked for). This is exactly the shape of URL this repo's own `src/server` sessions
produce and reflect back onto `src` (`docs/DESIGN.md`'s "channel is 0-based on the wire" convention), so it's a
real, live gap, not a hypothetical one. Fixed by stripping a leading `LiveChannel`/`PlaybackChannel`/
`BackupChannel` segment (case-insensitive) before reading the channel segment, but only when
`deviceType === 'nvr'` — camera-mode parsing is unaffected. Verified both fixes together end-to-end (outside a
browser, via plain Node `URL` + the exact parsing logic) for `rtsp://localhost:4000/LiveChannel/0/media.smp`:
no `?device=` → `{device: 'camera', channel: null}` (no crash, but wrong device — expected, URL is genuinely
ambiguous); `?device=nvr` appended → `{device: 'nvr', channel: 1}` (correct — wire value `0` converts to the
1-based `channel` attribute `1`); a camera-mode URL with an existing channel segment was re-verified unaffected.

Doc updated in place (not just appended to) at `docs/player/01-elements-interface-exceptions.md`'s
`applySrcAttribute()`/`generateRTSPURL()`/`buildAbsoluteRTSPURL()` entries for both fixes, since the old
description ("device ... already applied above via the generic passthrough if `src` included it") was actively
wrong about this gap, not just incomplete.

**Third bug, same method, found immediately after** (user tested the round-tripped Player-tab URL against the
RTSP URL tab, worked through the `?device=nvr` fix above, then separately reported a real device connect
attempt — `rtsp://192.168.x.x/0/H.264/media.smp`, no port — failing with a WebSocket connection to `:4000`, the
port from an *earlier, unrelated* connection on the same reused element): `applySrcAttribute()`'s port handling
was `if (url.port !== '') this.setAttribute('port', url.port);` — when the URL had no port at all, this did
*nothing*, leaving `port` at whatever a previous `src` on that same element had set it to (the demo page's RTSP
URL tab element is created once and reused across every "Set"/"Connect" click, not recreated per attempt). Fixed
by resolving a default (`'443'` if `this._secure`, else `'80'`) whenever `url.port === ''`, applied in a
*separate* step positioned deliberately *after* the generic `?query` passthrough loop — not merged into the
single line the explicit-port case still uses before that loop — specifically so an explicit `?secure`/`?https`
in the same URL is already applied by the time the default is computed, rather than being clobbered by the
`'port'` `attributeChangedCallback` case's own `_secure = (port === 443)` side effect (documented at that case
already: setting `port` force-resets `_secure` based on the port number alone). Confirmed `play()` already had
an equivalent `_port === null` → 443/80 fallback elsewhere in the class — validating `443`/`80` as this
codebase's existing canonical defaults, not new numbers invented for this fix — but that guard only covers a
*never-set* `_port`, not a *stale* one, so it didn't help this case. Separately confirmed (direct question from
the user) that ws:// vs wss:// selection is already correctly driven by `secure`/`https` →
`info.device.protocol` → `StreamPlayer.ts`'s `startStreaming()` — not a bug, no change needed there.

**Fourth bug, same method, same "stale state from a reused element" family**: right after the port fix above, the
user tested switching the RTSP URL tab's target IP between two real devices (`.32` then `.40`, both `?device=camera`,
neither URL carrying its own credentials). The first IP correctly triggered the "Credentials required" prompt and
the user typed a username/password; changing only the IP and reconnecting on the same (reused) element then
silently answered `.40` with `.32`'s credentials instead of prompting again — `applySrcAttribute()` never had any
logic to clear `username`/`password` for a `src` that simply omits its own, exactly the same shape of bug as the
`port` one (a value with no explicit override in the new URL just keeps whatever a previous connection left
behind). Fixed by comparing the new `url.hostname` against the element's *current* `hostname` attribute before
overwriting it: if they differ and there *was* a previous hostname (not this element's very first `src`), clear
`username`/`password` first unless the new `src` supplies its own. The `previousHostname === null` guard matters:
without it, a `src` set *after* `username`/`password` had already arrived some other way (the demo page's Player
tab, for instance, assigns them as plain properties before ever touching `src`) would wipe them out on the very
first connect, which would have been a regression in the opposite direction. Verified the logic directly (three
scenarios: fresh element, IP change, same-IP reconnect) via the same plain-Node dry-run technique used for the
device/channel fixes above, rather than fighting jsdom+ESM integration again — much faster and just as conclusive
for pure attribute-derivation logic with no real DOM/network dependency. Doc updated in place again at
`docs/player/01-elements-interface-exceptions.md`'s `applySrcAttribute()` entry (now covers four fixes from one
investigation thread — device, channel, port, credentials — all in the same "resolve explicitly instead of
silently keeping stale state from a reused element" family; worth checking this method for the same pattern again
if another "works once, breaks on the second try" report comes in for the RTSP URL tab).

## nvr-mode `generateRTSPURL()` rewritten to emit real `?query` syntax — a deliberate wire-protocol-format change, not a bug fix, done at the user's explicit request after being warned of the real-device risk

Direct follow-on from the device/channel/port/credentials investigation above: the user asked *why* a
Player-tab-generated `src` like `rtsp://host:4000/LiveChannel/2/media.smp/profile=H264` couldn't just be pasted
into the RTSP URL tab and work — the underlying problem was that `generateRTSPURL()`'s nvr branch never produced
real `?query=value` syntax in the first place, it glued `profile=`/`session=`/`start=`/etc. directly onto the
path string with `/` or `&` chosen ad hoc per field (bare trailing `/` if no session key, otherwise `/session=X`
then `&`-prefixed extras) — not `URLSearchParams`-parseable at all, which is *why* `applySrcAttribute()` could
never read `device`/`profile` back out of its own sibling method's output.

**Before changing it, flagged a real risk the user needed to actually decide on, not one I should default past**:
`generateRTSPURL()`'s return value is not a display string — `play()` assigns it to
`info.media.requestInfo.url`, which `RtspClient.ts` sends verbatim as the literal outgoing RTSP request URI
(`this._request(cmd, requestInfo.url, ...)`). So this wasn't a client-side-only convenience fix like the four
before it — it changes what this player actually sends to **real Hanwha NVR/camera hardware**, which this class
serves in addition to this repo's own demo `src/server` (which only cares about the numeric channel segment and
ignores everything else in the path — confirmed via `rtspFraming.ts`'s `extractChannel()`). No confirmation
either way was found in `docs/player/` that real NVR firmware requires the legacy path-embedded format
specifically, nor that it's safe to change — genuine unknown, not something to guess past. Presented the
tradeoff explicitly (fix `applySrcAttribute()` only — zero wire-risk, vs. also rewrite `generateRTSPURL()` — full
symmetry but real-device risk) via `AskUserQuestion` rather than picking one myself; the user chose the riskier,
fuller fix having been told the risk plainly.

**Implementation**: nvr branch now builds a `queryParams: string[]`, starting with `'device=' + this._deviceType`
(so a self-generated nvr `src` is always unambiguous when re-parsed — no longer relies on
`applySrcAttribute()`'s 'camera' default guessing right), pushes every other piece
(`session`/`start`/`end`/`overlap`/`BestshotFilter`/`substream`/`profile`/`profile_number`/`ProfileUsage`/
`camchannel`/`codec`/`limitWidth`/`limitHeight`/`iframe`) the same way, then joins with exactly one `?` +
`&`-separators at the very end. This incidentally also deletes the whole class of "was this the first param, do
I need a leading `&` or not" bookkeeping the old code had scattered per-field — which was itself part of the
original bug (the no-session-key path left a bare `/` with nothing after it, so the *next* thing appended landed
glued on with no separator at all). Camera mode untouched — its `profile` was already a real path segment,
correctly round-tripped, with none of the nvr branch's `&`-glued extras.

**Verified twice, at two different levels, before calling it done**:
1. Pure logic: simulated `generateRTSPURL()`'s new nvr output for a real channel+profile combination, then fed
   that exact string back through `applySrcAttribute()`'s simulated logic — got back identical
   `device`/`channel`/`profile` state. Full round-trip, no browser/DOM needed for this kind of pure
   string-derivation check.
2. Live, against the real bridge: created a real session on this repo's own `src/server`, then sent a raw
   `DESCRIBE` over a raw WebSocket using the new URI shape (`.../media.smp?device=nvr&profile=H264`) — got a real
   `200 OK` with a full SDP body back from `rtspOverWebSocket/server.ts`/MediaMTX. Confirms the format change
   doesn't break this repo's own bridge (`extractChannel()`/`rewriteRequestUri()` both still resolve the channel
   correctly with a real query string present) — real Hanwha hardware compatibility remains genuinely unverified,
   as disclosed to the user up front.

**Immediately followed by a user request to also keep the *old* format working**: `applySrcAttribute()`'s nvr
branch gained a legacy-fallback pass — every path segment after the channel (skipping `media.smp`/`play.smp`/
`backup.smp`) is split on `&` and each `key=value` pair routed through the exact same
`session`/`start`/`end`/`overlap`/`knownAttributes` handling the real `?query` loop uses, but only for a key the
real query string *didn't* already supply this parse (tracked via a `queryProvidedKeys` set populated while
processing `url.searchParams`) — a legacy path fragment is a best-effort guess, never authoritative over an
explicit `?query` value. This means both `.../media.smp?device=nvr&profile=H264` (new) and
`.../media.smp/profile=H264?device=nvr` (old) now work identically — verified both directly against the same
live session, both `200 OK`. `queryParams` line, `applySrcAttribute()`'s legacy fallback, and both live tests are
documented together in `docs/player/01-elements-interface-exceptions.md`'s `applySrcAttribute()`/`generateRTSPURL()`
entries.

## Fifth bug in `applySrcAttribute()` — same-day regression in the fourth fix itself (`removeAttribute()` vs `setAttribute('', '')` are NOT interchangeable here)

The credentials-clear-on-hostname-change fix (fourth fix, above) used `this.removeAttribute('username')` /
`removeAttribute('password')` to clear stale credentials. This shipped a real regression, caught by the user
testing the exact same two-real-camera-IPs scenario the fix itself was written for
(`rtsp://192.168.x.32/.../media.smp?device=camera` → `rtsp://192.168.x.40/.../media.smp?device=camera`, both
with no credentials in the URL): the *second* connect now threw `RTSPOverWebSocketError` ("username is empty
from input parameter.") from `StreamPlayer.ts`'s `open()`, immediately on `play()`.

Root cause, traced precisely (not just plausible reasoning — simulated the exact conditional both ways before
committing to the fix): `removeAttribute('username')` fires the `'username'` `attributeChangedCallback` case
with `newValue = null`. That case computes `this.info.device.username = this._username ?? undefined` — with
`_username = null`, the `??` operator substitutes `undefined` (it triggers on both `null` and `undefined`, not
just falsy values generally). This produces a state (`info.device.username === undefined`) that is *not* the
same as this element's actual default "no credentials" state, which is `info.device.username: ''` (empty
string) baked into the `info` object literal at construction and never touched if the `username` attribute is
simply never set. `StreamPlayer.ts`'s `open()` checks `typeof info.device.username !== 'undefined'` — `true`
(no throw) for `''`, `false` (throws) for `undefined`. So a *fresh* element with no `username` attribute ever
set connects fine (confirmed throughout this whole investigation), but an element whose `username` attribute
was explicitly *removed* after having been set does not — even though both states read as "no username" at a
glance, only one of them is the specific empty-string representation this class's own precondition check
actually accepts.

Fix: `setAttribute('username', '')` / `setAttribute('password', '')` instead of `removeAttribute()` — produces
`newValue = ''`, so `_username = ''`, so `info.device.username = '' ?? undefined` = `''` (the `??` does *not*
substitute for a non-nullish empty string), matching the safe default exactly. Verified the fix directly by
simulating both code paths (`removeAttribute()`'s `null` vs `setAttribute('', '')`'s `''`) through the identical
`?? undefined` + `typeof !== 'undefined'` logic `StreamPlayer.open()` actually runs — confirmed `null` throws,
`''` doesn't, before touching the real file again.

Lesson worth keeping for next time a "clear this attribute" fix gets written in this class: **`removeAttribute()`
and `setAttribute(name, '')` are not interchangeable whenever the attribute's `attributeChangedCallback` case
uses `?? undefined`/`?? someDefault` on `newValue`** — `removeAttribute()`'s `null` and a real "unset" `undefined`
collapse to the same coalesced value, which may not match whatever this class's *other* code (constructors,
other methods) actually treats as the neutral/default state for that field. Check what the field's own
object-literal default is before picking one over the other; don't assume "clearing" a value always means
`removeAttribute()`.

**Same request also asked for defense-in-depth beyond that one call site**: "username이 비어 있어도 일단 websocket에
접속하고 RTSP의 401 에러를 수신받아 처리하도록 수정이 필요합니다" — even with the `applySrcAttribute()` regression fixed,
the user wanted `StreamPlayer.ts`'s own `open()` precondition relaxed too, not just the one caller that happened
to trip it. `open()` had its own separate `throw ... 0x0402 ('username is empty from input parameter.')` for
`info.device.username === undefined` — a synchronous, hard-fail precondition that's *exactly* the kind of check
`RTSPOverWebSocket.ts`'s own `play()` was already redesigned away from (see this same file's earlier "401 /
credential-retry (recent redesign)" section — `play()` "no longer throws up front for missing username/password
... the actual 0x0403 error now originates deeper, in RtspClient's digest-auth header builder"). `StreamPlayer.open()`
had never gotten the same treatment. Changed it to default `profileInfo.device.username = ''` instead of
throwing — `hostname`/`cameraIp` stay hard requirements (genuinely can't connect without a target host; only
`username` was ever the mismatched-with-the-rest-of-the-codebase check). This is squarely in-line with an
already-established, already-documented architectural direction in this exact codebase, not a novel design
decision — low risk to apply by extension.

## React wrapper (`src/player/react/Player.tsx`) couldn't connect without credentials either — a third code path with the same underlying gap, found by following the same "trace, don't guess" method

After `RTSPOverWebSocket.ts`/`StreamPlayer.ts` were both fixed to accept empty credentials, the user asked to
check `src/player/react` too — a third consumer of the same element, and worth checking precisely *because* it's
a separate code path that could plausibly have its own gap, not because there was any specific symptom reported
yet.

Root cause, different in kind from every fix so far in this thread (not a "stale state" bug — a design default
that stopped fitting once no-auth became a supported case): `Player.tsx`'s `useEffect` branches on `useSunapi =
props.device.useSunapi !== false` — SUNAPI REST login by default unless explicitly opted out. A SUNAPI login
fundamentally needs *something* to authenticate with; with no `username`/`password` at all, `SunapiManager.init()`
can only ever fail, and this component never falls through to the raw-attribute path (`useSunapi: false`'s
branch, which sets real `password`/`autoplay` attributes and lets the element's own
`connectedCallback()`/`updateSunapiManager()` drive things) that would otherwise work fine given the two fixes
above.

**First attempt at the fix was too narrow, and testing against the actual demo page caught it before shipping**:
tried `useSunapi = props.device.useSunapi === true ? true : props.device.useSunapi === false ? false :
hasCredentials` — only override the *default* (unset) case, leaving an *explicit* `useSunapi: true` alone on the
theory that an explicit caller choice should be respected. But re-reading `src/index.html`'s own React panel
connect handler showed `useSunapi: form.useSunapi.checked` — a real boolean from the checkbox's `.checked`
property, **always** explicit, **never** `undefined` (the checkbox defaults to checked, i.e. `true`). So the
"only downgrade the default" version would never actually fire on this repo's own demo page — the exact
UI a report about this would come through. Caught by continuing to trace the *actual call site*, not stopping at
"the component-level fix looks reasonable in isolation." Corrected to `useSunapi = hasCredentials &&
props.device.useSunapi !== false` — no-credentials always wins, full stop, regardless of what the flag says,
since a SUNAPI attempt with zero credentials can never meaningfully succeed no matter how it's requested; an
explicit `useSunapi: true` **with** credentials present is completely unaffected.

Also worth noting since it wasn't obvious going in: `IDevice.username`/`password` (`Constant.ts`) are typed as
required `string`, not `string | undefined` — so this component was never at risk of the `null`-vs-`''`
`removeAttribute()` mixup from the fifth `applySrcAttribute()` bug above; an empty string was already the only
way to express "no credentials" through this component's own prop types, which is exactly the representation
`StreamPlayer.open()`'s fix (fourth entry up) made safe. Doc updated at `docs/player/01-elements-interface-exceptions.md`'s
`Player` (React wrapper) section — both the `useSunapi` derivation and the `useSunapi: false` bullet's
description, since that mode is no longer just a comparison/test path but the one an intentional no-auth
connection now actually goes through.

## Real-camera "1 frame then freeze" bug: Opus audio racing the first video I-frame for `VideoTagPlayer`'s `SourceBuffer` codecs string

Reported live against real Hanwha camera hardware (two cameras, same client code, same profile shape — one
worked fine, one played exactly one video frame then froze forever). The single differentiating fact, given by
the user only after some back-and-forth diagnostic questions: the frozen camera's audio codec was Opus; the
working one's wasn't. Confirmed experimentally (not just by code reading) by having the user reconfigure the
frozen camera's audio to G.711 — the freeze stopped. That confirmation is what turned a plausible-but-unproven
code-reading hypothesis into a confirmed root cause before any fix was written.

**Root cause**: `VideoTagPlayer.ts`'s very first `MediaSource.addSourceBuffer(mimeCodec)` call happens at the
first video I-frame (`onVideoData()`'s `createInitSegment()`), and the `mimeCodec` string's audio half is
`this.opusActive ? 'opus' : 'mp4a.40.2'` — `opusActive` used to default to `false` and only ever get set by a
*real* `onAudioData` → `setAudioInfo()` call. On real hardware, which arrives first — the first video I-frame or
the first audio RTP packet — is a genuine race with no ordering guarantee (this repo's own demo server, by
contrast, apparently tends to deliver video first reliably enough that this race was never seen against it).
When video won the race, the `SourceBuffer` got permanently locked into `'mp4a.40.2'` (MSE forbids changing a
`SourceBuffer`'s codecs string after creation), and the moment the real Opus `onAudioData` call then arrived,
`setAudioInfo()`'s pre-existing (correct, intentional) mismatch guard — added specifically because a prior
remove-and-recreate attempt had wedged the whole `MediaSource`, see that method's comment — silently and
permanently dropped that connection's audio for the rest of the session. The part that wasn't obvious from
reading `setAudioInfo()` alone: this doesn't just mean "no sound." `<video>`'s playable range (`buffered`) for a
multi-track `SourceBuffer` is the *intersection* across all declared tracks — once the audio track stops
receiving samples entirely, the intersection stops advancing even while video segments keep appending
successfully underneath it, which is exactly "renders once, then freezes forever, while RTP keeps arriving"
(confirmed separately via the Statistics panel: the video RTP packet counter kept climbing throughout the
freeze). AAC/G711/G726 were never at risk from this specific bug: all three share the identical `'mp4a.40.2'`
MIME string regardless of arrival order, so `opusActive`'s `false` default already matches them — the race only
exists for the one codec whose correct MIME string differs from the default.

**Fix**: thread the audio codec type down from SDP (`RtpClient.sendSdpInfo()`, which runs once at RTSP `SETUP`
time — well before either the first video or first audio RTP packet, so there's no race at that layer) through a
new `MediaRouter.setAudioCodecHint(codecType)` / `audioCodecHint` field, mirroring the *existing* pattern
already used for the video codec (`MediaRouter.handleVideoData` already sets `player.codec` before calling
`player.init()`, specifically so a player can know its codec before its first data callback — same idea,
applied to audio for the first time). `VideoPlayer.ts` (the shared base class) gained a plain `audioCodecHint`
field; `VideoTagPlayer.init()` now seeds `this.opusActive = this.audioCodecHint === 'OPUS'` before either
`onVideoData`/`onAudioData` can run, so the first `SourceBuffer` is correctly declared regardless of which
media type's RTP happens to arrive first. A second, smaller wrinkle this surfaced: naively pre-seeding
`opusActive` would make the *first real* Opus `setAudioInfo()` call see "no change" (it already matches the
hint) and skip the branch that actually populates `this.audioInfo`'s real `channelCount`/`sampleRate`-derived
fields — fixed with a companion `opusActiveIsHintOnly` flag (true until a real Opus `setAudioInfo()` call
confirms it), added as an extra `switchingCodec` condition scoped to the Opus case only, so AAC/G711/G726's
existing `switchingCodec` behavior is completely unchanged. The original mismatch guard in `setAudioInfo()` is
kept as-is, now only a fallback for a missing/wrong SDP hint rather than the primary defense.

Real camera IPs/credentials from the live report are deliberately not recorded here or anywhere else in this
repo's docs — only the codec/behavior facts, which is all a future fix or regression check would need. Docs
updated: `docs/player/05-video-player-rendering.md` (`VideoPlayer`'s `audioCodecHint` field, `VideoTagPlayer`'s
Structure field list, `init()`, and `setAudioInfo()` entries) and `docs/player/03-mediaSession-core-video.md`
(`RtpClient.sendSdpInfo()`'s per-codec bullets and `MediaRouter.handleVideoData`'s entry).

## Known bug (not yet fixed): `SunapiClient`'s digest-auth retry counter is shared instance state, not per-request

Found while investigating a downstream consumer's (`wisenet-camera-discovery`) real-device bug report: two
concurrent `SunapiManager` calls on the same client instance that both need a *fresh* HTTP Digest challenge (no
cached `authInfo` yet) can race and spuriously fail one of them with `401`.

`src/player/network/http/SunapiClient.ts`: `authInfo` (cached digest challenge: realm/nonce/nc/cnonce) and
`authCount` (line ~147, meant to cap retries to one *per logical request*) are both plain instance fields, shared
across every `.get()`/`.post()` call made through that client — there is no per-request scoping, request queue, or
lock anywhere in `SunapiClient` or `SunapiManager`. The retry flow lives in `send()`'s `case 401` handler
(lines ~592-610): on `401`, `this.authCount += 1`; if now `< 2`, retry the *same logical request* with credentials
built from the challenge; otherwise fail and reset `authCount = 0`. A successful `200` also resets it to `0`
(line ~615).

If two calls (e.g. `getDeviceInfo()` and `getCalendarSearch()`) are fired back-to-back, both without a cached
challenge, both send unauthenticated probes and both get `401` back. Whichever `401` is processed *first*
increments the shared counter to 1, sees `< 2`, and correctly retries with credentials. Whichever is processed
*second* increments it to 2, sees `< 2` is now false, and fails outright — its authenticated retry is never sent.
Which call loses is timing-dependent (an interleaving of two independent request lifecycles), not tied to a
specific endpoint. Once a challenge is cached, later concurrent calls are safe (they attach credentials on the
first attempt; the mutations to `authInfo`'s `nc`/`cnonce` are synchronous/single-threaded, not actually racy) —
so the race window is specifically "two calls both cold at once," not "any two concurrent calls."

**Not fixed here.** The downstream consumer worked around it at their call site (serializing their two
first-request calls so one warms the cache before the other fires) rather than waiting on a fix + republish of
this package. The real fix belongs here: either scope `authCount`/the retry decision per logical request (e.g. a
local variable captured in each `send()` call's own closure instead of `this.authCount`) or serialize/queue
concurrent requests through one `SunapiClient` instance. Worth doing before another consumer hits the same
intermittent failure.

## `SunapiManager` now caches digest challenges across `init()` calls (fixed: redundant OPTIONS/GET pair)

Found while investigating another downstream consumer (`wisenet-camera-discovery`) report: their SUNAPI
requests showed an `OPTIONS` preflight firing twice for what should be one logical `GET`.

Root cause: `SunapiManager.init()` always builds a brand-new `SunapiClient` (see its own doc comment on why —
a legacy quirk that made the "already initialized" branch permanently unreachable, kept as the always-taken
path), which starts with `authInfo: null`. A cold `SunapiClient` needs two real `XMLHttpRequest.send()` calls to
authenticate (unauthenticated probe → `401` → authenticated retry — see `SunapiClient`'s Call Stack in
`docs/player/02-network.md`), and each of those two sends a different non-CORS-safelisted header set
(`XClient`+`Accept` vs. `XClient`+`Accept`+`Authorization`), so the browser preflights each one separately: two
`OPTIONS` + two `GET`s for one logical call. Since `init()` is typically called repeatedly across a UI session
(every reconnect/mode-toggle in `wisenet-camera-discovery`'s case) and discarded the previous instance's
still-valid nonce every time, *every* `init()` paid this cost, not just the first ever one.

Fixed by adding a `SunapiManager.digestCache: Map<string, DigestCache>` keyed by device+user (see
`digestCacheKey()`), plus a new `SunapiClient.seedAuthInfo()`. `init()` seeds the fresh client from the cache
before its `attributes.cgi` GET, and writes back whatever challenge ends up working after success (deletes the
entry on failure). When the camera still accepts the cached nonce, this collapses the exchange to one `OPTIONS`
+ one `GET`; when it doesn't, `SunapiClient`'s ordinary `401` retry recovers exactly as it would for an unseeded
instance — no new failure mode, same worst case as before.

**Known interaction, not addressed here**: this cache is shared/global (static), and `seedAuthInfo()`'s clone
means two concurrent `init()` calls for the *same* device (e.g. two overlapping caller-side init chains, see
`wisenet-camera-discovery`'s own `sunapiInitInFlight` guard for why that can happen) would each seed from the
same cached `nc` and independently increment it, potentially sending the same `nc` value to the device twice —
a narrower variant of the concurrent-`401`-race bug documented just above. Not fixed here since it requires the
*caller* not to fire overlapping `init()`s in the first place (which `wisenet-camera-discovery` already has a
documented, not-yet-ported-here guard for); worth revisiting if a consumer without that guard hits it.

## Mouse-wheel zoom anchored on the wrong point — missing `transform-origin: 0 0` (fixed)

Reported symptom: scrolling over the video anchors zoom near the video's center instead of the mouse cursor,
even though `RTSPOverWebSocket.scrolled()` (`src/player/elements/RTSPOverWebSocket.ts:1071-1106`) explicitly
computes `zoom_target`/`pos` to keep the content point under the cursor fixed across a zoom step.

Root cause: that math is only correct if the CSS `transform: translate(...) scale(...)` applied in `update()`
(`:1108-1112`) scales the wrapper element from its top-left corner. `ensureRTSPOverWebSocketWrapper()`
(`:2337-2345`) creates that wrapper `<div>` without ever setting `transform-origin`, so it kept CSS's default
`50% 50%` (center) origin. With a center origin, the actual rendered transform is
`pos + scale*point + (1-scale)*center` — an extra `(1-scale)*center` offset `scrolled()` never accounted for —
so the zoom visibly pivots toward/away from the element's center rather than the cursor, worse the further the
cursor is from center.

Fixed by adding `transform-origin: 0 0;` to the wrapper's `cssText` in `ensureRTSPOverWebSocketWrapper()`, which
makes the DOM match the assumption `scrolled()`'s math already made. See
`docs/player/01-elements-interface-exceptions.md`'s "Geometry / interaction helpers" section for the full
derivation.

## `statistics` toggle-off required two calls to actually hide the panel — inverted boolean logic in `attributeChangedCallback` (fixed)

Reported symptom: turning `statistics` off (via the `statistics` property setter, or by removing/setting the
attribute) didn't hide the panel on the first try — it took toggling off twice before it actually disappeared.

Root cause: `attributeChangedCallback`'s `'statistics'` case (`src/player/elements/RTSPOverWebSocket.ts:542-552`)
computed `this._statistics = newValue !== 'false'` — every sibling boolean attribute (`controls`, `secure`/
`https`, `network`, `usesubstream`) instead uses `newValue === 'true' || newValue === ''`, which correctly treats
a *removed* attribute (`newValue === null`) as off. `statistics`'s inverted check treated attribute-absent as
*on*. `statisticsDiv()`'s off-path (`:2865-2877`) tears down the built DOM and then calls
`this.removeAttribute('statistics')` — which synchronously re-fires `attributeChangedCallback` with
`newValue = null`. With the old logic that flipped `_statistics` back to `true` and called `statisticsDiv()`
again, which rebuilt the very panel it had just removed (since `statisticsElement` was already null by that
point, the "already built" early-return didn't apply). So a single toggle-off left the panel rebuilt and visible;
only a second call actually hid it, because by then the attribute was already absent, so `removeAttribute()` was
a no-op and didn't re-fire the callback a second time.

Fixed by changing the case to `newValue === 'true' || newValue === ''`, matching the sibling convention. See
`docs/player/01-elements-interface-exceptions.md`'s `attributeChangedCallback` bullet for the full trace.

## Player build shipped with no sourcemaps — browser debugger only showed bundled/minified JS (fixed)

Reported symptom: after the TypeScript → JS build, the browser's DevTools debugger could only step through the
bundled (and, for `build:player`, minified) `.js` output — no way to set breakpoints in or inspect the original
`.ts` sources for `src/player`.

Root cause: none of the three Vite lib configs (`src/player/vite.config.ts`, `vite.react.config.ts`,
`vite.react-lib.config.ts`) set `build.sourcemap`, so Vite/Rollup never emitted `.js.map` files — even though
`scripts/serve-dist.js` already had `.map` registered in its `MIME_TYPES` table, ready to serve them.

Fixed by adding `sourcemap: true` to all three configs' `build` blocks — `npm run build:player` (the normal,
minified production build) now also emits `.js.map` next to every chunk, including the auto-detected Worker
chunks (`zipWorker`, `decoderWorker`, etc.). A minified bundle with a sourcemap is enough for DevTools to display
and step through the original `.ts` — no need to disable minification for that alone.

Also added `npm run build:player:dev`, which runs the same three `vite build` invocations with `--mode
development`. All three configs were converted from `defineConfig({...})` to the functional form
`defineConfig(({ mode }) => ({...}))` so they can read `mode` and set `minify: mode !== 'development'` — the only
difference between the two build scripts is minification; sourcemaps are unconditional in both. Use
`build:player:dev` when unminified, fully readable output is preferable (e.g. inspecting a Worker chunk's
generated code directly) rather than relying on sourcemap-mapped minified output.

Deliberately did **not** make `vite.react.config.ts`'s `process.env.NODE_ENV` define mode-dependent (it stays
hardcoded to `'production'` in both build scripts) — that also gates React's own internal dev-only warning code
paths, which is a separate concern from TS/JS debuggability and would change React's runtime behavior between the
two build scripts, not just its readability.

## Camera-device drag-seek landed on the wrong time — double GMT application plus a stale/wrong-format `rangeClock` (three related fixes, found live)

Reported symptom: dragging the playback timeline on a **camera** device seeked to the wrong time (hours off,
sometimes the wrong calendar day) or didn't move at all/reverted to the current position.

Three real bugs, all in the camera-only code paths (nvr's own GMT handling was never touched and is confirmed
correct/unchanged throughout):

1. **`generateRTSPURL()`'s camera/`playback` sub-case** (`src/player/elements/RTSPOverWebSocket.ts:4658-4674`) —
   `strStart` used to add `this.GMT * 3600 * 1000` on top of `this.seekingTime` whenever `this.GMT` was set (true
   for essentially every camera device — `device.ts` parses the camera's own `TimeZoneIndex` into `player.GMT`
   right after connecting). But `seekingTime` is already the target wall-clock instant, the same convention this
   exact block's neighboring `endTime`/`_currentTimestamp` handling already uses with no GMT adjustment of its
   own — adding GMT again double-counted the offset. Confirmed live: dragging to `16:31:28` under KST (+9)
   produced a URL start of `20260902013312` (next calendar day) instead of `20260901163128`.
2. **`seeking()`'s camera branch** (`:5564-5596`) used to only recompute `rangeClock` when `_useIso` was truthy
   (never set by this app's caller) — so `rangeClock` silently kept whatever stale value `speed()`'s camera
   branch had just written from the *old* `currentTimestamp`, and every drag-seek sent `Range: clock=<current
   position>-`, i.e. "resume where you already are," regardless of where the marker was dropped.
3. **Immediate follow-up to fixing (2)**: the naive fix kept `seekingTime`'s trailing `Z` (RFC 2326 `utc-time`
   grammar, matching the nvr branch right below it), but real cameras stopped playback outright on every seek
   once that shipped. Every other camera-bound clock value in this class (`generateRTSPURL()`'s own
   `strStart`/`strEnd`, `speed()`'s camera branch) strips `Z` — cameras use it for their proprietary
   `samsung-replay-timezone` RTSP extension, and only nvr's `onvif-replay` extension expects a kept `Z`. Cameras
   apparently reject/ignore a Range header in a format their own extension doesn't expect rather than degrading
   gracefully. Fixed by stripping `Z` in `seeking()`'s camera branch too, matching the rest of the camera paths.

Device-type branching for all three was **already structurally in place** before this fix (both
`generateRTSPURL()` and `seeking()` have always had separate top-level `camera` vs `nvr` branches) — no new
branching was needed, only correcting what the existing camera branches computed. See
`docs/player/01-elements-interface-exceptions.md`'s `generateRTSPURL()`/`seeking()` bullets for the full
line-referenced trace.

## Stop button didn't actually stop `<video>` playback — `startTime` setter rejected `null`, silently aborting the disconnect callback chain (fixed, plus temporary debug instrumentation)

Reported symptom (live-device investigation, 2026-09-01): clicking Stop during playback sent a real TEARDOWN
and got a real RTSP response, but the local `<video>` element kept looping whatever was already buffered —
`VideoTagPlayer.close()` never actually ran.

Root cause chain, traced with `console.log`s added across the whole teardown path:
1. The demo page's `videoControl.ts` `onstatechange()` `STOPPED` branch calls `player.startTime = null` to
   reset a finished playback's stale range.
2. `RTSPOverWebSocket`'s `startTime` setter (`src/player/elements/RTSPOverWebSocket.ts:1428-1470`) used to
   reject `null` unconditionally (`typeof v !== 'string'` throws for `null`) — unlike `endTime`'s setter right
   below it, which has always accepted `null` for exactly this reset case.
3. That setter call happens synchronously inside a `dispatchEvent` chain invoked from
   `RtspClient.connectionCbFunc()`. The thrown `RTSPOverWebSocketError` unwound back up through
   `connectionCbFunc()`, previously caught by a silent `catch { }` (legacy: swallowed after a
   `console.error`-only log) — so it aborted the rest of `connectionCbFunc()` with no visible trace, including
   the part that fires `responseDisconnectCallback`.
4. `StreamPlayer.close()`'s `Disconnect()` callback depends on `responseDisconnectCallback` firing to call
   `mediaRouter.terminate()` — which is what actually calls `VideoTagPlayer.close()` (pauses the `<video>` tag,
   tears down MSE). Since that never fired, the `<video>` element was never told to stop.

Fixed by widening `startTime`'s type to `string | null | undefined` and allowing `null` through both the type
check and the ISO-format regex check, matching `endTime`'s existing behavior.

**Temporary diagnostic `console.log`s were added and left in place** (not yet stripped, as of this writing) at:
`StreamPlayer.close()`, `RtspClient.ts`'s `RtspResponseHandler`/`connectionCbFunc()`/`Disconnect()`/
`clearTransport()`, `VideoTagPlayer.close()`, and `generateRTSPURL()`'s camera/nvr `playback` branches (the
latter logging `startTime`/`endTime`/`seekingTime` for a related, separate ongoing playback-seek investigation).
`connectionCbFunc()`'s catch block also now logs the caught error via `console.error` instead of silently
swallowing it (same swallow-and-continue behavior otherwise — this is what surfaced the `startTime` bug above).
**These are intentionally left in for an active live-device debugging session** — don't assume they're
permanent/intentional production logging if found later; strip them once the investigation concludes.

## `#speed` never reflected a device-corrected RTSP `Scale` (new feature, planned via EnterPlanMode)

Reported directly by the user with a real RTSP transcript, 2026-09-01: requesting `0.75x` playback
speed sent `Scale: 0.75` in the `PLAY` request, but the device's `200 OK` response echoed back
`Scale: 1` — it had clamped/rejected the requested speed and applied a different one instead. Nothing
in this codebase parsed a `Scale` header off an incoming RTSP response at all (grep-confirmed: `Scale`
only ever appeared in *outgoing* request-building code across `RtspClient.ts`) — the app's `#speed`
dropdown and this element's own `playSpeed` getter both kept reporting the requested value forever,
a real, silent desync from what the device was actually doing.

Fix, spanning both the RTSP response layer and the element's own speed state:
- `RtspClient.ts`'s `parseRtspResponse()` gained `Scale` parsing (`RtspResponseData.Scale`), same
  pattern as the neighboring `Session`/`Transport`/`RTP-Info` branches. Threaded through
  `RtspClientErrorEvent.scale` into the three `RtspResponseHandler()` branches that represent a
  genuine `PLAY`-method response ("RTSP Play Streaming" / "RTSP Seek Streaming", which already
  covered seek/speed/forward/backward uniformly / "RTSP Resume Streaming") — deliberately NOT the
  `PAUSE`-method branch.
- `RTSPOverWebSocket.ts`: the numeric-value -> named-speed-entry `switch` previously inline in
  `set playSpeed(v)` was extracted into `private resolvePlaySpeedEntry(v)` (both documented legacy
  truncation quirks — the `-0.125x`/`0.125x` -> `0.12` typo — preserved verbatim, not "fixed" while
  touching this code). `onRTSPOverWebSocketError()`'s `'0x0000'` case now calls it directly to
  self-correct `_playSpeed` whenever `error.scale` is present and differs from the current value —
  deliberately bypassing the public `playSpeed` setter, which calls `speed()` and would re-send a
  request for every device response, looping forever. Dispatches a new `changespeed` custom element
  event (`{ speed: this._playSpeed.value }`), matching the existing `change<Property>` pattern this
  class already uses for `changetimezone`/`changeport`/etc.
- `wisenet-camera-discovery` (the consumer, not this repo) adds the listener side —
  `onchangespeed()` in its `playback.ts`, syncing `#speed`'s displayed value.

Planned via `EnterPlanMode` before implementation (the user explicitly asked for a plan first) —
research covered the full response-parsing/self-correction/event-dispatch chain across both repos
before any code was written; see `wisenet-camera-discovery`'s own `MEMORY.md` for the consumer side
and `docs/window-ui/SRS.md` FR-7.5 v2.23 there.

## Device-clamped playback speed now self-corrects `playSpeed` instead of drifting silently (real feature/bug fix, found live)

Reported live via a real RTSP transcript: requesting an unsupported `Scale` (e.g. `0.75x` on a camera that only
supports whole-number playback speeds) got a response where the device silently applied a different Scale than
requested, but `RTSPOverWebSocket.playSpeed` kept reporting the originally-requested value — the element's own
state drifted out of sync with what the device was actually doing.

Fix, split across two files:
- `RtspClient.ts`'s `parseRtspResponse()` now parses a PLAY/SEEK/RESUME response's `Scale:` header into
  `RtspResponseData.Scale` (`:820-821`), threaded through as `RtspClientErrorEvent.scale` on the PLAY/SEEK/RESUME
  error-dispatch sites in `RtspResponseHandler()`.
- `RTSPOverWebSocket.onRTSPOverWebSocketError()`'s `0x0000` case self-corrects `_playSpeed` from `error.scale`
  when present and different from the current value — via a new private `resolvePlaySpeedEntry(v)` (the
  numeric-value → named-speed-entry lookup extracted verbatim from the `playSpeed` setter's old inline `switch`,
  legacy truncation quirks unchanged), assigned **directly to `_playSpeed`**, not through the public `playSpeed`
  setter. This distinction is load-bearing: the public setter also calls `speed()` to send a new request when
  playing, which here would just re-request the same already-rejected `Scale` the device just corrected away
  from, looping forever. Dispatches a `'changespeed'` event after the direct correction so callers still observe
  it.

See `docs/player/01-elements-interface-exceptions.md`'s `onRTSPOverWebSocketError()` bullet and
`docs/player/02-network.md`'s `parseRtspResponse()` bullet for the full line-referenced trace.

## First `forward()`/`backward()` click on a camera got RTSP `457 Invalid Range` and killed the connection — stale `scale = 0.0` bled into `seeking()` (fixed, found live via a raw RTSP trace)

Reported symptom (from `wisenet-camera-discovery`, whose window UI had just wired its `#forward`/`#backward`
buttons to this element's `forward()`/`backward()` for the first time — no caller had ever exercised these
methods against real hardware before): clicking Forward/Backward during camera playback produced no video at
all. The browser console showed a `close()` → `Disconnect()` → full reconnect (fresh `OPTIONS`/`DESCRIBE`/
`SETUP`) loop, retrying identically and never succeeding.

Root cause, found by asking the reporter to open the UI's own RTSP-traffic panel and capture the raw request/
response text (not by guessing from the console trace alone): the first `forward()`/`backward()` click on a
camera doesn't send `forward()`'s/`backward()`'s own PLAY at all. `MediaSession/MediaRouter.ts`'s
`sendCommandData('forward'/'backward', ...)` only calls `player.forward()`/`.backward()` (the canvas renderer's
real per-frame step) once its local frame buffer is primed (`stepFlag === true`); on the very first call
(`stepFlag === false`) it instead calls `stepRequest()`, whose `'request'` callback
(`onRTSPOverWebSocketStep()` in this file) calls `seeking()` to prime that buffer via a small backward re-seek.

`forward()`/`backward()` each set `this.info.media.requestInfo.scale = 0.0` for their **own** eventual PLAY —
tagged with a `'forward'`/`'backward'` direction hint so `RtspClient.ts`'s `toStringExtensionScale()` serializes
it as the camera-recognized `Scale: +0.00`/`Scale: -0.00` (`:729-736`). But `seeking()` never touched
`requestInfo.scale` at all, so that `0.0` was still sitting there when `stepRequest()`'s fallback called
`seeking()` instead — and `seeking()`'s own `scaleHeaderOrDefault()` call passes no direction hint, so the same
`0.0` serialized as a bare, unsigned `Scale: 0.00`. Confirmed directly in the captured trace: the failing PLAY
had `Rate-Control: yes` / `Scale: 0.00` / `Range: clock=...` and, tellingly, **no** `Immediate: yes` — proof it
was `seeking()`'s request (`needToImmediate = false`), not `forward()`'s own (`needToImmediate = true`). Real
hardware rejected the unsigned `Scale: 0.00` + clock Range combination with `457 Invalid Range`, and the client
tore the connection down and retried the identical broken sequence every time.

Fix: `seeking()` now unconditionally resets `requestInfo.scale = 1` up front, before either its `INSTANTPLAYBACK`
or camera/nvr branch — it's always a plain "jump to this time, keep playing at normal speed" operation and must
never depend on whatever `scale` some earlier, unrelated request (`forward()`/`backward()`/`speed()`) left
behind on the shared `requestInfo` object. This is the same class of bug as the two `seeking()` fixes documented
above (a stale field on the shared `info.media.requestInfo` object read by a caller that assumed it owned that
field) — `scale` simply hadn't been hit by it yet because nothing had ever called `forward()`/`backward()` for
real before.

See `docs/player/01-elements-interface-exceptions.md`'s `seeking()` bullet for the full line-referenced trace.

## TEARDOWN's belt-and-suspenders disconnect trigger raced the real response (fixed)

Found live (2026-09-02, wisenet-camera-discovery playback Stop button): the RTSP wire log sometimes showed a
`TEARDOWN` request with no `200 OK` ever logged for it before the connection dropped — intermittent, not every
time. Root cause in `RtspClient.ts`'s `_send()`: right after sending TEARDOWN, it armed a `setInterval` polling
every **500ms** that force-called `clearTransport()` (which synchronously disconnects the transport) as soon as
`currentState === 'Playing' && nextState === 'Teardown'` was true — with no check for whether the real response
had actually arrived yet. Normally the response arrives well inside 500ms and `RtspResponseHandler`'s own
Playing+Teardown branch (`handleResponse200`) wins the race, calling `clearTransport()` first. But when the
camera's TEARDOWN response is merely slow (observed on recording/playback sessions specifically, not live) rather
than absent, the poll's first tick fires anyway and tears the transport down before the in-flight `200 OK` can be
processed — a real reply from the camera, silently discarded by the client's own timing.

Fix: replaced the repeating 500ms poll with a single 5s `setTimeout` (`teardownWatchdogHandler`), and
`clearTransport()` now unconditionally cancels it on entry — from whichever path reaches `clearTransport()` first
(the response-driven path, or the fallback timer itself), so the loser of the race never fires. 5s was picked to
comfortably clear a slow-but-real response while still being a meaningfully bounded fallback for a response that
truly never arrives (dropped packet, server hang) — the original intent of the timer, preserved, just no longer
trigger-happy. See `docs/player/02-network.md`'s `_send()`/`clearTransport()` bullets and History table for the
line-referenced detail.

## `#renderer_type` "canvas" silently ignored for H265 cameras — `defaultVideoTagMode` only checked on the H264 side of `selectVideoPlayer`'s MSE-supported branch (fixed)

Reported symptom: selecting `#renderer_type` "canvas" (the caller-facing `wisenet-camera-discovery` control that sets
`RTSPOverWebSocket.type` → `MediaRouter.defaultVideoTagMode` via a `'changeVideoMode'` worker command) had no effect
— the player kept rendering through a `<video>` tag regardless.

Root cause: `MediaRouter.ts`'s `selectVideoPlayer()` (`:1420-1526`) picks `tagMode` per codec. Its
`case 'H264': case 'H265':` block branches on whether the browser's `MediaSource.isTypeSupported()` accepts the
negotiated codec's mime type (true on essentially any modern Chrome/Edge with hardware HEVC decode). Inside that
`if (mediaSourceIsTypeSupported)` branch, `defaultVideoTagMode` used to only be read `if (codecType === 'H264')`
— H265 fell straight to an unconditional `else { this.tagMode = 'video'; }`, never even looking at
`defaultVideoTagMode`. `docs/player/03-mediaSession-core-video.md`'s `selectVideoPlayer` entry already *documented*
`defaultVideoTagMode` as taking priority "on both sides of the MSE-support check" (written when the no-MSE-support
branch was fixed to honor it for both codecs, 2026-08-26) — that claim was simply never true for this specific
combination (MSE-supported + H265), a doc/code mismatch that went unnoticed until a real camera (which negotiates
H265 as its primary track) hit it.

Fix, two parts (the second found immediately after the first, via the same user's own read of the diff):
1. Moved the `defaultVideoTagMode !== null` check to wrap both codec cases (matching the no-MSE-support branch's
   existing shape just below it), so an explicit override is honored for H265 too.
2. With no override, H265 still unconditionally got `'video'` — no principled reason for that asymmetry (the
   no-MSE-support branch already lets H265 reach `'canvas'`, gated only by SPS profile being `'Main'`, a
   decode-capability check that doesn't apply to this branch's own MSE-native decode path). Folded H265 into
   H264's existing `deviceType === 'nvr'`/size (`LIMIT_SIZE[playMode]`) auto-detect heuristic instead of keeping a
   separate `codecType === 'H264'` guard — inside this `case 'H264': case 'H265':` block, that guard's `else`
   could only ever mean "codecType is H265" anyway, a tautological condition that was hiding what was actually an
   unprincipled codec-specific carve-out.

See `docs/player/03-mediaSession-core-video.md`'s `selectVideoPlayer` bullet and History table for the
line-referenced detail.

## `forward()` computed a *camera* device's current time from GMT-adjusted `_localTimestamp` instead of `currentTimestamp` (fixed, found live)

Found by the user while reading `forward()`'s source (not a reported runtime symptom): its non-seeking-time
`currentDateTime` computation (`:5403-5411`) checked `this.GMT` before even knowing `_deviceType` —

```ts
if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
  currentDateTime = new Date(this._localTimestamp as string);
} else {
  currentDateTime = new Date(this.currentTimestamp as string);
}
```

GMT/`_localTimestamp` substitution is an **nvr-only** concept everywhere else in this class — `seeking()`'s own
camera branch (see the fix above) never touches `GMT` at all, always using `currentTimestamp` (or `seekingTime`)
directly, precisely because `device.ts` parses a *camera's* own `TimeZoneIndex` into `player.GMT` too, not just
nvr's, so a plain `typeof this.GMT !== 'undefined'` check can't distinguish "this is an nvr, adjust for its GMT"
from "this happens to be a camera that also reports a GMT." Fixed by gating on `this._deviceType === 'nvr'`
first, matching `seeking()`'s existing split. Note this only affects the *computed* `isoTimeString`/
`currentDateTime`, which (like the rest of `forward()`'s non-nvr branch) camera devices never actually send in
their outgoing request (`rangeClock` stays untouched, "legacy: no-op", for camera) — so this bug was invisible
in real RTSP traffic and only surfaced by inspecting the source directly (and, incidentally, in this session's
newly-added `console.log` tracing of `isoTimeString`, added in the same change below). `backward()`'s equivalent
block never had this GMT check to begin with, so needed no corresponding fix.

Also added (at the user's own request, to keep verifying future fixes in this area against real hardware): a
`console.log` in both `forward()` and `backward()`, right before `player.control(info)`, dumping
`deviceType`/`currentTimestamp`/`localTimestamp`/`isoTimeString`/`rangeClock`/`scale`/the final `url`.

See `docs/player/01-elements-interface-exceptions.md`'s `forward()`/`backward()`/`seeking()` bullet and History
table for the line-referenced detail.

## `forward()`/`backward()`'s first-click buffer-priming re-seek landed ~9 hours off under KST — local-timezone formatting fed into a UTC-labeled camera clock string (fixed, found live via a raw RTSP trace)

Reported symptom, with a full raw RTSP capture: after the `seeking()`-`scale`-reset fix above landed, the very
next real-camera test of `forward()`/`backward()` still failed with `457 Invalid Range` on the *reconnect's*
initial `PLAY` (not the seek itself) — `Range: clock=20260902043459-` against a `currentTimestamp` around
`19:35:...`, an almost-exactly-9-hour gap (this machine's own KST, UTC+9, offset).

Root cause: `onRTSPOverWebSocketStep('request')` (the `stepRequest()` fallback `forward()`/`backward()` route
through on their first click per device, before a local frame buffer is primed — see the entry above) computes
its `-2000ms` re-seek target and formats it with `util/dateFormat.ts`'s `toYYYYMMDDHHMMSS()`:

```ts
export function toYYYYMMDDHHMMSS(date: Date): string {
  return String(date.getFullYear()) + pad2(date.getMonth() + 1) + pad2(date.getDate()) + pad2(date.getHours()) + pad2(date.getMinutes()) + pad2(date.getSeconds());
}
```

That function's own doc comment is explicit: it formats in the **local** timezone, ported deliberately from the
legacy player's `Date.prototype` patch, with no GMT/offset correction — a genuinely intentional, documented
behavior for whatever it was originally built for, not a bug in the shared utility itself. But every
camera-bound clock string this class builds *elsewhere* represents a UTC-labeled instant as UTC-labeled digits
(stripped from a `.toISOString()` call, e.g. `seeking()`'s own camera branch just above, `generateRTSPURL()`'s
`strStart`/`strEnd`). Feeding a UTC-internal `Date` through `toYYYYMMDDHHMMSS()`'s local getters produced digits
shifted by this machine's own UTC offset before the string ever reached `seeking()`'s already-correct stripping
logic — under KST that's +9 hours, exactly matching the captured trace. The camera rejected the resulting
clearly-implausible Range as invalid, tearing the connection down with no video ever playing. Compounding it:
`play()`'s own camera branch never sets `requestInfo.rangeClock` at all ("legacy: no-op" — untouched, correctly,
by this fix), so the same wrong value could persist and resurface on a subsequent reconnect's fresh `PLAY` too,
which is the specific request the captured trace showed failing.

Fixed at the call site, not in `toYYYYMMDDHHMMSS()` itself (its local-timezone contract stays intentional for any
other caller): `onRTSPOverWebSocketStep('request')` now builds `_seekingTime` as
`targetDateTime.toISOString().split('.')[0] + 'Z'` — the same shape (`'...T...Z'`, no milliseconds) the
already-working `onCustomTimeSeek()` (this repo's own caller in `wisenet-camera-discovery`) uses for its
`seekingTime` assignments, so it lands in `seeking()`'s existing camera-branch stripping logic in the exact form
that logic already handles correctly, rather than introducing yet another ad hoc format. Removed the now-unused
`toYYYYMMDDHHMMSS` import from `RTSPOverWebSocket.ts`.

See `docs/player/01-elements-interface-exceptions.md`'s `onRTSPOverWebSocketStep` bullet and History table for
the line-referenced detail.

## A stuck `_seekingTime` from one interrupted `seeking()` call silently corrupted the start time of every *later, unrelated* camera playback search (fixed)

Reported symptom: after the UTC fix above landed, the very next real-camera test (a fresh Selected Time search,
`06:07:31`–`06:11:32`, nothing to do with `forward()`/`backward()`) produced a playback URL starting at
`2026-09-01T21:07:31` instead — the previous evening, ~9 hours before the requested start, with the *end* time
(`06:11:32`) correct. Requested by the user: audit every time-handling path in `play()`/`seeking()`/
`forward()`/`backward()`/`pause()`/`resume()`/`speed()`, not just the one function just touched.

Root cause, unrelated to the UTC-vs-local fix above (this bug predates it — the same failure mode could already
happen from *any* exception mid-`seeking()`, on any earlier call): `seeking()` used to clear `_seekingTime` only
at the very end of the method, *after* `generateRTSPURL()`/`player.control()` had already run. Any exception
thrown in between left it stuck at whatever value it held. `generateRTSPURL()`'s camera-playback branch always
prioritizes `this.seekingTime` over `_currentTimestamp`/`startTime` when it's non-null — so a value stuck from
one earlier, interrupted seek (most likely the evening-before `forward()`/`backward()` test session, itself
prone to interruption via the connection-teardown/reconnect cycles documented in the entries above) kept
silently overriding the start time of every *subsequent, otherwise-correctly-configured* `play()`/`resume()`/
`seeking()` call — including completely unrelated future searches — until the app happened to be reloaded or
some other path incidentally cleared it.

Fixed by wrapping `seeking()`'s entire body (after the two precondition checks) in `try { ... } finally {
this._seekingTime = null; }`, guaranteeing the reset on every path out of the method, success or failure — not
just the success path that happened to reach the old clear site.

See `docs/player/01-elements-interface-exceptions.md`'s `seeking()` bullet and History table for the
line-referenced detail.

## `_localTimestamp` was never actually GMT-shifted — silently identical to `_currentTimestamp`, breaking every nvr branch that subtracts GMT back off it (fixed)

Found by the user, who stated this class's own contract precisely and asked whether `generateRTSPURL()`'s
camera/nvr handling was correct against it: `currentTimestamp` represents GMT-0/UTC; `_localTimestamp`
represents that *same instant, shifted to the device's own local wall clock*. Checking `onRTSPOverWebSocketTimestamp()`
against that contract turned up a real, previously-undiscovered bug with wide blast radius:

```ts
const curDate = new Date(timestamp.timestamp * 1000 + timestamp.timestamp_usec);
this._currentTimestamp = curDate.toISOString();          // correct: GMT-0/UTC

let localTimestamp: Date | undefined;
if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
  timestamp.timezone = this.GMT * 60;
  this._localTimestamp = curDate.toISOString();           // BUG: no offset applied at all
}

if (timestamp.timezone !== null && timestamp.timezone !== undefined) {
  this.timezone_offset = timestamp.timezone / 60;
  localTimestamp = new Date(curDate.valueOf() + this.timezone_offset * 3600 * 1000);  // correct value, but a DIFFERENT (local, lowercase) variable
}
```

`this._localTimestamp` was assigned the exact same unshifted `curDate.toISOString()` as `_currentTimestamp` —
always byte-identical to it, regardless of `GMT`. A few lines below, the *correctly* GMT-shifted value was
computed as `localTimestamp` (a local variable, easy to conflate with the instance field at a glance since only
an underscore and a `this.` distinguish them), but that was only ever consumed by the dispatched `timestamp`
event's `local` field and a debug `timestampElement` display — nothing wrote it back to `this._localTimestamp`.

Every nvr branch across this class that reads `this._localTimestamp` — `pause()`, `resume()`, `speed()`,
`forward()`, `backward()`, all documented in the entries above — does `new Date(this._localTimestamp).getTime()
- timezone` (where `timezone = this.GMT * 3600 * 1000`), i.e. "this is already shifted forward by GMT, subtract
it back off to recover true UTC for the outgoing `rangeClock`." With `_localTimestamp` never actually shifted
forward in the first place, that subtraction didn't recover true UTC — it moved the value an *additional* GMT
offset away from correct, in the opposite direction from what every one of those call sites intended. This bug
predates every fix in this file's history above; those all happened to land on camera-only code paths (where
`_localTimestamp` is barely used) or on `forward()`'s specific camera-vs-nvr gating bug, so this deeper,
nvr-wide issue went unnoticed until the user asked the precise question that exposed it.

Fixed by writing the already-computed, correctly-shifted `localTimestamp` back to `this._localTimestamp`
(instead of the unshifted `curDate` copy), still gated on `GMT` being explicitly set to match the original
guard's intent. The dispatched event and debug display are unaffected — they already used the correct local
variable.

See `docs/player/01-elements-interface-exceptions.md`'s `onRTSPOverWebSocketTimestamp` bullet and History table
for the line-referenced detail.

## `generateRTSPURL()`'s nvr URL-path `timezone` variable was dead code, not a bug — confirmed correct, then cleaned up

The user asked whether `generateRTSPURL()`'s nvr `playback`/`backup` `strStart`/`strEnd` construction (the two
branches gated on `typeof this.GMT !== 'undefined'`) was correct. It computed `const timezone = this.GMT * 3600 *
1000` and then explicitly discarded it (`void timezone;`) without ever applying it to `strStart`/`strEnd` — both
branches (GMT set or not) end up producing an unshifted value from `this.startTime`/`this.endTime`. Confirmed
this is actually correct, not a bug: `startTime`/`endTime` digits already represent the intended wall-clock
instant (the same "digits ARE the local time, `Z` is just a label" convention `seekingTime` uses throughout this
class, e.g. the camera drag-seek fixes above) — applying `timezone` here would reintroduce the exact
double-GMT-application bug already fixed elsewhere in this file (see "Camera-device drag-seek landed on the
wrong time" above), just on the nvr URL-path side instead of the camera `rangeClock` side. The `T`/trailing `Z`
staying in the output (unlike camera's own `strStart`/`strEnd`, which strip both) is also correct as-is — nvr's
`onvif-replay` RTSP extension expects that literal format, unlike camera's proprietary
`samsung-replay-timezone` one.

The dead `timezone` computation was very likely left over from whatever earlier fix removed its application —
same shape as this file's other "compute, then apply, found live to double-shift, remove the apply" fixes, just
missing its own final cleanup step. Removed at the user's request once confirmed harmless; no behavior change.

See `docs/player/01-elements-interface-exceptions.md`'s `generateRTSPURL()`-related History entries for the
line-referenced detail.

## `_useIso`/`useIsoTimeFormat` removed entirely — its `true` state was a dead camera TODO stub, and its only real nvr effect had no reason to be configurable

The user asked, while reviewing every `rangeClock`/`generateRTSPURL()` site across `play()`/`pause()`/
`resume()`/`speed()`/`forward()`/`backward()`/`seeking()`/`startBackup()` for possible consolidation,
whether `_useIso` was actually necessary. Re-reading all nine sites that branched on it (`generateRTSPURL()`'s
camera `playback`/`backup` branches, its nvr no-GMT `strStart`/`strEnd`, and the no-GMT branch of every
trick-play method above) found:

- **Camera**: `_useIso === true` was a literal `// TODO: camera iso time style generate (legacy:
  unimplemented)` no-op in both of `generateRTSPURL()`'s camera branches — checking it produced a URL
  with **no start/end embedded in the path at all**. `seeking()`'s own camera branch had already been
  fixed earlier this session to ignore `_useIso` entirely (always recomputes from `seekingTime`), so by
  this point the flag was actively harmful in the one place a caller could still reach it, and simply
  inert everywhere else for camera.
- **nvr**: contrary to an initial (incorrect) assumption made partway through this same review, `Z` is
  present in the output regardless of `_useIso` — neither the `true` nor `false` shape strips it, since
  the source value already ends in `Z` and neither regex chain touches that character. The *only* real
  difference was whether the milliseconds fraction survived (`true` dropped it via `.split('.')[0]`,
  `false` kept it) — a distinction with no known real-device rationale; the RFC 2326 `utc-time` grammar's
  fraction is optional, and no RTSP trace captured this session (from either camera or nvr) ever showed
  or needed one.

Decision, made with the user: delete `_useIso` and its public `useIsoTimeFormat` accessor entirely, and
make every one of its nine branch sites unconditionally behave the way `true` already did — the real
`generateRTSPURL()` camera implementation (not the TODO stub) and the fraction-dropping nvr shape,
everywhere. `GMT`-present branches (a completely separate axis — `GMT` performs a real timezone
subtraction and always adds `Z`; `_useIso` never did any numeric conversion, only ever affected fraction
presence) are untouched.

`pause()`'s `.slice(0, 16)` (vs `20` everywhere else) and `startBackup()`'s already-byte-identical
`true`/`false` branches (a pre-existing dead-branch duplication, found the same session) were left as
found — real, separate inconsistencies, not part of this specific change's scope.

The consuming app's `#iso_date_time_checkbox` (`wisenet-camera-discovery`, added for FR-7.7.1 to work
around what turned out to be a *different*, already-fixed bug in this same file) is removed in the same
change — see that repo's own `MEMORY.md`.

See `docs/player/01-elements-interface-exceptions.md`'s Method Analysis bullets and History table for
the line-referenced detail.

## `GMT` now unconditionally defaults to `0` — every "GMT unset" fallback became a throw instead of silently different math

Following on directly from removing `_useIso` above, the user asked for `GMT` itself to stop being able to
represent "unknown" (`null`) at all: it should unconditionally default to `0` (UTC) instead, and every
`typeof this.GMT !== 'undefined' && this.GMT !== null` check's `else` branch — previously a second,
separately-computed code path for "GMT unknown" — should stop existing as a silent fallback. Asked to
clarify what "stop existing" meant (delete outright vs. something else), the user's answer was explicit:
**turn each `else` into a `throw`**.

Rationale (confirmed with the user): historically `_gmt` genuinely started as `null` because it was
unknown until a device's `TimeZoneIndex` populated it after connecting, and every one of these `else`
branches was a real, load-bearing "GMT not known yet" fallback computing `rangeClock`/timestamps a
different way (e.g. from `currentTimestamp` instead of `_localTimestamp`, with no timezone subtraction).
Once `GMT` always has a real default, reaching one of these `else`s during normal operation no longer
means "legitimately unknown" — it means something upstream already broke (the setter's `v === null` path,
or the `'gmt'` attribute being cleared, both of which used to reset `_gmt` back to `null` and are now
normalized to `0` instead, closing off the only two reachable ways back to a falsy `GMT` through the public
API). Silently computing different, unaudited math for a state that should no longer occur risks masking a
real bug behind output that merely looks plausible; throwing (`errorCode: 0x0414`, the same code the `GMT`
setter itself already used for invalid input) surfaces it the same way this class already does for its
other precondition failures (e.g. `play()`'s `startTime === null` → `0x0411`).

Two sites needed individual judgment instead of the mechanical `else → throw` swap:

- **`onRTSPOverWebSocketTimestamp()`** (the `'time'` player callback) fires on essentially every rendered
  frame — a hot path, not a caller-triggered precondition check. Throwing there on every frame the moment
  `GMT` was ever transiently unset would be far more disruptive than failing one `play()`/`seeking()`/etc.
  call. Simplified instead: the `hasExplicitGMT` guard that used to gate whether `_localTimestamp` got
  written was removed entirely (now unconditional, matching `GMT` always being defined), and the debug
  `timestampElement` display's parallel GMT-unset fallback branch (a third, mostly-redundant timezone
  computation) was deleted the same way, since it was equally unreachable once `GMT` can't go missing.
- **`update()`'s mouse-wheel/click-to-seek handler** *was* converted to the same `else → throw` pattern as
  every other site, for consistency — but it's flagged separately because it's the one throw-converted site
  reachable directly from a live end-user gesture (drag/click-to-seek) rather than purely internal
  request-building (every other site only runs inside `play()`/`seeking()`/`forward()`/etc., triggered by
  this app's own call sites, never raw user input). If this specific throw is ever observed firing against
  real hardware, that's worth a closer look before assuming the fix is simply "working as intended" the way
  the other 10 sites are.

`backup()`'s `info.device.gmt = this.GMT` assignment had no prior `else` at all (it just skipped setting the
field) — simplified to unconditional, no throw needed since there was never a fallback behavior to replace.

Deferred, not part of this change (raised by the user as a related idea, judged separately in scope):
normalizing `startTime`/`endTime`/`seekingTime` through a GMT-conversion function at the setter level, so
every read site could stop doing its own `.getTime() - timezone` math. This would be a substantially larger
change — it changes what those setters *store*, not just what they *validate* — better landed as its own
follow-up once this change has had a chance to prove out.

See `docs/player/01-elements-interface-exceptions.md`'s Method Analysis bullets and History table for the
line-referenced detail.

## Camera pause/resume playing `GMT` hours in the past — `generateRTSPURL()`'s `strStart` fallback used the one value in its branch that wasn't already local-shifted

Reported live: on a GMT+9 camera, pause then resume (no drag-seek in between) played back exactly 9
hours earlier than the actual pause point.

`generateRTSPURL()`'s camera `playback` branch builds `strStart` from up to two sources: `seekingTime`
(if set, takes priority) and a fallback used otherwise. Both `seekingTime` and `endTime` in this branch
are deliberately embedded **with no GMT shift applied here** — a real bug fixed earlier the same day
established that they arrive from the caller (`wisenet-camera-discovery`'s `playback.ts`) already
converted to local-wall-clock digits (`moment(...).utcOffset(state.localGmtOffset).format(...) + 'Z'`
for camera devices) — adding GMT again there double-shifted them into the future. See "Camera-device
drag-seek landed on the wrong time" above.

The fallback (used whenever `seekingTime` is unset — i.e. a plain pause→resume with no seek) read
`this._currentTimestamp` instead. Unlike `seekingTime`/`endTime`, `_currentTimestamp` is **not**
caller-supplied — it's set internally by `onRTSPOverWebSocketTimestamp()` directly from the device's own
raw timestamp, and per this class's own confirmed contract (`currentTimestamp` is GMT-0/UTC,
`_localTimestamp` is that instant shifted to local wall clock — see the `_localTimestamp` fix entry
above) it holds true UTC digits, not local ones. Embedding it with the same "no shift, digits are
already local" treatment as `seekingTime`/`endTime` was therefore wrong specifically for this one value:
a KST (+9) pause point of local 14:00 (UTC 05:00) got embedded literally as `...T050000` (UTC's own
digits), which the camera's `samsung-replay-timezone` extension reads as **local** 05:00 — exactly 9
hours before the real local pause point of 14:00.

Fixed by reading `this._localTimestamp` instead of `this._currentTimestamp` — the same instant, already
GMT-shifted to local wall clock by `onRTSPOverWebSocketTimestamp()` (see the `_localTimestamp` fix entry
above; that fix is what made `_localTimestamp` actually reliable here) — matching the convention every
other value in this branch already follows. Camera `pause()`/`resume()` do no GMT math of their own at
all ("legacy: no-op" for camera devices — see their own Method Analysis entries), so this single line in
`generateRTSPURL()` was the entire source of truth for where a camera resumes playback.

Also added temporary `console.log('[pause]/[resume] request:', ...)` diagnostic tracing to both methods
(device type, `GMT`, `currentTimestamp`, `localTimestamp`, computed `rangeClock`/`url`) while
investigating this — same pattern as `forward()`/`backward()`'s existing debug logs, kept for future
GMT-related reports in this area.

See `docs/player/01-elements-interface-exceptions.md`'s Method Analysis bullets and History table for the
line-referenced detail.

## `startTime`/`endTime`/`seekingTime` normalize to canonical UTC at the setter — `coordinatedUniversalTime` removed

Directly requested by the user, following on from the two camera-vs-nvr GMT-direction bugs fixed
earlier the same day (`seekingTime` double-shifted +9h into the future on camera drag-seek;
`generateRTSPURL()`'s `_currentTimestamp` fallback landing camera pause/resume 9h in the past). Both
bugs traced back to the same root cause: `startTime`/`endTime`/`seekingTime`'s setters stored
whatever string a caller passed *verbatim*, with no interpretation at all — so every *consumption*
site elsewhere in the class had to separately know, per device type, whether the stored digits were
already true UTC (nvr's caller convention) or pre-shifted to local wall clock (camera's caller
convention), and apply the opposite conversion to recover the other. Any site that guessed wrong
shifted an instant by a full `GMT` in the wrong direction.

The fix moves that interpretation to exactly one place: the setter itself. A new private
`normalizeTimeInputToUtcIso()` decides, per input string, which of two shapes it's in — an explicit
timezone designator (`Z` or `±HH:MM`/`±HHMM`) is trusted as-is via standard ISO parsing (the string
already unambiguously names an instant); a **naive** string (no designator at all) is treated as
local wall-clock digits in the `GMT` zone and converted to true UTC by subtracting `GMT` hours. This
decision (trust an explicit offset vs. always convert via `GMT` regardless) was made with the user
via `AskUserQuestion` — the alternative (ignore any embedded offset, always use `GMT`) was
considered but rejected in favor of standard ISO semantics whenever a string is self-describing.

All three properties are therefore unconditionally true UTC internally from this point on, no
matter what shape a caller supplied or what device type is in play. This does **not** eliminate the
camera/nvr distinction everywhere in the class — the wire protocols genuinely differ (camera's
`samsung-replay-timezone` extension wants local-wall-clock digits with `T`/`Z` stripped; nvr's
`onvif-replay` extension wants true-UTC digits with `Z` kept, RFC 2326 `utc-time` grammar) — but it
confines that distinction to exactly one place per method, the final wire-serialization step, not
the interpretation of what was stored:

- Every nvr site that used to subtract `GMT` from a stored value to "recover" true UTC
  (`play()`/`resume()`/`speed()`/`forward()`/`backward()`/`startBackup()`) now simply uses it
  directly — the subtraction was undoing a pre-shift that no longer happens.
- Every camera site — confined entirely to `generateRTSPURL()`'s `playback`/`backup` branches and
  `seeking()`'s camera branch, since camera `pause()`/`resume()`/`speed()`/`forward()`/`backward()`/
  `startBackup()` are documented no-ops that rely on `generateRTSPURL()` being re-called for their
  actual wire value — now explicitly shifts the stored true-UTC value forward by `GMT` before
  stripping punctuation, since storage is no longer pre-shifted to local wall clock for it.

`coordinatedUniversalTime` (a public getter/setter + `_coordinatedUniversalTime` field, backing a
manual toggle that already partially anticipated this: `true` meant "treat `startTime`/`endTime` as
already UTC, skip the subtraction," `false` — the default — meant "subtract `GMT`") is removed
entirely, in the exact same shape as this session's earlier `_useIso` removal: once storage is
unconditionally true UTC, `true`'s behavior is the only correct one everywhere the flag was checked,
so every gated branch collapses to that shape unconditionally. Its UI counterpart in
`wisenet-camera-discovery`, the `#universaltime_checkbox` ("Coordinate UTC Time") and
`device.ts`'s `set_use_universal_time()`, are removed in the same change — see that repo's own
`MEMORY.md`.

`handleDoubleClick()`'s click-to-seek handler (the class's actual mouse-wheel/double-click seek
gesture — an earlier History entry mislabeled it "`update()`'s mouse-wheel handler"; the real
mouse-wheel handler, `scrolled()`, is an unrelated pan/zoom feature) needed its own fix as a direct
consequence: its formula used to shift `_localTimestamp` (already local wall clock) forward by `GMT`
*again* on top of the click delta, producing a `Z`-suffixed string — under the old "store verbatim"
setter contract this ambiguity was silently absorbed by whichever consumption site read it back, but
under the new "trust an explicit `Z` as literal true UTC" contract it would have been a genuine
double-shift. Fixed to compute from `_currentTimestamp` (already true UTC) plus only the click delta
— `GMT` no longer has any part in this specific computation, so the GMT-unset throw added at this
site earlier the same day (see the `GMT` default-and-throw entry above) was removed too, since
there's nothing left to guard.

Two pre-existing test gaps in `src/index.html`'s own suite were found and fixed while touching this
area (both dated from the earlier `GMT` default-to-`0` change, missed at the time): `el.GMT = null`
was still asserted to produce `null` (now `0`), and `attributeChangedCallback`'s `'gmt'` "null"
string case was still asserted to produce `null` too (now `0`). The `seekingTime` operator-precedence
bug (preserved — the format-validation regex still never actually runs) meant a non-ISO string used
to echo back verbatim; it now throws instead, since `normalizeTimeInputToUtcIso()` runs regardless of
that dead validation branch and rejects an unparseable string on its own.

Not verified against real hardware — WSL2 can't reach real devices (see `CLAUDE.md`). This is a
foundational, wide-blast-radius change touching nearly every playback-control method; flagged to the
user that real-device testing (both a camera and an nvr, `GMT ≠ 0`) is needed before considering this
done.

See `docs/player/01-elements-interface-exceptions.md`'s new "Time normalization" Method Analysis
section and History table for the line-referenced detail.

## Camera fresh-Play sending a URL with no start time at all — a same-day regression from the `_currentTimestamp` → `_localTimestamp` fix

Reported live, immediately after the `startTime`/`endTime`/`seekingTime` normalization above shipped:
a real device's RTSP `OPTIONS` request showed `.../recording/-20260902090643/OverlappedID=0/play.smp`
— no digits before the `-`, meaning `strStart` was `undefined` — despite `startTime`/`endTime` both
being set correctly (confirmed via the existing `console.log('[generateRTSPURL] camera playback
times:', ...)` diagnostic).

Root cause: `generateRTSPURL()`'s camera `playback` branch only ever computed `strStart` from two
sources — `_localTimestamp` (an already-flowing stream's live position) or `seekingTime` (an
explicit seek target) — with no fallback to `startTime` at all. This was fine under the *original*
code, which read `_currentTimestamp` instead of `_localTimestamp` here: `_currentTimestamp` is
always mirrored from `_startTime` the instant `startTime`'s own setter runs
(`this._currentTimestamp = this._startTime;`), so it was reliably populated even before any playback
had started. `_localTimestamp`, by contrast, is *only* ever written by a live `'timestamp'` player
event (`onRTSPOverWebSocketTimestamp()`) — on a fresh Play, before the very first frame has arrived,
it's still `null`. Swapping `_currentTimestamp` for `_localTimestamp` earlier the same day (to fix
the camera pause/resume "9 hours in the past" bug — `_currentTimestamp` is true UTC and was being
read as if pre-shifted to local, `_localTimestamp` actually is) fixed that bug correctly but silently
removed the only reliable `strStart` source for the fresh-Play case, since nothing else in that
branch ever read `startTime` at all.

Fixed by adding `startTime` (now unconditionally true UTC per the setter-normalization change above,
so it needs the same `+GMT` reshift as the other camera-branch values) as a fallback, checked *after*
`_localTimestamp` — priority order is now `seekingTime` (highest, explicit intent) >
`_localTimestamp` (live position, once a stream exists — needed so pause/resume/speed changes resume
from *where playback currently is*, not the original search start) > `startTime` (fresh-Play
fallback, lowest priority, only reachable before `_localTimestamp` has ever been populated).

Caught quickly because the diagnostic `console.log` added earlier this session for exactly this
branch was still in place — worth remembering as a pattern: this file's GMT/timing logic has enough
subtle cross-dependencies (a fix for one call path silently removing the only working fallback for
another) that keeping temporary diagnostic logging in place through a cluster of related fixes, not
just the first one, keeps paying off.

See `docs/player/01-elements-interface-exceptions.md`'s "Time normalization" Method Analysis section
and History table for the line-referenced detail.

## Step-forward/backward crashing on `null` player — a covert-mode teardown independent of `stepFlag`/readyState (fixed)

Reported by a consumer app (`wisenet-camera-discovery`) from a live console trace: clicking
frame-forward repeatedly during camera playback eventually threw
`TypeError: Cannot read properties of null (reading 'forward')`, stack rooted at
`MediaRouter.ts`'s `sendCommandData()` `'forward'` case, immediately after an `H265 Decoder close`
log line.

Root cause: `sendCommandData()`'s `forward`/`backward` cases were the only two cases in that
`switch` written as `this.player!.forward()`/`.backward()` — a non-null *assertion*, not a guard —
while every sibling case (`capture`, `pause`, `resume`, `digitalZoom`, …) checks
`this.player !== null` first. `MediaRouter.onWaiting()` (the RTP-packet-loss handler) can `close()`
and null `this.player` at any time a video packet is reported lost, gated only on
`supportCovertAndOff` — entirely independent of `stepFlag`/the step-request state machine that
`forward`/`backward` otherwise reason about. A step click landing in that window hit the null
assertion instead of a guard.

The consumer's own trace also explained a secondary symptom they'd noticed: Pause/Resume buttons
flipping to "playing" mid-crash-cluster. That's unrelated to `MediaRouter.player` — it's
`RTSPOverWebSocket._readyState` reacting to the camera's own Play/Pause ACKs for the
forward-then-auto-pause step request pair (`forward()`'s brief PLAY, immediately followed by a
`pause()` to land on exactly one frame) — a completely separate state machine from
`MediaRouter.player`'s liveness, which is exactly why the button state gave no warning that a step
click was about to hit a null player.

Fixed two ways together, not just the null crash:
- `sendCommandData()`'s `forward`/`backward` now guard on `this.player !== null`, matching every
  other case — a step click during the teardown window silently no-ops (same externally-visible
  effect as a `stepRequest()` retry) instead of throwing.
- `onWaiting()`'s `0x0107` error event now carries a `playerClosed: boolean` field (`MediaRouterErrorEvent`),
  computed *before* the close so the one `errorCallback` call is accurate, and
  `RTSPOverWebSocket.ts`'s `0x0107` case forwards it onto the public `'waiting'` DOM event. This is
  the actual fix for the UX gap: a host page can now tell, from the `'waiting'` event alone,
  whether *this* packet-loss notice is also tearing down the player, and disable its own
  forward/backward buttons for that window instead of relying on the null-guard's silent no-op.
  No corresponding "re-enable" event was added — the next `'statechange'` `PLAYING` event (fired
  once a new frame recreates the decoder) already re-enables step controls for `PLAYBACK`, so nothing
  else needed to change.

See `docs/player/03-mediaSession-core-video.md`'s `sendCommandData`/`onWaiting` Method Analysis
entries and `01-elements-interface-exceptions.md`'s `onRTSPOverWebSocketError`/`0x0107` entry.

## `'waiting'`'s `playerClosed` flag above only covered *one* of the two ways `MediaRouter.player` goes null — added a dedicated `'playerstatechange'` event sourced from the setter itself (fixed)

Direct same-day follow-up, from a fresh live console trace the consumer (`wisenet-camera-discovery`)
took right after the fix above shipped: the null-player crash was gone, but a `backward()` call still
hit `TypeError: Cannot read properties of null (reading 'backward')` — this time on a five-repeat
`backward` sequence, right after a `'Pause'` RTSP ack came back.

Root cause: `player` (`MediaRouter.ts`) goes `null` from **two independent code paths**, and the
previous fix's signal (`playerClosed` on the `0x0107`/`'waiting'` event) only covers one of them:

1. `onWaiting()`'s covert-mode teardown (the path the previous fix targeted).
2. `initVideoPlayer()`, called from `stepRequest()` (the very first `forward()`/`backward()` click)
   **and from `sendCommandData`'s `resume`/`seek` command cases** — none of which fire a `'waiting'`
   event at all, so `playerClosed` never reflects this path.

The consumer's own `videoControl.ts` had closed the *click-time* race (debouncing `#forward`/
`#backward` on click, re-enabling on the next `'statechange'` STEP/PLAYING event), but that's not
enough on its own: a step's own auto-`pause()` ack (`onRTSPOverWebSocketStep('complete')`) triggers
a PAUSED `'statechange'`, and the consumer's PAUSED handler *legitimately* re-enables step buttons
on PAUSED (needed so a user who manually pauses, not mid-step, can still start stepping) — but
PAUSED can also arrive while a *separate*, still-in-flight buffer-refill re-seek (triggered by an
*earlier* step exhausting its local frame buffer, via the same `stepRequestCallback('request', ...)`
mechanism `stepRequest()` uses — see `docs/player/01-elements-interface-exceptions.md`'s corrected
`onRTSPOverWebSocketStep` entry, which previously undersold this to "first click only") has `player`
still `null`. Racing `'statechange'` readyState transitions against `player`'s actual nullness from
the *consumer* side is inherently unreliable — there is no ordering guarantee between an unrelated
pause ack and a buffer-refill's own completion.

Fixed by making `player`'s existing getter/setter (`MediaRouter.ts`) the single source of truth:
it now fires a new `playerAvailabilityCallback` on every null <-> non-null transition, regardless of
which of the two paths above caused it (confirmed via grep — no code in the class writes the
backing `_videoPlayer` field directly, every assignment already went through this setter). Forwarded
as a new public `onRTSPOverWebSocketPlayerAvailability(available)` callback /
`'playerstatechange'` DOM event on `RTSPOverWebSocket.ts`. This is intentionally *not* folded into
the existing `'waiting'` event or `RTSPOverWebSocketPlayState` enum (a legacy-ported, exact-value
enum — see this file's earlier rebrand entry for why those values aren't touched lightly) — it's an
orthogonal signal ("does a live decoder exist") from readyState ("what is the RTSP session doing"),
and conflating them is exactly the bug this fix removes.

See `docs/player/01-elements-interface-exceptions.md`'s `onRTSPOverWebSocketPlayerAvailability`
entry and `03-mediaSession-core-video.md`'s `player` getter/setter entry. The consumer-side fix
(routing every step-button enable through this new signal) is in `wisenet-camera-discovery`'s own
`MEMORY.md`.

## `forward()`/`backward()` stuck forever on a camera with no SDP `a=framerate:` line — `StepBufferList` never guarded against a `NaN` buffering length

Reported live: `#forward`/`#backward` never re-enabled after a step, with no crash and no RTSP-level
error at all (`457`/`0x...`) — just silence, forever. Unlike every other GMT/timing bug found this
session, static analysis alone wasn't enough to pin down the cause with confidence, so temporary
`console.log` diagnostics were added first at every stage of the step lifecycle
(`MediaRouter.ts`'s buffering block, `StepBufferList.push()`, `onRTSPOverWebSocketStep()`, and
`wisenet-camera-discovery`'s `onPlayerStateChange()`/`onPlayerFrameRendered()`/STEP statechange) —
but before the user came back with a fresh trace, re-reading `StepBufferList.ts`'s own existing code
comment surfaced the answer directly: `push()`'s comment at `:57-61` already named the exact failure
mode as a known *theoretical* risk ("they diverge under `NaN`, a possible `bufferingLength` if
`videoInfo.framerate` was missing") — but nothing in the class ever actually guarded against it.

The chain: `RtspClient.ts`'s SDP parser only sets `session.Framerate` `if` an `a=framerate:` SDP
attribute line is present (`:643-646`) — a genuinely optional attribute some cameras simply don't
send. That leaves `videoInfo.framerate` `undefined` for such a stream (already an anticipated case
elsewhere in this codebase — `MediaRouter.ts`'s `setFrameRate(typeof videoInfo.framerate ===
'undefined' ? 0 : videoInfo.framerate)` explicitly guards it). `StepBufferList.push()`, on its
*second* call, auto-tunes `bufferingLength = videoInfo.framerate * 4` — `undefined * 4` is `NaN`.
`setBufferingLength()`'s own clamp logic (`length > MAX_BUFFERING_LENGTH` / `length <
MIN_BUFFERING_LENGTH`) never applies, since *every* comparison against `NaN` is `false` — so
`bufferingLength` stays `NaN` permanently. `push()`'s own completion check
(`stepList.length >= bufferingLength`) is therefore *also* always `false` (comparing anything
against `NaN` is `false`), so `push()` can never return `false` ("buffer full") — the step can never
reach `stepStatus = 'complete'`, `onRTSPOverWebSocketStep('complete')` never fires, `pause()`/the
`STEP` statechange dispatch never happen, and `#forward`/`#backward` (only re-enabled by a `STEP`
event, per `wisenet-camera-discovery`'s `updateStepButtonsEnabled()`) stay disabled forever. No
crash anywhere in this chain, and no RTSP-level error either — the underlying stream just keeps
flowing normally, endlessly "buffering" toward a target that mathematically can never be reached.

Fixed by validating `length` is finite in `setBufferingLength()` before using it
(`Number.isFinite(length) ? length : DEFAULT_BUFFERING_LENGTH`), falling back to the same default
the class already uses elsewhere, then clamping normally as before. A camera with no `a=framerate:`
SDP line now buffers a fixed 240 frames before stepping (matching `DEFAULT_BUFFERING_LENGTH` /
`MAX_BUFFERING_LENGTH`, since `240` is already inside its own clamp range) instead of buffering
forever.

The temporary diagnostic `console.log`s added while investigating (see the individual files) were
left in place rather than removed immediately — this class of bug (a numeric edge case with no
error signal at all) is exactly the kind that's cheap to keep instrumented and expensive to silently
reintroduce; strip them in a follow-up once the fix is confirmed against the real device that
reported this.

See `docs/player/05-video-player-rendering.md`'s `StepBufferList` Method Analysis and History table
for the line-referenced detail.

## CanvasTagPlayer never tagged its timestamps' `mode` (fixed)

Reported by the user via `wisenet-camera-discovery`: with `#renderer_type` set to "canvas", its
Playback UI's `#timestamp_date`/`#timestamp_time` readout never appeared, even though
`onRTSPOverWebSocketTimestamp` was confirmed (by breakpoint) to keep receiving fresh
`timestamp`/`timestamp_usec`/`rtpTimestamp` data — the event was firing, the consuming app just
never acted on it. Switching to "video tag" for the exact same stream showed the readout fine.

Root cause: `wisenet-camera-discovery`'s handler for the player's dispatched `'timestamp'` event
`switch`es on `event.detail.mode` (`'live'` / `'playback'`) to decide whether to render anything at
all — a pattern that only works if whichever class produced the frame actually stamped that field.
`VideoTagPlayer` always has (`sample.timeStamp.mode = 'live'|'playback'` in
`updateVideoTimestamp()`/`onVideoSourceUpdateEnd()`, since legacy), but `CanvasTagPlayer` never did,
anywhere in its `onVideoData()`/`decoderWorkerMessage()` pipeline — not for Live, not for Playback.
`TimeStampInfo` (`MediaSession/MediaRouter.ts`) didn't even declare the field. The reason Live
*looked* unaffected during the user's own testing session wasn't that Live's canvas path was
somehow exempt — `MediaRouter.selectVideoPlayer()`'s codec/size/`defaultVideoTagMode` heuristics
mean an explicit `#renderer_type` "canvas" choice only actually takes effect the next time a player
is (re)selected, i.e. the next fresh session; an already-running Live view kept using the
`VideoTagPlayer` instance it had already picked before the dropdown was changed, while starting
Playback fresh genuinely constructed a new `CanvasTagPlayer` and hit the gap.

Fixed by tagging `streamData.timeStamp.mode = this.playmode` once, at the very top of
`CanvasTagPlayer.onVideoData()` — `this.playmode` is `VideoPlayer`'s own property, already set to
the lowercased `'live'`/`'playback'` by `MediaRouter.selectVideoPlayer()` before any frame reaches
the player. One assignment on that shared `streamData.timeStamp` object instance covers all three
downstream paths that eventually hand it to `timeStampCallback`: the `checkFrameDrop` early-return,
the MJPEG `mjpegDraw` closure, and the H264/H265 decoder-worker round trip (which structured-clones
the object into the worker and echoes it straight back as the `'decoded'` message's `data.time`).
`TimeStampInfo` gained the `mode?: string` field to match. See
`docs/player/05-video-player-rendering.md`'s `CanvasTagPlayer` Method Analysis for the
line-referenced detail.

Also removed while fixing this: `CanvasTagPlayer.decoderWorkerMessage()`'s temporary
`console.log('[CanvasTagPlayer] decoded frame', ...)` diagnostic instrumentation from an earlier
session investigating this exact symptom (its own comment named it: "canvas-mode playback reported
live: timestamp events never arrive") — no longer needed now the underlying cause is confirmed and
fixed.

## Selecting a new timeline event mid-playback silently kept playing from the old position — `startTime` never cleared the stale `_localTimestamp` it's outranked by

Reported directly by the user (Korean): selecting an event on `wisenet-camera-discovery`'s timeline
sets `player.startTime = ...`, but while a camera stream was already playing, the next `play()` kept
resuming from wherever the *previous* stream had gotten to, ignoring the new `startTime` entirely.
The user's own diagnosis was exactly right: `seekingTime` moved playback correctly when set instead,
so the difference had to be that setting `startTime` left some other state untouched that `seekingTime`
didn't.

Root cause: `generateRTSPURL()`'s camera `playback` branch (see "`startTime`/`endTime`/`seekingTime`
normalize to canonical UTC at the setter" above, and "Camera fresh-Play sending a URL with no start
time at all" for how this priority order came to exist) computes `strStart` with priority
`seekingTime` (always wins, checked *after* and unconditionally overwrites) > `_localTimestamp` (an
already-flowing stream's live position, intentionally so pause/resume/speed changes resume from
*where playback currently is*) > `startTime` (fresh-Play fallback, lowest). That priority order is
correct for pause/resume/speed changes on the *same* stream. But `_localTimestamp` used to only ever
get cleared by `stop()` or the `GMT` setter — never by `startTime` itself — so selecting a new
timeline event while already playing left the *old* stream's `_localTimestamp` sitting there,
non-null, and it silently outranked the freshly-assigned `startTime` on the very next `play()`.
`seekingTime` never had this problem because it isn't part of that priority chain at all — it's
checked separately, right after, and unconditionally overwrites `strStart` regardless of what the
`_localTimestamp`/`startTime` branch produced.

Fixed by having the `startTime` setter also clear `_localTimestamp` (`RTSPOverWebSocket.ts:~1505`,
right next to its existing `_currentTimestamp` mirror). Confirmed safe for the pause/resume/speed
path: none of `pause()`/`resume()`/`speed()`/`forward()`/`backward()` ever assign `startTime`
themselves — they read `_localTimestamp`/`_currentTimestamp` directly — so clearing it in the setter
only ever fires on an *explicit*, external `startTime` assignment (the two `attributeChangedCallback`
`src`-parsing call sites, or app code like `wisenet-camera-discovery`'s timeline-event handler),
exactly the case that should start fresh rather than reuse a previous stream's position.

See `docs/player/01-elements-interface-exceptions.md`'s "Time normalization" Method Analysis section
and History table for the line-referenced detail.

## `GMT` setter's loose validation for non-number input was intentionally preserved, then deliberately removed

`RTSPOverWebSocket.ts`'s `GMT` setter used to have a documented, intentionally-preserved legacy quirk:
a non-number value (e.g. a string) wasn't rejected — it silently fell through the `< -12`/`> 13` range
check (both comparisons evaluate `false` against a non-numeric operand) and got written straight to
the `gmt` attribute via `setAttribute('gmt', String(v))`. Only `undefined` threw, and only `null` reset
to the default `0`.

Two direct, separate requests from the user changed this in the same session, in this order:

1. Fold `undefined` into the `null` branch (both now reset `GMT` to `0`) instead of throwing on
   `undefined` — the old `if (typeof v !== 'number' && v === undefined)` throw-guard was redundant
   anyway, since `v === undefined` already implies `typeof v !== 'number'`.
2. Once that first change had already narrowed what needed separate handling, remove the loose
   validation itself: any non-number that isn't `null`/`undefined` is now rejected up front with the
   same `RTSPOverWebSocketError` (0x0414) an out-of-range number gets — `if (typeof v !== 'number' ||
   v < -12 || v > 13) throw ...`.

Worth remembering: this is a case where a documented "preserved legacy bug" was later deliberately
reversed on direct user instruction, not rediscovered and "fixed" by accident. If another loose-
validation quirk elsewhere in this class is ever found and preserved the same way, don't assume it's
permanent — it may just not have come up for a decision yet.

See `docs/player/01-elements-interface-exceptions.md`'s History table (two 2026-09-03 entries) for the
line-referenced before/after.

## MJPEG real-MSE tier via H264 re-encoding (WebCodecs `VideoEncoder`) — not yet verified live

MJPEG video used to always render via `<canvas>` (`CanvasRenderer.draw()`'s `new Image()` + Blob
URL, native browser JPEG decode — `MediaRouter.ts`'s `selectVideoPlayer()` hardcoded
`tagMode = 'canvas'` for it unconditionally). Added an alternative real-MSE `<video>`-tag path,
requested directly by the user across several review turns: they first asked how to feed MJPEG
into an MSE `SourceBuffer` at all; confirmed live via `MediaSource.isTypeSupported()` in a headless
Chromium that **no browser recognizes any MJPEG-flavored codec string in any container** (`video/
mp4;codecs="mjpg"|"jpeg"|"mjpa"|"mjpb"`, `video/webm;codecs="mjpeg"`, `video/mjpeg` — all `false`,
vs. `avc1.64001f`/`vp09.00.10.08` both `true`) — MSE's decoder pipeline and the browser's image
(JPEG) decoder are genuinely separate subsystems, so the only way into MSE at all is re-encoding to
a codec MSE actually knows. The user then asked specifically about re-encoding to H264 via
WebCodecs `VideoEncoder`, and — after a sized implementation plan (`ExitPlanMode`-approved) — this
is that path.

**Why not the simpler "bridge" tier instead** (the `MediaStreamTrackGenerator` pattern VP8/VP9/AV1
already use, decoded `VideoFrame`s piped straight into a `<video>`'s `srcObject`, no MSE/muxing/
re-encoding at all — see the entry above): that path is real, cheaper (no re-encode CPU cost, no
quality loss from double lossy compression), and would've needed far less new code (just a decode-
direction wrapper matching `WebCodecsVideoDecoder`'s existing shape). It was recommended first. The
re-encode path was chosen anyway because `MediaStreamTrackGenerator` is Chromium-only —
Safari/Firefox support MSE+H264 but not that API — and browser reach beyond Chromium was the
deciding factor once raised explicitly.

**New code**: `worker/videoEncoder/WebCodecsVideoEncoder.ts` (mirrors `WebCodecsVideoDecoder.ts`'s
shape — constructor throws if unsupported, `isConfigSupported()`-verified candidate-string loop,
`close()` — but owns encode instead of decode, and has no synchronous-pull queue at all: `encode()`
is genuinely fire-and-forget). `util/avcConfigParser.ts` (`parseAvcConfigurationRecord`/
`buildAvc1CodecString`) parses the WebCodecs-surfaced avcC configuration record into the same
`sps`/`pps`/`profileIdc`/`profileCompatibility`/`levelIdc` shape `H264SPSParser` extracts from a
real network SPS — needed because MJPEG has no SPS/PPS of its own. `util/codecString.ts` gained
`mjpegEncoderCandidateCodecStrings()` (`['avc1.42001f', 'avc1.640028']` — Baseline/Level 3.1 first;
Level 3.0's 40,500 MaxMBPS cap doesn't actually cover a common 1280×720@30fps stream, 3,600
macroblocks/frame × 30fps = 108,000, which needs Level 3.1's 108,000 cap exactly).

**The core structural problem**: `MediaRouter.handleVideoData()` → `VideoTagPlayer.onVideoData()`
→ `createVideoSample()` is fully synchronous end-to-end for every other codec, assuming
`streamData.frameData` is the complete bitstream *right now*. `VideoEncoder.encode()` is
fire-and-forget — the real `EncodedVideoChunk` only arrives later, async, via the encoder's own
`output` callback. Bridged with a `mjpegPendingFrames` FIFO queue: `submitMjpegFrame()` (replacing
the normal synchronous ingestion for MJPEG) records the *original* RTP-derived `streamData`/
`videoInfo` keyed by a caller-assigned `timestampUs`, and `onMjpegEncodedChunk()` (the encoder's
async callback) matches a chunk back to its entry by that same value, then feeds the result through
`ingestVideoSample()` — a new shared helper extracted out of `onVideoData()`'s previously-inline
init-segment-once + `createVideoSample()`-every-time logic, so this async path reuses the exact
same `setVideoInfo()`/`initBaseNTPTimestamp()`/`createInitSegment()` sequence every synchronous
codec already uses, rather than duplicating it (including `this.videoCodecInfo`'s own population,
which `setSourceBuffer()`'s MIME-codecs string requires and would otherwise be an easy new-call-
site omission — this was the single easiest thing to silently get wrong, per the approved plan's
own risk list, and reusing the existing gate instead of writing a parallel one is what closes it
structurally rather than by remembering to do it right).

**FIFO safety**: matching is done by `chunk.timestamp === pendingEntry.timestampUs` equality (not
blind `shift()`), specifically so a desync — e.g. a mid-flight `VideoEncoder` `error` callback
silently dropping one `encode()` call's output entirely, which nothing else here would otherwise
detect — surfaces as a loud dropped-chunk log instead of silently misattributing every subsequent
frame's real timing/videoInfo to the wrong pending entry. WebCodecs guarantees a single encoder
instance's output order matches its `encode()` call order as long as no B-frames are requested
(never true here), so plain FIFO is spec-safe in the non-error case; this check only matters once
something has already gone wrong.

**AVCC vs. Annex-B landmine**: `createSampleFrameData()` rewrites H264/H265's Annex-B start-code
NALs into length-prefixed AVCC for muxing — necessary for real network H264, but a `VideoEncoder`
configured `avc: { format: 'avc' }` (the default) already emits AVCC directly. Encoder-sourced
samples are tagged `codecType: 'H264'` (needed so `mp4Generator.js`'s box-type dispatch treats them
as real H264 — this deliberately does **not** exercise the vendored muxer's separate, already-
broken `codecType === "MJPEG"` branch, `mp4Generator.js:881-910`, which calls `box(types.mpv4,
...)` against a `types` table that only defines `mp4v` — see `docs/player/09-mp4-container-
generation.md`'s "Known issues" section, now updated to explain this branch is *still* unreachable,
just for a different reason than before). Since `codecType` alone can't distinguish "real H264,
needs the Annex-B rewrite" from "encoder-sourced H264, already AVCC," `createSampleFrameData()`
gained a third `isEncoderSourced` boolean parameter threaded through from `createVideoSample()` —
without it, encoder output would hit the rewrite and get corrupted, not merely left unoptimized.

**Backpressure and keyframe cadence**: `submitMjpegFrame()` never drops a frame while
`mjpegAvcConfig === null` (no init segment built yet — that's the one frame that can ever start
playback; dropping it would stall the session forever, not just skip a frame), and otherwise drops
new frames once `mjpegEncoder.encodeQueueSize` exceeds a small fixed threshold rather than letting
the encoder's internal queue grow unbounded if it falls behind. A `MJPEG_ENCODER_KEYFRAME_INTERVAL`
counter forces a periodic `VideoEncoder` keyframe, since MJPEG's own source frames (each already a
complete, independent JPEG) carry no GOP signal of their own for the *encoded H264* stream to
inherit.

**Resolution changes need no special handling**: confirmed (before writing any code) that
`MediaRouter.selectVideoPlayer()` already tears down and rebuilds the *entire* `VideoTagPlayer`
instance whenever a frame's decodeSize/width/height differs from the currently active player's, for
every codec including MJPEG, today — so a fresh `WebCodecsVideoEncoder` (with the new resolution)
naturally gets constructed from scratch by `submitMjpegFrame()`'s existing lazy-init-on-first-frame
logic, on the new `VideoTagPlayer` instance. No `VideoEncoder.configure()`-mid-stream code exists or
is needed.

**Live verification, and a real bug found only by it** — exactly this file's own recurring lesson
(see the VP8/VP9/AV1 entry above: three real bugs there were found *only* by live testing, none by
static analysis or synthetic unit tests). This feature's own first end-to-end attempt reproduced
that pattern immediately:

The `run-demo-server` (YouTube → ffmpeg `mjpeg` encoder → MediaMTX → RTSP-over-WebSocket) pipeline
turned out to be its own dead end for verifying this specific feature: `ffmpeg`/MediaMTX published
the MJPEG stream correctly (confirmed via MediaMTX's own logs, and 140+ WebSocket frames/~164KB did
reach the browser), but zero video-data ever reached `MediaRouter.handleVideoData()` client-side —
confirmed via `git stash` that this exact demo pipeline already fails identically with the
completely original, pre-this-feature code, i.e. a pre-existing, unrelated gap in this demo's own
MJPEG relay (not investigated further — out of scope for this feature, and the same kind of
never-actually-exercised gap `MEMORY.md`'s VP8/VP9/AV1 entry already documents for AV1 output).

Verified instead with a **direct synthetic harness**: a Playwright script that loads the built
`dist/player/rtsp-over-websocket.esm.js` in a real headless Chromium, constructs a bare
`VideoTagPlayer` directly (bypassing `MediaRouter`/RTSP entirely), sets `codec = 'MJPEG'`, and feeds
it 40 real JPEG frames (rendered via `<canvas>.toBlob('image/jpeg')`, genuinely different pixel
content per frame) through `onVideoData()` at ~60ms intervals. This isolates exactly the code this
feature actually changed, independent of the demo pipeline's unrelated gap.

**First run crashed — a real, previously-undiscovered pre-existing bug**, not something new this
feature added, but one this feature made far more likely to actually manifest:
`Cannot read properties of null (reading 'addEventListener')` at `VideoTagPlayer.ts`'s
`addBufferEventListener()`, called from `setSourceBuffer()`. Root cause: `setSourceBuffer()`'s only
call site is the `'sourceopen'` `MediaSource` event listener, and it builds its MIME/codecs string
from `this.videoCodecInfo` — which is `null` until a *real video frame* has been ingested at least
once. If `'sourceopen'` fires before that (a real, always-possible race — this class has always
assumed frame data reliably beat the browser's own `sourceopen` timing, apparently true often
enough for H264/H265/VP9/AV1's fully-synchronous ingestion that it was never caught before), the
`isTypeSupported('video/mp4;codecs="null, ...')` check fails, `this.sourceBuffer` is never
assigned, and `addBufferEventListener()` — called *unconditionally* right after regardless of that
outcome — threw trying to attach listeners to `null`, aborting `sourceopen`'s handler entirely and
leaving the session permanently stuck (no `SourceBuffer` ever created, nothing to append to, no
further retry anywhere in the class). This is almost certainly the exact bug the user hit reporting
"MJPEG video tag로 재생이 안됩니다" (MJPEG doesn't play via the video tag) against a real device,
where canvas mode (their working baseline) never touches `MediaSource`/`SourceBuffer` at all. The
MJPEG-encoder tier makes the race far likelier than it was for any prior codec: its first sample
now depends on an async `createImageBitmap()` + `VideoEncoder.configure()` round trip before
`ingestVideoSample()` can run even once — a real, unavoidable delay no synchronous codec ever had —
giving the browser's own `sourceopen` event a realistic window to fire first essentially every time,
not just occasionally.

**Fixed with two changes to `VideoTagPlayer.ts`, both general (not MJPEG-specific), since the
underlying assumption was never actually codec-specific**:
1. `setSourceBuffer()` now only calls `addBufferEventListener()` when `this.sourceBuffer !== null`
   — closes the crash outright, for every codec.
2. `ingestVideoSample()` (the shared init-segment-building helper this feature already extracted —
   see above) now also calls `this.setSourceBuffer()` itself, right after `createInitSegment()`,
   whenever `this.sourceBuffer` is still `null` at that point — `setSourceBuffer()`'s own
   `mediaSource.sourceBuffers.length === 0` guard makes this a safe no-op if a `SourceBuffer`
   already exists, so this is a pure retry: once the real codec is finally known (guaranteed to
   happen here, since this runs right after `videoCodecInfo` is set), the `SourceBuffer` that
   `'sourceopen'` couldn't create in time gets created now instead of never.

**Re-verified after the fix, same synthetic harness, both the unminified and the production
(minified) `npm run build:player` output**: the real `<video>` element reached `readyState: 4`
(`HAVE_ENOUGH_DATA`), `videoWidth`/`videoHeight` `320`/`240` (matching the fed synthetic frames
exactly), and a real advancing `currentTime` — confirmed genuinely decoding, not just not-crashing,
via a full-page screenshot showing the actual synthetic frame content ("frame 4" on its own
distinct background color) rendered inside the `<video>` element. Also directly confirmed the
user's explicit fallback requirement: with `window.VideoEncoder` deleted before construction,
`decideUseMjpegEncoder()` returns `false` (and, per the already-live-verified `MediaRouter.ts`
`case 'MJPEG'` logic, `tagMode` stays `'canvas'`).

**Still not verified**: real camera MJPEG (only synthetic canvas-JPEG frames were exercised — real
RTP/RTSP MJPEG framing, resolution changes mid-stream, and the FIFO-desync/AVCC-passthrough edge
cases noted above remain unverified against an actual device or the still-broken demo pipeline)
and the `docs/player/09-mp4-container-generation.md`-documented dead `mpv4`/`esds` mp4Generator
branch staying unreached (not directly observed, only inferred from the encoder-sourced samples
correctly decoding as H264 — if that branch *had* fired, decode would have failed outright, so this
is reasonably strong indirect evidence, not a gap worth chasing further).

**How to apply**: this is the second time in this file a `VideoTagPlayer.ts` real-MSE bug was found
only by feeding it realistic *timing*, not just realistic data — synthetic unit tests of the pure
avcC-parsing pieces passed the whole time and would never have caught this, since the bug lives in
event-ordering between two independently-scheduled subsystems (the browser's own `MediaSource`
lifecycle vs. this class's own async encode pipeline). Any future change that makes a real-MSE
codec's *first sample* take meaningfully longer to produce (a new async step before
`ingestVideoSample()`'s first call, same as this feature added) should be suspected of the same
class of race until proven otherwise, even though the two general fixes above should already cover
it structurally for codecs that don't exist yet either.

## MJPEG-encoder tier, second real bug: fixed candidate codec list rejected any real camera resolution

Direct follow-up to the entry above, found the same way: the user rebuilt and retested against a
real Hanwha camera (after re-running `wisenet-camera-discovery`'s own `npm run build`, which copies
this package's `dist/player/*` into its `external-lib/` — the first thing to check whenever "still
behaving like the old code" is reported after a fix that only touched *this* repo, since a consuming
app's own copy doesn't refresh itself). Console trace: `WebCodecsVideoEncoder: no supported
VideoEncoder configuration found for 2048x1536`.

Root cause: `mjpegEncoderCandidateCodecStrings()` (`util/codecString.ts`) returned a single fixed
pair (`avc1.42001f`/`avc1.640028` — Baseline/High, Level 3.1/4.0) regardless of the actual stream
resolution — reasonable for the ~1280x720 case it was written against, but MJPEG cameras have no
codec-level resolution ceiling the way H264/H265 do, and a real 2048x1536 (3.1MP) stream needs
128x96 = 12,288 macroblocks/frame, which exceeds even Level 4.0's 8,192 MaxFS cap (H.264 Annex A
Table A-1) — `VideoEncoder.isConfigSupported()` correctly rejected every candidate, `configure()`
never got a working encoder, and `submitMjpegFrame()`'s `!this.mjpegEncoder.isConfigured` guard
silently dropped every frame forever (no crash, no `tagMode` fallback — `MediaRouter.ts`'s own
`isTypeSupported` pre-flight check made the *same* fixed-candidate mistake, so it had already
committed to `tagMode: 'video'` before discovering, too late, that the real resolution couldn't
actually be encoded).

Fixed by making the candidate list resolution- (and framerate-) aware instead of guessing a single
"common" one: `codecString.ts` now has the full H.264 level table (`H264_LEVEL_LIMITS`, Level
3.0-6.2's `maxFS`/`maxMBPS`) and `selectH264LevelIndexes()` picks the lowest level whose `maxFS`/
`maxMBPS` actually cover the requested `pixelCount`/`framerate`, plus the next level up as a second
candidate tier (some real encoders have level-support gaps even when the resolution itself would
fit the computed minimum) — falling back to the table's own highest level if even that isn't
enough, letting `isConfigSupported()` reject it for real rather than this function silently
under-shooting forever. `mjpegEncoderCandidateCodecStrings(pixelCount, framerate)` now takes both
as parameters: `MediaRouter.ts`'s pre-flight check passes `size`/`framerate` (already available at
that call site) and iterates every candidate with `.some(...)` instead of checking only the first;
`WebCodecsVideoEncoder.configure()` passes its own real `width * height` (its constructor already
receives real dimensions, unlike `MediaRouter`'s pre-flight probe). Both call sites necessarily stay
in sync on the *same* function rather than duplicating level math, same reasoning as the original
shared-candidate-list design.

**Verified**: unit tests for 1280x720 (Level 3.1+3.2), 1920x1080 (Level 4.0+4.1), and the exact
2048x1536 failure case (now correctly Level 5.0+5.1, not 3.1/4.0) in `codecString.test.ts`. Also
re-ran the synthetic-JPEG Playwright harness from the entry above at 2048x1536 specifically (not
just the original 320x240) — confirmed `readyState: 4`, `videoWidth`/`videoHeight` `2048`/`1536`,
no `isConfigSupported` rejection, both before and after a full production (`npm run build:player`,
minified) rebuild.

**How to apply**: any future "silently stuck in canvas / encoder never configures" report for this
tier should check the actual resolution against `H264_LEVEL_LIMITS` first — this class of failure
produces no error visible to `MediaRouter`/`VideoTagPlayer` callers (the encoder's own `console.error`
is the only signal), so it looks identical to "browser doesn't support this at all" from the
outside unless that specific log line is checked. Also: when a fix lives only in this package and
the reporter tests through a consuming app (`wisenet-camera-discovery` here, via its `file:` npm
dependency), always ask "did you rebuild the consuming app too" before re-diagnosing from scratch —
the first "still doing the old thing" report in this saga was exactly that, not a second bug.

## MJPEG-encoder tier, third real bug: Playback mode's dual-track segment flush deadlocks with no audio

Third bug in this same saga, found the same way as the first two: the user confirmed Live playback
now genuinely worked end-to-end, then reported Playback mode (a recorded/stored MJPEG clip) still
didn't play, even though `tagMode` correctly resolved to `'video'`. Reproduced with a
`playMode: 'Playback'` variant of the same synthetic-JPEG Playwright harness — `readyState` stayed
`0` (`HAVE_NOTHING`) no matter how many frames were fed.

Root cause lives in `createVideoSample()`'s `playbackFlag` branch and `createSegment()` (the
dual-track `moof+mdat` builder Playback mode uses instead of Live's video-only
`createVideoSegment()`) — both pre-existing, shared with every real-MSE codec's Playback path, not
MJPEG-specific:

- `createSegment()` has always required *both* `this.videoSamples.length > 0` *and*
  `this.audioSamples.length > 0` before building anything (`if (... || this.audioSamples.length ===
  0) return;`) — silently, no error, no log.
- The *only* place dummy audio got seeded (`makeDummyAudio()`, when no real audio track exists) was
  inside `createVideoSample()`'s own I-frame handling, and only once
  `this.videoSamples.length > 1` — i.e. from the *second* I-frame boundary onward. The first flush
  attempt for a session — whether triggered by an I-frame arriving before a second one ever does,
  or by `createSegment()`'s own `MAX_PLAYBACK_DIFF` (1500ms) timeout fallback, which calls
  `createSegment()` directly with no dummy-audio seeding step at all — could hit the guard above
  with `audioSamples` still empty, and then never recover: nothing reschedules another attempt
  except a future I-frame, and `createVideoSegmentTimeout` is a one-shot timer cleared unconditionally
  at the top of `createSegment()` every time it runs, seeded or not.

This is a real gap for *any* real-MSE Playback codec with no audio track and either (a) a short
clip that never reaches a second I-frame, or (b) an infrequent keyframe cadence — but MJPEG's new
tier makes it far more likely to actually manifest: its own re-encoded H264 stream only forces a
keyframe every `MJPEG_ENCODER_KEYFRAME_INTERVAL` (60) frames, easily longer than a whole short
Playback clip, where H264/H265 cameras' native 1-2s GOPs rarely go that long without a second
keyframe arriving.

**First fix attempt was itself incomplete** — worth recording since it's a real trap in
`makeDummyAudio()` itself: seeding inside `createSegment()` too (gated on `dummyAudio &&
audioSamples.length === 0`, using the same `(lastSample.rtpTimestamp - firstSample.rtpTimestamp) *
10` formula the original call site already used) looked right but still produced zero audio
samples in the synthetic harness. Root cause: `makeDummyAudio(updateDuration)` has an `updateDuration
> 100000` branch that *discards* the passed-in value and instead re-derives a duration from
consecutive video-sample `rtpTimestamp` deltas, requiring the recomputed total to land in
`(0, 10000]` or it returns without creating anything — fine for its original target (bridging one
dropped-frame gap) but not for the potentially large multi-sample span buffered here (a real
RTP-timestamp delta across 17-36 buffered samples in the harness, `153000`-`342000` after ×10,
both well past 100000). **Fixed by capping the seed value at exactly 100000** (`Math.min(Math.max(
rawDelta, samplingDuration), 100_000)`), keeping the call on `makeDummyAudio`'s direct-add path
(no recompute, no silent no-op) — trading exact placeholder-audio duration fidelity for a
guaranteed non-empty `audioSamples`, which is a fine trade since this is silent/dummy audio, not
real content whose timing matters.

**Verified**: same synthetic harness, `playMode: 'Playback'`, with temporary diagnostic logging at
`createVideoSample()`'s playback branch and `createSegment()`'s entry/guard first (to see exactly
where the flow stalled, confirming `createSegment()` *was* being called with `audioSamplesLen: 0`
both before and immediately after the first (broken) seed attempt) before landing on the real fix —
`readyState` reached `4` (`HAVE_ENOUGH_DATA`) with real `videoWidth`/`videoHeight` after the fix,
confirmed against both the unminified and production `npm run build:player` output. Diagnostic
`console.log` calls removed once root-caused; not left in place (unlike some of this file's other
entries) since this one didn't need a standing trace to interpret correctly once understood.

**How to apply**: `makeDummyAudio()`'s `updateDuration` parameter is not a free-form "however long
the real gap was" value despite what its call sites' own formulas suggest — anything past 100000
silently routes through a much stricter, easy-to-violate recompute path. Any future caller passing
a value derived from summing multiple samples' timestamps (not just one frame's duration) should
cap it the same way, or confirm live that the recompute path's `(0, 10000]` range actually holds
for the real data in play.

## MJPEG-encoder tier, fourth real bug: `initBaseAudioTime()` corrupts `baseVideoTime`, not `baseAudioTime`, on every Playback A/V-drift resync

Fourth bug in this saga, and the most serious one: the user confirmed the third fix (dual-track
segment flush) made Playback video actually appear, but reported new symptoms — a burned-in OSD
timestamp on the recorded footage visibly oscillating ("27 -> 28 -> 27 -> 28"), 20+ second latency,
and a 2fps source appearing to play back at a visibly higher, mismatched frame rate. Root-caused
with a purpose-built synthetic-JPEG Playwright trace (`readDisplayedFrameIndex()`: each fed frame
gets a distinct HSL hue, read back from a sampling `<canvas>` drawing the live `<video>` frame, the
same idea as reading a real camera's OSD) at a realistic 2fps/500ms pacing, logging
`(elapsedRealSec, currentTime, displayedFrame)` every 500ms for 30 real seconds.

**What the trace found, in two layers**:

1. **A pre-existing periodic-flush gap, general to Playback mode (not MJPEG-specific), that this
   tier's own encoder behavior exposed for the first time.** `createSegment()`'s `MAX_PLAYBACK_DIFF`
   (1500ms) fallback timeout was previously only ever *scheduled* from `createVideoSample()`'s own
   I-frame-boundary code — so once a timeout-triggered flush consumed the pending one,
   *nothing rescheduled another* until the next real keyframe arrived. Confirmed live: a real
   WebCodecs `VideoEncoder` inserts keyframes on its own internal cadence, independent of this
   tier's own `forceKeyFrame` request hint (observed producing a real keyframe every ~17 frames in
   one browser, ignoring the 60-frame request `submitMjpegFrame()` was actually asking for) —
   meaning multi-second stalls between whatever cadence the encoder itself happened to choose, not
   the requested one. Fixed generally: `createSegment()` now reschedules its own
   `createVideoSegmentTimeout` unconditionally at the top of every call (guarded only on
   `mediaSource` still being open), regardless of what triggered that particular call — a safe
   no-op flush attempt when there's nothing new to send yet, but guarantees periodic ~1.5s checks
   continue for the life of the session.

2. **The actually catastrophic bug, found only after fixing (1) let playback run long enough to hit
   it**: `initBaseAudioTime()` (called from `checkAudioTimestamp()` whenever `baseAudioTime` is
   still the `-1` "needs (re)init" sentinel — which happens once at session start, and again every
   time `resetBaseDecodingTime()` fires an A/V-drift resync) used to reassign **`this.baseVideoTime`**
   (not `this.baseAudioTime`, despite the function's name) from an *absolute* wall-clock-anchored
   formula (`receiveTimeStamp.utcTimeStamp` scaled against `baseNTPTimestamp`) whenever
   `baseVideoTime` was falsy. `baseVideoTime` is a purely *relative*, monotonically
   self-accumulating clock everywhere else in this class (`updateVideoTimestamp()`'s own
   `baseVideoTime += frameDuration`, starting from 0) — harmless the very first time this function
   ever runs, since `baseVideoTime` is 0 by its field default either way, regardless of which
   formula "sets" it. But `resetBaseDecodingTime()` (the very thing that put `baseAudioTime` back
   into its `-1` sentinel state) *also* zeroes `baseVideoTime` itself, specifically **only for
   Playback mode** (`if (this.playbackFlag) { this.baseVideoTime = 0; }`) — so every drift-triggered
   resync *mid-session*, in Playback mode specifically, re-triggered this same falsy-check and
   clobbered the relative clock with an absolute millisecond-scale value instead. Confirmed live via
   direct instrumentation: `baseVideoTime` jumped from a normal ~65,000 (TIME_SCALE units, i.e.
   ~6.5s) to ~75,000,000 (~7,500s) between two consecutive `updateVideoTimestamp()` calls, with
   every later call continuing to accumulate on top of that corrupted base — `currentTime` jumping
   to a nonsensical multi-thousand-second value, and the buffered edge/live playback position
   effectively never converging again (matching the reported 20+ second "latency": the video
   element's `currentTime` was chasing a timeline that had been yanked thousands of seconds into
   the future relative to what was actually buffered around it).

   Live mode's own equivalent resync path never zeroes `baseVideoTime` first (see
   `resetBaseDecodingTime()`'s own `if (this.playbackFlag)` guard) — so a real H264/H265 Live
   session hitting this same drift-resync code never had a *freshly-zeroed-but-still-meaningfully-
   relative* value there to corrupt, which is almost certainly why this specific bug went unnoticed
   until MJPEG's Playback tier (with its dummy-audio-heavy timing, more prone to triggering A/V
   drift than a real synced audio track) exercised it.

   **Fixed by deleting the destructive reassignment entirely** — `baseVideoTime` is always already
   valid by the time `initBaseAudioTime()` runs (either its 0 default, or whatever
   `resetBaseDecodingTime()`/prior `updateVideoTimestamp()` accumulation already set), so nothing
   needs deriving there at all; the function's own existing fallback a few lines below (using
   `this.baseVideoTime` as `baseAudioTime`'s value for a dummy/zero-timestamp audio sample) already
   reads the un-corrupted value correctly once the reassignment is gone.

**Verified**: same synthetic-JPEG trace harness, 2fps/500ms pacing, 30 real seconds — the
multi-thousand-second `currentTime` jump is gone entirely (stays in the low single digits/tens
throughout), confirmed against both the unminified and production `npm run build:player` output,
and against the existing Live-mode (320x240 and 2048x1536) scenarios to confirm no regression there.

**Still open, found by the same trace, not yet root-caused**: even after both fixes, the trace shows
`currentTime` occasionally oscillating within a narrow (~0.5-0.7s) range for several real seconds at
a time (e.g. bouncing between displaying frame 23 and frame 24 repeatedly, `currentTime` cycling
~4.0-4.7, rather than monotonically advancing) before eventually jumping forward to later buffered
content. This is a real, reproducible pattern in the synthetic harness — smaller in magnitude than
the two bugs above (no data corruption, no crash, playback does eventually progress), but still
worth root-causing; not yet done, given the scope already covered in this session. Candidate
starting points for a future pass: `videoUpdating()`'s Playback branch (`boxsize`-transition
`currentTime` jump-to-end, the Safari-specific `currentTime < startTime` correction) and whether the
`<video>` element is being told to stay in `play()` state continuously enough across the more
frequent `createSegment()` calls fix (1) introduced.

**How to apply**: don't treat "the OSD stopped showing a wildly wrong number" as proof playback
timing is now fully correct — this session found two independent bugs in the same code path in
sequence (fix (1) was necessary to even reach and reproduce bug (2) reliably), and the trace
technique used here (color-keyed synthetic frames + a sampling canvas, logged against real elapsed
wall-clock time) is worth reusing directly for the next investigation rather than reasoning about
`baseVideoTime`/`baseAudioTime` arithmetic from source reading alone — that approach missed both of
these bugs on the first pass and only found them once a live trace was actually run.

## MJPEG-encoder tier, fifth real bug: `onWaiting()`'s per-event truncation and `videoPlay()`'s fixed 1s resume margin, both tuned for H264/H265's larger segments

Fifth bug in this saga, found continuing the same synthetic-JPEG trace from the fourth bug's "still
open" oscillation note (`currentTime` bouncing in a narrow ~0.5-0.7s range for several seconds before
eventually progressing) — root-caused via native `<video>` element event tracing
(`seeking`/`seeked`/`waiting`/`stalled`/`pause`/`play`/`playing`/`ratechange` listeners logged against
real elapsed time), not just the color-sampling trace, since the oscillation itself needed to be
correlated with the browser's own buffering state transitions to explain.

Two independent over-aggressive corrections, both pre-existing and both written with H264/H265's
typically-larger, multi-second-per-append Playback segments in mind — MJPEG's re-encoded tier appends
much smaller, more frequent segments (real-time-paced, ~0.5-1.5s of new content per append), which
hits both far more often than any prior codec did:

1. **`onWaiting()` used to unconditionally truncate `currentTime` to the floor integer second**
   (`videoElement.currentTime = parseInt(String(videoElement.currentTime), 10)`) on *every* 'waiting'
   event that didn't hit the large-backlog branch above it — not just the rare recovery case that
   truncation is actually meant for. Confirmed live: a real MJPEG Playback session hits ordinary
   'waiting' pauses every ~0.5-0.9s (matching its own small/frequent segment cadence), and got
   `currentTime` rewound by up to a full second on *every one* of them (e.g. 4.79 -> 4.0 -> plays
   forward to ~4.79 -> 'waiting' -> rewound to 4.0 again, repeating indefinitely) — exactly what read
   live as a burned-in OSD timestamp oscillating instead of advancing, and as "latency" building up
   (real playback progress was being discarded every cycle, not actually stalled). Fixed: only
   truncate when `currentTime` is genuinely out of the valid buffered range (non-finite, or at/past
   `endTime`) — an ordinary wait for a few more frames at the buffered edge is now left alone
   entirely, letting the browser's own buffered-position recovery resume it naturally.

2. **`videoPlay()` used to require a full `PLAYBACK_BUFFERING_TIME` (1s) buffer-ahead margin before
   *every* resume from pause**, not just the initial cold start — reasonable for H264/H265 cameras,
   whose Playback segments typically carry several seconds of margin per append, but a permanent
   deadlock for MJPEG's small real-time-paced increments: once mid-playback, `currentTime` naturally
   catches up close to the buffered edge between appends, and if the browser paused for a normal
   buffering wait right as the margin dipped under 1s, every subsequent `videoPlay()` attempt kept
   refusing to resume until a full second of buffer-ahead accumulated — which a slow, real-time-
   matched trickle of small segments may never do, stalling the session forever even though new data
   kept arriving and appending successfully throughout. Fixed: the 1s margin still applies to the
   genuine cold-start case (`currentTime === 0`), but a mid-session resume now only requires
   `latency <= 0` (i.e. don't resume only when there's *literally* nothing new buffered yet).

**Verified**: same synthetic-JPEG trace plus native `<video>` event listeners, 2fps/500ms pacing —
neither fix alone nor together fully resolved the underlying stall (see the sixth bug below, found
immediately after), but both are correct, narrowly-scoped fixes in their own right (confirmed via the
native event trace that 'waiting' cadence and resume attempts behave as intended afterward) and were
kept.

**How to apply**: a correction tuned against one codec's typical timing (H264/H265's larger, sparser
Playback segments) can be silently wrong for another's (MJPEG's smaller, real-time-paced ones) without
ever being codec-specific in its own logic — the bug is in the *assumption* about append size/cadence,
not the codec check. When a `<video>`-tag correction path fires "too often" for a new codec tier,
suspect the threshold/margin's original tuning before suspecting the new tier's data itself.

## MJPEG-encoder tier, sixth real bug: A/V-drift resync compares real `baseVideoTime` against *synthetic* dummy-audio `baseAudioTime`, repeatedly discarding real buffered progress

Sixth bug, found immediately after the fifth — neither of the fifth bug's fixes actually resolved the
underlying stall reported live (user: OSD cycling "27 -> 28 -> 27 -> 28"; separately, "the input is
2fps, so first check why the output comes out at 7fps"). Root-caused by adding direct instrumentation
(temporary logging in `sourceBufferEventListener`'s `'updateend'` case, printing the SourceBuffer's own
`buffered.end()` after every append) to the same synthetic-JPEG trace harness, run at a realistic
2fps/500ms pacing for 30+ real seconds — chosen after tracing `appendBuffer()`/`VideoEncoder` output
counts first confirmed the encoder pipeline itself was healthy (chunks encoding and appending
successfully and continuously, no backpressure drops) so the freeze had to be in the muxed timestamps,
not the data flow.

**What the trace found**: `sourceBuffer.buffered`'s end value grows steadily (0 -> 0.9 -> 2.4 -> ... ->
5.9s) for the first ~10 real seconds, then **freezes** — dozens more chunks encode and append
successfully afterward (confirmed: `appendBuffer()` calls keep succeeding, byte lengths keep growing),
but `buffered.end()` never advances past that point again, and native `<video>` `currentTime` gets
stuck oscillating within the already-buffered range. Adding one more log — at `onWaiting()`'s A/V-drift
resync check (`Math.abs(this.baseVideoTime - this.baseAudioTime) > 20000`) — caught it firing at
exactly the moment the freeze began: `{baseVideoTime: 85000, baseAudioTime: 58880, dummyAudio: true}`.

**Root cause**: this drift check exists to catch a real audio track actually desyncing from video — but
it runs unconditionally, even when `dummyAudio` is `true` (MJPEG's re-encoder tier has no real audio at
all; `baseAudioTime` only advances via `makeDummyAudio()`'s synthetic seeding, an approximation to
satisfy MSE's technical requirement for *an* audio track, not a real timing signal). Dummy audio's
duration accounting routinely drifts several seconds from real video progress with no actual desync
having occurred — in the trace above, a ~2.6s gap that's just normal dummy-audio slop, not a bug on its
own. But once the >20000 (2s) threshold trips, `resetBaseDecodingTime()` zeroes `this.baseVideoTime`
back to `0` (Playback-only, see the fourth bug's entry above for why) — discarding several real seconds
of already-accumulated progress. Every subsequently-muxed segment then gets a PTS computed from that
zeroed base, landing back *inside* the range already covered by the buffer instead of extending past
it — MSE just merges the overlap in place, so `buffered.end()` stops advancing even though appends keep
succeeding. And because MJPEG's small, frequent segments hit `onWaiting()` roughly every 0.5-0.9s (see
the fifth bug above), this reset re-triggers on nearly every subsequent wait, permanently pinning
playback just past where the first reset happened — which also explains the reported OSD
cycling/apparent-fps-mismatch: the video element keeps re-rendering whatever narrow already-buffered
range it can reach, never actually receiving new reachable content again.

**Fixed**: skip this resync check entirely while `dummyAudio` is `true` —
```ts
if (this.localSpeedValue === 1 && !this.dummyAudio && Math.abs(this.baseVideoTime - this.baseAudioTime) > 20000) {
  this.resetBaseDecodingTime();
}
```
A real second audio track (`dummyAudio === false`) still gets exactly the same resync behavior as
before; only the synthetic-audio case (currently only MJPEG's re-encoder tier) is exempted, since
there's no genuine A/V relationship there to protect.

**Verified**: same synthetic-JPEG trace, 2fps/500ms pacing, direct `[DEBUG-RESET]` instrumentation
confirmed this was the only remaining reset trigger firing during the stall window; after the fix,
`buffered.end()`/`displayedFrame`/`currentTime` all advance continuously and monotonically for the
full ~20 real seconds of fed input (displayedFrame reaching 28/40 by the time input stopped, matching
the async encode pipeline's expected catch-up lag — not a stall), with the harness's tail-end stall
after input stops being the expected "no more data" `waiting`/`pause` behavior, not a repeat of this
bug. All temporary `[DEBUG-*]` logging (`DEBUG-VU`/`DEBUG-BP`/`DEBUG-CHUNK`/`DEBUG-APPEND`/
`DEBUG-UE2`/`DEBUG-RESET`) added across this and the two prior bugs' investigations was removed once
this fix was confirmed. Re-ran the full `npx tsc -b` + `npx vitest run` (63 tests) suite clean.

**How to apply**: any code that compares two independently-accumulated "clocks" to detect drift needs
to ask whether *both* sides are real signals before treating a gap as evidence of desync — a synthetic/
placeholder clock (dummy audio, a stub timestamp, a default value standing in for "no real data yet")
will drift from a real one by construction, not because anything is actually wrong. This is the second
bug in this saga traced to `resetBaseDecodingTime()`'s Playback-specific `baseVideoTime = 0` (see the
fourth bug above for the first) — worth being suspicious of *any* remaining trigger for it if MJPEG
Playback shows another stall-shaped symptom in the future, rather than assuming this was the last one.

## `applySrcAttribute()` silently discarded a camera recording `src`'s mode/start/end/OverlappedID (fixed)

Reported symptom: pasting `rtsp://<camera>/0/recording/20260903140724-20260903150724/OverlappedID=0/play.smp`
as `src` — exactly the shape `generateRTSPURL()`'s own camera `playback` branch produces — resolved,
per the RTSP URL demo page's "Resolved connection URL" field, to `rtsp://<camera>/0/recording/media.smp`
instead: the entire start/end/`OverlappedID` range vanished and the URL took the *live* shape
(`{channel}/{profile}/media.smp`) rather than the playback one. The resulting RTSP `OPTIONS` 404'd
against that nonexistent resource. User's own read of the symptom (before the root cause was found):
"recording이 보이면 rtsp-over-websocket이 playback 모드로 동작해야 하는것으로 보입니다" ("if 'recording'
appears [in the path], this should switch to playback mode") — which turned out to be exactly right.

Root cause: `applySrcAttribute()`'s camera-mode path parsing (`RTSPOverWebSocket.ts`, `deviceType ===
'camera'` branch) only ever understood the *live* path shape — it read `segments[1]` unconditionally as
a profile name (`profile1`, or a literal profile string), with no awareness that camera playback/backup
URLs use a structurally different shape: `{channel}/recording/{start}[-{end}]/OverlappedID={id}/
play.smp`. So `segments[1] === 'recording'` fell straight into the plain-profile case and got written
out as `setAttribute('profile', 'recording')` — nonsense, and worse, silently absorbed what should have
been parsed as the playback marker. `mode` was never inferred from the path at all for camera devices
(only nvr mode had a path-embedded legacy-fallback parser, for its own different `key=value` shape), so
it stayed at its `'live'` default, and the start/end/`OverlappedID` segments were simply never looked at
— dropped on the floor. `generateRTSPURL()` then ran its `live` branch with the bogus `profile =
'recording'`, producing exactly the broken URL reported.

Fixed in `applySrcAttribute()`: when the trailing filename (now captured into `smpFilename` before
being popped off `segments`, instead of just discarded) is `play.smp`, treat the rest of the path as
the playback shape instead of a profile — set `mode = 'playback'` (unless an explicit `?mode=` query
param already provided one), parse `segments[2]` as `{start}[-{end}]`
(`/^(\d{14})(?:-(\d{14}))?$/`) and `segments[3]` as `OverlappedID={id}`, deferring to any real `?query`
value the same way the existing nvr-mode path fallback already does (`queryProvidedKeys`).

**Correction made same-day, before this shipped**: the first version of this fix keyed the branch off
`segments[1] === 'recording'` instead of the trailing filename — the user caught this: `'recording'` is
the literal `generateRTSPURL()` writes for *both* the `playback` and `backup` `info.media.type`
branches (its `playType` variable is computed once, from `type !== 'live'`, before either branch runs),
so it can't actually distinguish a playback URL from a backup one. `play.smp` vs `backup.smp` is what
does. Re-keyed off `smpFilename === 'play.smp'` instead; `backup.smp` still falls through to the
plain-profile case unchanged, since `play()` — the method `applySrcAttribute()` calls to reconnect —
has no `'backup'` `info.media.type` path of its own (only the separate `backup()` method does, a
different call shape entirely from "reconnect this `src`"), so there was nothing correct to wire a
`backup.smp` branch up to yet.

The tricky part was the start/end conversion: `generateRTSPURL()` builds those compact `YYYYMMDDHHMMSS`
digit pairs by taking the true-UTC `startTime`/`endTime`, shifting forward by `GMT` hours, then
stripping punctuation (`GMT`-zone local wall clock, not UTC, encoded with no timezone marker at all).
Reconstructing the original true-UTC value therefore needs the *device's* `GMT` at parse time, not `0`
— confirmed by the user testing against a real camera at `GMT = +09:00`. Rather than duplicating that
GMT-subtraction math in the parser, the fix re-punctuates the digits into a naive ISO string
(`YYYY-MM-DDTHH:mm:ss`, no `Z`/offset — via a new small module-level `formatCompactTimestampAsNaiveIso()`
helper) and assigns it through the existing `startTime`/`endTime` setters, which already convert exactly
that naive-ISO-from-`GMT`-zone shape to true UTC via `normalizeTimeInputToUtcIso()` — reusing tested
logic instead of re-deriving it. Hand-verified the full round trip at `GMT = 9`:
`20260903140724-20260903150724` → true-UTC `2026-09-03T05:07:24.000Z`/`06:07:24.000Z` → back through
`generateRTSPURL()` to the byte-identical `20260903140724-20260903150724` path segment.

See `docs/player/01-elements-interface-exceptions.md`'s `applySrcAttribute()` bullet and History table
for the line-referenced detail.

### Follow-up, same day: `play.smp` isn't guaranteed to be the *last* path segment

The user pointed out a further real input shape: a camera recording `src` can carry trailing legacy
`key=value` pseudo-params *after* `play.smp`, not just before it — e.g.
`rtsp://<camera>/0/recording/{start}-{end}/OverlappedID=0/play.smp/device=camera/gmt=9/mode=playback`
— or the same thing via a real `?query` string instead:
`.../play.smp?device=camera&gmt=9&mode=playback`. Two gaps this exposed in the fix above:

1. The `.smp` search only checked `segments[segments.length - 1]` — with trailing pseudo-param
   segments after it, `play.smp` is no longer last, so `smpFilename` never got set at all and the
   whole recording-shape branch silently didn't run (regressing back to the original bug for this
   input shape specifically).
2. Camera mode had no equivalent of nvr's own legacy path-embedded `key=value` fallback (see the
   original 2026-08-26 nvr-mode entry, and `docs/player/01-elements-interface-exceptions.md`), so
   even once `play.smp` was found, a trailing `gmt=9`/`mode=playback` pseudo-param had nowhere to go
   — `gmt` in particular needed to be applied *before* the start/end conversion runs (that
   conversion reads `this.GMT` synchronously), so simply detecting the pair wasn't enough; ordering
   mattered too.

The user also clarified the intended `mode` precedence directly: *"mode가 없으면 그냥 live이고, mode가
존재하면 mode 값을 적용하도록 하는 것입니다"* ("if there's no mode, it's just live; if mode exists,
apply that value") — i.e. an explicit `mode=` (from either a real `?query` or a legacy path pair)
should always win over the `play.smp`-shape inference this fix added, not be redundantly
overwritten by it.

Fixed with three changes in `applySrcAttribute()`:
- The `.smp` search now uses `segments.findIndex()` + `splice()` to find and remove it from anywhere
  in the path, not just check-and-pop the last element.
- The legacy `key=value` pseudo-param scan (previously nested inside the nvr-only `else if` branch)
  was hoisted out to run unconditionally for both device types, positioned right after channel
  resolution and *before* the camera recording-shape block — so a path-embedded `gmt=9` is already
  applied to `this.GMT` by the time that block converts the compact start/end digits, and a
  path-embedded `mode=playback` is already applied before that block's own inference would run.
- The scan now also adds each key it applies to the same `queryProvidedKeys` set the real `?query`
  loop populates (previously only read from it) — so the recording-shape block's existing
  `!queryProvidedKeys.has('mode')` check (unchanged) already gives the right precedence once fed
  from this wider set: no explicit `mode=` anywhere → the `play.smp`-shape inference applies (this
  fix's whole point); an explicit `mode=`, from either source → that value wins, unchanged by the
  inference.

Verified by hand-tracing both new URL shapes end-to-end: both resolve to the identical
`{GMT: 9, mode: 'playback', startTime: '2026-09-03T05:07:24.000Z', endTime:
'2026-09-03T06:07:24.000Z', overlappedId: '0'}` state, and the original no-pseudo-params URL from
the fix above still resolves the same way it did before (mode inferred as `'playback'` from the
`play.smp` shape alone, `GMT` unaffected since nothing sets it).

### Second follow-up, same day: gate on `mode`, and accept a bare compact digit `start=`/`end=` value

Two more requests from the user, testing further real-world `src` shapes:

1. *"smpFilename이 아니라 mode로 처리하도록 수정해줘"* ("make it process via `mode`, not
   `smpFilename`") — the recording-shape block (start/end/`OverlappedID` parsing) was gated on
   `smpFilename === 'play.smp'` directly. Re-gated on `this.mode === 'playback'` instead: the
   `play.smp`-shape inference (`smpFilename === 'play.smp' && !queryProvidedKeys.has('mode')` →
   `setAttribute('mode', 'playback')`) now runs *before* the gate check and feeds into it, rather
   than being the gate itself. This makes the parser symmetric with `generateRTSPURL()`'s own camera
   branch, which dispatches on `info.media.type` (`mode`'s underlying source) to decide what to
   *write*, never on which filename it happens to produce.
2. A further real shape: `rtsp://<camera>/0/recording/play.smp/device=camera/gmt=9/
   start=20260903140724/end=20260903150724/overlappedid=0` (or the same as a real `?query` string)
   — `start`/`end` given as *separate* `key=value` pairs, each holding the bare compact
   `YYYYMMDDHHMMSS` digit string (not the combined `{start}-{end}` range segment this fix originally
   handled, and not a full ISO string either). Both the real `?query` loop's and the legacy path
   scan's `start`/`end` cases previously assigned the raw value straight to `startTime`/`endTime`
   — those setters only accept a full ISO string, so a bare compact value there threw
   `RTSPOverWebSocketError` 0x0414 ("Invalid input parameter type... ISO time format"). Fixed with a
   new small module-level `normalizeStartEndInput()` helper (regex-detects a bare 14-digit string
   and re-punctuates it via the existing `formatCompactTimestampAsNaiveIso()`; anything else passes
   through unchanged for the setters' own validation to accept or reject as before), wired into both
   call sites.

Verified end-to-end (including a regression check against every URL shape traced so far, plus a
plain live `.../profile1/media.smp` to confirm `profile` parsing is unaffected by the `mode`-gating
change) — all resolve to the expected `{GMT, mode, startTime, endTime, overlappedId}`/`profile`
state, with no change in outcome for any shape this fix already handled correctly.

### Third follow-up, same day: `start_time`/`end_time` as alternate key names

One more real shape the user tested: `start`/`end` given under the longer key names `start_time`/
`end_time`, with a full naive-ISO value instead of the compact digit string —
`rtsp://<camera>/0/recording/play.smp/device=camera/gmt=9/start_time=2026-09-03T14:07:24/
end_time=2026-09-03T15:07:24/overlappedid=0` (and the same as a real `?query` string). Since
`normalizeStartEndInput()` (added in the second follow-up) already passes any value through
unchanged unless it's a bare 14-digit compact string, a full naive-ISO value like
`2026-09-03T14:07:24` needed no new conversion logic — just recognizing the alternate key name.
Added `case 'start_time':` falling through to the existing `case 'start':` (and `'end_time'` to
`'end'`) in both the real `?query` loop's switch and the legacy path-scan's switch. Also widened
the recording-shape block's own `!queryProvidedKeys.has('start')`/`'end'` deferral checks to also
check `'start_time'`/`'end_time'` — otherwise a `start_time=`-only `src` (no plain `start=`) would
have left that check blind to it, letting the block's own `segments[2]` positional range parsing
run on top regardless (harmless for the user's actual URLs, since `segments[2]` isn't a real range
there, but a real correctness gap in principle).

Verified all four `start=`/`start_time=` × path-embedded/`?query` combinations resolve to the
identical `{GMT: 9, mode: 'playback', startTime: '2026-09-03T05:07:24.000Z', endTime:
'2026-09-03T06:07:24.000Z', overlappedId: '0'}` state.

### Fourth follow-up, same day: removed the `play.smp`-filename `mode` inference entirely

The user's final instruction on this thread: *"smpFilename 의 구분은 삭제해줘"* ("delete the
`smpFilename` distinction"). Up to this point, `mode` had a filename-based fallback: if no explicit
`mode=` was given anywhere, `smpFilename === 'play.smp'` inferred `mode = 'playback'` (this is what
made the *original* reported URL — `.../recording/{start}-{end}/OverlappedID=0/play.smp`, no
`mode=` at all — resolve correctly in the first place). The user asked to remove that inference
outright, leaving `mode` resolved *purely* from an explicit source (real `?query` or legacy
path-embedded `mode=`), defaulting to `live` with no filename fallback at all.

Removed: the `if (smpFilename === 'play.smp' && !queryProvidedKeys.has('mode')) { this.setAttribute
('mode', 'playback'); }` inference block, and the now-fully-unused `smpFilename` variable itself
(the `.smp`-segment search/removal from `segments` is still needed and stays — a trailing
`play.smp`/`media.smp`/`backup.smp` segment would otherwise still get misread as a profile or a
legacy `key=value` pair — it's just no longer captured into a named variable, since nothing reads
its value anymore). The recording-shape block's gate is now simply `if (this.mode === 'playback')`
with nothing feeding it but explicit sources.

**Real, deliberate consequence**: the *original* reported bug URL, with no `mode=` anywhere, no
longer auto-resolves to `playback` — it now needs an explicit `mode=playback` (path-embedded or
`?query`) to hit the recording-shape branch at all; without one, `segments[1]` (`'recording'`) is
read as a literal profile name via the plain-profile case, exactly like before this whole fix
existed. Confirmed via the same hand-trace harness used throughout this thread: that exact URL now
resolves `{mode: 'live', profile: 'recording', overlappedId: '0', startTime/endTime: undefined}`
(the shared legacy-`key=value` scan still finds `OverlappedID=0` regardless of the `mode` gate,
since that scan doesn't consult `mode`) instead of the `playback` state it resolved to under the
prior (filename-inferring) version of this fix. This is intentional, not a regression — flagged
explicitly to the user as a real behavior change at the time it shipped, since it means any real
caller relying on the old "`play.smp` alone implies playback" auto-detection needs to start
supplying an explicit `mode=playback` instead.

### Fifth follow-up, same day: the fourth follow-up's removal was a real regression, not just a
tradeoff — restored, keyed on the `recording` segment instead of the filename

The fourth follow-up above removed the `play.smp`-filename `mode` inference entirely, expecting the
"original URL now needs an explicit `mode=`" outcome to be an accepted, deliberate simplification.
It wasn't — the user came back and reported, using two further URL shapes (`start_time=`/`end_time=`
variants, both path-embedded and `?query`), that the "RTSP URL" demo page's *Resolved connection
URL* field showed `rtsp://192.168.214.40/0/recording/media.smp` instead of the expected
`rtsp://192.168.214.40/0/recording/<start>-<end>/OverlappedID=<id>/play.smp`. This is exactly the
consequence flagged in the fourth follow-up's own writeup — neither of the user's two new URLs
carries an explicit `mode=` either, so with the filename-based inference gone entirely, `mode` fell
back to `live`, `profileSegment` (`'recording'`) got written out as a literal `profile` value, and
`generateRTSPURL()`'s `live` branch produced `{channel}/{profile}/media.smp` = `.../recording/
media.smp` — the exact symptom this whole investigation started from, resurrected.

Fixed by restoring a fallback inference for `mode`, but this time keyed on the literal `recording`
**path segment** (`profileSegment === 'recording'`, `segments[1]`) instead of the trailing filename
— satisfying the fourth follow-up's actual request ("delete the *filename* distinction") while still
covering the case an explicit `mode=` doesn't. Step 2's original objection to using the `recording`
segment — that it's shared by both the `playback` and `backup` shapes and so can't distinguish them
— turns out not to matter for *this* particular inference: `play()` (the method
`applySrcAttribute()` calls to reconnect a `src`) has no `'backup'` `info.media.type` path of its
own at all, only the unrelated `backup()` method does, so inferring `'playback'` is the only
sensible outcome here regardless of which the original `src` was conceptually "for". The gate stays
exactly as the third follow-up left it — `if (this.mode === 'playback')`, fed in priority order by:
an explicit `?query`/legacy-path `mode=` value, then this `recording`-segment inference, then this
element's `'live'` baseline.

Verified the full round trip is restored: `20260903140724-20260903150724` (no `mode=` anywhere) →
inferred `mode: 'playback'` → true-UTC `startTime`/`endTime` → back through `generateRTSPURL()` to
the exact expected `rtsp://192.168.214.40/0/recording/20260903140724-20260903150724/
OverlappedID=0/play.smp` — plus re-verified every other URL shape traced across all five iterations
of this fix still resolves correctly, with no regressions.

**How to apply**: when a user says "remove X" in response to a design concern, confirm what specific
mechanism they mean before assuming the *behavior* X enabled should also disappear — here "delete
the `smpFilename` distinction" meant "stop checking the filename specifically", not "stop inferring
`mode` at all when it's not given explicitly". Flagging the consequence up front (as the fourth
follow-up did) is good practice, but isn't a substitute for confirming intent before shipping a
behavior-changing removal, especially in a thread where the user has been iterating on real-world
URL shapes one at a time rather than stating a complete spec up front.

### Sixth follow-up, same day: mirror `mode` onto `info.media.type` immediately

Requested directly: whenever the recording-shape block resolves `mode === 'playback'`, it should
also set `this.info.media.type = 'playback'` right there, not leave it to `play()`'s own assignment
(in its `playType !== LIVE/INSTANTPLAYBACK` branch) to catch up moments later at the very end of
`applySrcAttribute()`. `generateRTSPURL()`'s camera branch reads `info.media.type` directly, not
`mode`/`playType` — added `this.info.media.type = 'playback';` as the first statement inside the
`if (this.mode === 'playback')` block, so anything that calls `generateRTSPURL()` or otherwise
inspects `info.media.type` between this parse finishing and `play()` actually running no longer sees
a stale value left over from this element's previous connection.

### Seventh follow-up, same day: reset every session-identifying field on every `applySrcAttribute()` call

The user's next request, stepping back from the `mode`/`start`/`end` specifics to the whole method:
*"applySrcAttribute이 호출될때마다 this._username, this._password, this._hostname, this.port,
this._sessionKey, this.startTime, this.endTime, this.overlappedId, this._device, this._multicast,
this.mode, this.profile, this.profile_number 등의 값이 초기화 되어야 합니다"* — every one of these
should reset to its default at the top of every call, not just conditionally (the existing logic
only cleared `username`/`password`, and only when `hostname` changed).

Implemented as a single block at the very top of `applySrcAttribute()`, before any parsing of the
new `src` begins:
- `username`/`password` → `setAttribute(..., '')` (not `removeAttribute()` — same reasoning as the
  original 2026-08-26 hostname-change fix this supersedes: `removeAttribute()` would set
  `info.device.username`/`password` to `undefined`, which `StreamPlayer.ts`'s `open()` throws on,
  unlike `''`, this class's actual "no credentials" state).
- `hostname`/`port`/`device` → `removeAttribute()` (safe — none of their `attributeChangedCallback`
  cases validate/throw on a `null` `newValue`; this also keeps their `info.device.*` mirrors in
  sync, which poking the private field directly would have missed).
- `sessionKey`/`startTime`/`endTime`/`overlappedId` → their own property setters, `= null` (these
  were never real attributes, just plain properties; `null` is the same reset value `stop()`
  already uses for `startTime` elsewhere, for the same "clear a stale range" reason).
- `multicast`/`mode`/`profile`/`profile_number` → assigned **directly** to the private field
  (`_multicast`/`_playType`/`_profile`/`_profile_number`), bypassing `setAttribute`/
  `removeAttribute`/the property setters entirely. Three different reasons this was necessary,
  found while implementing:
  - `mode`'s setter throws `RTSPOverWebSocketError` for anything that isn't a `string`
    (`typeof v !== 'string'`) — and a `removeAttribute()`-triggered case fire passes `null`.
  - `profile`/`profile_number`'s own `attributeChangedCallback` cases both throw for a
    non-string/non-integer `newValue` — `null` again always qualifies.
  - `multicast`'s case (`case 'multicast': { this._multicast = true; break; }`) has a pre-existing
    quirk: it sets `true` **unconditionally** whenever the case fires at all, never actually
    checking `newValue` — so `removeAttribute('multicast')` wouldn't reset it to `false`, it would
    (per this quirk) set it to `true`, the exact opposite of a reset.

Since the reset now unconditionally clears `hostname` (via `removeAttribute()`) *before* the old
`previousHostname`/`hostnameChanged` comparison logic would have run, that comparison always reads
`previousHostname === null` now — making the entire hostname-change-conditional credential-clearing
block from 2026-08-26 permanently dead code (it can never fire; `hostnameChanged` is always
`false`). Removed that block outright rather than leaving unreachable code with an elaborate
comment describing behavior that no longer applies — the new unconditional reset already produces
the same net effect (and more: it also handles the "first `src`" case identically to every other
case, rather than special-casing it).

**Real, deliberate consequence, checked but not fully resolved**: the old hostname-change fix's own
comment explicitly protected a "set `username`/`password` as properties, then `src` separately"
flow (attributed to "this page's Player tab"). Checked this repo's own `src/index.html` and
`react/Player.tsx` for that exact pattern (property assignment followed by a *separate* `src`
assignment on the *same* element) and found none currently — the "RTSP URL" tab's SUNAPI-checked
flow sets `username`/`sunapiClient` then calls `.play()` directly, never also touching `.src`; the
"Player" tab sets `username`/`password` as properties but never assigns `.src` at all, using
individual `hostname`/`port`/etc. properties plus a separate `.play()` call instead. So nothing in
this repo's own code broke. But an *external* consumer of this element following the pattern the
old comment described (set credentials as properties, then assign `src` to connect) would now find
those credentials wiped the moment `src` is assigned, unless the `src` URL's own authority component
supplies them. Flagged explicitly to the user rather than silently shipped.

## MJPEG-encoder tier, seventh real bug: `WebCodecsVideoEncoder`'s invisible decode-stage backpressure gap, plus a zero-margin `currentTime` snap — both found live against a real 2048x1536 camera as a negative "Statistics" `Latency`

Seventh bug in this saga, reported after the sixth fix held up: the user's real device console
showed a "Statistics" panel `Latency` value of **-6.4240 secs** after playing a real 2048x1536 MJPEG
Playback session for a few minutes, with the `<video>` element visibly stuck (`2:55 / 4:02`,
paused-looking). `Latency` is computed in `getCurrentVideoFrame()` as
`sourceBuffer.buffered.end(...) - videoElement.currentTime` — negative means **`currentTime` is
already past the actual buffered end**, which can only happen from an explicit `currentTime =`
assignment (normal monotonic playback can never outrun what's buffered on its own), refreshed live
every second by the class's own `statisticsTimer`, so this wasn't a stale reading.

Root-caused two independent contributing issues, using a new synthetic Playwright trace built
specifically to stress-test at the real camera's own resolution and content entropy (2048x1536,
per-pixel random noise JPEGs — a flat/solid-color synthetic frame, used by every earlier trace in
this saga, decodes/encodes almost for free and never exposed either of these):

1. **`WebCodecsVideoEncoder.encode()`'s `createImageBitmap()` decode step was invisible to the
   caller's backpressure check.** `encode()` is `async` and `await`s `createImageBitmap()` (real,
   resolution-scaled CPU cost) *before* ever calling `this.encoder.encode()`; `VideoTagPlayer.ts`'s
   `submitMjpegFrame()` calls it fire-and-forget (never awaited) and throttles new frames purely on
   `encodeQueueSize`, which used to return only `encoder.encodeQueueSize` — the underlying
   `VideoEncoder`'s own queue, a count that stays 0 for every frame still stuck mid-decode. A new
   frame arriving every ~500ms while the previous one's `createImageBitmap()` hadn't resolved yet
   just launched another concurrent decode on top of it, with the backpressure check never seeing
   any of it. Confirmed live: in the 2048x1536 noise-JPEG trace, the gap between real received
   content (frames fed × 0.5s) and actually-muxed/buffered content grew from ~1s to ~28s within the
   first real minute, while `encodeQueueSize` read 0 the entire time. Fixed by adding a
   `pendingDecodeCount` field to `WebCodecsVideoEncoder`, incremented at the very start of `encode()`
   and decremented in a `finally` wrapping the *whole* method (every exit path — closed/unconfigured
   guards, a JPEG decode failure, the success path — not just one branch), and folding it into the
   `encodeQueueSize` getter (`encoder.encodeQueueSize + pendingDecodeCount`). The caller's existing
   `MJPEG_ENCODER_MAX_QUEUE_SIZE` check now actually throttles once enough frames are mid-decode, not
   just once enough are mid-encode — no change needed in `VideoTagPlayer.ts` itself.

   **Caveat, not yet resolved**: re-running the same trace after this fix still showed the gap
   growing at roughly the same rate (though `encodeQueueSize`/`pendingDecodeCount` correctly started
   reading 1 partway through, confirming the fix's visibility is now working). This means the
   dominant cost here isn't unbounded *concurrent* decode/encode fan-out (which the fix above
   directly addresses) so much as each individual decode+encode cycle simply taking longer than the
   500ms/frame budget on this test machine — a genuine software-encoding throughput ceiling at full
   2048x1536 resolution, not a pure logic bug. This trace ran in headless Playwright/Chromium, which
   may lack the hardware-accelerated encode path a real desktop browser gets — so this specific
   magnitude (~28s of accumulating lag per real minute) is **not confirmed to reproduce on the user's
   actual hardware**, and the real device's own reported gap (~6s, not tens of seconds and not
   visibly still growing) is smaller and different in character. Left as-is rather than redesigning
   the drop policy (e.g. dropping more aggressively than `MJPEG_ENCODER_MAX_QUEUE_SIZE = 2`) without
   better evidence of what the user's real hardware actually needs — if CPU usage during MJPEG
   Playback turns out to be very high on their machine, that would confirm a genuine throughput
   ceiling and point at lowering `WebCodecsVideoEncoder.ts`'s `BITRATE_BITS_PER_PIXEL`/target quality
   as the next real lever, not a logic fix.

2. **`videoUpdating()`'s Playback `boxsize`-transition branch snapped `currentTime` to the raw
   `buffered.end()` with zero safety margin.** Every *other* currentTime correction in this class
   backs off by `defaultDelay`/`this.delay` first before landing near the buffered edge (this same
   function's own `tempCurrentTime = endTime - this.delay` a few lines below it, and `onWaiting()`'s
   own catch-up jump) — this one alone didn't, landing exactly on `buffered.end()`'s raw value. A
   `SourceBuffer`'s reported `buffered.end()` can sit right at the edge of what's not yet fully
   decodable, especially for this tier's unusually small, frequent, mostly-single-sample segments —
   landing exactly there risks the same currentTime-ahead-of-decodable-data stall as an outright
   overshoot, just a smaller one. Fixed by backing this snap off by `defaultDelay` too (clamped to
   not go behind `startTime`), matching the pattern already used everywhere else in this class.

**Verified**: full `npx tsc -b` + `npx vitest run` (63 tests) clean; re-ran all four established
synthetic scenarios (Live 320x240, Live 2048x1536, Playback 40-frame/20s, Playback 120s continuous)
with no regression from either fix. The specific real-device negative-latency reproduction itself
was **not** independently re-verified live by the user as of this writing (ffprobe against the real
camera's own RTSP URL confirmed reachability and the real SDP — MJPEG 2fps/H264/HEVC alternates,
multiple audio codec choices — but this session's own demo server only relays YouTube sources, so the
real device's exact session couldn't be replayed end-to-end here).

**How to apply**: a synthetic test frame that's cheap to decode/encode (flat color, small resolution)
can hide a genuine CPU-cost-driven backlog bug entirely — six prior bugs in this same saga were all
found and verified with such frames, but this one needed matching the real camera's actual
resolution *and* content entropy (dense noise, not a solid fill) before it reproduced at all. When a
real-device report doesn't reproduce in a lightweight synthetic trace, suspect the trace's own
fidelity to real content cost before ruling the report out. Also: `resolution × entropy`-scaled CPU
cost is a fundamentally different category of bug from every other one in this saga (a genuine
timing/arithmetic mistake, always reproducible identically once found) — it can be hardware-
dependent, and a sandboxed/headless test environment's absolute numbers should not be assumed to
transfer 1:1 to a user's real browser without independent confirmation.

## MJPEG-encoder tier, eighth real bug: `changeCurrentTime()`'s tab-visibility catch-up jump overshoots the buffered end after the tab was backgrounded

Eighth bug in this saga: the seventh bug's two fixes (encoder decode-stage backpressure visibility,
`videoUpdating()`'s boxsize-snap margin) didn't resolve the real device's negative-"Latency" stall —
the user reported it persisted, then added the key clarifying detail: playback stays stopped for as
long as `Latency` reads negative, and *resumes on its own once it turns positive again* (not a
permanent stall). That specific "transient, self-recovering" shape ruled out both prior fixes (they
address the *size* of a margin/backlog, not a jump-then-wait-to-catch-up pattern) and pointed at a
third, still-unexamined `currentTime =` assignment site.

**Root cause**: `changeCurrentTime()` (only caller: `onVisibilityChange()`, wired to the page's
`visibilitychange` event) jumps `currentTime` forward to `lastBoxTime` — an entry a few
`createSegment()`/`createVideoSegment()` calls back in the `boxStartTime` array (which records each
muxed segment's own start time, one push per call) — whenever `currentTime < lastBoxTime`, with
**no validation that `lastBoxTime` is still within what's actually buffered right now**. This is
fine as long as `boxStartTime` always trails close behind `currentTime`, which holds during normal
foreground playback. It breaks the moment a real browser tab is backgrounded for a while: browsers
commonly throttle a hidden tab's `<video>` element (its `currentTime` effectively freezes), but
RTP/WebSocket delivery and this tier's own segment creation aren't necessarily throttled the same
way and can keep running the whole time — so `boxStartTime` keeps growing while `currentTime` stays
put. On refocus, `onVisibilityChange()` fires and `lastBoxTime` now points at a segment appended
*during* the background period, potentially well past what's actually finished
decoding/appending by the time this runs — jumping `currentTime` there can overshoot past the real
buffered frontier, exactly like `onWaiting()`'s catch-up jump or `videoUpdating()`'s boxsize-snap
could (the sixth and seventh bugs' fix sites) — except this jump had no safety margin *and* no
buffered-end validation at all, the most exposed of the three.

Confirmed live with a new synthetic harness: feed frames normally for 6s, freeze `currentTime` via
`videoElement.playbackRate = 0` for 10 more real seconds while feeding (and thus segment creation)
continues uninterrupted — simulating a backgrounded tab's frozen playback clock against still-running
delivery — then restore `playbackRate = 1` and dispatch a real `visibilitychange` event
(`document.visibilityState` stubbed to `'visible'`) matching what a real tab-refocus fires. Without a
fix, the jump landed *past* `sourceBuffer.buffered.end()` (confirmed via an A/B test: reverting the
fix and rebuilding reproduced the overshoot in the exact same harness, `10.500` vs a buffered end of
`10.496`) — a small overshoot in this specific timing, but the mechanism scales with how long the tab
was actually backgrounded, matching a real multi-minute session's much larger reported gap far better
than either of the seventh bug's fixes did.

**Fixed**: clamp `lastBoxTime` to never exceed `sourceBuffer.buffered.end() - this.defaultDelay`
(the same margin-back-off pattern every other currentTime correction in this class already uses)
before comparing/assigning:
```ts
if (this.sourceBuffer !== null && this.sourceBuffer.buffered.length > 0) {
  const bufferedEnd = this.sourceBuffer.buffered.end(this.sourceBuffer.buffered.length - 1) * 1;
  lastBoxTime = Math.min(lastBoxTime, bufferedEnd - this.defaultDelay);
}
```

**Verified**: same harness post-fix — the jump landed at `9.796` (safely under the `10.496` buffered
end at that moment), and playback advanced continuously and smoothly for the full 15s watch window
afterward, no stall. Full `npx tsc -b` + `npx vitest run` (63 tests) clean; re-ran Live 320x240,
Live 2048x1536, and the 120s continuous Playback trace with no regression.

**How to apply**: this is the *third* independent `currentTime =` assignment in this class found
overshooting the buffered frontier in this saga (`onWaiting()`'s catch-up jump already had a margin;
`videoUpdating()`'s boxsize-snap and this one didn't) — before trusting any remaining direct
`videoElement.currentTime = X` assignment in this file, check whether `X` is validated against
`sourceBuffer.buffered.end()` with a safety margin, not just derived from some other internal
bookkeeping value (`boxStartTime`, `endTime` read at a single point in time) that can silently drift
out of sync with what's *actually* still buffered. A symptom's *shape* matters for narrowing which
assignment site is responsible: a permanent stall pointed at a chronic backlog (bug seven); a stall
that's transient and self-recovers once `Latency` crosses back to positive pointed specifically at a
one-shot jump-then-wait pattern (this bug) — the user's own description of the *recovery* behavior,
not just the negative value itself, was the detail that actually narrowed it down.

## `#renderer_type` "canvas" silently ignored for MJPEG cameras — the new real-MSE tier never checked `defaultVideoTagMode` (fixed)

Same class of bug as the H265 case above, hit again the same day for a different codec. When the MJPEG
real-MSE tier (WebCodecs `VideoEncoder` re-encode to H264, see this file's own entry on that feature) was
added to `MediaRouter.ts`'s `selectVideoPlayer()`, its `case 'MJPEG'` block computed `tagMode` purely from
feature detection (`typeof VideoEncoder !== 'undefined'` + `MediaSource.isTypeSupported()`) and never once
read `defaultVideoTagMode` — unlike the `case 'H264': case 'H265':` block immediately below it, which
short-circuits to `defaultVideoTagMode` first on both sides of its own MSE-support check (exactly the
property the H265 fix above spent an entire incident establishing). Net effect: a host forcing
`#renderer_type` "canvas" against an MJPEG stream still got `tagMode = 'video'` whenever the browser
happened to support the real-MSE tier — the override was accepted and stored, just never consulted for
this one codec.

Caught by the user reading the new `case 'MJPEG'` block directly (`MediaRouter.ts:1488`), not a reported
runtime symptom — the same read-the-diff instinct that caught the H265 case's second bug.

Fix: added the identical `if (this.defaultVideoTagMode !== null) { this.tagMode = ...; break; }`
short-circuit ahead of the feature-detection heuristic, mirroring H264/H265's pattern exactly. No change to
the no-override path (feature-detected `'video'`/`'canvas'` choice, still no bridge fallback for this
codec — see that feature's own entry for why).

**How to apply**: any future codec branch added to `selectVideoPlayer`'s `switch` needs its own
`defaultVideoTagMode` short-circuit *from the start* — it's easy to wire up a codec's own
support-detection heuristic and forget this cross-cutting override entirely, since nothing type-checks or
tests would catch its absence (the override is a silent no-op, not an error). Check any new case against
`docs/player/03-mediaSession-core-video.md`'s `selectVideoPlayer` bullet, which now describes this as a
required pattern, not just an H264/H265 particular.

## Playback timestamp cues silently going missing at higher device Scale — `onCueEnter()`/`TextTrack.activeCues` share the same coarse dispatch cadence, fixed with an independent `requestAnimationFrame` poll of the raw cue list

Reported directly by the user: `VideoTagPlayer.ts` delivers each Playback frame's own timestamp to
callers (`timeStampCallback`, used throughout the consuming apps for OSD/UI clock sync) by adding a
`VTTCue` per sample to a hidden `TextTrack` and firing on `cue.onenter` — and this "종종 누락되는"
(occasionally goes missing) at higher requested playback speed.

**First, a wrong assumption corrected along the way**: initially assumed Playback samples' own
`frameDuration` (and thus each cue's video-timeline span) compresses by `1/localSpeedValue`, the same
way `getVideoFrameDuration()` does for *Live* mode. Checked directly: `createVideoSample()`'s Playback
branch never calls `getVideoFrameDuration()` at all — Playback's own segment builder
(`createSegment()`) derives `frameDuration` purely from consecutive `videoSamples[].rtpTimestamp`
deltas, with zero `localSpeedValue` involvement. So a real high-Scale Playback session only actually
plays back faster if the *device* itself reports compressed rtpTimestamp deltas (which this class then
faithfully mirrors into an equally compressed muxed PTS) — there is no player-side speed-compression
mechanism for Playback at all, unlike Live.

**Root cause, confirmed via direct instrumentation (temporary `[DEBUG-CUE]` logging) against a
synthetic harness feeding both compressed rtpTimestamp deltas *and* a proportionally faster real
delivery cadence** (simulating what a real device sending at a high requested Scale would produce):
a first fix attempt — reading `TextTrack.activeCues` from a new `onTimeUpdate()`-driven pull check,
reasoning that `activeCues` is "freshly recomputed from the current position" — made **no measurable
difference at all** (identical results with and without it, confirmed via an A/B test). The trace
explained why: `activeCues` logged `totalCues: 27` at one instant and `totalCues: 0` at the very next
sampled instant — not a narrow miss, but *every* cue in the list being entered and exited within a
single gap between two "time marches on" runs. `TextTrack.activeCues` is itself only recomputed by
that same algorithm, on the same coarse cadence as `onenter`/`onexit` — so polling it, even from a
different event, inherits the identical blind spot. Neither a push (`onenter`) nor a pull
(`activeCues`) approach tied to that algorithm can ever observe a cue whose entire lifetime falls
inside one of its own scheduling gaps.

**Fix**: stopped relying on `TextTrack.activeCues` (or `onenter`/`onexit`) as the *only* signal
entirely. `checkTimestampCueAtCurrentTime()` now searches `track.cues` (the full, static cue list,
unaffected by the "time marches on" algorithm's own batching) directly against the live, always-current
`videoElement.currentTime`, and is driven by a new `requestAnimationFrame` loop
(`startTimestampCuePolling()`/`stopTimestampCuePolling()`, started from `init()`, stopped from
`close()`, only doing work while `playbackFlag` is set) — rAF runs at ~60Hz, far finer than "time
marches on"'s historical ~250ms cadence, so a cue has many more chances to be observed before its
window closes. `onCueEnter()` (the normal, still-useful common case) and this new poll both funnel
through a shared `reportCueTimestamp()`, deduped via a new `lastReportedCue` field so a normally-fired
cue doesn't get double-reported by the poll picking it up too.

**Verified, with an important caveat found while re-confirming it**: a same-speed A/B test (matching
the failed `activeCues` attempt's exact scenario, 8x requested Scale) initially went from 3/30 distinct
timestamps reported (10% coverage) to 27/30 (90%) with this fix. Re-running the identical A/B later the
same session (same machine, now under heavier concurrent load from unrelated processes) showed *no*
difference at all between with/without the fix at that same 8x speed (both ~10%), and at a more modest
2x speed showed both configurations landing at the same ~67% independently of run order — i.e. the
measured percentage is **highly sensitive to how much real CPU is available for the encode/mux pipeline
at the moment of the test**, not a stable property of the fix alone. Under heavy contention, the
dominant bottleneck shifts to encode throughput itself (the seventh bug's territory — see that entry)
rather than cue-scheduling granularity, and no amount of polling can report a timestamp for a frame that
was never muxed into a cue in the first place. The one *reliably reproducible* signal across every
repeat, regardless of load, is directional: this fix never measured worse than the pre-fix baseline in
back-to-back same-load comparisons, and the original clean run demonstrates the mechanism genuinely
closes the scheduling-granularity gap when the encode pipeline itself isn't the bottleneck. Full
`npx tsc -b` + `npx vitest run` (63 tests) clean either way; Live 320x240 unaffected (the poll loop is a
no-op outside `playbackFlag`).

**Residual gap, expected and not fully fixable from here**: even under favorable (low-contention)
conditions, coverage is substantially better but not literally 100% at extreme requested speeds —
firing any cue-shaped event off a `<video>` element's own timeline is fundamentally bounded by how
often *something* samples `currentTime` against the cue list, and rAF (~60Hz) is fast but not infinite;
a real device compressing enough content into a narrow enough window can still produce a cue no poll
ever catches. Under heavy CPU contention (see the caveat above) the gap can be much larger still, for
an entirely different (throughput, not scheduling) reason. This is treated as a hard limit of the
underlying approach (worth flagging to the user, not silently declaring "fixed"), not a bug still left
to chase.

**How to apply**: "poll a value more often" only helps if the value itself isn't *already* rate-limited
by the same underlying mechanism you're trying to route around — `TextTrack.activeCues` looked like an
obvious, spec-blessed escape hatch from `onenter`/`onexit`'s reliability problem, but it's computed by
the exact same algorithm, so it inherited the exact same gap. Confirmed via a live A/B test rather than
assumed from the spec text alone — worth remembering as a second, cheaper instance of this session's
running theme (verify empirically, don't reason from source/spec alone) before trusting the "obvious"
fix for a scheduling-cadence problem.

## `onRTSPOverWebSocketMeta` silently dropped every metadata frame — required an optional field that's never populated without a CDN script most consumers don't load

Reported directly by the user: added a `console.log` in `wisenet-camera-discovery`'s `onmeta()`
handler to inspect real metadata, but it never fired at all — not even once — despite the camera
genuinely sending metadata (confirmed at the RTP layer separately).

**Root cause**: `RTSPOverWebSocket.ts`'s `onRTSPOverWebSocketMeta(meta)` gated `dispatch('meta', ...)`
on *both* `meta.json` and `meta.xml` being defined:
```ts
if (typeof meta.json !== 'undefined' && typeof meta.xml !== 'undefined') {
  this.dispatch('meta', { json: meta.json, xml: meta.xml });
}
```
But `MetaDataParser.ts` (the actual RTP metadata frame parser, upstream of this) only ever populates
`.json` when the consuming page happens to have loaded the *optional* `external-lib/fast-xml-parser`
CDN script and set a global `window.parser` — that class's own doc comment states explicitly:
"legacy itself treats it as fully optional ... `.xml`/the callback still fire without it", and its
`parse()` method does call its callback unconditionally once `.xml` is decoded, regardless of whether
the optional JSON-enrichment step ran. `wisenet-camera-discovery`'s `window.html` never loads that
script (confirmed: no `external-lib/fast-xml-parser` reference anywhere in it), so `meta.json` was
*always* `undefined` for that consumer — meaning this guard silently discarded every single metadata
frame, all the way back to whenever the MJPEG-tier work (or earlier) first shipped this code path.
No error, no console output, nothing — just quiet data loss, and only surfaced now because the user
was specifically instrumenting this exact path for the first time.

**Fixed**: changed the guard's `&&` to `||` — dispatches whenever *either* `json` or `xml` is present,
per the user's explicit follow-up request (an initial fix narrowed the condition to `xml` alone, since
that's the field `MetaDataParser.ts` always populates before calling back; the user asked for the `||`
form instead, which is broader — also covers a hypothetical future producer that sets `json` without
`xml`, not just today's `MetaDataParser.ts` behavior). A second follow-up request added a guard for
`meta` itself being `undefined`/`null` — the call site (`info.callback.meta` in the constructor) passes
`args[0]` straight through with no check, so a caller invoking the callback with no argument at all
would otherwise throw reading `.json`/`.xml` off `undefined`. Final condition:
```ts
if (meta !== undefined && meta !== null && (typeof meta.json !== 'undefined' || typeof meta.xml !== 'undefined')) {
```

**Verified**: `npx tsc -b` + `npx vitest run` (63 tests) clean.

**How to apply**: when one class's doc comment explicitly describes a graceful-degradation contract
("field X is optional, the callback still fires without it"), don't assume every *downstream*
consumer of that callback's output actually honors it — check each one. This bug sat one hop
downstream of the class whose comment got the contract right, in code that silently required the
"optional" field anyway. A guard that AND-requires two fields where the producer's own contract says
one is optional is worth a second look any time a consumer reports "nothing ever happens", especially
when nothing throws or logs an error either.

## `MetaDataParser.parse()`'s `.json` was always `undefined` for every real consumer — bundled `fast-xml-parser` as a real dependency instead of an optional CDN global

Direct follow-up to the `onRTSPOverWebSocketMeta` fix above, same investigation: once the `&&`-vs-`||`
guard was fixed so the `'meta'` DOM event actually fired, the user pointed out `metaData.json` was
still `undefined` — traced to `MetaDataParser.ts`'s own `.json` enrichment step, which only ran when a
global `window.parser` (an optional, externally-loaded `fast-xml-parser`-compatible script the
*original legacy* player's demo page happened to load) was present. Confirmed live: neither this
repo's own `src/index.html` demo nor `wisenet-camera-discovery` ever load that script, so `.json` was
*always* `undefined` for every real consumer of this code — not a rare degraded path, the only path
that ever actually ran.

**Detour**: before fixing this, the user separately asked whether the real ONVIF `MetadataStream` XML
a camera sends is itself schema-conformant. Checked against the actual ONVIF `metadatastream.xsd`
(fetched live, not assumed from memory): the core structure (`MetadataStream` -> `VideoAnalytics` ->
`Frame`/`UtcTime` -> `Object`/`ObjectId` -> `Appearance` -> `Shape`/`BoundingBox`/`CenterOfGravity`,
`Transformation`/`Translate`/`Scale`) matches the schema exactly, and `ClassCandidate` containing
`Type`+`Likelihood` as *child elements* also matches. But the sample also had a bare
`<tt:Type Likelihood="0.55">Fire</tt:Type>` directly under `<tt:Class>` — the real `ClassDescriptor`
type only allows `ClassCandidate` (repeated) + `Extension` as children, with no schema-level `Type`
child and no `Likelihood` as an XML *attribute* anywhere (it's always a `<Likelihood>` child element
inside `ClassCandidate`). That's a vendor (Hanwha/Samsung) extension layered alongside the standard
list, not something a strict ONVIF schema validator would recognize — worth knowing if this metadata
is ever validated against the official schema or handed to a strict ONVIF-compliant consumer. Not a
bug in this codebase; just a fact about the camera's own output worth having on record.

**Options considered for fixing `.json`**: (1) add the CDN script wisenet-camera-discovery never
loaded, (2) hand-roll an XML->JSON converter with the browser-native `DOMParser` (zero dependencies),
(3) bundle a real `fast-xml-parser` package via `import`, letting Vite include it statically in the
built output. (1) was ruled out without even trying: `dist/chrome-extension/` is a Manifest V3
extension, and MV3's CSP disallows loading remote/CDN scripts at all — this consumer could never have
used that path even if it wanted to. (2) would have worked but meant re-implementing (and
maintaining) XML/attribute/namespace/entity handling by hand. The user chose (3) after confirming it
was feasible: this player is already Vite-bundled (`build:player`/`build:shared-v2` both run through
Vite), so `import`ing a real npm package gets statically included in
`rtsp-over-websocket.esm.js`/`.global.js` at build time — no runtime fetch of any kind, so it's exactly
as MV3-safe as the `moment`/`vis`/`file-saver` dependencies this repo already bundles the same way.

**Implementation**: added `fast-xml-parser` (`^5.11.1`) as a real dependency. `MetaDataParser.ts` now
constructs one module-level `XMLParser` instance (options translated from the legacy player's own
fast-xml-parser v2-era call — `attrNodeName` -> `attributesGroupName`, `ignoreNameSpace: false` ->
`removeNSPrefix: false` [inverted-sense name, same behavior: keep `tt:`-style namespace prefixes on
tag names, which this XML needs], `parseNodeValue` -> `parseTagValue`, `decodeHTMLchar` ->
`htmlEntities` — verified against the actual installed package's own `.d.ts`, not assumed from
outdated web docs, since a version mismatch here would have silently produced wrong option names) and
calls `.parse(xml)` directly, dropping the `window.parser`/`FastXmlParserLike` defensive-read
entirely. The old explicit `.validate()` pre-check (via the same package's `XMLValidator`, itself
marked `@deprecated` in favor of a *separate* `fast-xml-validator` package) was dropped rather than
kept — `.parse()`'s own try/catch (already wrapping the whole method) catches a malformed-XML failure
just as well, without pulling in a second deprecated-on-arrival dependency for one pre-check.

**Verified**: new `MetaDataParser.test.ts` (3 tests) — parses the user's own real ONVIF sample,
asserting namespace prefixes survive (`tt:MetadataStream`, not stripped), attribute values stay
strings (`left: "0.0"`, not coerced to a number, matching the original `parseAttributeValue: false`
intent), and tag text values *do* get parsed (`Likelihood: 0.55` as a real number, matching
`parseTagValue: true`) — plus two negative cases (non-XML input, empty input) confirming the callback
still correctly never fires. Full `npx tsc -b` + `npx vitest run` (66 tests, up from 63) clean.

**How to apply**: when translating options between two major versions of the same library (or two
different libraries with a similar-shaped API), verify option names against the actual installed
package's own type definitions (`node_modules/<pkg>/**/*.d.ts`), not remembered/searched
documentation that may be for a different version — a fetched doc page for this exact task returned
information for the wrong version entirely (`fxparser`/class-based API) before the real installed
package's `.d.ts` gave the accurate v5 option names used here.

## ONVIF metadata overlay — new feature (bounding boxes/labels, toggle switch), full plan-mode design + implementation in one session

Requested directly by the user as a 7-point spec (parsed ONVIF data displayed scaled to the video,
bounding boxes scaled to match, labels at the box's top edge, per-event-type colors, a context-menu
show/hide toggle styled like `wisenet-camera-discovery`'s SUNAPI On/Off, in its own
`components/ui/` subdirectory). Planned via `EnterPlanMode` (full research pass: existing
context-menu toggle pattern, `wisenet-camera-discovery`'s `mountSwitch` CSS values, ONVIF schema
already verified against the real XSD in the prior `MetaDataParser` investigation, a web search
confirming no suitable npm package exists for this specific need — see below) before any code was
written; the approved plan is what `docs/player/10-onvif-metadata-overlay.md`/`SRS.md` §4.10/
`DESIGN.md` §2.7 describe, and the implementation matched it without needing to revise the design
once actual code was written and tested — worth noting since most of this session's other findings
came from a design assumption turning out wrong under live testing; this one didn't.

**No suitable npm package**: searched specifically for an ONVIF *metadata-stream* parser (not just
generic XML-to-JSON, which `fast-xml-parser` already handles) — `onvif-nvt`/`onvif-nvt-ts`/`onvif`
(agsh) all turned out to be SOAP-based ONVIF *device management* clients (Device/Media/PTZ/Events
`PullMessages` subscriptions over the ONVIF WSDL services), not parsers for the raw `tt:MetadataStream`
XML that arrives over the RTSP session's own RTP `application` media line (this repo's actual
delivery mechanism, via `MetaSession`/`MetaDataParser` — see that class's own entry above). Hand-rolled
`onvifMetadata.ts` against the real ONVIF XSD schema (already verified in the prior investigation)
instead of pulling in a mismatched dependency.

**Coordinate mapping confirmed correct on the first real end-to-end test**, no bugs found: fed a
real ONVIF sample through the actual `<rtsp-over-websocket>` custom element (not just a unit test)
in a real Playwright-launched Chromium, at 1920x1080 intrinsic video size inside a 640x480
container (letterboxed both axes) — the rendered `<rect>` landed at the exact hand-calculated
pixel position (`x=66.67, y=110, width=233.33, height=183.33` for a `left=200,top=150,right=900,
bottom=700` bounding box), confirming both the `object-fit: contain` containment math and the
Transformation step were implemented correctly against the design in `DESIGN.md` §2.7 without
needing a fix-and-retest cycle.

**Real (if minor) testing gotcha, not a bug in the new code**: the first attempt to open the
context menu programmatically (`element.dispatchEvent(new MouseEvent('contextmenu', ...))`) threw
`Cannot set properties of undefined (setting 'returnValue')` inside `contextmenuDiv()` — that's the
class's own already-documented, deliberately-preserved legacy quirk (`window.event.returnValue =
false`, relying on the deprecated `window.event` global). A manually-constructed/dispatched
`MouseEvent` is untrusted (`isTrusted: false`) and apparently doesn't populate `window.event` in
this Chromium build the way a real hardware-originated right-click does — switching the test to
Playwright's own `page.mouse.click(x, y, { button: 'right' })` (a real, trusted input-injection
event) avoided it entirely, matching what an actual user's right-click does in production. Confirms
the legacy-preservation comment at that line is accurate, not stale — worth remembering as the
right fix for *testing* this specific interaction is a trusted input event, not a code change.

**Verified**: `npx tsc -b` + `npx vitest run` (86 tests, up from 66) clean; a full live Playwright
run against both the dev and production (minified) builds — metadata received -> toggle appears in
the context menu -> click shows the overlay -> box position/color/label all correct — with no
regression to the existing MJPEG Live/Playback scenarios re-checked in the same pass.

**How to apply**: this is the one feature in this whole session that went from a `EnterPlanMode`
research pass straight through implementation with zero design revisions — the difference from
every other bug/fix in this saga (which needed live-testing to find where a plan/assumption was
wrong) is that this was new, additive code built against an already-verified schema and an
already-proven coordinate-mapping approach (`object-fit: contain`'s own containment formula is
well-defined, not something this codebase's own quirks could contradict), rather than a fix layered
on top of existing, possibly-surprising legacy behavior. Planning thoroughly *before* writing code
still paid off even when nothing needed correcting afterward — the live end-to-end test is what
actually confirmed that, not an assumption that careful planning made it unnecessary.

### Follow-up, same feature: toggle turned On but no bounding box appeared — a metadata/resize ordering race, not a coordinate-math bug

Reported live by the user shortly after the above ("turned ONVIF Event on in the context menu, but
the bounding box doesn't show") — the one real bug in an otherwise first-try-correct feature.

**Root cause**: `OnvifOverlay.render()` no-ops if `videoIntrinsicSize.width/height <= 0`, and
`onvifVideoIntrinsicSize` is only ever set from `onRTSPOverWebSocketResize()` (tied to the video's
first decoded keyframe). The metadata RTP track and the video RTP track have **no ordering
guarantee** relative to each other — a metadata frame arriving before the first keyframe hit the
guard and silently drew nothing, with no retry: the old code only ever called `render()` inline,
once, at the moment `onRTSPOverWebSocketMeta` ran. Real ONVIF analytics streams are
event-triggered, not a steady stream, so there was no guarantee a *later* frame would arrive to
retroactively fix it — the overlay could stay permanently blank for an entire session depending on
pure timing luck.

**Fix**: cache the most recently parsed frame unconditionally (`onvifLastFrame`, set regardless of
whether it was drawable at the time) and factor the actual `render()` call out into a private
`renderOnvifOverlay()` re-callable from three trigger points: `onRTSPOverWebSocketMeta` (new
frame), `onRTSPOverWebSocketResize` (intrinsic size newly known), and the toggle's own `onChange`
when turned on. Whichever of "a frame arrives" / "sizing becomes known" / "the user looks at it"
happens last is what actually triggers the draw — see
`docs/player/10-onvif-metadata-overlay.md`'s `OnvifOverlay` Call Stack section for the full
writeup.

**Verified live**, not just by re-reading the code: a dedicated Playwright harness fed metadata
through `onRTSPOverWebSocketMeta` *before* ever calling `onRTSPOverWebSocketResize`, confirmed the
`<rect>` did NOT exist yet (reproducing the exact reported bug), turned the toggle on while still
in that state (confirmed still no box — expected, size is still unknown), then fired the resize
event and confirmed the box appeared with the exact correct coordinates — plus a re-run of the
original metadata-after-resize scenario (`onvif_overlay_live.js`) to confirm zero regression.
`npx tsc -b` and the full `npx vitest run` suite (86 tests) both stayed clean.

**How to apply**: when two independently-timed data sources both gate the same render (here: an
RTP metadata track and an RTP video track, no cross-track ordering promise), don't assume the
"obvious" arrival order and render inline from a single call site — cache the latest state from
each source unconditionally and re-derive the render from whichever combination of triggers fires
last. This is the same shape of bug as the MJPEG-tier real-bugs above (state that's only ever
updated from one call site, with no reconciliation once a second, independently-timed input
changes) — worth checking for this pattern specifically whenever a new feature combines two RTP
tracks or otherwise merges two independently-arriving async data sources.

### Second follow-up, same feature, same day: box *still* not showing after the race-condition fix — a wrong-direction Transformation formula corrupting real coordinates

The race-condition fix above was real and necessary, but wasn't the whole story: after shipping it,
the user reported live (with a screenshot of the app's own ONVIF debug panel showing the exact raw
XML their camera sends) that the bounding box *still* never appeared. Root cause this time: bad
coordinate math, not timing — every earlier synthetic test had asserted against the same wrong
formula it was supposedly verifying, so nothing caught it until real device output was in hand.

**The real capture** (a live 2048x1536 Wisenet/Samsung MJPEG camera):

```xml
<tt:Frame UtcTime="..." VideoSourceToken="VideoSourceToken-0">
  <tt:Transformation>
    <tt:Translate x="-1.0" y="1.0"/>
    <tt:Scale x="0.000977" y="-0.001302"/>
  </tt:Transformation>
  <tt:Object ObjectId="0">
    <tt:Appearance>
      <tt:Shape>
        <tt:BoundingBox left="0.0" top="0.0" right="1455.0" bottom="1535.0"/>
        <tt:CenterOfGravity x="727.5" y="767.5"/>
      </tt:Shape>
      ...
```

**Root cause**: `onvifMetadata.ts`'s `applyTransformation()` treated `BoundingBox`/`CenterOfGravity`
as needing correction into pixel space, applying `px = (rx - translateX) / scaleX` whenever a
non-identity `Transformation` was present. For these exact real numbers that computes
`boundingBox = { left: 1023.5, top: 768, right: 1490286, bottom: -1178187 }` — wildly outside the
2048x1536 frame, and with `bottom < top` (a negative height once converted to an SVG `<rect>`'s
`width`/`height` attributes). **A negative `height` on an SVG `<rect>` is invalid per the SVG spec,
and browsers silently refuse to render it at all** — no console error, no visible box, exactly
matching the reported symptom. The formula itself came from an *untested assumption* made during
the original design/plan-mode session (never validated against real hardware) — and every unit test
written for it (`onvifMetadata.test.ts`'s original "applies a non-identity Transformation" case)
asserted against that same formula's own output, so it "passed" while encoding the bug; a test that
computes its expected value from the same logic under test can't catch a wrong-formula bug, only a
wrong-implementation-of-a-formula bug.

**What the real numbers actually mean, worked out from first principles**: `CenterOfGravity`
(727.5, 767.5) is *exactly* the `BoundingBox`'s own midpoint ((0+1455)/2, (0+1535)/2) — both must
already be the same untransformed coordinate system, since a transform applied to one but not
reflected as consistently in the other would break that relationship. Both also fall within the
camera's real 2048x1536 resolution. Conclusion: `BoundingBox`/`CenterOfGravity` are **already
intrinsic pixel coordinates** on this real device. Separately, `Transformation`'s own numbers decode
cleanly as the *opposite* direction from what was assumed: `scaleX = 0.000977 ~= 2/2048`,
`scaleY = -0.001302 ~= -2/1536`, `translateX = -1.0`, `translateY = 1.0` is *exactly* the standard
"pixel → ONVIF-normalized `[-1, 1]`" conversion formula (`normalized = translate + raw * scale`) for
this camera's own real resolution — i.e. `Transformation` here is a recipe for a strictly-compliant
ONVIF client that wants *normalized* Shape coordinates (per the ONVIF spec's official convention,
which this vendor deviates from by putting raw pixel values in `Shape` to begin with), not a
correction this renderer (which wants pixel coordinates directly) should ever apply.

**Fix**: removed `parseTransformation()`/`applyTransformation()`/`TransformationInput` entirely from
`onvifMetadata.ts` — `parseBoundingBox()`/`parseCenterOfGravity()` now read `@attributes` straight
through with no transform step. `docs/SRS.md`'s REQ-PLY-112 and `docs/DESIGN.md` §2.7's coordinate
mapping writeup were both corrected to describe (and justify, with the real numbers) the opposite of
what they originally specified.

**Verified**: `onvifMetadata.test.ts`'s wrong-formula test was rewritten to assert the corrected
pass-through behavior, and a new dedicated test uses the user's exact real capture (full XML,
including the vendor's non-standard bare `<tt:Type Likelihood="0.55">Fire</tt:Type>` sibling, which
is still deliberately not read — separate, pre-existing, correct decision) as a regression guard.
`npx tsc -b` and the full `npx vitest run` suite (87 tests) both clean. Live Playwright re-run,
feeding this exact real XML through `onRTSPOverWebSocketMeta` at the camera's real 2048x1536
intrinsic size inside a smaller pillarboxed container, produced a sane on-screen `<rect>`
(`x=0,y=0,width=727.5,height=767.5`, exactly the expected 0.5x scale-down) instead of the earlier
garbage coordinates.

**How to apply**: when a real device's own raw wire data becomes available (a screenshot, a debug
panel dump, a captured packet), treat it as strictly higher-authority than a spec reading or a
synthetic test fixture built from assumption — especially for anything with more than one plausible
interpretation (like a coordinate-transform direction, where both directions are "valid-looking"
formulas and only real numbers reveal which one the vendor actually meant). A unit test built to
verify a formula, whose expected values are computed FROM that same formula, doesn't verify
correctness at all — it only pins down that the implementation matches its own derivation; only a
real, externally-sourced expected value (hand-derived from independent reasoning, or literally
copied from production) actually catches a wrong-formula bug like this one. Cross-checking two
independently-reported values that *should* agree if the interpretation is right (here:
`CenterOfGravity` vs. the `BoundingBox` midpoint) is a cheap, effective sanity check worth applying
to any new coordinate-space assumption before trusting it.

### Third follow-up, same feature, same day: rendering surface switched from SVG to plain `<div>`s per explicit user request

Not a bug — a direct, explicit instruction ("SVG로 처리하나요? 그냥 div로 처리해야 합니다" / "are
you using SVG? it should just be `<div>`s"), acted on immediately without re-litigating the original
SVG-vs-canvas design rationale (data volume is low either way; the "why not canvas" reasoning from
the original plan-mode design still applies unchanged, only "SVG vs `<div>`" flipped).

`OnvifOverlay.ts` now mounts one `<div class="onvif-overlay">` (absolute, `pointer-events: none`,
`hidden` property for show/hide) instead of an `<svg>`, and renders each object as a
`<div class="onvif-overlay-box">` (`border: 2px solid <color>`, `box-sizing: border-box`, `left`/
`top`/`width`/`height` in px) plus a `<div class="onvif-overlay-label">` (background-colored,
`transform: translateY(-100%)` to sit above its anchor). The coordinate-mapping math itself
(`computeRenderedRect`/`mapPoint`, the object-fit: contain containment formula) is completely
unchanged — only the DOM elements the computed numbers get written into changed. One incidental
simplification fell out of the switch: the SVG version needed hand-measured
`APPROX_CHAR_WIDTH`/`PADDING_X`/`PADDING_Y` constants to pre-compute a label background `<rect>`'s
size before drawing it; a `<div>` auto-sizes to its text content, so the label positioning now uses
`transform: translateY(-100%)` against the anchor point instead and needs no manual text-metrics
guess at all.

**Verified**: `onvifMetadata.ts`/coordinate-math logic untouched, so its own tests were unaffected;
`OnvifOverlay.test.ts` was rewritten to assert against `div.onvif-overlay-box`/`div.onvif-overlay-
label` (inline `style.left`/`top`/`width`/`height`/`borderColor`) instead of SVG attributes — same
assertions, same exact expected numbers, just a different DOM shape to read them from.
`npx tsc -b` + `npx vitest run` (87 tests) clean. Live Playwright re-run against the real device
capture confirmed zero `<svg>` elements exist anywhere in the shadow DOM, the box/label divs render
at the exact same coordinates as the pre-switch SVG version did, and the toggle still correctly
shows/hides via the `hidden` property. `docs/DESIGN.md` §2.7's "Rendering surface", `docs/player/
10-onvif-metadata-overlay.md`'s `OnvifOverlay` section, and `docs/TC.md`'s TC-PLY-113/114/115 were
all updated to describe `<div>`s instead of SVG; the W3C SVG row was removed from `docs/player/
README.md`'s standards map entirely (a `<div>`-based overlay isn't backed by any standards-defined
graphics API, so there's nothing to cite there anymore).

**How to apply**: when a user gives a direct, unambiguous implementation-swap instruction like this
one, just make the swap — no need to re-justify or second-guess a design decision that was already
approved (via `EnterPlanMode`) earlier in the same session. Do carry forward the *portable* parts of
the original design (the coordinate math, the "why not canvas" reasoning) rather than re-deriving
them, and do keep every doc/test in sync with the new implementation, same as any other
`src/player/` change.

## `VideoTagPlayer` Live-mode `SourceBuffer` growing unbounded — `durationchange` stall suspected to affect Live mode too, not just Playback

Reported directly by the user: the `<video>`-tag/MSE `SourceBuffer` grows "exponentially" in memory
during a Live session. `checkBufferSize()` (`sourceBuffer.remove(0, removeEnd)`, capping buffered
span at `getMaxInstantPlaybackTime()` (renamed from `getMaxInstantPlayback()` on 2026-09-04), default
30s) is still fully present in the code — it was never
deleted — so the question was why it might stop running.

**Root cause (suspected, not yet confirmed against a real device)**: `checkBufferSize()` is only
ever called from `videoUpdating()`, and `videoUpdating()`'s only trigger in Live mode was
`onDurationChange()` — the `<video>` element's native `durationchange` event. A 2026-09-03 fix (see
`05-video-player-rendering.md`'s History, the eighth-bug row) had already found, via a direct trace,
that `durationchange` stops firing entirely after the first handful of appended segments for a
continuously-growing fragmented-MP4 `SourceBuffer` — an MSE implementation detail, not something
this class controls. That fix added an `updateend`-triggered fallback (`updateend` fires reliably on
every successful append, unlike `durationchange`), but scoped it to Playback only
(`if (this.playbackFlag) { this.videoUpdating(); }`), explicitly reasoning that Live mode "wasn't
reported broken" at the time. If the same `durationchange` stall happens in Live mode too (plausible
— same MSE engine, same continuously-growing stream shape), Live sessions would have the identical
symptom Playback had, except manifesting as unbounded buffer growth instead of stuck playback,
since `checkBufferSize()`'s trim is gated behind the exact same dead trigger.

**Fix**: removed the `playbackFlag` gate in `sourceBufferEventListener`'s `'updateend'` case
(`VideoTagPlayer.ts`) — `videoUpdating()` (and therefore `checkBufferSize()`) now runs on every
`updateend` for both Live and Playback, not just Playback.

**Not yet verified live** — added temporary `console.log('[VideoTagPlayer][trace] ...')` counters
(to be stripped once confirmed, same pattern as the stop-button investigation in commit `98485b7`):
- `onDurationChange()` — counts real `durationchange` firings, to directly confirm whether it
  actually stalls in Live mode the way it does in Playback.
- The `updateend` handler — counts `updateend` firings, for cadence comparison against the above.
- `checkBufferSize()`'s two `sourceBuffer.remove()` call sites — logs buffered span and the computed
  `remove()` range every time a trim actually happens, to directly confirm trimming resumes/continues
  in a real Live session.

**How to apply**: when a fix scoped to "only the reported-broken mode" shares a root cause with an
unreported symptom in a sibling mode (here: Live and Playback share the exact same
`durationchange`-triggered `videoUpdating()`/`checkBufferSize()` path), treat the narrow scoping as a
provisional decision, not a settled one — re-examine it as soon as a *new* symptom surfaces that the
shared root cause would also explain, even without a fresh live trace confirming the sibling mode
yet. Confirm with the same instrumentation style already established in this file (temporary,
clearly-tagged `console.log` at the exact trigger and effect sites) rather than reasoning from code
alone once real-device behavior is what's actually in question.

## Memory still exceeds 1GB and never clears after `stop()` — `<video>` DOM node itself needs replacing, not just its `src`

Direct follow-up, same session as the entry above: even with `checkBufferSize()` confirmed still
wired up, the user reported memory still climbed past 1GB during a long session and, critically,
never dropped back down after calling `stop()` — requiring the video tag to be manually
reinitialized as a workaround.

**Root cause**: `VideoTagPlayer.close()` (run via `stop()` → `StreamPlayer.close()` →
`mediaRouter.terminate()`, confirmed reliably reached since the `startTime`-null fix, see the
"Stop button not actually stopping" entry) was already doing everything the MSE API offers to
release a session — `revokeObjectURL`, clear `src`/`srcObject`, `removeSourceBuffer()`,
`endOfStream()`, remove all listeners, call `.load()` (Live mode) — but a couple of things were
still missing, and even a *complete* cleanup this way has a known ceiling: `MediaRouter.ts`'s
`selectVideoElement()` finds the actual `<video>`/`<canvas>` DOM node once by querying the DOM
(`rtsp-channel-mapped-id`/`rtsp-channel-id` attributes) and this library never creates a fresh one —
the *same* node persists across every play/stop/reconnect cycle for the life of the host page.
Chrome (and other browsers) don't reliably reclaim a `<video>` element's internal MSE/decoder/
GPU-backed memory just from clearing `src`/`srcObject`, even after doing so correctly — the node
itself generally has to actually leave the DOM for that memory to be reclaimed. This is a
well-documented browser quirk, not a bug in this library's cleanup code as such.

**Fix, two parts**:
1. Hardened `VideoTagPlayer.close()` (`VideoTagPlayer.ts:2642-2745`): `segmentArray`/`videoSamples`/
   `audioSamples`/`boxStartTime` — which can hold a real backlog of queued `Uint8Array` frame data —
   are now cleared explicitly instead of left referenced until the instance itself is GC'd, and
   `this.mediaSource` is now nulled at the very end of `close()` (deliberately *after*
   `removeAllEventListener()` runs, since that method still needs a non-null `mediaSource` to detach
   its own `sourceopen`/`error`/`sourceended`/`sourceclose` listeners — previously never nulled at
   all). Checked `this.sourceBuffer`'s own early-nulling (right after `removeSourceBuffer()`, *before*
   `removeAllEventListener()` would otherwise null it) before touching anything nearby: that ordering
   is itself a deliberate, already-comment-documented fix for a real reconnect race (a stale
   `SourceBuffer` reference throwing "has been removed from the parent media source" if something
   tried to reuse it before `removeAllEventListener()` got to it) — left untouched.
2. Added `RTSPOverWebSocket.ts`'s `resetPlayerElement()`, called from `stop()` right after
   `player.control(this.info)`. Physically removes the current `<video>`/`<canvas>` node and replaces
   it with a fresh one carrying the same id/`rtsp-channel-id`/`rtsp-channel-mapped-id`/style/class/
   controls — literally the same swap `onRTSPOverWebSocketVideoMode()` already performs for a
   canvas↔video Renderer Type switch (an established, already-precedented pattern in this codebase;
   other code already assumes the video/canvas node can be replaced mid-session — e.g. the
   `oncontextmenu` handler reads position off the bubbled event instead of a captured node reference
   specifically because of this), just keyed off `this.video` directly instead of a
   `document.getElementById()` lookup, since this runs as a method on the same class instance rather
   than an id-carrying event handler. Confirmed safe to run *synchronously*, immediately after
   `player.control()`, without waiting for its async TEARDOWN/close chain to finish:
   `VideoTagPlayer.close()` operates on its own captured element reference (assigned once at `play()`
   time, never re-queried from the DOM), so it still correctly tears down the old, by-then-detached
   node regardless of when this swap happens; the *next* `play()` re-queries the DOM by the same
   preserved attributes (`MediaRouter.selectVideoElement()`) and picks up the new node.

**Not yet verified against a real device** — no live device access from this session. The user
should confirm actual memory behavior (DevTools memory/performance tab, or `performance.memory`)
across several play/stop cycles, and confirm nothing else in the app holds a stale direct reference
to the pre-swap `<video>`/`<canvas>` node across a `stop()` call (anything reading `this.video`
fresh, or querying the DOM again, is fine; a reference captured once and reused after `stop()` would
now point at a detached node).

**How to apply**: a "fully correct" MSE-API-level cleanup (revoke/clear/remove/end) is necessary but
not always sufficient to actually reclaim a `<video>` element's real browser-internal memory —
when a reported symptom is specifically "doesn't drop after teardown" rather than "grows during
use," suspect the DOM node's own lifetime, not just the JS-level API calls made against it. Check
whether the codebase already has a precedent for replacing that kind of node (here,
`onRTSPOverWebSocketVideoMode()`'s existing swap, originally built for an unrelated reason) before
inventing a new mechanism — reusing an established, already-tested pattern is lower risk than a
novel one, especially for something as fiddly as DOM node lifecycle without a real device to verify
against.

## `RTSPOverWebSocket` instances leaked forever via unremoveable `window`/`window.document` listeners (fixed)

Asked directly by the user to scan `RTSPOverWebSocket.ts` for memory leaks and fix anything fixable
without changing behavior.

Found three listeners registered against page-lifetime `EventTarget`s (`window`/`window.document`),
none of them ever removed:

1. Constructor: `window.document.addEventListener('webkitfullscreenchange'/'mozfullscreenchange'/
   'fullscreenchange'/'MSFullscreenChange', this.exitHandler.bind(this), false)` — four separate
   `.bind(this)` calls, each producing a distinct function reference.
2. Constructor: `window.document.addEventListener('keyup', (evt) => {...}, false)` — an inline
   arrow function.
3. `contextmenuDiv()` (lazy, first right-click only): `window.addEventListener('click', () => {
   if (this.menuVisible) toggleMenu('hide'); })` — another inline arrow function.

`disconnectedCallback()` already existed (added 2026-08-11, see this file's own entry above) and
already called `stop()` to tear down the actual WebSocket/`MediaSource`/RTP session — but it never
touched these three. Since `document`/`window` outlive any particular `<rtsp-over-websocket>`
instance, and `removeEventListener` requires the *same* function reference `addEventListener` was
given, none of the three could ever have been removed even if `disconnectedCallback` had tried,
without first being restructured to store the reference somewhere. Net effect: every single
`<rtsp-over-websocket>` instance that had run its constructor (all of them) stayed reachable — via
`document`/`window`'s own internal listener list holding a closure over `this` — for the rest of
the page's life, regardless of DOM removal. Everything transitively reachable from `this`
(`mediaRouter`, `player`/`backupplayer`, buffers, DOM subtrees no longer attached to the visible
page) stayed pinned in memory too. Worst case: an app that creates/destroys player instances
repeatedly (e.g. a multi-camera dashboard switching layouts, or this repo's own demo's Connect/
Disconnect flow) accumulates one fully-alive-but-invisible instance per create/destroy cycle,
unbounded.

Fix, no behavior change — same listeners, same handlers, same effect while attached, just now
actually removable:
- Added three fields to hold the bound/created function references: `boundExitHandler` (a readonly
  field initializer, `this.exitHandler.bind(this)`, reused for all four fullscreenchange variants
  instead of calling `.bind()` four times), `boundDocumentKeyupHandler`, and
  `boundWindowClickHideMenuHandler` (both `null` until actually registered).
- Constructor and `contextmenuDiv()` now register the stored reference instead of an inline
  closure.
- `disconnectedCallback()` now also calls `removeEventListener` for all three, using the exact same
  stored reference, in its own try/catch (matching the existing `stop()` try/catch's reasoning — a
  browser-invoked lifecycle callback shouldn't throw uncaught). Guarded by `typeof window !==
  'undefined'` like the constructor's own registration, and `!== null` for the two lazily-set
  fields. Safe to call even when the listener was never added (e.g. the context-menu click handler
  when a user never right-clicked) or already removed — `removeEventListener` is a no-op in both
  cases, so no extra bookkeeping was needed to make this idempotent.

Verified: `tsc -b` clean, full `npm run test:player` unaffected (63 unit tests still pass; the 2
`SunapiManager.live.test.ts` failures are the pre-existing no-real-camera-reachable gap, unrelated
— see this repo's `CLAUDE.md`).

**How to apply**: any *future* `window`/`window.document`/other page-lifetime-`EventTarget`
listener added to this class needs the same store-the-reference-then-remove-it-in-
`disconnectedCallback` treatment from the start — an inline `.bind(this)` or arrow function passed
straight to `addEventListener` is a silent, untestable leak (nothing throws, nothing fails a type
check; the only symptom is unbounded memory growth in an app that churns instances, which is easy
to never notice in manual testing of a single long-lived instance). This class's own child-DOM-node
listeners (`dataToggleElement`/`dotElement`/`menuOptionElement`, etc.) don't need this — they're
reclaimed together with their node once it's detached and unreferenced, same as any other DOM
subtree torn down with its parent.

## New `debug` attribute: per-component `console.log` tracing (`util/debugLog.ts`)

Requested directly by the user, prompted by a smaller, immediate irritation: `VideoTagPlayer.ts`'s
`checkBufferSize`/`updateend` trace `console.log`s (added 2026-09-04 as temporary memory-investigation
diagnostics, see `05-video-player-rendering.md`'s History) were firing constantly in normal use and had
to be manually commented out. Rather than just deleting them, the user asked for a general mechanism:
a JSON `debug` attribute on `<rtsp-over-websocket>` naming which internal component groups
(`mediaSession`/`network`/`listen`/`video`/`backup`, `vendor` excluded — no real runtime classes there)
should log, propagated from the element through `StreamPlayer` down into every session/player class.

**Design decisions, and why** (see `docs/player/08-util.md`'s `debugLog.ts` entry for the fuller
version):

1. **Post-construction setters, not constructor parameters.** Every touched class already takes only
   optional, defaulted constructor params (worker/context factories) — adding a required `debug` arg
   to ~15 constructors would have meant updating every call site and test double. This codebase already
   has an established idiom for "configure an already-built instance" (`MediaRouter`'s `deviceType`/
   `boxsize` get/set pairs; `RtpClient`'s `new H264Session()` → `.init()` → `.setFramerate(...)`
   sequence) — a `debug`/`setDebugConfig()` setter follows that pattern instead.
2. **No `constructor.name` reflection.** `build:player` ships minified; matching a user-supplied class
   name string against runtime reflection would silently break if a minifier ever renamed classes.
   Every component instead hardcodes its own literal name at the exact point it builds its logger —
   the same principle the pre-existing `[RtspClient]`/`[VideoTagPlayer]` log prefixes already used.
   Where a *dispatcher* class already knows exactly which concrete subclass it just built
   (`RtpClient` picking `H264Session` vs `VP9Session` vs ... from SDP `codecName`;
   `AudioPlayerGxx.audioInit()` picking a decoder from `codecType`; `MediaRouter.selectVideoPlayer()`
   picking `VideoTagPlayer` vs `CanvasTagPlayer` from its own `tagMode`), that dispatcher passes the
   precise literal name in (`session.setDebugConfig(config, 'H264Session')`). Where it doesn't
   (`MediaRouter`'s `createAudioPlayer()` factory call site has no branching to hang a name off of,
   since `StreamPlayer`'s default factories always return `AudioPlayerGxx` and the factory abstraction
   itself doesn't distinguish it from `AudioPlayerAAC`), the shared base class just logs a fixed name
   (`'AudioPlayer'`) — an accepted precision trade-off, documented at the call site.
3. **Base-class sharing where one already exists.** `Session` (all 13 `*Session` classes extend it,
   directly or via `RtpSession`), `AudioPlayer` (`AudioPlayerGxx`/`AudioPlayerAAC`), `AudioDecoder`
   (AAC/G711/G726x/OPUS decoders), and `VideoPlayer` (`CanvasTagPlayer`/`VideoTagPlayer`) each got the
   gate added once at the base — cutting the real per-file edit count from ~40 to ~20, and meaning
   `04-mediaSession-audio-text.md`'s four codec-session classes needed **zero** file changes at all.
4. **`XmlParser.ts` and `AACAudioDecoder.ts`'s existing `console.log`s were deliberately left alone.**
   `XmlParser` is documented as pure, stateless parsing helpers — adding mutable debug state would
   fight that design. `AACAudioDecoder`'s two logs ('Construct AAC Codec'/'AAC Decoder init') are
   explicitly documented in that file's own header comment as preserved-faithfully legacy behavior,
   always-on by design — not something this feature should silence.
5. **Read once at `play()` time, not live-reactive.** Matches how most other attributes on this
   element already behave (`grunt`, etc.) — setting `debug` mid-stream only takes effect on the next
   `play()`/reconnect, not the currently-running session. Simpler, and matches the actual use case
   (turn tracing on before reproducing an issue, not toggle it live mid-stream).

**A real bug found and fixed during this work, via the exact same lesson as an earlier session's
`RTSPOverWebSocket.ts` leak-fix verification**: an early Playwright-based end-to-end check (setting
`el.debug` on a real element, clicking Play against a deliberately-unroutable test address, and
checking for the resulting `[Transport]`/`[RtspClient]` console lines) initially reported the gate as
*not* actually gating — a "without `debug` set" control run showed the exact same log lines as the
"with `debug` set" run. Root cause: the control run manually removed the first run's element via
`document.getElementById('player-host').removeChild(el)` directly (bypassing the demo page's own
`disconnect()` helper), leaving that helper's closure-scoped `playerEl` variable stale; the next
`#btn-connect` click's internal `disconnect()` call then threw `NotFoundError` trying to remove an
already-detached node, aborting that click handler *before* it reached `document.createElement(...)`
— so the "control" run's Play click actually re-invoked `.play()` on the **first** (debug-enabled)
element, not a fresh one. Fixed the test by using a full `page.goto()` reload between runs instead of
a manual `removeChild`. Once fixed, the comparison showed exactly what was expected: 4 gated log lines
with `debug` set, 0 without. **How to apply**: this is a second, independent confirmation of the same
methodology trap — never manually detach a DOM node this demo page's own inline script also tracks in
a closure variable; either drive the page's own buttons for the whole lifecycle, or fully reload
between isolated runs.

Also fixed along the way, found only by actually running the above end-to-end check rather than just
`tsc -b`: `StreamPlayer.ts`'s constructor forwarded `debugConfig` to `mediaRouter` immediately and
(later, in `startStreaming()`) to `rtpClient`, but never to `rtspClient` — and `RtspClient.Connect()`
never forwarded it to the `Transport` it constructs internally either. Both were silent gaps (nothing
threw, nothing failed a type check) that a live check was the only way to actually catch — worth
re-checking whenever a new dispatcher/factory call site is added to this propagation chain in the
future, since "compiles clean" alone doesn't prove a `debug` setter is actually being called anywhere
along the real path.

## `debug` attribute gained log levels (debug/info/warning/error) + colored warning/error output

Requested directly by the user as a follow-up to the `debug` attribute above, same session: split
tracing output by severity, filterable via a threshold (default `'info'`), with `warning`/`error`
rendered in yellow/red.

`createDebugLogger()` (`util/debugLog.ts`) now returns a `DebugLogger` — `{debug, info, warning,
error}`, each independently checking two gates: the pre-existing per-component `isDebugEnabled()`
check, and a new `isLevelEnabled()` severity check against `DebugConfig`'s new top-level `level` key
(`'debug' | 'info' | 'warning' | 'error'`, global not per-subsystem, default `'info'`). Both gates must
pass — a component still has to be named in the config before *any* of its levels print; `level` then
filters which of that already-enabled component's messages actually show. `debug`/`info` stay plain
`console.log`; `warning`/`error` moved to `console.warn`/`console.error` (so DevTools' own built-in
Warnings/Errors filters still work) with a `%c`-styled `[ComponentName]` tag — yellow `#b58900`, red
`#dc2626`. `NOOP_DEBUG_LOGGER` is the new shared all-four-no-op default every class's logger field
starts as.

**Real, intentional behavior change**: every one of the ~44 call sites the earlier `debug` feature
already had across `network`/`mediaSession`/`listen`/`video`/`backup` logs at `'debug'` severity (they
were all written as trace-level output). With the new default threshold being `'info'`, the *exact
same* `debug` config that showed those lines before this change now shows nothing unless `"level":
"debug"` is added explicitly. This is the correct, intended behavior per the user's own spec ("default
는 info") — flagged here because it's easy to mistake for a regression when re-testing an example from
before this change without also adding the level key.

**Migration approach**: mechanical, not a redesign. Every field previously typed
`(...args: unknown[]) => void = () => {}` became `DebugLogger = NOOP_DEBUG_LOGGER` (18 files); every
bare `this.debugLog(...)` call became `this.debugLog.debug(...)` (44 call sites, same 17 files plus 4
that only call through an inherited base-class field) — done with a small Python script matching those
two exact patterns, not by hand-editing each site, since the transformation was uniform and mechanical.
One follow-up fix needed after the mechanical pass: `AttributeService.ts` has several plain (non-arrow)
`function (response) {...}`/`function (error) {...}` callbacks where `this` doesn't refer to the class
instance (`SunapiClient.get()`'s success/fail callback params) — these already had a
`const debugLog = this.debugLog.bind(this);` local capture from the original feature (working around
the same `this`-binding issue) that needed updating to `this.debugLog.debug.bind(this)` once
`this.debugLog` became an object instead of a bare function; `tsc -b` caught all 8 instances at once
(`Property 'bind' does not exist on type 'DebugLogger'`) since `.bind()` only exists on the old
function shape.

No new `info`/`warning`/`error`-level call sites were added in this pass — this only built the
*capability*. Revisiting which of the 44 migrated `debug`-level calls are actually warning/error-shaped
(e.g. `RtspClient`'s various `connectionCbFunc()`/`RtspResponseHandler()` branches) and promoting them
is a natural follow-up, not done here since it wasn't asked for.

Verified end-to-end via the same live-browser technique as the original `debug` feature (Playwright
against the demo page, unroutable test address): `{level: 'debug', network: [...]}` reproduced the
exact same four lines the original feature's own verification showed; `{level: 'warning', ...}` and no
`level` at all (default `'info'`) both correctly showed zero lines, since every existing call is
`'debug'`-severity.

## `window.setRTSPOverWebSocketDebug()` — console-callable global for the `debug` attribute

Requested directly by the user, same session: a global function settable from the browser DevTools
console, so `debug` can be turned on for whatever `<rtsp-over-websocket>` element(s) are already on the
page without first finding/holding a reference to one.

`setRTSPOverWebSocketDebug(config, selector = 'rtsp-over-websocket')` (defined and exported from
`elements/RTSPOverWebSocket.ts`, right after `customElements.define()`) resolves `config` through the
same `parseDebugAttribute`/`validateDebugConfig` duality the `debug` property setter already uses
(JSON string or pre-parsed object, both accepted), then does
`document.querySelectorAll(selector).forEach(el => el.debug = parsed)` and returns the match count —
a quick, console-visible confirmation `selector` actually found something. Attached to `window` as a
module side effect (`typeof window !== 'undefined'` guarded, matching the constructor's own SSR-safety
pattern) immediately after the custom-element registration, so it's available the moment the player
module loads, regardless of whether the host page uses the ESM or IIFE build — no import ceremony
needed to use it from a console.

**Deliberately not** a live mid-session reconfiguration tool: same "read once at `play()` time, not
live-reactive" semantics as the `debug` property itself (documented in the entry above and originally
in the first `debug`-feature entry) — it only affects elements that haven't called `play()` yet, or
takes effect on their *next* reconnect. Extending it to retroactively push into an already-running
session's `MediaRouter`/`RtpClient`/already-constructed `*Session` objects was considered and
deliberately not built — it would mean `RtpClient` (and every other dispatcher) tracking and
re-applying to every object it's ever handed out, a materially bigger change than what was asked for,
and inconsistent with the property's own already-documented "read once" contract.

Verified live (Playwright against the demo page): `typeof window.setRTSPOverWebSocketDebug ===
'function'` immediately on page load; returns `0` before any element is mounted; returns `1` and
correctly sets `el.debug` after `#btn-connect`; both the JSON-string and object forms work; a
malformed `level` throws the same validation error the attribute itself would; `null` clears it back
to `no elements enabled`.

## `depacketize()` had no debug tracing at all — added, real per-packet vs. per-frame split

The user pointed out, correctly, that the `debug` feature's per-component *enable* gates
(`MediaRouter`/`RtpClient`/`MetaDataParser`/all 13 `*Session` classes) had nothing to actually show
even when turned on — none of them had a single trace call inside `depacketize()`, the method that
does the real work (turning raw RTP packets into elementary-bitstream frames). Same root gap in two
other places: `RTCPSession.ts` and `MjpegSession.ts` both carry their own doc comments stating "the
legacy player's debug logger calls were not reproduced" during the original TS port — this session's
work is literally what those comments were describing as missing, just properly gated this time
instead of always-on.

Design: two severities, matching the two genuinely distinct events in this pipeline. `debug` = one
line per raw RTP packet (`RtpClient.sendRtpData()`, and each `*Session.depacketize()`'s own entry) —
the highest-frequency, most-verbose tier, matching `LogLevel`'s own "debug shows everything"
contract. `info` = one line per fully assembled unit handed to the next layer up
(`eventVideoCallback`/`eventAudioCallback`/`eventMetaCallback`/`eventRtcpCallback` firing, and
`MediaRouter.handleVideoData()`/`handleAudioData()` receiving it) — the default threshold, so simply
enabling a component with no explicit `level` already gives a meaningful "one line per frame"
summary without RTP-packet noise. For codecs where one packet *is* already one complete frame
(G.711/G.726/Opus — RFC 3551/7587, no reassembly), only the `info`-level call was added, right
before the callback fires; a separate `debug`-level "packet arrived" line would have been pure
duplication for these, unlike the NAL/OBU/AU-reassembling codecs where packet-in and frame-out are
genuinely different moments.

Two structural exceptions handled deliberately, not by rote copy-paste of the H264Session pattern:
`AudioTalkSession` has no `depacketize()` override at all (it's the outbound talk-back path, no
incoming RTP) — traced `getRTPPacket()` instead, the real per-outbound-packet method.
`MjpegSession` offloads actual frame reassembly to a Worker (`mjpegDepacketizeWorker.ts`), so its
`depacketize()` only queues raw packets and periodically posts a batch to the worker — `debug` traces
that queueing, but the `info`-level "frame complete" trace had to go in `handleWorkerMessage()`
instead, the actual point a decoded frame comes back (asynchronously, from the worker's `onmessage`).

**Verified live against the real camera** (same device/credentials as this session's earlier `debug`
attribute verification): `debug["mediaSession"] = ["videoSession", "RtpClient", "MediaRouter"]` at
`level: "debug"` against a real ~4s H.264 Live capture produced 1308 packet-level `[H264Session]`
lines and exactly 61 frame-complete lines; `RtpClient.sendRtpData()` logged 1367 times (matching the
packet volume through the dispatcher); `MediaRouter.handleVideoData()` logged exactly 61 times —
matching `H264Session`'s own frame count 1:1, confirming one call reaches `MediaRouter` per
assembled frame, no more, no less. Frame content was real, sane data (`frameType=I`,
`bytes=108795`, `codecType=H264`), not just correctly-shaped noise.

## `mediaSession` group aliases (`videoSession`/`audioSession`/`textSession`/`rtpSession`/`rtcpSession`)

Requested directly by the user, immediately after the `depacketize()` tracing above: rather than
listing all 6 video codec classes (or all 5 audio classes) by hand every time, allow
`debug["mediaSession"]`'s array to also accept a group alias matching the real
`mediaSession/videoSession`, `audioSession`, `textSession` directory split (plus `rtpSession` for
"all of the above combined" and `rtcpSession` for symmetry, even though `RTCPSession` was already
directly nameable on its own).

Deliberately kept as a **flat-array convenience, not a schema change**: `DebugTarget` stays
`boolean | string[]`, `DebugConfig`'s shape is untouched, and `validateDebugConfig` needed zero
edits — an alias is just another valid string in the same array a literal class name would go in,
so the existing "any string passes validation, unknown ones just never match anything" behavior
already covers it for free. Only `isDebugEnabled()` changed: a literal-name miss now falls through
to a second check against a new `MEDIA_SESSION_GROUPS` lookup table before returning `false`. A
nested-object schema (`mediaSession: {rtpSession: {video: true, ...}}`) was considered and rejected
as unnecessary complexity — the flat-array-with-aliases approach gives the same practical
expressiveness (any subset, at any granularity, mixed with individual names in one array) without a
new type shape, new validation code, or inconsistency with how the other four subsystems work.

**Verified live against the real camera**, in the same session as the `depacketize()` tracing above:
`debug["mediaSession"] = ["videoSession", ...]` (no `H264Session` named directly) correctly gated
`H264Session`'s new tracing — identical line counts to naming `H264Session` explicitly, confirming
the alias expansion works against real, not just unit-tested, matching.

## `debug` config now genuinely live-reactive, not just "read once at play() time"

Reported directly by the user, hitting exactly the limitation this file's own earlier `debug`-feature
entries already called out on purpose: `setRTSPOverWebSocketDebug({level: 'debug', '*': true})`
before playback started worked, but `setRTSPOverWebSocketDebug(null)` *during* playback had no
effect — packet-level tracing kept printing. The original design (see the `window.
setRTSPOverWebSocketDebug()` entry above) explicitly chose not to build this, reasoning it would
mean every dispatcher tracking and re-pushing into everything it's ever handed out — a real cost
that seemed disproportionate at design time. Once a real user actually hit the gap in practice
rather than it being a hypothetical, that cost was worth paying — this entry is that build.

**The mechanism, one link at a time** — every class in the propagation chain that already had a
`debug`/`setDebugConfig()` setter now also re-pushes into whatever it's *already holding*, not just
what it hands out to future callers:
- `RTSPOverWebSocket.ts`'s `debug` attribute case and property setter both now call a new private
  `pushDebugConfigToRunningPlayers()`, which sets `.debug` on `this.player`/`this.backupplayer` if
  either already exists (previously: only ever wrote `this.info.debug`, read again only on the
  *next* `play()`).
- `StreamPlayer.ts`'s `debugConfig` field is no longer `readonly` — it's now a real `set debug()`
  that re-applies to `mediaRouter`/`rtspClient` unconditionally and `rtpClient` if already
  constructed (it's built lazily in `startStreaming()`, may not exist yet even mid-setup).
- `MediaRouter.ts`'s `set debug()` now also re-applies to `_videoPlayer`/`audioPlayer`/
  `audioTalker`/`backupProvider`/`metaDataParser`, whichever already exist — `_videoPlayer` via
  `setDebugConfig(config, tagMode === 'video' ? 'VideoTagPlayer' : 'CanvasTagPlayer')` (MediaRouter
  already knows this from its own `tagMode`, same reasoning as the original wiring), the rest via
  their own plain `.debug =` setters.
- `RtpClient.ts`'s `set debug()` now also re-applies to every session already sitting in
  `sessionArray` (`session.setDebugConfig(config, session.debugComponentName)`) and
  `audioTalkSession` if present. This needed a small addition to `Session.ts`: a new public
  `debugComponentName` field that `setDebugConfig()` remembers, so `RtpClient` doesn't need its own
  parallel bookkeeping of which literal name belongs to which already-constructed session.
- `RtspClient.ts`'s `set debug()` now also re-applies to `this.transport` if already constructed.
- Two more hops handled for full-depth coverage, not just the hot path the user's own repro hit:
  `CanvasTagPlayer` overrides `setDebugConfig()` to also re-push into `renderer`/`stepVideoList`;
  `CanvasRenderer`'s own `set debug()` re-pushes into `drawer`/`mapDrawer` (recomputing the
  `Image2DCanvas`-vs-`YUVWebGLCanvas` name from its own `codecType`, same as the original wiring);
  `AudioPlayerGxx` overrides `set debug()` to re-push into `audioDecoder`, remembering the active
  decoder's name in a new `audioDecoderDebugName` field (promoted from what used to be a local
  variable inside `audioInit()`) so the override doesn't need to re-derive it.

**Deliberately not changed**: `VideoTagPlayer` has no child components needing this treatment (it
doesn't construct any sub-object that holds its own debug logger, unlike `CanvasTagPlayer`), so it
needed no override. `AudioPlayerAAC` (the unwired sibling of `AudioPlayerGxx` — see this file's
earlier `debug`-feature entry) wasn't touched for the same reason it was already out of scope: never
actually constructed by the default factory.

**How to apply going forward**: any *new* class added to this propagation chain that itself holds a
reference to an already-constructed child with its own debug logger needs this same
"also re-push to existing children" treatment in its own `debug` setter/`setDebugConfig()`
override from the start — it's the same silent, untestable-by-`tsc` gap the original `debug`
feature's own StreamPlayer→rtspClient/Transport gap turned out to be (see that entry above): nothing
throws, nothing fails a type check, the only symptom is "I turned it off and it's still logging,"
exactly what the user reported here.

**Verified live against the real camera, reproducing the user's exact repro**: `#btn-connect` →
`setRTSPOverWebSocketDebug({level: 'debug', '*': true})` → `#btn-play` → wait 3s (well past the
initial handshake, a genuinely already-running stream) → measured 2294 `[H264Session]`/`[RtpClient]`/
`[MediaRouter]` lines in the next 2s window → `setRTSPOverWebSocketDebug(null)` (returned `1`,
confirming it found and updated the live element) → measured the *same* 2s window immediately after:
**0** lines, while `el.readyState` stayed `1` (`PLAYING`) throughout, confirming the stream itself
was never disrupted by the toggle — only the tracing stopped, immediately, mid-stream, exactly as
asked.

**Follow-up question from the user, verified the same way**: does switching `level` (not clearing
`debug` entirely) also take effect immediately mid-stream — e.g. `{level: 'debug', '*': true}` →
`{level: 'info', '*': true}` while still playing? Same mechanism, so yes by construction (every
`debug` setter call rebuilds a fresh `DebugLogger` via `createDebugLogger(newConfig, ...)`
regardless of *what* changed in the new config, level included), confirmed live rather than just
reasoned from the code: level `'debug'` measured 1879 lines in a 2s window (1843 raw-packet +
36 frame-complete); switching to level `'info'` mid-stream (still enabled, `'*': true` unchanged)
measured 39 lines in the next 2s window — **all 39 frame-complete, zero raw-packet** — proving the
severity *comparison* itself re-evaluates against the fresh config, not just the on/off enable
state. `readyState` stayed `1` throughout here too.

## Default `level` changed from `'info'` to `'warning'`, plus a real miscategorization fix

Reported directly by the user, immediately after the level-switching verification above: even with
the level feature working correctly, the *default* (`'info'` when `level` is omitted) was still too
noisy in practice — every trace call in this codebase is `debug` or `info` severity, so `'info'` as
the default meant simply naming a component (with no `level` at all) produced a steady stream of
output. The user specifically called out `G711Session` and `H264Session` as the worst offenders,
and separately asked why `G711Session`'s `depacketize()` output showed up at `info` when
conceptually it felt like `debug`-level detail.

Two changes, addressing both symptoms:

1. **`DEFAULT_LOG_LEVEL` (`util/debugLog.ts`) changed from `'info'` to `'warning'`.** Since no
   `warning`/`error`-level call sites exist anywhere in this codebase yet, the practical effect is
   that enabling a component with no explicit `level` now produces **zero** output, not just
   reduced output — silent-by-default in practice, matching what a debug tool's resting state
   should feel like. Getting to `debug`/`info` output now always requires an explicit `"level"` key,
   which is itself a form of "I actually want to see this" confirmation.
2. **`G711Session`/`G726Session`/`OPUSSession` reclassified from `info` to `debug`** — this was a
   real design mistake, not just a symptom of the default being wrong. These three codecs have no
   packet-vs-frame distinction (one RTP packet is already one complete frame, RFC 3551/7587), so the
   original reasoning was "the single per-packet trace is also the frame-complete event, promote it
   to `info`." But that reasoning only looked at *semantics*, not *frequency* — G.711/G.726/Opus
   packetize far more often than video frames arrive (typically ~50/s vs. ~15-30/s), so tagging that
   line `info` made these three audio codecs noisier at the "meaningful milestone" tier than the
   video codecs' actual frame-complete events, despite carrying strictly less reassembly
   information per line. Fixed by keeping `depacketize()`-level output uniformly `debug` regardless
   of whether a codec happens to have a separate frame-assembly step — `AACSession`'s own
   `debug`(packet)/`info`(AU) split is correct and unaffected, since AAC genuinely has two distinct
   moments per packet.

**How to apply**: when deciding whether a trace call is `debug` or `info`-worthy, frequency matters
as much as semantic meaning — a technically-accurate "this is the assembled unit" justification
isn't enough on its own if that unit arrives at packet-rate rather than frame-rate. The right
question is "would enabling this component at the default non-`debug` threshold produce a
reasonable amount of output," not just "is this conceptually a complete unit." Verified via updated
unit tests (`debugLog.test.ts`'s `isLevelEnabled`/`createDebugLogger` suites now assert the
`'warning'` default) — `tsc -b` and the full suite (115 tests) both clean; not re-verified live
against the real camera for this specific change (a live check would just confirm "zero packet
noise, same as before" for a default that's simple, well-covered by existing unit tests, and
mechanically identical to the already-live-verified level-switching behavior from the entry above).

## RTSP Digest auth (`DigestGenerator.ts`/`RtspClient.ts`) rewritten for real RFC 7616 compliance

The user asked, after a general "why is it using MD5 instead of SHA256" question, to make sure the
digest-auth implementation actually satisfies **RFC 7826** (RTSP 2.0). Checked RFC 7826 §19.1.1
directly (fetched the real RFC text, not assumed from memory) rather than guessing: it says RTSP
Digest auth must "follow those defined in [RFC 7616]" specifically — **not** RFC 2617, which is
what `docs/player/02-network.md`'s `DigestGenerator` section had been citing as the primary
reference up to this point (with RFC 7616's SHA-256 support noted only as a bolt-on "point of
divergence"). Re-read RFC 7616's actual text next (also fetched directly, including its §3.9.1
worked example) and cross-checked the existing code against it line by line — found four real bugs,
not stylistic gaps, all previously *documented* in `docs/player/02-network.md` as "known
quirks"/"stricter than spec requires" without anyone having actually checked whether that stricter
behavior was still spec-conformant:

1. **`parseWWWAuthenticate()` searched for a quoted `algorithm="..."` in the challenge, but RFC
   7616 §3.3 specifies `algorithm` as an UNQUOTED token** (`algorithm=SHA-256`, confirmed
   character-for-character against §3.9.1's own example — `qop`/`realm`/`nonce`/`opaque` in the
   same challenge ARE quoted, `algorithm` uniquely isn't). This is the headline bug: a real,
   spec-compliant camera offering SHA-256 could never have that offer recognized at all — the
   regex literally can't match, `algorithm` silently stays `null`, and the code falls through to
   MD5 every single time, regardless of what the server actually advertised. This looked, from the
   outside, exactly like "the player always uses MD5" — which is precisely the symptom the user
   originally reported.
2. **`formDigestAuthHeader()`'s challenge-folding required `Qop`/`Algorithm`/`Opaque` to ALL be
   present together** before honoring any of them — RFC 7616 §3.3 treats these as three independent
   challenge fields (`opaque` is explicitly optional; a server can send `qop`+`algorithm` with no
   `opaque` at all, which is common). `DigestGenerator.Digest()`'s qop-vs-simple-formula selection
   had the identical bug (gated on all three instead of `qop` alone, per RFC 7616 §3.4.1/§3.4.3).
3. **`getAuthenticate()` quoted `algorithm`/`qop`/`nc` in the outgoing `Authorization` header** —
   RFC 7616 §3.4.5 requires those three specifically be UNQUOTED tokens, unlike every other field
   there (`username`/`realm`/`nonce`/`uri`/`response`/`cnonce`/`opaque`, which stay quoted). Many
   real servers are lenient about this, which is likely why it went unnoticed against the one real
   camera available for testing.
4. **Multi-challenge selection was "last `WWW-Authenticate` line wins," not RFC 7616 §3.7's
   "server lists challenges most-preferred-first, client uses the first one it understands."** Also
   fixed: a challenge's `qop` value is a quoted, comma-separated *list* (`qop="auth, auth-int"`) —
   the old code passed this raw list straight through as if it were the single-token value the
   `Authorization` response's own `qop=` field requires; `RtspClient.ts`'s new
   `selectSupportedQop()` now picks `"auth"` from the list (the only mode actually implemented —
   `Digest()`'s A2 never folds in an entity-body hash for `"auth-int"`).

Fix: `RtspClient.formDigestAuthHeader()` gained `SUPPORTED_DIGEST_ALGORITHMS`
(`MD5`/`SHA-256`, case-insensitive) and `selectSupportedQop()`, and now filters `digestInfo` to
real Digest challenges (`method` matches `/digest/i` and `nonce` non-empty — guards against the
naive header-line slice picking up trailing non-challenge text as a spurious "challenge" with
everything `null`) before picking the first understood one and copying its fields independently.
`DigestGenerator.Digest()`/`getAuthenticate()`/`parseWWWAuthenticate()` fixed as described above.
Added two `debugLog.debug()` trace points in `formDigestAuthHeader()` (challenges offered, and the
one selected) plus one logging the built `Authorization` header text, all gated through the
existing `debug` system from the prior phase of this session.

New `DigestGenerator.test.ts` (14 tests) verifies algorithm selection, response-formula selection,
`getAuthenticate()`'s quoted-vs-unquoted field shape, and `parseWWWAuthenticate()`'s unquoted-
algorithm parsing — several assertions built directly from RFC 7616 §3.9.1's own worked
username/realm/nonce/response values, not just internally-consistent round-trips. Full suite green
(129 tests, `tsc -b` clean, production build clean).

**Live-verified against the real Wisenet camera** (same one used throughout this session,
`192.168.214.39`, credentials in `.env`/scratch scripts only, never committed) via Playwright driving
a real Windows-side Edge over CDP (this sandbox's own WSL networking can't reach that camera's LAN
directly — confirmed via a timed-out `ping`/`/dev/tcp` — but the Windows host it runs alongside
can; a plain static file server was started under Windows' own `node.exe`, outside the repo, to work
around WSL→Windows `localhost` forwarding not working reliably for the demo server's own port in
this environment, given the two run in **mirrored** WSL networking mode where address routing
between the two sides can be inconsistent per-port). Result: full `Options → 401 → digest-retry (200)
→ Describe → Setup → Play → Playing` sequence succeeded, live video rendered (screenshot captured).
This particular camera's own challenge has **no `algorithm=` at all** (`hasOpaque=false` too) — so
this run exercises the "algorithm absent → default to MD5, `Qop` honored independently of
`Algorithm`/`Opaque`" path, not the new SHA-256 path (no SHA-256-capable RTSP device was available
to test against) — but it's the decisive regression check: the exact real-world shape that was
already working before this change (MD5, qop present, algorithm+opaque both absent) still works
identically after it, end-to-end, not just in isolated unit tests.

**How to apply**: when a codebase's own docs describe spec-adjacent behavior as a deliberately
"stricter than spec" or "known quirk" choice, that framing itself deserves a second look against
the actual RFC text before being taken as settled — this doc's own prior wording for bugs (2) and
(4) above ("stricter than RFC 2617 technically requires") was itself evidence nobody had actually
verified it against a real RFC section number, just noticed the divergence and rationalized it as
intentional. Fetching the actual RFC text (`curl` the plaintext `.txt` RFC — the `WebFetch` tool's
own small-model summarizer truncated large RFCs well before reaching the relevant section on this
same task, `curl`+`Read`/`grep` did not) and checking a real worked example character-for-character
is worth the extra step whenever "does this satisfy RFC X" is asked directly, rather than pattern-
matching from general HTTP-auth knowledge — the unquoted-`algorithm=` bug in particular would not
have been found without that direct text check, since "algorithm values are usually written in
quotes somewhere" is an easy, wrong, and highly plausible-sounding assumption.

## Demo server: `digestAlgorithm` session option to test-drive the player's SHA-256 digest path

Direct follow-up to the RFC 7616 digest-auth fix above. The real Wisenet camera used for live
verification only ever offers MD5 (no `algorithm=` at all in its challenge), so the fix's new
SHA-256 selection/hashing path had only ever been checked by unit tests, never against a real
Digest challenge/response round trip. The user asked whether the demo page could add a toggle to
make its own RTSP server side use SHA-256, specifically to close that gap — and it can, because
unlike the real camera, **this repo's own RTSP-over-WebSocket bridge (`src/server/rtspOverWebSocket/`)
is code this repo controls**, not a third-party device's firmware.

Added `CreateSessionRequest.digestAlgorithm?: 'MD5' | 'SHA-256'` (`src/server/types.ts`, default
`'MD5'`), validated in `sessionRoutes.ts` the same way as the existing optional `bFrames` field.
`rtspOverWebSocket/digest.ts`'s `verifyDigest()` gained an `algorithm` parameter (default `'MD5'`)
selecting `node:crypto`'s `sha256` vs `md5` for HA1/HA2/response — still qop-less either way, since
this bridge's challenge never sends `qop` regardless of algorithm (deliberate — see the function's
own doc comment on why: avoids needing server-side nc/cnonce session state for what's effectively a
loopback-adjacent relay). `rtspOverWebSocket/server.ts`'s `challenge()` now appends an **unquoted**
`, algorithm=SHA-256` to the `WWW-Authenticate` line when the session opted in — unquoted
specifically to match RFC 7616 §3.3 and exercise the exact `parseWWWAuthenticate()` parsing path
that was just fixed player-side, not just wire a working-by-coincidence quoted form.

`src/index.html`'s Server tab (Transcoding settings → Connection info) gained a "SHA-256 auth"
checkbox next to Session Username/Password — disabled whenever the existing "Use" auth toggle is
off (no auth session ⇒ no challenge ⇒ nothing for it to select), reflected back into the checkbox
when loading an already-running session's settings (mirroring `bFramesCheckbox`'s existing
pattern), and echoed into the session-status summary line (`auth: SHA-256`/`auth: MD5`, only shown
for an authenticated session).

**Live-verified end-to-end, entirely within this sandbox this time** (unlike the real-camera
verification above, this needs no Windows-side detour — the whole path is this repo's own local
YouTube-transcode pipeline, reachable directly from this WSL environment): started a session via
Playwright with the SHA-256 checkbox checked, connected the Player tab to it with `debug =
{level:'debug', network:['RtspClient']}`. Console trace confirmed: `challenges offered
[[method=Digest algorithm=SHA-256 qop=null]]` → `selected challenge algorithm=SHA-256 qop=none
hasOpaque=false` → a built `Authorization` header with unquoted `algorithm=SHA-256` and a SHA-256
`response` value → `ResponseCode: 200` on both the OPTIONS/DESCRIBE and SETUP retries → reached
`Playing`. This is the first real (non-unit-test) confirmation that the SHA-256 selection, hashing,
and header-formatting fix actually interoperates with a real Digest challenge/response exchange,
not just RFC 7616's own worked example numbers.

Separately, this same run hit an unrelated `Fail to append frame buffer to source buffer from
videoTagPlayer ... HTMLMediaElement.error attribute is not null` MediaSource error after reaching
`Playing`, which then triggered a tight disconnect/reconnect loop. Not investigated — it's a
video-tag MSE playback issue (headless-Chromium-specific H.264 profile/level quirk is the likely
culprit, unconfirmed), orthogonal to the Digest-auth exchange that had already completed
successfully (200 OK, `Playing` state reached) before this occurred. Worth a look if this
`digestAlgorithm` toggle is used again and playback itself needs verifying, not just the auth
handshake.

**How to apply**: when a fix's correctness has only been machine-checked (unit tests, RFC-example
arithmetic) and the one real device available for live verification can't exercise the new branch,
look for a controlled/self-owned counterpart that can be made to exercise it deliberately — this
repo's own demo server was already sitting right there as exactly that, rather than treating "no
SHA-256-capable camera available" as a hard stop on live-verifying the SHA-256 path at all.

## RFC 7616 fix broke SUNAPI-delegated digest auth on one real camera — a genuine device-to-device
## disagreement no static rule can resolve, needed per-response detection instead

Follow-up bug report, three days after the RFC 7616 digest-auth fix and its live-camera
verification above: the user connects to two real Wisenet cameras on the same LAN
(`192.168.214.32` and `.39`) — `.32` worked, `.39` got a `401 Unauthorized` even after re-entering
the correct password. My first live re-test (direct RTSP URL, credentials embedded, no SUNAPI)
showed **both** cameras working identically post-fix, which didn't match the report at all — until
the user pointed out the one variable that actually differed: they use **SUNAPI Manager**
(`RtspClient.ts`'s `sunapiClient`-attached path), my test didn't.

**Investigation, in order:**

1. Reproduced via the demo's "Connect via SUNAPI Manager" checkbox against `.39` and found the
   *first* real bug immediately: the digestauth CGI request showed `password=` — **completely
   empty**. `src/index.html`'s `attemptSunapiConnect()` sets `srcurlPlayerEl.username = username`
   after a successful `SunapiManager.init()` login but **never sets `.password`** — a pre-existing
   bug in this demo page since 2026-08-05 (confirmed via `git log -S`, predates and is unrelated to
   the RFC 7616 work), invisible until now because this was the first time this session actually
   drove the SUNAPI-checkbox flow with a real device. Fixed by adding the missing
   `srcurlPlayerEl.password = password;` line, with a comment explaining *why* it's still needed
   even though `sunapiClient` is attached (the SUNAPI-delegated digest path sends this password to
   the device's own `security.cgi?msubmenu=digestauth&action=view` helper on *every* challenge —
   it does not reuse the login session).
2. Fixed that, rebuilt, retried against `.39`: **still failed**, now with the correct password
   actually being sent. Captured the exact request/response (`Nonce=3A5C...`, `Qop=auth`,
   `Nc=00000001`, `Cnonce=xtmfXNwu`, returned `Response=a3c1875b...`) and hand-computed both the
   RFC 7616 qop-based formula and the plain (qop-less) formula in a throwaway `node -e` script using
   the same HA1/HA2 inputs. The device's returned hash matched the **plain** formula exactly, not
   the qop-based one — meaning the camera's digestauth helper **silently ignores** the
   `Qop`/`Nc`/`Cnonce` parameters it's given and always computes the old qop-less response, while
   the RFC 7616 fix's `getAuthenticate()` was (correctly, per the challenge) building a header that
   *claims* qop was used. The real RTSP server, seeing `qop=auth` in the header, verifies against
   the qop-based formula instead — mismatch, guaranteed 401 regardless of password correctness.
   First fix attempt: unconditionally strip `Qop` before calling `getAuthenticate()` in the
   SUNAPI branch, matching what this device's helper actually computes.
3. **That "fix" was wrong** — re-ran the identical live comparison against `.32` (the camera the
   user said *already worked*) and it now failed too. Hand-computed both formulas again for `.32`'s
   captured exchange: this time the device's returned hash matched the **qop-based** formula, not
   the plain one — the opposite of `.39`. **The two physical cameras' digestauth helper endpoints
   implement this differently** (almost certainly a firmware difference) — `.32`'s honors
   `Qop`/`Nc`/`Cnonce` and computes correctly from them, `.39`'s doesn't and always falls back to
   the legacy plain formula. There is no static rule (always-include-qop, always-omit-qop) that is
   correct for both; before the RFC 7616 fix, `data.Qop` was *never* set for either camera (the old
   all-or-nothing gate), which is why `.32` — whose real RTSP server strictly requires the qop-based
   formula — was **never actually working correctly via SUNAPI even before this week's fix**; it's
   likely the user hadn't hit that specific combination yet, or conflated it with the direct
   (non-SUNAPI) path elsewhere.
4. Real fix: since the JS side already holds the real password in-memory (it's what got sent to the
   CGI), it can independently recompute *both* candidate responses itself and check which one the
   device actually returned, without needing to guess or retry against the live RTSP server (which
   risks the account-lockout threshold documented elsewhere in this file). Added
   `resolveDigestHashType()` and `computeDigestResponseCandidates(data, nc, cnonce)` to
   `DigestGenerator.ts` (side-effect-free — explicit `nc`/`cnonce` params, unlike `Digest()`, which
   must not perturb the values already sent to the CGI) and wired them into `RtspClient.ts`'s
   SUNAPI success callback: compute both candidates, compare against the device's actual
   `responseValue`, and only strip `Qop` from the header if it matches the plain candidate and not
   the qop-based one. Confirmed live against both real cameras with the new code: `.39` logs
   "matched the qop-less formula" and reaches `Playing`; `.32` logs "matched the qop-based formula"
   and also reaches `Playing` — both succeed simultaneously with the same code, no per-device
   configuration needed.

New tests in `DigestGenerator.test.ts` for `resolveDigestHashType()`/`computeDigestResponseCandidates()`
use the real `.39` MD5 hashes captured live (`55597a641bf0fed3ad5472be6502893d` plain,
`12dec839c1f7fbdffdde52a94dcfb4c1` qop-based, same Nonce/Nc/Cnonce) rather than invented values, so
a future refactor that breaks the formula gets caught against a real, previously-verified answer.
Full suite green (136 tests), `tsc -b` clean.

**How to apply**: a fix that's provably correct in isolation (RFC-text-verified, unit-tested, even
live-verified against one real device) can still regress a *different* real-world code path if that
path depends on a second, independent, undocumented device behavior — here, "does this camera's
management-API digest helper actually implement qop." When two real devices of the same product
line disagree on an undocumented behavior like this, don't pick a static rule and move on to "fixed
one, broke the other" — the only robust answer is to make the client route around the ambiguity
entirely: recompute what's independently verifiable (both candidate formulas, since the password
was already in hand) and detect which one actually happened, rather than assuming. Also: a bug
report that contradicts a just-completed live verification is a signal to find the *exact* variable
that differs (here: SUNAPI Manager, which the previous verification pass never exercised) rather
than re-running the same successful test and reporting "can't reproduce" — the user's own
comparison of what differed between their setup and mine was what actually cracked this.

## Video never plays for OPUS-audio connections — a real `VideoTagPlayer` init-segment bug, not the reconnect race a prior session chased

User report (new session): "video doesn't play for connections where the audio codec is OPUS" —
no reconnect mentioned, no console errors. A prior session (see `docs/player/05-video-player-
rendering.md`'s 2026-09-07 History entries) had chased this exact symptom against a real H.265
camera (`.32`) through five rounds of live-tested fixes, all in `close()`/reconnect teardown code
(`endOfStream()`'s `readyState` guard, `sourceBuffer` nulling order, then a `SourceBuffer`-
membership check that went through `isSourceBufferAttached()` → `isSourceBufferDetached()`), ending
on an explicit "not yet re-verified live" note. Asked the user whether this was the same issue: yes,
and still failing silently after that fix.

**The prior investigation's fixes were all real, but they were chasing a red herring for this
report.** Root-caused instead by reproducing end-to-end against this repo's own YouTube-transcode
demo server (`src/server`) — no real camera needed, and critically, a **fresh, non-reconnect**
H.264+Opus session reproduced the identical black-screen/no-errors symptom, which by itself rules
out the whole `close()`/reconnect angle: this failure happens on the very first connection.

**How it was actually found** (headless Chromium via raw CDP, driven with a hand-rolled `ws`-based
script since no browser-automation package was installed and installing one wasn't attempted):

1. First reproduction attempts using the demo's REST API directly (no browser) couldn't show
   whether video actually rendered — sessions reached `status: "live"` fine for both AAC and OPUS,
   proving nothing about the player itself. Had to drive an actual browser.
2. `playwright`/`puppeteer` weren't installed, but a cached Playwright Chromium binary was present
   at `~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome` (left over from earlier work in
   this environment) — launched directly with `--headless=new --remote-debugging-port=...` and
   driven with a ~150-line raw CDP client (`Runtime.evaluate`/`Page.navigate`/
   `Page.captureScreenshot`/`Page.addScriptToEvaluateOnNewDocument` over the `ws` package already
   in `node_modules`). No new dependency added to the repo itself.
3. First attempts produced nothing (state stuck `STOPPED`, no player element at all) — turned out
   to be test-script mistakes, not app bugs: (a) the demo's "Connect" button only mounts the
   `<rtsp-over-websocket>` element, a separate "Play" button actually starts it — never clicked in
   the first pass; (b) the session defaulted to the probed source's max resolution (8K), which
   legitimately exceeds `MediaRouter.ts`'s `FHD_SIZE`/MSE-support check and fails with an unrelated
   "Not enough decoding for current profile" error — fixed by explicitly selecting 480p.
4. With both fixed, OPUS reproduced cleanly: `state: PLAYING`, statistics panel showing chunks
   received and growing, but the video area stayed solid black indefinitely. A same-setup AAC run
   (identical resolution/video codec/device type) rendered real frames immediately — isolating the
   difference to the audio codec choice alone, nothing else.
5. Couldn't inspect the element's internals directly at first — assumed a closed shadow root
   (`el.shadowRoot` was `null`), but `RTSPOverWebSocket.ts` doesn't use shadow DOM at all; the
   element's content is plain light-DOM children, so the fix was just querying `el` directly
   instead of `el.shadowRoot`. Also monkey-patched `Element.prototype.attachShadow` (harmless
   no-op here since it's unused) and `URL.createObjectURL` (to capture the internal `MediaSource`
   object) via `Page.addScriptToEvaluateOnNewDocument`, in case either was needed — the
   `createObjectURL` capture turned out to be the useful one.
6. With direct access to `videoElement.error` (populated by the `MediaSource`/decoder pipeline, but
   never read by anything in this codebase — see the masking bug below), the real error appeared
   immediately: `PipelineStatus::CHUNK_DEMUXER_ERROR_APPEND_FAILED: "audio object type 0x40 does
   not match what is specified in the mimetype"`. `MediaSource.readyState` had gone to `'closed'`.

**Root cause**: `VideoTagPlayer.init()` pre-seeds `this.opusActive` from the SDP-derived
`audioCodecHint` (a real fix from 2026-08-11, documented in `05-video-player-rendering.md`'s
`setAudioInfo()` entry) specifically so the *first* `SourceBuffer` — created at the first video
I-frame, which can easily arrive before the first audio RTP packet on a live stream — declares the
right `'opus'` MIME `codecs` string instead of defaulting to AAC's `'mp4a.40.2'`. But that fix only
covered the `SourceBuffer`'s declared MIME type. It left a second field, `this.audioInfo` — which
controls what `createInitSegment()` actually *writes* into the init segment's audio `stsd` box
(`mp4Generator.js`: `opusSample()`/`dOps()` for Opus vs. `audioSample()`/`esds()` for AAC) —
unseeded, still at its class-field default (`codecType: 'AAC'`). So the *very first* init segment,
built before any real Opus audio packet has run `setAudioInfo()`, declared `opus` in the
`SourceBuffer`'s MIME type while its actual `stsd` box still contained an AAC `esds` (object type
`0x40`) — an internally self-contradictory init segment. Chrome's demuxer correctly rejects this
outright rather than guessing, closing the whole `MediaSource`. This isn't a rare race: for a live
H264/H265 stream, the first video keyframe reaching the player before the first audio packet does
is the *common* case, not an edge case — which is why every OPUS connection failed, not just some.

Fix: seed `this.audioInfo` with provisional Opus-shaped values (mirroring what `setAudioInfo()`'s
own Opus branch builds) alongside `opusActive` in `init()`, whenever the hint says Opus. The
existing `opusActiveIsHintOnly` mechanism (already there for exactly this kind of provisional-value
problem) still forces the first real Opus `setAudioInfo()` call to overwrite these with the real
`channelCount`/`sampleRate` once known, so nothing downstream needed to change.

**Second, independent bug, found by the fact that this was possible to miss for so long**: none of
this ever produced a console error or callback, on either the prior session's real-camera
investigation or this one's early attempts — because `mediaSourceEventListener`'s
`'error'`/`'sourceclose'`/`'sourceended'` cases and `videoElementEventListener`'s `'error'` case
were *all* just `default: break`. Any `<video>` element pipeline failure of any kind — this one, or
a future unrelated one — dies completely silently, indistinguishable from the player just being
idle. Fixed the `<video>` element side (`videoElementEventListener`'s `'error'` case now reports
`videoElement.error` via `errorCallback`, new code `0x0908`) since `.error` is only ever set on a
genuine failure, never during normal `close()` — no false-positive risk. Left
`mediaSourceEventListener`'s own cases alone since `'sourceclose'` also fires during ordinary
teardown and the `<video>` element's `'error'` event reliably fires alongside any real
`MediaSource`-level failure anyway.

Verified: rebuilt (`npm run build:player:dev`), reran the identical OPUS scenario against the fixed
build — `video.currentTime` advancing, `readyState: 4`, `error: null`, `MediaSource.readyState:
'open'`, buffered range growing, screenshot showing the same real decoded frame the AAC control
case showed. `npm run test:player` still green (136 passed; the only failure is the pre-existing
`SunapiManager.live.test.ts`, expected without a real camera — see `CLAUDE.md`).

**How to apply**: when a bug report's symptom matches a past investigation's, verify the actual
*mechanism* still applies before continuing to patch along the same path — this session almost
kept extending the reconnect/`close()` investigation on the strength of "user says it's the same
issue," when the fastest way to falsify that assumption (reproduce fresh, no reconnect, via the
repo's own demo server instead of insisting on the real camera) immediately proved it wasn't. A
`SourceBuffer`/`MediaSource` pipeline error is invisible by default in this codebase — its
`'error'` events were never wired to anything — so any future "silently doesn't play" report should
have the fix above (or a `debug`-gated equivalent) available to actually see what happened, instead
of re-deriving "it fails silently" as a starting fact each time. When two fields both need to
reflect "which codec is really active" (here, `opusActive` for the MIME string and `audioInfo` for
the actual box content), seeding one from a hint and not the other is a trap that only manifests
under a specific arrival-order race — grep for every field a "pre-seed from hint" comment doesn't
mention before assuming the seeding is complete.

## Demo page Server panel: reflected running-session settings could get stuck on F5, plus Session Password never survived a reload

User reported two things about `src/index.html`'s Server panel: (1) wanted the Session Password
field included in the already-existing "reflect a running transcode session's real settings back
into the form" feature (`reflectRunningSessionSettings()`), and (2) F5/refresh sometimes left the
panel not reflecting the running session at all.

**(1) is a real, permanent gap, not a bug**: `PublicSession.request` in `src/server/types.ts` is
`Omit<CreateSessionRequest, 'password'>` on purpose — the server never returns the plaintext
password, by design (Digest auth means it has no business retaining it past session creation). So
it can never come back from `GET /api/sessions[/:id]` the way every other field does. Fixed
client-side only: `rememberSessionPassword()`/`recallSessionPassword()` stash `{sessionId,
password}` in `sessionStorage` (not `localStorage`) at session-creation time, keyed by session id,
and `reflectRunningSessionSettings()` restores it only on an exact id match. `sessionStorage` is
the right tool here specifically because it survives an F5 in the *same tab* but not a fresh
tab/new window/another device — matches "the tab that started this session should get its password
back," not "remember every password forever everywhere."

**(2) turned out to be real and reproducible, not a one-off**: verified with a `jsdom`-driven test
(no real browser tool available in this environment) that loaded the actual `dist/index.html`, ran
its real inline script with a mocked `fetch`, and simulated an F5 by constructing a fresh `JSDOM`
instance against the same HTML (carrying `sessionStorage` over by hand, since a real F5 in one tab
does exactly that). Root cause: `reflectRunningSessionSettings()`'s Resolution field was populated
*only* by re-probing the session's YouTube URL over the network (`GET /api/youtube/probe`, a real
`yt-dlp` call — see this file's YouTube 403/PO-Token entries for how flaky that path already is),
and the whole `#transcoding-settings-fieldset` stayed disabled until that probe resolved
(`lastProbe` gates `updateTranscodingSettingsAvailability()`). Every *other* field was set
synchronously from the session response itself and always worked — only Resolution (and, as a side
effect, the whole fieldset's disabled state) depended on that extra network round-trip succeeding.
On a slow or failing re-probe, the panel looked like reflection silently didn't happen at all, even
though 90% of it had.

Fix: split resolution reflection into two steps. Step 1, synchronous, using only data the session
response already carries (`s.request.resolutionHeight` plus `s.probe.{title,durationSec,maxHeight}`
— `PublicSession.probe` is `Pick<YoutubeProbeResult, 'title'|'durationSec'|'maxHeight'>`, no
`availableResolutions` ladder) — builds a one-entry `<select>`, sets a synthetic `lastProbe` so the
fieldset unlocks immediately, and shows a real (if incomplete) probe-result line. Step 2, unchanged
from before: the network re-probe still runs in the background to recover the *full* resolution
ladder (needed so the user can pick a different height for the *next* session); on success it
replaces the dropdown, on failure the field simply stays a usable one-entry dropdown instead of
blank-and-disabled. Verified both the success and induced-failure (`502` from the mocked
`/api/youtube/probe`) paths via the same `jsdom` harness — value/options count/fieldset-disabled/
button-disabled state all correct in both.

**How to apply**: when a "reflect current state into the form" feature depends on more than one
async source, don't gate the *entire* feature's visible success on the slowest/flakiest one if a
cheaper, already-available subset of the data can stand in — degrade one field's edit-ampleness
(here: only one resolution choice until the full probe lands) rather than the whole panel's
apparent correctness. No headless-browser tooling was set up in this environment; `jsdom` (already
a `devDependencies` entry, used for `vitest`'s DOM environment) plus a hand-mocked `window.fetch`
was enough to drive the real page script and catch this without needing one.

## MJPEG transcode sessions reached `status: "live"` and played fine on a real camera, but showed nothing from this repo's own demo server — ffmpeg's MJPEG encoder needed three RTP/JPEG-specific flags

User report: selecting MJPEG as the Video codec in the Server panel and connecting from the Player
tab shows nothing — a real camera's own MJPEG stream plays fine, only this repo's own YouTube-
transcode demo path is affected.

**How it was found**: this environment has no browser-automation package installed, but (as in a
prior session's OPUS investigation, see this file's own entry above) a cached Playwright Chromium
binary was present at `~/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome`, driven with a
hand-rolled CDP client over the `ws` package already in `node_modules` (~50 lines, `Page.navigate`/
`Runtime.evaluate`/`Network.enable`+`webSocketFrame{Sent,Received}`/`Page.captureScreenshot`). No
new dependency added.

1. Started `src/server` for real (it was already running from earlier in this session), created a
   fresh no-auth MJPEG session directly via `POST /api/sessions` (sidestepping the Server panel's
   own probe/Start UI flow — irrelevant to what's actually broken) at 480p to keep ffmpeg's encode
   load light, confirmed it reached `status: "live"`.
2. Drove the real demo page's Player tab through the actual `<rtsp-over-websocket>` element (fill
   `f-hostname`/`f-port`/`f-channel`/`f-profile`(`MJPEG`)/`f-device`(`nvr`), click `btn-connect`
   then `btn-play`) and inspected the mounted element after a few seconds: `state: PLAYING`, no
   error event fired, but the rendered `<video>`/`<canvas>` (whichever the renderer picked) stayed
   completely black — a `getImageData()` scan found zero non-black pixels. Same silent-failure
   shape as the OPUS bug this file documents above (`state` and the absence of an `error` event are
   not proof anything actually rendered).
3. Set `playerEl.debug = {'*': true, level: 'debug'}` before Play and re-ran: the full internal log
   showed `[RtpClient]`/`[OPUSSession]`/`[MediaRouter] handleAudioData()` firing continuously for
   the audio track (`interleavedId=2`) — but *zero* log lines anywhere for video (`interleavedId=0`)
   or `MjpegSession` at all. Not a depacketizer bug — video RTP data was never even arriving
   client-side.
4. Captured the raw WebSocket frames via CDP's `Network.webSocketFrameSent`/`webSocketFrameReceived`
   (binary opcode, `$`-prefixed interleaved RTP frames after base64-decoding) and confirmed the
   RTSP handshake itself was flawless: DESCRIBE's SDP had a normal `a=rtpmap:26 JPEG/90000` line
   (ruling out an earlier hypothesis — that MediaMTX might omit the `rtpmap` line since payload
   type 26 is a static/well-known RFC 3551 type and technically doesn't require one; it doesn't
   omit it), both SETUP requests (trackID=0 video, trackID=1 audio) got clean `200 OK` with correct
   `interleaved=0-1`/`interleaved=2-3` transport assignments, PLAY succeeded for both tracks — yet
   over ~3s of `$`-frame capture, every single one was channel 2 (audio); channel 0 (video) frame
   count was exactly zero.
5. To rule out this repo's own `rtspOverWebSocket/server.ts` bridge (a byte-for-byte relay whose
   only conditional drop path, `keyframeGate.ts`, explicitly disables itself for any codec that
   isn't H.264/H.265 — confirmed by reading it, MJPEG takes the always-forward path), connected a
   second raw RTSP client *directly* to MediaMTX on port 8554 (bypassing the bridge entirely) and
   replayed the identical DESCRIBE/SETUP/PLAY sequence: **identical result** — channel 0 empty,
   channel 2 flowing. This exonerated every line of this repo's own server code; the bug was
   upstream, between ffmpeg (the publisher) and MediaMTX.
6. Reproduced with a synthetic, YouTube-independent `ffmpeg -f lavfi -i testsrc=... -f lavfi -i
   sine=... -c:v mjpeg -q:v 5 -vf scale=-2:480 ... -f rtsp rtsp://127.0.0.1:8554/<test-path>` (no
   yt-dlp/network dependency, fast iteration) with full `-loglevel info` stderr visible directly —
   and there it was, once per frame: `[rtp @ ...] Only 1x1 chroma blocks are supported. Aborted!`.
   `-stats`' `frame=` counter kept climbing the whole time (encoding itself was succeeding) — the
   *packetizer* (ffmpeg's RTP/JPEG muxer) was silently discarding every single video frame instead
   of ever writing it to the wire, which is exactly consistent with steps 3-5's total silence.

**Root cause**: RFC 2435 (JPEG-over-RTP) only supports 4:2:0/4:2:2 chroma subsampling — no 4:4:4,
no arbitrary layouts. `videoEncoderArgs()`'s MJPEG branch in `transcodeSession.ts` was the *only*
video-codec branch with no explicit `-pix_fmt` (H264/H265/AV1/VP8/VP9 all force `yuv420p`) — without
one, ffmpeg's format auto-negotiation for the `mjpeg` encoder, fed from this pipeline's decoded
YouTube source, can land on a chroma layout RFC 2435 can't represent at all, and the muxer aborts
every frame rather than guess. Adding `-pix_fmt yuvj420p` alone traded that failure for an equally
total, equally silent second one: `RFC 2435 requires standard Huffman tables for jpeg` — the `mjpeg`
encoder's own default (`-huffman optimal`, a custom per-frame Huffman table, confirmed via `ffmpeg
-h encoder=mjpeg`) has nowhere to go in the RTP/JPEG payload format at all (it only carries
quantization tables, never Huffman tables — receivers are assumed to already have the standard
ITU-T81 ones), so `-huffman default` is required too. A third, this time non-fatal, warning (`RFC
2435 suggests two quantization tables, 1 provided`) remained until `-force_duplicated_matrix true`
was added — confirmed via the same `ffmpeg -h encoder=mjpeg` listing, whose own description reads
"Always write luma and chroma matrix for mjpeg, useful for rtp streaming."

Fix: `videoEncoderArgs()`'s `'MJPEG'` branch now passes all three flags together. Verified via the
synthetic-source raw-RTSP-to-MediaMTX test from step 6 that video packet count went from 0 to ~790
over 12s once all three were present (0/0/793 progression as each flag was added one at a time —
first fixed the abort, which surfaced the Huffman error, which surfaced the quant-table warning).
Then verified end-to-end for real: rebuilt (`npm run build:server`), restarted `src/server`,
created a fresh real YouTube-sourced MJPEG session, replayed the exact CDP Player-tab repro from
steps 1-2 — statistics panel now shows real `Frames: 120 recv, 1 dropped` / `Rate: 673 Kbps avg` /
`24 fps`, `<video>` element `readyState: 4` with `currentTime` visibly advancing, and a screenshot
shows an actual decoded Big Buck Bunny frame rendering.

**How to apply**: "the connection succeeds and reports `PLAYING`/`live` with no error" proves
*nothing* about whether frames are actually flowing for a given codec — this is now the *second*
codec-specific silent-black-screen bug found this way (see the OPUS entry above), and both needed
an actual byte-level trace (WebSocket frame capture / raw RTP client) rather than trusting
higher-level state to catch. When a demo-server-generated stream misbehaves but a real camera
doesn't, suspect the *encoder's own output flags* before suspecting this repo's relay/bridge code —
bisecting the pipeline stage-by-stage (client ← bridge ← MediaMTX ← ffmpeg), each confirmed innocent
before moving on, found the real layer in a few steps instead of guessing. `ffmpeg -h encoder=<name>`
listing an encoder's own `AVOptions` (here: `-huffman`, `-force_duplicated_matrix`) is worth checking
whenever a codec-specific muxer/RTP error mentions something the general `videoEncoderArgs()`
flags (`-pix_fmt`, `-preset`, etc.) don't already cover — several of this codebase's other codec
branches (AV1/VP9's `-strict experimental`, H.264/H.265's `repeat-headers`) were found the same way.

## ONVIF overlay drawing stole main-thread time from video decode/paint — reported live as "playback stutters whenever bounding boxes are being drawn"

Reported directly by the user (`wisenet-camera-discovery`'s player): video playback visibly stutters
specifically while the ONVIF Event bounding-box overlay is actively drawing, not otherwise. Traced by
tracing the call chain rather than guessing: `MediaRouter.ts`'s `handleMetadata()` calls
`MetaDataParser.parse()` synchronously from the *same* demux dispatch loop that also routes video/audio
RTP data (`handleVideoData`/`handleAudioData`, same call site pattern) — so any heavy work triggered
from a metadata frame runs on the main thread in the same tick as the video pipeline, not off to the
side. From there: `MetaDataParser.parse()` -> `RTSPOverWebSocket.onRTSPOverWebSocketMeta()` ->
`OnvifOverlay.render()`, all synchronous.

**Confirmed via benchmark** (a temporary vitest+jsdom test, deleted after use — not left in the repo):
simulating 90 metadata frames (30fps for 3s) through the real XML-parse -> JSON-stringify ->
`parseOnvifVideoAnalyticsFrame` -> `OnvifOverlay.render()` pipeline showed `render()` itself dominating
(70-90% of per-frame cost), scaling with object count — 1.0ms/frame at 1 object, 4.1ms/frame at 20
objects (12.3% of a 30fps frame's 33.3ms budget), *in jsdom*, which has no real layout engine at all.
Real-browser cost is understated by that benchmark, not overstated — see the next paragraph.

**Three concrete overload sources found**, in descending order of actual impact:
1. `OnvifOverlay.render()` did a full `container.removeChild()` sweep plus fresh
   `createElement()`/`appendChild()` for every object on *every single call* — i.e. every metadata
   frame, not just when the object count changed. Real ONVIF analytics streams can send one frame per
   video frame while an event is active, so this was continuous DOM churn, not an occasional spike.
2. `RTSPOverWebSocket`'s `renderOnvifOverlay()` read `container.clientWidth`/`.clientHeight` right
   after `OnvifOverlay.render()`'s own DOM writes, on every metadata frame. Reading a layout-geometry
   property immediately after a DOM write forces a synchronous browser reflow ("layout thrashing") —
   jsdom has no layout engine, so this cost doesn't even show up in the benchmark numbers above; the
   real-browser number is worse than what was measured.
3. `MetaDataParser.parse()` already `JSON.stringify()`s the parsed XML into `.json` (for the public
   `'meta'` DOM event contract), and `parseOnvifVideoAnalyticsFrame()` then `JSON.parse()`s that same
   string straight back into an object — a redundant object->string->object round trip on every frame.
   Individually small, but pure waste layered on top of (1) and (2).

**Fixed**, all three, without changing the public `'meta'` DOM event contract (`{ json, xml }`) or
`OnvifOverlay`'s "full refresh every frame, no cross-frame object tracking" design principle (DESIGN.md
§2.7) — every value drawn is still fully recomputed from scratch each `render()` call, only the
underlying DOM/JS objects are recycled:
1. `OnvifOverlay` now pools box/label `<div>` pairs indexed by position (`resizePool()`), growing/
   shrinking only the delta when the object count changes and reusing existing nodes (style-property
   writes only, no create/destroy) when it doesn't. Falls back to a full pool clear when there's
   nothing to draw at all, matching the exact DOM-node-count behavior `OnvifOverlay.test.ts` already
   asserted (no test changes needed).
2. `RTSPOverWebSocket` now maintains `onvifContainerSize` via a `ResizeObserver` on
   `rtspOverWebSocketWrapperElement` (set up once in `updateRendering()`, disconnected in
   `disconnectedCallback()`) instead of reading `clientWidth`/`clientHeight` inside
   `renderOnvifOverlay()` every time — write (on an actual resize, rare) and read (every metadata
   frame, frequent) are now decoupled, so the frequent path never touches layout.
3. `MetaDataParser.ParsedMetaData` gained an additional `jsonValue` field carrying the pre-stringify
   parsed object as-is (only used internally — `RTSPOverWebSocket`'s `dispatch('meta', ...)` still only
   forwards `{ json, xml }`, so the public event shape is unchanged). `onvifMetadata.ts`'s
   `parseOnvifVideoAnalyticsFrame(json: string)` was split into a thin `JSON.parse` + delegate wrapper
   around a new exported `parseOnvifVideoAnalyticsFrameFromValue(parsed: unknown)`, which
   `RTSPOverWebSocket.onRTSPOverWebSocketMeta()` now calls directly with `meta.jsonValue`, falling back
   to the string path only if `jsonValue` is absent.

**Verified**: `npx tsc -b --force` clean; `npx vitest run` full suite passes, including two new
regression tests — `OnvifOverlay.test.ts`'s "reuses the same box/label DOM nodes across renders with an
unchanged object count" (asserts node identity across two `render()` calls, not just visual output) and
`onvifMetadata.test.ts`'s "produces the same result as `parseOnvifVideoAnalyticsFrame(JSON.stringify(value))`"
(cross-checks the two entry points agree).

**How to apply**: "stutters specifically while X is happening" is a strong signal to look at what runs
synchronously in the *same call stack* as the thing that stutters, not just at X's own cost in
isolation — here, the real leverage wasn't optimizing metadata *parsing* (cheap on its own) but finding
that its DOM/layout side effects shared a thread, and a tick, with video decode/paint. A jsdom benchmark
is useful for finding which *piece* of a DOM-touching pipeline dominates cost (relative comparison), but
treat its absolute numbers as a floor, not a ceiling, for anything involving real layout (`clientWidth`/
`clientHeight`/`getBoundingClientRect`/etc.) — jsdom has no layout engine, so forced-reflow costs that
are very real in an actual browser are invisible in that environment.

## Added a WASM-vs-WebCodecs flag for G.711/G.726-to-AAC transcoding, to let the user A/B test the earlier `DEMUXER_UNDERFLOW` hypothesis on real hardware

Direct follow-up to the ONVIF-overlay-overload entry above, same investigation thread: the user
separately reported real-camera sessions using G.711 audio hitting frequent `DEMUXER_UNDERFLOW` on
both the audio and (less often) video `SourceBuffer` tracks, with the `<video>` element cycling
`kPause`/`kPlay`. Static analysis (no real device available in this WSL2 sandbox — see `README.md`'s
networking note) found two real architectural facts worth recording, independent of whether they
turn out to be *the* root cause:

1. `VideoTagPlayer.ts`'s G.711/G.726 audio path posts every single RTP frame to a WASM
   (`AssemblyTranscoder`) Worker with **no backpressure at all** (`createAudioSample()`'s
   `audiotranscoderWorker.postMessage({type:'transcode', ...})`, unconditional). If per-frame
   transcode latency ever exceeds the RTP arrival interval, the Worker's own message queue grows
   unboundedly with no caller-visible signal.
2. Video and audio segments share **one** `SourceBuffer` and **one** `segmentArray` append queue
   (`createVideoSegment()`/`createAudioSegment()` both `push()` onto it; `appendSegmentToSourceBuffer()`
   drains it one `appendBuffer()` at a time, MSE-serialized). A backlog on the audio side can
   therefore delay video segments sitting behind it in the same queue — a plausible mechanism for
   why the user's log showed occasional *video*-side underflow too, despite video not depending on
   the G.711 transcoder at all.

**User's request**: keep the existing WASM path completely intact (not remove/replace it), and add a
way to switch to the browser's native WebCodecs `AudioEncoder` instead, controlled by a new
`RTSPOverWebSocket.ts` attribute changeable dynamically (not just read once at connect).

**Design decisions worth recording** (see `docs/player/05-video-player-rendering.md`'s matching
History entry and "Audio encoder selection" section for the full mechanics):

- **Output codec stays AAC on both paths — deliberately not switched to Opus.** WebCodecs' `AudioEncoder`
  has broader native *Opus* encode support than AAC encode across browsers, and `VideoTagPlayer.ts`
  already fully supports Opus as a native `SourceBuffer` audio family (`opusActive`/
  `sourceBufferAudioIsOpus`) — so encoding to Opus instead would have been technically easier to get
  running in more browsers. Rejected anyway: MSE forbids changing a `SourceBuffer`'s codecs string
  after creation, so switching families would mean the new flag also changes *what the camera's
  audio gets declared as* mid-architecture, not just *which code produces the AAC bytes* — a much
  larger blast radius than the user actually asked for ("WASM 그대로 사용하고 flag로 WebCodecsAudioEncoder를
  쓸지 결정"). Keeping AAC on both paths means the flag is a pure implementation swap: both
  `initAudiotranscoderWasm()`'s WASM output and the new `WebCodecsAudioEncoder`'s output re-enter the
  exact same `createAudioSample(data, audioInfo, 'AAC')` call, so every downstream muxing/timing
  decision (`esds` box construction, `realAacActive`, etc.) is fully shared and unaffected by which
  path produced the bytes.
- **PCM decode for the WebCodecs path reuses existing code, avoiding WASM entirely on that side
  too.** `src/player/listen/decoder/G711AudioDecoder.ts`/`G726xAudioDecoder.ts` already implement
  G.711 (pure lookup-table math, genuinely trivial cost) and G.726 (ADPCM) decode to PCM in plain JS,
  for the unrelated "Listen" (Web Audio) feature. `VideoTagPlayer.ts`'s new `pcmDecoder` field reuses
  these directly rather than writing a third G.711/G.726 decoder or trying to extract a decode-only
  mode from the combined decode+encode WASM `AssemblyTranscoder`.
- **WASM is left uninitialized (not just unused) when WebCodecs is the active choice** — the point of
  the mode is to avoid the WASM/Worker-init cost, not just to avoid calling it once ready. This
  creates one accepted, documented gap: a G.711/G.726 frame arriving in the brief window between
  choosing WebCodecs and its async `AudioEncoder.isConfigSupported()`/`configure()` resolving is
  dropped rather than falling back to an uninitialized WASM worker for just that window. A runtime
  failure *after* successful configuration (`onError`/a later `isConfigSupported` miss) does lazily
  bring up WASM at that point, via `handleWebCodecsAudioEncoderFailure()` — recovers audio on the very
  next frame instead of staying silent for the rest of the session.
- **Attribute wiring copies the `debug` attribute's live-refresh chain exactly** (`RTSPOverWebSocket.ts`'s
  `audioencodermode` attribute/property → `pushAudioEncoderModeToRunningPlayers()` →
  `StreamPlayer.set audioEncoderMode()` → `MediaRouter.set audioEncoderMode()`/
  `VideoPlayerLike.setAudioEncoderMode?` → `VideoTagPlayer.setAudioEncoderMode()`), rather than the
  "read once at `play()` time" pattern most other attributes use — this was a direct, explicit part
  of the user's request (dynamically changeable while already connected, not just at the next
  connection).

**Verified**: `npx tsc -b --force` clean; `npx vitest run` full suite passes (143/145 — the 2 failures
are the pre-existing `SunapiManager.live.test.ts`, which needs a real device at a hardcoded LAN IP
and fails the identical way with or without this change), including a new
`WebCodecsAudioEncoder.test.ts` (mocked `AudioEncoder`/`AudioData` globals, since jsdom implements
neither) covering the unsupported-API-throws, `isConfigSupported()`-false-calls-`onUnsupported`,
successful-encode-round-trip, and closed-encoder-is-a-no-op cases.

**Not yet verified against a real device** — same limitation as the ONVIF-overlay-overload entry
above (this repo's WSL2 dev sandbox can't reach real camera UDP/RTSP/TLS traffic at all, see
`README.md`'s networking note). Whether `audioencodermode="webcodecs"` actually reduces
`DEMUXER_UNDERFLOW` frequency on the reporting user's real G.711 camera is an open question this
feature exists specifically to let them answer.

## Live-mode Pause/Play/Pause loop after minimizing/restoring the browser — `onVisibilityChange()`'s catch-up jump was too small to actually recover, not just occasionally late

Same investigation thread, direct follow-up: the user kept seeing `DEMUXER_UNDERFLOW` on both audio
and video `SourceBuffer`s, then added the key detail that pinned it down — it happens "특히 브라우저는
최소화 했다가 다시 보이면" (especially when the browser is minimized then shown again), and
"결과적으로 Pause > Play > Pause 가 지속적으로 발생합니다" (results in a continuous Pause > Play >
Pause cycle, not a one-time stall).

This pointed straight at `onVisibilityChange()`'s existing Live-mode fix (see
`05-video-player-rendering.md`'s History: "minimizing the browser then restoring it left Live
playback permanently stopped" — already fixed once, by calling `videoUpdating()` on visibility
restore). Reading `videoUpdating()`'s Live branch found the real gap: its catch-up jump target is
`endTime - defaultDelay`, and `defaultDelay` is a *small* per-browser constant (`CHROME_DEFAULT_DELAY_TIME
= 0.3`, `SAFARI_DEFAULT_DELAY_TIME = 0.4`, `OTHER_DEFAULT_DELAY_TIME = 0.7`) — sized for correcting a
few hundred milliseconds of steady-state jitter during normal playback, not for resuming after a real
multi-second-or-longer background gap. After a real background period, browsers commonly freeze a
hidden tab's `<video>` clock (`currentTime` stops advancing) while RTP delivery and `SourceBuffer`
appends keep running regardless (documented in this file's existing `changeCurrentTime()`/
`onVisibilityChange()` comments) — so on refocus, `endTime` can be far ahead of `currentTime`, and
landing only 0.3-0.7s behind that freshly-grown `endTime` risks the decoder not actually having
anything ready to play at that exact spot yet. Landing there re-fires `'waiting'`, which calls
`videoUpdating()` again, which computes the *identical* too-small jump again — an indefinite
Pause/Play/Pause loop, not a single missed catch-up. This exactly matches every detail the user
reported: triggered by minimize/restore specifically, doesn't self-recover, and manifests as
continuous Pause/Play cycling rather than a one-time stall.

**Fix**: a new `visibilityResumeUntil` field (a `performance.now()` deadline). `onVisibilityChange()`'s
Live branch arms it to `now + VISIBILITY_RESUME_COOLDOWN_MS` (5000ms) before calling
`videoUpdating()`. While armed, `videoUpdating()`'s Live-branch jump target uses `defaultDelay *
VISIBILITY_RESUME_DELAY_MULTIPLIER` (5x — e.g. 1.5-3.5s instead of 0.3-0.7s) instead of the bare
`defaultDelay`, for *every* call during that window (`'waiting'`, `'updateend'`, `'durationchange'` all
route through the same `videoUpdating()`, not just the triggering `onVisibilityChange()` call) —
deliberately not a one-shot larger margin only on the first call, since if that first jump still
isn't enough, a subsequent retry falling back to the small margin would just reintroduce the same
loop. The existing `if (tempCurrentTime > startTime && tempCurrentTime < endTime)` guard already
degrades this safely if the buffered range genuinely isn't wide enough yet to support the bigger
margin — it just skips the jump for that call and waits for more data to accumulate, rather than
jumping somewhere nonsensical.

**Verified**: `npx tsc -b --force` clean; `npx vitest run` full suite passes (143/145, same two
pre-existing real-device-only failures as every other entry in this session). No unit test added —
this class has no existing unit test file at all (confirmed: `find` for `VideoTagPlayer*test*` in
`src/player` returns nothing), consistent with its established verification method throughout this
file's own History (real-device/Playwright testing, not unit tests, given the DOM/MSE/timing
dependencies involved).

**Not yet verified against a real device** — same sandbox limitation as every other entry in this
session. Whether 5x/5s is the right tuning (vs. needing to be larger, or scaled to how long the tab
was actually hidden) can only be confirmed by the reporting user reproducing the minimize/restore
scenario against their real camera.

**How to apply**: when a "fix" reuses an existing steady-state correction routine for a
qualitatively different situation (routine small-jitter nudging vs. recovering from a real gap), check
whether that routine's *tuning constants* — not just its logic — still fit the new situation. Here the
logic (jump forward, back off by a margin, resume if paused) was already correct and already reused
appropriately; the bug was that the specific numeric margin it used was calibrated for a completely
different magnitude of drift, and reusing it verbatim silently carried that mismatch into the new
call site.

## ONVIF overlay swallowed the native `<video controls>` bar's "more options" popup once the toggle was on (fixed)

Reported directly by the user (`wisenet-camera-discovery`'s player, Korean): "video tag 에서 control
을 on 시키고 옵션 더보기가 표시가 안됩니다. Onvif event 를 RTSPOverWebSocket 에 overlay 한 이후
발생하는 현상 입니다." (turning on the video tag's controls, the "more options" [overflow] popup
doesn't show — happens after the ONVIF event overlay was wired into `RTSPOverWebSocket`.)

Root cause, found by re-reading `RTSPOverWebSocket.applyVideoContainerVisibility()`'s own doc comment
rather than guessing: `videoContainerElement` (the rewind/forward tap-notification overlay) already
had a documented, fixed bug with the exact same shape — a `position: absolute` sibling of `this.video`
paints above a plain-flow (`position: static`) sibling *regardless of DOM order*, so it always sits on
top of the video's own native `controls` bar whenever it isn't hidden. That method already hides
`videoContainerElement` while `controls` is on for exactly this reason. `OnvifOverlay`'s own mounted
`<div>` (added later, for the ONVIF Event feature — see the "ONVIF overlay drawing stole main-thread
time" entry above) has the identical DOM shape (`position: absolute`, appended as a further sibling
after `this.video`) but was never added to that hide-while-controls-showing logic — so once the user
turned the "ONVIF Event" toggle on, its overlay div started swallowing the same part of the native
controls bar `videoContainerElement` used to, specifically the overflow "more options" popup.
`pointer-events: none` (already present, load-bearing for not blocking context-menu clicks) does not
help here — it only stops the overlay *intercepting* clicks, not *visually covering* what's under it
in paint order.

**Fixed**: `OnvifOverlay` now tracks two independent booleans instead of a single `hidden` write —
`visible` (the user's own "ONVIF Event" toggle preference, unchanged `setVisible()` semantics) and a
new `suppressedByControls` (`setSuppressed()`), with `container.hidden = !visible ||
suppressedByControls`. `RTSPOverWebSocket.applyVideoContainerVisibility()` now calls
`this.onvifOverlay?.setSuppressed(this._controls)` alongside its existing `videoContainerElement`
line, so all three of that method's existing call sites (the `controls` attribute changing,
`updateRendering()`, and the context menu's Controls toggle) cover the overlay too, automatically.
Keeping the two flags separate (rather than just forcing `setVisible(false)` while controls are on)
means the user's own preference survives the controls toggle — the overlay reappears on its own the
moment controls are turned back off, with no need to re-flip the "ONVIF Event" switch. See
`docs/player/10-onvif-metadata-overlay.md`'s History and `docs/SRS.md`'s new REQ-PLY-117 for the full
writeup.

**Verified**: `npx tsc -b` clean; `npx vitest run` (`OnvifOverlay.test.ts` plus the full player suite)
passes, including a new regression test asserting `setSuppressed(true)`/`setSuppressed(false)`
force-hides/restores the overlay independent of, and without disturbing, whatever `setVisible()` was
last called with.

**How to apply**: when a class documents *why* a specific sibling element needs special hide/show
handling (a comment like `applyVideoContainerVisibility()`'s), treat that as a checklist to re-run
against every *later* sibling added with the same positioning — not just a one-time fix scoped to the
element that happened to trigger it. A second `position: absolute` sibling added months later for an
unrelated feature (the ONVIF overlay) silently re-triggered the exact same class of bug the comment
already described in detail.

## Live-mode "seek domino" after DEMUXER_UNDERFLOW recovery — `videoUpdating()`'s catch-up jump had no rate limit

Direct follow-up to the visibility-resume Pause/Play/Pause fix above, same investigation: the user
provided a fresh chrome://media-internals trace and described the pattern precisely — "underflow가
발생하면 seeking이 한번 발생한 이후 도미노처럼 seeking > playing가 발생합니다. 이후에는 아예
seeking도 없이 play > pause > play > pause가 발생합니다" (once underflow happens, one seek cascades
domino-style into repeated seeking > playing, and afterward it becomes plain play > pause > play >
pause with no seeking at all).

Reading the trace: at one point in the log, ~30+ `kSeek`/`kPipelineStateChange` pairs fired within a
9ms window, with `seek_target` creeping forward by almost exactly the same small increment each time
(~0.064s, matching a typical inter-segment interval). That increment size was the key clue — this
wasn't one big corrective jump, it was many small ones, each roughly one segment further than the
last, all within milliseconds. `videoUpdating()`'s Live-branch catch-up jump (`tempCurrentTime =
endTime - catchUpDelay`) runs unconditionally inside every call, and `videoUpdating()` itself is
called from every single `sourceBuffer` `'updateend'` event — one per MSE append. During a burst
where many queued segments append back-to-back (a backlog draining after any stall, e.g. right after
the visibility-resume fix's own catch-up), each `updateend` fires almost immediately after the
previous one, `endTime` has grown by roughly one segment's duration each time, and the jump logic
re-triggers on every single one of them — chasing a constantly-moving target instead of picking one
spot and letting playback actually get there.

**Fix**: a new `lastLiveCatchUpJumpAt` field (`performance.now()` of the last jump that actually
executed). The jump — and its `videoPlay()` call — now only runs if at least
`MIN_LIVE_CATCHUP_JUMP_INTERVAL_MS` (500ms) has passed since the last one; every other call during
that window still runs the rest of `videoUpdating()` (the `bufferedFrameCount` NVR tuning, etc.)
normally, it just skips the actual `currentTime` reassignment. 500ms was chosen as "clearly long
enough to block a sub-10ms storm, short enough not to meaningfully delay genuine periodic
resync" — not independently tuned against real device timing, since that isn't available in this
sandbox.

**The second half of the report — plain Play/Pause cycling with no seeking at all, after the domino
settles — is very likely a different, non-client-side-fixable symptom.** Once `currentTime` has
caught up close to the real live edge, the browser's own `HTMLMediaElement` buffering state machine
auto-pauses when data runs out and auto-resumes once more arrives, with no JS `currentTime`
assignment involved at all (hence no `Seek` entries in the trace for that phase). If the underlying
RTP/network data simply isn't arriving fast enough to sustain continuous playback, this cycling
reflects that directly — no amount of catch-up-jump tuning can conjure data that hasn't arrived yet.
This still needs to be confirmed against a real device/network to rule out an alternative explanation
(e.g. `videoPlay()` being called from some path fighting the browser's own auto-pause), but the
absence of any seeking in this second phase is itself strong evidence against a client-side
currentTime-logic cause specifically.

**Verified**: `npx tsc -b --force` clean; player package rebuilt (`npm run build:player`).

**Not yet verified against a real device** — same limitation as every other entry in this session.

**How to apply**: a debug trace showing many repeated corrections isn't automatically "the same bug
firing repeatedly" — look at the *increment size* between consecutive values. Here, the near-constant
~0.064s step between successive `seek_target`s (not random, not a single large jump repeated) was the
signal that this was a rate/frequency problem (a handler re-firing on every append event) rather than
a magnitude problem (a formula computing the wrong target) — a different diagnosis than the previous
fix in this same investigation, even though both manifested as "seeking after underflow."

## Live-session memory exceeding 1GB — two independent, real bugs in the mechanisms that were supposed to prevent exactly this

Direct follow-up to the seek-domino fix above, same investigation: the user reported Live playback
memory exceeding 1GB, and specifically asked whether `checkBufferSize()`'s `getMaxInstantPlaybackTime()`
(30s) trim was definitely working, since if it were, the leak had to be somewhere else. Both turned
out to be true at once — the trim *was* broken, in a way the user's own instinct correctly
suspected, **and** there was a second, completely independent leak.

**Bug one — `checkBufferSize()`'s trim gate only ever looked at the last buffered range.** Its
trigger check was `Math.abs(endTime - startTime) > getMaxInstantPlaybackTime()`, where both
`startTime` and `endTime` came from `sourceBuffer.buffered.start/end(buffered.length - 1)` — the
*last* range only. `SourceBuffer.buffered` is not guaranteed to be one contiguous range: a PTS
discontinuity between segments (audio/video segments that don't line up exactly, a dropped/late RTP
packet, or — confirmed as an active source this same session — the currentTime-jump fragmentation the
seek-domino and visibility-resume fixes both document) makes MSE start a new range instead of
extending the existing one. Once fragmented, the *last* range can stay small and fresh indefinitely
while everything sitting in the *earlier* ranges keeps accumulating completely untrimmed, because this
gate's own measurement never looked at them at all — it could see a deceptively "small" trailing range
forever while gigabytes sat further back in the buffer, still fully retained. The actual
`sourceBuffer.remove(0, removeEnd)` call underneath was always correct (MSE removes across every
range intersecting the given interval, fragmented or not) — only the *gate deciding whether to call it
at all* was measuring the wrong thing. Fixed by measuring `buffered.start(0)` (the true earliest
buffered position, across every range) instead of the last range's own start.

**Bug two — `makeOnCueChange()`'s safety-net cue cap was dead code.** Separately from `SourceBuffer`
memory, this class also maintains a hidden `TextTrack` of `VTTCue`s for A/V-sync timestamp delivery
(`onCueEnter`/`onCueExit` report each cue's JSON payload as it's entered/exited). `onCueExit()` is the
normal removal path, but any currentTime jump whose target lands *past* a cue's entire
`[startTime, endTime)` range means the browser's cue-dispatch algorithm never fires `onexit` for it at
all — it's simply orphaned, forever, in the `TextTrack`'s cue list. `makeOnCueChange()` exists
specifically as a safety-net cap for this (`MAX_CUE_COUNT = 100`), but its actual removal condition,
`cues.length < i` — inside a `for (i = 0; i < MAX_CUE_COUNT; i++)` loop that only runs once
`cues.length > MAX_CUE_COUNT` is already true — can never evaluate `true`: `i` never exceeds
`MAX_CUE_COUNT - 1`, and `cues.length` is by definition already greater than `MAX_CUE_COUNT` inside
this branch, so `cues.length < i` is false on every iteration, always. `removeCue()` inside that loop
never ran, ever. Every orphaned cue accumulated for the rest of the session, completely uncapped —
and this same session's own seek-domino/visibility-resume bugs are themselves a plausible active
source of many such orphaned cues (each involves a currentTime jump that can skip past cues).

**Fix**: `checkBufferSize()`'s gate uses `buffered.start(0)` now (see above). `makeOnCueChange()` now
removes `cues[0]` — reliably the oldest remaining cue, since cues are always appended in chronological
order (documented elsewhere in this class, e.g. `checkTimestampCueAtCurrentTime()`'s own comment) —
exactly `cues.length - MAX_CUE_COUNT` times, mirroring the removal pattern `removeAllCues()` already
uses for full teardown.

**Verified**: `npx tsc -b --force` clean; `npx vitest run` (excluding the real-device-only
`SunapiManager.live.test.ts`) 144/144 passing; player package rebuilt (`npm run build:player`).

**Not yet verified against a real device** — same limitation as every other entry in this session.
Whether these two bugs together fully explain the reported >1GB figure, or whether a third
contributor remains, can only be confirmed by the reporting user watching real memory usage over a
long session against their real camera.

**How to apply**: when a user reports a safety mechanism "should already be preventing this," don't
just explain why it *should* work — actually read its condition line by line and hand-trace whether it
*can* ever fire. Both bugs here were structurally identical in shape (a numeric-comparison bug that
silently made a cleanup loop's body unreachable) despite living in unrelated subsystems
(`SourceBuffer` byte data vs. `TextTrack` cue objects) — worth checking every "cap"/"trim"/"cleanup"
loop in a class once one turns out to be dead code, since the same review often turns up more than
one.

**Follow-up, same session**: the user reported memory still exceeding 1GB after both fixes above,
even with the F12 DevTools console closed (ruling out "DevTools itself is retaining references" as
an explanation). Applying this entry's own "check every cap/trim loop" lesson found a third:
`boxStartTime` (a plain `number[]`) was pushed to once per segment for the entire session with
nothing ever trimming it during active playback — only `close()` cleared it — even though its only
reader, `changeCurrentTime()`, never looks back more than 2 entries from the end. Fixed with a new
`pushBoxStartTime()` that caps it at `MAX_BOX_START_TIME_ENTRIES` (10) via `.shift()`. Flagged
explicitly to the user, though: this is a small-number array, not large buffers — even totally
unbounded for a multi-hour session this would plausibly reach single-digit MB, not gigabytes — so
this is a real bug worth fixing but almost certainly not *the* explanation for a 1GB figure by
itself. Two things still genuinely unknown and asked of the user rather than guessed: (1) how memory
is actually being measured (this tab/extension's own footprint — Chrome Task Manager, Shift+Esc — vs.
the whole `chrome.exe` process tree total, which includes every other tab/extension and is not
this code's responsibility to keep small), and (2) whether the number is still climbing without
bound the longer a session runs, or climbs once and plateaus around ~1GB (a stable elevated baseline
for MSE + `<video>` decode is not by itself evidence of a leak the way continued unbounded growth
is). Also rebuilt and reconfirmed `wisenet-camera-discovery`'s own extension bundle
(`dist/chrome-extension/external-lib/rtsp-over-websocket/rtsp-over-websocket.esm.js`) actually
contains each fix as it landed (`grep` for a fix's own new identifier, e.g.
`lastLiveCatchUpJumpAt`/`bufferedStart`/`pushBoxStartTime`) rather than assuming a rebuild happened —
worth doing explicitly any time a fix in this sibling-repo-via-`file:`-dependency setup doesn't seem
to take effect, since the extension vendors a *copy* of the built player library into
`external-lib/`, not a live reference to `node_modules/@melchi45/rtsp-over-websocket`'s symlink
target.

**Second follow-up, same session — the actual dominant contributor.** Asked the user directly how
memory was being measured and whether it plateaus; answer: both Chrome's *and* Windows' Task
Manager, and it climbs continuously with no plateau — real, unbounded growth, not devtools overhead
or an elevated-but-stable baseline. The user then volunteered the key detail unprompted: it gets
noticeably worse specifically right after the system enters and recovers from a power-saving state
("에너지 효율성 모드" — Windows "Efficiency Mode" / Chrome's own Energy Saver). That pointed straight
at the same underlying mechanism this session's `onVisibilityChange()` fixes already document (RTP
delivery and segment creation keep running while some other part of the pipeline gets suspended) —
just needing to ask "suspended *what*, holding *what* memory" again for a different subsystem.

Reading `appendSegmentToSourceBuffer()` found it: `segmentArray` (already-muxed `moof`+`mdat`
`Uint8Array` buffers, real encoded frame data, waiting for an actual `appendBuffer()` call) had **no
size limit at all**. `createVideoSegment()`/`createAudioSegment()`/`createSegment()` push onto it
unconditionally; draining happens one entry per `'updateend'`, driven entirely by the browser's own
append-completion event. In steady state those roughly balance, so this rarely showed up — but if
the browser suspends the tab's MSE append pipeline for an extended period (a real, documented Chrome/
Windows power-saving behavior, distinct from and potentially longer-lasting than simple
tab-backgrounding) while segment creation keeps running regardless, nothing ever bounded how large
this backlog could grow. Unlike the three fixes earlier in this same investigation (all small,
fixed-size arrays of plain numbers or cue objects — realistically single-digit MB even fully
unbounded), this queue holds actual compressed video/audio bytes — the only one of the four capable
of plausibly reaching gigabyte scale on its own, and the most likely explanation for growth that
never plateaus.

**Fix**: new `pushSegment()`, used at every non-init `segmentArray` push site instead of `.push()`
directly — once the array reaches `MAX_SEGMENT_QUEUE_LENGTH` (500), a new segment is dropped rather
than queued. Deliberately drops the *incoming* segment rather than evicting from the front to make
room, since `createInitSegment()`'s own `unshift()` can leave a not-yet-appended init segment sitting
at index 0 — an eviction policy that always removes from the front could discard that instead of a
disposable regular segment. Same backpressure-by-dropping trade-off `MJPEG_ENCODER_MAX_QUEUE_SIZE`
already makes elsewhere in this exact class (lossy under a genuine sustained stall, but bounded —
strictly better than unbounded growth toward an eventual tab crash).

**Verified**: `npx tsc -b --force` clean; `npx vitest run` (excluding the real-device-only test)
144/144 passing; both the player package and `wisenet-camera-discovery`'s own extension bundle
rebuilt and reconfirmed (`grep` for `pushSegment`/`MAX_SEGMENT_QUEUE_LENGTH` in the extension's
vendored `external-lib/` copy) to actually contain this fix.

**Not yet verified against a real device.** Whether 500 is the right cap (vs. needing to be smaller,
or scaled to segment size/bitrate) and whether this fully explains the reported >1GB figure can only
be confirmed by the user reproducing the Efficiency-Mode-then-restore scenario against their real
camera and watching memory afterward.

**How to apply**: when a user says a problem gets *specifically* worse around one identifiable event
(here: a power-saving mode transition), treat that as a direct pointer to "what does the browser
suspend/throttle during that state, and what does *this* code keep doing regardless" — the same
diagnostic question that already explained the visibility-restore bugs earlier in this session,
just needing to be re-asked for a different subsystem (the append/`segmentArray` side, not the
`currentTime`/`<video>`-clock side) rather than assumed answered by the earlier fixes.

## `checkBufferSize()`'s trim was silently starved during exactly the burst it most needed to run in — a call-order bug, not a missing feature

Third follow-up, same session, same investigation: the user reported the `segmentArray` cap fix still
left a ~200MB jump (600MB -> 800MB) specifically on Efficiency-Mode recovery, and asked a very sharp,
specific question: does `SourceBuffer` memory beyond the Instant Playback window need separate
handling? The honest answer turned out to be "no separate mechanism needed — the *existing* mechanism
had a real bug that made it silently no-op during exactly this scenario."

`sourceBufferEventListener`'s `'updateend'` case called `appendSegmentToSourceBuffer()` *before*
`videoUpdating()` (the only caller of `checkBufferSize()`). `SourceBuffer.appendBuffer()` sets
`.updating` back to `true` **synchronously**, the instant it's called (MSE spec), if there's another
segment queued (`appendSegmentToSourceBuffer()`'s own body does exactly this whenever `segmentArray`
is non-empty). So on every single `'updateend'` fired *during a backlog-draining burst* — which is
precisely the scenario right after a suspended MSE append pipeline (Energy Saver/Efficiency Mode)
resumes and drains whatever queued up while suspended — the very next append had *already* been
kicked off a few lines earlier in this same handler, by the time execution reached
`checkBufferSize()`'s `if (!sourceBuffer.updating)` guard. That guard therefore saw `true` on every
single call for the *entire* duration of the burst, not intermittently — the 30-second trim was
completely starved for exactly as long as there was a backlog to drain, which is exactly when the
buffer was growing fastest. Trimming only ever got a chance to run again once the backlog fully
drained and appends settled back into their normal one-per-real-time-interval cadence — by which
point the buffer had already grown by roughly however much data the burst itself added. This maps
directly onto the reported shape: a discrete jump concentrated right at recovery, not gradual drift.

**Fix**: swapped the call order — `videoUpdating()` now runs *before* `appendSegmentToSourceBuffer()`
in the `'updateend'` handler. `'updateend'` fires exactly when the operation that was just in flight
(an append, or — per the same MSE event — a `remove()`) has finished and `.updating` is guaranteed
`false` at that precise instant, before this handler has decided whether to kick off anything new.
Checking `checkBufferSize()`'s guard at that moment, before the next append claims `updating` again,
means the trim gets evaluated on every completed operation, burst or not. No new coordination was
needed for `remove()`/`appendBuffer()` to interleave safely afterward: if `checkBufferSize()` does
start a `remove()` this cycle, `appendSegmentToSourceBuffer()`'s own pre-existing `if
(this.sourceBuffer.updating) return;` guard (unchanged) correctly skips appending for this one cycle,
and the `remove()`'s own completion fires another `'updateend'` that re-enters this exact handler and
resumes appending right after — the two operations were always designed to pump off the same single
`'updateend'` event, this fix just stopped one of them from being able to starve the other via
ordering.

**Verified**: `npx tsc -b --force` clean; `npx vitest run` (excluding the real-device-only test)
144/144 passing; both the player package and `wisenet-camera-discovery`'s own extension bundle
rebuilt, and the actual call order in the shipped minified bundle re-confirmed via `grep`
(`this.videoUpdating(),this.appendSegmentToSourceBuffer()`, in that order) rather than trusting the
source-level diff alone to have made it through the build.

**Not yet verified against a real device.** Whether this closes the ~200MB Efficiency-Mode-recovery
jump specifically (as its mechanism strongly predicts) can only be confirmed by the user reproducing
that exact scenario again and watching memory afterward.

**How to apply**: "the cleanup mechanism exists and looks correct in isolation" is not the same claim
as "the cleanup mechanism actually gets to run when it matters." Here, `checkBufferSize()`'s own logic
was fine on every previous read this session — the bug was entirely in *when* its caller was invoked
relative to a sibling operation that shares the same MSE `updating` flag. Worth tracing the exact
order of every operation that reads/depends on a single shared async-state flag (here,
`SourceBuffer.updating`) within one event handler specifically, not just confirming each operation's
own guard condition is individually correct.

## The `updateend`-reorder fix above created a real livelock — a threshold with no hysteresis, retriggering `remove()` forever and starving real appends

Direct, urgent follow-up to the entry immediately above, same session: added a temporary
`logMemoryDiagnostics()` trace (per-second `segmentArray`/`videoSamples`/etc. sizes) to narrow down a
still-reproducing leak, and asked the user to enable `debug` and share the output. What came back
instead (twice, unprompted, pasted raw) was the *existing* `checkBufferSize()` `[trace]` log —
firing on **every single** `'updateend'`, with the `updateend` counter climbing by tens of thousands
while `durationchangeCount` (real new data extending the timeline) sat completely frozen. That
second number frozen while the first climbed by tens of thousands is what made this unambiguous: the
player wasn't slowly leaking during normal playback, it had stopped playing forward *at all* and was
just spinning.

**Root cause, entirely self-inflicted by the previous entry's own fix**: `checkBufferSize()`'s
`remove(0, removeEnd)` always trims down to exactly `currentTime - getMaxInstantPlaybackTime()` — so
right after a successful trim, the buffered span sits *just barely above* the bare
`getMaxInstantPlaybackTime()` threshold (confirmed live in the pasted log: a span that held at a
constant ~30.3-30.4s across thousands of consecutive calls, never dropping below 30s). With **no
hysteresis margin**, `checkBufferSize()`'s own gate (`span > getMaxInstantPlaybackTime()`) was still
`true` on the very next call, even though the just-completed `remove()` had nothing meaningful left
to remove. This alone was survivable under the *original* call order (`appendSegmentToSourceBuffer()`
before `videoUpdating()`) — a redundant `remove()` attempt would just get skipped once real appending
resumed. But the previous entry's fix swapped that order specifically so `checkBufferSize()` would
reliably see `updating === false` on every `'updateend'` — which, combined with the missing
hysteresis, meant it reliably *always* had a chance to fire, and always took it. A near-no-op
`remove()`'s own completion is itself another `'updateend'`, which re-enters the handler,
`checkBufferSize()` runs first again, sees the same still-"over-threshold" span, and calls `remove()`
again — a closed loop with no exit condition, running as fast as the browser could cycle
remove-then-updateend, with `appendSegmentToSourceBuffer()` (which runs *after* in this same handler)
never getting a real turn because `sourceBuffer.updating` was essentially always `true` from the just
-started `remove()` by the time execution reached it.

This is a textbook livelock: not a crash, not an infinite synchronous loop the browser would flag as
unresponsive (each iteration yields via a real async MSE event), but a self-sustaining cycle that
consumes CPU indefinitely and makes zero real progress — the worst kind to catch from a static code
read, since every individual guard condition involved (`!sourceBuffer.updating`,
`span > threshold`) was **individually correct**; the bug only existed in how they combined once the
call order changed.

**Fix, two layers**:
1. `CHECK_BUFFER_SIZE_HYSTERESIS_SECONDS` (5) — the trigger condition is now
   `span > getMaxInstantPlaybackTime() + 5`, not `> getMaxInstantPlaybackTime()` bare. A freshly
   -trimmed buffer (settling near the bare threshold) is now comfortably *under* the new, higher
   trigger point, so it goes quiet until genuinely new data re-accumulates a real ~5s of headroom —
   breaking the self-retriggering cycle at the source. Worst-case buffered span grows from exactly
   30s to about 35s — not a meaningful regression for the feature's own purpose (capping unbounded
   MSE memory growth).
2. `lastCheckBufferSizeTrimAt` / `MIN_CHECK_BUFFER_SIZE_TRIM_INTERVAL_MS` (1000ms) — a hard floor on
   how often an actual `remove()` can fire, added as defense-in-depth *independent* of the hysteresis
   math being exactly right. Mirrors the existing `lastLiveCatchUpJumpAt`/
   `MIN_LIVE_CATCHUP_JUMP_INTERVAL_MS` debounce pattern this same investigation already used for the
   analogous Live-branch catch-up-jump livelock risk (the "seek domino" entry above) — same shape of
   bug, same shape of fix, in a sibling subsystem of the exact same class.

**Verified**: `npx tsc -b --force` clean; `npx vitest run` (excluding the real-device-only test)
144/144 passing; both the player package and `wisenet-camera-discovery`'s own extension bundle
rebuilt and reconfirmed (`grep` for `CHECK_BUFFER_SIZE_HYSTERESIS_SECONDS`/
`lastCheckBufferSizeTrimAt` in the extension's vendored `external-lib/` copy) to actually contain
this fix.

**Not yet verified against a real device** that this actually restores forward playback progress —
only that the specific retriggering mechanism the pasted log showed is now structurally broken.

**How to apply**: whenever a fix changes the *order* two operations run in relative to each other
(not their individual logic), explicitly ask "if operation A now reliably gets to run every time
instead of only when B happens to leave a gap, does A's own trigger condition have any built-in
reason to eventually stop being true, or could satisfying it once make it immediately true again?" —
a threshold check with no hysteresis is fine as an occasional, rarely-true gate (starved by a busier
sibling operation, as it was before), but becomes a livelock the instant it's guaranteed a turn on
every single cycle. This also reinforces the value of the temporary per-second diagnostic trace
requested two entries above: it wasn't the tool that answered the original memory question directly,
but reading its *own* enabling process led straight back to an *existing* trace log that had been
running the whole time, and that log's shape (one counter frozen, another exploding) was the
smoking gun neither static reading nor the size-based diagnostics alone had produced yet.

## Sourcemaps are no longer unconditional on `build:player` — dev-mode-only now, requested directly by the user

Direct follow-up to the same live-debugging session: the user noticed Chrome DevTools' Sources panel
was showing this package's original `.ts` files (not just the bundled `.js`) inside a *consumer*
app (`wisenet-camera-discovery`), and asked whether that meant a debug build had somehow leaked into
production, since they'd definitely run `npm run build:player` (not the `:dev` variant) and
`wisenet-camera-discovery`'s own `npm run build` afterward.

It hadn't — `src/player/vite.config.ts` (and the two sibling react configs) set `sourcemap: true`
**unconditionally**, regardless of `mode`; only `minify` was gated on `mode === 'development'`. So a
plain `build:player` always produced a real minified, production bundle (confirmed live: `class lr
extends Error { constructor(e,i={}){...` — genuinely mangled) *with* a `.js.map` sitting right next
to it and a `//# sourceMappingURL=...` comment pointing at it — which is exactly what lets DevTools'
Sources panel resolve and display the original `.ts` for any consumer with DevTools open, intentional
debugging session or not. This was a deliberate original design choice (see the removed comment: "so
`build:player` alone is normally enough for browser debugging"), but the user found it surprising
enough in practice — showing this package's internal source to every consumer by default — that they
asked for it to be opt-in instead.

**Fix**: all three `src/player/vite*.config.ts` files now set `sourcemap: mode === 'development'`,
matching `minify`'s existing mode-gating exactly (opposite booleans: dev mode is unminified +
source-mapped, production mode is minified + no sourcemap). `npm run build:player:dev` still emits
`.js.map` files (verified: `dist/player/rtsp-over-websocket.esm.js.map` present after that command)
for exactly the debugging use case the removed comment described — it's just no longer the default
`build:player` behavior too.

**Verified**: `npx vitest run` (excluding the real-device-only test) 144/144 passing (a build-config
change, but re-run for safety); `npm run build:player` (plain) now produces zero `.map` files and no
`sourceMappingURL` comment in any output `.js`; `npm run build:player:dev` still produces all four
(`rtsp-over-websocket.esm.js.map`, `.global.js.map`, `rtsp-over-websocket-react.esm.js.map`,
`dist/react/index.js.map`); `wisenet-camera-discovery` rebuilt and its vendored
`external-lib/rtsp-over-websocket/` copy reconfirmed to no longer include a `.map` file or
`sourceMappingURL` comment either.

**How to apply**: "sourcemaps always on, matching `minify`'s own mode gate but inverted" is the shape
to reach for by default in this kind of dual-purpose (published-library-and-locally-debugged) Vite
config — the original unconditional choice wasn't wrong on its own terms (it deliberately traded
"every consumer's DevTools can see this package's source" for "no separate dev build step needed to
debug into it"), just not the trade-off the user wanted once they noticed the actual consequence in a
real consumer's DevTools.

## Three real memory leaks found in `transport`/`mediaSession`, requested directly by the user ("still leaking")

The user reported the library was still leaking memory after prior fixes and asked for an audit of
`src/player/network/transport`, `src/player/mediaSession` (and its `audioSession`/`videoSession`/
`textSession` subdirectories), and `MediaRouter`, in that order. Read every file in scope against
`docs/player/02-network.md`/`03-mediaSession-core-video.md` first, to separate documented-intentional
quirks from real bugs, then verified each candidate by tracing real call sites rather than assuming
from code shape alone.

Most of `mediaSession` was already solid: every `*Session` subclass's `close()` correctly calls
`stopStatisticsTimer()` (which itself correctly `IntervalTimer.pause()`s, clearing the underlying
`setInterval`), and `MjpegSession.close()` correctly `terminate()`s its `Worker`. Three real gaps
survived that check:

1. **`Transport`/`RtspClient.clearTransport()` — a self-resurrecting `Transport`.**
   `RtspClient`'s `RtspResponseHandler` sets `transport.autoconnection = true` on *every* successful
   `PLAY` response (`Play` → `Playing` branch), unconditionally — not gated on `deviceInfo.retry` as
   the name suggests. `clearTransport()` (the only place `RtspClient` ever retires a `Transport`,
   always ending in `this.transport = null`) never reset that flag, and `Transport.Disconnect()`
   itself never strips the socket's `onclose` handler before calling `websock.close()`. So tearing
   down a live ("Playing") session still let the browser's async `close` event reach
   `Transport.OnClose()`, which — seeing its own `autoconnection` still `true` — scheduled
   `setTimeout(() => this.Connect(), 500)` and quietly reopened a **new** `WebSocket`, resurrecting a
   `Transport` instance `RtspClient` had already discarded. Because `SetCallback()`'s callbacks are
   never cleared either, that zombie `Transport` kept a live path back into the old `RtspClient` /
   `RtpClient` / `*Session` / `MediaRouter` chain — unreachable from any caller, but never
   GC-collectible, and it re-arms itself every time the zombie socket closes again.
   **Fix**: `clearTransport()` now sets `transport.autoconnection = false` before calling
   `Disconnect()`/`init()` — since `clearTransport()` always intends to retire this instance anyway,
   this is unconditionally correct, not just for the user-initiated-stop case. The async `OnClose`
   that follows then sees `autoconnection === false` and takes its normal cleanup path
   (`initializeWebsocket()` in the `finally` block), no reconnect scheduled.

2. **`MediaRouter.terminate()` forgot the minimap timer.** `handleMinimapCommand({mode:'on'})`
   starts a raw `setInterval` (`minimapUpdateTimer`, not routed through `IntervalTimer`) that was
   previously only ever cleared by an explicit `{mode:'off'}` command — never by `terminate()`, the
   one method every caller (`StreamPlayer.close()`) actually uses to tear a channel down. Once
   minimap had been switched on for a channel, closing that channel left the interval running
   forever, holding a strong reference to the entire `MediaRouter` instance. This is the single
   clearest, unconditional leak of the three (no branch/timing dependency — it reproduces every time
   minimap was ever turned on for a session that's later closed without an explicit minimap-off).
   **Fix**: `terminate()` now unconditionally `clearInterval`s `minimapUpdateTimer` and resets
   `minimapTarget`/`minimapRefreshInterval`, mirroring the `{mode:'off'}` branch's own cleanup.

3. **`MediaRouter.terminate()` also forgot `backupProvider`.** Same shape as #2: `backupProvider`
   was only ever closed (`closeStream()`) by an explicit `{command:'stop'}`, never by `terminate()`,
   so a backup/export left running when the channel closes could leak whatever the backup worker
   holds. **Fix**: `terminate()` now also closes and nulls `backupProvider` (and resets `isBackup`)
   if one is still active.

While in the area, also fixed a smaller, lower-severity gap: `Session.removeEventListener()`'s
switch was missing `'rtcp'`/`'waiting'` entirely, so those two callback slots could never be
individually cleared (only overwritten by a later `addEventListener`, or dropped along with the
whole `Session` on `close()`). Low practical impact since no call site removes a session's listeners
piecemeal without closing the session outright, but it's a real gap in the class's own public
contract, so fixed alongside the other three.

**Verified**: `tsc -b` (src/player) clean; `npx vitest run` — see this repo's own state for the pass
count at the time of this fix (existing suite has no dedicated `Transport`/`RtspClient`/`MediaRouter`
lifecycle tests to specifically exercise these paths — none of the three bugs had regression coverage
before this fix, and none was added here beyond what the audit itself required; a genuinely thorough
fix would add `Transport.autoconnection` / `MediaRouter.terminate()` teardown tests, left as future
work since it wasn't requested).

**How to apply**: when a class's teardown is spread across multiple methods rather than one owning
`dispose()`/`close()` (as `MediaRouter` is — `terminate()` is the closest thing it has, but several
other fields, like `minimapUpdateTimer` here, get created by unrelated command-handler methods with
no lifecycle awareness of `terminate()` at all), audit every `setInterval`/`setTimeout`/`new Worker`
call site *independent of* whatever the class's designated close/terminate method already touches —
grep for the primitive, not for the close method's own body, or you'll only find the ones someone
already remembered to wire in.

## Split `docs/player/05-video-player-rendering.md` into `05-video-tag-player.md` + `11-canvas-tag-player.md`, requested directly by the user

The former `05-video-player-rendering.md` covered `VideoPlayer` (the shared abstract base),
`CanvasTagPlayer`+`CanvasRenderer`+`StepBufferList`+the `webgl/` package, and `VideoTagPlayer` all
in one 1398-line file. The user considers the canvas/WebGL rendering path and the `<video>`-tag/MSE
path two genuinely separate subsystems with different readerships, and asked for them split into
their own files — with `VideoTagPlayer`'s side specifically expanded into five new deep-dive
sections it didn't have dedicated coverage for before: the full Video/Audio-sample-to-`SourceBuffer`
pipeline, a side-by-side WASM-vs-WebCodecs audio-transcode flow, an explicit `SourceBuffer`
fill/trim/create/teardown lifecycle writeup, a seeking-trigger catalog table, and the
`VTTCue`-timestamp-cue-to-`RTSPOverWebSocket` `'timestamp'`-event call chain. `CanvasTagPlayer` got
the equivalent depth for its own actual mechanisms (decoder-worker → `StepBufferList`/
`PlaybackBufferManager` → `CanvasRenderer.draw()` → WebGL pixel upload; explicit "no `SourceBuffer`,
no audio" notes; its three direct `timeStampCallback` call sites in place of `VideoTagPlayer`'s
`VTTCue` mechanism; `StepBufferList`'s buffering/frame-drop as the closest thing this tier has to
"seeking").

**Numbering decision**: file 05 kept its number and became `05-video-tag-player.md`
(`VideoTagPlayer` is the more actively-changed, more heavily cross-referenced half — nearly every
"file 05" pointer already scattered across files 01/03/06/07/08/09/`docs/ROADMAP.md`/
`src/player/README.md`/several `src/player/*.ts` comments turned out to be about `VideoTagPlayer`
specifically, not `CanvasTagPlayer`). `CanvasTagPlayer` moved to a brand-new `11-canvas-tag-player.md`
(the next free number after file 10) rather than triggering a full renumber of files 06-10 — a
renumber would have meant rewriting every one of those existing cross-references for zero reader
benefit, versus just fixing the handful that actually pointed at `CanvasTagPlayer`/`WebGLCanvas`
specifically (`docs/player/06-listen-audio.md`'s two, `docs/player/README.md`'s WebGL RFC-map row).

**History-table handling**: rather than starting file 11 with an empty "Initial version" row (the
default for a brand-new doc per `CLAUDE.md`'s own convention), its History carries forward the
subset of the old file 05's rows that were genuinely about `CanvasTagPlayer`/`StepBufferList` (the
2026-09-02 `StepBufferList` `NaN`-guard fix, the 2026-09-04 `debug` live-refresh entry) in their
original chronological order, plus the shared 2026-09-04 `debug`-rollout entry (which touched the
`VideoPlayer` base both files still extend) kept in *both* files' History — the same
multiple-files-record-the-same-cross-cutting-change pattern this doc set already uses elsewhere
(e.g. the `debug` rollout is independently recorded in files 01/03/04/06/07 too). This was judged
more useful to a future reader than a blank slate, since `CanvasTagPlayer`'s own bug history didn't
actually start on 2026-09-08.

**How to apply**: when a per-class reference doc covering N unrelated classes needs splitting,
decide which half keeps the existing filename/number by whichever side has denser existing
cross-references pointing at it (grep for the doc's filename across the whole repo *first*, before
deciding) — that minimizes the total edit surface versus picking whichever half feels more
"primary" by intuition alone. Carry forward a genuinely-relevant slice of the original History
rather than resetting to a blank "Initial version," but don't try to mechanically split every row —
rows that touched a shared base class belong in both new files' History, not just one.

## The real reason the >1GB Live leak kept resurfacing after every fix: a sign-flipped trim target that self-destructs playback

Direct continuation of the same-day `VideoTagPlayer` Live-memory investigation (see this file's
several entries above: `segmentArray`/`boxStartTime`/cue-count caps, the `updateend` reorder, the
resulting hysteresis/min-interval livelock fix). After all of those landed, the user reported the
leak *again* — memory climbing 800MB → 1.2GB → 1.5GB across one continuous Live session, and once
past roughly 1GB, the player visibly cycling Play → Pause → Play. They specifically asked whether
the "instant playback" time limit (`getMaxInstantPlaybackTime()`, which `checkBufferSize()` reuses
as its normal Live buffer-trim cap even when the instant-playback *feature* itself is off — they'd
confirmed it was off) was being ignored.

It was, but not the way anyone suspected (a `boxsize`-based branch coincidence was chased first —
`boxsize` turned out to be a real, per-second FPS-derived batching size reused, seemingly
coincidentally, by several unrelated `VideoTagPlayer` special cases including `checkBufferSize()`'s
`boxsize === 1` branch — but tracing `RtpSession`'s packet counter confirmed it only increments on
`markerBit` (once per real completed frame), so this wasn't actually the fps-scale-confusion bug it
first looked like, and was a dead end). The real bug was in `checkBufferSize()`'s trim-target math
itself (`src/player/video/player/video/VideoTagPlayer.ts`, both branches around `:2654`/`:2660`):

```
removeEnd = Math.abs(Math.min(endTime, currentTime) - getMaxInstantPlaybackTime())
```

`Math.min(endTime, currentTime)` deliberately clamps the trim target to `currentTime` so the trim
never deletes data ahead of what's still playing — correct in intent. But the outer gate that
decides whether to even enter this block (`endTime - bufferedStart > getMaxInstantPlaybackTime() +
5`) measures total buffered *span*, completely independent of where `currentTime` actually is. So
the inner expression goes negative in a very ordinary, very reachable case: `currentTime` has been
sitting still for more than `getMaxInstantPlaybackTime()` seconds while Live appends keep arriving
in the background regardless of playback state (pausing the `<video>` element does not pause a Live
RTSP feed — nothing upstream of `VideoTagPlayer` stops pushing frames just because the UI shows
Paused). `Math.abs()` then flipped that negative value positive instead of recognizing "no real
margin yet, don't trim" — e.g. `currentTime = 0` with the default 30s limit computed `removeEnd =
30`, so `sourceBuffer.remove(0, 30)` deleted the *exact data `currentTime` needed to resume from*.

That's a self-inflicted, permanent stall: the video can never advance past its own now-missing
current position, so every later `checkBufferSize()` call recomputes the identical already-cleared
`removeEnd` and no-ops forever, while `endTime` (the append side, unaffected by the stall) keeps
growing completely untrimmed for the rest of the session — unbounded growth, and the repeated
Play/Pause/Play cycling is the browser's own stall-recovery machinery fighting a gap that can't
close because the data it needs is already gone. This is also exactly why the leak kept coming back
after each previous fix: every prior fix closed off one specific way to reach the ~30-35s watermark
before `currentTime` (a suspended-tab append burst, a livelocked trim, an unbounded queue) — but
*any* stall or pause past that watermark, for any reason at all, hit this same sign-flip and
re-triggered the identical failure mode from scratch.

**Fix**: `Math.abs(...)` → `Math.max(0, ...)` in both the `boxsize !== 1` and `boxsize === 1`
branches (skip trimming when there's no real margin yet, instead of sign-flipping into a
self-destructive delete), plus adding the same `if (removeEnd > 0)` guard to the first branch that
the second already had. See `docs/player/05-video-tag-player.md`'s matching History entry and its
"`SourceBuffer` fill/trim lifecycle" section (bug 3) for the full mechanism.

**Verified**: `tsc -b` (src/player) clean. **Not yet verified against a real device** — this was
found via static/logical analysis of the arithmetic (confirmed reachable: the outer span-based gate
provides no lower bound on `currentTime`, and pausing a Live session is a completely ordinary action
that does not stop upstream appends), not from a live trace this time, since the user could not
leave the diagnostic `debug` logging on continuously (its own console overhead added enough memory
pressure that they couldn't sustain it for a long-running session). Whether this is the *only*
remaining contributor is unconfirmed; a long-lived genuine pause (not just this bug's own
self-inflicted one) still has no separate ceiling on how much a paused Live session buffers, which
may be worth a follow-up if growth is still observed with playback genuinely never falling behind
the ~30-35s watermark.

**How to apply**: `Math.abs(x)` is almost never the right way to handle an "x should normally be
positive, but might legitimately go negative in an edge case" situation — it silently converts "not
enough margin yet, do nothing" into "do the opposite of nothing, aggressively." Whenever a
subtraction feeding a bounds-sensitive operation (an array index, a buffer-remove range, a timeout
delay) is wrapped in `Math.abs()`, check what the *actual* negative case means before assuming the
wrapper is a harmless defensive habit — here it turned a should-be-inert no-op into the single most
destructive thing this function could do.

## Regression: the `clearTransport()` autoconnection fix (this file, "Three real memory leaks" entry above) broke auto-reconnect entirely — moved to `Disconnect()`

Direct follow-up to this file's own "Three real memory leaks found in `transport`/`mediaSession`"
entry above. That fix put `transport.autoconnection = false` inside `RtspClient.clearTransport()`,
reasoning that `clearTransport()` always retires its `Transport` instance so it should always disarm
that instance's self-reconnect too. Shipped, rebuilt, and the user immediately reported playback
simply stopped and never came back after the first disconnect.

Root cause of the regression: `clearTransport()` is not only called from genuine "the caller wants
to stop" paths — it is also called **synchronously from inside `Transport.OnClose()` itself**, via
the `connectionCallback('close'/'error', ...)` it dispatches, which `RtspClient.connectionCbFunc()`
handles by calling `clearTransport()` (to reset RTSP-level session state — queue, timers,
`SessionId`) regardless of whether that same `Transport` is about to reconnect itself a few lines
*later* in `OnClose()`'s own execution (`if (this.autoconnection) { setTimeout(() => this.Connect(),
500); }`, further down the same synchronous call stack). This `Transport`-self-reconnect +
`connectionCbFunc('open', ...)`-restarts-the-handshake pair turns out to be the *only* mechanism by
which this class recovers from an unexpected mid-session drop at all — there is no other code path
that constructs a fresh `Transport` to resume a session. So disarming `autoconnection` inside
`clearTransport()` reliably fired *before* `OnClose()` reached its own reconnect-scheduling code on
every single drop, permanently and silently disabling all automatic reconnection from that point on.

The original diagnosis (a zombie `Transport` reconnecting after a caller-initiated `Disconnect()`/
graceful `TEARDOWN`, since `RtspResponseHandler`'s `Play`→`Playing` branch sets
`transport.autoconnection = true` unconditionally on every successful `PLAY`) was correct — the fix
location was not. **Fix**: moved the `transport.autoconnection = false` disarm to the top of the
public `Disconnect()` method instead — the one call site that unambiguously means "the caller wants
this session to end" and is never invoked from the auto-reconnect path itself. `clearTransport()` no
longer touches `autoconnection` at all.

**Verified**: `tsc -b` clean, `npx vitest run` (excluding the real-device-only test) 144/144 passing.
Rebuilt (`npm run build:player` here, `npm run build` in `wisenet-camera-discovery`) and reconfirmed
via `grep` that the vendored `external-lib/rtsp-over-websocket/` bundle actually contains the
relocated fix. **Not yet re-confirmed live** that auto-reconnect itself works again post-fix (the
user's "playback stops" report was against the broken intermediate build) — the next real-device
test needs to check both that (a) a graceful stop no longer leaves a zombie reconnect, and (b) an
actual mid-session network drop still recovers automatically, since this incident is exactly about
those two requirements being in tension at the same call site.

**How to apply**: when a cleanup/teardown method is shared between an intentional "stop everything"
caller and an internal recovery/retry flow, a fix that assumes "this method always means the end" is
only safe if that is actually true of *every* caller — trace every call site (via `grep`, not
intuition) before adding a side effect to a shared method, especially one dispatched from inside an
event handler's own callback chain, where "this runs synchronously before the rest of the handler
that invoked it" is easy to miss. The tell here was that `clearTransport()`'s callers included not
just explicit stop/error-response handlers but `connectionCbFunc`'s `'close'`/`'error'` branches —
i.e. the *handler for the very event whose own further processing the fix needed to not interfere
with*.

## Full `src/player` memory-leak audit, requested directly by the user as a follow-up to the day's other leak fixes

Direct continuation of the day's `Transport`/`RtspClient`/`MediaRouter`/`VideoTagPlayer` leak-hunting
(see this file's several entries above). The user asked for every file under `src/player` (165
non-test `.ts` files) to be checked for other leaks, not just the ones already found. Approach: grep
the whole tree for the resource-allocating primitives that actually cause leaks in a browser
(`new Worker`, `setInterval`/`setTimeout`, `addEventListener`, `AudioContext`/`ScriptProcessorNode`,
`createObjectURL`/`MediaSource`/`new WebSocket`), then read every matching file's corresponding
teardown method (`close()`/`terminate()`/`dispose()`/`stop()`) to check it actually reverses
everything the matching setup did — the same method used earlier for `Transport`/`MediaRouter`.

Most of `src/player` was already solid: `CanvasTagPlayer`'s worker-termination handshake
(`postMessage({type:'terminate'})` → worker's `decoder.close()` + ack → real `.terminate()` on
receipt) looked suspicious at first glance but is a correct two-step pattern, not a bug;
`BackupProvider`'s worker never gets an explicit `.terminate()` either, but its worker calls `self.
close()` on `'stop'` instead, which is equally valid; `WebCodecsVideoEncoder`/OPUS's `AudioDecoder`
correctly `.close()` every `VideoFrame`/`ImageBitmap`/`AudioData`; `Talk.ts`'s microphone
`MediaStreamTrack`s are correctly `.stop()`-ed; `FishEye3D.ts` (single-fisheye) correctly removes its
one `resize` listener in `stop()`. Four real, confirmed issues did turn up:

1. **`AudioPlayerAAC.terminate()` — a complete no-op.** (`src/player/listen/renderer/AudioPlayerAAC.ts`)
   A faithfully-ported copy of the legacy file's own commented-out `audio = null;`, despite
   `audioInit()` creating a real `<audio>` element appended directly to `document.body` (never
   removed), a `MediaSource` with five listeners, a `SourceBuffer` with one more, and a Blob URL via
   `createObjectURL(mediaSource)` (never revoked). This is the most severe of the four: an actual DOM
   node permanently attached to `document.body`, which by itself is a GC root keeping the entire
   MediaSource/SourceBuffer/Blob-URL chain alive regardless of what happens to the `AudioPlayerAAC`
   JS object. **However, confirmed currently unreachable**: `StreamPlayer.ts`'s default
   `MediaRouterFactories.createAudioPlayer` only ever constructs `AudioPlayerGxx` (grep confirms
   `AudioPlayerAAC` isn't even imported there), and `docs/player/06-listen-audio.md` already noted
   this independently from an earlier, unrelated investigation. Fixed anyway (matches
   `AudioPlayerGxx.terminate()`'s own correct pattern exactly) since the class is still part of the
   public `MediaRouterFactories` seam, but **this does not explain any memory growth reported so
   far** in `wisenet-camera-discovery`, which never wires up an alternate factory.
2. **`CanvasRenderer.draw()`'s MJPEG path — Blob URL only revoked on `onload`, not `onerror`.**
   (`src/player/video/player/canvas/CanvasRenderer.ts`) A partial/corrupt JPEG frame (RTP packet
   loss — an occurrence this codebase already anticipates elsewhere) never fires `onload`, so its
   Blob URL leaked permanently, one per dropped/corrupt frame. Scales with packet-loss rate over a
   long MJPEG-canvas session. Fixed by adding a matching `onerror` handler.
3. **`RTSPOverWebSocket.ts`'s meta-image Blob URL — final one per session never revoked.**
   `updateMetaImage()` only revokes the *previous* Blob URL when a *new* meta-image arrives, never
   the last one. Low severity (bounded to one Blob per element instance) but relevant for a page that
   dynamically creates/destroys `<rtsp-over-websocket>` elements (a multi-camera dashboard). Fixed in
   `disconnectedCallback()`.
4. **`Fisheye3DMulti` — six `document`/`window` listeners, no `stop()`/`destroy()` at all.**
   (`src/player/util/FishEye3DMulti.ts`) On top of its already-documented (and intentionally
   preserved) inability to stop its own `requestAnimationFrame` loop, this class also has no way to
   remove any of its six page-level mouse/wheel/resize listeners — a page-lifetime leak of the whole
   instance (Three.js scene, GPU resources included) once created. **Not fixed**: confirmed via
   `grep` that this class has zero callers anywhere in `src/player` outside its own barrel export,
   and `wisenet-camera-discovery` doesn't reference fisheye/dewarp features at all — not the cause of
   anything reported. Since the class's own render-loop limitation is already documented as a
   deliberate legacy-parity preservation rather than an oversight, adding listener cleanup alone
   without also addressing the render loop would be a partial, arguably misleading fix — flagged for
   a real design decision instead of a leak-audit drive-by.

**Verified**: `tsc -b` clean, `npx vitest run` (excluding the real-device-only test) 144/144 passing.
Rebuilt (`npm run build:player` here, `npm run build` in `wisenet-camera-discovery`) and reconfirmed
the vendored bundle contains the fixes. **Not yet live-verified** — none of these four are expected
to explain the specific memory-growth numbers the user has been reporting (#1 and #4 are confirmed
unreachable from the current app; #2 and #3 are real but much smaller in magnitude than the
`checkBufferSize()` sign-flip fixed earlier the same day), so they should be treated as "found and
fixed while looking," not as the answer to the open investigation.

**How to apply**: a "check every file" leak audit is really "check every resource-allocating
primitive, then read its matching teardown" repeated across the codebase — the primitives worth
grepping for in a browser context are `new Worker`, `setInterval`/`setTimeout`,
`addEventListener`/`removeEventListener`, `AudioContext`/`ScriptProcessorNode`, and
`createObjectURL`/`revokeObjectURL`/`MediaSource`/`new WebSocket`; anything else (plain arrays,
plain objects, closures) gets reclaimed by ordinary GC once truly unreferenced and isn't worth
auditing the same way. Before reporting a finding as relevant to a specific user-reported symptom,
grep for the class's actual callers/factory wiring first — two of the four findings here turned out
to be real but currently unreachable from the app that reported the leak, and saying so up front
(rather than letting the user discover it after testing) is what keeps a broad audit like this one
useful instead of just noisy.

## `resetPlayerElement()` never existed — a documented fix from 2026-09-04 was written up but never actually implemented

The user asked directly: when playback stops, is there a way to clear the `<video>`/`<canvas>` tag's
resources inside `RTSPOverWebSocket.ts`? Answering this required reading `stop()`'s current
behavior, which led to `docs/player/01-elements-interface-exceptions.md`'s and
`05-video-tag-player.md`'s own 2026-09-04 History entries describing exactly such a mechanism:
`resetPlayerElement()`, called from `stop()`, physically removing and recreating the `<video>`/
`<canvas>` DOM node (the same attribute-preserving swap `onRTSPOverWebSocketVideoMode()` uses for a
Renderer Type switch) specifically because clearing `src`/`srcObject` alone doesn't reliably release
a browser's internal MSE/decoder/GPU-backed memory for that element.

That description was checked against the real `stop()` method (`RTSPOverWebSocket.ts:5716-5753`) and
found to not match at all: `stop()` only calls `player.control(this.info)` (with `cmd: 'close'`),
resets `_readyState`, and hides the ONVIF overlay — no DOM node is ever touched, let alone
removed/recreated. `grep -rn "resetPlayerElement"` across the entire `src/` tree returns nothing.
`git log --all -S "resetPlayerElement"` across the *whole repository* returns exactly two commits,
and in both, every match is inside `MEMORY.md` or a `docs/player/*.md` file — never once inside a
`.ts` source file, confirmed by diffing commit `b546545` (where the string was introduced) directly.
The method was documented, in detail, with line numbers, as a completed fix — and never written.

**Practical answer to the user's actual question**: no, there is currently no mechanism that
recreates the `<video>`/`<canvas>` DOM node itself on stop. The *same* node persists across every
`play()`/`stop()`/reconnect for the life of the page. What genuinely does happen is
`VideoTagPlayer.close()`/`CanvasTagPlayer.close()` clearing that persisted node's internal state
(Blob URL revoke, `src`/`srcObject` clear, listener removal, and for `CanvasTagPlayer`, shrinking the
WebGL canvas to 1×1 to release GPU memory eagerly) — real cleanup, but narrower than a full node
swap. Corrected both docs' `Method Analysis` bodies in place (append-only History left untouched,
new correction rows added instead, per this doc set's own convention) rather than silently editing
away the false claim.

**A second, related question was also investigated and *not* acted on**: `VideoTagPlayer.close()`'s
`videoElement.load()` call (the one call that actually forces the browser to reset its internal
decode pipeline) only fires `if (!this.playbackFlag)` — Live sessions only, with no comment anywhere
explaining why, dating back to the very first ported commit. The user asked to extend it to Playback
mode too. Before doing so, traced every caller of `close()` and found it fires far more often than
"the user pressed stop": `MediaRouter.initVideoPlayer()` (seek/resume/speed-change) and
`selectVideoPlayer()` (codec/size/framerate change) both call `close()` as an **in-session reinit**,
immediately followed by constructing a fresh player against the same persisted `<video>` node — and
Playback sessions reinit via seeking far more often than Live ever does. `.load()`'s full pipeline
reset is disruptive (a visible flash/black-frame, added latency) — plausible, if unconfirmed, reason
it was scoped to Live only, where `close()`-then-reinit is comparatively rare. **Did not blanket-
enable it for Playback**: `close()` has no way today to distinguish "this is the final teardown" from
"this is an in-session reinit" in either mode, so doing this safely would need that distinction
threaded through explicitly (e.g. a `close(final: boolean)` parameter engaged only by
`MediaRouter.terminate()`, not by `initVideoPlayer()`/`selectVideoPlayer()`) rather than a blanket
per-mode toggle that risks reintroducing a seek/scrub regression to chase a leak fix that was never
confirmed to need it. Flagged for a deliberate follow-up if actually wanted.

**How to apply**: this session's earlier `clearTransport()`/`Disconnect()` regression already
established "trace every caller before changing a shared method's behavior" — this is the same
lesson applied *before* touching the code instead of after breaking it: tracing `close()`'s callers
first is what turned "just also call `.load()` in Playback mode" from an agreed-to action item into
a documented risk assessment with no code change. Separately: when a doc describes a fix in enough
detail to sound authoritative (line numbers, exact mechanism, matching a real neighboring pattern),
that detail is not by itself evidence the code exists — a memory/doc entry is a claim about a
point in time, and `grep`/`git log -S` against the actual source is the only way to confirm a named
function is real before recommending or building on it, exactly as this project's own memory-system
guidance already says to do.

## Mermaid render error: HTML-entity-escaped angle brackets break in bare sequence-diagram text

The user pasted `docs/player/11-canvas-tag-player.md`'s "Decoded frame → canvas draw pipeline"
`sequenceDiagram` into a Mermaid renderer and got a parse error on the `Note over GL: visible
pixels on the &lt;canvas&gt; element` line (`Expecting ... arrow token, got 'NEWLINE'`).
`docs/player/05-video-tag-player.md` had the identical pattern (`&lt;video&gt;`) in its own "Call
Stack" sequence diagram, not yet reported but certain to fail the same way.

Root cause: `&lt;video&gt;`/`&lt;canvas&gt;` were used consistently across both files to render
literal angle brackets in diagram text, but only work when the text sits inside a *quoted* label —
a flowchart node's `["..."]` bracket label (both files have a couple of these, left untouched, e.g.
`VE["&lt;video&gt; element pixels/audio"]`). In *bare*, unquoted sequence-diagram text — a
`participant X as ...` alias, a plain `A->>B: ...`/`Note over X: ...` message — some Mermaid
parsers don't handle the entity the same way and fail outright, rather than rendering it as literal
`<video>`/`<canvas>` text. Fixed by dropping the angle brackets in the four affected bare-text
occurrences (two per file) — plain "video element"/"canvas element" reads fine and sidesteps the
parser difference entirely, rather than trying to find another escaping scheme.

**How to apply**: `&lt;tag&gt;` (or literal `<tag>`) inside Mermaid diagram text is only safe inside
a quoted bracket label (`["..."]`, `|"..."|`); anywhere else in sequence-diagram syntax
(`participant ... as`, message text, `Note` text), don't try to render a literal HTML tag name at
all — spell it in plain words instead. Worth a quick grep (`&lt;[a-zA-Z]*&gt;` across
`docs/player/*.md`) after adding any new sequence diagram that references a DOM element by tag
name, since this is easy to reintroduce the same way.

## Follow-up: the same "prose crammed into a syntax slot" mistake also broke `classDiagram` stereotypes, in eight more places

Direct continuation of the entry immediately above. The user kept pasting more diagrams from the
same two docs into a Mermaid renderer and kept hitting the identical error shape (`Expecting ...
arrow token, got 'NEWLINE'`), just from a different cause each time — not always the `&lt;tag&gt;`
issue. Two more real, related bugs turned up:

1. **`classDiagram` stereotype annotations with commas/periods/em-dashes inside them.** Mermaid's
   `<<...>>` class stereotype slot is meant for a short, plain token (`<<abstract>>`,
   `<<interface>>` — confirmed working throughout this doc set) or, per Mermaid's own docs, a
   multi-word phrase with no punctuation. Several classes in `07-talk-backup-worker.md` (eight of
   them) and one each in `05-video-tag-player.md`/`11-canvas-tag-player.md` instead used the
   stereotype slot to smuggle in a cross-reference or explanation — `<<Worker entry, onmessage
   shim>>`, `<<mediaSession, documented elsewhere>>`, `<<Worker entry, standalone — no wrapped
   class>>`, `<<see 11-canvas-tag-player.md>>`, `<<abstract, see 05-video-tag-player.md>>` — and the
   punctuation broke the parser the same way the HTML entities did. Fixed by shortening each to a
   real short stereotype (`<<Worker>>`, `<<abstract>>`) or removing the annotation entirely where it
   was pure cross-reference (moving that detail to prose, which usually already covered it anyway).
   `<<base binary writer>>` (plain words, no punctuation) was left alone, not implicated by any
   reported error.
2. **A quoted string with a parenthetical used as a relationship target.**
   `CanvasTagPlayer ..> "decoderWorker (Worker)" : postMessage/onmessage` in
   `11-canvas-tag-player.md` — every other Worker relationship in this doc set (found by grepping
   for the working pattern first, e.g. `07-talk-backup-worker.md`'s `BackupProvider ..>
   backupWorker`) uses a bare, unquoted identifier, which Mermaid implicitly treats as a class node
   with no separate `class X` declaration needed. Fixed to match: `..> decoderWorker`.

**How to apply, extending the entry above's lesson**: the actual generalizable rule isn't
"HTML entities break Mermaid" specifically — it's "a Mermaid syntax slot that expects a short,
structured token (a stereotype, a class name, a participant alias) will often silently misparse if
you put explanatory prose there instead, and the resulting error points at some *later* line, not
the actual offender, because the parser only realizes something's wrong once it's looking for the
next expected token and finds free text instead." When a Mermaid error is confusing (points at a
seemingly-fine line), look one or more lines *upstream* first, specifically at any place a stereotype,
alias, or bare identifier slot got used for description instead of naming — and check whether the
same doc already has a **working example of the same construct elsewhere** (there almost always is,
in a doc set this consistent) before guessing at the fix.

## Third round: a semicolon-joined message line I wrote myself broke the same day's own new diagram content

Directly self-inflicted, unlike the two entries above (which were pre-existing content the user
found): while expanding `05-video-tag-player.md`'s and `11-canvas-tag-player.md`'s timestamp
sequence diagrams the same day (adding the `onRTSPOverWebSocketTimestamp()` internal-step detail),
one new line combined two statements with a semicolon: `RWS-->>RWS: timestamp.timezone = GMT*60;
localTimestamp = curDate + timezone offset -> this._localTimestamp`. The user hit the same
`Expecting ... arrow token, got '+'` error shape a third time. Fixed by splitting it into two
separate `RWS-->>RWS:` self-messages, one clause each — matching every other line in the same
diagram, none of which combine statements with `;`.

**Not yet confirmed, flagged for later**: a repo-wide grep (`^\s*[A-Za-z0-9_]+-{1,2}>{1,2}[A-Za-z0-9_]*:.*;`)
turned up nine more semicolon-joined message lines across `01-elements-interface-exceptions.md`,
`02-network.md`, `03-mediaSession-core-video.md`, `04-mediaSession-audio-text.md`, and
`07-talk-backup-worker.md` — all pre-existing, none written today, none reported broken by the user
yet. Not fixed preemptively: unlike the three confirmed bug classes this session (HTML-entity
angle brackets, prose-stuffed stereotypes, this semicolon case), there's no independent confirmation
these nine actually fail the same way rather than happening to avoid whatever the semicolon's exact
trigger condition is — this diagram's own working `curDate = new Date(timestamp*1000 +
timestamp_usec) -> ...` line (bare `+`, inline `->`, no `;`) parses fine right next to the broken
one, so `;` specifically,
not `+` or `->` alone, is the more likely culprit, but the *exact* grammar rule isn't confirmed
without a real Mermaid parser to test against. If any of those nine get reported, this note is where
to look first.

**How to apply**: after fixing a Mermaid syntax bug found via user report, immediately grep the
*rest of the repo* for the same shape before considering the class of bug closed — this session
found three separate bug classes in these docs (HTML entities, stereotype annotations, semicolons)
purely because each fix prompted a "does this pattern exist anywhere else" sweep; skipping that step
after the first report of each class would have meant discovering the rest of them one user-reported
error at a time instead, exactly as happened before the sweep habit kicked in on this round.

## The real 400MB-before-play() leak: an unconditional 160MB asm.js heap allocation on every mounted tag

The user reported memory already at ~400MB with a `<rtsp-over-websocket>` tag merely attached to
the page — `play()` never called, no RTSP connection ever made. Every leak fixed earlier the same
day (checkBufferSize, minimapUpdateTimer, AudioPlayerAAC, etc.) requires an active or previously-
active session to trigger at all, so none of them could explain memory this high with zero session
ever started. Traced `connectedCallback()` (`RTSPOverWebSocket.ts`) top to bottom for anything that
runs unconditionally, regardless of attributes or later `play()` calls.

Found it immediately: `connectedCallback()`'s very first statement called
`loadFfmpegAACDecoder().catch(...)` — a module-level helper that injects a `<script>` tag loading
`vendor/ffmpegAAC.decoder.js`, a classic-script asm.js build. Checked the actual vendored file:
`TOTAL_MEMORY = Module["TOTAL_MEMORY"] || 167772160` — **160MiB**, allocated as a single fixed
`ArrayBuffer` the instant the script executes and `Module` initializes (asm.js heaps are fixed-size
at init, unlike WASM's growable linear memory — there is no lazy/on-demand allocation to exploit
here). This script load was completely unconditional in `connectedCallback()`: it ran for *every*
mounted tag, before any attribute was even read, regardless of whether `play()` would ever be
called, whether the session would end up in canvas-tag mode (the *only* mode that ever constructs
`AACAudioDecoder`, the sole consumer of this vendor build — `VideoTagPlayer`/MSE sessions never
touch it, decoding AAC natively via the browser's own `SourceBuffer`), or whether the stream would
carry AAC audio at all. This single allocation alone accounts for the large majority of the
reported 400MB baseline.

The eager loading itself was not the mistake — the code comment explains a real constraint:
`AACAudioDecoder`'s constructor calls `Module.cwrap(...)` synchronously (asm.js has no async
compile step to await, unlike the WASM vendor builds elsewhere in this codebase), so the script
must already be loaded by the time that constructor runs, not started lazily inside it. The mistake
was *how early* "eager" was: `connectedCallback()` fires the moment the tag is parsed/attached,
which happens on page load for every camera tile in something like a multi-camera dashboard grid —
long before, or entirely independent of, any actual intent to play any of them.

Considered and rejected two alternative fixes before landing on the one that shipped:
- **Gate on `tagMode === 'canvas'`**: not feasible — `tagMode` isn't decided until
  `MediaRouter.selectVideoPlayer()`, which needs a real first video frame's codec/size/framerate,
  i.e. well after a session has already started and is already mid-negotiation. There is no earlier
  point in the per-session pipeline that reliably knows canvas mode is coming. `MediaRouter.ts`'s
  `tagMode` field is private, defaults to `'canvas'`, and gets finalized inside a large decision
  tree in `selectVideoPlayer()` — not a simple attribute a host page sets upfront.
- **Move the trigger to `MediaRouter.createAudioPlayer()`** (constructs `AudioPlayerGxx`, the only
  class that ever builds `AACAudioDecoder`): traced its call sites and found the one that matters —
  `handleAudioData()` calls `createAudioPlayer()` and then `audioPlayer.audioInit(...)` (which
  constructs `AACAudioDecoder` for AAC) in the *same synchronous block*, on the very first audio RTP
  frame. Moving the load trigger here would give it zero lead time — no better than putting it
  inside `audioInit()` itself, the exact thing the original design was built to avoid.
- **Fix that shipped**: moved the call to the top of `RTSPOverWebSocket.play()` instead of
  `connectedCallback()`. Still fires before any codec/tagMode is known (same as before — this
  fix doesn't add codec/mode-awareness, which isn't achievable this early per the point above), but
  now tied to an actual attempt to start a session rather than to the tag merely existing in the
  DOM. Real RTSP `SETUP`/`PLAY` negotiation and initial buffering between `play()` and the first
  actual audio frame preserve the same lead-time safety margin the original `connectedCallback()`
  placement had, without paying the 160MB cost for tags that never call `play()` at all.

**Verified**: `tsc -b` clean, `npx vitest run` (excluding the real-device-only test) 144/144
passing. **Not yet live-verified** that the reported ~400MB baseline actually drops for a mounted-
but-not-playing tag — the fix is a straightforward call-site relocation with no new conditional
logic, but real-device confirmation of the memory number itself is still outstanding.

**How to apply**: when a reported number can't be a session-lifecycle leak (no session ever ran),
stop looking at teardown/session code entirely and re-read whatever runs unconditionally at the
*earliest* lifecycle point available (a custom element's `connectedCallback`, a module's top-level
side effects, a constructor) — the bug class is completely different from "forgot to clean up after
use," it's "did the expensive thing before use was ever confirmed." And when relocating an eager
side effect like this, the question is never just "is there a later trigger point" but "does that
later point still leave enough lead time before the real synchronous dependency" — the
`createAudioPlayer()` candidate looked earlier than `audioInit()` by name alone, but tracing the
actual call site showed they run back-to-back in the same tick, which would have silently
reintroduced the exact race the eager-load exists to prevent.

## Follow-up: `CanvasTagPlayer`/`tagMode` gating for the AAC decoder pre-load has a real race either way

Direct continuation of the `play()`-time fix above. The user pushed on it twice, each time with a
better-targeted question than the last: first "just gate on `tagMode === 'canvas'`", then, after
that was explained as unsafe, "then just trigger it from `CanvasTagPlayer` itself, since that's
only ever constructed in canvas mode." Both are the same underlying idea and both were traced to
the same real race before being rejected.

The key fact, found by reading `MediaRouter.handleAudioData()` line by line rather than reasoning
about it abstractly:

```ts
if (self.player && self.player.onAudioData) {
  self.player.onAudioData(playMode, streamData, audioInfo);
} else if (!self.mute) {
  if (self.audioPlayer === null || typeof self.audioPlayer === 'undefined') {
    self.createAudioPlayer();
  }
  ...
  self.audioPlayer.audioInit(...)   // constructs AACAudioDecoder for codecType === 'AAC'
```

`self.player` starts `null` and only becomes non-null once `MediaRouter.selectVideoPlayer()` runs
— which itself only runs once `onVideoData()` has a real first video frame's codec/size/framerate
in hand. Until then, `self.player && self.player.onAudioData` is `false` by simple null
short-circuit, so **the very first audio frame that arrives, at any point before a video player
exists at all, falls straight through to `AudioPlayerGxx.audioInit()` and constructs
`AACAudioDecoder`** — with zero dependency on `CanvasTagPlayer`, or even on `tagMode` having been
decided, in the picture at all. AAC frames typically arrive every 20-40ms; a video I-frame is
often larger and slower to fully assemble across multiple RTP packets. There is nothing in this
architecture guaranteeing video's first frame beats audio's — so any trigger that itself depends
on a first video frame having already been processed (canvas-mode confirmed via `tagMode`, or
`CanvasTagPlayer` having been constructed) can lose that race exactly like the original
`connectedCallback()`-vs-`audioInit()` problem, just moved to a different pair of racing events.

**What actually shipped instead**: a narrow, race-free exception added to the `play()`-time fix —
skip `loadFfmpegAACDecoder()` only when `this.info.media.mode === 'video'`, an explicit host-
supplied `type="video"` attribute. This is knowable synchronously in `play()`, before any RTSP
request goes out, with no dependency on frame arrival order at all: an explicit `type="video"`
guarantees `VideoTagPlayer.onAudioData` handles all audio for the session (the same
`handleAudioData()` routing above, taken from the *other* side), so `AACAudioDecoder` can never be
constructed regardless of what races with what. Auto-detected mode (`type` unset/`"auto"`, or
explicitly `"canvas"`) still loads eagerly in `play()`, every time, since nothing about it is
knowable this early without a real risk of losing the audio-vs-video race.

**Practical scope of the fix**: this only helps sessions where the host explicitly forces video
mode via the `type` attribute. Auto-detected sessions — likely the majority, since `tagMode`
defaults to `'canvas'` and `MediaRouter.selectVideoPlayer()`'s own H264/H265 heuristic picks
`'canvas'` below a size threshold — still pay the 160MB cost on every `play()`. The complete fix
for those remains what the user's OWN follow-up question (in the same conversation) correctly
identified: replace `AACAudioDecoder`'s asm.js dependency with a native WebCodecs `AudioDecoder`,
mirroring `OPUSAudioDecoder.ts`'s existing pattern exactly — that removes the eager-load timing
puzzle categorically (no script to pre-load, no fixed heap, decoder just constructs on demand like
`OPUSAudioDecoder` already does) rather than trying to time around it. Not yet implemented: needs
`AudioPlayerGxx.audioInit()`'s call signature (and its callers, up through `MediaRouter`) extended
to carry AAC's `AudioSpecificConfig`/sample-rate/channel-count from SDP (`AACSession.ts` already
parses this for the MSE/`VideoTagPlayer` path; the canvas-mode path currently doesn't receive it
at all), plus a WebCodecs-AAC-support feature check with graceful fallback to the existing asm.js
decoder for browsers that lack it.

**Verified**: `tsc -b` clean, `npx vitest run` (excluding the real-device-only test) 144/144
passing. **Not yet live-verified** for either the `type="video"` skip actually taking effect or
(unchanged) the general `play()`-time relocation's real-device memory impact.

**How to apply**: when a "just gate it on X" suggestion keeps coming back after being told X isn't
safe, the productive response isn't to re-explain the same conclusion more firmly — it's to ask
"is there anything ELSE, even narrower, that IS safe," which is exactly what turned two rejected
ideas into one real (if partial) improvement. Also: two features whose names look related
(`tagMode`'s canvas/video choice, `self.player`'s existence) can have completely decoupled
lifecycles in the same class — always trace the actual gating `if` in the real call path
(`handleAudioData()` here) rather than assuming "X requires Y" from architecture intuition alone.

## Course correction: the AAC asm.js heap was a red herring; the growth is in the MSE SourceBuffer

The user cut off the whole `ffmpegAAC.decoder.js` line of investigation with a distinction I had
failed to hold onto: **a fixed 160MB allocation that is *held* is not the same as memory that
*grows***. Their words: "메모리가 초기에 잡히는게 문제가 아니라 재생시 메모리가 지속적으로 증가하는게
문제" — the reported symptom was always continuous growth *during playback*, and
`ffmpegAAC.decoder.js` has been loaded the same way since long before the leak appeared. Both
changes made in that direction (moving `loadFfmpegAACDecoder()` from `connectedCallback()` to
`play()`, then skipping it for `type="video"`) were reverted; only a note on the helper's own doc
comment remains, recording that the 160MB is a held footprint and was ruled out on that basis.

They also supplied two decisive data points I had not had before: the growth **started when MJPEG
began being handled via MSE**, and **H.264 reaches ~1GB after 10 minutes** — which is roughly a
whole stream's worth of data for that period, i.e. consistent with *nothing ever being trimmed*
rather than with any per-frame JS object leak.

Two findings came out of re-reading the MSE path with that framing:

1. **Fixed — `mjpegPendingFrames` orphans (MJPEG tier only).** `submitMjpegFrame()` pushes an entry
   before calling `WebCodecsVideoEncoder.encode()`, and only `onMjpegEncodedChunk()` matching that
   exact `timestampUs` ever removes it again. But `encode()` has four silent-drop paths (encoder
   not `configured`; `createImageBitmap()` rejecting a partial/corrupt JPEG — routine under RTP
   packet loss, and documented in that file as an expected case; encoder state changing during the
   awaited decode; `encoder.encode()` throwing), none of which notify the caller. Every dropped
   frame orphans an entry *permanently*, and each entry retains its whole `streamData.frameData` —
   a complete JPEG, hundreds of KB at real camera resolutions. Nothing but `closeMjpegEncoder()`
   ever cleared the array. Capped at `MJPEG_MAX_PENDING_FRAMES` (32); legitimate in-flight
   occupancy is ~2-3 given `MJPEG_ENCODER_MAX_QUEUE_SIZE = 2`. Also worth noting for later: an
   encoder that hits a fatal error is *never recreated* (`onError` only logs, and `isConfigured`
   then stays false forever), so the video track simply stops advancing for the rest of the session.
2. **Fixed — the trim gate measured the wrong thing (applies to H.264 too).**
   `addSourceBuffer()` always declares *both* a video and an audio codec, so this is one
   SourceBuffer with two tracks; per the MSE spec `SourceBuffer.buffered` is the **intersection**
   of its track buffer ranges, not the union. `checkBufferSize()` takes both of its inputs from
   that intersection. So the trim gate is only ever as good as whichever track is *behind*: any
   sustained audio-vs-video divergence shrinks the measured span while the ahead track keeps
   accumulating untrimmed, and a declared-but-never-fed track makes the intersection empty, which
   `videoUpdating()`'s own `buffered.length > 0` guard turns into "skip `checkBufferSize()`
   entirely". Divergence is routine here by construction — Live appends video and audio as
   *separate single-track segments* with independent `baseVideoTime`/`baseAudioTime` accumulators,
   and this class already carries an explicit resync for divergence past 2s
   (`Math.abs(baseVideoTime - baseAudioTime) > 20000`, skipped while `dummyAudio` is true).
   `remove()` itself is fine (MSE removes across all track buffers); only the measurement is blind.

**The fix** (asked for directly rather than gathering the live measurement first): the gate now
compares `bufferedStart` against `retainedEnd = max(intersection end, baseVideoTime / TIME_SCALE,
baseAudioTime / TIME_SCALE)` — the furthest point *either* track has actually been muxed up to,
using accumulators this class already maintains in the same media-timeline domain as `buffered`
(cf. `pushBoxStartTime()`'s `baseMediaDecodeTime / TIME_SCALE`), each ignored while still at its
`-1`/0 sentinel. Deliberately scoped to the **gate only**: the removal target still derives from
`currentTime` and keeps its `removeEnd > 0` guard, so a gate that now fires while the playhead
hasn't advanced far enough simply skips — the same no-op as before — and nothing ahead of the
playhead can ever be removed. Both `[trace]` lines now print `intersection=` and `trackAware=`
spans plus each track's own end, so a recurrence is readable at a glance instead of re-derived.

Two related things deliberately left alone, to keep the blast radius small in a function that has
already absorbed three regressions in one day: `videoUpdating()`'s `if (buffered.length > 0)` guard
(which would skip `checkBufferSize()` entirely if the intersection were ever *empty* — but an empty
intersection also means the element cannot play at all, which is not the reported symptom), and the
`boxsize === 1` branch's extra `- 60` (retains ~90s instead of ~30s — bounded, so it cannot explain
a 1GB curve, and it presumably exists for the low-fps/MJPEG tier it was written for).

**How to apply**: "memory is high" and "memory keeps growing" are different bug classes and rule
out different code. A fixed upfront allocation can never explain a linear-in-time curve, no matter
how large it is — and chasing it burned most of a day here. Ask for (or derive) the *shape* of the
curve first: a flat-then-flat step points at allocation sites, a straight line at retention
proportional to throughput (buffers, queues, caches), and a staircase at per-event retention. Also:
when a number like "1GB in 10 minutes" is close to the raw stream bitrate over that window, that
alone is strong evidence that *everything received is being retained*, which is a much narrower
hypothesis than "something leaks".


---

## The AAC asm.js heap, addressed properly: a second WebCodecs decode tier behind the existing `audioencodermode` attribute

Two failed attempts at `vendor/ffmpegAAC.decoder.js`'s 160MiB asm.js heap are already recorded
above ("The real 400MB-before-`play()` leak", "Follow-up: `CanvasTagPlayer`/`tagMode` gating…",
both reverted after "Course correction: the AAC asm.js heap was a red herring"). Both tried to
*defer or skip* loading that heap by guessing, at `connectedCallback()`/`play()` time, whether
AAC decode would eventually be needed. Both were wrong for the same reason: the tag mode and the
negotiated audio codec aren't known that early, so any gate there is a race.

The user's own framing is what unlocked it — and it is worth quoting, because it reframes the
problem rather than proposing a fix: *"ffmpegAAC.decoder.js 는 asm.js 를 사용하기 때문에 메모리
사용이 많습니다. 해당 내역을 유지한채 UI 에서 Audio Transcode Type 이 auto 나 webcodecs 인 경우
OPUS 와 같이 WebCodecs 을 사용하고, 만약 wasm 을 선택하면 기존 ffmpegAAC.decoder.js 을 사용하도록
처리가 가능한가요?"* — i.e. **don't gate the load, remove the need for it**, and do it through the
`audioencodermode` control that already exists for exactly this kind of WASM-vs-native choice on
the encode side.

**What was built.** A new `listen/decoder/AACWebCodecsAudioDecoder.ts`, a near-twin of
`OPUSAudioDecoder` (same async-output → sync-`decode()` FIFO bridge, same `AudioData.close()` in a
`finally`, same `0x0311` unsupported-API error). `AudioPlayerGxx` gained a public
`audioEncoderMode` field; its `audioInit()` AAC branch now picks `AACWebCodecsAudioDecoder` for
`'auto'`/`'webcodecs'` and the existing `aacAudioDecoderFactory()` for `'wasm'`, inside a
`try`/`catch` that falls back to asm.js with a `warning`. `MediaRouter` forwards the value through
a new optional `AudioPlayerLike.audioEncoderMode`.

**The finding that made it a ~100-line change instead of a plumbing project.** WebCodecs takes AAC
in one of two framings: raw access units *plus* an `AudioSpecificConfig` in
`AudioDecoderConfig.description`, or ADTS-framed input signalled by supplying **no** `description`
at all. Getting an `AudioSpecificConfig` down to the decoder would have meant threading the SDP
fmtp `config=` through `SDPParser` → `AACSession` → `MediaRouter` → `AudioPlayerGxx`. It turned out
to be unnecessary: `AACSession.genADTSAAC()` already builds a real 7-byte ADTS header from that
same fmtp `config=` (real `samplingFrequencyIndex`/`channelConfiguration`, not assumed values), and
`MediaRouter.handleAudioData()` already prepends it to `frameData` before `BufferAudio()` — a step
that has existed all along for `AACAudioDecoder`'s benefit. **The bytes reaching `decode()` were
already in the exact format WebCodecs accepts with no out-of-band config.** Passing a `description`
would in fact have been wrong.

**Two deliberate asymmetries, both worth not "fixing" later:**

1. `AudioPlayerGxx.audioEncoderMode` is a plain public field, not a live-refreshing setter — unlike
   `debug`, which does re-push into an existing decoder, and unlike `VideoPlayerLike.
   setAudioEncoderMode?()`, which swaps the encoder live. It is read only inside `audioInit()`, so
   a mid-session change takes effect at the next codec change or session. Swapping a decoder
   underneath the running Web Audio `AudioBufferSourceNode` scheduling path is not worth the
   hazard for a setting nobody flips mid-stream.
2. One attribute now governs two different subsystems depending on rendering mode: in video-tag
   mode it selects the G.711/G.726→AAC *encoder* (`VideoTagPlayer`, file 05); in canvas-tag mode it
   selects the AAC *decoder* (this change, file 06). They can never both apply to one stream —
   `AudioPlayerGxx` is never constructed for a `VideoTagPlayer` session — which is precisely why
   reusing the one attribute is coherent rather than overloaded. This also answered the user's
   second question directly: yes, the canvas-tag player can now play AAC via WebCodecs.

**How to apply**: when a resource is expensive and you can't reliably predict whether it will be
needed, the question "when can I safely load this?" may be the wrong one. Ask whether a path exists
that doesn't need it at all — and check whether the codebase already has a user-facing switch for
that same class of choice before adding another. Also: before plumbing configuration down through
four layers to satisfy an API, check what the data arriving at that API already looks like; the
required framing may already be there for unrelated historical reasons.

## Digital zoom overflowed past the player's own box — missing `overflow: hidden` (fixed)

Reported symptom (by `wisenet-camera-discovery`, a consumer): using the mouse wheel to zoom in on
the video visually broke the surrounding host page — the video area appeared to grow larger than
its column, and the statistics overlay (`.statistics`) jumped to a page corner.

Root cause: `ensureRTSPOverWebSocketWrapper()`'s wrapper `<div>` holds not just `this.video` but
every `position: absolute` overlay this element owns — `.statistics`, `channel_div`, the context
menu, `.video-container` (rewind/forward notify, ONVIF overlay) — see their shared call sites at
`RTSPOverWebSocket.ts:2756,2893,3213,3629`. `scrolled()`/`update()`'s mouse-wheel zoom applies
`transform: translate(...) scale(...)` to that same wrapper. Per the CSS Transforms spec, an
element with a non-`none` `transform` becomes the containing block for its own `position: absolute`
descendants regardless of its own `position` value (the wrapper is `position: static`) — but a
`transform` does **not** clip anything by itself. With no `overflow: hidden` anywhere between the
wrapper and the viewport, panning/scaling the wrapper let the video *and* every overlay riding
along with it paint straight through this element's own box and over whatever sits next to it on
the host page — exactly the two symptoms reported (video looking oversized, stats panel appearing
to jump), with no change to the underlying flex/grid layout at all (`transform` never affects
layout size — this was purely a paint-time overflow, not a real box-size change).

Fixed by adding `overflow: hidden` to `connectedCallback()`'s existing position/display setup
(only if unset, same guard), matching the containment pattern `VIDEO_CONTAINER_STYLE` already uses
for the same reason (`position: absolute; overflow: hidden`). See
`docs/player/01-elements-interface-exceptions.md`'s connectedCallback entry (v1.7.9) for the full
derivation.

Investigation note: reproducing this via Playwright's `page.mouse.wheel()` against the built demo
page showed *zero* effect (`pos`/`scale`/wrapper `transform` all stayed at their identity values) —
this does **not** mean the feature is dead code. `scrolled()`'s outer guard requires
`event.type === 'mousewheel'`, the pre-standardization event name Chromium engines still fire
*alongside* the standard `'wheel'` event for legacy-compat sites (Firefox never fired it — see the
class's own "we are on firefox" fallback comment on the delta computation, which is consequently
unreachable there today). Whether Chromium's CDP-driven synthetic wheel input (what Playwright's
`mouse.wheel()` uses under the hood) triggers that legacy compat firing the same way genuine
hardware input does is unconfirmed; a real, physically-scrolled Chromium/Edge session is what
originally surfaced both this bug and the earlier "anchored on the wrong point" one above, so the
feature is real and working in that environment regardless of what the synthetic test showed. Don't
take a null result from `page.mouse.wheel()` here as proof the handler doesn't fire — verify against
a real browser (or this repo's own demo server) instead.

## Mouse-wheel zoom: anchor drifted with the element's placement, and zoom-out never restored the full frame (fixed)

Two separate bugs in `scrolled()` (`src/player/elements/RTSPOverWebSocket.ts`), both reported
directly by the `wisenet-camera-discovery` consumer, both from the same underlying mistake — the
zoom math was reading coordinates and box dimensions from sources that don't describe the element's
actual rendered box.

**Bug 1 — the anchor was a document coordinate.** `zoom_point` was
`event.pageX - wrapper.offsetLeft`. `offsetLeft` is measured from the element's `offsetParent`, and
`<rtsp-over-websocket>` *is* that offsetParent (`connectedCallback()` sets `position: relative`), so
the term is ~0. That left a document-space `pageX` standing in for an element-local coordinate, so
the pivot was off by exactly the element's own page offset (plus page scroll) — which is why the
anchor appeared to move as the element's size/ratio/placement changed rather than staying under the
cursor. Now `event.clientX/clientY` minus `this.getBoundingClientRect()`'s origin.

**Bug 2 — the pan clamps were comparing against `NaN`.** The clamps
(`pos.x + Number(size.w) * scale < Number(size.w)`) used `this.size`, seeded once in
`updateRendering()` as `{ w: this.width, h: this.height }` — and `width`/`height` are the **raw
attribute strings**, so a consumer writing `width="640px"` (this one does) makes `Number(size.w)`
`NaN` and the comparison permanently `false`. Only `if (pos.x > 0) pos.x = 0` survived, so zooming
back out to `scale === 1` kept whatever negative translate the last anchor had produced: the video
stayed shifted up/left with dead space beside it and never returned to filling its box. Even with a
bare numeric attribute it would still have been the *declared* size, not the CSS-driven rendered one
(this consumer sizes the element `width: 100%` + `aspect-ratio`). Now both clamps use the live
`getBoundingClientRect()` width/height, and `this.size` is kept in sync from it. At `scale === 1`
the two clamps together pin `pos` to exactly `(0, 0)` — that is what restores the full frame.

Why `getBoundingClientRect()` on `this` is safe as the reference even mid-zoom: a `transform` on a
descendant (the wrapper) never changes an ancestor's own box. Reading it per wheel event also picks
up layout/aspect-ratio changes automatically, which a once-at-attach snapshot cannot.

Known remaining nuance, not fixed: the anchor is expressed in the wrapper's box, not in the
letterboxed picture inside it, so if the host box's aspect ratio differs from the stream's
(`object-fit: contain` pillar/letterboxing) the pivot is a few pixels off within the bars. In
practice `onRTSPOverWebSocketResize()` sets the host's `aspect-ratio` to the real stream ratio, so
there are usually no bars at all. A stale zoom also survives a layout resize (pos/scale are only
reset on stream (re)start, in `updateRendering()`).

**How to apply**: when transform math "works but is anchored wrong", check what coordinate space
each input is actually in before touching the algebra — `pageX`/`clientX`/`offsetLeft`/
`getBoundingClientRect()` are four different spaces and mixing any two silently yields a constant
offset that looks like a layout-dependent bug. And when a clamp "does nothing", check its operands
for `NaN` before assuming the branch logic is wrong: `Number()` on an attribute string with a unit
suffix is a silent `NaN` factory, and every comparison against it is `false`.

## Context menu: ONVIF Event toggle "disappeared", menu felt too large, Audio needed a submenu (fixed)

Three related context-menu requests, all from the same live report against
`wisenet-camera-discovery` (a consumer): the "ONVIF Event" toggle had "disappeared" from the
right-click menu, the menu's font/overall size read as too large, and the Audio mute-toggle +
volume rows should be grouped into a proper "Audio" submenu instead of two flat rows.

**"Disappeared" toggle — not a regression, a design decision working exactly as documented.**
REQ-PLY-115 (added with the feature itself, `b546545`) explicitly specified `display: none` for
the "ONVIF Event" row until at least one `VideoAnalytics` `meta` frame had actually been received —
mirroring the Audio group's own "only show controls for data that's actually present" convention.
Working as designed is still a real problem when the *actual* symptom (a camera/profile that never
sends ONVIF analytics metadata — a distinct, separate condition from a code bug) is indistinguishable
from the control being broken or removed. Verified this wasn't a build/bundling gap first (`grep`
for `'ONVIF Event'`/`onvif-overlay-row` in the built `dist/player/rtsp-over-websocket.global.js`
after a fresh `npm run build:player` — both present) and that no commit between the feature's
original add and this report had touched `hasReceivedOnvifMetadata`/`onRTSPOverWebSocketMeta`
(`git log -S`) — before concluding the *hide* behavior itself, not a bug in it, was the thing to
change. Fixed by revising REQ-PLY-115: the row is now always present, and a new
`onvifOverlayStateElement` (`.onvif-overlay-state-dot`) carries the "no data yet" bit via the exact
dot+`title` pattern `audioToggleStateElement` already used for the Audio group's own "N/A" case.
Left the switch itself always interactive in both states (not disabled pre-data, unlike Audio's
disabled-when-unavailable) — turning it on before metadata arrives is harmless, since
`renderOnvifOverlay()` already no-ops until a frame is cached (see that method's own comment) and
pre-arming it is a reasonable thing to want to do.

**Menu felt too large.** `CONTEXT_MENU_STYLE`/`CONTEXT_MENU_OPTION_STYLE` (`panelStyles.ts`) had
`.menu` at `min-width: 190px` and `.menu-option` at `font-size: 13px`/`line-height: 1.4`/
`padding: 8px 12px`. Reduced to `150px`/`11px`/`1.3`/`5px 9px` respectively (and proportionally
trimmed the Audio group's own separator margins, switch track/thumb, state dots, and volume-level
picker padding/gaps to match the denser rows) — but deliberately left `UI_SWITCH_STYLE`'s
`.ui-switch-track`/`.ui-switch-thumb` dimensions (40x20/14px) untouched: that sizing is a documented
external visual-parity target matching `wisenet-camera-discovery`'s own `mountSwitch({variant:
'slider'})`, not something derived from this menu's own scale (see `10-onvif-metadata-overlay.md`'s
`createSwitch` CSS section) — shrinking it would have silently broken that parity for an unrelated
reason.

**Audio group restructured into a real submenu.** Previously `.audio-group` was a single shaded
`<div>` directly containing two always-in-the-flow rows ("Audio" toggle + "Volume" picker, the
latter only `display`-toggled by mute state). Replaced with a single "Audio" `.menu-option
.submenu-trigger` row (an arrow-suffixed label, no direct action of its own — clicking it matches
none of `contextmenuDiv()`'s existing `label ===` checks, so it's a no-op by construction, not a new
special case) that reveals a `.submenu` flyout on `:hover` containing the same two rows, relabeled
"On/Off" (was "Audio") and "Volume" (unchanged). No JS click-handling changes were needed —
`applyAudioMenuState()` and the `[data-action="toggle-mute"]`/`[data-volume]` closest()-based click
matching operate on the same elements regardless of which parent they're nested under. One accepted
gap: the flyout has no equivalent of the top-level `.menu`'s own `contextmenuDiv()` edge-clamp (it
can in principle render off the right edge of a very narrow host), left unaddressed since the
menu's reduced min-width keeps this from mattering at any width the demo/consumer actually uses.

Also worth noting for anyone touching this menu again: there is no `stopPropagation()` anywhere in
`contextmenuDiv()`'s click handling, so *any* click inside the menu (including inside the new
Audio flyout) bubbles to the `window`-level `boundWindowClickHideMenuHandler` and closes the whole
menu immediately after the local handler runs — pre-existing behavior (true of the old flat Audio
rows too), not something the submenu change introduced or should try to fix as a "bug".

**How to apply**: when a reported "the feature is gone" turns out to trace to a `display: none`
gate working exactly as its own requirement specifies, that's still a real finding — a state
indistinguishable from breakage needs its own visible signal (a status dot, a title, a disabled
style), not just "it's hidden on purpose, working as intended." Before touching a hide-vs-show
requirement, rule out an actual regression first (grep the built bundle, `git log -S` the gating
field) so the fix targets the right layer. And when copying an existing sizing convention onto a
new control, check whether it was called out as a *deliberate external parity target* rather than
a value picked to match its context — those two look identical in the CSS but should not both move
just because the surrounding menu got denser.

## Mute -> Unmute -> Mute triggered a full RTSP reconnect — `dummyAudio` conflated "no real audio available" with "user muted it", and its dummy sample is hardcoded to AAC regardless of the real codec

Reported directly by the user (downstream, from the consuming `wisenet-camera-discovery` app) as a
confusing full RTSP TEARDOWN+reconnect whenever clicking Mute/Unmute/Mute during Live playback, on
an Opus-audio camera. Initial code reading (both here and in the consuming app) found nothing in
`mute()`/`unmute()`'s own call chain (`RTSPOverWebSocket.ts` -> `StreamPlayer.ts`'s
`controlAudioIn()` -> `MediaRouter.ts`'s `controlAudioPlayer()`) that touches `RtspClient`/network at
all — correct, but incomplete: a real device RTSP log the user pasted showed the reconnect really
happening, and it turned out to be one layer removed from that chain entirely.

**Root-cause method**: rather than keep reading source back and forth, added temporary
`console.log`/`console.trace()` diagnostics directly to `mute()`/`unmute()`/`talk()`
(`RTSPOverWebSocket.ts`) and `StreamPlayer.ts`'s `open()`/`close()` (the actual TEARDOWN-sending
function), rebuilt (`npm run build:player:dev` here, then a full `npm run build:no-shared-v2` +
`npm run build:shared-v2` on the consuming app side — see that repo's own `MEMORY.md` for a real
build-caching gotcha found along the way: `build:shared-v2` alone does NOT re-copy this package's
vendored `dist/player/rtsp-over-websocket.esm.js` into the consuming app's `dist/`, so a
library-only change needs the full assemble step re-run too, not just the shared-v2 overwrite), and
had the user reproduce against the real device. The resulting console trace settled it in one shot:
`mute()`/`unmute()` never appeared anywhere in an `open()`/`close()` call stack; every single
`close()` (TEARDOWN) in the log originated from `RTSPOverWebSocket.ts`'s `onRTSPOverWebSocketError()`
error-driven retry (`_retryFlag` -> `stop()` + `play()`), specifically error code `0x030A`.

**Actual root cause, found by tracing `0x030A`'s own throw site**
(`VideoTagPlayer.ts:appendSegmentToSourceBuffer()`, `sourceBuffer.appendBuffer()`): `ControlVolume()`
(the method `MediaRouter.controlAudioPlayer()` calls for the `'video'`-tagMode/no-separate-
`audioPlayer` case) set `this.dummyAudio = true` on mute, *in addition to* `videoElement.muted =
true` — the latter already fully silences output on its own. `dummyAudio` means "no real audio *data*
is currently available" (its other two writers: the field's own initial default before the very
first real sample, and `onWaitingPackets()` on genuine RTP packet loss) — a materially different
condition from "the user doesn't want to hear it," since the camera keeps sending real RTP audio
regardless of local mute state (confirmed earlier, same investigation: `mute()`/`unmute()` never
reach the network at all). `onAudioData()` resets `dummyAudio` back to `false` on the very next real
audio sample, so the mute-forced `true` only ever won a brief race in practice — but `makeDummyAudio()`
(the function that runs while `dummyAudio` is `true`) hardcodes its synthetic silent sample's codec as
**`'AAC'`** unconditionally, with no check against whatever the *actual* negotiated audio codec is.
This camera's real codec was **Opus** (confirmed from the real DESCRIBE/SDP response the user pasted:
`a=rtpmap:110 opus/48000/2`) — muxing a fabricated AAC-coded sample into an audio `SourceBuffer` track
already established (via prior real Opus samples during the Unmute in between) for Opus is a codec
mismatch the browser's MSE parser rejects outright, throwing from `appendBuffer()`.

**Fixed**: removed `this.dummyAudio = true` from `ControlVolume()`'s mute branch — `videoElement.muted`
alone is sufficient and correct for the user-facing mute requirement, and doesn't touch the audio-
availability flag at all. **Not fixed, same latent risk**: `makeDummyAudio()`'s hardcoded `'AAC'` is
still reachable via its other two legitimate triggers (initial default, real packet loss) and would
hit the identical crash on any non-AAC-audio camera if a segment happens to build during one of those
windows too — a real follow-up: have `makeDummyAudio()` synthesize silence in whatever codec
`setAudioInfo()` actually established for this session, not a fixed AAC frame. See
`docs/player/05-video-tag-player.md`'s matching 2026-09-10 entry.

**How to apply**: when two independent triggers write the same boolean flag for what look like
related-but-distinct reasons ("no data available" vs. "user opted out"), that's a latent conflation
bug waiting to surface as a race, even when each individual writer looks correct in isolation — check
whether the flag's *other* readers assume only one of those meanings. And when a downstream consumer
reports a symptom this package's own code review can't explain, a few lines of temporary
`console.trace()` at the suspected boundary (here: `StreamPlayer.open()`/`close()`) plus one real
reproduction is often faster and more conclusive than continuing to read source back and forth —
remove the temporary logging once the real root cause (not just the symptom's own throw site) is
confirmed.

## Context menu's Audio On/Off switch showed stale state after an *external* unmute — `applyAudioMenuState()` was only ever called from the menu's own click/build/show flow, never on `changemute`/`changevolume`

Reported directly by the user, right after the Mute/Unmute reconnect fix above: the consuming app's
own Unmute button correctly unmuted the stream (confirmed — that fix already traced `mute()`/
`unmute()` end to end), but the context menu's own "Audio > On/Off" switch kept showing "Off".

**Root cause**: `applyAudioMenuState()` (`RTSPOverWebSocket.ts`) always reads fresh state —
`this.ismute`, `this.getAudioVolume()` — so it's not a caching bug in the read path. The bug is in
*when* it runs: only from this menu's own build (first right-click), `toggleMenu('show')` (every
right-click after that), and the toggle-mute/`data-volume` click handlers — i.e., only in reaction to
something happening *through the menu itself*. `mute()`/`unmute()`/`setAudioVolume()` all dispatch
`changemute`/`changevolume` DOM events (existing, for external consumers), but nothing inside the
class itself ever listened for its own events — so a caller invoking `.unmute()` directly on the
element (bypassing the menu entirely) updated the real state and fired the event, but nothing told
this menu's DOM to re-render from it. The switch only caught up the next time the menu was rebuilt
(once, ever) or re-shown (next right-click) — in the meantime it just showed whatever it last
rendered, which read as "stuck on Off" for as long as the user didn't happen to reopen the menu.

**Fixed**: `this.addEventListener('changemute', () => this.applyAudioMenuState())` and the same for
`'changevolume'`, added once alongside the rest of the Audio group's DOM build. Self-listening (the
element listening to its own dispatched events, not `window`) needs no `disconnectedCallback()`
teardown — unlike `boundWindowClickHideMenuHandler` a few lines away in the same method, which *does*
need explicit removal precisely because it targets `window`, a page-lifetime `EventTarget` that would
otherwise keep the element (and its whole closure) alive past its own removal from the DOM.

**Volume, double-checked in the same report** ("Volume도 실제 volume attribute와 연동되어 있는지
확인해 주세요" — please also verify Volume is actually linked to the real value): confirmed already
correct, no attribute-level disconnect — `RTSPOverWebSocket` has no `volume` *HTML attribute* at all
(only the `.volume` property / `getAudioVolume()`/`setAudioVolume()` methods), and those go straight
through to `MediaRouter`'s single `audioVolume` field with no separate copy anywhere — the same field
that actually drives `AudioPlayerGxx.ControlVolume()`/`audioInit()`'s initial level. The live-sync gap
above was the only real issue; nothing else needed fixing there.

**How to apply**: a state-refresh function that always reads fresh source-of-truth values is *not*
the same as a function that's wired to run whenever that source of truth changes — the former proves
the read path is correct, the latter is what actually keeps a UI in sync with state changed from
outside its own interaction surface. When a control's own internal actions keep it in sync but an
external API call doesn't, check whether the refresh function is driven by "things this control
itself does" only, vs. the class's own change events it already dispatches for other consumers.

## `SunapiManager`'s new `sipstatechange` event doesn't fire on the very first poll after `supportSIP` becomes true — change-detection, not presence-detection

Added for SIP call support (`detectSipSupport()`/`startSipCallPolling()`, `02-network.md`). The
poll only dispatches `sipstatechange` when `CallState`/`TestCallState` actually *changed* from the
previous poll's values — and both start at their own class-level default, `'Idle'`. So: a device
connects, `init()` detects `supportSIP === true` and starts polling, the first `getSIPCallStatus()`
response comes back `{CallState: 'Idle', TestCallState: 'Idle'}` — identical to the defaults — and
the change-detection guard (`if (nextCallState === this._callState && nextTestCallState ===
this._testCallState) return;`) means **no event fires at all** for this transition. A consumer
that renders its initial "SIP-capable, show the Call icon" UI purely in a `sipstatechange`
listener will never see that first render happen; only later polls, once a real state change
occurs (the user actually starts a call), ever dispatch anything.

The `wisenet-camera-discovery` consumer hit this directly: its `initSunapiManager()` chain has to
read `SunapiManager.supportSIP` **directly**, synchronously, right after `init()`'s promise
resolves (the getter is already correct by then — `detectSipSupport()` runs before `init()`
resolves) — the event listener only carries *subsequent* state changes from that point on, not the
initial capability flip itself.

**How to apply**: a class using "notify only on actual change" semantics for a push event (a
reasonable choice — it avoids event-listener spam every poll interval) creates an inherent gap for
any *first* observation whose value happens to equal the tracked default. Any new event source with
this shape needs either (a) an explicit doc note telling consumers to read the current getter value
directly for their first render, or (b) a deliberate "fire once, unconditionally, right after the
first successful poll" carve-out if the class wants to own that instead. This class took the (a)
route — this is the pointer to it, not a request to add (b) as a follow-up.

## `SunapiManager`'s SIP JSON capability-flag shape is a guess, unverified against real hardware

`detectSipSupport()`'s JSON-response branch (a modern, non-XML `attributes.cgi`) checks
`record.SIP ?? record.SIPSupport` against `true`/`'True'`/`'true'`. No existing code in this repo
documented the JSON shape of *any* nested SUNAPI capability flag before this — every other
capability check in this codebase (`AttributeService.ts`'s ~250 flags, all dead code — see this
file's earlier "un-bundled" entries) only ever parses the **XML** shape
(`group(Name)/category(Support)/attribute(Name)`, confirmed against real device XML). The XML path
here reuses that exact same confirmed-correct group/category/attribute string; the JSON path is a
best-effort mirror with no real-device confirmation either way.

**How to apply**: if a real SIP-capable device's `attributes.cgi` ever comes back as JSON (not XML)
and `supportSIP` doesn't flip to `true` as expected, check the actual field name in that response
first — this candidate list (`SIP`, `SIPSupport`) is a guess, not a confirmed contract, and the fix
is almost certainly just adding/correcting a candidate key in `detectSipSupport()`, not a deeper
bug.

## `SunapiManager`'s sipcall status-poll failures were completely silent

Reported 2026-09-11 from the `wisenet-camera-discovery` extension side as "`/stw-cgi/network.cgi?
msubmenu=sipcall&action=check` 처리가 안되고 있습니다" (the endpoint doesn't seem to be handled).
`startSipCallPolling()`'s `getSIPCallStatus()` `.catch()` routed failures through
`this.debugLog.debug('sipcall status poll failed', error)` — the gated debug logger from
`util/debugLog.ts`, silent by default (a consumer has to explicitly opt into
`debug: { network: true, level: 'debug' }`, and even then a `'debug'`-level call sits below the
default `'warning'` threshold, see `08-util.md`). `wisenet-camera-discovery` never sets `.debug` on
its `SunapiManager` instance at all, so **every** poll failure — an expired/rotated digest nonce, a
401, the device not actually implementing the endpoint despite reporting `Network/Support/SIP` as
true, a plain network error — produced zero output anywhere: no console line, no app-level log
panel entry, nothing. It was indistinguishable from a healthy poll that simply hadn't observed a
`CallState`/`TestCallState` change yet, since a "no change" tick is *also* silent by design (see
this file's earlier "notify only on actual change" entry above).

This is inconsistent with this codebase's own established convention: real request failures use
raw, always-on `console.error(...)`, independent of the `debug` gate — `AttributeService.ts`'s own
`console.error` calls are explicitly called out as untouched by the 2026-09-04 gating work (see
`02-network.md`'s History). The sipcall poll's `.catch()` was the one place in `SunapiManager.ts`
that didn't follow this, presumably because it was written and shipped (2026-09-10) without ever
having been exercised against a real SIP-capable device yet (see the JSON-shape entry above — this
whole feature launched unverified). Fixed by changing the `.catch()` to
`console.error('[SunapiManager] sipcall status poll failed', error)` unconditionally.

**How to apply**: a `.catch()`/`.debug()` call sitting where a *real failure* (not a trace/spam
concern) needs to reach a consumer must use raw `console.error`, not the gated `DebugLogger` — the
gate exists for verbose tracing a consumer opts into, not for errors a consumer needs to see by
default. If a future report about a SUNAPI REST method "just doesn't seem to work" turns up nothing
in the Network tab or console, check whether that method's failure path was ever wired to a real
`console.error` at all before assuming the request itself is the problem.

## `detectSipSupport()` never ran at all for a consumer that bypasses `init()`

The `console.error` fix directly above turned out not to be the actual bug the user hit — applying
it and re-testing against a real device produced *no* console error either, which was the real
tell: `getSIPCallStatus()` was never being called in the first place, not failing silently.

Root cause: `init()` unconditionally builds its own internal `SunapiClient` and issues the first
`attributes.cgi` GET itself, then calls the (at the time) **private** `detectSipSupport(attributes)`
from that GET's own success handler — the *only* call site anywhere in the class. A consumer that
instead calls `attach(externalClient)` and drives its own `attributes.cgi` request — bypassing
`init()` entirely, because it must route every SUNAPI request through something other than this
class's built-in XHR client — has no way to reach `detectSipSupport()` at all. `_supportSIP` stays
permanently `false`, `startSipCallPolling()` never starts, `action=check` never gets sent, and
there is no error anywhere because nothing ever attempted the request.

`wisenet-camera-discovery`'s `nativeSunapiClient.ts` is exactly this consumer: cameras with an
untrusted self-signed TLS certificate route every request through a native-messaging proxy instead
of a browser `XMLHttpRequest`, so its own `initDevice()` replicates `init()`'s device-normalization
and first `attributes.cgi` GET by hand (its own doc comment already called out that duplication —
see that file's `initDevice()`) but had no way to also replicate the private SIP-detection call.
Live-confirmed on a real device on this exact path: `attributes.cgi`'s XML correctly reports
`Network/Support/SIP` as `True` (so `detectSipSupport()`'s own logic was never in question), but
the browser console's SUNAPI request sequence went straight from `attributes.cgi` to
`getclientip`/`deviceinfo`/`videosource`/etc. — no `sipcall` request ever appeared, and (after the
console.error fix above was in place) no error either.

Fixed by making `detectSipSupport()` public — it was already safe to call from outside (idempotent,
pure function of whatever `attributes.cgi` returned) — so `nativeSunapiClient.ts`'s consuming code
(`wisenet-camera-discovery`'s `device.ts`) can call
`sunapiManager.detectSipSupport(attributes)` directly with its own already-resolved response,
right alongside where it already reads `sunapiManager.supportSIP` after `initDevice()`/`init()`
resolves either way.

**How to apply**: any future capability/state that `init()` derives from its own internal
`attributes.cgi` call and stores as private state needs a second thought for consumers on the
`attach()`-instead-of-`init()` path (currently just the native-TLS-proxy one, but the shape
generalizes) — either expose the derivation method so the consumer can re-run it with its own
response, or have `init()` itself stop being the only call site. Symmetric to the note above: when
a report says a method "just doesn't seem to work" and there's *no* error anywhere even with proper
`console.error` wiring in place, check whether the code path that would call it ever runs at all on
whatever client-attachment path the reporter is actually using — don't assume every consumer goes
through `init()`.

## Temperature context-menu group (Radiometry Min/Max overlay) reuses the ONVIF overlay's shape, deliberately as a *second* container

Added 2026-09-14, requested directly by the user: `attributes.cgi`'s per-channel
`BoxTemperatureDetection` gates a new "Temperature" context-menu group (a "Coordinate" flyout
submenu with a Show/Hide toggle) that draws red (Max)/blue (Min) dots from ONVIF Radiometry Event
notifications (`tns1:VideoAnalytics/Radiometry/BoxTemperatureReading`, `ttr:BoxTemperatureReading`).

Two design decisions worth remembering:

1. **This is a structurally different ONVIF shape from the existing `VideoAnalytics` overlay** — an
   ONVIF *Event* (`tt:Event/wsnt:NotificationMessage`, WS-Notification), not a
   `tt:VideoAnalytics/tt:Frame`. It could not be bolted onto `parseOnvifVideoAnalyticsFrameFromValue`
   at all; it needed its own walk (`parseOnvifBoxTemperatureReadingFromValue`, `util/onvifMetadata.ts`)
   matching on `wsnt:Topic`'s text (by suffix, since the real topic string is the fully-namespaced
   `tns1:VideoAnalytics/Radiometry/BoxTemperatureReading`). `onRTSPOverWebSocketMeta()` tries the
   Frame parse first and only attempts the Radiometry parse if that came back `null` — the two
   shapes are mutually exclusive per metadata chunk sent over the wire, so this is a plain either/or
   with no ambiguity, not a heuristic.
2. **The two dots live in a second, independent `<div>` (`OnvifOverlay.temperatureContainer`), not
   more pooled children of the existing `boxPool`/`labelPool` container.** The existing container's
   `hidden` state is driven solely by the "ONVIF Event" toggle (`visible`), and its box/label
   rendering never independently checks `visible` — only the container's own `hidden` attribute
   hides everything inside it. Sharing one container between two features with genuinely
   independent user-facing toggles ("ONVIF Event" vs. the new "Coordinate" switch) would mean
   turning Coordinate on while ONVIF Event is off unhides whatever bounding boxes happen to be
   cached in the pool too. A second container with its own `temperatureVisible` flag sidesteps this
   cleanly without touching the existing, already-correct box/label logic at all — the cost is a
   second `applyHidden()`-style method and remembering to extend `setSuppressed()`/`destroy()` for
   both containers (the native-controls-stacking problem `setSuppressed()` exists for applies
   identically to the new container, since it's `position: absolute` over the video the same way).

**Coordinate space is an explicit, flagged assumption, not a confirmed fact**: `MaxTemperature
CoordinatesX/Y`/`MinTemperatureCoordinatesX/Y` are mapped through the same intrinsic-pixel-space
math as `BoundingBox`/`CenterOfGravity` (REQ-PLY-112's real-device-confirmed finding), purely by
analogy — this specific reading type is unverified against a real device. If a real capture ever
shows the dots landing at a visibly-wrong-but-consistent offset (not simply missing), check whether
the thermal sensor's own resolution differs from the visible-video intrinsic size this assumption
maps against, same as `parseBoundingBox`'s own real disproof once did for the original
`Transformation`-inverse-apply guess.

**How to apply**: capability-gated context-menu features on this element follow a now-established
three-part shape worth reusing verbatim for the next one — (1) a plain property (not
`attributeChangedCallback`, see `android`'s own comment on why that path is a dead end for real
booleans) the consuming page sets after reading its own capability source, (2) an `applyXMenuState()`
method called both from that property's setter and once right after the group is built (covers
either ordering of "capability known" vs. "menu built"), (3) the group's row `display: none` by
default rather than always-present-with-a-status-dot (that latter shape is `applyOnvifOverlayMenuState()`'s
own deliberate choice for a feature that's *always relevant once SIP/ONVIF is on*, not for one that's
only relevant on capable hardware at all).

## Temperature group: a real device can report multiple detection areas, one `ItemID` per metadata message, not batched

Reported directly by the user, 2026-09-15, immediately after the Temperature group first shipped
(2026-09-14): on a device with more than one Radiometry detection area configured, only the most
recently received area's Min/Max dots ever showed on screen — switching between areas over time
instead of showing all of them at once. The user pasted two consecutive real `onmeta` payloads
proving the shape: one message carrying `ItemID="B"`'s reading, the next (about a second later)
carrying `ItemID="A"`'s, each a completely separate `tt:MetadataStream`/`tt:Event` document — never
more than one `ttr:BoxTemperatureReading` per message.

The original design (both the parser and `RTSPOverWebSocket`'s cache) implicitly assumed exactly one
reading existed at a time — `parseOnvifBoxTemperatureReadingFromValue` returned the *first* match and
stopped, and `onvifLastTemperatureReading` was a single nullable field, unconditionally overwritten
by whatever the parser returned. Neither of those was wrong on its own terms (each message really
does contain exactly one reading) — the bug was in the caching layer treating "a new message arrived"
as "here is the complete current state," when for this event type it's actually "here is one more
piece of a larger, address-by-`ItemID` state" that needs *merging*, not *replacing*. This is the
opposite lifecycle from the sibling `tt:VideoAnalytics`/`tt:Frame` overlay, where each `Frame` **is**
deliberately treated as the complete current object list (`docs/ROADMAP.md` M-4's own accepted
"each Frame is a full refresh" design) — the two ONVIF metadata shapes this file now parses have
genuinely different accumulation semantics, and it's a mistake to assume one implies the other.

Fixed by: (1) pluralizing the parser
(`parseOnvifBoxTemperatureReadingFromValue`/`parseOnvifBoxTemperatureReading` →
`parseOnvifBoxTemperatureReadingsFromValue`/`parseOnvifBoxTemperatureReadings`) to return every match
per call instead of just the first — cheap, and correct even in the untested case a device *does*
batch multiple readings into one message; (2) replacing the single cached field with
`onvifTemperatureReadingsByItemId: Map<string, OnvifBoxTemperatureReading>` on `RTSPOverWebSocket`,
merged via a new `mergeTemperatureReadings()` (`Map.set()` per `ItemID`, never evicting an entry —
same "no staleness" gap already accepted for the box overlay); (3) `OnvifOverlay`'s two static dots
became three parallel pools (max dot / min dot / area label), resized to the current reading count
every render, mirroring `boxPool`/`labelPool`'s own established pooling shape.

Also requested in the same report: label each area with its `AreaName` (`ttr:BoxTemperatureReading`'s
`AreaName` attribute, a new field added to `OnvifBoxTemperatureReading`), positioned below the Max
dot. Every real capture seen so far reports `AreaName=""` even with multiple named areas configured
— rendering an empty label would defeat the entire point once more than one area is active
simultaneously, so `OnvifOverlay.renderTemperatureReadingAt()` falls back to `ItemID` whenever
`AreaName` is empty, which is what a real capture actually shows today (`"A"`/`"B"` labels, not the
configured area names). This fallback is this codebase's own addition, not something the user asked
for explicitly — worth revisiting if a future capture ever shows a real, non-empty `AreaName`.

**How to apply**: when a new ONVIF metadata shape is added, don't assume its accumulation semantics
without checking a real capture across *multiple* messages, not just one — a single example payload
looks identical whether the right model is "this replaces everything" or "this is one piece of a
larger keyed state," and guessing wrong here manifests as data silently disappearing (the previous
area's dots vanish) rather than an error, exactly the failure mode this bug report described.

## Temperature group follow-up: one label per reading isn't enough once each dot needs its own identity

Immediate same-day follow-up to the multi-area fix above, reported directly by the user: after the
fix, multiple areas' dots showed correctly, but the Min coordinate never displayed an `AreaName`
label at all — only Max did. Root cause was a design choice made when the label was first added
(2026-09-14): `renderTemperatureReadingAt()` positioned exactly one label per *reading*, anchored
under the Max dot, on the reasoning that both dots in a pair share the same area identity so one
label seemed to cover it — which is true for *identity*, but the user's actual expectation was that
*both* coordinates get their own visible label, and in hindsight a shared label also has nowhere
obvious to show each dot's own temperature value (Max and Min necessarily differ).

Fixed by splitting the single `temperatureAreaLabelPool` into `maxTemperatureLabelPool`/
`minTemperatureLabelPool`, one per dot, each showing that dot's own reading (`AreaName`/`ItemID` +
its own temperature, e.g. `"A 417.7°"` for Max and `"A 413.5°"` for Min) rather than an area-only
label duplicated twice — packs more information into the same one small element per dot instead of
needing a second separate value display.

Same report also asked for a smaller, more efficient visual format ("dot이 너무 크다... 더 작고 더
효율적인 형식을 추천해 주세요") — an open-ended design request, not a specific spec. Answered with:
dot diameter `10px` → `6px`; label font `11px` → `9px` with tighter padding (`1px 4px` → `0 3px`)
and a shorter line-height; the below-dot label offset shrunk from `8px` to `5px` to match the
smaller dot radius. Combining identity+value into one tag (rather than two elements per dot) was
part of the "more efficient" answer, not just the size reduction.

**How to apply**: when a single visual element is asked to represent a *pair* of related values
(here, Max and Min of the same area), consider whether the pair genuinely shares everything that
element shows, or only shares part of it (identity) while differing on the rest (value) — collapsing
to one shared element loses whichever part actually differs. Also, an open-ended "make it more
efficient, you decide" request is an invitation to combine/simplify, not just to shrink existing
elements — here that meant merging a would-be separate temperature readout into the same label
already showing the area name, rather than adding a fifth pooled element type per dot.

## Early Fire Detection context-menu group (added) — REQ-PLY-121/124

Requested directly by the user, `SunapiManager.ts`'s docblock literally namechecked as the starting
point. For a channel whose `attributes.cgi` advertises `Eventsource/Support/EarlyFireDetection`, the
flat "ONVIF Event" toggle (REQ-PLY-115) is replaced by an "Onvif Event" flyout group with two rows:

- **Smoke** — takes over the flat toggle's own box/label overlay (`OnvifOverlay.container`/
  `boxPool`/`labelPool`), but filtered (`setSmokeOnly(true)`, `isSmokeObject()`) to only objects whose
  best `classCandidate.type` is `Smoke`. A channel *without* the capability keeps showing every
  object under the unchanged flat toggle — the two behaviors share the same pool/container/`visible`
  flag rather than needing a parallel one, since a channel is one or the other, never both
  simultaneously (`RTSPOverWebSocket.earlyFireDetection` setter flips `setSmokeOnly()` alongside
  `applyOnvifEventMenuStructure()`).
- **Early Fire Detection** — a Show/Hide toggle for a *fourth* independent `OnvifOverlay` surface
  (`earlyFireDetectionContainer`) drawing one box (the axis-aligned bounding rectangle of each
  configured rule's `Coordinates` polygon — not its exact outline, matching this file's existing
  "plain `<div>`, not SVG" convention) plus a label (`RuleName` + `Avg`/`Min`/`MaxTemperature` once
  available) per rule.

**Architectural choice, not incidental**: unlike SIP call polling (which lives entirely inside
`SunapiManager`/`RTSPOverWebSocket`'s own internal `_sunapiMng`, with no host-page involvement at
all), Early Fire Detection's actual network calls are driven by the **consuming page**
(`wisenet-camera-discovery`'s new `earlyFireDetection.ts` module, via `state.getSunapiManager()` —
the same *outer*, page-owned `SunapiManager` instance `getTemperatureDifferenceRules()` already uses
for the Temperature Difference rule catalog), not by this element's own internal `_sunapiMng`. This
element has no `eventsources.cgi` access of its own by design (same reasoning
`temperatureDifferenceRuleCatalog`'s own field comment gives) — it only dispatches
`earlyfiredetectionshow` on toggle and accepts results back via `earlyFireDetectionRules`/
`earlyFireDetectionReadings` properties, mirroring `temperatureDifferenceRules`'s existing
plain-array-not-Map shape. The polling loop itself (`startEarlyFireDetectionPolling()`/
`stopEarlyFireDetectionPolling()`, 1s interval, requested directly by the user) DOES live inside
`SunapiManager.ts` (dispatching `earlyfiredetectionreading` on itself) — same self-contained-interval
shape as `startSipCallPolling()` — just invoked on the host's own instance rather than this element's
internal one, since that's where the fetch already happens.

**Unverified**: `Coordinates` (x/y up to ~1878×1452 in the sample data given) is assumed to already
be intrinsic video pixel space, by analogy with `tt:BoundingBox`/`CenterOfGravity` (REQ-PLY-112) —
not confirmed against a real Early Fire Detection-capable device. The two `eventsources.cgi` view
endpoints (`earlyfiredetection`/`earlyfiredetectionoptions`) are requested without a `Channel=` query
param, exactly as the user's own URLs specified — the caller's channel is picked out of the response
array client-side (`findChannelEntry()`) rather than assumed to be `[0]`, unlike
`getTemperatureDifferenceRules()`'s `Channel=<N>`-scoped request.

**How to apply**: when a new per-channel capability needs actual REST calls (not just visibility
toggling of already-flowing metadata, unlike Coordinate/Difference), route the calls through the
*consuming page's* `SunapiManager` instance via a dispatched player event + property setters, not
through the player element's own internal `_sunapiMng` — that instance exists for the stream
connection itself, not as a side-channel for business/config features the host page owns.

**Follow-up, same day (REQ-PLY-125)**: the user reported that `stop()` needed to also reset the
"Smoke"/"Early Fire Detection" switches themselves back to Off, not just hide their overlay —
`stop()` already did the "hide overlay" half for Coordinate/Difference/Smoke's shared `visible` flag
(`setVisible(false)`/`setTemperatureVisible(false)`/`setDifferenceVisible(false)`), but none of those
existing calls touch a switch's own `SwitchController.setValue()`, and Early Fire Detection's own
`earlyFireDetectionVisible` flag (a fourth, independent container) wasn't covered by any of them
either — a real gap, not something `setVisible(false)` happened to already handle. Fixed by having
`stop()` explicitly call `smokeSwitch?.setValue(false)`/`earlyFireDetectionSwitch?.setValue(false)`
(visual-only, doesn't fire `onChange` — see `Switch.ts`), plus manually doing what Early Fire
Detection's own `onChange(false)` does: `setEarlyFireDetectionVisible(false)`, clearing
`earlyFireDetectionRuleCatalog`/`earlyFireDetectionReadingsByIndex`, and dispatching
`earlyfiredetectionshow` so the consuming page's poll actually stops. Scoped to exactly the two rows
the user named — the pre-existing Coordinate/Difference/flat-"ONVIF Event" switches keep their
existing "overlay hides, switch stays visually On" behavior, since the user didn't ask to change
those and it may be intentional there.

**Second follow-up (REQ-PLY-126) — the real bug, `stop()` alone wasn't the whole story**: the user
reported the `action=check` poll *still* firing after playback stopped. The `stop()` fix above only
covers what happens when `stop()` is actually called — but the poll runs on the **consuming page's
own** `SunapiManager` instance (see this section's own "Architectural choice" note above), which has
a *separate* lifecycle from this element's RTSP stream: turning the consuming page's SUNAPI-connection
toggle off, or reconnecting to a different device/channel, are both real ways the poll's target
becomes stale or should stop, and neither one calls this element's `stop()` at all. Fixed two ways:
(1) extracted `stop()`'s Early Fire Detection reset block into its own public `stopEarlyFireDetection()`
method, so it's callable independent of stopping actual video playback; (2) `wisenet-camera-discovery`'s
`device.ts` now calls it directly at both of *its own* connection-lifecycle boundaries —
`on_change_use_sunapi_client()`'s Off branch (SUNAPI turned off, no reconnect happens) and
`initSunapiManager()` itself, right at the top (covers every reconnect path in one place, since
`changehostname`/`changeport`/`changehttptype`/`changechannel`/the On branch all funnel through it).

**How to apply**: a periodic poll driven by a UI toggle needs its stop condition tied to *every* way
its own resource (here: a specific SUNAPI connection to a specific device/channel) can become invalid
or torn down — not just the one method that happens to share a name with "stop." When the poll and
the toggle that starts it live in different lifecycle domains (RTSP stream vs. SUNAPI connection
here), enumerate the actual teardown/reconnect points of the domain the poll really belongs to, rather
than assuming the more obvious-sounding lifecycle method covers it.

## Temperature Difference: a live event with no data of its own, joined against a separately-fetched catalog

Added 2026-09-15, requested directly by the user, alongside the Temperature group's existing
Coordinate row. `attributes.cgi`'s `Eventsource/Support/TemperatureDifference` is a genuinely
separate per-channel capability from `BoxTemperatureDetection` (confirmed live: `attributes.cgi`
carries independent `MaxBoxTemperatureDetectionArea`/`MaxTemperatureDifferenceRule` limits) — a
different rule engine entirely, not a variant of Box Temperature Detection's own ROI config. The
initial spec ambiguity: the user's own `eventsources.cgi?msubmenu=boxtemperaturedetection` sample
(pasted first, before the correct endpoint) has `AreaName`/`ThresholdTemperature` per ROI, which
looked tempting to reuse directly — but the live ONVIF event's `RuleName` ("test2") is a free-form
name from a *different* identifier space than ROI `AreaName` ("A"/"B"), confirmed once the user
fetched the actual `msubmenu=temperaturedifference` endpoint and it returned its own independent
`Rule` list (`RuleIndex`/`RuleName`/`ThresholdTemperature`/`Source`) with no relation to ROI names at
all. Lesson: when a spec mentions two similarly-named features/endpoints, don't assume one's
already-known response shape covers the other just because they share vocabulary (`ThresholdTemperature`,
`AreaName`-vs-`RuleName`) — ask for the *actual* endpoint's real response before designing the join.

Design shape, informed directly by the multi-`ItemID` lesson already learned for Coordinate (see
this file's own "Temperature group: a real device can report multiple detection areas" entry above):
this shipped accumulate-by-key (`Map<RuleName, ...>`) and array-returning parsers from the very
first version, not as a follow-up fix. One asymmetry from Coordinate's own map, deliberate: Difference
entries are *removed* (`Map.delete()`) when a rule's `State` turns `false`, not kept forever the way
`onvifTemperatureReadingsByItemId` accepts staleness — an inactive rule genuinely has nothing to
show, unlike a temperature reading (still meaningful until superseded). This meant
`renderOnvifOverlay()`'s own early-return guard needed to check the Map's *existence*, not its size —
gating on `size > 0` would skip the exact render call that empties the Map (the last active rule
turning inactive), leaving a stale badge on screen forever with no later event ever arriving to fix
it, since a `Map` with 0 remaining entries produces no more events to trigger a redraw.

Also structurally new among this file's ONVIF overlay pieces: the live event carries *no*
`ThresholdTemperature` at all, only `RuleName`+`State` — the actual value lives in a wholly separate
REST fetch (`SunapiManager.getTemperatureDifferenceRules()`), joined client-side. Every other ONVIF
metadata shape here (`VideoAnalytics`, `BoxTemperatureReading`) is fully self-contained per message;
this is the first one requiring a second, independently-fetched data source to become meaningful at
all — and the resolution has to tolerate the catalog fetch not having landed yet (a `RuleName` with
no catalog entry is silently skipped, not shown with a garbage/missing threshold).

**How to apply**: before assuming a live event and a REST endpoint share an identifier space (here,
`RuleName` vs. ROI `AreaName`), verify against the actual field values, not just similar-sounding
field *names* — `ThresholdTemperature` appearing in both `boxtemperaturedetection` and
`temperaturedifference` responses did not mean they were the same threshold or the same rule system.

## Context menu could render off-screen — clamp was against the local box only, not the viewport (fixed)

Reported directly by the user with screenshots (`wisenet-camera-discovery`): the right-click context
menu (`contextmenuDiv()`, `RTSPOverWebSocket.ts`) could render partly or fully outside the visible
browser window — in a narrow browser window, and when right-clicking near the right side of one tile
in a multi-camera grid layout.

An edge clamp already existed (see the earlier "Context menu: ONVIF Event toggle 'disappeared'"
entry's siblings, and the boundary-clamp code comment at the call site): after positioning the menu
at `e.offsetX`/`e.offsetY`, it computed `maxLeft`/`maxTop` from `this.clientWidth`/`this.clientHeight`
and pinned the menu inside that. That's the correct containing block for a `.menu` absolutely
positioned relative to `this` (`position: relative`, set once for all this element's overlay panels),
so it does keep the menu inside `this`'s own box. The gap: `this`'s own box is not the same thing as
the visible viewport. A `<rtsp-over-websocket>` instance can be — and in a multi-camera dashboard
routinely is — wider or taller than the browser window itself, or positioned such that its right/
bottom edge falls outside the visible area even though the element's local coordinate space still has
"room" for the menu. A menu perfectly inside `this`'s local box can therefore still render off the
actual screen.

Fixed by adding a second clamp computed from `this.getBoundingClientRect()`: `window.innerWidth -
containerRect.left - el.offsetWidth` (and the `innerHeight`/`.top`/`offsetHeight` equivalent) gives
the maximum local `left`/`top` that keeps the menu's rendered box within the viewport, in the same
coordinate space the existing local clamp already uses (both are relative to `this`'s own origin) —
so the two bounds combine with a plain `Math.min()`, no coordinate-space conversion needed. If `this`
itself is wider than the viewport, the viewport-based bound can be negative; `Math.max(0, ...)` floors
it at 0 (menu pinned to `this`'s own left/top edge — the best available position, since moving the
*container* is out of scope for a context-menu positioning fix).

**How to apply**: when clamping an absolutely-positioned overlay to "stay inside its container," check
whether the container itself can ever be larger than the viewport it's rendered in — if so, a
container-relative clamp alone is not sufficient to keep the overlay on-screen; also clamp against
`getBoundingClientRect()` vs. `window.innerWidth`/`innerHeight`, converted to the same local coordinate
space, and take the tighter of the two bounds.

## Temperature group capability-loss cleanup: `stop()` isn't the only lifecycle boundary that matters

Added 2026-09-15, requested directly by the user right after Temperature Difference itself shipped —
and independently rediscovered, essentially simultaneously, by a concurrent session working on Early
Fire Detection in the same files (see that group's own REQ-PLY-125/126 entries in `docs/SRS.md`/
`docs/player/10-onvif-metadata-overlay.md`). Same root cause both times: this element's `stop()`
already correctly reset every ONVIF-overlay-related toggle/cache (see REQ-PLY-115/119's own `stop()`
handling), but a **channel switch while still connected** doesn't go through `stop()` at all —
`wisenet-camera-discovery`'s `device.ts` re-runs `initSunapiManager()` on every channel change, which
re-detects capability and re-sets `temperatureDetection`/`temperatureDifference` directly, with no
`stop()`/`play()` cycle in between. Reported symptom: switching from a channel that supported Box
Temperature Detection/Temperature Difference to one that didn't left the *previous* channel's
dots/labels or active-rule banner still visible, the underlying data (`onvifTemperatureReadingsByItemId`/
`onvifActiveTemperatureDifferenceStates`) still cached, and — the part that read as "something's
broken in the context menu" rather than "stale overlay" — the Coordinate/Difference switch still
visually showing "On" from the old channel, since nothing had ever told it otherwise.

Fixed at the narrowest correct point: the `temperatureDetection`/`temperatureDifference` property
setters themselves now compare the incoming value against the current one, and on a `true` -> `false`
transition specifically (not merely "value is false" — a device that never supported the capability at
all has nothing to clean up), clear the relevant cached data, force-hide the relevant overlay, and
reset the relevant switch to Off via `setValue()` (doesn't fire `onChange`, no redundant loop). This
is deliberately *not* wired through `stop()` or a new public method — unlike Early Fire Detection
(REQ-PLY-126), which genuinely needed one because its 1s poll runs on the *consuming page's own*
`SunapiManager` instance and nothing else could reach in to stop it, Temperature Detection/Difference
data arrives passively over the metadata track with no poll to stop, and the consuming page already
re-invokes these exact setters on every reconnect — so reacting inside the setter itself covers every
call site for free, with no equivalent "also remember to call X at every connection boundary"
requirement on the consuming side.

One implementation subtlety worth remembering: `onvifActiveTemperatureDifferenceStates` is `.clear()`d
in place, not reassigned to `null`/`undefined`, specifically because `renderOnvifOverlay()`'s own
early-return guard checks that Map's *existence*, not its size (a deliberate choice from when the
feature first shipped, to let an active-rule-turning-inactive's own removal still trigger the render
that clears its badge — see this file's earlier "Temperature group follow-up" entry). Reassigning to
`null` here would have skipped that guard's "still exists, still worth rendering" path entirely,
leaving the just-cleared badge's stale DOM node hidden-but-present instead of actually removed.

**How to apply**: when a feature reacts to `stop()` for cleanup, ask whether the same cleanup is also
needed on a *different* lifecycle signal that doesn't route through `stop()` at all — a capability
flag going from supported to unsupported (this entry), a poll owned by a different object entirely
(REQ-PLY-126), etc. `stop()` handling something correctly is not evidence that the feature's full
lifecycle is covered.

## Temperature group's own `stop()` had the exact gap its sibling entry above warned about (REQ-PLY-129)

Added 2026-09-15, real bug reported directly by the user right after the capability-loss cleanup
entry above shipped: "Temperature Difference 정보가 이제 보이지 않네요" (Temperature Difference info no
longer shows), clarified on follow-up as "행은 있고 토글도 On인데 배너가 안 뜨음" (the row is there and the
toggle reads On, but the banner never appears). This is the mirror-image failure of the previous
entry: that fix covers a capability `true`→`false` *transition* inside the property setters, but a
plain stop-and-reconnect to the *same*, still-fully-capable channel never goes through that code path
at all — the capability value never changes, so the setter's before/after comparison sees nothing to
react to.

The actual root cause was sitting in `stop()` itself, and had already been diagnosed once — for a
different pair of switches — by the concurrent Early Fire Detection session's own REQ-PLY-125 fix:
`stop()` called `onvifOverlay?.setTemperatureVisible(false)`/`setDifferenceVisible(false)`, correctly
hiding the overlay's rendered content, but never called `temperatureCoordinateSwitch?.setValue(false)`/
`temperatureDifferenceSwitch?.setValue(false)` — so the switch's own visual On/Off state survived a
stop untouched. `onvifOverlaySwitch` (the plain "ONVIF Event" toggle, predating both Temperature
features) had the identical gap the whole time, just never reported because that overlay has no
persistent banner to look "wrong" without — a hidden bounding-box overlay with a stuck-On switch looks
identical to a genuinely-empty frame. On reconnect, the switch renders On from stale state, but no new
render has populated fresh data yet, so from the user's perspective the toggle is on and nothing shows
— easy to misread as a data/parsing bug rather than a pure UI-state bug, which is exactly what
happened here.

Fixed by adding the three missing `setValue(false)` calls (`onvifOverlaySwitch`, in addition to the
two Temperature switches) directly into `stop()`, next to its existing `setXVisible(false)` calls.
`setValue()` doesn't fire `onChange` (see `Switch.ts`'s own doc comment), so this is a pure visual
reset with no redundant re-render triggered.

**How to apply**: whenever a `stop()`/teardown path calls `setXVisible(false)` on an overlay, check
whether the *switch controlling that overlay* also needs `setValue(false)` — hiding content and
resetting the control that toggles it are two separate calls, and a switch left showing stale state
is the kind of bug that only becomes visible once the content it controls is something persistent
enough to be missed (a banner) rather than something that just silently isn't there (a bounding box).
REQ-PLY-125 found and fixed this for the "Onvif Event" group's own switches; this entry is the same
gap, independently rediscovered for Temperature's switches shortly after — worth grepping for
`setVisible(false)`/`setXVisible(false)` calls in `stop()` and confirming a matching `setValue(false)`
sits next to each one, rather than assuming REQ-PLY-125's fix generalized automatically.

## Real gap found in the "Smoke" filter — the vendor's non-standard bare `tt:Type` was the *only* place Fire/Smoke actually lived (REQ-PLY-128)

The "Smoke" row (REQ-PLY-121) never showed anything on a real device, even when the camera was
genuinely reporting Smoke — the user provided two real `onmeta` captures as proof, one classified
`Fire`, the other `Smoke`. Root cause: `onvifMetadata.ts`'s `parseClassCandidates()` only ever read
the standard ONVIF `tt:ClassCandidate` list, per this file's own prior comment calling the vendor's
non-standard bare `<tt:Type Likelihood="...">TypeName</tt:Type>` sibling under `tt:Class`
"deliberately not special-cased" — a decision made without a real device payload proving it mattered.
Both captures show *why* it does: the standard `ClassCandidate` alongside it always reports the
generic, uninformative `Other` at the exact same `Likelihood` the vendor field reports for the real
classification (`Other 0.55` + `Fire 0.55`; `Other 0.74` + `Smoke 0.74`) — `isSmokeObject()`'s
`classCandidates.some(type === 'smoke')` check had nothing to ever match against, since "Smoke" never
appeared in `classCandidates` at all.

Fixed by adding `parseVendorClassType()` — with `MetaDataParser`'s `attributesGroupName: '@attributes'`/
`textNodeName: 'value'` config, this bare element (unlike a plain `<tt:Type>Other</tt:Type>` with no
attributes, which `parseTagValue` collapses straight to a string) parses to `{ '@attributes':
{ Likelihood: '0.55' }, value: 'Fire' }` — an object, not a string, purely because it happens to carry
an attribute. Pushed **first**, ahead of the `ClassCandidate` entries, in `parseClassCandidates()`'s
result array: `RTSPOverWebSocket`/`OnvifOverlay`'s best-candidate `reduce()` keeps the first element on
a tied `Likelihood` (strict `>`, not `>=`), so ordering alone — with no change to that reduce logic —
was enough to make it prefer `Fire`/`Smoke` over `Other`.

**Also added, requested in the same message**: a "Fire" row, sibling to "Smoke", independently
toggleable. This retired the earlier `smokeOnly: boolean` design (which could only express "show
Smoke-filtered" or "show everything" — no room for a second, independent filter) in favor of
`smokeVisible`/`fireVisible: boolean`, whose union now drives both `render()`'s object filter and
`applyHidden()`'s container visibility. Real consequence of this rewrite: `stop()`'s existing
`setVisible(false)` call no longer implicitly hides Smoke (it shared `visible` before, under
`smokeOnly`) — `stopEarlyFireDetection()` now explicitly calls `setSmokeVisible(false)`/
`setFireVisible(false)` too, alongside the switch resets.

**How to apply**: a "we deliberately don't parse X, it's non-standard" comment is a decision made
under whatever information existed at the time — it stops being correct the moment a real payload
proves the "non-standard" field is actually where the useful information lives, standard-compliant or
not. When a filter/check never seems to match anything on real hardware despite matching the
obviously-correct field name, verify what the *actual* wire payload contains before assuming the
filter logic itself is wrong.

**Correction, same day — the "vendor-only, non-standard" framing above was itself wrong**: the user
asked directly whether the Fire/Smoke `tt:Type` shape actually conforms to the ONVIF standard, rather
than accepting this entry's own "vendor-only" claim at face value. Fetched and read ONVIF's own
published `metadatastream.xsd` directly (`https://www.onvif.org/ver10/schema/metadatastream.xsd`) to
check, instead of continuing to assume: `tt:Class` is typed `ClassDescriptor`, whose actual schema is

```xsd
<xs:complexType name="ClassDescriptor">
  <xs:sequence>
    <xs:element name="ClassCandidate" type="tt:ClassCandidate" minOccurs="0" maxOccurs="unbounded"/> <!-- Deprecated -->
    <xs:element name="Extension" type="tt:ClassDescriptorExtension" minOccurs="0"/> <!-- Deprecated -->
    <xs:element name="Type" type="tt:StringLikelihood" minOccurs="0" maxOccurs="unbounded"/>
    <xs:any namespace="##any" processContents="lax" minOccurs="0" maxOccurs="unbounded"/>
  </xs:sequence>
</xs:complexType>
```

`ClassCandidate` (`Type`/`Likelihood` as two child elements, `Type` restricted to a fixed
`Animal`/`Face`/`Human`/`Vehical`[sic]/`Other` enum) is the one **explicitly marked deprecated** in
ONVIF's own schema. The bare `Type` element (`StringLikelihood` — free-form string text, `Likelihood`
as an XML *attribute*) this repo's own comments called "vendor-only... not standard ONVIF" is in fact
the *current, non-deprecated* field — the "vendor" framing above and every comment repeating it (this
file's own prior entry included) was simply incorrect, not a simplification of something genuinely
ambiguous. Function renamed `parseVendorClassType()` → `parseStringLikelihoodTypes()` to stop
perpetuating the wrong name.

**Second, more important consequence of getting the schema right**: `StringLikelihood`'s `Type`
element is `maxOccurs="unbounded"`, not singular as the original (wrong) "vendor extension" framing
had implicitly assumed (`parseVendorClassType()` read `classDescriptor['tt:Type']` as one bare object).
`fast-xml-parser` only wraps a *repeated* element in an array — a device reporting a single `Type`
(every real capture seen so far) still parses to one bare object, so this bug was real but silent: a
device reporting more than one simultaneous classification (e.g. both `Fire` and `Smoke` on the same
object) would have had `parseVendorClassType()`'s `typeof vendorType !== 'object'` guard pass (arrays
are `typeof 'object'` in JS) but then read `undefined` from `vendorType['@attributes']`/`vendorType.value`
(array indices, not those property names), silently returning zero candidates for an object that
actually had classifications. Fixed with `toArray()`, same normalization this file already uses
everywhere else repeated-vs-single XML elements matter.

**Also revised the merge strategy**: the original fix pushed the `Type` candidate first and relied on
`Array.reduce`'s first-wins-ties behavior to prefer it over the deprecated `ClassCandidate` entry at an
*equal* `Likelihood` — which happened to work for both real captures (both reported identical values
for the deprecated and current fields) but would have picked the deprecated `ClassCandidate` if its
`Likelihood` were ever strictly higher, since a tie-break only helps on exact ties. Now
`parseClassCandidates()` returns the `Type` list outright when non-empty and only falls back to
`ClassCandidate` when a device reports no `Type` entries at all — a deprecated field should never
outrank the current one on numeric value alone.

**How to apply**: don't let an earlier session's own "confirmed non-standard" comment stand as
authoritative just because it already exists in the codebase — a claim about an external standard is
exactly the kind of thing worth fetching the actual spec for when asked to verify it, rather than
re-deriving from what's already written (which may itself have been the original mistake). Getting the
real schema also surfaced a second, unrelated bug (`maxOccurs="unbounded"` vs. the code's implicit
single-value assumption) that pure behavioral testing against the two available captures (which only
ever had one `Type` element apiece) would never have caught.

## Submenu flyout (Audio/Onvif Event/Temperature) clipped at the container/viewport edge — replaced with inline expansion instead of adding a second clamp

Direct follow-up to this file's own "Context menu could render off-screen" entry above, reported
by the user with screenshots the same day: after that fix clamped the *top-level* `.menu` to the
viewport, the three `.submenu-trigger` groups nested inside it (Audio, "Onvif Event", Temperature —
all sharing one CSS shape, `CONTEXT_MENU_AUDIO_STYLE`) still used their original hover-revealed,
`position: absolute; left: 100%` flyout panel, which had never had any edge-clamping of its own (a
known, explicitly-accepted simplification when the Audio submenu was first built — see this file's
"Context menu: ONVIF Event toggle 'disappeared'" entry). With the top-level menu now correctly
pinned near the container/viewport edge in tight spaces, its flyouts started visibly clipping off
the right side far more often than before — the original fix made the underlying problem *more*
visible, not less, by successfully solving the more common case (the top-level menu itself
overflowing) and leaving the flyout's own pre-existing gap exposed on its own.

**Considered and rejected**: giving the flyout its own JS-measured edge-clamp, mirroring
`clampContextMenuPosition()` — flip to `right: 100%` (open left of the trigger instead of right)
when there's insufficient viewport room, same as a typical native context-menu submenu. Asked the
user directly which they preferred; they chose inline expansion instead.

**What shipped**: the submenu no longer floats. Clicking a group's header row (`.submenu-trigger`)
toggles an `.expanded` class that reveals `.submenu` in normal document flow directly below the
header, growing the top-level `.menu`'s own height in place. Since there's no second floating panel
left to separately keep on-screen, there's nothing new to clamp *against the viewport* — but the
menu's total height now changes after it's already open (unlike before, when only `toggleMenu('show')`
itself needed a boundary check), so the existing clamp had to be turned into a re-runnable method
(`clampContextMenuPosition()`, factored out of the previous fix's inline code) and called again after
every expand/collapse, not just once on open.

**A real layout gotcha hit along the way**: `.submenu-trigger` was `display: flex` directly (label +
arrow as its two flex children) before this change, with `.submenu` appended as a *third* child once
expanded. Flipping a flyout's `display` from `none` to `flex` in a hover-only, absolutely-positioned
panel never had to reckon with the parent's own layout mode, since the panel was taken out of flow
entirely (`position: absolute`) — but a normal-flow inline panel is not, so it would have joined the
label/arrow as a third item in the same flex *row*, sitting beside them instead of below. Fixed by
wrapping the label+arrow in a dedicated `.submenu-trigger-header` div (its own `display: flex` row)
and leaving `.submenu-trigger` itself block-level — the header and the (conditionally block/flex)
`.submenu` then stack vertically as ordinary block children, which is what "expand underneath the
row" actually requires.

**Two more knock-on fixes, both load-bearing rather than polish**:
- The header click handler must call `stopPropagation()`. Every click anywhere inside this context
  menu already bubbles up to `boundWindowClickHideMenuHandler` on `window`, which closes the whole
  menu on any window click (existing "select an option, menu closes" behavior for the flat rows) —
  without stopping propagation, clicking a header to expand its submenu would immediately trigger
  that same close, so the submenu would never stay open long enough to be used.
- `.submenu-trigger` is also `.menu-option`, so it inherits `CONTEXT_MENU_OPTION_HOVER_STYLE`'s
  `:hover` background. That was fine when the row *was* just the header (collapsed), but once
  expanded the same box now also contains the full `.submenu` panel underneath, so an unscoped
  `:hover` highlighted that entire taller area — switch rows included — as if it were all one
  hoverable option. Reset to `transparent` on `.submenu-trigger:hover` itself and reapplied only to
  `.submenu-trigger-header:hover` (with a negative-margin/padding trick to still fill the same visual
  bounds the original single-row hover used to).

**How to apply**: when a `position: absolute` flyout/popover is causing edge-clipping and the fix is
to make it a normal-flow, in-place expansion instead of adding a clamp, check whether the trigger
element itself is `display: flex`/`grid` — if the toggled content is a direct sibling of the
trigger's other children, it will lay out *alongside* them, not below, unless the always-visible
header content is wrapped in its own flex row first so the trigger container itself can stay
block-level.

## Motion Detection (REQ-PLY-130/131) — two real ONVIF Event shapes report the same fact, and a "Window" `SimpleItemDescription` parses identically to a `SimpleItem`

Added 2026-09-15, requested directly by the user with four real `onmeta` captures as proof. Two
decisions worth recording, plus one near-miss caught before it shipped:

**Two topics, one internal event.** A real device sends Motion Detection window state over *either*
`tns1:VideoAnalytics/tnssamsung:MotionDetection` (a Wisenet vendor topic, `tt:Data`'s `Motion`
SimpleItem, `"1"`/`"0"`) or the standard ONVIF Core `tns1:VideoSource/MotionAlarm` (`tt:Data`'s
`State` SimpleItem, `"true"`/`"false"`) — the four captures given as proof included two of each. Asked
the user directly rather than guessing which one to support: the answer was both, treated as
equivalent triggers. `parseOnvifMotionDetectionEventsFromValue` matches on *either* topic suffix and
reads whichever of `State`/`Motion` is actually present on that event (never both — they're mutually
exclusive per the topic that carries them), normalizing into one `{ windowIndex, active }` shape
regardless of which wire format produced it.

**`tt:SimpleItemDescription` reuses `findSimpleItemValue()` as-is.** The `tt:Key` element carries the
window index as `<tt:SimpleItemDescription Name="Window" Value="0"/>` — a different tag name from
`tt:Source`/`tt:Data`'s `tt:SimpleItem`, but `MetaDataParser`'s `attributesGroupName: '@attributes'`
config parses both into the identical `{ '@attributes': { Name, Value } }` shape, so the
`findSimpleItemValue(simpleItem, name)` helper written for Temperature Difference's `RuleName`/`State`
pair works against `tt:SimpleItemDescription` without any modification — just pass
`key?.['tt:SimpleItemDescription']` instead of `source?.['tt:SimpleItem']`. Worth remembering next
time a new ONVIF Event shape shows up with an unfamiliar element name: check whether it's actually the
same `Name`/`Value` attribute pair under a different tag before writing a new parser helper.

**Near-miss: REQ ID collision.** While drafting this change's own code comments, `REQ-PLY-129` was
initially (wrongly) reused as this feature's requirement ID — it had already been assigned, the same
day, to an unrelated fix (`stop()` not resetting the Temperature/ONVIF Event switches). Caught by
grepping `docs/SRS.md` for the highest existing `REQ-PLY-*` number before finalizing any new ID, which
turned up `129` already in use; the actual new IDs are `130`/`131`. **How to apply**: this repo had a
concurrent session (or sessions) actively editing the exact same files during this change (evidenced
by `git status` showing files this change never touched already modified, and multiple `tsc -b`
processes running under different Node versions at once) — REQ-PLY IDs are assigned sequentially by
convention, not reserved/locked, so always re-grep `docs/SRS.md` for `REQ-PLY-[0-9]+` and take the
current max at the moment of writing, not whatever was true when the session started or what a memory/
doc snapshot last recorded.

## REQ-PLY-132 — `earlyFireDetection` capability *gain* left the old "Object Detection" toggle's stale `true` state drawing every object, unfiltered

Found via code review (not a live user report) right after REQ-PLY-130 folded the flat "ONVIF Event"
toggle into the "Onvif Event" group as a renamed "Object Detection" row. REQ-PLY-127/129 had already
fixed the mirror-image bugs — a capability *loss* transition (`temperatureDetection`/
`temperatureDifference` `true`→`false`) and `stop()` itself leaving a switch showing stale "On" — but
neither covered a capability *gain* transition on `earlyFireDetection` specifically, because before
REQ-PLY-130 the flat toggle and the "Onvif Event" group were mutually exclusive *shapes* (one replaced
the other entirely), not two rows inside the same always-present group with independent switch state.

**Repro**: on a plain (non-`earlyFireDetection`) channel, turn the "Object Detection" row's switch On
(`onvifOverlaySwitch` → `OnvifOverlay.visible = true`, every detected object's box/label drawn,
correct for that mode). Switch to a channel whose `attributes.cgi` advertises `EarlyFireDetection`
(e.g. `wisenet-camera-discovery`'s `changechannel()` → `initSunapiManager()`, which calls
`player.stopEarlyFireDetection()` but never `player.stop()` — confirmed by reading both
`RTSPOverWebSocket.ts`'s `channel` attribute case, which only updates internal state and dispatches
`'changechannel'`, and `device.ts`'s `changechannel()`, neither of which resets the ONVIF overlay).
`stopEarlyFireDetection()` resets only `smokeSwitch`/`fireSwitch`/`earlyFireDetectionSwitch` and
`smokeVisible`/`fireVisible`/`earlyFireDetectionVisible` — never `onvifOverlaySwitch`/`visible`, since
those belong to a row it doesn't own. `earlyFireDetection = true` then runs
`applyOnvifEventMenuStructure()`, which only sets the "Object Detection" row's `style.display = 'none'`
— it doesn't touch the switch's value or `OnvifOverlay.visible` at all.

**Result**: `OnvifOverlay.applyHidden()` computes `!(visible || smokeVisible || fireVisible) = !(true)
= false` (container stays shown), and `render()`'s filter
(`smokeVisible || fireVisible ? allObjects.filter(...) : allObjects`) falls through to the unfiltered
branch since both are still Off — every detected object (not just Smoke/Fire) keeps drawing, while the
now-visible "Smoke"/"Fire"/"Early Fire Detection" switches all correctly read Off. A visible
state/UI desync: what the switches say and what's actually drawn disagree.

**Fix**: `earlyFireDetection`'s setter (`RTSPOverWebSocket.ts`) now also calls
`onvifOverlaySwitch?.setValue(false)`/`onvifOverlay?.setVisible(false)` on the `false`→`true`
transition specifically — mirroring `stopEarlyFireDetection()`'s own "switch value doesn't imply
`onChange`" reset shape for the other three switches in this group. `npx tsc -b` (`src/player`, run
under a newer Node — the environment's default `/usr/bin/node` is v12, too old for this repo's
`typescript`/`vitest`; `~/.nvm/versions/node/v22.23.2/bin` worked) is clean.

**How to apply**: whenever a channel/capability-transition setter is added that changes which row of
an always-present menu *group* is visible (REQ-PLY-130's shape), check whether the row being hidden
owns a switch/overlay-flag pair that isn't covered by that same setter's or a sibling `stop*()`
method's reset logic — REQ-PLY-127/129 covered "capability disappears" and "stream stops", but a
group restructuring (rows swapping visibility within a group that itself never hides) is a third,
easy-to-miss transition shape with the exact same "switch says one thing, overlay draws another" risk.

## Temperature Difference badge "not displaying" — the real bug was a wrong assumption about the event's own on/off semantics (REQ-PLY-133)

The user reported the "Difference" badge (REQ-PLY-122/123) never showing anything. Before assuming the
`tns1:RuleEngine/Detection/TemperatureDifference` topic check itself was wrong (the same class of
mistake the Fire/Smoke `tt:Class/tt:Type` schema misunderstanding turned out to be, see the entry
above) — asked the user directly whether the topic string was being checked correctly, rather than
guessing again. It was (`endsWith('RuleEngine/Detection/TemperatureDifference')`, confirmed correct).
The actual bug was different and, in hindsight, more fundamental: **`State` is always `"true"` on a
real device — it's a one-shot notification ("this rule just fired"), not a persistent on/off condition
the way `mergeTemperatureDifferenceEvents()`'s original design assumed** ("`state === false` removes
it"). Since a real device never sends `false`, an entry, once added, was never removed by anything —
meaning the feature likely *was* technically drawing a badge, just one indistinguishable between "just
triggered" and "triggered once, arbitrarily long ago," which reads as "nothing is happening" from a
glance at the screen just as easily as "genuinely broken."

Fixed with an explicit few-seconds auto-expiry per `RuleName` (`onvifTemperatureDifferenceExpiryTimers:
Map<string, TimeoutHandle>`, `setTimeout` scheduled/cleared on every event for that rule, restarting
the countdown on re-trigger rather than a fixed timer from first occurrence) plus a blink animation
(`ONVIF_TEMPERATURE_DIFFERENCE_STYLE`, same `step-start` 1s shape as Motion Detection's own border
blink) so a currently-relevant badge reads as "active right now," not a static, ambiguous banner.
`State: false` handling itself was kept (still an immediate removal + timer cancel) rather than
deleted — dead code against every device behavior confirmed so far, but a real future firmware
sending it correctly would still work, and there's no cost to keeping a branch that simply never runs.

Pending timers are canceled in `stop()`/`disconnectedCallback()` (new
`clearTemperatureDifferenceExpiryTimers()`) — a `setTimeout` scheduled by a session that has since
stopped/disconnected would otherwise still fire later, calling `renderOnvifOverlay()` (or mutating
`onvifActiveTemperatureDifferenceStates`) against a session the caller believes is fully torn down.

**How to apply**: (1) when a user reports a feature "isn't displaying" and the wiring all looks
correct on inspection, consider whether it's actually displaying something indistinguishable from
"nothing" — a badge with no expiry looks identical whether it's currently true or was true once, an
hour ago; a UI that never actually resolves to a visibly different state for "this matters right now"
vs. "this happened at some point" will read as broken even when every line of code ran exactly as
written. (2) Before re-deriving a schema/protocol assumption from scratch a second time (the "is the
topic check even right" question), ask the person who can directly observe the real behavior whether
the specific thing you already wrote is correct — a yes/no confirmation from someone with the actual
device is strictly cheaper than an independent re-verification, and narrows the search space
immediately to what's actually still unconfirmed.

## Box Temperature Detection ROI overlay (REQ-PLY-134/135) — new SUNAPI endpoint's real JSON shape, `PolygonCoordinates` vs `Coordinates`, and an `Enable` gate layered on top of existing capability flags

Added 2026-09-15, requested directly by the user across a multi-part spec (SunapiManager `Enable`
check, a new "Temperature" Show/Hide row drawing configured ROIs, folding the whole Temperature group
into "Onvif Event", and coloring each ROI red/green from a live `TemperatureAlarm` ONVIF event). Went
through `EnterPlanMode` first given the size (two repos, a brand-new SUNAPI endpoint with no prior
schema anywhere in this codebase, a new ONVIF Event parser, a sixth `OnvifOverlay` surface, and a menu
restructure) — worth recording what actually needed asking vs. what could be inferred from existing
sibling patterns.

**The one genuinely blocking unknown**: `/stw-cgi/eventsources.cgi?msubmenu=boxtemperaturedetection&action=view&Channel=<N>`'s
real response shape had zero precedent anywhere in this codebase (unlike Temperature Difference/Early
Fire Detection, which at least had `attributes.cgi`'s own `eventsources/boxtemperaturedetection/ROI.#...`
capability-path naming as a partial hint that the device-side key is `ROI`, not the full runtime
`action=view` shape). Asked the user directly rather than guessing — they provided a real capture:

```json
{ "BoxTemperatureDetection": [ { "Channel": 1, "Enable": true, "ROIs": [
  { "ROI": 1, "AreaName": "A", "Coordinates": [{"x":98,"y":97},{"x":262,"y":203}],
    "PolygonCoordinates": [{"x":98,"y":97},{"x":98,"y":203},{"x":262,"y":203},{"x":262,"y":97}], ... }
] } ] }
```

Two things this capture settled that guessing would likely have gotten wrong: (1) the array key is
plural `ROIs` (not `ROI`, which is instead the per-entry *index* field inside each ROI) — a name
collision easy to mis-map without a real sample; (2) each ROI actually carries *two* redundant
coordinate representations, a 2-point short form (`Coordinates`, opposite corners) and a 4-point full
rectangle (`PolygonCoordinates`) — `PolygonCoordinates` was chosen as the one actually read, purely
because its shape (`{x,y}[]`) is identical to `EarlyFireDetectionRule.coordinates`, letting
`OnvifOverlay`'s existing bounding-box-of-polygon rendering (`renderEarlyFireDetectionRuleAt`'s
min/max-of-mapped-points) be reused verbatim for the new ROI boxes with zero new geometry code.

**Two decisions resolved by direct question, not inference**: (1) the live `Enable` flag (this
endpoint's own runtime on/off, distinct from `attributes.cgi`'s *capability* flags) was asked whether
it should gate only the new "Temperature" row or all three Temperature-related rows together — user
chose "all three, jointly with each row's existing capability flag" (an AND, not a replacement), which
is why `temperatureDetection`/`temperatureDifference`'s own pre-existing `attributes.cgi` gates are
untouched and `temperatureRoiEnable` is layered on top via `applyTemperatureMenuState()`. (2) the menu
restructure (fold "Temperature" into "Onvif Event") was asked flat-siblings vs. a nested "Temperature"
sub-flyout inside "Onvif Event" — user chose flat siblings, which let this reuse the exact same
`.onvif-overlay-row`/`.onvif-overlay-label` CSS every other row in that submenu already uses, no new
CSS at all.

**Channel-numbering convention, not asked, followed the established sibling pattern instead**:
`getBoxTemperatureDetectionConfig(channel)` takes a 0-based `channel`, matching
`getTemperatureDifferenceRules`/`getEarlyFireDetectionConfig` exactly — the one real sample given
doesn't itself prove 0- vs. 1-based (it was captured with `Channel=1` in the URL and echoed `"Channel":
1"` back, which is consistent with *either* convention depending on which physical channel was actually
under test), but `device.ts`'s own comment on the sibling calls this "confirmed live" 0-based for the
whole `eventsources.cgi` family already, so this wasn't worth a separate question.

**Color semantics, a genuine three-state design, not a boolean**: an ROI whose `AreaName` has never
appeared in a live `TemperatureAlarm` event yet renders neutral gray (`onvifEventColors.ts`'s own
`DEFAULT_ONVIF_EVENT_COLOR`, `#94A3B8`) — deliberately distinct from green (`#22C55E`, "confirmed not
alarming"), since the ROI catalog and the first live alarm event for a given area arrive
independently (same "config vs. live reading can each show up first" gap `EarlyFireDetectionOverlayRule`'s
own optional temperature fields already accept). `mergeTemperatureAlarmEvents()` always replaces,
never deletes, on either `AlarmActive` value — unlike Temperature Difference's remove-on-inactive (now
auto-expiry, see that entry above) shape, every known area must keep showing its last known color, not
disappear the moment it stops alarming.

**Confirmed bidirectional, same day, follow-up**: the open question above (whether `TemperatureAlarm`
is genuinely bidirectional on real hardware, or one-shot-`true`-only like REQ-PLY-133's Temperature
Difference `State`) was resolved almost immediately — the user provided a second real capture,
`<tt:SimpleItem Name="AlarmActive" Value="false"/>`, confirming the same device really does send both
states for the same area. `onvifMetadata.test.ts` gained a dedicated `TEMPERATURE_ALARM_INACTIVE_XML`
real-capture constant (not a synthetic `"true"`→`"false"` string substitution, which the first version
of this test used as a placeholder) and `docs/SRS.md`'s REQ-PLY-134 text was corrected from "not
assumed one-shot, revisit if disproven" to "confirmed bidirectional." No code changes were needed —
`mergeTemperatureAlarmEvents()`'s always-replace design already handled this correctly; only the test
coverage and the documented confidence level needed updating. **How to apply**: when a codebase has a
recent, salient precedent for a class of bug (here: REQ-PLY-133's one-shot-event surprise, written up
in detail just hours earlier in this same file), it's tempting to preemptively design around it even
without evidence — the better call, taken here, was to implement the spec as given, document the
specific open risk clearly, and wait for either a real capture or a bug report to confirm which way it
actually goes, rather than guessing defensively and adding complexity (blink/auto-expiry) that might
not be needed at all.

**Verified**: `npx tsc -b` (`src/player`, run under `~/.nvm/versions/node/v22.23.2/bin` — this
environment's default `/usr/bin/node` is v12, too old for this repo's toolchain) clean; `npx vitest
run` (37 tests across `onvifMetadata.test.ts`/`OnvifOverlay.test.ts`/`onvifEventColors.test.ts`) clean,
including new tests using the user's exact real `TemperatureAlarm` capture and the new red/green/
neutral-gray ROI coloring. `wisenet-camera-discovery`'s own `device.ts` change verified via `npm run
build:shared-v2` (not `build:no-shared-v2` — that command explicitly does NOT typecheck
`src/shared-v2/`, see that repo's own `CLAUDE.md`; caught this mid-task after the wrong command
returned a misleadingly-clean exit code without ever compiling the changed file).

**How to apply**: (1) a brand-new SUNAPI endpoint with zero prior schema anywhere in the codebase is
worth asking for a real capture before writing the parser, even under time pressure to just ship
something — a wrong field-name guess here (`ROI` vs `ROIs`, `Coordinates` vs `PolygonCoordinates`)
would have shipped a silently-broken overlay, the same failure class this file has hit repeatedly for
Temperature/EFD coordinate assumptions. (2) when a feature's gating logic could plausibly compose
multiple ways (AND vs. OR vs. replace) across previously-independent flags, that's worth a direct
question rather than picking the "obviously correct" one — "all three jointly" wasn't the only
reasonable reading of "disable the Temperature group." (3) always confirm which build command actually
typechecks the specific subtree just changed in a multi-target repo (`build:no-shared-v2` verifies
`src/shared/`, `build:shared-v2` verifies `src/shared-v2/` — the names are easy to misread as opposites
of what they actually gate) — a clean exit code from the wrong command proves nothing.

## Motion Detection revision (REQ-PLY-136) — a capability gate and an ROI catalog arrived in a follow-up message, after REQ-PLY-131 had already shipped uncapability-gated with a whole-video border blink

Added 2026-09-15, requested directly by the user in a separate follow-up message (not the same
conversation turn as REQ-PLY-131's own original request) — worth recording because it reverses two of
REQ-PLY-131's own explicit design decisions, both of which had been confirmed with the user via
`AskUserQuestion` at the time:

1. **Capability gating, reversed.** REQ-PLY-131's own `AskUserQuestion` round explicitly asked "apply
   to every channel always, or gate on a capability flag?" and the user picked "every channel, always."
   The follow-up message reversed this: `attributes.cgi`'s `<attribute name="VA.MotionDetection"
   type="bool" value="True".../>` MUST now gate the row, mirroring `temperatureDetection`/
   `earlyFireDetection`. **Takeaway**: an explicit design answer confirmed earlier in a session is not
   permanent — a later, separate message can legitimately revise it; don't treat an
   `AskUserQuestion`-confirmed decision as unchangeable just because it was asked with care the first
   time. Re-verifying against `docs/SRS.md`'s existing text before assuming "no capability gate" was
   still current avoided implementing against stale intent.
2. **Whole-video border blink → per-ROI blink.** REQ-PLY-131 shipped a single border around the entire
   video, blinking whenever any configured window was active — the only sensible design at the time,
   since no ROI *shape* data existed yet (only a `Window` index, with no known correspondence to an
   actual on-screen region). Once the user separately supplied a real `eventsources.cgi?
   msubmenu=videoanalysis2` capture (ROI polygons, indexed 1-based `ROI` fields), blinking the specific
   *matching* box became possible and was requested as an explicit replacement, with the old border
   blink to be deleted outright — not layered alongside. `panelStyles.ONVIF_MOTION_DETECTION_STYLE`'s
   `@keyframes` was kept (same `step-start`/1s shape), just re-targeted from a single `<div>`'s class to
   a per-pooled-box `.active` class.
3. **The `Window`↔`ROI` index correspondence was NOT guessable from the data alone.** ONVIF's `Window`
   is confirmed 0-based (established when REQ-PLY-131 itself was built); `eventsources.cgi`'s own `ROI`
   field is 1-based (`"ROI": 1`, `"ROI": 2`, ...). Both `roiIndex === windowIndex` (no offset) and
   `roiIndex === windowIndex + 1` were plausible on the data given — asked directly via
   `AskUserQuestion` rather than assuming the same `+1` convention already used for the *display label*
   ("Motion Detection 1" for window 0) also applied to this completely independent index space; the
   user confirmed `+1` is correct, but the two happening to share the same offset was not something to
   infer from precedent alone — confirmed by the same explicit-question discipline REQ-PLY-131 already
   modeled for building/capability-gating scope, applied here to a data-matching question instead.

**How to apply**: when a follow-up request revises an earlier `AskUserQuestion`-confirmed decision in
this same feature area, re-read the current `docs/SRS.md`/`docs/player/10-onvif-metadata-overlay.md`
text for that requirement first (not just recall from earlier in the conversation) — a concurrent
session may have already touched the same file, and the "REQ-PLY-129 already taken" near-miss earlier
in this same feature's history (see the "Motion Detection (REQ-PLY-130/131)" entry above) shows why
trusting a stale mental model of "the next free ID"/"what the code currently does" is risky once
multiple sessions are active on the same repo.

## Motion Detection ROI boxes drew the wrong shape/position for a real, non-axis-aligned ROI (REQ-PLY-137) — `border` cannot trace a `clip-path`'d element's own diagonal edges

Added 2026-09-16, real bug reported directly by the user against a real device capture, with a
screenshot showing the drawn box didn't line up with the actual zone. Every other polygon-shaped box
this codebase draws (`earlyFireDetectionBoxPool`, `temperatureRoiBoxPool`, and REQ-PLY-136's own
`motionDetectionRoiBoxPool` as originally shipped) uses the same simplification: compute the polygon's
own axis-aligned bounding rectangle (min/max of the mapped `x`/`y` coordinates) and draw *that*
rectangle, not the polygon's exact outline — documented in each case as an accepted approximation
because every real sample seen *at the time* happened to already be axis-aligned. This report is the
first real capture to disprove that assumption: a Motion Detection ROI (`eventsources.cgi?
msubmenu=videoanalysis2`) can be a genuinely rotated quadrilateral (`{x:350,y:126}, {x:553,y:153},
{x:537,y:446}, {x:90,y:478}` — confirmed via the user's own screenshot that the drawn box, `x:[90,553]
y:[126,478]`, covered a visibly larger/differently-shaped area than the actual configured zone), and the
device supports up to `MaxROI` = 8 points per region (`attributes.cgi`'s own `<attribute
name="MaxROI" type="int" value="8".../>`) — nowhere near guaranteed to stay a simple rectangle as
configurations get more complex.

**Fix, and why a border doesn't work here**: the natural first instinct — keep the bordered-rectangle
box, just also add `clip-path: polygon(...)` to it — doesn't produce a correct-looking outline. CSS
`clip-path` clips *everything already painted* on the element (background **and** border alike) to the
given path; it does not make the border's own paint *follow* that path. A `border` is painted along the
element's literal rectangular edge, so clipping a rectangular border down to a smaller inscribed
polygon just erases most of it, leaving disconnected fragments only where the rectangle's edge happens
to touch the clip path (typically the extreme-point corners) — not a continuous outline of the
polygon's actual diagonal edges. The only way to get a border-like effect that traces an arbitrary
polygon with plain `<div>`s (no SVG, this codebase's own established rendering-surface convention) is
either two nested inward-offset clip-paths (real per-edge polygon-offset math, non-trivial for
non-convex shapes) or an SVG `<polygon>` with a real `stroke`. Given the immediate need was "draw the
zone in the right place/shape," not "draw a crisp outline," the fix instead makes the box a **filled**
shape: `background-color` (translucent, so anything underneath — like an active `<video>` frame — stays
visible), `clip-path` traces the exact polygon (points normalized to percentages of the box's own
bounding rect, since `clip-path`'s `polygon()` coordinates are relative to the element's own border box,
not the page), and the existing blink animation was changed to vary `background-color` instead of
`border-color` for the identical reason a static border wouldn't have worked.

**How to apply**: before drawing *any* new polygon-shaped ONVIF/SUNAPI region as a plain bordered
`<div>` box (the pattern `earlyFireDetectionBoxPool`/`temperatureRoiBoxPool` still use, unmodified,
since no real capture has yet disproven their own axis-aligned assumption) — check whether the real
device data can actually be non-rectangular before assuming a bounding-box approximation is good enough
to ship; a capability flag like `MaxROI`/`MaxBoxTemperatureDetectionArea` naming an upper bound on
polygon complexity is a strong hint the shape isn't guaranteed to stay simple. If a border is genuinely
required (not just a filled region), reach for an SVG `stroke` rather than trying to make CSS `border` +
`clip-path` cooperate — they don't.

## `attributes.cgi`'s `ROIType` (REQ-PLY-138) — a same-day follow-up to REQ-PLY-137, and the AttributeService.ts cross-reference trick paid off again

Added 2026-09-16, requested directly by the user immediately after REQ-PLY-137 shipped, with the exact
`attributes.cgi` attribute given (`<attribute name="ROIType" type="enum" value="Polygon"
accesslevel="admin"/>`). The user's own framing was important: `MaxROI = 8` (REQ-PLY-137's own
motivation) is the max *point count*, but that only applies when `ROIType` is `"Polygon"` — a device
reporting `"Rectangle"` instead sends exactly **two** `Coordinates` points, `[topLeft, bottomRight]`, not
an arbitrary polygon at all.

**A real correctness trap this narrowly avoided**: REQ-PLY-137's own `clip-path`-of-all-points logic,
if applied unconditionally to a Rectangle-mode ROI's 2-point `Coordinates`, would build
`clip-path: polygon(x1% y1%, x2% y2%)` — CSS `polygon()` requires >= 3 points to be a valid basic shape.
Browsers differ in what they do with an invalid value assigned via `.style.clipPath = ...`: the
assignment is typically silently ignored (the property keeps whatever value it already had — `none` for
a freshly-created pooled box, which happens to look *correct* by accident for a rectangle, since
`clip-path: none` just means "don't clip," so the box's own bounding rect paints in full). Relying on
that accidental correctness would have been fragile — not a guaranteed cross-browser behavior, and
exactly the kind of thing that "worked when I tested it" without actually being right. Fixed properly:
`renderMotionDetectionRoiAt()` now explicitly clears `clip-path` (sets it to `''`) whenever
`roiType !== 'Polygon'` OR fewer than 3 points are given, rather than ever attempting an invalid
`polygon()` value and hoping the browser's fallback behavior matches what's wanted.

**Cross-referencing `AttributeService.ts` for the exact XPath paid off a second time.** Same trick as
REQ-PLY-136's own `VA.MotionDetection` lookup: rather than guess where `ROIType`/`MaxROI` live in
`attributes.cgi`'s XML tree, `grep`-ing this player library's own `AttributeService.ts` (a separate,
more complete attributes.cgi parser in this repo, not otherwise wired into the player element's own
capability detection — see that file's own header note) turned up
`mAttributes.ROIType = xmlParser.parseAttributeSection(response.data, 'Eventsource/Support/ROIType')`
and `mAttributes.MaxROI = xmlParser.parseAttributeSection(response.data, 'Eventsource/Limit/MaxROI')`
verbatim — both **device-wide** (`parseAttributeSection`, no `Channel[]` indexing), unlike every other
`Eventsource/Support/<Flag>` capability this feature area reads (`VA.MotionDetection`/
`BoxTemperatureDetection`/`TemperatureDifference`/`EarlyFireDetection`, all per-channel via
`parseAttributeSectionByChannel`). **How to apply**: whenever a new `attributes.cgi` flag is requested
by name only (no full XML capture given), check `AttributeService.ts` first before guessing a group/
category path or assuming a flag is per-channel just because its siblings in the same feature area are —
this file has already ported the *entire* legacy attribute tree once, and it's the single fastest way to
confirm both the real XPath and whether a given flag is scoped per-channel or device-wide.

## REQ-PLY-139: two real bugs in the same feature, caught within hours of shipping — an active-only assumption on `tt:Key`, and CSS `clip-path`'s "clips what's painted, doesn't create new paint" limit finally being exploited correctly

Added 2026-09-16, both reported directly by the user against real device data almost immediately after
REQ-PLY-136/137/138 shipped. Two independent lessons worth keeping:

**1. An "always present" assumption held for every capture seen, until the *inactive* case arrived.**
Every Motion Detection capture used to design/test REQ-PLY-131 and REQ-PLY-136 had `tt:Key/
tt:SimpleItemDescription Name="Window"` present — the parser's own `!Number.isFinite(windowIndex) →
continue` guard was written against that assumption and never had a reason to be questioned. The real
device's own *inactive*-condition event (`Motion="0"`/`State="false"`) turns out to omit `tt:Key`
entirely, on both topic shapes — the guard silently dropped every one of these events, so a window that
turned off client-side (label, ROI blink) never actually got cleared; it just stayed on until something
else happened to touch the same `Map` key. This shipped invisibly because REQ-PLY-136/137/138's own
manual verification apparently only exercised the *active* path (a window turning on) — the "stuck
forever" symptom only shows up once you specifically watch a window turn back off, which is easy to
skip in a quick check. **How to apply**: for any event-driven on/off state, explicitly test the *off*
transition with real data before calling a feature done, not just the *on* transition — an "always
present" field assumption is exactly the kind of thing that holds for N captures and breaks on the
N+1th precisely because nobody happened to capture the other branch first.

**2. `clip-path` genuinely cannot create a "hollow" shape by itself with a single simple-polygon
value — `evenodd`'s multi-subpath form is the actual tool for that, not a background/border trick.**
REQ-PLY-137/138 filled the *entire* `clip-path`'d region because "just clip a polygon and give it a
`background-color`" is the obvious, simplest thing that draws the *correct shape* — it wasn't wrong
about the shape, only about "filled" vs. "hollow" not being a choice `polygon()` alone offers (a single
polygon has no interior/exterior distinction to work with; every clipped-in pixel paints, full stop).
The fix that actually works generalizes the *same* CSS Shapes primitive already reached for: `clip-path:
path(evenodd, "M <outer path> Z M <inner path> Z")` — two closed subpaths in one value, `evenodd` fill
rule making a point painted only when it's inside an *odd* number of the subpaths (inside outer alone:
1, painted; inside both outer and inner: 2, not painted — the hole). This needed no new API, no SVG
element, no second overlapping DOM element with careful z-index/blend-mode tricks — just the second,
less-commonly-reached-for argument form of a CSS function already in use. **How to apply**: when a
`clip-path`-based shape needs a "ring"/"hole" rather than a solid fill, reach for `path(evenodd, "...")`
with two subpaths before reaching for a border (doesn't work, see REQ-PLY-137's own entry above), a
second stacked element (doesn't work either — a transparent element on top does not hide what's
*underneath* it, it only fails to add its own paint), or SVG.

## REQ-PLY-140 — object label rendered off-screen when its anchor sits at the very top of the frame

Reported directly by the user with a real device capture: a near-full-frame Fire detection
(`BoundingBox left="0.0" top="0.0" right="2047.0" bottom="1535.0"` on a 2048x1536 frame, classified via
the standard `tt:Type`/`StringLikelihood` field, REQ-PLY-128) drew its bounding box correctly but the
label (Object Id + Type + Likelihood, `#0 Fire 55%`) never appeared at all — not clipped-looking, just
absent.

**Root cause**: `renderObject()`'s label has always used `transform: translateY(-100%)`
(`onvif-overlay-label`, set once in `resizePool()` alongside its other static per-node styling) to sit
*above* its anchor point (the bounding box's own top edge, `labelY = y`, or the mapped
`CenterOfGravity` when no bounding box exists). `translateY(-100%)` shifts the element up by its own
full rendered height — so a label anchored at `labelY = 0` (this capture's exact case: `top="0.0"`
maps to `y=0` when the container isn't letterboxed vertically) renders entirely above `y=0`, i.e.
completely outside `onvif-overlay`'s own `inset:0` box. Not literally deleted or hidden — just
positioned somewhere the container's own bounds (and, in practice, the actual video element sitting
above it in the page) never expose to the viewer.

**Fix**: moved `transform` off `resizePool()`'s static `cssText` (every other property there — position,
color, font, padding, pointer-events — still doesn't need to vary per render, so those stayed) and into
`renderObject()`, recomputed on every call: `labelY < LABEL_MIN_TOP_MARGIN_PX` (`24`, a fixed estimate
of the label's own rendered height, not measured via the DOM — this class already avoids synchronous
layout reads elsewhere for performance reasons, see the `ResizeObserver` entry in this file for
`renderOnvifOverlay()`) flips to `translateY(0)` (label sits flush against/just below the anchor
instead of above it); otherwise the original `translateY(-100%)` is kept. Applies uniformly to both the
`boundingBox` and `centerOfGravity` anchor paths, since either can land at the very top of the frame.

**Why a fixed margin, not a measured one**: `getBoundingClientRect()`/`offsetHeight` on the label right
before deciding its own `transform` would work, but forces a synchronous layout read on every single
metadata frame — exactly the "layout thrashing" this class's `onvifContainerSize`
`ResizeObserver` already exists to avoid for container-size reads. `24px` comfortably covers this
label's actual rendered height (`font-size:12px`, `padding:2px 4px`, default line-height) across every
real `labelText` seen so far (`"#<id> <Type> <NN>%"`, one line, never wraps given `white-space:nowrap`)
without ever needing to measure it.

**Not fixed (scoped out, not overlooked)**: the analogous *horizontal* case — a long label whose anchor
sits near the container's right edge could still render its own auto-sized width past the visible
right boundary. Not reported, and the user's own capture (`labelX = 0`, left edge) doesn't exercise it.
The other four label-bearing pools in this file (`maxTemperatureLabelPool`/`minTemperatureLabelPool`,
`earlyFireDetectionLabelPool`, `temperatureRoiLabelPool`) share the exact same "static `translateY`
in the resize/create method, never revisited per render" shape and are subject to the identical
top-edge-overflow risk — left as-is since none were reported and REQ-PLY-140 was scoped to the one
concrete report.

**Verified**: `npx tsc -b` clean; `npx vitest run` (48 tests, up from 37) clean — new
`onvifMetadata.test.ts` regression test locks in this exact second real capture (reconfirming REQ-PLY-112's
Transformation finding generalizes to a different `BoundingBox` on the same 2048x1536 camera:
`CenterOfGravity` again exactly the midpoint, same pixel-to-normalized `Translate`/`Scale` values); new
`OnvifOverlay.test.ts` tests assert the flip at `top=0` (`translateY(0)`) and the unchanged
above-placement (`translateY(-100%)`) for a box with real clearance above it.

**How to apply**: (1) a "sits above its anchor" UI convention (tooltip, label, popover) that's fine for
every synthetic test fixture can still break the instant a real anchor lands at an edge of its own
container — this is the same class of bug as a dropdown that opens off the bottom of the viewport, just
inside a fixed-size video overlay instead of the browser window; worth a deliberate edge-of-container
check whenever a positioned element is anchored to data-driven coordinates rather than a fixed UI
position. (2) when only one specific instance of a repeated pattern (here: one of five near-identical
label pools) is reported broken, fixing just that one and explicitly noting the others share the same
latent risk (rather than either ignoring the risk entirely or preemptively fixing all five untested) is
the right amount of scope — matches this file's own established practice from REQ-PLY-125's
"Onvif Event" switch-reset fix not immediately generalizing to every sibling switch either.

## REQ-PLY-141 — "Fire Detection" bottom-label row: a genuine ONVIF-topic-name collision with the pre-existing "Early Fire Detection" feature, resolved by direct question

Requested directly by the user with two real device captures as proof (`RuleName="F"`/`"G"`, both
`State="false"`, same `UtcTime` batch): a live `tns1:RuleEngine/Detection/EarlyFireDetection` ONVIF
Event that reports per-rule active/inactive state, to be shown as `"Fire Detection <RuleName>"` labels
at the bottom of the video, "Motion Detection처럼" (like Motion Detection) — added on `State="true"`,
removed on `State="false"`.

**The one real ambiguity, resolved by `AskUserQuestion` before writing any code**: this ONVIF topic's
own name (`EarlyFireDetection`) is identical to this codebase's *pre-existing*, unrelated "Early Fire
Detection" feature (REQ-PLY-121/124) — a `SunapiManager`-polled rule catalog rendered as
coordinate-mapped boxes, a completely different data source and mechanism. Two readings were both
plausible: (a) this live event is meant to *supplement* that existing feature (same domain, so gate
the new label under the existing "Early Fire Detection" Show/Hide switch), or (b) it's a genuinely
independent capability that happens to share a topic name, deserving its own standalone row (matching
the literal "Motion Detection처럼" instruction, which describes an *independent*, uncapability-gated
row). Asked directly rather than guessing either way — the user confirmed (b), a brand-new row.
Choosing wrong here would have either cluttered the menu with an unwanted extra row, or silently
coupled two features the user considers separate.

**Naming resolution once (b) was confirmed**: kept the ONVIF topic's own name on the *parser*
(`OnvifEarlyFireDetectionEvent`, `parseOnvifEarlyFireDetectionEvents(FromValue)` in `onvifMetadata.ts`
— naming the wire shape after what it actually is), but named every *UI-facing* piece "Fire Detection"
(the row label, `fireDetectionRowElement`/`fireDetectionSwitch`/`onvifActiveFireDetectionRuleNames` in
`RTSPOverWebSocket.ts`, `fireDetectionContainer`/`fireDetectionLabelPool`/`setFireDetectionVisible()`
in `OnvifOverlay.ts`) — deliberately distinct from the pre-existing `earlyFireDetection*` identifiers,
so a reader grepping either prefix lands on exactly one feature, not both. Documented as a "Naming
note" directly on `OnvifEarlyFireDetectionEvent`'s own doc comment, the single place someone
encountering the topic-name overlap for the first time is most likely to look.

**One more small, deliberate divergence from Motion Detection's *current* behavior**: Motion Detection
(REQ-PLY-131) has, since it first shipped, grown `attributes.cgi` capability gating
(`_motionDetection`) on its own row — a later addition this session didn't originally have. The user's
own answer, when asked, explicitly said "no capability gating" (an option this session itself
proposed, based on Motion Detection's *original* always-shown design) — so Fire Detection intentionally
does NOT pick up Motion Detection's newer capability-gating behavior, even though "Motion Detection과
같이" was the user's own stated goal. Noted explicitly in `applyOnvifEventMenuStructure()`'s own
comment so a future reader doesn't "fix" this row to match Motion Detection's current gated behavior,
assuming the two were supposed to be identical rather than deliberately diverging on this one point.

**Verified**: `npx tsc -b` clean; `npx vitest run` (58 tests, up from 48) clean — new `onvifMetadata.test.ts`
tests lock in both real captures (`RuleName="F"`/`"G"`, `State="false"`) plus a synthesized
`State="true"` case; new `OnvifOverlay.test.ts` tests cover alphabetical label ordering, the
independent Show/Hide toggle, immediate removal on a rule going inactive, and pool-clearing when no
rule is active.

**How to apply**: when a live ONVIF event's own topic name happens to collide with an existing,
unrelated feature's name in this codebase, that's worth surfacing as an explicit question rather than
assuming either "obviously the same feature" or "obviously different" — the wire-level name and the
product-level feature identity aren't the same thing, and this codebase has now hit this exact
collision once for real (temperature difference vs. box temperature detection each having their own
independent `RuleName`/`AreaName` namespace was a related, earlier instance of the same lesson, see
the FR-8.9 writeup in `wisenet-camera-discovery`'s own `MEMORY.md`).

## REQ-PLY-142 — "Digital Input"/"Relay"/"Audio Detection" rows, found by the user asking a verification question first, not a feature request

The user didn't start by asking for these three features. They asked a verification question:
pasted a real batched initial-connect `onmeta` dump (one `tt:Event` containing *six*
`wsnt:NotificationMessage`s -- Digital Input, Motion Detection x2 [both topic shapes, same window],
Audio Detection, Early Fire Detection, Relay) and asked "is all of this actually being parsed and
displayed?" Answering that honestly required checking each of the six topics individually against
every parser that existed at the time -- three (Motion Detection x2, Early Fire Detection) were
handled; three (Digital Input, Audio Detection, Relay) had no parser at all and were silently
dropped, not an error, just an unbuilt feature. Reported this precisely (a table of all six, which
matched what) rather than a vague "mostly working" -- the follow-up request ("add parsing and
display for those") only came after the user had the accurate picture.

**Confirmed while investigating, not assumed**: the *existing* multi-topic-in-one-batch handling was
already correct -- every parser in this file walks `toArray(event['wsnt:NotificationMessage'])` (the
*entire* array, not just the first match) and filters by its own topic suffix, and
`onRTSPOverWebSocketMeta()`'s `else` branch (once the `tt:VideoAnalytics` frame parse comes back
`null`) tries all five (now eight) parsers unconditionally against the same batch. So the real gap
was coverage (3 of 6 topics unimplemented), not a structural bug in the batching logic itself -- worth
distinguishing the two before assuming which one a "not everything is displaying" report actually is.

**Implementation, once scope was confirmed by another direct question** (three independent rows vs.
one combined row -- the user chose three, matching REQ-PLY-141's own precedent): three parsers, three
`Map<string, true>` accumulators + `merge*Events()` methods, three `OnvifOverlay` containers --
mechanically identical to REQ-PLY-141's "Fire Detection", copy-pasted with a different key field and
label format each time (see `docs/DESIGN.md`'s own note on this being zero new algorithm). Two small
wire-format gotchas worth remembering for the *next* new ONVIF Event type added this way: (1) Relay's
`LogicalState` is `"active"`/`"inactive"` (the real ONVIF `RelayLogicalState` enum), not this file's
otherwise-universal `"true"`/`"false"` convention -- `findSimpleItemValue()`'s return value still has
to be compared against the right string per event type, not assumed uniform; (2) Audio Detection's
`tt:Data` carries two boolean-looking fields (`Audio` and `State`) that happened to agree (both
`"false"`) in the one capture given, so which is authoritative is genuinely unverified -- picked
`State` for consistency with every other event's own canonical field name, documented as an assumption
rather than silently guessed.

**Verified**: `npx tsc -b` clean; `npx vitest run` (82 tests, up from 58) clean -- including a
dedicated regression test built from the user's *original, full six-notification batched XML*
(not just per-topic extracts), asserting each parser extracts exactly its own matching event(s) out of
the same shared batch, which is the literal scenario the user's original question was about.

**How to apply**: when a user's message is a verification question ("is X happening?") rather than a
request, answer the question precisely first (with the actual current behavior, itemized) before
assuming they want the gap filled -- (1) it's possible they only wanted to know, (2) even when they do
want it built next (as happened here), the itemized answer is what lets them scope the follow-up
request precisely ("all three" vs. "just the ones I actually care about") instead of you guessing.

## REQ-PLY-143 — Digital Input/Relay: a second topic form and a second Relay wire shape, both surfaced by the user describing (not just capturing) the pattern

Immediately after REQ-PLY-142 shipped, the user described (in words, not just a paste) that
`tns1:Device/Trigger/DigitalInput`/`tns1:Device/Trigger/Relay` (no embedded `tns1:` before `Trigger`)
also arrive on real hardware, alongside the longer forms REQ-PLY-142's own real captures had already
locked in -- and that Relay can carry the same `Index`/`AlarmOutID`/`Level` shape Digital Input uses,
not just `RelayToken`/`LogicalState`. Two things were genuinely ambiguous from that description alone
(asked via `AskUserQuestion` before touching code): (1) whether the display model should change --
the phrase "Alarm Index On/Off를 화면에 표시해줘" could plausibly mean either "keep the existing
show-only-while-active convention" or "always show a persistent status label with explicit On/Off
text, closer to a physical I/O panel" -- confirmed as the former (no display change at all); (2)
whether the new `Index`/`AlarmOutID`/`Level` Relay shape *replaces* or *adds to* the already-real,
already-tested `RelayToken`/`LogicalState` shape -- confirmed as "supports both."

**Implementation was purely additive, no existing behavior changed**: both topic-suffix constants
gained a second `endsWith()` check (`DEVICE_TRIGGER_DIGITAL_INPUT_SHORT_TOPIC_SUFFIX`/
`DEVICE_TRIGGER_RELAY_SHORT_TOPIC_SUFFIX`), and `parseOnvifRelayEventsFromValue()` tries
`RelayToken`/`LogicalState` first, falling back to `Index`/`AlarmOutID`/`Level` only when the first
pair isn't both present -- `OnvifRelayEvent.relayToken` is the normalized result either way (raw
`RelayToken` or the `AlarmOutID` string), so `RTSPOverWebSocket`/`OnvifOverlay` needed zero changes
downstream of the parser.

**Confirmed with three more real captures in quick succession, same session**: Relay-1 going active
(`LogicalState="active"`, `2026-09-16T11:52:13.566Z`) and back to inactive
(`LogicalState="inactive"`, `2026-09-16T11:53:50.871Z`, `PropertyOperation="Changed"` this time, not
`"Initialized"` -- `PropertyOperation` isn't parsed/used anywhere in this file, so the difference is
cosmetic) -- a real on/off cycle on Shape 1, not just the two ends independently. Both land exactly on
the already-implemented, already-tested code path (no new code needed for either -- the `"active"`
capture just replaced an earlier synthetic string-substitution test with a second real-capture
constant, `RELAY_ACTIVE_XML`, per this file's own established preference for real captures over
synthetic mutations wherever one is actually available).

**Verified**: `npx tsc -b` clean; `npx vitest run` (85 tests, up from 82) clean -- new tests lock in
both the short topic form (Digital Input and Relay) and the `AlarmOutID`/`Level` Relay shape, plus the
second real `LogicalState="active"` capture.

**How to apply**: a user describing a wire-format variant in prose ("also arrives without the tns1:
prefix", "AlarmOutID instead of AlarmInID") is handing over real information, not asking you to guess
-- implement it as stated rather than waiting for a literal XML paste of that exact variant, but still
ask before conflating it with a UI/behavior change that wasn't actually part of the description (the
"Alarm Index On/Off" phrase here really was just describing the existing show/hide convention, not a
persistent-status-panel redesign -- confirmed, not assumed).

## REQ-PLY-144: re-fetch on re-show, layered on top of the existing eager fetch rather than replacing it

Added 2026-09-16, requested directly by the user right after REQ-PLY-136-139 shipped. The ask was
narrow and specific: re-fetch the Motion Detection ROI catalog when the "Motion Detection" switch is
turned back on. Two small decisions worth recording since neither was explicitly stated:

1. **Dispatch on both On and Off, not just On.** `earlyfiredetectionshow` already established the
   precedent (dispatch `{channel, visible}` unconditionally, let the consuming page decide what to do
   per value) — followed it here too, even though the user's own request only mentioned the On case,
   since a symmetric event is more useful for the consuming page (e.g. a future "stop something on
   Hide" need doesn't require touching the player element again) and costs nothing extra to fire.
2. **Kept the pre-existing eager connect-time fetch, didn't replace it with the new toggle-triggered
   one.** The eager fetch's whole value is that a user who opens the ROI overlay for the very first time
   sees data immediately (already resolved by the time they toggle) rather than waiting on a fresh
   round-trip. Removing it in favor of only fetching on toggle would have made every single toggle,
   including the first, pay that latency — worse UX for no benefit, and not something the user asked
   for. The two fetches are independent and redundant on the very first toggle (harmless — the second
   `getMotionDetectionConfig()` call just overwrites the same data), which is an acceptable trade
   against fixing genuinely stale data on every subsequent toggle.

**How to apply**: when asked to add a new trigger for something that's already fetched some other way,
default to *adding* the new trigger alongside the existing one rather than replacing it, unless the
existing one is demonstrably wrong or redundant on its own — removing working behavior nobody asked to
remove is a bigger risk than one extra (harmless) network call.

## REQ-PLY-145: five independent bottom-label rows overlapping — merged into one shared row

Added 2026-09-16, real bug reported directly by the user with a screenshot: "Motion Dete[ction]
Digital Input 1 ... n Detection 6" — garbled, overlapping text at the bottom of the video. Followed up
with "Relay 도 마찬가지 입ㄴ다" (Relay has the same issue) once asked to confirm scope.

**Root cause**: Motion Detection (REQ-PLY-131), Fire Detection (REQ-PLY-141), and Digital Input/
Relay/Audio Detection (REQ-PLY-142/143) were each added independently, in separate sessions/requests,
as straight structural copies of the previous one — each with its own container, its own label pool,
its own `computeRenderedRect()`-based bottom-anchor positioning math
(`rendered.offsetY + renderedHeight - 8` + `transform: translateY(-100%)`). In isolation each one was
correct: the math for "anchor a row to the bottom of the rendered video rect" is not wrong. The defect
only appears once more than one type is active at the same time — all five wrappers land on the exact
same screen rectangle, and since none of them know about the others, they render fully on top of each
other. None of my own tests ever caught this, because every existing test (and every manual check made
while building each feature) only ever exercised one type visible at a time — the regression only
became visible once the user tried a real device sending multiple simultaneous event types.

**Fix**: architectural merge, not a positioning tweak. Deleted `fireDetectionContainer`/
`digitalInputContainer`/`relayContainer`/`audioDetectionContainer` entirely, and
`motionDetectionLabelsWrapper`/`motionDetectionLabelPool` out of `motionDetectionContainer` (which
stays, for its ROI box pool — REQ-PLY-136/137/138 are unaffected). Replaced all five with one shared
`bottomEventLabelsContainer`/`bottomEventLabelsWrapper`/`bottomEventLabelPool`, laid out with ordinary
`display:flex;flex-wrap:wrap` flow instead of independently-computed absolute positions — flow layout
is what actually prevents overlap when the combined label count varies from render to render.
`renderBottomEventLabels()` (replacing five separate `renderX()` methods) builds one ordered
`labels: string[]` per render from all five data sources, each section gated by that type's own
`xVisible` flag — a flag no longer drives a container's `hidden`, only whether its own labels are
folded into the one combined list. This has a real knock-on consequence: since inclusion is now
decided *inside* `render()`, a flag flip alone no longer has any visible effect until the next
`render()` call actually runs — so `RTSPOverWebSocket`'s five switches' `onChange` handlers, previously
`if (value) { this.renderOnvifOverlay(); }` (a render was only needed when turning something on, since
turning off just relied on the dedicated container going `hidden`), all became unconditional, and
`stop()` gained one extra `renderOnvifOverlay()` call after zeroing all five flags — otherwise a switch
just turned off would leave its own stale labels on screen indefinitely, until some unrelated live
event happened to trigger the next render.

**Test rewrite, not just a class-name swap**: `OnvifOverlay.test.ts`'s old per-type tests called
`overlay.render({fireDetectionRuleNames: [...]})` etc. directly, with no corresponding
`setXVisible(true)` call, because the old `renderFireDetectionRuleNames()` never checked
`fireDetectionVisible` at all — only the container's own `hidden` (driven separately by
`setXVisible()`) controlled whether already-rendered content was shown. The new
`renderBottomEventLabels()` *does* check each `xVisible` flag before including that type's data,
which is required for a shared row (otherwise there's no way to hide just one type's labels while
keeping others visible) — so every migrated test now calls `setXVisible(true)` before rendering data,
and a new dedicated test asserts the actual regression: all five types visible at once produce five
distinct, correctly-ordered labels as children of the *one* shared wrapper, none of them
`position:absolute` individually.

**Verified**: `npx tsc -b` clean (both `OnvifOverlay.ts` and `RTSPOverWebSocket.ts`); `npx vitest run`
— 85 tests pass (`onvifMetadata.test.ts`, `OnvifOverlay.test.ts`, `onvifEventColors.test.ts`).

**How to apply**: when adding "yet another absolutely-positioned overlay row" to a class that already
has several similar rows anchored to the same reference point (here, the rendered video rect's bottom
edge), check up front whether it needs to coexist with the existing rows — correctness in isolation is
not the same as correctness when multiple similar surfaces are simultaneously active. A shared,
ordinary-flow container (flex/grid) that all such rows fold into is usually the right shape from the
start; retrofitting it after the fact (as done here) means deleting N-1 near-duplicate
containers/pools/methods and rewriting every test that assumed one container per type.

## REQ-PLY-146: "modern" ROI restyle — `filter: drop-shadow` glows a `clip-path`'d shape, `box-shadow` doesn't

Added 2026-09-17, requested directly by the user: "Motion Detection의 Roi 영역 테두리가 모던하지
못합니다" (the Motion Detection ROI border doesn't look modern). Purely a visual pass on top of
REQ-PLY-139's already-correct hollow-outline rendering (a real `border` for `'Rectangle'`, the evenodd
multi-subpath `clip-path` ring for `'Polygon'`) — no rendering-technique or data-model change.

**What changed**, all in `OnvifOverlay.ts` (the `MOTION_DETECTION_ROI_BORDER_WIDTH_PX` constant, the
pooled label's static `cssText`, and a new `label.classList.toggle('active', active)` call) and
`panelStyles.ts` (`ONVIF_MOTION_DETECTION_STYLE`):
- Border width `4px` → `2px` (thinner reads as more modern; kept in sync by hand across both files,
  same REQ-PLY-139 convention).
- `.onvif-motion-detection-roi-rect` gained `border-radius`, which has no equivalent for
  `.onvif-motion-detection-roi-ring` — that shape's corners are the real polygon's own vertex angles,
  not a generic rounded-rect corner a CSS property could round.
- Flat gray/red replaced with a cyan/red accent pair, and — the one genuinely non-obvious piece —
  **the glow effect had to use a different CSS property per mode**: `box-shadow` for the plain-bordered
  `-rect` (an ordinary unclipped box, `box-shadow` works exactly as expected), but `filter:
  drop-shadow(...)` for the `-ring` (which IS `clip-path`'d). `box-shadow` is computed against the
  element's full border box *before* `clip-path` is applied — pairing it with a `clip-path`'d ring
  would glow around the element's whole invisible rectangular bounding box, not around the visible ring
  shape itself, producing a rectangular halo floating around a polygon. `filter` (all `filter`
  functions, not just `drop-shadow`) is applied *after* `clip-path` in the CSS painting order, so
  `drop-shadow` correctly traces only the shape that's actually visible. Same category of "clip-path
  interacts with paint order in a specific direction" lesson as REQ-PLY-137's original
  "`border` can't trace a `clip-path`'d shape's edges" finding — worth checking on any future property
  paired with `clip-path`, not just these two.
- Both blink `@keyframes` switched from a hard two-stop `step-start` flicker to a continuous
  `ease-in-out` cycle, animating color and glow intensity together — reads as a smooth "breathing"
  pulse instead of an on/off flash.
- The pooled ROI label became a rounded/translucent-dark pill with a small `::before` status dot,
  which needed the label element itself to start receiving the `.active` class in
  `renderMotionDetectionRoiAt()` — previously only the box got it, since nothing on the label depended
  on active/inactive state before this change.

**Verified**: `npx tsc -b` clean; `npx vitest run` — 82 tests pass across `onvifMetadata.test.ts`/
`OnvifOverlay.test.ts`; `npm run build:player` succeeds.

**How to apply**: when adding a glow/shadow effect to an element that has (or might later gain) a
`clip-path`, reach for `filter: drop-shadow()`, not `box-shadow` — `box-shadow` silently "works" (no
error, renders *something*) but traces the wrong shape the moment `clip-path` is non-trivial, which is
easy to miss in a quick visual check against a simple/near-rectangular test shape and only becomes
obviously wrong against a real skewed polygon.

## REQ-PLY-147: Motion Detection ROI label pushed outside the video when the ROI sits near the top of the frame — the exact same class of bug as REQ-PLY-140, just on a second, independent label

Added 2026-09-17, real bug reported directly by the user: "ROI # 의 ROI box 의 좌측 상단에 위치하여
ROI 의 위치가 영상의 좌측 상단에 존재하면 영상 안쪽에 표시되지 않습니다" (the "ROI N" label sits at the
box's top-left corner, so when the ROI itself is near the top-left of the video, it doesn't display
inside the video).

**Root cause**: `resizeMotionDetectionRoiPool()` sets the label's `transform: translateY(-100%)` once,
as a static property in its creation-time `cssText` — never touched again after that. `translateY(-100%)`
sits the label just *above* its own `top`/`left` anchor point (the box's top-left corner), which is
correct when there's room above, but when the box's own `minY` (from `renderMotionDetectionRoiAt()`'s
polygon-bounding-rect computation) is at or near 0 — an ROI configured near the very top of the video —
"above" pushes the label's own rendered box past the overlay container's own top edge, entirely outside
the visible video. Exactly REQ-PLY-140's finding (`docs/player/10-onvif-metadata-overlay.md`'s own
entry), just never applied to this second, independently-added label — `renderMotionDetectionRoiAt()`
was written (REQ-PLY-136) well after `renderObject()`'s own REQ-PLY-140 fix existed elsewhere in the
same file, and nothing forced a re-check of every other absolutely-positioned label against the same
class of edge case when a new one was added.

**Fix**: `renderMotionDetectionRoiAt()` now sets `label.style.transform` dynamically on every render,
reusing the *exact* same constant and condition `renderObject()` already established:
`minY < LABEL_MIN_TOP_MARGIN_PX ? 'translateY(0)' : 'translateY(-100%)'`. No left-edge equivalent is
needed — the label is anchored by its own left edge at `minX` and only ever grows rightward (no
transform on the X axis at all), so it can never extend past the box's own left edge regardless of how
close to the video's left edge the box itself sits; the user's report only actually described the
vertical clipping (the "top-left" phrasing referred to the label's anchor point, not a left-edge
overflow).

**Verified**: `npx tsc -b` clean; `npx vitest run` — 84 tests pass (`onvifMetadata.test.ts`,
`OnvifOverlay.test.ts`); `npm run build:player` succeeds.

**How to apply**: when a codebase already has a documented fix for "an absolutely-positioned label can
render outside its container when its anchor point is near an edge" (REQ-PLY-140 here), check every
*other* similarly-anchored label in the same file against the same condition when it's reported broken
elsewhere — this bug was the identical root cause and identical fix shape as an existing, already-fixed
case in the same class (`OnvifOverlay`), just never propagated to a label added afterward. A shared
helper (e.g. `flipTransformNearTopEdge(minY): string`) would have made this propagate automatically
instead of needing a second bug report to surface it — worth doing if a third such label is ever added.

## Fisheye Dewarp context-menu group (`fisheye` / `fisheyeDewarpMode`, 2026-12-15)

Requested by the wisenet-camera-discovery user: a **Dewarp** group in the right-click menu, shown only for
fisheye cameras, with Original / Dewarp / Panorama / Double Panorama / Quad / Rotate / Hemisphere /
1O+3R / 1O+8R / 4R. The host sets `fisheye = { fov, projection, mount, circle? }` (null hides the group);
`fisheyeDewarpMode` picks the layout; `changefisheyedewarp` reports it.

- **New code, not a legacy port**: `util/fisheyeDewarp.ts` (DOM-free math, vitest) +
  `util/FisheyeDewarpView.ts` (WebGL1, one fragment shader that ray-maps each output pixel through the lens
  projection; one `gl.viewport` + draw per layout viewport). `Fisheye3D`/`Fisheye3DMulti` stay untouched —
  they keep their preserved legacy `ReferenceError`s (`livecanvas`, `container`) and are single-view meshes.
- **No mirrored views by construction**: lens frame x right / y down / z axis is right-handed, every virtual
  camera is a right-handed (right, down, forward) basis, so each view is a rotation. Tests check
  orthonormality + handedness per mount, and that panorama "right" follows the view's right.
- **Layering**: the view canvas is a wrapper child at z-index 1 — above the video/`.video-container`,
  below statistics/minimap (1000) and the menu (10000). Its wheel/dblclick handlers stop propagation so
  `scrolled()` digital zoom and fullscreen don't fire on a dewarped picture.
- **Source**: `this.video` (the `<video>` or renderer `<canvas>`), re-pointed in
  `onRTSPOverWebSocketVideoMode()`. The renderer's WebGL context has no `preserveDrawingBuffer`; measured in
  Chromium, `texImage2D` from it works in the drawing task and the next frame but returns 0,0,0,0 two frames
  later — so a rAF-driven read flashed black between 30fps frames. `CanvasRenderer.drawCanvas()` now
  dispatches a non-bubbling `rtspframedrawn` (`util/canvasFrameEvent.ts`) after each draw and the view
  uploads inside that event. Chosen over turning on `preserveDrawingBuffer` for every renderer (an extra
  copy per frame for all users, fisheye or not).
- **SUNAPI gives no FOV/projection** (only `FisheyeLens` support, `LensModel` code, `CameraPosition`), so
  the host has to supply the lens; the camera-discovery app keeps a verified-only model table.

## `iframe` attribute could not be turned off (2026-12-16)

Found from the wisenet-camera-discovery side (its I Frame Only checkbox): `attributeChangedCallback`'s
`case 'iframe'` set `_iframe = true` for every change, so the `iframe = false` setter (writes `"false"`) and
`removeAttribute('iframe')` both turned it ON (REQ-PLY-148). Now parsed by `util/booleanAttribute.ts` like
`controls`/`secure`. It is an RTSP URL parameter (`?iframe`), so it applies only from the next `play()` —
the host restarts a running session itself. `multicast` has the same presence-only pattern; left as is.

## Fullscreen followed a flag, and Escape anywhere entered fullscreen (issue #6, 2026-12-22)

REQ-PLY-149. Filed from wisenet-camera-discovery: its Escape-to-close popups sent the player into
fullscreen (the document `keyup` handler toggled on every Escape/F11, with transient user activation
left over from the click that opened the popup), and `.fullscreen` read `false` while fullscreen.
- The getter returned a flag only the setter wrote; detection read `document.fullScreenElement`
  (capital S, undefined everywhere) and survived only through the `webkitIsFullScreen` fallback; every
  instance's `exitHandler()` fired `changefullscreen` for any element's change.
- Now `util/fullscreen.ts`: real state from `fullscreenElement`, setter acts only on a difference,
  `exitHandler()` reacts only to this element (`_wasFullscreen`), F11 only when this player is
  fullscreen or focused, Escape not handled (the browser exits on Escape itself).
- **Host-visible change:** wisenet-camera-discovery answers `changefullscreen` with
  `fullscreen = !fullscreen` (its FR-11.1, kept from its legacy page). With a stored flag that echo was
  harmless; with a real setter it exits fullscreen right after entering. That host must drop the echo
  when it upgrades to this version.

## `play()` after `stop()` resumed the stopped session (issue #7, 2026-12-22)

REQ-PLY-150. Seen on a TNM-C2712TDR through wisenet-camera-discovery: `startTime` 03:36:32, `play()`
started at 01:48:22, the stopped session's position. `stop()` clears `_localTimestamp`, but
`onRTSPOverWebSocketTimestamp()` set it again from frames still decoded after the stop, and
`generateRTSPURL()`'s camera playback branch prefers `_localTimestamp` to `startTime`. `stop()` now sets
`_timestampsSuspended`; the handler drops timestamps while it is set (no field update, no `timestamp`
event); `play()` and the PLAYING transitions (`0x0000` Play/Resume, backup `0x0600`) clear it. The element
test (`elements/RTSPOverWebSocket.resume.test.ts`, jsdom, `new RTSPOverWebSocket()` with a stub `player`
and a `_source` so `stop()` skips URL building) reproduces 01:48:16 without the fix.

## Live video froze after a few frames: the camera's audio clock was 30 s behind its video clock (2026-12-28)

REQ-PLY-151. Reported from wisenet-camera-discovery on a TNM-C2712TDR, channel 1 (H.264 + G.711): RTP counters
kept rising and the state was PLAYING, but the picture stood still. Channel 2, without audio, was fine.

- The RTCP sender reports put the audio 30.0 s (constant) behind the video. `VideoTagPlayer.initBaseAudioTime()`
  computed a negative start, and `checkAudioTimestamp()` drops audio until it is no longer negative.
- The transcoder looked guilty (the console shows WebCodecs falling back to WASM) but worked; its output was
  dropped afterwards. The few audio segments that were appended held 6-byte frames: `makeDummyAudio()` silence.
- To see this kind of freeze, look at `sourceBuffer.buffered` (empty, or stopped growing) and compare
  `utcTimeStamp` of audio and video frames. `readyState` and the RTP statistics look normal.
- Audio more than 2 s away now starts at the video position. The clocks can't be trusted then, so lip sync is by
  arrival time only.

## Live frames dropped: the H.264 header said nothing about reordering (2026-12-30)

REQ-PLY-152. Reported from wisenet-camera-discovery (its ROADMAP M8) on a PNM-C32083RVQ: the 640x480, 10 fps
channels lost 0-36% of their frames, different on every connection, without load.

- The SPS has no `bitstream_restriction`, so the decoder waits for `MaxDpbFrames` of the level: 8100/1200 = 6
  frames = 0.6 s. The player is 0.55-0.85 s behind the newest frame, by connection. "Six more frames must
  arrive" predicted 95% of the recorded frames correctly as shown or dropped.
- **Not the cause:** the difference between smoothed decode times and the camera's display times. Making the two
  equal by smoothing the display times made it worse (21% against 0.4%).
- The camera repeats the SPS inside its I-frames and a decoder takes the newest one, so both copies are changed.
  Changing only the init segment was not tried.
- The camera sends several versions of its SPS (other HRD values) within one connection, so nothing may assume
  that the SPS stays the same.
- To test it, move `currentTime` 0.25 s forward: 28% dropped before the change, 1% after it.

## three.js removed: `Fisheye3D`/`Fisheye3DMulti` are gone (2026-12-31)

`three@0.84.0` has a high-severity advisory (GHSA-fq6p-x6j3-cmmq: denial of service in parsing color strings, fixed in 0.125.0). `npm audit`
of a consumer said nothing, because `three` was a devDependency here, but its code was bundled into every build of the player.

Removed instead of upgraded. The two classes were its only users, nothing in `src/player` created them, and both were broken ports: they threw
`ReferenceError`s on purpose, as the legacy source did. An upgrade meant a rewrite against another API without any way to check the picture.
The Dewarp menu is `FisheyeDewarpView`, which never used `three`.

- **This is a breaking change for a consumer that imports the two classes**, or their types `FisheyeStoredView`, `FisheyeMountMode`,
  `FisheyeTextureSource` and `FisheyeMultiTextureSource`. `wisenet-camera-discovery` does not.
- `fishEyeMesh.ts` stays: the Dewarp math takes its lens projections from there. Its mesh classes have no caller here any more, but they are
  exported, tested and free of dependencies.

## `mediaCallback`: samples instead of segments (2026-12-31)

REQ-PLY-153, for recording in wisenet-camera-discovery (its ROADMAP F41). The first idea was to hand out the finished fMP4 segments.
Their `trun` boxes have `first-sample-flags = 0` for every segment and no flags per sample, so a consumer could not tell where a key
frame is, and Live segments start anywhere (they are cut every `boxsize` frames). So the callback gets the samples with `isKeyFrame`.
Changing the flags in `mp4Generator.js` would have changed what every browser gets, for no gain in playing.

**Follow-up, REQ-PLY-154:** with MJPEG the key frames are the player's own, every 60 pictures. Measured with a TID-A801 at 1 fps: Record pressed while it
played saved nothing in 14 s (wisenet-camera-discovery issue #169). A new callback therefore asks for one. H.264 and H.265 key frames come from the camera.

## Live decode clock drifted away from the presentation clock (REQ-PLY-155, 2026-12-31)

Found through a recording of wisenet-camera-discovery that did not play (its issue #183): the first picture had an offset of 36 s.
`baseVideoTime` is a sum of `frameDuration`s. For uneven pictures (33/67 ms) each is the mean of the last ten intervals cut to whole milliseconds,
so the sum runs about 1 % slow; `getVideoCompositionTimeOffset()` made up for it in the picture's time, so the video looked right. Audio did not:
it is placed again at the decode clock each time the two are 2 s apart (REQ-PLY-151), away from the picture.

The durations are corrected, not the way they are measured: that also feeds `delay` and the statistics. Subtracting the first offset in the recorder would
have hidden it at the start of a file only. **Not checked with a real camera yet.**

## `decodedBytesDecodedPerSec` is a running total (REQ-PLY-156, 2026-12-31)

It is `webkitVideoDecodedByteCount`, in spite of its name; the statistics panel added it up every second and showed a Total far too high. For the bandwidth
of a stream use the new `recv` statistics, counted in `Transport`, and not the decoded bytes: those have no audio and no metadata.

## Connecting again after a lost stream (REQ-PLY-157, 2027-01-01)

The element stopped and played again in the same call for every lost connection, without a wait: 34 connections in 20 s to a server that was
away, 5 now. `Transport`'s own "500 ms" retry never did anything: `Connect()` returns while the old `websock` is set. It was left alone.

The first attempt is still immediate and synchronous, and the defaults never give up, so a page that knows nothing of this sees the same events
as before, only fewer. No `statechange` is sent while it waits: wisenet-camera-discovery disables its Stop button on STOPPED, and the user must be
able to end the wait.

## Key frame flags for VP9 and AV1 only (REQ-PLY-159, 2027-01-01)

Corrects "`mediaCallback`: samples instead of segments" above, which says that true flags would bring nothing for playing. That holds for H.264 and
H.265: Chrome looks into the picture. For VP9 and AV1 it believes the container. A second init segment (the audio format becomes known) makes it
wait for a key frame, and it took the first sample of the next segment for one: `PIPELINE_ERROR_DECODE`, and again after each reconnect. VP9 was
reproduced and fixed with the test pattern. AV1 takes the same way but was not played: ffmpeg 6.1 cannot send it.

## Capture with the overlay goes through the element (REQ-PLY-164, 2027-01-01)

Both renderers still make the plain picture. The element asks for it without a file name, so that it comes back as a blob, and draws the overlay's
HTML over it. The SVG with the HTML must be a `data:` address: with a `blob:` one Chrome makes the canvas unreadable. Safari may refuse both; the
plain picture is given then.

## Recording in the player (REQ-PLY-165 to 168, 2027-01-01)

The MP4 writer is a copy of wisenet-camera-discovery's, which records to a disk through its native host and keeps its own. Fix a bug in both.

`CanvasMedia` does not use VideoTagPlayer's clocks: those sum up durations and need corrections (REQ-PLY-155). The decode time of a sample is the
latest presentation time so far, and at least 0.1 ms after the one before; B-frames get a negative offset. So nothing can drift.

The player tells its init segment when `mediaCallback` is set. With a listener there already, the element repeats the one it kept, to the new
listener only: for the other one it would mean a new format, and a new file.

## The browser's decoder in a canvas (REQ-PLY-169, 2027-01-01)

Live only. Playback feeds frame by frame: `decoderWorker` answers each with a picture or `notReady`, and an asynchronous decoder cannot. The H.264 header
is changed as for a `<video>` (REQ-PLY-152), or the decoder holds pictures back. A graphics card gives NV12, so the colors are sorted in the worker:
drawing the `VideoFrame` itself would save that, but the capture, the picture callback and the fisheye view read the canvas as it is now.

## One init segment at the start (REQ-PLY-174, 2027-01-01)

Found because the end-to-end test failed once in CI. Putting the key frame again after the second init segment was considered: Chrome goes on with the old
pictures of an overlapped range until the next key frame in the new ones, so it would stand still as well. So the first segment waits instead.

## Demo server: files and cameras are chosen by name, and need a key

`POST /api/sessions` takes `file:<path>` and `camera:<name>` from lists in the server's environment, never an address. An address
from a caller would turn the server into a way to reach every device of its network, and the camera's password would be in
`GET /api/sessions`. They need `RTSP_WS_API_KEY` because CORS is `*`: without a key, any website open in a browser on the same
computer could start a session for a camera and watch it. The answer to a missing key says `Bearer`, not `Basic`: with `Basic` the browser
opens a password window of its own over the demo page.

## Demo server: a repeated YouTube video is a new stream

ffmpeg's `-stream_loop` needs an input it can rewind; `yt-dlp` writes into a pipe. So the whole session starts again, MediaMTX drops the
viewers, and the player connects again by itself.

## Start scripts: Windows has no SIGTERM

`process.kill()` ends a process at once there, so the server cannot end its ffmpeg first. `scripts/platform.js` and `transcodeSession.ts` use
`taskkill /T /F` instead, which ends everything the process started. On the server's ports only `node.exe` is ended: for a published port of
a container the listener is Docker Desktop itself. The state in `netstat` is translated on some Windows versions; a listening socket is
known by its remote port 0.

## Language of the player's menu: `lang`, not a setting, and not the browser

The menu follows the nearest `lang`, like spelling and fonts do. Following the browser's language instead would put a Korean menu into an English page.
Both projects that use the player show their own language choice; `wisenet-camera-discovery` writes it to `<html lang>`, so its menu changes along.

## `addEventListener()` of the player keeps one listener for each event name

Found when `PlaybackGroup` heard nothing because the page already had a `timestamp` listener. It is old behavior, and pages that add their listener
before each `play()` would be called several times if it changed. Code of this package that wants events uses `observe()`.

## PlaybackGroup pauses, it does not seek

A seek goes to a key frame, often a second or more away. And a channel that was paused must be asked to go on before the others arrive, by as much as
it needs to start (measured each time). Otherwise it is behind when it starts, the others are paused for it, and they take turns for ever.

## Diagnostics: a list of what gets in, not of what stays out

A camera's answers and error texts hold addresses, realms, nonces and names in places nobody thinks of. So `util/diagnostics.ts` names the events, fields,
RTSP headers and SDP lines that get in, and everything else stays out. A new event is not in the report until it is added there.

## The received bits start from 0 with every connection

`recv.total` counts one connection. Whoever adds up or compares over a reconnect has to add the connections together, as `watchEvent()` does.

## Size of the player: one file, no new ones

Chunks loaded on demand would make the first download smaller, but `wisenet-camera-discovery/scripts/build.js` copies the files of `dist/player/` by name, so a new
file is missing there, and only shows when its function is used. What made the file large was something else: `moment-timezone` with the rules of every time zone (to write one date), all of
`crypto-js` (for MD5 and SHA-256), and white space, which Vite leaves in an ES library (`minifyEsm.ts`). Import `crypto-js/md5`, never `crypto-js`.
