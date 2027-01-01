# Roadmap

*Tracked future milestones for `src/player` and `src/server` — confirmed gaps found by reading the
current code, and since 2027-01-01 the staged list of new features (see "Stages"). See [PRD.md](PRD.md)'s "Future milestones" section for
the product-level summary and [README.md](../README.md#milestones) for the original `three.js`
entry this document supersedes as the canonical list.*

**Version:** 1.1.11 · **Author:** Youngho Kim · **Milestone:** — (this document is the milestone tracker itself)

**History**

| Date | Change |
| --- | --- |
| 2027-01-01 | Added "Stages": M-6 to M-36, new features in six stages. Stage 1 is done |
| 2026-09-17 | M-4: fixed a real bug (REQ-PLY-147) reported directly by the user — the Motion Detection ROI "ROI N" label's static `translateY(-100%)` pushed it outside the video's own visible bounds whenever the ROI sat near the top of the frame; now flips below the box's top edge below `LABEL_MIN_TOP_MARGIN_PX` of clearance, reusing REQ-PLY-140's own object-label flip logic |
| 2026-09-17 | M-4: added REQ-PLY-146 — purely cosmetic restyle of the Motion Detection ROI overlay requested directly by the user (thinner rounded border/cyan-red glow palette/`ease-in-out` pulse/status-dot label), no rendering-technique or `wisenet-camera-discovery` change needed |
| 2026-08-26 | Initial version — consolidates the existing README.md milestone plus two newly-confirmed gaps |
| 2026-08-26 | Clarify M-1's Notes (playback itself is confirmed not blocked); add "Documentation conventions" section |
| 2026-09-04 | Add M-4 (ONVIF metadata overlay) |
| 2026-09-04 | Mark M-4 Done — implementation plus a live-reported metadata/resize race-condition fix both verified |
| 2026-09-04 | Add M-5 (per-component `debug` console.log tracing); marked Done, verified end-to-end |
| 2026-09-14 | M-4: added the Temperature context-menu group (Radiometry Min/Max overlay) as a 2026-09-14 addition, flagged not-yet-wired-up end-to-end pending `wisenet-camera-discovery`'s `attributes.cgi` capability parsing |
| 2026-09-15 | M-4: Temperature group wired up end-to-end (`wisenet-camera-discovery`'s `attributes.cgi` parsing confirmed against a real device); fixed a multi-detection-area bug (only the latest `ItemID` ever showed) and added an `AreaName`/`ItemID` label per area |
| 2026-09-15 | M-4: added a "Difference" row (Temperature Difference rule banner) to the Temperature group, requested directly by the user |
| 2026-09-15 | M-4: restructured the "Onvif Event" group to always show (folding the flat toggle in as a renamed "Object Detection" row) and added a "Motion Detection" row/overlay (REQ-PLY-130/131) — fully wired up from the start, no companion `wisenet-camera-discovery` capability parsing needed (unlike Temperature/Early Fire Detection), since Motion Detection isn't capability-gated at all |
| 2026-09-15 | M-4: revised REQ-PLY-131 (REQ-PLY-136) — "Motion Detection" is now capability-gated (`attributes.cgi`'s `VA.MotionDetection`, wired up end-to-end with `wisenet-camera-discovery`'s `device.ts`, FR-8.12), and its whole-video border blink is replaced by a Motion Detection ROI catalog drawn as static boxes, blinking only the specific ROI matching a currently-active window |
| 2026-09-16 | M-4: fixed a real bug (REQ-PLY-137) in the Motion Detection ROI boxes above — a non-axis-aligned ROI polygon (up to `MaxROI` = 8 points) was drawn as its own axis-aligned bounding box, putting it in the wrong place; boxes now `clip-path` to the exact polygon and are filled, not bordered |
| 2026-09-16 | M-4: added REQ-PLY-138 — `attributes.cgi`'s device-wide `ROIType` (`"Polygon"`/`"Rectangle"`) now gates the REQ-PLY-137 `clip-path` fix; a `"Rectangle"`-type ROI's two-point `[topLeft, bottomRight]` `Coordinates` are drawn as a plain rectangle instead (a 2-point `clip-path` polygon is invalid), wired up end-to-end with `wisenet-camera-discovery`'s `device.ts` (FR-8.13) |
| 2026-09-16 | M-4: fixed two real bugs (REQ-PLY-139). Motion Detection ROI boxes are hollow again (a real CSS border for Rectangle-mode, an evenodd `clip-path` ring for Polygon-mode) instead of REQ-PLY-137/138's filled interior, which visibly obscured the video. A `Window`-less inactive Motion Detection event (confirmed live on both topic shapes) now clears every active window instead of being silently dropped, which had left the label/ROI blink stuck on indefinitely. No `wisenet-camera-discovery` change needed for either fix. |
| 2026-09-16 | M-4: added REQ-PLY-144 — the "Motion Detection" switch now dispatches `'motiondetectionshow'` on every toggle (not just once at connect time), re-fetching the ROI catalog each time the overlay is re-shown, wired up end-to-end with `wisenet-camera-discovery`'s `device.ts` (FR-8.14) |
| 2026-12-31 | M-2 done: `three` is removed, not upgraded |

---

## Documentation conventions

Every file under `docs/` (including this one) and `docs/player/` carries a Title (its `#` heading) / Abstract /
Version / Author / History / Milestone header, kept up to date whenever that file is created or edited. The rule
itself lives in [CLAUDE.md](../CLAUDE.md)'s "Documentation headers" section; day-to-day enforcement for
`docs/player/*.md` specifically is in [`.claude/skills/player-docs/SKILL.md`](../.claude/skills/player-docs/SKILL.md).

---

| ID | Area | Milestone | Status | Notes |
| --- | --- | --- | --- | --- |
| M-1 | Player | Allow `AV1`/`VP8`/`VP9` through the `codec` attribute/property validation | Planned | Depacketization (`AV1Session`/`VP8Session`/`VP9Session`, `src/player/mediaSession/videoSession/`), WebCodecs decode (`WebCodecsVideoDecoder`), MSE wiring (`VideoTagPlayer`, incl. `vp09`/`av01` `stsd` entries in `vendor/mp4Generator.js` — see [docs/player/09-mp4-container-generation.md](player/09-mp4-container-generation.md)), and canvas rendering (`CanvasRenderer`, `YUVWebGLCanvas`) are already wired end to end — see [docs/player/03-mediaSession-core-video.md](player/03-mediaSession-core-video.md), [docs/player/05-video-tag-player.md](player/05-video-tag-player.md), and [docs/player/11-canvas-tag-player.md](player/11-canvas-tag-player.md). **Confirmed live that playback itself is not blocked** — the `codec` attribute isn't actually consumed by SDP negotiation, only echoed into a `codec=` query param (see `docs/player/README.md`'s "Notable discrepancies"), so this is a documentation/API-surface completeness gap, not a functional blocker. The remaining work is `RTSPOverWebSocket.ts`'s `codec` attribute/property setters (`attributeChangedCallback`'s `case 'codec'` and the property setter), which still only accept `'MJPEG'`\|`'H264'`\|`'H265'`\|`'MPEG4'`. The statistics-overlay codec label `switch` (`onRTSPOverWebSocketStatistics`) also has no AV1/VP8/VP9 case, so the overlay would show `undefined` for those codecs once the allow-list is opened up. |
| M-2 | Player | Get rid of the vulnerable `three@0.84.0` | Done | Removed instead of upgraded, with its only users `Fisheye3D`/`Fisheye3DMulti`: exported, but not used by the player, and both threw legacy `ReferenceError`s. The Dewarp menu (`FisheyeDewarpView`) never used `three`. See [MEMORY.md](../MEMORY.md), "three.js removed". |
| M-3 | Player | Port remaining `legacyHostInterface` stand-ins | Not started | `src/player/legacyHostInterface/types.ts`'s `StreamManagerHandle` and `SunapiClientHandle` are currently unimplemented placeholder types ("not yet ported to this repository" per their inline comments), so `legacyHostInterface` consumers must supply their own real implementations rather than getting one from this repo. |
| M-4 | Player | ONVIF metadata overlay (bounding boxes + toggle) | Done | Requested directly by the user. Renders ONVIF `VideoAnalytics` bounding boxes/labels (ObjectId, type, Likelihood, colored by type) over the video, toggleable from the context menu, hidden by default. See [SRS.md](SRS.md) §4.10, [DESIGN.md](DESIGN.md) §2.7, [docs/player/10-onvif-metadata-overlay.md](player/10-onvif-metadata-overlay.md). Not yet implemented: cross-frame object staleness/timeout handling (an object simply disappears the instant a new `Frame` stops including it, or stays until a new `Frame` arrives if the stream pauses — no fade-out or explicit "gone" signal is modeled), and migrating the pre-existing hand-rolled Audio mute toggle onto the new shared `Switch` component. **2026-09-14 addition (REQ-PLY-119/120):** a capability-gated "Temperature" context-menu group renders Radiometry Min/Max box-temperature coordinates (red/blue dots) from ONVIF Event notifications. **Wired up end-to-end 2026-09-15** — `wisenet-camera-discovery`'s `device.ts` reads `attributes.cgi`'s per-channel `Eventsource/Support/BoxTemperatureDetection` (confirmed live against a real TNM-C2712TDR) and sets `temperatureDetection` on the connected channel's player instance, same shape as the existing SIP-support wiring. **2026-09-15 fix:** a device with multiple detection areas (`ItemID`s) only showed the latest area's dots, since each arrives in its own metadata message — now accumulated per-`ItemID` (`onvifTemperatureReadingsByItemId`) and rendered via pools, plus an `AreaName`/`ItemID` label per area. Remaining known gap: the coordinate-space assumption (already-intrinsic-pixel, no `Transformation`) is unverified for this specific reading type against a real device. **2026-09-15 addition (REQ-PLY-122/123):** a second, independently capability-gated "Difference" row in the same Temperature group renders a persistent fixed-position banner (not coordinate-mapped) per currently-active Temperature Difference rule, joining a live ONVIF `RuleName`/`State` event against a one-shot rule catalog fetched via new `SunapiManager.getTemperatureDifferenceRules()` — shipped accumulate-by-`RuleName`/array-returning from the start, applying the Coordinate row's own multi-`ItemID` lesson up front rather than needing a same-day follow-up fix. **2026-09-15 addition (REQ-PLY-130/131):** the "Onvif Event" submenu-trigger group is now always shown for every channel (previously only for `earlyFireDetection`-capable ones, replacing the flat toggle entirely) — the flat toggle is folded in as a renamed "Object Detection" row, and a new "Motion Detection" row (the only row in this group with no capability gating at all) draws "Motion Detection N" labels at the bottom of the rendered video plus a CSS-blinking border around it, driven by two accepted-as-equivalent ONVIF Event shapes (`tnssamsung:MotionDetection`'s `Motion` SimpleItem and the standard `VideoSource/MotionAlarm`'s `State` SimpleItem). Fully wired up from the start — no companion `wisenet-camera-discovery` capability parsing needed. **2026-09-15 revision (REQ-PLY-136):** "Motion Detection" is no longer uncapability-gated — it now requires `attributes.cgi`'s per-channel `Eventsource/Support/VA.MotionDetection` (`wisenet-camera-discovery`'s `device.ts` wired up in the same change, FR-8.12). The row's overlay also changed: the whole-video border blink is replaced by a new Motion Detection ROI catalog (`SunapiManager.getMotionDetectionConfig()`, `eventsources.cgi?msubmenu=videoanalysis2`) drawn as static boxes, blinking only the specific box whose `roiIndex` matches a currently-active window (`roiIndex === windowIndex + 1`). **2026-09-16 fix (REQ-PLY-137):** a real, non-axis-aligned ROI capture (up to `MaxROI` = 8 points per `attributes.cgi`) proved the ROI boxes' bounding-box-of-polygon rendering drew the wrong shape/position — boxes now `clip-path` to the exact polygon and are filled (`background-color`), not bordered, since a border can't trace a `clip-path`'d element's diagonal edges. **2026-09-16 addition (REQ-PLY-138):** the REQ-PLY-137 `clip-path` fix now only applies when `attributes.cgi`'s device-wide `Eventsource/Support/ROIType` is `"Polygon"` (a new `motionDetectionRoiType` property, wired up end-to-end with `wisenet-camera-discovery`'s `device.ts`, FR-8.13) — a `"Rectangle"`-type device's two-point ROI `Coordinates` (`[topLeft, bottomRight]`) are drawn as a plain rectangle with no `clip-path` at all. **2026-09-16 fix (REQ-PLY-139):** two real bugs, both reported directly by the user against real device data — Motion Detection ROI boxes are hollow again (a real CSS border for Rectangle-mode, an evenodd `clip-path` ring for Polygon-mode) instead of the REQ-PLY-137/138 filled interior, which visibly obscured the video; and a `Window`-less inactive Motion Detection event (confirmed live on both topic shapes) now clears every active window instead of being silently dropped. **2026-09-17 restyle (REQ-PLY-146):** purely cosmetic, requested directly by the user — the Motion Detection ROI overlay's border width dropped 4px → 2px with rounded corners, the flat gray/red palette became a glowing cyan/red accent pair (`box-shadow` for the Rectangle border, `filter: drop-shadow` for the Polygon ring so the glow follows the clip), the blink animation switched from a hard `step-start` flicker to an `ease-in-out` pulse, and the ROI's bottom label gained a color-coded status dot. No rendering-technique or `wisenet-camera-discovery` change. **2026-09-17 fix (REQ-PLY-147):** real bug, reported directly by the user — the ROI's "ROI N" label sat above the box's top-left corner via a static `translateY(-100%)`, which pushed it outside the video's own visible bounds whenever the ROI was positioned near the top of the frame; now flips to sit below/overlapping the box's own top edge instead, below `LABEL_MIN_TOP_MARGIN_PX` of clearance — the same flip logic REQ-PLY-140 already established for the `VideoAnalytics` object label. No `wisenet-camera-discovery` change. |
| M-5 | Player | Per-component `debug` console.log tracing | Done | Requested directly by the user, prompted by manually-commented-out `VideoTagPlayer.ts` trace logs (too noisy to leave always-on). New `debug` attribute/property on `RTSPOverWebSocket`, JSON-configured per subsystem (`mediaSession`/`network`/`listen`/`video`/`backup`), propagated through `StreamPlayer` into every session/player class via `util/debugLog.ts`. See [docs/player/08-util.md](player/08-util.md)'s `debugLog.ts` entry and `01`/`02`/`03`/`04`/`05`/`06`/`07`'s own History entries. Verified end-to-end against a real (deliberately-unroutable) connect attempt: gated log lines appear only with `debug` set, confirmed absent otherwise. Not in scope: live mid-stream reconfiguration (`debug` is read once at `play()` time) and `vendor/`/`XmlParser.ts`/`AACAudioDecoder.ts`'s pre-existing always-on legacy logs (deliberately excluded, see `MEMORY.md`). |

## Stages

Added 2027-01-01. Done in this order. Each stage is merged with its tests, and checked against the two projects
that use the player: `wisenet-camera-discovery` (takes new patch and minor releases by itself) and
`loitering_tracking` (fixed version).

### Stage 1 — stability and automatic tests

Every later stage is checked by this one.

| ID | Area | Milestone | Status | Notes |
| --- | --- | --- | --- | --- |
| M-6 | Player, Server | Run the tests before anything is published | Done | `.github/workflows/test.yml`: unit tests, builds and the end-to-end test, on every pull request and before both publish workflows. |
| M-7 | Player | Connect again after a lost stream with growing waits, a limit and events | Done | REQ-PLY-157. Before, each attempt followed the last one at once. |
| M-8 | Server | A test pattern as the source, without YouTube | Done | REQ-SRV-017. Used by `npm run test:e2e`; **Use test pattern** in the demo page. |
| M-9 | Server | Listen on one address only | Done | REQ-SRV-064, `RTSP_WS_HOST`. Login for the REST API: stage 5. |
| M-10 | Server | First automatic tests of the server | Done | `npm run test:server` and the end-to-end test. Most of TC.md's `TC-SRV-*` is still manual. |

### Stage 2 — small improvements of the player

M-1 belongs here.

| ID | Area | Milestone | Status | Notes |
| --- | --- | --- | --- | --- |
| M-11 | Player | `type` (`video`/`canvas`) also for VP8, VP9 and AV1 | Planned | `MediaRouter.selectVideoPlayer()` ignores it for these three. |
| M-12 | Player | Event boxes disappear when no new metadata comes | Planned | M-4's known gap. |
| M-13 | Player | Choose the speaker for the sound | Planned | `setSinkId()`. |
| M-14 | Player | Picture-in-Picture | Planned | Video mode only. |
| M-15 | Player | Keyboard shortcuts | Planned | Only Alt+Enter exists. Must be off by default: consumers have their own keys. |
| M-16 | Player | Capture with the event boxes on it | Planned | — |

### Stage 3 — recording and analysis

`wisenet-camera-discovery` already records (MP4, MPEG-DASH) from `mediaCallback` and reads the picture for its analysis: neither may change for it.

| ID | Area | Milestone | Status | Notes |
| --- | --- | --- | --- | --- |
| M-17 | Player | `mediaCallback` in canvas mode | Planned | Works only with `VideoTagPlayer`. |
| M-18 | Player | Record to an MP4 file | Planned | On top of `mediaCallback`. |
| M-19 | Player | Give the shown picture N times per second | Planned | For analysis. |
| M-20 | Player | Record by itself around an event | Planned | After the MP4 recording. |

### Stage 4 — performance

| ID | Area | Milestone | Status | Notes |
| --- | --- | --- | --- | --- |
| M-21 | Player | Hardware decoding of H.264/H.265 in canvas mode | Planned | WebCodecs with the WASM decoder as fallback; only VP8/VP9/AV1 use it today. |
| M-22 | Player | A target latency | Planned | — |
| M-23 | Player | Save power for a player that is not visible | Planned | — |
| M-24 | Player | Change to the smaller stream when the player is small | Planned | — |
| M-25 | Player | iPhone | Planned | `ManagedMediaSource`. |

### Stage 5 — the demo server in daily use

| ID | Area | Milestone | Status | Notes |
| --- | --- | --- | --- | --- |
| M-26 | Server | Start scripts that work on Windows | Planned | They use `which`, `lsof`, `ps`, `sleep`, `mkdir -p`, `cp`. |
| M-27 | Server | Docker image | Planned | — |
| M-28 | Server | Login for the REST API | Planned | — |
| M-29 | Server | Do not fill memory for a slow viewer | Planned | `ws.send` without a look at `bufferedAmount`. |
| M-30 | Server | Repeat a video; remove finished sessions | Planned | — |
| M-31 | Server | A local file or an RTSP camera as the source | Planned | Needs a rule for which files and addresses are allowed. |

### Stage 6 — large features

| ID | Area | Milestone | Status | Notes |
| --- | --- | --- | --- | --- |
| M-32 | Player | PTZ control | Planned | Needs a PTZ camera to check. Also planned in `wisenet-camera-discovery` (F6). |
| M-33 | Player | Playback timeline with pictures | Planned | `wisenet-camera-discovery` has its own timeline. |
| M-34 | Player | Playback of several channels at the same time | Planned | Needs a recorder to check. |
| M-35 | Player | Menu in Korean and other languages | Planned | — |
| M-36 | Player | Accessibility | Planned | — |
