# Design Document

*Implementation-level design supporting the requirements in [SRS.md](SRS.md): state machines, protocol-level
sequence diagrams, and the specific algorithms behind the Server's transcode/bridge/keyframe-gate logic and the
Player's custom-element/StreamPlayer wiring.*

**Version:** 1.1.27 · **Author:** Youngho Kim · **Milestone:** —

**History**

| Date | Change |
| --- | --- |
| 2026-09-17 | §2.7: REQ-PLY-147, real bug fix reported directly by the user — the Motion Detection ROI "ROI N" label's static `translateY(-100%)` pushed it outside the video's own visible bounds whenever the ROI box sat at or near the top of the frame. `renderMotionDetectionRoiAt()` now flips it to `translateY(0)` below `LABEL_MIN_TOP_MARGIN_PX` of clearance, reusing REQ-PLY-140's own object-label flip logic. See `MEMORY.md`. |
| 2026-09-17 | §2.7: REQ-PLY-146, purely cosmetic restyle of the Motion Detection ROI overlay requested directly by the user ("모던하지 못합니다" — doesn't look modern) — thinner 2px border, rounded corners, cyan/red glow palette (`box-shadow` for the rect, `filter: drop-shadow` for the polygon ring so the glow follows the clip), an `ease-in-out` pulse replacing the old hard `step-start` blink, and a color-coded status dot on the ROI label. No rendering-technique or data-model change from REQ-PLY-139. See `MEMORY.md`. |
| 2026-09-16 | §2.7: REQ-PLY-145, real bug fix reported directly by the user with a screenshot — Motion Detection/Fire Detection/Digital Input/Relay/Audio Detection's five independent bottom-label wrappers all computed the identical position and overlapped when simultaneously visible. Merged into one shared `bottomEventLabelsContainer`/`bottomEventLabelsWrapper`/`bottomEventLabelPool` laid out via ordinary `flex-wrap` flow instead of five independent absolute positions; each type's own switch now only gates inclusion in one combined per-render label list, so all five switches' `onChange` and `stop()` now unconditionally re-render. See `MEMORY.md`. |
| 2026-08-04 | Harden the YouTube demo pipeline (yt-dlp staleness, graceful shutdown, keyframe gating) and add project docs |
| 2026-08-11 | Add AV1/VP8/VP9 + WebCodecs decode support, per-class player docs, server lifecycle/config improvements, and fix SUNAPI protocol clobbering on non-http(s) hosts |
| 2026-08-26 | Added Title/Abstract/Version/Author/History metadata header |
| 2026-08-26 | Add a sequence diagram for the PO Token/`deno` pre-flight check and request flow to §1.3 (`e9a7e70`) |
| 2026-08-26 | Add a decision flowchart alongside the sequence diagram, showing `hasDeno()`/`potProviderReachable()`'s branch outcomes |
| 2026-09-04 | Add §2.7 (ONVIF metadata overlay) |
| 2026-09-04 | §2.7 coordinate mapping fix: `tt:Transformation` is no longer applied to `Shape` coordinates — a real device capture proved the inverse-divide formula corrupted already-pixel-space coordinates |
| 2026-09-04 | §2.7 rendering surface changed from SVG to plain positioned `<div>`s, per explicit user request |
| 2026-09-08 | §2.7: bug fix — the ONVIF overlay's `position: absolute` container was visually swallowing the native `<video controls>` bar's overflow "more options" popup once the "ONVIF Event" toggle was on, the same stacking issue `videoContainerElement` already had a fix for; `OnvifOverlay` now also suppresses itself while `controls` is on (`setSuppressed()`) |
| 2026-09-14 | §2.7: added the Temperature group (Radiometry Min/Max box-temperature coordinate overlay, REQ-PLY-119/120), requested directly by the user — a capability-gated context-menu group, a second independent overlay `<div>` in `OnvifOverlay` for the red/blue dots, and a new ONVIF-Event-shaped parser in `onvifMetadata.ts` |
| 2026-09-15 | §2.7: fixed a real bug in the Temperature group — a device with multiple detection areas only ever showed the latest one's dots, since each `ItemID` arrives in its own metadata message; now accumulated per-`ItemID` and rendered via pools instead of two static dots, plus an `AreaName`-labeled (falling back to `ItemID`) text label under each area's Max dot. See `MEMORY.md`. |
| 2026-09-15 | §2.7: same-day follow-up — the Min coordinate never got a label at all (one shared label lived under Max only); split into per-dot label pools and redesigned smaller/more compact (dots `10px`→`6px`, each label now shows that dot's own temperature + area identity, e.g. `"A 417.7°"`), per direct user feedback. See `MEMORY.md`. |
| 2026-09-15 | §2.7: added the "Difference" row/Temperature Difference banner (REQ-PLY-122/123), requested directly by the user — a second, independently capability-gated row in the Temperature group, joining a live ONVIF `RuleName`/`State` event against a rule catalog fetched via new `SunapiManager.getTemperatureDifferenceRules()`, shown as a fixed-position (not coordinate-mapped) banner listing every currently-active rule. See `MEMORY.md`. |
| 2026-09-15 | §2.7: fixed a real bug (REQ-PLY-127) — a channel switch losing Box Temperature Detection/Temperature Difference support left the previous channel's overlay/data/switch state all stale, since only `stop()` (not a capability-loss transition) reset them. `temperatureDetection`/`temperatureDifference` setters now clear/reset on a `true`→`false` transition. See `MEMORY.md`. |
| 2026-09-15 | §2.7: fixed a real bug (REQ-PLY-129), reported right after the fix above shipped — `stop()` hid the "ONVIF Event"/"Coordinate"/"Difference" overlays but never reset their switches' own on/off indicator, so a switch stayed "On" indefinitely after `stop()` with the overlay actually hidden. `stop()` now also resets all three switches to Off via `setValue()`. See `MEMORY.md`. |
| 2026-09-15 | §2.7: added the "Onvif Event" group restructure + Motion Detection overlay (REQ-PLY-130/131), requested directly by the user — the group is now always shown (the flat toggle is folded in as a renamed "Object Detection" row) instead of only replacing the flat toggle for Early-Fire-Detection-capable channels, and a new, uncapability-gated "Motion Detection" row draws "Motion Detection N" labels at the bottom of the rendered video plus a CSS-blinking border, driven by two ONVIF Event shapes (`tnssamsung:MotionDetection`'s `Motion` SimpleItem and the standard `VideoSource/MotionAlarm`'s `State` SimpleItem) accepted as equivalent triggers. See `MEMORY.md`. |
| 2026-09-15 | §2.7: added the Box Temperature Detection ROI overlay + "Onvif Event" consolidation (REQ-PLY-134/135), requested directly by the user with a real device capture as proof. A sixth `OnvifOverlay` container (`temperatureRoiContainer`) draws the static ROI catalog (`SunapiManager.getBoxTemperatureDetectionConfig()`) using the exact same bounding-box-of-polygon mapping `earlyFireDetectionContainer` already established — no new coordinate-mapping algorithm, just a sixth consumer of `computeRenderedRect()`/`mapPoint()`. What's new is per-box *dynamic* coloring: each box's border/label background is recomputed every render from that area's latest live `tns1:RuleEngine/Radiometry/TemperatureAlarm` state (joined by `AreaName`, not `RuleIndex`/`RuleName`) — red/green/neutral-gray, rather than the fixed color every other pooled box (Object Detection's class color aside) uses. Also: the pre-existing "Coordinate"/"Difference" rows (and this new "Temperature" row) moved out of their own standalone "Temperature" submenu-trigger group into "Onvif Event" as flat sibling rows, and gained a second, live (`eventsources.cgi`-fetched, not `attributes.cgi`) `Enable` gate layered on top of each row's existing capability flag. See `MEMORY.md`. |
| 2026-09-15 | §2.7: revised REQ-PLY-131 (REQ-PLY-136), requested directly by the user with real `attributes.cgi`/`eventsources.cgi` captures as proof. The "Motion Detection" row is now gated on `attributes.cgi`'s `VA.MotionDetection` capability (was unconditionally shown). Removed the original whole-video border blink entirely; added a sixth `OnvifOverlay` pool drawing the configured Motion Detection ROI catalog (`SunapiManager.getMotionDetectionConfig()`, `eventsources.cgi?msubmenu=videoanalysis2`) as static neutral-gray boxes, blinking only the specific box whose `roiIndex` matches a currently-active window (`roiIndex === windowIndex + 1`, confirmed by explicit user answer) via a per-box `.active` CSS class instead of a shared border element. See `MEMORY.md`. |
| 2026-09-15 | §2.7: real bug fix (REQ-PLY-137), reported directly by the user against a real capture: REQ-PLY-136's ROI boxes drew the wrong shape/position for a non-axis-aligned ROI polygon (a real ROI up to `MaxROI` = 8 points is not guaranteed axis-aligned). Boxes now `clip-path` to the exact polygon outline instead of its bounding rectangle, and are filled (`background-color`) rather than bordered, since a border can't trace a `clip-path`'d element's diagonal edges. See `MEMORY.md`. |
| 2026-09-16 | §2.7: added REQ-PLY-138, requested directly by the user with the exact `attributes.cgi` attribute given: REQ-PLY-137's `clip-path`-as-exact-polygon rendering now only applies when the new `motionDetectionRoiType` property (set from `attributes.cgi`'s device-wide `Eventsource/Support/ROIType`) is `'Polygon'`; `'Rectangle'` (including the property never being set at all) draws the plain two-point (`[topLeft, bottomRight]`) axis-aligned rectangle instead, with no `clip-path`. See `MEMORY.md`. |
| 2026-09-16 | §2.7: real bug fixes (REQ-PLY-139), both reported directly by the user against real data. (1) `onvifMetadata.ts`'s Motion Detection parser now treats a `tt:Key`-less inactive event (confirmed live on both topic shapes) as `windowIndex: undefined` instead of dropping it; `mergeMotionDetectionEvents()` clears every currently-active window when that happens. (2) ROI boxes are hollow again — a real CSS `border` for `'Rectangle'`-mode (no `clip-path` involved, so it paints normally), and a new evenodd `clip-path` ring (outer polygon XOR an inward-scaled inner polygon) for `'Polygon'`-mode, replacing REQ-PLY-137's filled-interior design that visibly obscured the video. See `MEMORY.md`. |
| 2026-09-16 | §2.7: real bug fix (REQ-PLY-140, revised REQ-PLY-113), reported directly by the user with a real device capture (a near-full-frame Fire detection, `BoundingBox top="0.0"` on a 2048x1536 frame). `renderObject()`'s label used to always sit above its anchor (`transform: translateY(-100%)`, previously a static property set once at pool-creation time) — when the anchor sits at/near the container's own top edge, that placement renders the label entirely outside the container's visible bounds. `transform` is now computed every `render()` instead (the one property on this particular pooled label no longer static): stays above when there's at least `LABEL_MIN_TOP_MARGIN_PX` (`24`) of clearance, flips to `translateY(0)` (just below/flush against the anchor) otherwise. No coordinate-mapping change — `mapPoint()`/`computeRenderedRect()` are untouched; this is purely a label-placement decision layered on their already-correct output. See `MEMORY.md`. |
| 2026-09-16 | §2.7: new "Fire Detection" row (REQ-PLY-141), requested directly by the user with two real device captures as proof. A seventh `OnvifOverlay` container (`fireDetectionContainer`/`fireDetectionLabelsWrapper`/`fireDetectionLabelPool`) is structurally a straight copy of REQ-PLY-131's Motion Detection label row (same bottom-anchored, `computeRenderedRect()`-tracking `flex-wrap` placement, same pooling shape) — no new algorithm, just a second consumer keyed by `RuleName` (string, alphabetically sorted) instead of `windowIndex` (number, numerically sorted), with no ROI-box/blink counterpart since this event carries no coordinates. `onvifMetadata.ts` gained `parseOnvifEarlyFireDetectionEventsFromValue()`, the same `tt:Source`/`tt:Data` `tt:SimpleItem` walk shape as `parseOnvifMotionDetectionEventsFromValue`. The one real design decision here was *not* algorithmic: whether this feeds the pre-existing "Early Fire Detection" row's own switch or gets a standalone one — confirmed by direct question, the user chose standalone, matching Motion Detection's own independent-row precedent. See `MEMORY.md`. |
| 2026-09-16 | §2.7: three more rows (REQ-PLY-142: "Digital Input"/"Relay"/"Audio Detection"), requested directly by the user, all found batched together in one real `onmeta` dump. Zero new algorithm again — three more straight copies of `fireDetectionContainer` (eighth/ninth/tenth `OnvifOverlay` containers), differing only in their own key field and label-text format. The one mildly interesting piece: `renderRelayTokens()` extracts a trailing-digit suffix from `RelayToken` (`/(\d+)$/`) purely for display, since the live ONVIF event itself carries no separate "display number" field — `onvifMetadata.ts` passes the raw token through unparsed and `OnvifOverlay` does the cosmetic extraction at render time. See `MEMORY.md`. |
| 2026-09-16 | §2.7: REQ-PLY-143 -- `onvifMetadata.ts`'s Digital Input/Relay parsers now each check two topic-suffix forms (with and without an embedded `tns1:` before `Trigger`) instead of one, and `parseOnvifRelayEventsFromValue()` tries a second wire shape (`Index`/`AlarmOutID`/`Level`, the same shape Digital Input uses) when `RelayToken`/`LogicalState` aren't both present on a notification. `OnvifRelayEvent.relayToken` absorbs the normalization (set from whichever shape matched), so nothing downstream of the parser (`RTSPOverWebSocket.mergeRelayEvents()`, `OnvifOverlay.renderRelayTokens()`) needed to change. No rendering/placement change at all -- confirmed directly by the user across several follow-up real captures (Relay on, Relay off, Digital Input off) that the existing show-only-while-active behavior is exactly what's wanted. See `MEMORY.md`. |
| 2026-09-16 | §2.7: REQ-PLY-144, requested directly by the user. The "Motion Detection" switch's `onChange` now dispatches a new `'motiondetectionshow'` event (`{channel, visible}`, same shape `'earlyfiredetectionshow'` already uses) on every toggle, not just once at connect time -- lets the consuming page re-fetch `getMotionDetectionConfig()` and re-push `motionDetectionRois` each time the overlay is re-shown, picking up an ROI reconfiguration made after the initial connect without needing a full reconnect. No `OnvifOverlay`/rendering change -- purely an `RTSPOverWebSocket.ts` wiring addition alongside the pre-existing eager connect-time fetch (kept, not replaced). See `MEMORY.md`. |
| 2027-01-01 | Checked §1, §2.1–§2.6 and §3 against the code. Corrected: the element creates `StreamPlayer` directly (`StreamManager` is legacy-host only), SHA-256 in the digest formula, a typo in the §1.1 diagram, missing `RtpClient`, `elements/` path, `contextmenuDiv()`. Added a plain-language explanation under every diagram, plus server call-stack and data-class diagrams (§1.4, §1.7). |

---

Implementation-level design supporting the requirements in [SRS.md](SRS.md). For repository structure and the
top-level module layering/data-flow diagrams, start with [ARCHITECTURE.md](ARCHITECTURE.md) — this document goes
one level deeper: state machines, protocol-level sequence diagrams, and the specific algorithms behind the
Server's transcode/bridge/keyframe-gate logic and the Player's custom-element/StreamPlayer wiring.

## 1. Server design

### 1.1 Session status state machine

Implements REQ-SRV-030..032.

```mermaid
stateDiagram-v2
    [*] --> starting: POST /api/sessions
    starting --> live: ffmpeg stderr matches /frame=\s*\d+/
    starting --> stopped: DELETE, or the video ends at once
    starting --> failed: no frame= in 20s,<br/>or yt-dlp/ffmpeg fails
    live --> stopped: DELETE
    live --> failed: ffmpeg fails
    live --> stopped: video ends<br/>(exit code 0)
    stopped --> [*]: channel reusable immediately
    failed --> [*]: channel reusable immediately
```

**How to read it.** A box is a status a session can have and an arrow is an event that changes it. Every session
begins as `starting`. It becomes `live` when `ffmpeg` reports its first finished frame. It ends as `stopped` (the
video finished or somebody stopped it) or `failed` (something went wrong). `DELETE` also removes the session from the
list, so a deleted session is no longer shown with any status. The 20 seconds are `TRANSCODE_STARTUP_TIMEOUT_MS`.

Key invariant (`transcodeSession.ts`'s `fail()`): once a session is already `live`, an unrelated startup-phase
failure path must not retroactively mark it failed — the `settled` flag partitions "still starting" from "was
live, now exiting" so the two code paths (`fail()` vs. the generic `ffmpeg.on('exit', ...)` handler) never race
each other into contradictory status writes. Similarly, `stopTranscode()` (used by `DELETE`) sets `stopped` before
killing child processes, and the `exit` handler explicitly skips overwriting a status that is already `stopped` —
this ordering is why `killProcesses()` (not `stopTranscode()`) is used from inside `fail()`, so a startup failure
can't be clobbered back to `stopped` by the generic exit handler.

### 1.2 Channel assignment and reuse

`sessionStore.ts` keeps a monotonically increasing `nextChannel` counter for auto-assignment, but also accepts an
explicit `channel` from the request. Two rules keep these consistent (REQ-SRV-011):

1. An explicit channel `>= nextChannel` bumps `nextChannel` past it, so a later auto-assigned session can never
   collide with a manually-chosen one.
2. `sessionRoutes.ts` checks `findByChannel()` *before* calling `createSession()`: an active (`starting`/`live`)
   occupant blocks the request (`409`); a terminal occupant is deleted first — never left in the store to create a
   duplicate-channel ambiguity in `findByChannel()`'s linear scan.

### 1.3 Transcode pipeline (`transcodeSession.ts`)

```mermaid
flowchart LR
    A["yt-dlp<br/>-f 'bestvideo[height<=H][vcodec^=avc1]+bestaudio/…'<br/>--merge-output-format mp4 -o -"] -->|stdout pipe| B["ffmpeg<br/>-re -i pipe:0"]
    B -->|"-c:v … -c:a … -f rtsp -rtsp_transport tcp"| C["MediaMTX<br/>rtsp://127.0.0.1:8554/&lt;sessionId&gt;"]
```

**How to read it.** Three programs work like an assembly line. `yt-dlp` downloads the video and writes it to its
output. `ffmpeg` reads that output directly, converts it at normal playing speed (`-re`) and sends the result to
MediaMTX. No video file is saved on the way. `H` is the chosen height, for example 480.

Design decisions worth preserving intent for (see inline comments in `transcodeSession.ts` for the full empirical
justification of each):

- **`yt-dlp` does the fetching, not a resolved googlevideo URL handed to `ffmpeg -i`.** A raw CDN URL 403s because
  YouTube ties it to request context only `yt-dlp`'s own HTTP client reproduces; piping `yt-dlp`'s stdout into
  `ffmpeg`'s stdin sidesteps this entirely.
- **Source format selection prefers `avc1` (H.264)** over VP9/AV1 sources at the same height, independent of the
  *output* codec — this build's `ffmpeg` AV1 decoder is unreliable on YouTube's AV1 formats.
- **`-strict experimental` on VP9 *and* AV1 *output*** (a separate concern from the source-decode note above) —
  ffmpeg's RTP muxer marks both payloaders experimental and refuses to write the output header without it (confirmed
  live: `Packetizing VP9/AV1 is experimental ... Please set -strict experimental`).
- **AV1 *output* needs ffmpeg 9+ — it's a real version floor, not just a missing flag.** ffmpeg 4.4.2 and 7.1.1 have
  no `a=rtpmap` entry for AV1 in the RTP muxer at all (confirmed by dumping the actual SDP via `-loglevel debug` —
  bare `m=video 0 RTP/AVP 96`, no rtpmap line — and by grepping `libavformat.so`'s compiled
  `a=rtpmap:%d <CODEC>/<rate>` string table), so MediaMTX correctly rejects it as invalid SDP (`Server returned 400
  Bad Request`; MediaMTX logs `invalid SDP: media 1 is invalid: clock rate not found`) and `-strict experimental`
  has no effect there — the feature is simply absent, not gated. ffmpeg 9.0 (`ppa:ubuntuhandbook1/ffmpeg9`) *does*
  have the rtpmap entry (exact version it landed in is unconfirmed; ffmpeg 8 untested) — on 9.0, AV1 output works
  exactly like VP9: needs `-strict experimental` and nothing else. Confirmed live end-to-end on ffmpeg 9.0 through
  the real REST API (session reaches `status: "live"`, publishes real AV1 frames to MediaMTX). See `README.md`'s
  "External tools" section for the full investigation, including two earlier wrong guesses corrected in sequence —
  first "needs ffmpeg 6.0+", then "no ffmpeg version fixes this at all". `codecCapabilities.ts`'s `getVideoEncoder`
  only probes `ffmpeg -encoders` (which does list `libaom-av1`/`libsvtav1`), not RTP-muxer capability or version, so
  an AV1 session on a pre-9.0 ffmpeg still isn't caught until the session actually runs.
- **`--merge-output-format mp4`, not `mkv`**, because only `mp4`'s fallback (an MPEG-TS-compatible bytestream for
  non-seekable pipe output) actually produces bytes over a stdout pipe; `mkv` silently emits zero bytes in this
  mode.
- **`repeat-headers=1`** on H.264/H.265 makes the encoder embed SPS/PPS (H.264) in-band before every keyframe, not
  just once at stream start — required because the player's session code reads parameter sets in-band, matching
  real camera encoder behavior, and a bitstream-filter alternative (`dump_extra`) was confirmed to only fire once.
- **Startup detection is stderr-log-driven** (`frame=\s*\d+` match), not a fixed delay or MediaMTX API poll —
  ties the `starting → live` transition to `ffmpeg` actually having encoded something, not merely having started.
- **`--extractor-args youtube:player_client=mweb` is added *conditionally*** — only when `hasDeno()` (a JS runtime
  for YouTube's signature/"n" challenge) **and** `potProviderReachable()` (a live bgutil-ytdlp-pot-provider HTTP
  server, REQ-SRV-036) both check out at the start of each session. Forcing `mweb` without both is confirmed live
  to be *worse* than the unforced default — YouTube's PO Token requirement makes `mweb` fail outright ("No video
  formats found!") in that case, for videos the default client mix still handles. With both available, `mweb`
  fixes a real gap in the default: yt-dlp's default client selection can end up keeping an `android_vr`-origin URL
  for a given itag over an equally-available `mweb`-origin one, and the `android_vr` URL `403`s regardless of PO
  Token/JS runtime (yt-dlp doesn't even request it a token). See `CLAUDE.md`'s "Environment gotchas" and
  `MEMORY.md` for the full investigation and README.md's "External tools" section for the provider setup.

**PO Token / `deno` pre-flight check and request flow.** `deno` and the PO Token provider solve two independent
problems — YouTube's signature/"n" challenge, and the PO Token itself — so they show up separately below, not as
one linear hand-off.

**Decision flow** — `startTranscode()`'s pre-flight check, and what each outcome means for the session:

```mermaid
flowchart TD
    Start(["startTranscode(session)"]) --> CheckDeno{"hasDeno()?<br/>~/.deno/bin/deno exists"}
    CheckDeno -- no --> Default["spawn yt-dlp: no --extractor-args override<br/>(yt-dlp's own default client mix)"]
    CheckDeno -- yes --> CheckPot{"potProviderReachable()?<br/>GET 127.0.0.1:4416/ping, status &lt; 500, 1s timeout"}
    CheckPot -- no --> Default
    CheckPot -- yes --> Mweb["spawn yt-dlp: --extractor-args youtube:player_client=mweb"]

    Default --> DefaultOutcome["Pre-existing behavior — nothing breaks.<br/>Some modern videos still 403<br/>(android_vr-origin URL, no PO Token requested)."]
    Mweb --> MwebOutcome["Confirmed live: full DASH ladder exposed,<br/>downloads cleanly with a real PO Token."]
```

**How to read it.** The server asks two yes/no questions before it starts `yt-dlp`. Only if both helpers are there
does it force the `mweb` client. Otherwise it leaves the choice to `yt-dlp`, which still works for some videos.

**Request flow** — once `yt-dlp` is actually running, the message order behind the diagram above:

```mermaid
sequenceDiagram
    participant TS as startTranscode() (transcodeSession.ts)
    participant YD as yt-dlp (spawned child process)
    participant Deno as deno (local JS runtime)
    participant Pot as bgutil-ytdlp-pot-provider (local :4416)
    participant BG as Google BotGuard (google.com)
    participant GV as googlevideo.com (video CDN)

    TS->>TS: hasDeno() — sync check: does ~/.deno/bin/deno exist?
    TS->>Pot: GET /ping (1s timeout)
    Pot-->>TS: reachable (status < 500) or timeout/error
    alt both checks pass
        TS->>YD: spawn with --extractor-args youtube:player_client=mweb<br/>(env PATH prepends ~/.deno/bin either way)
    else either check fails
        TS->>YD: spawn with no --extractor-args override (yt-dlp's own default client mix)
    end

    YD->>Deno: run YouTube player JS to solve the signature/"n" challenge
    Deno-->>YD: deciphered signature / "n" param

    opt this request needs a PO Token (mweb and similar clients do)
        YD->>Pot: POST /get_pot (via yt-dlp's bgutil-ytdlp-pot-provider plugin)
        Pot->>BG: BotGuard challenge/response (provider's own outbound HTTPS)
        BG-->>Pot: attestation
        Pot-->>YD: PO Token
    end

    YD->>GV: GET DASH format URL (+ PO Token if required)
    GV-->>YD: video/audio bytes (stdout, piped into ffmpeg)
```

**How to read it.** Time runs downwards. `alt` means "one of these two happens" and `opt` means "only if needed".
`deno` runs a small puzzle program that YouTube sends, and the PO Token provider fetches a proof that Google accepts.
With both, YouTube hands over the video data in the last two lines.

Note the two failure-independence points this diagram makes explicit: `hasDeno()`/`potProviderReachable()` only
gate whether `mweb` is *forced* (§1.3's bullet above) — `yt-dlp`'s own default client mix will still attempt the
same `deno`/PO-Token round trips on its own if it happens to pick a client that needs them, just without this
repo steering it toward the client confirmed to need (and correctly receive) both.

### 1.4 RTSP-over-WebSocket bridge (`server.ts`)

Per-connection state machine (implements REQ-SRV-040..047):

```mermaid
sequenceDiagram
    participant C as WebSocket client
    participant B as Bridge (server.ts)
    participant M as MediaMTX

    C->>B: WS connect /StreamingServer
    C->>B: RTSP request (any method) — first message
    B->>B: parseRtspRequestLine — not RTSP? close(1002)
    B->>B: extractChannel(uri) — no numeric segment? close(1008)
    B->>B: findByChannel — no session? send 404, close(1008)
    alt session has username/password
        B-->>C: 401 + WWW-Authenticate: Digest nonce=…
        C->>B: same request + Authorization: Digest …
        B->>B: verifyDigest(session.username/password) — fail (up to 3x)? re-challenge, more than 3x? close(1008)
    else session created with empty username/password
        Note over B: no auth configured — challenge skipped entirely
    end
    Note over B: state: awaiting-auth -> relaying
    B->>B: waitForLive(session, 15s) — not live in time? close(1011)
    B->>M: TCP connect (BACKEND_CONNECT_TIMEOUT_MS=5s) — fail? close(1011)
    B->>M: rewriteRequestUri(original request) -> forward
    M-->>B: RTSP response / interleaved RTP frames
    B->>B: keyframe gate (video RTP only, see §1.5)
    B-->>C: relay (gated or passthrough)
    Note over C,M: all further C<->B<->M traffic is a raw relay
```

**How to read it.** `C` is the player, `B` is this server's bridge and `M` is MediaMTX. The first message decides
everything: the bridge checks that it is RTSP, finds the channel number in it, finds the session and checks the
password. After "awaiting-auth -> relaying" the bridge only copies data. `close(...)` with a number means the bridge
hangs up, and the number tells the reason: `1002` not RTSP, `1008` unknown channel or too many wrong passwords,
`1011` the video never became ready. The player's first message is always `OPTIONS`.

**Call stack.** The same steps as functions, so that you can follow them in the code:

```mermaid
flowchart TD
    A["HTTP 'upgrade' event<br/>attachRtspOverWebSocketServer()"] --> B["handleConnection(ws)"]
    B --> C["ws.on('message')"]
    C --> D["parseRtspRequestLine() → extractChannel()<br/>→ sessionStore.findByChannel()"]
    D --> E{"verifyDigest()"}
    E -- "no or wrong answer" --> F["challenge(): send 401"]
    F -. "next message" .-> C
    E -- "correct" --> G["waitForLive()<br/>up to 15 s"]
    G --> H["connectBackend()<br/>TCP to MediaMTX"]
    H --> I["rewriteRequestUri() → write to MediaMTX"]
    H --> J["backendSocket.on('data')"]
    J --> K["classifyVideoRtpPacket()<br/>only until the first keyframe"]
    K --> L["ws.send()"]
```

**How to read it.** Solid arrows are calls in the order they happen. The dotted arrow goes back because a `401` makes
the player send its request again. The two arrows that leave `connectBackend()` are the two directions of the
connection: the player's requests go down on one side and MediaMTX's answers and video come back on the other.

`rewriteRequestUri` (REQ-SRV-046) has two branches, checked in order: if the request URI already starts with the
backend target URI, forward unchanged (the client built it from our own `DESCRIBE` response's `Content-Base`); else
if it starts with the client's original base URI, splice in the backend target URI in its place. This mirrors a
design shared with a sibling camera-streaming server's bridge, minus that project's ingest-daemon fan-out
distinction (this server's ffmpeg publishes directly to MediaMTX, no intermediate fan-out).

### 1.5 Keyframe gate state machine

Per-connection, scoped to the video RTP interleaved channel only, once known (implements REQ-SRV-050..053):

```mermaid
stateDiagram-v2
    [*] --> Unknown: connection start
    Unknown --> Tracking: DESCRIBE response SDP has m=video with H264/H265 rtpmap
    Unknown --> Disabled: DESCRIBE has no video, or codec is MJPEG/VP8/VP9/AV1
    Tracking --> Gating: SETUP response for the video track<br/>(Transport: interleaved=N-M captured)
    Gating --> Open: IDR/IRAP NAL observed in a video RTP packet<br/>(single, or inside STAP-A/AP aggregate)
    Gating --> Open: KEYFRAME_GATE_TIMEOUT_MS (4s) elapsed<br/>(fail-open)
    Gating --> Gating: non-keyframe VCL NAL on the gated channel -> dropped<br/>(FU-A/FU continuation fragments of a non-IDR slice also dropped)
    Open --> Open: all further packets forwarded unmodified
```

**How to read it.** Think of a gate in front of the video. It starts as "Unknown" because the bridge does not know
the codec yet. For H.264 and H.265 it closes ("Gating") when the player asks for the video track, and packets that
only describe changes are thrown away. It opens when a complete picture arrives, or after 4 seconds at the latest, and
never closes again. Sound is never held back. For other codecs there is no gate.

NAL classification (`keyframeGate.ts`) operates on RFC 6184 (H.264) / RFC 7798 (H.265) payload structures read
directly off the RTP payload (after skipping the 12-byte+ RTP fixed header, CSRC list, and optional extension):
single-NAL packets are classified by NAL type directly; STAP-A/Aggregation-Packet types are scanned entry-by-entry
for an embedded IDR/IRAP; FU-A/Fragmentation-Unit types read the original NAL type out of the FU header's low bits.
Every ambiguous or malformed case (payload too short, codec not confirmed H264/H265) defaults to `forward: true` —
gating is strictly a latency/noise optimization (REQ-SRV-051), never allowed to also become an availability
requirement by dropping something it shouldn't.

### 1.6 Digest authentication

`digest.ts` implements RTSP Digest in "simple mode" (no `qop`/`cnonce`/`nc`) deliberately — this bridge only ever
authenticates a client against its own session's credentials over what is, in effect, a loopback-adjacent relay to
`ffmpeg`'s own publish, so the additional replay protection `qop=auth` buys isn't worth the server-side session
state (`nc` tracking) it would require. The player's own `DigestGenerator` (see §2.4) already falls back to this
exact scheme whenever a challenge omits `qop`/`algorithm`/`opaque`, so no player-side change was needed to support
it.

```
HA1 = H(username:REALM:password)
HA2 = H(method:uri)
response = H(HA1:nonce:HA2)
```

`H` is MD5 by default, or SHA-256 when the session was created with `digestAlgorithm: 'SHA-256'`. In that case the
challenge also carries an unquoted `algorithm=SHA-256`. In plain words: the server sends a random number (the
`nonce`), the player mixes it with the password and sends back only the result. The server does the same calculation
and compares. The password itself never travels over the connection.

`REALM` is a fixed string (`rtsp-ws-youtube`) baked into both challenge and verification — it need not match any
real device realm since credentials are session-scoped, not device-scoped.

A session created with both `username`/`password` as empty strings (validated as an explicit both-empty-or-both-set
choice in `sessionRoutes.ts`, never one empty and the other not) skips Digest entirely: `server.ts` checks
`session.request.username` truthiness before ever calling `verifyDigest`/`challenge`, and goes straight to
`state = 'relaying'` on the first message. This needed no player-side change — `RtspClient`'s `Authentication`
header starts `''` and is only ever populated reactively in response to a `401` (see §2.4), so a client that's never
challenged simply never sends one.

### 1.7 Server module map

```mermaid
graph TD
    IDX["index.ts<br/>express app, HTTP/HTTPS listeners"]
    CFG["config.ts<br/>ports, timeouts"]
    YTR["api/youtubeRoutes.ts"]
    SR["api/sessionRoutes.ts"]
    CR["api/capabilitiesRoutes.ts"]
    YTP["services/youtubeProbe.ts<br/>yt-dlp -j"]
    CC["services/codecCapabilities.ts<br/>ffmpeg -encoders (cached)"]
    TS["services/transcodeSession.ts<br/>spawn yt-dlp | ffmpeg"]
    SS["services/sessionStore.ts<br/>in-memory Map<id, Session>"]
    BR["rtspOverWebSocket/server.ts<br/>WS<->RTSP bridge"]
    DG["rtspOverWebSocket/digest.ts"]
    FR["rtspOverWebSocket/rtspFraming.ts"]
    KG["rtspOverWebSocket/keyframeGate.ts"]

    IDX --> YTR --> YTP
    IDX --> SR --> SS
    SR --> YTP
    SR --> CC
    SR --> TS
    IDX --> CR --> CC
    IDX --> BR
    BR --> SS
    BR --> DG
    BR --> FR
    BR --> KG
    TS --> CC
    TS --> SS
```

**How to read it.** Each box is a source file and an arrow means "uses". `index.ts` starts everything. The three
files in `api/` answer web requests, the files in `services/` do the work, and the files in `rtspOverWebSocket/` talk
to the player. `config.ts` is not connected because almost every file reads its settings.

**Data classes.** The server is written with functions, not classes, but these are the records it passes around:

```mermaid
classDiagram
    class CreateSessionRequest {
        youtubeUrl
        resolutionHeight
        videoCodec
        audioCodec
        audioBitrateKbps
        username
        password
        bFrames
        digestAlgorithm
    }
    class Session {
        id
        channel
        status
        probe
        mediaMtxPath
        createdAt
        error
    }
    class PublicSession {
        isRunning
        no password
    }
    class YoutubeProbeResult {
        title
        durationSec
        maxHeight
        availableResolutions
    }
    class RunningTranscode {
        ytDlp process
        ffmpeg process
    }
    Session *-- CreateSessionRequest : request
    Session ..> YoutubeProbeResult : keeps a summary
    PublicSession ..> Session : copy for the browser
    RunningTranscode .. Session : same id
```

**How to read it.** `CreateSessionRequest` is what the Start button sends. `Session` is the server's own note about
it and contains the request. `PublicSession` is the copy that is sent to the browser, with the password removed.
`RunningTranscode` holds the two running programs, so that the server can stop them. `status` is one of the four
values in §1.1.

**Call stack of the Start button** (`POST /api/sessions`):

```mermaid
flowchart TD
    A["router.post('/')<br/>sessionRoutes.ts"] --> B["validateCreateRequest()<br/>wrong input: 400"]
    B --> C["sessionStore.findByChannel()<br/>channel busy: 409"]
    C --> D["getVideoEncoder() + getAudioEncoder()<br/>codec not possible: 422"]
    D --> E["probeYoutubeVideo() → yt-dlp -j<br/>video not readable: 502"]
    E --> F["sessionStore.createSession()"]
    F --> G["answer 201, status: starting"]
    G --> H["startTranscode()"]
    H --> I["buildYtDlpArgs() and buildFfmpegArgs()"]
    I --> J["spawn(yt-dlp), spawn(ffmpeg)<br/>connected by a pipe"]
    J -. "first 'frame=' line" .-> K["sessionStore.updateStatus('live')"]
```

**How to read it.** The steps run from top to bottom. Each of the first four can end the request early with the error
number shown in its box. The browser gets its answer in the middle (`201`), before the conversion starts, which is why
it has to ask for the status afterwards. The dotted arrow is an event that comes later from `ffmpeg`.

## 2. Player design

### 2.1 Custom element construction and attribute wiring

`RTSPOverWebSocket` (extends `HTMLElement`) builds a single `info: StreamPlayerInfo` object at construction time —
`{ device, media, callback }` — that is threaded through to `StreamPlayer` unchanged on every
control call. Attribute changes (`attributeChangedCallback`) update both a private backing field (`_hostname`,
`_channel`, ...) and the corresponding slot in `info.device`/`info.media`, then `dispatch()` a `change*` event —
but deliberately do **not** trigger a re-render themselves (a preserved legacy behavior: only `connectedCallback`
calls `updateRendering()`). This means attribute mutations after the element is already connected update internal
state and fire events, but a caller relying on the DOM to reflect a later attribute change without an explicit
control call would be depending on behavior the legacy library never provided either.

### 2.2 Class responsibilities

```mermaid
graph TD
    CE["RTSPOverWebSocket<br/>(custom element)"]
    LH["legacyHostInterface<br/>(legacy host app only)"]
    SM["StreamManager<br/>registry of StreamPlayers by id"]
    SP["StreamPlayer<br/>per-channel orchestration: RtspClient + MediaRouter + renderers"]
    RC["RtspClient<br/>RTSP-over-WebSocket signaling"]
    MR["MediaRouter<br/>sends finished frames to the right output"]
    RT["RtpClient<br/>one session per track, packets to frames"]
    CP["CanvasTagPlayer / VideoTagPlayer<br/>rendering backend"]
    AP["AudioPlayerGxx<br/>audio decode+playback (canvas mode)"]
    TK["Talk<br/>two-way audio"]
    BP["BackupProvider<br/>local AVI/ZIP recording"]

    CE -->|"new StreamPlayer(), control(), controlWorker()"| SP
    LH --> SM -->|"lookup by playerId"| SP
    SP --> RC --> RT
    SP --> RT
    SP --> MR
    RT --> MR
    MR --> CP
    MR --> AP
    MR --> TK
    MR --> BP
```

**How to read it.** An arrow means "uses or creates". The tag at the top gives its orders to exactly one
`StreamPlayer`. That one creates the network part (`RtspClient`), the part that rebuilds frames (`RtpClient`) and the
distributor (`MediaRouter`). The distributor then uses the screen, the speaker, the microphone and the recorder. It
gets them from `StreamPlayer` through factory functions, so it never has to know the concrete classes. The branch on
the side is only for an old host application.

`StreamManager` is a quasi-singleton: `playerContainer`/`currentPlayer` live at module scope (outside the class),
matching the legacy IIFE's closure-scoped state — so every `new StreamManager()` instance shares the same
player registry. **The custom element does not use it**: `RTSPOverWebSocket.play()` creates its own `StreamPlayer`, and
only `legacyHostInterface` goes through the registry. `computeId()` looks a player up by `media.element` (the host element's `id` attribute) if
present, else by `device.channelId`. Several `<rtsp-over-websocket>` elements on one page stay independent for a
simpler reason: each has its own `StreamPlayer` in its `player` field.

### 2.3 Play-state and play-type model

Two independent enums drive playback (`elements/RTSPOverWebSocketTypes.ts`):

- `RTSPOverWebSocketPlayType`: `LIVE` / `PLAYBACK` / `BACKUP` / `INSTANTPLAYBACK` — *what kind* of session this is.
- `RTSPOverWebSocketPlayState`: `STOPPED` / `PLAYING` / `PAUSED` / `STEP` — *what the current session is doing*.

The `playType` setter (not `mode`, which is a string convenience wrapper around it) contains the only
type-transition side effects: switching *into* `INSTANTPLAYBACK` pauses any active live playback and issues an
`init` control command; switching *out of* `INSTANTPLAYBACK` back to `LIVE` resumes. All other type values are
plain state assignment with an event dispatch — no other combination has special-cased transition logic.

### 2.4 RTSP-over-WebSocket signaling (network layer)

`network/rtspOverWebsocket/RtspClient.ts` builds the RTSP request URI per `device` attribute mode (`camera` puts
the channel first in the path; `nvr`-style deployments use `LiveChannel/<channel>/media.smp`, etc. — see
`sessionStore.ts`'s comment on the 1-based-UI/0-based-wire channel convention this must match). `DigestGenerator`
computes the RTSP Digest response; when a server challenge omits `qop`/`algorithm`/`opaque` it falls back to the
exact simple-mode scheme `src/server/rtspOverWebSocket/digest.ts` implements (§1.6) — the two were designed to
interoperate without either side needing session/nonce-count bookkeeping.

### 2.5 Error hierarchy

```mermaid
graph TD
    Base["RTSPOverWebSocketBaseError<br/>(abstract; channel, element, errorCode, place)"]
    Base --> Generic["RTSPOverWebSocketError"]
    Base --> Auth["AuthError"]
    Base --> Rtcp["RTCPError"]
    Base --> Rtsp["RTSPError"]
    Base --> Sunapi["SunapiError"]
```

**How to read it.** An arrow points from the general error to its special kinds. Code that only wants to know
"did the player report an error?" can check for the top one.

All five constructors accept only the options-object form (`{ message, channelId, elementId, errorCode, place }`)
— the legacy variadic `(template, ...args)` calling form was audited across the whole codebase and found unused,
so this port narrows the public constructor to the form actually exercised.

### 2.6 `legacyHostInterface` (excluded from the neutral API)

`src/player/legacyHostInterface` reproduces the legacy host-framework `rtspOverWebSocketStreamInterface` factory
and `rtspOverWebSocketStream` directive as plain dependency-injected functions (`streamInterface.ts`,
`streamCanvas.ts`); the actual module/factory/directive registration wiring is left to the external host app that
consumes them — this repository never performs that registration itself. Because the real host-framework services
this layer depends on (`UniversialManagerService`, `EventNotificationService`, etc.) don't exist in this
repository, this layer is contract-tested against inferred shapes (`types.ts`) rather than parity-tested against a
real implementation — see [TC.md](TC.md) §3.

### 2.7 ONVIF metadata overlay

Implements SRS §4.10 (REQ-PLY-110 through REQ-PLY-116). Full class reference:
[docs/player/10-onvif-metadata-overlay.md](player/10-onvif-metadata-overlay.md). This section
covers the two non-obvious algorithms: coordinate mapping and data lifecycle.

**Data flow.** `RTSPOverWebSocket.onRTSPOverWebSocketMeta(meta)` — already the sole call site that
dispatches the public `meta` event (see §2.2's class diagram, `MediaRouter` → callback chain in
`docs/player/03-mediaSession-core-video.md`) — gains one more side effect at the same point:
`meta.json` is passed to `parseOnvifVideoAnalyticsFrame()` (`src/player/util/onvifMetadata.ts`, a
pure function, no DOM/network access), and a successfully-parsed frame is handed to the mounted
`OnvifOverlay.render()`. The public `meta` event's payload is unchanged — this is a pure addition
alongside it, not a replacement.

```mermaid
sequenceDiagram
    participant MDP as MetaDataParser
    participant CE as RTSPOverWebSocket
    participant Parse as parseOnvifVideoAnalyticsFrame()
    participant Overlay as OnvifOverlay

    MDP->>CE: callback({ channelId, xml, json })
    CE->>CE: dispatch('meta', { json, xml })  [unchanged public event]
    CE->>Parse: parseOnvifVideoAnalyticsFrame(json)
    Parse-->>CE: OnvifVideoAnalyticsFrame | null
    CE->>Overlay: render(frame, videoIntrinsicSize, renderedBoxRect)
```

**How to read it.** The camera can send a text message next to the video that says "a person is here". The tag first
passes the message on to your page, as before. Then it reads the positions out of it and gives them to `OnvifOverlay`,
which draws the boxes on top of the video.

**Coordinate mapping.** A `tt:Object`'s `tt:Shape/tt:BoundingBox`/`tt:CenterOfGravity` coordinates
go through one step before becoming an on-screen pixel rect (a real device capture disproved an
earlier two-step design — see below):

1. **`tt:Shape` coordinates are read as intrinsic pixel space directly — `tt:Transformation` is not
   applied.** An earlier version of this design additionally inverse-applied `tt:Frame`'s
   `tt:Transformation` (`Translate`/`Scale`) to every raw coordinate
   (`px = (rx - translateX) / scaleX`), on the theory that non-identity `Translate`/`Scale` meant
   raw coordinates needed correcting into pixel space. A real Wisenet/Samsung camera capture
   (2048x1536) disproved that theory in production: its `BoundingBox`/`CenterOfGravity` were
   already in that camera's own intrinsic pixel space (`CenterOfGravity` was exactly the
   `BoundingBox`'s own midpoint — only possible if neither needs further transforming), while its
   accompanying `Transformation` turned out to be a *pixel-to-normalized* ONVIF-compliance recipe
   instead (`scaleX ~= 2/width`, `scaleY ~= -2/height` — the standard pixel → `[-1, 1]` conversion,
   useful to a client that wants strictly-normalized ONVIF coordinates, not to this renderer which
   wants pixel coordinates). Inverse-applying it blew already-correct pixel values up by roughly
   1000x, producing a `<rect>` with a resulting negative height that browsers silently refuse to
   draw — the real root cause of a live "toggled the overlay on, no bounding box ever appears"
   report. See `onvifMetadata.ts`'s `parseBoundingBox` doc comment and `MEMORY.md` for the full
   writeup, and `onvifMetadata.test.ts`'s real-device-capture regression test.
2. **Intrinsic pixel space → rendered box.** The video's intrinsic resolution (`videoWidth`/
   `videoHeight`, already tracked from `onRTSPOverWebSocketResize`, see §2.2) is almost never the
   same aspect ratio as the element's own CSS box once `object-fit: contain` is applied (see
   `updateRendering()`'s own comment on this class). `OnvifOverlay` computes the actual rendered
   image rect within the element (the "letterboxed" sub-rect: same aspect ratio as intrinsic
   size, centered, `width`/`height` clamped to the container) using the same containment math
   `object-fit: contain` itself applies, then maps `(px, py)` linearly onto that sub-rect. This
   keeps the overlay pixel-accurate at any container size/aspect ratio without depending on the
   browser's own CSS layout of the underlying `<video>`/`<canvas>` (the overlay is a sibling
   element, not a child, so it can't read that box back from the DOM directly — it's computed the
   same way `object-fit: contain` would, from the same two inputs `object-fit: contain` uses:
   intrinsic size and container size).

**Object lifecycle.** Each `tt:Frame` is treated as a full refresh: `OnvifOverlay.render()` clears
every previously-drawn object and redraws exactly the current frame's `tt:Object` list. There is no
cross-frame object tracking, interpolation, or fade-out on a stream that stops sending frames —
the overlay simply shows whatever the most recent frame contained until a new one arrives or the
toggle is switched off. See `docs/ROADMAP.md` for staleness/timeout handling as a possible future
enhancement.

**Rendering surface.** Plain positioned `<div>`s, not SVG or `<canvas>`: `OnvifOverlay` mounts one
absolutely-positioned `<div class="onvif-overlay">` sized to the element's box, as a sibling of the
video/canvas element (so it works identically regardless of `tagMode`). Each object renders as a
bordered `<div class="onvif-overlay-box">` (`border: 2px solid <color>`, positioned/sized with
`left`/`top`/`width`/`height` in px, `box-sizing: border-box` so the border stays inside the mapped
coordinates) plus a `<div class="onvif-overlay-label">` (positioned at the box's top-left with
`transform: translateY(-100%)` to sit just above it regardless of its own auto-sized dimensions).
An earlier version of this used SVG (`<rect>`/`<text>`) instead; switched to plain `<div>`s per
explicit user request. Chosen (like SVG before it) over `<canvas>` because ONVIF analytics frames
carry a small, low-frequency set of objects (not a per-video-frame-rate signal), so per-object DOM
elements cost nothing meaningful here — and `<div>`s additionally avoid the hand-measured
`APPROX_CHAR_WIDTH`-style text-metrics math the SVG version needed to size its label background
rect up front, since a `<div>`'s width/height auto-size to its text content.

**Native-controls stacking.** `OnvifOverlay`'s mounted `<div>` is `position: absolute`, a sibling of
`this.video` appended after it in `RTSPOverWebSocket`'s wrapper — the exact same DOM shape as that
element's pre-existing `videoContainerElement` (rewind/forward tap-notification overlays). Per
`applyVideoContainerVisibility()`'s own doc comment, a positioned element always paints above a
plain-flow (`position: static`) sibling regardless of DOM order or `z-index`, so whenever the
overlay isn't `hidden` it sits on top of the video's own native `controls` bar — including its
overflow "more options" popup — the same way `videoContainerElement` does while controls are
showing. `pointer-events: none` (see "Rendering surface" above) stops it from *intercepting*
clicks, but does not stop it from *visually covering* that popup. Real bug, reported live: once the
"ONVIF Event" toggle was turned on, enabling native `controls` made the overflow "more options"
popup stop appearing. `OnvifOverlay` now tracks two independent booleans — `visible` (the user's own
ON/OFF preference, set by `setVisible()`) and `suppressedByControls` (set by `setSuppressed()`) —
and is only actually shown (`container.hidden = false`) when both allow it. `applyVideoContainerVisibility()`
calls `this.onvifOverlay?.setSuppressed(this._controls)` alongside its existing
`videoContainerElement` handling, at all three of its own call sites (the `controls` attribute
changing, `updateRendering()`, and the context menu's Controls toggle), so the overlay is forced
hidden exactly while `controls` is on and reappears on its own — without the user having to
re-toggle the "ONVIF Event" switch — the moment controls are turned back off.

**Toggle component.** `src/player/components/ui/switch/Switch.ts` (`createSwitch(options)`) is a
new, standalone, reusable factory — not markup progressively enhanced in place, since this
element's context menu (unlike a page with static HTML) is built imperatively from scratch
(in `contextmenuDiv()`). It owns its own DOM construction (track +
thumb) and returns a `{ element, getValue, setValue, destroy }` controller; the existing hand-rolled
Audio mute toggle in `RTSPOverWebSocket.ts` is left as-is (a pre-existing, working, narrower-scoped
control) — migrating it onto this new shared component is a possible follow-up, not part of this
change. CSS lives in the existing `panelStyles.ts` (the one stylesheet string injected into this
element's shadow DOM) rather than a second parallel styling mechanism, under generic `.ui-switch*`
class names sized/colored to match `wisenet-camera-discovery`'s `mountSwitch({variant:'slider'})`
dark-theme values (`40x20` track, `14px` accent-colored thumb, `#191b20`/`#1c2c4a`/`#3a4049`/
`#3b82f6`) — a deliberate external visual-parity target, not derived from this element's own
pre-existing (differently-sized/colored) Audio toggle.

**Temperature group (Radiometry Min/Max overlay, added 2026-09-14).** Implements SRS
REQ-PLY-119/120, requested directly by the user. Structurally independent of everything above:
`tns1:VideoAnalytics/Radiometry/BoxTemperatureReading` arrives as an ONVIF *Event*
(`tt:Event/wsnt:NotificationMessage`), not a `tt:VideoAnalytics/tt:Frame`, so it needs its own
parse (`parseOnvifBoxTemperatureReadingsFromValue`/`parseOnvifBoxTemperatureReadings`,
`util/onvifMetadata.ts` — pluralized 2026-09-15, see below) rather than extending the Frame walk
above — `onRTSPOverWebSocketMeta()` tries the Frame parse first and only attempts the Radiometry
parse if that comes back `null`, since a single metadata chunk is one shape or the other, never
both.

- **Capability gating.** Unlike the always-present "ONVIF Event" row, the "Temperature" group is
  hidden entirely unless the connected channel's `attributes.cgi` actually advertises
  `BoxTemperatureDetection=true`. This library has no `attributes.cgi` access of its own (that's the
  consuming page's responsibility, via `SunapiManager`), so the capability is threaded in as a plain
  `temperatureDetection` property (`RTSPOverWebSocket.ts`), mirroring exactly how the pre-existing
  `android` property already works — the consuming page sets it directly with a real boolean after
  reading `attributes.cgi`, not via `setAttribute()` (see `android`'s own doc comment on why that
  path is a dead end for real booleans). The setter calls `applyTemperatureMenuState()`, which shows/
  hides `temperatureGroupElement` — called both from the setter (a flag set after the menu already
  exists) and once right after the group is built in `contextmenuDiv()` (a flag set before the first
  right-click), the same "cover both orderings" shape `applyOnvifOverlayMenuState()` already uses.
- **Coordinate assumption.** `MaxTemperatureCoordinatesX/Y`/`MinTemperatureCoordinatesX/Y` are
  mapped through the exact same intrinsic-pixel-space → rendered-box math as step 2 above (reusing
  `OnvifOverlay`'s existing `computeRenderedRect`/`mapPoint`), on the same "already pixel space, no
  `Transformation`" assumption REQ-PLY-112 established for `BoundingBox`/`CenterOfGravity` —
  **unverified for this specific reading type** against a real device at the time this was written;
  a thermal sensor's own resolution could in principle differ from the visible-video intrinsic size
  this maps against, in which case the dots would land at a scaled-wrong position rather than not
  appearing at all (a real capture would show them offset, not missing). Flagged in
  `onvifMetadata.ts`'s own doc comment for the same reason `parseBoundingBox`'s history is
  flagged there — adjust if a real capture disproves it.
- **Independent overlay surface.** `OnvifOverlay` gained a *second* absolutely-positioned `<div>`
  (`temperatureContainer`) for the two dots, rather than adding them to the existing
  `container`/`boxPool`/`labelPool` structure — that structure's `hidden` state is driven solely by
  the "ONVIF Event" toggle (`visible`), and its box/label drawing never independently checks
  `visible` itself (only the container's `hidden` attribute hides it). Sharing one container between
  two independently-toggleable features would mean switching the Temperature "Coordinate" toggle on
  while "ONVIF Event" is off unhides whatever bounding boxes happen to be cached too. A second
  container, driven by its own `temperatureVisible` flag (`setTemperatureVisible()`) and the same
  shared `suppressedByControls` flag (it has the identical native-controls-stacking problem the
  "Native-controls stacking" section above describes, being `position: absolute` over the video the
  same way), sidesteps that without touching the existing, already-correct box/label logic at all.
- **Toggle UI.** The "Coordinate" row reuses `createSwitch()` (same component as "ONVIF Event") and
  the existing `.onvif-overlay-row`/`.onvif-overlay-label` CSS classes for its label+switch layout —
  no new CSS needed for the row itself, since the layout is identical. The "Temperature" parent row
  reuses the Audio group's `.submenu-trigger`/`.submenu` flyout classes (that group's own comment
  explicitly anticipates being "shared with any future nested group").
- **Multiple detection areas (added 2026-09-15).** Real bug, reported directly by the user against a
  device with more than one Radiometry detection area (`ItemID`) configured: only the most recently
  received area's dots ever showed, because both the parser and the cache assumed exactly one
  reading. A real capture showed each `ItemID` arriving in its own separate metadata message, not
  batched together — so `parseOnvifBoxTemperatureReadingsFromValue`/`parseOnvifBoxTemperatureReadings`
  now return every matching reading per call (an array), and `RTSPOverWebSocket` accumulates them
  into `onvifTemperatureReadingsByItemId: Map<string, OnvifBoxTemperatureReading>`
  (`mergeTemperatureReadings()`, `Map.set()` per `ItemID`) instead of caching a single value —
  entries are never evicted, matching the box overlay's own accepted "no staleness/expiry" gap
  (`docs/ROADMAP.md` M-4). `OnvifOverlay`'s two static dots became four parallel pools
  (`maxTemperatureDotPool`/`minTemperatureDotPool`/`maxTemperatureLabelPool`/
  `minTemperatureLabelPool`), resized to the current reading count every render — the same pooling
  shape `boxPool`/`labelPool` already use, for the same reason (avoid DOM churn on every metadata
  message). Also requested in the same report: a text label showing `AreaName` (a new
  `OnvifBoxTemperatureReading` field), falling back to `ItemID` when `AreaName` is empty — every real
  capture seen so far reports `AreaName=""`, so the fallback is what actually shows in practice
  today.
- **Per-dot labels (same-day follow-up, 2026-09-15).** Real bug, reported directly by the user right
  after the fix above shipped: the area label was anchored under the Max dot only (one label per
  reading), so the Min coordinate never showed any identifying text at all. Split into one label pool
  per dot (`maxTemperatureLabelPool`/`minTemperatureLabelPool`) instead of a single shared
  `temperatureAreaLabelPool`, each now showing that specific dot's own temperature alongside the area
  identity (e.g. `"A 417.7°"`) rather than the area name alone — packing the value into the same
  small tag instead of a separate element. The same report also asked for "더 작고 더 효율적인 형식"
  (a smaller, more efficient format): dots shrank `10px` → `6px`, label font `11px` → `9px` with
  tighter padding, and the label's below-dot offset shrank from `8px` to `5px` to match the smaller
  dot radius.

**"Difference" row / Temperature Difference banner (added 2026-09-15).** Implements SRS
REQ-PLY-122/123, requested directly by the user. A second, independently capability-gated row in the
same "Temperature" group as "Coordinate" — `attributes.cgi`'s `Eventsource/Support/
TemperatureDifference` is a genuinely separate per-channel flag from `BoxTemperatureDetection`
(confirmed live: `attributes.cgi` also carries independent `MaxBoxTemperatureDetectionArea`/
`MaxTemperatureDifferenceRule` limits), so the "Temperature" parent row now shows on *either*
capability, with each row's own visibility gated independently (`temperatureCoordinateRowElement`/
`temperatureDifferenceRowElement`).

- **Two data sources, joined by `RuleName`.** Unlike Coordinate (whose Min/Max values arrive
  entirely over the metadata track), the live ONVIF `tns1:RuleEngine/Detection/TemperatureDifference`
  event (`tt:Source`'s `RuleName` SimpleItem, `tt:Data`'s `State` SimpleItem) carries no
  `ThresholdTemperature` of its own — that value only exists in a separate rule catalog, fetched via
  new `SunapiManager.getTemperatureDifferenceRules(channel)`
  (`/stw-cgi/eventsources.cgi?msubmenu=temperaturedifference&action=view&Channel=<N>`, confirmed live
  response shape `{ TemperatureDifference: [{ Channel, Enable, Rule: [{ RuleIndex, RuleName,
  Duration, ThresholdTemperature, Source: [...] }] }] }`). `channel` is **0-based**, matching
  `attributes.cgi`'s own numbering — confirmed live to be the *same* index `BoxTemperatureDetection`
  already uses, notably not the 1-based UI channel number most of this class's other per-channel
  methods take. `RTSPOverWebSocket` receives the catalog once via a `temperatureDifferenceRules`
  property (consuming page fetches it after detecting the capability, same "no direct SUNAPI access"
  shape as `temperatureDetection`) and stores it as `temperatureDifferenceRuleCatalog:
  Map<RuleName, TemperatureDifferenceRule>`; each live event is resolved against that catalog by
  `mergeTemperatureDifferenceEvents()` before it can be shown at all — a `RuleName` with no catalog
  entry (fetch still pending, or failed) is silently skipped rather than shown with a missing
  threshold.
- **No coordinates at all — accumulate-and-remove, not accumulate-only.** The rule engine compares
  two Box Temperature Detection sources against a threshold; nothing about the event maps to a screen
  location, so `OnvifOverlay` renders it as a fixed top-left banner (`differenceContainer`, `top:8px;
  left:8px`), not a coordinate-mapped dot — the only overlay piece in this class with no
  `computeRenderedRect()`/`mapPoint()` involvement at all. `onvifActiveTemperatureDifferenceStates:
  Map<RuleName, OnvifTemperatureDifferenceState>` tracks currently-*active* rules only: unlike
  `onvifTemperatureReadingsByItemId`'s "never evicted" staleness acceptance, an entry here is
  genuinely removed the moment its `State` event turns `false` (an inactive rule has nothing to
  show) — `renderOnvifOverlay()`'s own early-return guard checks the Map's *existence*, not size, so
  the one render call that empties it out still reaches `OnvifOverlay` and actually clears the
  now-stale badge, rather than being skipped.
- **Every active rule shown at once.** Per the user's explicit choice (asked directly, learning from
  REQ-PLY-120's own single-vs-multiple lesson, see `MEMORY.md`) — `OnvifOverlay` pools one badge per
  currently-active rule (`differenceBadgePool`), not just the most recent, stacked in a
  `flex-direction: column` banner.
- **Capability-loss cleanup (added 2026-09-15, REQ-PLY-127).** Real bug, reported directly by the
  user: switching to a channel that doesn't support Box Temperature Detection/Temperature Difference
  left the *previous* channel's overlay content, cached data, and switch state all stale —
  `applyTemperatureMenuState()` only ever hid the menu *row*, and nothing else reacted specifically to
  a capability *loss* (as opposed to a `stop()` call, which already handled this correctly but which a
  same-session channel switch doesn't necessarily go through — `device.ts`'s `initSunapiManager()`
  re-detects capability and re-sets `temperatureDetection`/`temperatureDifference` independently of
  whether the stream was ever stopped). Both property setters now detect a `true` -> `false`
  transition specifically and, on it, clear the corresponding cached Map
  (`onvifTemperatureReadingsByItemId`/`onvifActiveTemperatureDifferenceStates` — `.clear()`, not
  reassignment, for the Difference case specifically, so `renderOnvifOverlay()`'s existence-based
  guard still fires the one render call that shrinks `differenceBadgePool` to nothing), discard the
  Difference rule catalog (a stale catalog could resolve a same-named `RuleName` on the new channel to
  the wrong threshold), force-hide the corresponding overlay via `setTemperatureVisible(false)`/
  `setDifferenceVisible(false)` regardless of the switch's last user-set value, and reset that switch's
  own visual state back to Off via `setValue()` (doesn't fire `onChange`, so no redundant re-hide
  loop). Same root-cause shape as the Early Fire Detection group's own REQ-PLY-125/126 fix (a
  capability/connection-lifecycle event that doesn't necessarily coincide with `stop()`) — that group
  additionally exposed a public `stopEarlyFireDetection()` method for the consuming page to call at
  its own SUNAPI-connection boundaries, since its poll runs on the *consuming page's* `SunapiManager`
  instance; Temperature Difference doesn't need an equivalent public method, since its underlying data
  arrives passively over the metadata track (no poll to stop) and the consuming page already re-sets
  the capability property on every reconnect regardless.
- **Switch reset on `stop()` (added 2026-09-15, REQ-PLY-129).** Real bug, reported directly by the
  user immediately after the fix above shipped: `stop()` already force-hid the "ONVIF Event"/
  "Coordinate"/"Difference" overlays, but never reset the corresponding switch's own on/off indicator
  — so a switch left "On" before any `stop()` (a reconnect/channel change that doesn't necessarily
  trigger the capability-*loss* cleanup above, since the capability itself often stays `true` across
  it) kept displaying "On" indefinitely with the overlay actually hidden, and nothing would ever
  correct it since `onChange` only fires on a real user click, not a switch that already visually
  reads "On". `stop()` now also calls `onvifOverlaySwitch?.setValue(false)`/
  `temperatureCoordinateSwitch?.setValue(false)`/`temperatureDifferenceSwitch?.setValue(false)` (via
  `setValue()`, which deliberately doesn't fire `onChange` — see `Switch.ts` — so this doesn't loop
  back into the `setVisible`/`setTemperatureVisible`/`setDifferenceVisible` calls already made just
  above it). Same fix shape as REQ-PLY-125's own reset of the "Onvif Event" group's "Smoke"/"Early
  Fire Detection" switches — that entry's own comment explicitly flagged this exact gap for
  "ONVIF Event"/"Coordinate"/"Difference" as a known, not-yet-fixed contrast at the time; closed here
  once a real report confirmed the practical impact.

**"Onvif Event" group restructure + Motion Detection overlay (added 2026-09-15).** Implements SRS
REQ-PLY-130/131, requested directly by the user.

- **Group is now always shown (REQ-PLY-130).** `applyOnvifEventMenuStructure()` previously chose
  between two mutually-exclusive shapes for a channel: the flat "ONVIF Event" toggle row, or the
  "Onvif Event" `.submenu-trigger` group (Smoke/Fire/Early Fire Detection rows), gated on the
  `earlyFireDetection` capability. It now always shows the group, for every channel — what still
  varies per channel is *which rows inside the submenu* are visible: the renamed "Object Detection"
  row (the former flat toggle, same overlay/status dot, just relocated and renamed to describe what
  it draws rather than the ONVIF wire-shape it's built from) shows only when `earlyFireDetection` is
  falsy; "Smoke"/"Fire"/"Early Fire Detection" show only when it's truthy (unchanged capability logic,
  REQ-PLY-121/124/128); "Motion Detection" (below) always shows regardless. Same
  "group always visible, hide individual rows" shape the Temperature group has used since
  REQ-PLY-119/122.
- **Motion Detection is not capability-gated (REQ-PLY-131).** Unlike every other row added to this
  group so far (all threaded in as an `attributes.cgi`-derived boolean property, since this library
  has no `attributes.cgi` access of its own), "Motion Detection" has no equivalent property at all —
  per explicit user answer, it's simply always available, driven entirely by whether the live ONVIF
  metadata stream happens to carry the right event shape.
- **Two accepted trigger shapes, one internal model.** A real device was captured sending Motion
  Detection state over two structurally different ONVIF Event topics — `tns1:VideoAnalytics/
  tnssamsung:MotionDetection` (`tt:Data`'s `Motion` SimpleItem, `"1"`/`"0"`) and the standard
  `tns1:VideoSource/MotionAlarm` (`tt:Data`'s `State` SimpleItem, `"true"`/`"false"`) — both sharing
  an identical `tt:Key/tt:SimpleItemDescription` Name="Window" Value for which configured window
  fired. Per explicit user answer, both are accepted as equivalent triggers rather than picking one:
  `parseOnvifMotionDetectionEventsFromValue`/`parseOnvifMotionDetectionEvents`
  (`util/onvifMetadata.ts`) normalize both into one `OnvifMotionDetectionEvent { utcTime,
  videoSourceToken, windowIndex, active }` shape, reusing `findSimpleItemValue()` (originally written
  for Temperature Difference's `RuleName`/`State` pair) against `tt:SimpleItemDescription` elements
  too — the same `@attributes.Name`/`@attributes.Value` shape, just a different tag name, so no new
  helper was needed.
- **Accumulate-and-remove, keyed by window index.** Same shape as Temperature Difference's
  `onvifActiveTemperatureDifferenceStates`, per explicit user answer (not Coordinate's "never
  evicted" acceptance): `RTSPOverWebSocket.onvifActiveMotionDetectionWindows: Map<number, true>`
  gains an entry when a window's event turns active and loses it the moment a later event for that
  same window turns inactive — `renderOnvifOverlay()`'s early-return guard checks this Map's
  *existence*, not size, so the render call that empties it still reaches `OnvifOverlay` and clears
  the now-stale border/labels, same reasoning as `hasDifferenceStates`.
- **Rendering, anchored to the rendered video rect, not a fixed corner.** Unlike
  `differenceContainer` (a fixed `top:8px;left:8px` corner box — Temperature Difference has no
  coordinates to map at all), Motion Detection's label row and (since REQ-PLY-136, see below) ROI boxes
  both need to track the video's *actual rendered area* (per REQ-PLY-112's `object-fit: contain`
  containment math — the same `computeRenderedRect()` the box/temperature-dot code already uses), since
  "the bottom of the video" was the explicit ask, not the host element's full box (which can include
  letterbox bars). `OnvifOverlay` gained a fifth container (`motionDetectionContainer`, `inset:0`,
  independently toggled by `setMotionDetectionVisible()`) holding a `motionDetectionLabelsWrapper`, a
  `flex-wrap` row repositioned to the rendered rect's bottom edge every render (`transform:
  translateY(-100%)` off its own top, same anchor-point pattern `onvif-overlay-label` uses, so the row
  grows upward instead of overflowing past the bottom edge), holding one pooled label per
  currently-active window (`motionDetectionLabelPool`, same grow/shrink-by-delta pooling every other
  surface in this class uses), sorted ascending by window index for a stable left-to-right reading
  order. Each label reads `"Motion Detection N"` where `N = windowIndex + 1` (window index 0 → "Motion
  Detection 1", per explicit user spec) — unchanged by REQ-PLY-136 below.
- **Superseded by REQ-PLY-145: merged into one shared bottom-label row.** `motionDetectionLabelsWrapper`/
  `motionDetectionLabelPool` described above, and the structurally-identical `fireDetectionContainer`/
  `digitalInputContainer`/`relayContainer`/`audioDetectionContainer` REQ-PLY-141/142 later added as
  straight copies of it, are all removed as of REQ-PLY-145. Real bug, reported directly by the user
  with a screenshot: every one of those five wrappers independently computed the *identical*
  bottom-of-video position via its own `computeRenderedRect()` call, so whenever more than one type
  was simultaneously visible, their rows rendered on top of each other — illegible overlapping text.
  Not an algorithm change (the `computeRenderedRect()`/anchor-point math itself was already correct
  for any single row in isolation); the actual defect was architectural — five independently
  positioned absolute rows that were never designed to coexist. Fixed by deleting all five and
  replacing them with one shared `<div class="onvif-bottom-event-labels-overlay">`
  (`bottomEventLabelsContainer`) holding one plain `flex-wrap` row (`bottomEventLabelsWrapper`) and
  one pooled label class (`bottomEventLabelPool`) — ordinary CSS flow layout does the
  non-overlapping placement instead of five independently-computed absolute positions.
  `renderBottomEventLabels()` builds one combined, ordered `labels: string[]` per render from all
  five data sources at once (Motion Detection first, then Fire Detection, Digital Input, Relay,
  Audio Detection — a fixed, deterministic order so the row doesn't reshuffle from call to call),
  each section gated by that type's own `xVisible` flag. Since a flag no longer drives a dedicated
  container's `hidden` — only whether that type's labels are included in the one combined list —
  visibility changes now only take effect on the *next* `render()` call, so
  `RTSPOverWebSocket`'s five Show/Hide switches now unconditionally call `renderOnvifOverlay()` on
  every toggle (previously gated on `if (value)`, since turning a container on was the only case
  that needed a fresh render before), and `stop()` gained one extra `renderOnvifOverlay()` call
  after resetting all five flags to `false`, or the shared row would keep showing stale labels from
  whichever type was last turned off until an unrelated live event happened to trigger the next
  render. See `MEMORY.md`.
- **Superseded: whole-video border blink (REQ-PLY-131, replaced by REQ-PLY-136).** The original design
  drew a single reused `motionBorderElement` (not pooled) spanning the whole rendered video rect,
  blinking via a `@keyframes` animation (`onvif-motion-detection-blink`,
  `panelStyles.ONVIF_MOTION_DETECTION_STYLE`) whenever *any* window was active, `display:none` when no
  window was active so the animation didn't run invisibly in the background. Removed entirely once a
  real ROI catalog (below) made it possible to highlight the *specific* zone that fired instead of the
  whole frame — `panelStyles.ONVIF_MOTION_DETECTION_STYLE`'s own `@keyframes` rule is kept (same
  `step-start`/1s timing), just re-targeted at a different, per-box class (see below) instead of the
  now-removed single border element.
- **Motion Detection ROI overlay + per-box blink (REQ-PLY-136).** `motionDetectionContainer` (above)
  gained a sixth pooled surface, `motionDetectionRoiBoxPool`/`motionDetectionRoiLabelPool` — the box's
  `left`/`top`/`width`/`height` come from the *exact same* bounding-box-of-polygon mapping
  `earlyFireDetectionContainer`/`temperatureRoiContainer` already established (min/max of
  `mapPoint()`-mapped `coordinates`) — no new coordinate-mapping algorithm, just another consumer of
  `computeRenderedRect()`/`mapPoint()`. `active` is decided by `roiIndex === windowIndex + 1` against
  the same `motionDetectionWindows` array the label row (above) already receives — confirmed by
  explicit user answer that ONVIF's 0-based `Window` index corresponds to `eventsources.cgi`'s 1-based
  `ROI` number this way, not a direct equality.
- **Exact polygon shape via `clip-path`, not just its bounding box (REQ-PLY-137).** Real bug fix,
  reported directly by the user against a real capture: unlike Early Fire Detection's/Temperature
  ROI's own real samples so far (all axis-aligned, so their bounding-box-of-polygon simplification has
  looked correct in practice), a real Motion Detection ROI 2 capture was a genuinely rotated
  quadrilateral (a real ROI can have up to `MaxROI` points per `attributes.cgi` — `8` on the reporting
  device) — drawing it as its own axis-aligned bounding rectangle put the visible box in the wrong
  place, covering a much larger area than the actual configured zone. Fixed by additionally setting
  `clip-path: polygon(...)` on the box, with each `mapped` point normalized to a percentage *of the
  box's own bounding rect* (`(point.x - minX) / width * 100`, same for `y`) — the box element itself is
  still positioned/sized as the bounding rectangle, but only pixels inside the clip path actually
  paint, so the *visible* shape is the true polygon. This is also why the box's static outline became a
  **fill** (`background-color: rgba(148,163,184,0.35)`, set once at creation) instead of a `border`:
  a `border` paints along the box's own rectangular edge, and `clip-path` only clips what's already
  painted there — it cannot make a border trace the polygon's own diagonal edges, it would just leave
  disconnected fragments wherever the rectangle's edge happens to coincide with the clip path. The
  `.active` blink animation was updated to match, animating `background-color` (a translucent red
  fill alternating with the neutral gray) instead of `border-color`.
- **`ROIType`-gated Rectangle vs. Polygon interpretation (REQ-PLY-138).** Requested directly by the
  user with the exact `attributes.cgi` attribute given (`<attribute name="ROIType" type="enum"
  value="Polygon" .../>`): REQ-PLY-137's `clip-path` fix assumed every ROI is polygon-shaped, but a
  device whose `attributes.cgi` reports `Eventsource/Support/ROIType` as `"Rectangle"` (not
  `"Polygon"`) instead returns exactly two `Coordinates` points, `[topLeft, bottomRight]` — not an
  arbitrary polygon at all. A 2-point `clip-path: polygon(...)` is invalid CSS (`polygon()` requires
  >= 3 points), so blindly applying REQ-PLY-137's own logic to a Rectangle-mode ROI would either draw
  nothing (if the browser rejects the invalid value outright) or behave inconsistently across browsers.
  `RTSPOverWebSocket` gained a `motionDetectionRoiType: 'Rectangle' | 'Polygon'` property (set by the
  consuming page after reading that `attributes.cgi` flag, same "no `attributes.cgi` access of its own"
  shape as `motionDetection`) threaded into `OnvifOverlay.render()`'s input; `renderMotionDetectionRoiAt()`
  now branches on it: `'Rectangle'` (or fewer than 3 mapped points, defensively) clears `clip-path`
  entirely (`''`, the initial `none`), letting the box paint as the plain rectangle its own `left`/`top`/
  `width`/`height` (still computed as `mapped`'s min/max, which for exactly two diagonal corner points
  already **is** the correct rectangle) already describe; `'Polygon'` keeps REQ-PLY-137's exact-outline
  `clip-path` logic unchanged. Defaults to `'Polygon'` when the consuming page never sets the property
  at all — preserving REQ-PLY-137's own already-verified real capture (itself Polygon-shaped) rather
  than silently reverting to the pre-REQ-PLY-137 bounding-box bug for exactly the callers least likely
  to have this new property wired up yet. **Revised by REQ-PLY-139 below** — the `'Polygon'` branch no
  longer fills the whole `clip-path`'d region.
- **Hollow ROI outline, not a filled interior (REQ-PLY-139).** Real bug fix, reported directly by the
  user with a screenshot: REQ-PLY-137/138's filled design (paint everything inside the box's
  `clip-path`/bounding rect) visibly obscured the video underneath a large ROI — the explicit ask was
  "ROI 내부는 비어 있고, 테두리만 Blink 되어야 합니다" (the interior must be empty; only the border blinks).
  Two techniques now apply depending on `motionDetectionRoiType`, both hollow:
  - **`'Rectangle'`** (or fewer than 3 points): a real, unclipped CSS `border` — `clip-path` stays
    cleared (REQ-PLY-138's own logic, unchanged), so nothing fragments the border into pieces; it
    behaves exactly like an ordinary bordered box.
  - **`'Polygon'`**: still can't use `border` (REQ-PLY-137's own finding: `clip-path` only clips what's
    already painted, it can't make a border trace a polygon's diagonal edges) — instead draws a *ring*
    via a single `clip-path: path(evenodd, "M <outer> Z M <inner> Z")`, combining the exact outer
    polygon with a second polygon scaled inward toward the shape's own centroid by a fixed target
    thickness (`MOTION_DETECTION_ROI_BORDER_WIDTH_PX`, `4`, kept in sync by hand between
    `OnvifOverlay.ts` and `panelStyles.ts` since CSS can't import a TS constant). `evenodd` fill rule
    means a point inside the outer path XOR the inner path paints (the ring); a point inside *both*
    (the interior) does not, regardless of either subpath's own winding direction — no manual
    clockwise/counter-clockwise bookkeeping needed. The inset is a uniform centroid-ward scale, not a
    true per-edge geometric offset (real polygon offsetting/Minkowski erosion is non-trivial for an
    arbitrary, potentially non-convex up-to-8-point shape) — an accepted approximation for a UI
    highlight, not a claim of a pixel-exact constant-width stroke on every edge.
  `path()`'s own coordinate system is the element's border box in real CSS pixels (top-left `0 0`), NOT
  the `0-100%` space `clip-path: polygon()` percentages use elsewhere in this file — `mapped` points are
  used directly (minus `minX`/`minY`), no percentage normalization. The `.active` blink animation now
  targets whichever property that mode's static appearance actually uses — `border-color` for
  `.onvif-motion-detection-roi-rect`, `background-color` (filling just the thin ring) for
  `.onvif-motion-detection-roi-ring` — two separate `@keyframes`/class pairs
  (`panelStyles.ONVIF_MOTION_DETECTION_STYLE`) instead of REQ-PLY-137's single shared one.
- **Modern ROI visual restyle (REQ-PLY-146).** Requested directly by the user ("테두리가 모던하지
  못합니다" — the border doesn't look modern). Cosmetic only — REQ-PLY-139's hollow-interior rendering
  technique (real `border` for `'Rectangle'`, evenodd `clip-path` ring for `'Polygon'`) is unchanged,
  only the CSS values in `panelStyles.ONVIF_MOTION_DETECTION_STYLE` and the label's static `cssText` in
  `resizeMotionDetectionRoiPool()` changed:
  - `MOTION_DETECTION_ROI_BORDER_WIDTH_PX` reduced `4` → `2` (kept in sync by hand with the CSS
    `border`/ring-inset width, same constant as REQ-PLY-139).
  - `.onvif-motion-detection-roi-rect` gains `border-radius: 6px` (a `border-radius` has no equivalent
    for `.onvif-motion-detection-roi-ring`, since that shape's corners are the real polygon's own vertex
    angles, not a generic rounded-rect corner) and a `box-shadow` glow; `.onvif-motion-detection-roi-ring`
    gains `filter: drop-shadow(...)` instead — `filter` is applied *after* `clip-path`, so it correctly
    traces the ring's own clipped outline, whereas `box-shadow` would draw around the element's full
    unclipped rectangular bounding box.
  - Flat gray/red (`#94A3B8`/`#DC2626`) replaced with a cyan/red accent pair (`#22D3EE` at rest,
    `#EF4444` active), and both `@keyframes` (`onvif-motion-detection-border-blink`/`-fill-blink`) switch
    from a hard `step-start` two-stop flicker to an `ease-in-out` 1.4s cycle animating color and glow
    intensity together, for a smoother "breathing" pulse instead of an on/off blink.
  - `resizeMotionDetectionRoiPool()`'s pooled label becomes a rounded, translucent-dark pill
    (`border-radius: 999px`, `background: rgba(15,23,42,0.82)`, drop-shadow) with a new small
    color-coded status dot via `.onvif-motion-detection-roi-label::before`
    (cyan at rest, red via the `.active`-scoped override) — `renderMotionDetectionRoiAt()` now also
    toggles the `.active` class on the label itself (previously only on the box) to drive this dot.
- **ROI label flips below the box near the top of the video (REQ-PLY-147).** Real bug, reported
  directly by the user: the "ROI N" label's `transform` was a static `translateY(-100%)` set once in
  `resizeMotionDetectionRoiPool()` — this sits the label above the box's top-left corner, which is
  correct when there's room, but when the box's own `minY` is at or near 0 (an ROI positioned near the
  top of the frame), "above" pushes the label past the overlay container's own top edge, outside the
  visible video entirely. `renderMotionDetectionRoiAt()` now recomputes `label.style.transform` every
  render — `translateY(0)` (sit just below/overlapping the box's own top edge) when `minY <
  LABEL_MIN_TOP_MARGIN_PX`, `translateY(-100%)` otherwise — reusing the exact same constant and flip
  condition `renderObject()` already established for REQ-PLY-140's object-label fix. No corresponding
  left-edge case exists: the label is anchored by its own left edge at `minX` and grows rightward, so it
  never extends past the box's own left edge regardless of the box's horizontal position.
- **Box Temperature Detection ROI overlay (REQ-PLY-134), colored live per-box.** A sixth container
  (`temperatureRoiContainer`, `inset:0`, independently toggled by `setTemperatureRoiVisible()`) draws
  the static ROI catalog (`SunapiManager.getBoxTemperatureDetectionConfig()`, set via the
  `temperatureRois` property) using the *exact same* bounding-box-of-polygon mapping
  `earlyFireDetectionContainer` already established (`renderEarlyFireDetectionRuleAt`'s min/max of
  `mapPoint()`-mapped `coordinates`) — no new coordinate-mapping algorithm, just a sixth consumer of
  `computeRenderedRect()`/`mapPoint()`. The one genuinely new piece is *dynamic* per-box coloring:
  unlike every other pooled box in this class (a fixed color set once, or `renderObject()`'s
  once-per-render but class-driven color), each ROI box's border/label background is recomputed every
  render from that specific area's *latest live alarm state* — `RTSPOverWebSocket.mergeTemperatureAlarmEvents()`
  accumulates a `tns1:RuleEngine/Radiometry/TemperatureAlarm` event per `AreaName` (always replacing,
  never deleting, since a color must persist even once an area stops alarming, unlike Motion
  Detection's/Temperature Difference's own remove-on-inactive shapes) and `OnvifOverlay` looks each
  ROI's own `areaName` up in that flattened state array on every render: `#EF4444` (red) while
  alarming, `#22C55E` (green) once confirmed not alarming, `#94A3B8` (neutral gray, matching
  `onvifEventColors.ts`'s own `DEFAULT_ONVIF_EVENT_COLOR`) when no alarm event has been received for
  that area at all yet — a third state deliberately distinct from "confirmed not alarming" so "no data
  yet" doesn't read as a false negative.
- **REQ-PLY-135: menu consolidation, not a rendering change.** The pre-existing "Coordinate"/
  "Difference" rows (and the new "Temperature" row above) moved out of their own standalone
  "Temperature" `.submenu-trigger` group and into "Onvif Event" (REQ-PLY-130) as flat sibling rows —
  purely a `RTSPOverWebSocket.contextmenuDiv()`/`applyTemperatureMenuState()` DOM/gating change, `OnvifOverlay`
  itself is untouched by it. The three rows' combined visibility gate also grew a second dimension: a
  live `Enable` flag from the same `getBoxTemperatureDetectionConfig()` response (`temperatureRoiEnable`)
  now ANDs with each row's own pre-existing `attributes.cgi` capability flag (`temperatureDetection`/
  `temperatureDifference`), rather than either alone deciding visibility.

## 3. Cross-cutting: how a Player and the Server interoperate

The Player has no server-specific code path — it speaks the same RTSP-over-WebSocket protocol to `src/server`'s
bridge as it would to a real camera. The only server-side concession to interoperate unmodified is `WS_PATH =
'/StreamingServer'`, matching the path `StreamPlayer.ts`'s `startStreaming()` hardcodes
(`${protocol}${addr}/StreamingServer${pathName}`) — not configurable via any element attribute. Everything else
(digest scheme, interleaved framing, channel-in-URI convention) is standard RTSP-over-WebSocket behavior both
sides already needed to implement for real-camera compatibility.
