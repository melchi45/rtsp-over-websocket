# Test Case Catalog (TC)

*Test cases for the Player and Server, each mapped to the [SRS.md](SRS.md) requirement(s) it verifies.*

**Version:** 1.1.27 · **Author:** Youngho Kim

**History**

| Date | Change |
| --- | --- |
| 2027-01-01 | Added TC-PLY-169 to TC-PLY-173. |
| 2027-01-01 | Added TC-PLY-165 to TC-PLY-168. |
| 2027-01-01 | Added TC-PLY-160 to TC-PLY-164. |
| 2027-01-01 | Added TC-PLY-158 and TC-PLY-159. |
| 2027-01-01 | Added TC-PLY-157, TC-SRV-017 and TC-SRV-064; `npm run test:server` and `npm run test:e2e`. |
| 2026-12-31 | Added TC-PLY-156 for REQ-PLY-156. |
| 2026-12-31 | Added TC-PLY-155 for REQ-PLY-155. |
| 2026-12-31 | Added TC-PLY-154 for REQ-PLY-154 (same file as TC-PLY-153). |
| 2026-12-31 | Added TC-PLY-153 for REQ-PLY-153 (`video/player/video/VideoTagPlayer.mediaCallback.test.ts`). |
| 2026-12-30 | Added TC-PLY-152 for REQ-PLY-152 (`util/h264NoReorder.test.ts`, `video/player/video/VideoTagPlayer.noReorder.test.ts`). |
| 2026-12-28 | Added TC-PLY-151 for REQ-PLY-151 (`video/player/video/VideoTagPlayer.audioClock.test.ts`). |
| 2026-12-22 | Added TC-PLY-149a-e for REQ-PLY-149 (`elements/RTSPOverWebSocket.fullscreen.test.ts`, `util/fullscreen.test.ts`) and TC-PLY-150 for REQ-PLY-150 (`elements/RTSPOverWebSocket.resume.test.ts`). |
| 2026-09-17 | Added TC-PLY-145b/146b for REQ-PLY-147 (Motion Detection ROI label flips below the box's top edge instead of above it when the ROI is near the top of the video, reusing REQ-PLY-140's own flip logic/constant). |
| 2026-09-17 | Added TC-PLY-143b/144b for REQ-PLY-146 (Motion Detection ROI overlay's modern restyle — thinner rounded border/glow for Rectangle mode, `drop-shadow` glow + `ease-in-out` pulse for the Polygon ring, and the new ROI-label status dot). |
| 2026-08-04 | Harden the YouTube demo pipeline (yt-dlp staleness, graceful shutdown, keyframe gating) and add project docs (initial version) |
| 2026-08-26 | Added Title/Abstract/Version/Author/History metadata header |
| 2026-09-04 | Added §13 (ONVIF metadata overlay) |
| 2026-09-04 | Corrected TC-PLY-112 (Transformation is NOT applied) and updated TC-PLY-113/114/115 for the SVG -> `<div>` rendering surface change |
| 2026-09-07 | Added TC-SRV-022c/022d for the new `digestAlgorithm` session field (SRS.md REQ-SRV-010/REQ-SRV-043) |
| 2026-09-08 | Added TC-PLY-120/121 for REQ-PLY-117 (overlay must not obscure the native controls bar) |
| 2026-09-09 | Rewrote TC-PLY-116/117 for revised REQ-PLY-115 (row always present, status dot instead of hide). Added TC-PLY-122 for new REQ-PLY-118 (Audio flyout submenu). |
| 2026-09-15 | Added TC-PLY-123 through TC-PLY-128 for REQ-PLY-130/131 (the "Onvif Event" group is now always shown with a renamed "Object Detection" row, plus a new, uncapability-gated "Motion Detection" row/overlay). |
| 2026-09-15 | Revised TC-PLY-126/127/128 and added TC-PLY-129 through TC-PLY-133 for REQ-PLY-136 (the "Motion Detection" row is now capability-gated, and its whole-video border blink is replaced by a per-ROI box blink from a new ROI catalog). |
| 2026-09-16 | Revised TC-PLY-130/131/132 and added TC-PLY-134 for REQ-PLY-137 (Motion Detection ROI shapes now clip to their exact polygon and are filled, not bordered, fixing a real non-axis-aligned ROI rendering in the wrong place/shape). |
| 2026-09-16 | Added TC-PLY-135/136 for REQ-PLY-138 (`attributes.cgi`'s `ROIType` now gates whether a Motion Detection ROI is drawn as an exact polygon or a plain two-point rectangle). |
| 2026-09-16 | Revised TC-PLY-135 and added TC-PLY-137 through TC-PLY-140 for REQ-PLY-139 (ROI boxes are now hollow, not filled, and a `Window`-less inactive Motion Detection event clears every active window instead of being dropped). |
| 2026-09-16 | Added TC-PLY-141b (confirms a `Window`-present inactive event still targets just that one window, not REQ-PLY-139's "clear everything" fallback) and TC-PLY-142b for REQ-PLY-144 (the "Motion Detection" switch re-dispatches `'motiondetectionshow'`/re-fetches the ROI catalog on every re-show, not just the first). |
| 2027-01-01 | Coverage column corrected: many "Auto" rows pointed to test files that are not in this repository. TC-PLY-004 and TC-E2E-003 expected results updated. |
| 2027-01-02 | Stage 5: TC-SRV-018, 019, 022, 037, 048, 065, 066 |
| 2027-01-02 | TC-PLY-175, 176 |
| 2027-01-02 | TC-PLY-177, 178 |
| 2027-01-02 | TC-PLY-179 to 182 |
| 2027-01-02 | TC-PLY-183, 184 |

---

Test cases for the Player and Server, each mapped to the [SRS.md](SRS.md) requirement(s) it verifies. "Automated"
cases exist as vitest suites (`npm run test:player`) or the demo page's in-browser Test tab; "Manual" cases
are executed by hand following [test-script.md](test-script.md). Case IDs are referenced from that script.

Legend: **Auto** = covered by an existing automated test · **Manual** = exercised via the demo page/API by hand ·
**Both** = automated coverage exists and a manual smoke case is also defined.

> **Checked on 2027-01-01.** "Auto — Test tab" means one of the 37 checks on the demo page's Test tab. "Not automated
> here" means that the row once pointed to a test file that is not in this repository
> (`custom/RTSPOverWebSocket.test.ts`, `interface/*.test.ts`, `legacyHostInterface/*.test.ts`), so it must be checked
> by hand.

## 1. Player — attribute validation

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-PLY-001 | REQ-PLY-011 | Element not yet connected | Set `channel="0"` (or negative) | Throws `RTSPOverWebSocketError` with `errorCode` for `0x0413` | Auto — Test tab |
| TC-PLY-002 | REQ-PLY-011 | — | Set `channel="1"` | `_channel` internally becomes `0`; `changechannel` event fires with `{channel: 0}` | Auto — Test tab |
| TC-PLY-003 | REQ-PLY-012 | — | Set `profile_number="abc"` (non-integer) | Throws with `0x0414` code | Auto — Test tab |
| TC-PLY-004 | REQ-PLY-017 | — | Set `mode="invalid"` on `connectedCallback` | Error `0x0412` is caught inside the element and logged, not thrown to the page | Auto — Test tab |
| TC-PLY-005 | REQ-PLY-023 | — | Set `type="bogus"` | Throws with `0x0414` code | Not automated here |
| TC-PLY-006 | REQ-PLY-024 | — | Set `usesubstream="maybe"` | Throws with `0x0414` code | Not automated here |
| TC-PLY-007 | REQ-PLY-027 | — | Set `codec="MPEG2"` (unsupported) | Throws with `0x0414` code | Not automated here |
| TC-PLY-008 | REQ-PLY-029 | — | Set an attribute not in `observedAttributes` | `console.warn` logged, no throw | Not automated here |
| TC-PLY-009 | REQ-PLY-100 | — | Set `android` attribute via markup | Throws (legacy quirk: `newValue` is always a string, never satisfies the legacy `typeof === 'boolean'` check) — MUST reproduce, not fix | Not automated here |
| TC-PLY-010 | REQ-PLY-047 | — | Set `startTime` to a non-ISO-8601 string | Throws with `0x0414` code | Auto — Test tab |

## 2. Player — playback control and state

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-PLY-020 | REQ-PLY-046 | `playType = LIVE`, playing | Set `playType = INSTANTPLAYBACK` | Live playback pauses; `init` control command issued; `info.media.type` becomes `'instantplayback'` | Not automated here |
| TC-PLY-021 | REQ-PLY-046 | `playType = INSTANTPLAYBACK` | Set `playType = LIVE` | Playback resumes | Not automated here |
| TC-PLY-022 | REQ-PLY-040..042 | Connected to a live session (see §5) | Call `play()`, then `pause()`, then `resume()`, then `stop()` | State transitions `STOPPED→PLAYING→PAUSED→PLAYING→STOPPED`; video renders while `PLAYING` | Manual (see test-script §3) |
| TC-PLY-023 | REQ-PLY-043 | `playType = PLAYBACK`, playing | Call `speed()` at each `RTSPOverWebSocketPlaySpeed` entry | Playback rate changes accordingly; reverse ("seek_*") entries play backward | Manual |
| TC-PLY-024 | REQ-PLY-050, 051 | Playing with audio | Call `mute()`, verify `isMute() === true`; `unmute()`; `setAudioVolume(50)`, verify `getAudioVolume() === 50` | Audio state matches each call | Manual |
| TC-PLY-025 | REQ-PLY-060 | Playing | Call `capture('frame.jpg')` | An image download is triggered for the current frame | Manual |

## 3. Player — events and errors

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-PLY-030 | REQ-PLY-070 | — | `addEventListener('changechannel', cb)`, set `channel` | `cb` invoked with the new channel payload | Auto — Test tab |
| TC-PLY-031 | REQ-PLY-070 | — | `addEventListener(...)`, then `removeEventListener(...)`, then trigger the event again | `cb` is NOT invoked the second time | Auto — Test tab |
| TC-PLY-032 | REQ-PLY-071, REQ-PLY-090 | Bad credentials configured (see TC-SRV-041) | Connect | An `error` event fires carrying an `AuthError`-shaped payload (`errorCode`, `channel`, `place`) | Manual |
| TC-PLY-033 | REQ-PLY-091 | — | Construct each of `RTSPOverWebSocketError`/`AuthError`/`RTCPError`/`RTSPError`/`SunapiError` via the options-object form | Instance's `.channel`/`.element`/`.errorCode`/`.place`/`.message`/`.name` are all set as given | Not automated here |

## 4. Player — `StreamManager` / `StreamPlayer` contract

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-PLY-040 | Design §2.2 | Two elements with distinct `id`s | `initStreamPlayer(info1, ...)`, `initStreamPlayer(info2, ...)` | Two independent `StreamPlayer` instances are registered, looked up correctly by their respective `playerId` | Not automated here |
| TC-PLY-041 | Design §2.2 | A player already registered for an id | `initStreamPlayer(sameInfo, ...)` again | No new `StreamPlayer` created; existing one receives a `reassignCanvas` control command | Not automated here |
| TC-PLY-042 | Design §2.2 | Registered player | `destroyPlayer(channelId, elementId)` | Player is sent `initVideo(false)`/`setLiveMode('canvas')`/audio-volume-0 commands, then removed from the registry | Not automated here |
| TC-PLY-043 | — | Registered player | `getVideoWidth/Height/CodecType(channelId, elementId)` | Returns the underlying `StreamPlayer`'s reported values | Not automated here |

## 5. Player — `legacyHostInterface` contract

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-PLY-050 | Design §2.6 | Mocked `StreamManagerHandle`/legacy host-framework services | `createRTSPOverWebSocketStreamInterface(deps)`, call `init`, `changeStreamInfo`, `controlWorker`, `destroyPlayer` | Each call forwards to the corresponding mocked `StreamManager` method with correctly-shaped arguments | Not automated here |
| TC-PLY-051 | Design §2.6 | Mocked `RTSPOverWebSocketStreamInterface`, jQuery stub (`test-support/jqueryStub.ts`) | `createRTSPOverWebSocketStreamDirective(deps)`, exercise `link`/scope wiring | Directive definition object has `restrict: 'E'`, correct `scope` bindings, and wires `$on('$destroy', ...)` to `destroyPlayer` | Not automated here |

## 6. Server — REST API `/api/youtube`

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-SRV-001 | REQ-SRV-001 | Server running | `GET /api/youtube/probe` (no `url` param) | `400` with an `error` message | Manual |
| TC-SRV-002 | REQ-SRV-001 | Server running, `yt-dlp` installed | `GET /api/youtube/probe?url=<valid YouTube URL>` | `200` with `title`, `durationSec`, `maxHeight`, `availableResolutions`, source codec lists | Manual |
| TC-SRV-003 | REQ-SRV-001 | Server running | `GET /api/youtube/probe?url=<unreachable/invalid URL>` | `502` with an `error` message describing the `yt-dlp` failure | Manual |

## 7. Server — REST API `/api/capabilities`

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-SRV-010 | REQ-SRV-020 | Server running, `ffmpeg` installed | `GET /api/capabilities` | `200` with the full resolution ladder and, for every codec, `available`/`ffmpegEncoder`/`reason` | Manual |
| TC-SRV-011 | REQ-SRV-020 | `ffmpeg` NOT on `PATH` | `GET /api/capabilities` | `200` with every codec `available: false` (server does not crash) | Manual |

## 8. Server — REST API `/api/sessions`

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-SRV-020 | REQ-SRV-010 | Server running | `POST /api/sessions` with a missing `youtubeUrl` | `400`, descriptive `error` | Manual |
| TC-SRV-021 | REQ-SRV-010 | — | `POST /api/sessions` with `resolutionHeight: 999` (off-ladder) | `400` | Manual |
| TC-SRV-022 | REQ-SRV-010 | — | `POST /api/sessions` with `audioBitrateKbps: 0` | `400` | Manual |
| TC-SRV-022a | REQ-SRV-010 | — | `POST /api/sessions` with `username: "tester", password: ""` (one empty, one not) | `400`, error names both fields | Manual — verified 2026-08-25 |
| TC-SRV-022b | REQ-SRV-010, REQ-SRV-043a | — | `POST /api/sessions` with `username: "", password: ""` | `201`; created session's `request.username` is `""` | Manual — verified 2026-08-25 |
| TC-SRV-022c | REQ-SRV-010 | — | `POST /api/sessions` with `digestAlgorithm: "AES-256"` (unrecognized) | `400`, error names `digestAlgorithm` | Manual — verified 2026-09-07 |
| TC-SRV-022d | REQ-SRV-010, REQ-SRV-043 | — | `POST /api/sessions` with `digestAlgorithm: "SHA-256"` and non-empty `username`/`password` | `201`; created session's `request.digestAlgorithm` is `"SHA-256"`; a subsequent RTSP connection on that session's channel gets challenged with an unquoted `algorithm=SHA-256` and authenticates successfully with a SHA-256-computed response | Manual — verified 2026-09-07 (see MEMORY.md for the full player-side trace) |
| TC-SRV-023 | REQ-SRV-012 | Requested `videoCodec` unsupported by installed `ffmpeg` | `POST /api/sessions` with that codec | `422`, message references `GET /api/capabilities` | Manual |
| TC-SRV-024 | REQ-SRV-013 | Valid body, unreachable `youtubeUrl` | `POST /api/sessions` | `502` | Manual |
| TC-SRV-025 | REQ-SRV-014 | Fully valid body | `POST /api/sessions` | `201`, body has `status: "starting"`, no `password` field; session later transitions to `live` (poll `GET /api/sessions/:id`) | Manual |
| TC-SRV-026 | REQ-SRV-011 | An active session already on channel `N` | `POST /api/sessions` with `channel: N` | `409 Conflict` | Manual |
| TC-SRV-027 | REQ-SRV-011 | A `stopped`/`failed` session on channel `N` | `POST /api/sessions` with `channel: N` | `201` — old session silently replaced, no conflict | Manual |
| TC-SRV-028 | REQ-SRV-015 | Unknown session id | `GET /api/sessions/does-not-exist` | `404` | Manual |
| TC-SRV-029 | REQ-SRV-016 | Live session exists | `DELETE /api/sessions/:id` | `204`; session no longer in `GET /api/sessions`; its `ffmpeg`/`yt-dlp` processes are terminated (verify via `ps`) | Manual |
| TC-SRV-030 | REQ-SRV-016 | Unknown session id | `DELETE /api/sessions/does-not-exist` | `404` | Manual |
| TC-SRV-017 | REQ-SRV-017 | — | `npm run test:server`; `npm run test:e2e` | `test:pattern` is accepted, other schemes are not; the probe needs no `yt-dlp`; the session becomes `live` and plays | Auto |

## 9. Server — transcode session lifecycle

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-SRV-040 | REQ-SRV-030 | Valid session created | Wait, poll `GET /api/sessions/:id` | `status` transitions `starting → live` once `ffmpeg` reports its first `frame=` | Manual |
| TC-SRV-041 | REQ-SRV-031 | MediaMTX NOT running | Create a session | `status` becomes `failed` within ~20s, `error` mentions connection failure/no output | Manual |
| TC-SRV-042 | REQ-SRV-032 | Live session | Kill the session's `ffmpeg` process externally (`kill <pid>`) | `status` becomes `failed` (non-zero/signal exit) | Manual |
| TC-SRV-043 | REQ-SRV-035 | — | Create a G.726 session with `audioBitrateKbps: 100` (unsupported rate) | Session still reaches `live`; encoder actually runs at 40 kbps (nearest supported) | Manual |
| TC-SRV-044 | REQ-SRV-036 | `~/.deno/bin/deno` present, bgutil-ytdlp-pot-provider reachable at `127.0.0.1:4416` | Create a session for a modern YouTube video at 1080p | Server log shows `player_client=mweb (deno + PO Token provider both available)`; session reaches `live` | Manual — verified 2026-08-25 (`dQw4w9WgXcQ`, `9bZkp7q19f0`) |
| TC-SRV-045 | REQ-SRV-036 | PO Token provider stopped (or deno absent) | Create a session | Server log shows `player_client=default (...)`, no `--extractor-args` in the logged `yt-dlp` command — NOT forced to `mweb` | Manual — verified 2026-08-25 |

## 10. Server — RTSP-over-WebSocket bridge

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-SRV-050 | REQ-SRV-041 | Bridge reachable | Open a WS to `/StreamingServer`, send a non-RTSP first message | Connection closes with code `1002` | Manual |
| TC-SRV-051 | REQ-SRV-042 | — | Send a valid RTSP request whose URI has no numeric channel segment | Connection closes with code `1008` | Manual |
| TC-SRV-052 | REQ-SRV-042 | No session on channel 5 | Send a request URI targeting channel 5 | Server sends `404`, then closes with `1008` | Manual |
| TC-SRV-053 | REQ-SRV-043 | Live session on channel `N` with known credentials | Send a request with no `Authorization` header | `401` + `WWW-Authenticate: Digest` with a nonce | Manual |
| TC-SRV-053a | REQ-SRV-043a | Session on channel `N` created with `username`/`password` both `""` | Send a request with no `Authorization` header | No `401` — bridge proceeds straight to the post-auth flow (`waitForLive`/relay) on the first message | Manual |
| TC-SRV-054 | REQ-SRV-043 | — | Retry with wrong password | `401` again with a **new** nonce | Manual |
| TC-SRV-055 | REQ-SRV-044 | — | Fail auth 4 times in a row | Connection closes with code `1008` after the 3rd failed attempt | Manual |
| TC-SRV-056 | REQ-SRV-045 | Session created but not yet `live` | Connect and authenticate immediately | Bridge waits (does not error immediately); if still not live after 15s, closes with `1011` | Manual |
| TC-SRV-057 | REQ-SRV-045, 046 | Session `live` | Authenticate correctly | Bridge connects to MediaMTX and begins relaying `DESCRIBE`/`SETUP`/`PLAY` responses and RTP frames | Manual — also exercised end-to-end by TC-PLY-022 |
| TC-SRV-058 | REQ-SRV-050..052 | `live` H.264 session, fresh viewer connects mid-GOP | Connect a raw WS client, `SETUP`+`PLAY` the video track, capture the first few interleaved frames on that channel | No frame is delivered until one containing an IDR NAL (verify via NAL type byte); frames are otherwise relayed unmodified | Manual (or `keyframeGate.ts` unit-level assertions if run directly) |
| TC-SRV-059 | REQ-SRV-051 | Contrived: video source that never produces a keyframe in time (or a delayed encoder start) | Connect and `SETUP`+`PLAY` | After ~4s, frames begin flowing even without a confirmed IDR (fail-open) | Manual |
| TC-SRV-060 | REQ-SRV-053 | `live` MJPEG session | Connect and play | All frames relay immediately — no gating delay | Manual |

## 11. Server — startup / transport

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-SRV-070 | REQ-SRV-060 | — | `npm run start:server:http` | Server starts HTTP-only; `http://127.0.0.1:4000/health` returns `{ok:true}`; no HTTPS listener | Manual |
| TC-SRV-071 | REQ-SRV-060 | — | `npm run start:server:https` | Server starts HTTPS-only on 4001 | Manual |
| TC-SRV-072 | REQ-SRV-061 | TLS cert/key files deleted/missing | `npm run start:server:https` | Process exits with code 1 and a clear error naming the missing paths | Manual |
| TC-SRV-073 | REQ-SRV-062 | MediaMTX not running | Start the server (either mode) | Server still starts and serves `/health`/REST API; logs a MediaMTX-unreachable warning | Manual |
| TC-SRV-064 | REQ-SRV-064 | `RTSP_WS_HOST=127.0.0.1` | Start the server, connect from another computer | Refused; `http://127.0.0.1:4000/health` answers | Manual |
| TC-SRV-018 | REQ-SRV-018, 021 | Key, folder and camera set | List, probe and play a file and a camera; ask for paths outside the folder, links, unknown names | Listed ones play; all others `400`; no password in answers or in the log | Auto — `stage5.test.ts`, `npm run test:e2e` |
| TC-SRV-019 | REQ-SRV-019 | 4 s clip with `repeat` | Watch longer than twice its length; the same as a YouTube video (stand-in for `yt-dlp`) | File: no reconnect. Video: the player connects again and plays | Auto — `npm run test:e2e` |
| TC-SRV-022 | REQ-SRV-022 | `RTSP_WS_API_KEY` set | Requests without, with a wrong and with the right key | `401`, `401`, answer; `/health` always answers | Auto — `stage5.test.ts`, `npm run test:e2e` |
| TC-SRV-037 | REQ-SRV-037 | Running and finished sessions | Time passes | Only the old finished one is removed | Auto — `stage5.test.ts` |
| TC-SRV-048 | REQ-SRV-048 | A viewer that stops reading while 36 MB arrive | Read again | Never more than the limit plus one piece waits; the next picture is a key frame | Auto — `stage5.test.ts` |
| TC-SRV-065 | REQ-SRV-065 | Windows | `test:scripts`; start, `scripts/smoke.mjs`, stop | Video arrives; no process and no open port is left | Auto — GitHub, pull requests |
| TC-SRV-066 | REQ-SRV-066 | Docker | Build, run, `scripts/smoke.mjs`, stop | Video arrives; not root; stops within 8 s | Auto — GitHub, pull requests |
| TC-SRV-074 | REQ-SRV-070 | Session data present | Inspect any `PublicSession` returned by the REST API | No `password` field anywhere in the JSON | Auto-adjacent (grep the response); also implied by TC-SRV-025/028 |

## 12. End-to-end (Player + Server)

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-E2E-001 | README "Live session in detail" | Server running, all external tools installed | Follow the full flow: probe → create session → wait for `live` → open Player tab with matching channel/credentials → connect → play | Video renders in-browser within the bridge's liveness window; audio plays if not muted; statistics overlay updates | Manual — primary demo-page smoke test, see test-script §3 |
| TC-E2E-004 | REQ-PLY-157, REQ-SRV-017 | `npm run build:player && npm run build:server`; ffmpeg, MediaMTX, Chrome | `npm run test:e2e` | The test pattern plays in `<video>` and in `<canvas>`; the server goes away: waits of 0, 1, 2, 4 s; it comes back: plays again; `stop()` ends it; gives up after `reconnectMaxAttempts` | Auto, on every pull request |
| TC-E2E-002 | REQ-SRV-016, REQ-PLY-042 | Playing per TC-E2E-001 | `DELETE` the session while the Player is still connected | Player's WebSocket closes (backend socket closes -> `ws.close()`); Player surfaces a `close`/`error` event | Manual |
| TC-E2E-003 | Demo page Test tab | Built `dist/` | Open the demo page's **Test** tab | All 37 in-browser contract cases report pass. | Manual — see test-script §4 |

## 13. Player — ONVIF metadata overlay

| ID | Requirement | Preconditions | Steps | Expected result | Coverage |
| --- | --- | --- | --- | --- | --- |
| TC-PLY-110 | REQ-PLY-110 | — | Call `parseOnvifVideoAnalyticsFrame(json)` with a real ONVIF `VideoAnalytics` sample (`tt:Frame` with one `tt:Object`) | Returns `{ utcTime, objects: [{ objectId, classCandidates: [{ type, likelihood }], ... }] }` matching the source XML | Auto — `util/onvifMetadata.test.ts` |
| TC-PLY-111 | REQ-PLY-110 | — | Call `parseOnvifVideoAnalyticsFrame(json)` with non-`VideoAnalytics` metadata JSON (e.g. a different ONVIF topic) or malformed input | Returns `null`, does not throw | Auto |
| TC-PLY-112 | REQ-PLY-112 | Real device capture with a non-identity `tt:Transformation` present, `BoundingBox`/`CenterOfGravity` already in intrinsic pixel space (2048x1536 Wisenet/Samsung camera — see `MEMORY.md`) | Parse, inspect `objects[0].boundingBox`/`centerOfGravity` | `Transformation` is NOT applied; resulting coordinates equal the raw reported values unchanged | Auto — `util/onvifMetadata.test.ts`'s real-device-capture test |
| TC-PLY-113 | REQ-PLY-111, REQ-PLY-113 | Overlay mounted, video intrinsic size 1920x1080, container box 1920x1080 (no letterbox) | `OnvifOverlay.render()` with one object with a `boundingBox` | A `<div class="onvif-overlay-box">` appears at the exact mapped pixel position/size; a `<div class="onvif-overlay-label">` sits just above its top edge | Both — `OnvifOverlay.test.ts` (jsdom, exact math) + Playwright synthetic harness (real visual confirmation) |
| TC-PLY-114 | REQ-PLY-111 | Overlay mounted, video intrinsic size 1920x1080, container box 800x800 (letterboxed both axes) | `OnvifOverlay.render()` with a known bounding box | Rendered box `<div>`'s position/size accounts for the letterbox offset — verified against the same `object-fit: contain` containment math the video element itself uses | Both — `OnvifOverlay.test.ts` + Playwright |
| TC-PLY-115 | REQ-PLY-114 | — | `render()` with objects of different class types (e.g. `Human`, `Fire`, an unrecognized type) | Each box `<div>`'s border color matches `onvifEventColors.ts`'s palette; the unrecognized type gets the defined fallback color | Auto — `onvifEventColors.test.ts` |
| TC-PLY-116 | REQ-PLY-115 | Fresh connection, no `meta` event received yet | Open the context menu | "ONVIF Event" toggle row IS present (no longer hidden), status dot shows "Waiting for ONVIF metadata" via its `title`, toggle is Off by default and still clickable | Manual |
| TC-PLY-117 | REQ-PLY-115 | A `meta` event carrying `VideoAnalytics` data has been received | Open the context menu | "ONVIF Event" toggle row is present, status dot shows "Receiving ONVIF metadata" (`.active` class set), toggle in the Off (hidden) position by default | Manual |
| TC-PLY-118 | REQ-PLY-115 | As TC-PLY-117, overlay objects currently rendered | Click the toggle to On, then back to Off | Overlay becomes visible then hidden again; toggle visual state (`createSwitch`'s controller) matches each click | Manual |
| TC-PLY-119 | REQ-PLY-116 | — | `createSwitch({ initialValue: false, onChange })` | Returns `{ element, getValue, setValue, destroy }`; `element` contains track+thumb structure; `getValue()` reflects `initialValue`; a simulated click fires `onChange` and flips `getValue()` | Auto — `components/ui/switch/Switch.test.ts` (jsdom) |
| TC-PLY-120 | REQ-PLY-117 | Overlay visible (`setVisible(true)`) | Call `setSuppressed(true)`, then `setSuppressed(false)` | Overlay is force-hidden while suppressed; on `setSuppressed(false)` it becomes visible again on its own (no `setVisible()` re-call needed) — and a user preference of `setVisible(false)` stays hidden through the same suppress/unsuppress cycle | Auto — `OnvifOverlay.test.ts` |
| TC-PLY-121 | REQ-PLY-117 | Native `controls` on, "ONVIF Event" toggle On, overlay currently drawing at least one box near the bottom of the video | Observe the native controls bar, including its overflow "more options" popup if the bar is narrow enough to show one | The controls bar (and its "more options" popup, if opened) remain fully visible/clickable — not covered by the overlay | Manual |
| TC-PLY-122 | REQ-PLY-118 | Context menu open | Hover the "Audio" row | An "On/Off"/"Volume" flyout submenu appears to the right of the row; clicking its mute toggle/volume dots behaves exactly as the previous flat-row layout did (`applyAudioMenuState()` unchanged) | Manual |
| TC-PLY-123 | REQ-PLY-130 | Context menu open, channel's `earlyFireDetection` is falsy (or unset) | Hover the "Onvif Event" row | A flyout submenu appears containing "Object Detection" (Show/Hide, same overlay/status dot the old flat "ONVIF Event" row had) and "Motion Detection"; "Smoke"/"Fire"/"Early Fire Detection" rows are present in the DOM but hidden (`display:none`) | Manual |
| TC-PLY-124 | REQ-PLY-130 | Context menu open, channel's `earlyFireDetection` is `true` | Hover the "Onvif Event" row | The same flyout submenu now shows "Smoke"/"Fire"/"Early Fire Detection" instead, plus "Motion Detection"; "Object Detection" is hidden (`display:none`), not removed | Manual |
| TC-PLY-125 | REQ-PLY-131 | — | Call `parseOnvifMotionDetectionEvents(json)` with a real capture of `tns1:VideoAnalytics/tnssamsung:MotionDetection` (`tt:Data`'s `Motion="1"` SimpleItem) and of the standard `tns1:VideoSource/MotionAlarm` (`tt:Data`'s `State="true"` SimpleItem), each with a `tt:Key/tt:SimpleItemDescription` Name="Window" Value | Both return `[{ utcTime, videoSourceToken, windowIndex, active: true }]` with the correct `windowIndex`; the `Motion="0"`/`State="false"` variants of each return `active: false` | Auto — `util/onvifMetadata.test.ts` |
| TC-PLY-126 | REQ-PLY-131 | "Motion Detection" Show is On, no window currently active | Send a Motion Detection event for window index 0 with `active: true`, then a second for window index 1 with `active: true`, then an inactive event for window index 0 | After the first two events: labels "Motion Detection 1" and "Motion Detection 2" both appear at the bottom of the rendered video. After the third event: "Motion Detection 1" disappears immediately (not after a delay); "Motion Detection 2" remains | Manual |
| TC-PLY-127 | REQ-PLY-131 | "Motion Detection" Show is On, one window active, video letterboxed (container aspect ratio differs from intrinsic) | Observe the bottom label position | Tracks the actual rendered (letterboxed) video rect, not the full host element box — the label sits just inside the video's own bottom edge, not the container's | Manual |
| TC-PLY-128 | REQ-PLY-131 | "Motion Detection" Show is On | Click Hide, or call `stop()` | Bottom labels (and, since REQ-PLY-136, ROI boxes) are removed immediately; the switch itself visually resets to Off (`setValue(false)`, no `onChange` re-fire) | Manual |
| TC-PLY-129 | REQ-PLY-136 | Channel's `attributes.cgi` does NOT report `VA.MotionDetection` (or reports it `false`) | Open the context menu, hover "Onvif Event" | "Motion Detection" row is hidden (`display:none`), not removed — same shape as "Object Detection"'s own `earlyFireDetection`-based hiding | Manual |
| TC-PLY-130 | REQ-PLY-136/137 | Channel's `attributes.cgi` reports `VA.MotionDetection: true`, "Motion Detection" Show is On, ROI catalog `[{roiIndex: 1, coordinates: [...]}, {roiIndex: 2, coordinates: [...]}]` set via `motionDetectionRois`, no window currently active | Observe the video | Two static neutral-gray-filled (`rgba(148,163,184,0.35)`) shapes appear, one per configured ROI, each labeled `"ROI 1"`/`"ROI 2"` and clipped (`clip-path`) to the exact `coordinates` polygon (not just its bounding rectangle), mapped the same `object-fit: contain` way as Early Fire Detection's rule boxes — neither is blinking | Manual |
| TC-PLY-131 | REQ-PLY-136/137 | Same ROI catalog as TC-PLY-130, "Motion Detection" Show is On | Send a Motion Detection event for window index 0 (`active: true`) | Only the shape labeled `"ROI 1"` (`roiIndex === 0 + 1`) starts blinking (`.active` class, `onvif-motion-detection-blink` `@keyframes` now varying `background-color`); `"ROI 2"` stays static gray. The bottom "Motion Detection 1" label (REQ-PLY-131) also still appears, unchanged | Auto (index-matching math) — `OnvifOverlay.test.ts`; visual blink — Manual |
| TC-PLY-132 | REQ-PLY-136/137 | Same as TC-PLY-131, window index 0 then turns inactive | Send an inactive event for window index 0 | `"ROI 1"`'s shape immediately stops blinking (`.active` class removed) and reverts to the static neutral-gray fill; the shape itself is NOT removed (the static ROI catalog keeps drawing) | Manual |
| TC-PLY-133 | REQ-PLY-136 | A window index with no matching `roiIndex` in the current catalog (e.g. window index 5, catalog has only `roiIndex` 1-2) becomes active | Send that Motion Detection event | No shape blinks (none matches `roiIndex === 6`); no error is thrown; the bottom "Motion Detection 6" label (REQ-PLY-131) still appears independently | Manual |
| TC-PLY-134 | REQ-PLY-137 | ROI catalog contains a non-axis-aligned (rotated) quadrilateral ROI — e.g. the real capture `{roiIndex: 2, coordinates: [{x:350,y:126},{x:553,y:153},{x:537,y:446},{x:90,y:478}]}` — "Motion Detection" Show is On, `motionDetectionRoiType` is `'Polygon'` (or not set at all, the default) | Observe the video | The filled shape traces the actual rotated quadrilateral, not a rectangle spanning its bounding box (`x:[90,553]`, `y:[126,478]`) — the box element's own `left`/`top`/`width`/`height` still equal that bounding rectangle, but `clip-path`'s polygon points (normalized to percentages of that rectangle) mean only the true quadrilateral's area paints | Auto (bounding rect + clip-path assertions) — `OnvifOverlay.test.ts` |
| TC-PLY-135 | REQ-PLY-138/139 | Channel's `attributes.cgi` reports `Eventsource/Support/ROIType` as `"Rectangle"` (or the attribute is absent entirely), ROI catalog has a two-point `{roiIndex: 1, coordinates: [{x:10,y:20},{x:110,y:220}]}` (`[topLeft, bottomRight]`), "Motion Detection" Show is On | Observe the video | A bordered box appears at exactly `left:10px; top:20px; width:100px; height:200px` with a transparent (empty) interior — no `clip-path` is applied (`box.style.clipPath` is empty/`none`), the `onvif-motion-detection-roi-rect` class is present | Auto — `OnvifOverlay.test.ts` |
| TC-PLY-136 | REQ-PLY-138 | Same as TC-PLY-135, but `motionDetectionRoiType` is `'Polygon'` (or not set — the library's own default) with the exact same two-point ROI | Observe the video | Falls back to the same bordered/hollow rectangle anyway (fewer than 3 points can't form a valid ring `clip-path`) — same visible result as TC-PLY-135, not a rendering failure | Auto — `OnvifOverlay.test.ts` (asserted via the `mapped.length < 3` branch) |
| TC-PLY-137 | REQ-PLY-139 | `motionDetectionRoiType` is `'Polygon'`, ROI catalog has the real rotated-quadrilateral ROI 2 capture (`{x:350,y:126},{x:553,y:153},{x:537,y:446},{x:90,y:478}`), "Motion Detection" Show is On | Observe the video | Only a thin ring traces the polygon's own outline (`box.style.clipPath` is a `path(evenodd, "M <outer> Z M <inner> Z")` with exactly two subpaths, the `onvif-motion-detection-roi-ring` class is present) — the polygon's *interior* is transparent, the video underneath is fully visible through it | Auto — `OnvifOverlay.test.ts` |
| TC-PLY-138 | REQ-PLY-139 | Same ROI/mode as TC-PLY-137, window index matching that ROI's `roiIndex - 1` becomes active, then inactive | Observe the ring | While active: only the thin ring blinks (`background-color` alternating red/gray via `.onvif-motion-detection-roi-ring.active`'s `onvif-motion-detection-fill-blink` animation) — the interior stays transparent throughout, never fills in. Once inactive: the ring reverts to its static neutral-gray fill immediately | Manual (blink timing/visual) |
| TC-PLY-139 | REQ-PLY-139 | Two windows are simultaneously active (e.g. window index 0 and 1, both with matching ROIs in the catalog), "Motion Detection" Show is On | Send an inactive Motion Detection event on either topic (`tns1:VideoAnalytics/tnssamsung:MotionDetection`'s `Motion="0"` or `tns1:VideoSource/MotionAlarm`'s `State="false"`) with `tt:Key` entirely absent — the real device capture shape | Observe the video and bottom labels | BOTH windows' "Motion Detection N" labels disappear and BOTH matching ROIs stop blinking immediately — not just one — since there is no `Window` index in the event to say which one specifically stopped | Auto (parser + merge logic) — `onvifMetadata.test.ts`/`OnvifOverlay.test.ts` |
| TC-PLY-140 | REQ-PLY-139 | — | Call `parseOnvifMotionDetectionEvents(json)` with the real verbatim inactive-condition capture (`tt:Data`'s `Motion="0"`, no `tt:Key` at all) for both topic shapes | Returns `[{ utcTime, videoSourceToken, windowIndex: undefined, active: false }]` for each — the event is NOT dropped despite the missing `Window` index | Auto — `util/onvifMetadata.test.ts` |
| TC-PLY-141b | REQ-PLY-139 | — | Call `parseOnvifMotionDetectionEvents(json)` with an inactive-condition capture that DOES include `tt:Key`/`Window` (e.g. `Window="2"`/`Window="5"`, confirmed live) | Returns `{ windowIndex: 2 or 5, active: false }` — the specific window is kept, not treated as the `undefined` "clear everything" case TC-PLY-140 covers | Auto — `util/onvifMetadata.test.ts` |
| TC-PLY-142b | REQ-PLY-144 | "Motion Detection" Show is On, then turned Off, then back On again | Observe the `'motiondetectionshow'` DOM event on the `<rtsp-over-websocket>` element | Fires with `{channel, visible: true}` on the first On, `{channel, visible: false}` on Off, and `{channel, visible: true}` again on the second On — the consuming page re-fetches `getMotionDetectionConfig()` and re-sets `motionDetectionRois` on every `visible: true` occurrence, not just the first | Manual |
| TC-PLY-143b | REQ-PLY-146 | `motionDetectionRoiType` is `'Rectangle'`, "Motion Detection" Show is On, window active | Inspect the ROI box's computed style | `border-width` is `2px` (was `4px`), `border-radius` is `6px`, `border-color`/`box-shadow` use the cyan accent (`#22D3EE`) at rest and the red accent (`#EF4444`) while `.active`'s `onvif-motion-detection-border-blink` animation runs — `clip-path` is still empty, same as TC-PLY-135/136 (rendering technique unchanged) | Auto — `OnvifOverlay.test.ts` (class/constant assertions) + Manual (visual glow/color) |
| TC-PLY-144b | REQ-PLY-146 | `motionDetectionRoiType` is `'Polygon'`, same ROI 2 capture as TC-PLY-137, window active then inactive | Inspect the ring box and its bottom label | The ring's `clip-path` is still the same two-subpath evenodd `path(...)` as TC-PLY-137 (inset now computed from the reduced 2px `MOTION_DETECTION_ROI_BORDER_WIDTH_PX`); `filter: drop-shadow(...)` is present instead of `box-shadow`; while active the ring pulses cyan→red via `ease-in-out` (not the old hard `step-start` two-stop flicker); the ROI's bottom label also gains the `.active` class and its `::before` status dot switches from cyan to red in step with the ring, reverting once inactive | Auto — `OnvifOverlay.test.ts` (clip-path/class assertions) + Manual (visual glow/pulse/dot color) |
| TC-PLY-145b | REQ-PLY-147 | An ROI's mapped bounding box has `minY` below `LABEL_MIN_TOP_MARGIN_PX` (e.g. `top: 0`, an ROI positioned at the very top of the frame), "Motion Detection" Show is On | Inspect the "ROI N" label's computed style | `label.style.transform` is `'translateY(0)'` (was `'translateY(-100%)'`) — the label sits just below/overlapping the box's own top edge, staying fully inside the visible video instead of being pushed above the overlay container's own top edge | Auto — `OnvifOverlay.test.ts` |
| TC-PLY-146b | REQ-PLY-147 | Same as TC-PLY-145b, but the ROI's `minY` is well past `LABEL_MIN_TOP_MARGIN_PX` (e.g. the real ROI 2 capture, `top: 126`) | Inspect the "ROI N" label's computed style | `label.style.transform` is `'translateY(-100%)'` — unchanged from before REQ-PLY-147 when there's already enough room above the box | Auto — `OnvifOverlay.test.ts` |
| TC-PLY-149a | REQ-PLY-149 | jsdom; two players; `document.fullscreenElement` stubbed | Read `fullscreen` with neither, then with the first as the fullscreen element | `false`, then `true` for the first and `false` for the second. |
| TC-PLY-149b | REQ-PLY-149 | jsdom; one player with a stubbed `requestFullscreen` | Set `fullscreen = true`; mark it fullscreen; set `true` again; set `false` | One `requestFullscreen()`; no exit on the second `true`; one `exitFullscreen()` on `false`. |
| TC-PLY-149c | REQ-PLY-149 | jsdom; two players listening for `changefullscreen` | First player enters, then leaves (`fullscreenchange`) | First sees `[true, false]`; second sees nothing. |
| TC-PLY-149d | REQ-PLY-149 | jsdom; one player, nothing focused | `keyup` Escape, then F11 on `document` | No request, no exit. |
| TC-PLY-149e | REQ-PLY-149 | jsdom; the player is the fullscreen element | `keyup` F11 on `document` | One `exitFullscreen()`. `util/fullscreen.test.ts` covers the key rules (editable targets, `defaultPrevented`, focus) with plain objects. |
| TC-PLY-150 | REQ-PLY-150 | jsdom; one player with a stub transport and `GMT = 9` | Timestamp 16:48:15; `stop()`; set `startTime` 18:36:32; timestamp 16:48:16 (late frame); clear the suspension (as `play()` does); timestamp 18:36:33 | After the late frame `_localTimestamp` stays `null`, `currentTimestamp` equals `startTime`, no `timestamp` event; after the suspension is cleared both update and one event is dispatched. Without the fix `_localTimestamp` becomes 01:48:16 local. |
| TC-PLY-151 | REQ-PLY-151 | `VideoTagPlayer` timing fields only; first video frame at a fixed UTC time | First audio frame 29 s before, 30 s after, 650 ms after and 100 ms before it in Live; 29 s before it in Playback | 29 s and 30 s: audio starts at the video position and the next frame is accepted. 650 ms: placed by the clock. 100 ms before: skipped, as before. Playback: unchanged. `video/player/video/VideoTagPlayer.audioClock.test.ts`. |
| TC-PLY-169 | REQ-PLY-169 | `NativeVideoDecoder.test.ts`; `npm run test:e2e`: 30 pictures per second with both decoders, and the way from one to the other (Chrome without H.265). Manual: a graphics card; a camera with H.265 |
| TC-PLY-170 | REQ-PLY-170 | `npm run test:e2e`: 1.5 s, then 0.5 s, within 0.3 s |
| TC-PLY-171, 172 | REQ-PLY-171, 172 | `visibility.test.ts`; `npm run test:e2e`. Manual: a camera with two profiles |
| TC-PLY-174 | REQ-PLY-174 | `VideoTagPlayer.audioFormat.test.ts`. By hand: 65 starts in a row with the processor busy; before, 2 of 13 stood still for 1.5 to 2 s |
| TC-PLY-173 | REQ-PLY-173 | `npm run test:e2e` in a Chrome whose `MediaSource` is renamed. Manual: an iPhone |
| TC-PLY-165, 166, 168 | REQ-PLY-165, 166, 168 | `recording/recording.test.ts`: sample times, B-frames, a clock that is set, files, gaps, limits, events. `npm run test:e2e`: ffmpeg reads recordings of H.264 (video and canvas), H.265 and VP9 without an error, with every picture. Manual: a real ONVIF event; AV1 |
| TC-PLY-167 | REQ-PLY-167 | `npm run test:e2e`: rate, size and content, in both renderers |
| TC-PLY-160, 163 | REQ-PLY-160, 163 | `RTSPOverWebSocket.stage2.test.ts`; `npm run test:e2e` presses P and M |
| TC-PLY-161 | REQ-PLY-161 | `npm run test:e2e`: an unknown speaker is refused. Manual: two real speakers, in both renderers |
| TC-PLY-162 | REQ-PLY-162 | `npm run test:e2e` |
| TC-PLY-164 | REQ-PLY-164 | `npm run test:e2e`: a box is in the picture at its place, in both renderers, with bars beside the video; not without `overlay` |
| TC-PLY-159 | REQ-PLY-159 | `mp4Generator.test.ts`: the flag of each sample, and unchanged segments for the other codecs; `npm run test:e2e` plays VP9 with sound in a `<video>`. AV1 is not played by a test: ffmpeg before 9.0 cannot send it |
| TC-PLY-158 | REQ-PLY-158 | `MediaRouter.type.test.ts`; `npm run test:e2e` plays VP8, VP9 and MJPEG in a `<video>` and in a `<canvas>` |
| TC-PLY-157 | REQ-PLY-157 | `RTSPOverWebSocket.reconnect.test.ts`: the waits and their limit; a stream that worked starts the count again, one that broke at once does not; giving up; `stop()`, `play()` and a discarded player during a wait, and from a listener; the settings |
| TC-PLY-156 | REQ-PLY-156 | `RTSPOverWebSocket.received.test.ts`: one event for each second with received data or none; nothing without numbers; the panel's total |
| TC-PLY-155 | REQ-PLY-155 | `VideoTagPlayer.decodeClock.test.ts`: an hour of pictures 33 or 67 ms apart (offset stays under 0.4 s; 29.7 s without the fix) with unchanged presentation times; even pictures; a gap; reordered pictures; a clock that jumps by an hour |
| TC-PLY-154 | REQ-PLY-154 | `VideoTagPlayer.mediaCallback.test.ts`: the picture after `setMediaCallback(callback)` is encoded as a key frame, the ones after it are not; `null` asks for none |
| TC-PLY-153 | REQ-PLY-153 | `VideoTagPlayer.mediaCallback.test.ts`: samples with times, durations and key frames as in the segment; a late callback gets the init segment, `null` ends it; a callback that throws and a full queue disturb nothing; the router passes it to the running player |
| TC-PLY-152 | REQ-PLY-152 | The SPS of a real camera (one reference frame, VUI without `bitstream_restriction`) and SPSs built in the test | Change the SPS alone, inside a sample and through `VideoTagPlayer`; also an SPS without VUI, with the information, with two reference frames, cut at every length, and an H.265 frame | The first two get `max_num_reorder_frames = 0` with size and codec string unchanged; NAL length and sample size follow; all others are returned unchanged. `util/h264NoReorder.test.ts`, `video/player/video/VideoTagPlayer.noReorder.test.ts`. |
| TC-PLY-175 | REQ-PLY-175 | `RTSPOverWebSocket.access.test.ts`: tags, placeholders, nearest `lang`, a change, a shadow root, a row in Korean; `npm run test:e2e`. The translations were not read by native speakers |
| TC-PLY-176 | REQ-PLY-176 | `RTSPOverWebSocket.access.test.ts`; `npm run test:e2e`: menu with keys, announcements. By hand: axe-core without findings on the open menu. Manual: a real screen reader |
| TC-PLY-177 | REQ-PLY-177 | `playbackGroup.test.ts`: late, fast, gap, end, pause, seek, backwards, refusal. `npm run test:e2e:playback`: three players in Chrome, one 2.5 s late, one 4 % fast: at most 0.8 s apart. Manual: a real device with several channels and recordings |
| TC-PLY-178 | REQ-PLY-178 | `RTSPOverWebSocket.observe.test.ts` |
| TC-PLY-179 | REQ-PLY-179 | `diagnostics.test.ts`: secrets, keep-alive, limits; `npm run test:e2e:playback`: the report of a stalled stream, no secrets, the file |
| TC-PLY-180 | REQ-PLY-180 | `stallDetector.test.ts`; `npm run test:e2e:playback`: a stream that only sends pieces of a picture starts again and plays |
| TC-PLY-181 | REQ-PLY-181 | `RTSPOverWebSocket.observe.test.ts` |
| TC-PLY-182 | M-39 | `node scripts/soak.mjs 60`, by hand before a release with changes in decoding or buffers: heap, process, delay, pictures, elements |
| TC-PLY-183 | M-42 | `rtspUrl.test.ts`: addresses as 1.1.34 made them |
| TC-PLY-184 | M-43 | `node scripts/bench.mjs`, and with `--player` for the version before, by hand before a release with changes in decoding or drawing |
