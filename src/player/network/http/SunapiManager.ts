import { RTSPOverWebSocketError } from '../../exceptions/RTSPOverWebSocketError';
import { SunapiError } from '../../exceptions/SunapiError';
import { SunapiException } from './SunapiException';
import { fromHex } from '../../util/hex';
import { SunapiClient, type SunapiClientDeviceInfo, type SunapiClientError, type DigestCache } from './SunapiClient';
import { HTTP_STATUS_CODES } from './HttpStatusCode';
import { createDebugLogger, type DebugConfig, type DebugLogger, NOOP_DEBUG_LOGGER } from '../../util/debugLog';
import { XmlParser } from './XmlParser';

/**
 * Ported from the legacy player’s Network/http/sunapiManager — a thin
 * promise-wrapping facade over `SunapiClient` exposing one method per SUNAPI
 * endpoint (device info, video profiles, recording search, etc).
 *
 * `log.debug(...)` calls are not reproduced (observability only). The
 * `useSunapiClient` legacy flag is a hardcoded `true` never reassigned
 * anywhere in the source file (confirmed via grep) — the `sunapiRestClient`
 * branch it guards is unreachable dead code and is dropped; `init()` always
 * constructs a `SunapiClient`.
 *
 * NOTE — fixed, was a confirmed real bug: `SunapiClient` (sunapiClient) has
 * no `join()` method (its prototype is only get/post/setTimeout/getAuthInfo).
 * Legacy's `getSessionKey`/`getStorageInfo`/`getRecordingSetup`/
 * `getSearchRecordingPeriod`/`getCalendarSearch`/`getOverlappedIdList`/
 * `getTimeline`/`getAITimeline` all called `sunapiClient.join()` right after
 * `sunapiClient.get(...)` inside their own try/catch — since `useSunapiClient`
 * is always true, `_sunapiClient` is always a `SunapiClient`, so this call
 * always threw synchronously, was caught, and re-thrown as a
 * `RTSPOverWebSocketError` (0x0700) — which, because it happened inside the
 * `new Promise(executor)` callback, always rejected the returned promise
 * immediately, regardless of whether the underlying GET itself would have
 * succeeded. Initially ported faithfully (these eight methods were
 * functionally broken in the legacy library too), then actually fixed here
 * — by removing the `join()` call and its `joinAfterGet` option entirely —
 * once a real consumer hit it against a real device: `getOverlappedIdList`
 * doing exactly what it should (device responds with valid
 * `OverlappedIDList` JSON) but still surfacing as a failure to the caller,
 * because the promise had already rejected before the GET's own
 * resolve/reject callbacks ever had a chance to fire.
 */

export interface SunapiManagerDeviceInfo extends SunapiClientDeviceInfo {
  ClientIPAddress?: string;
  captureName?: string;
  deviceType?: string;
  timeout?: number;
  async?: boolean;
}

export interface SunapiManagerError extends SunapiClientError {
  uri?: string;
  place?: string;
}

interface SunapiClientLike {
  get(
    uri: string,
    jsonData: unknown,
    successFn: (response: unknown) => void,
    failFn: (error: SunapiManagerError) => void,
    scope: unknown,
    isAsyncCall?: boolean,
    isText?: boolean,
    withoutSeqId?: boolean
  ): void;
  post?(...args: unknown[]): void;
  setTimeout(timeout: number): void;
  getAuthInfo(): unknown;
}

const URI = {
  URI_PROFILE: '/stw-cgi/media.cgi?msubmenu=videoprofile',
  URI_PROFILE_POLICY: '/stw-cgi/media.cgi?msubmenu=videoprofilepolicy',
  URI_STREAM_URI: '/stw-cgi/media.cgi?msubmenu=streamuri',
  URI_SESSION_KEY: '/stw-cgi/media.cgi?msubmenu=sessionkey',
  URI_STORAGE_INFO: '/stw-cgi/recording.cgi?msubmenu=storage',
  URI_RECORDING_SETUP: '/stw-cgi/recording.cgi?msubmenu=general',
  URI_SEARCH_RECORDING_PERIOD: '/stw-cgi/recording.cgi?msubmenu=general'
} as const;
void URI; // ported verbatim for completeness — confirmed unused anywhere in sunapiManager itself

const CGI = {
  ATTRIBUTES: 'attributes.cgi',
  SYSTEM_CGI: 'system.cgi',
  MEDIA_CGI: 'media.cgi',
  RECORDING_CGI: 'recording.cgi',
  VIDEO_CGI: 'video.cgi',
  AI_CGI: 'ai.cgi',
  EVENT_RULES_CGI: 'eventrules.cgi',
  NETWORK_CGI: 'network.cgi',
  EVENTSOURCES_CGI: 'eventsources.cgi'
} as const;

const SUBMENU = {
  DEVICE_INFO: 'deviceinfo',
  DATE: 'date',
  PROFILE_ACCESS_INFO: 'profileaccessinfo',
  VIDEO_SOURCE: 'videosource',
  VIDEO_PROFILE: 'videoprofile',
  VIDEO_PROFILE_POLICY: 'videoprofilepolicy',
  VIDEO_STREAM_URI: 'streamuri',
  VIDEO_SESSION_KEY: 'sessionkey',
  RECORDING_STORAGE_INFO: 'storageinfo',
  RECORDING_SETUP: 'general',
  RECORDING_SEARCH_PERIOD: 'searchrecordingperiod',
  RECORDING_CALENDAR_SEARCH: 'calendarsearch',
  RECORDING_OVERLAPPED: 'overlapped',
  RECORDING_TIMELINE: 'timeline',
  RECORDING_AI_TIMELINE: 'aitimeline',
  SNAPSHOT: 'snapshot',
  GET_CLIENT_IP: 'getclientip',
  DYNAMIC_RULES_OPTIONS: 'dynamicrulesoptions',
  DYNAMIC_RULES: 'dynamicrules',
  SIP_CALL: 'sipcall',
  TEMPERATURE_DIFFERENCE: 'temperaturedifference',
  EARLY_FIRE_DETECTION: 'earlyfiredetection',
  EARLY_FIRE_DETECTION_OPTIONS: 'earlyfiredetectionoptions',
  BOX_TEMPERATURE_DETECTION: 'boxtemperaturedetection',
  VIDEO_ANALYSIS2: 'videoanalysis2'
} as const;

const ACTION = { VIEW: 'view', SET: 'set', ADD: 'add', UPDATE: 'update', REMOVE: 'remove', CONTROL: 'control', MONITORDIFF: 'monitordiff', CHECK: 'check' } as const;
void ACTION.SET;
void ACTION.ADD;
void ACTION.UPDATE;
void ACTION.REMOVE;
void ACTION.CONTROL;
void ACTION.MONITORDIFF;
void ACTION.CHECK; // only ACTION.VIEW is ever used in sunapiManager — the rest ported for completeness of the const table

const PARAMS = { CHANNEL_ID_LIST: 'ChannelIDList', OVERLAPPED_ID: 'OverlappedID' } as const;

const LONG_POLLING_TIMEOUT = 15000;

/** `/stw-cgi/network.cgi?msubmenu=sipcall` -- polled every 500ms (see
 *  `startSipCallPolling()`) once `supportSIP` is detected (see
 *  `detectSipSupport()`), and driven by `startSipCall()`/`stopSipCall()`.
 *  `CallState` is the real SIP call's own state; `TestCallState` reports a
 *  separate device-side "test call" feature's own result -- they're both
 *  present on every `action=check` response, not mutually exclusive. Field
 *  names/shape follow this file's own established flat-PascalCase,
 *  no-wrapper-key convention (e.g. `getClientIp()`'s `ClientIPAddress`) --
 *  unverified against a real SIP-capable device at the time this was
 *  written; adjust if a real device's response differs. */
const SIP_POLL_INTERVAL_MS = 500;
const SIP_CALL_REQUEST = { START: 'StartVMS', STOP: 'StopVMS' } as const;
export type SipCallState = 'Idle' | 'Ringing' | 'Call' | 'None';
export type SipTestCallState = 'Idle' | 'Trying' | 'Success' | 'Failure';
export interface SipStateChangeEventDetail {
  supportSIP: boolean;
  callState: SipCallState;
  testCallState: SipTestCallState;
}
/** Dispatched on `SunapiManager` itself (it `extends EventTarget`) whenever
 *  the 500ms sipcall poll observes `callState`/`testCallState` actually
 *  change -- not on every poll tick, to avoid spamming a listener with
 *  identical values twice a second. `detail` is a `SipStateChangeEventDetail`. */
export const SIP_STATE_CHANGE_EVENT = 'sipstatechange';

/** One configured rule from `getTemperatureDifferenceRules()` --
 *  `/stw-cgi/eventsources.cgi?msubmenu=temperaturedifference`, see that
 *  method's own doc comment for the full context. */
export interface TemperatureDifferenceRule {
  ruleIndex: number;
  ruleName: string;
  duration: number;
  thresholdTemperature: number;
}

/** One point of a Box Temperature Detection ROI's rectangle, from
 *  `getBoxTemperatureDetectionConfig()`'s own `PolygonCoordinates` field
 *  (below) -- same `{x,y}` shape as `EarlyFireDetectionCoordinate`, so
 *  `OnvifOverlay`'s existing bounding-box-of-polygon rendering can be reused
 *  as-is for these ROI boxes too. */
export interface BoxTemperatureDetectionRoiPoint {
  x: number;
  y: number;
}

/** One configured Box Temperature Detection ROI, from
 *  `getBoxTemperatureDetectionConfig()` below -- requested directly by the
 *  user, with a real device capture as proof. `areaName` is the join key a
 *  live `tns1:RuleEngine/Radiometry/TemperatureAlarm` ONVIF event's own
 *  `Areaname` `tt:SimpleItem` is matched against (see `onvifMetadata.ts`'s
 *  `OnvifTemperatureAlarmEvent`), not `roiIndex`/`ruleIndex` -- confirmed by
 *  the user's own real capture, where the event's `Areaname="B"` matches this
 *  type's `areaName` directly. `coordinates` reads the device's own
 *  `PolygonCoordinates` (four rectangle-corner points) rather than the
 *  redundant, 2-point `Coordinates` field the same ROI also carries -- both
 *  describe the identical rectangle in the one real capture seen so far, and
 *  `PolygonCoordinates` is shape-compatible with `EarlyFireDetectionRule`'s
 *  own `coordinates`, letting the overlay reuse the exact same
 *  bounding-box-of-polygon rendering method for both. */
export interface BoxTemperatureDetectionRoi {
  roiIndex: number;
  areaName: string;
  coordinates: BoxTemperatureDetectionRoiPoint[];
}

/** `/stw-cgi/eventsources.cgi?msubmenu=boxtemperaturedetection&action=view&Channel=<N>`'s
 *  own per-channel entry -- requested directly by the user, with a real
 *  device capture as proof. Unlike `EarlyFireDetectionConfig`, this endpoint
 *  IS queried with a `Channel=<N>` param (confirmed by the user's own exact
 *  URL), same shape as `getTemperatureDifferenceRules()` -- see that
 *  method's own doc comment for why only `[0]` is read rather than
 *  `findChannelEntry()`. `enable` gates this repo's own "Coordinate"/
 *  "Difference"/"Temperature" context-menu rows (REQ-PLY-134/135) in
 *  addition to (not instead of) each row's own existing `attributes.cgi`
 *  capability flag -- see `RTSPOverWebSocket.ts`'s `temperatureRoiEnable`
 *  setter and `applyTemperatureMenuState()`. */
export interface BoxTemperatureDetectionConfig {
  channel: number;
  enable: boolean;
  rois: BoxTemperatureDetectionRoi[];
}

/** One point of a Motion Detection ROI polygon, from `getMotionDetectionConfig()`
 *  below (REQ-PLY-136, requested directly by the user with a real device
 *  capture as proof) -- same `{x,y}` shape as every other coordinate type in
 *  this file. */
export interface MotionDetectionRoiPoint {
  x: number;
  y: number;
}

/** One configured Motion Detection ROI, from `getMotionDetectionConfig()`
 *  below. `roiIndex` is the join key a live ONVIF Motion Detection event's
 *  `Window` index is matched against -- confirmed by explicit user answer:
 *  `roiIndex === windowIndex + 1` (ONVIF `Window` is 0-based, this endpoint's
 *  own `ROI` numbering is 1-based), not a direct equality the way
 *  `BoxTemperatureDetectionRoi`'s `areaName` join works. Only `roiIndex`/
 *  `coordinates` are kept (not `Mode`/`SensitivityLevel`/`ThresholdLevel`/
 *  `HandoverIndex`/`Duration`, which the real response also carries) --
 *  same minimal-fields-actually-used precedent `BoxTemperatureDetectionRoi`
 *  already set (that type doesn't keep its own ROI's non-coordinate fields
 *  either). `coordinates` reads this ROI's `Coordinates` field (the only
 *  polygon field this response carries -- unlike Box Temperature Detection's
 *  ROI, there's no separate `PolygonCoordinates`/`Coordinates` pair to choose
 *  between here). */
export interface MotionDetectionRoi {
  roiIndex: number;
  coordinates: MotionDetectionRoiPoint[];
}

/** `/stw-cgi/eventsources.cgi?msubmenu=videoanalysis2&action=view&Channel=<N>`'s
 *  own per-channel, per-`DetectionType` entry -- requested directly by the
 *  user, with a real device capture as proof. Only the entry whose
 *  `DetectionType` is `"MotionDetection"` is read (see `getMotionDetectionConfig()`'s
 *  own doc comment for why filtering by that field, not `[0]`, is the safer
 *  read here). */
export interface MotionDetectionConfig {
  channel: number;
  rois: MotionDetectionRoi[];
}

/** One point of an Early Fire Detection rule's detection-area polygon
 *  (`/stw-cgi/eventsources.cgi?msubmenu=earlyfiredetection`'s own
 *  `Rule[].Coordinates[]`) -- requested directly by the user. Unverified
 *  against a real device whether this is already-intrinsic video pixel
 *  space (like `tt:BoundingBox`, see `onvifMetadata.ts`'s own
 *  `parseBoundingBox()` comment) or some other fixed grid; assumed to be the
 *  former by analogy, since the sample coordinates given (up to ~1878x1452)
 *  are the right order of magnitude for a real channel resolution rather
 *  than a normalized 0-9999-style ROI grid. */
export interface EarlyFireDetectionCoordinate {
  x: number;
  y: number;
}

/** One configured Early Fire Detection rule, from `getEarlyFireDetectionConfig()`
 *  below -- requested directly by the user. `coordinates` is the rule's own
 *  detection-area polygon (see `EarlyFireDetectionCoordinate`'s own doc
 *  comment); everything else mirrors the device's per-rule settings verbatim
 *  (flat-PascalCase-to-camelCase, this file's own established convention). */
export interface EarlyFireDetectionRule {
  ruleIndex: number;
  ruleName: string;
  duration: number;
  detectionDistance: number;
  temperatureOffsetEnable: boolean;
  temperatureOffset: number;
  thresholdTemperatureEnable: boolean;
  thresholdTemperature: number;
  detectSmokeEnable: boolean;
  coordinates: EarlyFireDetectionCoordinate[];
}

/** `/stw-cgi/eventsources.cgi?msubmenu=earlyfiredetection&action=view`'s own
 *  per-channel entry -- requested directly by the user. Fetched without a
 *  `Channel=` query param (per the exact URL the user gave), so the caller's
 *  channel is picked out of the full response array via `findChannelEntry()`
 *  rather than assumed to be `[0]`. */
export interface EarlyFireDetectionConfig {
  channel: number;
  enable: boolean;
  sensitivity: number;
  rules: EarlyFireDetectionRule[];
}

export interface EarlyFireDetectionTemperatureRange {
  min: number;
  max: number;
}

/** `/stw-cgi/eventsources.cgi?msubmenu=earlyfiredetectionoptions&action=view`'s
 *  own per-channel entry -- requested directly by the user. Same
 *  no-`Channel=`-param shape as `EarlyFireDetectionConfig` above. */
export interface EarlyFireDetectionOptionsConfig {
  channel: number;
  temperatureUnit: string;
  temperature: { celsius: EarlyFireDetectionTemperatureRange; fahrenheit: EarlyFireDetectionTemperatureRange };
  temperatureOffset: { celsius: EarlyFireDetectionTemperatureRange; fahrenheit: EarlyFireDetectionTemperatureRange };
}

/** One rule's live reading from `/stw-cgi/eventsources.cgi?
 *  msubmenu=earlyfiredetection&action=check&Channel=<N>` -- polled every
 *  `EARLY_FIRE_DETECTION_POLL_INTERVAL_MS` while the "Early Fire Detection"
 *  Show/Hide toggle is on (requested directly by the user), joined against
 *  `EarlyFireDetectionRule.coordinates` by `ruleIndex` on the consuming side
 *  (`RTSPOverWebSocket`/`OnvifOverlay`), since this check response carries no
 *  coordinates of its own. */
export interface EarlyFireDetectionReading {
  ruleIndex: number;
  ruleName: string;
  avgTemperature: number;
  minTemperature: number;
  maxTemperature: number;
  /** Duplicated from the check response's own channel-level `TemperatureUnit`
   *  onto every rule reading (rather than only on the surrounding
   *  `EarlyFireDetectionReadingEventDetail`) so a consumer that keeps
   *  readings keyed by `ruleIndex` (`RTSPOverWebSocket`) doesn't also need to
   *  separately track the channel-level detail just for this one field. */
  temperatureUnit?: string;
}

export interface EarlyFireDetectionReadingEventDetail {
  channel: number;
  temperatureUnit?: string;
  readings: EarlyFireDetectionReading[];
}

/** Dispatched on `SunapiManager` itself (see `SIP_STATE_CHANGE_EVENT`'s own
 *  doc comment for the identical pattern) every `EARLY_FIRE_DETECTION_POLL_INTERVAL_MS`
 *  while `startEarlyFireDetectionPolling()` is active -- unlike SIP's
 *  change-only dispatch, this fires on *every* successful poll tick
 *  (temperature readings are expected to fluctuate continuously, so there's
 *  no meaningful "unchanged" case worth suppressing). */
export const EARLY_FIRE_DETECTION_READING_EVENT = 'earlyfiredetectionreading';

/** 1 second, requested directly by the user ("1초에 한번씩 요청"). */
const EARLY_FIRE_DETECTION_POLL_INTERVAL_MS = 1000;

/** Finds the one entry of a channel-list-shaped array response (e.g.
 *  `EarlyFireDetection`/`EarlyFireDetectionOptions`) matching `channel` --
 *  needed because, unlike `getTemperatureDifferenceRules()`'s own
 *  `Channel=<N>` query param (which scopes the device's response to a single
 *  array entry), the Early Fire Detection view endpoints are requested
 *  without a `Channel` param (per the exact URLs requested directly by the
 *  user), so the response may legitimately list every channel and the
 *  caller's own channel has to be picked out client-side instead of assumed
 *  to be `[0]`. */
function findChannelEntry(list: unknown, channel: number): Record<string, unknown> | undefined {
  if (!Array.isArray(list)) {
    return undefined;
  }
  return (list as Record<string, unknown>[]).find((entry) => Number(entry.Channel) === channel);
}

function unwrapResponse(response: unknown): Record<string, unknown> {
  let result: unknown = typeof response === 'string' ? JSON.parse(response) : response;
  const asRecord = result as { data?: unknown };
  if (asRecord.data !== undefined) {
    result = asRecord.data;
  }
  return result as Record<string, unknown>;
}

/**
 * `getVideoProfile`/`getVideoProfileAll`/`getVideoProfilePolicy`/
 * `getVideoProfilePolicyAll` expect a flat array of
 * `{ Channel, Profile, ...fields }` (the `VideoProfiles`/
 * `VideoProfilePolicies` key on a modern JSON response). Some devices/
 * firmware instead return the legacy `Channel.<n>.<Group>.<m>.<Field>=<value>`
 * line format for these endpoints regardless of the `Accept: application/json`
 * request header — SunapiClient.parseResponse() already parses that into a
 * nested `{ Channel: { "<n>": { <Group>: { "<m>": { Field: value, ... } } } } }`
 * object rather than throwing (`<Group>` is `Profile` for the plain video-profile
 * endpoints — not verified for the *Policy variants, which may use a
 * different group name, so it's read from whatever single key each
 * `Channel.<n>` entry actually has rather than assumed), so this flattens
 * *that* shape into the same flat-array shape the modern response would
 * have had, instead of requiring every caller to handle both.
 */
function flattenChannelGroupedFields(data: Record<string, unknown>, wrapperKey: string): unknown {
  const wrapped = data[wrapperKey];
  if (wrapped !== undefined) {
    return wrapped;
  }
  const channels = data.Channel as Record<string, Record<string, Record<string, Record<string, unknown>>>> | undefined;
  if (typeof channels !== 'object' || channels === null) {
    return undefined;
  }
  const flattened: Array<Record<string, unknown>> = [];
  for (const channelKey of Object.keys(channels)) {
    const channelEntry = channels[channelKey];
    if (typeof channelEntry !== 'object' || channelEntry === null) continue;
    // Whatever single key groups the per-index entries under this channel
    // (e.g. "Profile") — not assumed by name, since it may differ between
    // the plain video-profile and *Policy variants of this response shape.
    for (const groupKey of Object.keys(channelEntry)) {
      const group = channelEntry[groupKey];
      if (typeof group !== 'object' || group === null) continue;
      for (const indexKey of Object.keys(group)) {
        flattened.push({ Channel: Number(channelKey), Profile: Number(indexKey), ...group[indexKey] });
      }
    }
  }
  return flattened;
}

export class SunapiManager extends EventTarget {
  /**
   * Digest challenges (realm/nonce/etc.) surviving *across* `init()` calls
   * for the same device, keyed by `digestCacheKey()`. `init()` always
   * discards and recreates its `SunapiClient` (see its own comment on why),
   * which otherwise throws away a still-valid nonce every single call and
   * forces the full unauthenticated-probe -> 401 -> authenticated-retry
   * round trip (two real HTTP requests, each behind its own CORS preflight
   * since the two attempts send different non-safelisted header sets) for
   * what the caller sees as one logical GET. Seeding the next `init()`'s
   * fresh client with the last-known-good challenge lets it send
   * `Authorization` preemptively; if the camera has since rotated/expired
   * that nonce, `SunapiClient`'s existing 401-retry path recovers exactly
   * as it would for an unseeded instance, so this is a pure latency/
   * request-count optimization with no new failure mode. Static (not
   * per-instance) because nothing about the cached challenge is specific to
   * a particular `SunapiManager` — the digest realm/nonce belongs to the
   * device, not to whichever manager instance happened to authenticate
   * first.
   */
  private static readonly digestCache = new Map<string, DigestCache>();

  private static digestCacheKey(info: SunapiManagerDeviceInfo): string {
    const host = info.hostname ?? info.cameraIp ?? '';
    const user = info.user ?? info.username ?? '';
    return `${info.protocol ?? ''}://${host}:${info.port ?? ''}@${user}`;
  }

  private _sunapiClient: SunapiClientLike | null = null;

  private _supportSIP = false;
  private _callState: SipCallState = 'Idle';
  private _testCallState: SipTestCallState = 'Idle';
  private sipPollHandle: ReturnType<typeof setInterval> | null = null;
  private earlyFireDetectionPollHandle: ReturnType<typeof setInterval> | null = null;
  private earlyFireDetectionPollChannel: number | null = null;
  // Poll overlap/staleness guards: a tick is skipped while the previous
  // request is still in flight (a slow device would otherwise pile up
  // concurrent requests and resolve them out of order), each start bumps a
  // generation so a response landing after stop()/channel switch is dropped,
  // and a failure is logged once per failure streak instead of every tick.
  private sipPollInFlight = false;
  private sipPollGeneration = 0;
  private sipPollFailing = false;
  private earlyFireDetectionPollInFlight = false;
  private earlyFireDetectionPollGeneration = 0;
  private earlyFireDetectionPollFailing = false;
  private readonly xmlParser = new XmlParser();

  get supportSIP(): boolean {
    return this._supportSIP;
  }
  get callState(): SipCallState {
    return this._callState;
  }
  get testCallState(): SipTestCallState {
    return this._testCallState;
  }

  private device: SunapiManagerDeviceInfo = {
    ClientIPAddress: '127.0.0.1',
    cameraIp: '',
    captureName: '',
    username: '',
    password: '',
    port: 80,
    protocol: (typeof window !== 'undefined' ? window.location.protocol : 'http:').split(':')[0],
    hostname: '',
    deviceType: 'nvr',
    timeout: 10,
    debug: true,
    async: false
  };

  get sunapiClient(): SunapiClientLike | null {
    return this._sunapiClient;
  }
  set sunapiClient(v: SunapiClientLike | null) {
    this._sunapiClient = v;
  }

  /** See util/debugLog.ts -- console.log tracing gate, unrelated to `this.device.debug` above
   *  (a pre-existing SUNAPI device-config flag mirroring the camera's own `?debug=` query param,
   *  not this feature). */
  private debugLog: DebugLogger = NOOP_DEBUG_LOGGER;
  set debug(config: DebugConfig | null) {
    this.debugLog = createDebugLogger(config, 'network', 'SunapiManager');
  }

  getSunapiClient(): SunapiClientLike | null {
    return this._sunapiClient;
  }

  attach(v: SunapiClientLike): void {
    this.debugLog.debug('attach()');
    this._sunapiClient = v;
  }

  dettach(): void {
    this.debugLog.debug('dettach()');
    this._sunapiClient = null;
    this.stopSipCallPolling();
    this.stopEarlyFireDetectionPolling();
  }

  init(info: SunapiManagerDeviceInfo): Promise<unknown> {
    this.debugLog.debug('init()', { hostname: info.hostname, port: info.port, protocol: info.protocol });
    this.device = info;

    // Only sync device.protocol to the host page's own protocol when that
    // page protocol is actually 'http'/'https' — matching the device's own
    // origin to the page's is meaningful for a normal browser tab (avoids
    // mixed-content issues), but window.location.protocol can be something
    // else entirely for non-http(s) hosts (e.g. 'chrome-extension:' for a
    // Chrome extension page), which is never a valid protocol to reach a
    // SUNAPI device on and must not overwrite an explicit device.protocol.
    const splitProt = window.location.protocol.split(':');
    if ((splitProt[0] === 'http' || splitProt[0] === 'https') && this.device.protocol !== splitProt[0]) {
      this.device.protocol = splitProt[0];
    }

    if (info.deviceType !== 'nvr') {
      info.hostname = info.cameraIp;
      info.username = info.user;
    }

    if (info.port !== window.location.port) {
      this.device.port = info.port;
    }

    // NOTE: legacy quirk preserved — this unconditionally clears
    // `_sunapiClient` right before the `if (!this._sunapiClient)` check below,
    // which makes that check's `else` branch (a `SunapiError` for
    // "already initialized") permanently unreachable. Dropped here since it
    // can never fire; only the always-taken branch is kept.
    this._sunapiClient = null;
    const newClient = new SunapiClient(this.device as SunapiClientDeviceInfo);
    const cacheKey = SunapiManager.digestCacheKey(this.device);
    const cachedAuth = SunapiManager.digestCache.get(cacheKey);
    if (cachedAuth) {
      newClient.seedAuthInfo(cachedAuth);
    }
    this._sunapiClient = newClient;

    const sunapiClient = this._sunapiClient;
    return new Promise((resolve, reject) => {
      sunapiClient.get(
        '/stw-cgi/attributes.cgi',
        '',
        (response) => {
          const authInfo = newClient.getAuthInfo();
          if (authInfo) {
            SunapiManager.digestCache.set(cacheKey, authInfo);
          }
          const attributes = unwrapResponse(response);
          this.detectSipSupport(attributes);
          resolve(attributes);
        },
        (error) => {
          SunapiManager.digestCache.delete(cacheKey);
          reject(
            new SunapiError({
              errorCode: Number(error.Code),
              place: 'SunapiManager.ts:init',
              message: HTTP_STATUS_CODES[String(error.Code)]
            })
          );
        },
        '',
        this.device.async ? true : false,
        false,
        true
      );
    });
  }

  getAttributes(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.ATTRIBUTES}/attributes`, 'getAttributes', { includeUriPlaceInCatch: true });
  }

  getDeviceInfo(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.SYSTEM_CGI}?msubmenu=${SUBMENU.DEVICE_INFO}&action=${ACTION.VIEW}`, 'getDeviceInfo');
  }

  getClientIp(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.SYSTEM_CGI}?msubmenu=${SUBMENU.GET_CLIENT_IP}&action=${ACTION.VIEW}`, 'getClientIp');
  }

  getTimezoneInfo(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.SYSTEM_CGI}?msubmenu=${SUBMENU.DATE}&action=${ACTION.VIEW}&TimeZoneList`, 'getTimezoneInfo');
  }

  getDateInfo(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.SYSTEM_CGI}?msubmenu=${SUBMENU.DATE}&action=${ACTION.VIEW}`, 'getDateInfo');
  }

  getSnapshot(profile?: number | string, channel?: number | string): Promise<unknown> {
    const sunapiClient = this._sunapiClient!;
    return new Promise((resolve, reject) => {
      // NOTE: matching legacy exactly, all URI-building/validation below runs
      // *inside* the executor — a throw here rejects the promise rather than
      // propagating synchronously to the caller (see `request()`'s doc comment).
      let sunapiURI = `/stw-cgi/${CGI.VIDEO_CGI}?msubmenu=${SUBMENU.SNAPSHOT}&action=${ACTION.VIEW}`;
      if (profile !== null && profile !== undefined) {
        if (Number.isInteger(Number(profile))) {
          sunapiURI += '&Profile=' + profile;
        } else {
          throw new RTSPOverWebSocketError({ errorCode: fromHex('0x0409'), message: 'Invalid profile number' });
        }
      }
      if (channel !== null && channel !== undefined) {
        if (Number.isInteger(Number(channel))) {
          sunapiURI += '&Channel=' + channel;
        } else {
          // NOTE: legacy copy-paste bug preserved — the message says "Invalid
          // profile number" here too, even though this branch validates `channel`.
          throw new RTSPOverWebSocketError({ errorCode: fromHex('0x0409'), message: 'Invalid profile number' });
        }
      } else {
        sunapiURI += '&Channel=0';
      }

      try {
        sunapiClient.get(
          sunapiURI,
          {},
          (response) => {
            const raw = typeof response === 'string' ? (JSON.parse(response) as { data?: { size?: number } }) : (response as { data?: { size?: number } });
            // NOTE: legacy bug preserved — if this guard is false, the promise
            // is never resolved *or* rejected here (it just silently hangs,
            // unless the caller-visible timeout/error path fires separately).
            if (raw.data !== undefined && raw.data.size !== 0) {
              resolve(raw);
            }
          },
          (errorData) => {
            errorData.uri = sunapiURI;
            errorData.place = 'sunapiManager.js:getSnapshot';
            reject(errorData);
          },
          '',
          true
        );
      } catch (error) {
        throw new RTSPOverWebSocketError({ errorCode: fromHex('0x0700'), message: (error as Error).message });
      }
    });
  }

  /** `viewgroup` is ported verbatim but — like legacy — never actually used: the source references an undeclared `channel` instead (a parameter-name typo bug), so the Channel query param is never appended. */
  getSystemProfileAccessInfo(viewgroup?: string): Promise<unknown> {
    void viewgroup;
    return this.request(
      () => `/stw-cgi/${CGI.SYSTEM_CGI}?msubmenu=${SUBMENU.PROFILE_ACCESS_INFO}&action=${ACTION.VIEW}`,
      'getSystemProfileAccessInfo',
      { extract: (data) => (data as { Profile?: unknown }).Profile }
    );
  }

  getVideoSource(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.MEDIA_CGI}?msubmenu=${SUBMENU.VIDEO_SOURCE}&action=${ACTION.VIEW}`, 'getVideoSource', {
      extract: (data) => (data as { VideoSources?: unknown }).VideoSources
    });
  }

  getVideoProfileAll(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.MEDIA_CGI}?msubmenu=${SUBMENU.VIDEO_PROFILE}&action=${ACTION.VIEW}`, 'getVideoProfileAll', {
      extract: (data) => flattenChannelGroupedFields(data, 'VideoProfiles')
    });
  }

  getVideoProfile(channel?: number | string): Promise<unknown> {
    return this.request(
      () => {
        let sunapiURI = `/stw-cgi/${CGI.MEDIA_CGI}?msubmenu=${SUBMENU.VIDEO_PROFILE}&action=${ACTION.VIEW}`;
        if (typeof channel !== 'undefined') {
          sunapiURI += '&Channel=' + channel;
        }
        return sunapiURI;
      },
      'getVideoProfile',
      { extract: (data) => flattenChannelGroupedFields(data, 'VideoProfiles') }
    );
  }

  getVideoProfilePolicyAll(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.MEDIA_CGI}?msubmenu=${SUBMENU.VIDEO_PROFILE_POLICY}&action=${ACTION.VIEW}`, 'getVideoProfilePolicyAll', {
      extract: (data) => flattenChannelGroupedFields(data, 'VideoProfilePolicies')
    });
  }

  getVideoProfilePolicy(channel?: number | string): Promise<unknown> {
    return this.request(
      () => {
        let sunapiURI = `/stw-cgi/${CGI.MEDIA_CGI}?msubmenu=${SUBMENU.VIDEO_PROFILE_POLICY}&action=${ACTION.VIEW}`;
        if (typeof channel !== 'undefined') {
          sunapiURI += '&Channel=' + channel;
        }
        return sunapiURI;
      },
      'getVideoProfilePolicy',
      { extract: (data) => flattenChannelGroupedFields(data, 'VideoProfilePolicies') }
    );
  }

  getRtspStreamURL(channel?: number | string, profile?: number | string, mediaType?: string, mode?: string): Promise<unknown> {
    return this.request(() => {
      let sunapiURI = `/stw-cgi/${CGI.MEDIA_CGI}?msubmenu=${SUBMENU.VIDEO_STREAM_URI}&action=${ACTION.VIEW}`;
      if (typeof channel !== 'undefined') sunapiURI += '&Channel=' + channel;
      if (typeof profile !== 'undefined') sunapiURI += '&Profile=' + profile;
      if (typeof mode !== 'undefined') sunapiURI += '&Mode=' + mode;
      if (typeof mediaType !== 'undefined') sunapiURI += '&MediaType=' + mediaType;
      sunapiURI += '&StreamType=RTPUnicast&TransportProtocol=TCP&RTSPOverHTTP=False&ClientType=PC';
      return sunapiURI;
    }, 'getRtspStreamURL');
  }

  getSessionKey(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.MEDIA_CGI}?msubmenu=${SUBMENU.VIDEO_SESSION_KEY}&action=${ACTION.VIEW}`, 'getSessionKey');
  }

  /**
   * Fetches what event rules a device is *capable of* (`/stw-cgi/
   * eventrules.cgi?msubmenu=dynamicrulesoptions`) — per channel, every
   * event source (motion/AI/alarm-input/etc detection), its available
   * rule slots, and which action types it supports. Contrast with
   * `getDynamicRules()` below, which returns the rules actually
   * *configured*. `language` is optional: SUNAPI defaults to the
   * device's own configured language when omitted, so it's only appended
   * when the caller actually wants a specific one (e.g. `'English'`),
   * matching every other optional query param in this class (see
   * `getVideoProfile`'s `channel`, `getTimeline`'s `overlappedId`).
   */
  getDynamicRulesOptions(language?: string): Promise<unknown> {
    return this.request(
      () => {
        let sunapiURI = `/stw-cgi/${CGI.EVENT_RULES_CGI}?msubmenu=${SUBMENU.DYNAMIC_RULES_OPTIONS}&action=${ACTION.VIEW}`;
        if (typeof language !== 'undefined') {
          sunapiURI += '&Language=' + language;
        }
        return sunapiURI;
      },
      'getDynamicRulesOptions',
      { extract: (data) => (data as { DynamicRulesOptions?: unknown }).DynamicRulesOptions }
    );
  }

  /**
   * Fetches the event rules actually *configured* on the device
   * (`/stw-cgi/eventrules.cgi?msubmenu=dynamicrules`) — each rule's name,
   * schedule, enabled/available state, triggering event source(s), and
   * resulting action(s) (record, alarm output, etc). Contrast with
   * `getDynamicRulesOptions()` above, which returns what the device
   * merely *supports*. `language` is optional, same as
   * `getDynamicRulesOptions()`.
   */
  getDynamicRules(language?: string): Promise<unknown> {
    return this.request(
      () => {
        let sunapiURI = `/stw-cgi/${CGI.EVENT_RULES_CGI}?msubmenu=${SUBMENU.DYNAMIC_RULES}&action=${ACTION.VIEW}`;
        if (typeof language !== 'undefined') {
          sunapiURI += '&Language=' + language;
        }
        return sunapiURI;
      },
      'getDynamicRules',
      { extract: (data) => (data as { Rules?: unknown }).Rules }
    );
  }

  getStorageInfo(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.SYSTEM_CGI}?msubmenu=${SUBMENU.RECORDING_STORAGE_INFO}&action=${ACTION.VIEW}`, 'getStorageInfo');
  }

  getRecordingSetup(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.RECORDING_CGI}?msubmenu=${SUBMENU.RECORDING_SETUP}&action=${ACTION.VIEW}`, 'getRecordingSetup');
  }

  getSearchRecordingPeriod(): Promise<unknown> {
    return this.request(
      () => `/stw-cgi/${CGI.RECORDING_CGI}?msubmenu=${SUBMENU.RECORDING_SEARCH_PERIOD}&action=${ACTION.VIEW}`,
      'getSearchRecordingPeriod'
    );
  }

  getCalendarSearch(month?: string, channelIdList?: string): Promise<unknown> {
    return this.request(
      () => {
        let sunapiURI = `/stw-cgi/${CGI.RECORDING_CGI}?msubmenu=${SUBMENU.RECORDING_CALENDAR_SEARCH}&action=${ACTION.VIEW}`;
        if (typeof month !== 'undefined') {
          const strArray = month.split('-');
          sunapiURI += '&Month=' + strArray[0] + '-' + strArray[1];
        }
        if (typeof channelIdList !== 'undefined') {
          sunapiURI += '&' + PARAMS.CHANNEL_ID_LIST + '=' + channelIdList;
        } else {
          this._sunapiClient?.setTimeout(LONG_POLLING_TIMEOUT);
        }
        return sunapiURI;
      },
      'getCalendarSearch'
    );
  }

  getOverlappedIdList(fromDate?: string, toDate?: string, channelIdList?: string): Promise<unknown> {
    return this.request(
      () => {
        let sunapiURI = `/stw-cgi/${CGI.RECORDING_CGI}?msubmenu=${SUBMENU.RECORDING_OVERLAPPED}&action=${ACTION.VIEW}`;
        if (typeof fromDate !== 'undefined' && typeof toDate !== 'undefined') {
          sunapiURI += '&FromDate=' + fromDate;
          sunapiURI += '&ToDate=' + toDate;
        } else {
          throw new SunapiException();
        }
        if (typeof channelIdList !== 'undefined') {
          sunapiURI += '&' + PARAMS.CHANNEL_ID_LIST + '=' + channelIdList;
        }
        return sunapiURI;
      },
      'getOverlappedIdList'
    );
  }

  getTimeline(fromDate: string, toDate: string, channelIdList?: string, overlappedId?: string, type?: string): Promise<unknown> {
    return this.request(
      () => this.buildTimelineUri(`/stw-cgi/${CGI.RECORDING_CGI}?msubmenu=${SUBMENU.RECORDING_TIMELINE}&action=${ACTION.VIEW}`, fromDate, toDate, channelIdList, overlappedId, type, 'Type', 'All'),
      'getTimeline'
    );
  }

  getAITimeline(fromDate: string, toDate: string, channelIdList?: string, overlappedId?: string, type?: string): Promise<unknown> {
    return this.request(
      () => this.buildTimelineUri(`/stw-cgi/${CGI.AI_CGI}?msubmenu=${SUBMENU.RECORDING_AI_TIMELINE}&action=${ACTION.VIEW}`, fromDate, toDate, channelIdList, overlappedId, type, 'ClassType', 'Person'),
      'getTimeline'
    );
  }

  // ------------------------------------------------------------------
  // SIP call support -- capability detection (init()), 500ms status
  // polling, and call control. See SIP_STATE_CHANGE_EVENT's own doc
  // comment for the event contract consumers listen for.
  // ------------------------------------------------------------------

  /** Called from `init()`'s own `attributes.cgi` success handler -- the
   *  literal "InitSunapi" the SIP capability check is specified against.
   *  `attributes` is whatever `unwrapResponse()` produced: a real parsed
   *  JSON object on a modern device, or (despite the declared return type)
   *  a raw XML *string* on a legacy-XML device -- `SunapiClient.ts`'s
   *  `parseResponse()` doesn't parse XML at all, it only short-circuits
   *  `xhr.response` straight through (see this repo's own MEMORY.md for the
   *  full investigation). Handles both shapes:
   *   - string (XML): `XmlParser.parseAttributeSection(xml, 'Network/Support/SIP')`,
   *     the exact `group(Name)/category(Support)/attribute(SIP)` path a real
   *     device's `attributes.cgi` XML uses (`AttributeService.ts`'s own
   *     dead-but-already-correct `mAttributes.SIPSupport` parse agrees).
   *   - object (JSON): no existing code in this repo documents the JSON
   *     shape of a nested capability like this one, so both a flat `SIP` and
   *     a flat `SIPSupport` key are checked (matching `mAttributes`' own
   *     field name) -- unverified against a real JSON-firmware SIP device,
   *     adjust the candidate key(s) here if it differs once tested.
   *
   *  Public (not private) since 2026-09-11: `init()` unconditionally builds
   *  its own internal `SunapiClient` and issues `attributes.cgi` itself, so
   *  a consumer whose device presents an untrusted TLS certificate and must
   *  route every request through an external `SunapiClientLike` instead
   *  (`attach()`, bypassing `init()` entirely -- see
   *  `wisenet-camera-discovery`'s `nativeSunapiClient.ts`) never had any way
   *  to trigger SIP detection at all, since this was the *only* call site.
   *  Safe to call directly with that consumer's own already-resolved
   *  `attributes.cgi` response: idempotent (`startSipCallPolling()`/
   *  `stopSipCallPolling()` both are), and produces identical behavior to
   *  `init()`'s own internal call given the same `attributes` shape. */
  detectSipSupport(attributes: unknown): void {
    let supported = false;
    if (typeof attributes === 'string') {
      supported = this.xmlParser.parseAttributeSection(attributes, 'Network/Support/SIP') === true;
    } else if (typeof attributes === 'object' && attributes !== null) {
      const record = attributes as Record<string, unknown>;
      const candidate = record.SIP ?? record.SIPSupport;
      supported = candidate === true || candidate === 'True' || candidate === 'true';
    }
    this._supportSIP = supported;
    if (supported) {
      this.startSipCallPolling();
    } else {
      this.stopSipCallPolling();
    }
  }

  /** `/stw-cgi/network.cgi?msubmenu=sipcall&action=check` -- the real SIP
   *  call's own state (`CallState`) and a separate device-side "test call"
   *  feature's own result (`TestCallState`), both present on every response
   *  (not mutually exclusive -- see `SIP_CALL_REQUEST`'s own doc comment). */
  getSIPCallStatus(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.NETWORK_CGI}?msubmenu=${SUBMENU.SIP_CALL}&action=${ACTION.CHECK}`, 'getSIPCallStatus');
  }

  /** Sends the device's outgoing-call request (VMS = this app, calling out
   *  to the configured SIP recipient). `stopSipCall()` is the one command
   *  for both "refuse" (cancel while Ringing) and "disconnect" (end an
   *  established Call) -- same wire command either way, per the SIP spec
   *  this was written against. */
  startSipCall(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.NETWORK_CGI}?msubmenu=${SUBMENU.SIP_CALL}&action=${ACTION.CONTROL}&CallRequest=${SIP_CALL_REQUEST.START}`, 'startSipCall');
  }
  stopSipCall(): Promise<unknown> {
    return this.request(() => `/stw-cgi/${CGI.NETWORK_CGI}?msubmenu=${SUBMENU.SIP_CALL}&action=${ACTION.CONTROL}&CallRequest=${SIP_CALL_REQUEST.STOP}`, 'stopSipCall');
  }

  /** `/stw-cgi/eventsources.cgi?msubmenu=temperaturedifference&action=view&
   *  Channel=<N>` -- the Temperature Difference rule engine's own configured
   *  rules for channel `channel`. `channel` is **0-based**, matching
   *  `attributes.cgi`'s own `channel number="N"` -- confirmed live against a
   *  real device, notably *not* the 1-based UI channel number this class's
   *  other query-param-taking methods (e.g. `getVideoProfile(channel)`) use.
   *  A separate rule system from Box Temperature Detection's own ROI config
   *  (confirmed by `attributes.cgi`'s independent
   *  `MaxBoxTemperatureDetectionArea`/`MaxTemperatureDifferenceRule` limits,
   *  and by each system having its own free-form `RuleName` vs. ROI
   *  `AreaName` identifier space) -- each returned rule's `ruleName` is
   *  joined against the live ONVIF `tns1:RuleEngine/Detection/
   *  TemperatureDifference` event's own `RuleName` by the consuming side
   *  (`RTSPOverWebSocket`), since that event carries no `ThresholdTemperature`
   *  of its own. Requested directly by the user. Real response shape
   *  confirmed live: `{ TemperatureDifference: [{ Channel, Enable, Rule: [{
   *  RuleIndex, RuleName, Duration, ThresholdTemperature, Source: [...] }]
   *  }] }` -- `TemperatureDifference` is an array because the endpoint's
   *  shape is channel-list-shaped in general, but the `Channel=<N>` query
   *  param scopes the response to exactly one entry in practice, so only
   *  `[0]` is ever read. */
  getTemperatureDifferenceRules(channel: number): Promise<TemperatureDifferenceRule[]> {
    return this.request(
      () => `/stw-cgi/${CGI.EVENTSOURCES_CGI}?msubmenu=${SUBMENU.TEMPERATURE_DIFFERENCE}&action=${ACTION.VIEW}&Channel=${channel}`,
      'getTemperatureDifferenceRules',
      {
        extract: (data) => {
          const channels = (data as { TemperatureDifference?: unknown }).TemperatureDifference;
          const channelEntry = Array.isArray(channels) ? (channels[0] as Record<string, unknown> | undefined) : undefined;
          const rules = channelEntry?.Rule;
          if (!Array.isArray(rules)) {
            return [];
          }
          const result: TemperatureDifferenceRule[] = [];
          for (const rule of rules as Record<string, unknown>[]) {
            const ruleName = rule.RuleName;
            const thresholdTemperature = rule.ThresholdTemperature;
            if (typeof ruleName !== 'string' || typeof thresholdTemperature !== 'number') {
              continue;
            }
            result.push({
              ruleIndex: typeof rule.RuleIndex === 'number' ? rule.RuleIndex : -1,
              ruleName,
              duration: typeof rule.Duration === 'number' ? rule.Duration : 0,
              thresholdTemperature
            });
          }
          return result;
        }
      }
    );
  }

  /** `/stw-cgi/eventsources.cgi?msubmenu=boxtemperaturedetection&action=view&Channel=<N>`
   *  -- requested directly by the user (REQ-PLY-134), with a real device
   *  capture as proof:
   *  ```json
   *  { "BoxTemperatureDetection": [ { "Channel": 1, "Enable": true,
   *      "ROIs": [ { "ROI": 1, "AreaName": "A", "PolygonCoordinates": [...] }, ... ] } ] }
   *  ```
   *  Same `Channel=<N>`-query-param-scopes-the-response shape as
   *  `getTemperatureDifferenceRules()` above (only `[0]` is read), not
   *  `getEarlyFireDetectionConfig()`'s no-`Channel=`-param/`findChannelEntry()`
   *  shape -- this endpoint's URL, unlike Early Fire Detection's, does carry
   *  `Channel=<N>` (confirmed by the user's own exact URL). `channel` is
   *  passed through 0-based, matching every sibling method here
   *  (`getTemperatureDifferenceRules`/`getEarlyFireDetectionConfig`) -- the
   *  one real sample seen so far doesn't itself prove whether the device's
   *  `eventsources.cgi` family is 0- or 1-based in absolute channel-number
   *  terms, so this follows the already-shipped sibling convention rather
   *  than guessing differently for just this one endpoint; adjust if a real
   *  multi-channel capture disproves it. */
  getBoxTemperatureDetectionConfig(channel: number): Promise<BoxTemperatureDetectionConfig | undefined> {
    return this.request(
      () => `/stw-cgi/${CGI.EVENTSOURCES_CGI}?msubmenu=${SUBMENU.BOX_TEMPERATURE_DETECTION}&action=${ACTION.VIEW}&Channel=${channel}`,
      'getBoxTemperatureDetectionConfig',
      {
        extract: (data) => {
          const channels = (data as { BoxTemperatureDetection?: unknown }).BoxTemperatureDetection;
          const channelEntry = Array.isArray(channels) ? (channels[0] as Record<string, unknown> | undefined) : undefined;
          if (channelEntry === undefined) {
            return undefined;
          }
          const rois = Array.isArray(channelEntry.ROIs) ? (channelEntry.ROIs as Record<string, unknown>[]) : [];
          return {
            channel,
            enable: channelEntry.Enable === true,
            rois: rois.map(
              (roi): BoxTemperatureDetectionRoi => ({
                roiIndex: typeof roi.ROI === 'number' ? roi.ROI : -1,
                areaName: typeof roi.AreaName === 'string' ? roi.AreaName : '',
                coordinates: Array.isArray(roi.PolygonCoordinates)
                  ? (roi.PolygonCoordinates as Record<string, unknown>[])
                      .filter((point) => typeof point.x === 'number' && typeof point.y === 'number')
                      .map((point) => ({ x: point.x as number, y: point.y as number }))
                  : []
              })
            )
          };
        }
      }
    );
  }

  /** `/stw-cgi/eventsources.cgi?msubmenu=videoanalysis2&action=view&Channel=<N>`
   *  (REQ-PLY-136, requested directly by the user with a real device capture
   *  as proof), a real response shape:
   *  ```json
   *  { "VideoAnalysis": [ { "Channel": 1, "DetectionType": "MotionDetection",
   *      "ObjectSizeByDetectionTypes": [...], "ROIs": [ { "ROI": 1, "Mode": "Inside",
   *      "SensitivityLevel": 80, "ThresholdLevel": 5, "Coordinates": [...],
   *      "HandoverIndex": 0, "Duration": 0 }, ... ] } ] }
   *  ```
   *  Same `Channel=<N>`-query-param-scopes-the-response shape as
   *  `getBoxTemperatureDetectionConfig()` above, `channel` passed through
   *  0-based for the same reason (follows the already-shipped sibling
   *  convention). Unlike that method, this one filters `VideoAnalysis` by
   *  `DetectionType === 'MotionDetection'` rather than reading `[0]` --
   *  `msubmenu=videoanalysis2` is a shared endpoint across multiple
   *  detection types on the same channel (the real capture's own entry
   *  carries an explicit `DetectionType` field, unlike `boxtemperaturedetection`'s
   *  single-purpose endpoint), so trusting array order rather than that field
   *  would silently pick up a different detection type's ROIs on a device
   *  that also has another `videoanalysis2`-family feature configured. */
  getMotionDetectionConfig(channel: number): Promise<MotionDetectionConfig | undefined> {
    return this.request(
      () => `/stw-cgi/${CGI.EVENTSOURCES_CGI}?msubmenu=${SUBMENU.VIDEO_ANALYSIS2}&action=${ACTION.VIEW}&Channel=${channel}`,
      'getMotionDetectionConfig',
      {
        extract: (data) => {
          const entries = (data as { VideoAnalysis?: unknown }).VideoAnalysis;
          const channelEntry = Array.isArray(entries)
            ? (entries as Record<string, unknown>[]).find((entry) => entry.DetectionType === 'MotionDetection')
            : undefined;
          if (channelEntry === undefined) {
            return undefined;
          }
          const rois = Array.isArray(channelEntry.ROIs) ? (channelEntry.ROIs as Record<string, unknown>[]) : [];
          return {
            channel,
            rois: rois.map(
              (roi): MotionDetectionRoi => ({
                roiIndex: typeof roi.ROI === 'number' ? roi.ROI : -1,
                coordinates: Array.isArray(roi.Coordinates)
                  ? (roi.Coordinates as Record<string, unknown>[])
                      .filter((point) => typeof point.x === 'number' && typeof point.y === 'number')
                      .map((point) => ({ x: point.x as number, y: point.y as number }))
                  : []
              })
            )
          };
        }
      }
    );
  }

  /** `/stw-cgi/eventsources.cgi?msubmenu=earlyfiredetection&action=view` --
   *  requested directly by the user, exactly as given (no `Channel=` query
   *  param; see `findChannelEntry()`'s own doc comment for why). Returns
   *  `undefined` if the device's response doesn't include `channel` at all
   *  (e.g. the device has no Early Fire Detection support, or reports a
   *  different channel set than expected). */
  getEarlyFireDetectionConfig(channel: number): Promise<EarlyFireDetectionConfig | undefined> {
    return this.request(
      () => `/stw-cgi/${CGI.EVENTSOURCES_CGI}?msubmenu=${SUBMENU.EARLY_FIRE_DETECTION}&action=${ACTION.VIEW}`,
      'getEarlyFireDetectionConfig',
      {
        extract: (data) => {
          const entry = findChannelEntry((data as { EarlyFireDetection?: unknown }).EarlyFireDetection, channel);
          if (entry === undefined) {
            return undefined;
          }
          const rules = Array.isArray(entry.Rule) ? (entry.Rule as Record<string, unknown>[]) : [];
          return {
            channel,
            enable: entry.Enable === true,
            sensitivity: typeof entry.Sensitivity === 'number' ? entry.Sensitivity : 0,
            rules: rules.map(
              (rule): EarlyFireDetectionRule => ({
                ruleIndex: typeof rule.RuleIndex === 'number' ? rule.RuleIndex : -1,
                ruleName: typeof rule.RuleName === 'string' ? rule.RuleName : '',
                duration: typeof rule.Duration === 'number' ? rule.Duration : 0,
                detectionDistance: typeof rule.DetectionDistance === 'number' ? rule.DetectionDistance : 0,
                temperatureOffsetEnable: rule.TemperatureOffsetEnable === true,
                temperatureOffset: typeof rule.TemperatureOffset === 'number' ? rule.TemperatureOffset : 0,
                thresholdTemperatureEnable: rule.ThresholdTemperatureEnable === true,
                thresholdTemperature: typeof rule.ThresholdTemperature === 'number' ? rule.ThresholdTemperature : 0,
                detectSmokeEnable: rule.DetectSmokeEnable === true,
                coordinates: Array.isArray(rule.Coordinates)
                  ? (rule.Coordinates as Record<string, unknown>[])
                      .filter((point) => typeof point.x === 'number' && typeof point.y === 'number')
                      .map((point) => ({ x: point.x as number, y: point.y as number }))
                  : []
              })
            )
          };
        }
      }
    );
  }

  /** `/stw-cgi/eventsources.cgi?msubmenu=earlyfiredetectionoptions&action=view`
   *  -- same no-`Channel=`-param shape as `getEarlyFireDetectionConfig()`
   *  above, requested directly by the user. */
  getEarlyFireDetectionOptions(channel: number): Promise<EarlyFireDetectionOptionsConfig | undefined> {
    return this.request(
      () => `/stw-cgi/${CGI.EVENTSOURCES_CGI}?msubmenu=${SUBMENU.EARLY_FIRE_DETECTION_OPTIONS}&action=${ACTION.VIEW}`,
      'getEarlyFireDetectionOptions',
      {
        extract: (data) => {
          const entry = findChannelEntry((data as { EarlyFireDetectionOptions?: unknown }).EarlyFireDetectionOptions, channel);
          if (entry === undefined) {
            return undefined;
          }
          const toRange = (value: unknown): EarlyFireDetectionTemperatureRange => {
            const record = (value ?? {}) as Record<string, unknown>;
            return { min: typeof record.Min === 'number' ? record.Min : 0, max: typeof record.Max === 'number' ? record.Max : 0 };
          };
          const temperature = (entry.Temperature ?? {}) as Record<string, unknown>;
          const temperatureOffset = (entry.TemperatureOffset ?? {}) as Record<string, unknown>;
          return {
            channel,
            temperatureUnit: typeof entry.TemperatureUnit === 'string' ? entry.TemperatureUnit : 'Celsius',
            temperature: { celsius: toRange(temperature.Celsius), fahrenheit: toRange(temperature.Fahrenheit) },
            temperatureOffset: { celsius: toRange(temperatureOffset.Celsius), fahrenheit: toRange(temperatureOffset.Fahrenheit) }
          };
        }
      }
    );
  }

  /** `/stw-cgi/eventsources.cgi?msubmenu=earlyfiredetection&action=check&
   *  Channel=<N>` -- the live temperature reading per configured rule,
   *  requested directly by the user. Not exposed publicly on its own; only
   *  `startEarlyFireDetectionPolling()` below calls it. */
  private getEarlyFireDetectionCheck(channel: number): Promise<EarlyFireDetectionReadingEventDetail> {
    return this.request(
      () => `/stw-cgi/${CGI.EVENTSOURCES_CGI}?msubmenu=${SUBMENU.EARLY_FIRE_DETECTION}&action=${ACTION.CHECK}&Channel=${channel}`,
      'getEarlyFireDetectionCheck',
      {
        extract: (data) => {
          const entry = findChannelEntry((data as { EarlyFireDetection?: unknown }).EarlyFireDetection, channel);
          const rules = entry !== undefined && Array.isArray(entry.Rule) ? (entry.Rule as Record<string, unknown>[]) : [];
          const temperatureUnit = typeof entry?.TemperatureUnit === 'string' ? entry.TemperatureUnit : undefined;
          const readings: EarlyFireDetectionReading[] = [];
          for (const rule of rules) {
            if (typeof rule.RuleIndex !== 'number') continue;
            readings.push({
              ruleIndex: rule.RuleIndex,
              ruleName: typeof rule.RuleName === 'string' ? rule.RuleName : '',
              avgTemperature: typeof rule.AvgTemperature === 'number' ? rule.AvgTemperature : 0,
              minTemperature: typeof rule.MinTemperature === 'number' ? rule.MinTemperature : 0,
              maxTemperature: typeof rule.MaxTemperature === 'number' ? rule.MaxTemperature : 0,
              temperatureUnit
            });
          }
          return { channel, temperatureUnit, readings };
        }
      }
    );
  }

  /** Starts polling `action=check` every `EARLY_FIRE_DETECTION_POLL_INTERVAL_MS`
   *  (1s, requested directly by the user) for `channel`, dispatching
   *  `EARLY_FIRE_DETECTION_READING_EVENT` on every successful tick -- see
   *  that const's own doc comment for why (unlike SIP polling) this doesn't
   *  suppress unchanged values. Restarts the interval if `channel` differs
   *  from whatever was already being polled (switching the connected
   *  channel while Show is on); a repeated call for the *same* channel is a
   *  no-op, same idempotency contract as `startSipCallPolling()`. */
  startEarlyFireDetectionPolling(channel: number): void {
    if (this.earlyFireDetectionPollHandle !== null && this.earlyFireDetectionPollChannel === channel) {
      return;
    }
    this.stopEarlyFireDetectionPolling();
    this.earlyFireDetectionPollChannel = channel;
    const generation = this.earlyFireDetectionPollGeneration;
    this.earlyFireDetectionPollHandle = setInterval(() => {
      if (this.earlyFireDetectionPollInFlight) {
        return;
      }
      this.earlyFireDetectionPollInFlight = true;
      this.getEarlyFireDetectionCheck(channel)
        .then((detail) => {
          if (generation !== this.earlyFireDetectionPollGeneration) {
            return;
          }
          this.earlyFireDetectionPollFailing = false;
          this.dispatchEvent(new CustomEvent<EarlyFireDetectionReadingEventDetail>(EARLY_FIRE_DETECTION_READING_EVENT, { detail }));
        })
        .catch((error) => {
          if (generation !== this.earlyFireDetectionPollGeneration || this.earlyFireDetectionPollFailing) {
            return;
          }
          this.earlyFireDetectionPollFailing = true;
          // Real error, not a debug trace -- same reasoning as
          // startSipCallPolling()'s own catch block. Logged once per
          // failure streak (reset by the next success).
          console.error('[SunapiManager] earlyfiredetection check poll failed', error);
        })
        .finally(() => {
          if (generation === this.earlyFireDetectionPollGeneration) {
            this.earlyFireDetectionPollInFlight = false;
          }
        });
    }, EARLY_FIRE_DETECTION_POLL_INTERVAL_MS);
  }

  stopEarlyFireDetectionPolling(): void {
    if (this.earlyFireDetectionPollHandle !== null) {
      clearInterval(this.earlyFireDetectionPollHandle);
      this.earlyFireDetectionPollHandle = null;
    }
    this.earlyFireDetectionPollChannel = null;
    this.earlyFireDetectionPollGeneration++;
    this.earlyFireDetectionPollInFlight = false;
    this.earlyFireDetectionPollFailing = false;
  }

  /** Idempotent -- a second call while already polling is a no-op, so
   *  `detectSipSupport()` can call this unconditionally on every `init()`
   *  without doubling up the interval. */
  private startSipCallPolling(): void {
    if (this.sipPollHandle !== null) {
      return;
    }
    const generation = this.sipPollGeneration;
    this.sipPollHandle = setInterval(() => {
      if (this.sipPollInFlight) {
        return;
      }
      this.sipPollInFlight = true;
      this.getSIPCallStatus()
        .then((response) => {
          if (generation !== this.sipPollGeneration) {
            return;
          }
          this.sipPollFailing = false;
          const data = response as { CallState?: SipCallState; TestCallState?: SipTestCallState };
          const nextCallState = data.CallState ?? 'Idle';
          const nextTestCallState = data.TestCallState ?? 'Idle';
          if (nextCallState === this._callState && nextTestCallState === this._testCallState) {
            return;
          }
          this._callState = nextCallState;
          this._testCallState = nextTestCallState;
          this.dispatchEvent(
            new CustomEvent<SipStateChangeEventDetail>(SIP_STATE_CHANGE_EVENT, {
              detail: { supportSIP: this._supportSIP, callState: this._callState, testCallState: this._testCallState }
            })
          );
        })
        .catch((error) => {
          // Real error, not a debug trace -- matches this codebase's convention
          // (see AttributeService.ts's raw console.error calls) of always
          // surfacing actual request failures regardless of the gated `debug`
          // config. Previously routed through `this.debugLog.debug(...)`, which
          // is a no-op unless a consumer explicitly opts into
          // `debug: { network: true, level: 'debug' }` -- so every sipcall
          // status-poll failure (401, network error, device not actually
          // supporting the endpoint despite `Network/Support/SIP`, etc.) was
          // completely silent, indistinguishable from the poll simply reporting
          // no change. Logged once per failure streak (reset by the next
          // success) so an unreachable device doesn't log twice a second.
          if (generation !== this.sipPollGeneration || this.sipPollFailing) {
            return;
          }
          this.sipPollFailing = true;
          console.error('[SunapiManager] sipcall status poll failed', error);
        })
        .finally(() => {
          if (generation === this.sipPollGeneration) {
            this.sipPollInFlight = false;
          }
        });
    }, SIP_POLL_INTERVAL_MS);
  }

  private stopSipCallPolling(): void {
    if (this.sipPollHandle !== null) {
      clearInterval(this.sipPollHandle);
      this.sipPollHandle = null;
    }
    this.sipPollGeneration++;
    this.sipPollInFlight = false;
    this.sipPollFailing = false;
  }

  private buildTimelineUri(
    sunapiURI: string,
    fromDate: string,
    toDate: string,
    channelIdList: string | undefined,
    overlappedId: string | undefined,
    type: string | undefined,
    typeParamName: string,
    defaultType: string
  ): string {
    let uri = sunapiURI;
    let from = fromDate;
    let to = toDate;
    if (this.device.deviceType === 'camera') {
      from = from.replace(/T/gi, ' ').replace(/Z/g, '');
      to = to.replace(/T/gi, ' ').replace(/Z/g, '');
    }

    if (from !== undefined) {
      uri += '&FromDate=' + from;
    } else {
      throw new SunapiException();
    }
    if (to !== undefined) {
      uri += '&ToDate=' + to;
    } else {
      throw new SunapiException();
    }
    if (channelIdList !== undefined) {
      uri += '&' + PARAMS.CHANNEL_ID_LIST + '=' + channelIdList;
    }
    if (typeof overlappedId !== 'undefined') {
      uri += '&' + PARAMS.OVERLAPPED_ID + '=' + overlappedId;
    }
    uri += typeof type !== 'undefined' ? `&${typeParamName}=${type}` : `&${typeParamName}=${defaultType}`;
    return uri;
  }

  /**
   * `buildUri` runs *inside* the Promise executor, not before it — matching
   * legacy, where URI construction (and any parameter-validation throw
   * within it, e.g. getOverlappedIdList/getTimeline's SunapiException) lives
   * directly inside `new Promise(function (resolve, reject) {...})`. A throw
   * there doesn't propagate to the caller: the Promise constructor's own
   * implicit try/catch converts it into a rejected promise. Moving URI
   * construction outside the executor (as an earlier draft of this port did)
   * would incorrectly turn that into a synchronous throw instead.
   */
  private request<T = unknown>(
    buildUri: () => string,
    place: string,
    opts: { extract?: (data: Record<string, unknown>) => T; includeUriPlaceInCatch?: boolean } = {}
  ): Promise<T> {
    const sunapiClient = this._sunapiClient!;
    return new Promise<T>((resolve, reject) => {
      const sunapiURI = buildUri();
      try {
        sunapiClient.get(
          sunapiURI,
          {},
          (response) => {
            const data = unwrapResponse(response);
            resolve(opts.extract ? opts.extract(data) : (data as unknown as T));
          },
          (errorData) => {
            errorData.uri = sunapiURI;
            errorData.place = 'sunapiManager.js:' + place;
            reject(errorData);
          },
          '',
          this.device.async ? true : false
        );
      } catch (error) {
        // NOTE: legacy also sets a `uri` field on this RTSPOverWebSocketError's options in
        // getAttributes's catch block specifically — but RTSPOverWebSocketBaseError's
        // constructor never reads or stores an `options.uri`, so it's a
        // no-op dropped here rather than carried as dead state.
        throw new RTSPOverWebSocketError(
          opts.includeUriPlaceInCatch
            ? { errorCode: fromHex('0x0700'), place: 'SunapiManager.ts:' + place, message: (error as Error).message }
            : { errorCode: fromHex('0x0700'), message: (error as Error).message }
        );
      }
    });
  }
}
