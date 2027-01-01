import type { OnvifAnalyticsObject, OnvifBoxTemperatureReading, OnvifTemperaturePoint, OnvifVideoAnalyticsFrame } from '../../../util/onvifMetadata';
import { getOnvifEventColor } from './onvifEventColors';

/** REQ-PLY-139: shared border/ring thickness for both Motion Detection ROI
 *  rendering techniques (`renderMotionDetectionRoiAt()`) -- a plain CSS
 *  `border-width` for `'Rectangle'` mode, and the target ring width the
 *  `'Polygon'` mode's `clip-path` inset approximates. Also referenced by
 *  `panelStyles.ONVIF_MOTION_DETECTION_STYLE`'s own `.onvif-motion-detection-roi-rect`
 *  rule, which must stay in sync with this value by hand (CSS can't import a
 *  TS constant). REQ-PLY-146, requested directly by the user ("테두리가
 *  모던하지 못합니다" -- the outline doesn't look modern): thinned from `4`
 *  to `2` as part of a broader visual refresh (thinner line, rounded
 *  corners, a glowing accent-color palette, and a smooth eased pulse instead
 *  of a hard on/off blink) -- see `panelStyles.ONVIF_MOTION_DETECTION_STYLE`'s
 *  own updated doc comment for the full rationale. */
const MOTION_DETECTION_ROI_BORDER_WIDTH_PX = 2;

/** REQ-PLY-140: minimum vertical clearance (px) `renderObject()`'s label
 *  requires above its anchor point before placing it there in the normal
 *  "above the anchor" position -- a conservative estimate of the label's own
 *  rendered height (12px `font-size` + `2px` top/bottom padding + line-height
 *  slack), not measured via the DOM (a synchronous layout read this class
 *  deliberately avoids elsewhere -- see `renderOnvifOverlay()`'s own
 *  `ResizeObserver` comment in `RTSPOverWebSocket.ts`). Below this margin the
 *  label flips to sit just below the anchor instead -- see `renderObject()`. */
const LABEL_MIN_TOP_MARGIN_PX = 24;

/** REQ-PLY-121: whether any of `object`'s class candidates is Smoke -- used
 *  by the "Smoke" row's filtering, requested directly by the user. Matched
 *  case-insensitively against the class-type string (`onvifMetadata.ts`'s
 *  `parseClassCandidates()`/`parseStringLikelihoodTypes()` is where a real
 *  Early Fire Detection device's own "Smoke" classification actually comes
 *  from -- the standard, non-deprecated ONVIF `tt:Class/tt:Type`
 *  (`StringLikelihood`) field, confirmed against ONVIF's own published
 *  `metadatastream.xsd`, not a vendor extension as an earlier version of
 *  this codebase's comments incorrectly assumed -- `.some()` across every
 *  candidate, not just the reduced "best" one used for the label/color in
 *  `renderObject()`, so this doesn't depend on that selection's own
 *  tie-breaking order), same tolerance `getOnvifEventColor()` already
 *  applies to class-type strings elsewhere in this file's own sibling
 *  module. An object with no class candidates at all (e.g. only a
 *  `CenterOfGravity`) is never Smoke. */
function isSmokeObject(object: OnvifAnalyticsObject): boolean {
  return object.classCandidates.some((candidate) => candidate.type.toLowerCase() === 'smoke');
}

/** REQ-PLY-128: same shape as `isSmokeObject()` above, for the sibling
 *  "Fire" row -- requested directly by the user alongside two real device
 *  captures, one classified `Smoke` and the other `Fire`, proving a real
 *  Early Fire Detection device reports both as genuinely distinct
 *  detections rather than one implying the other. */
function isFireObject(object: OnvifAnalyticsObject): boolean {
  return object.classCandidates.some((candidate) => candidate.type.toLowerCase() === 'fire');
}

export interface OnvifOverlaySize {
  width: number;
  height: number;
}

/** One currently-active (`State === true`) Temperature Difference rule,
 *  joined by `RTSPOverWebSocket` from the live ONVIF `RuleName`/`State`
 *  event and the rule's own `ThresholdTemperature` (fetched once via
 *  `SunapiManager.getTemperatureDifferenceRules()`, since the live event
 *  itself carries no threshold value) -- requested directly by the user.
 *  Unlike `OnvifBoxTemperatureReading`, this has no coordinates at all: the
 *  rule engine compares two Box Temperature Detection sources against a
 *  threshold, not a screen location, so it renders as a fixed-position
 *  banner rather than a point-anchored dot. */
export interface OnvifTemperatureDifferenceState {
  ruleName: string;
  thresholdTemperature: number;
}

/** One Early Fire Detection rule to draw (requested directly by the user) --
 *  `RTSPOverWebSocket` merges this from two independent sources: the static
 *  rule catalog (`ruleName`/`coordinates`, fetched once via
 *  `SunapiManager.getEarlyFireDetectionConfig()` when the "Early Fire
 *  Detection" toggle turns on) and the live 1s-polled reading
 *  (`avg`/`min`/`maxTemperature`, joined by `ruleIndex` -- see
 *  `SunapiManager.EarlyFireDetectionReading`'s own doc comment). The
 *  temperature fields are optional because the rule catalog can arrive
 *  before the first poll response does; the box/label still draw (using
 *  just `ruleName`) in that gap rather than waiting for both. */
export interface EarlyFireDetectionOverlayRule {
  ruleIndex: number;
  ruleName: string;
  coordinates: { x: number; y: number }[];
  avgTemperature?: number;
  minTemperature?: number;
  maxTemperature?: number;
  temperatureUnit?: string;
}

/** One configured Box Temperature Detection ROI to draw (REQ-PLY-134,
 *  requested directly by the user with a real device capture as proof) --
 *  `RTSPOverWebSocket` passes the static ROI catalog fetched once via
 *  `SunapiManager.getBoxTemperatureDetectionConfig()`, same "static
 *  per-channel config, independent of the live analytics stream" shape as
 *  `EarlyFireDetectionOverlayRule`'s own `coordinates`. `areaName` is the key
 *  `render()` looks up each box's color by in `temperatureAlarmStates` below
 *  -- not `roiIndex`, since that's what the live `TemperatureAlarm` ONVIF
 *  event itself is joined by (see `onvifMetadata.ts`'s
 *  `OnvifTemperatureAlarmEvent`'s own doc comment). */
export interface OnvifTemperatureRoi {
  areaName: string;
  coordinates: { x: number; y: number }[];
}

/** One area's latest known `TemperatureAlarm` state, keyed by `areaName` --
 *  `RTSPOverWebSocket` flattens its own accumulate-by-`areaName`,
 *  always-replace-never-delete map (see that class's
 *  `mergeTemperatureAlarmEvents()`) to this array fresh on every render, same
 *  shape as `differenceStates`'s own flattened-Map-to-array pattern. */
export interface OnvifTemperatureAlarmState {
  areaName: string;
  alarmActive: boolean;
}

/** One configured Motion Detection ROI to draw (REQ-PLY-136, requested
 *  directly by the user with a real device capture as proof) --
 *  `RTSPOverWebSocket` passes the static ROI catalog fetched once via
 *  `SunapiManager.getMotionDetectionConfig()`, same "static per-channel
 *  config, independent of the live analytics stream" shape as
 *  `OnvifTemperatureRoi`'s own `coordinates`. `roiIndex` is this endpoint's
 *  own `ROI` number (1-based) -- the key `render()` matches against
 *  `motionDetectionWindows` (`roiIndex === windowIndex + 1`) to decide
 *  whether this specific box should currently blink. */
export interface OnvifMotionDetectionRoi {
  roiIndex: number;
  coordinates: { x: number; y: number }[];
}

export interface OnvifOverlayRenderInput {
  frame: OnvifVideoAnalyticsFrame | null;
  /** Currently-active Motion Detection window indices (REQ-PLY-131, requested
   *  directly by the user), 0-based per `tt:Key/tt:SimpleItemDescription`'s `Window`
   *  value -- rendered as "Motion Detection N" (`N = index + 1`) labels at
   *  the bottom of the video plus a blinking border around it, independent
   *  of `frame`/`temperatureReadings`/`differenceStates`/
   *  `earlyFireDetectionRules` above, gated by its own
   *  `setMotionDetectionVisible()` flag. `RTSPOverWebSocket` passes every
   *  window whose most recent `Motion`/`State` event was active, same
   *  accumulate-by-key-then-flatten shape `differenceStates` already uses. */
  motionDetectionWindows?: number[];
  /** Configured Motion Detection ROI boxes to draw (REQ-PLY-136, requested
   *  directly by the user) -- coordinate-mapped like `frame.objects`'/
   *  `earlyFireDetectionRules`' bounding boxes, gated by the same
   *  `setMotionDetectionVisible()` flag `motionDetectionWindows` above uses
   *  (not a separate toggle -- both surfaces belong to the one "Motion
   *  Detection" row). Each box's `roiIndex` is matched against
   *  `motionDetectionWindows` above (`roiIndex === windowIndex + 1`,
   *  confirmed by explicit user answer) to decide whether that specific box
   *  blinks -- see `renderMotionDetectionRoiAt()`. */
  motionDetectionRois?: OnvifMotionDetectionRoi[];
  /** REQ-PLY-138, requested directly by the user: `attributes.cgi`'s
   *  device-wide `Eventsource/Support/ROIType` (`"Polygon"`/`"Rectangle"`)
   *  decides how `motionDetectionRois` above's `coordinates` are
   *  interpreted -- `"Polygon"` (up to `attributes.cgi`'s `Eventsource/Limit/MaxROI`
   *  points, `8` on the reporting device) draws the exact polygon outline
   *  (REQ-PLY-137's `clip-path` fix); `"Rectangle"` means exactly two points,
   *  `[topLeft, bottomRight]`, and MUST NOT be `clip-path`-ed as a polygon
   *  (a 2-point `clip-path: polygon(...)` is invalid CSS) -- just drawn as
   *  the plain axis-aligned rectangle those two corners already describe.
   *  Defaults to `'Polygon'` when not passed (this element has no
   *  `attributes.cgi` access of its own -- see `RTSPOverWebSocket.ts`'s
   *  `motionDetectionRoiType` property comment for why that specific
   *  default), preserving REQ-PLY-137's already-verified real-capture
   *  behavior for a consuming page that hasn't been updated to pass this
   *  property yet. */
  motionDetectionRoiType?: 'Rectangle' | 'Polygon';
  /** Radiometry Min/Max readings, one per configured detection area/`ItemID`
   *  (requested directly by the user, see
   *  `docs/player/10-onvif-metadata-overlay.md`) -- rendered independently of
   *  `frame` above, gated by its own `setTemperatureVisible()` flag rather
   *  than the "ONVIF Event" toggle's `visible`. A real device sends one
   *  `ItemID`'s reading per metadata message, not all areas batched into
   *  one -- `RTSPOverWebSocket` accumulates the latest reading per `ItemID`
   *  across messages and passes the full current set here every render. */
  temperatureReadings?: OnvifBoxTemperatureReading[];
  /** Currently-active Temperature Difference rules (requested directly by
   *  the user) -- rendered as a fixed-position banner, independent of
   *  `videoIntrinsicSize`/`containerSize` below (no coordinate mapping
   *  applies, see `OnvifTemperatureDifferenceState`'s own doc comment), and
   *  gated by its own `setDifferenceVisible()` flag. `RTSPOverWebSocket`
   *  passes every rule whose most recent `State` event was `true`, keyed by
   *  `RuleName` the same accumulate-don't-replace way `temperatureReadings`
   *  is keyed by `ItemID`. */
  differenceStates?: OnvifTemperatureDifferenceState[];
  /** Early Fire Detection rules to draw (requested directly by the user) --
   *  coordinate-mapped like `frame.objects`' bounding boxes (see
   *  `EarlyFireDetectionOverlayRule`'s own doc comment), gated by its own
   *  `setEarlyFireDetectionVisible()` flag. */
  earlyFireDetectionRules?: EarlyFireDetectionOverlayRule[];
  /** Configured Box Temperature Detection ROI boxes to draw (REQ-PLY-134,
   *  requested directly by the user) -- coordinate-mapped like
   *  `frame.objects`'/`earlyFireDetectionRules`' bounding boxes, gated by its
   *  own `setTemperatureRoiVisible()` flag, colored per-box from
   *  `temperatureAlarmStates` below. */
  temperatureRois?: OnvifTemperatureRoi[];
  /** Each area's latest known `TemperatureAlarm` state (REQ-PLY-134) -- see
   *  `OnvifTemperatureAlarmState`'s own doc comment. */
  temperatureAlarmStates?: OnvifTemperatureAlarmState[];
  /** Currently-active Fire Detection rule names (REQ-PLY-141, requested
   *  directly by the user with two real device captures as proof), from the
   *  live `tns1:RuleEngine/Detection/EarlyFireDetection` ONVIF Event
   *  (`onvifMetadata.ts`'s `OnvifEarlyFireDetectionEvent`) -- rendered as
   *  "Fire Detection <RuleName>" labels at the bottom of the video (REQ-PLY-144:
   *  sharing one row with the other four event types below and Motion
   *  Detection's own `motionDetectionWindows`, see
   *  `bottomEventLabelsContainer`'s own field comment), gated by its own
   *  independent toggle (`setFireDetectionVisible()`), per explicit user
   *  answer (a deliberately separate row from the pre-existing, unrelated
   *  "Early Fire Detection" row -- see that type's own "Naming note").
   *  `RTSPOverWebSocket` passes every `RuleName` whose most recent `State`
   *  event was `true`, added/removed immediately on each transition (this
   *  event is confirmed bidirectional, not one-shot -- see that type's own
   *  doc comment). */
  fireDetectionRuleNames?: string[];
  /** Currently-active Digital Input alarm IDs (REQ-PLY-142, requested
   *  directly by the user), from the live `tns1:Device/tns1:Trigger/
   *  tnssamsung:DigitalInput` ONVIF Event (`onvifMetadata.ts`'s
   *  `OnvifDigitalInputEvent`) -- rendered as `"Digital Input <AlarmInID>"`
   *  labels, same shared-row placement as `fireDetectionRuleNames` above but
   *  its own independent toggle (`setDigitalInputVisible()`). */
  digitalInputIds?: string[];
  /** Currently-active Relay tokens (REQ-PLY-142, requested directly by the
   *  user), from the live `tns1:Device/tns1:Trigger/tns1:Relay` ONVIF Event
   *  (`onvifMetadata.ts`'s `OnvifRelayEvent`) -- rendered as `"Relay <N>"`
   *  labels (`N` extracted from the token's own trailing digits, see
   *  `renderBottomEventLabels()`), same shape as `digitalInputIds` above,
   *  own independent toggle (`setRelayVisible()`). */
  relayTokens?: string[];
  /** Currently-active Audio Detection source tokens (REQ-PLY-142, requested
   *  directly by the user), from the live `tns1:AudioSource/
   *  tnssamsung:AudioDetection` ONVIF Event (`onvifMetadata.ts`'s
   *  `OnvifAudioDetectionEvent`) -- rendered as a plain `"Audio Detection"`
   *  label (no per-token suffix, see `audioDetectionVisible`'s own field
   *  comment), own independent toggle (`setAudioDetectionVisible()`). */
  audioDetectionTokens?: string[];
  /** The video's own intrinsic (decoded) pixel resolution -- what
   *  `onRTSPOverWebSocketResize` already tracks as `videoWidth`/`videoHeight`. */
  videoIntrinsicSize: OnvifOverlaySize;
  /** The element's own rendered CSS box (what the video/canvas element is
   *  actually laid out at, e.g. `clientWidth`/`clientHeight`) -- NOT
   *  necessarily the same aspect ratio as `videoIntrinsicSize` once
   *  `object-fit: contain` letterboxes/pillarboxes it. */
  containerSize: OnvifOverlaySize;
}

interface RenderedRect {
  offsetX: number;
  offsetY: number;
  scale: number;
}

/**
 * Mounts an absolutely-positioned `<div>` overlay on top of the video/canvas
 * element and draws ONVIF `VideoAnalytics` bounding boxes/labels onto it as
 * plain positioned `<div>`s (a bordered box `<div>` plus a label `<div>` per
 * object) -- not SVG. See `docs/player/10-onvif-metadata-overlay.md` for the
 * full reference and `docs/DESIGN.md` §2.7 for the coordinate-mapping
 * algorithm.
 */
export class OnvifOverlay {
  private readonly container: HTMLDivElement;

  /** One `<div class="onvif-overlay-box">`/`<div class="onvif-overlay-label">`
   *  pair per pool slot, index-aligned with `frame.objects` on the most
   *  recent `render()` call that actually drew something. Real problem,
   *  found live via a benchmark (see `docs/player/10-onvif-metadata-overlay.md`'s
   *  History): the original implementation did a full `removeChild` sweep
   *  plus fresh `createElement`/`appendChild` for every object on *every*
   *  `render()` call, i.e. on every single metadata frame -- real ONVIF
   *  analytics streams can send one of those per video frame while an event
   *  is active, so this was continuous DOM churn directly competing with
   *  video decode/paint on the same main thread, not an occasional cost.
   *  Reusing the same nodes across consecutive frames with the same object
   *  count (the common case for a tracked object) turns that into plain
   *  style-property writes on already-attached elements. This does NOT
   *  reintroduce cross-frame object tracking -- see `renderObject()`'s own
   *  comment -- every property on every pooled node is still fully
   *  recomputed from scratch each `render()` call; only the DOM node
   *  *objects themselves* are recycled. */
  private readonly boxPool: HTMLDivElement[] = [];
  private readonly labelPool: HTMLDivElement[] = [];

  /** The user's own ON/OFF preference (the "ONVIF Event" switch), independent
   *  of `suppressedByControls` below -- see `setVisible()`/`setSuppressed()`. */
  private visible = false;
  /** True while the native `<video controls>` bar is showing. This container
   *  is `position: absolute`, so -- same as `RTSPOverWebSocket`'s own
   *  `videoContainerElement` (see `applyVideoContainerVisibility()`'s doc
   *  comment) -- it paints above the video's native controls (including the
   *  overflow "more options" popup) regardless of DOM order or its own
   *  `pointer-events: none`, whenever it isn't `hidden`. Forcing it hidden
   *  while controls are showing, regardless of the user's own switch state,
   *  keeps that popup from being visually swallowed; `setVisible()` isn't
   *  touched by this so the user's preference is restored the moment
   *  controls are turned back off. */
  private suppressedByControls = false;

  /** A second, independent overlay surface for the Radiometry Min/Max
   *  coordinate dots (requested directly by the user) -- deliberately a
   *  *separate* `<div>` from `container` above, not more pooled children of
   *  it: `container`'s own `hidden` is driven solely by `visible` (the
   *  "ONVIF Event" toggle), and its box/label rendering never checks
   *  `visible` itself (only the container's `hidden` hides them) -- sharing
   *  one container between two independently-toggleable features would mean
   *  turning `temperatureVisible` on while `visible` is off unhides
   *  whatever's currently sitting in `boxPool`/`labelPool` too. A second
   *  container sidesteps that without touching the existing, already-correct
   *  box/label logic at all. */
  private readonly temperatureContainer: HTMLDivElement;
  /** One Max-dot/Min-dot/Max-label/Min-label quad per pool slot, index-aligned
   *  with the most recently rendered `temperatureReadings` array -- same
   *  pooling reasoning as `boxPool`/`labelPool` above (avoid DOM churn on
   *  every metadata message), grown/shrunk by `resizeTemperaturePool()`.
   *  Unlike `boxPool`/`labelPool`, slot count varies with how many detection
   *  areas (`ItemID`s) the device is currently reporting, not a per-frame
   *  object count. Each dot gets its *own* label (not one shared label per
   *  reading) -- real bug, reported directly by the user: an earlier version
   *  had a single label anchored under the Max dot only, so the Min
   *  coordinate's `AreaName` never showed at all. */
  private readonly maxTemperatureDotPool: HTMLDivElement[] = [];
  private readonly minTemperatureDotPool: HTMLDivElement[] = [];
  private readonly maxTemperatureLabelPool: HTMLDivElement[] = [];
  private readonly minTemperatureLabelPool: HTMLDivElement[] = [];
  /** The user's own "Coordinate" switch state (Temperature context-menu
   *  group), independent of `visible`/`suppressedByControls`. */
  private temperatureVisible = false;

  /** A *third* independent overlay surface, for the Temperature Difference
   *  banner (requested directly by the user) -- same "second container"
   *  reasoning as `temperatureContainer` above (an independent toggle needs
   *  an independent `hidden` gate), but this one is NOT `inset: 0`/full-size
   *  like the other two: it has no coordinates to map at all (see
   *  `OnvifTemperatureDifferenceState`'s own doc comment), so it's a small
   *  fixed-position corner box instead. */
  private readonly differenceContainer: HTMLDivElement;
  /** One badge per pool slot, index-aligned with the most recently rendered
   *  `differenceStates` array -- same pooling reasoning as the other pools
   *  above. Slot count varies with how many rules are simultaneously active
   *  (`State === true`), per the user's explicit choice to show every active
   *  rule at once rather than only the most recent. */
  private readonly differenceBadgePool: HTMLDivElement[] = [];
  /** The user's own "Difference" switch state (Temperature context-menu
   *  group), independent of `visible`/`temperatureVisible`/
   *  `suppressedByControls`. */
  private differenceVisible = false;

  /** The user's own "Smoke"/"Fire" switch states (Onvif Event context-menu
   *  group, requested directly by the user) -- independent toggles, both
   *  reusing the existing "ONVIF Event" pool/container rather than adding
   *  parallel ones, since a channel only ever shows one of "plain ONVIF
   *  Event" (every object, `visible`) or "Onvif Event group" (Smoke/Fire
   *  filtered, these two flags) at a time -- see
   *  `RTSPOverWebSocket.applyOnvifEventMenuStructure()`. Independent of each
   *  other: both, either, or neither can be on simultaneously (a real Early
   *  Fire Detection device reports Smoke and Fire as genuinely distinct
   *  detections, confirmed live with two separate captures, one of each
   *  type). `render()` filters `frame.objects` down to the union of
   *  whichever of `isSmokeObject()`/`isFireObject()` is currently enabled. */
  private smokeVisible = false;
  private fireVisible = false;

  /** A *fourth* independent overlay surface, for Early Fire Detection rule
   *  boxes/labels (requested directly by the user) -- same "second
   *  container" reasoning as `temperatureContainer`/`differenceContainer`
   *  above: an independent toggle ("Early Fire Detection" Show/Hide) needs
   *  an independent `hidden` gate that doesn't touch the "Smoke" row's own
   *  `visible`/`container`. Unlike `differenceContainer`, this one *is*
   *  `inset: 0`/full-size like `container`/`temperatureContainer`, since
   *  each rule's `Coordinates` maps onto the video the same way
   *  `tt:BoundingBox` does. */
  private readonly earlyFireDetectionContainer: HTMLDivElement;
  /** One box/label pair per pool slot, index-aligned with the most recently
   *  rendered `earlyFireDetectionRules` array -- same pooling reasoning as
   *  `boxPool`/`labelPool`. A separate pool from `boxPool`/`labelPool`
   *  rather than sharing it, for the same reason `earlyFireDetectionContainer`
   *  is a separate container: independently toggleable, and a rule's box
   *  needs to keep showing even while the "Smoke"/"ONVIF Event" row's own
   *  toggle is off. */
  private readonly earlyFireDetectionBoxPool: HTMLDivElement[] = [];
  private readonly earlyFireDetectionLabelPool: HTMLDivElement[] = [];
  /** The user's own "Early Fire Detection" Show/Hide switch state (Onvif
   *  Event context-menu group), independent of `visible`/`smokeVisible`/
   *  `fireVisible`/`suppressedByControls`. */
  private earlyFireDetectionVisible = false;

  /** A *fifth* independent overlay surface, for the Motion Detection ROI
   *  boxes (REQ-PLY-131/136, requested directly by the user) -- same
   *  "second container" reasoning as `temperatureContainer`/`differenceContainer`/
   *  `earlyFireDetectionContainer` above: an independent "Motion Detection"
   *  Show/Hide toggle needs an independent `hidden` gate. `inset: 0`/
   *  full-size like `container`/`temperatureContainer`/
   *  `earlyFireDetectionContainer`, since the ROI boxes are positioned
   *  against the *rendered video rect* (`computeRenderedRect()`), not a
   *  fixed screen corner like `differenceContainer`. REQ-PLY-144: this
   *  container used to also hold a `motionDetectionLabelsWrapper`/
   *  `motionDetectionLabelPool` bottom-label row of its own -- moved out into
   *  the shared `bottomEventLabelsContainer` below (see that field's own
   *  comment for why); this container now holds only the ROI boxes. */
  private readonly motionDetectionContainer: HTMLDivElement;
  /** One box/label pair per pool slot, index-aligned with the most recently
   *  rendered `motionDetectionRois` array -- same pooling reasoning as
   *  `earlyFireDetectionBoxPool`/`temperatureRoiBoxPool`. REQ-PLY-136,
   *  requested directly by the user: supersedes the original REQ-PLY-131
   *  design (a single border blinking around the *whole* video whenever any
   *  window was active) -- once a real ROI catalog
   *  (`SunapiManager.getMotionDetectionConfig()`) made the *specific*
   *  configured zone's shape available, each box now statically outlines its
   *  own ROI and only *that* ROI's box blinks (via the `.active` class,
   *  `panelStyles.ONVIF_MOTION_DETECTION_STYLE`'s `@keyframes`) when its
   *  `roiIndex` matches a currently-active window -- see
   *  `renderMotionDetectionRoiAt()`. Unlike `earlyFireDetectionBoxPool`'s
   *  fixed orange border, this box's static/blinking state is recomputed
   *  every render, same "color/state depends on live data" shape
   *  `temperatureRoiBoxPool` already established. REQ-PLY-139: the outline
   *  is always a hollow border/ring (`.onvif-motion-detection-roi-rect`/`-ring`
   *  CSS classes) with a transparent interior, never a filled region -- a
   *  same-day follow-up to REQ-PLY-137/138's own filled-interior design,
   *  which visibly obscured the video underneath a large ROI. */
  private readonly motionDetectionRoiBoxPool: HTMLDivElement[] = [];
  private readonly motionDetectionRoiLabelPool: HTMLDivElement[] = [];
  /** The user's own "Motion Detection" switch state (Onvif Event
   *  context-menu group), independent of `visible`/`smokeVisible`/
   *  `fireVisible`/`earlyFireDetectionVisible`/`suppressedByControls`. */
  private motionDetectionVisible = false;

  /** A *sixth* independent overlay surface, for Box Temperature Detection
   *  ROI boxes (REQ-PLY-134, requested directly by the user) -- same
   *  "second container" reasoning as `earlyFireDetectionContainer`/
   *  `motionDetectionContainer` above: an independent "Temperature" Show/Hide
   *  toggle needs an independent `hidden` gate. `inset: 0`/full-size like
   *  `earlyFireDetectionContainer`, since each ROI's `coordinates` maps onto
   *  the video the same way `EarlyFireDetectionOverlayRule.coordinates`
   *  does. */
  private readonly temperatureRoiContainer: HTMLDivElement;
  /** One box/label pair per pool slot, index-aligned with the most recently
   *  rendered `temperatureRois` array -- same pooling reasoning as
   *  `earlyFireDetectionBoxPool`/`earlyFireDetectionLabelPool`. A separate
   *  pool rather than sharing either of the other two coordinate-mapped
   *  pools, for the same "independently toggleable" reason those are
   *  separate from each other and from `boxPool`/`labelPool`. Unlike
   *  `earlyFireDetectionBoxPool`'s fixed orange border, each box's color is
   *  recomputed every render from the matching `temperatureAlarmStates`
   *  entry -- see `renderTemperatureRoiAt()`. */
  private readonly temperatureRoiBoxPool: HTMLDivElement[] = [];
  private readonly temperatureRoiLabelPool: HTMLDivElement[] = [];
  /** The user's own "Temperature" Show/Hide switch state (Onvif Event
   *  context-menu group, folded in from the former standalone "Temperature"
   *  group per REQ-PLY-135), independent of every other flag above. */
  private temperatureRoiVisible = false;

  /** The user's own "Fire Detection" switch state (Onvif Event context-menu
   *  group), independent of every other flag above -- see
   *  `bottomEventLabelsContainer`'s own comment for why this no longer drives
   *  a dedicated container of its own. */
  private fireDetectionVisible = false;

  /** The user's own "Digital Input" switch state (Onvif Event context-menu
   *  group, REQ-PLY-142) -- see `bottomEventLabelsContainer`'s own comment. */
  private digitalInputVisible = false;

  /** The user's own "Relay" switch state (Onvif Event context-menu group,
   *  REQ-PLY-142) -- see `bottomEventLabelsContainer`'s own comment. `N` in
   *  the eventual `"Relay <N>"` label is the trailing digit(s) of the
   *  event's own `RelayToken` (e.g. `"Relay-1"` -> `"Relay 1"`), extracted
   *  in `renderBottomEventLabels()` below since `onvifMetadata.ts`/
   *  `RTSPOverWebSocket` pass the raw token through unparsed. */
  private relayVisible = false;

  /** The user's own "Audio Detection" switch state (Onvif Event
   *  context-menu group, REQ-PLY-142) -- see `bottomEventLabelsContainer`'s
   *  own comment. The eventual label text carries no per-source identifier
   *  (every real capture seen so far has exactly one `AudioSourceToken`) --
   *  a device with more than one simultaneously active audio source would
   *  render two visually-identical "Audio Detection" labels side by side,
   *  indistinguishable from one another; not fixed, since this hasn't been
   *  observed on any real device and the user's own example format was the
   *  plain, unsuffixed label. */
  private audioDetectionVisible = false;

  /** REQ-PLY-144, real bug reported directly by the user with a screenshot:
   *  Motion Detection/Fire Detection/Digital Input/Relay/Audio Detection
   *  each used to own a *separate* bottom-anchored label row/container
   *  (REQ-PLY-131/141/142), every one of them independently computing the
   *  identical `rendered.offsetY + renderedHeight - 8` / `translateY(-100%)`
   *  position -- correct in isolation, but the moment more than one was
   *  visible at once (e.g. Motion Detection *and* Digital Input both On),
   *  their rows rendered directly on top of each other, producing illegible
   *  overlapping text (confirmed live: "Motion Dete[ction]"/"Digital Input
   *  1"/"...n Detection 6" all smashed into one line). Fixed by merging all
   *  five into this ONE shared container/wrapper/pool -- each type still
   *  has its own independent `xVisible` flag (still decides whether *that*
   *  type's labels are included), but the actual text badges are collected
   *  into one combined, alphabetized-within-type list and laid out via the
   *  wrapper's own ordinary `flex-wrap` flow, the same way Motion
   *  Detection's own row already avoided overlap *within* itself for
   *  multiple simultaneously-active windows -- now extended to avoid overlap
   *  *across* the five event types too. `inset: 0`/full-size like every
   *  other coordinate-mapped surface; unlike those, `hidden` is driven only
   *  by `suppressedByControls` (starts `false`, not `true` -- there is no
   *  single "on/off" flag for a *shared* row, content presence/absence is
   *  what actually shows/hides it, via `renderBottomEventLabels()`'s own
   *  `display: none` when the combined list is empty). See
   *  `renderBottomEventLabels()` below. */
  private readonly bottomEventLabelsContainer: HTMLDivElement;
  private readonly bottomEventLabelsWrapper: HTMLDivElement;
  /** One label per pool slot, index-aligned with the most recently rendered,
   *  combined label-text list `renderBottomEventLabels()` builds. */
  private readonly bottomEventLabelPool: HTMLDivElement[] = [];

  /** What is shown now, for a capture with the overlay (REQ-PLY-164). */
  get visibleLayers(): HTMLElement[] {
    return [
      this.container, this.temperatureContainer, this.differenceContainer, this.earlyFireDetectionContainer,
      this.motionDetectionContainer, this.temperatureRoiContainer, this.bottomEventLabelsContainer
    ].filter((layer) => !layer.hidden);
  }

  constructor(hostElement: HTMLElement) {
    this.container = document.createElement('div');
    this.container.setAttribute('class', 'onvif-overlay');
    // pointer-events: none is load-bearing -- this overlay fully covers the
    // video/canvas element underneath it; without this, it would swallow
    // clicks meant to open the context menu.
    this.container.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    this.container.hidden = true;
    hostElement.appendChild(this.container);

    this.temperatureContainer = document.createElement('div');
    this.temperatureContainer.setAttribute('class', 'onvif-temperature-overlay');
    this.temperatureContainer.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    this.temperatureContainer.hidden = true;
    hostElement.appendChild(this.temperatureContainer);

    // Fixed top-left corner box, not inset:0 -- no coordinates to map here
    // (see OnvifTemperatureDifferenceState's own doc comment), so this
    // doesn't need to cover the whole video the way the other two do.
    this.differenceContainer = document.createElement('div');
    this.differenceContainer.setAttribute('class', 'onvif-temperature-difference-overlay');
    this.differenceContainer.style.cssText =
      'position:absolute;top:8px;left:8px;display:flex;flex-direction:column;gap:4px;pointer-events:none;';
    this.differenceContainer.hidden = true;
    hostElement.appendChild(this.differenceContainer);

    this.earlyFireDetectionContainer = document.createElement('div');
    this.earlyFireDetectionContainer.setAttribute('class', 'onvif-early-fire-detection-overlay');
    this.earlyFireDetectionContainer.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    this.earlyFireDetectionContainer.hidden = true;
    hostElement.appendChild(this.earlyFireDetectionContainer);

    this.motionDetectionContainer = document.createElement('div');
    this.motionDetectionContainer.setAttribute('class', 'onvif-motion-detection-overlay');
    this.motionDetectionContainer.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    this.motionDetectionContainer.hidden = true;
    hostElement.appendChild(this.motionDetectionContainer);

    this.temperatureRoiContainer = document.createElement('div');
    this.temperatureRoiContainer.setAttribute('class', 'onvif-temperature-roi-overlay');
    this.temperatureRoiContainer.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    this.temperatureRoiContainer.hidden = true;
    hostElement.appendChild(this.temperatureRoiContainer);

    // REQ-PLY-144: the single shared bottom-label row for Motion Detection/
    // Fire Detection/Digital Input/Relay/Audio Detection -- see
    // `bottomEventLabelsContainer`'s own field comment. hidden starts
    // `false` (unlike every other container above, which start `true`):
    // there's no single toggle for a *shared* row, so `renderBottomEventLabels()`'s
    // own `display: none` on the wrapper (not this container's `hidden`) is
    // what actually hides it while every type's list is empty.
    this.bottomEventLabelsContainer = document.createElement('div');
    this.bottomEventLabelsContainer.setAttribute('class', 'onvif-bottom-event-labels-overlay');
    this.bottomEventLabelsContainer.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    hostElement.appendChild(this.bottomEventLabelsContainer);

    this.bottomEventLabelsWrapper = document.createElement('div');
    this.bottomEventLabelsWrapper.setAttribute('class', 'onvif-bottom-event-labels');
    this.bottomEventLabelsWrapper.style.cssText =
      'position:absolute;display:none;flex-direction:row;flex-wrap:wrap;justify-content:center;gap:4px;pointer-events:none;';
    this.bottomEventLabelsContainer.appendChild(this.bottomEventLabelsWrapper);
  }

  /** Static per-dot styling (position/size/color/border/pointer-events) set
   *  once here, at creation time -- same "static once, dynamic per render"
   *  split as `resizePool()`'s box/label pair below. Red for Max, blue for
   *  Min, per the user's explicit request. `6px` (was `10px`) -- reported
   *  directly by the user as too large; shrunk alongside the label redesign
   *  below since a smaller dot needs a correspondingly smaller label offset. */
  private createTemperatureDot(className: string, color: string): HTMLDivElement {
    const dot = document.createElement('div');
    dot.setAttribute('class', 'onvif-temperature-dot ' + className);
    dot.style.cssText =
      'position:absolute;width:6px;height:6px;border-radius:50%;' +
      `background:${color};border:1px solid #FFFFFF;box-shadow:0 0 1px rgba(0,0,0,0.8);` +
      'transform:translate(-50%,-50%);pointer-events:none;display:none;';
    return dot;
  }

  /** One label per dot (not one shared label per reading, see
   *  `maxTemperatureLabelPool`'s own field comment) -- real bug fix,
   *  reported directly by the user: `AreaName` never showed at the Min
   *  coordinate because only one label existed, anchored under Max. Also
   *  redesigned smaller/more compact in the same report ("dot이 너무
   *  크다... 더 작고 더 효율적인 형식"): shows the reading's own temperature
   *  alongside its area/`ItemID` (`"A 417.7°"`) rather than area name alone,
   *  which packs more information into the one small tag each dot needs
   *  anyway instead of adding a second, separate element for the value.
   *  Positioned below the dot (`transform: translateY` only, no `-50%` on Y,
   *  unlike the dots themselves) rather than above like
   *  `onvif-overlay-label` -- requested directly by the user ("Coordinate
   *  아래 AreaName 의 값을 표시"). Still centered horizontally on the point
   *  (`translateX(-50%)`); the `5px` Y-offset (was `8px`) matches the
   *  smaller `6px` (was `10px`) dot radius. */
  private createTemperatureLabel(): HTMLDivElement {
    const label = document.createElement('div');
    label.setAttribute('class', 'onvif-temperature-label');
    label.style.cssText =
      'position:absolute;transform:translate(-50%, 5px);color:#FFFFFF;font-family:sans-serif;' +
      'font-size:9px;line-height:1.4;padding:0 3px;white-space:nowrap;pointer-events:none;' +
      'background:rgba(0,0,0,0.65);border-radius:2px;display:none;';
    return label;
  }

  /** Static per-badge styling, same "static once, dynamic per render" split
   *  as the other pools. Not `position: absolute` (unlike every other pooled
   *  element in this class) -- these are plain flow children of
   *  `differenceContainer`'s `flex-direction: column`, which is what stacks
   *  multiple simultaneously-active rules into a vertical list without this
   *  class needing to compute each badge's own offset. */
  private createTemperatureDifferenceBadge(): HTMLDivElement {
    const badge = document.createElement('div');
    badge.setAttribute('class', 'onvif-temperature-difference-badge');
    badge.style.cssText =
      'color:#FFFFFF;font-family:sans-serif;font-size:11px;line-height:1.4;padding:2px 6px;' +
      'white-space:nowrap;pointer-events:none;background:rgba(220,38,38,0.75);border-radius:3px;';
    return badge;
  }

  /** Same plain-flow-badge shape as `createTemperatureDifferenceBadge()`
   *  above -- a child of `bottomEventLabelsWrapper`'s own `flex-wrap` row,
   *  so this class never has to compute each label's own horizontal offset.
   *  REQ-PLY-144: one shared factory for all five event types that used to
   *  each have their own (`createMotionDetectionLabel()`/
   *  `createFireDetectionLabel()`/`createDigitalInputLabel()`/
   *  `createRelayLabel()`/`createAudioDetectionLabel()`, all byte-identical
   *  CSS) -- the type is now conveyed purely by each label's own
   *  `textContent` (`"Motion Detection N"`/`"Fire Detection <RuleName>"`/
   *  etc., set in `renderBottomEventLabels()`), not by a distinct class name
   *  or color, matching the user's own "Motion Detection과 같이" (same visual
   *  style) request from when Fire Detection was first added. */
  private createBottomEventLabel(): HTMLDivElement {
    const label = document.createElement('div');
    label.setAttribute('class', 'onvif-bottom-event-label');
    label.style.cssText =
      'color:#FFFFFF;font-family:sans-serif;font-size:11px;line-height:1.4;padding:2px 6px;' +
      'white-space:nowrap;pointer-events:none;background:rgba(220,38,38,0.75);border-radius:3px;';
    return label;
  }

  /** If `frame` is null/empty (or intrinsic size isn't known yet), fully
   *  clears the pool -- matches the pre-pooling behavior other code (and
   *  `OnvifOverlay.test.ts`) already relies on: nothing stays in the DOM
   *  once there's nothing to draw. Otherwise resizes the pool to exactly
   *  `frame.objects.length` (creating/removing the delta only, not
   *  everything) and rewrites every pooled node's content/position/
   *  visibility from scratch -- still a full per-frame refresh (DESIGN.md
   *  §2.7's "Object lifecycle": no cross-frame interpolation/staleness
   *  tracking), just without discarding and recreating the DOM nodes
   *  themselves when the object count doesn't change frame-to-frame. */
  render(input: OnvifOverlayRenderInput): void {
    const frame = input.frame;
    const allObjects = frame !== null ? frame.objects : [];
    // REQ-PLY-121/128: Early Fire Detection-capable channels filter down to
    // the union of whichever of Smoke/Fire is currently enabled, instead of
    // every detected object -- see `smokeVisible`/`fireVisible`'s own field
    // comment. Neither flag is ever set for a plain "ONVIF Event" channel
    // (its "Smoke"/"Fire" rows don't exist there), so this is a no-op
    // pass-through (`allObjects` unfiltered) for every channel but those.
    const objects = this.smokeVisible || this.fireVisible ? allObjects.filter((object) => (this.smokeVisible && isSmokeObject(object)) || (this.fireVisible && isFireObject(object))) : allObjects;
    const canDraw = objects.length > 0 && input.videoIntrinsicSize.width > 0 && input.videoIntrinsicSize.height > 0;

    if (!canDraw) {
      this.resizePool(0);
    } else {
      this.resizePool(objects.length);
      const rendered = this.computeRenderedRect(input.videoIntrinsicSize, input.containerSize);
      objects.forEach((object, index) => this.renderObject(object, rendered, index));
    }

    this.renderTemperatureReadings(input.temperatureReadings ?? [], input.videoIntrinsicSize, input.containerSize);
    this.renderDifferenceStates(input.differenceStates ?? []);
    this.renderEarlyFireDetectionRules(input.earlyFireDetectionRules ?? [], input.videoIntrinsicSize, input.containerSize);
    this.renderMotionDetectionRois(input.motionDetectionRois ?? [], input.motionDetectionWindows ?? [], input.motionDetectionRoiType ?? 'Polygon', input.videoIntrinsicSize, input.containerSize);
    this.renderTemperatureRois(input.temperatureRois ?? [], input.temperatureAlarmStates ?? [], input.videoIntrinsicSize, input.containerSize);
    // REQ-PLY-144: one shared call replaces the five independent
    // renderMotionDetectionWindows()/renderFireDetectionRuleNames()/
    // renderDigitalInputIds()/renderRelayTokens()/renderAudioDetectionTokens()
    // calls that used to each position their own identical bottom row.
    this.renderBottomEventLabels(
      input.motionDetectionWindows ?? [],
      input.fireDetectionRuleNames ?? [],
      input.digitalInputIds ?? [],
      input.relayTokens ?? [],
      input.audioDetectionTokens ?? [],
      input.videoIntrinsicSize,
      input.containerSize
    );
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.applyHidden();
  }

  /** The "Smoke" switch (Onvif Event context-menu group) -- see
   *  `smokeVisible`'s own field comment for why this reuses `container`
   *  rather than a dedicated one. */
  setSmokeVisible(visible: boolean): void {
    this.smokeVisible = visible;
    this.applyHidden();
  }

  /** The "Fire" switch (Onvif Event context-menu group) -- same shape as
   *  `setSmokeVisible()` above. */
  setFireVisible(visible: boolean): void {
    this.fireVisible = visible;
    this.applyHidden();
  }

  /** The "Early Fire Detection" switch (Onvif Event context-menu group) --
   *  see `earlyFireDetectionContainer`'s own doc comment for why this is a
   *  fourth, independent container. */
  setEarlyFireDetectionVisible(visible: boolean): void {
    this.earlyFireDetectionVisible = visible;
    this.applyEarlyFireDetectionHidden();
  }

  /** The "Motion Detection" switch (Onvif Event context-menu group) -- see
   *  `motionDetectionContainer`'s own doc comment for why this is a fifth,
   *  independent container. */
  setMotionDetectionVisible(visible: boolean): void {
    this.motionDetectionVisible = visible;
    this.applyMotionDetectionHidden();
  }

  /** The "Temperature" switch (Onvif Event context-menu group, REQ-PLY-134/135)
   *  -- see `temperatureRoiContainer`'s own doc comment for why this is a
   *  sixth, independent container. */
  setTemperatureRoiVisible(visible: boolean): void {
    this.temperatureRoiVisible = visible;
    this.applyTemperatureRoiHidden();
  }

  /** The "Fire Detection" switch (Onvif Event context-menu group,
   *  REQ-PLY-141) -- REQ-PLY-144: no longer drives its own `applyXHidden()`
   *  call (there's no dedicated container left to hide, see
   *  `bottomEventLabelsContainer`'s own field comment); just updates the
   *  flag `renderBottomEventLabels()` reads on the next `render()` call.
   *  `RTSPOverWebSocket` now calls `renderOnvifOverlay()` unconditionally
   *  (not just when `value` is `true`) from all five of these switches' own
   *  `onChange` handlers, so a toggle-off is reflected immediately too, not
   *  just a toggle-on. */
  setFireDetectionVisible(visible: boolean): void {
    this.fireDetectionVisible = visible;
  }

  /** The "Digital Input" switch (Onvif Event context-menu group,
   *  REQ-PLY-142) -- see `setFireDetectionVisible()`'s own comment. */
  setDigitalInputVisible(visible: boolean): void {
    this.digitalInputVisible = visible;
  }

  /** The "Relay" switch (Onvif Event context-menu group, REQ-PLY-142) --
   *  see `setFireDetectionVisible()`'s own comment. */
  setRelayVisible(visible: boolean): void {
    this.relayVisible = visible;
  }

  /** The "Audio Detection" switch (Onvif Event context-menu group,
   *  REQ-PLY-142) -- see `setFireDetectionVisible()`'s own comment. */
  setAudioDetectionVisible(visible: boolean): void {
    this.audioDetectionVisible = visible;
  }

  /** The "Coordinate" switch (Temperature context-menu group) -- see
   *  `temperatureContainer`'s own doc comment for why this drives a second,
   *  independent container rather than reusing `visible`/`container`. */
  setTemperatureVisible(visible: boolean): void {
    this.temperatureVisible = visible;
    this.applyTemperatureHidden();
  }

  /** The "Difference" switch (Temperature context-menu group) -- see
   *  `differenceContainer`'s own doc comment for why this is a third,
   *  independent container. */
  setDifferenceVisible(visible: boolean): void {
    this.differenceVisible = visible;
    this.applyDifferenceHidden();
  }

  /** See `suppressedByControls`'s own doc comment above. Called from
   *  `RTSPOverWebSocket.applyVideoContainerVisibility()`, alongside its
   *  existing `videoContainerElement` handling, every time `controls` is
   *  toggled. Applies to all three overlay containers -- `temperatureContainer`/
   *  `differenceContainer` are `position: absolute` over the video exactly
   *  like `container`, so they're subject to the identical
   *  native-controls-popup-covering problem `suppressedByControls` exists to
   *  fix. */
  setSuppressed(suppressed: boolean): void {
    this.suppressedByControls = suppressed;
    this.applyHidden();
    this.applyTemperatureHidden();
    this.applyDifferenceHidden();
    this.applyEarlyFireDetectionHidden();
    this.applyMotionDetectionHidden();
    this.applyTemperatureRoiHidden();
    this.applyBottomEventLabelsHidden();
  }

  private applyHidden(): void {
    this.container.hidden = !(this.visible || this.smokeVisible || this.fireVisible) || this.suppressedByControls;
  }

  private applyTemperatureHidden(): void {
    this.temperatureContainer.hidden = !this.temperatureVisible || this.suppressedByControls;
  }

  private applyDifferenceHidden(): void {
    this.differenceContainer.hidden = !this.differenceVisible || this.suppressedByControls;
  }

  private applyEarlyFireDetectionHidden(): void {
    this.earlyFireDetectionContainer.hidden = !this.earlyFireDetectionVisible || this.suppressedByControls;
  }

  private applyMotionDetectionHidden(): void {
    this.motionDetectionContainer.hidden = !this.motionDetectionVisible || this.suppressedByControls;
  }

  private applyTemperatureRoiHidden(): void {
    this.temperatureRoiContainer.hidden = !this.temperatureRoiVisible || this.suppressedByControls;
  }

  /** REQ-PLY-144: unlike every other `applyXHidden()` here, this doesn't
   *  depend on any single `xVisible` flag -- `bottomEventLabelsContainer`
   *  has no single on/off toggle of its own (see its own field comment).
   *  Only `suppressedByControls` can force it hidden; otherwise it's always
   *  eligible to show, and `renderBottomEventLabels()`'s own `display: none`
   *  on the *wrapper* (not this container's `hidden`) is what actually hides
   *  it while nothing qualifies. */
  private applyBottomEventLabelsHidden(): void {
    this.bottomEventLabelsContainer.hidden = this.suppressedByControls;
  }

  destroy(): void {
    this.container.parentElement?.removeChild(this.container);
    this.temperatureContainer.parentElement?.removeChild(this.temperatureContainer);
    this.differenceContainer.parentElement?.removeChild(this.differenceContainer);
    this.earlyFireDetectionContainer.parentElement?.removeChild(this.earlyFireDetectionContainer);
    this.motionDetectionContainer.parentElement?.removeChild(this.motionDetectionContainer);
    this.temperatureRoiContainer.parentElement?.removeChild(this.temperatureRoiContainer);
    this.bottomEventLabelsContainer.parentElement?.removeChild(this.bottomEventLabelsContainer);
  }

  /** Grows or shrinks `boxPool`/`labelPool` to exactly `count` pairs,
   *  appending newly-created pairs or `remove()`-ing the excess -- never
   *  touches slots that stay within the new size, which is what makes a
   *  steady object count across frames free of DOM creation/removal. Static
   *  per-node styling (position/box-sizing/pointer-events/font/etc.) is set
   *  once here, at creation time, not re-applied every `render()`. */
  private resizePool(count: number): void {
    while (this.boxPool.length < count) {
      const box = document.createElement('div');
      box.setAttribute('class', 'onvif-overlay-box');
      box.style.cssText = 'position:absolute;box-sizing:border-box;pointer-events:none;';
      this.container.appendChild(box);
      this.boxPool.push(box);

      const label = document.createElement('div');
      label.setAttribute('class', 'onvif-overlay-label');
      // No static `transform` here (unlike every other pooled label in this
      // class) -- REQ-PLY-140: whether the label sits above or below its
      // anchor now depends on that anchor's own position each render (see
      // `renderObject()`'s own comment), so it's set there instead.
      label.style.cssText = 'position:absolute;color:#FFFFFF;font-family:sans-serif;font-size:12px;padding:2px 4px;white-space:nowrap;pointer-events:none;';
      this.container.appendChild(label);
      this.labelPool.push(label);
    }
    while (this.boxPool.length > count) {
      this.boxPool.pop()?.remove();
      this.labelPool.pop()?.remove();
    }
  }

  /** `object-fit: contain`'s own containment math, computed here (not read
   *  back from the DOM) since this overlay is a sibling element, not a
   *  child, of the video/canvas element it's matching. */
  private computeRenderedRect(intrinsicSize: OnvifOverlaySize, containerSize: OnvifOverlaySize): RenderedRect {
    if (containerSize.width <= 0 || containerSize.height <= 0) {
      return { offsetX: 0, offsetY: 0, scale: 0 };
    }
    const scale = Math.min(containerSize.width / intrinsicSize.width, containerSize.height / intrinsicSize.height);
    const renderedWidth = intrinsicSize.width * scale;
    const renderedHeight = intrinsicSize.height * scale;
    return {
      offsetX: (containerSize.width - renderedWidth) / 2,
      offsetY: (containerSize.height - renderedHeight) / 2,
      scale
    };
  }

  private mapPoint(px: number, py: number, rendered: RenderedRect): { x: number; y: number } {
    return { x: rendered.offsetX + px * rendered.scale, y: rendered.offsetY + py * rendered.scale };
  }

  /** Full refresh, same lifecycle as `render()`'s own box/label drawing
   *  (DESIGN §2.7) -- every pooled slot's position/label is fully recomputed
   *  from `readings` on every call. Unlike `frame.objects` (a `Frame`'s
   *  *complete* current object list every time), `readings` is
   *  `RTSPOverWebSocket`'s own accumulated per-`ItemID` map re-flattened to
   *  an array each render -- see that class's own doc comment on why a real
   *  device sending one `ItemID` per message needs accumulation rather than
   *  wholesale replacement. Independent of `frame`/`objects` above (a device
   *  can send Radiometry events without ever sending a `tt:VideoAnalytics`
   *  frame, or vice versa), so this doesn't share `canDraw`'s gate. */
  private renderTemperatureReadings(readings: OnvifBoxTemperatureReading[], intrinsicSize: OnvifOverlaySize, containerSize: OnvifOverlaySize): void {
    if (readings.length === 0 || intrinsicSize.width <= 0 || intrinsicSize.height <= 0) {
      this.resizeTemperaturePool(0);
      return;
    }
    this.resizeTemperaturePool(readings.length);
    const rendered = this.computeRenderedRect(intrinsicSize, containerSize);
    readings.forEach((reading, index) => this.renderTemperatureReadingAt(reading, rendered, index));
  }

  /** Mirrors `resizePool()`'s own grow/shrink-by-delta shape, for the four
   *  temperature pools together (always resized in lockstep -- a slot always
   *  has exactly one Max dot, one Min dot, and one label per dot). */
  private resizeTemperaturePool(count: number): void {
    while (this.maxTemperatureDotPool.length < count) {
      const maxDot = this.createTemperatureDot('onvif-temperature-dot-max', '#EF4444');
      this.temperatureContainer.appendChild(maxDot);
      this.maxTemperatureDotPool.push(maxDot);

      const minDot = this.createTemperatureDot('onvif-temperature-dot-min', '#3B82F6');
      this.temperatureContainer.appendChild(minDot);
      this.minTemperatureDotPool.push(minDot);

      const maxLabel = this.createTemperatureLabel();
      this.temperatureContainer.appendChild(maxLabel);
      this.maxTemperatureLabelPool.push(maxLabel);

      const minLabel = this.createTemperatureLabel();
      this.temperatureContainer.appendChild(minLabel);
      this.minTemperatureLabelPool.push(minLabel);
    }
    while (this.maxTemperatureDotPool.length > count) {
      this.maxTemperatureDotPool.pop()?.remove();
      this.minTemperatureDotPool.pop()?.remove();
      this.maxTemperatureLabelPool.pop()?.remove();
      this.minTemperatureLabelPool.pop()?.remove();
    }
  }

  /** Writes slot `index`'s Max/Min dot+label quad (`resizeTemperaturePool()`
   *  already guarantees all four exist) from scratch. Each dot gets its own
   *  compact label showing that *specific* point's temperature alongside the
   *  reading's area identity (`AreaName`, falling back to `ItemID` when
   *  `AreaName` is empty -- every real capture seen so far reports
   *  `AreaName=""`), e.g. `"A 417.7°"` -- one small tag per dot rather than a
   *  separate area-only label plus a value somewhere else. */
  private renderTemperatureReadingAt(reading: OnvifBoxTemperatureReading, rendered: RenderedRect, index: number): void {
    const maxDot = this.maxTemperatureDotPool[index];
    const minDot = this.minTemperatureDotPool[index];
    const maxLabel = this.maxTemperatureLabelPool[index];
    const minLabel = this.minTemperatureLabelPool[index];

    const areaText = reading.areaName !== undefined && reading.areaName.trim() !== '' ? reading.areaName : (reading.itemId ?? '');

    const maxPoint = this.positionTemperatureDot(maxDot, reading.max, rendered);
    this.positionTemperatureLabel(maxLabel, maxPoint, areaText, reading.max.temperature);

    const minPoint = this.positionTemperatureDot(minDot, reading.min, rendered);
    this.positionTemperatureLabel(minLabel, minPoint, areaText, reading.min.temperature);
  }

  private positionTemperatureDot(dot: HTMLDivElement, point: OnvifTemperaturePoint, rendered: RenderedRect): { x: number; y: number } {
    const mapped = this.mapPoint(point.x, point.y, rendered);
    dot.style.left = `${mapped.x}px`;
    dot.style.top = `${mapped.y}px`;
    dot.style.display = 'block';
    return mapped;
  }

  private positionTemperatureLabel(label: HTMLDivElement, point: { x: number; y: number }, areaText: string, temperature: number): void {
    const text = areaText === '' ? `${temperature.toFixed(1)}°` : `${areaText} ${temperature.toFixed(1)}°`;
    label.textContent = text;
    label.style.left = `${point.x}px`;
    label.style.top = `${point.y}px`;
    label.style.display = 'block';
  }

  /** Full refresh, same lifecycle as the other `render()`-driven methods --
   *  no coordinate mapping at all here (see `OnvifTemperatureDifferenceState`'s
   *  own doc comment), so unlike `renderTemperatureReadings()` this doesn't
   *  gate on intrinsic/container size, only on whether there's anything
   *  active to show. */
  private renderDifferenceStates(states: OnvifTemperatureDifferenceState[]): void {
    this.resizeDifferencePool(states.length);
    states.forEach((state, index) => {
      const badge = this.differenceBadgePool[index];
      badge.textContent = `${state.ruleName} Δ${state.thresholdTemperature.toFixed(1)}°`;
    });
  }

  /** Mirrors `resizePool()`'s own grow/shrink-by-delta shape, for
   *  `differenceBadgePool`. */
  private resizeDifferencePool(count: number): void {
    while (this.differenceBadgePool.length < count) {
      const badge = this.createTemperatureDifferenceBadge();
      this.differenceContainer.appendChild(badge);
      this.differenceBadgePool.push(badge);
    }
    while (this.differenceBadgePool.length > count) {
      this.differenceBadgePool.pop()?.remove();
    }
  }

  /** Full refresh, same lifecycle as `render()`'s own box/label drawing
   *  (REQ-PLY-124, requested directly by the user) -- gates on intrinsic/
   *  container size like `renderTemperatureReadings()` (each rule's
   *  `coordinates` needs the same `object-fit: contain` mapping a
   *  bounding box does), not on `frame`/`objects` at all, since a rule's
   *  box/label is static per-channel config, independent of whatever the
   *  live ONVIF analytics stream happens to be reporting. */
  private renderEarlyFireDetectionRules(rules: EarlyFireDetectionOverlayRule[], intrinsicSize: OnvifOverlaySize, containerSize: OnvifOverlaySize): void {
    const drawable = rules.filter((rule) => rule.coordinates.length > 0);
    if (drawable.length === 0 || intrinsicSize.width <= 0 || intrinsicSize.height <= 0) {
      this.resizeEarlyFireDetectionPool(0);
      return;
    }
    this.resizeEarlyFireDetectionPool(drawable.length);
    const rendered = this.computeRenderedRect(intrinsicSize, containerSize);
    drawable.forEach((rule, index) => this.renderEarlyFireDetectionRuleAt(rule, rendered, index));
  }

  /** Mirrors `resizePool()`'s own grow/shrink-by-delta shape, for
   *  `earlyFireDetectionBoxPool`/`earlyFireDetectionLabelPool` together. */
  private resizeEarlyFireDetectionPool(count: number): void {
    while (this.earlyFireDetectionBoxPool.length < count) {
      const box = document.createElement('div');
      box.setAttribute('class', 'onvif-early-fire-detection-box');
      box.style.cssText = 'position:absolute;box-sizing:border-box;pointer-events:none;border:2px solid #F97316;';
      this.earlyFireDetectionContainer.appendChild(box);
      this.earlyFireDetectionBoxPool.push(box);

      const label = document.createElement('div');
      label.setAttribute('class', 'onvif-early-fire-detection-label');
      label.style.cssText =
        'position:absolute;transform:translateY(-100%);color:#FFFFFF;font-family:sans-serif;' +
        'font-size:12px;padding:2px 4px;white-space:nowrap;pointer-events:none;background:#F97316;';
      this.earlyFireDetectionContainer.appendChild(label);
      this.earlyFireDetectionLabelPool.push(label);
    }
    while (this.earlyFireDetectionBoxPool.length > count) {
      this.earlyFireDetectionBoxPool.pop()?.remove();
      this.earlyFireDetectionLabelPool.pop()?.remove();
    }
  }

  /** Writes rule `index`'s pooled box/label pair from scratch. The box is
   *  the axis-aligned bounding rectangle of the rule's own `coordinates`
   *  polygon, not the polygon itself -- this class draws every other shape
   *  (AI object boxes) the same "not SVG", plain-`<div>` way (see this
   *  file's own class doc comment), and every real Early Fire Detection
   *  sample seen so far (requested directly by the user) is itself already
   *  an axis-aligned rectangle; a genuinely rotated/irregular polygon would
   *  render as its bounding box instead of its exact outline under this
   *  simplification. */
  private renderEarlyFireDetectionRuleAt(rule: EarlyFireDetectionOverlayRule, rendered: RenderedRect, index: number): void {
    const box = this.earlyFireDetectionBoxPool[index];
    const label = this.earlyFireDetectionLabelPool[index];

    const mapped = rule.coordinates.map((point) => this.mapPoint(point.x, point.y, rendered));
    const minX = Math.min(...mapped.map((point) => point.x));
    const minY = Math.min(...mapped.map((point) => point.y));
    const maxX = Math.max(...mapped.map((point) => point.x));
    const maxY = Math.max(...mapped.map((point) => point.y));

    box.style.display = '';
    box.style.left = `${minX}px`;
    box.style.top = `${minY}px`;
    box.style.width = `${maxX - minX}px`;
    box.style.height = `${maxY - minY}px`;

    const unitSuffix = rule.temperatureUnit === 'Fahrenheit' ? '°F' : '°C';
    const hasReading = rule.avgTemperature !== undefined && rule.minTemperature !== undefined && rule.maxTemperature !== undefined;
    label.textContent = hasReading
      ? `${rule.ruleName} Avg ${rule.avgTemperature!.toFixed(1)}${unitSuffix} Min ${rule.minTemperature!.toFixed(1)}${unitSuffix} Max ${rule.maxTemperature!.toFixed(1)}${unitSuffix}`
      : rule.ruleName;
    label.style.display = '';
    label.style.left = `${minX}px`;
    label.style.top = `${minY}px`;
  }

  /** Writes object `index`'s pooled box/label pair (`resizePool()` already
   *  guarantees both exist) from scratch -- still a full per-object refresh,
   *  same as the pre-pooling version, just onto a recycled node instead of a
   *  freshly created one. Uses individual style-property assignment rather
   *  than replacing `style.cssText` wholesale, since the latter would blow
   *  away the static properties `resizePool()` set once at creation. */
  private renderObject(object: OnvifAnalyticsObject, rendered: RenderedRect, index: number): void {
    const box = this.boxPool[index];
    const label = this.labelPool[index];

    const bestCandidate = object.classCandidates.reduce<(typeof object.classCandidates)[number] | undefined>(
      (best, candidate) => (best === undefined || candidate.likelihood > best.likelihood ? candidate : best),
      undefined
    );
    const color = getOnvifEventColor(bestCandidate?.type ?? '');
    const labelText = bestCandidate
      ? `#${object.objectId} ${bestCandidate.type} ${(bestCandidate.likelihood * 100).toFixed(0)}%`
      : `#${object.objectId}`;

    let labelX: number;
    let labelY: number;

    if (object.boundingBox !== undefined) {
      const topLeft = this.mapPoint(object.boundingBox.left, object.boundingBox.top, rendered);
      const bottomRight = this.mapPoint(object.boundingBox.right, object.boundingBox.bottom, rendered);
      const x = Math.min(topLeft.x, bottomRight.x);
      const y = Math.min(topLeft.y, bottomRight.y);
      const width = Math.abs(bottomRight.x - topLeft.x);
      const height = Math.abs(bottomRight.y - topLeft.y);

      // box-sizing: border-box (set once in resizePool()) keeps the border
      // inside width/height instead of growing the box past the mapped
      // coordinates.
      box.style.display = '';
      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${width}px`;
      box.style.height = `${height}px`;
      box.style.border = `2px solid ${color}`;

      // REQ-PLY-113: label sits at the bounding box's top edge.
      labelX = x;
      labelY = y;
    } else if (object.centerOfGravity !== undefined) {
      box.style.display = 'none';
      const center = this.mapPoint(object.centerOfGravity.x, object.centerOfGravity.y, rendered);
      labelX = center.x;
      labelY = center.y;
    } else {
      // Nothing positional to draw against -- skip this object's label
      // entirely rather than guessing a location.
      box.style.display = 'none';
      label.style.display = 'none';
      return;
    }

    // REQ-PLY-140, real bug reported directly by the user with a real device
    // capture (a near-full-frame Fire detection, BoundingBox spanning almost
    // the entire 2048x1536 video): `translateY(-100%)` sits the label just
    // above the anchor point (box top edge / center) -- but when that anchor
    // is already at or near the very top of the video (labelY close to 0),
    // "above" pushes the label's own rendered box past this container's own
    // top edge entirely, outside its visible bounds -- Fire/Object Id/
    // Likelihood all rendered but effectively invisible. Below
    // `LABEL_MIN_TOP_MARGIN_PX` of clearance, flip to `translateY(0)` (sit
    // just below/overlapping the anchor's top edge) instead -- applies to
    // both the boundingBox and centerOfGravity anchor cases above, since
    // either can land an anchor at the very top of the frame.
    label.style.transform = labelY < LABEL_MIN_TOP_MARGIN_PX ? 'translateY(0)' : 'translateY(-100%)';
    label.style.display = '';
    label.style.left = `${labelX}px`;
    label.style.top = `${labelY}px`;
    label.style.background = color;
    label.textContent = labelText;
  }

  /** Full refresh, same lifecycle as `renderTemperatureRois()` below
   *  (REQ-PLY-136, requested directly by the user) -- gates on intrinsic/
   *  container size the same way (each ROI's `coordinates` needs the same
   *  `object-fit: contain` mapping), not on `frame`/`objects`, since the ROI
   *  catalog is static per-channel config. Independent of
   *  `renderBottomEventLabels()`'s own pooling (REQ-PLY-144), but reads the
   *  same `windows` array to decide which box(es) should currently blink. */
  private renderMotionDetectionRois(rois: OnvifMotionDetectionRoi[], windows: number[], roiType: 'Rectangle' | 'Polygon', intrinsicSize: OnvifOverlaySize, containerSize: OnvifOverlaySize): void {
    const drawable = rois.filter((roi) => roi.coordinates.length > 0);
    if (drawable.length === 0 || intrinsicSize.width <= 0 || intrinsicSize.height <= 0) {
      this.resizeMotionDetectionRoiPool(0);
      return;
    }
    // REQ-PLY-136, confirmed by explicit user answer: ONVIF's 0-based
    // `Window` index corresponds to this endpoint's 1-based `ROI` number as
    // `roiIndex === windowIndex + 1`.
    const activeRoiIndices = new Set(windows.map((windowIndex) => windowIndex + 1));
    this.resizeMotionDetectionRoiPool(drawable.length);
    const rendered = this.computeRenderedRect(intrinsicSize, containerSize);
    drawable.forEach((roi, index) => this.renderMotionDetectionRoiAt(roi, activeRoiIndices.has(roi.roiIndex), roiType, rendered, index));
  }

  /** Mirrors `resizeTemperatureRoiPool()`'s own grow/shrink-by-delta shape,
   *  for `motionDetectionRoiBoxPool`/`motionDetectionRoiLabelPool` together.
   *  REQ-PLY-139, revising REQ-PLY-137's own filled-interior design (real
   *  bug, reported directly by the user with a screenshot: a large filled
   *  ROI visibly obscured the video underneath it) -- only base
   *  position/box-sizing/pointer-events are set here now; the actual
   *  border-vs-ring-fill styling comes entirely from the
   *  `onvif-motion-detection-roi-rect`/`onvif-motion-detection-roi-ring` CSS
   *  classes `renderMotionDetectionRoiAt()` toggles per render (see that
   *  method's own doc comment), not inline styles set once here. REQ-PLY-146:
   *  the label's own static style became a modern pill (fully rounded,
   *  translucent dark background, a small color-coded `::before` dot from
   *  `panelStyles.ONVIF_MOTION_DETECTION_STYLE`) instead of a plain solid-
   *  color tag -- its own `.active` class (toggled alongside the box's, see
   *  `renderMotionDetectionRoiAt()`) recolors just that dot, not the whole
   *  label background. The `transform:translateY(-100%)` set here is only
   *  the pool's initial default -- `renderMotionDetectionRoiAt()` overrides
   *  it every render (REQ-PLY-147) once the ROI's actual position is known. */
  private resizeMotionDetectionRoiPool(count: number): void {
    while (this.motionDetectionRoiBoxPool.length < count) {
      const box = document.createElement('div');
      box.setAttribute('class', 'onvif-motion-detection-roi');
      box.style.cssText = 'position:absolute;box-sizing:border-box;pointer-events:none;';
      this.motionDetectionContainer.appendChild(box);
      this.motionDetectionRoiBoxPool.push(box);

      const label = document.createElement('div');
      label.setAttribute('class', 'onvif-motion-detection-roi-label');
      label.style.cssText =
        'position:absolute;transform:translateY(-100%);color:#E2E8F0;font-family:sans-serif;' +
        'font-size:11px;font-weight:600;letter-spacing:0.02em;padding:3px 10px 3px 8px;' +
        'white-space:nowrap;pointer-events:none;background:rgba(15,23,42,0.82);' +
        'border-radius:999px;box-shadow:0 2px 6px rgba(0,0,0,0.35);margin-bottom:4px;';
      this.motionDetectionContainer.appendChild(label);
      this.motionDetectionRoiLabelPool.push(label);
    }
    while (this.motionDetectionRoiBoxPool.length > count) {
      this.motionDetectionRoiBoxPool.pop()?.remove();
      this.motionDetectionRoiLabelPool.pop()?.remove();
    }
  }

  /** Writes ROI `index`'s pooled box/label pair from scratch.
   *
   *  REQ-PLY-139, real bug fix reported directly by the user with a
   *  screenshot: REQ-PLY-137's filled-polygon design ("only what's inside
   *  the `clip-path` paints, so fill the whole clipped region") visibly
   *  obscured the video underneath a large ROI -- the user's explicit ask:
   *  "ROI 내부는 비어 있고, 테두리만 Blink 되어야 합니다" (the ROI interior
   *  MUST be empty; only the border blinks). Two genuinely different
   *  techniques are used depending on `roiType`, both leaving the interior
   *  transparent:
   *  - **`'Rectangle'`** (or fewer than 3 points): a plain CSS `border` on
   *    an unclipped box -- `clip-path` is cleared entirely (as before,
   *    REQ-PLY-138's own reasoning still applies: a 2-point `clip-path` is
   *    invalid CSS). No `clip-path` at all means `border` behaves exactly
   *    like it would on any ordinary element -- a real, continuous outline.
   *  - **`'Polygon'`**: `border` still can't work here -- REQ-PLY-137's own
   *    doc comment already explains why (`border` paints along the box's
   *    *rectangular* edge; `clip-path` only clips what's already painted,
   *    it can't make a border trace the polygon's own diagonal edges). The
   *    fix instead draws a *ring*: a single `clip-path: path(evenodd, "M
   *    <outer> Z M <inner> Z")` combining the exact outer polygon with a
   *    smaller polygon inset toward the centroid by a fixed border
   *    thickness -- `evenodd` fill rule means a point inside the outer path
   *    XOR the inner path paints (the ring), while a point inside *both*
   *    (the interior) does not, regardless of either subpath's own winding
   *    direction. The ring is filled (`background-color`, via the
   *    `onvif-motion-detection-roi-ring` CSS class), not stroked -- there is
   *    no way to `border` a `clip-path`'d shape, so "fill just the thin ring
   *    area" is what stands in for a stroke here. The inset amount isn't a
   *    geometrically-exact per-edge offset (that requires real polygon
   *    offsetting/Minkowski erosion, non-trivial for an arbitrary,
   *    potentially non-convex up-to-8-point shape) -- it's a uniform scale
   *    toward the polygon's own centroid, calibrated so the *narrower*
   *    dimension of the bounding box gets roughly `MOTION_DETECTION_ROI_BORDER_WIDTH_PX`
   *    of visible ring on each side. Good enough for a UI highlight; not a
   *    pixel-precise constant-width stroke on every edge of an irregular
   *    polygon.
   *  Either way, `onvif-motion-detection-roi-rect`/`-ring` are mutually
   *  exclusive per box (only one is ever present at a time) and both support
   *  the same `.active` class + `panelStyles.ONVIF_MOTION_DETECTION_STYLE`
   *  blink convention as before -- just animating `border-color`
   *  (`-rect`) or `background-color` (`-ring`) respectively, whichever
   *  property that mode's static appearance actually uses.
   *
   *  REQ-PLY-146, requested directly by the user ("테두리가 모던하지
   *  못합니다" -- the outline doesn't look modern): `.active` is now ALSO
   *  toggled on `label` (previously only the box) -- `panelStyles.
   *  ONVIF_MOTION_DETECTION_STYLE`'s `.onvif-motion-detection-roi-label.active::before`
   *  rule uses it to recolor just the label's own small status dot, not the
   *  whole label background, when that ROI is actively blinking.
   *
   *  REQ-PLY-147, real bug reported directly by the user: the label sits
   *  above the box's top-left corner via a static `translateY(-100%)` (set
   *  once in `resizeMotionDetectionRoiPool()`) -- when the ROI itself is at
   *  or near the very top of the video (`minY` close to 0), "above" pushes
   *  the label past this container's own top edge, outside the visible
   *  video entirely. Same flip `renderObject()` already applies for
   *  REQ-PLY-140 (below `LABEL_MIN_TOP_MARGIN_PX` of clearance, sit just
   *  below/overlapping the box's top edge instead) -- there's no
   *  corresponding left-edge case to handle, since the label is anchored by
   *  its own left edge at `minX` and grows rightward, never past the box's
   *  own left edge. */
  private renderMotionDetectionRoiAt(roi: OnvifMotionDetectionRoi, active: boolean, roiType: 'Rectangle' | 'Polygon', rendered: RenderedRect, index: number): void {
    const box = this.motionDetectionRoiBoxPool[index];
    const label = this.motionDetectionRoiLabelPool[index];

    const mapped = roi.coordinates.map((point) => this.mapPoint(point.x, point.y, rendered));
    const minX = Math.min(...mapped.map((point) => point.x));
    const minY = Math.min(...mapped.map((point) => point.y));
    const maxX = Math.max(...mapped.map((point) => point.x));
    const maxY = Math.max(...mapped.map((point) => point.y));
    const width = maxX - minX;
    const height = maxY - minY;

    box.style.display = '';
    box.style.left = `${minX}px`;
    box.style.top = `${minY}px`;
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;

    const useRing = roiType === 'Polygon' && mapped.length >= 3;
    box.classList.toggle('onvif-motion-detection-roi-rect', !useRing);
    box.classList.toggle('onvif-motion-detection-roi-ring', useRing);
    box.style.clipPath = useRing ? this.buildMotionDetectionRoiRingClipPath(mapped, minX, minY, width, height) : '';
    box.classList.toggle('active', active);

    label.textContent = `ROI ${roi.roiIndex}`;
    label.style.display = '';
    label.style.left = `${minX}px`;
    label.style.top = `${minY}px`;
    label.style.transform = minY < LABEL_MIN_TOP_MARGIN_PX ? 'translateY(0)' : 'translateY(-100%)';
    label.classList.toggle('active', active);
  }

  /** See `renderMotionDetectionRoiAt()`'s own doc comment for the full
   *  rationale. `path()`'s coordinate system is the element's own border
   *  box in real CSS pixels (top-left = `0 0`), NOT the `0-100%` space
   *  `clip-path: polygon()` percentages use elsewhere in this class -- so
   *  points here are `point - min`, not normalized. */
  private buildMotionDetectionRoiRingClipPath(mapped: { x: number; y: number }[], minX: number, minY: number, width: number, height: number): string {
    const centroidX = mapped.reduce((sum, point) => sum + point.x, 0) / mapped.length;
    const centroidY = mapped.reduce((sum, point) => sum + point.y, 0) / mapped.length;
    // Scales every point toward the centroid so the ring is roughly
    // MOTION_DETECTION_ROI_BORDER_WIDTH_PX wide on the polygon's narrower
    // dimension -- an approximation (uniform scale, not a true per-edge
    // offset), see this method's own doc comment on why that's an accepted
    // simplification here.
    const shrink = Math.max(0, 1 - (2 * MOTION_DETECTION_ROI_BORDER_WIDTH_PX) / Math.max(1, Math.min(width, height)));
    const toPathPoints = (points: { x: number; y: number }[]): string =>
      points.map((point) => `${(point.x - minX).toFixed(2)} ${(point.y - minY).toFixed(2)}`).join(' L ');
    const outerPath = toPathPoints(mapped);
    const innerPath = toPathPoints(mapped.map((point) => ({ x: centroidX + (point.x - centroidX) * shrink, y: centroidY + (point.y - centroidY) * shrink })));
    return `path(evenodd, "M ${outerPath} Z M ${innerPath} Z")`;
  }

  /** Full refresh, same lifecycle as `renderEarlyFireDetectionRules()` above
   *  (REQ-PLY-134, requested directly by the user) -- gates on intrinsic/
   *  container size the same way (each ROI's `coordinates` needs the same
   *  `object-fit: contain` mapping), not on `frame`/`objects`, since the ROI
   *  catalog is static per-channel config. Independent of every other
   *  render*() method here, same as `earlyFireDetectionRules`. */
  private renderTemperatureRois(rois: OnvifTemperatureRoi[], alarmStates: OnvifTemperatureAlarmState[], intrinsicSize: OnvifOverlaySize, containerSize: OnvifOverlaySize): void {
    const drawable = rois.filter((roi) => roi.coordinates.length > 0);
    if (drawable.length === 0 || intrinsicSize.width <= 0 || intrinsicSize.height <= 0) {
      this.resizeTemperatureRoiPool(0);
      return;
    }
    const alarmStateByAreaName = new Map(alarmStates.map((state) => [state.areaName, state.alarmActive]));
    this.resizeTemperatureRoiPool(drawable.length);
    const rendered = this.computeRenderedRect(intrinsicSize, containerSize);
    drawable.forEach((roi, index) => this.renderTemperatureRoiAt(roi, alarmStateByAreaName.get(roi.areaName), rendered, index));
  }

  /** Mirrors `resizeEarlyFireDetectionPool()`'s own grow/shrink-by-delta
   *  shape, for `temperatureRoiBoxPool`/`temperatureRoiLabelPool` together.
   *  Unlike `earlyFireDetectionBoxPool`'s fixed `border` (set once here,
   *  since that pool's color never changes), this box's `border` is left
   *  unset at creation -- `renderTemperatureRoiAt()` sets it fresh every
   *  render, since the color depends on that render's own alarm state. */
  private resizeTemperatureRoiPool(count: number): void {
    while (this.temperatureRoiBoxPool.length < count) {
      const box = document.createElement('div');
      box.setAttribute('class', 'onvif-temperature-roi-box');
      box.style.cssText = 'position:absolute;box-sizing:border-box;pointer-events:none;';
      this.temperatureRoiContainer.appendChild(box);
      this.temperatureRoiBoxPool.push(box);

      const label = document.createElement('div');
      label.setAttribute('class', 'onvif-temperature-roi-label');
      label.style.cssText =
        'position:absolute;transform:translateY(-100%);color:#FFFFFF;font-family:sans-serif;' +
        'font-size:12px;padding:2px 4px;white-space:nowrap;pointer-events:none;';
      this.temperatureRoiContainer.appendChild(label);
      this.temperatureRoiLabelPool.push(label);
    }
    while (this.temperatureRoiBoxPool.length > count) {
      this.temperatureRoiBoxPool.pop()?.remove();
      this.temperatureRoiLabelPool.pop()?.remove();
    }
  }

  /** Writes ROI `index`'s pooled box/label pair from scratch -- same
   *  bounding-box-of-polygon approach as `renderEarlyFireDetectionRuleAt()`
   *  (this class's own "not SVG" convention, see its class doc comment).
   *  `alarmActive` is `undefined` when no `TemperatureAlarm` event has been
   *  received yet for this ROI's `areaName` (a real possibility: the ROI
   *  catalog and the first live alarm event arrive independently, same gap
   *  `EarlyFireDetectionOverlayRule`'s own optional temperature fields
   *  already accept) -- drawn as neutral gray, not defaulted to either
   *  alarm color, so "no data yet" stays visually distinct from "confirmed
   *  not alarming". */
  private renderTemperatureRoiAt(roi: OnvifTemperatureRoi, alarmActive: boolean | undefined, rendered: RenderedRect, index: number): void {
    const box = this.temperatureRoiBoxPool[index];
    const label = this.temperatureRoiLabelPool[index];

    const mapped = roi.coordinates.map((point) => this.mapPoint(point.x, point.y, rendered));
    const minX = Math.min(...mapped.map((point) => point.x));
    const minY = Math.min(...mapped.map((point) => point.y));
    const maxX = Math.max(...mapped.map((point) => point.x));
    const maxY = Math.max(...mapped.map((point) => point.y));

    // Red when alarming, green when confirmed not alarming, neutral gray
    // (matches onvifEventColors.ts's own DEFAULT_ONVIF_EVENT_COLOR) when no
    // alarm event has been received for this area yet.
    const color = alarmActive === true ? '#EF4444' : alarmActive === false ? '#22C55E' : '#94A3B8';

    box.style.display = '';
    box.style.left = `${minX}px`;
    box.style.top = `${minY}px`;
    box.style.width = `${maxX - minX}px`;
    box.style.height = `${maxY - minY}px`;
    box.style.border = `2px solid ${color}`;

    label.textContent = roi.areaName;
    label.style.display = '';
    label.style.left = `${minX}px`;
    label.style.top = `${minY}px`;
    label.style.background = color;
  }

  /** REQ-PLY-144, real bug fix: builds ONE combined, ordered label-text list
   *  from all five event types (Motion Detection, Fire Detection, Digital
   *  Input, Relay, Audio Detection) and lays them out in the ONE shared
   *  `bottomEventLabelsWrapper` -- replaces five separate render methods
   *  that each independently anchored their own wrapper to the identical
   *  bottom-of-video position, which is exactly what produced the
   *  overlapping-text bug (see `bottomEventLabelsContainer`'s own field
   *  comment). Each type's own flag (`motionDetectionVisible`/
   *  `fireDetectionVisible`/`digitalInputVisible`/`relayVisible`/
   *  `audioDetectionVisible`) still independently decides whether that
   *  type's labels are included at all -- turning one off removes only its
   *  own labels from the combined list, same end-user behavior as before,
   *  just sharing one non-overlapping row instead of five stacked ones.
   *  Within each type, the same sort order every type already used
   *  individually is preserved (ascending for Motion Detection's numeric
   *  `windowIndex`, alphabetical for the three string-keyed types); across
   *  types, a fixed order (Motion Detection, Fire Detection, Digital Input,
   *  Relay, Audio Detection -- the same order these rows appear in the
   *  context menu). */
  private renderBottomEventLabels(
    motionDetectionWindows: number[],
    fireDetectionRuleNames: string[],
    digitalInputIds: string[],
    relayTokens: string[],
    audioDetectionTokens: string[],
    intrinsicSize: OnvifOverlaySize,
    containerSize: OnvifOverlaySize
  ): void {
    const labels: string[] = [];
    if (this.motionDetectionVisible) {
      for (const windowIndex of [...motionDetectionWindows].sort((a, b) => a - b)) {
        // REQ, requested directly by the user: window index 0 (offset 0)
        // shows as "Motion Detection 1" (offset +1), etc.
        labels.push(`Motion Detection ${windowIndex + 1}`);
      }
    }
    if (this.fireDetectionVisible) {
      for (const ruleName of [...fireDetectionRuleNames].sort((a, b) => a.localeCompare(b))) {
        labels.push(`Fire Detection ${ruleName}`);
      }
    }
    if (this.digitalInputVisible) {
      for (const id of [...digitalInputIds].sort((a, b) => a.localeCompare(b))) {
        labels.push(`Digital Input ${id}`);
      }
    }
    if (this.relayVisible) {
      for (const token of [...relayTokens].sort((a, b) => a.localeCompare(b))) {
        // N extracted from the token's own trailing digits (e.g.
        // "Relay-1" -> "1"), falling back to the raw token when it has none.
        const match = token.match(/(\d+)$/);
        labels.push(`Relay ${match !== null ? match[1] : token}`);
      }
    }
    if (this.audioDetectionVisible && audioDetectionTokens.length > 0) {
      // Plain, unsuffixed -- see audioDetectionVisible's own field comment
      // for why (no per-token identifier in the label text).
      labels.push('Audio Detection');
    }

    if (labels.length === 0 || intrinsicSize.width <= 0 || intrinsicSize.height <= 0) {
      this.bottomEventLabelsWrapper.style.display = 'none';
      this.resizeBottomEventLabelPool(0);
      return;
    }
    const rendered = this.computeRenderedRect(intrinsicSize, containerSize);
    const renderedWidth = intrinsicSize.width * rendered.scale;
    const renderedHeight = intrinsicSize.height * rendered.scale;

    // Anchored just inside the video's bottom edge (8px inset) via
    // translateY(-100%) off the wrapper's own top -- same "anchor point +
    // transform" pattern onvif-overlay-label/onvif-temperature-label already
    // use, so the row grows upward as labels wrap instead of overflowing
    // past the bottom edge.
    this.bottomEventLabelsWrapper.style.display = 'flex';
    this.bottomEventLabelsWrapper.style.left = `${rendered.offsetX}px`;
    this.bottomEventLabelsWrapper.style.top = `${rendered.offsetY + renderedHeight - 8}px`;
    this.bottomEventLabelsWrapper.style.width = `${renderedWidth}px`;
    this.bottomEventLabelsWrapper.style.transform = 'translateY(-100%)';

    this.resizeBottomEventLabelPool(labels.length);
    labels.forEach((text, i) => {
      this.bottomEventLabelPool[i].textContent = text;
    });
  }

  /** Mirrors `resizeDifferencePool()`'s own grow/shrink-by-delta shape, for
   *  `bottomEventLabelPool`. */
  private resizeBottomEventLabelPool(count: number): void {
    while (this.bottomEventLabelPool.length < count) {
      const label = this.createBottomEventLabel();
      this.bottomEventLabelsWrapper.appendChild(label);
      this.bottomEventLabelPool.push(label);
    }
    while (this.bottomEventLabelPool.length > count) {
      this.bottomEventLabelPool.pop()?.remove();
    }
  }
}
