# Software Requirements Specification (SRS)

*Detailed, testable requirements for the Player and Server, with requirement IDs referenced from [TC.md](TC.md)'s
test cases.*

**Version:** 1.1.27 · **Author:** Youngho Kim

**History**

| Date | Change |
| --- | --- |
| 2027-01-01 | Added REQ-PLY-174: a live `<video>` with sound could stand still for some seconds at the start. |
| 2027-01-01 | Added REQ-PLY-169 to REQ-PLY-173: the browser's decoder in a canvas, target latency, closing what is not seen, profile by size, iPhone. |
| 2027-01-01 | Added REQ-PLY-165 to REQ-PLY-168: `mediaCallback` in a canvas, MP4 recording, pictures for an analysis, recording around events. REQ-PLY-153 changed with it. |
| 2027-01-01 | Added REQ-PLY-160 to REQ-PLY-164: old event boxes, the speaker, Picture-in-Picture, shortcuts, capture with the overlay. |
| 2027-01-01 | Added REQ-PLY-158 (`type` and `codec` for VP8, VP9 and AV1) and REQ-PLY-159 (key frames of VP9 and AV1 segments). |
| 2027-01-01 | Added REQ-PLY-157 (connecting again after a lost stream), REQ-SRV-017 (test pattern source) and REQ-SRV-064 (`RTSP_WS_HOST`). |
| 2026-12-31 | Added REQ-PLY-156: a `statistics` event with the received data. |
| 2026-12-31 | Added REQ-PLY-155: the decode clock of Live video keeps to its presentation clock. |
| 2026-12-31 | Added REQ-PLY-154: an MJPEG stream gives a key frame when `mediaCallback` is set. |
| 2026-12-31 | Added REQ-PLY-153: `mediaCallback`, the shown video and audio as MP4 samples. |
| 2026-12-30 | Added REQ-PLY-152: Live frames dropped because the H.264 header says nothing about reordering. |
| 2026-12-28 | Added REQ-PLY-151: Live video froze when the camera's audio clock is far from its video clock. |
| 2026-12-22 | Added REQ-PLY-149 (issue #6: fullscreen keyboard shortcut and state) and REQ-PLY-150 (issue #7: `play()` after `stop()` resumed the stopped session) — both real bugs, filed from the wisenet-camera-discovery side and the second reproduced on a real camera. |
| 2026-12-16 | Added REQ-PLY-148 — real bug fix, requested by the wisenet-camera-discovery user: `iframe` turned itself ON for every attribute change, so `iframe = false` and `removeAttribute('iframe')` could never turn I-frame-only off. |
| 2026-09-17 | Added REQ-PLY-147 — real bug fix, reported directly by the user: the Motion Detection ROI "ROI N" label sits above the box's top-left corner via a static `translateY(-100%)`, which pushed it past the overlay container's own top edge (outside the visible video) whenever the ROI itself was at or near the very top of the frame. Now flips to sit below/overlapping the box's top edge instead, below `LABEL_MIN_TOP_MARGIN_PX` of clearance — the same flip REQ-PLY-140 already applies to object labels. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-17 | Added REQ-PLY-146 — requested directly by the user: "Motion Detection의 Roi 영역 테두리가 모던하지 못합니다" (the ROI border doesn't look modern). Purely visual restyle of REQ-PLY-136/137/138/139's ROI overlay — thinner 2px border (was 4px) with rounded corners for Rectangle mode, a cyan/red glowing accent palette (was flat gray/red) using `box-shadow` for the rect and `filter: drop-shadow` for the Polygon ring (so the glow follows the ring's own clipped shape), an eased `ease-in-out` pulse (was a hard `step-start` blink), and a small color-coded status dot on the ROI label via `::before`. No rendering-technique or data-model change. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-16 | Added REQ-PLY-145 — real bug fix, reported directly by the user with a screenshot: Motion Detection/Fire Detection/Digital Input/Relay/Audio Detection each computed an independent bottom-of-video label row, so simultaneous visibility rendered them on top of each other. Merged into one shared, `flex-wrap`-laid-out label row/pool; each type's own switch now only decides inclusion in the combined list, so every switch's `onChange` and `stop()` must now unconditionally re-render. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-16 | Added REQ-PLY-144, requested directly by the user: turning the "Motion Detection" Show/Hide switch back on now re-fetches the ROI catalog (`SunapiManager.getMotionDetectionConfig()`) via a new `'motiondetectionshow'` event, not just once at connect time — the switch's own `onChange` dispatches `{ channel, visible }` (same shape as `'earlyfiredetectionshow'`), the consuming page reacts by re-fetching and re-setting `motionDetectionRois`. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-16 | Added REQ-PLY-143 — two corrections to REQ-PLY-142, both confirmed directly by the user against real hardware: (1) Digital Input/Relay also match a shorter topic form without the embedded `tns1:` before `Trigger` (`tns1:Device/Trigger/DigitalInput`/`tns1:Device/Trigger/Relay`), alongside the longer forms already handled; (2) Relay also accepts the same `Index`/`AlarmOutID`/`Level` shape Digital Input uses, in addition to (not replacing) the standard `RelayToken`/`LogicalState` shape. Display behavior unchanged — still show-only-while-active, per explicit user confirmation. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-16 | Added REQ-PLY-142 — three new context-menu rows ("Digital Input"/"Relay"/"Audio Detection", Onvif Event group), requested directly by the user, all three found batched together in one real initial-connect `onmeta` dump. Each driven by its own new live ONVIF Event parser in `onvifMetadata.ts`: `tns1:Device/tns1:Trigger/tnssamsung:DigitalInput` (`AlarmInID`/`Level`), the standard `tns1:Device/tns1:Trigger/tns1:Relay` (`RelayToken`/`LogicalState`, the ONVIF `"active"`/`"inactive"` enum, not `"true"`/`"false"`), and `tns1:AudioSource/tnssamsung:AudioDetection` (`AudioSourceToken`/`Audio`+`State`, reading `active` from `State`). Same bottom-of-video label placement and standalone-row, non-capability-gated shape REQ-PLY-141 established for "Fire Detection". See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-16 | Added REQ-PLY-141 — new "Fire Detection" context-menu row (Onvif Event group), requested directly by the user with two real device captures as proof: a live `tns1:RuleEngine/Detection/EarlyFireDetection` ONVIF Event (`RuleName`/`State`, confirmed genuinely bidirectional) drives `"Fire Detection <RuleName>"` bottom-of-video labels, added/removed immediately on each `State` transition — same placement/pooling shape as REQ-PLY-131's "Motion Detection N" labels, per the user's own explicit request, but its own standalone, non-capability-gated row/switch/container, deliberately independent from the pre-existing, unrelated "Early Fire Detection" row. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-16 | Added REQ-PLY-140, revised REQ-PLY-113 — real bug fix, reported directly by the user with a real device capture (near-full-frame Fire detection, `BoundingBox top="0.0"` on a 2048x1536 frame): the object label's default "sit above the anchor" placement rendered Object Id/Type/Likelihood entirely outside the overlay container's own visible bounds whenever the anchor (bounding-box top edge or `CenterOfGravity`) was at/near the container's own top. The label now flips to sit below the anchor instead when there's insufficient room above, recomputed every `render()` call. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-16 | Added REQ-PLY-139 — two real bug fixes, both reported directly by the user with real device captures/a screenshot: (1) a Motion Detection inactive-condition event with no `tt:Key`/`Window` at all (confirmed live on both topic shapes) was silently dropped, leaving the blink stuck active forever; now clears every currently-active window instead. (2) The REQ-PLY-137/138 filled-ROI design visibly obscured the video underneath a large ROI; ROI boxes are now hollow (a real CSS `border` for `'Rectangle'`-mode/degenerate polygons, an evenodd `clip-path` ring for `'Polygon'`-mode), with a transparent interior in both cases. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-16 | Added REQ-PLY-138, requested directly by the user with the exact `attributes.cgi` attribute given: `attributes.cgi`'s device-wide `Eventsource/Support/ROIType` (`"Polygon"`/`"Rectangle"`) now decides how a Motion Detection ROI's `Coordinates` are interpreted — `"Polygon"` draws the exact outline (REQ-PLY-137); `"Rectangle"` means exactly two points (`[topLeft, bottomRight]`), drawn as a plain rectangle instead of an invalid 2-point `clip-path`. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-15 | Added REQ-PLY-137 — real bug fix, reported directly by the user against a real ROI capture: Motion Detection ROI boxes (REQ-PLY-136) drew the wrong shape/position for a non-axis-aligned ROI polygon, since the box was rendered as the polygon's own axis-aligned bounding rectangle rather than its exact outline. Boxes now clip (`clip-path`) to the exact polygon and are filled (not bordered), since a border can't correctly trace a `clip-path`'d element's diagonal edges. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-15 | Added REQ-PLY-136, requested directly by the user with real `attributes.cgi`/`eventsources.cgi` captures as proof: revises REQ-PLY-131 (unconditionally shown) — the "Motion Detection" row is now gated on `attributes.cgi`'s per-channel `VA.MotionDetection` capability, like every other row in the "Onvif Event" group. While Show is on, the library now also draws the configured Motion Detection ROI catalog (`SunapiManager.getMotionDetectionConfig()`, `eventsources.cgi?msubmenu=videoanalysis2`) as static boxes, blinking only the specific ROI whose index (`roiIndex === windowIndex + 1`, confirmed by explicit user answer) matches a currently-active window — replacing REQ-PLY-131's original whole-video border blink. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-15 | Added REQ-PLY-133, revised REQ-PLY-123, reported directly by the user: the Temperature Difference badge (REQ-PLY-122/123) never visually distinguished "just triggered" from "triggered once, arbitrarily long ago," because a real device's `State` is always `true` (a one-shot notification) — the badge's original "remove on `State: false`" design never actually fired. The badge now blinks (same blink shape as REQ-PLY-131's Motion Detection border) and auto-expires 5 seconds after each `RuleName`'s most recent trigger, restarting on re-trigger; confirmed with the user that the library does check the exact topic `tns1:RuleEngine/Detection/TemperatureDifference` it was asked about. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-15 | Revised REQ-PLY-128, requested directly by the user: verified directly against ONVIF's own published `metadatastream.xsd` whether the bare `tt:Class/tt:Type` (`Likelihood` attribute) shape used for Fire/Smoke classification actually conforms to the ONVIF standard — it does; the requirement's (and this codebase's) original text calling it a "non-standard vendor extension" was wrong. The schema instead marks the *other* field, `ClassCandidate`, `<!-- Deprecated -->`, with the bare `Type` element as the current, non-deprecated, schema-legal-`maxOccurs="unbounded"` field. `parseClassCandidates()` now prefers the `Type` list and falls back to `ClassCandidate` only when a device reports no `Type` entries, and handles more than one `Type` entry on a single object (previously silently dropped). See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-08-04 | Harden the YouTube demo pipeline (yt-dlp staleness, graceful shutdown, keyframe gating) and add project docs (initial version) |
| 2026-08-04 | Add a React wrapper (Player.tsx) and demo panel, rename `custom/` to `elements/` |
| 2026-08-26 | Added Title/Abstract/Version/Author/History metadata header |
| 2026-09-04 | Added §4.10 (ONVIF metadata overlay) — REQ-PLY-110 through REQ-PLY-116 |
| 2026-09-04 | Corrected REQ-PLY-112 — real device data proved `Transformation` must NOT be applied to `Shape` coordinates, reversing the requirement's original direction |
| 2026-09-07 | REQ-SRV-010/REQ-SRV-043 updated for the new optional `digestAlgorithm` (`'MD5'`/`'SHA-256'`) session field — lets the demo server's own RTSP Digest bridge exercise the player's RFC 7616 SHA-256 path, since no real camera available for testing offers it. See `MEMORY.md`. |
| 2026-09-08 | Added REQ-PLY-117 — the overlay must not visually obscure the native `<video controls>` bar (including its overflow "more options" popup) while controls are showing, per a live bug report. |
| 2026-09-09 | Revised REQ-PLY-115 — the "ONVIF Event" toggle row is now always present in the context menu (a status dot carries the "no data yet" state) instead of being hidden entirely until the first `VideoAnalytics` frame arrives, per a live report that the fully-hidden row read as the control having disappeared. Added REQ-PLY-118 — the Audio group (mute toggle + volume) is now a single "Audio" parent row with an "On/Off"/"Volume" flyout submenu, not two flat rows. Also reduced the context menu's overall font size/padding per direct user request. See `MEMORY.md`. |
| 2026-09-14 | Added REQ-PLY-119/REQ-PLY-120 — a capability-gated "Temperature" context-menu group (Radiometry Min/Max box-temperature coordinate overlay, red/blue dots), requested directly by the user. See `docs/player/10-onvif-metadata-overlay.md`. |
| 2026-09-15 | Revised REQ-PLY-120 — real bug fix, reported directly by the user against a multi-area-configured device: only the latest area's reading was ever drawn, since each `ItemID` arrives in its own separate metadata message. Now requires retaining and drawing every `ItemID`'s latest reading simultaneously, plus an `AreaName` (falling back to `ItemID`) label under each area's Max dot. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-15 | Added REQ-PLY-122/REQ-PLY-123 — a "Difference" row (independently capability-gated from "Coordinate") in the same "Temperature" context-menu group, showing a persistent fixed-position banner per currently-active Temperature Difference rule (joined by `RuleName` between a live ONVIF `tns1:RuleEngine/Detection/TemperatureDifference` event and a rule catalog fetched via new `SunapiManager.getTemperatureDifferenceRules()`), requested directly by the user. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-15 | Added REQ-PLY-127 — real bug fix, reported directly by the user: a channel switch losing Box Temperature Detection/Temperature Difference support left the previous channel's overlay content, cached data, and switch on/off state all stale. The `temperatureDetection`/`temperatureDifference` property setters now clear the corresponding cached data and reset the corresponding switch/overlay on a `true` -> `false` transition. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-15 | Added REQ-PLY-129 — real bug fix, reported directly by the user right after REQ-PLY-127 shipped: "Difference" (and "Coordinate"/"ONVIF Event") switches kept showing "On" after `stop()`, even though `stop()` already force-hid their overlays, since nothing reset the switch itself. `stop()` now also resets `onvifOverlaySwitch`/the "Coordinate" switch/the "Difference" switch to Off (same fix shape as REQ-PLY-125's "Smoke"/"Early Fire Detection" switches). See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-15 | Added REQ-PLY-130/REQ-PLY-131, requested directly by the user: the flat "ONVIF Event" toggle is now always folded into the "Onvif Event" submenu-trigger group as a renamed "Object Detection" row (REQ-PLY-130, for every channel, superseding REQ-PLY-121's own capability gating between the two shapes), and a new, uncapability-gated "Motion Detection" row (REQ-PLY-131) draws "Motion Detection N" labels at the bottom of the video plus a blinking border around it, driven by two real ONVIF Event shapes (`tns1:VideoAnalytics/tnssamsung:MotionDetection`'s `Motion` SimpleItem and `tns1:VideoSource/MotionAlarm`'s `State` SimpleItem, both accepted as equivalent triggers per explicit user answer). See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2026-09-15 | Added REQ-PLY-132 — real bug fix, found via code review right after REQ-PLY-130 shipped: an `earlyFireDetection` capability transition from `false` to `true` left the "Object Detection" row's own `onvifOverlaySwitch`/`visible` flag stale at `true`, so with "Smoke"/"Fire" both still Off, `OnvifOverlay.render()`'s object filter fell through to its unfiltered branch and kept drawing every detected object despite the group's switches all reading Off. The `earlyFireDetection` setter now also resets `onvifOverlaySwitch`/`visible` to Off on this transition. See `docs/player/10-onvif-metadata-overlay.md` and `MEMORY.md`. |
| 2027-01-01 | Checked §3, §4.2–§4.8, §5 and §7 against the code: `type` is not an observed attribute, full list of attributes and 37 events, VP8/VP9/AV1/Opus, `bFrames`, no `jsdom` contract test file. |
| 2027-01-02 | Stage 5: REQ-SRV-018, 019, 021, 022, 037, 048, 065, 066 |
| 2027-01-02 | REQ-PLY-175, 176: menu in the language of the page; keyboard and screen reader |
| 2027-01-02 | REQ-PLY-177, 178: playback of several channels together; `observe()` |
| 2027-01-02 | REQ-PLY-179 to 181: diagnostics, stalled picture, several listeners |
| 2027-01-02 | REQ-SRV-038: a key frame each second |

---

Detailed, testable requirements for the Player and Server. Requirement IDs are referenced from
[TC.md](TC.md)'s test cases. See [PRD.md](PRD.md) for product-level requirements this document elaborates, and
[DESIGN.md](DESIGN.md) for how each requirement is actually implemented.

## 1. Scope

Covers `src/player` (the `<rtsp-over-websocket>` custom element and its supporting modules) and `src/server` (the
REST API + RTSP-over-WebSocket bridge + YouTube transcode pipeline). Excludes `src/player/legacyHostInterface`
(legacy host-app glue), which is contract-tested separately and not part of the neutral API surface these
requirements describe.

## 2. Definitions

| Term | Meaning |
| --- | --- |
| Session | A server-side record (`src/server/types.ts`'s `Session`) tracking one YouTube→RTSP transcode: id, channel, status, request params, MediaMTX publish path |
| Channel | Numeric identifier a Player connects to; 1-based in the `channel` attribute/UI, 0-based on the wire and in `Session.channel` |
| Bridge | `src/server/rtspOverWebSocket/server.ts` — the WebSocket ⇄ RTSP relay |
| IDR / keyframe | A self-contained video frame decodable without prior frames — required before a decoder can start producing output |
| Digest auth | RTSP Digest (MD5 default, or SHA-256 per-session via `digestAlgorithm`; no `qop` either way), the RFC 2617 §3.2.2 / RFC 7616 §3.4.1 qop-less "simple mode" formula |

## 3. System overview

```
Browser: <rtsp-over-websocket> ──ws(s)://…/StreamingServer──▶ src/server bridge ──RTSP/TCP──▶ MediaMTX ◀──RTSP/TCP(publish)── ffmpeg ◀──stdout pipe── yt-dlp ◀── YouTube
```

Full diagrams: [ARCHITECTURE.md](ARCHITECTURE.md), [DESIGN.md](DESIGN.md).

## 4. Player requirements (`src/player`)

### 4.1 Custom element registration

- **REQ-PLY-001**: The library MUST register a custom element `rtsp-over-websocket` backed by class
  `RTSPOverWebSocket extends HTMLElement` (`src/player/elements/RTSPOverWebSocket.ts`).
- **REQ-PLY-002**: `version()` MUST return the library's semantic version string.

### 4.2 Attributes

`static get observedAttributes()` MUST include, and `attributeChangedCallback` MUST handle, at minimum:

| Attribute | Type/values | Requirement |
| --- | --- | --- |
| `hostname` | string | REQ-PLY-010: target host; defaults to `document.location.hostname` if unset at `connectedCallback` |
| `channel` | integer ≥ 1 (string form) | REQ-PLY-011: 1-based in markup; stored internally 0-based (`_channel = value - 1`). Value `< 1` MUST throw `RTSPOverWebSocketError` (code `0x0413`) |
| `profile` / `profile_number` | string / integer | REQ-PLY-012: mutually exclusive — setting one clears the other. Wrong type MUST throw (code `0x0414`) |
| `device` | `camera` \| other | REQ-PLY-013: selects device-type-specific URI building in the RTSP client; defaults to `camera` |
| `username` / `password` | string | REQ-PLY-014: RTSP-over-WebSocket digest credentials |
| `iframe`, `controls`, `multicast` | boolean-presence | REQ-PLY-015: presence-only flags (`iframe`: REQ-PLY-148) |
| `width` / `height` | number/string | REQ-PLY-016: forwarded to the underlying canvas/video element |
| `mode` | `live` \| `playback` | REQ-PLY-017: sets `playType`; any other value MUST throw (code `0x0412`) |
| `proxy`, `port`, `secure`/`https` | string / boolean-ish | REQ-PLY-018: connection routing; `secure`/`https` both toggle the same internal flag |
| `statistics` | boolean-ish, default true unless `"false"` | REQ-PLY-019: toggles the statistics overlay |
| `network` | boolean-ish | REQ-PLY-020: toggles network-quality indicator |
| `gmt` | number \| `null`/`undefined` string | REQ-PLY-021: timezone offset applied to timestamp calculations |
| `bestshotfilter` | `Person`\|`Face`\|`FaceRecognition`\|`Vehicle`\|`LicensePlate` (case-insensitive) or numeric index | REQ-PLY-022: unrecognized values reset the filter to `null` (no throw) |
| `type` | `video`\|`canvas`\|`auto` | REQ-PLY-023: selects the rendering backend; other values MUST throw (code `0x0414`). **Not** in `observedAttributes`: the attribute is read once in `connectedCallback`; later changes need the `type` property |
| `usesubstream` | `"true"`\|`"false"` | REQ-PLY-024: any other value MUST throw (code `0x0414`) |
| `camchannel` | integer string | REQ-PLY-025: non-numeric value MUST throw (code `0x0414`) |
| `profileusage` | `Live`\|`Record`\|`Network` | REQ-PLY-026: other values MUST throw (code `0x0414`) |
| `codec` | `MJPEG`\|`H264`\|`H265`\|`MPEG4` | REQ-PLY-027: other values MUST throw (code `0x0414`) |
| `limitwidth` / `limitheight` | integer string | REQ-PLY-028: non-numeric value MUST throw (code `0x0414`) |

The element also observes `src`, `autoplay`, `client`, `grunt`, `android`, `debug` and `audioencodermode`. They are
described in [docs/player/01-elements-interface-exceptions.md](player/01-elements-interface-exceptions.md).

- **REQ-PLY-029**: An unrecognized attribute name reaching `attributeChangedCallback`'s `default` case MUST log a
  `console.warn` and MUST NOT throw.

### 4.3 Playback control

- **REQ-PLY-040**: `play()` MUST initiate playback per the current `playType`/`mode`.
- **REQ-PLY-041**: `pause()` MUST suspend playback without tearing down the connection; `resume()` MUST continue it.
- **REQ-PLY-042**: `stop()` MUST tear down the current stream/connection.
- **REQ-PLY-043**: `speed()` MUST support every rate in `RTSPOverWebSocketPlaySpeed` (0.125x–256x forward, and the
  matching negative "seek" rates for reverse playback) in `playback` mode.
- **REQ-PLY-044**: `forward()` / `backward()` MUST step playback position in `playback` mode.
- **REQ-PLY-045**: `seeking()` MUST jump playback to `seekingTime` (ISO-8601, validated on assignment).
- **REQ-PLY-046**: Setting `playType` to `INSTANTPLAYBACK` MUST pause any active live playback first, then issue an
  `init` control command; setting it back to `LIVE` from `INSTANTPLAYBACK` MUST resume.
- **REQ-PLY-047**: `startTime`/`endTime`/`seekingTime` setters MUST validate ISO-8601 format
  (`YYYY-MM-DDTHH:mm:ss[.SSS]Z`) and MUST throw (code `0x0414`) on an invalid string or wrong type.

### 4.4 Audio

- **REQ-PLY-050**: `mute()`/`unmute()`/`isMute()` MUST control and report the audio-muted state.
- **REQ-PLY-051**: `getAudioVolume()`/`setAudioVolume(volume)` MUST get/set audio output volume.
- **REQ-PLY-052**: `talk(flag)` MUST start/stop two-way talk audio.

### 4.5 Capture and backup

- **REQ-PLY-060**: `capture(filename?)` MUST save the currently rendered frame as an image.
- **REQ-PLY-061**: `backup(flag)` MUST toggle backup mode; `startBackup()`/`endBackup()` MUST bound a local
  recording session producing AVI/ZIP output.

### 4.6 Events

`RTSPOverWebSocket` MUST dispatch (via its own `dispatch`/`dispatchEvent`) at least the following event types,
each carrying a payload relevant to its name: `statechange`, `error`, `timestamp`, `resize`, `meta`, `metaImage`,
`statistics`, `capture`, `instantplayback`, `backupstatechange`, `waiting`, and `change*` attribute-mirroring
events (`changehostname`, `changechannel`, `changeprofile`, `changeprofilenumber`, `changedevicetype`,
`changeusername`, `changepassword`, `changeport`, `changeprotocol`, `changetimezone`, `changebestshotfilter`,
`changeclient`, `changefullscreen`, `changemute`, `changevolume`, `changeplayermode`, `changesunapiclient`,
`changebestshot`, `changespeed`, `changefisheyedewarp`). It also dispatches `sunapiclient`, `generatertspurl`, `rtsp`,
`playerstatechange`, `earlyfiredetectionshow`, `motiondetectionshow`, `reconnecting`, `reconnectfailed`, `recorded`, `recordingfull`, `suspended`, `profilechange` and `stalled`: 44 event names in total.

- **REQ-PLY-070**: `addEventListener(type, listener)` / `removeEventListener(type, listener)` MUST support the
  standard DOM listener contract for all of the above event types.
- **REQ-PLY-071**: An RTSP-over-WebSocket-layer error (auth, RTSP, RTCP, SUNAPI) MUST surface through the `error`
  event with enough context (`errorCode`, `channel`, `place`) to diagnose without a debugger — see §4.8.

### 4.7 Codec / rendering support

- **REQ-PLY-080**: Video decode/render MUST support H.264, H.265, MJPEG, VP8, VP9 and AV1 (the last three need WebCodecs or
  Media Source support in the browser).
- **REQ-PLY-081**: Audio decode/render MUST support AAC, G.711, G.726 and Opus (plus talk-back audio).
- **REQ-PLY-082**: Rendering backend MUST be selectable between `canvas` and `video` (`type` attribute), with
  `auto` deferring to the library's default choice.

### 4.8 Error handling

- **REQ-PLY-090**: All thrown library errors MUST be instances of `RTSPOverWebSocketBaseError` subclasses
  (`RTSPOverWebSocketError`, `AuthError`, `RTCPError`, `RTSPError`, `SunapiError`), each carrying `errorCode`,
  `channel`, `element`, and `place`.
- **REQ-PLY-091**: Error construction MUST use the options-object form (`{ message, channelId, elementId,
  errorCode, place }`) exclusively — the legacy variadic-args form is not part of this port's public contract.

### 4.9 Legacy behavior preservation

- **REQ-PLY-100**: Where a confirmed legacy bug is reachable and call sites may depend on it (e.g. the `android`
  attribute case always throwing when set via markup because `attributeChangedCallback`'s `newValue` is always a
  string, never the real `boolean` the legacy check expects), this port MUST reproduce the bug rather than fix it,
  with the behavior documented inline at its exact location.

### 4.10 ONVIF metadata overlay

The player already parses ONVIF `MetadataStream` XML (delivered over the RTP `application` media
line, see §4.6's `meta` event and `docs/player/03-mediaSession-core-video.md`'s `MetaDataParser`
section) into `{ xml, json }` and dispatches it as the public `meta` event. This section covers
*visualizing* that data on top of the video — an optional overlay layer, independent of `tagMode`
(`canvas` or `video`).

- **REQ-PLY-110**: The library MUST render, for each `tt:Object` in the most recently received
  ONVIF `VideoAnalytics` `Frame`, a label showing at minimum its `ObjectId`, class/event type, and
  `Likelihood` (when a `ClassCandidate` is present), positioned and scaled to match the video's
  actual rendered box (accounting for `object-fit: contain` letterboxing/pillarboxing).
- **REQ-PLY-111**: If a `tt:Object` carries a `tt:Shape/tt:BoundingBox`, the library MUST draw a
  bounding box outline scaled/positioned to match the video's actual rendered box, using the same
  coordinate mapping as REQ-PLY-110.
- **REQ-PLY-112**: `BoundingBox`/`CenterOfGravity` coordinates MUST be read as intrinsic pixel space
  directly, without applying `tt:Frame/tt:Transformation` (`Translate`/`Scale`) to them — a real
  Wisenet/Samsung device capture (2048x1536) proved that device's `Shape` coordinates are already
  pixel space, and its `Transformation` block is instead a pixel-to-normalized ONVIF-compliance
  recipe unrelated to this rendering path; applying it corrupted otherwise-correct coordinates (see
  `docs/DESIGN.md` §2.7 and `MEMORY.md` for the full incident writeup). An earlier version of this
  requirement mandated the opposite (apply `Transformation` before rendering) based on an untested
  assumption; this text was corrected once real device data disproved it.
- **REQ-PLY-113** *(revised 2026-09-16, see REQ-PLY-140)*: The label required by REQ-PLY-110 MUST be
  positioned at the top edge of the bounding box drawn for REQ-PLY-111 (or at the mapped
  `CenterOfGravity` point when no bounding box is present), sitting just above that anchor point —
  UNLESS the anchor is close enough to the overlay container's own top edge that "above" would render
  outside the container's visible bounds (REQ-PLY-140), in which case the label MUST instead sit just
  below the anchor.
- **REQ-PLY-114**: The bounding box's color MUST vary by class/event type (e.g. `Human`, `Vehicle`,
  `Fire`, ...), from a built-in palette with a defined fallback color for a type not in the
  palette.
- **REQ-PLY-115** *(revised 2026-09-09)*: The context menu MUST expose a show/hide toggle for this
  overlay, and this row MUST always be present in the menu — it MUST NOT be hidden entirely before
  any `VideoAnalytics` data has been received. A status indicator alongside the toggle MUST instead
  communicate whether at least one `meta` event carrying `VideoAnalytics` data has actually been
  received yet (matching the Audio group's own dot+`title` "N/A" convention — see
  `docs/player/01-elements-interface-exceptions.md`). The overlay MUST default to hidden (`Off`).
  *(Original wording hid the row entirely until first data; reversed after a live report that this
  read as the control having disappeared, rather than as "no data yet" — see `MEMORY.md`.)*
- **REQ-PLY-116**: The toggle control itself MUST be implemented as a standalone, reusable
  component under `src/player/components/ui/`, not inline markup construction — see
  `docs/player/10-onvif-metadata-overlay.md` for its API.
- **REQ-PLY-117**: While the native `<video controls>` bar is showing, the overlay MUST NOT
  visually obscure it — including its browser-native overflow "more options" popup — regardless of
  the overlay's own show/hide toggle state (REQ-PLY-115). The overlay MUST become visible again on
  its own, without requiring the toggle to be re-flipped, once controls are turned back off.
- **REQ-PLY-118** *(added 2026-09-09)*: The context menu's Audio controls (mute on/off, 1-5 volume
  picker) MUST be grouped under a single "Audio" parent row that reveals an "On/Off"/"Volume"
  flyout submenu on hover, rather than being shown as two flat rows directly in the top-level menu —
  per explicit user request. See `docs/player/01-elements-interface-exceptions.md`'s
  `contextmenuDiv()` entry and `MEMORY.md`.
- **REQ-PLY-119** *(added 2026-09-14)*: For a device/channel whose capability advertises Radiometry
  box-temperature detection, the context menu MUST expose a "Temperature" parent row with a
  "Coordinate" flyout submenu (same on-hover shape as REQ-PLY-118's Audio group), containing a
  Show/Hide toggle for a Min/Max temperature-coordinate overlay. Unlike REQ-PLY-115's "ONVIF Event"
  row, this group MUST be hidden entirely (not just its toggle defaulted off) when the capability is
  not present — the capability is read from `attributes.cgi`'s per-channel
  `BoxTemperatureDetection` flag by the consuming page (this library has no `attributes.cgi` access
  of its own) and set onto this element via a `temperatureDetection` property, mirroring how
  `android` is already set. Requested directly by the user.
- **REQ-PLY-120** *(added 2026-09-14, revised 2026-09-15)*: When the Show/Hide toggle from
  REQ-PLY-119 is On and the library receives an ONVIF `tt:Event` notification on topic
  `tns1:VideoAnalytics/Radiometry/BoxTemperatureReading` (`ttr:BoxTemperatureReading`'s
  `ItemID`/`AreaName`/`MaxTemperature(CoordinatesX/Y)`/`MinTemperature(CoordinatesX/Y)` attributes),
  the library MUST draw one dot per Max/Min coordinate on top of the video, scaled/positioned using
  the same coordinate-mapping approach as REQ-PLY-110/111. The Max coordinate's dot MUST be red; the
  Min coordinate's dot MUST be blue. A text label showing the reading's `AreaName` (falling back to
  `ItemID` when `AreaName` is empty) MUST be shown below the Max dot. **A device may report more
  than one independently-configured detection area (`ItemID`), each arriving in its own separate
  metadata message rather than batched into one** (confirmed live, revised from the original
  single-reading wording after a real report that only the most-recently-received area's dots ever
  showed) — the library MUST retain and simultaneously draw the latest reading for *every* `ItemID`
  seen so far, not just the most recent message overall. This overlay is independent of
  REQ-PLY-115's "ONVIF Event" toggle and `tt:VideoAnalytics` data — a device may send one metadata
  shape without the other.
- **REQ-PLY-122** *(added 2026-09-15)*: For a device/channel whose capability advertises Temperature
  Difference support, the context menu's "Temperature" group (REQ-PLY-119) MUST additionally expose
  a "Difference" row with its own Show/Hide toggle, independently capability-gated from the
  "Coordinate" row (a channel may support one without the other) — the parent group itself MUST show
  if *either* row's capability is present. The capability is read from `attributes.cgi`'s per-channel
  `TemperatureDifference` flag by the consuming page and set via a `temperatureDifference` property,
  same shape as `temperatureDetection` (REQ-PLY-119). Before any live event can be resolved, the
  library MUST also accept a rule catalog (`RuleName` -> `ThresholdTemperature`, fetched by the
  consuming page via `SunapiManager.getTemperatureDifferenceRules(channel)` --
  `/stw-cgi/eventsources.cgi?msubmenu=temperaturedifference&action=view&Channel=<N>`, `channel`
  0-based matching `attributes.cgi`'s own numbering, confirmed live) via a `temperatureDifferenceRules`
  property. Requested directly by the user.
- **REQ-PLY-123** *(added 2026-09-15, revised 2026-09-15)*: When the Show/Hide toggle from
  REQ-PLY-122 is On and the library receives an ONVIF `tt:Event` notification on topic
  `tns1:RuleEngine/Detection/TemperatureDifference` (`tt:Source`'s `RuleName` `tt:SimpleItem` and
  `tt:Data`'s `State` `tt:SimpleItem`) — **confirmed directly with the user that this exact topic
  string is what the library checks** (`endsWith('RuleEngine/Detection/TemperatureDifference')` on
  the notification's `wsnt:Topic`) — the library MUST look up that `RuleName`'s `ThresholdTemperature`
  from the rule catalog (REQ-PLY-122) and show a badge for that rule (unlike REQ-PLY-120's
  coordinate-anchored dots, this event carries no screen location at all, so the badge MUST be a
  fixed on-screen position, not mapped to any point). **Revised (REQ-PLY-133)**: a real device's
  `State` is always `"true"` — this is a one-shot notification, not a persistent on/off state as this
  requirement originally assumed — so the badge MUST instead auto-remove itself a few seconds after
  its most recent triggering event (not wait for a `State: "false"` event, which a real device never
  sends) and MUST blink while shown. **Multiple rules may be simultaneously active** — the library
  MUST show every currently-active rule at once (each its own badge/line), not only the most recently
  triggered one, per the user's explicit choice (requested directly, alongside REQ-PLY-122, after
  REQ-PLY-120's own single-vs-multiple lesson). This badge is independent of REQ-PLY-115's "ONVIF
  Event" toggle, REQ-PLY-119's "Coordinate" toggle, and `tt:VideoAnalytics`/`BoxTemperatureReading`
  data — a device may send any of these metadata shapes without the others.
- **REQ-PLY-121** *(added 2026-09-15)*: For a device/channel whose capability advertises Early Fire
  Detection support (`attributes.cgi`'s per-channel `EarlyFireDetection` flag, set via an
  `earlyFireDetection` property, same shape as `temperatureDetection`/`temperatureDifference`), the
  context menu's flat "ONVIF Event" row (REQ-PLY-115) MUST be replaced by an "Onvif Event" parent row
  with a flyout submenu (same on-hover shape as REQ-PLY-118's Audio group) containing a "Smoke" row
  and an "Early Fire Detection" row (REQ-PLY-124). **Unlike REQ-PLY-119's Temperature group** (which
  always shows, hiding only unsupported rows within it), a channel that does NOT advertise
  `EarlyFireDetection` MUST keep the original flat "ONVIF Event" row unchanged — the choice between
  the flat row and the group is itself capability-gated, per explicit user answer. The "Smoke" row
  MUST take over the flat toggle's on-screen position and its underlying box/label overlay
  (REQ-PLY-110/111), but filtered to only objects whose best class candidate is `Smoke` (case-
  insensitive) — not every detected object, per explicit user answer. Requested directly by the user.
- **REQ-PLY-124** *(added 2026-09-15)*: The "Early Fire Detection" row (REQ-PLY-121) MUST expose a
  Show/Hide toggle. While Show: the library MUST accept a rule catalog (`RuleIndex` -> `RuleName`/
  `Coordinates`/settings, fetched by the consuming page via
  `SunapiManager.getEarlyFireDetectionConfig(channel)` — `/stw-cgi/eventsources.cgi?
  msubmenu=earlyfiredetection&action=view` — and `getEarlyFireDetectionOptions(channel)` —
  `/stw-cgi/eventsources.cgi?msubmenu=earlyfiredetectionoptions&action=view`, both requested without a
  `Channel=` query param per the exact URLs given by the user, so the caller's channel is picked out
  of the full response array client-side) via an `earlyFireDetectionRules` property, and draw one box
  (the axis-aligned bounding rectangle of each rule's `Coordinates` polygon — see this requirement's
  own Coordinate-space note below) plus a label per rule on top of the video, coordinate-mapped the
  same way REQ-PLY-111's bounding boxes are. The consuming page MUST also poll
  `SunapiManager.startEarlyFireDetectionPolling(channel)` (`/stw-cgi/eventsources.cgi?
  msubmenu=earlyfiredetection&action=check&Channel=<N>`) every 1 second while Show is On, requested
  directly by the user, forwarding each tick's per-rule `AvgTemperature`/`MinTemperature`/
  `MaxTemperature` readings into the library via an `earlyFireDetectionReadings` property, joined to
  the rule catalog by `RuleIndex`; the library MUST show all three values in each rule's label.
  Turning Hide MUST stop the poll. **Coordinate space**: `Coordinates` is assumed to be
  already-intrinsic video pixel space, by analogy with REQ-PLY-112's `BoundingBox`/`CenterOfGravity`
  finding — unverified against a real device. **Polygon shape**: only the axis-aligned bounding
  rectangle of a rule's `Coordinates` is drawn (not its exact polygon outline), matching this
  library's existing "plain `<div>`, not SVG" box-drawing approach (REQ-PLY-111) — every real sample
  seen so far is itself already an axis-aligned rectangle; a genuinely rotated/irregular polygon would
  render as its bounding box instead. Requested directly by the user.
- **REQ-PLY-125** *(added 2026-09-15)*: When `stop()` is called, the "Onvif Event" group's "Smoke" and
  "Early Fire Detection" rows (REQ-PLY-121/124) MUST both reset their own switch back to Off, not just
  hide their overlay — requested directly by the user, since a switch left showing On after a stopped
  session is stale/misleading state, distinct from REQ-PLY-115/119's own `stop()` handling (which hides
  the overlay but leaves the switch itself showing whatever it last was). Resetting "Early Fire
  Detection" specifically MUST also: hide its overlay (an independent flag from the "ONVIF Event"/
  "Smoke" `visible` flag REQ-PLY-115/117 already covers), discard its cached rule catalog/readings
  (so a later re-show starts from a clean fetch rather than briefly showing stale coordinates from the
  previous session), and stop the REQ-PLY-124 poll (by notifying the consuming page the same way
  turning the toggle off manually does, since the poll itself runs on the consuming page's own
  `SunapiManager` instance, not this library's). This reset logic MUST be exposed as its own public
  `stopEarlyFireDetection()` method (not only reachable via `stop()`) — see REQ-PLY-126.
- **REQ-PLY-126** *(added 2026-09-15)*: Real bug fix, reported directly by the user: the REQ-PLY-124
  poll kept firing (`action=check`) after playback had stopped. Root cause — `stop()` alone only
  covers the RTSP-stream lifecycle; the poll belongs to the *SUNAPI connection's* lifecycle instead,
  which the consuming page owns (turning its own SUNAPI-connection toggle off, or reconnecting to a
  different device/channel, never calls this library's `stop()` at all). Fixed by extracting
  REQ-PLY-125's reset logic into a public `stopEarlyFireDetection()` method (idempotent — safe to call
  even when nothing was ever shown), which the consuming page MUST also call directly at both of its
  own connection-lifecycle boundaries: before tearing down an existing SUNAPI connection, and before
  establishing a new one (a reconnect to a possibly different device/channel must not let a poll
  started for the *previous* connection keep running against it). `stop()` itself now just delegates
  to this same method.
- **REQ-PLY-127** *(added 2026-09-15)*: Real bug fix, reported directly by the user: switching to a
  channel/device that does NOT support Box Temperature Detection or Temperature Difference left the
  *previous* channel's Min/Max dots/labels or active-rule banner visible, its data cached, and its
  Coordinate/Difference switch still showing "On" — REQ-PLY-119/122's own capability-flag setters only
  ever hid the *menu row*, with nothing forcing the already-rendered overlay content or the switch's
  own on/off indicator to reset on a capability *loss* specifically (distinct from REQ-PLY-125/126's
  own bug: this one is triggered by the capability flag transitioning `true` -> `false`, which can
  happen on a channel switch that never calls `stop()`/an explicit reset method at all — no new public
  method needed here, since the consuming page already re-sets `temperatureDetection`/
  `temperatureDifference` on every reconnect, see FR-8.8/8.9 in `wisenet-camera-discovery`'s
  `docs/window-ui/SRS.md`). On a `true` -> `false` transition of either property, the library MUST
  now also: clear the corresponding cached data (`onvifTemperatureReadingsByItemId`/
  `onvifActiveTemperatureDifferenceStates`, plus the Difference rule catalog — a stale catalog could
  otherwise resolve a same-named `RuleName` on the new channel to the wrong threshold), force-hide the
  corresponding overlay surface regardless of the switch's last user-set value, and reset that
  switch's own visual state back to Off.
- **REQ-PLY-128** *(added 2026-09-15, revised 2026-09-15)*: Real gap fix + new capability, both
  requested directly by the user with two real device captures as proof (one `tt:Class` classified
  `Fire`, the other `Smoke`, each alongside a generic `Other` `tt:ClassCandidate` at the identical
  `Likelihood`). Two parts: (1) **Parsing, revised**: the user asked directly whether this bare
  `<tt:Type Likelihood="...">` element (sibling to `tt:ClassCandidate` under `tt:Class`) actually
  conforms to the ONVIF standard — checked against ONVIF's own published `metadatastream.xsd` directly
  rather than assumed, which disproved this requirement's own original text (and this codebase's prior
  comments) calling it a non-standard vendor extension. The schema (`tt:Class` typed
  `ClassDescriptor`) marks `ClassCandidate` `<!-- Deprecated -->` explicitly; the bare `Type` element
  (`StringLikelihood` — string text, `Likelihood` as an attribute, `maxOccurs="unbounded"`) is the
  *current, standard, non-deprecated* field. `parseClassCandidates()` MUST therefore read the `Type`
  (`StringLikelihood`) list when a device reports any, and fall back to the deprecated `ClassCandidate`
  list only when it reports none at all — not a likelihood-based tie-break merge between the two
  (revised from this requirement's original "push first, let `Array.reduce` break ties" design, since
  a deprecated field must never outrank the standard one regardless of either's numeric `Likelihood`).
  MUST also handle more than one `Type` entry on a single object (schema-legal, `maxOccurs="unbounded"`
  — e.g. a device reporting both `Fire` and `Smoke` simultaneously), not just one. (2) **"Fire" row**:
  the "Onvif Event" group (REQ-PLY-121) MUST gain a second row, "Fire", sibling to "Smoke" and
  independently toggleable (both, either, or neither may be on at once) — filtering to objects whose
  class candidates include `Fire` (case-insensitive), the same shape "Smoke" already has for
  `Smoke`-classified objects. Each filtered box/label MUST show the object's Bounding Box, its
  Likelihood, and its Type (`Smoke`/`Fire`) — already satisfied by REQ-PLY-110/111/113's existing
  box/label rendering once (1) above makes the correct candidate available to select from.
- **REQ-PLY-129** *(added 2026-09-15)*: Real bug fix, reported directly by the user right after
  REQ-PLY-127 shipped: `stop()` already force-hid the "ONVIF Event"/"Coordinate"/"Difference"
  overlays (REQ-PLY-115/119/122's own `setVisible(false)`/`setTemperatureVisible(false)`/
  `setDifferenceVisible(false)` calls), but never reset the corresponding switch's own on/off
  indicator — so a switch left "On" before a `stop()` (any reconnect or channel change, including one
  that doesn't trigger REQ-PLY-127's own capability-*loss* cleanup because the capability itself stays
  `true` across it) kept displaying "On" indefinitely after the overlay was hidden, with no `onChange`
  ever firing to correct it since the user never re-clicked a switch that visually already read "On".
  `stop()` MUST now also reset `onvifOverlaySwitch`/the "Coordinate" switch/the "Difference" switch to
  Off (without firing their `onChange`, matching how `Switch.ts`'s `setValue()` already behaves) — the
  "Onvif Event" group's own "Smoke"/"Early Fire Detection" switches already got the equivalent fix
  under REQ-PLY-125.
- **REQ-PLY-130** *(added 2026-09-15)*: Real structural change, requested directly by the user: the
  flat "ONVIF Event" On/Off toggle (REQ-PLY-115/116) MUST always be folded into the "Onvif Event"
  submenu-trigger group (REQ-PLY-121), for every channel — superseding REQ-PLY-121's own gating, which
  only showed this group (replacing the flat toggle entirely) for a channel whose `earlyFireDetection`
  capability was `true`. Inside the group, the row MUST be renamed "Object Detection" (it toggles the
  same class/likelihood box+label overlay REQ-PLY-110/111/113 have always drawn from
  `tt:VideoAnalytics/tt:Frame` — the new name describes what it shows, not the ONVIF wire-shape it
  happens to be built from) and MUST stay visible only when `earlyFireDetection` is falsy for the
  current channel (a channel with Early Fire Detection already covers its objects via the more
  specific "Smoke"/"Fire" rows, REQ-PLY-121/128 — showing both would be redundant, not additive). The
  "Smoke"/"Fire"/"Early Fire Detection" rows (REQ-PLY-121/124/128) keep their existing
  `earlyFireDetection`-gated visibility, unchanged, now as sibling rows within the same
  always-shown group rather than the group itself appearing/disappearing as a whole.
- **REQ-PLY-131** *(added 2026-09-15)*: New capability, requested directly by the user with four real
  `onmeta` captures as proof. The "Onvif Event" group (REQ-PLY-121/130) MUST gain a "Motion Detection"
  Show/Hide row, unlike every other row in this group NOT gated by any capability flag — always visible,
  for every channel. **Trigger shapes**: the library MUST treat two structurally different ONVIF Event
  shapes as equivalent "this configured motion window just turned on/off" triggers (per explicit user
  answer, rather than picking one): (1) `tns1:VideoAnalytics/tnssamsung:MotionDetection` (a Wisenet
  vendor topic) — `tt:Data`'s `Motion` `tt:SimpleItem`, active when `"1"`; (2)
  `tns1:VideoSource/MotionAlarm` (the standard ONVIF Core topic) — `tt:Data`'s `State` `tt:SimpleItem`,
  active when `"true"`. Both shapes carry a `tt:Key/tt:SimpleItemDescription` Name="Window" Value — a
  0-based configured-window index — identifying which window fired. **Rendering**: while Show is on,
  for every window whose most recently received event was active, the library MUST draw a text label
  reading `"Motion Detection N"` where `N` is that window's 0-based index **plus 1** (index 0 → "Motion
  Detection 1", index 1 → "Motion Detection 2", etc.) at the bottom of the rendered video area (not the
  host element's full box — the actual, possibly letterboxed, video rect per REQ-PLY-112's own
  `object-fit: contain` mapping), and MUST blink the border around that same rendered video rect for as
  long as at least one window is active. A window whose most recent event turns inactive MUST have its
  label removed immediately (not after a delay/timeout) — per explicit user answer, matching
  REQ-PLY-122/123's own "remove on inactive, don't linger" Temperature Difference behavior rather than
  REQ-PLY-119/120's "never removed, accepted staleness" one. **Reset**: turning the overlay off (Hide,
  `stop()`, or an `earlyFireDetection`-loss transition) MUST hide the border/labels and reset the
  switch's own On/Off indicator (same REQ-PLY-129 pattern as every other row's switch), same as every
  other independently-toggleable overlay surface in this group.
- **REQ-PLY-132** *(added 2026-09-15)*: Real bug fix, found via code review right after REQ-PLY-130
  shipped: an `earlyFireDetection` capability transition from `false` to `true` (e.g. switching to a
  channel that supports Early Fire Detection while the "Object Detection" row's own toggle, REQ-PLY-130,
  was still On from a previous, non-capable channel) left `onvifOverlaySwitch`/the overlay's `visible`
  flag stale at `true`. `applyOnvifEventMenuStructure()` only hides the "Object Detection" row itself
  (`display:none`) on this transition — it does not reset the row's own switch or overlay flag — so
  with the group's "Smoke"/"Fire" rows both still Off, the box/label filter (REQ-PLY-121/128) fell
  through to its unfiltered branch and kept drawing every detected object's box/label, contradicting
  the group's own Smoke/Fire/Early Fire Detection switches, which all correctly read Off. The
  `earlyFireDetection` property setter MUST now also reset `onvifOverlaySwitch`/the overlay's `visible`
  flag to Off (without firing `onChange`, same `setValue()` contract as REQ-PLY-129) on this specific
  `false` -> `true` transition, same fix shape as REQ-PLY-127's capability-*loss* cleanup applied to a
  capability-*gain* transition instead.
- **REQ-PLY-133** *(added 2026-09-15)*: Real bug fix, reported directly by the user right after
  REQ-PLY-123 shipped ("Temperature Difference 정보표시를 blink 형식으로 수정해 주세요... State가 항상 True
  이기 때문에 몇초 후에 사라지게 합니다" — the badge must blink, and must self-expire a few seconds after
  its last trigger, because `State` is always `true`). Revises REQ-PLY-123's original "persistent until
  a `State: false` event" design, which never actually cleared a badge on any real device (`State` is
  never observed to be anything but `true`) and, combined with the badge never being removed any other
  way either, made the feature read as "not displaying" — it likely was displaying, just with no visual
  distinction between "just triggered" and "triggered once, arbitrarily long ago." Every currently-shown
  badge MUST now blink (same `step-start` on/off shape as REQ-PLY-131's Motion Detection border blink,
  not an eased fade), and each `RuleName`'s badge MUST auto-remove itself a fixed duration (5 seconds by
  default — not a value any device reports, since the one-shot event carries no duration of its own)
  after that rule's most recently received `State: true` event, restarting the countdown on every
  re-trigger rather than a fixed timer from first occurrence (so a repeatedly-triggering rule stays
  continuously visible). `State: false` handling is retained as a still-immediate removal in case a
  future/different firmware ever sends one, but is dead code against every device behavior confirmed so
  far. Pending expiry timers MUST be canceled on `stop()`/`disconnectedCallback()` so a timer from a
  torn-down session can't fire later.
- **REQ-PLY-134** *(added 2026-09-15)*: New "Temperature" Show/Hide row (Onvif Event group, see
  REQ-PLY-135), requested directly by the user with a real device capture as proof. While Show is On,
  the library MUST draw the configured Box Temperature Detection ROI catalog
  (`SunapiManager.getBoxTemperatureDetectionConfig()`, `/stw-cgi/eventsources.cgi?
  msubmenu=boxtemperaturedetection&action=view&Channel=<N>`, set here via the `temperatureRois`
  property — this element has no `eventsources.cgi` access of its own) as one axis-aligned
  bounding-rectangle box (of each ROI's `PolygonCoordinates`, not `Coordinates`' redundant 2-point
  short form) plus an `AreaName` label per configured ROI, coordinate-mapped the same
  `object-fit: contain` way `EarlyFireDetectionOverlayRule`'s own boxes already are (REQ-PLY-112).
  Each box's color MUST be driven by that area's latest known `tns1:RuleEngine/Radiometry/TemperatureAlarm`
  ONVIF event (`onvifMetadata.ts`'s `parseOnvifTemperatureAlarmEvents`), matched by `AreaName` (the
  event's `Areaname` `tt:SimpleItem`, not `RuleName`): **red** while `AlarmActive="true"`, **green**
  once a `AlarmActive="false"` for that same area is received, and a neutral gray while no alarm event
  has been received for that area yet (distinguishing "no data yet" from "confirmed not alarming").
  The live event's active/inactive states MUST both be tracked and colored — confirmed genuinely
  bidirectional with a second real device capture of `AlarmActive="false"` (unlike REQ-PLY-133's
  Temperature Difference, whose real device never sends `State: false`, requiring a blink+auto-expiry
  redesign instead; this event needs no such workaround). This row's own visibility MUST also require
  the live `Enable` flag from that same `getBoxTemperatureDetectionConfig()` response — see REQ-PLY-135.
- **REQ-PLY-135** *(added 2026-09-15)*: Two related changes, both requested directly by the user,
  confirmed by explicit answer to apply together: (1) **Menu consolidation**: the standalone
  "Temperature" submenu-trigger group (REQ-PLY-119/120/122/123) MUST be removed — its "Coordinate" and
  "Difference" rows MUST instead be folded into the "Onvif Event" group (REQ-PLY-130) as flat sibling
  rows, alongside "Object Detection"/"Smoke"/"Fire"/"Early Fire Detection"/"Motion Detection" and the
  new "Temperature" row (REQ-PLY-134) — same always-shown-group, independently-gated-row shape those
  already use, not a nested sub-flyout. (2) **`Enable`-based gating**: the live `Enable` flag from
  `getBoxTemperatureDetectionConfig()` (REQ-PLY-134) MUST gate all three Temperature-related rows
  jointly, *in addition to* (not replacing) each row's own existing `attributes.cgi`-based capability
  flag — "Coordinate" requires `temperatureDetection && temperatureRoiEnable`, "Difference" requires
  `temperatureDifference && temperatureRoiEnable`, and "Temperature" (no `attributes.cgi` capability of
  its own) requires only `temperatureRoiEnable`. A `temperatureRoiEnable` `true` -> `false` transition
  MUST reset all three rows' switches/overlays/cached data at once (the union of what
  `temperatureDetection`'s and `temperatureDifference`'s own capability-*loss* cleanup, REQ-PLY-127,
  already do individually, plus the new "Temperature" row's own), same "switch value doesn't imply
  `onChange`" reset shape REQ-PLY-127/129 already established.
- **REQ-PLY-136** *(added 2026-09-15)*: Revises REQ-PLY-131, requested directly by the user with real
  `attributes.cgi`/`eventsources.cgi` captures as proof. **Capability gate**: the "Motion Detection" row
  MUST NOT be shown unconditionally any more — it MUST require `attributes.cgi`'s per-channel
  `Eventsource/Support/VA.MotionDetection` flag, same `attributes.cgi`-derived-property shape every
  other row in the "Onvif Event" group already uses (`motionDetection`, mirroring
  `temperatureDetection`/`earlyFireDetection`). **ROI overlay**: while Show is on, the library MUST also
  draw the channel's configured Motion Detection ROI catalog
  (`SunapiManager.getMotionDetectionConfig()`, `/stw-cgi/eventsources.cgi?msubmenu=videoanalysis2&
  action=view&Channel=<N>`, filtered to the response entry whose `DetectionType` is `"MotionDetection"`)
  as one axis-aligned bounding-rectangle box (of each ROI's `Coordinates` polygon) plus a `"ROI N"`
  label per configured ROI, coordinate-mapped the same `object-fit: contain` way REQ-PLY-112 established.
  **Per-ROI blink, replacing the whole-video border**: REQ-PLY-131's original design (a single border
  blinking around the entire video whenever any window was active) MUST be removed. Instead, only the
  specific ROI box whose `roiIndex` matches a currently-active window MUST blink — confirmed by explicit
  user answer, the join is `roiIndex === windowIndex + 1` (ONVIF's `Window` is 0-based, this endpoint's
  own `ROI` numbering is 1-based). A window with no matching ROI in the catalog draws nothing extra (no
  error, no fallback highlight). The pre-existing "Motion Detection N" bottom-of-video labels
  (REQ-PLY-131) are unchanged by this revision. **Reset**: turning the capability off (a
  `motionDetection` `true` -> `false` transition), `stop()`, or Hide MUST reset the row's switch and
  clear/hide the ROI boxes and bottom labels, same REQ-PLY-127/129 pattern every other row in this group
  already follows.
- **REQ-PLY-137** *(added 2026-09-15)*: Real bug fix, reported directly by the user against a real
  device capture: REQ-PLY-136's ROI boxes MUST NOT be rendered as the axis-aligned bounding rectangle
  of each ROI's `Coordinates` polygon — a real ROI (up to `MaxROI` points per `attributes.cgi`, `= 8` on
  the reporting device) is not guaranteed to be axis-aligned, and a real capture's ROI 2 was a rotated
  quadrilateral whose bounding-box approximation drew a box in the wrong position covering a
  significantly larger area than the actual configured zone. Each box MUST instead be clipped
  (`clip-path`) to the *exact* polygon outline, not just its bounding rectangle; since a `border` cannot
  correctly trace a `clip-path`'d element's own diagonal edges, each box MUST be rendered as a filled
  region (translucent background-color) rather than a bordered one, with the existing blink animation
  (REQ-PLY-136) now varying `background-color` instead of `border-color`. The box's `left`/`top`/
  `width`/`height` (and the `"ROI N"` label's position) still use the polygon's own bounding rectangle —
  only what visibly *paints* within that rectangle changes.
- **REQ-PLY-138** *(added 2026-09-16)*: Requested directly by the user, with the exact `attributes.cgi`
  attribute given: REQ-PLY-137's `clip-path`-as-exact-polygon rendering MUST only apply when the
  channel's device-wide `attributes.cgi` `Eventsource/Support/ROIType` is exactly `"Polygon"` — the
  consuming page sets a new `motionDetectionRoiType` property (`'Rectangle'` | `'Polygon'`) after
  reading that flag, same "this element has no `attributes.cgi` access of its own" shape as every other
  capability property. When `ROIType` is anything other than `"Polygon"` (including absent —
  `"Rectangle"` MUST be the fallback), a Motion Detection ROI's `Coordinates` MUST be interpreted as
  exactly two points, `[topLeft, bottomRight]`, not an arbitrary polygon — the box MUST be drawn as the
  plain axis-aligned rectangle those two corners describe (no `clip-path` at all, since a 2-point
  `clip-path: polygon(...)` is invalid CSS whose cross-browser behavior on failure isn't guaranteed).
  The library itself (not having `attributes.cgi` access) MUST default to `'Polygon'` when
  `motionDetectionRoiType` is never set by the consuming page at all — preserving REQ-PLY-137's own
  already-verified real-capture (Polygon-shaped) behavior for a consuming page that hasn't been updated
  to set this new property yet, rather than silently reverting to the old, already-fixed bounding-box
  bug for exactly the callers least likely to have the new capability wiring.
- **REQ-PLY-139** *(added 2026-09-16)*: Two related, real bug fixes, both reported directly by the user
  against real device data. **(1) Inactive Motion Detection events with no `Window` index MUST clear
  every currently-active window, not be dropped.** A real device's inactive-condition event (`tt:Data`'s
  `Motion="0"`/`State="false"`) omits `tt:Key`/`Window` entirely on BOTH topic shapes — confirmed live,
  unlike every active-condition capture seen so far, which always includes it. The library MUST NOT
  silently discard such an event (the original behavior, which left `onvifActiveMotionDetectionWindows`
  — and so the "Motion Detection N" label/ROI blink — stuck active forever once a device sent this
  shape); instead, an inactive event with no `windowIndex` MUST clear the *entire* active-window set,
  since there is no way to know which single window it refers to. An active event with no `windowIndex`
  (unobserved on any real device so far) is still dropped — there is nothing sensible to activate
  without an index. **(2) ROI boxes MUST have a transparent interior — only the border/outline MAY be
  visually filled/blink.** REQ-PLY-137/138's filled-interior design (a translucent or opaque fill
  covering the ROI's entire clipped/bounding area) visibly obscured the video underneath a large ROI,
  confirmed by the user with a screenshot. The library MUST instead draw a hollow shape in both
  `motionDetectionRoiType` modes: `'Rectangle'` (and any `'Polygon'`-typed ROI with fewer than 3 points)
  MUST use a real, unclipped CSS border (no `clip-path` at all, so the border paints normally, exactly
  as REQ-PLY-138 already established); `'Polygon'` (3+ points) MUST draw a thin ring — the exact outer
  polygon combined with a smaller polygon inset toward its own centroid, using an evenodd `clip-path`
  so the interior between the two paints is left transparent — since a `border` still cannot trace a
  `clip-path`'d element's own diagonal edges (REQ-PLY-137's own finding still applies). The blink
  animation MUST still apply only to whichever visual property that mode's static appearance actually
  uses (`border-color` for the rectangle case, `background-color` for the ring's own thin fill area).
- **REQ-PLY-140** *(added 2026-09-16)*: Real bug fix, reported directly by the user with a real device
  capture (a near-full-frame Fire detection, `BoundingBox` spanning almost the entire 2048x1536 video,
  `top="0.0"`). REQ-PLY-113's "label sits above its anchor" (`translateY(-100%)`) placement pushes the
  label entirely outside the overlay container's own visible bounds when the anchor (bounding-box top
  edge, or the mapped `CenterOfGravity` when no bounding box is present) is at or near the container's
  own top edge — Object Id/Type/Likelihood all still rendered, but effectively invisible. The library
  MUST instead place the label below the anchor (flush against it, not offset) whenever the anchor's
  own distance from the container's top is under a small fixed margin (an estimate of the label's own
  rendered height — not measured via a synchronous DOM layout read, which this class deliberately
  avoids elsewhere per REQ-PLY-112's own `ResizeObserver` rationale). This decision MUST be
  recomputed every `render()` call (not fixed once at node-creation time, unlike this pooled label's
  other static styling), since it depends on that render's own computed anchor position.
- **REQ-PLY-141** *(added 2026-09-16)*: New "Fire Detection" context-menu row (Onvif Event group),
  requested directly by the user with two real device captures as proof, driven by a new live
  `tns1:RuleEngine/Detection/EarlyFireDetection` ONVIF Event (`onvifMetadata.ts`'s
  `parseOnvifEarlyFireDetectionEvents`, `RuleName`/`State` `tt:SimpleItem`s under `tt:Source`/`tt:Data`
  — confirmed by the user to be genuinely bidirectional: `State="true"` on trigger, `State="false"` on
  end, not one-shot like REQ-PLY-133's Temperature Difference). While Show is On, the library MUST draw
  a `"Fire Detection <RuleName>"` text label at the bottom of the video for every rule whose most
  recently received `State` was `true`, added immediately on `State="true"` and removed immediately on
  `State="false"` — same bottom-anchored placement (tracking the rendered, possibly letterboxed video
  rect, not the host element's full box) and per-key accumulate/remove shape REQ-PLY-131's "Motion
  Detection N" labels already use, per the user's own explicit request to mirror that row's behavior.
  This row MUST be a standalone row with its own independent Show/Hide switch — confirmed by explicit
  user answer — NOT folded into the pre-existing, unrelated "Early Fire Detection" row (REQ-PLY-121/124,
  which draws a `SunapiManager`-polled rule catalog as coordinate-mapped boxes, a completely different
  data source despite the overlapping ONVIF topic name). Unlike "Motion Detection" (which has since
  grown `attributes.cgi` capability gating), this row MUST NOT be capability-gated — always shown for
  every channel, per the user's own explicit choice when asked directly.
- **REQ-PLY-142** *(added 2026-09-16)*: Three new context-menu rows (Onvif Event group) — "Digital
  Input", "Relay", "Audio Detection" — requested directly by the user, all three found batched together
  in a single real initial-connect `onmeta` dump alongside Motion Detection/Early Fire Detection.
  Confirmed by explicit user answer: each is its own standalone row with its own independent Show/Hide
  switch (not combined into one row), same shape as REQ-PLY-141's "Fire Detection", and same
  deliberately-not-capability-gated, always-shown-for-every-channel choice. Each is driven by its own
  new live ONVIF Event, parsed by `onvifMetadata.ts`:
  - **Digital Input** (`tns1:Device/tns1:Trigger/tnssamsung:DigitalInput`, `parseOnvifDigitalInputEvents`):
    `Index`/`AlarmInID` under `tt:Source`, `Level` (`"true"`/`"false"`) under `tt:Data`. While Show is
    On, the library MUST draw a `"Digital Input <AlarmInID>"` label for every currently-active
    (`Level="true"`) alarm input, added/removed immediately on each transition, keyed by `AlarmInID` (not
    `Index`).
  - **Relay** (`tns1:Device/tns1:Trigger/tns1:Relay`, the standard ONVIF Core relay-output topic,
    `parseOnvifRelayEvents`): `RelayToken` under `tt:Source`, `LogicalState` under `tt:Data` — the
    standard ONVIF `RelayLogicalState` enum string `"active"`/`"inactive"`, NOT the `"true"`/`"false"`
    convention every other event in this file uses. While Show is On, the library MUST draw a
    `"Relay <N>"` label for every currently-active (`LogicalState="active"`) relay, `N` being the
    token's own trailing digit(s) (e.g. `"Relay-1"` → `"1"`), falling back to the raw token when it has
    none, keyed by `RelayToken`.
  - **Audio Detection** (`tns1:AudioSource/tnssamsung:AudioDetection`, `parseOnvifAudioDetectionEvents`):
    `AudioSourceToken` under `tt:Source`; `tt:Data` carries *two* boolean fields, `Audio` and `State`
    (both `"false"` in the one real capture given) — the library MUST read active/inactive from `State`
    (this file's own established canonical field name for every other event here), not `Audio`. While
    Show is On, the library MUST draw a plain `"Audio Detection"` label (no per-source suffix) for as
    long as at least one source is active.
  All three MUST use the same bottom-anchored, rendered-video-rect-tracking placement and per-key
  accumulate-on-active/remove-on-inactive shape REQ-PLY-131/141 already established.
- **REQ-PLY-143** *(added 2026-09-16)*: Two corrections to REQ-PLY-142, both confirmed directly by the
  user against real hardware, display behavior unchanged (still show-only-while-active, same as
  REQ-PLY-131/141 — an explicit user choice, not REQ-PLY-142's default assumption). **(1) A second topic
  form for both Digital Input and Relay.** Real devices have been observed sending a shorter form
  without the embedded `tns1:` before `Trigger` — `tns1:Device/Trigger/DigitalInput` and
  `tns1:Device/Trigger/Relay` — alongside the longer forms REQ-PLY-142 already handled
  (`tns1:Device/tns1:Trigger/tnssamsung:DigitalInput`/`tns1:Device/tns1:Trigger/tns1:Relay`). The library
  MUST treat both forms as equivalent for each event type (matched independently, not one replacing the
  other), same "accept every topic-shape variant a real device sends" precedent
  `OnvifMotionDetectionEvent`'s own two topic shapes already set. **(2) A second wire shape for Relay.**
  In addition to the standard ONVIF Core `RelayToken`/`LogicalState` shape (REQ-PLY-142), a Relay
  notification MAY instead carry the same `Index`/`AlarmOutID`/`Level` shape Digital Input uses
  (`AlarmOutID` in place of `AlarmInID`) — confirmed by explicit user answer: the library MUST support
  BOTH shapes (not replace the existing one), preferring `RelayToken`/`LogicalState` when a notification
  carries both. The "Relay `<N>`" label's join key/number MUST normalize either shape to one identifier
  (`RelayToken` verbatim, or `AlarmOutID` when that shape is used instead).
- **REQ-PLY-144** *(added 2026-09-16)*: Requested directly by the user. Turning the "Motion Detection"
  row's Show/Hide switch back ON MUST re-fetch the channel's Motion Detection ROI catalog (the same
  `SunapiManager.getMotionDetectionConfig()` REQ-PLY-136 already established), not only rely on the
  one-shot eager fetch the consuming page makes when the `motionDetection` capability is first
  detected — a channel's ROI configuration can change after connecting, and the eager fetch alone would
  otherwise never pick that up short of a full reconnect. The switch's own `onChange` MUST dispatch a
  new `'motiondetectionshow'` DOM event carrying `{ channel, visible }` (the same `{channel, visible}`
  shape REQ-PLY-124's `'earlyfiredetectionshow'` already uses) on every toggle, not only when turning
  on — this element has no `eventsources.cgi` access of its own (same reasoning
  `temperatureDifferenceRuleCatalog`'s own field comment gives), so the consuming page is what actually
  performs the re-fetch and pushes the result back in via the existing `motionDetectionRois` property.
- **REQ-PLY-145**: Real bug fix, reported directly by the user with a screenshot: "Motion Detection",
  "Fire Detection" (REQ-PLY-141), "Digital Input"/"Relay"/"Audio Detection" (REQ-PLY-142/143) each
  computed their own bottom-of-video label row independently, so whenever more than one was
  simultaneously visible their rows rendered on top of each other, producing illegible overlapping
  text. The library MUST merge all five into one shared bottom-anchored label row: a single container
  (`onvif-bottom-event-labels-overlay`) and one pooled label class (`onvif-bottom-event-label`) laid out
  with ordinary `flex-wrap` flow — not five independently-computed absolute positions — so any
  combination of simultaneously-active labels lays out left-to-right, wrapping instead of overlapping.
  Each type's own Show/Hide switch continues to gate only whether *that* type's labels are included in
  the one combined list (computed fresh on every `render()` call from all five flags/data sources
  together); it no longer drives a container of its own. Because visibility is now decided inside
  `render()` itself rather than by a switch's own container-hidden side effect, each of the five
  switches' `onChange` handlers MUST unconditionally re-render on every toggle (not only when turning
  on), and `stop()` MUST also re-render once after resetting all five flags to `false`, or a switch
  turned off would leave its own stale labels on screen until an unrelated event next changed the list.
- **REQ-PLY-146** *(added 2026-09-17)*: Requested directly by the user: the Motion Detection ROI
  overlay's visual style (REQ-PLY-136 rectangle border/REQ-PLY-137/138 polygon ring/REQ-PLY-139 hollow
  interior) MUST be restyled to look modern, with no change to the underlying rendering technique (a
  real `border` for Rectangle mode, the evenodd multi-subpath `clip-path` ring for Polygon mode) or to
  any data flow. The border width MUST be reduced from 4px to 2px, and Rectangle mode MUST gain rounded
  corners. Both modes MUST use an accent-color palette (cyan at rest, red while active) with a soft glow
  — `box-shadow` for the Rectangle border, `filter: drop-shadow` for the Polygon ring specifically
  because `filter` is applied after `clip-path` and so traces the ring's own clipped shape, unlike
  `box-shadow` which would draw around the element's full rectangular bounding box regardless of the
  clip. The active-state blink MUST use an eased `ease-in-out` animation (not the previous hard
  `step-start` on/off flicker), and the bottom ROI label MUST show a small color-coded status dot
  (`::before`) that switches from cyan to red together with the ROI's own active state.
- **REQ-PLY-149** *(added 2026-12-22, issue #6)*: Real bug fix: fullscreen MUST follow this element's real state.
  (1) The document-level key handler MUST act only on **F11**, only when the event is not
  `defaultPrevented`, not from an editable target (`input`/`textarea`/`select`/contenteditable), and only
  when this element is the fullscreen element or holds the focus. Escape MUST NOT be handled: browsers
  leave element fullscreen on Escape themselves, and handling it *entered* fullscreen whenever the host
  page closed its own popup with Escape. (2) The `fullscreen` getter MUST return
  `document.fullscreenElement === this` (vendor fallbacks), and the setter MUST enter or leave fullscreen
  only when the value differs from that state (`true` used to toggle, `false` only cleared a flag).
  (3) `exitHandler()` MUST react, and dispatch `changefullscreen`, only when this element enters or leaves
  fullscreen, not for another element's change. Detection MUST use the standard `fullscreenElement`
  (the old `fullScreenElement`, capital S, is undefined in current browsers). Helpers:
  `util/fullscreen.ts`. **Behavior change for hosts:** a host that answers `changefullscreen` by writing
  `fullscreen = !fullscreen` (wisenet-camera-discovery's FR-11.1, kept from its legacy page) now exits
  fullscreen right after entering it, because the setter acts; such a host must drop that echo.
- **REQ-PLY-174** *(added 2027-01-01)*: Real bug fix. The audio format of AAC and Opus is known only with the first sound, a moment after the first
  picture, and needs another init segment. The player threw away all waiting segments then, often with the first key frame, and after an init segment
  a browser shows nothing until the next key frame. Live, the first segments MUST wait for the audio format, 300 ms at most and only when the SDP
  says that there is such sound, and waiting video segments MUST be kept.
- **REQ-PLY-175** *(added 2027-01-02)*: The context menu, its tooltips, the skip notice ("10 seconds") and the announcements of REQ-PLY-176 MUST be in the
  language of the nearest `lang` attribute (the element itself, its ancestors, also through a shadow root), and MUST follow a change of it on the element
  or on `<html>`. Languages: ko, ja, zh-CN, zh-TW, es, fr, de, pt. Others, and no `lang`, MUST give English. The browser's language is not used. What a
  row does MUST NOT depend on its text.
- **REQ-PLY-176** *(added 2027-01-02)*: The context menu MUST be usable with the keyboard (README) and have menu roles and states. No key may leave it.
  It takes the focus only if the player had it, and gives it back. The player MUST have the role `group` and a name by default, which `role` and `aria-label`
  on the element replace. A lost stream, its return and giving up MUST each be announced once (`role="status"`). The network ball MUST be a button whose
  name says the state. With `prefers-reduced-motion: reduce`, endless blinking MUST stand still in its alarm color. The player MUST NOT become a tab stop by itself.
- **REQ-PLY-177** *(added 2027-01-02)*: `PlaybackGroup` MUST play several playback players at the same recording time, and pause, resume, seek, change the speed
  (also backwards) and stop them together. A channel more than `tolerance` (default 300 ms, times the speed) ahead of the slowest MUST be paused until
  the slowest has come after it. A channel without a recording time for 3 s MUST NOT hold the others. A player that refuses a request MUST NOT keep
  the others from it (`membererror`). It MUST NOT seek to correct a difference.
- **REQ-PLY-178** *(added 2027-01-02)*: `observe(observer)` MUST call every observer for every event and return a function that ends it. `addEventListener()` keeps
  only the first listener of each name, as before. An error in an observer MUST NOT reach the player.
- **REQ-PLY-179** *(added 2027-01-02)*: `getDiagnostics()` and `saveDiagnostics(filename?)` MUST give version, browser, settings, state, counts, up to 500 events (the first 100
  always stay) and up to 1440 samples. Only listed events, fields, RTSP headers and SDP lines may get in. Host, user name, password, session key,
  pictures and metadata MUST NOT, also not inside an error text. It is always recorded, in memory only. In the menu: "Save diagnostics".
- **REQ-PLY-180** *(added 2027-01-02)*: With `stallTimeout` > 0 a playing stream MUST be started again when data came within the last 3 s but no new picture for that many
  seconds: `stalled` (`seconds`), then as after a lost stream (REQ-PLY-157), error `0x0212`. Without a picture in between, each further wait MUST be twice
  as long, up to 300 s. Hidden page, pause and a `<video>` the browser does not let start MUST NOT count. Default 0: off.
- **REQ-PLY-181** *(added 2027-01-02)*: With `multipleListeners`, `addEventListener()` MUST keep every listener once. Default off: REQ-PLY-178.
- **REQ-PLY-173** *(added 2027-01-01)*: Where there is no `MediaSource` but a `ManagedMediaSource` (iPhone, Safari 17.1), the player MUST use that, with
  `disableRemotePlayback` and `playsInline` set on the `<video>`.
- **REQ-PLY-172** *(added 2027-01-01)*: `setAutoProfile({ small, large, width })` MUST play the profile `small` while the element is narrower than `width`
  (default 640) screen pixels, else `large`; 10 % around the limit change nothing. A change opens the stream again, so it waits 1 s, and is not made in
  playback or while something records or takes pictures. `profilechange` (`profile`) tells it. `null` ends it.
- **REQ-PLY-171** *(added 2027-01-01)*: With `suspendWhenHidden` (off by default), live video that is not seen for 5 s (another tab, scrolled away) MUST be
  closed and opened again when it is seen. `suspended` and the event `suspended` tell it. Not while something records or takes pictures, in
  Picture-in-Picture, or while talking. `stop()` by the page ends it.
- **REQ-PLY-170** *(added 2027-01-01)*: `targetLatency` (100 to 10000 ms; `null` by default) MUST keep live video in a `<video>` that far behind what has
  arrived: by playing up to 15 % faster or slower, and by a jump when it is more than 2 s too late. Without it nothing changes.
- **REQ-PLY-169** *(added 2027-01-01)*: Live H.264 and H.265 in a `<canvas>` MUST be decoded by the browser (`VideoDecoder`), which can use the graphics
  card. When that is not there, fails, or holds back 16 pictures, the built-in WASM decoder MUST go on from the last key frame. `videoDecoder = 'wasm'`
  always takes that one. Playback and step play always do.
- **REQ-PLY-168** *(added 2027-01-01)*: After `startEventRecording({ before, after, events, audio, maxBytes })` the element MUST dispatch `recorded` with
  one MP4 file for each ONVIF event (motion, fire, temperature alarm, digital input, relay, audio) or `triggerRecording()`: from `before` s (default 5)
  earlier, back to a key frame, until `after` s (default 10) after it has ended. Events that overlap share a file, named in `events`. A state that
  the camera never ends counts for 5 minutes. At most 64 MiB are kept from before an event.
- **REQ-PLY-167** *(added 2027-01-01)*: `setPictureCallback(callback, { fps, width })` MUST give the shown picture as an `ImageBitmap`, at most `fps`
  times per second (default 5), in both renderers. One at a time: while the callback's promise is pending no other comes. The bitmap is closed after it.
- **REQ-PLY-166** *(added 2027-01-01)*: `startRecording({ audio, maxBytes })` and `stopRecording()` MUST make ordinary MP4 files (one `mdat`, `moov` at the
  end) of what is shown, without encoding again, from the next key frame on. `stopRecording()` returns them: one, or more when the format changed or
  more than 5 s are missing. At `maxBytes` (default 1 GiB) `recordingfull` comes. The page's own `mediaCallback` MUST NOT notice a recording.
- **REQ-PLY-165** *(added 2027-01-01)*: `mediaCallback` MUST also work for a `<canvas>` player, for H.264, H.265, VP9 and AV1 with AAC or Opus
  sound. MJPEG and VP8 have no MP4 form here, and G.711/G.726 sound is left out (only the `<video>` player encodes it). The init segment comes with the next key frame.
- **REQ-PLY-164** *(added 2027-01-01)*: `capture(filename, { overlay: true })` MUST put the event boxes and labels that are shown into the picture,
  at their place and in the size of the video. If that fails, the picture comes without them; `overlay` in the `capture` event says which.
- **REQ-PLY-163** *(added 2027-01-01)*: With the attribute or property `shortcuts` (off by default), and only while the player has the focus: Space or
  K pause and resume, M sound, F fullscreen, C capture with the overlay, P Picture-in-Picture, arrow up and down the volume. Keys with Ctrl, Alt
  or Meta, keys typed into a field, and keys that the page handled MUST be left alone.
- **REQ-PLY-162** *(added 2027-01-01)*: `requestPictureInPicture()`, `exitPictureInPicture()` and `pictureInPicture`, for the `<video>` renderer. Anything
  else MUST be rejected with `NotSupportedError`. The event boxes are not in that window.
- **REQ-PLY-161** *(added 2027-01-01)*: `setAudioOutput(deviceId)` MUST choose the speaker in both renderers, also for later streams of the
  element. It rejects when the speaker cannot be used, and the one before stays.
- **REQ-PLY-160** *(added 2027-01-01)*: While a stream plays, the boxes of the last ONVIF frame MUST disappear when no new frame has come for
  `onvifFrameTimeout` ms (default 5000; 0: never). In a pause they stay. Event labels are not affected: they end with their own event.
- **REQ-PLY-159** *(added 2027-01-01)*: In the MP4 segments of VP9 and AV1, each sample MUST say whether it is a key frame. Chrome believes
  this for these two; the first sample of every segment was always called one. When the player started the media again because the audio
  format became known, the browser decoded from a picture that was none, and the video failed. H.264, H.265 and MJPEG segments stay as they were.
- **REQ-PLY-158** *(added 2027-01-01)*: `type` MUST also decide for VP8, VP9 and AV1: `canvas` always, `video` only where the browser can play
  the codec in a `<video>`. `codec` MUST take `VP8`, `VP9` and `AV1`, and the statistics panel MUST name them.
- **REQ-PLY-157** *(added 2027-01-01)*: After a lost stream (Live and Playback; the error codes of §4.5 that always did this) the element
  MUST connect again by itself: the first time at once, then after 1, 2, 4, 8 ... s, at most `reconnectMaxDelay` (default 10000 ms) each. A
  stream that played for 10 s starts the count again. `reconnectMaxAttempts` (default 0: no limit) ends it. Both are also attributes
  (`reconnectmaxdelay`, `reconnectmaxattempts`); anything but a whole number from 0 MUST be refused with `0x0414`. Before each attempt the
  element MUST dispatch `reconnecting` (`error`, `attempt`, `maxAttempts`, `delay`), and at the end `reconnectfailed` (`error`, `attempts`)
  followed by `statechange`. `stop()`, `play()` and a discarded `player` MUST end a waiting attempt. The `error` event of each lost
  connection stays as it was. A first connection that fails is still not repeated.
- **REQ-PLY-156** *(added 2026-12-31)*: Once a second while its connection is open, the element MUST dispatch `statistics` with
  `detail.statistics = { type: 'recv', bits, totalBits }`: what the WebSocket received in the last second and since it was opened, with video,
  audio, metadata and RTSP. The decoded bytes of `type: 'fps'` have the video only and exist only with a `<video>`. A listener that knows
  only the other types is not affected. The **Total** of the statistics panel MUST be the video's running total (it was a sum of totals).
- **REQ-PLY-155** *(added 2026-12-31)*: In Live at normal speed, the decode clock MUST NOT drift away from the presentation clock (the RTP
  time) without limit. The durations are not always the real intervals: a mean cut to whole milliseconds for uneven pictures, 1 s at most for a
  gap. The difference reached 36 s in a session of about 50 minutes (wisenet-camera-discovery issue #183): audio is placed by the decode clock,
  and recordings made from `mediaCallback` did not play. A difference of more than 100 ms to the latest picture so far is taken back in
  small steps. The presentation times MUST stay as they are, even pictures keep their durations, reordered ones their offsets, and a
  difference over 60 s is a jump of the camera's clock and is left alone.
- **REQ-PLY-154** *(added 2026-12-31)*: While an MJPEG stream plays as H.264 that the player encodes itself, setting `mediaCallback` MUST
  make the next picture a key frame. Otherwise a host that records waits for the next regular one, every 60 pictures: up to a minute at 1 fps
  (wisenet-camera-discovery issue #169). Setting it to `null` changes nothing.
- **REQ-PLY-153** *(added 2026-12-31)*: The element MUST have a property `mediaCallback`. While it is set, it is called with what a
  `<video>` tag player gives to its `SourceBuffer`: the init segment (`{ type: 'init', data }`), and every video and audio sample
  with its decode time, duration, composition offset and whether it is a key frame. A host can so record the stream without encoding it again.
  It MUST stay set over `stop()`/`play()`, get the init segment at once when there is one already, get samples whose segment the
  player drops because its queue is full, and MUST NOT disturb the video when it throws. For a `<canvas>`
  player see REQ-PLY-165. It is never called for backup. Without it nothing changes.
- **REQ-PLY-152** *(added 2026-12-30)*: Real bug fix: in `<video>` tag mode, an H.264 SPS that has no
  `bitstream_restriction` and allows at most one reference frame MUST be given to the browser with
  `max_num_reorder_frames = 0`, in the init segment and inside the frames. Without it the decoder holds back as many
  frames as the level allows (0.6 s for the 640x480, 10 fps channels of a PNM-C32083RVQ), and on some connections
  up to a third of the frames came too late to be shown. An SPS that has the information, allows more reference
  frames, or cannot be read completely MUST stay unchanged.
- **REQ-PLY-151** *(added 2026-12-28)*: Real bug fix: in Live mode, when the first audio position computed from the
  camera's clock is more than 2 s from the video position, audio MUST start at the video position instead.
  A TNM-C2712TDR stamps channel 1's audio 30 s behind its video (RTCP sender reports). The position was
  negative, so every audio frame was dropped, the `SourceBuffer` had no range with both tracks, and the video
  froze after its first frames while the state stayed PLAYING. Audio and video are then matched by arrival, so
  lip sync is approximate for such a camera. Playback mode is unchanged.
- **REQ-PLY-150** *(added 2026-12-22, issue #7)*: Real bug fix: after `stop()`, timestamps still delivered from the
  stopped session MUST be dropped (neither `_localTimestamp`/`_currentTimestamp` updated nor `timestamp`
  dispatched) until `play()` or a PLAYING transition. `generateRTSPURL()`'s camera playback branch prefers
  `_localTimestamp` to `startTime`, so a late frame that refilled it made the next `play()` resume the
  stopped session: on a TNM-C2712TDR, `startTime` 03:36:32 played from 01:48:22.
- **REQ-PLY-148** *(added 2026-12-16)*: Real bug fix: the `iframe` attribute MUST be read as a boolean —
  present-and-empty or `"true"` is on; `"false"`, any other value, or a removed attribute is off
  (`util/booleanAttribute.ts` `parseBooleanAttribute()`, same rule `controls`/`secure` already used), both
  in `attributeChangedCallback` and at connect. Previously any change set it on, so the `iframe = false`
  setter (which writes `"false"`) and `removeAttribute('iframe')` turned I-frame-only ON. It still takes
  effect at the next `play()`, as the RTSP URL's `iframe` query parameter. `multicast` keeps the old
  presence-only behavior (unchanged, not requested).

- **REQ-PLY-147** *(added 2026-09-17)*: Real bug fix, reported directly by the user: the Motion
  Detection ROI's "ROI N" label MUST NOT render outside the video's own visible bounds. The label
  previously sat above the ROI box's top-left corner via a static `translateY(-100%)` regardless of the
  box's own position — when the box's top edge was at or near the very top of the rendered video
  (`minY` below `LABEL_MIN_TOP_MARGIN_PX`), this pushed the label past the overlay container's own top
  edge, outside the visible video area entirely. The label MUST instead flip to sit just below/
  overlapping the box's top edge (`translateY(0)`) whenever there is insufficient room above it — the
  same flip REQ-PLY-140 already established for the `VideoAnalytics` object label.

## 5. Server requirements (`src/server`)

### 5.1 REST API — `/api/youtube`

- **REQ-SRV-001**: `GET /api/youtube/probe?url=<youtube-url>` MUST return `400` if `url` is missing, `502` if
  `yt-dlp` fails or returns no resolvable video formats, and otherwise `200` with `{ youtubeUrl, videoId, title,
  durationSec, maxHeight, availableResolutions, sourceVideoCodecs, sourceAudioCodecs }`.

### 5.2 REST API — `/api/sessions`

- **REQ-SRV-010**: `POST /api/sessions` MUST validate: `youtubeUrl` (http(s) URL string), `resolutionHeight` (one
  of the fixed resolution ladder), `videoCodec` (one of `MJPEG`/`H264`/`H265`/`AV1`/`VP8`/`VP9`), `audioCodec` (one
  of `OPUS`/`AAC`/`G711`/`G726`), `audioBitrateKbps` (1–512), `username`/`password` (each a string; MUST be either
  both empty — an unauthenticated session, REQ-SRV-043a — or both non-empty, never one empty and the other not),
  an optional non-negative-integer `channel`, an optional boolean `bFrames` (default `true`), and an optional `digestAlgorithm` (`'MD5'` default, or `'SHA-256'` —
  selects which algorithm the bridge's RTSP Digest challenge, REQ-SRV-043, uses; irrelevant and ignored when
  `username`/`password` are empty). Any violation MUST return `400` with a descriptive `error`.
- **REQ-SRV-011**: If `channel` is given and already occupied by a `starting`/`live` session, the request MUST
  return `409`. If occupied by a `stopped`/`failed` session, that session MUST be deleted and the channel reused.
- **REQ-SRV-012**: If the installed `ffmpeg` build has no encoder for the requested `videoCodec`/`audioCodec`, the
  request MUST return `422` before any transcode process is spawned.
- **REQ-SRV-013**: If `yt-dlp` probing of `youtubeUrl` fails, the request MUST return `502`.
- **REQ-SRV-014**: On success, the request MUST return `201` with the created session (password omitted) at
  `status: "starting"`, and the transcode MUST start asynchronously (the HTTP response MUST NOT block on it).
- **REQ-SRV-015**: `GET /api/sessions` MUST list all sessions (password omitted from each). `GET
  /api/sessions/:id` MUST return `404` for an unknown id, else the session (password omitted).
- **REQ-SRV-016**: `DELETE /api/sessions/:id` MUST return `404` for an unknown id; otherwise it MUST stop the
  session's transcode processes, remove the session, and return `204`.
- **REQ-SRV-017** *(added 2027-01-01)*: `youtubeUrl` MAY be `test:pattern` instead of an address, here and in `/api/youtube/probe`: `ffmpeg`
  then makes the picture (`testsrc2`, 30 fps) and a 440 Hz tone itself. `yt-dlp` MUST NOT be started, no internet is needed, and the session
  runs until it is deleted.
- **REQ-SRV-018** *(added 2027-01-02)*: `youtubeUrl` MAY be `file:<path>` or `camera:<name>`, here and in `/api/youtube/probe`, if it is in
  `GET /api/sources`; else `400`. A file MUST be inside `RTSP_WS_MEDIA_DIR` after links are followed. Sound is optional. No answer and no log
  line may hold the user name or password of a camera.
- **REQ-SRV-019** *(added 2027-01-02)*: With `repeat: true` a source that ends normally MUST start again: a file inside the same stream, a
  YouTube video as a new stream on the same channel (viewers are disconnected), unless it ended within 2 s.

### 5.3 REST API — `/api/capabilities`

- **REQ-SRV-020**: `GET /api/capabilities` MUST return the fixed resolution ladder plus, for every known video and
  audio codec, whether the installed `ffmpeg` build has a usable encoder (`available`, `ffmpegEncoder`, and a
  `reason` when unavailable). Results MUST be cached after first detection (not re-probed per request).

- **REQ-SRV-021** *(added 2027-01-02)*: `GET /api/sources` MUST list the test pattern, the cameras of `RTSP_WS_CAMERAS` and the videos below
  `RTSP_WS_MEDIA_DIR` (4 folders deep, at most 500) by name, without addresses. Without `RTSP_WS_API_KEY` it MUST list the test pattern only, and
  files and cameras MUST be refused.
- **REQ-SRV-022** *(added 2027-01-02)*: With `RTSP_WS_API_KEY` set, every request under `/api` without `Authorization: Bearer <key>` MUST
  get `401`. The demo page, `/health` and `/StreamingServer` are not affected.

### 5.4 Transcode session lifecycle

- **REQ-SRV-030**: A session's status MUST transition `starting → live` on the first `frame=` progress line
  observed on `ffmpeg`'s stderr.
- **REQ-SRV-031**: A session MUST transition `starting → failed` if no `frame=` line appears within
  `TRANSCODE_STARTUP_TIMEOUT_MS` (20000ms, `config.ts`), or if `yt-dlp`/`ffmpeg` fails to spawn or exits non-zero
  during startup.
- **REQ-SRV-032**: Once `live`, an `ffmpeg` exit MUST transition the session to `stopped` (exit code 0) or `failed`
  (non-zero/signal) — unless the session was already explicitly `stopped` via `DELETE`, which MUST NOT be
  overwritten.
- **REQ-SRV-033**: `yt-dlp`'s source-format selection MUST prefer an `avc1` (H.264) source at or below the
  requested height, falling back to the best available format at or below that height.
- **REQ-SRV-034**: Video encoder argument construction MUST scale to the requested height and apply
  codec-appropriate low-latency/parameter-repetition flags (e.g. H.264/H.265 `repeat-headers=1`, so SPS/PPS are
  embedded in-band before every keyframe — required for players joining mid-stream).
- **REQ-SRV-035**: G.726 audio encoding MUST round an out-of-range requested bitrate to the nearest value the
  encoder actually supports (16/24/32/40 kbps) rather than failing the session.
- **REQ-SRV-036**: `yt-dlp`'s invocation MUST add `--extractor-args youtube:player_client=mweb` if and only if
  both a JS runtime (`~/.deno/bin/deno`) and a reachable bgutil-ytdlp-pot-provider HTTP server (default
  `127.0.0.1:4416`, `scripts/ensure-bgutil-pot-provider.js`) are available at the start of that session; if either
  is missing, `yt-dlp` MUST be invoked without a `player_client` override. Forcing `mweb` without both available
  MUST NOT be done — confirmed to make sessions fail that the unforced default handles.
- **REQ-SRV-038** *(added 2027-01-02)*: Every encoder that has key frames MUST make one each second, so that a new viewer waits half a second on average.
- **REQ-SRV-037** *(added 2027-01-02)*: A session MUST be removed `RTSP_WS_SESSION_KEEP_MINUTES` (default 60; 0: never) after it became
  `stopped` or `failed`. A session that is deleted while it starts MUST NOT leave a process behind.

### 5.5 RTSP-over-WebSocket bridge (`/StreamingServer`)

- **REQ-SRV-040**: The bridge MUST accept WebSocket upgrades only at path `/StreamingServer`, coexisting with any
  other `upgrade` handling on the same HTTP(S) server.
- **REQ-SRV-041**: On the first message from a new connection, the bridge MUST parse it as an RTSP request line; a
  non-parsing first message MUST close the connection with code `1002`.
- **REQ-SRV-042**: The bridge MUST extract a numeric channel from the request URI and look up the matching
  session; no numeric segment MUST close with code `1008`, and no matching session MUST send a `404` RTSP response
  then close with code `1008`.
- **REQ-SRV-043**: The bridge MUST challenge every unauthenticated/incorrectly-authenticated request with RTSP
  Digest (`401` + a fresh nonce per challenge), verified against **that session's own** `username`/`password`
  (never a shared/global credential) — except as carved out by REQ-SRV-043a. The challenge MUST use MD5 by
  default, or, if the session's `digestAlgorithm` (REQ-SRV-010) is `'SHA-256'`, MUST include an unquoted
  `algorithm=SHA-256` (RFC 7616 §3.3) in the `WWW-Authenticate` line and verify the response with SHA-256 instead
  of MD5.
- **REQ-SRV-043a**: If a session's `username`/`password` are both empty (REQ-SRV-010), the bridge MUST skip the
  Digest challenge entirely for connections on that session's channel and proceed directly to relaying from the
  first request, with no `401` ever sent.
- **REQ-SRV-044**: After `MAX_AUTH_ATTEMPTS` (3) failed challenges, the bridge MUST close the connection with code
  `1008`.
- **REQ-SRV-045**: Once authenticated, the bridge MUST wait (up to `SESSION_LIVE_WAIT_MS` = 15000ms) for the
  session to reach `live` before opening its own RTSP/TCP connection to MediaMTX; if the session fails/stops or
  the wait times out, the bridge MUST close the WebSocket with code `1011`.
- **REQ-SRV-046**: Once connected to MediaMTX, the bridge MUST rewrite outgoing request URIs from the client's base
  URI to the session's MediaMTX path, and relay all subsequent RTSP responses and interleaved RTP/RTCP frames back
  to the WebSocket client unmodified (aside from keyframe gating, §5.6). A backend socket error/close MUST close the WebSocket.
- **REQ-SRV-047**: If the backend byte stream does not resolve into a complete RTSP response within
  `MAX_PENDING_RTSP_TEXT_BYTES` (1MB), the bridge MUST disable keyframe gating and relay the raw buffered bytes
  rather than buffering unboundedly.
- **REQ-SRV-048** *(added 2027-01-02)*: When more than `RTSP_WS_VIEWER_BUFFER_MB` (default 8) wait for a viewer, the bridge MUST leave out RTP
  and RTCP packets until half of it is sent; H.264 and H.265 then go on with a key frame (§5.6). A viewer whose waiting data does not become
  less for 30 s MUST be disconnected. RTSP answers are never left out.

### 5.6 Keyframe gating

- **REQ-SRV-050**: For H.264/H.265 video tracks only, once a `SETUP` response establishes the video RTP
  interleaved channel, the bridge MUST withhold non-keyframe video RTP packets on that channel from the client
  until the first IDR/IRAP (or an aggregate packet containing one) is observed.
- **REQ-SRV-051**: If no keyframe appears within `KEYFRAME_GATE_TIMEOUT_MS` (4000ms), the gate MUST open anyway
  (fail open) — gating is a latency/noise optimization, never a hard playback requirement.
- **REQ-SRV-052**: Gating logic MUST correctly classify H.264 single-NAL, STAP-A aggregate, and FU-A fragment
  packets (RFC 6184), and H.265 single-NAL, aggregation-packet, and fragmentation-unit packets (RFC 7798).
- **REQ-SRV-053**: Video codecs other than H.264/H.265 (MJPEG, VP8, VP9, AV1) MUST NOT be gated — the SDP parser
  only recognizes H264/H265/HEVC `rtpmap` entries as gate-eligible.

### 5.7 Server startup / transport

- **REQ-SRV-060**: The server MUST support HTTP-only, HTTPS-only, or both, selected via `--http`/`--https`/`--both`
  CLI flags, the `RTSP_WS_PROTOCOL` env var, or (only when a real TTY is attached and neither of the above is
  given) an interactive prompt; a non-interactive run with none of these MUST default to `both`.
- **REQ-SRV-061**: HTTPS mode MUST fail fast (`process.exit(1)`) with a clear message if the configured TLS
  key/cert files do not exist.
- **REQ-SRV-062**: At startup, the server MUST probe MediaMTX reachability (`MEDIAMTX_HOST:MEDIAMTX_RTSP_PORT`) and
  log a warning (not fail) if unreachable — session creation must remain possible, failing later at the
  `ffmpeg`-publish step instead.
- **REQ-SRV-063**: `ws://`/`http://` MUST share `HTTP_PORT`; `wss://`/`https://` MUST share `HTTPS_PORT` — no
  separate port for the WebSocket bridge.
- **REQ-SRV-064** *(added 2027-01-01)*: With `RTSP_WS_HOST` set, the server MUST listen on that address only (`127.0.0.1`: this computer only).
  Without it, it listens on every network interface, as before.
- **REQ-SRV-065** *(added 2027-01-02)*: `start:server*` and `stop:server` MUST work on Linux, macOS and Windows. On Windows, processes are ended
  by force with everything they started, and only `node.exe` is ended on the server's ports.
- **REQ-SRV-066** *(added 2027-01-02)*: The `Dockerfile` MUST give a server that runs without other installations, not as root, and the image
  MUST NOT contain `.env`, `.npmrc`, keys or certificates.

## 6. Data model

`src/server/types.ts`:

```
Session {
  id: string (UUID)
  channel: number            // 0-based wire value
  status: 'starting' | 'live' | 'stopped' | 'failed'
  request: CreateSessionRequest  // includes password (server-internal only)
  probe: { title, durationSec, maxHeight }
  mediaMtxPath: string       // == id
  createdAt: string (ISO-8601)
  finishedAt?: string        // when it became stopped or failed
  error?: string
}
PublicSession = Omit<Session, 'request'> & { request: Omit<CreateSessionRequest, 'password'> }
```

- **REQ-SRV-070**: Any REST response containing session data MUST use `PublicSession` — the `password` field MUST
  NOT be serialized to any client.

## 7. Non-functional requirements

| Category | Requirement |
| --- | --- |
| **Security — auth scope** | REQ-NFR-001: RTSP-over-WebSocket credentials are per-session, set at session creation; they are not real device credentials and MUST NOT be treated as such. |
| **Security — transport** | REQ-NFR-002: HTTPS/WSS MUST be supported via a configurable TLS key/cert pair (dev default: a self-signed cert shared with `scripts/serve-dist.js`). |
| **Security — posture** | REQ-NFR-003: CORS is intentionally permissive (`*`) and the REST API has no authentication — acceptable only because this is a local dev/test tool (see [MRD.md](MRD.md) §6); this MUST NOT be treated as production-hardened. |
| **Reliability** | REQ-NFR-010: A crashing/misbehaving session's `yt-dlp`/`ffmpeg` processes MUST NOT affect any other session's processes. |
| **Reliability** | REQ-NFR-011: Sessions are never garbage-collected automatically; only an explicit `DELETE` removes one — a terminal session persists in the store for status visibility until then. |
| **Performance** | REQ-NFR-020: Keyframe gate and MediaMTX-liveness waits MUST be bounded (4s / 15s respectively) — no unbounded wait on any client-visible path. |
| **Portability — Player** | REQ-NFR-030: The built player bundle MUST run in any modern evergreen browser without a plugin; the demo page's Test tab is the DOM-lifecycle contract check (37 checks). |
| **Portability — Server** | REQ-NFR-031: The server MUST run on Node 20+ (see `CLAUDE.md`'s Node-version environment gotcha) and MUST start (REST API serving) even when `ffmpeg`/`yt-dlp`/MediaMTX are entirely absent — only session creation/liveness is affected. |
| **Observability** | REQ-NFR-040: Every session's `yt-dlp`/`ffmpeg` stderr output MUST be logged with a session-id tag prefix (`[ffmpeg][<8-char-id>]` / `[yt-dlp][<8-char-id>]`) for diagnosability. |

## 8. Error code reference (Player)

| Code | Meaning | Raised by |
| --- | --- | --- |
| `0x0412` | Required mode/configuration missing | `mode` attribute unset in a context requiring it |
| `0x0413` | Invalid channel number (`< 1`) | `channel` attribute setter |
| `0x0414` | Invalid input parameter type/value | `profile_number`, `type`, `usesubstream`, `camchannel`, `profileusage`, `codec`, `limitwidth`, `limitheight`, `android`, `playType`, `startTime`/`endTime`/`seekingTime` setters |

All error instances additionally carry `channelId`, `elementId`, and `place` (source location string) for
diagnostics — see `src/player/exceptions/`.

## 9. External dependencies

See [PRD.md](PRD.md) §3 and [README.md](../README.md#external-tools-required-by-srcserver) for install
instructions. In requirement terms: **REQ-DEP-001** the server MUST degrade gracefully (REST API still serves)
when `ffmpeg`, `yt-dlp`, or MediaMTX are unavailable — only transcode-session creation/liveness is affected, never
server startup.
