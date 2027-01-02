[![Hanwha Vision License](https://img.shields.io/badge/license-Hanwha%20Vision%20Software%20License%201.0-blue.svg?style=flat)](LICENSE.txt)

# RTSP over WebSocket

**Watch a security camera in an ordinary web page.** No plug-in and no extra program for the viewer.

Security cameras send live video in a format called RTSP. Web browsers cannot open RTSP. This project closes that
gap in two parts:

- **The player** (`src/player`) is an HTML tag, `<rtsp-over-websocket>`. Put it in a page, tell it where the camera
  is, and it shows the video.
- **The demo server** (`src/server`) lets you try the player **without owning a camera**. It turns a YouTube video
  into a pretend camera.

It helps to think of a parcel. The camera's video is the contents. Browsers refuse that kind of parcel at the door,
but they do accept a WebSocket parcel. So the sender puts the camera parcel inside a WebSocket parcel, and the
player unpacks it on arrival. That is all "RTSP over WebSocket" means.

## Contents

- [Words used in this document](#words-used-in-this-document)
- [See it working](#see-it-working)
- [How it works](#how-it-works): [architecture](#architecture-the-big-picture) ·
  [flow](#flow-from-youtube-to-your-screen) · [sequence](#sequence-who-talks-to-whom-and-when) ·
  [classes](#classes-who-does-what-inside-the-player) · [call stack](#call-stack-one-piece-of-video-step-by-step)
- [Live session in detail](#live-session-in-detail)
- [Using the `<rtsp-over-websocket>` element](#using-the-rtsp-over-websocket-element)
- [Building](#building) · [Running the demo server](#running-the-demo-server) · [Running on Windows](#running-on-windows)
- [Testing](#testing) · [Further documentation](#further-documentation)

## Words used in this document

You do not need any video background. These are the only special words the next sections use.

| Word | Plain meaning |
| --- | --- |
| **RTSP** | The language cameras speak: "what do you have?", "get ready", "play", "stop". It is the remote control, not the video itself. |
| **RTP** | The small numbered packets that carry the actual picture and sound. |
| **WebSocket** | A two-way connection that web pages are allowed to open and keep open. |
| **Codec** (H.264, H.265, AAC, ...) | A way of squeezing video or sound so it is small enough to send. |
| **Transcode** | Unpack a video and squeeze it again in another codec or size. |
| **Keyframe** | A complete picture. The frames between keyframes only say what changed, so a player must start from a keyframe. |
| **Channel** | The number of one camera (or one demo session). Pages count from 1. The network messages count from 0. |
| **Session** | One YouTube video that the demo server is currently turning into a camera stream. |
| **Digest authentication** | A way to prove you know a password without sending the password itself. |
| **Bridge** | The part that stands between the browser and the RTSP side and passes messages across. |

## See it working

These are real screenshots of the demo, taken on Windows on 2027-01-01 with version 1.1.27. The source is the
YouTube video that the demo page suggests ("Big Buck Bunny"). Grey boxes cover the password fields.

**1. Choose a video.** On the **Server** tab, paste a YouTube address and press **Check max resolution (Probe)**.
The server asks YouTube what is available and shows the title, the length (9:57) and the largest size (4320p).

![Server tab after probing a YouTube address: title, duration and maximum resolution are shown](docs/images/demo-1-probe.jpg)

**2. Start the pretend camera.** Choose a resolution (480p here) and press **Start**. The status first says
`starting`, then `live`. From now on this PC behaves like a camera on channel 1. The page shows
`channel=0` in the status line because the network messages count from 0.

![Server tab with a live session: H.264 at 480p with AAC sound](docs/images/demo-2-session-live.jpg)

**3. Watch it.** Press **Fill Player tab connection info**, open the **Player** tab, press **Connect**, then
**Play**. The panel on the right shows live measurements: an 854 x 480 picture, H.264 video, 24 frames per second,
no dropped frames and a delay of about 0.37 seconds.

![Player tab playing the stream, with the statistics panel](docs/images/demo-3-playing.jpg)

> The Probe step sets the resolution to the largest one the video has. Lower it before you press **Start**: making
> 8K video in real time is too much for most computers.

## How it works

Each picture below answers one question. Read them in order, or stop after the first two if you only want the
general idea.

### Architecture: the big picture

*Question: what are the parts, and where does each one run?*

```mermaid
flowchart LR
    subgraph Internet
        YT["YouTube"]
    end
    subgraph PC["Your computer (demo only)"]
        API["src/server<br/>REST API"]
        YD["yt-dlp<br/>downloads"]
        FF["ffmpeg<br/>converts"]
        MTX["MediaMTX<br/>RTSP server :8554"]
        BR["src/server<br/>bridge"]
    end
    CAM["Real camera or recorder<br/>(has its own bridge)"]
    subgraph Browser["Web browser"]
        PAGE["Demo page"]
        PL["&lt;rtsp-over-websocket&gt;<br/>player"]
    end

    PAGE -->|"start / stop"| API
    API -->|"starts"| YD
    API -->|"starts"| FF
    YT --> YD --> FF --> MTX --> BR
    BR ==>|"WebSocket :4000"| PL
    CAM ==>|"WebSocket"| PL
```

**How to read it.** Boxes are programs. Thin arrows are commands or video moving inside one computer. Thick arrows
are the WebSocket connection to the browser.

- The player has two possible sources, shown by the two thick arrows: a real camera or the demo server. It uses the
  same messages for both and cannot tell them apart. That is why the demo is a fair test of the player.
- `yt-dlp`, `ffmpeg` and `MediaMTX` are separate, well-known programs. They are **not** part of this repository and
  you install them yourself.
- The demo server starts `yt-dlp` and `ffmpeg` for each session. It never starts MediaMTX. The helper script
  `scripts/ensure-mediamtx.js`, which `npm run start:server*` runs first, can start it for you.

### Flow: from YouTube to your screen

*Question: what happens to the video on its way, and what can stop it?*

```mermaid
flowchart TD
    A["Paste a YouTube address"] --> B{"Can yt-dlp<br/>read it?"}
    B -- "no" --> E1["Error 502 is shown"]
    B -- "yes" --> C["Press Start"]
    C --> D{"Is the channel free, and does<br/>ffmpeg know the codec?"}
    D -- "no" --> E2["Error 409 or 422 is shown"]
    D -- "yes" --> F["Status: starting<br/>download and convert"]
    F --> G{"First converted frame<br/>within 20 seconds?"}
    G -- "no" --> E3["Status: failed<br/>with the reason"]
    G -- "yes" --> H["Status: live"]
    H --> I["Player connects and<br/>answers the password question"]
    I --> J["Bridge waits for a keyframe<br/>(at most 4 seconds)"]
    J --> K["Player decodes and draws"]
```

**How to read it.** Start at the top and follow the arrows. A diamond is a yes/no question. Boxes named "Error" or
"failed" are where the trip ends early.

- A successful probe only proves that YouTube answered. The download itself can still be refused, and then the
  session ends in `failed`. See [External tools](#external-tools-required-by-srcserver).
- The wait for a keyframe applies to H.264 and H.265 only. Without it, a viewer who joins in the middle would
  receive "what changed" frames without the picture they belong to. After 4 seconds the bridge lets everything
  through anyway, so this step can never block the video for good.

### Sequence: who talks to whom, and when

*Question: what do the browser and the server say to each other after you press Play?*

```mermaid
sequenceDiagram
    actor You
    participant P as Player (browser)
    participant B as Bridge (src/server)
    participant M as MediaMTX

    You->>P: Play
    P->>B: open WebSocket /StreamingServer
    P->>B: OPTIONS (what can you do?)
    B-->>P: 401 (prove you know the password)
    P->>B: OPTIONS + digest answer
    B->>M: connect and pass it on
    M-->>P: 200 OK
    P->>B: DESCRIBE (what do you have?)
    B->>M: pass on
    M-->>P: 200 OK + list of video and sound tracks
    loop once for each track
        P->>B: SETUP (get this track ready)
        B->>M: pass on
        M-->>P: 200 OK
    end
    P->>B: PLAY
    B->>M: pass on
    M-->>P: 200 OK
    loop until you press Stop
        M-->>B: RTP packets
        B-->>P: the same packets, from the first keyframe on
        P->>You: picture and sound
    end
```

**How to read it.** Time runs from top to bottom. Each column is one participant. A solid arrow is a request and a
dashed arrow is an answer or data. MediaMTX's answers also travel through the bridge. They are drawn as one arrow to
keep the picture small.

- The first `401` is **normal**. The player cannot answer the password question before it has been asked. Only a
  second `401` means the password is wrong.
- After the password check, the bridge mostly copies messages. It changes the address in each request so that it
  points at the right MediaMTX stream, and it holds back video until the first keyframe.
- If the session was created without a user name and password, the `401` step is skipped.

### Classes: who does what inside the player

*Question: the player is one HTML tag, so what is behind it?*

A class is a part of the program with one job, like a member of staff. This picture shows the main ones.

```mermaid
classDiagram
    class RTSPOverWebSocket {
        the HTML tag
        play() pause() stop()
    }
    class StreamPlayer {
        manager of one channel
        control()
    }
    class RtspClient {
        speaks RTSP
        Connect() RtspResponseHandler()
    }
    class Transport {
        owns the WebSocket
        Connect() OnReceive()
    }
    class RtpClient {
        sorts packets by track
        sendSdpInfo() sendRtpData()
    }
    class RtpSession {
        rebuilds frames
        depacketize()
    }
    class MediaRouter {
        picks a screen and a speaker
        selectVideoPlayer()
    }
    class VideoPlayer {
        draws the picture
        onVideoData()
    }
    class AudioPlayerGxx {
        plays the sound
        BufferAudio()
    }

    RTSPOverWebSocket --> StreamPlayer : creates
    StreamPlayer --> RtspClient : creates
    StreamPlayer --> RtpClient : creates
    StreamPlayer --> MediaRouter : creates
    RtspClient --> Transport : creates
    RtspClient --> RtpClient : hands packets to
    RtpClient --> RtpSession : one per track
    RtpSession --> MediaRouter : hands frames to
    MediaRouter --> VideoPlayer : uses
    MediaRouter --> AudioPlayerGxx : uses
    RtpSession <|-- H264Session
    RtpSession <|-- AACSession
    VideoPlayer <|-- VideoTagPlayer
    VideoPlayer <|-- CanvasTagPlayer
```

**How to read it.** In each box the name is on top, then the job in plain words, then a few real method names. A
plain arrow means "creates" or "uses". A hollow triangle means "is a kind of": `H264Session` is a kind of
`RtpSession`.

- Only the top class is meant to be used by your own page. Everything below it is internal.
- There is one kind of `RtpSession` for each codec. Only two of them are drawn. The full list is in
  [src/player/README.md](src/player/README.md).
- There are two ways to draw. `VideoTagPlayer` feeds the browser's own `<video>` element. `CanvasTagPlayer` decodes
  the video itself and paints each frame on a canvas. `MediaRouter` chooses when the first keyframe arrives.
- `AudioPlayerGxx` plays the sound in canvas mode. In `<video>` mode the browser plays picture and sound together.

### Call stack: one piece of video, step by step

*Question: when a packet arrives, which functions run, and in which order?*

A call stack is a chain of "A asks B, B asks C". This is the chain for one H.264 packet in the demo above.

```mermaid
flowchart TD
    W["Browser: WebSocket message arrives"]
    W --> T["Transport.OnReceive()<br/>cuts the message into packets"]
    T --> R["RtspClient.RtpDataHandler()<br/>notes that the stream is alive"]
    R --> C["RtpClient.sendRtpData()<br/>finds the track by its number"]
    C --> H["H264Session.depacketize()<br/>collects packets until the frame is complete"]
    H --> M["MediaRouter.onVideoData() → handleVideoData()<br/>first keyframe: selectVideoPlayer()"]
    M --> V["VideoTagPlayer.onVideoData()<br/>→ ingestVideoSample() → createVideoSample()"]
    V --> S["VideoTagPlayer.createVideoSegment()<br/>wraps frames as a small MP4 piece"]
    S --> A["appendSegmentToSourceBuffer()<br/>→ SourceBuffer.appendBuffer()"]
    A --> X["Browser decodes and shows the picture"]
```

**How to read it.** The top box happens first and each box calls the one below it. The first line is the real
function name, so you can search for it in the code. The second line says what it does.

- One frame is usually split over many packets. `depacketize()` keeps the pieces and only calls the next function
  when the last piece has arrived.
- The first and last boxes belong to the browser. Everything between them is this project.
- If nothing appears on screen, this is also the order in which to look for the problem. The
  [debug logging](#debug-logging) feature can print most of these steps.

More diagrams with the same kind of explanation:
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (whole system), [docs/DESIGN.md](docs/DESIGN.md) (server internals) and
[docs/player/README.md](docs/player/README.md) (player internals).

## Repository layout

```
src/player/    Player library (TypeScript, built with Vite): the <rtsp-over-websocket> custom element
                and its supporting network/media/decoder/worker code.
src/server/    Demo server: REST API + RTSP-over-WebSocket bridge (YouTube -> ffmpeg -> MediaMTX -> RTSP -> WS).
src/index.html Vanilla-JS demo page (Player / Server / Test / React / RTSP URL tabs), copied to dist/index.html.
scripts/       Helper scripts: start or stop external tools, standalone static file server.
docs/          Technical documents and images.
```

## Live session in detail

This section is for developers. It repeats the trip above with exact names, numbers and status codes.

`yt-dlp` and `ffmpeg` are started once per session (`services/transcodeSession.ts`). The bridge
(`src/server/rtspOverWebSocket/`) is the only RTSP/WebSocket protocol code on the server side of this repository.

1. **Probe** — `GET /api/youtube/probe?url=...` runs `yt-dlp -j` against the URL and returns title, duration, and
   the resolutions/codecs actually available in the source.
2. **Create session** — `POST /api/sessions` (video/audio codec, resolution, audio bitrate, RTSP-over-WebSocket
   username/password, optional channel) validates the request, assigns a channel if none was given, and returns
   `201` with the new session (`status: "starting"`). It answers after a second `yt-dlp` probe but before any
   video is converted — `yt-dlp`/`ffmpeg` are then spawned asynchronously in the background. Errors at this point:
   `400` (bad input), `409` (channel in use), `422` (no `ffmpeg` encoder for the codec), `502` (probe failed).
   An optional `bFrames: false` (H.264/H.265 only, default `true`) makes `ffmpeg` send a camera-like stream
   without B-frames. `username`/`password` may both be left as empty strings to start the session
   with **no RTSP Digest auth at all** — the demo page's Server tab exposes this as the "Use" toggle next to
   Session Username (on by default); one empty and the other non-empty is rejected. There is no partial-auth state.
   An optional `digestAlgorithm` (`'MD5'` default, or `'SHA-256'`) picks which algorithm the bridge challenges
   with — the Server tab's "SHA-256 auth" checkbox (only enabled while "Use" is on) sets this. It exists because
   no real camera available for testing this player against actually offers RFC 7616 SHA-256 Digest auth (see
   `src/player/util/DigestGenerator.ts`'s player-side support); this is the only way to exercise that code path
   end-to-end against a real challenge/response exchange rather than only in unit tests.
3. **Transcode reaches MediaMTX** — `yt-dlp`'s stdout is piped directly into `ffmpeg`'s stdin; `ffmpeg` encodes to
   the requested codec/resolution and publishes to `rtsp://127.0.0.1:8554/<sessionId>` on MediaMTX. The first
   `frame=` line in `ffmpeg`'s stderr flips the session to `status: "live"`; no output within 20s (or a process
   exit/crash) flips it to `"failed"` instead.
4. **Player connects** — the `<rtsp-over-websocket>` element opens `ws(s)://<host>:<port>/StreamingServer` and
   sends an RTSP `OPTIONS` (the first request on every new connection; `DESCRIBE`, `SETUP` and `PLAY` follow in that
   order) whose URI embeds the channel number (`channel` attribute, 1-based in markup, 0-based on
   the wire). The bridge reads that channel, looks up the matching session, and challenges with RTSP Digest
   (`401` + nonce, plus an unquoted `algorithm=SHA-256` per RFC 7616 §3.3 if the session's `digestAlgorithm` was
   set to `'SHA-256'`) using **that session's own username/password** — not real camera credentials — unless the
   session was created with empty username/password, in which case the bridge skips the challenge entirely and
   relays from the first request. The player itself never needs `username`/`password` attributes set for this: it
   only ever answers a challenge reactively (RtspClient's digest header stays empty until a `401` asks for one), so
   a session with no auth "just connects" with those attributes left unset.
5. **Relay + keyframe gate** — once authenticated, the bridge opens its own RTSP/TCP connection to MediaMTX and
   relays `OPTIONS`/`DESCRIBE`/`SETUP`/`PLAY` and the resulting interleaved RTP/RTCP frames 1:1 back over the WebSocket. For
   H.264/H.265 video it also holds back non-keyframe slices until the first IDR (or a 4s timeout) so a viewer
   joining mid-GOP doesn't try to decode without SPS/PPS. Before connecting, the bridge waits up to 15s for a
   session that is still `starting`; if it never goes `live`, the WebSocket closes with code `1011`.
6. **Playback** — the player demuxes interleaved frames by RTP payload type into per-codec sessions, decodes, and
   renders to canvas/video — the same code path as a real camera stream (see
   [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)'s "Playing a stream" sequence diagram).
7. **Teardown** — `DELETE /api/sessions/:id` stops `ffmpeg`/`yt-dlp` and removes the session (when the video simply
   ends, the session stays in the list as `stopped`); an already-
   `stopped`/`failed` session doesn't block its channel from being reused by a later `POST /api/sessions`, but a
   `starting`/`live` one does (`409 Conflict`) until stopped or reused explicitly.

The `yt-dlp` stage has helpers of its own. For most modern videos it also needs a `deno` JS runtime (solves YouTube's
signature/"n" challenge) and a reachable PO Token provider (`bgutil-ytdlp-pot-provider`). Both are external — see
[External tools](#external-tools-required-by-srcserver) for setup, and
[docs/DESIGN.md](docs/DESIGN.md#13-transcode-pipeline-transcodesessionts) for the exact check.

See [docs/DESIGN.md](docs/DESIGN.md) for the underlying state machines (session status, keyframe gate) and full
sequence diagrams.

## ONVIF metadata overlay

When a camera sends ONVIF `VideoAnalytics` metadata (motion/object-detection events) over its RTP `application`
media line, the player can optionally draw it on top of the video: a bounding box per detected object, colored by
event type, labeled with its ObjectId/type/Likelihood at the box's top edge. It's off by default and only appears
in the right-click context menu once the stream has actually sent at least one such frame — an "ONVIF Event"
toggle switch (styled to match `wisenet-camera-discovery`'s SUNAPI On/Off toggle) shows/hides it. See
[docs/player/10-onvif-metadata-overlay.md](docs/player/10-onvif-metadata-overlay.md) for the full design (including
the coordinate-mapping math) and [docs/SRS.md](docs/SRS.md) §4.10 for the requirements.

## Debug logging

`<rtsp-over-websocket>` has a `debug` attribute/property for per-component `console.log` tracing — silent by
default.

### Which components log

Pass a JSON object naming which internal component groups should log:

```html
<rtsp-over-websocket debug='{"network":["RtspClient"],"video":true}' ...></rtsp-over-websocket>
```

```js
// equivalent, set as a property instead of an attribute string
el.debug = { network: ['RtspClient'], video: true };
```

This logs only `RtspClient`, plus every component under `video/` (`VideoTagPlayer`/`CanvasTagPlayer`/etc).
Recognized keys:

| Key | Meaning |
| --- | --- |
| `mediaSession`, `network`, `listen`, `video`, `backup` | `true` enables every component in that group; a string array (e.g. `["RtspClient"]`) enables only the named classes |
| `"*"` | `true` enables every component in every group |
| `level` | see below — the log-level threshold, default `"warning"` |

`vendor/` has no `debug` group — it's plain functions and minified vendor glue, nothing to gate. A component
not named anywhere in the JSON never logs, regardless of `level`.

### Available component names, by group

Every class below extends a shared base that already wires up `debug` — adding a *new* class under one of
these groups needs no extra plumbing, it's covered automatically as long as it extends the right base
(`Session`/`RtpSession` for `mediaSession`, `AudioDecoder` for decoders, `AudioPlayer`/`VideoPlayer` for
renderers/players).

| Group | Component names |
| --- | --- |
| `mediaSession` | `MediaRouter`, `RtpClient`, `MetaDataParser`, `H264Session`, `H265Session`, `VP8Session`, `VP9Session`, `AV1Session`, `MjpegSession`, `G711Session`, `G726Session`, `OPUSSession`, `AACSession`, `AudioTalkSession`, `MetaSession`, `RTCPSession` |
| `network` | `RtspClient`, `Transport`, `AttributeService`, `SunapiClient`, `SunapiManager`, `SunapiRestClient` |
| `listen` | `AudioPlayer` (covers both `AudioPlayerGxx` and `AudioPlayerAAC` — see note below), `G711AudioDecoder`, `AACAudioDecoder`, `OPUSAudioDecoder`, `G726_16_AudioDecoder`, `G726_24_AudioDecoder`, `G726_32_AudioDecoder`, `G726_40_AudioDecoder` |
| `video` | `VideoTagPlayer`, `CanvasTagPlayer`, `CanvasRenderer`, `StepBufferList`, `YUVWebGLCanvas`, `Image2DCanvas` |
| `backup` | `BackupProvider`, `FileMaker` |

```js
// Only the H.264 RTP depacketizer and the AAC audio decoder:
el.debug = { level: 'debug', mediaSession: ['H264Session'], listen: ['AACAudioDecoder'] };
```

#### `mediaSession` group aliases

`mediaSession`'s array also accepts group aliases instead of (or mixed with) individual class names,
mirroring the real `mediaSession/videoSession`, `audioSession`, `textSession` directory split:

| Alias | Covers |
| --- | --- |
| `videoSession` | `H264Session`, `H265Session`, `VP8Session`, `VP9Session`, `AV1Session`, `MjpegSession` |
| `audioSession` | `G711Session`, `G726Session`, `OPUSSession`, `AACSession`, `AudioTalkSession` |
| `textSession` | `MetaSession` |
| `rtpSession` | every one of the above combined (all three groups) |
| `rtcpSession` | `RTCPSession` (already nameable directly — this is just another spelling) |

```js
// Every video codec's depacketizer, without listing all 6 by name:
el.debug = { level: 'debug', mediaSession: ['videoSession'] };

// A group alias mixes freely with individual class names in the same array:
el.debug = { level: 'debug', mediaSession: ['videoSession', 'RtpClient'] };
```

`XmlParser` (network) and `AACAudioDecoder`'s own two startup logs are intentionally excluded from this
system — `XmlParser` is pure/stateless (no state to gate), and those two `AACAudioDecoder` logs are
preserved legacy behavior that's always on by design, not part of this feature.

> `listen: ['AudioPlayer']` doesn't distinguish `AudioPlayerGxx` from `AudioPlayerAAC` — the factory that
> constructs the audio renderer doesn't know which concrete class it's building. In practice this doesn't
> matter: only `AudioPlayerGxx` is ever actually wired up as the default audio renderer.

### Log levels — `debug` / `info` / `warning` / `error`

Every log call inside an enabled component also carries a level. Only levels at or above the configured
threshold actually print — `debug` shows everything, `error` shows only errors:

```js
el.debug = { level: 'debug', video: true }; // show everything from video/ components
el.debug = { level: 'warning', network: true }; // only warning + error from network/ components
```

The **default level is `warning`** when `level` is omitted. `warning` and `error` print in color —
`console.warn`/`console.error` with a yellow/red `%c`-styled tag — so they also show up under DevTools'
own Warnings/Errors console filters; `debug`/`info` print as plain `console.log`.

> As of this writing, every existing trace call in this player is `debug` or `info` severity — no
> `warning`/`error`-level call sites exist yet. So in practice, enabling a component with no explicit
> `level` produces **zero output** until you add `"level": "info"` (coarse, one line per meaningful event)
> or `"level": "debug"` (verbose, one line per raw RTP packet) — silent by default, not just quiet. This
> was changed from a default of `info` after real live-camera testing showed it flooding the console
> (thousands of lines per second across `RtspClient`/`MediaRouter`/every enabled codec session).

Every codec session's own `depacketize()` (the RTP-packet-in, elementary-bitstream-out step) follows a
two-tier split: `debug` logs one line per raw RTP packet (very verbose — this is where it earns the
name), `info` logs one line per fully assembled frame/access-unit handed up to the rest of the player —
but only for codecs where a packet and a frame are genuinely different moments (H.264/H.265/VP8/VP9/AV1/
MJPEG's NAL/OBU reassembly, AAC's multi-access-unit packets). For G.711/G.726/Opus, one RTP packet *is*
already one complete frame (no reassembly step), so there's nothing to split — that single per-packet
line is `debug`-level too, not promoted to `info` just because it also happens to be "the frame." So
`{"level":"info", "mediaSession":["videoSession"]}` gives one line per decoded video frame, while
`{"level":"debug", ...}` on the same config also shows every RTP packet that went into assembling it —
useful for narrowing down a stream that arrives but never assembles into a full frame, versus one where
individual packets never arrive at all. `{"level":"info", "mediaSession":["audioSession"]}`, by contrast,
shows nothing for G.711/G.726/Opus specifically (only `AACSession`'s per-access-unit lines) — use
`"level":"debug"` to see per-packet audio activity.

### Setting it from the browser console

`window.setRTSPOverWebSocketDebug(config, selector?)` is a global convenience function — no need to find
or hold a reference to a specific element first. It sets `.debug` on every `<rtsp-over-websocket>` element
currently matching `selector` (default: every one on the page) and returns how many it updated:

```js
// Turn on everything, on every player on the page:
setRTSPOverWebSocketDebug({ level: 'debug' , '*': true });
// -> 2   (updated 2 elements)

// Just one component group, on one specific player:
setRTSPOverWebSocketDebug({ network: ['RtspClient'] }, '#my-player');

// A JSON string works too, same shape as the attribute:
setRTSPOverWebSocketDebug('{"level":"warning","video":true}');

// Clear it:
setRTSPOverWebSocketDebug(null);
```

It's attached to `window` automatically as soon as the player module loads — usable with either the ESM
or IIFE (`rtsp-over-websocket.global.js`) build, no import needed. Same "read once at `play()` time, not
live-reactive" behavior as the `debug` property itself (see above): call it *before* `play()`, or it takes
effect on the element's *next* reconnect — it doesn't retroactively reconfigure an already-running
session's internals. Malformed input throws directly in the console, same validation as the attribute.

See [docs/player/08-util.md](docs/player/08-util.md)'s `debugLog.ts` entry for the full schema/API and
[docs/player/01-elements-interface-exceptions.md](docs/player/01-elements-interface-exceptions.md) for the
attribute itself.

## Further documentation

| Doc | Covers |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | The whole system: repository structure, layers, flows, class and call-stack diagrams, each explained |
| [docs/player/README.md](docs/player/README.md) | Player internals, class by class |
| [docs/MRD.md](docs/MRD.md) | Why this project exists — problem statement, target use cases, goals |
| [docs/PRD.md](docs/PRD.md) | Product-level requirements for the Player and the demo Server |
| [docs/SRS.md](docs/SRS.md) | Detailed functional/non-functional requirements, REST + WebSocket protocol contracts |
| [docs/DESIGN.md](docs/DESIGN.md) | Implementation-level design: state machines, sequence diagrams, module responsibilities |
| [docs/TC.md](docs/TC.md) | Test case catalog for the Player and Server, mapped to SRS requirement IDs |
| [docs/test-script.md](docs/test-script.md) | Step-by-step manual/automated procedures for executing the test cases |

## Installing this package in another project

This package is published as **`@melchi45/rtsp-over-websocket`** to **GitHub
Packages** (`.github/workflows/publish-player.yml`), not the public npm
registry — GitHub Packages requires an authenticated token for `npm
install` regardless of whether the package/repo is public or private, so
every consumer needs a token even just to install:

1. Create a [personal access token](https://github.com/settings/tokens) with
   `read:packages` scope.
2. In the consuming project, add a `.npmrc` (don't commit the token itself —
   use an env var):
   ```
   @melchi45:registry=https://npm.pkg.github.com
   //npm.pkg.github.com/:_authToken=${GH_PACKAGES_TOKEN}
   ```
3. `npm install @melchi45/rtsp-over-websocket`

If `npm install` fails with `EALLOWREMOTE`, the `.npmrc` above is either
missing or wasn't in place before you ran `npm install` — npm 11+'s
`allow-remote: none` default blocks the dependency's tarball fetch unless
the `@melchi45:registry` line is configured first, since without it npm
compares the tarball's host (`npm.pkg.github.com`) against the default
registry (`registry.npmjs.org`) instead.

## Using the `<rtsp-over-websocket>` element

### Declarative — plain HTML, no bundler

Loading the module registers the custom element as a side effect (`customElements.define(...)`), so
a bare import plus the tag itself is enough — this is exactly what `src/index.html`'s own demo page
does:

```html
<script type="module">
  import '@melchi45/rtsp-over-websocket';
  // No bundler / npm install? Point this at the built file directly instead —
  // e.g. import './player/rtsp-over-websocket.esm.js', or a plain
  // <script src="./player/rtsp-over-websocket.global.js"></script> (IIFE build,
  // no `type="module"` needed) if this page can't use ES module imports at all.
</script>

<rtsp-over-websocket
  id="camera-1"
  hostname="192.168.0.10"
  port="443"
  username="admin"
  password="changeme"
  channel="1"
  profile="H.264"
  device="camera"
  https
  autoplay
></rtsp-over-websocket>
```

### Imperative — create/configure/drive it from script

```js
import '@melchi45/rtsp-over-websocket';

const el = document.createElement('rtsp-over-websocket');
el.id = 'camera-1';
document.body.appendChild(el); // must be in the DOM before setting connection properties

// Property assignment (not setAttribute) — lets non-string values (channel as
// a number, https as a boolean) pass through without stringification quirks;
// every property setter delegates to setAttribute() internally either way.
el.hostname = '192.168.0.10';
el.port = 443;
el.username = 'admin';
el.password = 'changeme';
el.channel = 1;
el.profile = 'H.264';
el.device = 'camera';
el.https = true;

el.addEventListener('statechange', (event) => {
  console.log('readyState:', event.detail.readyState);
});
el.addEventListener('error', (event) => {
  console.error('player error:', event.detail.error, event.detail.message);
});

el.play();
// el.pause() / el.stop() / el.seeking(...) / etc. — see docs/player/01-elements-interface-exceptions.md
```

`error`/`statechange` above are two of **44 events** the element can dispatch (`meta`, `waiting`,
`capture`, `statistics`, every `change*` attribute-change notification, ...) — see
[docs/player/01-elements-interface-exceptions.md](docs/player/01-elements-interface-exceptions.md)'s
`RTSPOverWebSocket` section (`dispatch()`) for each event's `detail` shape. The React wrapper's
`RTSPOverWebSocketEventListeners` type (`src/player/react/Constant.ts`) names 36 of them; `stalled`, `changefisheyedewarp`,
`earlyfiredetectionshow` and `motiondetectionshow` have no React listener and must be added with
`addEventListener()`.

`addEventListener()` keeps only the **first** listener for each event name; a second one is ignored. For more, use
`const end = el.observe((event) => { ... event.type, event.detail ... })`, which hears every event. `end()` ends it.

### Playback of several channels at the same moment

```js
import { PlaybackGroup } from '@melchi45/rtsp-over-websocket';

const group = new PlaybackGroup([...document.querySelectorAll('rtsp-over-websocket')]); // each with mode="playback"
group.play('2027-01-01T10:00:00Z');
group.pause();  group.resume();  group.seek('2027-01-01T11:30:00Z');  group.speed = 2;  group.stop();
group.addEventListener('change', ({ detail }) => detail.forEach(({ player, held, silent }) => { /* mark the tile */ }));
```

Cameras do not start at the same time, and do not send equally fast. The group compares the recording times of the pictures and
holds the channels that are ahead until the slowest has come after them, to about a third of a second (`tolerance`, in ms;
default 300). A channel that sends nothing for 3 seconds, because it has no recording there, is not waited for; if it comes back at a later time,
it waits for the others. Control the players only through the group while it plays. Sound plays from every channel that is not muted.

This was checked with a stand-in for a camera (`scripts/fake-recorder.mjs`), **not with a real one**. How many playback connections a
device allows at once depends on the device.

Or set `el.multipleListeners = true` (attribute `multiplelisteners`) before you add listeners: then `addEventListener()` keeps all of them,
each once.

### When something is wrong: the diagnostics file

**Save diagnostics** in the menu, or `el.saveDiagnostics()`, writes a JSON file with what happened in this player since the page was opened: the RTSP
conversation, errors, reconnects, and every 5 seconds the data rate, pictures per second and delay (two hours at most). `el.getDiagnostics()` returns the same
as an object. It is always recorded, in memory only.

The file has **no** addresses, user names, passwords, session keys, pictures or event data. The text of an error comes from elsewhere; known secrets are taken out of
it, but read the file before you publish it.

### How fast it starts, and how many channels

From the first key frame to the first picture the player needs about 0.1 s. Before that it waits for the key frame, on average half of the distance between two. To start
faster, set a shorter distance in the camera (GOP length), for example one second.

For many channels use `type="video"`. On a computer with two processor cores and **no** graphics card, 16 channels of 640×360 with 30 pictures per second took one core with
`<video>`, all pictures shown; with a canvas, 4 channels were complete, 9 had 23 and 16 had 13 pictures per second. With a graphics card expect more. Measure yours with
`scripts/bench.mjs`.

### When the picture stands still

`el.stallTimeout = 10` (attribute `stalltimeout`, seconds; default 0: off) starts the stream again when data still comes but no new picture was shown for that time. The
player then sends `stalled`, and `reconnecting` as after a lost connection. If that does not help, it waits twice as long each time, up to 5 minutes. Choose more than the distance of two
pictures, also in slow playback, and do not use it for a stream without video. A hidden page and a paused player do not count.

### When the connection is lost

The player connects again by itself: the first time at once, then after 1, 2, 4, 8 and at most 10 seconds, until it works.
A camera that is switched off is therefore not asked again and again without a pause. To change it:

| Property / attribute | Default | Meaning |
| --- | --- | --- |
| `reconnectMaxAttempts` / `reconnectmaxattempts` | `0` | Give up after this many attempts; `0`: never |
| `reconnectMaxDelay` / `reconnectmaxdelay` | `10000` | The longest wait between two attempts, in milliseconds |

```js
el.addEventListener('reconnecting', ({ detail }) => show(`Attempt ${detail.attempt} in ${detail.delay / 1000} s`));
el.addEventListener('reconnectfailed', () => show('The camera does not answer.'));
```

`stop()` ends it. A **first** connection that fails is not repeated; it gives an `error` event.

### Speaker, Picture-in-Picture, shortcuts, capture with event boxes

| What | How |
| --- | --- |
| Choose the speaker | `await el.setAudioOutput(deviceId)`, with an id from `navigator.mediaDevices.enumerateDevices()` |
| Video in a small window of its own | `await el.requestPictureInPicture()` from a click; needs `type = 'video'` |
| Keys while the player has the focus | `<rtsp-over-websocket shortcuts>`: Space pause, M sound, F fullscreen, C capture, P small window, ↑ ↓ volume |
| Save the picture with the event boxes | `el.capture('name', { overlay: true })` |
| How long event boxes stay without news | `el.onvifFrameTimeout = 5000` (milliseconds; `0`: until the next ones) |

### Language, keyboard and screen readers

The menu (right-click) is in the language of the page: the player follows the `lang` attribute of its own element or of the nearest
element around it, as everything in HTML does, also when it changes. There is nothing else to set.

```html
<html lang="ko"> ... <rtsp-over-websocket lang="ja" ...></rtsp-over-websocket>
```

Korean, Japanese, Chinese (Simplified and Traditional), Spanish, French, German and Portuguese are included; all other languages, and a page without `lang`,
get English. The statistics panel and the event names over the picture stay English.

| Key in the menu | What it does |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd> <kbd>Home</kbd> <kbd>End</kbd> | Move |
| <kbd>→</kbd> / <kbd>←</kbd> | Open / close a group |
| <kbd>Enter</kbd> or <kbd>Space</kbd> | Use the row |
| <kbd>Esc</kbd> | Close; the focus goes back to the player |

The menu opens with the menu key or <kbd>Shift</kbd>+<kbd>F10</kbd> while the player has the focus. For that it needs `tabindex="0"`, or
`shortcuts`, which sets it. It does not take part in the page's <kbd>Tab</kbd> order by itself.

A screen reader hears the player as "Video, channel 3" (your own `aria-label` wins), the menu with its states, and when the stream is lost and when it is back. Whoever
has asked the system for less motion sees alarms and the network ball in their colors, without blinking.

### Recording and analysis

The player writes the camera's own data into an MP4 file. Nothing is encoded again, so the quality stays the same and it costs little.

```js
el.startRecording();
// later
const [file] = el.stopRecording();            // { blob, seconds, startedAt }
link.href = URL.createObjectURL(file.blob);

// a file around each event of the camera: 5 s before, 10 s after
el.addEventListener('recorded', ({ detail }) => save(detail.blob, detail.events));
el.startEventRecording({ before: 5, after: 10, events: ['motion', 'fire'] });
el.triggerRecording();                        // for something that only your page knows

// the picture, 5 times per second, for an analysis
el.setPictureCallback(async ({ bitmap }) => detect(bitmap), { fps: 5, width: 640 });
```

| Good to know | |
| --- | --- |
| Where the recording is | In the browser's memory until you save it. It ends at 1 GiB; change that with `maxBytes` |
| When it begins | With the next key frame, usually within a second or two |
| More than one file | When the camera changes its format, or after more than 5 s without a picture |
| Not possible | VP8; MJPEG in a canvas. In a canvas, G.711 and G.726 sound is left out |

To write the data yourself (to a disk, as MPEG-DASH), use `el.mediaCallback`.

### Many channels, slow networks, phones

| What | How | Default |
| --- | --- | --- |
| Close live video that nobody sees (another tab, scrolled away), and open it again | `el.suspendWhenHidden = true` | off |
| The smaller stream of the camera while the player is small | `el.setAutoProfile({ small: 'MOBILE', large: 'H.264', width: 640 })` | off |
| How far live video may be behind, in milliseconds | `el.targetLatency = 500`; more survives a worse network | as the player finds best |
| Which decoder draws a canvas | `el.videoDecoder = 'wasm'` for the built-in one | `'auto'`: the browser's, which can use the graphics card, else the built-in one |

An iPhone needs iOS 17.1 or later.

### Choosing how the picture is drawn

Leave this alone unless you have a reason: the player picks by itself. To force it, set `type` to `video` (the
browser's own `<video>` element), `canvas`, or `auto`. The `type` **attribute** is only read once, when the element is
added to the page, because it is not one of the observed attributes. To change it later, set the **property**
(`el.type = 'canvas'`) and start playback again. `video` is ignored for a VP8, VP9
or AV1 stream that the browser cannot play that way.

### Handling a 401 (credentials required / rejected)

`play()` no longer requires `username`/`password` up front — it connects first and only asks for
credentials if the server actually challenges for them, via the ordinary `error` event:
`event.detail.error` is `0x0403` (no credentials on hand to answer the challenge with) or `0x0206`
(the credentials supplied were rejected). Answer either by collecting new credentials and calling
`el.retryAuthentication(username, password)` — re-answers the *same* still-open connection's cached
challenge, no reconnect needed. See
[docs/player/01-elements-interface-exceptions.md](docs/player/01-elements-interface-exceptions.md)'s
"401 / credential-retry" section for the full design, and `src/index.html`'s "RTSP URL" tab for a
complete reference implementation.

### React

A `Player` component and a `mountReactPlayer()` helper are published from this same package's
`./react` export (`@melchi45/rtsp-over-websocket/react`) — see
[docs/player/01-elements-interface-exceptions.md](docs/player/01-elements-interface-exceptions.md)'s
`Player` section, specifically its **Usage Example** (a real React consumer with a ref-based
`retryAuthentication` credentials flow, and a plain-script consumer using `mountReactPlayer()`), for
runnable code.

## Building

```
npm install
npm run build:player       # tsc + vite build -> dist/player/*.js, and copies src/index.html -> dist/index.html
npm run build:player:dev   # same, but unminified (--mode development) — for readable browser debugging
npm run build:server       # tsc -> dist/server/*.js
```

`build:player:dev` emits `.js.map` sourcemaps next to every chunk (including the auto-detected Worker chunks), so
the browser DevTools Sources panel shows the original `.ts` files instead of the bundled `.js` — set breakpoints
and step through TypeScript directly — and additionally skips minification, for cases where inspecting the
generated JS itself (not just the mapped-back `.ts`) needs to be readable. Plain `build:player` (the normal
production build every real consumer, including npm-installing/`file:`-linking apps, actually runs) emits neither
— minified, no sourcemap — so a consumer's own DevTools doesn't show this package's internal `.ts` sources unless
that consumer deliberately built against `build:player:dev` output instead.

## Running the demo server

```
npm run start:server         # builds src/server, then starts it (prompts for http/https/both if run in a real terminal)
npm run start:server:http    # http only (REST + ws://.../StreamingServer on port 4000)
npm run start:server:https   # https only (REST + wss://.../StreamingServer on port 4001)
npm run stop:server          # stops whatever is listening on those ports
```

No internet, or just a quick check? In the demo page press **Use test pattern** instead of entering a YouTube address (API:
`"youtubeUrl": "test:pattern"`). `ffmpeg` then makes a moving picture and a tone itself.

The server answers every computer that can reach yours. Set `RTSP_WS_HOST=127.0.0.1` to allow this computer only, or
`RTSP_WS_API_KEY` to ask for a key (see "Who can connect" below).

Each `start:server*` script first stops an earlier copy of the server, then runs three checks
(`scripts/ensure-mediamtx.js`, `ensure-yt-dlp.js`, `ensure-bgutil-pot-provider.js`), then builds and starts the
server. `ensure-yt-dlp.js` downloads the latest `yt-dlp` to `~/.local/bin/yt-dlp` if that file does not exist yet, and
the server prefers that copy over the one on `PATH`. `ensure-mediamtx.js` works like this: if nothing is already reachable on
`127.0.0.1:8554`, it starts `mediamtx` (binary resolved from `MEDIAMTX_BIN`, PATH, or `/opt/mediamtx/mediamtx`;
config from `MEDIAMTX_CONFIG`, else the `mediamtx.yml` beside the program, else `/opt/mediamtx/mediamtx.yml`) and records its pid, so `npm run
stop:server` can later stop that same instance. If MediaMTX is *already* reachable — started manually, or an
instance shared with something else — neither script touches its lifecycle; it's left running as-is.

`npm run start:server` (bare, no `:http`/`:https` suffix) prompts interactively — `Select which protocol(s) to
start...` — whenever it's run attached to a real terminal with no protocol specified another way. To skip that
prompt permanently: copy [.env.example](.env.example) to `.env` and set `RTSP_WS_PROTOCOL=http` (or `https`/`both`).
`.env` is loaded automatically by every `start:server*`/`stop:server` script (`scripts/loadEnv.js` for the plain
scripts, `src/server/loadEnv.ts` for the compiled server itself) — no need to `export` anything in your shell. It
also doubles as the place to override any other `src/server`/`scripts/ensure-mediamtx.js` env var (ports, TLS
paths, `MEDIAMTX_BIN`/`MEDIAMTX_CONFIG`, ...) — see `.env.example` for the full list. `.env` itself is
machine-specific and gitignored; `.env.example` stays tracked as the template.

HTTPS needs a certificate in `certs/`. If there is none, `start:server:https` stops with an error. Run
`npm run start:player` once: it creates a self-signed certificate that the server then uses too.

**Who can connect.** The server listens on all network interfaces and CORS is open. Without a key, anyone on the same
network, and any website open in a browser there, can use its REST API. With `RTSP_WS_API_KEY=<a long random text>` every
request under `/api` needs the header `Authorization: Bearer <key>`; in the demo page, enter it under **Access key**. The demo page
itself, `/health` and the WebSocket do not ask for the key: a viewer signs in with the user name and password of the session.
Over plain `http` the key can be read on the way. It is a demo tool: do not expose it to the internet.

**Own videos and cameras.** Besides YouTube and the test pattern, the server can play files and RTSP cameras. You list them;
whoever uses the API can only choose from that list, by name, and never sees an address or a password of a camera. Both need
`RTSP_WS_API_KEY`:

```
RTSP_WS_API_KEY=<a long random text>
RTSP_WS_MEDIA_DIR=/home/you/videos
RTSP_WS_CAMERAS=front=rtsp://user:password@192.168.0.10/profile1 yard=rtsp://192.168.0.11/stream
```

`GET /api/sources` lists them (`camera:front`, `file:holiday/beach.mp4`), and the demo page shows them next to **Use test
pattern**. In a password, write special characters as in any address (`@` is `%40`, a space is `%20`). `ffmpeg` gets the address on its command line, so
other users of the same computer can see it in the process list.

**Long use.** With **Repeat** (`"repeat": true`) a source starts again at its end. A file goes on without a break. A YouTube
video is fetched again, and its viewers are disconnected and connect again. A finished session leaves the list after 60 minutes
(`RTSP_WS_SESSION_KEEP_MINUTES`, `0`: never). If a viewer's network is too slow, at most 8 MB wait for it
(`RTSP_WS_VIEWER_BUFFER_MB`); then pictures are left out until it catches up, and after 30 seconds without any progress it is
disconnected.

Once running, open `http://localhost:4000/` (or `https://localhost:4001/`) — the server serves the demo page
directly. The Player tab connects to any `<rtsp-over-websocket>`-compatible device; the Server tab drives the
YouTube-transcode demo pipeline end to end.

`npm run start:player` (`scripts/serve-dist.js`) is an optional standalone static file server for `dist/` on its own
ports (4010/4011) — not required now that `src/server` serves the demo page itself.

### Running on Windows

The same commands work on Windows, in `cmd` and in PowerShell:

1. Install [Node.js](https://nodejs.org/) 20 or later.
2. Put `ffmpeg.exe`, `ffprobe.exe`, `mediamtx.exe` and its `mediamtx.yml` in folders that are on `PATH`. Or set `MEDIAMTX_BIN` and
   `MEDIAMTX_CONFIG` in `.env`.
3. In this repository: `npm install`, `npm run build:player`, `npm run start:server:http`
4. Open `http://127.0.0.1:4000/`. `npm run stop:server` stops everything.

`yt-dlp.exe` is downloaded to `%USERPROFILE%\.local\bin` by the start script. For HTTPS, `start:player` uses the `openssl` of Git for
Windows to make the certificate. Without `deno` and the PO Token provider described below, some videos fail with `403`.

### Running with Docker

The image holds the server, the player, `ffmpeg`, MediaMTX, `yt-dlp` and `deno`. Nothing else has to be installed.

```
docker build -t rtsp-over-websocket .
docker run --rm -p 127.0.0.1:4000:4000 rtsp-over-websocket
```

Then open `http://127.0.0.1:4000/`. The `127.0.0.1:` keeps it to this computer; leave it out, and set a key, to let others in:

```
docker run --rm -p 4000:4000 -e RTSP_WS_API_KEY=<key> -e RTSP_WS_MEDIA_DIR=/media -v /home/you/videos:/media:ro rtsp-over-websocket
```

- The PO Token provider is not in the image, so some YouTube videos fail with `403`.
- AV1 output does not work: it needs `ffmpeg` 9 (see below), and the image has the version of Debian.
- YouTube changes often. When videos stop working, build the image again with `--no-cache` to get the latest `yt-dlp`.
- For HTTPS, mount a certificate and set `RTSP_WS_PROTOCOL=https`, `RTSP_WS_TLS_KEY` and `RTSP_WS_TLS_CERT`, and publish port 4001.

### External tools required by src/server

The server process itself does not install ffmpeg/yt-dlp/MediaMTX. All three must be available for a session to make
it all the way to `live`. (The commands below are for Ubuntu/Debian and need sudo.)

**ffmpeg** — used for transcoding.

- Method A — apt (simple, may be an older distro-packaged version):
  ```
  sudo apt update
  sudo apt install -y ffmpeg
  ```
- Method B — PPA (newer version, e.g. ffmpeg 9):
  ```
  sudo add-apt-repository ppa:ubuntuhandbook1/ffmpeg9
  sudo apt update
  sudo apt install -y ffmpeg
  ```
  Confirm the installed version with `ffmpeg --version` — the first line should report `ffmpeg version 9...`.

**AV1 output requires ffmpeg 9+ — earlier versions cannot do it at all, no flag works around it.**
This has flipped twice as ffmpeg's own AV1 RTP support evolved; here's the full, verified history:

1. On the Ubuntu 22.04 apt package (ffmpeg 4.4.2, 2021), an `AV1` session fails with `Could not
   write header for output file #0 ... Server returned 400 Bad Request`; MediaMTX logs `invalid
   SDP: media 1 is invalid: clock rate not found`.
2. After installing `ppa:ubuntuhandbook1/ffmpeg7` (ffmpeg **7.1.1**, 2025) — the same failure,
   verbatim, with the same MediaMTX log line.
3. Root cause at the time, found by dumping the actual SDP ffmpeg sends (`-loglevel debug`) and by
   inspecting `libavformat.so`'s own compiled `a=rtpmap:%d <CODEC>/<rate>` format-string table
   directly (`strings libavformat.so.* | grep rtpmap`): ffmpeg's RTP/RTSP muxer had entries for
   `H264`, `H265`, `VP8`, `VP9`, `JPEG`, `opus`, and a dozen others — **but none for AV1, in either
   version**. For an AV1 stream it emitted a bare `m=video 0 RTP/AVP 96` with no `a=rtpmap` line at
   all, which is invalid SDP (RFC 4566 requires a dynamic payload type to have one) and MediaMTX
   correctly rejected it.
4. After installing `ppa:ubuntuhandbook1/ffmpeg9` (ffmpeg **9.0**, 2026) and re-running the same
   `strings ... | grep rtpmap` check — `a=rtpmap:%d AV1/90000` is now present. ffmpeg implemented
   the AV1 RTP payloader somewhere between 7.1.1 and 9.0 (exact version unconfirmed — not tested
   against ffmpeg 8). Re-running an `AV1` session against 9.0 still failed at first, but with a
   *different* error: `Packetizing AV1 is experimental ... Could not write header ... Experimental
   feature` — the same "muxer marks it experimental" behavior VP9 already had (see point 5). Adding
   `-strict experimental` to the AV1 branch of `services/transcodeSession.ts`'s `videoEncoderArgs`
   (previously only the VP9 branch had it) fixed it: confirmed live via the server's own REST API,
   session reached `status: "live"` and published real AV1 frames to MediaMTX.

The session correctly ends up `status: "failed"` with the underlying ffmpeg error attached when it
can't work (confirmed live on 4.4.2/7.1.1), not silently broken. **VP9 and AV1 output both work on
ffmpeg 9.0** — both need `-strict experimental` because ffmpeg's RTP muxer marks both payloaders
experimental (RFC-draft, never finalized as RFCs) but does have real rtpmap entries for them.

**yt-dlp** — used for probing/downloading the YouTube source.

- Method A — apt (simple): `sudo apt install -y yt-dlp`. Distro packages are often years out of date, and since
  YouTube changes its internal API frequently, an old build can break outright (`Precondition check failed`,
  `Unable to extract uploader id`, etc.). Check the version with `yt-dlp --version` after installing; if it's old,
  use Method B, or update via `sudo apt install -y yt-dlp` again / `pip install -U yt-dlp`.
- Method B — official standalone binary (always current, recommended):
  ```
  sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
  sudo chmod a+rx /usr/local/bin/yt-dlp
  ```
  `/usr/local/bin` takes PATH priority over `/usr/bin`, so this binary is picked up first even if an older apt
  version is also installed. Update later with `sudo yt-dlp -U`.

**Most modern YouTube videos need two more pieces beyond `yt-dlp` itself to actually download (not just probe)
without a `403` — a JS runtime, and a PO Token provider. Both are required; neither alone is enough.** `GET
/api/youtube/probe` (`yt-dlp -j`, metadata only) can succeed and list correct resolutions while the real download
still fails, so a successful probe does **not** mean a session will reach `live`. Symptom: session fails with
`ffmpeg exited with code 183: ... Invalid data found when processing input`, or (in the server's own log lines,
`[yt-dlp][<sessionId>] ...`) `ERROR: ffmpeg exited with code 8` wrapping a `Server returned 403 Forbidden` on a
`googlevideo.com` URL.

1. **A JS runtime (`deno`)** — solves YouTube's signature/"n" challenge. Install user-locally, no sudo needed:
   ```
   curl -fsSL https://deno.land/install.sh | sh   # installs to ~/.deno/bin
   ```
   `transcodeSession.ts` finds it at that exact path automatically (prepended to the `yt-dlp` child process's own
   `PATH`, independent of whatever shell started `src/server` — no need to add it to your own `~/.bashrc`).

2. **A PO Token provider** — [bgutil-ytdlp-pot-provider](https://github.com/Brainicism/bgutil-ytdlp-pot-provider)
   (see also yt-dlp's own [PO Token Guide](https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide)). Without one,
   YouTube 403s essentially every DASH format for a typical video regardless of JS runtime — confirmed live
   (2026-08-25): the identical `403` reproduced with `deno` present and actively solving the challenge
   (`[jsc:deno] Solving JS challenges using deno` in the log right before the `403`). Requires Node.js **>=22**
   (a separate requirement from this repo's own pinned Node 20 — install via `nvm install 22` if you don't
   already have one) and `git`:
   ```
   git clone --single-branch --branch 1.3.2 https://github.com/Brainicism/bgutil-ytdlp-pot-provider.git ~/bgutil-ytdlp-pot-provider
   cd ~/bgutil-ytdlp-pot-provider/server
   ~/.nvm/versions/node/v22.*/bin/npm ci    # or: npm ci, if node --version is already >=22
   ~/.nvm/versions/node/v22.*/bin/npx tsc
   ```
   Then install the yt-dlp plugin (the "Manual" method — this repo's `yt-dlp` is the standalone binary, not a
   `pip`/`pipx` install):
   ```
   mkdir -p ~/.config/yt-dlp/plugins
   curl -sL "https://github.com/Brainicism/bgutil-ytdlp-pot-provider/releases/download/1.3.2/bgutil-ytdlp-pot-provider.zip" \
     -o ~/.config/yt-dlp/plugins/bgutil-ytdlp-pot-provider.zip
   ```
   `scripts/ensure-bgutil-pot-provider.js` (wired into `npm run start:server*`) starts the built server
   automatically if nothing is already reachable on its port (default `127.0.0.1:4416`) — same
   leave-it-alone-if-already-running / pid-tracked-so-`stop:server`-can-clean-up-after-itself shape as
   `ensure-mediamtx.js`. It auto-detects a Node >=22 under `~/.nvm/versions/node/*` (or set
   `BGUTIL_POT_PROVIDER_NODE_BIN` explicitly) and the provider's build dir at `~/bgutil-ytdlp-pot-provider` (or
   set `BGUTIL_POT_PROVIDER_DIR`) — see `.env.example` for all the override vars, including
   `BGUTIL_POT_PROVIDER_CA_CERTS` for the next point.

   **Behind a TLS-intercepting proxy** (confirmed on this dev box — a corporate root CA in
   `/etc/ssl/certs/ca-certificates.crt`), the provider's own outbound HTTPS (BotGuard challenge fetch from
   `google.com`) fails with `self-signed certificate in certificate chain` unless it's told to trust that CA —
   `ensure-bgutil-pot-provider.js` auto-detects `/etc/ssl/certs/ca-certificates.crt` and sets
   `NODE_EXTRA_CA_CERTS` for it if present; override via `BGUTIL_POT_PROVIDER_CA_CERTS` if your CA bundle lives
   elsewhere. `npm ci`'s own `canvas` native build (a real dependency, not optional) hits the identical error for
   the same reason during setup — export `NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt` before running
   `npm ci` above if you hit `SELF_SIGNED_CERT_IN_CHAIN` there too.

**With both set up**, `transcodeSession.ts` forces `--extractor-args youtube:player_client=mweb` (confirmed live
to reliably expose the full DASH resolution ladder and actually download, unlike `yt-dlp`'s own default client
mix, which can end up serving an `android_vr`-origin URL that `403`s regardless of PO Token/JS runtime) — **but
only when both a JS runtime and a reachable PO Token provider are detected at session-start time**; forcing
`mweb` without both is confirmed *worse* than not forcing anything (see `CLAUDE.md`'s "Environment gotchas" and
`MEMORY.md` for the full investigation, including two earlier explanations — no JS runtime, then no PO Token —
that were each necessary but not sufficient alone). Missing either piece just means sessions fall back to
`yt-dlp`'s unforced default, exactly the pre-existing behavior — nothing breaks, some videos just won't reach
`live`. This is an active YouTube-vs-`yt-dlp` arms race; treat any specific client/format name here as a
point-in-time snapshot, not a permanent fact — re-verify with `yt-dlp -v -F <url>` if sessions start failing
again.

**MediaMTX** — the RTSP server `src/server` publishes transcoded video to. No apt package exists, so fetch a GitHub
release binary directly (swap in the latest version from the [releases page](https://github.com/bluenviron/mediamtx/releases)):

```
sudo curl -L -o /tmp/mediamtx.tar.gz https://github.com/bluenviron/mediamtx/releases/download/v1.19.3/mediamtx_v1.19.3_linux_amd64.tar.gz
sudo mkdir -p /opt/mediamtx
sudo tar -xzf /tmp/mediamtx.tar.gz -C /opt/mediamtx
sudo ln -sf /opt/mediamtx/mediamtx /usr/local/bin/mediamtx
```

Run it manually if you want (default RTSP port 8554 / API port 9997 — the bundled `mediamtx.yml`'s `paths:
all_others:` catch-all already satisfies the "allow publishing to any path" condition `src/server` needs):

```
mediamtx /opt/mediamtx/mediamtx.yml
```

(Installing needs sudo; running it doesn't — 8554/9997 are both unprivileged ports.) In practice you don't normally
need to run this yourself — `npm run start:server` (see above) starts one automatically via
`scripts/ensure-mediamtx.js` if nothing is already listening on 8554. `src/server` itself only *checks*
`127.0.0.1:8554` at its own startup (separately from `ensure-mediamtx.js`, which runs earlier as part of the npm
script) to log whether MediaMTX is reachable; it never spawns MediaMTX itself. If it's still not reachable at that
point — `mediamtx` missing from PATH and `/opt/mediamtx`, or it failed to start — sessions can still be created but
will fail at the final publish step (`ffmpeg` → MediaMTX) with `Connection refused`.

## Testing

```
npm run test:player         # vitest run (src/player)
npm run test:player:watch   # vitest watch mode
npm run test:server         # vitest run (src/server)
npm run test:e2e:playback   # several channels together, from a stand-in recorder, in Chrome
node scripts/soak.mjs 60       # plays for 60 minutes from a running demo server: does memory or delay grow?
node scripts/bench.mjs         # processor, memory, pictures with 1 to 16 channels, and the time until the first picture
npm run test:scripts        # the start scripts (node --test)
npm run test:e2e            # real server + built player in Chrome; needs ffmpeg, MediaMTX, Chrome, and both builds
```

GitHub runs all of them for every pull request and before anything is published (`.github/workflows/test.yml`).
`test:e2e` needs no YouTube: its source is a generated test pattern. For pull requests GitHub also starts the server on Windows and
in the Docker image and receives video from it (`scripts/smoke.mjs`).

One file of the player's suite is skipped: the live-device test described below. Part of the server is still checked by hand;
[docs/test-script.md](docs/test-script.md) has the steps. The demo page's **Test** tab runs 37 more checks in the browser.

Older documents mention "parity tests" against a `legacy-player` submodule. Neither the submodule nor those tests are
part of this repository today.

### Live-device smoke test (manual/local only)

`src/player/network/http/SunapiManager.live.test.ts` exercises `SunapiManager.init()` +
`getAttributes()` against a **real** camera/NVR on your LAN — skipped by default (not part of the
regular `npm run test:player` run) since it needs network access to a specific device and would
just fail everywhere else (CI, other machines). Opt in by copying [.env.example](.env.example) to
`.env` and filling in the `RTSP_LIVE_TEST_*` keys (`HOSTNAME`/`USERNAME`/`PASSWORD` required,
`PORT`/`PROTOCOL` optional — default `443`/`https`), or pass them as real env vars instead:

```
RUN_LIVE_DEVICE_TEST=1 RTSP_LIVE_TEST_HOSTNAME=192.168.x.x RTSP_LIVE_TEST_USERNAME=admin \
RTSP_LIVE_TEST_PASSWORD=... npx vitest run SunapiManager.live.test.ts   # from src/player
```

Never hardcode real device credentials directly in that test file — it's committed to source
control; `.env` itself is gitignored.

## Milestones

See [docs/ROADMAP.md](docs/ROADMAP.md) for the full, currently-tracked milestone list.

![license-image](https://img.shields.io/badge/license-HanwhaVision%201.0-blue.svg?style=flat) [license-url](LICENSE.txt)
