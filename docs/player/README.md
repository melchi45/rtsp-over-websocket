# `src/player` — Per-Class Reference Documentation

*Index and reading guide for the 12-file, per-class reference doc set covering every subsystem under `src/player`
— structure, method analysis, call stacks, RFC/standard references, and relations/data flow, one file per
subsystem (plus one cross-cutting flow file, 12).*

**Version:** 1.1.4 · **Author:** Youngho Kim

**History**

| Date | Change |
| --- | --- |
| 2026-08-06 | Add per-class reference docs for `src/player` and link them from `src/player/README.md` (initial version) |
| 2026-08-11 | Add AV1/VP8/VP9 + WebCodecs decode support, per-class player docs, server lifecycle/config improvements, and fix SUNAPI protocol clobbering on non-http(s) hosts |
| 2026-08-26 | Added Title/Abstract/Version/Author/History metadata header |
| 2026-08-26 | Add file 09 (MP4 container generation) to the index, RFC map, and discrepancies list |
| 2026-09-04 | Add file 10 (ONVIF metadata overlay) to the index; correct the abstract's stale file count (8 -> 10) |
| 2026-09-04 | Remove the W3C SVG standards-map row — `OnvifOverlay` was switched from SVG to plain `<div>`s, so it no longer uses a standards-defined graphics API |
| 2026-09-08 | Split the former file 05 (`05-video-player-rendering.md`, `VideoPlayer`+`CanvasTagPlayer`+`VideoTagPlayer` combined) into `05-video-tag-player.md` (`VideoPlayer`/`VideoTagPlayer` only, now with five new MSE/`SourceBuffer`/audio-transcode/seeking/timestamp deep-dive sections) and new file 11, `11-canvas-tag-player.md` (`CanvasTagPlayer`/`CanvasRenderer`/`StepBufferList`/`webgl/`), requested directly by the user. File count 10 -> 11; file 05 keeps its number (still the primary `<video>`-tag/MSE reference) rather than a full renumber, to avoid churning every other file's existing "file 05"/"file 06" cross-references for files 06-10, which are otherwise unaffected. See both files' own History and this repo's root `MEMORY.md`. |
| 2026-09-08 | Standards map: added an ISO/IEC 14496-3 row for the two AAC decode tiers and noted the ADTS-generation half of the RFC 3640 row (both for the new `AACWebCodecsAudioDecoder` — file 06 v1.2.0); updated the `AudioPlayerAAC` discrepancy note accordingly. |
| 2026-09-10 | Added file 12, `12-audio-control-flows.md` — a cross-cutting flow file (not a per-class one, first of its kind in this set), requested directly by the user right after a real Mute/Unmute-vs-Talk reconnect bug was root-caused and fixed (see file 05's and this repo's `MEMORY.md`'s matching entries). Three sequence diagrams (Mute/Unmute, Talk, and the incident's own dummy-audio race) trace each flow end to end across files 01/03/05/06. File count 11 -> 12; the "Two flows run in parallel" section below now points to it for Talk's full detail instead of just a prose bullet. |
| 2026-12-31 | Removed `Fisheye3D`/`Fisheye3DMulti` and the `three` dependency (GHSA-fq6p-x6j3-cmmq): nothing in `src/player` used them |
| 2027-01-01 | Checked against the code. Added a beginner section with class and call-stack diagrams; corrected the end-to-end sequence (first request is `OPTIONS`, packets pass through `RtspClient`, the players call the decoders); removed resolved discrepancy notes and updated the MJPEG one. |

---

This directory is a deep, per-class reference for every subsystem under `src/player`: for each
class it records **Structure**, **Method Analysis**, **Call Stack** (real invocation chains traced
from the code), **RFC / Standard References**, and **Relations & Data Flow** to other classes.

It complements two existing documents rather than replacing them:

- [`src/player/README.md`](../../src/player/README.md) — the static class-relationship map
  (inheritance/composition diagrams, grouped by directory). Read that first for the shape of the
  codebase; come here for what each class actually *does*, method by method.
- [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) — repository-wide structure and the two top-level
  runtime flows (playing a stream, the demo server's YouTube→RTSP pipeline).

## Start here if the code is new to you

The player does four jobs, one after the other. Each job has its own folder and its own documents:

| Job | In plain words | Folder | Documents |
|---|---|---|---|
| 1. Talk | Ask the camera for its video and get the packets | `network/` | 02 |
| 2. Rebuild | Put the packets back together into pictures and sound | `mediaSession/` | 03, 04 |
| 3. Show | Draw the pictures and play the sound | `video/`, `listen/`, `worker/` | 05, 06, 07, 09, 11 |
| 4. Control | The HTML tag and the "manager" that connect it all | `elements/`, `interface/` | 01 |

The words used here (RTSP, RTP, codec, keyframe, ...) are explained in the
[README](../../README.md#words-used-in-this-document).

```mermaid
classDiagram
    class RTSPOverWebSocket
    class StreamPlayer
    class RtspClient
    class Transport
    class RtpClient
    class RtpSession
    class MediaRouter
    class VideoPlayer
    class AudioPlayer
    class Talk
    class BackupProvider
    class MetaDataParser

    RTSPOverWebSocket --> StreamPlayer : 4 control
    StreamPlayer --> RtspClient : 1 talk
    RtspClient --> Transport
    StreamPlayer --> RtpClient : 2 rebuild
    RtpClient --> RtpSession : one per track
    RtpSession ..> MediaRouter : finished frames
    StreamPlayer --> MediaRouter
    MediaRouter --> VideoPlayer : 3 show
    MediaRouter --> AudioPlayer
    MediaRouter --> MetaDataParser
    MediaRouter --> Talk
    MediaRouter --> BackupProvider
    VideoPlayer <|-- VideoTagPlayer
    VideoPlayer <|-- CanvasTagPlayer
    AudioPlayer <|-- AudioPlayerGxx
```

**How to read it.** The numbers are the jobs from the table. An arrow means "creates or uses", the dotted arrow means
"calls back", and the hollow triangle means "is a kind of". Follow 4, 1, 2, 3 and you have followed the video from the
camera to the screen. `Talk` (microphone), `BackupProvider` (recording) and `MetaDataParser` (camera events) are extras
that only run when they are needed.

**What runs for one packet.** The same path as a call stack:

```mermaid
flowchart TD
    A["Transport.OnReceive() · 02"] --> B["RtspClient.RtpDataHandler() · 02"]
    B --> C["RtpClient.sendRtpData() · 03"]
    C --> D["H264Session / AACSession / ... depacketize() · 03, 04"]
    D --> E["MediaRouter.onVideoData() or onAudioData() · 03"]
    E --> F["VideoTagPlayer · 05"]
    E --> G["CanvasTagPlayer · 11"]
    E --> H["AudioPlayerGxx · 06"]
```

**How to read it.** Each box calls the one below it. The number after the dot is the document that describes it. The
last row is a choice: in `<video>` mode `VideoTagPlayer` gets picture **and** sound; in canvas mode `CanvasTagPlayer`
gets the picture and `AudioPlayerGxx` the sound.

## How the set is organized

The library is documented in 12 files, split by subsystem so each stays a manageable read (files
01-11; file 12 is the one exception, a cross-cutting flow file rather than a per-class one — see its
own row below). Files cross-reference each other by class name only — a class documented in file *N*
that collaborates with a class in file *M* is named, not re-explained.

| File | Subsystem | Key classes |
|---|---|---|
| [01-elements-interface-exceptions.md](01-elements-interface-exceptions.md) | Public API surface, orchestration, errors | `RTSPOverWebSocket`, `StreamManager`, `StreamPlayer`, React wrapper, `RTSPOverWebSocketBaseError` hierarchy |
| [02-network.md](02-network.md) | RTSP-over-WebSocket signaling + SUNAPI HTTP | `RtspClient`, `RtspClientManager`, `Transport`, `DigestGenerator`, `SunapiClient`, `SunapiManager`, `SunapiRestClient` |
| [03-mediaSession-core-video.md](03-mediaSession-core-video.md) | RTP/RTCP session base classes, routing, video depacketization | `Session`, `RtpSession`, `RTCPSession`, `RtpClient`, `MediaRouter`, `MetaDataParser`, `H264Session`, `H265Session`, `VP8Session`, `VP9Session`, `AV1Session`, `MjpegSession`, `VideoRtcpSession`, `PlaybackBufferManager` |
| [04-mediaSession-audio-text.md](04-mediaSession-audio-text.md) | Audio/text codec sessions | `AACSession`, `AudioTalkSession`, `G711Session`, `G726Session`, `OPUSSession`, `MetaSession` |
| [05-video-tag-player.md](05-video-tag-player.md) | `<video>`-tag / MSE rendering: `SourceBuffer` fMP4 pipeline, WASM-vs-WebCodecs audio transcoding, seeking, timestamp-cue flow | `VideoPlayer` (shared abstract base), `VideoTagPlayer` |
| [06-listen-audio.md](06-listen-audio.md) | Audio decode + playback | `AudioDecoder` hierarchy (AAC/G711/G726x/OPUS), `AudioPlayer`, `AudioPlayerAAC`, `AudioPlayerGxx` |
| [07-talk-backup-worker.md](07-talk-backup-worker.md) | Two-way audio, client-side backup, Web Workers | `Talk`, `G711AudioEncoder`, `BackupProvider`, `FileMaker`, `AssemblyDecoder`, `AssemblyTranscoder`, `MjpegDepacketizer`, `SunapiRequestTask`, `AviFormatWriter`/`AviFileWriter`, `BackupSession` |
| [08-util.md](08-util.md) | Stand-alone utilities | `BufferList`, `CircularTypedArrayQueue`, `Mean`/`Median`, `IntervalTimer`, `fishEyeMesh.ts`/`FisheyeDewarpView`, misc. helpers |
| [09-mp4-container-generation.md](09-mp4-container-generation.md) | Box-level fMP4/ISOBMFF generation (vendored, not a class) | `vendor/mp4Generator.js` — `ftyp`/`moov`/`moof`/`mdat` box tree, per-codec `stsd` entries |
| [10-onvif-metadata-overlay.md](10-onvif-metadata-overlay.md) | ONVIF `VideoAnalytics` bounding-box overlay + reusable toggle | `parseOnvifVideoAnalyticsFrame` (`util/onvifMetadata.ts`), `OnvifOverlay`, `onvifEventColors`, `createSwitch` (`components/ui/`) |
| [11-canvas-tag-player.md](11-canvas-tag-player.md) | Canvas/WebGL rendering: decoder-worker pipeline, step-play buffering, no `SourceBuffer`/no audio | `CanvasTagPlayer`, `CanvasRenderer`, `StepBufferList`, `WebGLCanvas`, `YUVWebGLCanvas` |
| [12-audio-control-flows.md](12-audio-control-flows.md) | *Cross-cutting, not per-class*: Mute/Unmute/Talk traced end to end, side by side, with sequence diagrams | Spans `RTSPOverWebSocket`/`StreamPlayer` (01), `MediaRouter` (03), `VideoTagPlayer` (05), `AudioPlayerGxx` (06) |

## End-to-end flow across the documents

A single "play a stream" session touches almost every file in the set, in this order:

```mermaid
sequenceDiagram
    participant El as RTSPOverWebSocket (01)
    participant SP as StreamPlayer (01)
    participant RC as RtspClient (02)
    participant TR as Transport (02)
    participant RtC as RtpClient (03)
    participant Sess as *Session (03/04)
    participant MR as MediaRouter (03)
    participant Dec as *Decoder / worker (06/07)
    participant Rend as CanvasTagPlayer(11) / VideoTagPlayer(05) / AudioPlayerGxx(06) / Talk(07)

    El->>SP: play() - new StreamPlayer(), control()
    SP->>RC: Connect()
    SP->>RtC: new RtpClient(mediaRouter)
    RC->>TR: OPTIONS
    TR-->>RC: 401 + digest challenge, then 200 OK
    RC->>TR: DESCRIBE
    TR-->>RC: 200 OK + SDP
    Note over RC,SP: retryAuthentication() path on repeated 401,<br/>no reconnect (see 01, 02)
    RC->>TR: SETUP (once per track)
    RC->>RtC: sendSdpInfo(tracks) - one Session subclass per track
    RC->>TR: PLAY
    TR-->>RC: interleaved RTP/RTCP packets
    RC->>RtC: sendRtpData()
    RtC->>Sess: depacketize(rtspInterleaved, rtpHeader, rtpPayload)
    Sess->>MR: eventVideoCallback / eventAudioCallback / eventMetaCallback (via *Like DI seam)
    MR->>Rend: onVideoData() / onAudioData() / BufferAudio()
    Rend->>Dec: decode (canvas mode and audio only)
    Dec-->>Rend: decoded frame / PCM
    Rend-->>El: pixels on <canvas>/<video>, audio out, or backup/talk data
```

**How to read it.** Time runs downwards and the numbers in brackets are the documents of this set. The upper half is
the conversation with the camera and happens once. The lower half, from "interleaved RTP/RTCP packets" on, repeats for
every packet until playback stops. The decoder is called **by** the player that needs it, not by `MediaRouter`. In `<video>` mode
there is usually no decoder step at all, because the browser decodes the picture itself.

The dependency-inversion seam is worth calling out explicitly since it's easy to miss reading any
single file in isolation: **`MediaRouter` never imports a concrete player, decoder, `Talk`, or
`BackupProvider` class.** `StreamPlayer` builds the real instances and injects them into
`MediaRouter` through the `MediaRouterFactories`/`*Like` interfaces declared in `MediaRouter.ts`
(see file 03) — this is also the seam the parity test suite uses to substitute fakes.

Two flows run in parallel to the above and are documented across the same files:

- **Two-way audio (talk-back):** microphone → `Talk` (07) → `G711AudioEncoder` (07, actually
  invoked via `AudioTalkSession`, see 04/07) → `RtpClient`/`RtspClient` (02/03) → outbound RTP to
  the camera/bridge. That outbound track doesn't just appear mid-session, though —
  `RTSPOverWebSocket.talk()` first tears down and rebuilds the whole RTSP session
  (`StreamPlayer.open(null, audioOutStatus)`) so the new `SETUP` can negotiate a send-capable audio
  track; see [12-audio-control-flows.md](12-audio-control-flows.md) for that reconnect traced step
  by step, contrasted against `mute()`/`unmute()` (which never reconnect at all).
- **Local backup/export:** `BackupProvider` (07) → `worker/backup` (`BackupSession`,
  `AviFormatWriter`/`AviFileWriter`, `zipWorker`, all 07) → `FileMaker` (07) → browser download,
  driven by `MediaRouter` via the `BackupProviderLike` seam.

## Consolidated standards/RFC map

Full detail and code-level verification is in each file's own "RFC / Standard References"
sections; this is a quick index of which standard governs which part of the wire/bitstream:

| Standard | Governs | Documented in |
|---|---|---|
| RFC 2326 (RTSP/1.0) | RTSP request/response framing, interleaved (`$`) binary framing | 02 |
| RFC 6455 (WebSocket) | The outer transport carrying RTSP + interleaved RTP/RTCP | 02 |
| RFC 2617 / RFC 7616 (HTTP Digest Auth) | `RtspClient`'s and `SunapiClient`'s challenge/response auth | 02, 07 (SUNAPI worker) |
| RFC 3550 (RTP/RTCP) | RTP header fields, RTCP sender/receiver reports | 03 |
| RFC 6184 (H.264 RTP payload) | `H264Session` NAL/FU-A/STAP-A parsing | 03 |
| RFC 7798 (H.265/HEVC RTP payload) | `H265Session` NAL/FU parsing | 03 |
| RFC 7741 (VP8 RTP payload) + RFC 6386 (VP8 bitstream, informational) | `VP8Session` payload-descriptor/key-frame parsing | 03 |
| draft-ietf-payload-vp9 (VP9 RTP payload) + VP9 Bitstream Spec §6.2 | `VP9Session` payload-descriptor/`frame_type` parsing | 03 |
| AOM "RTP Payload Format For AV1" v1.0 + AV1 Bitstream Spec §5.3.1/§6.2.2 | `AV1Session` aggregation-header/OBU parsing | 03 |
| RFC 2435 (JPEG RTP payload) | `MjpegSession`, worker-side `MjpegDepacketizer` | 03, 07 |
| RFC 3551 (RTP A/V Profile) | Static payload types for G.711/G.726, RTP transport for those codecs | 03, 04, 06 |
| RFC 3640 (MPEG-4 generic / AAC RTP payload) | `AACSession` AU-header parsing + ADTS header generation (the ADTS framing is what `AACWebCodecsAudioDecoder` relies on in place of an out-of-band `AudioSpecificConfig`) | 04, 06 |
| ISO/IEC 14496-3 (MPEG-4 Audio, AAC-LC) | AAC decode, via either tier: `AACAudioDecoder` (vendored ffmpeg asm.js) or `AACWebCodecsAudioDecoder` (the browser's native WebCodecs `AudioDecoder`), selected by the `audioencodermode` attribute | 06 |
| RFC 7587 (Opus RTP payload) / RFC 6716 (Opus codec) | `OPUSSession`, `OPUSAudioDecoder` (delegates to the browser's native WebCodecs `AudioDecoder`) | 04, 06 |
| ITU-T G.711 / G.726 | Codec bitstream itself (not an RFC); `VideoTagPlayer`'s `audioEncoderMode='webcodecs'` tier decodes it via the same pure-JS `G711AudioDecoder`/`G726xAudioDecoder` file 06 uses, then re-encodes to AAC via the browser's native WebCodecs `AudioEncoder` (`WebCodecsAudioEncoder`) instead of the WASM `AssemblyTranscoder` | 04, 05, 06 |
| W3C Media Source Extensions + ISO/IEC 14496-12 (ISOBMFF/fMP4) | `VideoTagPlayer`'s muxing into a `SourceBuffer`; box-level detail in `mp4Generator` | 05, 09 |
| WebGL (Khronos/W3C) | `WebGLCanvas`/`YUVWebGLCanvas` rendering path | 11 |
| Microsoft RIFF/AVI (no IETF/ITU standard) | `AviFormatWriter`/`AviFileWriter` local recording | 07 |
| PKWARE .ZIP spec (no IETF/ITU standard) | `zipWorker` local export | 07 |
| No standard — vendor/SUNAPI-specific | `MetaSession`/`MetaDataParser` metadata channel | 03, 04 |
| ONVIF Streaming Spec / `onvif.xsd` (`tt:` namespace, not an IETF/ITU standard) | `tt:MetadataStream`/`VideoAnalytics`/`Frame`/`Object`/`Shape`/`ClassDescriptor` shapes `onvifMetadata.ts` parses out of `MetaDataParser`'s JSON | 10 |

## Notable discrepancies found while writing this set

These were found while reading the real source and re-checked on 2027-01-01. They are not fixed here —
per `CLAUDE.md`, quirks that look like bugs may be load-bearing for parity tests — but are worth a
maintainer's attention:

- `RtspClientManager` is a lazily created singleton (`getInstance()`) over a flat array, and it currently has **no
  callers** anywhere — `StreamPlayer` constructs `RtspClient` directly (see file 02).
- Several utilities (`BufferList`/`BufferNode`, `Queue`, `FisheyeMeshGenerator`) are
  exported from `util/index.ts` but have no current call sites anywhere in `src/player` (see file
  08).
- `AudioPlayerAAC` is a fully-implemented sibling of `AudioPlayerGxx` but is not currently wired
  into the dispatch path — `AudioPlayerGxx` handles AAC itself, via either `AACWebCodecsAudioDecoder`
  (the default) or `AACAudioDecoder` (see file 06).
- A handful of preserved-intentionally legacy quirks/bugs are called out at their exact location
  in files 02/03/07 (e.g. a dead `VideoRtcpSession` microsecond-diff computation, an
  `AudioHeader.settingG726` field-assignment typo, `SunapiManager`/`SunapiRequestTask` paths that
  reference undeclared globals) — see each file's relevant subsection rather than this summary.
- `VP8Session`/`VP9Session`/`AV1Session` (added after this set was first written) are wired all the
  way through SDP negotiation, RTP depacketization, **and now decode/render** (see file 03's
  VP8/VP9/AV1 section, and file 07's `WebCodecsVideoDecoder`) — VP8/VP9 confirmed working
  end-to-end via a real browser, AV1 implemented identically but unverified end-to-end (this
  environment's `ffmpeg` can't produce a live AV1 source to test against). The
  `RTSPOverWebSocket` `codec` attribute allow-list (file 01, REQ-PLY-027) still doesn't list these
  three — that attribute isn't actually required for playback to work (confirmed live), so it's a
  documentation/API-surface gap, not a functional one.
- `vendor/mp4Generator.js`'s MJPEG `stsd` branch references `types.mpv4`, which doesn't exist in its
  own `types` table (only `mp4v` does) — an undefined-FourCC bug, but unreachable: MJPEG can reach `VideoTagPlayer`
  since 2026-09-03, but only after it has been re-encoded to H.264, so this branch never runs (see file 09).
