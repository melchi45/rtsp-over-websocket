# ONVIF Metadata Overlay (`src/player/util/onvifMetadata.ts`, `src/player/components/ui/`)

*Per-class reference for the ONVIF `VideoAnalytics` bounding-box/label overlay and the reusable
toggle-switch UI component it's shown/hidden with.*

**Version:** 1.1.42 · **Author:** Youngho Kim · **Milestone:** M-4

**History**

| Date | Change |
| --- | --- |
| 2026-09-17 | REQ-PLY-147, real bug fix reported directly by the user: the Motion Detection ROI's "ROI N" label sat above the box's top-left corner via a static `translateY(-100%)`, which pushed it outside the video's own visible bounds whenever the ROI was at or near the top of the frame. `renderMotionDetectionRoiAt()` now recomputes `label.style.transform` every render, flipping to `translateY(0)` below `LABEL_MIN_TOP_MARGIN_PX` of clearance -- the same constant/flip condition REQ-PLY-140 already established for the `VideoAnalytics` object label. See `docs/SRS.md`'s REQ-PLY-147 and `MEMORY.md`. |
| 2026-09-17 | REQ-PLY-146, requested directly by the user: purely cosmetic restyle of the Motion Detection ROI overlay -- thinner 2px border (was 4px) with rounded corners for `'Rectangle'` mode, a cyan/red glow palette (`box-shadow` for the rect, `filter: drop-shadow` for the `'Polygon'` ring so the glow follows the clip), an `ease-in-out` pulse replacing the old hard `step-start` blink, and a color-coded status dot on the ROI's bottom label. No rendering-technique or data-model change from REQ-PLY-136/137/138/139. See `docs/SRS.md`'s REQ-PLY-146 and `MEMORY.md`. |
| 2026-09-16 | REQ-PLY-145, real bug fix reported directly by the user with a screenshot: Motion Detection/Fire Detection/Digital Input/Relay/Audio Detection each computed an independent bottom-of-video label row, so simultaneous visibility rendered them on top of each other (garbled overlapping text). Removed all five per-type wrappers/pools/containers (`fireDetectionContainer`/`digitalInputContainer`/`relayContainer`/`audioDetectionContainer` entirely; `motionDetectionLabelsWrapper`/`motionDetectionLabelPool` out of `motionDetectionContainer`, which is otherwise kept for its ROI box pool) and replaced them with one shared `onvif-bottom-event-labels-overlay` container/`onvif-bottom-event-label` pool laid out via ordinary `flex-wrap` flow, computed fresh every `render()` from all five `xVisible` flags plus data sources at once (`renderBottomEventLabels()`). Each type's own `setXVisible()` is now just a flag setter (no more per-type `applyXHidden()`); since visibility is now decided inside `render()`, `RTSPOverWebSocket`'s five switches now unconditionally re-render on every toggle (not just turning on), and `stop()` re-renders once after resetting all five flags. See `docs/SRS.md`'s REQ-PLY-145 and `MEMORY.md`. |
| 2026-09-16 | REQ-PLY-144, requested directly by the user: the "Motion Detection" Show/Hide switch's `onChange` now dispatches a new `'motiondetectionshow'` DOM event (`{channel, visible}`, same shape as `'earlyfiredetectionshow'`) on every toggle, not just internally re-rendering. The consuming page reacts by re-fetching `SunapiManager.getMotionDetectionConfig(channelIndex)` and re-setting `motionDetectionRois` every time `visible: true`, in addition to (not replacing) the existing eager connect-time fetch -- so a channel's ROI configuration changed after connecting is picked up the next time the overlay is turned back on, without needing a full reconnect. No `OnvifOverlay` change. See `docs/SRS.md`'s REQ-PLY-144 and `MEMORY.md`. |
| 2026-09-16 | REQ-PLY-143, two corrections to REQ-PLY-142, both confirmed directly by the user against real hardware -- display behavior itself unchanged (still show-only-while-active, explicitly re-confirmed, not REQ-PLY-142's own default guess). **(1) Second topic form.** `onvifMetadata.ts` now also matches `Device/Trigger/DigitalInput`/`Device/Trigger/Relay` (no embedded `tns1:` before `Trigger`) alongside the longer forms REQ-PLY-142 already handled -- both `endsWith()`-checked independently, same "accept every real topic-shape variant" precedent `OnvifMotionDetectionEvent`'s own two topic shapes set. **(2) Second Relay wire shape.** `parseOnvifRelayEventsFromValue()` now also accepts the same `Index`/`AlarmOutID`/`Level` shape `OnvifDigitalInputEvent` uses (tried first: `RelayToken`/`LogicalState`; falls back to `Index`/`AlarmOutID`/`Level` when those two aren't both present) -- `OnvifRelayEvent.relayToken` normalizes either shape to one join key/label-number source (`RelayToken` verbatim, or `AlarmOutID` when that shape matched instead), so `OnvifOverlay`'s `renderRelayTokens()` needed no changes at all. New `onvifMetadata.test.ts` regression tests lock in both the short topic form and the `AlarmOutID`/`Level` shape, plus a second real capture confirming `LogicalState="active"` (Shape 1) is genuinely reachable on real hardware, not just `"inactive"`. See `docs/SRS.md`'s REQ-PLY-143 and `MEMORY.md`. |
| 2026-09-16 | REQ-PLY-142, three new context-menu rows ("Digital Input"/"Relay"/"Audio Detection", Onvif Event group), requested directly by the user, all three found batched together in one real initial-connect `onmeta` dump (six `wsnt:NotificationMessage`s under one `tt:Event`) alongside Motion Detection/Early Fire Detection -- confirmed by explicit user answer that each existing `merge*()`/parser already walks the *entire* batch and extracts only its own matching topic(s), the real question that report raised. Three new `onvifMetadata.ts` parsers, same walk shape as `parseOnvifEarlyFireDetectionEventsFromValue`: `parseOnvifDigitalInputEventsFromValue` (`tns1:Device/tns1:Trigger/tnssamsung:DigitalInput`, `Index`/`AlarmInID` under `tt:Source`, `Level` under `tt:Data`); `parseOnvifRelayEventsFromValue` (the standard ONVIF Core `tns1:Device/tns1:Trigger/tns1:Relay`, `RelayToken` under `tt:Source`, `LogicalState` under `tt:Data` -- the ONVIF `RelayLogicalState` enum `"active"`/`"inactive"`, NOT this file's usual `"true"`/`"false"` convention); `parseOnvifAudioDetectionEventsFromValue` (`tns1:AudioSource/tnssamsung:AudioDetection`, `AudioSourceToken` under `tt:Source`, `Audio`+`State` under `tt:Data` -- `active` reads from `State`, this file's established canonical field name, not `Audio`; both were `"false"` in the one real capture given, so which is authoritative when they'd disagree is unverified). `RTSPOverWebSocket` gained three parallel `Map<string, true>` accumulators (`onvifActiveDigitalInputIds`/`onvifActiveRelayTokens`/`onvifActiveAudioDetectionTokens`) and matching `merge*Events()` methods, same add-on-active/remove-on-inactive shape as `mergeFireDetectionEvents()`. `OnvifOverlay` gained three more independent overlay surfaces (eighth/ninth/tenth: `digitalInputContainer`/`relayContainer`/`audioDetectionContainer`, each with their own label pool/`setXVisible()`), structurally identical copies of `fireDetectionContainer` -- "Digital Input `<AlarmInID>`", "Relay `<N>`" (`N` extracted from `RelayToken`'s own trailing digits, e.g. `"Relay-1"` -> `"1"`, falling back to the raw token otherwise), and a plain, unsuffixed "Audio Detection" (every real capture so far has exactly one `AudioSourceToken`; a device with more than one simultaneously active source would render indistinguishable duplicate labels -- not fixed, unobserved on real hardware). Per explicit user answer to a direct question: all three are brand-new, standalone rows with their own independent Show/Hide switches (not combined into one row), and deliberately NOT capability-gated -- always shown for every channel, same shape REQ-PLY-141 established for "Fire Detection". See `docs/SRS.md`'s REQ-PLY-142, `docs/DESIGN.md` §2.7, and `MEMORY.md`. |
| 2026-09-16 | REQ-PLY-141, new "Fire Detection" context-menu row (Onvif Event group), requested directly by the user with two real device captures as proof. New `onvifMetadata.ts` parser, `parseOnvifEarlyFireDetectionEventsFromValue`/`parseOnvifEarlyFireDetectionEvents`, for a live `tns1:RuleEngine/Detection/EarlyFireDetection` ONVIF Event (`RuleName`/`VideoSourceToken` under `tt:Source`, `State` under `tt:Data`) -- confirmed by the user to be genuinely bidirectional (`State="true"` on trigger, `State="false"` on end), unlike REQ-PLY-133's Temperature Difference. `RTSPOverWebSocket` gained `onvifActiveFireDetectionRuleNames: Map<string, true>` and `mergeFireDetectionEvents()` (add on active, remove on inactive -- same shape `mergeMotionDetectionEvents()` uses for `windowIndex`, no auto-expiry workaround needed). `OnvifOverlay` gained a seventh independent overlay surface (`fireDetectionContainer`/`fireDetectionLabelsWrapper`/`fireDetectionLabelPool`, `setFireDetectionVisible()`) -- a bottom-anchored, rendered-video-rect-tracking `flex-wrap` label row showing `"Fire Detection <RuleName>"`, alphabetically sorted, structurally identical to REQ-PLY-131's own "Motion Detection N" label row (per the user's own explicit "Motion Detection과 같이" request) but with no ROI-box/border counterpart (this event carries no coordinates). Per explicit user answer to a direct question: this is a brand-new, standalone row with its own independent Show/Hide switch, deliberately NOT folded into the pre-existing "Early Fire Detection" row (REQ-PLY-121/124, a `SunapiManager`-polled coordinate-box overlay -- a completely different data source despite the overlapping ONVIF topic name, see `OnvifEarlyFireDetectionEvent`'s own "Naming note"), and deliberately NOT capability-gated (unlike Motion Detection's own row, which has since grown `attributes.cgi` gating) -- always shown for every channel. See `docs/SRS.md`'s REQ-PLY-141, `docs/DESIGN.md` §2.7, and `MEMORY.md`. |
| 2026-09-16 | REQ-PLY-140, revised REQ-PLY-113 -- real bug fix, reported directly by the user with a real device capture (a near-full-frame Fire detection, `BoundingBox left="0.0" top="0.0" right="2047.0" bottom="1535.0"` on a 2048x1536 frame, classified via the standard `tt:Type`/`StringLikelihood` field per REQ-PLY-128). `renderObject()`'s label (`onvif-overlay-label`, showing Object Id/Type/Likelihood) previously always sat above its anchor point (`transform: translateY(-100%)`, set once as a static property in `resizePool()`) -- when the anchor (the bounding box's own top edge, or the mapped `CenterOfGravity` when no bounding box is present) is at or near the overlay container's own top edge, "above" renders the label's own box entirely past `y=0`, outside the container's visible bounds -- the label, and everything in it, effectively invisible despite being correctly computed and drawn. Fixed by moving the label's `transform` out of `resizePool()`'s static styling into `renderObject()` itself, recomputed every render: `translateY(-100%)` (above, unchanged default) when the anchor's own distance from the container's top is at least `LABEL_MIN_TOP_MARGIN_PX` (`24`, a conservative estimate of the label's own rendered height -- not measured via the DOM, this class's established avoid-synchronous-layout-reads convention, see REQ-PLY-112's own `ResizeObserver` rationale), otherwise `translateY(0)` (flush against/just below the anchor instead). New `onvifMetadata.test.ts` regression test locks in this exact second real capture's `BoundingBox`/`CenterOfGravity`/`Fire` classification (reconfirming REQ-PLY-112's Transformation finding generalizes: same 2048x1536 camera, same pixel-to-normalized `Translate`/`Scale` recipe, `CenterOfGravity` again exactly the `BoundingBox`'s own midpoint); new `OnvifOverlay.test.ts` tests assert the flip at `top=0` and the unchanged above-placement well away from the top edge. See `docs/SRS.md`'s REQ-PLY-140/revised REQ-PLY-113 and `MEMORY.md`. |
| 2026-09-16 | REQ-PLY-139, two real bug fixes reported directly by the user against real device data. **(1)** `parseOnvifMotionDetectionEventsFromValue()`'s `windowIndex` is now optional (`number \| undefined`) -- a real device's inactive-condition event (`Motion="0"`/`State="false"`) omits `tt:Key`/`Window` entirely on both topic shapes, which the previous "not finite -> drop" guard silently discarded, leaving `onvifActiveMotionDetectionWindows` (and so the label/ROI blink) stuck active forever. `mergeMotionDetectionEvents()` now treats a `windowIndex`-less inactive event as "clear every currently-active window" instead. **(2)** `OnvifOverlay`'s Motion Detection ROI boxes are hollow again, not filled -- REQ-PLY-137/138's filled-interior design visibly obscured the video underneath a large ROI (reported with a screenshot). `'Rectangle'`-mode (and degenerate <3-point `'Polygon'`) now uses a real, unclipped CSS `border`; `'Polygon'`-mode (3+ points) draws a thin ring via a single evenodd `clip-path` (`path(evenodd, "M <outer> Z M <inner> Z")`, outer polygon plus a centroid-inset inner polygon) instead of filling the whole clipped region -- two new mutually-exclusive CSS classes, `onvif-motion-detection-roi-rect`/`-ring`, each with their own blink `@keyframes` (`border-color` vs. `background-color`). See `docs/SRS.md`'s REQ-PLY-139, `docs/DESIGN.md` §2.7, and `MEMORY.md`. |
| 2026-09-16 | REQ-PLY-138, requested directly by the user with the exact `attributes.cgi` attribute given (`<attribute name="ROIType" type="enum" value="Polygon".../>`): REQ-PLY-137's `clip-path`-as-exact-polygon rendering now only applies when a new `RTSPOverWebSocket.motionDetectionRoiType` property (set by the consuming page from `attributes.cgi`'s device-wide `Eventsource/Support/ROIType`) is `'Polygon'`. `'Rectangle'` (the fallback for anything else, including the property never being set) means the ROI's `Coordinates` is exactly two points, `[topLeft, bottomRight]` — `renderMotionDetectionRoiAt()` now clears `clip-path` entirely in that case (a 2-point `clip-path: polygon(...)` is invalid CSS) and lets the box paint as the plain rectangle its own bounding-rect `left`/`top`/`width`/`height` already describe. Defaults to `'Polygon'` when the property is never set, preserving REQ-PLY-137's own already-verified real capture rather than reverting to the pre-REQ-PLY-137 bug for an unupdated consuming page. See `docs/SRS.md`'s REQ-PLY-138, `docs/DESIGN.md` §2.7, and `MEMORY.md`. |
| 2026-09-16 | REQ-PLY-137, real bug fix reported directly by the user against a real device capture: REQ-PLY-136's Motion Detection ROI boxes drew the wrong shape/position for a non-axis-aligned ROI polygon (a real ROI can have up to `MaxROI` points per `attributes.cgi` — `8` on the reporting device — not just a rectangle's 4). `renderMotionDetectionRoiAt()` now sets `clip-path: polygon(...)` on each box, with `mapped` points normalized to percentages of the box's own bounding rect (`left`/`top`/`width`/`height` are still that bounding rect — only what visibly paints inside it changed) — the box is filled (`background-color`, set once in `resizeMotionDetectionRoiPool()`) rather than bordered, since a `border` can't correctly trace a `clip-path`'d element's own diagonal edges. `panelStyles.ONVIF_MOTION_DETECTION_STYLE`'s `.active` blink animation now varies `background-color` (translucent red alternating with the neutral gray fill) instead of `border-color`. See `docs/SRS.md`'s REQ-PLY-137 and `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-136, revising REQ-PLY-131, requested directly by the user with real `attributes.cgi`/`eventsources.cgi` captures as proof: the "Motion Detection" row is no longer shown unconditionally — it now requires the consuming page's own `motionDetection` property (set from `attributes.cgi`'s per-channel `Eventsource/Support/VA.MotionDetection`, same shape as `temperatureDetection`/`earlyFireDetection`), gated in `applyOnvifEventMenuStructure()`. The row's overlay also changed: `OnvifOverlay`'s single whole-video `motionBorderElement` (blinking whenever any window was active) is removed entirely, replaced by a sixth pool (`motionDetectionRoiBoxPool`/`motionDetectionRoiLabelPool`) drawing the channel's configured Motion Detection ROI catalog — new `SunapiManager.getMotionDetectionConfig()` (`/stw-cgi/eventsources.cgi?msubmenu=videoanalysis2&action=view&Channel=<N>`, filtered to the `DetectionType: "MotionDetection"` entry, set via the new `motionDetectionRois` property) — as static neutral-gray boxes labeled `"ROI N"`, each using the same bounding-box-of-polygon mapping `earlyFireDetectionContainer`/`temperatureRoiContainer` already established. Only the specific box whose `roiIndex` matches a currently-active window blinks (`.active` CSS class, reusing `panelStyles.ONVIF_MOTION_DETECTION_STYLE`'s existing `@keyframes`, now re-targeted per-box instead of at the removed single border) — `roiIndex === windowIndex + 1`, confirmed by explicit user answer (ONVIF's 0-based `Window` vs. this endpoint's 1-based `ROI` numbering). The pre-existing "Motion Detection N" bottom labels are unchanged. See `docs/SRS.md`'s REQ-PLY-136, `docs/DESIGN.md` §2.7, and `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-134 confirmed bidirectional: the user provided a second real device capture, `<tt:SimpleItem Name="AlarmActive" Value="false"/>`, proving `TemperatureAlarm` genuinely sends both states on real hardware — unlike REQ-PLY-133's Temperature Difference `State` (confirmed one-shot-`true`-only, requiring a blink+auto-expiry redesign), no such workaround is needed here. `onvifMetadata.test.ts` gained a dedicated `TEMPERATURE_ALARM_INACTIVE_XML` real-capture constant (replacing the previous placeholder test, which only synthesized `AlarmActive="false"` via a string substitution on the `"true"` capture) and a matching assertion. `docs/SRS.md`'s REQ-PLY-134 text updated to state this as confirmed, not an open assumption. See `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-134/135, requested directly by the user with a real device capture as proof. New "Temperature" Show/Hide row (REQ-PLY-134) draws the Box Temperature Detection ROI catalog fetched via new `SunapiManager.getBoxTemperatureDetectionConfig()` (`/stw-cgi/eventsources.cgi?msubmenu=boxtemperaturedetection&action=view&Channel=<N>`, set here via the new `temperatureRois` property) — one axis-aligned bounding box (of each ROI's `PolygonCoordinates`, same shape/rendering approach `EarlyFireDetectionOverlayRule.coordinates` already uses) plus an `AreaName` label per ROI, colored red/green live by a new `onvifMetadata.ts` parser, `parseOnvifTemperatureAlarmEventsFromValue`/`parseOnvifTemperatureAlarmEvents` (`tns1:RuleEngine/Radiometry/TemperatureAlarm`, `Areaname`/`RuleName`/`AlarmActive` `tt:SimpleItem`s under `tt:Source`/`tt:Data`), matched by `AreaName` (not `RuleName`) via `RTSPOverWebSocket.mergeTemperatureAlarmEvents()` — a new `onvifTemperatureAlarmStatesByAreaName: Map<string, boolean>` that **always replaces, never deletes** (unlike Temperature Difference's remove-on-inactive/auto-expiry shape), since every known area must keep showing its last known color rather than disappearing. `OnvifOverlay` gained a sixth independent overlay surface (`temperatureRoiContainer`, `temperatureRoiBoxPool`/`temperatureRoiLabelPool`, `setTemperatureRoiVisible()`) — a box with no alarm event received yet for its area renders neutral gray (`#94A3B8`), distinguishing "no data" from "confirmed not alarming" (`#22C55E`); alarming renders `#EF4444`. REQ-PLY-135 folds this new row and the pre-existing "Coordinate"/"Difference" rows out of their own standalone "Temperature" submenu-trigger group and into "Onvif Event" (REQ-PLY-130) as flat sibling rows — the standalone group's separator/header/submenu wrapper construction and `temperatureGroupElement` field are removed entirely, `applyTemperatureMenuState()` now only toggles each of the three rows' own `style.display`. Also per REQ-PLY-135, the live `Enable` flag from the same `getBoxTemperatureDetectionConfig()` response (new `temperatureRoiEnable` property) gates all three rows *jointly*, in addition to (not replacing) "Coordinate"/"Difference"'s own pre-existing `attributes.cgi`-based `temperatureDetection`/`temperatureDifference` flags — "Temperature" has no `attributes.cgi` capability of its own, so `temperatureRoiEnable` is its only gate. `temperatureRoiEnable`'s own `true` -> `false` transition resets all three rows' switches/overlays/cached data at once, the union of REQ-PLY-127's `temperatureDetection`/`temperatureDifference` capability-loss cleanup plus the new row's own. See `docs/SRS.md`'s REQ-PLY-134/135, `docs/DESIGN.md` §2.7, and `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-133, revised REQ-PLY-123, reported directly by the user right after REQ-PLY-123's "Difference" badge shipped, and confirming REQ-PLY-123's own topic check is correct (`endsWith('RuleEngine/Detection/TemperatureDifference')`, as asked). Root issue: a real device's `TemperatureDifference` event `State` is always `"true"` — a one-shot notification, not the persistent on/off state REQ-PLY-123 originally assumed — so the badge's "remove on `State: false`" design never actually fired on any real device, leaving no visual distinction between a rule that just triggered and one that triggered once, arbitrarily long ago; the user experienced this as the feature simply "not displaying." Fixed with two changes: (1) new `ONVIF_TEMPERATURE_DIFFERENCE_STYLE` (`panelStyles.ts`, same `step-start` 1s on/off blink shape as REQ-PLY-131's `ONVIF_MOTION_DETECTION_STYLE`) makes every shown badge blink; (2) `RTSPOverWebSocket.mergeTemperatureDifferenceEvents()` now schedules a `TEMPERATURE_DIFFERENCE_EXPIRY_MS` (5s default) `setTimeout` per `RuleName` on every `State: true` event, restarting the countdown on re-trigger (`onvifTemperatureDifferenceExpiryTimers: Map<string, TimeoutHandle>`) rather than waiting for a `State: false` that never comes — canceled in `stop()`/`disconnectedCallback()` (via new `clearTemperatureDifferenceExpiryTimers()`) so a timer from a torn-down session can't fire later. `State: false` handling itself is kept as an immediate-removal fallback, dead code against every device behavior confirmed so far. See `docs/SRS.md`'s REQ-PLY-133 and `MEMORY.md`. |
| 2026-09-15 | Revised REQ-PLY-128, requested directly by the user: fetched and verified ONVIF's own published `metadatastream.xsd` directly instead of trusting this codebase's own prior "vendor-only, non-standard" claim about the bare `tt:Class/tt:Type` (`Likelihood` attribute) Fire/Smoke shape — it's wrong. The schema (`tt:Class` typed `ClassDescriptor`) explicitly marks the *other* field, `ClassCandidate`, `<!-- Deprecated -->`; the bare `Type` element (`StringLikelihood`) is the current, non-deprecated, schema-legal-`maxOccurs="unbounded"` field. Renamed `parseVendorClassType()` → `parseStringLikelihoodTypes()` and made it return an array via `toArray()` (a real, previously-silent gap: a device reporting more than one simultaneous `Type`, e.g. both `Fire` and `Smoke` on one object, previously parsed to zero candidates, since `fast-xml-parser` only arrays a *repeated* element and the old single-object read didn't handle that case). `parseClassCandidates()` now returns the `Type` list outright when non-empty and falls back to the deprecated `ClassCandidate` list only when a device reports none — not a `Likelihood`-based tie-break merge, since a deprecated field must never outrank the current one regardless of either's numeric value. See `docs/SRS.md`'s revised REQ-PLY-128 and `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-132, real bug fix found via code review right after REQ-PLY-130 shipped: an `earlyFireDetection` capability transition from `false` to `true` (e.g. a channel switch to an Early-Fire-Detection-capable channel while the "Object Detection" row's toggle was still On from a previous, non-capable channel) left `onvifOverlaySwitch`/`OnvifOverlay.visible` stale at `true`. `applyOnvifEventMenuStructure()` only hides the "Object Detection" row (`display:none`) on this transition — it never resets the row's own switch or overlay flag — so with `smokeVisible`/`fireVisible` both still Off, `OnvifOverlay.render()`'s object filter (`smokeVisible \|\| fireVisible ? filtered : allObjects`) fell through to the unfiltered branch and kept drawing every detected object's box/label, contradicting the group's "Smoke"/"Fire"/"Early Fire Detection" switches, which all correctly read Off. The `earlyFireDetection` property setter now also calls `onvifOverlaySwitch?.setValue(false)`/`onvifOverlay?.setVisible(false)` on this specific `false` -> `true` transition — same "switch value doesn't imply `onChange`" reset shape `stopEarlyFireDetection()` already uses for the Smoke/Fire/Early Fire Detection switches, and the same capability-transition-cleanup pattern REQ-PLY-127 established for capability *loss* (here applied to capability *gain* instead). See `docs/SRS.md`'s REQ-PLY-132 and `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-130/131, requested directly by the user: the "Onvif Event" group (previously shown only for `earlyFireDetection`-capable channels, replacing the flat "ONVIF Event" toggle entirely) is now always shown for every channel — the flat toggle is folded into it as a renamed "Object Detection" row, visible only when `earlyFireDetection` is falsy (unchanged Smoke/Fire/Early Fire Detection rows now show/hide independently within the same always-present group instead of the group itself appearing/disappearing). A new "Motion Detection" row, NOT capability-gated at all, joins it: new `parseOnvifMotionDetectionEventsFromValue`/`parseOnvifMotionDetectionEvents` (`util/onvifMetadata.ts`) accept two real device-captured ONVIF Event shapes as equivalent active/inactive triggers (`tns1:VideoAnalytics/tnssamsung:MotionDetection`'s `Motion` SimpleItem and the standard `tns1:VideoSource/MotionAlarm`'s `State` SimpleItem, both keyed by a shared `tt:Key/tt:SimpleItemDescription` Name="Window" index), accumulated by `RTSPOverWebSocket.onvifActiveMotionDetectionWindows: Map<number, true>` (added on active, removed on inactive — immediately, per explicit user answer, same shape as Temperature Difference's rule states). `OnvifOverlay` gained a fifth independent overlay surface (`motionDetectionContainer`, `setMotionDetectionVisible()`) drawing "Motion Detection N" (`N = windowIndex + 1`) labels in a bottom-anchored flex row plus a single blinking border (`panelStyles.ONVIF_MOTION_DETECTION_STYLE`'s `@keyframes`), both tracking the actual rendered (letterboxed) video rect via the existing `computeRenderedRect()`, not a fixed corner. See `docs/SRS.md`'s REQ-PLY-130/131, `docs/DESIGN.md` §2.7, and `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-129, real bug fix reported directly by the user right after REQ-PLY-127 shipped ("Temperature Difference 정보가 이제 보이지 않네요" / "행은 있고 토글도 On인데 배너가 안 뜨음"): a plain stop+reconnect to the *same*, still-capable channel left `temperatureCoordinateSwitch`/`temperatureDifferenceSwitch` stuck showing On even though `stop()` had already hidden the overlay content itself, since REQ-PLY-127's fix only covers a capability `true`→`false` transition, not `stop()` itself. `stop()` now also calls `temperatureCoordinateSwitch?.setValue(false)`/`temperatureDifferenceSwitch?.setValue(false)`, alongside the pre-existing `onvifOverlaySwitch?.setValue(false)` (which had the identical gap). See `docs/SRS.md`'s REQ-PLY-129 and `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-128, requested directly by the user with two real device captures as proof (one `tt:Class` classified `Fire`, the other `Smoke`, each alongside a generic `Other` `tt:ClassCandidate` reporting the identical `Likelihood`). Reverses this file's own earlier decision: `onvifMetadata.ts`'s `parseClassCandidates()` now parses the vendor's non-standard bare `<tt:Type Likelihood="...">` sibling under `tt:Class` (new `parseVendorClassType()`) as its own class candidate, pushed *ahead* of the standard `ClassCandidate` list — real Early Fire Detection devices report the actual `Fire`/`Smoke` classification only there, with the standard `ClassCandidate` alongside it always just `Other` at the same `Likelihood`; pushing it first means `RTSPOverWebSocket`/`OnvifOverlay`'s best-candidate `reduce` (first-wins-ties) now correctly prefers it. `OnvifOverlay` gained a "Fire" row sibling to "Smoke" in the "Onvif Event" group (`fireVisible`/`setFireVisible()`/`isFireObject()`, mirroring `smokeVisible`'s own shape exactly) — the two are independently toggleable (both, either, or neither at once), replacing the previous `smokeOnly` boolean (which only supported one filtered view at a time) with `smokeVisible`/`fireVisible` flags whose union drives `render()`'s object filter and `applyHidden()`'s container visibility. Each filtered box already shows Bounding Box + Likelihood + Type (`Smoke`/`Fire`) via the existing REQ-PLY-110/111/113 rendering, once fed the correct candidate. See `docs/SRS.md`'s REQ-PLY-128 and `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-127, requested directly by the user: switching to a channel losing Box Temperature Detection/Temperature Difference support left the previous channel's overlay content, cached data, and switch on/off indicator all stale, since only `stop()` (not a bare capability-loss transition) reset them. `temperatureDetection`/`temperatureDifference` setters now detect a `true`→`false` transition specifically and clear the corresponding cached Map, discard the Difference rule catalog, force-hide the corresponding overlay, and reset that switch back to Off. See `docs/SRS.md`'s REQ-PLY-127 and `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-126, real bug fix reported directly by the user: the REQ-PLY-124 `action=check` poll kept firing after playback had stopped. Root cause: `stop()` only covers the RTSP-stream lifecycle, but the poll belongs to the *SUNAPI connection's* lifecycle instead (owned by the consuming page) — turning the consuming page's own SUNAPI toggle off, or reconnecting to a different device/channel, never calls this library's `stop()` at all, so a poll started for a previous connection just kept running against whatever `SunapiClient` `SunapiManager` currently held. Fixed by extracting REQ-PLY-125's reset logic out of `stop()` into a new public `stopEarlyFireDetection()` method (idempotent), which `stop()` now just delegates to. Companion `wisenet-camera-discovery` change: `device.ts`'s `on_change_use_sunapi_client()` (Off branch) and `initSunapiManager()` (covering every reconnect path — `changehostname`/`changeport`/`changehttptype`/`changechannel`/the On branch — in one place) now both call `player.stopEarlyFireDetection()` directly, before tearing down or re-establishing the SUNAPI connection. See `docs/SRS.md`'s REQ-PLY-126 and `MEMORY.md`. |
| 2026-09-15 | REQ-PLY-125, requested directly by the user right after the Early Fire Detection group shipped: `stop()` now also resets the "Onvif Event" group's "Smoke"/"Early Fire Detection" switches themselves back to Off (`smokeSwitch?.setValue(false)`/`earlyFireDetectionSwitch?.setValue(false)`), not just their overlay — unlike REQ-PLY-115/119's own `stop()` handling (`setVisible(false)`/`setTemperatureVisible(false)`/`setDifferenceVisible(false)`), which hides the overlay but leaves those switches showing whatever they last were. `setValue()` doesn't fire `onChange` (see `Switch.ts`'s own doc comment), so `stop()` also does what that `onChange` would have for Early Fire Detection specifically: `onvifOverlay?.setEarlyFireDetectionVisible(false)` (an independent flag from "Smoke"'s own `visible`, not covered by the pre-existing `setVisible(false)` call), clears `earlyFireDetectionRuleCatalog`/`earlyFireDetectionReadingsByIndex`, and dispatches `earlyfiredetectionshow` (`{visible: false}`) so the consuming page's `SunapiManager.stopEarlyFireDetectionPolling()` actually stops the 1s poll rather than continuing against a stopped session. See `docs/SRS.md`'s REQ-PLY-125. |
| 2026-09-15 | Added the "Difference" row (REQ-PLY-122/123) to the Temperature context-menu group, requested directly by the user: for a channel whose `temperatureDifference` property is `true` (set by the consuming page from `attributes.cgi`'s per-channel `TemperatureDifference` — a separate flag from `BoxTemperatureDetection`), a second row shows a Show/Hide toggle for a persistent, fixed-position (not coordinate-mapped) banner listing every currently-active Temperature Difference rule. New `parseOnvifTemperatureDifferenceEventsFromValue`/`parseOnvifTemperatureDifferenceEvents` (`util/onvifMetadata.ts`) parse the `tns1:RuleEngine/Detection/TemperatureDifference` ONVIF Event shape (`RuleName`/`State` `tt:SimpleItem`s); `SunapiManager` gained `getTemperatureDifferenceRules(channel)` (`/stw-cgi/eventsources.cgi?msubmenu=temperaturedifference&action=view&Channel=<N>`, `channel` 0-based, confirmed live) to fetch each rule's `ThresholdTemperature` (never carried on the live event itself) once as a catalog, joined by `RuleName` in `RTSPOverWebSocket.mergeTemperatureDifferenceEvents()`. `OnvifOverlay` gained a third independent overlay surface (`differenceContainer`, not coordinate-mapped, `setDifferenceVisible()`) pooling one badge per currently-active rule (`differenceBadgePool`), per the user's explicit choice to show every active rule simultaneously — learned directly from REQ-PLY-120's own single-vs-multiple lesson, so this shipped array-shaped/accumulate-by-key from the start rather than needing its own follow-up fix. See `docs/SRS.md`'s REQ-PLY-122/123, `docs/DESIGN.md` §2.7, and `MEMORY.md`. |
| 2026-09-15 | Added the Early Fire Detection context-menu group (REQ-PLY-121/124), requested directly by the user: for a channel whose `earlyFireDetection` property is `true` (set by the consuming page from `attributes.cgi`'s per-channel `EarlyFireDetection`), the flat "ONVIF Event" row (REQ-PLY-115) is replaced by an "Onvif Event" flyout group containing a "Smoke" row (the same box/label overlay/pool as before, now filtered to only `classCandidates` whose best type is Smoke via `OnvifOverlay.setSmokeOnly()`/`isSmokeObject()`) and an "Early Fire Detection" Show/Hide row. Unlike the Temperature group (REQ-PLY-119), a channel without the capability keeps the original flat toggle unchanged — the choice between the two shapes is itself capability-gated, per explicit user answer (`applyOnvifEventMenuStructure()`). While Show is On, `OnvifOverlay` draws a fourth independent overlay surface (`earlyFireDetectionContainer`, `earlyFireDetectionBoxPool`/`earlyFireDetectionLabelPool`) — one axis-aligned bounding-rectangle box (of each rule's `Coordinates` polygon, not its exact outline; see REQ-PLY-124's own "Polygon shape" note) plus a label per configured Early Fire Detection rule, showing `RuleName` and (once the first poll response lands) `Avg`/`Min`/`MaxTemperature`. `SunapiManager` gained `getEarlyFireDetectionConfig()`/`getEarlyFireDetectionOptions()` (`/stw-cgi/eventsources.cgi?msubmenu=earlyfiredetection\|earlyfiredetectionoptions&action=view`, requested without a `Channel=` param per the user's exact URLs, so the caller's channel is picked out of the response array client-side) and a self-contained 1-second `action=check` poll (`startEarlyFireDetectionPolling()`/`stopEarlyFireDetectionPolling()`, same architecture as the existing SIP-call poll), dispatching `earlyfiredetectionreading`. Since this element has no `eventsources.cgi` access of its own (same reasoning as Temperature Difference's rule catalog), `RTSPOverWebSocket` only dispatches `earlyfiredetectionshow` on toggle and accepts the results back via `earlyFireDetectionRules`/`earlyFireDetectionReadings` properties — `wisenet-camera-discovery`'s new `earlyFireDetection.ts` module does the actual fetch/poll/forward. Coordinate space assumed already-intrinsic-pixel by analogy with REQ-PLY-112, unverified against a real device. See `docs/SRS.md`'s REQ-PLY-121/124 and `docs/DESIGN.md` §2.7. |
| 2026-09-15 | Follow-up fix + redesign, reported directly by the user right after the multi-area fix below: the Min coordinate never showed an `AreaName` label at all, because the one label per reading was anchored under the Max dot only. Split into per-dot label pools (`maxTemperatureLabelPool`/`minTemperatureLabelPool`), each dot showing its own temperature alongside the area identity (e.g. `"A 417.7°"`, more informative per element than area-name-alone). Also shrank the dots from `10px` to `6px` (reported as too large) and the labels to `9px` font/tighter padding, per the same report's request for "더 작고 더 효율적인 형식" (a smaller, more efficient format). |
| 2026-09-15 | Real bug fix, reported directly by the user against a real multi-area-configured device: only the most recently received Radiometry reading was ever shown, because `RTSPOverWebSocket.onvifLastTemperatureReading`/`OnvifOverlay`'s two static dots held exactly one reading — but a device with more than one configured detection area (`ItemID`) sends each area's reading in its own separate metadata message, not batched together, so a second area's message silently overwrote the first's. `parseOnvifBoxTemperatureReadingFromValue`/`parseOnvifBoxTemperatureReading` renamed to `parseOnvifBoxTemperatureReadingsFromValue`/`parseOnvifBoxTemperatureReadings` and now return **every** matching reading found in one parse call (an array, not a nullable single value) — `RTSPOverWebSocket` gained `onvifTemperatureReadingsByItemId: Map<string, OnvifBoxTemperatureReading>` and `mergeTemperatureReadings()`, accumulating each parsed reading by `ItemID` across separate messages rather than replacing a single cached value. `OnvifOverlay` gained three parallel pools (`maxTemperatureDotPool`/`minTemperatureDotPool`/`temperatureAreaLabelPool`) in place of the original two static dots, resized to the current reading count every render, same pooling shape as `boxPool`/`labelPool`. Also added, requested directly by the user in the same report: a text label under each area's Max dot showing `AreaName` (a new field on `OnvifBoxTemperatureReading`, read from `ttr:BoxTemperatureReading`'s `AreaName` attribute) — falling back to `ItemID` when `AreaName` is empty (every real capture seen so far reports it as `""`), since an always-empty label would defeat the purpose once more than one area is on screen at once. See `MEMORY.md` for the full investigation. |
| 2026-09-14 | Added the Temperature context-menu group (REQ-PLY-119/120), requested directly by the user: a capability-gated ("Coordinate" Show/Hide toggle, hidden entirely unless a new `temperatureDetection` property is `true` — set by the consuming page from `attributes.cgi`'s per-channel `BoxTemperatureDetection`, mirroring `android`) Min/Max box-temperature overlay for ONVIF Radiometry events (`tns1:VideoAnalytics/Radiometry/BoxTemperatureReading`, `ttr:BoxTemperatureReading`). New `parseOnvifBoxTemperatureReadingFromValue`/`parseOnvifBoxTemperatureReading` (`util/onvifMetadata.ts`) parse this structurally-unrelated ONVIF *Event* shape (not a `tt:VideoAnalytics/tt:Frame`); `OnvifOverlay` gained a second, independent overlay `<div>` (`temperatureContainer`, `setTemperatureVisible()`) for two static red/blue dot elements rather than sharing the existing box/label pool, since that pool's visibility is coupled to the unrelated "ONVIF Event" toggle. Coordinate space (already-intrinsic-pixel, no `Transformation`) is assumed by analogy with `BoundingBox`/`CenterOfGravity` (REQ-PLY-112) but unverified for this specific reading type against a real device. See `docs/DESIGN.md` §2.7 and `MEMORY.md`. |
| 2026-09-09 | REQ-PLY-115 revised: the "ONVIF Event" toggle row is now always present in the context menu instead of staying `display: none` until the first `VideoAnalytics` frame — reported live as the control having "disappeared" on a stream/profile that never sends ONVIF analytics metadata, indistinguishable from a bug. `applyOnvifOverlayMenuState()` now always sets `display: flex` and instead toggles a new `onvifOverlayStateElement` (`.onvif-overlay-state-dot`, same dot+`title` convention as the Audio group's `audioToggleStateElement`) between "Waiting for ONVIF metadata" / "Receiving ONVIF metadata". The switch (`onvifOverlaySwitch`) stays interactive in both states — turning it on before any metadata has arrived is harmless, `renderOnvifOverlay()` already no-ops with nothing cached. See `docs/SRS.md`'s REQ-PLY-115, `docs/TC.md`'s TC-PLY-116/117, and `MEMORY.md`. |
| 2026-09-08 | Bug fix: with native `<video controls>` on, the browser's own overflow "more options" popup stopped appearing once the "ONVIF Event" toggle was on. Root cause: `OnvifOverlay`'s mounted `<div>` is `position: absolute`, a sibling appended after `this.video` — the same stacking shape `RTSPOverWebSocket`'s pre-existing `videoContainerElement` already had a fix for (a positioned element paints above a plain-flow sibling regardless of DOM order, so it visually sits on top of the native controls bar whenever it isn't `hidden`; `pointer-events: none` only stops it intercepting clicks, not covering the popup visually). `OnvifOverlay` gained a second, independent `setSuppressed(suppressed)` on top of the existing user-facing `setVisible(visible)` — shown only when both allow it — and `RTSPOverWebSocket.applyVideoContainerVisibility()` now also calls `this.onvifOverlay?.setSuppressed(this._controls)` alongside its existing `videoContainerElement` handling, at all three of its call sites. See `setVisible(visible)`'s Method Analysis entry below and `MEMORY.md`'s matching entry. |
| 2026-09-07 | Perf fix: reported live as "video playback stutters while ONVIF bounding boxes are being drawn." Root cause: `OnvifOverlay.render()`/`RTSPOverWebSocket.renderOnvifOverlay()`/`MetaDataParser.parse()` all ran synchronously in the same main-thread call stack as video/audio RTP demuxing, once per metadata frame. Three overload sources fixed: (1) `OnvifOverlay` now pools box/label `<div>` pairs (`resizePool()`) instead of `removeChild`+`createElement` on every `render()`; (2) `RTSPOverWebSocket` now caches container size via a `ResizeObserver` (`onvifContainerSize`) instead of reading `clientWidth`/`clientHeight` — and forcing a synchronous reflow — on every metadata frame; (3) `MetaDataParser.ParsedMetaData` gained `jsonValue` (the pre-stringify parsed object) so `RTSPOverWebSocket` calls the new `parseOnvifVideoAnalyticsFrameFromValue()` directly instead of `JSON.parse()`-ing `.json` straight back out of the string it was just `JSON.stringify()`'d into. See `MEMORY.md`'s matching entry for the full benchmark/investigation and the `OnvifOverlay`/`parseOnvifVideoAnalyticsFrame` Method Analysis sections below for the per-symbol detail. |
| 2026-09-04 | `RTSPOverWebSocket.stop()` now hides the ONVIF overlay (`this.onvifOverlay?.setVisible(false)`) — requested directly by the user, so a stopped session doesn't leave a stale bounding box visible. See `setVisible(visible)`'s Method Analysis entry above. |
| 2026-09-04 | Bug fix: `parseOnvifVideoAnalyticsFrame` no longer applies `tt:Transformation` to `BoundingBox`/`CenterOfGravity` — a real device capture proved that inverse-divide corrupted already-pixel-space coordinates (see `parseOnvifVideoAnalyticsFrame`'s Method Analysis below and `MEMORY.md`) |
| 2026-09-04 | `OnvifOverlay` rendering surface changed from SVG (`<rect>`/`<text>`) to plain positioned `<div>`s, per explicit user request — see its Structure/Method Analysis/RFC References sections below |
| 2026-09-04 | Bug fix: `RTSPOverWebSocket` now caches the last-parsed frame (`onvifLastFrame`) and calls a shared `renderOnvifOverlay()` from three trigger points instead of only from `onRTSPOverWebSocketMeta` — see `OnvifOverlay`'s Call Stack section below |
| 2026-09-04 | Initial version — implements SRS §4.10 (REQ-PLY-110 through REQ-PLY-116), DESIGN §2.7 |
| 2027-01-01 | Fixed a diagram that did not render (a `;` or `{}` inside a Mermaid label). |
| 2027-01-01 | Boxes disappear after `onvifFrameTimeout` without a new frame (REQ-PLY-160); `OnvifOverlay.visibleLayers` for a capture with the overlay (REQ-PLY-164) |

---

This document covers three new, related pieces added on top of the existing `MetaDataParser`
(`03-mediaSession-core-video.md`) pipeline: a pure ONVIF XML-shape parser, an SVG overlay renderer,
and a standalone toggle-switch component the overlay is shown/hidden with. None of these replace or
modify `MetaDataParser`'s own behavior or the public `meta` event — they consume its already-parsed
JSON output as one more listener alongside the existing `dispatch('meta', ...)` call.

## Contents

- [`parseOnvifVideoAnalyticsFrame` (`util/onvifMetadata.ts`)](#parseonvifvideoanalyticsframe-utilonvifmetadatats)
- [`parseOnvifBoxTemperatureReadings` (`util/onvifMetadata.ts`)](#parseonvifboxtemperaturereadings-utilonvifmetadatats)
- [`parseOnvifTemperatureDifferenceEvents` (`util/onvifMetadata.ts`)](#parseonviftemperaturedifferenceevents-utilonvifmetadatats)
- [`parseOnvifMotionDetectionEvents` (`util/onvifMetadata.ts`)](#parseonvifmotiondetectionevents-utilonvifmetadatats)
- [`onvifEventColors` (`components/ui/onvifOverlay/onvifEventColors.ts`)](#onvifeventcolors-componentsuionvifoverlayonvifeventcolorsts)
- [`OnvifOverlay` (`components/ui/onvifOverlay/OnvifOverlay.ts`)](#onvifoverlay-componentsuionvifoverlayonvifoverlayts)
- [`createSwitch` (`components/ui/switch/Switch.ts`)](#createswitch-componentsuiswitchswitchts)

## `parseOnvifVideoAnalyticsFrame` (`util/onvifMetadata.ts`)

### Structure

A pure function module — no class, no state. Takes the *already-parsed* JSON string
`MetaDataParser`/`MetaDataParser.test.ts` already produce (via `fast-xml-parser`, see
`03-mediaSession-core-video.md`) and extracts a small typed model, matching only the shapes real
ONVIF `tt:MetadataStream`/`tt:VideoAnalytics` metadata actually uses (verified against the real
`onvif.xsd` `ClassDescriptor`/`ShapeDescriptor`/`Frame` types — see `MEMORY.md`'s
`MetaDataParser.parse()` entry for that verification).

```ts
export interface OnvifBoundingBox { left: number; top: number; right: number; bottom: number; }
export interface OnvifPoint { x: number; y: number; }
export interface OnvifClassCandidate { type: string; likelihood: number; }
export interface OnvifAnalyticsObject {
  objectId: string;
  boundingBox?: OnvifBoundingBox;   // read as-is; already intrinsic pixel space on real hardware
  centerOfGravity?: OnvifPoint;     // same
  classCandidates: OnvifClassCandidate[];
}
export interface OnvifVideoAnalyticsFrame {
  utcTime: string;
  videoSourceToken?: string;
  objects: OnvifAnalyticsObject[];
}

export function parseOnvifVideoAnalyticsFrame(json: string): OnvifVideoAnalyticsFrame | null;
export function parseOnvifVideoAnalyticsFrameFromValue(parsed: unknown): OnvifVideoAnalyticsFrame | null;
```

### Method Analysis

- **`parseOnvifVideoAnalyticsFrameFromValue(parsed)`** — the real implementation: walks
  `parsed['tt:MetadataStream']['tt:VideoAnalytics']['tt:Frame']` off an already-parsed value (no
  `JSON.parse` of its own). Extracted out of `parseOnvifVideoAnalyticsFrame` (below) so a caller that
  already has the parsed object — `RTSPOverWebSocket` via `ParsedMetaData.jsonValue`, see
  `MetaDataParser`'s own doc comment and `MEMORY.md`'s "ONVIF overlay drawing stole main-thread time"
  entry — doesn't have to `JSON.parse()` a string that was *just* `JSON.stringify()`'d from this exact
  same object, on every single metadata frame. Same `null`-not-throw contract as
  `parseOnvifVideoAnalyticsFrame` for anything that isn't a non-`null` object or isn't this exact shape.
- **`parseOnvifVideoAnalyticsFrame(json)`** — thin wrapper: `JSON.parse(json)` (catching and returning
  `null` on malformed JSON), then delegates to `parseOnvifVideoAnalyticsFrameFromValue` for the actual
  `['tt:MetadataStream']['tt:VideoAnalytics']['tt:Frame']` walk (the shape `fast-xml-parser`'s
  `removeNSPrefix: false` configuration in `MetaDataParser.ts` produces — namespace prefixes are
  kept on every key). Kept for callers that only have the JSON string (this file's own tests; any
  future caller without direct access to the pre-stringify object). Returns `null` (does not throw)
  for anything that isn't this exact shape — malformed JSON, a metadata frame belonging to a
  different ONVIF topic, or a `Frame` with no
  `Object` at all (an empty-but-valid analytics tick) all resolve to `null`, which callers treat as
  "nothing to render," not an error.
- **Transformation is deliberately NOT applied.** `Frame['tt:Transformation']`'s `Translate`/`Scale`
  is parsed by nothing in this file — `BoundingBox`/`CenterOfGravity` `@attributes` are read
  straight through as-is. An earlier version of this function *did* inverse-apply it
  (`px = (rx - translateX) / scaleX`), on the assumption that non-identity `Translate`/`Scale`
  meant raw coordinates needed correcting into pixel space. A real Wisenet/Samsung camera capture
  (2048x1536, see `MEMORY.md`) disproved that: its `BoundingBox`/`CenterOfGravity` values were
  already in that camera's own intrinsic pixel space (confirmed two ways — their magnitudes matched
  the live resolution, and `CenterOfGravity` was exactly the `BoundingBox`'s own midpoint, which
  only holds if both are already the same untransformed coordinates), while its accompanying
  `Transformation` (`Translate x="-1.0" y="1.0"`, `Scale x="0.000977" y="-0.001302"`) turned out to
  be a *pixel-to-normalized* ONVIF-compliance recipe instead (`scaleX`/`scaleY` come out to
  `~= 2/width`/`~= -2/height` for that camera's real resolution — the standard pixel → `[-1, 1]`
  conversion). Inverse-applying it blew these exact real numbers up into coordinates far outside the
  video frame (with a resulting negative height on the rendered `<rect>`, which browsers silently
  refuse to draw at all) — the actual root cause of a real "toggled the overlay on, no bounding box
  ever appears" report on production hardware. See `onvifMetadata.ts`'s `parseBoundingBox` doc
  comment for the full writeup, and `onvifMetadata.test.ts`'s real-device-capture regression test.
- **`tt:Object` extraction.** `Frame['tt:Object']` may be a single object or an array (an XML
  element that occurs once vs. more than once parses to a bare object vs. an array with
  `fast-xml-parser`'s default settings, since `isArray` wasn't configured in `MetaDataParser.ts` —
  this function normalizes both into an array). Each object's `@attributes.ObjectId`,
  `tt:Appearance/tt:Shape/tt:BoundingBox`/`tt:CenterOfGravity` `@attributes` (if present), and
  `tt:Appearance/tt:Class` are read into one `OnvifAnalyticsObject`'s `classCandidates`. **Corrected
  2026-09-15 (REQ-PLY-128), confirmed directly against ONVIF's own published `metadatastream.xsd`**:
  `tt:Class` is typed `ClassDescriptor`, whose schema explicitly marks `ClassCandidate` (`tt:Type`
  text + `tt:Likelihood` number, as two *child elements*) `<!-- Deprecated -->`; the *current,
  non-deprecated* field is a bare `tt:Type` element (type `StringLikelihood` — free-form string text,
  `Likelihood` as an XML *attribute*, `maxOccurs="unbounded"` so a device may report several at once).
  An earlier version of this paragraph (and this codebase's own comments) called that bare `tt:Type`
  shape "vendor-only"/"non-standard" — that was simply wrong, not a deliberate simplification; see
  `MEMORY.md` for the correction. `parseClassCandidates()` now reads the `tt:Type` (`StringLikelihood`)
  list when present and only falls back to the deprecated `ClassCandidate` list when a device reports
  no `tt:Type` entries at all. `boundingBox`/`centerOfGravity`/`classCandidates` are all optional/can
  be empty — `OnvifOverlay` (below) renders whatever subset is actually present.

### Call Stack

```mermaid
sequenceDiagram
    participant CE as RTSPOverWebSocket.onRTSPOverWebSocketMeta
    participant Parse as parseOnvifVideoAnalyticsFrame
    participant Overlay as OnvifOverlay

    CE->>CE: dispatch('meta', { json, xml })  [unchanged, public]
    CE->>Parse: parseOnvifVideoAnalyticsFrame(meta.json)
    Parse-->>CE: OnvifVideoAnalyticsFrame | null
    CE->>Overlay: render(frame, ...)  [only if non-null and overlay visible]
```

### RFC / Standard References

ONVIF Streaming Specification / `onvif.xsd` (`tt:` namespace) — not an IETF/ITU RFC. See
`docs/player/README.md`'s consolidated standards map.

### Relations & Data Flow

```mermaid
classDiagram
    class MetaDataParser { +parse(byteData) }
    class RTSPOverWebSocket { +onRTSPOverWebSocketMeta(meta) }
    class OnvifOverlay { +render(frame, ...) }
    MetaDataParser --> RTSPOverWebSocket : callback({channelId, xml, json})
    RTSPOverWebSocket --> OnvifOverlay : render(parseOnvifVideoAnalyticsFrame(json))
```

---

## `parseOnvifBoxTemperatureReadings` (`util/onvifMetadata.ts`)

### Structure

Added 2026-09-14 (SRS REQ-PLY-119/120, requested directly by the user); renamed/pluralized
2026-09-15 to return every matching reading, not just the first (see History). Same file, same
pure-function style as `parseOnvifVideoAnalyticsFrame` above, but a structurally unrelated ONVIF
shape: `tns1:VideoAnalytics/Radiometry/BoxTemperatureReading` arrives as an ONVIF *Event*
(`tt:Event/wsnt:NotificationMessage`, WS-Notification), not a `tt:VideoAnalytics/tt:Frame` — a real
Wisenet thermal-channel capability (`attributes.cgi`'s per-channel `BoxTemperatureDetection`) that
can have multiple independently-configured detection areas (`ItemID`s), each reported in its own
separate metadata message rather than batched together (confirmed live).

```ts
export interface OnvifTemperaturePoint { x: number; y: number; temperature: number; }
export interface OnvifBoxTemperatureReading {
  utcTime: string;
  itemId?: string;
  areaName?: string; // added 2026-09-15
  max: OnvifTemperaturePoint;
  min: OnvifTemperaturePoint;
  average?: number;
}

export function parseOnvifBoxTemperatureReadings(json: string): OnvifBoxTemperatureReading[];
export function parseOnvifBoxTemperatureReadingsFromValue(parsed: unknown): OnvifBoxTemperatureReading[];
```

### Method Analysis

- **`parseOnvifBoxTemperatureReadingsFromValue(parsed)`** — the real implementation. Walks
  `parsed['tt:MetadataStream']['tt:Event']` (normalized via `toArray`, same single-vs-array
  ambiguity as `tt:Object`), then each event's `['wsnt:NotificationMessage']` (also `toArray`'d),
  checking `wsnt:Topic` (via `readTopicText`, below) against the suffix `Radiometry/
  BoxTemperatureReading` — a suffix match, not exact equality, since the real topic string carries
  the full namespaced path (`tns1:VideoAnalytics/Radiometry/BoxTemperatureReading`) and only the
  tail is load-bearing here. On a match, reads `wsnt:Message/tt:Message`'s `UtcTime` attribute, then
  walks `tt:Data/tt:ElementItem` (`toArray`'d again), collecting every element whose
  `ttr:BoxTemperatureReading` child has every required attribute (see
  `parseBoxTemperatureReadingElement` below) into the result array — not just the first, since
  2026-09-15 (see History: a real capture showed a device sending each configured area's reading in
  its own separate metadata message, one `ItemID` at a time, not multiple `ttr:BoxTemperatureReading`
  elements batched into one message — this function still collects every match within a single call
  rather than stopping at the first, on the unobserved-but-schema-plausible chance a device *does*
  batch more than one). Returns an empty array if nothing matches — same not-an-error contract as
  `parseOnvifVideoAnalyticsFrameFromValue` (a metadata frame belonging to a different topic, or
  missing required fields, isn't a parse failure, just "nothing to render"). Has no memory of
  previous calls — `RTSPOverWebSocket` is what accumulates readings *across* separate messages, see
  its own `onvifTemperatureReadingsByItemId`/`mergeTemperatureReadings()` below.
- **`readTopicText(topicNode)`** — `wsnt:Topic` carries both a `Dialect` attribute and text content,
  so (per this file's `textNodeName: 'value'` convention) `fast-xml-parser` produces
  `{ '@attributes': {...}, value: '...' }`, not a bare string; this reads `.value` in that case and
  falls back to treating the node as a bare string otherwise (a topic with no attributes at all).
- **`parseBoxTemperatureReadingElement(reading, utcTime)`** — reads `ttr:BoxTemperatureReading`'s
  `@attributes`: `MaxTemperature`/`MaxTemperatureCoordinatesX`/`MaxTemperatureCoordinatesY`/
  `MinTemperature`/`MinTemperatureCoordinatesX`/`MinTemperatureCoordinatesY` (all required — any one
  missing/non-numeric fails the whole reading, returning `null`), `AverageTemperature`/`ItemID`/
  `AreaName` (all optional), via the same `parseNumericAttribute` helper `parseBoundingBox` already
  uses (attribute values are always strings per this file's `parseAttributeValue: false` convention,
  so every numeric field goes through an explicit `Number()` conversion). `AreaName` was added
  2026-09-15, requested directly by the user to label each area's dots on screen — every real
  capture seen so far reports it as an empty string even with multiple areas configured, so
  `OnvifOverlay`'s own rendering falls back to `itemId` when `areaName` is empty (see that class's
  `renderTemperatureReadingAt()`).
- **Coordinate space is assumed, not verified.** `MaxTemperatureCoordinatesX/Y`/
  `MinTemperatureCoordinatesX/Y` are read as-is and later mapped by `OnvifOverlay` using the exact
  same intrinsic-pixel-space assumption REQ-PLY-112 established for `BoundingBox`/
  `CenterOfGravity` (no `tt:Transformation` applied — there isn't one in this event shape to begin
  with). **Unverified against a real device for this specific reading type** at the time this was
  written — a thermal sensor's own resolution could in principle differ from the visible-video
  intrinsic size this gets mapped against, which would show up as the drawn dots landing at a
  scaled-wrong position (not as them failing to appear at all). Adjust here if a real capture
  disproves it, same as `parseBoundingBox`'s own documented history above.
- **`parseOnvifBoxTemperatureReadings(json)`** — thin `JSON.parse` (catching malformed JSON,
  returning `[]`) + delegate wrapper, same shape as `parseOnvifVideoAnalyticsFrame`.

### Call Stack

Same shape as `parseOnvifVideoAnalyticsFrame`'s diagram above, run as a fallback: `RTSPOverWebSocket
.onRTSPOverWebSocketMeta()` tries `parseOnvifVideoAnalyticsFrameFromValue`/`parseOnvifVideoAnalyticsFrame`
first and only attempts `parseOnvifBoxTemperatureReadingsFromValue`/`parseOnvifBoxTemperatureReadings`
if that returns `null` — a single metadata chunk is one ONVIF shape or the other, never both, so
this is a plain either/or, not a merge at the parse level (the merge happens one level up, in
`RTSPOverWebSocket.mergeTemperatureReadings()`, across separate calls).

### RFC / Standard References

ONVIF Analytics Radiometry Specification (`ttr:` namespace, `ver20/analytics/radiometry`) — not an
IETF/ITU RFC. See `docs/player/README.md`'s consolidated standards map.

### Relations & Data Flow

```mermaid
classDiagram
    class RTSPOverWebSocket { +onRTSPOverWebSocketMeta(meta) +mergeTemperatureReadings(readings) }
    class OnvifOverlay { +render(frame, temperatureReadings, ...) }
    RTSPOverWebSocket --> OnvifOverlay : render(Array.from(onvifTemperatureReadingsByItemId.values()))
```

---

## `parseOnvifTemperatureDifferenceEvents` (`util/onvifMetadata.ts`)

### Structure

Added 2026-09-15 (SRS REQ-PLY-122/123, requested directly by the user). Same file, same
plural-array-from-the-start shape `parseOnvifBoxTemperatureReadings` already settled on. Structurally
the same ONVIF *Event* envelope as that function (`tt:Event/wsnt:NotificationMessage`), but a
genuinely different underlying capability: `attributes.cgi`'s `Eventsource/Support/
TemperatureDifference` is a separate per-channel flag from `BoxTemperatureDetection` (confirmed live
by `attributes.cgi`'s own independent `MaxBoxTemperatureDetectionArea`/`MaxTemperatureDifferenceRule`
limits), and the event content uses flat `tt:SimpleItem` Name/Value pairs under `tt:Source`/`tt:Data`
instead of a dedicated `ttr:BoxTemperatureReading` element — no coordinates at all, just a rule name
and an on/off state.

```ts
export interface OnvifTemperatureDifferenceEvent {
  utcTime: string;
  ruleName: string;
  state: boolean;
}

export function parseOnvifTemperatureDifferenceEvents(json: string): OnvifTemperatureDifferenceEvent[];
export function parseOnvifTemperatureDifferenceEventsFromValue(parsed: unknown): OnvifTemperatureDifferenceEvent[];
```

### Method Analysis

- **`parseOnvifTemperatureDifferenceEventsFromValue(parsed)`** — the real implementation. Same
  `tt:MetadataStream/tt:Event/wsnt:NotificationMessage` walk (via `toArray`) and `wsnt:Topic` suffix
  match (`readTopicText`, matched against `RuleEngine/Detection/TemperatureDifference`) as
  `parseOnvifBoxTemperatureReadingsFromValue`, then reads `RuleName` off `tt:Message/tt:Source`'s
  `tt:SimpleItem`s and `State` off `tt:Data`'s, via a new `findSimpleItemValue(simpleItem, name)`
  helper (finds the `tt:SimpleItem` — single-or-array, same ambiguity as `tt:Object`/`tt:ElementItem`
  — whose `Name` attribute equals `name`, returns its `Value`). `State`'s wire value (`"true"`/
  `"false"`) is parsed to a real boolean. Collects every matching, fully-valid event per call (an
  array) for the same reason `parseOnvifBoxTemperatureReadingsFromValue` does (schema-plausible
  multi-event batching, even though no real device has been observed doing it) — has no memory of
  previous calls itself; `RTSPOverWebSocket` is what tracks active/inactive state *across* separate
  messages (see its own `onvifActiveTemperatureDifferenceStates`/`mergeTemperatureDifferenceEvents()`
  below). Returns an empty array (never throws) for an unrelated topic or missing `RuleName`/`State`,
  same not-an-error contract as every other parser in this file.
- **This event carries no `ThresholdTemperature` at all** — unlike `OnvifBoxTemperatureReading`,
  which is fully self-contained, a Temperature Difference event only ever says *which* rule changed
  state, never its configured threshold. That value lives in a separate rule catalog, fetched via
  `SunapiManager.getTemperatureDifferenceRules()` (see `02-network.md`) and joined by `RuleName` on
  the consuming side (`RTSPOverWebSocket.mergeTemperatureDifferenceEvents()`) — this module has no
  knowledge of that catalog at all, matching its own "pure parsing, no DOM/network" scope.

### Call Stack

Same shape as `parseOnvifBoxTemperatureReadingsFromValue`'s own Call Stack — a third fallback
attempt in `RTSPOverWebSocket.onRTSPOverWebSocketMeta()`, tried unconditionally alongside the
Radiometry parse once the `tt:VideoAnalytics` frame parse has already returned `null` (all three
ONVIF metadata shapes are mutually exclusive per chunk on the wire, so trying more than one that
returns empty is harmless, not a real ambiguity).

### RFC / Standard References

None specific — `tt:Event`/`wsnt:NotificationMessage`/`tt:SimpleItem` are the generic ONVIF Core
Specification event-notification shapes (not Radiometry-specific), carrying a Wisenet-defined
`RuleEngine/Detection/TemperatureDifference` topic and rule engine. Not an IETF/ITU RFC. See
`docs/player/README.md`'s consolidated standards map.

### Relations & Data Flow

```mermaid
classDiagram
    class RTSPOverWebSocket { +onRTSPOverWebSocketMeta(meta) +mergeTemperatureDifferenceEvents(events) }
    class SunapiManager { +getTemperatureDifferenceRules(channel) }
    class OnvifOverlay { +render(frame, ..., differenceStates) }
    RTSPOverWebSocket --> SunapiManager : (consuming page) getTemperatureDifferenceRules(channel) -> temperatureDifferenceRules property
    RTSPOverWebSocket --> OnvifOverlay : render(Array.from(onvifActiveTemperatureDifferenceStates.values()))
```

---

## `parseOnvifMotionDetectionEvents` (`util/onvifMetadata.ts`)

### Structure

Added 2026-09-15 (SRS REQ-PLY-131, requested directly by the user with four real `onmeta` captures
as proof). Same file, same `tt:Event`/`wsnt:NotificationMessage` ONVIF Event envelope as
`parseOnvifTemperatureDifferenceEvents` above, but accepting **two** structurally different topics
as equivalent triggers rather than one — a real device was captured sending Motion Detection state
both ways:

```ts
export interface OnvifMotionDetectionEvent {
  utcTime: string;
  videoSourceToken?: string;
  windowIndex?: number; // 0-based, from tt:Key/tt:SimpleItemDescription's Window value; undefined on a real device's own tt:Key-less inactive event (REQ-PLY-139)
  active: boolean;
}

export function parseOnvifMotionDetectionEvents(json: string): OnvifMotionDetectionEvent[];
export function parseOnvifMotionDetectionEventsFromValue(parsed: unknown): OnvifMotionDetectionEvent[];
```

### Method Analysis

- **`parseOnvifMotionDetectionEventsFromValue(parsed)`** — the real implementation. Same
  `tt:MetadataStream/tt:Event/wsnt:NotificationMessage` walk (`toArray`) and `wsnt:Topic` suffix
  match (`readTopicText`) as `parseOnvifTemperatureDifferenceEventsFromValue`, but matching against
  *either* of two suffixes: `VideoAnalytics/tnssamsung:MotionDetection` (a Wisenet vendor topic) or
  `VideoSource/MotionAlarm` (the standard ONVIF Core topic) — per explicit user answer, both are
  accepted as equivalent triggers rather than picking one, since real captures show a device can send
  either shape. Reads `tt:Source`'s `VideoSource` SimpleItem (the vendor topic's own naming) or
  falling back to `Source` (the standard topic's naming) for `videoSourceToken`; reads `tt:Key`'s
  `Window` `tt:SimpleItemDescription` for `windowIndex` (`Number()`-converted; only a *present but
  non-numeric* value is dropped -- a genuinely absent `tt:Key`, confirmed live on a real inactive-
  condition event on both topic shapes, REQ-PLY-139, produces `windowIndex: undefined` instead of
  discarding the event, since `RTSPOverWebSocket.mergeMotionDetectionEvents()` still needs to see it
  to clear every active window); reads `tt:Data`'s `State` SimpleItem (`"true"`/`"false"`, the standard topic's own field)
  or, if absent, `Motion` (`"1"`/`"0"`, the vendor topic's own field) for `active` — whichever field
  is actually present on that particular event decides how it's read, they are never both checked
  against each other. `findSimpleItemValue()` (written for
  `parseOnvifTemperatureDifferenceEventsFromValue`'s `RuleName`/`State` pair) is reused as-is against
  `tt:SimpleItemDescription` elements too — both element shapes carry the same
  `@attributes.Name`/`@attributes.Value` pair, just under a different tag name, and this file's
  `attributesGroupName: '@attributes'` config parses them identically. Collects every matching,
  fully-valid event per call (an array), same not-an-error contract as every other parser in this
  file.
- **`parseOnvifMotionDetectionEvents(json)`** — thin `JSON.parse` (catching malformed JSON,
  returning `[]`) + delegate wrapper, same shape as every other parser in this file.

### Call Stack

Same shape as `parseOnvifTemperatureDifferenceEventsFromValue`'s own Call Stack — a fourth fallback
attempt in `RTSPOverWebSocket.onRTSPOverWebSocketMeta()`, tried unconditionally alongside the
Radiometry/Temperature-Difference parses once the `tt:VideoAnalytics` frame parse has already
returned `null` (all four ONVIF metadata shapes are mutually exclusive per chunk on the wire, so
attempting all three non-Frame parsers on every non-Frame chunk is harmless, not a real ambiguity).
Parsed events are handed to `RTSPOverWebSocket.mergeMotionDetectionEvents()`, which `Map.set()`s
(`active: true`) or `Map.delete()`s (`active: false`) `onvifActiveMotionDetectionWindows` keyed by
`windowIndex` — immediate removal on inactive (not the "never evicted" acceptance
`onvifTemperatureReadingsByItemId` has), per explicit user answer, same shape
`mergeTemperatureDifferenceEvents()` already uses for rule states. **REQ-PLY-139**: an event whose
`windowIndex` is `undefined` (a real device's own `tt:Key`-less inactive-condition event) is handled
specially — `active: false` with no `windowIndex` clears the Map entirely (`Map.clear()`), since there's
no single key to `delete()`; `active: true` with no `windowIndex` is dropped (unobserved on any real
device, and there's nothing sensible to `set()` without a key).

### RFC / Standard References

None specific — `tt:Event`/`wsnt:NotificationMessage`/`tt:SimpleItem`/`tt:SimpleItemDescription` are
the generic ONVIF Core Specification event-notification shapes; `tns1:VideoSource/MotionAlarm` is
itself a standard ONVIF Core topic (unlike `RuleEngine/Detection/TemperatureDifference` and
`tnssamsung:MotionDetection`, both Wisenet-defined). Not an IETF/ITU RFC. See
`docs/player/README.md`'s consolidated standards map.

### Relations & Data Flow

```mermaid
classDiagram
    class RTSPOverWebSocket { +onRTSPOverWebSocketMeta(meta) +mergeMotionDetectionEvents(events) }
    class OnvifOverlay { +render(frame, ..., motionDetectionWindows) }
    RTSPOverWebSocket --> OnvifOverlay : render(Array.from(onvifActiveMotionDetectionWindows.keys()))
```

---

## `onvifEventColors` (`components/ui/onvifOverlay/onvifEventColors.ts`)

### Structure

A small, standalone module owning the class/event-type -> color palette (REQ-PLY-114), kept
separate from `OnvifOverlay` so the palette can be tested/extended independently of rendering.

```ts
export function getOnvifEventColor(type: string): string; // CSS color, case-insensitive lookup
export const DEFAULT_ONVIF_EVENT_COLOR: string;             // fallback for an unrecognized type
```

### Method Analysis

- **`getOnvifEventColor(type)`** — case-insensitive lookup (ONVIF `ClassType` values and common
  vendor extensions like `Fire` are compared lowercased) against a built-in `Record<string,
  string>`; returns `DEFAULT_ONVIF_EVENT_COLOR` for anything not in the table. Pure, no state, no
  DOM access — trivially unit-testable.

### RFC / Standard References

None — a built-in, this-repository-defined palette, not derived from any standard's own color
conventions.

### Relations & Data Flow

Consumed only by `OnvifOverlay.render()` (below), once per object per render, to color that
object's `<rect>`/label background.

---

## `OnvifOverlay` (`components/ui/onvifOverlay/OnvifOverlay.ts`)

### Structure

```ts
export interface OnvifOverlayRenderInput {
  frame: OnvifVideoAnalyticsFrame | null;
  temperatureReadings?: OnvifBoxTemperatureReading[]; // added 2026-09-14, REQ-PLY-119/120; array since 2026-09-15
  differenceStates?: OnvifTemperatureDifferenceState[]; // added 2026-09-15, REQ-PLY-122/123
  earlyFireDetectionRules?: EarlyFireDetectionOverlayRule[]; // added 2026-09-15, REQ-PLY-121/124
  motionDetectionWindows?: number[]; // added 2026-09-15, REQ-PLY-131
  motionDetectionRois?: OnvifMotionDetectionRoi[]; // added 2026-09-15, REQ-PLY-136
  motionDetectionRoiType?: 'Rectangle' | 'Polygon'; // added 2026-09-16, REQ-PLY-138; defaults to 'Polygon'
  videoIntrinsicSize: { width: number; height: number };
  containerSize: { width: number; height: number };
}
export class OnvifOverlay {
  constructor(hostElement: HTMLElement); // mounts its own <div class="onvif-overlay">, absolutely positioned, as hostElement's child
  render(input: OnvifOverlayRenderInput): void;
  setVisible(visible: boolean): void;
  setSmokeVisible(visible: boolean): void; // added 2026-09-15, REQ-PLY-121/128
  setFireVisible(visible: boolean): void; // added 2026-09-15, REQ-PLY-128
  setEarlyFireDetectionVisible(visible: boolean): void; // added 2026-09-15, REQ-PLY-121/124
  setTemperatureVisible(visible: boolean): void; // added 2026-09-14
  setDifferenceVisible(visible: boolean): void; // added 2026-09-15
  setMotionDetectionVisible(visible: boolean): void; // added 2026-09-15, REQ-PLY-131
  setSuppressed(suppressed: boolean): void;
  destroy(): void;
}
```

Owns one `<div class="onvif-overlay">` element (`position: absolute; inset: 0; pointer-events: none;`
— the overlay never intercepts mouse events meant for the video/context menu underneath it),
mounted as a sibling of the video/canvas rendering element inside `RTSPOverWebSocket`'s shadow DOM.
`pointer-events: none` is load-bearing: without it, the overlay (which fully covers the video) would
swallow clicks meant to open the context menu. Rendering uses plain positioned `<div>`s, not SVG —
switched from an earlier SVG (`<rect>`/`<text>`) implementation per explicit user request; see
DESIGN §2.7's "Rendering surface" for the rationale. Also owns two parallel node pools,
`boxPool`/`labelPool` (`HTMLDivElement[]`, index-aligned with the most recently rendered
`frame.objects`) — see `render()`'s Method Analysis entry below for why.

**Second overlay surface (added 2026-09-14, REQ-PLY-119/120; pooled 2026-09-15).** A completely
separate `<div class="onvif-temperature-overlay">` (`temperatureContainer`), deliberately a *second*
container instead of more pooled children of the existing one — see `render()`'s Method Analysis
entry below for why sharing one container would be wrong. Originally held exactly two static dots
(one reading at a time); as of 2026-09-15 holds four parallel pools —
`maxTemperatureDotPool`/`minTemperatureDotPool`/`maxTemperatureLabelPool`/`minTemperatureLabelPool`
(`HTMLDivElement[]`, index-aligned with the most recently rendered `temperatureReadings` array) —
since a real multi-area-configured device reports more than one detection area (`ItemID`) at a time
(see History). Each dot gets its own label (a later same-day fix, also History) rather than one
shared label per reading, so the Min coordinate's identity/value shows too, not just Max's. Same
pooling reasoning as `boxPool`/`labelPool`: reused across consecutive `render()` calls with the same
reading count instead of destroyed/recreated.

**Third overlay surface (added 2026-09-15, REQ-PLY-122/123).** A *third* independent `<div
class="onvif-temperature-difference-overlay">` (`differenceContainer`) for the Temperature Difference
banner — same "independent toggle needs an independent container" reasoning as `temperatureContainer`
above, but structurally different from both other overlays: it is **not** `position:absolute;inset:0`
(it has no video-relative coordinates to cover at all, see `OnvifTemperatureDifferenceState`'s own
doc comment in `OnvifOverlay.ts`), just a small fixed `top:8px;left:8px` corner box with `display:
flex;flex-direction:column`, so stacking multiple simultaneously-active rules is free (plain flow
layout) rather than requiring this class to compute each badge's own vertical offset the way the
coordinate-mapped dots/boxes do. Holds one pool, `differenceBadgePool` (`HTMLDivElement[]`,
index-aligned with the most recently rendered `differenceStates` array, resized by
`resizeDifferencePool()` mirroring `resizePool()`'s own grow/shrink-by-delta shape) — each badge is a
plain (not `position:absolute`) flow child.

**Fourth overlay surface (added 2026-09-15, REQ-PLY-121/124).** A *fourth* independent `<div
class="onvif-early-fire-detection-overlay">` (`earlyFireDetectionContainer`), `position:absolute;
inset:0` like `container`/`temperatureContainer` (each rule's `Coordinates` maps onto the video the
same way `tt:BoundingBox` does) but a separate pool (`earlyFireDetectionBoxPool`/
`earlyFireDetectionLabelPool`) from `boxPool`/`labelPool`, since a rule's box needs to keep showing
independently of the "Smoke"/"Object Detection" row's own toggle. Each box is the axis-aligned
bounding rectangle of a rule's `Coordinates` polygon (not its exact outline — every real sample seen
so far is itself already axis-aligned); each label shows `RuleName` plus, once the first poll
response lands, `Avg`/`Min`/`MaxTemperature`.

**Fifth overlay surface (added 2026-09-15, REQ-PLY-131; ROI pool added REQ-PLY-136).** A *fifth*
independent `<div class="onvif-motion-detection-overlay">` (`motionDetectionContainer`), also
`position:absolute; inset:0` — unlike `differenceContainer`'s fixed corner, everything it holds needs
to track the *rendered* video rect (`computeRenderedRect()`), not a fixed screen position:
- ~~`motionDetectionLabelsWrapper`/`motionDetectionLabelPool`~~ — **removed by REQ-PLY-145**; Motion
  Detection's own `"Motion Detection N"` bottom labels are now rendered by the shared
  `bottomEventLabelsWrapper`/`bottomEventLabelPool` described below, not a dedicated wrapper of their
  own. `motionDetectionContainer` itself is unaffected — it still holds
  `motionDetectionRoiBoxPool`/`motionDetectionRoiLabelPool` below.
- `motionDetectionRoiBoxPool`/`motionDetectionRoiLabelPool` (REQ-PLY-136; exact-polygon `clip-path`
  added REQ-PLY-137) — one box/label pair per configured ROI (`SunapiManager.getMotionDetectionConfig()`).
  The box's `left`/`top`/`width`/`height` come from the same bounding-box-of-polygon mapping
  `earlyFireDetectionBoxPool`/`temperatureRoiBoxPool` already use, but (unlike those two, still plain
  rectangles) the box is also given `clip-path: polygon(...)` — `mapped` points normalized to
  percentages *of that bounding rect* — so the visibly-painted shape is the ROI's exact polygon outline,
  not just its bounding box. Real bug, reported directly by the user against a real capture: a real ROI
  can be a non-axis-aligned polygon (up to `MaxROI` = 8 points per `attributes.cgi` on the reporting
  device), and the original bounding-box-only rendering drew such a ROI in the wrong place, covering a
  much larger area than actually configured. The box's static neutral-gray **fill**
  (`background-color: rgba(148,163,184,0.35)`, set once at creation — a fill, not a `border`, since a
  border can't correctly trace a `clip-path`'d element's own diagonal edges) is left alone; only an
  `.active` CSS class is toggled per render (`roiIndex === windowIndex + 1` against the currently-active
  window list), letting `onvif-motion-detection-blink`'s `@keyframes`
  (`panelStyles.ONVIF_MOTION_DETECTION_STYLE`, now varying `background-color`) override the static fill
  while present. **Supersedes** the original REQ-PLY-131 design: a single reused `motionBorderElement`
  (not pooled — there's only ever one border regardless of how many windows were simultaneously active)
  spanning the whole rendered video rect, blinking via that same CSS class (then targeting
  `.onvif-motion-detection-border`, and animating `border-color`) whenever *any* window was active.
  Removed entirely once a real ROI catalog made it possible to highlight the *specific* zone that fired.
  **REQ-PLY-138 addendum:** the `clip-path` described above only applies when `roiType === 'Polygon'`
  (and at least 3 points) -- see `renderMotionDetectionRoiAt()`'s own doc comment below for the
  `'Rectangle'` branch, which clears `clip-path` entirely instead.

**Shared bottom event labels surface (added REQ-PLY-145, superseding the Fifth/Seventh/Eighth/
Ninth/Tenth surfaces' own dedicated bottom-label wrappers).** Real bug, reported directly by the
user with a screenshot: Motion Detection (`motionDetectionLabelsWrapper`, Fifth surface), Fire
Detection (`fireDetectionContainer`/`fireDetectionLabelsWrapper`, Seventh surface), Digital Input/
Relay/Audio Detection (`digitalInputContainer`/`relayContainer`/`audioDetectionContainer`, Eighth/
Ninth/Tenth surfaces) each independently computed the identical bottom-of-video absolute position
for their own label row, so whenever more than one type was simultaneously visible their rows
rendered directly on top of each other, producing illegible overlapping text. Fixed by removing
all five per-type wrappers/pools/containers (except `motionDetectionContainer` itself, which is
kept for its ROI box pool — see above) and replacing them with ONE shared `<div
class="onvif-bottom-event-labels-overlay">` (`bottomEventLabelsContainer`) holding one `display:
flex; flex-direction: row; flex-wrap: wrap` row (`bottomEventLabelsWrapper`) and one pooled label
class (`bottomEventLabelPool`, `class="onvif-bottom-event-label"`) — ordinary flow layout, not five
independently-computed absolute positions, so any combination of simultaneously-active labels lays
out left-to-right and wraps instead of overlapping. `renderBottomEventLabels()` (replacing the five
removed `renderMotionDetectionWindows()`/`renderFireDetectionRuleNames()`/
`renderDigitalInputIds()`/`renderRelayTokens()`/`renderAudioDetectionTokens()` methods) builds one
combined `labels: string[]` from all five data sources, each gated by that type's own
`xVisible` flag (`motionDetectionVisible`/`fireDetectionVisible`/`digitalInputVisible`/
`relayVisible`/`audioDetectionVisible`) — a flag no longer drives a dedicated container's `hidden`,
only whether that type's own labels are included in the one combined list, since there is no
longer a container of its own to hide. `setFireDetectionVisible()`/`setDigitalInputVisible()`/
`setRelayVisible()`/`setAudioDetectionVisible()` are now just flag setters (no more
`applyXHidden()` call); `setMotionDetectionVisible()` is unchanged (still drives
`motionDetectionContainer`'s own `hidden`, for its ROI box pool). Because visibility is now decided
inside `render()` itself, `RTSPOverWebSocket`'s five switches' `onChange` handlers now
unconditionally call `renderOnvifOverlay()` on every toggle (previously only when turning a switch
on), and `stop()` now also calls `renderOnvifOverlay()` once after resetting all five flags to
`false` — otherwise a switch just turned off would leave its own stale labels on screen until an
unrelated event next changed the combined list.

### Method Analysis

- **`render({ frame, videoIntrinsicSize, containerSize })`** — if `frame` is `null`, `frame.objects`
  is empty, or `videoIntrinsicSize` isn't yet known (`width`/`height` `<= 0`), calls
  `resizePool(0)` (shrinks the pool to nothing, `remove()`-ing every pooled node from the DOM) and
  returns — nothing to draw. Otherwise calls `resizePool(frame.objects.length)`, computes the
  rendered/letterboxed sub-rect from `videoIntrinsicSize` + `containerSize` using the same
  containment math `object-fit: contain` itself applies (DESIGN §2.7's coordinate mapping, step 2),
  then for each object at index `i` (`renderObject(object, rendered, i)`) rewrites `boxPool[i]`/
  `labelPool[i]`'s dynamic style properties (`left`/`top`/`width`/`height`/`border`/`display` on the
  box, `left`/`top`/`background`/`display`/`textContent` on the label) from scratch:
  - if `boundingBox` is present, maps its four corners into that sub-rect and shows the box
    (`border: 2px solid {getOnvifEventColor(...)}`, positioned/sized via `left`/`top`/`width`/
    `height`; `box-sizing: border-box`/`position`/`pointer-events` are static, set once when the
    node is created in `resizePool()`, not re-applied per render);
  - shows a label (background-colored the same as the box's border, `transform: translateY(-100%)`
    — also static, set once — to sit just above its anchor point regardless of its own auto-sized
    width/height) showing `objectId`, the highest-`likelihood` `classCandidates` entry's
    `type`+`likelihood` (or just `objectId` alone if there are no candidates), anchored at the
    bounding box's top-left when one exists, or at the mapped `centerOfGravity` (box hidden via
    `display: none` in this case) otherwise; if neither is present, both box and label are hidden
    for that index instead.

  **Real problem, found live** (see `MEMORY.md`'s "ONVIF overlay drawing stole main-thread time"
  entry): the original implementation did a full `container.removeChild()` sweep plus fresh
  `createElement()`/`appendChild()` for every object on *every* `render()` call, i.e. on every
  metadata frame — real ONVIF analytics streams can send one of those per video frame while an
  event is active, so this was continuous DOM churn directly competing with video decode/paint on
  the same main thread. Pooling (this version) still fully recomputes every drawn value on every
  call — DESIGN §2.7's "each Frame is a full refresh" lifecycle (no cross-frame object tracking/
  interpolation/staleness timeout) is unchanged and still applies — only the underlying DOM node
  *objects* are recycled across consecutive `render()` calls with the same object count, turning
  that case into plain style-property writes on already-attached elements instead of DOM
  creation/removal. `resizePool()` still fully clears the pool (matching the pre-pooling
  create/destroy behavior, and what `OnvifOverlay.test.ts` already asserted) whenever there's
  nothing to draw at all — only the *steady-object-count* case (a tracked object across consecutive
  frames, the common case) benefits from reuse; growing/shrinking the pool by the exact delta when
  the count changes is still cheaper than the old full-clear-and-rebuild, just not free.

  **Added 2026-09-14 (REQ-PLY-119/120), extended to multiple readings and per-dot labels
  2026-09-15:** after the box/label logic above, `render()` also calls
  `renderTemperatureReadings(input.temperatureReadings ?? [], ...)` unconditionally, independent of
  whether `frame`/`objects` produced anything — a device can send Radiometry events without ever
  sending a `tt:VideoAnalytics` frame, or vice versa. `renderTemperatureReadings()`: if `readings` is
  empty or intrinsic size isn't known yet, calls `resizeTemperaturePool(0)` (mirrors `resizePool()`'s
  own empty-case behavior); otherwise resizes the four temperature pools to `readings.length` and,
  for each reading at index `i` (`renderTemperatureReadingAt(reading, rendered, i)`), maps
  `reading.max`/`reading.min` through the same `computeRenderedRect()`/`mapPoint()` helpers the box
  logic already uses and positions `maxTemperatureDotPool[i]`/`minTemperatureDotPool[i]` there
  (`display: block`, `left`/`top` in px; `transform: translate(-50%, -50%)`, set once at creation,
  centers the `6px` dot on the mapped point rather than anchoring a corner to it — `6px`, down from
  an original `10px`, per a same-day follow-up report that the dots were too large). Also positions
  `maxTemperatureLabelPool[i]`/`minTemperatureLabelPool[i]` just below their *own* respective dot
  (`transform: translate(-50%, 5px)`, set once at creation — unlike `onvif-overlay-label`'s
  above-anchor `translateY(-100%)`, requested directly by the user: "Coordinate 아래 AreaName 의 값을
  표시"), each showing that dot's own temperature alongside the reading's area identity (e.g.
  `"A 417.7°"` — `reading.areaName` when non-empty, falling back to `reading.itemId` otherwise, since
  every real capture seen so far reports `areaName` as an empty string). **Real bug, fixed the same
  day**: the original version anchored one shared label under the Max dot only, so the Min
  coordinate's `AreaName` never appeared at all — now each dot pool has its own label pool, so both
  are always labeled.
- **`setVisible(visible)`** — sets the user-facing `visible` flag (the "ONVIF Event" toggle's own
  ON/OFF state) and recomputes the mounted `<div class="onvif-overlay">`'s `hidden` property via
  `applyHidden()`; does *not* clear already-rendered content, so toggling back on immediately shows
  the last `render()`'s output without waiting for a new metadata frame. `RTSPOverWebSocket.stop()`
  calls `this.onvifOverlay?.setVisible(false)` at the end of every stop, requested directly by the
  user — without it, a stopped session's last-drawn bounding box(es) stayed visible over the (now
  frozen) video frame, and would reappear immediately if the "ONVIF Event" toggle were flipped
  again before a new session's first metadata frame arrived, since `onvifLastFrame` itself isn't
  cleared on stop.
- **`setTemperatureVisible(visible)`** (added 2026-09-14) — the "Coordinate" switch's own ON/OFF
  state (Temperature context-menu group), sets `temperatureVisible` and recomputes
  `temperatureContainer.hidden` via `applyTemperatureHidden()` (`= !temperatureVisible ||
  suppressedByControls`) — a completely independent flag/container from `visible`/`container` above
  (see `render()`'s Method Analysis entry and the Structure section's "Second overlay surface" note
  for why). `RTSPOverWebSocket.stop()` also calls this (alongside the existing `setVisible(false)`
  call) for the same "don't leave stale content visible over a frozen frame" reason —
  `onvifTemperatureReadingsByItemId` isn't cleared on stop either.
- **`setMotionDetectionVisible(visible)`** (added 2026-09-15, REQ-PLY-131) — the "Motion Detection"
  switch's own ON/OFF state (Onvif Event context-menu group), sets `motionDetectionVisible` and
  recomputes `motionDetectionContainer.hidden` via `applyMotionDetectionHidden()` — same independent
  flag/container shape as `setTemperatureVisible()`/`temperatureContainer` above.
- **`setSuppressed(suppressed)`** — sets a second, independent `suppressedByControls` flag and
  recomputes `hidden` the same way (`hidden = !visible || suppressedByControls`) for `container`
  (and, added 2026-09-14, `applyTemperatureHidden()` for `temperatureContainer`; added 2026-09-15,
  `applyMotionDetectionHidden()` for `motionDetectionContainer` too — every `position: absolute`
  overlay surface in this class has the identical stacking problem described next). Real bug, found
  live: this container is `position: absolute`, appended as a sibling after `this.video` — the same
  stacking shape `RTSPOverWebSocket`'s `videoContainerElement` already had a dedicated fix for (see
  that class's `applyVideoContainerVisibility()`) — so whenever it isn't `hidden` it paints above
  the video's native `controls` bar regardless of DOM order, `z-index`, or its own
  `pointer-events: none` (which only stops it *intercepting* clicks, not *covering* the bar
  visually). Once the "ONVIF Event" toggle was on, this visually swallowed the native controls
  bar's own overflow "more options" popup. `RTSPOverWebSocket.applyVideoContainerVisibility()` now
  calls `this.onvifOverlay?.setSuppressed(this._controls)` alongside its existing
  `videoContainerElement` handling, at all three of that method's own call sites (the `controls`
  attribute changing, `updateRendering()`, and the context menu's Controls toggle) — this is
  intentionally kept separate from `setVisible()`/the `visible` flag so the user's own "ONVIF
  Event" preference is untouched and the overlay reappears on its own the moment controls are
  turned back off, without the user having to re-toggle it.
- **`destroy()`** — removes the mounted `<div class="onvif-overlay">` from the DOM, and (added
  2026-09-14) `temperatureContainer`, (added 2026-09-15) `differenceContainer`/
  `earlyFireDetectionContainer`/`motionDetectionContainer` too. Called from `RTSPOverWebSocket`'s
  teardown path alongside its other per-instance cleanup.

### Call Stack

See `parseOnvifVideoAnalyticsFrame`'s Call Stack diagram above — `render()` is the last step in
that same chain, called from `RTSPOverWebSocket`'s private `renderOnvifOverlay()` helper, which in
turn is called from three separate trigger points, not just `onRTSPOverWebSocketMeta`:

1. `onRTSPOverWebSocketMeta` — a new metadata frame arrived (the common case).
2. `onRTSPOverWebSocketResize` — the video's intrinsic size just became known (first keyframe).
3. The toggle's `onChange` (via `createSwitch`, below) — the user just turned the overlay On.

This exists to fix a real reported bug: the metadata RTP track and the video RTP track have no
ordering guarantee relative to each other, so a metadata frame can arrive *before*
`onRTSPOverWebSocketResize` has ever set `onvifVideoIntrinsicSize`. `render()`'s own guard
(`videoIntrinsicSize.width/height <= 0` → no-op) then silently drew nothing, and since real ONVIF
analytics streams are event-triggered (not a steady stream), there was no guarantee a *later*
frame would ever arrive to retroactively fix it — reported live as "turned the toggle on, no
bounding box ever shows up." `RTSPOverWebSocket` now caches the most recent parsed frame in
`onvifLastFrame` regardless of whether it was drawable at the time, and `renderOnvifOverlay()`
re-issues `render()` with that cached frame at all three points above — whichever of "a frame
arrives" / "sizing becomes known" / "the user looks at it" happens last is what actually triggers
the draw. Verified via a Playwright harness that feeds metadata before ever calling
`onRTSPOverWebSocketResize`, confirms nothing draws yet (matching the pre-fix bug), then fires the
resize event and confirms the box appears retroactively — plus a re-run of the original
metadata-after-resize scenario to confirm no regression.

`renderOnvifOverlay()` itself builds `containerSize` from `this.onvifContainerSize` — a field kept
up to date by a `ResizeObserver` set up once in `updateRendering()` (observing
`rtspOverWebSocketWrapperElement`, disconnected in `disconnectedCallback()`) — rather than reading
`rtspOverWebSocketWrapperElement.clientWidth`/`.clientHeight` directly on every call, which is what
it did originally. Real problem, found live alongside the DOM-pooling fix above (same investigation,
same `MEMORY.md` entry): reading a layout-geometry property immediately after `OnvifOverlay.render()`'s
own DOM writes forces a synchronous browser reflow ("layout thrashing"), and this method runs once
per metadata frame — the `ResizeObserver` decouples the frequent read (every metadata frame) from the
infrequent write (an actual container resize), so the hot path is a plain field read with no layout
cost. Falls back to a direct `clientWidth`/`.clientHeight` read only if `onvifContainerSize` was never
set (e.g. `ResizeObserver` unavailable in the runtime), which is not the hot path.

**Temperature group wiring (added 2026-09-14, REQ-PLY-119/120; multi-area 2026-09-15; Difference row
2026-09-15).** `renderOnvifOverlay()`'s own early-return guard now requires *all three* of
`onvifLastFrame`, `onvifTemperatureReadingsByItemId`, and `onvifActiveTemperatureDifferenceStates` to
be empty before it gives up (previously just the first) — a device can send any one of these three
ONVIF metadata shapes without the others, and each needs to keep drawing independently of whichever
others are or aren't present. (The Difference check tests the *Map's existence*, not its size — see
`OnvifOverlay`'s own "Third overlay surface" note above for why size-0-but-existing must still reach
a render call.) `onRTSPOverWebSocketMeta()` attempts `parseOnvifBoxTemperatureReadingsFromValue`/
`parseOnvifBoxTemperatureReadings` *and* `parseOnvifTemperatureDifferenceEventsFromValue`/
`parseOnvifTemperatureDifferenceEvents` — both, unconditionally — only after the `tt:VideoAnalytics`
frame parse has already returned `null` (all three shapes are mutually exclusive per metadata chunk,
so attempting both temperature-shaped parsers on every non-Frame chunk is harmless, not a real
ambiguity), handing every returned reading/event to `mergeTemperatureReadings()`/
`mergeTemperatureDifferenceEvents()` respectively — which `Map.set()`s each one keyed by
`ItemID`/`RuleName` (a real multi-area-configured device sends one area's reading or one rule's state
change per message, not everything batched together, so accumulating by key — not replacing a single
cached value like `onvifLastFrame` does — is what keeps every configured area's dots/every active
rule's banner showing simultaneously) and then calls `renderOnvifOverlay()`, same as the frame path.
`mergeTemperatureDifferenceEvents()` additionally looks up each event's `ruleName` in
`temperatureDifferenceRuleCatalog` (set via the `temperatureDifferenceRules` property, see below) to
resolve its `ThresholdTemperature` — a `ruleName` with no catalog entry is skipped entirely — and
`Map.delete()`s the entry instead of setting it when `state` is `false` (an active rule turning
inactive has nothing left to show, unlike a temperature reading which is never evicted). Unlike the
always-present "ONVIF Event" row, the "Temperature" context-menu group itself is hidden entirely
unless `temperatureDetection` *or* `temperatureDifference` is `true` — each row's own visibility
gated independently on its own flag, both set directly by the consuming page (mirroring `android`)
after it reads `attributes.cgi`'s per-channel `BoxTemperatureDetection`/`TemperatureDifference`,
since this element has no `attributes.cgi` access of its own. The property setters and
`applyTemperatureMenuState()` (called from both setters and once right after the group is built in
`contextmenuDiv()`, covering a flag set either before or after the first right-click) follow the
exact same shape as `android`/`applyOnvifOverlayMenuState()` respectively. The "Difference" row's
rule catalog arrives separately via a `temperatureDifferenceRules` property (a plain array, matching
what `SunapiManager.getTemperatureDifferenceRules()` resolves with — the consuming page fetches this
once after detecting the capability, since this element has no `eventsources.cgi` access of its own
either), converted internally to the `Map` `mergeTemperatureDifferenceEvents()` reads. Both
"Coordinate" and "Difference" rows' `createSwitch({...onChange: (value) => {
this.onvifOverlay?.setTemperatureVisible/setDifferenceVisible(value); if (value)
this.renderOnvifOverlay(); } })` mirror the "ONVIF Event" switch's own `onChange` exactly, for the
same reason (in case data arrived before intrinsic size was known/before the toggle was ever turned
on, and no later data has come in since to retroactively fix it).

**Capability-loss cleanup (added 2026-09-15, REQ-PLY-127).** Real bug, reported directly by the user:
switching to a channel/device that does NOT support a given capability left the *previous* channel's
overlay content, cached data, and switch on/off indicator all stale — `applyTemperatureMenuState()`
only ever hid the *menu row*, and nothing reacted to the capability flag actually *transitioning*
`true` -> `false` specifically (as opposed to a `stop()` call, which already handles this correctly,
but which a same-session channel switch doesn't necessarily go through at all — `device.ts`'s
`initSunapiManager()` re-detects capability and re-sets `temperatureDetection`/`temperatureDifference`
independently of whether the stream itself was ever stopped). Both property setters now compare the
incoming value against the current one before assigning, and on a `true` -> `false` transition
specifically:
- `temperatureDetection`: `onvifTemperatureReadingsByItemId?.clear()`,
  `temperatureCoordinateSwitch?.setValue(false)`, `onvifOverlay?.setTemperatureVisible(false)`.
- `temperatureDifference`: `onvifActiveTemperatureDifferenceStates?.clear()` (not reassigned to
  `null`/`undefined` — `renderOnvifOverlay()`'s early-return guard checks this Map's *existence*, not
  size, specifically so the one render call that empties it still reaches `OnvifOverlay` and actually
  shrinks `differenceBadgePool` to nothing; reassigning would skip that render entirely and leave
  stale pooled badge elements sitting hidden in the DOM), `temperatureDifferenceRuleCatalog = null`
  (a stale catalog could otherwise resolve a same-named `RuleName` on the new channel to the wrong
  threshold), `temperatureDifferenceSwitch?.setValue(false)`, `onvifOverlay?.setDifferenceVisible(false)`,
  then an explicit `renderOnvifOverlay()` call (needed here, unlike the Coordinate case, specifically
  to reach the pool-shrinking render described above).

`setValue()` (both switches) does not fire `onChange` (see `Switch.ts`'s own doc comment), so this
reset doesn't loop back into `setTemperatureVisible`/`setDifferenceVisible` a second, redundant time —
each is still called once, directly, in the same block. Same root-cause shape as the "Onvif Event"
group's own Early Fire Detection REQ-PLY-125/126 fix above (a capability/connection-lifecycle event
that doesn't necessarily coincide with `stop()`) — that group additionally exposed a public
`stopEarlyFireDetection()` method for the consuming page to call at its own SUNAPI-connection
boundaries, since its 1s poll runs on the *consuming page's* `SunapiManager` instance and nothing on
this element's own property setters would otherwise stop it; Temperature Difference doesn't need an
equivalent public method, since its data arrives passively over the metadata track (no poll to stop)
and the consuming page already re-sets the capability property on every reconnect regardless.

**Switch reset on `stop()` (added 2026-09-15, REQ-PLY-129).** Real bug, reported directly by the
user right after REQ-PLY-127 shipped: "Temperature Difference 정보가 이제 보이지 않네요" (Temperature
Difference info no longer shows), clarified as the menu row still present and its switch still
reading On, but the banner never appearing — i.e. the opposite failure mode from REQ-PLY-127 (that
fix covers a capability `true`→`false` transition; this one is a plain stop+reconnect where the
capability stays `true` throughout, so that setter's own before/after comparison never sees a
transition and never runs its cleanup at all). Root cause: `stop()` already called
`onvifOverlay?.setTemperatureVisible(false)`/`setDifferenceVisible(false)` (hiding the overlay
content itself) but never reset `temperatureCoordinateSwitch`/`temperatureDifferenceSwitch`'s own
visual On/Off state — same bug class the "Onvif Event" group had already hit and fixed for its own
switches under REQ-PLY-125 (`smokeSwitch`/`earlyFireDetectionSwitch`), whose own doc comment above
explicitly flagged this exact gap as still open for Temperature's switches at the time. Once the
element reconnects to the same (still-capable) channel, the switch keeps rendering On from its
stale prior state, but nothing re-populates the data it reflects until a new event actually arrives
— so from the user's perspective the toggle looks on but nothing shows. Fixed by adding
`temperatureCoordinateSwitch?.setValue(false)`/`temperatureDifferenceSwitch?.setValue(false)`
(alongside the pre-existing `onvifOverlaySwitch?.setValue(false)`, which had the same gap) to
`stop()`, right next to its existing `setTemperatureVisible(false)`/`setDifferenceVisible(false)`
calls. `setValue()` doesn't fire `onChange` (see `Switch.ts`'s own doc comment), so this is a pure
visual reset with no redundant re-render. See `docs/SRS.md`'s REQ-PLY-129 and `MEMORY.md`.

**"Onvif Event" group restructure + Motion Detection wiring (added 2026-09-15, REQ-PLY-130/131).**
`applyOnvifEventMenuStructure()` no longer chooses between the flat toggle row and the group as a
whole (its previous `earlyFireDetection ? group : flatRow` shape) — the group
(`onvifEventGroupElement`) is now unconditionally `display: ''`, and each row inside its submenu
sets its own `display` independently: `onvifOverlayRowElement` (renamed "Object Detection") shows
when `earlyFireDetection` is falsy, `smokeRowElement`/`fireRowElement`/`earlyFireDetectionRowElement`
show when it's truthy (unchanged capability logic), and `motionDetectionRowElement` always shows —
not read from `_earlyFireDetection` or any other flag at all, since Motion Detection has no
capability property of its own. `renderOnvifOverlay()`'s early-return guard gained a fifth check,
`hasMotionDetectionWindows` (`onvifActiveMotionDetectionWindows` Map's *existence*, not size — same
"the render call that empties a Map must still reach `OnvifOverlay`" reasoning `hasDifferenceStates`
already established), alongside the pre-existing `hasFrame`/`hasTemperatureReadings`/
`hasDifferenceStates`/`hasEarlyFireDetectionRules` checks — a device can send Motion Detection events
without any of the other four ONVIF metadata shapes, and vice versa. `onRTSPOverWebSocketMeta()`
attempts `parseOnvifMotionDetectionEventsFromValue`/`parseOnvifMotionDetectionEvents` unconditionally
alongside the Radiometry/Temperature-Difference parsers, once the `tt:VideoAnalytics` frame parse has
already returned `null`, handing every returned event to `mergeMotionDetectionEvents()` — which
`Map.set(windowIndex, true)`s on `active` or `Map.delete(windowIndex)`s on inactive (immediate
removal, per explicit user answer — not `onvifTemperatureReadingsByItemId`'s "never evicted"
acceptance), then calls `renderOnvifOverlay()`. `stop()` additionally calls
`onvifOverlay?.setMotionDetectionVisible(false)` and `motionDetectionSwitch?.setValue(false)`,
same REQ-PLY-129 pattern as every other row's switch — not folded into `stopEarlyFireDetection()`,
since Motion Detection isn't gated by `earlyFireDetection` at all.

**Motion Detection capability gate + ROI overlay (added 2026-09-15, REQ-PLY-136).** Revises the
paragraph above: `motionDetectionRowElement`'s `display` is no longer unconditional — it now reads a
new `_motionDetection` flag (`applyOnvifEventMenuStructure()`), set through a new `motionDetection`
property setter (same `attributes.cgi`-derived-boolean shape as `temperatureDetection`/
`earlyFireDetection`, including the same `true`→`false` capability-*loss* cleanup pattern: clears
`onvifActiveMotionDetectionWindows`/`motionDetectionRoiCatalog`, resets the switch, hides the overlay,
`renderOnvifOverlay()`). `renderOnvifOverlay()`'s early-return guard gained a sixth check,
`hasMotionDetectionRois` (`motionDetectionRoiCatalog` Map's size, not just existence — this catalog is
"static per-channel config, never evicted," the same `temperatureRoiCatalog`/
`earlyFireDetectionRuleCatalog` staleness acceptance, not `hasDifferenceStates`'s
"removal must still reach a render call" shape). A new `motionDetectionRois` property (same
plain-array-from-the-consuming-page shape as `temperatureRois`) sets `motionDetectionRoiCatalog: Map<number,
MotionDetectionRoi>` keyed by `roiIndex`, populated by the consuming page from the new
`SunapiManager.getMotionDetectionConfig(channel)` once `motionDetection` is confirmed true — same
eager, unconditional-once-the-capability-is-known fetch shape `temperatureRois`/
`temperatureDifferenceRules` already use, not Early Fire Detection's deferred-until-the-toggle-turns-on
shape (this endpoint has no poll to avoid running unnecessarily).

**Exact-polygon ROI rendering (added 2026-09-16, REQ-PLY-137).** No `RTSPOverWebSocket.ts` change --
this is entirely an `OnvifOverlay`/`panelStyles.ts` fix, see `OnvifOverlay`'s own "Fifth overlay
surface" and Method Analysis entries above for the `clip-path`/fill detail. Worth noting here because
it's a real bug fix reported against the exact data flow this section documents: `motionDetectionRois`
(set from a real device's `eventsources.cgi?msubmenu=videoanalysis2` response) can legitimately contain
a non-axis-aligned polygon, which the original REQ-PLY-136 rendering silently mishandled by drawing its
bounding box instead.

**`ROIType`-gated Rectangle vs. Polygon interpretation (added 2026-09-16, REQ-PLY-138).** Unlike
REQ-PLY-137, this one DOES touch `RTSPOverWebSocket.ts`: a new `motionDetectionRoiType: 'Rectangle' |
'Polygon'` property (get/set, plain pass-through -- no capability-loss cleanup, since it's a rendering
hint, not a boolean capability flag) is threaded into `renderOnvifOverlay()`'s `OnvifOverlay.render()`
call as `motionDetectionRoiType: this._motionDetectionRoiType`, set by the consuming page after reading
`attributes.cgi`'s device-wide `Eventsource/Support/ROIType`. `_motionDetectionRoiType` defaults to
`'Polygon'` (not `'Rectangle'`) at the field declaration -- see that property's own setter comment for
why: REQ-PLY-137's own real capture (the bug this whole property exists to correctly branch around) was
itself Polygon-shaped, so a consuming page that hasn't been updated to set this property at all should
keep getting that already-fixed behavior, not silently regress to treating an un-set `'Rectangle'`
default as if every ROI were a plain rectangle.

**Hollow ROI outline, not a filled interior (added 2026-09-16, REQ-PLY-139).** No
`RTSPOverWebSocket.ts` change either -- another `OnvifOverlay`/`panelStyles.ts`-only fix, same
"worth noting here against the exact data flow this section documents" reasoning as REQ-PLY-137's own
note above. Real bug, reported directly by the user with a screenshot: REQ-PLY-137/138's design filled
the entire `clip-path`'d/bounding-rect area, which visibly covered the video underneath a large ROI.
`renderMotionDetectionRoiAt()` now draws a hollow shape in both modes -- a real CSS `border` for
`'Rectangle'` (nothing new; `clip-path` was already cleared for this case by REQ-PLY-138, so `border`
just works), and a thin evenodd `clip-path` ring for `'Polygon'` (outer polygon combined with a
centroid-inset inner polygon in one `path(evenodd, ...)` value, so the two-subpath XOR leaves the
interior transparent) -- see `OnvifOverlay`'s own "Fifth overlay surface"/Method Analysis entries and
`docs/DESIGN.md` §2.7 for the full geometry.

**Re-fetch the ROI catalog on every re-show, not just once (added 2026-09-16, REQ-PLY-144).** Unlike
REQ-PLY-139/140-143 above, this DOES touch `RTSPOverWebSocket.ts`: the "Motion Detection" switch's
`onChange` now unconditionally dispatches `this.dispatch('motiondetectionshow', { channel: this.channel,
visible: value })` on every toggle (both On and Off), same `{channel, visible}` shape
`'earlyfiredetectionshow'` already established. The consuming page's own listener re-fetches
`SunapiManager.getMotionDetectionConfig(channelIndex)` and re-sets `motionDetectionRois` each time
`visible` is `true` -- layered on top of, not replacing, the pre-existing eager fetch device.ts already
makes once the `motionDetection` capability is first detected. This closes a real gap: without it, a
ROI reconfigured on the device after the initial connect would never be picked up short of a full
reconnect, even though the user can freely toggle the Show/Hide switch at any time.

**Modern visual restyle (added 2026-09-17, REQ-PLY-146).** No `RTSPOverWebSocket.ts` change --
another `OnvifOverlay`/`panelStyles.ts`-only change, requested directly by the user ("테두리가
모던하지 못합니다" -- the ROI border doesn't look modern). REQ-PLY-139's hollow-outline rendering
technique is unchanged (still a real `border` for `'Rectangle'`, still the evenodd `clip-path` ring for
`'Polygon'`) -- only the visual values change: `MOTION_DETECTION_ROI_BORDER_WIDTH_PX` drops `4` → `2`
(kept in sync by hand with `panelStyles.ts`, same convention REQ-PLY-139 established), `.onvif-motion-
detection-roi-rect` gains `border-radius` and a `box-shadow` glow, `.onvif-motion-detection-roi-ring`
gains a `filter: drop-shadow(...)` glow instead of `box-shadow` (`filter` applies after `clip-path`, so
it traces the ring's own clipped shape; `box-shadow` would draw around the box's full unclipped
rectangular bounds), the flat gray/red palette becomes a cyan/red accent pair, both blink `@keyframes`
switch from a hard `step-start` two-stop flicker to an `ease-in-out` pulse, and the pooled ROI label
(`resizeMotionDetectionRoiPool()`) becomes a rounded translucent pill with a new color-coded status dot
(`::before`) that now also reacts to a `.active` class `renderMotionDetectionRoiAt()` applies to the
label itself (previously only the box got it). See `docs/SRS.md`'s REQ-PLY-146, `docs/DESIGN.md` §2.7,
and `MEMORY.md`.

**Label flips below the box near the top of the video (added 2026-09-17, REQ-PLY-147).** No
`RTSPOverWebSocket.ts` change -- another `OnvifOverlay`-only fix, real bug reported directly by the
user: the "ROI N" label's `transform` was a static `translateY(-100%)` set once in
`resizeMotionDetectionRoiPool()`, sitting the label above the box's top-left corner unconditionally --
correct when there's clearance, but when the box's own `minY` sits at or near the very top of the
rendered video, "above" pushes the label past the overlay container's own top edge, entirely outside
the visible video. `renderMotionDetectionRoiAt()` now recomputes `label.style.transform` on every
render, flipping to `translateY(0)` (sit just below/overlapping the box's own top edge) whenever `minY
< LABEL_MIN_TOP_MARGIN_PX` -- the exact same constant and condition `renderObject()` already uses for
REQ-PLY-140's object-label fix, applied here to a second, independent label. No left-edge equivalent
exists: the label is anchored by its own left edge at `minX` and only grows rightward, so it can't
extend past the box's own left edge regardless of the box's horizontal position. See `docs/SRS.md`'s
REQ-PLY-147, `docs/DESIGN.md` §2.7, and `MEMORY.md`.

### RFC / Standard References

None specific to the rendering surface itself — plain absolutely-positioned `<div>`s (standard CSS
positioning), not SVG or a standards-defined graphics API. See DESIGN §2.7's "Rendering surface" for
why `<div>`s were chosen over `<canvas>`.

### Relations & Data Flow

```mermaid
classDiagram
    class RTSPOverWebSocket
    class OnvifOverlay
    class onvifEventColors { +getOnvifEventColor(type) }
    RTSPOverWebSocket --> OnvifOverlay : constructs, render(), setVisible(), setTemperatureVisible(), setDifferenceVisible(), setMotionDetectionVisible(), destroy()
    OnvifOverlay --> onvifEventColors : getOnvifEventColor(type) per object
```

---

## `createSwitch` (`components/ui/switch/Switch.ts`)

### Structure

```ts
export interface SwitchOptions {
  initialValue: boolean;
  onChange?: (value: boolean) => void;
  ariaLabel?: string;
}
export interface SwitchController {
  element: HTMLElement;     // mount this wherever the caller needs the toggle to appear
  getValue(): boolean;
  setValue(value: boolean): void; // does not fire onChange, same convention as a native input's .checked
  destroy(): void;
}
export function createSwitch(options: SwitchOptions): SwitchController;
```

A standalone, reusable toggle factory — not markup progressively enhanced in place (unlike
`wisenet-camera-discovery`'s `mountSwitch()`, which wraps pre-existing static HTML; this element's
context menu has none, it's all built imperatively — see DESIGN §2.7). First consumer is the ONVIF
Event overlay toggle (REQ-PLY-115/116); the pre-existing hand-rolled Audio mute toggle in
`RTSPOverWebSocket.ts` is left as-is, not migrated onto this component in this change.

### Method Analysis

- **`createSwitch(options)`** — builds a track (`span.ui-switch-track`) + thumb
  (`span.ui-switch-thumb`) DOM structure (mirroring the existing `audio-toggle-*` structure in
  `RTSPOverWebSocket.ts`, but under generic `ui-switch*` class names so it isn't visually coupled to
  the Audio toggle's own styling), wraps it in a clickable `element` with `role="switch"` +
  `aria-checked`, sets initial `.on`/off visual state from `options.initialValue`, and wires a
  `click` listener that flips internal state, updates `aria-checked`/the `.on` class, and calls
  `options.onChange(newValue)`. Returns the controller.
- **`getValue()`/`setValue(value)`** — read/write the internal boolean and the `.on` class/
  `aria-checked` directly; `setValue()` deliberately does not invoke `onChange` (matches assigning a
  native `<input>`'s `.checked` property, which also never fires `change`).
- **`destroy()`** — removes the `click` listener and detaches `element` from its parent if still
  attached.

### CSS

Lives in the existing `panelStyles.ts` (the one stylesheet string this element already injects into
its shadow DOM — see DESIGN §2.7 for why a second styling mechanism wasn't introduced), under
`.ui-switch`/`.ui-switch-track`/`.ui-switch-thumb`/`.ui-switch.on`. Sized/colored to match
`wisenet-camera-discovery`'s `mountSwitch({variant: 'slider'})` dark-theme values — `40x20px` track,
`14px` thumb, `#191b20` (off)/`#1c2c4a` (on) track fill, `#3a4049` track border, `#3b82f6`
accent-colored thumb — a deliberate external visual-parity target requested directly by the user,
not derived from this element's own pre-existing (differently-sized/colored, white-thumbed) Audio
toggle.

### Relations & Data Flow

```mermaid
classDiagram
    class RTSPOverWebSocket
    class SwitchController { +element +getValue() +setValue() +destroy() }
    RTSPOverWebSocket --> SwitchController : createSwitch(initialValue, onChange)
    RTSPOverWebSocket ..> OnvifOverlay : onChange calls setVisible(value)
```
