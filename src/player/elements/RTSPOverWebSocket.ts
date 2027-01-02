import type { MediaCallback } from '../mediaSession/mediaData';
import { RTSPOverWebSocketError } from '../exceptions/RTSPOverWebSocketError';
import { AuthError } from '../exceptions/AuthError';
import { SunapiError } from '../exceptions/SunapiError';
import { fromHex, toHex } from '../util/hex';
import { drawOverPicture } from '../util/captureOverlay';
import { Diagnostics } from '../util/diagnostics';
import { StallDetector } from '../util/stallDetector';
import { CANVAS_FRAME_DRAWN_EVENT } from '../util/canvasFrameEvent';
import { translate, type Text } from '../util/language';
import { handleMenuKey, prepareMenu, updateMenu, visibleItems } from './contextMenuAccess';
import { shortcutFor, type ShortcutAction } from '../util/shortcuts';
import { saveAs } from 'file-saver';
import { Recorder, type RecordedFile, type RecordingOptions } from '../recording/recorder';
import { EventRecorder, type EventRecordingOptions, type RecordingEvent } from '../recording/eventRecorder';
import { profileFor, VisibilityWatch } from '../util/visibility';
import { PictureFeed, type PictureCallback, type PictureOptions } from '../recording/pictureFeed';
import type { MediaData } from '../mediaSession/mediaData';
import { DEFAULT_RECONNECT_MAX_DELAY_MS, ReconnectPolicy } from './ReconnectPolicy';
import { formatBytes, formatBps } from '../util/formatBytes';
import { getElementByAttributeValue } from '../util/getElementByAttributeValue';
import { exitDocumentFullscreen, isElementFullscreen, requestElementFullscreen, shouldToggleFullscreenOnKey } from '../util/fullscreen';
import { SunapiManager, type SunapiManagerDeviceInfo, type TemperatureDifferenceRule, type EarlyFireDetectionRule, type EarlyFireDetectionReading, type BoxTemperatureDetectionRoi, type MotionDetectionRoi } from '../network/http/SunapiManager';
import { RtspControlType, type SunapiClientLike } from '../network/rtspOverWebsocket/RtspClient';
import type { TransportFactory } from '../network/rtspOverWebsocket/RtspClient';
import { StreamPlayer } from '../interface/StreamPlayer';
import type { StreamPlayerInfo } from '../interface/StreamPlayer';
import { RTSPOverWebSocketPlayType, RTSPOverWebSocketPlayState, RTSPOverWebSocketBestshotFilter, RTSPOverWebSocketPlaySpeed, type RTSPOverWebSocketPlaySpeedEntry } from './RTSPOverWebSocketTypes';
import * as panelStyles from './panelStyles';
import {
  parseOnvifBoxTemperatureReadings,
  parseOnvifBoxTemperatureReadingsFromValue,
  parseOnvifTemperatureDifferenceEvents,
  parseOnvifTemperatureDifferenceEventsFromValue,
  parseOnvifMotionDetectionEvents,
  parseOnvifMotionDetectionEventsFromValue,
  parseOnvifTemperatureAlarmEvents,
  parseOnvifTemperatureAlarmEventsFromValue,
  parseOnvifEarlyFireDetectionEvents,
  parseOnvifEarlyFireDetectionEventsFromValue,
  parseOnvifDigitalInputEvents,
  parseOnvifDigitalInputEventsFromValue,
  parseOnvifRelayEvents,
  parseOnvifRelayEventsFromValue,
  parseOnvifAudioDetectionEvents,
  parseOnvifAudioDetectionEventsFromValue,
  parseOnvifVideoAnalyticsFrame,
  parseOnvifVideoAnalyticsFrameFromValue,
  type OnvifBoxTemperatureReading,
  type OnvifTemperatureDifferenceEvent,
  type OnvifMotionDetectionEvent,
  type OnvifTemperatureAlarmEvent,
  type OnvifEarlyFireDetectionEvent,
  type OnvifDigitalInputEvent,
  type OnvifRelayEvent,
  type OnvifAudioDetectionEvent,
  type OnvifVideoAnalyticsFrame
} from '../util/onvifMetadata';
import { OnvifOverlay, type OnvifTemperatureDifferenceState, type EarlyFireDetectionOverlayRule, type OnvifTemperatureRoi, type OnvifTemperatureAlarmState, type OnvifMotionDetectionRoi } from '../components/ui/onvifOverlay/OnvifOverlay';
import { createSwitch, type SwitchController } from '../components/ui/switch/Switch';
import { FISHEYE_DEWARP_MODES, resolveFisheyeOptions, type FisheyeDewarpMode, type FisheyeOptions, type ResolvedFisheyeOptions } from '../util/fisheyeDewarp';
import { FisheyeDewarpView, type FisheyeDewarpSource } from '../util/FisheyeDewarpView';
import { parseDebugAttribute, validateDebugConfig, type DebugConfig } from '../util/debugLog';
import { parseBooleanAttribute } from '../util/booleanAttribute';

/** What `codec` takes. */
const CODEC_NAMES: readonly string[] = ['MJPEG', 'H264', 'H265', 'MPEG4', 'VP8', 'VP9', 'AV1'];

/**
 * Re-punctuates a `YYYYMMDDHHMMSS` compact timestamp (the digit-only shape
 * `generateRTSPURL()`'s camera `playback`/`backup` branches embed in the RTSP
 * path, and the shape `applySrcAttribute()` parses back out of a pasted
 * `src`) into a naive ISO string (`YYYY-MM-DDTHH:mm:ss`, no `Z`/offset
 * designator) suitable for the `startTime`/`endTime` setters, which already
 * know how to convert a naive ISO string from `GMT`-zone local wall clock to
 * true UTC (`normalizeTimeInputToUtcIso()`).
 */
function formatCompactTimestampAsNaiveIso(digits: string): string {
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}T${digits.slice(8, 10)}:${digits.slice(10, 12)}:${digits.slice(12, 14)}`;
}

/**
 * A `start=`/`end=` value arriving via a real `?query` param or a legacy
 * path-embedded `key=value` pseudo-param (`applySrcAttribute()`) can itself
 * be a bare compact `YYYYMMDDHHMMSS` timestamp — e.g.
 * `.../play.smp?start=20260903140724&end=20260903150724` — rather than a
 * full ISO string; the `startTime`/`endTime` setters only accept the ISO
 * shape and would otherwise throw. Re-punctuates via
 * `formatCompactTimestampAsNaiveIso()` when the value is exactly 14 digits;
 * passes anything else through unchanged for the setters' own validation to
 * accept or reject.
 */
function normalizeStartEndInput(value: string): string {
  return /^\d{14}$/.test(value) ? formatCompactTimestampAsNaiveIso(value) : value;
}

/**
 * Every accepted spelling of the `start`/`end`/`overlappedid` `?query`
 * param or legacy path-embedded `key=value` pseudo-param `applySrcAttribute()`
 * understands — kept in sync with the `case` labels in both of that
 * method's `switch (paramName)`/`switch (legacyKey)` blocks, and used by
 * the camera recording-shape block to check `queryProvidedKeys` for *any*
 * of them before falling back to its own positional `segments[2]`/
 * `segments[3]` parsing.
 */
const START_QUERY_KEYS = ['start', 'start_time', 'start-time', 'starttime'];
const END_QUERY_KEYS = ['end', 'end_time', 'end-time', 'endtime'];
const OVERLAP_QUERY_KEYS = ['overlap', 'overlappedid', 'overlapped-id'];

let ffmpegAACDecoderLoadPromise: Promise<void> | null = null;

/**
 * `ffmpegAAC.decoder.js` (see `AACAudioDecoder.ts`'s doc comment) is a
 * classic-script asm.js build that attaches a bare global `Module` when
 * executed — it decodes AAC audio (`AudioPlayerGxx`'s canvas-tag audio path)
 * synchronously on the *main* thread, unlike `ffmpeg.js`/
 * `ffmpegAAC.transcoder.js` (loaded inside their own worker threads via
 * `importScripts`, each with an isolated `Module`), so it needs a real
 * document-level `<script>` tag instead. `AACAudioDecoder`'s constructor
 * calls `Module.cwrap(...)` immediately/synchronously (asm.js has no
 * separate async WASM-compile step the way the other two vendor builds do),
 * so this must be kicked off well before the first AAC audio frame arrives,
 * not lazily inside `audioInit()` itself. Cached module-wide (not
 * per-element) since every `RTSPOverWebSocket` instance on the page shares
 * one `Module` global; safe to call redundantly from multiple instances'
 * `connectedCallback` — later calls reuse the same in-flight/settled
 * promise.
 *
 * Note on memory: the vendored asm.js build reserves a fixed
 * `TOTAL_MEMORY = 167772160` (160MiB) heap when it initializes. That is a
 * one-time *held* allocation, not a growing one — it was investigated
 * (2026-09-08) as a suspect for a reported continuous-growth-during-playback
 * leak and ruled out on exactly that basis; an experiment moving this call
 * to `play()` (and skipping it for `type="video"`) was reverted as it
 * addressed footprint, not growth. See `MEMORY.md`.
 */
function loadFfmpegAACDecoder(): Promise<void> {
  if (ffmpegAACDecoderLoadPromise === null) {
    ffmpegAACDecoderLoadPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('./ffmpegAAC.decoder.js', import.meta.url).href;
      script.onload = () => resolve();
      script.onerror = () => reject(new RTSPOverWebSocketError({ errorCode: fromHex('0x0313'), place: 'RTSPOverWebSocket.ts:loadFfmpegAACDecoder', message: 'Failed to load ffmpegAAC.decoder.js' }));
      document.head.appendChild(script);
    });
  }
  return ffmpegAACDecoderLoadPromise;
}

/** Set by the build (vite.config.ts). */
declare const __PLAYER_VERSION__: string | undefined;

/** `error` of `reconnecting` after a stalled stream (REQ-PLY-180). */
const STALLED_ERROR = fromHex('0x0212');

/**
 * Ported from the legacy player's custom-element class, registered here as
 * `RTSPOverWebSocket` (a
 * `customElements.define("rtsp-over-websocket", RTSPOverWebSocket)` custom
 * element) — the top-level public API of the legacy library.
 *
 * This is an intentionally large, faithful, line-for-line port of a single
 * 7312-line legacy class. Every accessor, DOM-builder method, and playback
 * command below mirrors the legacy method of the same name (Symbol-keyed
 * "pseudo-private" legacy methods like `[dispatch]`/`[statistics_div]` are
 * ported as regular TS `private` methods — a purely mechanical translation,
 * since nothing in the legacy code ever reflected on those Symbols). CSS text
 * blocks injected via `[appendStyle]` are extracted verbatim into
 * `./panelStyles.ts` only to keep this file's line count from growing even
 * further; no other restructuring was done. Splitting the class itself across
 * multiple files was deliberately avoided — this is a single custom element
 * with a single legacy prototype, and factoring its behavior into composed
 * helper classes would risk subtly changing the very `this`-bound bug-for-bug
 * behavior this port exists to preserve.
 *
 * Confirmed pre-existing bugs are preserved and documented inline at their
 * exact location (see each method's own comment) rather than fixed silently.
 */

type LegacyListener = (event: Event) => void;

/** Sample count kept for the statistics panel's Rate bar chart / Buffer line
 * chart (see statisticsDiv()/onRTSPOverWebSocketStatistics()'s 'fps' case) —
 * 'fps' statistics fire roughly once per second, so 30 is a ~30s window. */
const STATS_HISTORY_LENGTH = 30;

interface VideoContainerElement extends HTMLElement {
  videoWidth?: number;
  videoHeight?: number;
}

export class RTSPOverWebSocket extends HTMLElement {
  // Guards the 'src' case in attributeChangedCallback while
  // generateRTSPURL() is reflecting the just-built URL back onto this
  // element's own `src` attribute (see buildAbsoluteRTSPURL()'s call
  // site) — without this, that setAttribute() call would loop straight
  // back into applySrcAttribute(), re-running every derived
  // setAttribute()/property assignment (and re-dispatching every
  // 'change*' event) each time a URL is generated, which happens on every
  // play()/resume()/pause()/seek()/etc, not just on real external changes
  // to `src`.
  private _reflectingSrc = false;

  // ---- attribute-backed state (constructor-initialized, matches legacy 1:1) ----
  private _hostname: string | null = null;
  private _channel: number | null = null;
  private _profile: string | null = null;
  private _profile_number: number | null = null;
  private _deviceType: string | null = null;
  private _username: string | null = null;
  private _password: string | null = null;
  private _iframe = false;
  private _controls = false;
  private _multicast = false;
  private _width: number | string = 0;
  private _height: number | string = 0;
  private _background = 'black';
  private _readyState: (typeof RTSPOverWebSocketPlayState)[keyof typeof RTSPOverWebSocketPlayState] = RTSPOverWebSocketPlayState.STOPPED;
  private _currentTimestamp: string | null = null;
  private _localTimestamp: string | null = null;
  // Issue #7: set by stop(), cleared by play() and by the PLAYING transitions. While set, timestamps
  // that are still delivered from the stopped session are dropped, so they cannot refill
  // `_localTimestamp` (the resume position generateRTSPURL() prefers to `startTime`).
  private _timestampsSuspended = false;
  private _sessionKey: string | null = null;
  private _source: string | null = null;
  private _autoplay: boolean | null = null;
  private _proxy: string | null = null;
  private _port: string | null = null;
  private _secure = false;
  timezone_offset: number | null = null;
  private _filename: string | null = null;

  private _sunapiMng = new SunapiManager();
  private _transportFactory: TransportFactory | undefined = undefined;

  private _playType: (typeof RTSPOverWebSocketPlayType)[keyof typeof RTSPOverWebSocketPlayType] | null = null;
  private _oldPlayType: (typeof RTSPOverWebSocketPlayType)[keyof typeof RTSPOverWebSocketPlayType] | null = null;
  private _playSpeed: RTSPOverWebSocketPlaySpeedEntry = RTSPOverWebSocketPlaySpeed.speed_1x;
  private _statistics = false;
  private _network = false;
  private _networkState = 'good';

  // Unconditionally defaults to UTC (`0`), not `null` -- see MEMORY.md.
  private _gmt = 0;
  private _withErrorStop = false;
  private _retryFlag = true;
  /** REQ-PLY-157. */
  private readonly reconnectPolicy = new ReconnectPolicy();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private _useLoading = false;
  // Issue #6: the last fullscreen state exitHandler() saw for *this* element, so it only reacts (and
  // dispatches `changefullscreen`) when this element enters or leaves fullscreen. The `fullscreen`
  // getter no longer reads a stored flag; it asks the document.
  private _wasFullscreen = false;
  private _channelLabel = true;
  private _initSunapi = false;
  private _clickCount = 0;
  private _bestshotFilter: (typeof RTSPOverWebSocketBestshotFilter)[keyof typeof RTSPOverWebSocketBestshotFilter] | null = null;
  private _minimap = false;
  private _showBestshot = false;
  private _useClockRange = false;
  private _useContextmenu = true;
  private _usesubstream: boolean | null = null;
  private _camChannel: number | null = null;
  private _profileUsage: string | null = null;
  private _codec: string | null = null;
  private _limitWidth: number | null = null;
  private _limitHeight: number | null = null;
  private _android = false;
  private _temperatureDetection = false;
  private _temperatureDifference = false;
  private _earlyFireDetection = false;
  private _temperatureRoiEnable = false;
  private _motionDetection = false;
  /** REQ-PLY-138: `attributes.cgi`'s device-wide `Eventsource/Support/ROIType`
   *  (`"Polygon"`/`"Rectangle"`) -- see the `motionDetectionRoiType` property
   *  setter's own comment for why this defaults to `'Polygon'` rather than
   *  `'Rectangle'`. */
  private _motionDetectionRoiType: 'Rectangle' | 'Polygon' = 'Polygon';
  // Per-component console.log tracing config -- see util/debugLog.ts and
  // docs/player/01-elements-interface-exceptions.md. Read once at play()
  // time via `info.debug` (mirrors most other attributes' "set before
  // play" semantics); live mid-stream toggling isn't supported.
  private _debug: DebugConfig | null = null;

  // Selects VideoTagPlayer.ts's G.711/G.726-to-AAC transcoding path -- see
  // the `audioencodermode` attribute case below, the `audioEncoderMode`
  // property setter, and docs/player/05-video-tag-player.md. Unlike
  // `_debug` above, this DOES support live mid-stream toggling (see
  // `pushAudioEncoderModeToRunningPlayers()`).
  private _audioEncoderMode = 'auto';
  private _mediaCallback: MediaCallback | null = null;

  // `_useGrunt` is a confirmed real bug: the `grunt` getter below reads it,
  // but no constructor (or anywhere else in the legacy file) ever assigns it
  // — only `_network` is a real backing field. `element.grunt` therefore
  // always returns `undefined` in legacy; preserved as-is (field is declared
  // but genuinely never written).
  private _useGrunt: boolean | undefined;

  // ---- fields with no constructor initializer in legacy (first assigned by
  // their own property setter or DOM-builder method; typed here as optional
  // to match that lazy-initialization) ----
  private _startTime?: string | null;
  private _endTime?: string | null;
  private _seekingTime?: string | null;
  private _overlappedId?: string | null;

  listeners: Map<LegacyListener, { type: string; listener: LegacyListener }> = new Map();

  info: StreamPlayerInfo;
  player: StreamPlayer | null = null;
  backupplayer: StreamPlayer | null = null;
  video: VideoContainerElement;
  max_scale = 100;

  statisticsElement?: HTMLElement | null;
  statisticsGroupElement?: HTMLElement | null;
  channelElement?: HTMLElement | null;
  channelLabelElement?: HTMLElement | null;
  resolutionElement?: HTMLElement | null;
  positionElement?: HTMLElement | null;
  ratioElement?: HTMLElement | null;
  videoCodecElement?: HTMLElement | null;
  audioCodecElement?: HTMLElement | null;
  frameElement?: HTMLElement | null;
  videoRtpRecvElement?: HTMLElement | null;
  videoRtpTotalRecvElement?: HTMLElement | null;
  audioRtpRecvElement?: HTMLElement | null;
  audioRtpTotalRecvElement?: HTMLElement | null;
  latencyElement?: HTMLElement | null;
  currentRecvElement?: HTMLElement | null;
  totalRecvElement?: HTMLElement | null;
  timestampElement?: HTMLElement | null;
  timestampIntervalElement?: HTMLElement | null;
  dataElement?: HTMLElement | null;

  networkStatDotElement?: HTMLElement | null;
  networkStatTextElement?: HTMLElement | null;
  networkVarianceChartElement?: SVGPolylineElement | null;
  framesElement?: HTMLElement | null;
  rateAvgElement?: HTMLElement | null;
  rateTotalElement?: HTMLElement | null;
  dropsElement?: HTMLElement | null;
  chunkElement?: HTMLElement | null;
  fpsChartElement?: SVGPolylineElement | null;
  bufferGraphElement?: HTMLElement | null;
  videoRtpChartElement?: SVGPolylineElement | null;
  audioRtpChartElement?: SVGPolylineElement | null;
  rateChartElement?: SVGPolylineElement | null;
  dropsGraphElement?: HTMLElement | null;
  private readonly fpsHistory: number[] = [];
  private readonly bufferHistory: number[] = [];
  private readonly videoFpsHistory: number[] = [];
  private readonly audioFpsHistory: number[] = [];
  private readonly rateHistory: number[] = [];
  private readonly dropsHistory: number[] = [];
  private readonly networkVarianceHistory: number[] = [];
  private totalDecodedBytes = 0;
  /** Latest video 'rtp' statistics.receviedPacket — reused by the 'fps'
   * case's Frames row (see onRTSPOverWebSocketStatistics()) rather than
   * tracking a second, possibly-diverging counter. */
  private lastVideoReceivedPacket = 0;

  networkStateElement?: HTMLElement | null;
  dotElement?: HTMLElement | null;

  contextmenuElement?: HTMLElement | null;
  menuOptionElement?: HTMLElement | null;
  /** Lens of a fisheye camera, set by the host page (see the `fisheye` property). null = not a fisheye:
   *  the context menu's "Dewarp" group stays hidden and no dewarp view exists. */
  private _fisheye: ResolvedFisheyeOptions | null = null;
  private _fisheyeDewarpMode: FisheyeDewarpMode = 'off';
  /** WebGL overlay drawing the current dewarp layout; only exists while the mode is not 'off'. */
  fisheyeDewarpView: FisheyeDewarpView | null = null;
  private dewarpGroupElement: HTMLElement | null = null;
  private dewarpModeRows: HTMLElement[] = [];
  menuVisible?: boolean;
  audioToggleSwitchElement?: HTMLElement | null;
  audioToggleStateElement?: HTMLElement | null;
  audioVolumeRowElement?: HTMLElement | null;
  audioVolumeButtons?: HTMLElement[] | null;

  // ONVIF metadata overlay -- see docs/player/10-onvif-metadata-overlay.md.
  onvifOverlay?: OnvifOverlay | null;
  onvifOverlaySwitch?: SwitchController | null;
  onvifOverlayRowElement?: HTMLElement | null;
  onvifOverlayStateElement?: HTMLElement | null;
  hasReceivedOnvifMetadata?: boolean;
  /** REQ-PLY-121: "Onvif Event" group (Smoke + Early Fire Detection rows),
   *  requested directly by the user -- replaces `onvifOverlayRowElement`
   *  above for a channel whose `earlyFireDetection` property is `true`; see
   *  `applyOnvifEventMenuStructure()`. */
  onvifEventGroupElement?: HTMLElement | null;
  smokeRowElement?: HTMLElement | null;
  smokeSwitch?: SwitchController | null;
  fireRowElement?: HTMLElement | null;
  fireSwitch?: SwitchController | null;
  earlyFireDetectionRowElement?: HTMLElement | null;
  earlyFireDetectionSwitch?: SwitchController | null;
  /** Motion Detection row (Onvif Event context-menu group, requested
   *  directly by the user) -- unlike Smoke/Fire/Early Fire Detection above,
   *  NOT capability-gated: shown unconditionally for every channel, per
   *  explicit user answer, alongside whichever of `onvifOverlayRowElement`
   *  (renamed "Object Detection") or the Smoke/Fire/Early Fire Detection
   *  rows is currently showing -- see `applyOnvifEventMenuStructure()`. */
  motionDetectionRowElement?: HTMLElement | null;
  motionDetectionSwitch?: SwitchController | null;
  /** "Fire Detection" row (Onvif Event context-menu group, REQ-PLY-141,
   *  requested directly by the user) -- same "NOT capability-gated, always
   *  shown" shape as `motionDetectionRowElement` above, per explicit user
   *  answer ("Motion Detection과 같이", i.e. the same placement/independent-row
   *  behavior). Deliberately a standalone row, not folded into the
   *  pre-existing "Early Fire Detection" row's own switch -- see
   *  `onvifMetadata.ts`'s `OnvifEarlyFireDetectionEvent`'s own "Naming note"
   *  for why the two features stay independent despite the ONVIF topic name
   *  overlap. */
  fireDetectionRowElement?: HTMLElement | null;
  fireDetectionSwitch?: SwitchController | null;
  /** "Digital Input"/"Relay"/"Audio Detection" rows (Onvif Event
   *  context-menu group, REQ-PLY-142, requested directly by the user) --
   *  same "NOT capability-gated, own independent row" shape as
   *  `fireDetectionRowElement` above, per explicit user answer (asked
   *  directly: three separate rows, not one combined row). */
  digitalInputRowElement?: HTMLElement | null;
  digitalInputSwitch?: SwitchController | null;
  relayRowElement?: HTMLElement | null;
  relaySwitch?: SwitchController | null;
  audioDetectionRowElement?: HTMLElement | null;
  audioDetectionSwitch?: SwitchController | null;
  /** The Early Fire Detection rule catalog (`RuleIndex` -> full rule,
   *  including its `coordinates`), fetched once by the consuming page (in
   *  reaction to this element's own 'earlyfiredetectionshow' event, since
   *  this element has no `eventsources.cgi` access of its own -- same
   *  reasoning as `temperatureDifferenceRuleCatalog`) and set here through
   *  the `earlyFireDetectionRules` property setter. */
  earlyFireDetectionRuleCatalog?: Map<number, EarlyFireDetectionRule> | null;
  /** The most recent live reading per rule (`RuleIndex` -> reading), set
   *  through the `earlyFireDetectionReadings` property setter -- **replaced
   *  wholesale on every call**, unlike `onvifTemperatureReadingsByItemId`'s
   *  own "accumulate, never remove" shape: one
   *  `action=check` poll response already reports every currently-configured
   *  rule's reading together (not one rule per message the way Radiometry's
   *  `ItemID` messages arrive), so there's nothing to merge across polls. */
  earlyFireDetectionReadingsByIndex?: Map<number, EarlyFireDetectionReading> | null;
  onvifVideoIntrinsicSize?: { width: number; height: number } | null;
  /** The most recently parsed frame, cached regardless of whether it was
   *  actually drawable at the time (see `renderOnvifOverlay()`'s own
   *  comment) -- re-rendered from this cache whenever something that could
   *  make it drawable changes (intrinsic size newly known, toggle switched
   *  on), instead of only ever drawing on the next metadata frame to
   *  arrive, which real ONVIF analytics streams don't send at a
   *  predictable/frequent rate. */
  onvifLastFrame?: OnvifVideoAnalyticsFrame | null;
  /** Radiometry Min/Max readings (Temperature context-menu group, requested
   *  directly by the user), keyed by `ItemID` -- independent of
   *  `onvifLastFrame`, since a device can send one without the other.
   *  **Accumulated across messages, not replaced wholesale** like
   *  `onvifLastFrame` is: a real multi-area-configured device was found live
   *  to send one `ItemID`'s reading per metadata message (alternating
   *  between areas over successive messages), not all areas batched into a
   *  single message -- caching only the *latest* message the way
   *  `onvifLastFrame` does would make every other area's dots disappear the
   *  instant a different area's message arrived. Entries are never removed
   *  once set (same "no staleness/expiry" acceptance as the box overlay's
   *  own documented gap, `docs/ROADMAP.md` M-4) -- if a device stops
   *  reporting a previously-seen `ItemID` (area reconfigured/removed), its
   *  last-known dots keep showing until the next `stop()`/reconnect. */
  onvifTemperatureReadingsByItemId?: Map<string, OnvifBoxTemperatureReading> | null;
  /** REQ-PLY-135: "Coordinate"/"Difference" (and the new "Temperature" row,
   *  REQ-PLY-134) no longer live in a standalone "Temperature" group -- they
   *  were folded into "Onvif Event" as flat sibling rows, same level as
   *  "Object Detection"/"Smoke"/"Fire"/"Early Fire Detection"/
   *  "Motion Detection". Each row's own visibility is still gated
   *  independently by its own capability (`_temperatureDetection`/
   *  `_temperatureDifference`, confirmed live as two genuinely independent
   *  `attributes.cgi` flags) *and*, jointly, by `_temperatureRoiEnable` (the
   *  live `eventsources.cgi` `Enable` flag) -- see `applyTemperatureMenuState()`.
   *  Both `temperatureDetection`/`temperatureDifference` are set directly by
   *  the consuming page (`wisenet-camera-discovery`'s `device.ts`, mirroring
   *  how `android` is set) after matching their own per-channel
   *  `attributes.cgi` flag, since this element has no `attributes.cgi` access
   *  of its own. */
  temperatureCoordinateRowElement?: HTMLElement | null;
  temperatureCoordinateSwitch?: SwitchController | null;
  temperatureDifferenceRowElement?: HTMLElement | null;
  temperatureDifferenceSwitch?: SwitchController | null;
  /** The Temperature Difference rule catalog (`RuleName` -> full rule,
   *  including its `ThresholdTemperature`), fetched once by the consuming
   *  page via `SunapiManager.getTemperatureDifferenceRules()` and set here
   *  through the `temperatureDifferenceRules` property -- this element has
   *  no `eventsources.cgi` access of its own, same reasoning as
   *  `temperatureDetection`/`temperatureRoiCatalog` above. Looked up by
   *  `RuleName` when a live `tns1:RuleEngine/Detection/TemperatureDifference`
   *  event arrives, since that event itself carries no threshold value. */
  temperatureDifferenceRuleCatalog?: Map<string, TemperatureDifferenceRule> | null;
  /** Currently-active (`State === true`) Temperature Difference rules, keyed
   *  by `RuleName` -- same accumulate-per-key shape as
   *  `onvifTemperatureReadingsByItemId` above and for the same reason
   *  (multiple rules can be independently active at once, per the user's
   *  explicit choice to show every active rule simultaneously rather than
   *  only the most recent). **Revised, requested directly by the user**: a
   *  real device's `TemperatureDifference` event is one-shot -- `State` is
   *  always `true`, it never sends a matching `false` the way this field's
   *  original design assumed -- so an entry is now removed by its own
   *  `onvifTemperatureDifferenceExpiryTimers` timeout instead of waiting for
   *  an inactive event that will never arrive; see
   *  `mergeTemperatureDifferenceEvents()`'s own doc comment. */
  onvifActiveTemperatureDifferenceStates?: Map<string, OnvifTemperatureDifferenceState> | null;
  /** One pending auto-expiry `setTimeout` handle per currently-active
   *  `RuleName`, mirroring `onvifActiveTemperatureDifferenceStates`'s own
   *  keying -- see that field's own comment and
   *  `mergeTemperatureDifferenceEvents()` for why this exists. Cleared (both
   *  the timer and the map entry) in `stop()`/`disconnectedCallback` so a
   *  stopped/torn-down session can't fire a stale removal + `renderOnvifOverlay()`
   *  call later. */
  onvifTemperatureDifferenceExpiryTimers?: Map<string, ReturnType<typeof setTimeout>> | null;
  /** Currently-active Motion Detection windows, keyed by `windowIndex` --
   *  same accumulate-per-key, remove-on-inactive shape as
   *  `onvifActiveTemperatureDifferenceStates` above, per explicit user
   *  answer (an inactive window's label/border contribution should disappear
   *  immediately, not linger or time out). Added when a window's live
   *  `Motion`/`State` event turns active, removed when it turns inactive --
   *  see `mergeMotionDetectionEvents()`. */
  onvifActiveMotionDetectionWindows?: Map<number, true> | null;
  /** The Motion Detection ROI catalog (REQ-PLY-136), keyed by `roiIndex` --
   *  fetched once by the consuming page via
   *  `SunapiManager.getMotionDetectionConfig()` (this element has no
   *  `eventsources.cgi` access of its own, same reasoning as
   *  `temperatureDifferenceRuleCatalog`) and set here through the
   *  `motionDetectionRois` property setter. Never removed once set -- same
   *  "static per-channel config" staleness acceptance
   *  `temperatureRoiCatalog`/`earlyFireDetectionRuleCatalog` already have. */
  motionDetectionRoiCatalog?: Map<number, MotionDetectionRoi> | null;
  /** REQ-PLY-134/135: the "Temperature" row (folded into "Onvif Event",
   *  REQ-PLY-135) and the live `Enable` flag gating it plus the pre-existing
   *  "Coordinate"/"Difference" rows -- see `temperatureRoiEnable`'s own
   *  setter comment. `temperatureRoiCatalog` is the static ROI catalog
   *  (`areaName` -> full ROI, including its `coordinates`), fetched once by
   *  the consuming page via `SunapiManager.getBoxTemperatureDetectionConfig()`
   *  and set here through the `temperatureRois` property -- this element has
   *  no `eventsources.cgi` access of its own, same reasoning as
   *  `temperatureDifferenceRuleCatalog` above. Keyed by `areaName`, not
   *  `roiIndex`, since that's the join key a live `TemperatureAlarm` event is
   *  matched against (see `onvifMetadata.ts`'s `OnvifTemperatureAlarmEvent`'s
   *  own doc comment). */
  temperatureRoiRowElement?: HTMLElement | null;
  temperatureRoiSwitch?: SwitchController | null;
  temperatureRoiCatalog?: Map<string, BoxTemperatureDetectionRoi> | null;
  /** Each area's latest known `TemperatureAlarm` state, keyed by `areaName`
   *  -- unlike `onvifActiveTemperatureDifferenceStates`'s remove-on-inactive
   *  (now auto-expiry, see that field's own comment) shape, this **always
   *  replaces, never deletes**: every known area needs to keep showing its
   *  last known color (red/green), not disappear once it stops alarming --
   *  see `mergeTemperatureAlarmEvents()`. */
  onvifTemperatureAlarmStatesByAreaName?: Map<string, boolean> | null;
  /** Currently-active Fire Detection rule names (REQ-PLY-141), keyed by
   *  `RuleName` -- same accumulate-per-key, remove-on-inactive shape as
   *  `onvifActiveMotionDetectionWindows` above (this event is confirmed
   *  genuinely bidirectional by the user, not one-shot like Temperature
   *  Difference -- see `onvifMetadata.ts`'s `OnvifEarlyFireDetectionEvent`'s
   *  own doc comment -- so no auto-expiry workaround is needed). Added when
   *  a rule's live `State` event turns active, removed when it turns
   *  inactive -- see `mergeFireDetectionEvents()`. */
  onvifActiveFireDetectionRuleNames?: Map<string, true> | null;
  /** Currently-active Digital Input alarm IDs (REQ-PLY-142), keyed by
   *  `AlarmInID` -- same accumulate-per-key, remove-on-inactive shape as
   *  `onvifActiveFireDetectionRuleNames` above. See
   *  `mergeDigitalInputEvents()`. */
  onvifActiveDigitalInputIds?: Map<string, true> | null;
  /** Currently-active Relay tokens (REQ-PLY-142), keyed by `RelayToken` --
   *  same shape as `onvifActiveDigitalInputIds` above. See
   *  `mergeRelayEvents()`. */
  onvifActiveRelayTokens?: Map<string, true> | null;
  /** Currently-active Audio Detection source tokens (REQ-PLY-142), keyed by
   *  `AudioSourceToken` (falling back to the empty string when the event
   *  carries none, same "still lets a later message update the one entry in
   *  place" reasoning `onvifTemperatureReadingsByItemId`'s own field comment
   *  already documents for a similarly optional key) -- same shape as
   *  `onvifActiveDigitalInputIds` above. See `mergeAudioDetectionEvents()`. */
  onvifActiveAudioDetectionTokens?: Map<string, true> | null;
  /** `rtspOverWebSocketWrapperElement`'s box size, kept in sync by
   *  `onvifResizeObserver` instead of being read (`clientWidth`/
   *  `clientHeight`) directly inside `renderOnvifOverlay()` on every single
   *  metadata frame -- see that observer's own setup comment in
   *  `updateRendering()` for why reading layout geometry that often is a
   *  real problem, not just a micro-optimization. */
  onvifContainerSize?: { width: number; height: number } | null;
  onvifResizeObserver?: ResizeObserver | null;

  rewindElement?: HTMLElement;
  forwardElement?: HTMLElement;
  rewindSpanElement?: HTMLElement;
  forwardSpanElement?: HTMLElement;
  rtspOverWebSocketWrapperElement?: HTMLElement;
  minimapElement?: Element | null;
  videoContainerElement?: HTMLElement;

  zoom_point?: { x: number; y: number };
  zoom_target?: { x: number; y: number };
  size?: { w: number | string; h: number | string };
  pos?: { x: number; y: number };
  scale?: number;

  /** Bound refs for the `window.document`/`window`-level listeners the
   *  constructor and (lazily) `contextmenuDiv()` register — see
   *  `disconnectedCallback()`. These target page-lifetime `EventTarget`s,
   *  not this element itself, so unlike a child DOM node's own listeners
   *  (reclaimed together with the node once it's detached and unreferenced)
   *  these keep the closure -- and everything reachable from `this` through
   *  it -- alive for the rest of the page's life unless explicitly removed.
   *  Stored so `removeEventListener` can be called with the exact same
   *  function reference `addEventListener` used (an inline `.bind()`/arrow
   *  function at each call site would produce a new, unremovable reference
   *  every time). */
  private readonly boundExitHandler = this.exitHandler.bind(this);
  private boundDocumentKeyupHandler: ((evt: KeyboardEvent) => void) | null = null;
  private boundWindowClickHideMenuHandler: (() => void) | null = null;

  constructor() {
    super();
    super.addEventListener(CANVAS_FRAME_DRAWN_EVENT, () => (this.drawnPictures += 1), true);

    this.info = {
      callback: {
        close: (...args: unknown[]) => this.onRTSPOverWebSocketClose(args[0]),
        error: (event: unknown) => this.onRTSPOverWebSocketError(event as RTSPOverWebSocketErrorEventLike),
        status: (...args: unknown[]) => this.onRTSPOverWebSocketStatus(args[0]),
        time: (...args: unknown[]) => this.onRTSPOverWebSocketTimestamp(args[0]),
        resize: (...args: unknown[]) => this.onRTSPOverWebSocketResize(args[0] as RTSPOverWebSocketResizeEvent),
        meta: (...args: unknown[]) => this.onRTSPOverWebSocketMeta(args[0] as RTSPOverWebSocketMetaEvent),
        metaImage: (...args: unknown[]) => this.onRTSPOverWebSocketMetaImage(args[0] as RTSPOverWebSocketMetaImageEvent),
        vmode: (...args: unknown[]) => this.onRTSPOverWebSocketVideoMode(args[0] as RTSPOverWebSocketVideoModeEvent),
        statistics: (...args: unknown[]) => this.onRTSPOverWebSocketStatistics(args[0] as RTSPOverWebSocketStatisticsEvent),
        step: (...args: unknown[]) => this.onRTSPOverWebSocketStep(args[0] as string),
        capture: (...args: unknown[]) => this.onRTSPOverWebSocketCapture(args[0] as RTSPOverWebSocketCaptureEvent),
        instantplayback: (...args: unknown[]) => this.onRTSPOverWebSocketInstantPlayback(args[0] as RTSPOverWebSocketInstantPlaybackEvent),
        backup: (...args: unknown[]) => this.onRTSPOverWebSocketBackup(args[0] as RTSPOverWebSocketBackupEvent),
        recv: (...args: unknown[]) => this.onRTSPOverWebSocketRecv(args[0] as RTSPOverWebSocketRecvEvent),
        rtsp: (...args: unknown[]) => this.onRTSPPacket(args[0]),
        playerAvailability: (...args: unknown[]) => this.onRTSPOverWebSocketPlayerAvailability(args[0] as boolean)
      },
      device: {
        ClientIPAddress: '127.0.0.1',
        hostname: '',
        cameraIp: '',
        port: 80,
        captureName: '',
        protocol: '',
        username: '',
        password: '',
        deviceType: '',
        channelId: 0,
        proxy: '',
        retry: false,
        serverType: 'camera',
        gmt: this._gmt
      },
      media: {
        audioOutStatus: false,
        framerate: 30,
        govLength: 60,
        instantPlaybackTime: 30,
        bufferClearInterval: 1,
        needToImmediate: false,
        boxsize: 4,
        mode: null,
        requestInfo: {
          cmd: 'open',
          scale: 1,
          url: null
        },
        transportType: 'rtsp',
        type: 'live',
        drop: true,
        split: false,
        supportCovertAndOff: false,
        bestshot: false
      }
    };

    this.video = document.createElement('canvas') as VideoContainerElement;

    // context menu bound to the (former Symbol-keyed) contextmenu_div method
    this.oncontextmenu = this.contextmenuDiv.bind(this);
    this.onmousemove = this.handleMouseMove.bind(this) as (this: GlobalEventHandlers, ev: MouseEvent) => void;
    this.onclick = this.handleClick.bind(this) as (this: GlobalEventHandlers, ev: MouseEvent) => void;
    this.ondblclick = this.handleDoubleClick.bind(this) as (this: GlobalEventHandlers, ev: MouseEvent) => void;
    // legacy: `this.onmousewheel = ...` — a long-deprecated, non-standard
    // handler property (superseded by the `wheel` event); kept as-is since it
    // is what legacy actually wires up (real browsers that still honor it
    // will fire `[handleMouseWheel]`, others simply never call it — same
    // behavior as the legacy library).
    (this as unknown as { onmousewheel: ((ev: Event) => void) | null }).onmousewheel = this.handleMouseWheel.bind(this) as unknown as (ev: Event) => void;

    if (typeof window !== 'undefined' && window.document.addEventListener) {
      window.document.addEventListener('webkitfullscreenchange', this.boundExitHandler, false);
      window.document.addEventListener('mozfullscreenchange', this.boundExitHandler, false);
      window.document.addEventListener('fullscreenchange', this.boundExitHandler, false);
      window.document.addEventListener('MSFullscreenChange', this.boundExitHandler, false);
      // Issue #6: F11 only, and only when this player is involved (it is the fullscreen element or holds
      // the focus) and the key was not already handled or typed into a field. Escape is no longer
      // handled: the browser leaves element fullscreen on Escape itself, and acting on it *entered*
      // fullscreen whenever the host page closed its own popup with Escape. See util/fullscreen.ts.
      this.boundDocumentKeyupHandler = (evt: KeyboardEvent) => {
        if (shouldToggleFullscreenOnKey(evt, this, window.document)) {
          this.toggleFullScreen(this);
        }
      };
      window.document.addEventListener('keyup', this.boundDocumentKeyupHandler, false);
    }
  }

  version(): string {
    return '1.0.0';
  }

  static get observedAttributes(): string[] {
    return [
      'src',
      'hostname',
      'channel',
      'profile',
      'profile_number',
      'device',
      'username',
      'password',
      'iframe',
      'controls',
      'multicast',
      'width',
      'height',
      'autoplay',
      'mode',
      'proxy',
      'port',
      'secure',
      'https',
      'statistics',
      'network',
      'gmt',
      'grunt',
      'bestshotfilter',
      'usesubstream',
      'client',
      'camchannel',
      'profileusage',
      'codec',
      'limitwidth',
      'limitheight',
      'android',
      'debug',
      'audioencodermode',
      'shortcuts',
      'reconnectmaxattempts',
      'reconnectmaxdelay',
      'stalltimeout',
      'multiplelisteners'
    ];
  }

  attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null): void {
    switch (name.toLowerCase()) {
      case 'src': {
        if (newValue !== null && !this._reflectingSrc) this.applySrcAttribute(newValue);
        break;
      }
      case 'autoplay': {
        this._autoplay = true;
        break;
      }
      case 'hostname': {
        const temp = this._hostname;
        this._hostname = newValue;
        this.info.device.cameraIp = this._hostname ?? undefined;
        this.info.device.hostname = this._hostname ?? undefined;

        if (this._hostname !== temp) {
          this.dispatch('changehostname', { hostname: this._hostname });
        }
        break;
      }
      case 'client': {
        this.info.device.ClientIPAddress = newValue ?? undefined;
        this.dispatch('changeclient', { client: this.info.device.ClientIPAddress });
        break;
      }
      case 'channel': {
        const temp = this._channel;
        if (newValue === null || newValue === 'null') {
          this._channel = null;
          this.applyAccessibleName();
          this.dispatch('changechannel', { channel: this._channel });
          break;
        } else if (parseInt(newValue, 10) < 1) {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0413'),
            place: 'RTSPOverWebSocket.ts:channel',
            message: 'invalid channel number. set to least over 1 the number of channel of NVR or camera.'
          });
        }

        this._channel = parseInt(newValue, 10) - 1;
        this.info.device.channelId = this._channel;

        this.applyAccessibleName();

        if (this._channel !== temp) {
          this.dispatch('changechannel', { channel: this._channel });
        }
        break;
      }
      case 'profile': {
        const temp = this._profile;
        if (Object.prototype.toString.call(newValue) === '[object String]') {
          this._profile = newValue;
          this._profile_number = null;
        } else {
          this._profile = null;
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:profile_number',
            message: 'invalid input parameter type. you have to set string type to profile of NVR or camera.'
          });
        }

        if (this._profile !== temp) {
          this.dispatch('changeprofile', { profile: this._profile });
        }
        break;
      }
      case 'profile_number': {
        const temp = this._profile_number;
        if (typeof newValue === 'undefined' || newValue === null || isNaN(Number(newValue)) || !Number.isInteger(parseInt(newValue, 10))) {
          this._profile_number = null;
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:profile_number',
            message: 'invalid input parameter type. you have to set integer value to profile number of NVR or camera.'
          });
        } else {
          this._profile_number = parseInt(newValue, 10);
          this._profile = null;
        }

        if (this._profile_number !== temp) {
          this.dispatch('changeprofilenumber', { profile_number: this._profile_number });
        }
        break;
      }
      case 'device': {
        this._deviceType = newValue;
        this.info.device.deviceType = this._deviceType ?? undefined;
        this.dispatch('changedevicetype', { device: this._deviceType });
        break;
      }
      case 'username': {
        this._username = newValue;
        this.info.device.user = this._username ?? undefined;
        this.info.device.username = this._username ?? undefined;
        this.dispatch('changeusername', { username: this._username });
        break;
      }
      case 'password': {
        this._password = newValue;
        this.info.device.password = this._password ?? undefined;
        this.dispatch('changepassword', {});
        break;
      }
      case 'iframe': {
        // Was `= true` for every change, so `iframe = false` (which writes "false") and removeAttribute()
        // turned I-frame-only ON instead of off. Applies from the next play() (it's an RTSP URL parameter).
        this._iframe = parseBooleanAttribute(newValue);
        break;
      }
      case 'controls': {
        this._controls = newValue === 'true' || newValue === '';
        if (this.video !== undefined && this.video !== null) {
          (this.video as unknown as { controls: boolean }).controls = this._controls;
        }
        this.applyVideoContainerVisibility();
        break;
      }
      case 'multicast': {
        this._multicast = true;
        break;
      }
      case 'width': {
        this._width = newValue as unknown as number;
        break;
      }
      case 'height': {
        this._height = newValue as unknown as number;
        break;
      }
      case 'mode': {
        this.mode = newValue as string;
        break;
      }
      case 'proxy': {
        this._proxy = newValue;
        break;
      }
      case 'port': {
        this._port = newValue;
        if (!this._android) {
          this._secure = parseInt(newValue as string, 10) === 443;
        }
        this.dispatch('changeport', { port: this._port });
        break;
      }
      case 'secure':
      case 'https': {
        this._secure = newValue === 'true' || newValue === '';
        this.dispatch('changeprotocol', { https: this._secure });
        break;
      }
      case 'statistics': {
        // Must match the sibling boolean-attribute convention (`controls`/`secure`/`network`/
        // `usesubstream`: `newValue === 'true' || newValue === ''`), not treat attribute-absent
        // (`newValue === null` on removal) as "on". `statisticsDiv()`'s off-path calls
        // `this.removeAttribute('statistics')` after tearing down the panel; with the old
        // `newValue !== 'false'` check that removal itself re-fired this case with `newValue =
        // null`, flipped `_statistics` back to `true`, and rebuilt the panel it had just torn
        // down — so a single toggle-off never actually hid it, only a second one did (by then the
        // attribute was already absent, so `removeAttribute()` was a no-op and didn't re-fire).
        this._statistics = newValue === 'true' || newValue === '';
        this.statisticsDiv();
        break;
      }
      case 'network': {
        this._network = newValue === 'true' || newValue === '';
        break;
      }
      case 'shortcuts': {
        this.applyShortcuts(newValue === 'true' || newValue === '');
        break;
      }
      case 'stalltimeout': {
        this.stallDetector.timeout = this.reconnectSetting(newValue ?? 0) * 1000;
        break;
      }
      case 'multiplelisteners': {
        this._multipleListeners = newValue === 'true' || newValue === '';
        break;
      }
      case 'reconnectmaxattempts': {
        this.reconnectPolicy.maxAttempts = this.reconnectSetting(newValue ?? 0);
        break;
      }
      case 'reconnectmaxdelay': {
        this.reconnectPolicy.maxDelay = this.reconnectSetting(newValue ?? DEFAULT_RECONNECT_MAX_DELAY_MS);
        break;
      }
      case 'gmt': {
        let gmtValue: unknown = newValue;
        if (typeof gmtValue === 'string' && (gmtValue === 'null' || gmtValue === 'undefined')) {
          gmtValue = null;
        }
        // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md) --
        // normalize a cleared/absent attribute to the default instead of
        // `null`.
        this.info.device.gmt = this._gmt = (gmtValue === null || gmtValue === undefined) ? 0 : (gmtValue as number);
        this.dispatch('changetimezone', { timezone: this._gmt });
        break;
      }
      case 'grunt': {
        this.info.device.serverType = 'grunt';
        break;
      }
      case 'bestshotfilter': {
        this.setBestshotFilter(newValue as string);
        break;
      }
      case 'type': {
        if (typeof newValue === 'undefined' || typeof newValue !== 'string' || (newValue === 'video' || newValue === 'canvas' || newValue === 'auto') === false) {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:type',
            message: 'invalid input parameter type. you have to set to string of video or canvas for video renderer type.'
          });
        }
        this.info.media.mode = newValue === 'auto' ? null : newValue;
        break;
      }
      case 'usesubstream': {
        if (typeof newValue === 'undefined' || typeof newValue !== 'string' || (newValue === 'true' || newValue === 'false') === false) {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:usesubstream',
            message: 'invalid input parameter type, check your input parameter type, this value need to a boolean type'
          });
        }
        this._usesubstream = newValue === 'true';
        break;
      }
      case 'camchannel': {
        const convertCamChannel = parseInt(newValue as string, 10);
        if (typeof newValue === 'undefined') {
          this._camChannel = null;
        } else if (isNaN(convertCamChannel)) {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:camchannel',
            message: 'invalid input parameter type, check your input parameter type, Only number types are possible.'
          });
        } else {
          this._camChannel = convertCamChannel;
        }
        break;
      }
      case 'profileusage': {
        if (typeof newValue === 'undefined') {
          this._profileUsage = null;
        } else if (newValue !== 'Live' && newValue !== 'Record' && newValue !== 'Network') {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:profileusage',
            message: "invalid input parameter value, check your input parameter type, Only 'Live', 'Record' and 'Network' values are possible."
          });
        } else {
          this._profileUsage = newValue;
        }
        break;
      }
      case 'codec': {
        if (typeof newValue === 'undefined') {
          this._codec = null;
        } else if (!CODEC_NAMES.includes(newValue as string)) {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:codec',
            message: `invalid input parameter value, check your input parameter type, only ${CODEC_NAMES.join(', ')} are possible.`
          });
        } else {
          this._codec = newValue;
        }
        break;
      }
      case 'limitwidth': {
        const convertLimitWidth = parseInt(newValue as string, 10);
        if (typeof newValue === 'undefined') {
          this._limitWidth = null;
        } else if (isNaN(convertLimitWidth)) {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:limitwidth',
            message: 'invalid input parameter type, check your input parameter type, Only number types are possible.'
          });
        } else {
          this._limitWidth = convertLimitWidth;
        }
        break;
      }
      case 'limitheight': {
        const convertLimitHeight = parseInt(newValue as string, 10);
        if (typeof newValue === 'undefined') {
          this._limitHeight = null;
        } else if (isNaN(convertLimitHeight)) {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:limitheight',
            message: 'invalid input parameter type, check your input parameter type, Only number types are possible.'
          });
        } else {
          this._limitHeight = convertLimitHeight;
        }
        break;
      }
      case 'android': {
        // Legacy bug preserved: `newValue` from attributeChangedCallback is
        // always a string (or null), never a real `boolean` — so the
        // `typeof newValue !== 'boolean'` branch below is taken for every
        // non-undefined attribute value, meaning this case always throws
        // when the `android` attribute is actually set/changed via markup.
        if (typeof newValue === 'undefined') {
          this._android = false;
        } else if (typeof newValue !== 'boolean') {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:android',
            message: 'invalid input parameter type, check your input parameter type, Only number types are possible.'
          });
        } else {
          this._android = newValue;
        }
        break;
      }
      case 'debug': {
        if (newValue === null || typeof newValue === 'undefined') {
          this._debug = null;
        } else {
          try {
            this._debug = parseDebugAttribute(newValue);
          } catch (error) {
            throw new RTSPOverWebSocketError({
              channelId: this.channel,
              elementId: this.getAttribute('id') ?? undefined,
              errorCode: fromHex('0x0414'),
              place: 'RTSPOverWebSocket.ts:debug',
              message: (error as Error).message
            });
          }
        }
        this.info.debug = this._debug;
        this.pushDebugConfigToRunningPlayers();
        break;
      }
      case 'audioencodermode': {
        // Selects VideoTagPlayer.ts's G.711/G.726-to-AAC transcoding path --
        // 'wasm' (the existing Emscripten AssemblyTranscoder), 'webcodecs'
        // (the native WebCodecs AudioEncoder alternative), or 'auto' (prefer
        // WebCodecs when supported, falling back to WASM otherwise). See
        // docs/player/05-video-tag-player.md's "Audio encoder
        // selection" entry.
        if (newValue === null || typeof newValue === 'undefined') {
          this._audioEncoderMode = 'auto';
        } else if (newValue !== 'auto' && newValue !== 'wasm' && newValue !== 'webcodecs') {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:audioencodermode',
            message: "invalid input parameter value, check your input parameter type, Only 'auto', 'wasm' and 'webcodecs' values are possible."
          });
        } else {
          this._audioEncoderMode = newValue;
        }
        this.info.audioEncoderMode = this._audioEncoderMode;
        this.pushAudioEncoderModeToRunningPlayers();
        break;
      }
      default:
        console.warn('This attribute name is not allowed on the rtsp-over-websocket tag.');
        break;
    }
    // legacy: `this._updateSunapiManager();` / `this._updateRendering();` are
    // commented out here in the original source — attributeChangedCallback
    // never triggers a re-render; only connectedCallback does.
  }

  connectedCallback(): void {
    this.applyAccessibleName();
    if (this._readyState === RTSPOverWebSocketPlayState.PLAYING) this.startWatch(); // moved within the page
    if (typeof MutationObserver !== 'undefined') {
      this.languageObserver ??= new MutationObserver(() => this.applyLanguage());
      for (const element of [document.documentElement, this]) this.languageObserver.observe(element, { attributes: true, attributeFilter: ['lang'] });
    }
    try {
      // Kick off the AAC audio decoder's classic-script Module load now,
      // well before the RTSP session negotiates codecs and any AAC frame
      // could arrive (audioInit() constructs AACAudioDecoder synchronously —
      // see loadFfmpegAACDecoder()'s doc comment above). Fire-and-forget:
      // a real failure here only matters once AAC audio is actually
      // attempted, where it will surface again via that codec path.
      loadFfmpegAACDecoder().catch((error: unknown) => console.error(error));

      // channel_div/.statistics/.video-container (and the network-state dot,
      // minimap, contextmenu) are all `position: absolute` overlays meant to
      // sit within this element's own box. Without a positioned ancestor
      // here, the browser falls back to the viewport as their containing
      // block, so they render pinned to the page corner instead of over the
      // video. Only set when unset so an explicit inline style from the host
      // page (if any) is not clobbered.
      if (this.style.position === '') {
        this.style.position = 'relative';
      }
      if (this.style.display === '') {
        this.style.display = 'block';
      }
      // rtspOverWebSocketWrapperElement (ensureRTSPOverWebSocketWrapper()) holds
      // this.video *and* every one of the above overlays, and scrolled()/update()
      // apply `transform: translate(...) scale(...)` to that same wrapper for the
      // mouse-wheel digital zoom feature. A CSS transform on an element makes it
      // the containing block for its own `position: absolute` descendants
      // regardless of the transformed element's own `position` value (here,
      // static) -- but it does NOT clip anything by itself. Without `overflow:
      // hidden` here, zooming/panning scales the wrapper (video + overlays
      // together) past this element's own box, painting over whatever sits
      // outside it on the host page instead of staying contained -- reported
      // directly by a consumer as the zoomed video visually growing past its
      // column and the statistics panel jumping to a page corner. Only set when
      // unset, same reasoning as position/display above.
      if (this.style.overflow === '') {
        this.style.overflow = 'hidden';
      }

      if (this.getAttribute('autoplay') !== null) {
        this._autoplay = true;
      }

      if (this.getAttribute('device') !== null) {
        this.info.device.deviceType = this.getAttribute('device') ?? undefined;
      } else {
        this.info.device.deviceType = 'camera';
      }

      if (this.info.device.deviceType === 'camera') {
        this.info.device.cameraIp = this.getAttribute('hostname') !== null ? (this.getAttribute('hostname') as string) : document.location.hostname;
      } else {
      }
      this.info.device.hostname = this.getAttribute('hostname') !== null ? (this.getAttribute('hostname') as string) : document.location.hostname;

      if (this.getAttribute('client') !== null) {
        this.info.device.ClientIPAddress = this.getAttribute('client') as string;
      }

      if (this.getAttribute('username') !== null) {
        this.info.device.username = this.getAttribute('username') as string;
      }

      if (this.getAttribute('password') !== null) {
        this.info.device.password = this.getAttribute('password') as string;
      }

      if (this.getAttribute('profile') !== null) {
        this._profile = this.getAttribute('profile');
      }

      if (this.getAttribute('profile_number') !== null) {
        // Legacy bug preserved: `Number.isInteger(this.getAttribute(...))`
        // is always false because `getAttribute()` returns a string (or
        // null), never a real number — so this branch's `parseInt(...)`
        // assignment can never actually run from connectedCallback
        // (attributeChangedCallback's own 'profile_number' case handles the
        // real parsing separately).
        if (Number.isInteger(this.getAttribute('profile_number') as unknown as number)) {
          this._profile_number = parseInt(this.getAttribute('profile_number') as string, 10);
        }
      }

      if (this.getAttribute('controls') !== null) {
        this._controls = true;
      }

      if (this.getAttribute('multicast') !== null) {
        this._multicast = true;
      }

      if (this.getAttribute('iframe') !== null) {
        this._iframe = parseBooleanAttribute(this.getAttribute('iframe'));
      }

      if (this.getAttribute('secure') !== null) {
        this._secure = this.getAttribute('secure') === 'true' || this.getAttribute('secure') === '';
      }

      if (this.getAttribute('https') !== null) {
        this._secure = this.getAttribute('https') === 'true' || this.getAttribute('https') === '';
      }

      if (this.getAttribute('proxy') !== null) {
        this._proxy = this.getAttribute('proxy');
      }

      if (this.getAttribute('port') !== null) {
        this._port = this.getAttribute('port');
      }

      if (this.getAttribute('channel') === null) {
        this.video.id = 'live' + String(this.info.media.mode) + '1';
        this.info.device.channelId = 0;
      } else {
        this.info.device.channelId = Number(this.getAttribute('channel')) - 1;
      }
      this.video.setAttribute('rtsp-channel-id', String(this.info.device.channelId));

      // Legacy bug preserved (tautology): `getAttribute('width') !== null ||
      // getAttribute('width') !== undefined` — `getAttribute()` never
      // returns `undefined`, so the right operand is always true and the
      // whole condition is always true regardless of whether `width` is set.
      if (this.getAttribute('width') !== null || (this.getAttribute('width') as unknown) !== undefined) {
        (this.video as unknown as { width: unknown }).width = this.getAttribute('width');
      }
      if (this.getAttribute('height') !== null || (this.getAttribute('height') as unknown) !== undefined) {
        (this.video as unknown as { height: unknown }).height = this.getAttribute('height');
      }

      if (this.getAttribute('id') !== null) {
        this.video.id = 'live-' + this.getAttribute('id');
        this.video.setAttribute('rtsp-channel-mapped-id', this.getAttribute('id') as string);
        this.info.media.element = this.getAttribute('id');
      } else {
        console.warn('The rtsp-over-websocket tag does not allow an empty tag id.');
      }

      if (this.getAttribute('mode') !== null) {
        if (this.getAttribute('mode') === 'live') {
          this._playType = RTSPOverWebSocketPlayType.LIVE;
        } else if (this.getAttribute('mode') === 'playback') {
          this._playType = RTSPOverWebSocketPlayType.PLAYBACK;
        } else {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0412'),
            place: 'RTSPOverWebSocket.ts:364',
            message: 'play mode is not defined. please! check your mode attribute on your rtsp-over-websocket element.'
          });
        }
      }

      if (this.getAttribute('statistics') !== null) {
        this._statistics = this.getAttribute('statistics') !== 'false';
        this.statisticsDiv();
      }

      if (this.getAttribute('network') !== null) {
        this._network = this.getAttribute('network') === 'true' || this.getAttribute('network') === '';
      }

      if (this.getAttribute('type') !== null) {
        const typeAttr = this.getAttribute('type');
        if (typeAttr === 'null' || typeAttr === 'undefined' || typeAttr === 'auto') {
          this.info.media.mode = null;
        } else {
          this.info.media.mode = typeAttr;
        }
      }

      if (this.getAttribute('grunt') !== null) {
        this.info.device.serverType = this.getAttribute('grunt') === 'true' || this.getAttribute('grunt') === '' ? 'grunt' : 'camera';
      }

      if (this.getAttribute('android') !== null) {
        this._android = true;
      }

      if (this._controls === true) {
        (this.video as unknown as { controls: boolean }).controls = true;
      }

      // Legacy bug preserved (duplicate clause): `this.info.media.element
      // !== null && this.info.media.element !== null` — both clauses are
      // identical (should have been `!== null && !== undefined`). Since
      // `info.media.element` is `undefined` (not `null`) when the `id`
      // attribute was never set, this condition is STILL always true, so
      // `_updateRendering()` unconditionally runs even without a required
      // `id` attribute (only the `console.warn` above fires in that case).
      if (this.info.media.element !== null && this.info.media.element !== null) {
        if (this._initSunapi) {
          this.updateSunapiManager();
        }
        this.updateRendering();
      }
    } catch (error) {
      console.error('on connectedCallback:', error);
    }
  }

  /**
   * Was missing entirely — the element had no way to notice being removed
   * from the DOM, so a caller that just detaches/discards it (e.g. this
   * repo's own demo's Connect button: `disconnect()` does
   * `playerHost.removeChild(playerEl)` with no `stop()`/`close()` call of
   * its own, relying on this callback for cleanup) left the old instance's
   * WebSocket connection, `MediaSource`/`SourceBuffer`, and RTP processing
   * all still alive in the background — confirmed live as a real bug: a
   * fresh Connect while switching codecs without pressing Stop first left
   * two sessions running concurrently, and the *new* one's video appeared
   * to freeze (RTP still arriving, decode/render not keeping up) once
   * contending with the still-live old one for the same tab's resources.
   * Mirrors the same `stop()`-throws-if-nothing-was-playing guard already
   * used for the analogous case in the `src`-attribute reconnect path
   * above (`stop()` only when there's actually a player to stop; errors
   * caught rather than thrown out of a browser-invoked lifecycle callback).
   *
   * Also removes the `window`/`window.document`-level listeners the
   * constructor and `contextmenuDiv()` register (`boundExitHandler`/
   * `boundDocumentKeyupHandler`/`boundWindowClickHideMenuHandler`) — a
   * second, previously-unfixed leak of the same shape as the one above:
   * those listeners target page-lifetime `EventTarget`s, not this element,
   * so without this they keep this instance (and everything reachable from
   * it — `mediaRouter`, players, buffers) alive for the rest of the page's
   * life even after `stop()` above tears down its actual session, in any
   * app that creates/destroys `<rtsp-over-websocket>` instances repeatedly
   * (e.g. switching a multi-camera dashboard's layout). Safe to call even
   * if `connectedCallback` never ran (`removeEventListener` on a listener
   * that was never added, or already removed, is a silent no-op) and safe
   * to call more than once for the same reason.
   */
  disconnectedCallback(): void {
    this.endWatch();
    this.languageObserver?.disconnect();
    this.setPictureCallback(null);
    this.setAutoProfile(null);
    this.visibilityWatch?.stop();
    this.visibilityWatch = null;
    try {
      this.fisheyeDewarpView?.destroy();
      this.fisheyeDewarpView = null;
      this._fisheyeDewarpMode = 'off';
    } catch (error) {
      console.error('RTSPOverWebSocket: failed to destroy the fisheye dewarp view on disconnectedCallback', error);
    }

    try {
      if (this.player !== undefined && this.player !== null) {
        this.stop();
      }
    } catch (error) {
      console.error('RTSPOverWebSocket: failed to clean up on disconnectedCallback', error);
    }

    try {
      // Newly added alongside `onvifResizeObserver` itself (see its setup
      // comment in `updateRendering()`) -- without this, the observer keeps
      // `rtspOverWebSocketWrapperElement` (and everything reachable from
      // this instance through the closure it was created with) alive for
      // the page's lifetime even after this element is detached, same
      // leak shape as the window/document listeners removed just below.
      this.onvifResizeObserver?.disconnect();
      this.onvifResizeObserver = null;
    } catch (error) {
      console.error('RTSPOverWebSocket: failed to disconnect ONVIF resize observer on disconnectedCallback', error);
    }

    try {
      // Real bug, found live auditing src/player for memory leaks:
      // `updateMetaImage()` only ever revokes the *previous* meta-image Blob URL when a *new* one
      // arrives, so the final one from a given session was never revoked -- a Blob URL survives
      // its referencing `<img>` element's own removal/GC (per spec, only `revokeObjectURL()` or
      // document unload actually frees it), so a page that dynamically adds/removes
      // `<rtsp-over-websocket>` elements (a multi-camera dashboard, say) leaked one Blob per
      // element every time meta-image was ever used in that element's session.
      const imgElement = this.querySelector('#metaimage_img_' + this.id) as HTMLImageElement | null;
      if (imgElement && imgElement.src) {
        window.URL.revokeObjectURL(imgElement.src);
      }
    } catch (error) {
      console.error('RTSPOverWebSocket: failed to revoke meta-image Blob URL on disconnectedCallback', error);
    }

    try {
      if (typeof window !== 'undefined' && window.document.removeEventListener) {
        window.document.removeEventListener('webkitfullscreenchange', this.boundExitHandler, false);
        window.document.removeEventListener('mozfullscreenchange', this.boundExitHandler, false);
        window.document.removeEventListener('fullscreenchange', this.boundExitHandler, false);
        window.document.removeEventListener('MSFullscreenChange', this.boundExitHandler, false);
        if (this.boundDocumentKeyupHandler !== null) {
          window.document.removeEventListener('keyup', this.boundDocumentKeyupHandler, false);
        }
        if (this.boundWindowClickHideMenuHandler !== null) {
          window.removeEventListener('click', this.boundWindowClickHideMenuHandler);
        }
      }
    } catch (error) {
      console.error('RTSPOverWebSocket: failed to remove window/document listeners on disconnectedCallback', error);
    }
  }

  // ================= private DOM/geometry helper methods =================
  // (legacy Symbol-keyed methods, ported as plain TS `private` methods)

  private setBestshotFilter(value: string | number): void {
    const temp = typeof value === 'string' ? value.toLowerCase() : value;

    switch (temp) {
      case 'Person':
      case 'person':
      case 0:
        this._bestshotFilter = RTSPOverWebSocketBestshotFilter.Person;
        break;
      case 'Face':
      case 'face':
      case 1:
        this._bestshotFilter = RTSPOverWebSocketBestshotFilter.Face;
        break;
      case 'FaceRecognition':
      case 'facerecognition':
      case 2:
        this._bestshotFilter = RTSPOverWebSocketBestshotFilter.FaceRecognition;
        break;
      case 'Vehicle':
      case 'vehicle':
      case 3:
        this._bestshotFilter = RTSPOverWebSocketBestshotFilter.Vehicle;
        break;
      case 'LicensePlate':
      case 'licenseplate':
      case 4:
        this._bestshotFilter = RTSPOverWebSocketBestshotFilter.LicensePlate;
        break;
      default:
        this._bestshotFilter = null;
        break;
    }
    this.dispatch('changebestshotfilter', { bestshotfilter: this._bestshotFilter });
  }

  /** the binary Great Common Divisor calculator */
  private gcd(u: number, v: number): number {
    if (u === v) return u;
    if (u === 0) return v;
    if (v === 0) return u;

    if (~u & 1) {
      if (v & 1) return this.gcd(u >> 1, v);
      else return this.gcd(u >> 1, v >> 1) << 1;
    }

    if (~v & 1) return this.gcd(u, v >> 1);
    if (u > v) return this.gcd((u - v) >> 1, v);
    return this.gcd((v - u) >> 1, u);
  }

  /** returns an array with the ratio */
  private ratio(w: number, h: number): [number, number] {
    const d = this.gcd(w, h);
    return [w / d, h / d];
  }

  private getElementCSSSize(element: HTMLElement): { width: number; height: number } {
    return { width: element.offsetWidth, height: element.offsetHeight };
  }

  private fitAxis(width: number, height: number): 0 | 1 {
    if (this.getElementCSSSize(this).width / width > this.getElementCSSSize(this).height / height) {
      return 1;
    }
    return 0;
  }

  private getPosition(event: MouseEvent): { x: number | null; y: number | null } {
    const size = this.getElementCSSSize(this);
    const rect = this.getBoundingClientRect();
    let width: number;
    let height: number;
    const mode = this.video instanceof HTMLVideoElement;

    if (mode) {
      width = (this.video as unknown as HTMLVideoElement).videoWidth;
      height = (this.video as unknown as HTMLVideoElement).videoHeight;
    } else {
      width = Number(this.width);
      height = Number(this.height);
    }

    const realX = (size.height * width) / height;
    const realY = (size.width * height) / width;
    const position: { x: number | null; y: number | null } = { x: null, y: null };

    if (this.fitAxis(width, height)) {
      const gap = size.width - realX;
      const scaleX = width / size.width;
      const scaleY = height / size.height;
      let x = ((event.clientX - rect.left) * scaleX - 0.5) | 0;
      const y = ((event.clientY - rect.top) * scaleY + 0.5) | 0;

      if (x < Math.round(width / 2)) {
        x -= Math.floor(Math.floor(gap / 2) * scaleX - 0.5);
      } else {
        x += Math.round(Math.round(gap / 2) * scaleX + 0.5);
      }

      if (x >= 0 && x <= width) {
        position.x = x;
        position.y = y;
      }
    } else {
      const gap = size.height - realY;
      const scaleX = width / size.width;
      const scaleY = height / size.height;
      const x = ((event.clientX - rect.left) * scaleX - 0.5) | 0;
      let y = ((event.clientY - rect.top) * scaleY + 1) | 0;

      if (y < Math.round(height / 2)) {
        y -= Math.floor(Math.floor(gap / 2) * scaleY - 0.5);
      } else {
        y += Math.round(Math.round(gap / 2) * scaleY + 1);
      }

      if (y >= 0 && y <= height) {
        position.x = x;
        position.y = y;
      }
    }

    return position;
  }

  private handleMouseMove(event: MouseEvent): void {
    const position = this.getPosition(event);
    if (this.positionElement && position.x !== null && position.y !== null) {
      this.positionElement.textContent = '(' + Math.round(position.x) + ', ' + Math.round(position.y) + ')';
    }
  }

  private handleClick(event: MouseEvent): void {
    const position = this.getPosition(event);
    if (this.positionElement && position.x !== null && position.y !== null) {
      this.positionElement.textContent = '(' + Math.round(position.x) + ', ' + Math.round(position.y) + ')';

      if (this.playType === RTSPOverWebSocketPlayType.PLAYBACK && this.readyState === RTSPOverWebSocketPlayState.PLAYING) {
        this._clickCount++;
      }
    }
  }

  scrolled(event: WheelEvent & { delta?: number }, _position?: { x: number; y: number }): void {
    if (event.type === 'mousewheel') {
      const pos = this.pos as { x: number; y: number };
      const zoomPoint = this.zoom_point as { x: number; y: number };
      const zoomTarget = this.zoom_target as { x: number; y: number };

      // Anchor point and clamp bounds must both be expressed in this
      // element's own untransformed coordinate space -- the space `pos`
      // translates in, since the wrapper fills this element exactly
      // (width/height: 100%, transform-origin: 0 0).
      //
      // Legacy computed `event.pageX - wrapper.offsetLeft`, which is wrong on
      // both terms: `offsetLeft` is measured from `offsetParent`, and this
      // element is that offsetParent (connectedCallback sets `position:
      // relative`), so it is ~0 rather than the wrapper's page offset --
      // leaving a document-space `pageX` as the "local" anchor. The zoom then
      // pivots around a point off by this element's own page offset (and by
      // the page's scroll position), which is why the anchor appeared to move
      // with the element's size/ratio/placement rather than staying under the
      // cursor. `getBoundingClientRect()` on *this* element is the right
      // reference: a transform on a descendant never changes an ancestor's
      // own box, so this stays stable no matter how far the wrapper is
      // currently scaled/panned.
      const box = this.getBoundingClientRect();
      zoomPoint.x = event.clientX - box.left;
      zoomPoint.y = event.clientY - box.top;

      // Same box drives the pan clamps below. `this.size` was seeded once in
      // updateRendering() from the `width`/`height` *attributes*, whose value
      // is the raw attribute string -- so a consumer writing `width="640px"`
      // (or sizing the element from CSS, as any responsive page does) left
      // `Number(size.w)` as NaN, making both lower clamps dead comparisons.
      // Only `pos > 0` survived, so zooming back out to scale 1 kept whatever
      // negative translate the last anchor produced and the video never
      // returned to filling its box. Re-read live here (it also tracks
      // layout/aspect-ratio changes, which a once-at-attach snapshot cannot)
      // and keep the field in sync for anything else reading it.
      const boxWidth = box.width;
      const boxHeight = box.height;
      this.size = { w: boxWidth, h: boxHeight };

      event.preventDefault();
      let delta = event.delta ?? (event as unknown as { wheelDelta?: number }).wheelDelta;
      if (delta === undefined) {
        // we are on firefox
        delta = (event as unknown as { detail?: number }).detail;
      }
      delta = Math.max(-1, Math.min(1, delta as number));

      zoomTarget.x = (zoomPoint.x - pos.x) / (this.scale as number);
      zoomTarget.y = (zoomPoint.y - pos.y) / (this.scale as number);

      this.scale = (this.scale as number) + delta * 0.5 * (this.scale as number);
      this.scale = Math.max(1, Math.min(this.max_scale, this.scale));

      pos.x = -zoomTarget.x * this.scale + zoomPoint.x;
      pos.y = -zoomTarget.y * this.scale + zoomPoint.y;

      // Keep the scaled content covering the box: never let its top/left edge
      // move inside the box (first/third), never let its bottom/right edge
      // move inside it either (second/fourth). At scale 1 the two together
      // pin pos to exactly (0, 0) -- which is what restores the full video
      // once the user zooms all the way back out.
      if (pos.x > 0) pos.x = 0;
      if (pos.x + boxWidth * this.scale < boxWidth) pos.x = -boxWidth * (this.scale - 1);
      if (pos.y > 0) pos.y = 0;
      if (pos.y + boxHeight * this.scale < boxHeight) pos.y = -boxHeight * (this.scale - 1);

      this.update();
    }
  }

  update(): void {
    const rtspOverWebSocketWrapperElement = this.rtspOverWebSocketWrapperElement as HTMLElement;
    const pos = this.pos as { x: number; y: number };
    rtspOverWebSocketWrapperElement.style.transform = `translate(${pos.x}px,${pos.y}px) scale(${this.scale},${this.scale})`;
  }

  private handleMouseWheel(event: WheelEvent): void {
    const position = this.getPosition(event);
    if (this.positionElement && position.x !== null && position.y !== null) {
      this.positionElement.textContent = '(' + Math.round(position.x) + ', ' + Math.round(position.y) + ')';
      if ((this.playType === RTSPOverWebSocketPlayType.LIVE || this.playType === RTSPOverWebSocketPlayType.PLAYBACK) && this.readyState === RTSPOverWebSocketPlayState.PLAYING) {
        this.scrolled(event as WheelEvent & { delta?: number }, position as { x: number; y: number });
      }
    }
  }

  private handleDoubleClick(event: MouseEvent): void {
    const position = this.getPosition(event);
    if (this.positionElement && position.x !== null && position.y !== null) {
      this.positionElement.textContent = '(' + Math.round(position.x) + ', ' + Math.round(position.y) + ')';
      if (this.playType === RTSPOverWebSocketPlayType.PLAYBACK && this.readyState === RTSPOverWebSocketPlayState.PLAYING) {
        let direction: number;
        const margin = 0;
        this._clickCount = this._clickCount === 0 || this._clickCount === 2 ? 1 : this._clickCount;

        if (position.x <= Number(this.width) / 2 - margin) {
          (this.rewindSpanElement as HTMLElement).innerHTML = translate(this, '{n} seconds', { n: 10 * this._clickCount });
          (this.rewindElement as HTMLElement).classList.add('animate-in');
          direction = -1;
        } else if (position.x > Number(this.width) / 2 + margin) {
          (this.forwardSpanElement as HTMLElement).innerHTML = translate(this, '{n} seconds', { n: 10 * this._clickCount });
          (this.forwardElement as HTMLElement).classList.add('animate-in');
          direction = 1;
        } else {
          direction = 0;
        }

        // `seekingTime` is now unconditionally normalized to true UTC at
        // the setter (see MEMORY.md) -- this must compute a genuine true-UTC
        // target itself, not a local-wall-clock-labeled string. Previously
        // this shifted `_localTimestamp` (already local wall clock) forward
        // by `GMT` *again* plus the click delta; that double-shift is
        // exactly what the old setter's "store verbatim, interpret per
        // device type" contract silently absorbed. Now: `_currentTimestamp`
        // (already true UTC) plus only the click delta -- `GMT` no longer
        // has any part in this computation, so there's nothing left to
        // guard here.
        if (direction !== 0) {
          const delta = 10 * 1000 * direction * this._clickCount;
          this.seekingTime = new Date(new Date(this._currentTimestamp as string).getTime() + delta).toISOString();
        }

        this._clickCount = 0;
      }
    }
  }

  private updateMinimap(): void {
    let data: { mode: string; target: Element | null | string; interval?: number };
    if (this.minimap && this._readyState === RTSPOverWebSocketPlayState.PLAYING) {
      let minimapElement = this.querySelector('#minimap_' + this.id);
      const styleHeight = Math.floor((Number(this.height) * 150) / Number(this.width));
      if (!this.checkStyle('.minimap')) {
        this.appendStyle(panelStyles.minimapStyle(styleHeight));
      }

      if (minimapElement === null) {
        const element = document.createElement('canvas');
        element.id = 'minimap_' + this.id;
        element.setAttribute('width', '150');
        element.setAttribute('height', String(styleHeight));
        element.classList.add('minimap');
        this.appendChild(element);
        minimapElement = element;
      }

      data = { mode: 'on', target: this.querySelector('#minimap_' + this.id), interval: 1000 };
    } else {
      const minimapElement = this.querySelector('#minimap_' + this.id);
      if (minimapElement !== null && this._readyState !== RTSPOverWebSocketPlayState.PAUSED) {
        this.removeChild(minimapElement);
        this.minimapElement = null;
        this.removeStyle('.minimap');
      }
      data = { mode: 'off', target: '' };
    }
    this.info.media.requestInfo.data = data;
    this.info.media.requestInfo.cmd = 'minimap';
    (this.player as StreamPlayer).control(this.info);
  }

  /**
   * Legacy bug preserved: this method's entire tail (everything after
   * building the actual metaImage DOM element) is a copy-paste of
   * `updateMinimap()` — it queries `#minimap_<id>` (not `#metaimage_<id>`)
   * for both the removal branch and the final command `target`, and always
   * sends `cmd: 'minimap'` to the player regardless of this being a meta
   * image update. Reproduced exactly, including the duplicated (and
   * therefore permanently-unreachable-as-unprefixed) `@keyframes fadeOut`
   * check: both the "@-webkit-keyframes fadeOut" and "@keyframes fadeOut"
   * `checkStyle` branches append the SAME webkit-prefixed text, so the
   * unprefixed `@keyframes fadeOut` rule is never actually defined.
   */
  private updateMetaImage(metaImage: RTSPOverWebSocketMetaImageEvent): void {
    let data: { mode: string; target: Element | null | string; interval?: number };
    if (metaImage && this._readyState === RTSPOverWebSocketPlayState.PLAYING) {
      const urlCreator = window.URL;
      const imgElement = this.querySelector('#metaimage_img_' + this.id) as HTMLImageElement | null;
      if (imgElement) {
        urlCreator.revokeObjectURL(imgElement.src);
        (imgElement.parentElement as HTMLElement).removeChild(imgElement);
      }

      const metaImageElement = this.querySelector('#metaimage_' + this.id);

      let styleWidth: number;
      let styleHeight: number;
      if (metaImage.width > metaImage.height) {
        styleWidth = 150;
        styleHeight = Math.floor((metaImage.height * 150) / metaImage.width);
      } else {
        styleWidth = Math.floor((metaImage.width * 150) / metaImage.height);
        styleHeight = 150;
      }

      if (this.checkStyle('.metaImage')) {
        this.removeStyle('.metaImage');
      }

      if (metaImageElement !== null) {
        (metaImageElement.parentElement as HTMLElement).removeChild(metaImageElement);
      }

      if (!this.checkStyle('@-webkit-keyframes fadeOut')) {
        this.appendStyle(panelStyles.FADE_OUT_KEYFRAMES_WEBKIT);
      }
      if (!this.checkStyle('@keyframes fadeOut')) {
        this.appendStyle(panelStyles.FADE_OUT_KEYFRAMES_WEBKIT);
      }
      if (!this.checkStyle('.fadeOut')) {
        this.appendStyle(panelStyles.FADE_OUT_STYLE);
      }

      this.appendStyle(panelStyles.metaImageStyle(styleWidth, styleHeight));

      const element = document.createElement('div');
      element.id = 'metaimage_' + this.id;
      element.classList.add('metaImage');
      element.classList.add('fadeOut');

      const imageElement = document.createElement('img');
      imageElement.id = 'metaimage_img_' + this.id;
      imageElement.width = styleWidth;
      imageElement.height = styleHeight;

      const blobSupported = new Blob(['ä']).size === 2;
      if (blobSupported) {
        const blob = new Blob([metaImage.imageData as BlobPart], { type: 'image/jpeg' });
        const imageUrl = urlCreator.createObjectURL(blob);
        imageElement.src = imageUrl;
        element.appendChild(imageElement);
        this.appendChild(element);
      }

      data = { mode: 'on', target: this.querySelector('#minimap_' + this.id), interval: 1000 };
    } else {
      const minimapElement = this.querySelector('#minimap_' + this.id);
      if (minimapElement !== null && this._readyState !== RTSPOverWebSocketPlayState.PAUSED) {
        this.removeChild(minimapElement);
        this.minimapElement = null;
        this.removeStyle('.minimap');
      }
      data = { mode: 'off', target: '' };
    }
    this.info.media.requestInfo.data = data;
    this.info.media.requestInfo.cmd = 'minimap';
    (this.player as StreamPlayer).control(this.info);
  }

  // ================= properties (accessors) =================

  get playType(): (typeof RTSPOverWebSocketPlayType)[keyof typeof RTSPOverWebSocketPlayType] | null {
    return this._playType;
  }
  set playType(v: (typeof RTSPOverWebSocketPlayType)[keyof typeof RTSPOverWebSocketPlayType]) {
    if (typeof v !== 'number') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:startTime',
        message: 'invalid input parameter type, check your input parameter type'
      });
    }

    if (v === RTSPOverWebSocketPlayType.LIVE) {
      if (this._playType === RTSPOverWebSocketPlayType.INSTANTPLAYBACK) {
        this.resume();
      }
    }

    if (v === RTSPOverWebSocketPlayType.INSTANTPLAYBACK) {
      this._oldPlayType = this._playType;
      if (this.isplay) {
        this.pause();
      }
      this.info.media.requestInfo.cmd = 'init';
      this.info.media.type = 'instantplayback';
      (this.player as StreamPlayer).control(this.info);
    }
    this._playType = v;
  }

  get mode(): string {
    if (this.playType === RTSPOverWebSocketPlayType.LIVE || this.playType === null) {
      this.playType = RTSPOverWebSocketPlayType.LIVE;
      return 'live';
    } else if (this.playType === RTSPOverWebSocketPlayType.PLAYBACK) {
      return 'playback';
    } else if (this.playType === RTSPOverWebSocketPlayType.BACKUP) {
      return 'backup';
    } else if (this.playType === RTSPOverWebSocketPlayType.INSTANTPLAYBACK) {
      return 'instantplayback';
    } else {
      this.playType = RTSPOverWebSocketPlayType.LIVE;
      return 'live';
    }
  }
  set mode(v: string) {
    if (typeof v !== 'string') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:mode',
        message: 'invalid input parameter type, check your input parameter type'
      });
    }

    if (v === 'live') {
      this.playType = RTSPOverWebSocketPlayType.LIVE;
    } else if (v === 'playback') {
      this.playType = RTSPOverWebSocketPlayType.PLAYBACK;
    } else if (v === 'backup') {
      this.playType = RTSPOverWebSocketPlayType.BACKUP;
    } else if (v === 'instantplayback') {
      this.playType = RTSPOverWebSocketPlayType.INSTANTPLAYBACK;
    } else {
      this.playType = RTSPOverWebSocketPlayType.LIVE;
    }
  }

  get sessionKey(): string | null {
    return this._sessionKey;
  }
  set sessionKey(v: string | null) {
    this._sessionKey = v;
  }

  /**
   * Overrides how `StreamPlayer`/`RtspClient` open the RTSP-over-WebSocket
   * streaming connection (`wss://<host>/StreamingServer`) — a plain
   * settable property (same pattern as `sunapiClient` just below) rather
   * than a constructor argument, since this element already builds
   * `StreamPlayer` internally in `play()`. Threaded straight through to
   * `StreamPlayer`'s own `transportFactory` constructor parameter, which
   * already existed for this purpose; nothing about the RTSP/RTP framing
   * `Transport` does changes — only where its underlying `WebSocketLike`
   * comes from. `undefined` (the default) keeps the current behavior: a
   * plain browser `new WebSocket(...)`, still subject to the browser's own
   * TLS certificate validation for `wss:`.
   */
  get transportFactory(): TransportFactory | undefined {
    return this._transportFactory;
  }
  set transportFactory(v: TransportFactory | undefined) {
    this._transportFactory = v;
  }

  get sunapiClient(): SunapiClientLike | null {
    return this._sunapiMng.getSunapiClient() as unknown as SunapiClientLike | null;
  }
  set sunapiClient(v: SunapiClientLike | null | undefined) {
    if (typeof v === 'undefined' || v === null) {
      this._sunapiMng.dettach();
      return;
    }

    this._sunapiMng.attach(v as unknown as Parameters<SunapiManager['attach']>[0]);
    if (this.info.device.ClientIPAddress === '127.0.0.1') {
      this.getClientIp();
    }

    // play() only ever constructs `this.player` once per element lifetime
    // (`if (this.player === undefined || this.player === null)` — never
    // reset back to null anywhere else in this file) and bakes in whatever
    // sunapiClient was attached *at that moment*. A no-op here for the
    // common case (sunapiClient attached before the first play(), e.g.
    // react/Player.tsx's useSunapi flow — `this.player` is still null so
    // there's nothing to discard) — but if play() already ran once (e.g. a
    // raw/unauthenticated attempt that got challenged, then credentials
    // arrived and produced this sunapiClient), the *next* play() would
    // otherwise keep reusing that stale player, which was built with no
    // sunapiClient — so it answers the RTSP digest challenge without one
    // regardless of this attach, and the caller sees the exact same 401
    // again despite a successful SUNAPI login. Discarding it here makes the
    // next play() rebuild one with *this* client instead.
    if (this.player !== undefined && this.player !== null) {
      try {
        this.stop();
      } catch (error) {
        // Already stopped/torn down — fine, just discard the stale
        // reference below either way.
      }
      this.player = null;
    }
  }

  /**
   * Normalizes any accepted `startTime`/`endTime`/`seekingTime` input to a
   * canonical true-UTC ISO string, so every internal consumer of these
   * three properties can treat them uniformly (see MEMORY.md). Two input
   * shapes are accepted:
   * - Explicit timezone designator (`Z` or `±HH:MM`/`±HHMM`): trusted as-is
   *   via standard ISO parsing — the string already unambiguously names an
   *   instant, `GMT` plays no part.
   * - Naive (no designator): treated as local wall-clock digits in the
   *   `GMT` zone and converted to true UTC by subtracting `GMT` hours.
   */
  private normalizeTimeInputToUtcIso(v: string): string {
    const hasDesignator = /(Z|[+-]\d{2}:?\d{2})$/i.test(v);
    const parsed = hasDesignator ? new Date(v) : new Date(v + 'Z');
    if (isNaN(parsed.getTime())) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:normalizeTimeInputToUtcIso',
        message: 'Invalid input parameter type, check input time format.\r\nYou have to input ISO time format like YYYY-MM-DDTHH:mm:ss.SSSZ.'
      });
    }
    return hasDesignator ? parsed.toISOString() : new Date(parsed.getTime() - this.GMT * 3600 * 1000).toISOString();
  }

  get startTime(): string | null | undefined {
    return this._startTime;
  }
  // Real bug fix (found live): unlike endTime right below (which has always
  // accepted `null`, for exactly this "reset after stop" use case), this
  // setter never allowed `null` at all -- `typeof null !== 'string'` threw
  // unconditionally. videoControl.ts's onstatechange() STOPPED branch
  // (`player.startTime = null`, resetting a finished playback's stale
  // range) hit this on every stop, and since that setter call happens
  // synchronously inside a dispatchEvent chain invoked from
  // connectionCbFunc(), the thrown error unwound all the way back up
  // through it -- aborting connectionCbFunc() before it ever reached its
  // own responseDisconnectCallback firing, which is what calls
  // StreamPlayer.close()'s Disconnect callback, which is what calls
  // mediaRouter.terminate() (VideoTagPlayer.close(), which actually pauses
  // the <video> tag and clears MSE). Net effect: clicking Stop sent a real
  // TEARDOWN and got a real response, but the local <video> element was
  // never told to stop, so it kept looping whatever was left in its
  // buffered range. Found via a console trace the user added at
  // connectionCbFunc()'s own catch block.
  set startTime(v: string | null) {
    if (typeof v !== 'string' && v !== null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:startTime',
        message: 'invalid input parameter type, check your input parameter type'
      });
    }

    // Broadened (see MEMORY.md) to also accept a naive form (no trailing
    // designator) and an explicit `±HH:MM`/`±HHMM` offset, not just `Z` --
    // `normalizeTimeInputToUtcIso()` below decides how each is handled.
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})?$/i.test(v as string) && v !== null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:startTime',
        message: 'Invalid input parameter type, check input time format.\r\nYou have to input ISO time format like YYYY-MM-DDTHH:mm:ss.SSSZ.'
      });
    }
    this._startTime = v === null ? null : this.normalizeTimeInputToUtcIso(v);
    this._currentTimestamp = this._startTime;
    // Real bug fix (found live, reported by the user): `generateRTSPURL()`'s camera
    // `playback` branch prioritizes `_localTimestamp` (an already-flowing stream's *current*
    // position) over `startTime` on purpose, so pause/resume/speed changes keep resuming
    // where playback actually is. But `_localTimestamp` used to only get cleared by `stop()`
    // or the `GMT` setter -- an explicit new `startTime` assignment (e.g. selecting a
    // different event on the timeline while a stream is already playing) left the *previous*
    // stream's stale `_localTimestamp` in place, so the next `play()`/`generateRTSPURL()`
    // call silently ignored the new `startTime` and kept resuming the old position instead.
    // `seekingTime` never had this problem -- it unconditionally overrides `strStart` after
    // the `_localTimestamp` check, regardless of priority. Clearing `_localTimestamp` here
    // makes an explicit `startTime` assignment win the same way, without touching the
    // pause/resume/speed path (which reads `_localTimestamp` directly and never goes through
    // this setter).
    this._localTimestamp = null;
  }

  get endTime(): string | null | undefined {
    return this._endTime;
  }
  set endTime(v: string | null) {
    if (typeof v !== 'string' && v !== null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:endTime',
        message: 'invalid input parameter type, check your input parameter type'
      });
    }
    // Broadened (see MEMORY.md) to also accept a naive form (no trailing
    // designator) and an explicit `±HH:MM`/`±HHMM` offset, not just `Z` --
    // `normalizeTimeInputToUtcIso()` decides how each is handled.
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})?$/i.test(v as string) && v !== null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:endTime',
        message: 'Invalid input parameter type, check input time format.\r\nYou have to input ISO time format like YYYY-MM-DDTHH:mm:ss.SSSZ.'
      });
    }
    this._endTime = v === null ? null : this.normalizeTimeInputToUtcIso(v);
  }

  get seekingTime(): string | null | undefined {
    return this._seekingTime;
  }
  set seekingTime(v: string) {
    if (typeof v !== 'string') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:seekingTime',
        message: 'invalid input parameter type'
      });
    }

    // Legacy bug preserved (operator precedence): `!this._playType ===
    // RTSPOverWebSocketPlayType.INSTANTPLAYBACK` evaluates as `(!this._playType) ===
    // RTSPOverWebSocketPlayType.INSTANTPLAYBACK` — always `false` (a boolean can never
    // equal `3`) — so the ISO-date-format validation below never actually
    // runs, regardless of playType.
    // Broadened (see MEMORY.md) to also accept a naive form (no trailing
    // designator) and an explicit `±HH:MM`/`±HHMM` offset, not just `Z` --
    // `normalizeTimeInputToUtcIso()` decides how each is handled. (This
    // validation branch itself never actually runs -- legacy operator-
    // precedence bug preserved above, unchanged.)
    if (!(this._playType as unknown as boolean) === (RTSPOverWebSocketPlayType.INSTANTPLAYBACK as unknown as boolean)) {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})?$/i.test(v)) {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x0414'),
          place: 'RTSPOverWebSocket.ts:seekingTime',
          message: 'Invalid input parameter type, check input time format.\r\nYou have to input ISO time format like YYYY-MM-DDTHH:mm:ss.SSSZ.'
        });
      }
    }
    this._seekingTime = this.normalizeTimeInputToUtcIso(v);
    if ((this.isplay && this._seekingTime !== null && this._seekingTime !== undefined) || (this._playType === RTSPOverWebSocketPlayType.INSTANTPLAYBACK && this._seekingTime !== null && this._seekingTime !== undefined)) {
      this.seeking();
    }
  }

  get overlappedId(): string | null | undefined {
    return this._overlappedId;
  }
  set overlappedId(v: string | null) {
    this._overlappedId = v;
  }

  get currentTimestamp(): string | null {
    return this._currentTimestamp;
  }

  get localTimestamp(): string | null {
    return this._localTimestamp;
  }

  get client(): string | undefined {
    return this.info.device.ClientIPAddress;
  }
  set client(v: string) {
    if (typeof v !== 'string') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0413'),
        place: 'RTSPOverWebSocket.ts:client',
        message: 'invalid client ip address. you have to string type value of your client.'
      });
    }
    this.setAttribute('client', v);
  }

  get hostname(): string | null {
    return this._hostname;
  }
  set hostname(v: string) {
    this.setAttribute('hostname', v);
  }

  get port(): string | null {
    return this._port;
  }
  set port(v: string) {
    this.setAttribute('port', v);
  }

  get channel(): number {
    return (this._channel as number) + 1;
  }
  set channel(v: number | string | null) {
    if (!Number.isInteger(v) && (v === null || v === 'null')) {
      this.setAttribute('channel', null as unknown as string);
      return;
    }
    if (parseInt(v as string, 10) < 1) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0413'),
        place: 'RTSPOverWebSocket.ts:channel',
        message: 'invalid channel number. set to least over 1 the number of channel of NVR or camera.'
      });
    }
    this.setAttribute('channel', String(v));
  }

  get profile(): string | null {
    return this._profile;
  }
  set profile(v: string) {
    this.setAttribute('profile', v);
  }

  get profile_number(): number | null {
    return this._profile_number;
  }
  set profile_number(v: number) {
    this.setAttribute('profile_number', String(v));
  }

  get device(): string | null {
    return this._deviceType;
  }
  set device(v: string) {
    this.setAttribute('device', v);
  }

  get username(): string | null {
    return this._username;
  }
  set username(v: string) {
    this.setAttribute('username', v);
  }

  get password(): string | null {
    return this._password;
  }
  set password(v: string) {
    console.warn('This attribute is not safety. you would be recommand to use the sunapi client for your device safety.');
    this.setAttribute('password', v);
  }

  get iframe(): boolean {
    return this._iframe;
  }
  set iframe(v: boolean) {
    this.setAttribute('iframe', String(v));
  }

  get controls(): boolean {
    return this._controls;
  }
  set controls(v: boolean) {
    this.setAttribute('controls', String(v));
  }

  get multicast(): boolean {
    return this._multicast;
  }
  set multicast(v: boolean) {
    this.setAttribute('multicast', String(v));
  }

  get width(): number | string {
    return this._width;
  }
  set width(v: number | string) {
    this.setAttribute('width', String(v));
  }

  get height(): number | string {
    return this._height;
  }
  set height(v: number | string) {
    this.setAttribute('height', String(v));
  }

  get isplay(): boolean {
    return this.isPlaySymbol();
  }

  get ismute(): boolean {
    return this.isMute();
  }

  get readyState(): (typeof RTSPOverWebSocketPlayState)[keyof typeof RTSPOverWebSocketPlayState] {
    return this._readyState;
  }

  get playSpeed(): number {
    return this._playSpeed.value;
  }
  set playSpeed(v: number | string) {
    this._playSpeed = this.resolvePlaySpeedEntry(v);

    if (this.isplay) {
      this.speed();
    }
  }

  /** Numeric-value -> named-speed-entry lookup, shared by the `playSpeed`
   *  setter above (a user/app-requested speed, which also re-sends the
   *  request via `speed()`) and `onRTSPOverWebSocketError()`'s `'0x0000'`
   *  case (a device-reported *correction* of an already-sent request's
   *  actual applied Scale, which must NOT re-send -- that would just
   *  request/response loop). Extracted verbatim from the original inline
   *  `switch`, legacy truncation quirks included unchanged. */
  private resolvePlaySpeedEntry(v: number | string): RTSPOverWebSocketPlaySpeedEntry {
    switch (Number(v)) {
      case RTSPOverWebSocketPlaySpeed.speed_0_125x.value:
        return { value: 0.12, name: RTSPOverWebSocketPlaySpeed.speed_0_125x.name };
      case RTSPOverWebSocketPlaySpeed.speed_0_25x.value:
        return RTSPOverWebSocketPlaySpeed.speed_0_25x;
      case RTSPOverWebSocketPlaySpeed.speed_0_50x.value:
        return RTSPOverWebSocketPlaySpeed.speed_0_50x;
      case RTSPOverWebSocketPlaySpeed.speed_0_75x.value:
        return RTSPOverWebSocketPlaySpeed.speed_0_75x;
      case RTSPOverWebSocketPlaySpeed.speed_0_0x.value:
        return RTSPOverWebSocketPlaySpeed.speed_0_0x;
      case RTSPOverWebSocketPlaySpeed.speed_1x.value:
        return RTSPOverWebSocketPlaySpeed.speed_1x;
      case RTSPOverWebSocketPlaySpeed.speed_2x.value:
        return RTSPOverWebSocketPlaySpeed.speed_2x;
      case RTSPOverWebSocketPlaySpeed.speed_4x.value:
        return RTSPOverWebSocketPlaySpeed.speed_4x;
      case RTSPOverWebSocketPlaySpeed.speed_8x.value:
        return RTSPOverWebSocketPlaySpeed.speed_8x;
      case RTSPOverWebSocketPlaySpeed.speed_16x.value:
        return RTSPOverWebSocketPlaySpeed.speed_16x;
      case RTSPOverWebSocketPlaySpeed.speed_32x.value:
        return RTSPOverWebSocketPlaySpeed.speed_32x;
      case RTSPOverWebSocketPlaySpeed.speed_64x.value:
        return RTSPOverWebSocketPlaySpeed.speed_64x;
      case RTSPOverWebSocketPlaySpeed.speed_128x.value:
        return RTSPOverWebSocketPlaySpeed.speed_128x;
      case RTSPOverWebSocketPlaySpeed.speed_256x.value:
        return RTSPOverWebSocketPlaySpeed.speed_256x;
      // Legacy bug preserved: -0.125x's negative counterpart is truncated to
      // -0.12 here (same 0.125 -> 0.12 typo as the positive case above), a
      // real ~4% speed discrepancy from the named "-0.125x" preset.
      case RTSPOverWebSocketPlaySpeed.seek_0_125x.value:
        return { value: -0.12, name: RTSPOverWebSocketPlaySpeed.seek_0_125x.name };
      case RTSPOverWebSocketPlaySpeed.seek_0_25x.value:
        return RTSPOverWebSocketPlaySpeed.seek_0_25x;
      case RTSPOverWebSocketPlaySpeed.seek_0_50x.value:
        return RTSPOverWebSocketPlaySpeed.seek_0_50x;
      case RTSPOverWebSocketPlaySpeed.seek_0_75x.value:
        return RTSPOverWebSocketPlaySpeed.seek_0_75x;
      case RTSPOverWebSocketPlaySpeed.seek_0_0x.value:
        return RTSPOverWebSocketPlaySpeed.seek_0_0x;
      case RTSPOverWebSocketPlaySpeed.seek_1x.value:
        return RTSPOverWebSocketPlaySpeed.seek_1x;
      case RTSPOverWebSocketPlaySpeed.seek_2x.value:
        return RTSPOverWebSocketPlaySpeed.seek_2x;
      case RTSPOverWebSocketPlaySpeed.seek_4x.value:
        return RTSPOverWebSocketPlaySpeed.seek_4x;
      case RTSPOverWebSocketPlaySpeed.seek_8x.value:
        return RTSPOverWebSocketPlaySpeed.seek_8x;
      case RTSPOverWebSocketPlaySpeed.seek_16x.value:
        return RTSPOverWebSocketPlaySpeed.seek_16x;
      case RTSPOverWebSocketPlaySpeed.seek_32x.value:
        return RTSPOverWebSocketPlaySpeed.seek_32x;
      case RTSPOverWebSocketPlaySpeed.seek_64x.value:
        return RTSPOverWebSocketPlaySpeed.seek_64x;
      case RTSPOverWebSocketPlaySpeed.seek_128x.value:
        return RTSPOverWebSocketPlaySpeed.seek_128x;
      case RTSPOverWebSocketPlaySpeed.seek_256x.value:
        return RTSPOverWebSocketPlaySpeed.seek_256x;
      default:
        return RTSPOverWebSocketPlaySpeed.speed_1x;
    }
  }

  get secure(): boolean {
    return this._secure;
  }
  set secure(v: boolean) {
    this.setAttribute('secure', String(v));
  }

  get https(): boolean {
    return this._secure;
  }
  set https(v: boolean) {
    this.setAttribute('https', String(v));
  }

  /** Reflects the `src` *attribute* (applySrcAttribute()'s parsing, and
   * generateRTSPURL()'s reflection of the resolved connection URL back
   * onto it) rather than the `_source` field this pair used to read/write
   * directly. `_source` was otherwise never actually written anywhere in
   * this class except by this setter — and nothing ever called this
   * setter before `src` existed as a real feature — so every
   * `if (this._source === null) { ...generateRTSPURL()... }` gate
   * elsewhere (play()/stop()/pause()/etc.) always evaluated true and
   * always regenerated the URL normally; leaving `_source` untouched here
   * keeps that exactly as it already was for every existing caller.
   * Deliberately does NOT also set `_source` — doing so would make those
   * gates permanently skip generateRTSPURL() for the rest of the
   * element's life after any `src` assignment, leaving
   * `info.media.requestInfo.url` never populated at all (nothing else
   * ever assigns it from `_source`), silently breaking play()/stop()/etc. */
  get src(): string | null {
    return this.getAttribute('src');
  }
  set src(v: string) {
    this.setAttribute('src', v);
  }

  get statistics(): boolean {
    return this._statistics;
  }
  set statistics(v: boolean) {
    if (typeof v !== 'boolean') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:supportDrop',
        message: 'invalid input parameter type, check your input parameter type, this value need to a boolean type'
      });
    }
    this._statistics = v;
    this.statisticsDiv();
  }

  get isTalk(): boolean {
    return this.info.media.audioOutStatus as boolean;
  }

  get filename(): string | null {
    return this._filename;
  }
  set filename(v: string) {
    this._filename = v;
  }

  get GMT(): number {
    return this._gmt;
  }
  set GMT(v: number | null | undefined) {
    // `undefined` is now treated identically to `null` (both reset GMT to
    // the default `0`) -- previously only `null` did this and `undefined`
    // threw.
    if (v === null || v === undefined) {
      // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md) --
      // normalize an explicit reset (or omitted value) to the default
      // instead of `null`/`undefined`.
      this.info.device.gmt = this._gmt = 0;
      return;
    }

    // Legacy loose validation removed at the user's request: a non-number
    // (e.g. a string) used to silently fall through to the range check
    // below, which evaluated both `< -12` and `> 13` as `false` for it and
    // let it through unvalidated. Now rejected up front, same error as an
    // out-of-range number.
    if (typeof v !== 'number' || v < -12 || v > 13) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:GMT',
        message: 'invalid input parameter type, check your input parameter type, this value need to a range of value -12 ~ 13'
      });
    }

    this._localTimestamp = null;
    this.setAttribute('gmt', String(v));
  }

  get framedrop(): boolean {
    return this.info.media.drop as boolean;
  }
  set framedrop(v: boolean) {
    if (typeof v !== 'boolean') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:supportDrop',
        message: 'invalid input parameter type, check your input parameter type, this value need to a boolean type'
      });
    }
    this.info.media.drop = v;
  }

  get volume(): number {
    return this.getAudioVolume();
  }
  set volume(v: number) {
    this.setAudioVolume(v);
  }

  /** REQ-PLY-160: how long event boxes stay without new metadata, in milliseconds. 0: until the next ones. */
  onvifFrameTimeout = 5000;
  private onvifFrameTimer: ReturnType<typeof setTimeout> | null = null;

  /** REQ-PLY-160: a camera that says nothing more must not leave its last boxes on the picture. */
  private watchOnvifFrames(): void {
    if (this.onvifFrameTimer !== null) clearTimeout(this.onvifFrameTimer);
    this.onvifFrameTimer = null;
    if (this.onvifFrameTimeout <= 0) return;
    this.onvifFrameTimer = setTimeout(() => {
      this.onvifFrameTimer = null;
      // In a pause the boxes belong to the picture that stands still.
      if (this._readyState !== RTSPOverWebSocketPlayState.PLAYING || !this.onvifLastFrame) return;
      this.onvifLastFrame = { ...this.onvifLastFrame, objects: [] };
      this.renderOnvifOverlay();
    }, this.onvifFrameTimeout);
  }

  private _audioOutput = '';
  /** REQ-PLY-161: the speaker, as set with `setAudioOutput()`; '' is the default one. */
  get audioOutput(): string {
    return this._audioOutput;
  }
  /** REQ-PLY-161: `deviceId` from `navigator.mediaDevices.enumerateDevices()`. Also for the next streams. Rejects when it cannot be used. */
  async setAudioOutput(deviceId: string): Promise<void> {
    if (!('setSinkId' in HTMLMediaElement.prototype)) throw new DOMException('this browser cannot choose the speaker', 'NotSupportedError');
    await this.player?.setSinkId(deviceId);
    this._audioOutput = deviceId;
  }

  /** REQ-PLY-162: whether the video is in a window of its own. */
  get pictureInPicture(): boolean {
    const shown = document.pictureInPictureElement ?? null;
    return shown !== null && this.contains(shown);
  }
  /** REQ-PLY-162: needs a click or key press of the user, and the `<video>` renderer (`type = 'video'`). Without the event boxes. */
  async requestPictureInPicture(): Promise<void> {
    const video = this.querySelector('video');
    if (video === null || video.readyState === 0 || typeof video.requestPictureInPicture !== 'function') {
      throw new DOMException('Picture-in-Picture needs a playing <video>', 'NotSupportedError');
    }
    await video.requestPictureInPicture();
  }
  async exitPictureInPicture(): Promise<void> {
    if (this.pictureInPicture) await document.exitPictureInPicture();
  }

  private shortcutListener: ((event: KeyboardEvent) => void) | null = null;
  /** REQ-PLY-163: keys for a player that has the focus; off by default. */
  get shortcuts(): boolean {
    return this.shortcutListener !== null;
  }
  set shortcuts(v: boolean) {
    this.toggleAttribute('shortcuts', v);
  }
  private applyShortcuts(isOn: boolean): void {
    if (isOn === this.shortcuts) return;
    if (this.shortcutListener !== null) {
      super.removeEventListener('keydown', this.shortcutListener);
      this.shortcutListener = null;
      return;
    }
    this.shortcutListener = (event) => {
      const action = shortcutFor(event);
      if (action === null || !this.player) return;
      event.preventDefault();
      try {
        this.runShortcut(action);
      } catch (error) {
        console.warn(`RTSPOverWebSocket: shortcut ${action}`, error); // e.g. a stream without sound
      }
    };
    super.addEventListener('keydown', this.shortcutListener);
    if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
  }
  private runShortcut(action: ShortcutAction): void {
    switch (action) {
      case 'playPause':
        if (this.readyState === RTSPOverWebSocketPlayState.PLAYING) this.pause();
        else if (this.readyState === RTSPOverWebSocketPlayState.PAUSED) this.resume();
        break;
      case 'mute':
        if (this.ismute) this.unmute();
        else this.mute();
        break;
      case 'fullscreen':
        this.toggleFullScreen(this);
        break;
      case 'capture':
        this.capture(`capture_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`, { overlay: true });
        break;
      case 'pip':
        (this.pictureInPicture ? this.exitPictureInPicture() : this.requestPictureInPicture()).catch((error) => console.warn('RTSPOverWebSocket: shortcut pip', error));
        break;
      default:
        this.volume = Math.min(5, Math.max(0, this.volume + (action === 'volumeUp' ? 1 : -1)));
    }
  }

  private _multipleListeners = false;
  /** REQ-PLY-181: `addEventListener()` keeps every listener, as everywhere else. Off by default: then only the
   * first one of each event name, which pages that add theirs before every `play()` rely on. */
  get multipleListeners(): boolean {
    return this._multipleListeners;
  }
  set multipleListeners(v: boolean) {
    this.toggleAttribute('multiplelisteners', v);
  }

  private readonly stallDetector = new StallDetector();
  /** REQ-PLY-180: starts the stream again when data comes but the picture has not changed for this many
   * seconds; 0 (default): never. */
  get stallTimeout(): number {
    return this.stallDetector.timeout / 1000;
  }
  set stallTimeout(seconds: number) {
    this.setAttribute('stalltimeout', String(seconds));
  }

  private readonly diagnostics = new Diagnostics(() => [this.password, this.username, this._hostname, this.sessionKey]);
  private watchTimer: ReturnType<typeof setInterval> | null = null;
  private drawnPictures = 0;
  /** Of all connections together; each of them counts from 0. */
  private receivedBits = 0;
  private connectionBits = 0;
  private lastSample = { at: 0, pictures: 0, bits: 0 };

  private watchEvent(event: Event): void {
    this.diagnostics.onEvent(event);
    if (event.type === 'statistics') {
      const { type, totalBits } = (event as CustomEvent<{ statistics: { type?: string; totalBits?: number } }>).detail.statistics;
      if (type === 'recv' && totalBits !== undefined) {
        this.receivedBits += totalBits - (totalBits >= this.connectionBits ? this.connectionBits : 0);
        this.connectionBits = totalBits;
      }
    } else if (event.type === 'statechange') {
      const isPlaying = this._readyState === RTSPOverWebSocketPlayState.PLAYING;
      if (isPlaying) this.startWatch();
      else this.endWatch();
    }
  }
  private startWatch(): void {
    if (this.watchTimer !== null) return;
    this.stallDetector.reset(performance.now());
    this.lastSample = { at: performance.now(), pictures: this.shownPictures(), bits: this.receivedBits };
    this.watchTimer = setInterval(() => this.watch(), 1000);
  }
  private endWatch(): void {
    if (this.watchTimer !== null) clearInterval(this.watchTimer);
    this.watchTimer = null;
  }
  /** A number that grows with every picture, for both renderers. */
  private shownPictures(): number {
    const video = this.querySelector('video');
    return this.drawnPictures + (video?.getVideoPlaybackQuality?.().totalVideoFrames ?? 0);
  }
  private watch(): void {
    if (this._readyState !== RTSPOverWebSocketPlayState.PLAYING) {
      this.endWatch();
      return;
    }
    const now = performance.now();
    const video = this.querySelector('video');
    const pictures = this.shownPictures();
    if (now - this.lastSample.at >= 4900) {
      const seconds = (now - this.lastSample.at) / 1000;
      const buffered = video !== null && video.buffered.length > 0 ? video.buffered.end(video.buffered.length - 1) - video.currentTime : undefined;
      this.diagnostics.addSample({
        kbps: Math.round((this.receivedBits - this.lastSample.bits) / seconds / 1000),
        // A new <video> counts from 0.
        fps: Math.round((Math.max(0, pictures - this.lastSample.pictures) / seconds) * 10) / 10,
        ...(buffered === undefined ? {} : { buffered: Math.round(buffered * 100) / 100, dropped: video?.getVideoPlaybackQuality?.().droppedVideoFrames })
      });
      this.lastSample = { at: now, pictures, bits: this.receivedBits };
    }
    // A hidden page shows nothing, and a <video> the browser does not let start (sound without a click) is no fault of the stream.
    if (document.hidden || (video !== null && video.readyState > 0 && video.paused)) {
      this.stallDetector.reset(now);
      return;
    }
    if (!this.stallDetector.check(now, pictures, this.receivedBits)) return;
    this.dispatch('stalled', { seconds: Math.round(this.stallDetector.age(now) / 1000) });
    // A listener may have stopped it.
    if (this._readyState !== RTSPOverWebSocketPlayState.PLAYING) return;
    try {
      this.info.device.retry = true;
      this._withErrorStop = true;
      this.stop();
    } catch (error) {
      console.error('RTSPOverWebSocket: stop of a stalled stream', error);
    }
    this.reconnect(STALLED_ERROR);
  }

  /** REQ-PLY-179: what happened so far, without addresses, names, passwords and pictures. */
  getDiagnostics(): Record<string, unknown> {
    const video = this.querySelector('video');
    const canvas = this.querySelector('canvas');
    const box = this.getBoundingClientRect();
    return {
      format: 1,
      made: new Date().toISOString(),
      player: typeof __PLAYER_VERSION__ === 'string' ? __PLAYER_VERSION__ : 'development',
      browser: {
        userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency, secureContext: window.isSecureContext, pageHidden: document.hidden,
        webCodecs: 'VideoDecoder' in window, mediaSource: 'MediaSource' in window || 'ManagedMediaSource' in window
      },
      settings: {
        device: this._deviceType, mode: this.mode, channel: this.channel, profile: this.getAttribute('profile'), type: this.type, codec: this.codec, secure: this.https,
        videoDecoder: this.videoDecoder, targetLatency: this.targetLatency, stallTimeout: this.stallTimeout, reconnectMaxAttempts: this.reconnectMaxAttempts, reconnectMaxDelay: this.reconnectMaxDelay
      },
      now: {
        readyState: this.readyState, width: Math.round(box.width), height: Math.round(box.height), renderer: video !== null ? 'video' : canvas !== null ? 'canvas' : null,
        picture: video !== null ? [video.videoWidth, video.videoHeight] : canvas !== null ? [canvas.width, canvas.height] : null,
        mediaError: video?.error?.message, pictures: this.shownPictures(), secondsSincePicture: this.watchTimer === null ? null : Math.round(this.stallDetector.age(performance.now()) / 1000)
      },
      ...this.diagnostics.report
    };
  }

  /** REQ-PLY-179: the same as a file. */
  saveDiagnostics(filename = `player-diagnostics-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`): void {
    const url = URL.createObjectURL(new Blob([JSON.stringify(this.getDiagnostics(), null, 1)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  /** REQ-PLY-157: how often to connect again after a lost stream; 0 (default): without limit. */
  get reconnectMaxAttempts(): number {
    return this.reconnectPolicy.maxAttempts;
  }
  set reconnectMaxAttempts(v: number) {
    this.setAttribute('reconnectmaxattempts', String(this.reconnectSetting(v)));
  }

  /** REQ-PLY-157: the longest wait between two attempts, in milliseconds. 0: never wait. */
  get reconnectMaxDelay(): number {
    return this.reconnectPolicy.maxDelay;
  }
  set reconnectMaxDelay(v: number) {
    this.setAttribute('reconnectmaxdelay', String(this.reconnectSetting(v)));
  }

  private reconnectSetting(v: unknown): number {
    const value = v === null || v === undefined || v === '' ? NaN : Number(v);
    if (!Number.isInteger(value) || value < 0) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:reconnectSetting',
        message: 'a reconnect setting must be a whole number, 0 or more'
      });
    }
    return value;
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  /** REQ-PLY-157: connects again after a lost stream that is already stopped here. */
  private reconnect(errorCode: number): void {
    const next = this.reconnectPolicy.next();
    if (next === null) {
      const attempts = this.reconnectPolicy.count;
      this._retryFlag = false;
      this.lostConnection = false;
      this.announce('The connection could not be restored.');
      this.dispatch('reconnectfailed', { error: errorCode, attempts });
      this.dispatch('statechange', { error: errorCode, readyState: this.readyState, message: `gave up after ${attempts} reconnect attempts` });
      return;
    }
    const player = this.player;
    if (!this.lostConnection) this.announce('Connection lost. Connecting again.');
    this.lostConnection = true;
    this.dispatch('reconnecting', { error: errorCode, attempt: next.attempt, maxAttempts: this.reconnectPolicy.maxAttempts, delay: next.delay });
    // A listener may have called stop() or play(), or discarded the player.
    if (this.reconnectPolicy.count !== next.attempt || this.player !== player) return;
    if (next.delay === 0) {
      this.startPlay();
      return;
    }
    this.cancelReconnect();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      // The page discards the player to change the camera: not ours to start then.
      if (this.player !== player) return;
      try {
        this.startPlay();
      } catch (error) {
        console.error('RTSPOverWebSocket: reconnect failed to start', error);
      }
    }, next.delay);
  }

  get loading(): boolean {
    return this._useLoading;
  }
  set loading(v: boolean) {
    this._useLoading = v;
  }

  /** Issue #6: the real state -- `true` only while this element is the document's fullscreen element. */
  get fullscreen(): boolean {
    return typeof document !== 'undefined' && isElementFullscreen(document, this);
  }
  /** Issue #6: enters or leaves fullscreen only when the value differs from the real state. `true` used
   *  to *toggle* (leaving fullscreen if already in it), and `false` only cleared a flag. */
  set fullscreen(v: boolean) {
    const current = this.fullscreen;
    if (v && !current) {
      requestElementFullscreen(this);
    } else if (!v && current) {
      exitDocumentFullscreen(document);
    }
  }

  /**
   * Legacy bug preserved: `_useGrunt` is never assigned anywhere in the
   * legacy source (only `_network` is a real field) — this getter always
   * returns `undefined`, while the setter below actually writes to
   * `info.device.serverType`, not `_useGrunt`. Reproduced verbatim (a real,
   * silent read/write mismatch on the same named property).
   */
  get grunt(): boolean | undefined {
    return this._useGrunt;
  }
  set grunt(v: boolean) {
    this.info.device.serverType = v ? 'grunt' : 'camera';
  }

  get bestshot(): boolean | null | undefined {
    return this.info.media.bestshot;
  }
  set bestshot(v: boolean | null) {
    if (v === null) {
      this.info.media.bestshot = null as unknown as boolean;
      this.dispatch('changebestshot', { bestshot: this.info.media.bestshot });
      return;
    }
    if (typeof v !== 'boolean') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:bestshot',
        message: 'invalid input parameter type, check your input parameter type, this value need to a boolean type'
      });
    }

    this.info.media.bestshot = v;
    this.dispatch('changebestshot', { bestshot: this.info.media.bestshot });
  }

  /**
   * Legacy bug preserved (bug #1, the most impactful accessor bug in the
   * class): the legacy source declares THREE separate `get background()`/
   * `set background(v)` accessor pairs (once right after `bestshot`, an
   * exact duplicate right after `coordinatedUniversalTime`, and a THIRD
   * time — mislabeled — right under the `useClockRange` getter). Per real
   * JS class-evaluation semantics, only the LAST declared `set background`
   * in the class body actually wins; the winning one is the mislabeled
   * third copy, which sets `_useClockRange` instead of `_background` and
   * never calls `_updateRendering()`. Practically: assigning
   * `element.background = ...` silently changes `useClockRange`'s backing
   * field instead, and `useClockRange` itself ends up with NO working
   * setter at all (only a getter — assigning `element.useClockRange = ...`
   * throws a real `TypeError` in class-body strict mode). This is
   * reproduced exactly below: `background`'s setter mutates
   * `_useClockRange`, and `useClockRange` is getter-only.
   */
  get background(): string {
    return this._background;
  }
  set background(v: boolean) {
    this._useClockRange = v;
  }

  get useClockRange(): boolean {
    return this._useClockRange;
  }

  get bestshotfilter(): (typeof RTSPOverWebSocketBestshotFilter)[keyof typeof RTSPOverWebSocketBestshotFilter] | null {
    return this._bestshotFilter;
  }
  set bestshotfilter(v: number) {
    if (parseInt(String(v), 10) < 0 || Object.keys(RTSPOverWebSocketBestshotFilter).length <= v) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0413'),
        place: 'RTSPOverWebSocket.ts:bestshotfilter',
        message: 'invalid bestshotfilter. you have to reference from RTSPOverWebSocketBestshotFilter enum value.'
      });
    }

    this.setBestshotFilter(v);
  }

  get minimap(): boolean {
    return this._minimap;
  }
  set minimap(v: boolean) {
    if (typeof v !== 'boolean') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:minimap',
        message: 'invalid input parameter type, check your input parameter type, this value need to a boolean type'
      });
    }

    if (typeof this.player === 'undefined' || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:pause()',
        message: 'player object is not exist'
      });
    }

    this._minimap = v;
    this.updateMinimap();
  }

  get useContextmenu(): boolean {
    return this._useContextmenu;
  }
  set useContextmenu(v: boolean) {
    if (typeof v !== 'boolean') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:useContextmenu',
        message: 'invalid input parameter type, check your input parameter type, this value need to a boolean type'
      });
    }
    this._useContextmenu = v;
  }

  /**
   * Fisheye lens of the connected camera, or null for an ordinary camera.
   * Setting it shows the context menu's "Dewarp" group; clearing it hides
   * that group and turns dewarping off. SUNAPI reports only *that* a camera
   * is a fisheye (attributes.cgi Image/Support/FisheyeLens), not its field of
   * view or projection, so the host page supplies those (e.g. from a
   * datasheet). Invalid values throw RangeError (resolveFisheyeOptions()).
   */
  get fisheye(): ResolvedFisheyeOptions | null {
    return this._fisheye === null ? null : { ...this._fisheye, circle: { ...this._fisheye.circle } };
  }
  set fisheye(options: FisheyeOptions | null | undefined) {
    if (options === null || options === undefined) {
      this._fisheye = null;
      this.fisheyeDewarpMode = 'off';
    } else {
      this._fisheye = resolveFisheyeOptions(options);
      this.fisheyeDewarpView?.setOptions(this._fisheye);
    }
    this.applyDewarpMenuState();
  }

  /** Current dewarp layout ('off' = the original picture). Needs `fisheye` set for any other mode. */
  get fisheyeDewarpMode(): FisheyeDewarpMode {
    return this._fisheyeDewarpMode;
  }
  set fisheyeDewarpMode(mode: FisheyeDewarpMode) {
    if (!FISHEYE_DEWARP_MODES.some((m) => m.mode === mode)) {
      throw new RangeError('unknown fisheye dewarp mode: ' + String(mode));
    }
    if (mode !== 'off' && this._fisheye === null) {
      throw new Error('fisheyeDewarpMode: set the fisheye lens (the `fisheye` property) first');
    }
    const previous = this._fisheyeDewarpMode;
    if (mode === 'off') {
      this.fisheyeDewarpView?.destroy();
      this.fisheyeDewarpView = null;
    } else if (this.fisheyeDewarpView === null) {
      try {
        this.fisheyeDewarpView = new FisheyeDewarpView(this.ensureRTSPOverWebSocketWrapper(), this._fisheye as ResolvedFisheyeOptions, mode);
      } catch (error) {
        console.error('RTSPOverWebSocket: fisheye dewarp is unavailable', error);
        this._fisheyeDewarpMode = 'off';
        this.applyDewarpMenuState();
        throw error;
      }
      this.fisheyeDewarpView.setSource(this.dewarpSource());
    } else {
      this.fisheyeDewarpView.setMode(mode);
    }
    this._fisheyeDewarpMode = mode;
    this.applyDewarpMenuState();
    if (previous !== mode) this.dispatch('changefisheyedewarp', { mode });
  }

  /** The decoded-video surface the dewarp view samples (<video> or the renderer's <canvas>). */
  private dewarpSource(): FisheyeDewarpSource | null {
    const v = this.video as unknown as Element | null | undefined;
    if (v === null || v === undefined) return null;
    return v.tagName === 'VIDEO' || v.tagName === 'CANVAS' ? (v as FisheyeDewarpSource) : null;
  }

  /** Shows the "Dewarp" group only for a fisheye, and marks the active mode. */
  private applyDewarpMenuState(): void {
    if (this.dewarpGroupElement !== null) {
      this.dewarpGroupElement.style.display = this._fisheye !== null ? '' : 'none';
    }
    for (const row of this.dewarpModeRows) {
      row.classList.toggle('active', row.getAttribute('data-dewarp-mode') === this._fisheyeDewarpMode);
    }
  }

  get usesubstream(): boolean | null {
    return this._usesubstream;
  }
  set usesubstream(v: boolean) {
    if (typeof v !== 'boolean') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:usesubstream',
        message: 'invalid input parameter type, check your input parameter type, this value need to a boolean type'
      });
    }
    this._usesubstream = v;
  }

  get type(): string | null {
    return this.info.media.mode ?? null;
  }
  set type(v: string | null | undefined) {
    if (v === null || v === 'null' || typeof v === 'undefined' || typeof v !== 'string' || v === 'auto') {
      this.info.media.mode = null;
      return;
    } else if (v !== 'video' && v !== 'canvas') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:type',
        message: 'invalid input parameter type. you have to set to string of video or canvas for video renderer type.'
      });
    }
    this.info.media.mode = v;
  }

  /**
   * Legacy bug preserved (copy-paste): identical body to the `type` getter
   * above — no distinct audio-shift value is ever tracked; this always
   * returns `info.media.mode`.
   */
  get audioshift(): string | null | undefined {
    return this.info.media.mode;
  }
  set audioshift(v: number) {
    const data = { cmd: 'audioShift', data: parseInt(String(v), 10) };
    if (this.player !== null) {
      this.player.controlWorker(data);
    }
  }

  get camchannel(): number | null {
    return this._camChannel;
  }
  set camchannel(v: number) {
    if (isNaN(parseInt(String(v), 10))) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:camchannel',
        message: 'invalid input parameter type, check your input parameter type, Only number types are possible.'
      });
    }
    this._camChannel = v;
  }

  get profileusage(): string | null {
    return this._profileUsage;
  }
  set profileusage(v: string) {
    if (v !== 'Live' && v !== 'Record' && v !== 'Network') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:profileusage',
        message: "invalid input parameter value, check your input parameter type, Only 'Live', 'Record' and 'Network' values are possible."
      });
    }
    this._profileUsage = v;
  }

  get codec(): string | null {
    return this._codec;
  }
  set codec(v: string) {
    if (!CODEC_NAMES.includes(v)) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:codec',
        message: `invalid input parameter value, check your input parameter type, only ${CODEC_NAMES.join(', ')} are possible.`
      });
    }
    this._codec = v;
  }

  get limitwidth(): number | null {
    return this._limitWidth;
  }
  set limitwidth(v: number) {
    if (isNaN(parseInt(String(v), 10))) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:limitwidth',
        message: 'invalid input parameter type, check your input parameter type, Only number types are possible.'
      });
    }
    this._limitWidth = v;
  }

  get limitheight(): number | null {
    return this._limitHeight;
  }
  set limitheight(v: number) {
    if (isNaN(parseInt(String(v), 10))) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:limitheight',
        message: 'invalid input parameter type, check your input parameter type, Only number types are possible.'
      });
    }
    this._limitHeight = v;
  }

  get android(): boolean {
    return this._android;
  }
  set android(v: boolean | undefined) {
    if (typeof v === 'undefined') {
      this._android = false;
    } else if (typeof v !== 'boolean') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:android',
        message: 'invalid input parameter type, check your input parameter type, Only number types are possible.'
      });
    } else {
      this._android = v;
    }

    if (this._android) this.setAttribute('channel', null as unknown as string);
  }

  /** "Coordinate" row (Radiometry Min/Max coordinate overlay, see
   *  `docs/player/10-onvif-metadata-overlay.md`) -- gates its own visibility,
   *  jointly with `temperatureRoiEnable` (REQ-PLY-134/135; the row itself now
   *  lives inside "Onvif Event", not a standalone "Temperature" group, see
   *  `applyTemperatureMenuState()`). Plain property (not routed through
   *  `attributeChangedCallback`), same shape as `android` above -- the
   *  consuming page sets this directly with a real boolean after reading
   *  `attributes.cgi`'s per-channel `BoxTemperatureDetection`, not via
   *  `setAttribute()`. */
  get temperatureDetection(): boolean {
    return this._temperatureDetection;
  }
  /** Real bug, reported directly by the user: switching to a channel/device
   *  that does NOT support Box Temperature Detection left the *previous*
   *  channel's Min/Max dots/labels visible and the "Coordinate" switch still
   *  showing "On" -- `applyTemperatureMenuState()` (still called below) only
   *  ever hid the *menu row*, never the already-rendered `OnvifOverlay`
   *  content or the switch's own on/off indicator, since nothing forced
   *  either of those on a capability *loss* specifically (`RTSPOverWebSocket
   *  .stop()` already does the equivalent cleanup, but a channel switch
   *  doesn't necessarily go through `stop()` at all -- `device.ts`'s
   *  `initSunapiManager()` re-detects capability and re-sets this property
   *  independently of whether the stream itself was ever stopped). On a
   *  `true` -> `false` transition specifically (capability actually lost,
   *  not just "still false"), this now also: clears
   *  `onvifTemperatureReadingsByItemId` (so a later `render()` -- see
   *  `renderOnvifOverlay()` -- has nothing stale to redraw once the overlay
   *  is shown again), force-hides the overlay via `setTemperatureVisible(false)`
   *  regardless of the switch's last user-set value, and resets the switch's
   *  own visual state back to Off via `setValue()` (which does not fire
   *  `onChange`, so this doesn't loop back into `setTemperatureVisible`
   *  redundantly) so a later channel that *does* support Coordinate starts
   *  from a clean, correctly-labeled Off state instead of showing a stale
   *  "On" nobody actually clicked. */
  set temperatureDetection(v: boolean | undefined) {
    const next = v === true;
    if (this._temperatureDetection && !next) {
      this.onvifTemperatureReadingsByItemId?.clear();
      this.temperatureCoordinateSwitch?.setValue(false);
      this.onvifOverlay?.setTemperatureVisible(false);
    }
    this._temperatureDetection = next;
    this.applyTemperatureMenuState();
  }

  /** "Difference" row (Onvif Event group, REQ-PLY-135) -- same shape as
   *  `temperatureDetection` above, gating its own row jointly with
   *  `temperatureRoiEnable` (see `applyTemperatureMenuState()`). The
   *  consuming page sets this after reading `attributes.cgi`'s per-channel
   *  `TemperatureDifference` flag. */
  get temperatureDifference(): boolean {
    return this._temperatureDifference;
  }
  /** Same real bug/fix shape as `temperatureDetection` above, reported in the
   *  same report: a channel switch losing Temperature Difference support
   *  left the previous channel's active-rule banner and "Difference" switch
   *  state behind. On a `true` -> `false` transition, this also clears
   *  `onvifActiveTemperatureDifferenceStates` (`.clear()`, not reassigned to
   *  `null`/`undefined` -- `renderOnvifOverlay()`'s own early-return guard
   *  checks this Map's *existence*, not its size, specifically so the one
   *  render call that empties it still reaches `OnvifOverlay` and actually
   *  shrinks `differenceBadgePool` to nothing; reassigning to `null` here
   *  would skip that and leave stale pooled badge elements sitting hidden in
   *  the DOM instead of removed) and `temperatureDifferenceRuleCatalog`
   *  (the old catalog belongs to the previous channel's rules and would
   *  otherwise let a same-named `RuleName` on the new channel resolve to the
   *  wrong threshold), force-hides the banner, and resets the "Difference"
   *  switch to Off -- same reasoning as `temperatureDetection`'s own comment
   *  above for why each of these three matters independently. */
  set temperatureDifference(v: boolean | undefined) {
    const next = v === true;
    if (this._temperatureDifference && !next) {
      this.onvifActiveTemperatureDifferenceStates?.clear();
      this.temperatureDifferenceRuleCatalog = null;
      this.temperatureDifferenceSwitch?.setValue(false);
      this.onvifOverlay?.setDifferenceVisible(false);
      this.renderOnvifOverlay();
    }
    this._temperatureDifference = next;
    this.applyTemperatureMenuState();
  }

  /** The Temperature Difference rule catalog -- see
   *  `temperatureDifferenceRuleCatalog`'s own field comment. Accepts a plain
   *  array (what `SunapiManager.getTemperatureDifferenceRules()` resolves
   *  with) rather than a `Map`, matching every other property on this
   *  element that takes structured data from the consuming page (e.g.
   *  `debug`) -- a `Map` isn't constructible from markup/JSON the way an
   *  array is, and this element has no other reason to expose its internal
   *  `Map` representation as the property's own type. */
  set temperatureDifferenceRules(rules: TemperatureDifferenceRule[] | undefined) {
    this.temperatureDifferenceRuleCatalog = new Map((rules ?? []).map((rule) => [rule.ruleName, rule]));
  }

  /** REQ-PLY-134/135: the live `Enable` flag from
   *  `/stw-cgi/eventsources.cgi?msubmenu=boxtemperaturedetection&action=view`,
   *  set by the consuming page after
   *  `SunapiManager.getBoxTemperatureDetectionConfig()` resolves (this
   *  element has no `eventsources.cgi` access of its own, same reasoning as
   *  `temperatureDifferenceRuleCatalog` above) -- gates all three
   *  Temperature-related rows now folded into "Onvif Event"
   *  (`applyTemperatureMenuState()`): "Coordinate" and "Difference" require
   *  this flag *in addition to* (not instead of) their own existing
   *  `attributes.cgi`-based `temperatureDetection`/`temperatureDifference`
   *  flags, while the new "Temperature" row has no `attributes.cgi`
   *  capability of its own -- this flag is its only gate. Per explicit user
   *  answer: unlike `temperatureDetection`/`temperatureDifference` (each only
   *  resets its own row), this flag is a shared master switch for all three,
   *  so its own `true` -> `false` transition runs the *union* of what those
   *  two setters' own transitions already do, plus resetting the new
   *  "Temperature" row itself. */
  get temperatureRoiEnable(): boolean {
    return this._temperatureRoiEnable;
  }
  set temperatureRoiEnable(v: boolean | undefined) {
    const next = v === true;
    if (this._temperatureRoiEnable && !next) {
      this.onvifTemperatureReadingsByItemId?.clear();
      this.temperatureCoordinateSwitch?.setValue(false);
      this.onvifOverlay?.setTemperatureVisible(false);
      this.onvifActiveTemperatureDifferenceStates?.clear();
      this.temperatureDifferenceRuleCatalog = null;
      this.temperatureDifferenceSwitch?.setValue(false);
      this.onvifOverlay?.setDifferenceVisible(false);
      this.temperatureRoiCatalog = null;
      this.onvifTemperatureAlarmStatesByAreaName?.clear();
      this.temperatureRoiSwitch?.setValue(false);
      this.onvifOverlay?.setTemperatureRoiVisible(false);
      this.renderOnvifOverlay();
    }
    this._temperatureRoiEnable = next;
    this.applyTemperatureMenuState();
  }

  /** The Box Temperature Detection ROI catalog -- see
   *  `temperatureRoiCatalog`'s own field comment. Same plain-array-from-the-
   *  consuming-page shape as `temperatureDifferenceRules`/`earlyFireDetectionRules`
   *  above. */
  set temperatureRois(rois: BoxTemperatureDetectionRoi[] | undefined) {
    this.temperatureRoiCatalog = new Map((rois ?? []).map((roi) => [roi.areaName, roi]));
    this.renderOnvifOverlay();
  }

  /** REQ-PLY-121: "Onvif Event" context-menu group -- gates
   *  `applyOnvifEventMenuStructure()`'s choice between the plain flat
   *  "ONVIF Event" toggle and the "Onvif Event" group (Smoke + Fire + Early
   *  Fire Detection rows). Same shape as `temperatureDetection` above: the
   *  consuming page sets this directly with a real boolean after reading
   *  `attributes.cgi`'s per-channel `EarlyFireDetection`, not via
   *  `setAttribute()`. Unlike an earlier version, this no longer touches
   *  `OnvifOverlay` directly for `smokeVisible`/`fireVisible` -- those are
   *  driven purely by their own switches now (REQ-PLY-128), not gated by
   *  this capability flag at all. */
  get earlyFireDetection(): boolean {
    return this._earlyFireDetection;
  }
  set earlyFireDetection(v: boolean | undefined) {
    const next = v === true;
    // REQ-PLY-127's own pattern (Temperature group), applied here too: a
    // channel switch that loses this capability must reset the group's
    // switches/overlay/cached data, not just re-hide the group itself --
    // otherwise a channel that no longer advertises EarlyFireDetection could
    // still show a stale box/poll left over from the previous channel.
    if (this._earlyFireDetection && !next) {
      this.stopEarlyFireDetection();
    }
    // Real bug, found via review: a false->true transition (e.g. switching
    // to an EarlyFireDetection-capable channel while the flat "Object
    // Detection" row's own toggle was left On on a previous, non-capable
    // channel) left `onvifOverlaySwitch`/`OnvifOverlay.visible` stale at
    // `true`. `applyOnvifEventMenuStructure()` below only hides that row
    // (`display:none`), it doesn't reset the switch's own value or the
    // underlying flag -- so with `smokeVisible`/`fireVisible` both still
    // Off, `OnvifOverlay.render()`'s filter (`smokeVisible || fireVisible ?
    // filtered : allObjects`) fell through to the unfiltered branch and kept
    // drawing every detected object's box/label, even though the menu now
    // shows "Smoke"/"Fire"/"Early Fire Detection" all reading Off. Same
    // "switch value doesn't imply onChange" reset shape `stopEarlyFireDetection()`
    // already uses for those three switches.
    if (!this._earlyFireDetection && next) {
      this.onvifOverlaySwitch?.setValue(false);
      this.onvifOverlay?.setVisible(false);
    }
    this._earlyFireDetection = next;
    this.applyOnvifEventMenuStructure();
  }

  /** The Early Fire Detection rule catalog -- see
   *  `earlyFireDetectionRuleCatalog`'s own field comment. Same
   *  array-not-Map shape as `temperatureDifferenceRules` above, for the same
   *  reason. */
  set earlyFireDetectionRules(rules: EarlyFireDetectionRule[] | undefined) {
    this.earlyFireDetectionRuleCatalog = new Map((rules ?? []).map((rule) => [rule.ruleIndex, rule]));
    this.renderOnvifOverlay();
  }

  /** The Early Fire Detection live readings -- see
   *  `earlyFireDetectionReadingsByIndex`'s own field comment on why this
   *  replaces wholesale rather than merging. */
  set earlyFireDetectionReadings(readings: EarlyFireDetectionReading[] | undefined) {
    this.earlyFireDetectionReadingsByIndex = new Map((readings ?? []).map((reading) => [reading.ruleIndex, reading]));
    this.renderOnvifOverlay();
  }

  /** REQ-PLY-136: gates the "Motion Detection" row's own visibility --
   *  requested directly by the user, revising REQ-PLY-131's original
   *  always-shown-for-every-channel design. Same shape as
   *  `temperatureDetection`/`earlyFireDetection` above: the consuming page
   *  sets this directly with a real boolean after reading `attributes.cgi`'s
   *  `VA.MotionDetection` (`<attribute name="VA.MotionDetection" type="bool"
   *  value="True".../>`), not via `setAttribute()` -- this element has no
   *  `attributes.cgi` access of its own. */
  get motionDetection(): boolean {
    return this._motionDetection;
  }
  set motionDetection(v: boolean | undefined) {
    const next = v === true;
    // Same capability-loss cleanup shape as `temperatureDetection`/
    // `earlyFireDetection` above: a channel switch losing this capability
    // must reset the row's own switch/overlay/cached data, not just re-hide
    // the row itself.
    if (this._motionDetection && !next) {
      this.onvifActiveMotionDetectionWindows?.clear();
      this.motionDetectionRoiCatalog = null;
      this.motionDetectionSwitch?.setValue(false);
      this.onvifOverlay?.setMotionDetectionVisible(false);
      this.renderOnvifOverlay();
    }
    this._motionDetection = next;
    this.applyOnvifEventMenuStructure();
  }

  /** The Motion Detection ROI catalog -- see `motionDetectionRoiCatalog`'s
   *  own field comment. Same plain-array-from-the-consuming-page shape as
   *  `temperatureRois`/`earlyFireDetectionRules` above. */
  set motionDetectionRois(rois: MotionDetectionRoi[] | undefined) {
    this.motionDetectionRoiCatalog = new Map((rois ?? []).map((roi) => [roi.roiIndex, roi]));
    this.renderOnvifOverlay();
  }

  /** REQ-PLY-138, requested directly by the user: `attributes.cgi`'s
   *  device-wide `Eventsource/Support/ROIType` decides how
   *  `motionDetectionRois`' `coordinates` are interpreted by `OnvifOverlay`
   *  -- `"Polygon"` (up to `attributes.cgi`'s own `Eventsource/Limit/MaxROI`
   *  points) draws the exact polygon outline (REQ-PLY-137); `"Rectangle"`
   *  means exactly two points, `[topLeft, bottomRight]`, drawn as a plain
   *  axis-aligned rectangle instead (a 2-point `clip-path: polygon(...)` is
   *  invalid CSS). This element has no `attributes.cgi` access of its own,
   *  same reasoning as `motionDetection`/`temperatureDetection` above -- the
   *  consuming page sets this directly after reading that flag. **Defaults
   *  to `'Polygon'`, not `'Rectangle'`**, unlike the "if `ROIType` is
   *  missing, treat as Rectangle" rule the *consuming page's own* detection
   *  helper applies to a genuinely-absent `attributes.cgi` flag -- this
   *  default only matters for a consuming page that hasn't been updated to
   *  set this property at all yet, and REQ-PLY-137's own verified real
   *  capture (the bug this whole property exists to correctly handle) was
   *  itself `Polygon`-shaped, so defaulting to `'Rectangle'` here would
   *  silently regress that already-fixed, already-tested case for exactly
   *  the consuming pages most likely to not have this property wired up
   *  yet. */
  get motionDetectionRoiType(): 'Rectangle' | 'Polygon' {
    return this._motionDetectionRoiType;
  }
  set motionDetectionRoiType(v: 'Rectangle' | 'Polygon' | undefined) {
    this._motionDetectionRoiType = v === 'Rectangle' ? 'Rectangle' : 'Polygon';
    this.renderOnvifOverlay();
  }

  /** See util/debugLog.ts. Accepts either a pre-parsed `DebugConfig` object (property assignment,
   *  e.g. `el.debug = {video: true}`) or a JSON string (matching the `debug` attribute's own
   *  shape) -- unlike most other properties here, which only ever accept one shape, since a raw
   *  config object is the more natural form to pass programmatically while the attribute can only
   *  ever be a string. */
  get debug(): DebugConfig | null {
    return this._debug;
  }
  set debug(v: DebugConfig | string | null | undefined) {
    if (v === null || typeof v === 'undefined') {
      this._debug = null;
    } else {
      try {
        this._debug = typeof v === 'string' ? parseDebugAttribute(v) : validateDebugConfig(v);
      } catch (error) {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x0414'),
          place: 'RTSPOverWebSocket.ts:debug',
          message: (error as Error).message
        });
      }
    }
    this.info.debug = this._debug;
    this.pushDebugConfigToRunningPlayers();
  }

  /** Live-refresh (added 2026-09-04, requested directly by the user after finding a mid-stream
   *  `setRTSPOverWebSocketDebug(null)` had no visible effect): the `debug` attribute case and the
   *  `debug` property setter above both call this after updating `_debug`/`info.debug`, so an
   *  already-running `player`/`backupplayer` (a `StreamPlayer`, whose own `set debug()` cascades
   *  the update down into `mediaRouter`/`rtspClient`/`rtpClient` and everything *they* already
   *  hold -- see those classes' own `set debug()` comments) picks up the change immediately
   *  instead of only on the next `play()`/reconnect. A no-op when neither is currently playing --
   *  `info.debug` is still updated either way, so a *future* `play()` still picks up the value
   *  the original "read once at play() time" design already relied on. */
  private pushDebugConfigToRunningPlayers(): void {
    if (this.player !== null) {
      this.player.debug = this._debug;
    }
    if (this.backupplayer !== null) {
      this.backupplayer.debug = this._debug;
    }
  }

  /** Selects `VideoTagPlayer.ts`'s G.711/G.726-to-AAC transcoding path --
   *  `'auto'` (default, prefers the native WebCodecs `AudioEncoder` when
   *  supported), `'wasm'` (forces the existing Emscripten `AssemblyTranscoder`
   *  path), or `'webcodecs'` (forces the WebCodecs path, falling back to
   *  WASM only if unsupported/erroring). Settable via the `audioencodermode`
   *  attribute or this property directly; both go through the same
   *  validation and live-refresh path (`pushAudioEncoderModeToRunningPlayers()`
   *  below), mirroring `debug`'s attribute/property pair above. See
   *  `docs/player/05-video-tag-player.md`. */
  get audioEncoderMode(): string {
    return this._audioEncoderMode;
  }
  set audioEncoderMode(mode: string) {
    if (mode !== 'auto' && mode !== 'wasm' && mode !== 'webcodecs') {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:audioEncoderMode',
        message: "invalid input parameter value, check your input parameter type, Only 'auto', 'wasm' and 'webcodecs' values are possible."
      });
    }
    this._audioEncoderMode = mode;
    this.info.audioEncoderMode = this._audioEncoderMode;
    this.pushAudioEncoderModeToRunningPlayers();
  }

  /** REQ-PLY-153, 165: called with everything that is shown, as MP4 samples, so that the host can record it without encoding again. Stays
   *  set over `stop()` and `play()`; `null` ends it. In a `<canvas>` not for MJPEG and VP8, and only with AAC and Opus sound. */
  get mediaCallback(): MediaCallback | null {
    return this._mediaCallback;
  }
  set mediaCallback(callback: MediaCallback | null) {
    this.listenToMedia(this._mediaCallback, callback);
    this._mediaCallback = callback;
  }

  /** The host's `mediaCallback` and the recorders here; none of them notices the others. */
  private readonly mediaListeners = new Set<MediaCallback>();
  private lastInit: MediaData | null = null;
  private readonly shareMedia = (media: MediaData): void => {
    if (media.type === 'init') this.lastInit = media;
    for (const listener of this.mediaListeners) {
      try {
        listener(media);
      } catch (error) {
        console.error('mediaCallback failed:', error); // must not stop the video or another listener
      }
    }
  };
  private listenToMedia(before: MediaCallback | null, after: MediaCallback | null): void {
    const wasOn = this.mediaListeners.size > 0;
    if (before !== null) this.mediaListeners.delete(before);
    if (after !== null) this.mediaListeners.add(after);
    const isOn = this.mediaListeners.size > 0;
    if (isOn && wasOn) {
      // The player has told its init segment already, and does not for a further listener.
      if (after !== null && after !== before && this.lastInit !== null) after(this.lastInit);
      return;
    }
    this.lastInit = null;
    this.info.mediaCallback = isOn ? this.shareMedia : null;
    if (this.player !== null && this.player !== undefined) this.player.mediaCallback = this.info.mediaCallback;
  }

  private recorder: Recorder | null = null;
  /** REQ-PLY-166: whether `startRecording()` is at work. */
  get isRecording(): boolean {
    return this.recorder !== null;
  }
  /** Seconds of video in the recording so far. */
  get recordedSeconds(): number {
    return this.recorder?.seconds ?? 0;
  }
  /** REQ-PLY-166: records what comes from the next key frame on, without encoding it again. Goes on over `stop()` and `play()`.
   *  At `maxBytes` it takes no more and a `recordingfull` event comes; `stopRecording()` still gives the files. */
  startRecording(options: RecordingOptions = {}): void {
    if (this.recorder !== null) throw new DOMException('already recording', 'InvalidStateError');
    this.recorder = new Recorder(options, () => this.dispatch('recordingfull', { seconds: this.recordedSeconds }));
    this.listenToMedia(null, this.recorder.take);
  }
  /** REQ-PLY-166: the MP4 files: one, or more when the format changed or there was a long gap. None without a picture. */
  stopRecording(): RecordedFile[] {
    const recorder = this.recorder;
    if (recorder === null) return [];
    this.listenToMedia(recorder.take, null);
    const files = recorder.finish();
    this.recorder = null;
    return files;
  }

  private eventRecorder: EventRecorder | null = null;
  /** REQ-PLY-168: from now on, a `recorded` event with an MP4 file (`blob`, `seconds`, `startedAt`, `events`) for each ONVIF event. */
  startEventRecording(options: EventRecordingOptions = {}): void {
    if (this.eventRecorder !== null) throw new DOMException('already recording events', 'InvalidStateError');
    this.eventRecorder = new EventRecorder(options, (file) => this.dispatch('recorded', { ...file }));
    this.listenToMedia(null, this.eventRecorder.take);
  }
  /** Ends it; a file that is being made comes first. */
  stopEventRecording(): void {
    const recorder = this.eventRecorder;
    if (recorder === null) return;
    this.listenToMedia(recorder.take, null);
    this.eventRecorder = null;
    recorder.end();
  }
  /** REQ-PLY-168: as if an event happened now, for something that the page knows. */
  triggerRecording(): void {
    if (this.eventRecorder === null) throw new DOMException('call startEventRecording() first', 'InvalidStateError');
    this.eventRecorder.note('manual', null, true);
  }
  private noteEvents<T extends { active: boolean }>(kind: RecordingEvent, events: T[], keyOf: (event: T) => string | null): void {
    if (this.eventRecorder !== null) events.forEach((event) => this.eventRecorder!.note(kind, keyOf(event), event.active));
  }

  /** REQ-PLY-169: `'auto'` (default): the browser's decoder for live H.264 and H.265 in a canvas, and the built-in one when that fails.
   *  `'wasm'`: always the built-in one. From the next `play()` on. */
  get videoDecoder(): 'auto' | 'wasm' {
    return this.info.useNativeDecoder === false ? 'wasm' : 'auto';
  }
  set videoDecoder(v: 'auto' | 'wasm') {
    if (v !== 'auto' && v !== 'wasm') throw new RangeError("videoDecoder must be 'auto' or 'wasm'");
    this.info.useNativeDecoder = v === 'auto';
  }

  /** REQ-PLY-170: how far live video may be behind what has arrived, in milliseconds (100 to 10000); `null` (default): as the player finds best.
   *  Less is more direct, more survives a worse network. For the `<video>` renderer; a canvas always shows at once. */
  get targetLatency(): number | null {
    return typeof this.info.targetLatency === 'number' ? this.info.targetLatency * 1000 : null;
  }
  set targetLatency(v: number | null) {
    if (v !== null && !(v >= 100 && v <= 10000)) throw new RangeError('targetLatency must be null or 100 to 10000');
    this.info.targetLatency = v === null ? null : v / 1000;
    if (this.player !== null && this.player !== undefined) this.player.targetLatency = this.info.targetLatency;
  }

  private visibilityWatch: VisibilityWatch | null = null;
  private _suspended = false;
  /** REQ-PLY-171: whether the stream is closed because nobody sees it. */
  get suspended(): boolean {
    return this._suspended;
  }
  /** REQ-PLY-171: closes live video that is not seen for 5 s (another tab, scrolled away) and opens it again when it is; off by default.
   *  Not while something records or takes pictures. A `suspended` event (`suspended`) tells each change. */
  get suspendWhenHidden(): boolean {
    return this.visibilityWatch !== null;
  }
  set suspendWhenHidden(v: boolean) {
    if (v === this.suspendWhenHidden) return;
    this.visibilityWatch?.stop();
    this.visibilityWatch = v ? new VisibilityWatch(this, (isVisible) => (isVisible ? this.unsuspend() : this.suspend())) : null;
    if (!v) this.unsuspend();
  }
  private get isMediaWanted(): boolean {
    return this.mediaListeners.size > 0 || this.pictureFeed !== null;
  }
  /** false: try again later. */
  private suspend(): boolean {
    if (this._suspended) return true;
    const isLive = this.playType === RTSPOverWebSocketPlayType.LIVE;
    if (!isLive || this._readyState !== RTSPOverWebSocketPlayState.PLAYING || this.isMediaWanted || this.pictureInPicture || this.isTalking) return false;
    this.stop();
    this._suspended = true;
    this.dispatch('suspended', { suspended: true });
    return true;
  }
  private unsuspend(): boolean {
    if (!this._suspended) return true;
    this._suspended = false;
    this.dispatch('suspended', { suspended: false });
    this.play();
    return true;
  }

  private autoProfile: { watch: ResizeObserver; timer: ReturnType<typeof setTimeout> | null } | null = null;
  /** REQ-PLY-172: plays the profile `small` while the element is narrower than `width` (default 640) screen pixels, else `large`. `null` ends it.
   *  The stream is opened again for a change, so it waits a second, and is not made while something records. */
  setAutoProfile(profiles: { small: string; large: string; width?: number } | null): void {
    this.autoProfile?.watch.disconnect();
    if (this.autoProfile?.timer) clearTimeout(this.autoProfile.timer);
    this.autoProfile = null;
    if (profiles === null) return;
    const check = (): void => {
      if (this.autoProfile === null) return;
      if (this.autoProfile.timer !== null) clearTimeout(this.autoProfile.timer);
      this.autoProfile.timer = setTimeout(() => {
        if (this.autoProfile === null) return;
        this.autoProfile.timer = null;
        const wanted = profileFor(this.clientWidth * (window.devicePixelRatio || 1), this._profile, profiles);
        if (wanted === null) return;
        if (this.playType === RTSPOverWebSocketPlayType.PLAYBACK || this.isMediaWanted) return check();
        const wasPlaying = this._readyState === RTSPOverWebSocketPlayState.PLAYING;
        if (wasPlaying) this.stop();
        this.profile = wanted;
        this.dispatch('profilechange', { profile: wanted });
        if (wasPlaying) this.play();
      }, 1000);
    };
    this.autoProfile = { watch: new ResizeObserver(check), timer: null };
    this.autoProfile.watch.observe(this);
  }

  private pictureFeed: PictureFeed | null = null;
  /** REQ-PLY-167: gives the shown picture to `callback`, e.g. for an analysis; `null` ends it. */
  setPictureCallback(callback: PictureCallback | null, options: PictureOptions = {}): void {
    const feed = callback === null ? null : new PictureFeed(this, callback, options);
    this.pictureFeed?.stop();
    this.pictureFeed = feed;
  }

  /** Live-refresh, same shape as `pushDebugConfigToRunningPlayers()` above --
   *  the `audioencodermode` attribute case and the `audioEncoderMode`
   *  property setter both call this after updating `_audioEncoderMode`/
   *  `info.audioEncoderMode`, so an already-running `player`/`backupplayer`
   *  (a `StreamPlayer`, whose own `set audioEncoderMode()` cascades into
   *  `mediaRouter` and, from there, the live `VideoTagPlayer` instance if
   *  one already exists) picks up the change starting with the next
   *  G.711/G.726 frame, instead of only on the next `play()`/reconnect. A
   *  no-op when neither is currently playing -- `info.audioEncoderMode` is
   *  still updated either way, so a *future* `play()` picks up the value. */
  private pushAudioEncoderModeToRunningPlayers(): void {
    if (this.player !== null) {
      this.player.audioEncoderMode = this._audioEncoderMode;
    }
    if (this.backupplayer !== null) {
      this.backupplayer.audioEncoderMode = this._audioEncoderMode;
    }
  }

  // ================= internal update / DOM-builder methods =================

  /** Not private: callers that supply username/password *after* this
   * element has already connected (e.g. a `src` URL with no credentials
   * in its authority, prompting the caller to collect them separately and
   * fall back to a SUNAPI-authenticated connection) need to (re-)run this
   * themselves — connectedCallback only ever calls it once, at initial
   * setup, using whatever hostname/username/password/deviceType were
   * already present at that moment. */
  updateSunapiManager(): void {
    try {
      if (this._hostname !== null && this._username !== null && this._password !== null && this._deviceType !== null) {
        this.info.device.cameraIp = this._hostname;
        this.info.device.hostname = this._hostname;
        this.info.device.user = this._username;
        this.info.device.username = this._username;
        this.info.device.password = this._password;
        this.info.device.deviceType = this._deviceType;

        if (this._port !== null) {
          this.info.device.port = this._port as unknown as number;
        }

        if (this._secure !== null) {
          if (this._secure === true) {
            this.info.device.protocol = 'https';
            if (this._port === null) {
              this.info.device.port = '443' as unknown as number;
            }
          } else {
            this.info.device.protocol = 'http';
            if (this._port === null) {
              this.info.device.port = '80' as unknown as number;
            }
          }
        }

        const channel = this.channel;
        const elementId = this.getAttribute('id') ?? undefined;
        const sunapiManager = this._sunapiMng;
        const test = (): void => {
          this.dispatch('sunapiclient', {
            channelId: channel,
            message: 'success to connect the sunapi client.',
            place: 'RTSPOverWebSocket.ts:_updateSunapiManager'
          });
        };

        test();

        // `StreamPlayerDeviceInfo.proxy` (a hostname/proxy-server string) and
        // `SunapiManagerDeviceInfo.proxy` (a boolean flag, inherited from
        // `SunapiClientDeviceInfo`) are unrelated fields that happen to
        // share a name across two independently-ported legacy interfaces;
        // legacy itself passes this object through untyped. Cast to match.
        const promise = this._sunapiMng.init(this.info.device as unknown as SunapiManagerDeviceInfo);
        promise
          .then(() => {
            test();
          })
          .catch((error: unknown) => {
            console.error(error);
            sunapiManager.dettach();
            // Legacy bug preserved: the nested 404/490/401 AuthError
            // classification below is guarded by
            // `error instanceof AuthError && error instanceof SunapiError`
            // — a single error object can never be an instance of BOTH
            // sibling error classes simultaneously (neither extends the
            // other), so this condition is always `false` and the whole
            // block is permanently dead code. `error instanceof AuthError`
            // alone (the outer `if`) is reachable and only logs.
            if (typeof AuthError !== 'undefined' && error instanceof AuthError) {
              console.error('AuthError', error);
            }
            if (typeof AuthError !== 'undefined' && error instanceof AuthError && typeof SunapiError !== 'undefined' && (error as unknown) instanceof SunapiError) {
              console.error('SunapiError', error);
              const errorCode = (error as SunapiError).errorCode;
              if (errorCode === 404) {
                throw new AuthError({
                  channelId: channel,
                  elementId,
                  errorCode: fromHex('0x0702'),
                  place: 'RTSPOverWebSocket.ts:_updateSunapiManager',
                  message: 'Sunapi Client do not access to device host or port information.'
                });
              }
              if (errorCode === 490) {
                throw new AuthError({
                  channelId: channel,
                  elementId,
                  errorCode: fromHex('0x0705'),
                  place: 'RTSPOverWebSocket.ts:_updateSunapiManager',
                  message: 'Sunapi Client fail to access to url because of user account block.'
                });
              }
              if (errorCode === 401) {
                throw new AuthError({
                  channelId: channel,
                  elementId,
                  errorCode: fromHex('0x0704'),
                  place: 'RTSPOverWebSocket.ts:_updateSunapiManager',
                  message: 'Sunapi Client fail to access to url because of invalid username or password.'
                });
              }
            }
          });
      }
    } catch (error) {
      console.error(error);
    }
  }

  /** Re-answers a cached 401 challenge with new credentials over the same
   * still-open connection — no reconnect (see RtspClient.ts's
   * retryWithCredentials()). The counterpart to play() no longer throwing
   * up front when username/password are missing: a caller collecting a
   * password from a user in response to a 0x0206 ("credentials rejected")
   * or 0x0403 ("no credentials to answer the challenge with") error calls
   * this once it has one, instead of calling stop()+play() again — which
   * would tear the connection down and reopen a brand new one for no
   * protocol reason. Also updates the `username`/`password` attributes
   * (so this.info.device and future connections reflect it) via the same
   * setAttribute() path every other credential change already goes
   * through. */
  retryAuthentication(username: string, password: string): void {
    this.setAttribute('username', username);
    this.setAttribute('password', password);
    if (this.player !== undefined && this.player !== null) {
      this.player.retryAuthentication(username, password);
    }
  }

  // channel_div, statistics, video-container and contextmenu all render as
  // overlay panels for one player instance, so they belong under one shared
  // `#rtsp-over-websocket-wrapper-<id>` container instead of as flat siblings directly under
  // `<rtsp-over-websocket>`. This is called from multiple independent code paths
  // (statisticsDiv/updateRendering/contextmenuDiv, in no fixed order — e.g.
  // `statistics` can be toggled on long after connectedCallback already ran),
  // so it lazily creates+attaches the wrapper at most once and every caller
  // just appends into whatever it returns.
  private ensureRTSPOverWebSocketWrapper(): HTMLElement {
    if (this.rtspOverWebSocketWrapperElement === undefined || this.rtspOverWebSocketWrapperElement === null) {
      this.rtspOverWebSocketWrapperElement = document.createElement('div');
      this.rtspOverWebSocketWrapperElement.id = 'rtsp-over-websocket-wrapper-' + this.id;
      // transform-origin must stay 0 0: scrolled()'s mouse-anchored zoom math
      // (:1090-1097) computes translate/scale assuming the element scales
      // from its top-left corner, not CSS's default 50% 50% center.
      this.rtspOverWebSocketWrapperElement.style.cssText = 'min-width: auto; width: 100%; height: 100%; display: block; margin-left: auto; margin-right: auto; transform-origin: 0 0;';
      this.appendChild(this.rtspOverWebSocketWrapperElement);
    }
    return this.rtspOverWebSocketWrapperElement;
  }

  private updateRendering(): void {
    if (!this.checkStyle('.video-container')) {
      this.appendStyle(panelStyles.VIDEO_CONTAINER_STYLE);
      this.appendStyle(panelStyles.VIDEO_FORWARD_NOTIFY_STYLE);
      this.appendStyle(panelStyles.VIDEO_FORWARD_NOTIFY_ICON_STYLE);
      this.appendStyle(panelStyles.VIDEO_REWIND_NOTIFY_STYLE);
      this.appendStyle(panelStyles.VIDEO_REWIND_NOTIFY_ICON_STYLE);
      this.appendStyle(panelStyles.VIDEO_CONTAINER_ICON_I_STYLE);
      this.appendStyle(panelStyles.VIDEO_CONTAINER_NOTIFICATION_STYLE);
      this.appendStyle(panelStyles.VIDEO_CONTAINER_I_STYLE);
      this.appendStyle(panelStyles.VIDEO_CONTAINER_SPAN_FONT_STYLE);
      this.appendStyle(panelStyles.VIDEO_CONTAINER_ANIMATE_IN_STYLE);
      this.appendStyle(panelStyles.VIDEO_CONTAINER_ANIMATE_IN_I_STYLE);
      this.appendStyle(panelStyles.VIDEO_CONTAINER_ANIMATE_IN_FORWARD_I_PADDING_STYLE);
      this.appendStyle(panelStyles.VIDEO_CONTAINER_ANIMATE_IN_FORWARD_I_ANIM_STYLE);
      this.appendStyle(panelStyles.VIDEO_CONTAINER_ANIMATE_IN_REWIND_I_ANIM_STYLE);
      this.appendStyle(panelStyles.RIPPLE_KEYFRAMES);
      this.appendStyle(panelStyles.FADE_IN_LEFT_KEYFRAMES);
      this.appendStyle(panelStyles.FADE_IN_RIGHT_KEYFRAMES);
    }

    const videoContainerElement = document.createElement('div');
    videoContainerElement.className = 'video-container';

    const videoRewindNotifyElement = document.createElement('div');
    videoRewindNotifyElement.className = 'video-rewind-notify rewind notification';

    const rewindElement = document.createElement('div');
    rewindElement.className = 'rewind-icon icon';

    const rewindIconElement = document.createElement('i');
    rewindIconElement.className = 'left-triangle triangle';
    rewindIconElement.innerHTML = '◀◀◀';

    const rewindSpanElement = document.createElement('span');
    rewindSpanElement.className = 'rewind';
    rewindSpanElement.textContent = translate(this, '{n} seconds', { n: 10 });

    rewindElement.appendChild(rewindIconElement);
    rewindElement.appendChild(rewindSpanElement);
    videoRewindNotifyElement.appendChild(rewindElement);

    const videoForwardNotifyElement = document.createElement('div');
    videoForwardNotifyElement.className = 'video-forward-notify forward notification';

    const forwardElement = document.createElement('div');
    forwardElement.className = 'forward-icon icon';

    const forwardIconElement = document.createElement('i');
    forwardIconElement.className = 'right-triangle triangle';
    forwardIconElement.innerHTML = '▶▶▶';

    const forwardSpanElement = document.createElement('span');
    forwardSpanElement.className = 'forward';
    forwardSpanElement.textContent = translate(this, '{n} seconds', { n: 10 });

    forwardElement.appendChild(forwardIconElement);
    forwardElement.appendChild(forwardSpanElement);
    videoForwardNotifyElement.appendChild(forwardElement);

    this.rewindElement = videoRewindNotifyElement;
    this.forwardElement = videoForwardNotifyElement;
    this.rewindSpanElement = rewindSpanElement;
    this.forwardSpanElement = forwardSpanElement;

    videoContainerElement.appendChild(videoRewindNotifyElement);
    videoContainerElement.appendChild(videoForwardNotifyElement);
    const rtspOverWebSocketWrapperElement = this.ensureRTSPOverWebSocketWrapper();
    rtspOverWebSocketWrapperElement.appendChild(videoContainerElement);
    this.videoContainerElement = videoContainerElement;
    this.applyVideoContainerVisibility();

    if (this.video !== undefined && this.video !== null) {
      // The canvas's `width`/`height` attributes hold the decoded video's
      // intrinsic pixel buffer size (set to the real resolution, e.g.
      // 1920x1080, by CanvasRenderer/WebGLCanvas once frames arrive), which
      // is unrelated to how large it should be drawn on screen. Without an
      // explicit CSS size the canvas renders at that intrinsic size and
      // overflows the <rtsp-over-websocket> host's own box (e.g. 800x480).
      // `onRTSPOverWebSocketVideoMode` applies this same styling when it
      // replaces the tag on a canvas<->video mode change, but only if that
      // later replacement actually fires; setting it here up front makes
      // the fit unconditional.
      //
      // `object-fit: contain` (fixed; used to be missing) is what actually
      // keeps the real aspect ratio: width/height:100% alone stretches the
      // element to fill the host's box exactly, distorting the picture
      // whenever the host's box ratio (from its own CSS/attributes) doesn't
      // match the decoded video's — e.g. this element sized 640x320 (2:1)
      // showing a 640x480 (4:3) stream. `object-fit: contain` is supported
      // on <canvas> the same as <video> in every Chromium/Firefox/Safari
      // version this player otherwise targets (both are CSS "replaced
      // elements"), so this is unconditional for both tag modes — the
      // element's own box still fills 100% of the wrapper, but the actual
      // picture inside it now letterboxes/pillarboxes and centers instead
      // of stretching, regardless of tag mode or host aspect ratio.
      this.video.setAttribute('style', 'width: 100%;\r\nheight: 100%;\r\ndisplay: block;\r\nmargin-left: auto;\r\nmargin-right: auto;\r\nobject-fit: contain;');
      rtspOverWebSocketWrapperElement.appendChild(this.video);

      this.zoom_point = { x: 0, y: 0 };
      this.size = { w: this.width, h: this.height };
      this.pos = { x: 0, y: 0 };
      this.zoom_target = { x: 0, y: 0 };
      this.scale = 1;
    }

    // ONVIF metadata overlay -- mounted once as a further sibling in the
    // same wrapper `.video-container`/`this.video` already use, with the
    // same `position: absolute; width/height: 100%` pattern
    // `VIDEO_CONTAINER_STYLE` already establishes (see
    // docs/player/10-onvif-metadata-overlay.md), so it overlays the video
    // identically regardless of tagMode. Idempotent: `updateRendering()`
    // can run more than once per instance (e.g. a renderer-type change).
    if (this.onvifOverlay === undefined || this.onvifOverlay === null) {
      this.onvifOverlay = new OnvifOverlay(rtspOverWebSocketWrapperElement);
    }

    // Real problem, found live: `renderOnvifOverlay()` used to read
    // `rtspOverWebSocketWrapperElement.clientWidth`/`.clientHeight` directly,
    // every single time a metadata frame arrived. Reading a layout geometry
    // property right after `OnvifOverlay.render()`'s own DOM writes forces a
    // synchronous browser reflow ("layout thrashing") on every ONVIF
    // analytics frame -- and real analytics streams can send one of those
    // per video frame while an event is active, so this was recurring load
    // on the same main thread doing video decode/paint, not an occasional
    // spike (see docs/player/10-onvif-metadata-overlay.md's History for the
    // full writeup and benchmark). A `ResizeObserver` instead keeps
    // `this.onvifContainerSize` up to date only when the box actually
    // resizes (rare compared to metadata frames), so `renderOnvifOverlay()`
    // can read a plain cached field every time instead of touching layout.
    // Set up at most once per instance (idempotent, same as `onvifOverlay`
    // above); guarded for environments without `ResizeObserver` (falls back
    // to `renderOnvifOverlay()`'s own direct-read fallback).
    if ((this.onvifResizeObserver === undefined || this.onvifResizeObserver === null) && typeof ResizeObserver === 'function') {
      this.onvifContainerSize = {
        width: rtspOverWebSocketWrapperElement.clientWidth,
        height: rtspOverWebSocketWrapperElement.clientHeight
      };
      this.onvifResizeObserver = new ResizeObserver(() => {
        this.onvifContainerSize = {
          width: rtspOverWebSocketWrapperElement.clientWidth,
          height: rtspOverWebSocketWrapperElement.clientHeight
        };
        this.renderOnvifOverlay();
      });
      this.onvifResizeObserver.observe(rtspOverWebSocketWrapperElement);
    }

    // Legacy bug preserved: mixes the public `profile_number` getter with the
    // raw `_profile_number` field in the same condition (should have used
    // the getter consistently), and both duplicate the same well-formed
    // `_profile` check, so the guard is a bit more permissive than intended
    // but not actually broken for any real input shape.
    if (this._autoplay === true && (this._profile !== null || (this.profile_number !== null && this._profile_number)) && this._deviceType !== null) {
      if (this._deviceType === 'nvr') {
        if (this._channel !== null) {
          this.play();
        }
      } else {
        this.play();
      }
    }
  }

  private dispatch(event: string, data: Record<string, unknown>): void {
    if (this._channel !== null) {
      data.channelId = this._channel + 1;
    }
    if (this.getAttribute('id') !== null) {
      data.elementId = this.getAttribute('id');
    }

    const eventData = new CustomEvent(event, { bubbles: true, detail: data });
    this.dispatchEvent(eventData);
  }

  private statisticsDiv(): void {
    if (this._statistics || this.statistics === true) {
      if (this.statisticsElement !== undefined && this.statisticsElement !== null) {
        return;
      }

      const styleText = this.video.getAttribute('style');
      if (styleText !== null) {
        this.video.setAttribute('style', styleText);
      }

      if (!this.checkStyle('.channel_div')) {
        this.appendStyle(panelStyles.CHANNEL_DIV_STYLE);
      }

      if (!this.checkStyle('.statistics')) {
        this.appendStyle(panelStyles.STATISTICS_GROUP_STYLE);
        this.appendStyle(panelStyles.STATISTICS_STYLE);
        this.appendStyle(panelStyles.STATISTICS_DIV_STYLE);
        this.appendStyle(panelStyles.STATISTICS_SPAN_STYLE);
        this.appendStyle(panelStyles.STATISTICS_GRAPH_STYLE);
        this.appendStyle(panelStyles.STATISTICS_DATA_STYLE);
      }

      this.channelElement = document.createElement('div');
      const channelLabelElement = document.createElement('div');
      this.channelElement.appendChild(channelLabelElement);
      this.channelElement.setAttribute('class', 'channel_div');
      this.ensureRTSPOverWebSocketWrapper().appendChild(this.channelElement);
      this.channelLabelElement = channelLabelElement;

      this.statisticsElement = document.createElement('div');

      const resolutionElement = document.createElement('div');
      const resolutionLabelElement = document.createElement('span');
      resolutionLabelElement.innerText = 'Res';
      resolutionLabelElement.className = 'stat-label accent-cyan';
      const resolutionSpanElement = document.createElement('span');
      resolutionSpanElement.className = 'stat-value';
      resolutionElement.appendChild(resolutionLabelElement);
      resolutionElement.appendChild(resolutionSpanElement);

      const positionElement = document.createElement('div');
      const positionLabelElement = document.createElement('span');
      positionLabelElement.innerText = 'Pos';
      positionLabelElement.className = 'stat-label accent-cyan';
      const positionSpanElement = document.createElement('span');
      positionSpanElement.className = 'stat-value';
      positionElement.appendChild(positionLabelElement);
      positionElement.appendChild(positionSpanElement);

      const ratioElement = document.createElement('div');
      const ratioLabelElement = document.createElement('span');
      ratioLabelElement.innerText = 'Ratio';
      ratioLabelElement.className = 'stat-label accent-cyan';
      const ratioSpanElement = document.createElement('span');
      ratioSpanElement.className = 'stat-value';
      ratioElement.appendChild(ratioLabelElement);
      ratioElement.appendChild(ratioSpanElement);

      const codecElement = document.createElement('div');
      const codecLabelElement = document.createElement('span');
      codecLabelElement.innerText = 'Codec';
      codecLabelElement.className = 'stat-label accent-mint';
      const codecValuesElement = document.createElement('span');
      codecValuesElement.className = 'stat-values';
      const videoCodecSpanElement = document.createElement('span');
      videoCodecSpanElement.className = 'stat-value';
      const audioCodecSpanElement = document.createElement('span');
      audioCodecSpanElement.className = 'stat-value';
      codecValuesElement.appendChild(videoCodecSpanElement);
      codecValuesElement.appendChild(audioCodecSpanElement);
      codecElement.appendChild(codecLabelElement);
      codecElement.appendChild(codecValuesElement);

      // Text on top, line chart below — same position as Drops/Latency's
      // graphs, just a line chart (fixed 0 baseline, see renderLineChart())
      // instead of an intensity graph.
      const frameElement = document.createElement('div');
      const frameLabelElement = document.createElement('span');
      frameLabelElement.innerText = 'FPS';
      frameLabelElement.className = 'stat-label accent-mint';
      const frameContentElement = document.createElement('span');
      frameContentElement.className = 'stat-value stat-graph-column';
      const frameSpanElement = document.createElement('span');
      frameSpanElement.className = 'stat-value';
      frameContentElement.appendChild(frameSpanElement);
      // Line chart of recent decoded-fps samples — see
      // onRTSPOverWebSocketStatistics()'s 'fps' case (pushes into
      // fpsHistory) and renderLineChart().
      const fpsChartSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      fpsChartSvg.setAttribute('class', 'stat-chart chart-mint stat-chart-sm');
      fpsChartSvg.setAttribute('viewBox', '0 0 100 20');
      fpsChartSvg.setAttribute('preserveAspectRatio', 'none');
      const fpsChartPolyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      fpsChartSvg.appendChild(fpsChartPolyline);
      frameContentElement.appendChild(fpsChartSvg);
      frameElement.appendChild(frameLabelElement);
      frameElement.appendChild(frameContentElement);

      const framesElement = document.createElement('div');
      const framesLabelElement = document.createElement('span');
      framesLabelElement.innerText = 'Frames';
      framesLabelElement.className = 'stat-label accent-amber';
      const framesSpanElement = document.createElement('span');
      framesSpanElement.className = 'stat-value';
      framesElement.appendChild(framesLabelElement);
      framesElement.appendChild(framesSpanElement);

      // avg/Total are small text stacked above a line chart of the same
      // avg-bitrate history (renderLineChart(), like FPS's chart) rather
      // than inline stat-values next to a bar graph like the other rows —
      // requested explicitly, so this row's internal layout is a column
      // (stat-graph-column), not the shared row flex the label/value
      // pairs elsewhere use.
      const rateElement = document.createElement('div');
      const rateLabelElement = document.createElement('span');
      rateLabelElement.innerText = 'Rate';
      rateLabelElement.className = 'stat-label accent-amber';
      const rateContentElement = document.createElement('span');
      rateContentElement.className = 'stat-value stat-graph-column';
      const rateValuesElement = document.createElement('span');
      rateValuesElement.className = 'stat-values stat-values-sm';
      const rateAvgSpanElement = document.createElement('span');
      rateAvgSpanElement.className = 'stat-value';
      const rateTotalSpanElement = document.createElement('span');
      rateTotalSpanElement.className = 'stat-value';
      rateValuesElement.appendChild(rateAvgSpanElement);
      rateValuesElement.appendChild(rateTotalSpanElement);
      const rateChartSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      rateChartSvg.setAttribute('class', 'stat-chart chart-amber');
      rateChartSvg.setAttribute('viewBox', '0 0 100 20');
      rateChartSvg.setAttribute('preserveAspectRatio', 'none');
      const rateChartPolyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      rateChartSvg.appendChild(rateChartPolyline);
      rateContentElement.appendChild(rateValuesElement);
      rateContentElement.appendChild(rateChartSvg);
      rateElement.appendChild(rateLabelElement);
      rateElement.appendChild(rateContentElement);

      // Text on top, a shorter intensity graph strip below it — requested
      // explicitly, unlike Video/Audio RTP's Rate-style layout below.
      const dropsElement = document.createElement('div');
      const dropsLabelElement = document.createElement('span');
      dropsLabelElement.innerText = 'Drops';
      dropsLabelElement.className = 'stat-label accent-amber';
      const dropsContentElement = document.createElement('span');
      dropsContentElement.className = 'stat-value stat-graph-column';
      const dropsSpanElement = document.createElement('span');
      dropsSpanElement.className = 'stat-value';
      const dropsGraphElement = document.createElement('span');
      dropsGraphElement.className = 'stat-graph stat-graph-sm';
      dropsContentElement.appendChild(dropsSpanElement);
      dropsContentElement.appendChild(dropsGraphElement);
      dropsElement.appendChild(dropsLabelElement);
      dropsElement.appendChild(dropsContentElement);

      const chunkElement = document.createElement('div');
      const chunkLabelElement = document.createElement('span');
      chunkLabelElement.innerText = 'Chunk';
      chunkLabelElement.className = 'stat-label accent-pink';
      const chunkSpanElement = document.createElement('span');
      chunkSpanElement.className = 'stat-value';
      chunkElement.appendChild(chunkLabelElement);
      chunkElement.appendChild(chunkSpanElement);

      // Rate-style layout (small text stacked above a line chart) — requested
      // explicitly, unlike Drops/Latency's text-then-small-intensity-graph
      // layout above.
      const videoRtpElement = document.createElement('div');
      const videoRtpLabelElement = document.createElement('span');
      videoRtpLabelElement.innerText = 'Video RTP';
      videoRtpLabelElement.className = 'stat-label accent-blue';
      const videoRtpContentElement = document.createElement('span');
      videoRtpContentElement.className = 'stat-value stat-graph-column';
      const videoRtpValuesElement = document.createElement('span');
      videoRtpValuesElement.className = 'stat-values stat-values-sm';
      const videoRtpRecvSpanElement = document.createElement('span');
      videoRtpRecvSpanElement.className = 'stat-value';
      const videoRtpTotalRecvSpanElement = document.createElement('span');
      videoRtpTotalRecvSpanElement.className = 'stat-value';
      videoRtpValuesElement.appendChild(videoRtpRecvSpanElement);
      videoRtpValuesElement.appendChild(videoRtpTotalRecvSpanElement);
      const videoRtpChartSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      videoRtpChartSvg.setAttribute('class', 'stat-chart chart-blue');
      videoRtpChartSvg.setAttribute('viewBox', '0 0 100 20');
      videoRtpChartSvg.setAttribute('preserveAspectRatio', 'none');
      const videoRtpChartPolyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      videoRtpChartSvg.appendChild(videoRtpChartPolyline);
      videoRtpContentElement.appendChild(videoRtpValuesElement);
      videoRtpContentElement.appendChild(videoRtpChartSvg);
      videoRtpElement.appendChild(videoRtpLabelElement);
      videoRtpElement.appendChild(videoRtpContentElement);

      const audioRtpElement = document.createElement('div');
      const audioRtpLabelElement = document.createElement('span');
      audioRtpLabelElement.innerText = 'Audio RTP';
      audioRtpLabelElement.className = 'stat-label accent-blue';
      const audioRtpContentElement = document.createElement('span');
      audioRtpContentElement.className = 'stat-value stat-graph-column';
      const audioRtpValuesElement = document.createElement('span');
      audioRtpValuesElement.className = 'stat-values stat-values-sm';
      const audioRtpRecvSpanElement = document.createElement('span');
      audioRtpRecvSpanElement.className = 'stat-value';
      const audioRtpTotalRecvSpanElement = document.createElement('span');
      audioRtpTotalRecvSpanElement.className = 'stat-value';
      audioRtpValuesElement.appendChild(audioRtpRecvSpanElement);
      audioRtpValuesElement.appendChild(audioRtpTotalRecvSpanElement);
      const audioRtpChartSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      audioRtpChartSvg.setAttribute('class', 'stat-chart chart-blue');
      audioRtpChartSvg.setAttribute('viewBox', '0 0 100 20');
      audioRtpChartSvg.setAttribute('preserveAspectRatio', 'none');
      const audioRtpChartPolyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      audioRtpChartSvg.appendChild(audioRtpChartPolyline);
      audioRtpContentElement.appendChild(audioRtpValuesElement);
      audioRtpContentElement.appendChild(audioRtpChartSvg);
      audioRtpElement.appendChild(audioRtpLabelElement);
      audioRtpElement.appendChild(audioRtpContentElement);

      // Text on top, a shorter intensity graph strip below it — same
      // layout as Drops above.
      const latencyElement = document.createElement('div');
      const latencyLabelElement = document.createElement('span');
      latencyLabelElement.innerText = 'Latency';
      latencyLabelElement.className = 'stat-label accent-pink';
      const latencyContentElement = document.createElement('span');
      latencyContentElement.className = 'stat-value stat-graph-column';
      const latencySpanElement = document.createElement('span');
      latencySpanElement.className = 'stat-value';
      latencyContentElement.appendChild(latencySpanElement);
      latencyElement.appendChild(latencyLabelElement);
      latencyElement.appendChild(latencyContentElement);
      // Intensity graph of recent buffer/latency samples — see
      // onRTSPOverWebSocketStatistics()'s 'fps' case (pushes into
      // bufferHistory) and renderIntensityGraph().
      const bufferGraphElement = document.createElement('span');
      bufferGraphElement.className = 'stat-graph stat-graph-sm';
      latencyContentElement.appendChild(bufferGraphElement);

      const receivedElement = document.createElement('div');
      const receivedLabelElement = document.createElement('span');
      receivedLabelElement.innerText = 'Received';
      receivedLabelElement.className = 'stat-label accent-pink';
      const receivedValuesElement = document.createElement('span');
      receivedValuesElement.className = 'stat-values';
      const currentRecvSpanElement = document.createElement('span');
      currentRecvSpanElement.className = 'stat-value';
      const totalRecvSpanElement = document.createElement('span');
      totalRecvSpanElement.className = 'stat-value';
      receivedValuesElement.appendChild(currentRecvSpanElement);
      receivedValuesElement.appendChild(totalRecvSpanElement);
      receivedElement.appendChild(receivedLabelElement);
      receivedElement.appendChild(receivedValuesElement);

      const timestampElement = document.createElement('div');
      const timestampLabelElement = document.createElement('span');
      timestampLabelElement.innerText = 'Timestamp';
      timestampLabelElement.className = 'stat-label accent-slate';
      const timestampValuesElement = document.createElement('span');
      timestampValuesElement.className = 'stat-values';
      const timestampSpanElement = document.createElement('span');
      timestampSpanElement.className = 'stat-value';
      const timestampIntetvalSpanElement = document.createElement('span');
      timestampIntetvalSpanElement.className = 'stat-value';
      timestampValuesElement.appendChild(timestampSpanElement);
      timestampValuesElement.appendChild(timestampIntetvalSpanElement);
      timestampElement.appendChild(timestampLabelElement);
      timestampElement.appendChild(timestampValuesElement);

      // Separate, collapsible panel below the main one instead of a row
      // inside it — the raw JSON text here varies a lot in length per
      // event, and used to make the whole statistics panel visibly
      // resize/shift every time it changed (see STATISTICS_GROUP_STYLE's
      // comment). Collapsed by default; click the header to toggle.
      const dataPanelElement = document.createElement('div');
      dataPanelElement.className = 'statistics-data';
      const dataToggleElement = document.createElement('div');
      dataToggleElement.className = 'statistics-data-toggle';
      dataToggleElement.innerText = 'Data ▸';
      const dataContentElement = document.createElement('div');
      dataContentElement.className = 'statistics-data-content';
      dataToggleElement.addEventListener('click', () => {
        const expanded = dataPanelElement.classList.toggle('expanded');
        dataToggleElement.innerText = expanded ? 'Data ▾' : 'Data ▸';
      });
      dataPanelElement.appendChild(dataToggleElement);
      dataPanelElement.appendChild(dataContentElement);

      // Reuses applyNetworkStateDotClass()'s _networkState value (already
      // tracked for the separate standalone floating dot — see
      // networkstateDiv()) as a labeled row inside the statistics panel
      // too, with its own flat (non-pulsing) color mapping matching the
      // panel's plain accent-color convention — see
      // panelStyles.STATISTICS_GRAPH_STYLE's .network-dot.state-* rules.
      const networkElement = document.createElement('div');
      const networkLabelElement = document.createElement('span');
      networkLabelElement.innerText = 'Network';
      networkLabelElement.className = 'stat-label accent-cyan';
      const networkContentElement = document.createElement('span');
      networkContentElement.className = 'stat-value stat-graph-column';
      const networkRowElement = document.createElement('span');
      networkRowElement.className = 'network-label-row';
      const networkDotElement = document.createElement('span');
      networkDotElement.className = 'network-dot';
      const networkTextElement = document.createElement('span');
      networkRowElement.appendChild(networkDotElement);
      networkRowElement.appendChild(networkTextElement);
      networkContentElement.appendChild(networkRowElement);
      // Line chart of recent rfps-variance samples (VideoPlayer.ts's `set
      // rfps` computes it, parsed back out of the 0x1005 error's
      // `description` — see onRTSPOverWebSocketError()'s '0x1005' case).
      // Colored to match the current network-state dot (state-poor/fair/
      // good/very_good/excellent, see applyStatisticsNetworkState() and
      // panelStyles.STATISTICS_GRAPH_STYLE's `.stat-chart polyline.state-*`
      // rules) rather than one of the fixed per-row accent colors the other
      // charts use, since this one's color is itself the signal.
      const networkChartSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      networkChartSvg.setAttribute('class', 'stat-chart stat-chart-sm');
      networkChartSvg.setAttribute('viewBox', '0 0 100 20');
      networkChartSvg.setAttribute('preserveAspectRatio', 'none');
      const networkChartPolyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      networkChartSvg.appendChild(networkChartPolyline);
      networkContentElement.appendChild(networkChartSvg);
      networkElement.appendChild(networkLabelElement);
      networkElement.appendChild(networkContentElement);

      this.statisticsElement.appendChild(networkElement);
      this.statisticsElement.appendChild(resolutionElement);
      this.statisticsElement.appendChild(positionElement);
      this.statisticsElement.appendChild(ratioElement);
      this.statisticsElement.appendChild(codecElement);
      this.statisticsElement.appendChild(framesElement);
      this.statisticsElement.appendChild(rateElement);
      this.statisticsElement.appendChild(frameElement);
      this.statisticsElement.appendChild(dropsElement);
      this.statisticsElement.appendChild(videoRtpElement);
      this.statisticsElement.appendChild(audioRtpElement);
      this.statisticsElement.appendChild(latencyElement);
      this.statisticsElement.appendChild(chunkElement);
      this.statisticsElement.appendChild(receivedElement);
      this.statisticsElement.appendChild(timestampElement);

      this.statisticsElement.setAttribute('class', 'statistics');

      this.statisticsGroupElement = document.createElement('div');
      this.statisticsGroupElement.setAttribute('class', 'statistics-group');
      this.statisticsGroupElement.appendChild(this.statisticsElement);
      this.statisticsGroupElement.appendChild(dataPanelElement);
      this.ensureRTSPOverWebSocketWrapper().appendChild(this.statisticsGroupElement);

      this.resolutionElement = resolutionSpanElement;
      this.positionElement = positionSpanElement;
      this.ratioElement = ratioSpanElement;
      this.videoCodecElement = videoCodecSpanElement;
      this.audioCodecElement = audioCodecSpanElement;
      this.frameElement = frameSpanElement;
      this.framesElement = framesSpanElement;
      this.rateAvgElement = rateAvgSpanElement;
      this.rateTotalElement = rateTotalSpanElement;
      this.dropsElement = dropsSpanElement;
      this.videoRtpRecvElement = videoRtpRecvSpanElement;
      this.videoRtpTotalRecvElement = videoRtpTotalRecvSpanElement;
      this.audioRtpRecvElement = audioRtpRecvSpanElement;
      this.audioRtpTotalRecvElement = audioRtpTotalRecvSpanElement;
      this.latencyElement = latencySpanElement;
      this.chunkElement = chunkSpanElement;
      this.currentRecvElement = currentRecvSpanElement;
      this.totalRecvElement = totalRecvSpanElement;
      this.timestampElement = timestampSpanElement;
      this.timestampIntervalElement = timestampIntetvalSpanElement;
      this.dataElement = dataContentElement;
      this.networkStatDotElement = networkDotElement;
      this.networkStatTextElement = networkTextElement;
      this.networkVarianceChartElement = networkChartPolyline;
      this.fpsChartElement = fpsChartPolyline;
      this.bufferGraphElement = bufferGraphElement;
      this.videoRtpChartElement = videoRtpChartPolyline;
      this.audioRtpChartElement = audioRtpChartPolyline;
      this.rateChartElement = rateChartPolyline;
      this.dropsGraphElement = dropsGraphElement;
      this.applyStatisticsNetworkState();
    } else {
      if (this.statisticsElement !== undefined && this.statisticsElement !== null) {
        if (this.statisticsGroupElement !== undefined && this.statisticsGroupElement !== null) {
          this.statisticsGroupElement.remove();
          this.statisticsGroupElement = null;
        } else {
          this.statisticsElement.remove();
        }
        this.statisticsElement = null;
        this.removeAttribute('statistics');
        this.video.style.position = '';
      }
    }
  }

  /** Refreshes the statistics panel's Network row from `_networkState` —
   * called both when the panel is (re)built and whenever `_networkState`
   * itself changes (see the '0x1005' error-code handler), independent of
   * whether the separate standalone floating dot (networkstateDiv(),
   * gated on the unrelated `network` attribute) is also showing. */
  private applyStatisticsNetworkState(): void {
    if (this.networkStatDotElement === undefined || this.networkStatDotElement === null) return;
    this.networkStatDotElement.setAttribute('class', 'network-dot state-' + this._networkState);
    if (this.networkStatTextElement !== undefined && this.networkStatTextElement !== null) {
      this.networkStatTextElement.textContent = this._networkState.replace('_', ' ');
    }
    if (this.networkVarianceChartElement !== undefined && this.networkVarianceChartElement !== null) {
      this.networkVarianceChartElement.setAttribute('class', 'state-' + this._networkState);
    }
  }

  /** `.video-container` (VIDEO_CONTAINER_STYLE) is a `position: absolute`,
   * full-size sibling of `this.video` in the DOM, added for the rewind/
   * forward tap-notification overlays — but a positioned element paints
   * above a plain-flow (`position: static`) sibling regardless of DOM
   * order, so it always sits on top of the video's own native `controls`
   * bar, hiding it, whenever controls are on. Hide the container while
   * controls are showing (nothing else currently needs it visible at the
   * same time as controls) and restore it once controls are off again.
   *
   * The ONVIF metadata overlay (`this.onvifOverlay`, see
   * docs/player/10-onvif-metadata-overlay.md) is a second `position:
   * absolute` sibling with this exact same property, added after this
   * method already existed — real bug, reported live: once the "ONVIF
   * Event" toggle is on, its overlay div sits above the native controls bar
   * the same way `videoContainerElement` does, which visually swallows the
   * controls bar's own overflow "more options" popup even though the
   * overlay itself is `pointer-events: none`. `setSuppressed()` forces it
   * hidden while controls are showing without touching the user's own
   * on/off preference (`setVisible()`), so it reappears on its own the
   * moment controls are turned back off. */
  private applyVideoContainerVisibility(): void {
    if (this.videoContainerElement !== undefined && this.videoContainerElement !== null) {
      this.videoContainerElement.style.display = this._controls ? 'none' : '';
    }
    this.onvifOverlay?.setSuppressed(this._controls);
  }

  /** Refreshes the context menu's Audio group (mute toggle switch + 1-5
   * volume-level picker) from the player's actual state — called when the
   * menu is (re)built, every time it's shown (state may have changed
   * through some other path since it was last opened — a direct
   * .mute()/.unmute()/.volume call, or nothing having connected yet at
   * build time), and right after a click on either control for immediate
   * feedback.
   *
   * `ismute` throws in two genuinely different cases that both need
   * handling here: `this.player` being null (nothing connected yet), and —
   * confirmed live, this is the common one — StreamPlayer.isMute() itself
   * throwing "The current profile is not support audio in" whenever the
   * connected stream has no negotiated audio RTP session at all (a
   * video-only profile/source). That second case isn't "muted", it's
   * "nothing to unmute" — rendered as a disabled toggle (`.disabled`, "N/A")
   * rather than a normal actionable Off a click could turn on, so it stops
   * looking like the toggle silently failed to do anything. */
  private applyAudioMenuState(): void {
    if (this.audioToggleSwitchElement === undefined || this.audioToggleSwitchElement === null) return;
    let muted = true;
    let available = this.player !== undefined && this.player !== null;
    if (available) {
      try {
        muted = this.ismute;
      } catch {
        available = false;
      }
    }
    this.audioToggleSwitchElement.classList.toggle('on', available && !muted);
    this.audioToggleSwitchElement.classList.toggle('disabled', !available);
    if (this.audioToggleStateElement !== undefined && this.audioToggleStateElement !== null) {
      // A status dot (matches the Network row's dot+state convention)
      // rather than text — the switch's own position already reads as On/
      // Off; the dot's color carries the "no audio available" case text
      // can't compactly show inline, with the full word still reachable
      // as a tooltip.
      this.audioToggleStateElement.setAttribute('title', translate(this, !available ? 'Not available' : muted ? 'Off' : 'On'));
    }
    if (this.audioVolumeRowElement !== undefined && this.audioVolumeRowElement !== null) {
      this.audioVolumeRowElement.style.display = available && !muted ? 'flex' : 'none';
    }
    if (this.audioVolumeButtons !== undefined && this.audioVolumeButtons !== null) {
      let currentVolume = -1;
      if (available && !muted) {
        try {
          currentVolume = this.getAudioVolume();
        } catch {
          currentVolume = -1;
        }
      }
      for (const button of this.audioVolumeButtons) {
        const level = Number(button.getAttribute('data-volume'));
        button.classList.toggle('filled', level <= currentVolume);
        button.classList.toggle('active', level === currentVolume);
      }
    }
    this.updateContextMenu();
  }

  /** REQ-PLY-115 (revised): the "ONVIF Event" toggle row is now always
   *  present in the context menu -- previously it stayed `display: none`
   *  entirely until at least one `VideoAnalytics` frame had been received,
   *  which real-world testing reported as the row having "disappeared"
   *  (a camera/profile that never sends ONVIF analytics metadata hid the
   *  control with no visible explanation, indistinguishable from a bug).
   *  Now matches the Audio group's own convention instead: always visible,
   *  a status dot (`onvifOverlayStateElement`, same dot+`title` pattern as
   *  `audioToggleStateElement`) carries the "no data yet" bit that would
   *  otherwise need hiding the whole row. The switch itself stays
   *  interactive even before any metadata arrives -- turning it on early is
   *  harmless (`renderOnvifOverlay()` already no-ops until a frame is
   *  cached; see that method's own comment) and lets the toggle be
   *  pre-armed before the first analytics event fires. Called both from
   *  `onRTSPOverWebSocketMeta()` (metadata may arrive before the context
   *  menu is ever built -- see `contextmenuDiv()`'s lazy,
   *  built-on-first-right-click construction) and once from
   *  `contextmenuDiv()` itself right after building the row, to cover
   *  metadata that arrived first. */
  private applyOnvifOverlayMenuState(): void {
    if (this.onvifOverlayRowElement === undefined || this.onvifOverlayRowElement === null) return;
    // Display itself is decided by applyOnvifEventMenuStructure() ("Object
    // Detection" row vs. the Smoke/Fire/Early Fire Detection rows, per
    // `earlyFireDetection` -- REQ-PLY-130) -- this method only ever needs to
    // refresh the status dot below, not fight over `style.display`.
    this.applyOnvifEventMenuStructure();
    if (this.onvifOverlayStateElement !== undefined && this.onvifOverlayStateElement !== null) {
      const received = this.hasReceivedOnvifMetadata === true;
      this.onvifOverlayStateElement.classList.toggle('active', received);
      this.onvifOverlayStateElement.setAttribute('title', received ? 'Receiving ONVIF metadata' : 'Waiting for ONVIF metadata');
    }
  }

  /** REQ-PLY-130 (supersedes REQ-PLY-121's own gating): the "Onvif Event"
   *  group (`onvifEventGroupElement`) is now always shown, for every
   *  channel, per explicit user answer -- unlike the earlier version of this
   *  method, which chose between a flat toggle row and this group depending
   *  on `earlyFireDetection`. What still varies per channel is *which rows*
   *  inside the group's submenu are visible, same
   *  always-show-the-group-hide-individual-rows shape
   *  `applyTemperatureMenuState()` already uses for the Temperature group:
   *  - "Object Detection" (`onvifOverlayRowElement`, the renamed former flat
   *    toggle) shows only when `earlyFireDetection` is falsy -- a channel
   *    with Early Fire Detection already covers its objects via the more
   *    specific "Smoke"/"Fire" rows below, so showing both would be
   *    redundant.
   *  - "Smoke"/"Fire"/"Early Fire Detection" (`smokeRowElement`/
   *    `fireRowElement`/`earlyFireDetectionRowElement`) show only when
   *    `earlyFireDetection` is truthy -- unchanged from REQ-PLY-121/128.
   *  - "Motion Detection" (`motionDetectionRowElement`) shows only when the
   *    `motionDetection` capability flag (REQ-PLY-136, revising REQ-PLY-131's
   *    original always-shown design) is truthy -- independent of
   *    `earlyFireDetection`, gated by its own `attributes.cgi`-derived flag
   *    instead.
   *  `onvifOverlayRowElement`'s own default display is `flex` (a horizontal
   *  label+controls row, see its own CSS, shared by every `.onvif-overlay-row`
   *  sibling here), not `''`. */
  private applyOnvifEventMenuStructure(): void {
    if (this.onvifEventGroupElement !== undefined && this.onvifEventGroupElement !== null) {
      this.onvifEventGroupElement.style.display = '';
    }
    if (this.onvifOverlayRowElement !== undefined && this.onvifOverlayRowElement !== null) {
      this.onvifOverlayRowElement.style.display = this._earlyFireDetection ? 'none' : 'flex';
    }
    if (this.smokeRowElement !== undefined && this.smokeRowElement !== null) {
      this.smokeRowElement.style.display = this._earlyFireDetection ? '' : 'none';
    }
    if (this.fireRowElement !== undefined && this.fireRowElement !== null) {
      this.fireRowElement.style.display = this._earlyFireDetection ? '' : 'none';
    }
    if (this.earlyFireDetectionRowElement !== undefined && this.earlyFireDetectionRowElement !== null) {
      this.earlyFireDetectionRowElement.style.display = this._earlyFireDetection ? '' : 'none';
    }
    if (this.motionDetectionRowElement !== undefined && this.motionDetectionRowElement !== null) {
      this.motionDetectionRowElement.style.display = this._motionDetection ? '' : 'none';
    }
    // "Fire Detection" (REQ-PLY-141) -- deliberately NOT gated by any
    // capability flag (unlike Motion Detection above), per the user's own
    // explicit choice when asked directly: always shown for every channel,
    // same as Motion Detection's own original REQ-PLY-131 design before it
    // later grew `_motionDetection` capability gating.
    if (this.fireDetectionRowElement !== undefined && this.fireDetectionRowElement !== null) {
      this.fireDetectionRowElement.style.display = '';
    }
    // "Digital Input"/"Relay"/"Audio Detection" (REQ-PLY-142) -- same
    // deliberately-not-capability-gated shape as "Fire Detection" above.
    if (this.digitalInputRowElement !== undefined && this.digitalInputRowElement !== null) {
      this.digitalInputRowElement.style.display = '';
    }
    if (this.relayRowElement !== undefined && this.relayRowElement !== null) {
      this.relayRowElement.style.display = '';
    }
    if (this.audioDetectionRowElement !== undefined && this.audioDetectionRowElement !== null) {
      this.audioDetectionRowElement.style.display = '';
    }
  }

  /** REQ-PLY-135: "Coordinate"/"Difference"/"Temperature" no longer sit in
   *  their own standalone group -- they're flat rows inside "Onvif Event"
   *  now (always shown, REQ-PLY-130), so unlike the pre-REQ-PLY-135 version
   *  of this method there is no parent-group `display` to toggle here
   *  anymore, only each row's own. Each row's visibility is the AND of its
   *  own `attributes.cgi` capability flag (where it has one) and
   *  `_temperatureRoiEnable` (REQ-PLY-134, the live `eventsources.cgi`
   *  `Enable` flag) -- confirmed live that `BoxTemperatureDetection`/
   *  `TemperatureDifference` are independent per-channel `attributes.cgi`
   *  flags, so a channel could in principle support one without the other;
   *  "Temperature" has no `attributes.cgi` capability of its own, so
   *  `_temperatureRoiEnable` is its only gate. Called from all three
   *  setters (`temperatureDetection`/`temperatureDifference`/
   *  `temperatureRoiEnable`) and once from `contextmenuDiv()` right after
   *  building the rows, so a flag set either before or after the first
   *  right-click (menu construction is lazy, on-first-right-click, same as
   *  `applyOnvifOverlayMenuState()`'s own reasoning) is honored correctly. */
  private applyTemperatureMenuState(): void {
    if (this.temperatureCoordinateRowElement !== undefined && this.temperatureCoordinateRowElement !== null) {
      this.temperatureCoordinateRowElement.style.display = this._temperatureDetection && this._temperatureRoiEnable ? '' : 'none';
    }
    if (this.temperatureDifferenceRowElement !== undefined && this.temperatureDifferenceRowElement !== null) {
      this.temperatureDifferenceRowElement.style.display = this._temperatureDifference && this._temperatureRoiEnable ? '' : 'none';
    }
    if (this.temperatureRoiRowElement !== undefined && this.temperatureRoiRowElement !== null) {
      this.temperatureRoiRowElement.style.display = this._temperatureRoiEnable ? '' : 'none';
    }
  }

  /** Generic rolling-history line-chart renderer, normalized against the
   * history's own local min/max (not against 0) so it reads as an actual
   * "intensity" chart — subtle relative variation stays visible — rather
   * than a mostly-flat line when the underlying values happen to be large
   * relative to their own variance (e.g. FPS hovering 28-30). */
  /** Fixed at 0, not the history's local min (unlike renderIntensityGraph()) —
   * a line chart's vertical position needs to carry absolute meaning (e.g.
   * FPS near the bottom vs. near the top of the strip tells you whether
   * it's actually near 0 or near its usual value); local-min normalization
   * would make a healthy 28-30fps run and an unhealthy 2-4fps run look
   * identical, since both would fill the same visual range. Only the top
   * (the local max) auto-scales, so the chart still uses the available
   * height well. */
  private renderLineChart(target: SVGPolylineElement | null | undefined, history: number[]): void {
    if (target === undefined || target === null) return;
    const max = Math.max(...history, 1e-6);
    const count = history.length;
    const points = history
      .map((value, index) => {
        const x = count > 1 ? (index / (count - 1)) * 100 : 100;
        const y = 20 - (value / max) * 20;
        return x.toFixed(1) + ',' + y.toFixed(1);
      })
      .join(' ');
    target.setAttribute('points', points);
  }

  /** Generic rolling-history intensity graph renderer — a strip of
   * full-height cells (oldest to newest, left to right — a timeline, same
   * rolling window `history` already keeps) where color *intensity*
   * (opacity here, not height) encodes each sample's value, normalized
   * against the history's own local min/max rather than against 0 (see
   * renderLineChart()'s comment — same reasoning, so a low-variance run
   * still shows visible relative differences instead of reading as flat). */
  private renderIntensityGraph(target: HTMLElement | null | undefined, history: number[]): void {
    if (target === undefined || target === null) return;
    const min = history.length > 0 ? Math.min(...history) : 0;
    const max = history.length > 0 ? Math.max(...history) : 1;
    const range = Math.max(max - min, 1e-6);
    target.innerHTML = '';
    for (const value of history) {
      const cell = document.createElement('span');
      cell.className = 'stat-graph-bar';
      const intensity = (value - min) / range;
      cell.style.opacity = (0.15 + intensity * 0.85).toFixed(2);
      target.appendChild(cell);
    }
  }

  private networkstateDiv(): void {
    if (this._network) {
      if (!this.checkStyle('.network_state_wrapper')) {
        this.appendStyle(panelStyles.NETWORK_STATE_WRAPPER_STYLE);
        this.appendStyle(panelStyles.REDUCED_MOTION_STYLE);
      }
      if (!this.checkStyle('.ball')) {
        this.appendStyle(panelStyles.BALL_STYLE);
      }
      if (!this.checkStyle('.ball:hover')) {
        this.appendStyle(panelStyles.BALL_HOVER_STYLE);
      }

      for (const name of ['darkred', 'red', 'lightgreen', 'yellowgreen', 'green', 'yellow', 'orange'] as const) {
        const kf = panelStyles.NETWORK_DOT_KEYFRAMES[name];
        if (!this.checkStyle(`@-webkit-keyframes ${name}`)) {
          this.appendStyle(kf.webkit);
        }
        if (!this.checkStyle(`@-moz-keyframes ${name}`)) {
          this.appendStyle(kf.moz);
        }
      }
      for (const name of ['darkred', 'red', 'yellow', 'lightgreen', 'yellowgreen'] as const) {
        if (!this.checkStyle(`.${name}`)) {
          this.appendStyle(panelStyles.DARK_BALL_ANIMATION_STYLES[name]);
        }
      }

      if (this.networkStateElement === undefined || this.networkStateElement === null) {
        this.networkStateElement = document.createElement('div');
        this.dotElement = document.createElement('div');
        this.dotElement.setAttribute('role', 'button');
        this.dotElement.tabIndex = 0;
        this.dotElement.addEventListener('click', () => {
          const statisticsAttributeValue = this.getAttribute('statistics');
          if (statisticsAttributeValue === 'false') {
            this.removeAttribute('statistics');
          } else {
            this.setAttribute('statistics', '');
          }
        });
        this.dotElement.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation(); // Space also pauses, with `shortcuts`
          (event.currentTarget as HTMLElement).click();
        });
        this.applyNetworkStateDotClass();
        this.networkStateElement.appendChild(this.dotElement);
        this.networkStateElement.setAttribute('class', 'network_state_wrapper');
        this.appendChild(this.networkStateElement);
      } else if (this.networkStateElement !== undefined && this.networkStateElement !== null && this.dotElement !== undefined && this.dotElement !== null) {
        this.applyNetworkStateDotClass();
      }
    }
  }

  private applyNetworkStateDotClass(): void {
    const dot = this.dotElement as HTMLElement;
    switch (this._networkState) {
      case 'poor':
        dot.setAttribute('class', 'darkred ball');
        break;
      case 'fair':
        dot.setAttribute('class', 'red ball');
        break;
      case 'good':
        dot.setAttribute('class', 'yellow ball');
        break;
      case 'very_good':
        dot.setAttribute('class', 'yellowgreen ball');
        break;
      case 'excellent':
        dot.setAttribute('class', 'lightgreen ball');
        break;
    }
    // The color alone says nothing to a screen reader, or to someone who cannot tell red from green.
    const label = translate(this, 'Network: {state}', { state: translate(this, this._networkState.replace('_', ' ') as Text) });
    dot.setAttribute('aria-label', label);
    dot.title = label;
  }

  /** Clamps `this.contextmenuElement`'s current `left`/`top` so it stays
   *  inside both `this`'s own local box (its containing block) and the
   *  actual browser viewport -- see contextmenuDiv()'s boundary-clamp
   *  comment at its original call site for the full reasoning. Factored out
   *  so it can also be re-run after a `.submenu-trigger` row is
   *  expanded/collapsed (the inline `.submenu` panel, not a flyout, grows/
   *  shrinks the menu's own height in place -- see CONTEXT_MENU_AUDIO_STYLE
   *  for why that replaced the old flyout submenu), not just once when the
   *  menu first opens. Requires the menu to already be `display: block` to
   *  get a real `offsetWidth`/`offsetHeight`; a no-op if the menu hasn't
   *  been built yet. */
  private clampContextMenuPosition(): void {
    const el = this.contextmenuElement;
    if (el === undefined || el === null) return;

    const containerRect = this.getBoundingClientRect();
    const viewportMaxLeft = window.innerWidth - containerRect.left - el.offsetWidth;
    const viewportMaxTop = window.innerHeight - containerRect.top - el.offsetHeight;
    const maxLeft = Math.max(0, Math.min(this.clientWidth - el.offsetWidth, viewportMaxLeft));
    const maxTop = Math.max(0, Math.min(this.clientHeight - el.offsetHeight, viewportMaxTop));

    const currentLeft = parseFloat(el.style.left) || 0;
    const currentTop = parseFloat(el.style.top) || 0;
    if (currentLeft > maxLeft) el.style.left = `${maxLeft}px`;
    if (currentTop > maxTop) el.style.top = `${maxTop}px`;
  }

  private internals: ElementInternals | null = null;
  private languageObserver: MutationObserver | null = null;
  private statusElement: HTMLElement | null = null;
  private lostConnection = false;

  /** REQ-PLY-176: role and name of the player. Through ElementInternals, so that they are only the
   * default: `role` and `aria-label` on the element win, and the page finds no attribute it did not set. */
  private applyAccessibleName(): void {
    try {
      this.internals ??= this.attachInternals();
      this.internals.role = 'group';
      this.internals.ariaLabel = this._channel === null ? translate(this, 'Video') : translate(this, 'Video, channel {n}', { n: this._channel + 1 });
    } catch {
      // A browser without it, or jsdom, which has it half: no name is no reason not to play.
    }
  }

  /** REQ-PLY-175: everything on the screen again in the language of the page. */
  private applyLanguage(): void {
    this.applyAccessibleName();
    if (this.dotElement !== undefined && this.dotElement !== null) this.applyNetworkStateDotClass();
    this.applyAudioMenuState(); // also the rest of the menu
  }

  /** REQ-PLY-176: tells a screen reader, once each, that the stream is lost, back, or given up. */
  private announce(text: Text): void {
    if (this.statusElement === null) {
      this.statusElement = document.createElement('div');
      this.statusElement.setAttribute('role', 'status');
      this.statusElement.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
      this.appendChild(this.statusElement);
    }
    // Later: a screen reader only reads changes of an area it already knows.
    const element = this.statusElement;
    setTimeout(() => (element.textContent = translate(this, text)), 100);
  }

  /** Texts in the language of the page, and states for a screen reader. */
  private updateContextMenu(): void {
    if (this.contextmenuElement === undefined || this.contextmenuElement === null) return;
    const states: Record<string, boolean> = {
      'Statistics': this.statistics === true, 'Network State': this._network === true, 'Controls': this._controls === true,
      'Channel': this._channelLabel === true, 'Minimap': this._minimap === true, 'Show bestshot': this._showBestshot === true
    };
    updateMenu(this.contextmenuElement, (text) => states[text] === true);
  }

  private contextmenuDiv(e?: MouseEvent): void {
    if (!this.checkStyle('.menu')) {
      this.appendStyle(panelStyles.CONTEXT_MENU_STYLE);
      this.appendStyle(panelStyles.CONTEXT_MENU_OPTIONS_STYLE);
      this.appendStyle(panelStyles.CONTEXT_MENU_OPTION_STYLE);
      this.appendStyle(panelStyles.CONTEXT_MENU_OPTION_HOVER_STYLE);
      this.appendStyle(panelStyles.CONTEXT_MENU_BUTTON_STYLE);
      this.appendStyle(panelStyles.CONTEXT_MENU_AUDIO_STYLE);
      this.appendStyle(panelStyles.UI_SWITCH_STYLE);
      this.appendStyle(panelStyles.ONVIF_MOTION_DETECTION_STYLE);
      this.appendStyle(panelStyles.ONVIF_TEMPERATURE_DIFFERENCE_STYLE);
      this.appendStyle(panelStyles.CONTEXT_MENU_DEWARP_STYLE);
      this.appendStyle(panelStyles.CONTEXT_MENU_FOCUS_STYLE);
      this.appendStyle(panelStyles.REDUCED_MOTION_STYLE);
    }

    const toggleMenu = (command: 'show' | 'hide'): void => {
      if (this.contextmenuElement === undefined || this.contextmenuElement === null) return;
      const hadFocus = this.contextmenuElement.contains(document.activeElement);
      this.contextmenuElement.style.display = command === 'show' ? 'block' : 'none';
      this.menuVisible = command === 'show';
      if (command === 'hide' && hadFocus) this.focus();
    };

    if (typeof this.contextmenuElement === 'undefined' || this.contextmenuElement === null) {
      this.contextmenuElement = document.createElement('div');
      this.contextmenuElement.setAttribute('class', 'menu');
      this.contextmenuElement.setAttribute('id', 'contextmenu');

      this.menuOptionElement = document.createElement('div');
      this.menuOptionElement.setAttribute('class', 'menu-options');

      for (const label of ['Statistics', 'Network State', 'FullScreen', 'Controls', 'Channel', 'Minimap', 'Show bestshot', 'Save diagnostics']) {
        const subMenuOptionElement = document.createElement('div');
        subMenuOptionElement.setAttribute('class', 'menu-option button');
        subMenuOptionElement.innerHTML = label;
        this.menuOptionElement.appendChild(subMenuOptionElement);
      }

      // Fisheye "Dewarp" group: one row per layout (FISHEYE_DEWARP_MODES),
      // shown only while `fisheye` is set (applyDewarpMenuState()). Same
      // inline-expanding `.submenu-trigger` shape as the Audio group below;
      // rows are matched by `data-dewarp-mode` in the click handler, never by
      // label text (the flat items above are matched by innerHTML).
      const dewarpGroupElement = document.createElement('div');
      dewarpGroupElement.setAttribute('class', 'menu-option submenu-trigger dewarp-group');
      const dewarpHeaderElement = document.createElement('div');
      dewarpHeaderElement.setAttribute('class', 'submenu-trigger-header');
      const dewarpLabelElement = document.createElement('span');
      dewarpLabelElement.setAttribute('class', 'submenu-trigger-label');
      dewarpLabelElement.textContent = 'Dewarp';
      const dewarpArrowElement = document.createElement('span');
      dewarpArrowElement.setAttribute('class', 'submenu-trigger-arrow');
      dewarpArrowElement.textContent = '›';
      dewarpHeaderElement.appendChild(dewarpLabelElement);
      dewarpHeaderElement.appendChild(dewarpArrowElement);
      dewarpGroupElement.appendChild(dewarpHeaderElement);
      const dewarpSubmenuElement = document.createElement('div');
      dewarpSubmenuElement.setAttribute('class', 'submenu dewarp-submenu');
      this.dewarpModeRows = FISHEYE_DEWARP_MODES.map(({ mode, label }) => {
        const row = document.createElement('div');
        row.setAttribute('class', 'menu-option dewarp-mode-row');
        row.setAttribute('data-dewarp-mode', mode);
        row.textContent = label;
        dewarpSubmenuElement.appendChild(row);
        return row;
      });
      dewarpGroupElement.appendChild(dewarpSubmenuElement);
      this.menuOptionElement.appendChild(dewarpGroupElement);
      this.dewarpGroupElement = dewarpGroupElement;
      this.applyDewarpMenuState();

      // Audio group: independent of the `Controls` item above (native
      // <video> controls also expose their own volume UI, but this works
      // whether or not those are on) — a single "Audio" parent row that
      // reveals a flyout submenu (hover, matching a native OS context menu's
      // own ">"-triggered submenu convention — the rest of this menu is
      // click-driven, but nothing else here nests) containing an "On/Off"
      // mute toggle mirroring `ismute` and a "Volume" 1-5 level picker
      // (setAudioVolume()'s valid range) that only shows while unmuted.
      // Previously these were two flat rows directly under a non-interactive
      // "Audio" grouping div; restructured into an actual submenu per
      // explicit user request. See applyAudioMenuState() for how the
      // contents stay in sync with actual player state, and
      // CONTEXT_MENU_SUBMENU_STYLE for the flyout positioning/hover-reveal
      // CSS — note that flyout, unlike the top-level `.menu` itself, does
      // NOT reflow off the container's right edge (no equivalent of
      // contextmenuDiv()'s own maxLeft/maxTop clamp); accepted as a known
      // simplification since this menu's min-width keeps the flyout well
      // within typical player widths in practice.
      const audioSeparatorElement = document.createElement('div');
      audioSeparatorElement.setAttribute('class', 'menu-separator');
      this.menuOptionElement.appendChild(audioSeparatorElement);

      const audioGroupElement = document.createElement('div');
      audioGroupElement.setAttribute('class', 'menu-option submenu-trigger');
      // Header (label + arrow) lives in its own flex row, separate from
      // `.submenu` below -- `.submenu-trigger` itself is block-level (not
      // flex), so this header row and the inline `.submenu` panel stack
      // vertically as ordinary block children instead of being laid out
      // side-by-side as flex siblings. See CONTEXT_MENU_AUDIO_STYLE.
      const audioGroupHeaderElement = document.createElement('div');
      audioGroupHeaderElement.setAttribute('class', 'submenu-trigger-header');
      const audioGroupLabelElement = document.createElement('span');
      audioGroupLabelElement.setAttribute('class', 'submenu-trigger-label');
      audioGroupLabelElement.textContent = 'Audio';
      const audioGroupArrowElement = document.createElement('span');
      audioGroupArrowElement.setAttribute('class', 'submenu-trigger-arrow');
      audioGroupArrowElement.textContent = '›';
      audioGroupHeaderElement.appendChild(audioGroupLabelElement);
      audioGroupHeaderElement.appendChild(audioGroupArrowElement);
      audioGroupElement.appendChild(audioGroupHeaderElement);

      const audioSubmenuElement = document.createElement('div');
      audioSubmenuElement.setAttribute('class', 'submenu audio-submenu');

      const audioToggleRowElement = document.createElement('div');
      audioToggleRowElement.setAttribute('class', 'menu-option audio-toggle-row');
      const audioToggleLabelElement = document.createElement('span');
      audioToggleLabelElement.setAttribute('class', 'audio-toggle-label');
      audioToggleLabelElement.textContent = 'On/Off';
      const audioToggleSwitchElement = document.createElement('span');
      audioToggleSwitchElement.setAttribute('class', 'audio-toggle-switch');
      audioToggleSwitchElement.setAttribute('data-action', 'toggle-mute');
      const audioToggleTrackElement = document.createElement('span');
      audioToggleTrackElement.setAttribute('class', 'audio-toggle-track');
      const audioToggleThumbElement = document.createElement('span');
      audioToggleThumbElement.setAttribute('class', 'audio-toggle-thumb');
      audioToggleTrackElement.appendChild(audioToggleThumbElement);
      const audioToggleStateElement = document.createElement('span');
      audioToggleStateElement.setAttribute('class', 'audio-toggle-state-dot');
      audioToggleSwitchElement.appendChild(audioToggleTrackElement);
      audioToggleSwitchElement.appendChild(audioToggleStateElement);
      audioToggleRowElement.appendChild(audioToggleLabelElement);
      audioToggleRowElement.appendChild(audioToggleSwitchElement);
      audioSubmenuElement.appendChild(audioToggleRowElement);

      const audioVolumeRowElement = document.createElement('div');
      audioVolumeRowElement.setAttribute('class', 'menu-option audio-volume-row');
      const audioVolumeLabelElement = document.createElement('span');
      audioVolumeLabelElement.setAttribute('class', 'audio-volume-label');
      audioVolumeLabelElement.textContent = 'Volume';
      const audioVolumeLevelsElement = document.createElement('span');
      audioVolumeLevelsElement.setAttribute('class', 'audio-volume-levels');
      const audioVolumeButtons: HTMLElement[] = [];
      for (let level = 1; level <= 5; level++) {
        const audioVolumeLevelElement = document.createElement('span');
        audioVolumeLevelElement.setAttribute('class', 'audio-volume-level');
        audioVolumeLevelElement.setAttribute('data-volume', String(level));
        audioVolumeLevelElement.setAttribute('title', 'Volume ' + level);
        audioVolumeLevelsElement.appendChild(audioVolumeLevelElement);
        audioVolumeButtons.push(audioVolumeLevelElement);
      }
      audioVolumeRowElement.appendChild(audioVolumeLabelElement);
      audioVolumeRowElement.appendChild(audioVolumeLevelsElement);
      audioSubmenuElement.appendChild(audioVolumeRowElement);

      audioGroupElement.appendChild(audioSubmenuElement);
      this.menuOptionElement.appendChild(audioGroupElement);

      this.audioToggleSwitchElement = audioToggleSwitchElement;
      this.audioToggleStateElement = audioToggleStateElement;
      this.audioVolumeRowElement = audioVolumeRowElement;
      this.audioVolumeButtons = audioVolumeButtons;

      // Real bug fix, reported directly by the user: applyAudioMenuState()
      // was only ever called from this menu's own build/show/click flow
      // (menu build above, toggleMenu('show') below, and the toggle-mute/
      // data-volume click handlers further down) -- so it only ever
      // reflected mute()/unmute()/setAudioVolume() calls made *through this
      // menu itself*. An external caller (the host page's own Unmute
      // button, or any other code calling .mute()/.unmute()/.volume=
      // directly on this element) changes the real `ismute`/volume state
      // via `changemute`/`changevolume` (dispatched from mute()/unmute()/
      // setAudioVolume() below), but this switch never re-rendered from
      // that -- staying on whatever it last showed until the menu happened
      // to be rebuilt or shown again, which could show a stale "Off" for an
      // already-unmuted stream. Listening for those two events here (`this`
      // listening to itself -- no window-level listener, so no
      // disconnectedCallback() teardown needed, same reasoning
      // boundWindowClickHideMenuHandler's own comment gives for why *that*
      // one does need it) makes the switch/volume levels live-sync with
      // actual player state regardless of what changed it.
      this.addEventListener('changemute', () => this.applyAudioMenuState());
      this.addEventListener('changevolume', () => this.applyAudioMenuState());

      // REQ-PLY-130, requested directly by the user: the flat "ONVIF Event"
      // On/Off toggle is now always folded into the "Onvif Event"
      // submenu-trigger group (unconditionally, for every channel -- unlike
      // the earlier REQ-PLY-121 gating this replaces, see
      // `applyOnvifEventMenuStructure()`'s own updated comment), as an
      // "Object Detection" row (renamed from "ONVIF Event" -- it toggles the
      // same class/likelihood box+label overlay `renderObject()` has always
      // drawn from `tt:VideoAnalytics/tt:Frame`, so "Object Detection" names
      // what it actually shows rather than the ONVIF wire-shape it happens
      // to be built from). A new "Motion Detection" row joins it in the same
      // submenu, applicable to every channel with no capability gating at
      // all (per explicit user answer -- unlike Smoke/Fire/Early Fire
      // Detection below, which stay gated on `earlyFireDetection`). Built
      // via the standalone createSwitch() component rather than inline
      // markup (docs/player/10-onvif-metadata-overlay.md). Same
      // `.submenu-trigger`/`.submenu` shape as Audio/Temperature above.
      const onvifEventGroupElement = document.createElement('div');
      onvifEventGroupElement.setAttribute('class', 'menu-option submenu-trigger');
      // See the Audio group's own header-wrapper comment above.
      const onvifEventGroupHeaderElement = document.createElement('div');
      onvifEventGroupHeaderElement.setAttribute('class', 'submenu-trigger-header');
      const onvifEventGroupLabelElement = document.createElement('span');
      onvifEventGroupLabelElement.setAttribute('class', 'submenu-trigger-label');
      onvifEventGroupLabelElement.textContent = 'Onvif Event';
      const onvifEventGroupArrowElement = document.createElement('span');
      onvifEventGroupArrowElement.setAttribute('class', 'submenu-trigger-arrow');
      onvifEventGroupArrowElement.textContent = '›';
      onvifEventGroupHeaderElement.appendChild(onvifEventGroupLabelElement);
      onvifEventGroupHeaderElement.appendChild(onvifEventGroupArrowElement);
      onvifEventGroupElement.appendChild(onvifEventGroupHeaderElement);

      const onvifEventSubmenuElement = document.createElement('div');
      onvifEventSubmenuElement.setAttribute('class', 'submenu onvif-event-submenu');

      // "Object Detection" row (REQ-PLY-130) -- the former flat "ONVIF
      // Event" toggle (REQ-PLY-115/116), renamed and relocated into this
      // submenu but otherwise unchanged: same status dot
      // (`onvifOverlayStateElement`, "Waiting for"/"Receiving ONVIF
      // metadata") and the same `renderObject()` box+label overlay for every
      // detected `tt:VideoAnalytics` object. Hidden (not removed) whenever
      // `earlyFireDetection` is `true` for this channel -- see
      // `applyOnvifEventMenuStructure()` -- since a real Early Fire
      // Detection device's "Smoke"/"Fire" rows below already cover its
      // objects with a more specific filter; showing both at once would be
      // redundant, not additive.
      const onvifOverlayRowElement = document.createElement('div');
      onvifOverlayRowElement.setAttribute('class', 'menu-option onvif-overlay-row');
      const onvifOverlayLabelElement = document.createElement('span');
      onvifOverlayLabelElement.setAttribute('class', 'onvif-overlay-label');
      onvifOverlayLabelElement.textContent = 'Object Detection';
      const onvifOverlayStateElement = document.createElement('span');
      onvifOverlayStateElement.setAttribute('class', 'onvif-overlay-state-dot');
      const onvifOverlayControlsElement = document.createElement('span');
      onvifOverlayControlsElement.setAttribute('class', 'onvif-overlay-controls');
      const onvifOverlaySwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle ONVIF event overlay',
        onChange: (value) => {
          this.onvifOverlay?.setVisible(value);
          // See renderOnvifOverlay()'s own comment -- turning the overlay on
          // is one of the three triggers it needs, in case a frame arrived
          // before intrinsic size was known and no later frame has come in
          // since to retroactively fix it on its own.
          if (value) {
            this.renderOnvifOverlay();
          }
        }
      });
      onvifOverlayControlsElement.appendChild(onvifOverlayStateElement);
      onvifOverlayControlsElement.appendChild(onvifOverlaySwitch.element);
      onvifOverlayRowElement.appendChild(onvifOverlayLabelElement);
      onvifOverlayRowElement.appendChild(onvifOverlayControlsElement);
      onvifEventSubmenuElement.appendChild(onvifOverlayRowElement);

      // "Motion Detection" row (REQ-PLY-131) -- Show/Hide toggle for the
      // bottom-of-video "Motion Detection N" labels + blinking video border,
      // requested directly by the user with four real `onmeta` captures as
      // proof (see `onvifMetadata.ts`'s `OnvifMotionDetectionEvent`). Unlike
      // Smoke/Fire/Early Fire Detection below, this row is NOT gated on
      // `earlyFireDetection` (or any other capability) -- always present,
      // per explicit user answer. Same Show/Hide shape as the "Early Fire
      // Detection"/"Difference" rows (drives `OnvifOverlay`'s own rendering
      // from data this element already accumulates in
      // `onvifActiveMotionDetectionWindows`, not a local per-row state), not
      // a live-object filter like Smoke/Fire.
      const motionDetectionRowElement = document.createElement('div');
      motionDetectionRowElement.setAttribute('class', 'menu-option onvif-overlay-row motion-detection-row');
      const motionDetectionLabelElement = document.createElement('span');
      motionDetectionLabelElement.setAttribute('class', 'onvif-overlay-label');
      motionDetectionLabelElement.textContent = 'Motion Detection';
      const motionDetectionSwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Motion Detection overlay',
        onChange: (value) => {
          this.onvifOverlay?.setMotionDetectionVisible(value);
          // REQ-PLY-144, requested directly by the user: re-fetch the ROI
          // catalog every time this switch turns on, not just once at
          // connect time (`device.ts`'s own eager `if (player.motionDetection)`
          // fetch still covers that first-toggle case) -- same
          // "dispatch on both values, consuming page decides what to do"
          // shape as 'earlyfiredetectionshow' above, since this element has
          // no `eventsources.cgi` access of its own (same reasoning
          // `temperatureDifferenceRuleCatalog`'s own field comment gives).
          this.dispatch('motiondetectionshow', { channel: this.channel, visible: value });
          // REQ-PLY-145, real bug fix: unconditional now, not `if (value)` --
          // Motion Detection/Fire Detection/Digital Input/Relay/Audio
          // Detection now all share ONE bottom label row
          // (`OnvifOverlay.renderBottomEventLabels()`), so turning any one of
          // them OFF must also re-render immediately to drop just that
          // type's labels out of the shared row -- `OnvifOverlay`'s own
          // `setMotionDetectionVisible()` no longer drives a dedicated
          // container's `hidden` on its own (see that method's doc comment).
          this.renderOnvifOverlay();
        }
      });
      motionDetectionRowElement.appendChild(motionDetectionLabelElement);
      motionDetectionRowElement.appendChild(motionDetectionSwitch.element);
      onvifEventSubmenuElement.appendChild(motionDetectionRowElement);

      // "Fire Detection" row (REQ-PLY-141, requested directly by the user
      // with two real `onmeta` captures as proof) -- bottom-of-video "Fire
      // Detection <RuleName>" labels, driven by the live
      // `tns1:RuleEngine/Detection/EarlyFireDetection` ONVIF Event (see
      // `onvifMetadata.ts`'s `OnvifEarlyFireDetectionEvent`). Same shape as
      // "Motion Detection" above (not capability-gated, always present, own
      // independent Show/Hide switch, per explicit user answer) -- a
      // deliberately separate row from "Early Fire Detection" below despite
      // the topic-name overlap, see that type's own "Naming note".
      const fireDetectionRowElement = document.createElement('div');
      fireDetectionRowElement.setAttribute('class', 'menu-option onvif-overlay-row fire-detection-row');
      const fireDetectionLabelElement = document.createElement('span');
      fireDetectionLabelElement.setAttribute('class', 'onvif-overlay-label');
      fireDetectionLabelElement.textContent = 'Fire Detection';
      const fireDetectionSwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Fire Detection label overlay',
        onChange: (value) => {
          this.onvifOverlay?.setFireDetectionVisible(value);
          // REQ-PLY-145 -- see the Motion Detection switch's own onChange
          // comment above for why this is now unconditional.
          this.renderOnvifOverlay();
        }
      });
      fireDetectionRowElement.appendChild(fireDetectionLabelElement);
      fireDetectionRowElement.appendChild(fireDetectionSwitch.element);
      onvifEventSubmenuElement.appendChild(fireDetectionRowElement);

      // "Digital Input"/"Relay"/"Audio Detection" rows (REQ-PLY-142,
      // requested directly by the user, all three found batched together in
      // a real initial-connect `onmeta` dump alongside Motion Detection/
      // Early Fire Detection) -- same shape as "Fire Detection" above: not
      // capability-gated, always present, each its own independent
      // Show/Hide switch (confirmed by explicit user answer: three separate
      // rows, not one combined row).
      const digitalInputRowElement = document.createElement('div');
      digitalInputRowElement.setAttribute('class', 'menu-option onvif-overlay-row digital-input-row');
      const digitalInputLabelElement = document.createElement('span');
      digitalInputLabelElement.setAttribute('class', 'onvif-overlay-label');
      digitalInputLabelElement.textContent = 'Digital Input';
      const digitalInputSwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Digital Input label overlay',
        onChange: (value) => {
          this.onvifOverlay?.setDigitalInputVisible(value);
          // REQ-PLY-145 -- see the Motion Detection switch's own onChange
          // comment above for why this is now unconditional.
          this.renderOnvifOverlay();
        }
      });
      digitalInputRowElement.appendChild(digitalInputLabelElement);
      digitalInputRowElement.appendChild(digitalInputSwitch.element);
      onvifEventSubmenuElement.appendChild(digitalInputRowElement);

      const relayRowElement = document.createElement('div');
      relayRowElement.setAttribute('class', 'menu-option onvif-overlay-row relay-row');
      const relayLabelElement = document.createElement('span');
      relayLabelElement.setAttribute('class', 'onvif-overlay-label');
      relayLabelElement.textContent = 'Relay';
      const relaySwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Relay label overlay',
        onChange: (value) => {
          this.onvifOverlay?.setRelayVisible(value);
          // REQ-PLY-145 -- see the Motion Detection switch's own onChange
          // comment above for why this is now unconditional.
          this.renderOnvifOverlay();
        }
      });
      relayRowElement.appendChild(relayLabelElement);
      relayRowElement.appendChild(relaySwitch.element);
      onvifEventSubmenuElement.appendChild(relayRowElement);

      const audioDetectionRowElement = document.createElement('div');
      audioDetectionRowElement.setAttribute('class', 'menu-option onvif-overlay-row audio-detection-row');
      const audioDetectionLabelElement = document.createElement('span');
      audioDetectionLabelElement.setAttribute('class', 'onvif-overlay-label');
      audioDetectionLabelElement.textContent = 'Audio Detection';
      const audioDetectionSwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Audio Detection label overlay',
        onChange: (value) => {
          this.onvifOverlay?.setAudioDetectionVisible(value);
          // REQ-PLY-145 -- see the Motion Detection switch's own onChange
          // comment above for why this is now unconditional.
          this.renderOnvifOverlay();
        }
      });
      audioDetectionRowElement.appendChild(audioDetectionLabelElement);
      audioDetectionRowElement.appendChild(audioDetectionSwitch.element);
      onvifEventSubmenuElement.appendChild(audioDetectionRowElement);

      // "Smoke" row -- takes over the flat toggle's own position for this
      // channel, but filters to Smoke-classified objects only (see
      // OnvifOverlay.setSmokeVisible()/isSmokeObject()), instead of every
      // detected object. Independent of the "Fire" row below -- both, either,
      // or neither can be on at once (REQ-PLY-128).
      const smokeRowElement = document.createElement('div');
      smokeRowElement.setAttribute('class', 'menu-option onvif-overlay-row smoke-row');
      const smokeLabelElement = document.createElement('span');
      smokeLabelElement.setAttribute('class', 'onvif-overlay-label');
      smokeLabelElement.textContent = 'Smoke';
      const smokeSwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Smoke object overlay',
        onChange: (value) => {
          this.onvifOverlay?.setSmokeVisible(value);
          if (value) {
            this.renderOnvifOverlay();
          }
        }
      });
      smokeRowElement.appendChild(smokeLabelElement);
      smokeRowElement.appendChild(smokeSwitch.element);
      onvifEventSubmenuElement.appendChild(smokeRowElement);

      // "Fire" row -- REQ-PLY-128, requested directly by the user alongside
      // two real device captures (one classified Smoke, the other Fire),
      // proving a real Early Fire Detection device reports both as genuinely
      // distinct detections. Same shape as "Smoke" above, filtering to
      // Fire-classified objects only (OnvifOverlay.setFireVisible()/
      // isFireObject()).
      const fireRowElement = document.createElement('div');
      fireRowElement.setAttribute('class', 'menu-option onvif-overlay-row fire-row');
      const fireLabelElement = document.createElement('span');
      fireLabelElement.setAttribute('class', 'onvif-overlay-label');
      fireLabelElement.textContent = 'Fire';
      const fireSwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Fire object overlay',
        onChange: (value) => {
          this.onvifOverlay?.setFireVisible(value);
          if (value) {
            this.renderOnvifOverlay();
          }
        }
      });
      fireRowElement.appendChild(fireLabelElement);
      fireRowElement.appendChild(fireSwitch.element);
      onvifEventSubmenuElement.appendChild(fireRowElement);

      // "Early Fire Detection" row -- Show/Hide toggle for the rule
      // coordinate/temperature overlay. Unlike Smoke/Coordinate/Difference
      // above, turning this on needs actual SUNAPI REST calls
      // (`eventsources.cgi`'s view/viewoptions/check), which this element
      // has no access of its own to make (same reasoning as
      // `temperatureDifferenceRuleCatalog`'s own field comment) -- so this
      // only toggles the overlay's own visibility locally and dispatches
      // 'earlyfiredetectionshow' for the consuming page to react to: fetch
      // the rule catalog once (`earlyFireDetectionRules` property setter
      // below) and start/stop the 1s `action=check` poll
      // (`SunapiManager.startEarlyFireDetectionPolling()`/
      // `stopEarlyFireDetectionPolling()`), forwarding each tick's readings
      // back in via the `earlyFireDetectionReadings` property setter.
      const earlyFireDetectionRowElement = document.createElement('div');
      earlyFireDetectionRowElement.setAttribute('class', 'menu-option onvif-overlay-row early-fire-detection-row');
      const earlyFireDetectionLabelElement = document.createElement('span');
      earlyFireDetectionLabelElement.setAttribute('class', 'onvif-overlay-label');
      earlyFireDetectionLabelElement.textContent = 'Early Fire Detection';
      const earlyFireDetectionSwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Early Fire Detection overlay',
        onChange: (value) => {
          this.onvifOverlay?.setEarlyFireDetectionVisible(value);
          if (!value) {
            // Nothing left to show once hidden -- also drop any cached
            // rule/reading data so a later re-show starts from a clean
            // fetch rather than briefly flashing stale coordinates from a
            // previous connection.
            this.earlyFireDetectionRuleCatalog = null;
            this.earlyFireDetectionReadingsByIndex = null;
          }
          this.dispatch('earlyfiredetectionshow', { channel: this.channel, visible: value });
          if (value) {
            this.renderOnvifOverlay();
          }
        }
      });
      earlyFireDetectionRowElement.appendChild(earlyFireDetectionLabelElement);
      earlyFireDetectionRowElement.appendChild(earlyFireDetectionSwitch.element);
      onvifEventSubmenuElement.appendChild(earlyFireDetectionRowElement);

      // "Coordinate"/"Difference"/"Temperature" rows (REQ-PLY-135, requested
      // directly by the user): folded in here as flat sibling rows instead
      // of their own standalone "Temperature" submenu-trigger group -- same
      // `.onvif-overlay-row`/`.onvif-overlay-label` layout every other row in
      // this submenu already uses, no new CSS needed. Each stays
      // independently capability-gated (`applyTemperatureMenuState()`,
      // called once below alongside `applyOnvifOverlayMenuState()`/
      // `applyOnvifEventMenuStructure()`), not tied to `earlyFireDetection`
      // at all -- unlike Smoke/Fire/Early Fire Detection's own gating.
      const temperatureCoordinateRowElement = document.createElement('div');
      temperatureCoordinateRowElement.setAttribute('class', 'menu-option onvif-overlay-row temperature-coordinate-row');
      const temperatureCoordinateLabelElement = document.createElement('span');
      temperatureCoordinateLabelElement.setAttribute('class', 'onvif-overlay-label');
      temperatureCoordinateLabelElement.textContent = 'Coordinate';
      const temperatureCoordinateSwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Min/Max temperature coordinate overlay',
        onChange: (value) => {
          this.onvifOverlay?.setTemperatureVisible(value);
          // Same reasoning as the ONVIF Event switch's own onChange above --
          // see renderOnvifOverlay()'s comment on the three trigger points.
          if (value) {
            this.renderOnvifOverlay();
          }
        }
      });
      temperatureCoordinateRowElement.appendChild(temperatureCoordinateLabelElement);
      temperatureCoordinateRowElement.appendChild(temperatureCoordinateSwitch.element);
      onvifEventSubmenuElement.appendChild(temperatureCoordinateRowElement);

      // "Difference" row (Temperature Difference rule banner, requested
      // directly by the user) -- a second, independently capability-gated
      // row, same shape as "Coordinate" above. Unlike Coordinate's dots
      // (coordinate-mapped, see OnvifOverlay), Difference has no screen
      // location of its own -- see OnvifTemperatureDifferenceState's own doc
      // comment -- so its switch only ever toggles OnvifOverlay's
      // fixed-position banner container.
      const temperatureDifferenceRowElement = document.createElement('div');
      temperatureDifferenceRowElement.setAttribute('class', 'menu-option onvif-overlay-row temperature-difference-row');
      const temperatureDifferenceLabelElement = document.createElement('span');
      temperatureDifferenceLabelElement.setAttribute('class', 'onvif-overlay-label');
      temperatureDifferenceLabelElement.textContent = 'Difference';
      const temperatureDifferenceSwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Temperature Difference banner',
        onChange: (value) => {
          this.onvifOverlay?.setDifferenceVisible(value);
          // Same reasoning as the ONVIF Event switch's own onChange above --
          // see renderOnvifOverlay()'s comment on the three trigger points.
          if (value) {
            this.renderOnvifOverlay();
          }
        }
      });
      temperatureDifferenceRowElement.appendChild(temperatureDifferenceLabelElement);
      temperatureDifferenceRowElement.appendChild(temperatureDifferenceSwitch.element);
      onvifEventSubmenuElement.appendChild(temperatureDifferenceRowElement);

      // "Temperature" row (REQ-PLY-134, requested directly by the user, with
      // a real device capture as proof) -- draws the configured Box
      // Temperature Detection ROI catalog (`SunapiManager.getBoxTemperatureDetectionConfig()`,
      // set here via the `temperatureRois` property), colored per-ROI red/
      // green by the latest live `TemperatureAlarm` event matched by
      // `AreaName` (`mergeTemperatureAlarmEvents()`). No `attributes.cgi`
      // capability of its own -- `temperatureRoiEnable`'s live
      // `eventsources.cgi` `Enable` flag is its only gate.
      const temperatureRoiRowElement = document.createElement('div');
      temperatureRoiRowElement.setAttribute('class', 'menu-option onvif-overlay-row temperature-roi-row');
      const temperatureRoiLabelElement = document.createElement('span');
      temperatureRoiLabelElement.setAttribute('class', 'onvif-overlay-label');
      temperatureRoiLabelElement.textContent = 'Temperature';
      const temperatureRoiSwitch = createSwitch({
        initialValue: false,
        ariaLabel: 'Toggle Box Temperature Detection ROI overlay',
        onChange: (value) => {
          this.onvifOverlay?.setTemperatureRoiVisible(value);
          // Same reasoning as the ONVIF Event switch's own onChange above --
          // see renderOnvifOverlay()'s comment on the three trigger points.
          if (value) {
            this.renderOnvifOverlay();
          }
        }
      });
      temperatureRoiRowElement.appendChild(temperatureRoiLabelElement);
      temperatureRoiRowElement.appendChild(temperatureRoiSwitch.element);
      onvifEventSubmenuElement.appendChild(temperatureRoiRowElement);

      onvifEventGroupElement.appendChild(onvifEventSubmenuElement);
      this.menuOptionElement.appendChild(onvifEventGroupElement);

      this.onvifOverlaySwitch = onvifOverlaySwitch;
      this.onvifOverlayRowElement = onvifOverlayRowElement;
      this.onvifOverlayStateElement = onvifOverlayStateElement;
      this.motionDetectionRowElement = motionDetectionRowElement;
      this.motionDetectionSwitch = motionDetectionSwitch;
      this.fireDetectionRowElement = fireDetectionRowElement;
      this.fireDetectionSwitch = fireDetectionSwitch;
      this.digitalInputRowElement = digitalInputRowElement;
      this.digitalInputSwitch = digitalInputSwitch;
      this.relayRowElement = relayRowElement;
      this.relaySwitch = relaySwitch;
      this.audioDetectionRowElement = audioDetectionRowElement;
      this.audioDetectionSwitch = audioDetectionSwitch;
      this.onvifEventGroupElement = onvifEventGroupElement;
      this.smokeRowElement = smokeRowElement;
      this.smokeSwitch = smokeSwitch;
      this.fireRowElement = fireRowElement;
      this.fireSwitch = fireSwitch;
      this.earlyFireDetectionRowElement = earlyFireDetectionRowElement;
      this.earlyFireDetectionSwitch = earlyFireDetectionSwitch;
      this.temperatureCoordinateRowElement = temperatureCoordinateRowElement;
      this.temperatureCoordinateSwitch = temperatureCoordinateSwitch;
      this.temperatureDifferenceRowElement = temperatureDifferenceRowElement;
      this.temperatureDifferenceSwitch = temperatureDifferenceSwitch;
      this.temperatureRoiRowElement = temperatureRoiRowElement;
      this.temperatureRoiSwitch = temperatureRoiSwitch;
      // Covers metadata/capability flags set before the menu was ever built
      // (this whole block only runs once, on the first right-click).
      this.applyOnvifOverlayMenuState();
      this.applyOnvifEventMenuStructure();
      this.applyTemperatureMenuState();

      this.contextmenuElement.appendChild(this.menuOptionElement);
      this.ensureRTSPOverWebSocketWrapper().appendChild(this.contextmenuElement);
      prepareMenu(this.contextmenuElement, this.menuOptionElement);
      this.contextmenuElement.addEventListener('keydown', (event) => handleMenuKey(this.contextmenuElement as HTMLElement, event, () => toggleMenu('hide')));

      // Stored on `this` (rather than an inline arrow function, which
      // `disconnectedCallback()` could never remove -- see
      // `boundWindowClickHideMenuHandler`'s own field comment) since this
      // targets `window`, a page-lifetime `EventTarget` that would otherwise
      // keep this closure -- and `this` -- alive past this element's own
      // removal from the DOM.
      this.boundWindowClickHideMenuHandler = () => {
        if (this.menuVisible) toggleMenu('hide');
      };
      window.addEventListener('click', this.boundWindowClickHideMenuHandler);

      this.menuOptionElement.addEventListener('click', (ev: Event) => {
        const target = ev.target as HTMLElement;

        // Audio/Onvif Event/Temperature group headers (`.submenu-trigger`)
        // now expand their `.submenu` inline in place instead of a
        // hover-revealed flyout (see CONTEXT_MENU_AUDIO_STYLE) -- clicking
        // the header row itself (not a row already inside its expanded
        // `.submenu`, which has its own click handling further down) just
        // toggles `.expanded`. `stopPropagation()` here is required, not
        // cosmetic: every click inside this menu bubbles up to
        // `boundWindowClickHideMenuHandler` below, which closes the whole
        // menu on any window click -- without it, clicking a header to
        // expand it would immediately close the menu it was trying to
        // expand.
        const submenuTrigger = target.closest('.submenu-trigger') as HTMLElement | null;
        if (submenuTrigger !== null && target.closest('.submenu') === null) {
          ev.stopPropagation();
          submenuTrigger.classList.toggle('expanded');
          this.updateContextMenu();
          this.clampContextMenuPosition();
          return;
        }

        const label = target.dataset.text?.toLowerCase();

        if (label === 'channel') {
          this._channelLabel = !this._channelLabel;
          (this.channelElement as HTMLElement).style.display = this._channelLabel ? 'block' : 'none';
        }

        if (label === 'controls') {
          this._controls = !this._controls;
          if (this.player !== null) {
            this.player.toogleControls(this._controls);
          }
          this.applyVideoContainerVisibility();
        }

        if (label === 'statistics') {
          this.statistics = !this.statistics;
        }

        if (label === 'network state') {
          this._network = !this._network;
        }

        if (label === 'minimap') {
          this._minimap = !this._minimap;
          this.updateMinimap();
        }

        if (label === 'show bestshot') {
          this._showBestshot = !this._showBestshot;
        }

        if (label === 'fullscreen') {
          this.toggleFullScreen(this);
        }

        if (label === 'save diagnostics') {
          this.saveDiagnostics();
        }

        // Toggle switch/level buttons are nested elements (track+thumb,
        // per-level spans), so the click target is never the row itself —
        // matched via closest()/data-* rather than the flat innerHTML
        // label matching above.
        if (target.closest('[data-action="toggle-mute"]') !== null) {
          // Skip the actual toggle while disabled (no audio RTP session on
          // the current stream — see applyAudioMenuState()) rather than
          // attempting it and relying on the try/catch below: `this.ismute`
          // throwing there is what *sets* `.disabled` in the first place,
          // so this check just avoids a pointless repeat of that failure
          // on every click.
          if (this.audioToggleSwitchElement?.classList.contains('disabled') !== true) {
            try {
              if (this.player !== undefined && this.player !== null) {
                if (this.ismute) {
                  this.unmute();
                } else {
                  this.mute();
                }
              }
            } catch (error) {
              console.error(error);
            }
          }
          this.applyAudioMenuState();
        }

        const dewarpModeTarget = target.closest('[data-dewarp-mode]');
        if (dewarpModeTarget !== null) {
          try {
            this.fisheyeDewarpMode = dewarpModeTarget.getAttribute('data-dewarp-mode') as FisheyeDewarpMode;
          } catch (error) {
            console.error(error);
          }
        }

        const volumeLevelTarget = target.closest('[data-volume]');
        if (volumeLevelTarget !== null) {
          const level = Number(volumeLevelTarget.getAttribute('data-volume'));
          try {
            if (this.player !== undefined && this.player !== null) {
              this.setAudioVolume(level);
            }
          } catch (error) {
            console.error(error);
          }
          this.applyAudioMenuState();
        }
      });
    }

    // Show+position the menu directly off the bubbled event instead of a
    // listener bound to a specific <video>/<canvas> node captured once at
    // setup time. That approach had two failure modes: (1) since this method
    // is itself the reliable, always-firing handler (bound as
    // `this.oncontextmenu` in the constructor), attaching the child-node
    // listener *from inside* it meant the very first right-click could never
    // show anything — the target node's listener phase had already passed
    // by the time this handler (which did the attaching) ran; only the
    // second click onward worked. (2) the node was captured once, so if the
    // actual <video>/<canvas> got replaced later (reconnect, codec switch,
    // canvas-vs-video rendering fallback), the menu stopped responding to
    // right-clicks permanently. Reading straight off the bubbled event here
    // avoids both: `e.offsetX/offsetY` stay relative to `e.target` (the
    // original video/canvas under the cursor) regardless of which node's
    // listener reads them.
    if (this._useContextmenu && e !== undefined) {
      e.preventDefault();
      const el = this.contextmenuElement as HTMLElement;
      el.style.position = 'absolute';
      el.style.left = `${e.offsetX}px`;
      el.style.top = `${e.offsetY}px`;
      toggleMenu('show');
      // With the focus in the player the menu was opened, or can be used, with the keyboard. Otherwise
      // (a click into a page that is being typed in) the focus stays where it is.
      if (this.contains((this.getRootNode() as Document).activeElement)) visibleItems(el)[0]?.focus({ preventScroll: true });
      // Refresh the Audio group before measuring below — showing/hiding
      // the volume row changes the menu's actual height, which the
      // boundary clamp needs to already account for. Every `.submenu`
      // group starts collapsed on a fresh open (see the click handler
      // below), so no equivalent refresh is needed for Onvif Event/
      // Temperature here.
      this.applyAudioMenuState();

      // Clamp so a right-click near the container's right/bottom edge (or
      // one whose host box extends past the actual browser viewport —
      // narrow window, or one tile inside a multi-camera grid) doesn't
      // push the menu outside it. See clampContextMenuPosition()'s own
      // comment for the full reasoning; also re-run after every
      // `.submenu-trigger` expand/collapse below, since that changes the
      // menu's height in place.
      this.clampContextMenuPosition();
    }

    // Also without the player's own menu (`_useContextmenu`): the browser's menu does not open. There is no
    // `window.event` when a script dispatches the event; this used to throw then.
    const current = (window as unknown as { event?: Event }).event;
    if (current) current.returnValue = false;
  }

  exitHandler(): void {
    // Issue #6: this element's own state (standard `fullscreenElement`, vendor fallbacks), not "something
    // on the page is fullscreen" -- every instance listens on `document`. Nothing to do unless this
    // element entered or left fullscreen; `changefullscreen` used to fire on every instance for any
    // element's change. (The old check read `document.fullScreenElement`, capital S, which no current
    // browser defines.)
    const isFullScreen = isElementFullscreen(document, this);
    if (isFullScreen === this._wasFullscreen) {
      return;
    }
    this._wasFullscreen = isFullScreen;

    if (!isFullScreen) {
      const videoElement = (this.querySelectorAll('video')[0] || this.querySelectorAll('canvas')[0]) as HTMLElement;
      let style = 'min-height: auto; min-width: auto;';
      if (this.video instanceof HTMLVideoElement) {
        style += 'width: 100%;';
      }
      style += 'height: 100%; display: block; margin-left: auto; margin-right: auto;';
      // legacy: `videoElement.style += style;` — `HTMLElement.style` is a
      // read-only CSSStyleDeclaration; `+=` coerces it to a string
      // (`"[object CSSStyleDeclaration]" + style`) and assigns that STRING
      // back to `.style`, which the DOM silently ignores (assigning a
      // non-cssText-parseable string to `.style` is a no-op) — so this line
      // has no actual visual effect. Reproduced via the equivalent no-op
      // cast rather than a real `.style.cssText` write, to match behavior.
      // (legacy also stashes the pre-fullscreen cssText into
      // `_videoElementStyle` in the `else` branch below, but that field has
      // zero read sites anywhere in the legacy source — confirmed dead, dropped.)
      void (videoElement as unknown as { style: unknown }).style;
    } else {
      const videoElement = (this.querySelectorAll('video')[0] || this.querySelectorAll('canvas')[0]) as HTMLElement;
      let style = '';
      if (this.video instanceof HTMLVideoElement) {
        style += 'min-height: 100%; min-width: 100%;';
        style += 'width: 100%;height: 100%;';
      } else {
        style += 'position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);';
        style += 'height: 100%;';
      }
      style += 'margin-left: auto; margin-right: auto;';
      videoElement.style.cssText = style;
    }

    this.dispatch('changefullscreen', { fullscreen: isFullScreen });
  }

  /** Issue #6: enters fullscreen on `elem` unless it already is the fullscreen element, in which case it
   *  leaves. Another element being fullscreen no longer counts as "this one is". */
  private toggleFullScreen(elem: HTMLElement): void {
    if (isElementFullscreen(document, elem)) {
      exitDocumentFullscreen(document);
    } else {
      requestElementFullscreen(elem);
    }
  }

  private appendStyle(content: string): void {
    const style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.appendChild(document.createTextNode(content));
    document.head.appendChild(style);
  }

  private checkStyle(content: string): boolean {
    const elements = document.querySelectorAll('style');
    for (let i = 0; i < elements.length; i++) {
      if (new RegExp(content).test(elements[i].textContent as string) && (elements[i].textContent as string).indexOf(content) === 0) {
        return true;
      }
    }
    return false;
  }

  private removeStyle(content: string): boolean {
    const elements = document.querySelectorAll('style');
    for (let i = 0; i < elements.length; i++) {
      if (new RegExp(content).test(elements[i].textContent as string) && (elements[i].textContent as string).indexOf(content) === 0) {
        document.head.removeChild(elements[i]);
        return true;
      }
    }
    return false;
  }

  addEventListener(type: string, listener: LegacyListener): void {
    if (listener === undefined || listener === null || type === undefined || type === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0413'),
        place: 'RTSPOverWebSocket.ts:257',
        message: 'invalid parameter on addEventListener'
      });
    }

    for (const [, value] of this.listeners) {
      if (value.type === type && (!this._multipleListeners || value.listener === listener)) {
        return;
      }
    }

    this.listeners.set(listener.bind(this) as LegacyListener, { type, listener });
  }

  removeEventListener(type: string, listener: LegacyListener): void {
    for (const [key, value] of this.listeners) {
      if (value.type !== type || listener !== value.listener) {
        continue;
      }
      this.listeners.delete(key);
    }
  }

  private readonly observers = new Set<(event: Event) => void>();

  /** REQ-PLY-178: hears every event of the player. Besides `addEventListener()`, which keeps only the first
   * listener for each event name and ignores others, as pages that add theirs again and again rely on.
   * Returns a function that ends it. */
  observe(observer: (event: Event) => void): () => void {
    const entry = (event: Event): void => observer(event); // the same function twice: two of them
    this.observers.add(entry);
    return () => void this.observers.delete(entry);
  }

  dispatchEvent(event: Event): boolean {
    Object.defineProperty(event, 'target', { value: this });
    const handler = (this as unknown as Record<string, unknown>)['on' + event.type];
    if (typeof handler === 'function') {
      (handler as (e: Event) => void).call(this, event);
    }
    for (const [key, value] of this.listeners) {
      if (value.type !== event.type) {
        continue;
      }
      key(event);
    }
    this.watchEvent(event);
    for (const observer of [...this.observers]) {
      try {
        observer(event);
      } catch (error) {
        console.error(error); // must not stop the player, which sends events in the middle of its work
      }
    }
    return true;
  }

  private isPlaySymbol(): boolean {
    if (this.playType !== RTSPOverWebSocketPlayType.BACKUP) {
      if (this.player === undefined || this.player === null) {
        return false;
      }
      return this.player.getCurrentState() === 'Playing';
    } else {
      if (this.backupplayer === undefined || this.backupplayer === null) {
        return false;
      }
      return this.backupplayer.getCurrentState() === 'Playing';
    }
  }

  private getClientIp(): void {
    if (this._sunapiMng !== undefined && this._sunapiMng !== null) {
      const promiseGetClientIp = this._sunapiMng.getClientIp();
      promiseGetClientIp
        .then((ip: unknown) => {
          if (ip) {
            this.info.device.ClientIPAddress = (ip as { ClientIP?: string }).ClientIP;
            this.dispatch('changesunapiclient', { success: true, clientip: this.info.device.ClientIPAddress });
          }
        })
        .catch((error: unknown) => {
          this.dispatch('changesunapiclient', { success: false, message: (error as Error).message });
        });
    }
  }

  // ================= onRTSPOverWebSocket* callback handlers (wired from this.info.callback) =================

  onRTSPOverWebSocketVideoMode(event: RTSPOverWebSocketVideoModeEvent): void {
    const tagid = 'live-' + event.elementId;
    const oldVideoElement = document.getElementById(tagid);
    let classList: string | null = null;

    if (oldVideoElement !== null) {
      const rtspOverWebSocketPlayer = oldVideoElement.parentElement as HTMLElement;
      let width: number | string;
      let height: number | string;

      if (oldVideoElement.tagName.toLowerCase() === 'canvas') {
        width = this.width;
        height = this.height;
      } else {
        width = oldVideoElement.offsetWidth;
        // legacy bug preserved: `oldVideoElement.offsetH` is not a real DOM
        // property (typo for `offsetHeight`) — always `undefined`; kept as
        // a dead read (the computed `height` value is never actually used
        // below, matching legacy where the corresponding `setAttribute`
        // calls are commented out).
        height = (oldVideoElement as unknown as { offsetH?: number }).offsetH as unknown as number;
      }
      const rtspChannelId = oldVideoElement.getAttribute('rtsp-channel-id');
      const mappedId = oldVideoElement.getAttribute('rtsp-channel-mapped-id');
      if (this._playType === RTSPOverWebSocketPlayType.LIVE) {
        classList = oldVideoElement.getAttribute('class');
      }

      oldVideoElement.remove();

      const newVideoElement = document.createElement(event.mode);
      newVideoElement.setAttribute('id', tagid);
      newVideoElement.setAttribute('rtsp-channel-id', rtspChannelId as string);
      newVideoElement.setAttribute('rtsp-channel-mapped-id', mappedId as string);
      // Was conditional on a legacy bug (`event.mode.toLowerCase !== 'canvas'`
      // compared the FUNCTION REFERENCE `toLowerCase`, never called, to the
      // string `'canvas'` — always true, so `width: 100%` was unconditionally
      // appended regardless of `event.mode` anyway). Now written as the
      // unconditional style that bug accidentally always produced — no
      // actual behavior change there — plus `object-fit: contain` (fixed;
      // previously missing here too, same as updateRendering()'s matching
      // style string above — see its comment for the full reasoning): keeps
      // the real aspect ratio instead of stretching to fill the host's box,
      // for both tag modes, specifically across a live canvas<->video
      // Renderer Type switch (what this method fires for).
      const styleText = 'width: 100%;\r\nheight: 100%;\r\ndisplay: block;\r\nmargin-left: auto;\r\nmargin-right: auto;\r\nobject-fit: contain;\r\n';
      newVideoElement.setAttribute('style', styleText);
      if (this._playType === RTSPOverWebSocketPlayType.LIVE && classList !== null) {
        newVideoElement.setAttribute('class', classList);
      }

      if (this._controls && event.mode === 'video') {
        (newVideoElement as unknown as { controls: boolean }).controls = true;
        newVideoElement.setAttribute('controls', 'controls');
      }

      this.video = newVideoElement as VideoContainerElement;
      rtspOverWebSocketPlayer.appendChild(newVideoElement);
      // The dewarp view samples the decoded-video surface; follow the swap.
      this.fisheyeDewarpView?.setSource(this.dewarpSource());
      void width;
      void height;
    }

    this.dispatch('changeplayermode', { mode: event.mode });
  }

  onRTSPOverWebSocketClose(_event: unknown): void {
    // observability only in legacy (a logger call) — no other effect.
  }

  onRTSPPacket(event: unknown): void {
    this.dispatch('rtsp', { message: event });
  }

  onRTSPOverWebSocketError(error: RTSPOverWebSocketErrorEventLike): void {
    if (this._statistics) {
      (this.dataElement as HTMLElement).textContent = JSON.stringify(error);
    }

    switch (toHex(error.errorCode)) {
      case '0x0000': {
        if (error.currentState === 'Play' || error.currentState === 'Playing' || error.currentState === 'Resume') {
          this._readyState = RTSPOverWebSocketPlayState.PLAYING;
          if (this.lostConnection) this.announce('Playing again.');
          this.lostConnection = false;
          this._timestampsSuspended = false; // issue #7
          const snapshotElement = document.getElementById('snapshot');
          if (snapshotElement !== null) {
            snapshotElement.classList.add('hidden');
          }
          this._retryFlag = true;
          this.reconnectPolicy.onPlaying();
          this.info.device.retry = false;
        } else if (error.currentState === 'Pause') {
          this._readyState = RTSPOverWebSocketPlayState.PAUSED;
          document.querySelectorAll('div[id="loader"').forEach((element) => {
            (element as HTMLElement).style.display = 'none';
            this.removeChild(element);
          });
        }

        // A device can clamp/reject a requested Scale and echo back the one
        // it actually applied instead (e.g. requesting 0.75x on a camera
        // that only supports whole-number playback speeds, which replies
        // with `Scale: 1`) -- self-correct from it, WITHOUT going through
        // the public `playSpeed` setter, which would re-send the request
        // via speed() and just loop. Reported directly by the user with a
        // real RTSP transcript.
        if (typeof error.scale !== 'undefined' && error.scale !== this._playSpeed.value) {
          this._playSpeed = this.resolvePlaySpeedEntry(error.scale);
          this.dispatch('changespeed', { speed: this._playSpeed.value });
        }

        this.dispatch('statechange', { error: error.errorCode, readyState: this.readyState, message: error.description });

        if (typeof this.channelLabelElement !== 'undefined' && this.channelLabelElement !== null && this._channel !== null) {
          this.channelLabelElement.innerHTML = 'Ch: ' + (this._channel + 1);
          this.channelElement!.style.display = this._channelLabel ? 'block' : 'none';
        }

        if (typeof error.controlType !== 'undefined' && error.controlType === RtspControlType.SEEK) {
          this._clickCount = 0;
          const timeoutHandle = setTimeout(() => {
            this.rewindElement!.classList.remove('animate-in');
            this.forwardElement!.classList.remove('animate-in');
            clearTimeout(timeoutHandle);
          }, 800);
        }

        // Legacy bug preserved (dead code, bug #11): `this.playType ===
        // RTSPOverWebSocketPlayType.LIVE && this.playType === RTSPOverWebSocketPlayType.PLAYBACK` can
        // never both be true simultaneously — this branch never runs.
        if ((this.playType as unknown) === RTSPOverWebSocketPlayType.LIVE && (this.playType as unknown) === RTSPOverWebSocketPlayType.PLAYBACK && this._minimap) {
          this.updateMinimap();
        }
        break;
      }
      case '0x0001': {
        if (this.networkStateElement !== undefined && this.networkStateElement !== null) {
          this.networkStateElement.removeChild(this.dotElement as Node);
          this.removeChild(this.networkStateElement);
          this.dotElement = null;
          this.networkStateElement = null;
        }
        this._readyState = RTSPOverWebSocketPlayState.STOPPED;

        const snapshotElement = document.getElementById('snapshot');
        if (snapshotElement !== null) {
          snapshotElement.classList.remove('hidden');
        }

        if ((this.playType as unknown) === RTSPOverWebSocketPlayType.LIVE && (this.playType as unknown) === RTSPOverWebSocketPlayType.PLAYBACK && this._minimap) {
          this.updateMinimap();
        }

        document.querySelectorAll('div[id="loader"').forEach((element) => {
          (element as HTMLElement).style.display = 'none';
          this.removeChild(element);
        });

        this.dispatch('statechange', { error: error.errorCode, readyState: this.readyState, message: error.description });
        break;
      }
      case '0x0107': {
        if (this._readyState !== RTSPOverWebSocketPlayState.STOPPED) {
          this.dispatch('waiting', { error: error.errorCode, codec: error.codec, media: error.media, waiting: error.waiting, message: error.description, place: error.place, playerClosed: error.playerClosed });

          if (this._useLoading && error.media === 'video') {
            if (this.playType !== RTSPOverWebSocketPlayType.INSTANTPLAYBACK && this._readyState !== RTSPOverWebSocketPlayState.PAUSED && error.waiting === true) {
              if (!this.checkStyle('.loader')) {
                this.appendStyle(panelStyles.LOADER_STYLE);
              }
              this.querySelectorAll('video').forEach((element) => {
                (element as HTMLElement).style.background = '';
              });
              const spinnerElement = document.createElement('div');
              spinnerElement.setAttribute('id', 'loader');
              spinnerElement.setAttribute('class', 'loader');
              this.appendChild(spinnerElement);
            } else {
              this.querySelectorAll('video').forEach((element) => {
                (element as HTMLElement).style.background = '';
              });
              document.querySelectorAll('div[id="loader"').forEach((element) => {
                (element as HTMLElement).style.display = 'none';
                this.removeChild(element);
              });
            }
          }
        }
        break;
      }
      case '0x0601':
      case '0x0602':
      case '0x0607':
      case '0x0609': {
        this.onRTSPOverWebSocketBackup(error as unknown as RTSPOverWebSocketBackupEvent);
        break;
      }
      case '0x0005':
      case '0x0006':
      case '0x0008':
      case '0x0100':
      case '0x0203':
      case '0x0205':
      case '0x0209':
      case '0x0210':
      case '0x030A': {
        if (this.playType === RTSPOverWebSocketPlayType.LIVE || this.playType === RTSPOverWebSocketPlayType.PLAYBACK) {
          this.dispatch('error', { error: error.errorCode, message: error.description, place: error.place });

          const tmpCurrentDate = new Date(this._currentTimestamp as string).getTime();
          const tmpEndDate = new Date(this.endTime as string).getTime();
          const tmpScale = Math.abs((this.info.media.requestInfo.scale as number) * 1000);

          if (this.playType === RTSPOverWebSocketPlayType.PLAYBACK && Math.abs(tmpEndDate - tmpCurrentDate) <= tmpScale) {
            this._retryFlag = false;
            this.stop();
          }

          if (this._retryFlag) {
            try {
              this.info.device.retry = true;
              this._withErrorStop = true;
              this.stop();
            } catch (stopError) {
              console.error((stopError as RTSPOverWebSocketError).errorCode);
            }
            this.reconnect(error.errorCode);
          } else {
            this.dispatch('statechange', { error: error.errorCode, readyState: this.readyState, message: error.description });
          }
        }
        break;
      }
      case '0x1005': {
        const state = (error as unknown as { state?: string }).state;
        if (state !== undefined && state !== null) {
          this._networkState = state;

          // VideoPlayer.ts's `set rfps` embeds the raw fps-variance sample
          // as `description: 'network state (${variance})'` — state alone
          // only tells you the current bucket, not the trend inside it, so
          // pull the number back out for the panel's line chart.
          const varianceMatch = typeof error.description === 'string' ? /\(([-0-9.]+)\)/.exec(error.description) : null;
          if (varianceMatch !== null) {
            const variance = Number(varianceMatch[1]);
            if (!Number.isNaN(variance)) {
              this.networkVarianceHistory.push(variance);
              if (this.networkVarianceHistory.length > STATS_HISTORY_LENGTH) this.networkVarianceHistory.shift();
              this.renderLineChart(this.networkVarianceChartElement, this.networkVarianceHistory);
            }
          }

          if (this._network) {
            this.networkstateDiv();
          } else if (!this._network && typeof this.networkStateElement !== 'undefined' && this.networkStateElement !== null) {
            this.removeChild(this.networkStateElement);
            this.networkStateElement = null;
            this.removeAttribute('network');
          }
          this.applyStatisticsNetworkState();
        }
        break;
      }
      case '0x090B': {
        this.dispatch('error', { error: error.errorCode, message: error.description, place: error.place, decoderId: error.decoderId, performance: error.performance });
        break;
      }
      default: {
        this.dispatch('error', { error: error.errorCode, message: error.description, place: error.place });
        break;
      }
    }
  }

  onRTSPOverWebSocketStatus(_event: unknown): void {
    // observability only in legacy — no other effect.
  }

  onRTSPOverWebSocketResize(event: RTSPOverWebSocketResizeEvent): void {
    this.dispatch('resize', event as unknown as Record<string, unknown>);

    if (this.resolutionElement !== null && this.resolutionElement !== undefined) {
      this.resolutionElement.textContent = event.width + ' x ' + event.height;
    }

    // ONVIF overlay coordinate mapping (docs/DESIGN.md §2.7) needs the
    // video's own intrinsic pixel resolution -- cached here, read back in
    // onRTSPOverWebSocketMeta() at render time (container size is measured
    // fresh there instead of cached, since it can change independent of any
    // resize event this class gets told about).
    if (typeof event.width === 'number' && typeof event.height === 'number' && event.width > 0 && event.height > 0) {
      this.onvifVideoIntrinsicSize = { width: event.width, height: event.height };
      // See renderOnvifOverlay()'s own comment -- a metadata frame that
      // arrived before intrinsic size was known drew nothing at the time;
      // this retroactively draws it now that sizing is available.
      this.renderOnvifOverlay();
    }

    const videoElement = getElementByAttributeValue(event.tagmode, 'rtsp-channel-mapped-id', event.elementId);

    if (videoElement !== undefined) {
      // `width: 100%` used to be applied only for tagmode !== 'canvas', on the
      // assumption canvas would size itself from its width/height attributes.
      // Those attributes hold the decoded stream's intrinsic pixel buffer
      // size (e.g. 1920x1080), not a display size — with only `height: 100%`
      // set, a replaced element like <canvas> auto-computes its displayed
      // width from that intrinsic aspect ratio, which overflows a host box
      // whose own aspect ratio is narrower than the video's (e.g. an
      // 800x480/5:3 host with a 16:9 video). Applying width:100% here for
      // every tagmode keeps the canvas fit to its parent, matching the
      // sizing already applied at initial attach (`updateRendering()`).
      //
      // `object-fit: contain` (fixed; was missing here too): this handler
      // fires on every real resolution change reported by MediaRouter (first
      // on the stream's very first keyframe), so during actual playback it's
      // the *last* style write on the tag — it runs after, and overwrites,
      // whatever updateRendering()/onRTSPOverWebSocketVideoMode() set
      // earlier. Without object-fit here too, filling width/height:100%
      // stretches the picture to the host's own box ratio the instant real
      // video data starts arriving, undoing the aspect-ratio fix those two
      // other call sites apply at attach/mode-switch time. See
      // updateRendering()'s comment for the full object-fit reasoning.
      const styleText = 'width: 100%;\r\nheight: 100%;\r\ndisplay: block;\r\nmargin-left: auto;\r\nmargin-right: auto;\r\nobject-fit: contain;\r\n';
      videoElement.setAttribute('style', styleText);
    }
  }

  onRTSPOverWebSocketMeta(meta: RTSPOverWebSocketMetaEvent): void {
    // Real bug, found live: this used to require *both* `json` and `xml` to
    // be defined (`&&`) before ever dispatching the 'meta' DOM event -- but
    // MetaDataParser.ts's own `.json` enrichment is explicitly optional
    // (only populated when the consuming page happens to load the
    // `external-lib/fast-xml-parser` CDN script and set `window.parser`;
    // that class's own comment states the callback should still fire with
    // just `.xml` without it). A consumer that never loads that optional
    // script -- confirmed live: wisenet-camera-discovery's window.html
    // doesn't -- got `json` always `undefined`, so this guard silently
    // dropped every single metadata frame, dispatching nothing at all, no
    // error either. Changed `&&` to `||` per explicit user request: dispatch
    // whenever *either* field is present, rather than narrowing the
    // condition to `xml` alone. Also guards `meta` itself (per explicit user
    // follow-up) -- the call site (`info.callback.meta`, above) passes
    // `args[0]` straight through unchecked, so a caller invoking this with
    // no argument at all would otherwise throw reading `.json`/`.xml` off
    // `undefined`/`null`.
    if (meta !== undefined && meta !== null && (typeof meta.json !== 'undefined' || typeof meta.xml !== 'undefined')) {
      this.dispatch('meta', { json: meta.json, xml: meta.xml });

      // ONVIF metadata overlay (REQ-PLY-110..116, docs/player/10-onvif-metadata-overlay.md)
      // -- a pure addition alongside the public 'meta' event above, not a
      // replacement for it. Prefers `meta.jsonValue` (the pre-stringify
      // parsed object `MetaDataParser.parse()` now also carries, see its own
      // doc comment) over re-`JSON.parse`-ing `meta.json` straight back out
      // of the string that object was just stringified into -- avoids a
      // redundant object->string->object round trip on every single
      // metadata frame. Falls back to the string path only when `jsonValue`
      // isn't present (e.g. a caller invoking this directly without going
      // through `MetaDataParser`).
      // Radiometry Min/Max reading (Temperature group, requested directly by
      // the user) is a structurally different ONVIF *Event* shape
      // (tt:Event/wsnt:NotificationMessage), not a tt:VideoAnalytics frame --
      // mutually exclusive with the frame parse above on any single metadata
      // chunk, so it's only attempted once the frame parse has already come
      // back null, same short-circuit shape for both the jsonValue/json
      // branches below.
      if (typeof meta.jsonValue !== 'undefined') {
        const frame = parseOnvifVideoAnalyticsFrameFromValue(meta.jsonValue);
        if (frame !== null) {
          this.onvifLastFrame = frame;
          this.watchOnvifFrames();
          if (this.hasReceivedOnvifMetadata !== true) {
            this.hasReceivedOnvifMetadata = true;
            this.applyOnvifOverlayMenuState();
          }
          this.renderOnvifOverlay();
        } else {
          this.mergeTemperatureReadings(parseOnvifBoxTemperatureReadingsFromValue(meta.jsonValue));
          this.mergeTemperatureDifferenceEvents(parseOnvifTemperatureDifferenceEventsFromValue(meta.jsonValue));
          this.mergeMotionDetectionEvents(parseOnvifMotionDetectionEventsFromValue(meta.jsonValue));
          this.mergeTemperatureAlarmEvents(parseOnvifTemperatureAlarmEventsFromValue(meta.jsonValue));
          this.mergeFireDetectionEvents(parseOnvifEarlyFireDetectionEventsFromValue(meta.jsonValue));
          this.mergeDigitalInputEvents(parseOnvifDigitalInputEventsFromValue(meta.jsonValue));
          this.mergeRelayEvents(parseOnvifRelayEventsFromValue(meta.jsonValue));
          this.mergeAudioDetectionEvents(parseOnvifAudioDetectionEventsFromValue(meta.jsonValue));
        }
      } else if (typeof meta.json === 'string') {
        const frame = parseOnvifVideoAnalyticsFrame(meta.json);
        if (frame !== null) {
          this.onvifLastFrame = frame;
          this.watchOnvifFrames();
          if (this.hasReceivedOnvifMetadata !== true) {
            this.hasReceivedOnvifMetadata = true;
            this.applyOnvifOverlayMenuState();
          }
          this.renderOnvifOverlay();
        } else {
          this.mergeTemperatureReadings(parseOnvifBoxTemperatureReadings(meta.json));
          this.mergeTemperatureDifferenceEvents(parseOnvifTemperatureDifferenceEvents(meta.json));
          this.mergeMotionDetectionEvents(parseOnvifMotionDetectionEvents(meta.json));
          this.mergeTemperatureAlarmEvents(parseOnvifTemperatureAlarmEvents(meta.json));
          this.mergeFireDetectionEvents(parseOnvifEarlyFireDetectionEvents(meta.json));
          this.mergeDigitalInputEvents(parseOnvifDigitalInputEvents(meta.json));
          this.mergeRelayEvents(parseOnvifRelayEvents(meta.json));
          this.mergeAudioDetectionEvents(parseOnvifAudioDetectionEvents(meta.json));
        }
      }
    }
  }

  /** Merges each parsed reading into `onvifTemperatureReadingsByItemId`,
   *  keyed by `ItemID` (a device without one at all -- not observed live,
   *  but the field is optional in the schema -- collapses to the empty
   *  string key, which is fine: `Map` still lets it update in place on a
   *  later message the same way a real `ItemID` would). No-ops (does not
   *  even lazily create the `Map`) when `readings` is empty, so a metadata
   *  chunk that matched neither the Frame nor the Radiometry shape at all
   *  doesn't trigger a pointless `renderOnvifOverlay()` call. See
   *  `onvifTemperatureReadingsByItemId`'s own field comment for why this
   *  accumulates across calls instead of replacing the map wholesale. */
  private mergeTemperatureReadings(readings: OnvifBoxTemperatureReading[]): void {
    if (readings.length === 0) return;
    if (this.onvifTemperatureReadingsByItemId === undefined || this.onvifTemperatureReadingsByItemId === null) {
      this.onvifTemperatureReadingsByItemId = new Map();
    }
    for (const reading of readings) {
      this.onvifTemperatureReadingsByItemId.set(reading.itemId ?? '', reading);
    }
    this.renderOnvifOverlay();
  }

  /** How long a Temperature Difference badge stays up after its most recent
   *  triggering event, in milliseconds -- requested directly by the user
   *  ("몇초 후에 사라지게 합니다", a few seconds), not tied to any value the
   *  device itself reports (the one-shot event carries no duration of its
   *  own). Picked as a reasonable default; adjust here if the user asks for
   *  a different duration. */
  private static readonly TEMPERATURE_DIFFERENCE_EXPIRY_MS = 5000;

  /** Applies each parsed Temperature Difference event to
   *  `onvifActiveTemperatureDifferenceStates`, keyed by `RuleName`.
   *  **Revised, requested directly by the user**: a real device's own
   *  `TemperatureDifference` event is a one-shot notification -- `State` is
   *  always `true` on every occurrence, it never sends a matching `false` to
   *  say the condition ended, which is what this method's original
   *  `state === false` -> remove design assumed. Every `state === true`
   *  event now instead (re)schedules a `TEMPERATURE_DIFFERENCE_EXPIRY_MS`
   *  auto-removal timer for that `RuleName` (via
   *  `onvifTemperatureDifferenceExpiryTimers`), restarting the countdown on
   *  each re-trigger rather than letting an earlier timer remove it out from
   *  under a rule that just fired again -- so a repeatedly-triggering rule
   *  stays continuously visible, and only disappears a few seconds after its
   *  *last* occurrence. `state === false` is still handled (removes
   *  immediately, canceling any pending timer) in case a future/different
   *  firmware ever does send one -- dead code against every device behavior
   *  confirmed so far, kept as a harmless fallback rather than assumed
   *  impossible. A `RuleName` with no `temperatureDifferenceRuleCatalog`
   *  entry (e.g. the catalog fetch hasn't resolved yet or failed) is skipped
   *  entirely rather than shown with a missing/garbage threshold. No-ops
   *  when `events` is empty, same reasoning as `mergeTemperatureReadings()`'s
   *  own early return. */
  private mergeTemperatureDifferenceEvents(events: OnvifTemperatureDifferenceEvent[]): void {
    if (events.length === 0) return;
    if (this.onvifActiveTemperatureDifferenceStates === undefined || this.onvifActiveTemperatureDifferenceStates === null) {
      this.onvifActiveTemperatureDifferenceStates = new Map();
    }
    if (this.onvifTemperatureDifferenceExpiryTimers === undefined || this.onvifTemperatureDifferenceExpiryTimers === null) {
      this.onvifTemperatureDifferenceExpiryTimers = new Map();
    }
    for (const event of events) {
      const existingTimer = this.onvifTemperatureDifferenceExpiryTimers.get(event.ruleName);
      if (existingTimer !== undefined) {
        clearTimeout(existingTimer);
        this.onvifTemperatureDifferenceExpiryTimers.delete(event.ruleName);
      }
      if (!event.state) {
        this.onvifActiveTemperatureDifferenceStates.delete(event.ruleName);
        continue;
      }
      const rule = this.temperatureDifferenceRuleCatalog?.get(event.ruleName);
      if (rule === undefined) continue;
      this.onvifActiveTemperatureDifferenceStates.set(event.ruleName, { ruleName: event.ruleName, thresholdTemperature: rule.thresholdTemperature });
      const ruleName = event.ruleName;
      const timer = setTimeout(() => {
        this.onvifTemperatureDifferenceExpiryTimers?.delete(ruleName);
        if (this.onvifActiveTemperatureDifferenceStates?.delete(ruleName) === true) {
          this.renderOnvifOverlay();
        }
      }, RTSPOverWebSocket.TEMPERATURE_DIFFERENCE_EXPIRY_MS);
      this.onvifTemperatureDifferenceExpiryTimers.set(ruleName, timer);
    }
    this.renderOnvifOverlay();
  }

  /** Cancels every pending Temperature Difference auto-expiry timer and
   *  clears the active-state map -- called from `stop()`/`disconnectedCallback`
   *  so a timer scheduled by a now-torn-down session can't fire later and
   *  call `renderOnvifOverlay()` (or mutate state) against a session the
   *  caller has already moved on from. */
  private clearTemperatureDifferenceExpiryTimers(): void {
    if (this.onvifTemperatureDifferenceExpiryTimers !== undefined && this.onvifTemperatureDifferenceExpiryTimers !== null) {
      for (const timer of this.onvifTemperatureDifferenceExpiryTimers.values()) {
        clearTimeout(timer);
      }
      this.onvifTemperatureDifferenceExpiryTimers.clear();
    }
    this.onvifActiveTemperatureDifferenceStates?.clear();
  }

  /** Applies each parsed Motion Detection event to
   *  `onvifActiveMotionDetectionWindows`, keyed by `windowIndex` -- same
   *  add-when-active/remove-when-inactive shape as
   *  `mergeTemperatureDifferenceEvents()` above, per explicit user answer
   *  (an inactive window's contribution to the bottom label row/blinking
   *  border should disappear immediately, not linger). No-ops when `events`
   *  is empty, same reasoning as the other `merge*()` methods' own early
   *  return.
   *
   *  Real bug fix, reported directly by the user against a real capture:
   *  `event.windowIndex` can be `undefined` (see `OnvifMotionDetectionEvent`'s
   *  own doc comment -- a real device's inactive-condition event omits
   *  `tt:Key` entirely, unlike every active-condition event). An inactive
   *  event with no `windowIndex` clears *every* currently-active window
   *  instead of being dropped -- there's no way to know which single window
   *  it refers to, and silently dropping it (the original behavior) left
   *  the label/border stuck active forever once a device sent this shape.
   *  An active event with no `windowIndex` is still dropped (unobserved on
   *  any real device so far, and there's nothing sensible to do with it --
   *  unlike clearing, "activate every window" isn't a reasonable guess). */
  private mergeMotionDetectionEvents(events: OnvifMotionDetectionEvent[]): void {
    this.noteEvents('motion', events, ({ windowIndex }) => (windowIndex === undefined ? null : String(windowIndex)));
    if (events.length === 0) return;
    if (this.onvifActiveMotionDetectionWindows === undefined || this.onvifActiveMotionDetectionWindows === null) {
      this.onvifActiveMotionDetectionWindows = new Map();
    }
    for (const event of events) {
      if (event.windowIndex === undefined) {
        if (!event.active) {
          this.onvifActiveMotionDetectionWindows.clear();
        }
        continue;
      }
      if (event.active) {
        this.onvifActiveMotionDetectionWindows.set(event.windowIndex, true);
      } else {
        this.onvifActiveMotionDetectionWindows.delete(event.windowIndex);
      }
    }
    this.renderOnvifOverlay();
  }

  /** Applies each parsed `EarlyFireDetection` (topic name) / "Fire Detection"
   *  (row/UI name) event to `onvifActiveFireDetectionRuleNames`, keyed by
   *  `RuleName` (REQ-PLY-141, requested directly by the user) -- add on
   *  `active: true`, remove on `active: false`, the exact same shape
   *  `mergeMotionDetectionEvents()` uses for `windowIndex`. Unlike that
   *  method, there is no observed `RuleName`-less shape to defend against
   *  (both real captures given as proof carried a `RuleName`), so no
   *  analogous "clear everything" fallback is needed here -- `parseOnvifEarlyFireDetectionEventsFromValue()`
   *  already drops any event missing `RuleName`/`State` entirely (see its
   *  own doc comment). No-ops when `events` is empty, same reasoning as
   *  every other `merge*()` method's own early return. */
  private mergeFireDetectionEvents(events: OnvifEarlyFireDetectionEvent[]): void {
    this.noteEvents('fire', events, ({ ruleName }) => ruleName);
    if (events.length === 0) return;
    if (this.onvifActiveFireDetectionRuleNames === undefined || this.onvifActiveFireDetectionRuleNames === null) {
      this.onvifActiveFireDetectionRuleNames = new Map();
    }
    for (const event of events) {
      if (event.active) {
        this.onvifActiveFireDetectionRuleNames.set(event.ruleName, true);
      } else {
        this.onvifActiveFireDetectionRuleNames.delete(event.ruleName);
      }
    }
    this.renderOnvifOverlay();
  }

  /** Applies each parsed Digital Input event to `onvifActiveDigitalInputIds`,
   *  keyed by `AlarmInID` (REQ-PLY-142, requested directly by the user) --
   *  same add-on-active/remove-on-inactive shape as
   *  `mergeFireDetectionEvents()`. No-ops when `events` is empty, same
   *  reasoning as every other `merge*()` method's own early return. */
  private mergeDigitalInputEvents(events: OnvifDigitalInputEvent[]): void {
    this.noteEvents('digitalInput', events, ({ alarmInId }) => alarmInId);
    if (events.length === 0) return;
    if (this.onvifActiveDigitalInputIds === undefined || this.onvifActiveDigitalInputIds === null) {
      this.onvifActiveDigitalInputIds = new Map();
    }
    for (const event of events) {
      if (event.active) {
        this.onvifActiveDigitalInputIds.set(event.alarmInId, true);
      } else {
        this.onvifActiveDigitalInputIds.delete(event.alarmInId);
      }
    }
    this.renderOnvifOverlay();
  }

  /** Applies each parsed Relay event to `onvifActiveRelayTokens`, keyed by
   *  `RelayToken` (REQ-PLY-142, requested directly by the user) -- same
   *  shape as `mergeDigitalInputEvents()` above; `event.active` is already
   *  the parsed `LogicalState === 'active'` boolean, this method itself
   *  doesn't need to know about that event's own non-standard `"active"`/
   *  `"inactive"` wire convention. */
  private mergeRelayEvents(events: OnvifRelayEvent[]): void {
    this.noteEvents('relay', events, ({ relayToken }) => relayToken);
    if (events.length === 0) return;
    if (this.onvifActiveRelayTokens === undefined || this.onvifActiveRelayTokens === null) {
      this.onvifActiveRelayTokens = new Map();
    }
    for (const event of events) {
      if (event.active) {
        this.onvifActiveRelayTokens.set(event.relayToken, true);
      } else {
        this.onvifActiveRelayTokens.delete(event.relayToken);
      }
    }
    this.renderOnvifOverlay();
  }

  /** Applies each parsed Audio Detection event to
   *  `onvifActiveAudioDetectionTokens`, keyed by `AudioSourceToken` (falling
   *  back to the empty string when absent) (REQ-PLY-142, requested directly
   *  by the user) -- same shape as `mergeDigitalInputEvents()`/
   *  `mergeRelayEvents()` above. */
  private mergeAudioDetectionEvents(events: OnvifAudioDetectionEvent[]): void {
    this.noteEvents('audio', events, ({ audioSourceToken }) => audioSourceToken ?? '');
    if (events.length === 0) return;
    if (this.onvifActiveAudioDetectionTokens === undefined || this.onvifActiveAudioDetectionTokens === null) {
      this.onvifActiveAudioDetectionTokens = new Map();
    }
    for (const event of events) {
      const key = event.audioSourceToken ?? '';
      if (event.active) {
        this.onvifActiveAudioDetectionTokens.set(key, true);
      } else {
        this.onvifActiveAudioDetectionTokens.delete(key);
      }
    }
    this.renderOnvifOverlay();
  }

  /** Applies each parsed `TemperatureAlarm` event to
   *  `onvifTemperatureAlarmStatesByAreaName`, keyed by `areaName` (REQ-PLY-134,
   *  requested directly by the user) -- **always replaces, never deletes**,
   *  unlike `mergeMotionDetectionEvents()`/`mergeTemperatureDifferenceEvents()`'s
   *  own remove-on-inactive (or auto-expiry) shapes: every known area needs
   *  to keep showing its last known color (red when alarming, green when
   *  confirmed not) in `OnvifOverlay`, not disappear once it stops alarming
   *  -- see `OnvifTemperatureAlarmState`'s own doc comment. No-ops when
   *  `events` is empty, same reasoning as the other `merge*()` methods' own
   *  early return. */
  private mergeTemperatureAlarmEvents(events: OnvifTemperatureAlarmEvent[]): void {
    this.noteEvents('temperature', events.map((event) => ({ ...event, active: event.alarmActive })), ({ areaName }) => areaName);
    if (events.length === 0) return;
    if (this.onvifTemperatureAlarmStatesByAreaName === undefined || this.onvifTemperatureAlarmStatesByAreaName === null) {
      this.onvifTemperatureAlarmStatesByAreaName = new Map();
    }
    for (const event of events) {
      this.onvifTemperatureAlarmStatesByAreaName.set(event.areaName, event.alarmActive);
    }
    this.renderOnvifOverlay();
  }

  /** Draws `this.onvifLastFrame` (if any) at the current
   *  `this.onvifVideoIntrinsicSize`/container size. Real bug, found live:
   *  the first version of this only ever rendered from
   *  `onRTSPOverWebSocketMeta()` itself, at the moment a frame arrived --
   *  but `onvifVideoIntrinsicSize` (set from `onRTSPOverWebSocketResize()`,
   *  first fired on the video's own first keyframe) has no ordering
   *  guarantee relative to the metadata RTP track, which is a logically
   *  independent stream. A metadata frame arriving before the first video
   *  keyframe rendered nothing at all (see `OnvifOverlay.render()`'s own
   *  early-return guard on a zero intrinsic size) -- and since real ONVIF
   *  analytics streams aren't guaranteed to send a steady stream of frames
   *  (event-triggered, can go quiet for a while), there was no guarantee
   *  a *later* frame would ever arrive to retroactively fix it: reported
   *  live as "turned the toggle on, no bounding box ever shows up." Now
   *  factored out and also called from `onRTSPOverWebSocketResize()` (once
   *  intrinsic size becomes newly known) and the toggle's own `onChange`
   *  (turning the overlay on), so whichever of "a frame arrives" / "sizing
   *  becomes known" / "the user actually looks at it" happens last is what
   *  triggers the draw, instead of requiring metadata specifically to be
   *  the *last* of the three.
   *
   *  Also draws every entry of `this.onvifTemperatureReadingsByItemId`/
   *  `this.onvifActiveTemperatureDifferenceStates`/
   *  `this.onvifActiveMotionDetectionWindows` (if any) the same way --
   *  extended, not re-guarded, for the Temperature and Motion Detection
   *  groups: the early-return below now requires every one of these caches
   *  to be empty, not just `onvifLastFrame`, since a device can send
   *  Radiometry/Motion Detection events without ever sending a
   *  `tt:VideoAnalytics` frame (this element has no way to know in advance
   *  which shapes a given device actually emits).
   *  `hasDifferenceStates`/`hasMotionDetectionWindows` below check the
   *  *Map's existence*, not its size -- unlike `onvifTemperatureReadingsByItemId`
   *  (entries never removed), `onvifActiveTemperatureDifferenceStates`/
   *  `onvifActiveMotionDetectionWindows` entries genuinely get removed (a
   *  rule/window turning inactive), and the removal that empties the Map is
   *  exactly the render call that needs to reach `OnvifOverlay` so it
   *  actually clears the now-stale badge/border -- gating on size instead would
   *  skip that one render and leave the badge visible forever. */
  private renderOnvifOverlay(): void {
    if (this.onvifOverlay === undefined || this.onvifOverlay === null) return;
    const hasFrame = this.onvifLastFrame !== undefined && this.onvifLastFrame !== null;
    const hasTemperatureReadings = this.onvifTemperatureReadingsByItemId !== undefined && this.onvifTemperatureReadingsByItemId !== null && this.onvifTemperatureReadingsByItemId.size > 0;
    const hasDifferenceStates = this.onvifActiveTemperatureDifferenceStates !== undefined && this.onvifActiveTemperatureDifferenceStates !== null;
    const hasEarlyFireDetectionRules = this.earlyFireDetectionRuleCatalog !== undefined && this.earlyFireDetectionRuleCatalog !== null && this.earlyFireDetectionRuleCatalog.size > 0;
    // Same "Map existence, not size" gate as `hasDifferenceStates` above --
    // `onvifActiveMotionDetectionWindows` entries genuinely get removed (a
    // window turning inactive, per explicit user answer), and the removal
    // that empties the Map is exactly the render call that needs to reach
    // `OnvifOverlay` so it actually clears the now-stale border/labels.
    const hasMotionDetectionWindows = this.onvifActiveMotionDetectionWindows !== undefined && this.onvifActiveMotionDetectionWindows !== null;
    const hasMotionDetectionRois = this.motionDetectionRoiCatalog !== undefined && this.motionDetectionRoiCatalog !== null && this.motionDetectionRoiCatalog.size > 0;
    const hasTemperatureRois = this.temperatureRoiCatalog !== undefined && this.temperatureRoiCatalog !== null && this.temperatureRoiCatalog.size > 0;
    // Same "Map existence, not size" gate as `hasMotionDetectionWindows`
    // above -- `onvifActiveFireDetectionRuleNames` entries genuinely get
    // removed (a rule turning inactive), and the removal that empties the
    // Map is exactly the render call that needs to reach `OnvifOverlay` so
    // it actually clears the now-stale label.
    const hasFireDetectionRuleNames = this.onvifActiveFireDetectionRuleNames !== undefined && this.onvifActiveFireDetectionRuleNames !== null;
    // Same "Map existence, not size" gate, for REQ-PLY-142's three new event
    // types -- each Map's entries genuinely get removed (an input/relay/
    // audio source turning inactive), and the removal that empties it is
    // exactly the render call that needs to reach `OnvifOverlay` so it
    // actually clears the now-stale label.
    const hasDigitalInputIds = this.onvifActiveDigitalInputIds !== undefined && this.onvifActiveDigitalInputIds !== null;
    const hasRelayTokens = this.onvifActiveRelayTokens !== undefined && this.onvifActiveRelayTokens !== null;
    const hasAudioDetectionTokens = this.onvifActiveAudioDetectionTokens !== undefined && this.onvifActiveAudioDetectionTokens !== null;
    if (
      !hasFrame &&
      !hasTemperatureReadings &&
      !hasDifferenceStates &&
      !hasEarlyFireDetectionRules &&
      !hasMotionDetectionWindows &&
      !hasMotionDetectionRois &&
      !hasTemperatureRois &&
      !hasFireDetectionRuleNames &&
      !hasDigitalInputIds &&
      !hasRelayTokens &&
      !hasAudioDetectionTokens
    )
      return;
    // Prefer the `ResizeObserver`-maintained cache (see its setup comment in
    // `updateRendering()`) over reading `clientWidth`/`clientHeight` here
    // directly -- this method runs once per metadata frame, so a direct read
    // would force a synchronous layout that often. Only falls back to a
    // direct read when the observer wasn't set up at all (environments
    // without `ResizeObserver`), which is not the hot path.
    const containerSize = this.onvifContainerSize ?? {
      width: this.rtspOverWebSocketWrapperElement?.clientWidth ?? 0,
      height: this.rtspOverWebSocketWrapperElement?.clientHeight ?? 0
    };
    this.onvifOverlay.render({
      frame: this.onvifLastFrame ?? null,
      temperatureReadings: this.onvifTemperatureReadingsByItemId ? Array.from(this.onvifTemperatureReadingsByItemId.values()) : [],
      differenceStates: this.onvifActiveTemperatureDifferenceStates ? Array.from(this.onvifActiveTemperatureDifferenceStates.values()) : [],
      earlyFireDetectionRules: this.buildEarlyFireDetectionOverlayRules(),
      motionDetectionWindows: this.onvifActiveMotionDetectionWindows ? Array.from(this.onvifActiveMotionDetectionWindows.keys()) : [],
      motionDetectionRois: this.motionDetectionRoiCatalog
        ? Array.from(this.motionDetectionRoiCatalog.values()).map((roi): OnvifMotionDetectionRoi => ({ roiIndex: roi.roiIndex, coordinates: roi.coordinates }))
        : [],
      motionDetectionRoiType: this._motionDetectionRoiType,
      temperatureRois: this.temperatureRoiCatalog
        ? Array.from(this.temperatureRoiCatalog.values()).map((roi): OnvifTemperatureRoi => ({ areaName: roi.areaName, coordinates: roi.coordinates }))
        : [],
      temperatureAlarmStates: this.onvifTemperatureAlarmStatesByAreaName
        ? Array.from(this.onvifTemperatureAlarmStatesByAreaName.entries()).map(([areaName, alarmActive]): OnvifTemperatureAlarmState => ({ areaName, alarmActive }))
        : [],
      fireDetectionRuleNames: this.onvifActiveFireDetectionRuleNames ? Array.from(this.onvifActiveFireDetectionRuleNames.keys()) : [],
      digitalInputIds: this.onvifActiveDigitalInputIds ? Array.from(this.onvifActiveDigitalInputIds.keys()) : [],
      relayTokens: this.onvifActiveRelayTokens ? Array.from(this.onvifActiveRelayTokens.keys()) : [],
      audioDetectionTokens: this.onvifActiveAudioDetectionTokens ? Array.from(this.onvifActiveAudioDetectionTokens.keys()) : [],
      videoIntrinsicSize: this.onvifVideoIntrinsicSize ?? { width: 0, height: 0 },
      containerSize
    });
  }

  /** Joins the static rule catalog (`ruleName`/`coordinates`, from the
   *  `earlyFireDetectionRules` property setter) with the live reading
   *  (`avg`/`min`/`maxTemperature`, from `earlyFireDetectionReadings`) by
   *  `RuleIndex` -- see `EarlyFireDetectionOverlayRule`'s own doc comment on
   *  why a rule with no reading yet still renders (using just its name). */
  private buildEarlyFireDetectionOverlayRules(): EarlyFireDetectionOverlayRule[] {
    if (this.earlyFireDetectionRuleCatalog === undefined || this.earlyFireDetectionRuleCatalog === null) {
      return [];
    }
    return Array.from(this.earlyFireDetectionRuleCatalog.values()).map((rule) => {
      const reading = this.earlyFireDetectionReadingsByIndex?.get(rule.ruleIndex);
      return {
        ruleIndex: rule.ruleIndex,
        ruleName: rule.ruleName,
        coordinates: rule.coordinates,
        avgTemperature: reading?.avgTemperature,
        minTemperature: reading?.minTemperature,
        maxTemperature: reading?.maxTemperature,
        temperatureUnit: reading?.temperatureUnit
      };
    });
  }

  onRTSPOverWebSocketMetaImage(event: RTSPOverWebSocketMetaImageEvent): void {
    if (this._showBestshot) {
      this.updateMetaImage(event);
    }

    this.dispatch('metaImage', { objectId: event.objectId, width: event.width, height: event.height, imageData: event.imageData });
  }

  onRTSPOverWebSocketTimestamp(time: unknown): void {
    // Issue #7: a frame decoded after stop() must not refill `_localTimestamp` (stop() cleared it) or move
    // `_currentTimestamp`; the next play() would otherwise resume the stopped session instead of starting
    // at `startTime`. Dropped, not dispatched: there is no session to report a position for.
    if (this._timestampsSuspended) {
      return;
    }
    if (typeof time !== 'undefined' && time !== null) {
      let timestamp: { timestamp: number; timestamp_usec: number; timezone?: number; mode?: string };
      const timeAsTimeStamp = time as { timeStamp?: typeof timestamp };
      if (typeof timeAsTimeStamp.timeStamp !== 'undefined' && timeAsTimeStamp.timeStamp !== null) {
        timestamp = timeAsTimeStamp.timeStamp;
      } else {
        timestamp = time as typeof timestamp;
      }

      const curDate = new Date(timestamp.timestamp * 1000 + timestamp.timestamp_usec);
      this._currentTimestamp = curDate.toISOString();

      // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md), so
      // this is always available -- no more conditional guard needed here.
      timestamp.timezone = this.GMT * 60;

      // Real bug fix, found live (reported directly by the user, who
      // supplied the exact intended contract: `currentTimestamp` is GMT-0/
      // UTC, `_localTimestamp` is that same instant GMT-shifted to the
      // device's own local wall clock). `this._localTimestamp` used to be
      // assigned `curDate.toISOString()` directly above -- no offset
      // applied at all, making it always identical to `_currentTimestamp`.
      // The correctly GMT-shifted value was computed right here as the
      // local `localTimestamp` variable, but only ever used for the
      // dispatched `timestamp` event's `local` field and the debug
      // `timestampElement` display -- never written back to
      // `this._localTimestamp`. Every nvr branch across this class
      // (`pause()`/`resume()`/`speed()`/`forward()`/`backward()`) reads
      // `this._localTimestamp` expecting it to already be GMT-shifted
      // forward, then subtracts the same GMT offset back off to recover
      // true UTC for the outgoing `rangeClock` -- with `_localTimestamp`
      // never actually shifted, that subtraction shifted an nvr's rangeClock
      // further *away* from the correct instant instead of recovering it,
      // on every one of those calls.
      let localTimestamp: Date | undefined;
      if (timestamp.timezone !== null && timestamp.timezone !== undefined) {
        this.timezone_offset = timestamp.timezone / 60;
        localTimestamp = new Date(curDate.valueOf() + this.timezone_offset * 3600 * 1000);
        this._localTimestamp = localTimestamp.toISOString();
      }

      this.dispatch('timestamp', {
        mode: timestamp.mode,
        clock: timestamp.timestamp * 1000 + timestamp.timestamp_usec,
        timestamp: this._currentTimestamp,
        timezone: timestamp.timezone !== undefined ? timestamp.timezone : this.GMT,
        local: localTimestamp !== undefined ? localTimestamp.toISOString() : localTimestamp,
        speed: this.info.media.requestInfo.scale
      });

      if (this.timestampElement !== null && this.timestampElement !== undefined && this._currentTimestamp !== undefined && this._currentTimestamp !== null) {
        // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md), so
        // `localTimestamp` above is always computed -- the old GMT-unset
        // fallback branch is unreachable and was removed.
        this.timestampElement.textContent = (localTimestamp as Date).toISOString();
      }
    } else {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x090C'),
        place: 'RTSPOverWebSocket.ts:onRTSPOverWebSocketTimestamp',
        message: 'invalid timestamp data'
      });
    }
  }

  onRTSPOverWebSocketStatistics(statistics: RTSPOverWebSocketStatisticsEvent): void {
    if (this._statistics) {
      this.setAttribute('statictics', '');
    }

    switch (statistics.type) {
      case 'rtp': {
        let codec: string | undefined;
        if (this.videoCodecElement !== null && this.videoCodecElement !== undefined && statistics.codec !== undefined && statistics.media === 'video') {
          switch (statistics.codec) {
            case 'H264':
              codec = 'H.264';
              break;
            case 'H265':
              codec = 'H.265';
              break;
            case 'JPEG':
              codec = 'MJPEG';
              break;
            default:
              codec = statistics.codec;
          }
          this.videoCodecElement.textContent = 'video: ' + codec;
        }

        if (this.audioCodecElement !== null && this.audioCodecElement !== undefined && statistics.codec !== undefined && statistics.media === 'audio') {
          this.audioCodecElement.textContent = 'audio: ' + statistics.codec;
        }

        if (this.videoRtpRecvElement !== null && this.videoRtpRecvElement !== undefined && statistics.fps !== undefined && statistics.media === 'video') {
          this.videoRtpRecvElement.textContent = statistics.fps + ' frame/sec:';
        }

        if (this.videoRtpTotalRecvElement !== null && this.videoRtpTotalRecvElement !== undefined && statistics.receviedPacket !== undefined && statistics.media === 'video') {
          this.videoRtpTotalRecvElement.textContent = 'total: ' + statistics.receviedPacket + ' frame';
        }
        if (statistics.receviedPacket !== undefined && statistics.media === 'video') {
          this.lastVideoReceivedPacket = statistics.receviedPacket;
        }
        if (statistics.fps !== undefined && statistics.media === 'video') {
          this.videoFpsHistory.push(statistics.fps);
          if (this.videoFpsHistory.length > STATS_HISTORY_LENGTH) this.videoFpsHistory.shift();
          this.renderLineChart(this.videoRtpChartElement, this.videoFpsHistory);
        }

        if (this.audioRtpRecvElement !== null && this.audioRtpRecvElement !== undefined && statistics.fps !== undefined && statistics.media === 'audio') {
          this.audioRtpRecvElement.textContent = statistics.fps + ' frame/sec:';
        }

        if (this.audioRtpTotalRecvElement !== null && this.audioRtpTotalRecvElement !== undefined && statistics.receviedPacket !== undefined && statistics.media === 'audio') {
          this.audioRtpTotalRecvElement.textContent = 'total: ' + statistics.receviedPacket + ' frame';
        }
        if (statistics.fps !== undefined && statistics.media === 'audio') {
          this.audioFpsHistory.push(statistics.fps);
          if (this.audioFpsHistory.length > STATS_HISTORY_LENGTH) this.audioFpsHistory.shift();
          this.renderLineChart(this.audioRtpChartElement, this.audioFpsHistory);
        }

        this.dispatch('statistics', { statistics: statistics as unknown as Record<string, unknown> });
        break;
      }
      case 'fps': {
        if (this.frameElement !== null && this.frameElement !== undefined && statistics.decodedPerSec !== undefined && statistics.decodedFramesMean !== undefined) {
          this.frameElement.textContent = statistics.decodedPerSec + ' fps, average: ' + statistics.decodedFramesMean + ' fps';
        } else if (this.frameElement !== null && this.frameElement !== undefined && statistics.fps !== undefined) {
          this.frameElement.textContent = statistics.fps + ' fps';
        }
        const fpsSample = statistics.decodedPerSec ?? statistics.fps;
        if (fpsSample !== undefined) {
          this.fpsHistory.push(fpsSample);
          if (this.fpsHistory.length > STATS_HISTORY_LENGTH) this.fpsHistory.shift();
          this.renderLineChart(this.fpsChartElement, this.fpsHistory);
        }

        if (this.framesElement !== null && this.framesElement !== undefined && statistics.dropFramesCount !== undefined) {
          this.framesElement.textContent = this.lastVideoReceivedPacket + ' recv, ' + statistics.dropFramesCount + ' dropped';
        }

        if (statistics.decodedBytesDecodedPerSec !== undefined) {
          // Despite its name the running total of the <video> (webkitVideoDecodedByteCount), so not added up.
          this.totalDecodedBytes = statistics.decodedBytesDecodedPerSec;
          if (this.rateTotalElement !== null && this.rateTotalElement !== undefined) {
            this.rateTotalElement.textContent = 'Total ' + formatBytes(this.totalDecodedBytes);
          }
        }
        // The chart graphs the same avg figure the text above it shows
        // (decodedBytesMean) — not the raw per-tick decodedBytesDecodedPerSec,
        // which is a different (noisier, instantaneous) number.
        if (statistics.decodedBytesMean !== undefined) {
          if (this.rateAvgElement !== null && this.rateAvgElement !== undefined) {
            this.rateAvgElement.textContent = formatBps(statistics.decodedBytesMean * 8) + ' avg';
          }
          this.rateHistory.push(statistics.decodedBytesMean * 8);
          if (this.rateHistory.length > STATS_HISTORY_LENGTH) this.rateHistory.shift();
          this.renderLineChart(this.rateChartElement, this.rateHistory);
        }

        if (this.dropsElement !== null && this.dropsElement !== undefined && statistics.dropFramesMean !== undefined) {
          this.dropsElement.textContent = statistics.dropFramesMean.toFixed(2) + '/sec';
        }
        if (statistics.dropFramesMean !== undefined) {
          this.dropsHistory.push(statistics.dropFramesMean);
          if (this.dropsHistory.length > STATS_HISTORY_LENGTH) this.dropsHistory.shift();
          this.renderIntensityGraph(this.dropsGraphElement, this.dropsHistory);
        }

        if (this.resolutionElement !== null && this.resolutionElement !== undefined && statistics.width !== undefined && statistics.height !== undefined) {
          this.resolutionElement.textContent = statistics.width + ' x ' + statistics.height;
        }

        if (this.latencyElement !== null && this.latencyElement !== undefined && statistics.latency !== undefined) {
          this.latencyElement.textContent = statistics.latency + ' secs';
          if (typeof statistics.limit !== 'undefined' && statistics.limit !== null) {
            this.latencyElement.textContent += '/ max limit :' + statistics.limit.toFixed(4) + ' secs';
          }
        }
        if (statistics.latency !== undefined) {
          this.bufferHistory.push(statistics.latency * 1000);
          if (this.bufferHistory.length > STATS_HISTORY_LENGTH) this.bufferHistory.shift();
          this.renderIntensityGraph(this.bufferGraphElement, this.bufferHistory);
        }

        if (this.chunkElement !== null && this.chunkElement !== undefined && statistics.chunksize !== undefined) {
          this.chunkElement.textContent = '#' + statistics.chunksize;
        }

        if (this.ratioElement) {
          let result: [number, number];
          if (this.video instanceof HTMLVideoElement) {
            result = this.ratio((this.video as unknown as HTMLVideoElement).videoWidth, (this.video as unknown as HTMLVideoElement).videoHeight);
          } else {
            result = this.ratio(Number(this.getAttribute('width')), Number(this.getAttribute('height')));
          }
          this.ratioElement.textContent = '[' + result[0] + ' : ' + result[1] + ']';
        }

        this.dispatch('statistics', { statistics: statistics as unknown as Record<string, unknown> });
        break;
      }
      case 'timestamp': {
        if (this.timestampIntervalElement !== null && this.timestampIntervalElement !== undefined && statistics.timestamp_interval !== undefined && statistics.timestamp_mean !== undefined) {
          this.timestampIntervalElement.textContent = 'inteval: ' + ('0000' + statistics.timestamp_interval).slice(-4) + ' ms, mean:' + statistics.timestamp_mean;
        }
        break;
      }
    }
  }

  onRTSPOverWebSocketStep(step: string): void {
    switch (step) {
      case 'request':
        if (this._deviceType === 'camera') {
          // Real bug fix, found live via a raw RTSP trace the user
          // captured: `toYYYYMMDDHHMMSS()` formats in the *local* timezone
          // by design (see its own doc comment) -- fine for whatever it was
          // originally ported for, but wrong here. `currentTimestamp` is a
          // UTC-labeled `currentDateTime.getTime()` instant; every other
          // camera-bound clock string in this class represents that same
          // kind of instant as UTC-labeled digits (stripped from a
          // `.toISOString()`), not local-timezone digits. Formatting
          // `targetDateTime` with local getters shifted the seek target by
          // this machine's own UTC offset (confirmed live under KST, +9:
          // a `currentTimestamp` of `19:35:...` produced a `Range:
          // clock=` value of `...04:34:59-`, ~9 hours off), which the
          // camera then rejected as an out-of-range/invalid clock target --
          // 457 Invalid Range, tearing the connection down with no video
          // ever playing. Built the same way `onCustomTimeSeek`'s normal,
          // already-working `seekingTime` assignments are (`'...T...' +
          // 'Z'`, no milliseconds) so this reaches `seeking()`'s existing
          // camera-branch stripping logic in the exact shape it already
          // handles correctly, rather than introducing yet another format.
          const currentDateTime = new Date(this.currentTimestamp as string);
          const targetDateTime = new Date(currentDateTime.getTime() - 2000);
          this._seekingTime = targetDateTime.toISOString().split('.')[0] + 'Z';
          // Temporary diagnostic (2026-09-02): investigating a live report
          // of forward()/backward() getting stuck forever after this
          // priming reseek (buttons never re-enable, no crash, no
          // error/457) -- logs the actual rangeClock this seeking() call
          // ends up sending, plus GMT, to rule in/out a bad Range value.
          console.log('[onRTSPOverWebSocketStep] request:', { seekingTime: this._seekingTime, GMT: this.GMT, currentTimestamp: this.currentTimestamp });
          this.seeking();
          console.log('[onRTSPOverWebSocketStep] request sent, rangeClock:', this.info.media.requestInfo.rangeClock);
        }
        break;
      case 'complete':
        console.log('[onRTSPOverWebSocketStep] complete');
        if (this._deviceType === 'camera') {
          this.pause();
        }
        this.dispatch('statechange', { readyState: RTSPOverWebSocketPlayState.STEP });
        break;
    }
  }

  /** Forwards `MediaRouter`'s `player` availability (its internal decoder
   * instance going null <-> non-null) as a public `'playerstatechange'`
   * DOM event. This is the one signal a host page can trust to gate
   * step-forward/backward UI on -- unlike `'statechange'`'s PAUSED/PLAYING/
   * STEP readyStates, which can each legitimately fire for reasons
   * unrelated to whether `MediaRouter.player` currently exists (e.g. the
   * step's own auto-`pause()` ack racing a still-in-flight buffer-refill
   * re-seek), so gating on those alone leaves a real window where a click
   * reaches `MediaRouter.sendCommandData()` with a null player. Found live,
   * reported directly by the user: a `backward()` crash whose window the
   * FR-6.11/FR-6.10 v2.31/v2.32 fixes (`MediaRouter.ts`'s null guard, plus
   * `videoControl.ts`'s disable-on-click/re-enable-on-STEP debounce) didn't
   * fully close, because that debounce could be prematurely undone by an
   * unrelated PAUSED ack before the buffer-refill's new player existed. See
   * `MediaRouter.ts`'s `player` getter/setter and this repo's `MEMORY.md`. */
  onRTSPOverWebSocketPlayerAvailability(available: boolean): void {
    this.dispatch('playerstatechange', { available });
  }

  onRTSPOverWebSocketCapture(capture: RTSPOverWebSocketCaptureEvent): void {
    if (capture !== null && capture !== undefined) {
      const request = this.overlayCapture;
      this.overlayCapture = null;
      if (request !== null) {
        void this.captureWithOverlay(capture.blob as Blob, request.filename);
        return;
      }
      this.dispatch('capture', { blob: capture.blob });
    }
  }

  onRTSPOverWebSocketInstantPlayback(instantplayback: RTSPOverWebSocketInstantPlaybackEvent): void {
    if (instantplayback !== null && instantplayback !== undefined) {
      switch (toHex(instantplayback.errorCode)) {
        case '0x1100':
        case '0x1101': {
          this.dispatch('instantplayback', { error: instantplayback.errorCode, state: instantplayback.errorCode, timeline: instantplayback.timeline });
          break;
        }
        case '0x1102':
        case '0x1103':
        case '0x1105':
        case '0x1106': {
          this.dispatch('instantplayback', { error: instantplayback.errorCode, state: instantplayback.errorCode, timeline: instantplayback.currentTime });
          break;
        }
        default: {
          this.dispatch('instantplayback', { error: instantplayback.errorCode, state: instantplayback.errorCode });
          break;
        }
      }
    }
  }

  onRTSPOverWebSocketBackup(backup: RTSPOverWebSocketBackupEvent): void {
    if (backup !== null && backup !== undefined) {
      backup.state = backup.errorCode;
      switch (toHex(backup.errorCode)) {
        case '0x0600': {
          this._readyState = RTSPOverWebSocketPlayState.PLAYING;
          if (this.lostConnection) this.announce('Playing again.');
          this.lostConnection = false;
          this._timestampsSuspended = false; // issue #7
          this.dispatch('statechange', { readyState: this.readyState });
          this.dispatch('backupstatechange', backup as unknown as Record<string, unknown>);
          break;
        }
        case '0x0601': {
          if (this._playType === RTSPOverWebSocketPlayType.BACKUP) {
            this.endBackup();
            this._readyState = RTSPOverWebSocketPlayState.STOPPED;
            this.dispatch('statechange', { readyState: this.readyState });
          }
          this.dispatch('backupstatechange', backup as unknown as Record<string, unknown>);
          break;
        }
        case '0x0609':
        case '0x0602': {
          if (this._playType === RTSPOverWebSocketPlayType.BACKUP && this._readyState !== RTSPOverWebSocketPlayState.STOPPED) {
            this.endBackup();
            this._readyState = RTSPOverWebSocketPlayState.STOPPED;
            this.dispatch('statechange', { readyState: this.readyState });
          }
          this.info.media.split = false;
          this.dispatch('backupstatechange', backup as unknown as Record<string, unknown>);
          break;
        }
        case '0x0608': {
          if (this._playType === RTSPOverWebSocketPlayType.BACKUP) {
            this.endBackup();
            this.info.media.split = false;
          }
          this.dispatch('backupstatechange', backup as unknown as Record<string, unknown>);
          break;
        }
        case '0x0603': {
          this.onRTSPOverWebSocketTimestamp(backup.timeStamp);
          break;
        }
        default: {
          this.dispatch('backupstatechange', backup as unknown as Record<string, unknown>);
          break;
        }
      }
    }
  }

  onRTSPOverWebSocketRecv(recv: RTSPOverWebSocketRecvEvent): void {
    if (this.currentRecvElement !== null && this.currentRecvElement !== undefined && recv.current !== undefined) {
      this.currentRecvElement.textContent = 'current: ' + formatBps(recv.current);
    }

    if (this.totalRecvElement !== null && this.totalRecvElement !== undefined && recv.total !== undefined) {
      this.totalRecvElement.textContent = 'total: ' + formatBytes(recv.total / 8);
    }

    // REQ-PLY-156: what the network really carried, unlike the decoded bytes of 'fps'.
    if (recv.current !== undefined && recv.total !== undefined) {
      this.dispatch('statistics', { statistics: { type: 'recv', bits: recv.current, totalBits: recv.total } });
    }
  }

  // ================= playback control methods =================

  play(): void {
    this.stallDetector.forget();
    this._suspended = false;
    this.cancelReconnect();
    this.reconnectPolicy.reset();
    this.startPlay();
  }

  private startPlay(): void {
    this._timestampsSuspended = false; // issue #7: a new session reports positions again
    this.info.media.requestInfo.cmd = 'open';

    if (this.mode === null || this.mode === undefined) {
      this.mode = 'live';
    }

    if (this.playType === RTSPOverWebSocketPlayType.INSTANTPLAYBACK) {
      this.info.media.type = 'instantplayback';
      (this.player as StreamPlayer).control(this.info);
      return;
    }

    if (this.playType === RTSPOverWebSocketPlayType.LIVE) {
      this.info.media.type = 'live';
      this.info.media.requestInfo.scale = 1;
      if (this._deviceType === 'camera') {
        this.info.media.boxsize = 4;
      } else {
        this.info.media.boxsize = 4;
        this.info.media.supportCovertAndOff = true;
      }
    } else {
      this.info.media.type = 'playback';
      if (this.info.media.requestInfo.scale !== this._playSpeed.value) {
        this.info.media.requestInfo.scale = this._playSpeed.value;
      }
      this.info.media.needToImmediate = false;
      this.info.media.boxsize = 1;
      this.info.media.supportCovertAndOff = false;

      if (this.startTime === null || this.startTime === undefined) {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x0411'),
          place: 'RTSPOverWebSocket.ts:1098',
          message: 'start time is empty'
        });
      }

      if (this._currentTimestamp === null || this._currentTimestamp === undefined) {
        this._currentTimestamp = this.startTime;
      }

      if (this._deviceType === 'camera') {
        // legacy: no-op for camera devices — the camera should not send a
        // rangeClock parameter on RTSP (all real logic here is commented out
        // in the legacy source).
      } else {
        if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
          if (this.startTime !== null || this.endTime !== null || this.overlappedId !== null) {
            const timezone = this.GMT * 3600 * 1000;
            if (typeof this.currentTimestamp !== 'undefined' && this.currentTimestamp !== null) {
              this.info.media.requestInfo.rangeClock = (new Date(new Date(this.currentTimestamp).getTime() - timezone).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
            } else if (typeof this._localTimestamp !== 'undefined' && this._localTimestamp !== null) {
              this.info.media.requestInfo.rangeClock = (new Date(new Date(this._localTimestamp).getTime() - timezone).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
            } else {
              // `startTime`/`endTime` are now unconditionally normalized to
              // true UTC at the setter (see MEMORY.md) --
              // `coordinatedUniversalTime` removed, this is always the
              // former `true` shape.
              this.info.media.requestInfo.rangeClock = new Date(this.startTime).toISOString().replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
            }
            if (this.endTime !== undefined && this.endTime !== null) {
              this.info.media.requestInfo.rangeClock += '-' + new Date(this.endTime).toISOString().replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
            } else {
              this.info.media.requestInfo.rangeClock += '-';
            }
          }
        } else {
          // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md)
          // -- reaching here means something upstream left it
          // unset/cleared.
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:play()',
            message: 'GMT is required but not set'
          });
        }
      }
    }

    this.info.callback.close = (...args: unknown[]) => this.onRTSPOverWebSocketClose(args[0]);
    this.info.callback.error = (event: unknown) => this.onRTSPOverWebSocketError(event as RTSPOverWebSocketErrorEventLike);
    this.info.callback.status = (...args: unknown[]) => this.onRTSPOverWebSocketStatus(args[0]);
    this.info.callback.vmode = (...args: unknown[]) => this.onRTSPOverWebSocketVideoMode(args[0] as RTSPOverWebSocketVideoModeEvent);

    // Not a precondition failure anymore: username/password missing up
    // front no longer blocks play() from even attempting to connect. The
    // proper RTSP flow is to try first and only ask for credentials if the
    // server actually challenges for them — RtspClient.ts's
    // formDigestAuthHeader() (invoked from its 401 handler) already throws
    // its own clean error (0x0403, "The sunapi client & password is not
    // exist...") at exactly that point when it has no password *and* no
    // sunapi client to answer the challenge with, which reaches callers the
    // same way as any other connection error, via the existing `error`
    // event — a caller can catch that specific case there and prompt for
    // credentials (see updateSunapiManager(), now public, for reconnecting
    // once they're supplied) instead of this method rejecting up front on
    // streams that might not even require auth at all.

    if (this._source === null || this._source === undefined) {
      this.info.media.requestInfo.url = this.generateRTSPURL();
    }

    if (this._proxy !== null && this._proxy !== undefined) {
      this.info.device.proxy = this._proxy;
    }

    if (this._port !== null && this._port !== undefined) {
      this.info.device.port = this._port as unknown as number;
    }

    if (this._secure) {
      this.info.device.protocol = 'https';
      if (this._port === null || this._port === undefined) {
        this.info.device.port = '443' as unknown as number;
      }
    } else {
      this.info.device.protocol = 'http';
      if (this._port === null || this._port === undefined) {
        this.info.device.port = '80' as unknown as number;
      }
    }

    if (typeof this._sunapiMng.getSunapiClient() === 'undefined' || this._sunapiMng.getSunapiClient() === null) {
      console.warn('If you connect to device without the sunapi client, it is not safty. You need to use the sunapi client with reference from the development guide document.');
    }

    if (this.player === undefined || this.player === null) {
      this.player = new StreamPlayer(
        this.info,
        this._sunapiMng.getSunapiClient() as unknown as SunapiClientLike | null,
        undefined,
        this._transportFactory
      );
    }

    if (this._audioOutput !== '') this.player.setSinkId(this._audioOutput).catch((error) => console.error('the chosen speaker cannot be used:', error));

    if (this.player !== undefined && this.player !== null) {
      this.player.controlWorker({ cmd: 'changeVideoMode', data: this.info.media.mode });

      if (this.isplay && this.readyState !== RTSPOverWebSocketPlayState.STOPPED && (this.player.getCurrentState() !== 'Options' || this.player.getCurrentState() !== 'Teardown')) {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x1004'),
          place: 'RTSPOverWebSocket.ts:play()',
          message: 'This method could not operate on this play state. This rtsp-over-websocket element is not in the stopped state.'
        });
      }

      this.player.control(this.info);
    }
  }

  /** `src` is a convenience attribute bundling everything that would
   * otherwise need to be set as separate attributes: username/password/
   * hostname/port via the URL's authority component, channel/profile (and,
   * for nvr, just channel) via its path, and every other flag/value
   * attribute via a standard `?query=string` — e.g.
   * `rtsp://user:pass@host:port/{channel}/{profile}/media.smp?device=camera&statistics&controls`.
   * Parsed here into ordinary setAttribute() calls (plus a few direct
   * property assignments for the handful of RTSP session settings that
   * were never attributes to begin with — sessionKey/startTime/endTime/
   * overlappedId), so every existing attributeChangedCallback branch does
   * the actual work exactly as if each piece had been set by hand.
   *
   * This is deliberately NOT a parser for generateRTSPURL()'s own output:
   * that format is one-directional and server-bound, and for nvr/
   * playback/backup it isn't a real URL at all (it concatenates
   * `&key=value` straight onto the path string with no leading `?`, and
   * packs start/end timestamps into a compact, lossy digit-only format
   * meant to be generated, not read back). `src` defines its own clean,
   * standard-URL convention instead — start/end/session/overlap all go in
   * the query string as plain values (e.g. `?mode=playback&start=2026-01-01T00:00:00Z&end=...`)
   * rather than trying to reverse-engineer that internal format. */
  private applySrcAttribute(srcValue: string): void {
    let url: URL;
    try {
      url = new URL(srcValue);
    } catch (error) {
      console.error('RTSPOverWebSocket: invalid src URL "' + srcValue + '"', error);
      return;
    }

    // Every `applySrcAttribute()` call is a fresh, complete "connect to
    // exactly this stream" request (requested directly, 2026-09-03) —
    // reset every session-identifying field to its default *before*
    // parsing the new `src`, so nothing a *previous* `src` (or a previous
    // connection's leftover state) set can leak into this one; only what
    // the new `src` itself supplies (below), or a property assigned
    // *afterward* (e.g. `sunapiClient`), takes effect. This supersedes the
    // old hostname-change-only credential-clearing logic this block used
    // to have (kept until 2026-09-03 — see MEMORY.md for that history):
    // that only cleared `username`/`password`, and only when the hostname
    // actually changed; resetting unconditionally on every call, to every
    // one of these fields, makes that conditional redundant.
    //
    // `username`/`password` reset to `''`, NOT via `removeAttribute()`
    // (regression found live 2026-08-26, preserved here): `removeAttribute
    // ()` fires the `'username'`/`'password'` case with `newValue = null`,
    // setting `info.device.user`/`username`/`password` to `undefined` — a
    // *different* state from this element's actual "no credentials"
    // default (`''`, matching the `info` object literal in the
    // constructor). `StreamPlayer.ts`'s `open()` treats those two
    // differently: `typeof info.device.username !== 'undefined'` is `true`
    // for `''` (no throw) but `false` for `undefined` (throws
    // `RTSPOverWebSocketError`, "username is empty from input parameter").
    this.setAttribute('username', '');
    this.setAttribute('password', '');
    // `hostname`/`port`/`device` reset via `removeAttribute()` — each
    // case's `attributeChangedCallback` handler accepts `newValue = null`
    // safely (no validation/throw), unlike `profile`/`profile_number`/
    // `mode` below. Resetting `port` also resets `_secure` as an intended
    // side effect of its own case handler (`_secure = (port === 443)`,
    // `443 !== NaN`); an explicit `?secure`/`?https` or port in the new
    // `src`, processed below, re-derives it correctly either way.
    this.removeAttribute('hostname');
    this.removeAttribute('port');
    this.removeAttribute('device');
    // `session`/`start`/`end`/`overlappedid` were never real attributes —
    // plain get/set properties, all of which already accept `null` as
    // their reset value (the same value `stop()` already resets
    // `startTime` to elsewhere, for the same "clear the stale range"
    // reason).
    this.sessionKey = null;
    this.startTime = null;
    this.endTime = null;
    this.overlappedId = null;
    // `multicast`'s own `attributeChangedCallback` case has a pre-existing
    // quirk this reset must route around: `case 'multicast': { this.
    // _multicast = true; break; }` sets `true` unconditionally whenever the
    // case fires at all — including on `removeAttribute()`, whose
    // `newValue` it never actually checks. Assigned directly instead.
    this._multicast = false;
    // `mode`'s setter throws for anything that isn't a `string` (`typeof v
    // !== 'string'`), and `newValue` from a `removeAttribute()` case fire
    // is `null` — assigned directly (matching `_playType`'s own `null`
    // default, which the `mode` getter already treats identically to
    // `RTSPOverWebSocketPlayType.LIVE`) instead of going through
    // `setAttribute`/the property setter.
    this._playType = null;
    // `profile`/`profile_number`'s own `attributeChangedCallback` cases
    // both throw `RTSPOverWebSocketError` for a non-string/non-integer
    // `newValue` — which `null` (from `removeAttribute()`) always is.
    // Assigned directly instead, matching their own declared defaults.
    this._profile = null;
    this._profile_number = null;

    if (url.username !== '') this.setAttribute('username', decodeURIComponent(url.username));
    if (url.password !== '') this.setAttribute('password', decodeURIComponent(url.password));
    if (url.hostname !== '') this.setAttribute('hostname', url.hostname);
    // An *explicit* port is applied immediately, same position as always —
    // must stay before the passthrough loop below so that an explicit
    // `?secure`/`?https` in the same URL (processed by that loop) still
    // wins over the 'port' attributeChangedCallback case's own `_secure =
    // (port === 443)` side effect (see that case's comment). The *default*
    // port case (no port in the URL at all) is resolved separately, after
    // the passthrough loop — see the comment down there for why.
    if (url.port !== '') this.setAttribute('port', url.port);

    // Generic passthrough for every other flag/value attribute — reuses
    // every existing attributeChangedCallback branch (device, mode,
    // statistics, controls, network, multicast, iframe, gmt, grunt,
    // bestshotfilter, usesubstream, client, camchannel, profileusage,
    // codec, limitwidth, limitheight, android, autoplay, secure, https,
    // proxy, profile, profile_number, ...) instead of re-implementing each
    // one here. Bare flags (`?statistics&controls`, no `=value`) come
    // through as an empty string, matching the existing
    // `getAttribute(x) !== null` boolean-attribute convention already used
    // throughout this class. A few RTSP session settings were never
    // attributes to begin with (only plain get/set properties) and are
    // special-cased onto those instead of setAttribute().
    const knownAttributes = new Set(RTSPOverWebSocket.observedAttributes);
    // Tracks every key a *real* `?query` param, or a legacy path-embedded
    // `key=value` pseudo-param (see the shared scan below, camera and nvr
    // both), already supplied this parse — so neither the legacy scan nor
    // the camera-mode recording-shape block further down ever overrides an
    // explicitly-provided value with a guess. Named for the `?query` loop
    // it started as; the legacy scan below adds to it too, once a key from
    // *there* has actually been applied — same "explicit beats inferred"
    // precedence, just from a second source.
    const queryProvidedKeys = new Set<string>();
    for (const [key, value] of url.searchParams) {
      const paramName = key.toLowerCase();
      queryProvidedKeys.add(paramName);
      switch (paramName) {
        case 'session':
        case 'sessionkey':
          this.sessionKey = value;
          break;
        case 'start':
        case 'start_time':
        case 'start-time':
        case 'starttime':
          this.startTime = normalizeStartEndInput(value);
          break;
        case 'end':
        case 'end_time':
        case 'end-time':
        case 'endtime':
          this.endTime = normalizeStartEndInput(value);
          break;
        case 'overlap':
        case 'overlappedid':
        case 'overlapped-id':
          this.overlappedId = value;
          break;
        default:
          if (knownAttributes.has(paramName)) this.setAttribute(paramName, value);
          break;
      }
    }

    // No port at all in the URL: falls back to the standard web default for
    // whichever scheme this connection actually uses — 443 if secure
    // (reflecting `?secure`/`?https` from the passthrough loop just above,
    // now that it's had a chance to apply), else 80. Deliberately does NOT
    // just leave `port` untouched the way this used to (a real bug found
    // live 2026-08-26): a `src` with no port segment must still *resolve*
    // one — leaving `port` at whatever a previous connection on this same
    // element happened to have set is exactly how a stale port from an
    // earlier `src` (e.g. this repo's own demo server on :4000) silently
    // carried over into a later `src` pointing at a real device with no
    // port of its own, producing a WebSocket connection to the wrong port
    // with no visible error as to why. This mirrors ordinary browser URL
    // behavior (an omitted port means "the scheme's default port", not
    // "whatever port happened to be used last"). Only runs when `url.port`
    // was empty — an explicit port was already applied above, before the
    // passthrough loop, specifically so an explicit `?secure`/`?https` in
    // this same URL still overrides the 'port' case's own derived
    // `_secure` rather than the reverse.
    if (url.port === '') this.setAttribute('port', this._secure ? '443' : '80');

    // Path carries only the stream-identifying pieces — channel, and for
    // camera devices, profile — everything else above is a query param.
    // `device` decides which shape to expect (already applied above via
    // the generic passthrough *only if* `src`'s query string explicitly
    // included `?device=...`), so it's resolved fresh here with the same
    // fallback chain (URL param -> existing attribute -> 'camera') and
    // written back explicitly. The middle tier is effectively always
    // inert now that the reset above unconditionally clears `device` at
    // the top of every call (`this.getAttribute('device')` here reads
    // `null` unless the generic passthrough *just* re-set it from this
    // same `src`'s own `?device=`) — kept for defensiveness/clarity rather
    // than removed, since a `src` with no `?device=` param on an element
    // that never had the attribute set otherwise (e.g. the very first
    // `src` on a fresh element) would otherwise leave the actual `device`
    // attribute/`_deviceType` at its `null` default forever
    // (generic passthrough only fires for params the URL's query string
    // actually contains), and generateRTSPURL() throws `0x0404` ("device
    // attribute is not define") the moment play() runs — confirmed live:
    // a plain nvr-shaped `src` like `rtsp://host:port/LiveChannel/0/media.smp`
    // (no query string at all) hit exactly this. A trailing `*.smp`
    // filename segment (media.smp/play.smp/backup.smp — whatever
    // generateRTSPURL() would itself produce on the way out) is purely
    // decorative in a `src` URL and discarded rather than parsed for
    // meaning — `mode` (a real `?query` param, a legacy path-embedded
    // pseudo-param, or — for camera mode only — inferred from a literal
    // `recording` path segment when neither of those gave an explicit
    // value, see the camera-mode branch below) is what actually selects
    // live/playback/backup. Not the filename specifically: an earlier
    // version of this fix inferred `mode` from `play.smp` itself rather
    // than the `recording` segment before it, removed 2026-09-03 at the
    // user's request ("smpFilename이 아니라 mode로") in favor of gating on
    // `mode` throughout — see MEMORY.md for the full back-and-forth,
    // including the brief window where this inference was removed
    // entirely and had to be restored the same day once the very first
    // reported bug URL (no `mode=` anywhere) regressed without it.
    const deviceType = (url.searchParams.get('device') ?? this.getAttribute('device') ?? 'camera').toLowerCase();
    this.setAttribute('device', deviceType);
    const segments = url.pathname.split('/').filter((segment) => segment.length > 0);
    // Removed from `segments` wherever it appears, not just checked-and-
    // popped as the last element (fixed 2026-09-03): a real `src` can carry
    // legacy path-embedded pseudo-params (see the shared scan below) *after*
    // the `.smp` segment too — e.g. `.../play.smp/device=camera/gmt=9/
    // mode=playback` — so `.smp` isn't guaranteed to be last, and left in
    // place it would otherwise be misread as `profile`/a stray legacy pair.
    const smpIndex = segments.findIndex((segment) => /\.smp$/i.test(segment));
    if (smpIndex !== -1) {
      segments.splice(smpIndex, 1);
    }
    if (segments[0] === 'multicast') {
      this.setAttribute('multicast', '');
      segments.shift();
    }
    // nvr paths (generateRTSPURL()'s nvr branch above, and RtspClient.ts's
    // device="nvr" URI builder) lead with a literal `LiveChannel`/
    // `PlaybackChannel`/`BackupChannel` segment before the channel number —
    // unlike camera mode, where the channel is segments[0] with no prefix.
    // Without stripping it here, `Number('LiveChannel')` below is `NaN` and
    // the channel silently never gets set for any nvr-shaped `src` (fixed
    // 2026-08-26, alongside the `device` fix above — found by tracing the
    // exact path this repo's own src/server sessions produce,
    // `LiveChannel/<channel>/media.smp`, back through this parser).
    if (deviceType === 'nvr' && /^(?:Live|Playback|Backup)Channel$/i.test(segments[0] ?? '')) {
      segments.shift();
    }

    const channelSegment = segments[0];
    if (channelSegment !== undefined) {
      // The path's channel is the 0-based wire value generateRTSPURL()
      // embeds (see RtspClient.ts's device="nvr" URI-builder comment) —
      // the `channel` *attribute* is 1-based, so convert back.
      const channelWire = Number(channelSegment);
      if (!Number.isNaN(channelWire)) this.setAttribute('channel', String(channelWire + 1));
    }

    // Legacy path-embedded `key=value` pseudo-params — originally nvr-only
    // (`generateRTSPURL()`'s nvr branch used to embed `/profile=H264`, or
    // with a session key a single `/session=X&start=Y&profile=Z`-shaped
    // segment, instead of a real `?query` string; fixed 2026-08-26, see
    // that method's own entry below). Still accepted here so a `src`
    // written in that old style (hand-typed, bookmarked, or — the case that
    // widened this to camera mode too, 2026-09-03 — a camera recording
    // `src` with trailing `device=`/`gmt=`/`mode=` pairs after `play.smp`,
    // e.g. `.../play.smp/device=camera/gmt=9/mode=playback`) keeps working.
    // Every remaining path segment after the channel is scanned for
    // `&`-joined `key=value` pairs and routed through the exact same
    // knownAttributes/session/start/end/overlap handling as the real
    // `?query` loop above. A segment that's just a resource-type suffix
    // (`media.smp`/`play.smp`/`backup.smp`) would already have been removed
    // by the `.smp` search above; the defensive `continue` below only
    // guards a shape this parser doesn't otherwise produce. Never overrides
    // a key the real `?query` string already supplied this parse
    // (`queryProvidedKeys`) — a legacy path fragment is a best-effort
    // fallback guess, not authoritative over an explicit `?query` value —
    // and, once applied, adds its own key to `queryProvidedKeys` too, so a
    // key explicitly given *this* way (e.g. `mode=playback`) still counts
    // as "already provided" for the camera-mode recording-shape block below
    // (which otherwise infers `mode` on its own from the `play.smp` shape):
    // no `mode=` anywhere at all still defaults to `live` (this element's
    // ordinary baseline, untouched); an explicit `mode=` — from either
    // source — always wins over that inference.
    for (const legacySegment of segments.slice(1)) {
      if (/\.smp$/i.test(legacySegment)) continue;
      for (const pair of legacySegment.split('&')) {
        const eq = pair.indexOf('=');
        if (eq === -1) continue;
        const legacyKey = pair.slice(0, eq).toLowerCase();
        const legacyValue = pair.slice(eq + 1);
        if (queryProvidedKeys.has(legacyKey)) continue;
        switch (legacyKey) {
          case 'session':
          case 'sessionkey':
            this.sessionKey = legacyValue;
            break;
          case 'start':
          case 'start_time':
          case 'start-time':
          case 'starttime':
            this.startTime = normalizeStartEndInput(legacyValue);
            break;
          case 'end':
          case 'end_time':
          case 'end-time':
          case 'endtime':
            this.endTime = normalizeStartEndInput(legacyValue);
            break;
          case 'overlap':
          case 'overlappedid':
          case 'overlapped-id':
            this.overlappedId = legacyValue;
            break;
          default:
            if (knownAttributes.has(legacyKey)) this.setAttribute(legacyKey, legacyValue);
            break;
        }
        queryProvidedKeys.add(legacyKey);
      }
    }

    if (deviceType === 'camera') {
      const profileSegment = segments[1];
      // Infer `mode = 'playback'` from the literal `recording` path segment
      // (restored 2026-09-03, same day it was removed — the filename-based
      // version of this inference was removed at the user's request, but a
      // `src` with no explicit `mode=` anywhere still needs *some* signal,
      // and the very first reported bug URL — `.../recording/{start}-
      // {end}/OverlappedID=0/play.smp`, no `mode=` — regressed without one;
      // see MEMORY.md for the full back-and-forth) — but ONLY as an *input*
      // to `mode`, never as the gate itself: an explicit `mode=` (real
      // `?query` or legacy path-embedded, both handled by the scan above,
      // both already applied by this point) always wins over this
      // inference, via the same `queryProvidedKeys` check. `'recording'` is
      // shared by both the `playback` and `backup` shapes
      // (`generateRTSPURL()`'s camera branch writes that same literal
      // segment for both `info.media.type` values), but that ambiguity
      // doesn't matter here: `play()` — the method `applySrcAttribute()`
      // calls to reconnect — has no `'backup'` `info.media.type` path of
      // its own (only the separate `backup()` method does), so `'playback'`
      // is the only sensible inferred value regardless.
      if (profileSegment === 'recording' && !queryProvidedKeys.has('mode')) {
        this.setAttribute('mode', 'playback');
      }
      // The block below is gated on the resulting `mode`, not on
      // `profileSegment`/any filename directly — symmetric with
      // `generateRTSPURL()`'s own camera branch, which dispatches on
      // `info.media.type` (`mode`'s underlying source) to decide *what to
      // write*.
      if (this.mode === 'playback') {
        // Playback shape: `{channel}/recording/{start}[-{end}]/OverlappedID={id}/play.smp` —
        // exactly what generateRTSPURL()'s own camera `playback` branch produces, and (with an
        // explicit `mode=playback`) what a pasted playback `src` needs to resolve `start`/`end`/
        // `OverlappedID` from instead of misreading `profileSegment` ('recording') as
        // `profile = 'recording'` — the original form of this bug, reported live 2026-09-03. The
        // start/end/OverlappedID segments parsed below are themselves only one possible source —
        // an explicit `start=`/`end=`/`overlappedid=` pair (path-embedded or `?query`, via the
        // scan above) already applied its own value and is left alone here (`queryProvidedKeys`).

        // Mirrors `mode` onto `info.media.type` immediately (requested directly, 2026-09-03) rather
        // than leaving it to `play()`'s own `this.info.media.type = 'playback'` (in its
        // `playType !== LIVE/INSTANTPLAYBACK` branch) to catch up later — `generateRTSPURL()`'s
        // camera branch reads `info.media.type` directly, not `mode`/`playType`, so anything that
        // calls it (or otherwise inspects `info.media.type`) between this parse finishing and
        // `play()` actually running would still see the stale value from this element's *previous*
        // connection without this.
        this.info.media.type = 'playback';

        const rangeSegment = segments[2];
        const rangeMatch = rangeSegment !== undefined ? /^(\d{14})(?:-(\d{14}))?$/.exec(rangeSegment) : null;
        if (rangeMatch !== null) {
          // `startTime`/`endTime`'s own setters already convert a naive (no
          // `Z`/offset) ISO string from GMT-zone local wall clock to true UTC
          // (`normalizeTimeInputToUtcIso()`) — exactly the inverse of the
          // `+ GMT*3600*1000` shift `generateRTSPURL()` applied to produce
          // this same compact digit string. Just re-punctuate the digits
          // into that naive-ISO shape and let the existing setter do the
          // GMT math, instead of duplicating it here.
          if (!START_QUERY_KEYS.some((key) => queryProvidedKeys.has(key))) this.startTime = formatCompactTimestampAsNaiveIso(rangeMatch[1]);
          if (rangeMatch[2] !== undefined && !END_QUERY_KEYS.some((key) => queryProvidedKeys.has(key))) this.endTime = formatCompactTimestampAsNaiveIso(rangeMatch[2]);
        }

        const overlapSegment = segments[3];
        const overlapMatch = overlapSegment !== undefined ? /^OverlappedID=(.*)$/i.exec(overlapSegment) : null;
        if (overlapMatch !== null && !OVERLAP_QUERY_KEYS.some((key) => queryProvidedKeys.has(key))) {
          this.overlappedId = overlapMatch[1];
        }
      } else if (profileSegment !== undefined) {
        const profileNumberMatch = /^profile(\d+)$/i.exec(profileSegment);
        if (profileNumberMatch !== null) {
          this.setAttribute('profile_number', profileNumberMatch[1]);
        } else {
          this.setAttribute('profile', profileSegment);
        }
      }
    }

    // Setting `src` — in markup or dynamically — is an explicit request to
    // connect to that stream, not just a bundle of attributes to sit there
    // unused. Two cases:
    // - Not connected to the DOM yet (e.g. `src` was on the initial tag,
    //   so this can fire *before* connectedCallback has even run — this
    //   method can't safely call play() itself yet here, since play()
    //   depends on DOM state connectedCallback sets up). Setting
    //   `_autoplay` reuses updateRendering()'s existing autoplay gate,
    //   which runs later in connectedCallback once everything's ready.
    // - Already connected (a live `src` swap — reconnecting to a
    //   different camera/channel): reconnect immediately. stop() throws
    //   if nothing's playing yet, so only call it when there's actually a
    //   player to stop; both calls are try/caught since a mid-parse src
    //   (e.g. missing password, no matching video codec) shouldn't throw
    //   out of an attribute reaction — see the errors this can throw at
    //   play()'s own precondition checks.
    this._autoplay = true;
    if (this.isConnected) {
      try {
        if (this.player !== undefined && this.player !== null) {
          this.stop();
        }
        this.play();
      } catch (error) {
        console.error('RTSPOverWebSocket: failed to connect after src change', error);
      }
    }
  }

  private generateRTSPURL(): string {
    let playType = '';
    let strStart: string | undefined;
    let strEnd: string | undefined;
    let strRtspURL = '';

    if (this._deviceType === 'camera') {
      if (this.info.media.type !== null && this.info.media.type !== undefined) {
        playType = this.info.media.type === 'live' ? '' : 'recording';
      }

      if (typeof this._channel !== 'undefined' && this._channel !== null && !isNaN(this._channel)) {
        strRtspURL += Number(this._channel) + '/';
      }

      if (this.info.media.type === 'live') {
        if (this._multicast === true) {
          strRtspURL += 'multicast/';
        }

        if (this._profile && this._profile_number) {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0406'),
            place: 'RTSPOverWebSocket.ts:1054',
            message: 'profile information is duplicated, you have to use only single attribute from both.'
          });
        }

        if (this._profile !== null && this._profile !== undefined) {
          strRtspURL += this._profile;
        } else if (this._profile_number !== null && this._profile_number !== undefined) {
          strRtspURL += 'profile' + this._profile_number;
        } else {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0406'),
            place: 'RTSPOverWebSocket.ts:1054',
            message: 'profile information is empty, you have to check profile attribute or profile_number attribute.'
          });
        }

        if (!this._android) {
          strRtspURL += '/media.smp';
        }
      } else if (this.info.media.type === 'playback') {
        console.log('[generateRTSPURL] camera playback times:', { startTime: this.startTime, endTime: this.endTime, seekingTime: this.seekingTime });
        strRtspURL += playType + '/';

        // `_useIso` removed (see MEMORY.md) -- its `true` branch here was
        // a literal `// TODO: camera iso time style generate (legacy:
        // unimplemented)` no-op, meaning checking it produced a URL with
        // no start/end embedded in the path at all. Always use the real
        // implementation that used to be the `false` branch.
        //
        // `startTime`/`seekingTime`/`endTime` are now unconditionally
        // normalized to true UTC at the setter (see MEMORY.md) -- unlike
        // before, they no longer arrive pre-shifted to local wall clock, so
        // this camera branch (which needs local-wall-clock digits for the
        // camera's own `samsung-replay-timezone` RTSP extension) now shifts
        // them forward by `GMT` itself before stripping punctuation,
        // matching what `_localTimestamp` (below) has always done.
        //
        // Real bug fix (found live, 2026-09-02, immediately after the
        // `_currentTimestamp` -> `_localTimestamp` fix above shipped): a
        // *fresh* Play (no prior playback yet, so `_localTimestamp` -- only
        // ever populated by a live `'timestamp'` event -- is still `null`)
        // fell through both branches entirely, leaving `strStart` `undefined`
        // and the URL missing its start segment outright (confirmed live:
        // `.../recording/-20260902090643/OverlappedID=0/play.smp`, no digits
        // before the `-`). The old `_currentTimestamp`-based code never hit
        // this, because the `startTime` setter always mirrors into
        // `_currentTimestamp` immediately, with no live stream required.
        // `startTime` (now true UTC, like `_currentTimestamp` always was)
        // restores that fresh-play fallback, kept lower priority than
        // `_localTimestamp` so an already-flowing stream's *current* position
        // (not the original search start) is what pause/resume/speed
        // changes reuse.
        if (this._localTimestamp !== null && this._localTimestamp !== undefined) {
          strStart = (this._localTimestamp.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
        } else if (this.startTime !== null && this.startTime !== undefined) {
          const localStartTime = new Date(new Date(this.startTime).getTime() + this.GMT * 3600 * 1000).toISOString();
          strStart = (localStartTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
        }
        if (this.seekingTime !== null && this.seekingTime !== undefined) {
          const localSeekingTime = new Date(new Date(this.seekingTime).getTime() + this.GMT * 3600 * 1000).toISOString();
          strStart = (localSeekingTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
        }
        if (this.endTime !== null && this.endTime !== undefined) {
          const localEndTime = new Date(new Date(this.endTime).getTime() + this.GMT * 3600 * 1000).toISOString();
          strEnd = (localEndTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
        }
        if (strStart !== undefined) {
          strRtspURL += strStart;
        }
        if (strEnd !== undefined) {
          strRtspURL += '-' + strEnd;
        }
        strRtspURL += '/';
        if (this.overlappedId !== null && this.overlappedId !== undefined) {
          strRtspURL += 'OverlappedID=' + this.overlappedId + '/';
        }

        strRtspURL += 'play.smp';
      } else if (this.info.media.type === 'backup') {
        strRtspURL += playType + '/';

        // `_useIso` removed (see MEMORY.md) -- its `true` branch here was
        // a literal `// TODO: camera iso time style generate (legacy:
        // unimplemented)` no-op, meaning checking it produced a URL with
        // no start/end embedded in the path at all. Always use the real
        // implementation that used to be the `false` branch.
        //
        // `startTime`/`seekingTime`/`endTime` are now unconditionally
        // normalized to true UTC at the setter (see MEMORY.md) -- shift
        // forward by `GMT` before stripping punctuation, matching the
        // camera playback branch above.
        if (this.startTime !== null && this.startTime !== undefined) {
          const localStartTime = new Date(new Date(this.startTime).getTime() + this.GMT * 3600 * 1000).toISOString();
          strStart = (localStartTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
        }
        if (this.seekingTime !== null && this.seekingTime !== undefined) {
          const localSeekingTime = new Date(new Date(this.seekingTime).getTime() + this.GMT * 3600 * 1000).toISOString();
          strStart = (localSeekingTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
        }
        if (this.endTime !== null && this.endTime !== undefined) {
          const localEndTime = new Date(new Date(this.endTime).getTime() + this.GMT * 3600 * 1000).toISOString();
          strEnd = (localEndTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
        }
        if (strStart !== undefined) {
          strRtspURL += strStart;
        }
        if (strEnd !== undefined) {
          strRtspURL += '-' + strEnd;
        }
        strRtspURL += '/';
        if (this.overlappedId !== null && this.overlappedId !== undefined) {
          strRtspURL += 'OverlappedID=' + this.overlappedId + '/';
        }

        strRtspURL += 'backup.smp';
      } else {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x0906'),
          place: 'RTSPOverWebSocket.ts:632',
          message: 'Invalidate play mode: [' + this.info.media.type + ']'
        });
      }
    } else if (this._deviceType === 'nvr') {
      if (this.info.media.type !== null && this.info.media.type !== undefined) {
        // Legacy bug preserved: the `' live'` case (leading space typo) can
        // never match `this.info.media.type.toLowerCase()`'s real value
        // `'live'` — this switch always falls to `default`.
        switch (this.info.media.type.toLowerCase()) {
          case ' live':
            playType = 'LiveChannel';
            break;
          case 'playback':
            playType = 'PlaybackChannel';
            break;
          case 'backup':
            playType = 'BackupChannel';
            break;
          default:
            playType = 'LiveChannel';
            break;
        }
      }

      strRtspURL = playType + '/';

      if (typeof this._channel !== 'undefined' && this._channel !== null) {
        strRtspURL += this._channel;
        if (!this._android) {
          strRtspURL += '/media.smp';
        }
      } else {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x0408'),
          place: 'RTSPOverWebSocket.ts:1093',
          message: 'channel attribute is empty for nvr device type'
        });
      }

      // Everything below is collected as real `key=value` query-string
      // entries and joined with exactly one `?`/`&` at the end (fixed
      // 2026-08-26), instead of the previous approach of gluing each piece
      // directly onto the path string with `/`/`&` chosen ad hoc per field
      // (`/session=`, then `&start=`/`&end=`/... only *if* a session key had
      // already opened the chain, else nothing — the exact bug that made
      // `applySrcAttribute()` unable to tell `device`/`profile`/etc. apart
      // from the path at all, since none of this was ever real
      // `URLSearchParams`-parseable syntax). `device=<nvr|camera>` is added
      // explicitly so a self-generated `src` is always unambiguous when
      // re-parsed — no longer relies on the reader guessing 'camera' by
      // default (see `applySrcAttribute()`'s own comment on that default).
      // A real device/server may or may not honor a `?`-based query string
      // the way this legacy path-embedded scheme was originally written for
      // — this is a deliberate, requested protocol-format change, not a
      // cosmetic one (`generateRTSPURL()`'s return value is the literal
      // outgoing RTSP request URI, not just a display string — see
      // `RtspClient.ts`'s `_request(cmd, requestInfo.url, ...)`).
      const queryParams: string[] = ['device=' + (this._deviceType as string)];
      if (this._sessionKey) {
        queryParams.push('session=' + this._sessionKey);
      } else {
        console.warn('If you do not use session key, you could not play more 10 channel.');
      }

      if (this.info.media.type.toLowerCase() === 'playback' || this.info.media.type.toLowerCase() === 'backup') {
        if (this.info.media.type.toLowerCase() === 'playback') {
          console.log('[generateRTSPURL] nvr playback times:', { startTime: this.startTime, endTime: this.endTime, seekingTime: this.seekingTime });
        }
        if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
          if (this.startTime !== null || this.endTime !== null || this.overlappedId !== null) {
            // Dead code removed here, confirmed correct as-is (found live,
            // reviewed with the user, 2026-09-02): a `const timezone =
            // this.GMT * 3600 * 1000;` was computed and then explicitly
            // discarded (`void timezone;`), left over from an earlier fix to
            // a real double-GMT-application bug -- `startTime`/`endTime`
            // digits already represent the intended wall-clock instant (the
            // same convention `seekingTime` uses elsewhere in this class),
            // so no further GMT shift belongs here; applying `timezone`
            // would have reintroduced that bug. Nothing to compute.
            if (typeof this.startTime !== 'undefined' && this.startTime !== null) {
              strStart = (new Date(new Date(this.startTime).getTime()).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
            } else {
              throw new RTSPOverWebSocketError({
                channelId: this.channel,
                elementId: this.getAttribute('id') ?? undefined,
                errorCode: fromHex('0x0413'),
                place: 'RTSPOverWebSocket.ts:generateRTSPURL()',
                message: 'The start time is required for the playback function.'
              });
            }
            if (typeof this.endTime !== 'undefined' && this.endTime !== null) {
              strEnd = (new Date(new Date(this.endTime).getTime()).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
            }
          }
        } else {
          // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md)
          // -- reaching here means something upstream left it
          // unset/cleared.
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:generateRTSPURL()',
            message: 'GMT is required but not set'
          });
        }
        if (typeof strStart !== 'undefined' && strStart !== null) {
          queryParams.push('start=' + strStart);
        }
        if (typeof strEnd !== 'undefined' && strEnd !== null) {
          queryParams.push('end=' + strEnd);
        }
        if (this.overlappedId !== null && this.overlappedId !== undefined) {
          queryParams.push('overlap=' + this.overlappedId);
        }

        if (typeof this._bestshotFilter !== 'undefined' && this._bestshotFilter !== null) {
          queryParams.push('BestshotFilter=' + Object.keys(RTSPOverWebSocketBestshotFilter)[this._bestshotFilter]);
          this.bestshot = true;
        } else {
          this.bestshot = false;
        }

        if (typeof this._usesubstream !== 'undefined' && this._usesubstream !== null && this._usesubstream) {
          queryParams.push('substream');
        }
      } else {
        if (this._profile_number !== null && this._profile_number !== undefined) {
          queryParams.push('profile=' + this._profile_number);
        } else if (this._profile !== null && this._profile !== undefined) {
          queryParams.push('profile=' + this._profile);
        } else if (typeof this._profileUsage !== 'undefined' && this._profileUsage !== null) {
          queryParams.push('ProfileUsage=' + this._profileUsage);
        } else {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0406'),
            place: 'RTSPOverWebSocket.ts:1054',
            message: 'profile information is empty.'
          });
        }

        if (typeof this._camChannel !== 'undefined' && this._camChannel !== null) {
          queryParams.push('camchannel=' + this._camChannel);
        }
        if (typeof this._codec !== 'undefined' && this._codec !== null) {
          queryParams.push('codec=' + this._codec);
        }
        if (typeof this._limitWidth !== 'undefined' && this._limitWidth !== null) {
          queryParams.push('limitWidth=' + this._limitWidth);
        }
        if (typeof this._limitHeight !== 'undefined' && this._limitHeight !== null) {
          queryParams.push('limitHeight=' + this._limitHeight);
        }
      }

      if (this._iframe) {
        queryParams.push('iframe');
      }

      strRtspURL += '?' + queryParams.join('&');
    } else {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0404'),
        place: 'RTSPOverWebSocket.ts:1174',
        message: 'device attribute is not define.'
      });
    }

    // Reflect the just-built URL back onto this element's own `src`
    // attribute, so `element.src`/`getAttribute('src')` always shows the
    // currently-active connection URL — guarded by `_reflectingSrc` so
    // this doesn't loop back through attributeChangedCallback's 'src' case
    // into applySrcAttribute() and re-run every derived setAttribute()
    // call (and re-dispatch every 'change*' event) each time a URL is
    // generated, which happens on every play()/resume()/pause()/seek()/
    // etc, not just on real external changes to `src`. Also dispatched as
    // its own event for callers who'd rather not set up a MutationObserver
    // just to react to it.
    const fullUrl = this.buildAbsoluteRTSPURL(strRtspURL);
    this._reflectingSrc = true;
    try {
      this.setAttribute('src', fullUrl);
    } finally {
      this._reflectingSrc = false;
    }
    this.dispatch('generatertspurl', { url: fullUrl });

    return strRtspURL;
  }

  /** Assembles the absolute `rtsp://[user[:pass]@]host[:port]/{path}` URL
   * for display/observation (see generateRTSPURL()'s 'generatertspurl'
   * dispatch) from the path generateRTSPURL() itself returns plus this
   * element's own connection attributes — generateRTSPURL() only ever
   * returns the path portion (it's handed to the underlying RTSP-over-
   * WebSocket client separately from host/port/credentials), so this is
   * the only place those get joined back into one full URL string. */
  private buildAbsoluteRTSPURL(pathPart: string): string {
    let authority = '';
    // A SUNAPI-authenticated session answers the RTSP digest challenge out
    // of band (see RtspClient.ts's `sunapiClient` branch, which is only
    // reachable when `this.pw` is empty) — this URL is purely for display/
    // observation (reflected onto `src`, dispatched via 'generatertspurl'),
    // so it should never expose a plaintext username/password once a
    // sunapiClient is attached, whether or not those properties still
    // happen to be set on the element.
    if (this.sunapiClient === null && this.username !== null && this.username !== '') {
      authority += encodeURIComponent(this.username);
      if (this.password !== null && this.password !== '') {
        authority += ':' + encodeURIComponent(this.password);
      }
      authority += '@';
    }
    authority += this.hostname ?? '';
    if (this.port !== null && this.port !== '') {
      authority += ':' + this.port;
    }
    return 'rtsp://' + authority + '/' + pathPart;
  }

  stop(): void {
    this._suspended = false;
    this.cancelReconnect();
    if (this.onvifFrameTimer !== null) clearTimeout(this.onvifFrameTimer);
    this.onvifFrameTimer = null;
    if (!this._withErrorStop) this.reconnectPolicy.reset();
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:897',
        message: 'player object is not exist'
      });
    }

    if (this._source === null || this._source === undefined) {
      this.info.media.requestInfo.url = this.generateRTSPURL();
    }
    this.info.media.requestInfo.cmd = 'close';
    this.info.media.supportCovertAndOff = false;

    if (!this._withErrorStop) {
      this._localTimestamp = null;
      this._retryFlag = false;

      if (this.info.media.type.toLowerCase() === 'playback') {
        this._playSpeed = RTSPOverWebSocketPlaySpeed.speed_1x;
        this.info.media.requestInfo.scale = this._playSpeed.value;
      }
    } else {
      this._withErrorStop = false;
    }

    this.player.control(this.info);
    this._readyState = RTSPOverWebSocketPlayState.STOPPED;
    this._timestampsSuspended = true; // issue #7
    // Hide any ONVIF overlay left over from the just-stopped session --
    // `this.onvifLastFrame` isn't cleared, so without this a stale bounding
    // box would keep showing (or instantly reappear if the "ONVIF Event"
    // toggle is flipped) even though nothing is playing anymore. Requested
    // directly by the user.
    this.onvifOverlay?.setVisible(false);
    // Same reasoning for the Temperature group's Min/Max dots --
    // `this.onvifTemperatureReadingsByItemId` isn't cleared either.
    this.onvifOverlay?.setTemperatureVisible(false);
    // Same reasoning for the Temperature Difference banner -- plus canceling
    // any pending auto-expiry timers (see `mergeTemperatureDifferenceEvents()`'s
    // own doc comment), so a timer scheduled by this now-stopped session
    // can't fire later against it.
    this.onvifOverlay?.setDifferenceVisible(false);
    this.clearTemperatureDifferenceExpiryTimers();
    // Same reasoning for the Motion Detection border/labels --
    // `this.onvifActiveMotionDetectionWindows` isn't cleared either.
    this.onvifOverlay?.setMotionDetectionVisible(false);
    // Same reasoning for the Temperature ROI boxes (REQ-PLY-134/135) --
    // `this.temperatureRoiCatalog`/`this.onvifTemperatureAlarmStatesByAreaName`
    // aren't cleared either.
    this.onvifOverlay?.setTemperatureRoiVisible(false);
    // Same reasoning for the Fire Detection labels (REQ-PLY-141) --
    // `this.onvifActiveFireDetectionRuleNames` isn't cleared either.
    this.onvifOverlay?.setFireDetectionVisible(false);
    // Same reasoning for Digital Input/Relay/Audio Detection labels
    // (REQ-PLY-142) -- `this.onvifActiveDigitalInputIds`/
    // `this.onvifActiveRelayTokens`/`this.onvifActiveAudioDetectionTokens`
    // aren't cleared either.
    this.onvifOverlay?.setDigitalInputVisible(false);
    this.onvifOverlay?.setRelayVisible(false);
    this.onvifOverlay?.setAudioDetectionVisible(false);
    // REQ-PLY-145: unlike every `setXVisible(false)` call above (each still
    // drives its own dedicated container's `hidden`, hiding stale content
    // with no further render needed), Motion Detection/Fire Detection/
    // Digital Input/Relay/Audio Detection now all share ONE bottom label row
    // computed fresh from these five flags on every `render()` call -- with
    // no container of its own to force-hide, the five `setXVisible(false)`
    // calls just above are inert until the shared row is actually
    // recomputed. Without this, a previously-shown label (e.g. "Motion
    // Detection 1") would keep rendering after `stop()`, unlike every other
    // overlay surface, which was the exact scenario `MEMORY.md`'s "ONVIF
    // Event"/"Coordinate"/"Difference" switch-reset entries (REQ-PLY-129)
    // already fixed once for the pre-merge, per-type containers.
    this.renderOnvifOverlay();
    // Real bug, reported directly by the user: the two calls above hide the
    // overlays but never touched `temperatureCoordinateSwitch`/
    // `temperatureDifferenceSwitch` themselves -- same class of bug
    // REQ-PLY-125 already found and fixed for the "Onvif Event" group's own
    // "Smoke"/"Early Fire Detection" switches (see that entry's own
    // comment), just not yet applied here when this feature first shipped.
    // Without this, a switch left "On" before a `stop()` (any reconnect,
    // channel change, or even a full page reload against a still-connected
    // session) kept showing "On" after the video stopped even though the
    // overlay was now force-hidden -- and since the capability flag itself
    // typically stays `true` across a same-channel reconnect (so the
    // `temperatureDetection`/`temperatureDifference` setters' own
    // capability-*loss* cleanup, see those setters' comments, never fires
    // either), nothing else would ever reset the switch back to a state
    // that matches reality: the switch kept reading "On" indefinitely while
    // the banner/dots stayed hidden, with no `onChange` firing to fix it
    // since the user never actually re-clicked a switch that visually
    // already said "On". `setValue()` doesn't fire `onChange` (see
    // `Switch.ts`'s own doc comment), so this doesn't loop back into
    // `setVisible`/`setTemperatureVisible`/`setDifferenceVisible` a second,
    // redundant time -- all three were already just called above. Also
    // applies to the "ONVIF Event" toggle itself (`onvifOverlaySwitch`),
    // same bug, not just the two Temperature group switches -- REQ-PLY-125's
    // own comment explicitly called this out as a *known, unfixed* contrast
    // at the time ("unlike REQ-PLY-115/119's own stop() handling... which
    // hides the overlay but leaves those switches showing whatever they
    // last were"); fixed here for all three switches together now that a
    // real report confirmed the practical impact.
    this.onvifOverlaySwitch?.setValue(false);
    this.temperatureCoordinateSwitch?.setValue(false);
    this.temperatureDifferenceSwitch?.setValue(false);
    // Same reasoning as the three switches above -- REQ-PLY-131, not gated
    // by `earlyFireDetection`, so this needs its own explicit reset here
    // rather than piggybacking on `stopEarlyFireDetection()` below.
    this.motionDetectionSwitch?.setValue(false);
    // Same reasoning -- REQ-PLY-134/135, not gated by `earlyFireDetection`
    // either.
    this.temperatureRoiSwitch?.setValue(false);
    // Same reasoning -- REQ-PLY-141, not gated by `earlyFireDetection` either
    // (and deliberately not capability-gated at all, unlike Motion
    // Detection's own `_motionDetection` flag -- see
    // `applyOnvifEventMenuStructure()`'s own comment).
    this.fireDetectionSwitch?.setValue(false);
    // Same reasoning -- REQ-PLY-142, not gated by `earlyFireDetection`
    // either, same not-capability-gated shape as "Fire Detection" above.
    this.digitalInputSwitch?.setValue(false);
    this.relaySwitch?.setValue(false);
    this.audioDetectionSwitch?.setValue(false);
    this.stopEarlyFireDetection();
  }

  /** REQ-PLY-125, requested directly by the user, then extended into its own
   *  public method (rather than inlined in `stop()` only) after a real
   *  follow-up report: `/stw-cgi/eventsources.cgi?msubmenu=earlyfiredetection&
   *  action=check` kept firing after playback stopped, because `stop()` alone
   *  only covers the RTSP-stream lifecycle, not the SUNAPI *connection*
   *  lifecycle the check-poll actually belongs to -- turning SUNAPI off (or
   *  reconnecting to a different device) via the consuming page's own
   *  `#use_sunapi_client_checkbox` never called `stop()` at all, so the poll
   *  (running on the consuming page's own `SunapiManager` instance, see
   *  `MEMORY.md`'s architectural note on why) survived past both events. This
   *  method is now the one place that fully tears the feature down; the
   *  consuming page's `on_change_use_sunapi_client()` calls it directly (not
   *  through `stop()`, which would also unintentionally kill actual video
   *  playback that has nothing to do with the SUNAPI toggle), and `stop()`
   *  itself just delegates here.
   *
   *  Unlike the three overlays above (whose context-menu switch is left
   *  showing On, only the overlay itself hides), the "Onvif Event" group's
   *  "Smoke"/"Early Fire Detection" rows MUST also reset their own switch
   *  back to Off -- `setValue()` only updates the switch's visual state, it
   *  does not fire `onChange` (see `Switch.ts`'s own doc comment), so this
   *  does what that `onChange` would have: hides the Early Fire Detection
   *  overlay (its own `earlyFireDetectionVisible` flag isn't touched by
   *  `setVisible(false)` above -- it's a fourth, independent container),
   *  drops the cached rule/reading data so a later re-show starts from a
   *  clean fetch, and dispatches 'earlyfiredetectionshow' so the consuming
   *  page's poll actually stops. Smoke reuses `container`/`visible` (already
   *  hidden by `stop()`'s own `setVisible(false)` call above when called from
   *  there; harmless to call again from `on_change_use_sunapi_client()`,
   *  which doesn't otherwise touch `visible` at all), so it only needs its
   *  switch reset here. Idempotent -- safe to call even when nothing was ever
   *  shown (every step here is itself a no-op against already-off state). */
  stopEarlyFireDetection(): void {
    this.smokeSwitch?.setValue(false);
    this.fireSwitch?.setValue(false);
    this.earlyFireDetectionSwitch?.setValue(false);
    // REQ-PLY-128: Smoke/Fire no longer share the flat "ONVIF Event" toggle's
    // own `visible` flag (see `smokeVisible`/`fireVisible`'s own field
    // comment in `OnvifOverlay.ts`), so `stop()`'s own `setVisible(false)`
    // call above no longer hides them -- both need resetting here explicitly.
    this.onvifOverlay?.setSmokeVisible(false);
    this.onvifOverlay?.setFireVisible(false);
    this.onvifOverlay?.setEarlyFireDetectionVisible(false);
    this.earlyFireDetectionRuleCatalog = null;
    this.earlyFireDetectionReadingsByIndex = null;
    this.dispatch('earlyfiredetectionshow', { channel: this.channel, visible: false });
  }

  pause(): void {
    if (typeof this.player === 'undefined' || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:pause()',
        message: 'player object is not exist'
      });
    }

    if (this._playType === RTSPOverWebSocketPlayType.INSTANTPLAYBACK) {
      this.info.media.requestInfo.cmd = 'pause';
      this.info.media.type = 'instantplayback';
      this.player.control(this.info);
    } else {
      if (this.info.media.type === 'playback') {
        if (this._deviceType === 'camera') {
          // legacy: no-op (all logic commented out for camera devices)
        } else if (this._deviceType === 'nvr') {
          // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md)
          // -- split out of the compound condition this branch used to
          // check, so only a genuinely-unset `GMT` throws; `_localTimestamp`
          // being unset is a separate, still-legitimate fallback (unrelated
          // to this change) preserved below.
          if (typeof this.GMT === 'undefined' || this.GMT === null) {
            throw new RTSPOverWebSocketError({
              channelId: this.channel,
              elementId: this.getAttribute('id') ?? undefined,
              errorCode: fromHex('0x0414'),
              place: 'RTSPOverWebSocket.ts:pause()',
              message: 'GMT is required but not set'
            });
          }
          if (typeof this._localTimestamp !== 'undefined' && this._localTimestamp !== null) {
            const timezone = this.GMT * 3600 * 1000;
            this.info.media.requestInfo.rangeClock = (new Date(new Date(this._localTimestamp).getTime() - timezone).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
          } else {
            // `_useIso` removed (see MEMORY.md) -- always use the shape
            // that used to be the `true` branch (drop the fraction, keep
            // `Z`). The `.slice(0, 16)` here (vs `20` everywhere else) is a
            // separate, pre-existing inconsistency, preserved as-is.
            this.info.media.requestInfo.rangeClock = ((this.currentTimestamp as string).split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 16);
          }
        } else {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0404'),
            place: 'RTSPOverWebSocket.ts:pause()',
            message: 'device type is undefined'
          });
        }
      }

      if (this._readyState === RTSPOverWebSocketPlayState.PAUSED && this.player.getCurrentState() === 'Pause') {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x1004'),
          place: 'RTSPOverWebSocket.ts:pause()',
          message: 'This method could not operate on this play state. This rtsp-over-websocket element is not in the paused state.'
        });
      }

      if (this._source === null || this._source === undefined) {
        this.info.media.requestInfo.url = this.generateRTSPURL();
      }

      if (!this._useClockRange) {
        this.info.media.requestInfo.rangeClock = undefined;
      }
      this.info.media.needToImmediate = false;
      this.info.media.requestInfo.cmd = 'pause';

      console.log('[pause] request:', {
        deviceType: this._deviceType,
        GMT: this.GMT,
        currentTimestamp: this.currentTimestamp,
        localTimestamp: this._localTimestamp,
        useClockRange: this._useClockRange,
        rangeClock: this.info.media.requestInfo.rangeClock,
        url: this.info.media.requestInfo.url,
      });

      this.player.control(this.info);
    }
  }

  resume(): void {
    if (typeof this.player === 'undefined' || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:resume()',
        message: 'player object is not exist'
      });
    }

    if (this._playType === RTSPOverWebSocketPlayType.INSTANTPLAYBACK) {
      this.info.media.requestInfo.cmd = 'terminate';
      this.info.media.type = 'instantplayback';

      this.player.control(this.info);

      this.info.media.type = this._oldPlayType === RTSPOverWebSocketPlayType.PLAYBACK ? 'playback' : 'live';
      this._playType = this._oldPlayType;
    } else {
      if (this._readyState !== RTSPOverWebSocketPlayState.PAUSED && this.player.getCurrentState() !== 'Pause') {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x1004'),
          place: 'RTSPOverWebSocket.ts:resume()',
          message: 'This method could not operate on this play state. This rtsp-over-websocket element is not in the paused state.'
        });
      }
    }

    if (this.info.media.type.toLowerCase() === 'playback') {
      if (this._deviceType === 'camera') {
        // legacy: no-op (all logic commented out for camera devices)
      } else if (this._deviceType === 'nvr') {
        if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
          const timezone = this.GMT * 3600 * 1000;
          // `seekingTime` is now unconditionally normalized to true UTC at
          // the setter (see MEMORY.md) -- no more subtraction needed here.
          // `_localTimestamp` fallback is untouched (not one of the three
          // normalized properties).
          if (typeof this.seekingTime !== 'undefined' && this.seekingTime !== null) {
            this.info.media.requestInfo.rangeClock = (new Date(this.seekingTime).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
            this._seekingTime = null;
          } else {
            this.info.media.requestInfo.rangeClock = (new Date(new Date(this._localTimestamp as string).getTime() - timezone).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
          }
        } else {
          // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md)
          // -- reaching here means something upstream left it
          // unset/cleared.
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:resume()',
            message: 'GMT is required but not set'
          });
        }
      } else {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x0404'),
          place: 'RTSPOverWebSocket.ts:resume()',
          message: 'device type is undefined'
        });
      }
    }

    if (this._source === null || this._source === undefined) {
      this.info.media.requestInfo.url = this.generateRTSPURL();
    }

    if (!this._useClockRange) {
      this.info.media.requestInfo.rangeClock = undefined;
    }

    this.info.media.requestInfo.cmd = 'resume';
    this.info.media.needToImmediate = false;
    if (this.info.media.requestInfo.scale !== this._playSpeed.value) {
      this.info.media.requestInfo.scale = this._playSpeed.value;
    }

    console.log('[resume] request:', {
      deviceType: this._deviceType,
      GMT: this.GMT,
      currentTimestamp: this.currentTimestamp,
      localTimestamp: this._localTimestamp,
      seekingTime: this.seekingTime,
      useClockRange: this._useClockRange,
      rangeClock: this.info.media.requestInfo.rangeClock,
      url: this.info.media.requestInfo.url,
    });

    this.player.control(this.info);
  }

  /**
   * @deprecated since 2018.11.09 — use the `isplay` property instead. Always
   * throws (legacy behavior preserved exactly).
   */
  isPlay(): never {
    throw new RTSPOverWebSocketError({
      channelId: this.channel,
      elementId: this.getAttribute('id') ?? undefined,
      errorCode: fromHex('0x1006'),
      place: 'RTSPOverWebSocket.ts:isPlay()',
      message: 'This method or property was deprecated no more.You have to use the isplay property'
    });
  }

  /** @deprecated since 2018.11.09 — use the `sessionKey` property instead. */
  setSessionKey(sessionkey: string): void {
    this._sessionKey = sessionkey;
  }

  /** @deprecated since 2018.11.09 — use the `sunapiClient` property instead. */
  setSunapiClient(client: SunapiClientLike): void {
    this.sunapiClient = client;
    if (this.info.device.ClientIPAddress === '127.0.0.1') {
      this.getClientIp();
    }
  }

  unmute(): boolean {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:unmute',
        message: 'player object is not exist'
      });
    }

    this.info.media.requestInfo.cmd = 'audioIn';
    this.info.media.requestInfo.data = 'unmute';

    try {
      this.player.control(this.info);
    } catch (error) {
      const e = error as RTSPOverWebSocketError;
      throw new RTSPOverWebSocketError({ channelId: this.channel, elementId: this.getAttribute('id') ?? undefined, errorCode: e.errorCode, place: e.place, message: e.message });
    }

    this.dispatch('changemute', { status: this.ismute });
    return !this.ismute;
  }

  mute(): boolean {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:mute',
        message: 'player object is not exist'
      });
    }

    this.info.media.requestInfo.cmd = 'audioIn';
    this.info.media.requestInfo.data = 'mute';

    try {
      this.player.control(this.info);
    } catch (error) {
      const e = error as RTSPOverWebSocketError;
      throw new RTSPOverWebSocketError({ channelId: this.channel, elementId: this.getAttribute('id') ?? undefined, errorCode: e.errorCode, place: e.place, message: e.message });
    }

    this.dispatch('changemute', { status: this.ismute });
    return this.ismute;
  }

  getAudioVolume(): number {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:921',
        message: 'player object is not exist'
      });
    }
    return this.player.getAudioVolume();
  }

  setAudioVolume(volume: number): void {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:setAudioVolume',
        message: 'player object is not exist'
      });
    }

    if (!Number.isInteger(Number(volume))) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0413'),
        place: 'RTSPOverWebSocket.ts:setAudioVolume',
        message: 'invalid input parameter type, check your input parameter type, this value need to a range of value 0 ~ 5'
      });
    }

    if (Number(volume) < 0 || Number(volume) > 5) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0414'),
        place: 'RTSPOverWebSocket.ts:setAudioVolume',
        message: 'invalid input parameter, check your input parameter, this value need to a range of value 0 ~ 5'
      });
    }

    this.info.media.requestInfo.cmd = 'audioIn';
    this.info.media.requestInfo.data = Number(volume);

    this.dispatch('changevolume', { volume });

    this.player.control(this.info);
  }

  isMute(): boolean {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:921',
        message: 'player object is not exist'
      });
    }

    try {
      return this.player.isMute();
    } catch (error) {
      const e = error as RTSPOverWebSocketError;
      throw new RTSPOverWebSocketError({ channelId: this.channel, elementId: this.getAttribute('id') ?? undefined, errorCode: e.errorCode, place: e.place, message: e.message });
    }
  }

  speed(): void {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:921',
        message: 'player object is not exist'
      });
    }

    if (this.info.media.type.toLowerCase() === 'playback') {
      if (this._deviceType === 'camera') {
        this.info.media.requestInfo.rangeClock = ((this.currentTimestamp as string).split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/Z/gi, '').slice(0, 16);
        // Legacy bug preserved (typo): assigns to `.utl` instead of `.url` —
        // `StreamPlayerMediaInfo.requestInfo` has no real `url` update here,
        // so for camera devices `speed()` never actually refreshes the RTSP
        // URL despite computing one.
        (this.info.media.requestInfo as unknown as { utl?: string }).utl = this.generateRTSPURL();
      } else if (this._deviceType === 'nvr') {
        if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
          const timezone = this.GMT * 3600 * 1000;
          // `endTime` is now unconditionally normalized to true UTC at the
          // setter (see MEMORY.md) -- `coordinatedUniversalTime` removed,
          // this is always its former `true` shape. `_localTimestamp` is
          // untouched (not one of the three normalized properties); both
          // speed-sign branches computed it identically already.
          this.info.media.requestInfo.rangeClock = (new Date(new Date(this._localTimestamp as string).getTime() - timezone).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
          if (this.endTime !== undefined && this.endTime !== null) {
            this.info.media.requestInfo.rangeClock += '-' + (new Date(this.endTime).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
          } else {
            this.info.media.requestInfo.rangeClock += '-';
          }
        } else {
          // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md)
          // -- reaching here means something upstream left it
          // unset/cleared.
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:speed()',
            message: 'GMT is required but not set'
          });
        }
      } else {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x0404'),
          place: 'RTSPOverWebSocket.ts:983',
          message: 'device type is undefined'
        });
      }
    } else {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1001'),
        place: 'RTSPOverWebSocket.ts:1246',
        message: 'This function support only placyback mode.'
      });
    }

    this.info.media.type = 'playback';
    this.info.media.requestInfo.cmd = this._playSpeed.value < 0 ? 'seek' : 'speed';
    this.info.media.requestInfo.scale = this._playSpeed.value;
    this.info.media.needToImmediate = true;

    this.player.control(this.info);
  }

  forward(): void {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:921',
        message: 'player object is not exist'
      });
    }

    let isoTimeString: string | undefined;
    if (this.info.media.type.toLowerCase() === 'playback') {
      if (this.seekingTime !== null && this.seekingTime !== undefined) {
        const currentDateTime = new Date(this.seekingTime);
        isoTimeString = new Date(currentDateTime.getTime()).toISOString();
        this._seekingTime = null;
      } else {
        let currentDateTime: Date;
        if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
          currentDateTime = new Date(this._localTimestamp as string);
        } else {
          // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md)
          // -- reaching here means something upstream left it
          // unset/cleared.
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:forward()',
            message: 'GMT is required but not set'
          });
        }
        isoTimeString = new Date(currentDateTime.getTime() + 1000).toISOString();
      }

      if (this._deviceType === 'camera') {
        // legacy: no-op (all logic commented out — camera does not use
        // rangeClock on forward())
      } else if (this._deviceType === 'nvr') {
        if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
          const timezone = this.GMT * 3600 * 1000;
          // `seekingTime` is now unconditionally normalized to true UTC at
          // the setter (see MEMORY.md) -- no more subtraction needed here.
          // `_localTimestamp` fallback is untouched (not one of the three
          // normalized properties).
          if (typeof this.seekingTime !== 'undefined' && this.seekingTime !== null) {
            this.info.media.requestInfo.rangeClock = (new Date(this.seekingTime).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
            this._seekingTime = null;
          } else {
            this.info.media.requestInfo.rangeClock = (new Date(new Date(this._localTimestamp as string).getTime() - timezone + 1000).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
          }
        } else {
          // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md)
          // -- reaching here means something upstream left it
          // unset/cleared.
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:forward()',
            message: 'GMT is required but not set'
          });
        }
      } else {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x0404'),
          place: 'RTSPOverWebSocket.ts:983',
          message: 'device type is undefined'
        });
      }
    } else {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1001'),
        place: 'RTSPOverWebSocket.ts:forward()',
        message: 'This function support only placyback mode.'
      });
    }

    this.info.media.type = 'playback';
    this.info.media.needToImmediate = true;
    this.info.media.requestInfo.cmd = 'forward';
    if (this._deviceType === 'nvr') {
      this.info.media.requestInfo.scale = 0.0;
    }

    if (this._source === null || this._source === undefined) {
      this.info.media.requestInfo.url = this.generateRTSPURL();
    }

    console.log('[forward] request:', {
      deviceType: this._deviceType,
      currentTimestamp: this.currentTimestamp,
      localTimestamp: this._localTimestamp,
      isoTimeString,
      rangeClock: this.info.media.requestInfo.rangeClock,
      scale: this.info.media.requestInfo.scale,
      url: this.info.media.requestInfo.url,
    });

    this.player.control(this.info);
  }

  backward(): void {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:921',
        message: 'player object is not exist'
      });
    }

    let isoTimeString: string | undefined;
    if (this.info.media.type.toLowerCase() === 'playback') {
      if (this.seekingTime !== null && this.seekingTime !== undefined) {
        const currentDateTime = new Date(this.seekingTime);
        isoTimeString = new Date(currentDateTime.getTime()).toISOString();
        this._seekingTime = null;
      } else {
        const currentDateTime = new Date(this.currentTimestamp as string);
        isoTimeString = new Date(currentDateTime.getTime() - 1000).toISOString();
      }

      if (this._deviceType === 'camera') {
        // legacy: no-op (all logic commented out)
      } else if (this._deviceType === 'nvr') {
        if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
          const timezone = this.GMT * 3600 * 1000;
          // `seekingTime`/`endTime` are now unconditionally normalized to
          // true UTC at the setter (see MEMORY.md) -- no more subtraction
          // needed for `seekingTime`, and `coordinatedUniversalTime`
          // removed (`endTime` always takes its former `true` shape). The
          // `_localTimestamp` fallback below is untouched (not one of the
          // three normalized properties).
          if (typeof this.seekingTime !== 'undefined' && this.seekingTime !== null) {
            this.info.media.requestInfo.rangeClock = (new Date(this.seekingTime).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
            this._seekingTime = null;
          } else {
            this.info.media.requestInfo.rangeClock = (new Date(new Date(this._localTimestamp as string).getTime() - timezone - 1000).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
          }
          if (this.endTime !== undefined && this.endTime !== null) {
            this.info.media.requestInfo.rangeClock += '-' + (new Date(this.endTime).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
          } else {
            this.info.media.requestInfo.rangeClock += '-';
          }
        } else {
          // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md)
          // -- reaching here means something upstream left it
          // unset/cleared.
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x0414'),
            place: 'RTSPOverWebSocket.ts:backward()',
            message: 'GMT is required but not set'
          });
        }
      } else {
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x0404'),
          place: 'RTSPOverWebSocket.ts:983',
          message: 'device type is undefined'
        });
      }
    } else {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1001'),
        place: 'RTSPOverWebSocket.ts:forward()',
        message: 'This function support only placyback mode.'
      });
    }

    this.info.media.type = 'playback';
    this.info.media.needToImmediate = true;
    this.info.media.requestInfo.cmd = 'backward';
    if (this._deviceType === 'nvr') {
      this.info.media.requestInfo.scale = 0.0;
    }

    if (this._source === null || this._source === undefined) {
      this.info.media.requestInfo.url = this.generateRTSPURL();
    }

    console.log('[backward] request:', {
      deviceType: this._deviceType,
      currentTimestamp: this.currentTimestamp,
      localTimestamp: this._localTimestamp,
      isoTimeString,
      rangeClock: this.info.media.requestInfo.rangeClock,
      scale: this.info.media.requestInfo.scale,
      url: this.info.media.requestInfo.url,
    });

    this.player.control(this.info);
  }

  seeking(): void {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:seeking()',
        message: 'player object is not exist'
      });
    }

    if (typeof this.seekingTime === 'undefined' || this.seekingTime === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0413'),
        place: 'RTSPOverWebSocket.ts:seeking()',
        message: 'Invalid Parameter. The seeking() method needs to the seekingTime property. The seekingTime is initialized after one use.'
      });
    }

    // Real bug fix, found live (reported directly by the user: a
    // seemingly-unrelated *later* playback search used the wrong start
    // time -- a leftover position from an *earlier* forward()/backward()
    // test the evening before). `_seekingTime` used to only get cleared at
    // the very end of this method, after generateRTSPURL()/player.control()
    // had already run -- any exception thrown in between (a connection
    // drop, a reconnect race, any of the several throws this method and
    // generateRTSPURL() itself can hit) left it stuck at whatever value it
    // held, forever. generateRTSPURL()'s camera-playback branch prioritizes
    // `this.seekingTime` over `_currentTimestamp` whenever it's non-null --
    // so a stuck value from one interrupted seek kept silently overriding
    // every *subsequent, otherwise-correct* startTime/_currentTimestamp for
    // every future play()/resume()/seeking() call, indefinitely, with no
    // way to tell without reading source. try/finally guarantees this
    // resets on every path out of this method, success or failure.
    try {
      if (this._playType === RTSPOverWebSocketPlayType.INSTANTPLAYBACK) {
        this.info.media.requestInfo.cmd = 'seek';
        this.info.media.type = 'instantplayback';
        this.info.media.requestInfo.rangeClock = this.seekingTime;
        this.player.control(this.info);
        this.info.media.requestInfo.rangeClock = undefined;
      } else {
        if (this.info.media.type.toLowerCase() === 'playback') {
          if (this._deviceType === 'camera') {
            // Real bug fix (found live via a console trace, not a preserved
            // legacy no-op): this branch used to only update rangeClock when
            // the (since-removed, see MEMORY.md) `_useIso` flag was truthy,
            // which this app's caller never set -- rangeClock silently kept
            // whatever value speed()'s camera branch (line ~5285, which runs
            // first: playback.ts's onCustomTimeSeek sets playSpeed = '1'
            // immediately before seekingTime) had just written from the OLD
            // `currentTimestamp`, not the newly requested seek target. Every
            // drag-seek therefore sent `Range: clock=<current position>-`,
            // i.e. "resume where you already are", regardless of where the
            // marker was dropped. Always recomputing rangeClock from
            // `this.seekingTime` here fixes it unconditionally.
            //
            // Second fix, found immediately after the first landed: this used
            // to keep the trailing `Z` (`new Date(...).toISOString()`-style),
            // matching the NVR branch below and RFC 2326's `utc-time` grammar
            // ("...HHMMSS[.frac]Z"). But every OTHER place this codebase
            // builds a camera-bound clock/URL value for the *camera*'s own
            // proprietary `samsung-replay-timezone` RTSP extension --
            // generateRTSPURL()'s own `strStart`/`strEnd` a few hundred lines
            // up, and speed()'s camera branch -- strips `Z` (bare
            // `YYYYMMDDTHHMMSS`, no trailing zone marker), and only NVR's
            // `onvif-replay` extension keeps it. Sending the RFC-style
            // Z-suffixed form to a camera stopped playback outright on every
            // seek (reported live, immediately after the Z-suffixed version
            // shipped) -- camera devices apparently reject/ignore a Range
            // header in a format their own extension doesn't expect, rather
            // than degrading gracefully. Stripped to match the rest of the
            // camera code paths.
            //
            // Third fix: `seekingTime` is now unconditionally normalized to
            // true UTC at the setter (see MEMORY.md) -- unlike before, it no
            // longer arrives pre-shifted to local wall clock, so this shifts
            // it forward by `GMT` itself before stripping, matching
            // `generateRTSPURL()`'s camera branches.
            this.info.media.requestInfo.rangeClock = new Date(new Date(this.seekingTime).getTime() + this.GMT * 3600 * 1000).toISOString().replace(/-/g, '').replace(/:/gi, '').replace(/Z/gi, '').slice(0, 20);
          } else if (this._deviceType === 'nvr') {
            if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
              this.info.media.requestInfo.rangeClock = new Date(this.seekingTime).toISOString().replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
            } else {
              // `GMT` is unconditionally defaulted to `0` now (see
              // MEMORY.md) -- reaching here means something upstream left
              // it unset/cleared.
              throw new RTSPOverWebSocketError({
                channelId: this.channel,
                elementId: this.getAttribute('id') ?? undefined,
                errorCode: fromHex('0x0414'),
                place: 'RTSPOverWebSocket.ts:seeking()',
                message: 'GMT is required but not set'
              });
            }
          } else {
            throw new RTSPOverWebSocketError({
              channelId: this.channel,
              elementId: this.getAttribute('id') ?? undefined,
              errorCode: fromHex('0x0404'),
              place: 'RTSPOverWebSocket.ts:seeking()',
              message: 'device type is undefined'
            });
          }
        } else {
          throw new RTSPOverWebSocketError({
            channelId: this.channel,
            elementId: this.getAttribute('id') ?? undefined,
            errorCode: fromHex('0x1001'),
            place: 'RTSPOverWebSocket.ts:seeking()',
            message: 'This function support only playback mode.'
          });
        }

        this.info.media.type = 'playback';
        this.info.media.needToImmediate = false;
        this.info.media.requestInfo.cmd = 'seek';

        if (this._source === null || this._source === undefined) {
          this.info.media.requestInfo.url = this.generateRTSPURL();
        }

        this.player.control(this.info);
      }
    } finally {
      this._seekingTime = null;
    }
  }

  private overlayCapture: { filename: string | null } | null = null;
  private async captureWithOverlay(picture: Blob, filename: string | null): Promise<void> {
    let blob = picture;
    let overlay = false;
    try {
      const wrapper = this.rtspOverWebSocketWrapperElement!;
      blob = await drawOverPicture(picture, this.onvifOverlay?.visibleLayers ?? [], { width: wrapper.clientWidth, height: wrapper.clientHeight });
      overlay = true;
    } catch (error) {
      console.error('RTSPOverWebSocket: capture without the overlay', error);
    }
    if (filename !== null) saveAs(blob, filename + '.png');
    else this.dispatch('capture', { blob, overlay });
  }

  /** `overlay` (REQ-PLY-164): with the event boxes and labels that are shown. */
  capture(filename?: string, options: { overlay?: boolean } = {}): void {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:921',
        message: 'player object is not exist'
      });
    }

    if (filename !== undefined) {
      this._filename = filename;
    }

    // legacy: `info.device.channel` (distinct from `channelId`) is a
    // confirmed write-only field — grep across the entire legacy tree finds
    // zero read sites anywhere (only these three write sites in capture/
    // talk/backup); kept as a harmless dead write for observable-shape
    // fidelity rather than silently dropped.
    (this.info.device as unknown as { channel: number }).channel = this.channel;
    this.overlayCapture = options.overlay ? { filename: this._filename } : null;
    // Without a name the picture comes back here instead of being saved.
    this.info.device.captureName = options.overlay ? undefined : this._filename ?? undefined;
    this.info.media.requestInfo.cmd = 'capture';

    this.player.control(this.info);
    this._filename = null;
  }

  private isTalking = false;
  talk(flag: boolean): void {
    if (this.player === undefined || this.player === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:2611',
        message: 'player object is not exist'
      });
    }

    (this.info.device as unknown as { channel: number }).channel = this.channel;
    this.info.media.audioOutStatus = flag;

    this.isTalking = flag;
    this.info.media.requestInfo.cmd = 'audioOut';
    this.info.media.requestInfo.data = flag === true ? 'on' : 'off';

    this.player.control(this.info);
  }

  backup(flag: boolean): void {
    if (this._playType !== RTSPOverWebSocketPlayType.BACKUP && (this.player === undefined || this.player === null)) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:2691',
        message: 'player object is not exist'
      });
    }

    if (this._playType !== RTSPOverWebSocketPlayType.BACKUP && flag !== false && (this._filename === undefined || this._filename === null)) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1003'),
        place: 'RTSPOverWebSocket.ts:2701',
        message: 'The file name is not input for capture or backup.'
      });
    }

    if (this._playType === RTSPOverWebSocketPlayType.BACKUP) {
      if (flag === true) {
        this.startBackup();
      } else {
        this.endBackup();
      }
    } else {
      (this.info.device as unknown as { channel: number }).channel = this.channel;
      this.info.media.split = false;
      this.info.device.captureName = this._filename ?? undefined;
      // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md) --
      // always set, no fallback needed (there never was one here).
      (this.info.device as unknown as { gmt: number }).gmt = this.GMT;

      this.info.media.requestInfo.cmd = flag ? 'backupstart' : 'backupstop';
      (this.player as StreamPlayer).control(this.info);
    }
    this._filename = null;
  }

  startBackup(): void {
    this.info.media.type = 'backup';
    this.info.media.needToImmediate = false;
    this.info.media.boxsize = 1;
    this.info.media.split = true;
    this.info.device.captureName = this._filename ?? undefined;

    if (this.startTime === null || this.startTime === undefined) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0411'),
        place: 'RTSPOverWebSocket.ts:startBackup',
        message: 'The start time is empty'
      });
    }

    if (this.endTime === null || this.endTime === undefined) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0411'),
        place: 'RTSPOverWebSocket.ts:startBackup',
        message: 'The end time is empty'
      });
    }

    if (this._currentTimestamp === null || this._currentTimestamp === undefined) {
      this._currentTimestamp = this.startTime;
    }

    if (this._deviceType === 'camera') {
      // legacy: no-op (all logic commented out for camera devices)
    } else {
      if (typeof this.GMT !== 'undefined' && this.GMT !== null) {
        // `startTime`/`endTime` are now unconditionally normalized to true
        // UTC at the setter (see MEMORY.md) -- `coordinatedUniversalTime`
        // removed, this is always the correct (former `true`) shape.
        this.info.media.requestInfo.rangeClock = (new Date(this.startTime).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
        if (this.endTime !== undefined && this.endTime !== null) {
          this.info.media.requestInfo.rangeClock += '-' + (new Date(this.endTime).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
        } else {
          this.info.media.requestInfo.rangeClock += '-';
        }
      } else {
        // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md) --
        // reaching here means something upstream left it unset/cleared,
        // which is no longer a legitimate state for this method to
        // silently degrade for.
        throw new RTSPOverWebSocketError({
          channelId: this.channel,
          elementId: this.getAttribute('id') ?? undefined,
          errorCode: fromHex('0x0414'),
          place: 'RTSPOverWebSocket.ts:startBackup()',
          message: 'GMT is required but not set'
        });
      }
    }

    this.info.media.requestInfo.cmd = 'backup';

    this.info.callback.close = (...args: unknown[]) => this.onRTSPOverWebSocketClose(args[0]);
    this.info.callback.error = (event: unknown) => this.onRTSPOverWebSocketError(event as RTSPOverWebSocketErrorEventLike);
    this.info.callback.status = (...args: unknown[]) => this.onRTSPOverWebSocketStatus(args[0]);
    this.info.callback.vmode = (...args: unknown[]) => this.onRTSPOverWebSocketVideoMode(args[0] as RTSPOverWebSocketVideoModeEvent);

    if (this._username === null || this._username === undefined) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0402'),
        place: 'RTSPOverWebSocket.ts:632',
        message: 'username attribute is empty'
      });
    }

    if ((this._password === null || this._password === undefined) && (this._sunapiMng.getSunapiClient() === null || this._sunapiMng.getSunapiClient() === undefined)) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x0402'),
        place: 'RTSPOverWebSocket.ts:632',
        message: 'password attribute is empty or sunapi client property is null'
      });
    }

    if (this._source === null || this._source === undefined) {
      this.info.media.requestInfo.url = this.generateRTSPURL();
    }

    if (this._proxy !== null && this._proxy !== undefined) {
      this.info.device.proxy = this._proxy;
    }
    if (this._port !== null && this._port !== undefined) {
      this.info.device.port = this._port as unknown as number;
    }

    if (this._secure) {
      this.info.device.protocol = 'https';
      if (this._port === null || this._port === undefined) {
        this.info.device.port = '443' as unknown as number;
      }
    } else {
      this.info.device.protocol = 'http';
      if (this._port === null || this._port === undefined) {
        this.info.device.port = '80' as unknown as number;
      }
    }

    if (this.backupplayer === undefined || this.backupplayer === null) {
      this.backupplayer = new StreamPlayer(this.info, this._sunapiMng.getSunapiClient() as unknown as SunapiClientLike | null);
      this.backupplayer.mediaCallback = null; // only what is shown
    }

    this.backupplayer.control(this.info);
  }

  endBackup(): void {
    if (this.backupplayer === undefined || this.backupplayer === null) {
      throw new RTSPOverWebSocketError({
        channelId: this.channel,
        elementId: this.getAttribute('id') ?? undefined,
        errorCode: fromHex('0x1000'),
        place: 'RTSPOverWebSocket.ts:897',
        message: 'backup player object is not exist'
      });
    }

    if (this._source === null || this._source === undefined) {
      this.info.media.requestInfo.url = this.generateRTSPURL();
    }
    this.info.media.requestInfo.cmd = 'close';

    this.backupplayer.control(this.info);
  }
}

customElements.define('rtsp-over-websocket', RTSPOverWebSocket);

/**
 * Console/devtools convenience for the `debug` attribute/property (see its own doc comment
 * above and README.md's "Debug logging" section): sets `.debug` on every currently-mounted
 * `<rtsp-over-websocket>` element matching `selector` (default: every one on the page), so a
 * developer can type e.g. `setRTSPOverWebSocketDebug({level: 'debug', network: ['RtspClient']})`
 * directly into the browser console instead of having to find/reference a specific element
 * instance by hand first. Accepts a JSON string (same shape as the attribute) or an already-
 * parsed object -- the same duality the `debug` property setter itself accepts. Returns how many
 * elements were updated, a quick console-visible confirmation that `selector` actually matched
 * something.
 *
 * Same "read once at `play()` time, not live-reactive" semantics as the `debug` property itself
 * -- this only takes effect for elements that haven't called `play()` yet, or on their next
 * reconnect; it does not retroactively reconfigure an already-running session's internals
 * (`MediaRouter`/`RtpClient`/already-constructed `*Session` objects keep whatever `debug` config
 * they were built with). Requested directly by the user.
 */
export function setRTSPOverWebSocketDebug(config: DebugConfig | string | null | undefined, selector = 'rtsp-over-websocket'): number {
  const parsed = config === null || typeof config === 'undefined' ? null : typeof config === 'string' ? parseDebugAttribute(config) : validateDebugConfig(config);
  const elements = document.querySelectorAll<RTSPOverWebSocket>(selector);
  elements.forEach((el) => {
    el.debug = parsed;
  });
  return elements.length;
}

// Attached to `window` as a module side effect so it's callable directly from the browser
// console regardless of whether the host page uses the ESM or IIFE (`rtsp-over-websocket.global.js`,
// where every named export is also reachable via the `RTSPOverWebSocketLib` global) build --
// guarded the same way the constructor's own `typeof window !== 'undefined'` checks are, for
// non-browser (SSR/test) environments where this module might still get evaluated.
if (typeof window !== 'undefined') {
  (window as unknown as { setRTSPOverWebSocketDebug: typeof setRTSPOverWebSocketDebug }).setRTSPOverWebSocketDebug = setRTSPOverWebSocketDebug;
}

// ---- callback event payload shapes (structural, matching legacy's loosely
// typed callback parameters) ----
interface RTSPOverWebSocketErrorEventLike {
  errorCode: number;
  description?: string;
  currentState?: string;
  controlType?: number;
  state?: string;
  codec?: string;
  media?: string;
  waiting?: boolean;
  place?: string;
  decoderId?: unknown;
  performance?: unknown;
  playerClosed?: boolean;
  // The scale a PLAY-type response actually applied -- see
  // RtspClientErrorEvent.scale (RtspClient.ts) and this class's own
  // onRTSPOverWebSocketError() '0x0000' case, which self-corrects
  // playSpeed from it when present and different from what was requested.
  scale?: number;
}
interface RTSPOverWebSocketResizeEvent {
  elementId: string;
  tagmode: string;
  width: number;
  height: number;
}
interface RTSPOverWebSocketMetaEvent {
  json?: unknown;
  xml?: unknown;
  jsonValue?: unknown;
}
interface RTSPOverWebSocketMetaImageEvent {
  objectId?: unknown;
  width: number;
  height: number;
  imageData?: unknown;
}
interface RTSPOverWebSocketVideoModeEvent {
  elementId: string;
  mode: string;
}
interface RTSPOverWebSocketStatisticsEvent {
  type: 'rtp' | 'fps' | 'timestamp';
  codec?: string;
  media?: string;
  fps?: number;
  receviedPacket?: number;
  decodedPerSec?: number;
  decodedFramesMean?: number;
  decodedBytesDecodedPerSec?: number;
  decodedBytesMean?: number;
  dropFramesCount?: number;
  dropFramesMean?: number;
  width?: number;
  height?: number;
  latency?: number;
  limit?: number;
  chunksize?: number;
  timestamp_interval?: number;
  timestamp_mean?: number;
}
interface RTSPOverWebSocketCaptureEvent {
  blob?: unknown;
}
interface RTSPOverWebSocketInstantPlaybackEvent {
  errorCode: number;
  timeline?: unknown;
  currentTime?: unknown;
}
interface RTSPOverWebSocketBackupEvent {
  errorCode: number;
  description?: string;
  timeStamp?: unknown;
  state?: number;
}
interface RTSPOverWebSocketRecvEvent {
  current?: number;
  total?: number;
}

export type { SunapiClientLike };
