# Architecture

*Repository structure of `src/`, how the pieces fit together, and the two main runtime data flows: playing an
existing RTSP-over-WebSocket source, and the demo server's YouTube → RTSP → WebSocket pipeline.*

**Version:** 1.1.27 · **Author:** Youngho Kim · **Milestone:** —

**History**

| Date | Change |
| --- | --- |
| 2026-07-31 | Initial commit |
| 2026-08-03 | Rename legacy AngularJS glue layer off old branding |
| 2026-08-26 | Added Title/Abstract/Version/Author/History metadata header |
| 2026-08-26 | Note `deno`/`bgutil-ytdlp-pot-provider` as external dependencies (`e9a7e70`) |
| 2026-09-01 | Add "Player build & browser debugging" section (sourcemaps + `build:player:dev`) |
| 2027-01-01 | Checked against the code and rewritten in plain language. Corrected: folder list (`custom/` is `elements/`; added `react/`, `components/`, `types/`; no `test-support/`), sourcemaps are development-only, the first request is `OPTIONS`, VP8/VP9/AV1/OPUS sessions, `RtpClient` in the layer diagram, the test count. Added overview, class and call-stack diagrams, each with an explanation. |
| 2027-01-01 | Testing strategy: end-to-end test and server tests |
| 2027-01-02 | Server: sources, API key, slow viewers, start scripts on Windows, Docker |

---

This document explains the whole system: what the parts are, how they work together, and which code runs when. It
starts simple and gets more detailed. If a word is new to you, see
[Words used in this document](../README.md#words-used-in-this-document) in the README. Every diagram is followed by
a "How to read it" part.

## The system in one minute

A camera speaks RTSP. A browser does not. A **bridge** puts the RTSP messages inside a WebSocket, which browsers do
support, and the **player** in the web page takes them out again and shows the video. A real camera or recorder has
its own bridge. For trying things out without a camera, this repository also has a **demo server** that turns a
YouTube video into a stream and contains a bridge of its own.

```mermaid
flowchart LR
    subgraph demo["Demo path (src/server)"]
        YT["YouTube"] --> YD["yt-dlp"] --> FF["ffmpeg"] --> MTX["MediaMTX"] --> BR["bridge<br/>server.ts"]
    end
    subgraph real["Real path"]
        CAM["Camera or recorder<br/>with built-in bridge"]
    end
    subgraph page["Web page (src/player)"]
        NET["network<br/>RTSP in, RTP out"] --> MED["mediaSession<br/>packets to frames"] --> OUT["video / listen<br/>picture and sound"]
    end
    BR ==>|"ws:// or wss://<br/>/StreamingServer"| NET
    CAM ==>|"ws:// or wss://<br/>/StreamingServer"| NET
```

**How to read it.** Video moves from left to right. There are two ways to reach the web page, and both end at the
same door: a WebSocket with the path `/StreamingServer`. Because the messages are the same, the player has no special
code for the demo server. Inside the page the work is split into three steps: talk to the source, put packets back
together into frames, and show them.

## Repository structure

```
src/
├── player/                  Player library (TypeScript, Vite build) — dist/player/rtsp-over-websocket.{esm,global}.js
│   ├── elements/            <rtsp-over-websocket> custom element (RTSPOverWebSocket.ts) — the public API surface
│   ├── react/               React wrapper around the element (Player.tsx)
│   ├── interface/           StreamPlayer — per-channel orchestration; StreamManager — registry for the legacy host app
│   ├── network/             Talking to the device
│   │   ├── rtspOverWebsocket/   RtspClient: RTSP requests and answers, digest authentication
│   │   ├── transport/           Transport: the WebSocket, splitting RTSP text from RTP packets
│   │   └── http/                SUNAPI (device REST API) client, independent of the video stream
│   ├── mediaSession/        Packets to frames, one class per codec: video H264/H265/VP8/VP9/AV1/MJPEG,
│   │                        audio AAC/G711/G726/OPUS/talk, RTCP, metadata; MediaRouter sends frames onwards
│   ├── video/               Drawing the picture: <video> element (Media Source) or canvas/WebGL
│   ├── listen/              Audio decode + playback (used in canvas mode)
│   ├── worker/              Decoders and encoders, backup, MJPEG and SUNAPI workers
│   ├── components/ui/       Parts of the on-screen UI: ONVIF overlay, toggle switch
│   ├── backup/              Local recording (AVI/ZIP)
│   ├── talk/                Two-way audio (microphone to camera)
│   ├── exceptions/          RTSPOverWebSocketBaseError and its subclasses (Auth/RTCP/RTSP/Sunapi errors)
│   ├── util/                Shared helpers (header parsers, digest, fisheye dewarp, debug log, ...)
│   ├── legacyHostInterface/ Optional glue for one specific legacy host app (not part of the neutral ESM API)
│   ├── vendor/              Third-party code: MP4 writer, zip, ffmpeg-derived decoders
│   └── types/               Extra TypeScript type declarations
│
├── server/                  Demo server (TypeScript, tsc build) — dist/server/index.js
│   ├── index.ts             Entry point: express app, HTTP/HTTPS listeners, MediaMTX reachability check
│   ├── config.ts            Ports, timeouts, and other tunables (env-var overridable)
│   ├── api/                 REST routes: /api/youtube, /api/sessions, /api/capabilities
│   ├── services/            YouTube probing (yt-dlp), transcode sessions, codec detection, in-memory session store
│   └── rtspOverWebSocket/   The bridge itself (digest auth, RTSP framing, keyframe gating)
│
└── index.html               Demo page (Player / Server / Test / React / RTSP URL tabs) — copied to dist/index.html
```

## Player build & browser debugging

`src/player`'s three Vite lib configs (`vite.config.ts`, `vite.react.config.ts`, `vite.react-lib.config.ts`) all
look at the build mode:

| Command | Minified | `.js.map` sourcemaps | Use it for |
| --- | --- | --- | --- |
| `npm run build:player` | yes | no | Normal builds, including what other projects install |
| `npm run build:player:dev` | no | yes | Debugging: the browser shows the original `.ts` files |

## The player: layers

```mermaid
graph TD
    CE["elements/RTSPOverWebSocket.ts<br/>&lt;rtsp-over-websocket&gt; custom element"]
    SP["interface/StreamPlayer.ts<br/>per-channel orchestration"]
    RC["network/rtspOverWebsocket/RtspClient.ts<br/>RTSP requests and answers"]
    TR["network/transport/Transport.ts<br/>WebSocket, splits RTSP text and RTP packets"]
    RTP["mediaSession/RtpClient.ts<br/>finds the session for each packet"]
    VS["mediaSession/videoSession/*<br/>H264 / H265 / VP8 / VP9 / AV1 / MJPEG"]
    AS["mediaSession/audioSession/*<br/>AAC / G711 / G726 / OPUS"]
    TS["mediaSession/textSession/*<br/>metadata"]
    MR["mediaSession/MediaRouter.ts<br/>chooses the output"]
    VT["video/player/video/VideoTagPlayer.ts<br/>&lt;video&gt; element, picture + sound"]
    CT["video/player/canvas/CanvasTagPlayer.ts<br/>canvas, picture only"]
    AP["listen/renderer/AudioPlayerGxx.ts<br/>sound for canvas mode"]

    CE -->|commands| SP -->|commands| RC -->|requests| TR
    TR -->|answers| RC
    TR -->|RTP packets| RC
    RC -->|RTP packets| RTP
    RTP --> VS --> MR
    RTP --> AS --> MR
    RTP --> TS --> MR
    MR --> VT
    MR --> CT
    MR --> AP
```

**How to read it.** Commands such as "play" go down from the HTML tag to the WebSocket. Video comes
back up through the same two network classes and then goes down again, from packets to frames to the screen.

- The custom element is the only public entry point. Everything below it is internal and not meant to be imported by
  your page.
- `RtpClient` sorts the packets; `MediaRouter` receives **finished frames** and decides what to do with them.
- `MediaRouter` chooses the output when the first keyframe arrives (`selectVideoPlayer()`). For H.264/H.265 in a
  browser that can play them natively: a `type` set by the page wins; otherwise an `nvr` device always uses
  `<video>`, and a `camera` uses canvas for small pictures and `<video>` for larger ones. VP8, VP9, AV1 and MJPEG use
  `<video>` when the browser has the needed features and canvas otherwise.
- `network/http` (SUNAPI) is a separate path for asking a device about its settings. It is not needed for video and
  is not drawn.

## The player: classes

```mermaid
classDiagram
    class RTSPOverWebSocket {
        +play()
        +pause()
        +stop()
        +retryAuthentication(user, password)
        -onRTSPOverWebSocketError(error)
    }
    class StreamPlayer {
        +control(info)
        +controlWorker(data)
        -open(info)
        -startStreaming()
    }
    class RtspClient {
        -currentState
        +Connect()
        +Disconnect()
        +ControlStream(info)
        +RtspResponseHandler(text)
        +RtpDataHandler(interleave, header, payload)
    }
    class Transport {
        -websock
        +Connect()
        +SendRtspCommand(text)
        +OnReceive(event)
    }
    class RtpClient {
        -sessionArray
        +sendSdpInfo(tracks)
        +sendRtpData(interleave, header, payload)
    }
    class Session
    class RtpSession {
        +depacketize(interleave, header, payload)
    }
    class MediaRouter {
        +onVideoData
        +onAudioData
        +selectVideoPlayer()
    }
    class VideoPlayer {
        <<abstract>>
        +onVideoData()
    }

    RTSPOverWebSocket "1" --> "1" StreamPlayer : player
    StreamPlayer --> RtspClient
    StreamPlayer --> MediaRouter
    StreamPlayer --> RtpClient : new one per connection
    RtspClient --> Transport
    RtspClient --> RtpClient
    RtpClient "1" --> "*" RtpSession : one per track
    Session <|-- RtpSession
    Session <|-- RTCPSession
    RtpSession <|-- H264Session
    RtpSession <|-- AACSession
    RtpSession ..> MediaRouter : calls back with frames
    MediaRouter --> VideoPlayer
    VideoPlayer <|-- VideoTagPlayer
    VideoPlayer <|-- CanvasTagPlayer
```

**How to read it.** Each box is a class with its most important functions. `+` marks functions other classes may
call and `-` marks internal ones. `"1" --> "*"` means "one of these has many of those". The hollow triangle means "is
a kind of". The dotted arrow means the two classes do not know each other directly: the session only calls a function
it was given.

- One `StreamPlayer` belongs to one tag and stays for the life of the tag. The `RtpClient` and its sessions are made
  again for every new connection, because each connection may offer different tracks.
- `RtspClient.currentState` remembers how far the RTSP conversation is: `Options`, `Describe`, `Setup`, `Play`,
  `Playing`, `Pause` or `Teardown`.
- `StreamManager` is not in the picture on purpose. The tag creates `StreamPlayer` itself; `StreamManager` is only
  used by `legacyHostInterface`.

All classes are listed in [src/player/README.md](../src/player/README.md) and described one by one in
[docs/player/](player/README.md).

## Playing a stream: sequence

```mermaid
sequenceDiagram
    participant El as rtsp-over-websocket tag
    participant Bridge as Bridge<br/>(src/server or camera)
    participant Backend as RTSP source<br/>(MediaMTX / camera)

    El->>Bridge: WebSocket connect ws(s)://host:port/StreamingServer
    El->>Bridge: OPTIONS
    Bridge-->>El: 401 Unauthorized (WWW-Authenticate: Digest, nonce)
    El->>Bridge: OPTIONS + Authorization
    Bridge->>Backend: TCP connect, relay OPTIONS
    Backend-->>El: 200 OK
    El->>Bridge: DESCRIBE
    Bridge->>Backend: relay
    Backend-->>El: 200 OK + SDP (list of tracks)
    loop each track
        El->>Bridge: SETUP (interleaved=n-m)
        Bridge->>Backend: relay
        Backend-->>El: 200 OK
    end
    El->>El: RtpClient.sendSdpInfo(): one session per track
    El->>Bridge: PLAY
    Bridge->>Backend: relay
    Backend-->>El: 200 OK
    loop while playing
        Backend-->>El: RTP/RTCP packets (video held until a keyframe)
    end
    El->>Bridge: TEARDOWN (stop)
```

**How to read it.** Time runs downwards. The player always asks and waits for the answer before it asks the next
question. Answers from the RTSP source pass through the bridge; the picture shows them as one arrow.

- The first `401` is part of the normal conversation. The player answers it once by itself. If a second `401` comes,
  the password is wrong: the tag reports an `error` event (`0x0206`) and keeps the connection open, so that the page
  can ask for a new password and call `retryAuthentication()`.
- **SDP** is a short text that lists the tracks, for example "one H.264 video and one AAC sound".
- **interleaved=n-m** gives each track its own pair of numbers. Later, each packet starts with such a number, so the
  player knows which track it belongs to even though everything arrives through one connection.
- This is the same whether the bridge is a camera or `src/server/rtspOverWebSocket/server.ts`.

## Playing a stream: call stacks

A call stack shows which function calls which. There are two: one runs once when you press Play, the other runs for
every packet.

**Starting.** From `play()` to the first message on the wire:

```mermaid
flowchart TD
    A["RTSPOverWebSocket.play()"] --> B["StreamPlayer.control(info)<br/>created here on the first play()"]
    B --> C["StreamPlayer.open(info)"]
    C --> D["StreamPlayer.close()<br/>ends an earlier connection, if any"]
    D --> E["StreamPlayer.startStreaming()<br/>builds the address, creates RtpClient"]
    E --> F["RtspClient.Connect()"]
    F --> G["Transport.Connect()<br/>new WebSocket(...)"]
    G -. "later: the connection is open" .-> H["Transport.OnOpen()"]
    H --> I["RtspClient.connectionCbFunc('open')"]
    I --> J["RtspClient._request('OPTIONS') → _send()"]
    J --> K["Transport.SendRtspCommand()"]
```

**How to read it.** Solid arrows are direct calls. The dotted arrow is a pause: the browser opens the connection in
the background and calls `OnOpen()` when it is ready. After that, every answer arrives at
`RtspClient.RtspResponseHandler()`, which sends the next request (`DESCRIBE`, `SETUP`, `PLAY`). Note that `open()`
always closes first, so pressing Play twice cannot leave two connections open.

**Receiving.** What happens to each packet, including both ways to draw:

```mermaid
flowchart TD
    A["Transport.OnReceive()"] --> B["RtspClient.RtpDataHandler()"]
    B --> C["RtpClient.sendRtpData()"]
    C --> D["H264Session.depacketize()<br/>(or the session for another codec)"]
    D -->|"frame complete"| E["MediaRouter.onVideoData()<br/>→ handleVideoData()"]
    E -->|"first keyframe or new size"| F["MediaRouter.selectVideoPlayer()"]
    E -->|"video element"| G["VideoTagPlayer.onVideoData()"]
    G --> H["ingestVideoSample() → createVideoSample()"]
    H -->|"enough frames collected"| I["createVideoSegment()<br/>makes a small MP4 piece"]
    I --> J["appendSegmentToSourceBuffer()<br/>→ SourceBuffer.appendBuffer()"]
    E -->|"canvas"| K["CanvasTagPlayer.onVideoData()"]
    K -. "message to a Web Worker" .-> L["decoderWorker<br/>decodes the frame"]
    L -. "message back" .-> M["CanvasTagPlayer.decoderWorkerMessage()"]
    M --> N["CanvasRenderer.draw()<br/>→ YUVWebGLCanvas"]
```

**How to read it.** The path is the same until `MediaRouter`, then it splits. In the `<video>` branch, frames are packed
as MP4 and the browser does the decoding. In the canvas branch, a **Web Worker** (a helper that runs beside the page so that the
page does not freeze) decodes the frame and sends the picture back. Dotted arrows are messages to and from that
helper. MJPEG on canvas skips the worker, because each MJPEG frame is an ordinary JPEG image. VP8/VP9/AV1 and MJPEG
in the `<video>` element have their own variants, described in
[05-video-tag-player.md](player/05-video-tag-player.md).

## The demo server: from YouTube to the bridge

```mermaid
sequenceDiagram
    participant UI as Demo page (Server tab)
    participant API as src/server REST API
    participant YtDlp as yt-dlp
    participant Ffmpeg as ffmpeg
    participant MediaMTX as MediaMTX (RTSP :8554)
    participant Player as rtsp-over-websocket tag

    UI->>API: GET /api/youtube/probe?url=...
    API->>YtDlp: read the video information
    YtDlp-->>API: title, duration, available formats
    API-->>UI: probe result

    UI->>API: POST /api/sessions
    API->>API: check input, channel and codecs
    API->>YtDlp: probe once more
    API-->>UI: 201, status: starting
    API->>YtDlp: download (stdout pipe)
    YtDlp->>Ffmpeg: video + audio through the pipe
    Ffmpeg->>MediaMTX: publish rtsp://127.0.0.1:8554/(session id)
    Ffmpeg-->>API: first "frame=" line, status: live
    UI->>API: GET /api/sessions/:id (repeated)
    API-->>UI: status: live

    Player->>API: WebSocket /StreamingServer
    API->>API: channel to session, check password
    API->>MediaMTX: relay RTSP
    MediaMTX-->>Player: video and audio via the bridge
```

**How to read it.** The top block is the Probe button, the middle block the Start button and the bottom block the
player. The server answers `201` **before** any video has been converted, so the page has to ask again and again until
the status is `live`. A **pipe** passes the output of one program straight into the next, so no video file is saved.

Key points:

- **Sessions are found by channel.** Each session gets a channel number (automatic or chosen). The bridge
  (`server.ts`) reads the number from the address in the first RTSP request and looks up the session
  (`services/sessionStore.ts`).
- **Finished sessions stay in the list.** A `stopped` or `failed` session is kept so that you can see what happened,
  but its channel can be used again. After 60 minutes it is removed. A `starting` or `live` session blocks its channel (`409`).
- **Other sources.** Besides YouTube: a test pattern, and the files and cameras the owner has listed (`services/sources.ts`).
  `ffmpeg` reads those itself; `yt-dlp` is not used.
- **A key for the REST API** is optional (`api/auth.ts`). Files and cameras need it.
- **Slow viewers** do not fill the memory: `rtspOverWebSocket/slowViewer.ts` leaves out data while too much waits.
- **No password is possible.** If the user name and password are both empty, the bridge skips the `401` step. One
  empty and one filled is refused.
- **One port for both.** `http` and `ws` share `HTTP_PORT` (4000); `https` and `wss` share `HTTPS_PORT` (4001). Choose
  with `--http`/`--https`/`--both`, `RTSP_WS_PROTOCOL`, or the question at start-up.
- **MediaMTX is external.** `src/server` only connects to it. `scripts/ensure-mediamtx.js`, run by
  `npm run start:server*`, starts an installed copy if none is running. Without MediaMTX the server still runs, but
  every session fails when `ffmpeg` tries to publish.
- **`yt-dlp` needs help with many videos**: a JS runtime (`deno`) and a PO Token provider
  (`bgutil-ytdlp-pot-provider`), otherwise YouTube may answer `403`. See "External tools" in the
  [README](../README.md#external-tools-required-by-srcserver).

[DESIGN.md](DESIGN.md) describes the server in more detail: status changes, call stacks, the keyframe gate and the
password check.

## Testing strategy

- **Player, automated:** test files that run with `npm run test:player` (vitest). They cover the header parsers, digest
  authentication, debug log, ONVIF parsing and overlay, fisheye dewarping, the MP4 writer, parts of `VideoTagPlayer`
  and some behavior of the element under `jsdom`. One of them (`SunapiManager.live.test.ts`) needs a real camera and
  is skipped by default.
- **Player, in the browser:** the demo page's Test tab (`src/index.html`) runs 37 contract checks against the built
  file.
- **Player and server together:** `npm run test:e2e` plays a generated test pattern in Chrome and takes the server away and
  back. GitHub runs it, with the other suites, for every pull request and before anything is published.
- **Server:** `npm run test:server` covers the test pattern source only. [test-script.md](test-script.md) has manual steps.

The player was ported from an older code base, and its comments often mention "parity" with that legacy source. The
parity tests and the `legacy-player` submodule they need are not part of this repository today.
