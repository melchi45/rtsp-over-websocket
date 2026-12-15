/**
 * Extracts a small typed model from the JSON `MetaDataParser` already
 * produces (see `mediaSession/MetaDataParser.ts`) for a real ONVIF
 * `tt:MetadataStream`/`tt:VideoAnalytics` frame -- see
 * `docs/player/10-onvif-metadata-overlay.md` for the full reference and
 * `docs/DESIGN.md` §2.7 for the coordinate-mapping algorithm this
 * implements. Pure functions only: no DOM, no network, nothing beyond
 * `JSON.parse` and arithmetic, so this is unit-testable in a plain Node
 * environment (see `onvifMetadata.test.ts`).
 *
 * `MetaDataParser`'s `fast-xml-parser` options (`removeNSPrefix: false`,
 * `attributesGroupName: '@attributes'`, `textNodeName: 'value'`,
 * `parseTagValue: true`, `parseAttributeValue: false`) shape every object
 * key/value read here -- namespace prefixes (`tt:`) stay on keys, an
 * element's attributes live under a nested `'@attributes'` key, tag text
 * values are parsed to their natural JS type but attribute values are
 * always left as strings.
 */

export interface OnvifBoundingBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface OnvifPoint {
  x: number;
  y: number;
}

export interface OnvifClassCandidate {
  type: string;
  likelihood: number;
}

export interface OnvifAnalyticsObject {
  objectId: string;
  /** Read directly from `tt:BoundingBox`'s attributes -- already intrinsic
   *  pixel space on real Wisenet/Samsung hardware; `tt:Transformation` is
   *  deliberately not applied to it (see `parseBoundingBox`'s doc comment). */
  boundingBox?: OnvifBoundingBox;
  centerOfGravity?: OnvifPoint;
  classCandidates: OnvifClassCandidate[];
}

export interface OnvifVideoAnalyticsFrame {
  utcTime: string;
  videoSourceToken?: string;
  objects: OnvifAnalyticsObject[];
}

export interface OnvifTemperaturePoint {
  x: number;
  y: number;
  temperature: number;
}

/**
 * `tns1:VideoAnalytics/Radiometry/BoxTemperatureReading` -- a real Wisenet
 * thermal-channel capability (`attributes.cgi`'s per-channel
 * `BoxTemperatureDetection`), requested directly by the user. Structurally
 * unrelated to `OnvifVideoAnalyticsFrame` above: this arrives as an ONVIF
 * *Event* (WS-Notification, `tt:Event/wsnt:NotificationMessage`), not a
 * `tt:VideoAnalytics/tt:Frame`, so it needs its own walk rather than
 * extending `parseOnvifVideoAnalyticsFrameFromValue`'s. Coordinates are read
 * as-is, same assumption as `OnvifBoundingBox`/`OnvifPoint` above (already
 * intrinsic pixel space, no `tt:Transformation` applied) -- unverified
 * against a real device for this specific reading type (the values could in
 * principle belong to a lower-resolution thermal sensor's own coordinate
 * space rather than the visible-video intrinsic size `OnvifOverlay` maps
 * against); adjust `parseOnvifBoxTemperatureReadingFromValue` if a real
 * capture disproves it, same as `parseBoundingBox`'s own history.
 */
export interface OnvifBoxTemperatureReading {
  utcTime: string;
  itemId?: string;
  /** The detection area's own configured name (`AreaName`) -- requested
   *  directly by the user to label each area's Min/Max dots on screen.
   *  Every real capture seen so far reports this as an empty string even
   *  with multiple areas configured; consumers should fall back to `itemId`
   *  when this is empty (see `OnvifOverlay.renderTemperatureReadingAt()`). */
  areaName?: string;
  max: OnvifTemperaturePoint;
  min: OnvifTemperaturePoint;
  average?: number;
}

/** `fast-xml-parser` returns a bare object for a single occurrence of an
 *  element and an array for repeated ones -- this repo's `MetaDataParser`
 *  options don't configure `isArray`, so callers here always normalize
 *  both shapes into an array before iterating. `undefined`/`null` become
 *  an empty array (element absent entirely). */
function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function parseNumericAttribute(attributes: Record<string, unknown> | undefined, key: string): number | undefined {
  if (attributes === undefined || attributes === null) {
    return undefined;
  }
  const raw = attributes[key];
  if (typeof raw === 'number') {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/**
 * `tt:Frame/tt:Transformation` (`Translate`/`Scale`) is deliberately NOT
 * applied to Shape coordinates -- found to be actively wrong via a real
 * device capture (see `MEMORY.md`'s "bounding box still not showing, real
 * device" entry). On the real Wisenet/Samsung camera this was verified
 * against, `tt:BoundingBox`/`tt:CenterOfGravity` are already reported in the
 * video's own intrinsic pixel space (confirmed two ways: their magnitudes
 * matched the live 2048x1536 resolution, and `CenterOfGravity` was exactly
 * the `BoundingBox`'s own midpoint -- both only make sense if both are
 * already the same untransformed pixel coordinates). That device's
 * `Transformation` block (e.g. `Translate x="-1.0" y="1.0"`,
 * `Scale x="0.000977" y="-0.001302"`) is instead a *pixel-to-normalized*
 * ONVIF-compliance recipe -- `scaleX`/`scaleY` come out to `~= 2/width`/
 * `~= -2/height` for that camera's real resolution, i.e. exactly the
 * standard pixel -> [-1, 1] conversion, for a client that wants the
 * strictly-normalized ONVIF coordinate convention instead of this vendor's
 * raw-pixel Shape values. Applying it to already-pixel data (in either
 * direction) corrupts it -- an earlier version of this file *inverse*-applied
 * it (`px = (raw - translate) / scale`), which blew up these exact real
 * values into coordinates far outside the video frame (an SVG `<rect>` with
 * a resulting negative height, which browsers silently refuse to render) --
 * this is why the overlay drew nothing despite every earlier synthetic test
 * passing (those tests asserted against the same wrong formula, not against
 * real device output).
 */
function parseBoundingBox(shape: Record<string, unknown> | undefined): OnvifBoundingBox | undefined {
  const attributes = (shape?.['tt:BoundingBox'] as { '@attributes'?: Record<string, unknown> } | undefined)?.[
    '@attributes'
  ];
  const left = parseNumericAttribute(attributes, 'left');
  const top = parseNumericAttribute(attributes, 'top');
  const right = parseNumericAttribute(attributes, 'right');
  const bottom = parseNumericAttribute(attributes, 'bottom');
  if (left === undefined || top === undefined || right === undefined || bottom === undefined) {
    return undefined;
  }
  return { left, top, right, bottom };
}

function parseCenterOfGravity(shape: Record<string, unknown> | undefined): OnvifPoint | undefined {
  const attributes = (shape?.['tt:CenterOfGravity'] as { '@attributes'?: Record<string, unknown> } | undefined)?.[
    '@attributes'
  ];
  const x = parseNumericAttribute(attributes, 'x');
  const y = parseNumericAttribute(attributes, 'y');
  if (x === undefined || y === undefined) {
    return undefined;
  }
  return { x, y };
}

/**
 * REQ-PLY-121/128 correction: confirmed against ONVIF's own published
 * `metadatastream.xsd` (fetched and verified directly, not assumed) that the
 * bare `<tt:Type Likelihood="...">Fire</tt:Type>` sibling to `ClassCandidate`
 * under `tt:Class` is **standard ONVIF**, not a vendor extension -- an
 * earlier version of this file's own comments called it "vendor-only... not
 * standard ONVIF... deliberately not special-cased," which was simply wrong.
 * The real schema (`tt:Class` is typed `tt:ClassDescriptor`):
 *
 * ```xsd
 * <xs:complexType name="ClassDescriptor">
 *   <xs:sequence>
 *     <xs:element name="ClassCandidate" type="tt:ClassCandidate" minOccurs="0" maxOccurs="unbounded"/> <!-- Deprecated -->
 *     <xs:element name="Extension" type="tt:ClassDescriptorExtension" minOccurs="0"/> <!-- Deprecated -->
 *     <xs:element name="Type" type="tt:StringLikelihood" minOccurs="0" maxOccurs="unbounded"/>
 *     <xs:any namespace="##any" processContents="lax" minOccurs="0" maxOccurs="unbounded"/>
 *   </xs:sequence>
 * </xs:complexType>
 * <xs:complexType name="StringLikelihood">
 *   <xs:simpleContent>
 *     <xs:extension base="xs:string">
 *       <xs:attribute name="Likelihood" type="xs:float"/>
 *     </xs:extension>
 *   </xs:simpleContent>
 * </xs:complexType>
 * ```
 *
 * i.e. `ClassCandidate` (`tt:Type`/`tt:Likelihood` as two *child elements*,
 * `tt:Type` restricted to the fixed enum `Animal`/`Face`/`Human`/`Vehical`
 * [sic, a real typo in ONVIF's own schema]/`Other`) is **explicitly marked
 * deprecated** in the schema itself; the bare `Type` element (`StringLikelihood`
 * -- free-form string text, `Likelihood` as an XML *attribute*) is the
 * current, non-deprecated field, and unlike this file's own earlier
 * assumption it is **not singular** (`maxOccurs="unbounded"`) -- a device can
 * report several simultaneously (e.g. both `Fire` and `Smoke` on one object).
 * `parseStringLikelihoodTypes()` below normalizes that array (fast-xml-parser
 * only wraps repeated elements in an array; a single occurrence -- what every
 * real capture seen so far actually sends -- comes back as one bare object,
 * so `toArray()` is required here, not optional).
 *
 * `parseClassCandidates()` below therefore prefers `Type` entries and only
 * falls back to the deprecated `ClassCandidate` list when a device reports no
 * `Type` entries at all (older/legacy-only devices) -- not a likelihood-based
 * tie-break between the two, since `ClassCandidate` being deprecated means it
 * should never outrank a real `Type` entry regardless of either's numeric
 * `Likelihood`.
 */
function parseStringLikelihoodTypes(classDescriptor: Record<string, unknown>): OnvifClassCandidate[] {
  const rawTypes = toArray(classDescriptor['tt:Type'] as { '@attributes'?: Record<string, unknown>; value?: unknown } | { '@attributes'?: Record<string, unknown>; value?: unknown }[] | undefined);
  const result: OnvifClassCandidate[] = [];
  for (const rawType of rawTypes) {
    if (typeof rawType !== 'object' || rawType === null) {
      continue;
    }
    const type = rawType.value;
    // `parseAttributeValue: false` (this file's header comment) leaves every
    // attribute -- `Likelihood` included -- as a string, unlike a
    // `ClassCandidate`'s own child-element `tt:Likelihood` (a tag value,
    // parsed to a number automatically by `parseTagValue`).
    const likelihoodRaw = rawType['@attributes']?.Likelihood;
    const likelihood = typeof likelihoodRaw === 'string' ? Number(likelihoodRaw) : typeof likelihoodRaw === 'number' ? likelihoodRaw : NaN;
    if (typeof type === 'string' && type !== '' && Number.isFinite(likelihood)) {
      result.push({ type, likelihood });
    }
  }
  return result;
}

/** Prefers the standard, non-deprecated `Type` (`StringLikelihood`) list;
 *  falls back to the deprecated `ClassCandidate` list only when a device
 *  reports no `Type` entries at all -- see this section's own header comment
 *  for why this is a fallback, not a merge/tie-break between the two. */
function parseClassCandidates(appearance: Record<string, unknown> | undefined): OnvifClassCandidate[] {
  const classDescriptor = appearance?.['tt:Class'] as Record<string, unknown> | undefined;
  if (classDescriptor === undefined || classDescriptor === null) {
    return [];
  }
  const stringLikelihoodTypes = parseStringLikelihoodTypes(classDescriptor);
  if (stringLikelihoodTypes.length > 0) {
    return stringLikelihoodTypes;
  }
  const result: OnvifClassCandidate[] = [];
  const candidates = toArray(classDescriptor['tt:ClassCandidate'] as Record<string, unknown> | Record<string, unknown>[] | undefined);
  for (const candidate of candidates) {
    const type = candidate['tt:Type'];
    const likelihood = candidate['tt:Likelihood'];
    if (typeof type === 'string' && typeof likelihood === 'number') {
      result.push({ type, likelihood });
    }
  }
  return result;
}

function parseObject(object: Record<string, unknown>): OnvifAnalyticsObject | null {
  const objectId = (object['@attributes'] as Record<string, unknown> | undefined)?.ObjectId;
  if (typeof objectId !== 'string' && typeof objectId !== 'number') {
    return null;
  }
  const appearance = object['tt:Appearance'] as Record<string, unknown> | undefined;
  const shape = appearance?.['tt:Shape'] as Record<string, unknown> | undefined;
  return {
    objectId: String(objectId),
    boundingBox: parseBoundingBox(shape),
    centerOfGravity: parseCenterOfGravity(shape),
    classCandidates: parseClassCandidates(appearance)
  };
}

/**
 * Same as `parseOnvifVideoAnalyticsFrame`, but takes the already-parsed
 * value directly instead of a JSON string -- for callers that already have
 * the object `MetaDataParser`'s `fast-xml-parser` call produced (e.g.
 * `RTSPOverWebSocket` via `ParsedMetaData.jsonValue`) and would otherwise
 * have to `JSON.parse` it straight back out of the `JSON.stringify`'d
 * `.json` string that same object was just turned into. Extracted from
 * `parseOnvifVideoAnalyticsFrame` (below), which is now a thin
 * `JSON.parse` + delegate wrapper kept for callers that only have the
 * string (e.g. this file's own tests).
 */
export function parseOnvifVideoAnalyticsFrameFromValue(parsed: unknown): OnvifVideoAnalyticsFrame | null {
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const metadataStream = (parsed as Record<string, unknown>)['tt:MetadataStream'] as Record<string, unknown> | undefined;
  const videoAnalytics = metadataStream?.['tt:VideoAnalytics'] as Record<string, unknown> | undefined;
  const frame = videoAnalytics?.['tt:Frame'] as Record<string, unknown> | undefined;
  if (frame === undefined || frame === null) {
    return null;
  }
  const frameAttributes = frame['@attributes'] as Record<string, unknown> | undefined;
  const utcTime = frameAttributes?.UtcTime;
  if (typeof utcTime !== 'string') {
    return null;
  }
  const videoSourceToken = frameAttributes?.VideoSourceToken;

  const objects: OnvifAnalyticsObject[] = [];
  for (const rawObject of toArray(frame['tt:Object'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    const object = parseObject(rawObject);
    if (object !== null) {
      objects.push(object);
    }
  }

  return {
    utcTime,
    videoSourceToken: typeof videoSourceToken === 'string' ? videoSourceToken : undefined,
    objects
  };
}

/**
 * Parses `MetaDataParser`'s already-produced JSON string into a typed
 * `OnvifVideoAnalyticsFrame`. Returns `null` (never throws) for anything
 * that isn't this exact `tt:MetadataStream`/`tt:VideoAnalytics`/`tt:Frame`
 * shape -- malformed JSON, a different ONVIF metadata topic, or a `Frame`
 * with no usable `Object` at all -- so callers can treat every non-`null`
 * result as immediately renderable. A thin `JSON.parse` + delegate wrapper
 * around `parseOnvifVideoAnalyticsFrameFromValue` (above) -- prefer that
 * function directly when the caller already has the parsed value (see its
 * own doc comment for why).
 */
export function parseOnvifVideoAnalyticsFrame(json: string): OnvifVideoAnalyticsFrame | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  return parseOnvifVideoAnalyticsFrameFromValue(parsed);
}

const RADIOMETRY_BOX_TEMPERATURE_TOPIC_SUFFIX = 'Radiometry/BoxTemperatureReading';

/** `wsnt:Topic` has both a `Dialect` attribute and text content, so
 *  `fast-xml-parser` (this file's `textNodeName: 'value'` convention) parses
 *  it as `{ '@attributes': {...}, value: '...' }`, not a bare string --
 *  handles both shapes defensively (a topic with no attributes at all would
 *  parse as a bare string). Matched by suffix, not exact equality, since the
 *  real topic string carries the full ONVIF-namespaced path
 *  (`tns1:VideoAnalytics/Radiometry/BoxTemperatureReading`) and only the
 *  `Radiometry/BoxTemperatureReading` tail is actually load-bearing here. */
function readTopicText(topicNode: unknown): string | undefined {
  if (typeof topicNode === 'string') {
    return topicNode;
  }
  if (typeof topicNode === 'object' && topicNode !== null) {
    const value = (topicNode as Record<string, unknown>).value;
    if (typeof value === 'string') {
      return value;
    }
  }
  return undefined;
}

function parseBoxTemperatureReadingElement(reading: Record<string, unknown> | undefined, utcTime: string): OnvifBoxTemperatureReading | null {
  const attributes = reading?.['@attributes'] as Record<string, unknown> | undefined;
  if (attributes === undefined) {
    return null;
  }
  const maxTemperature = parseNumericAttribute(attributes, 'MaxTemperature');
  const maxX = parseNumericAttribute(attributes, 'MaxTemperatureCoordinatesX');
  const maxY = parseNumericAttribute(attributes, 'MaxTemperatureCoordinatesY');
  const minTemperature = parseNumericAttribute(attributes, 'MinTemperature');
  const minX = parseNumericAttribute(attributes, 'MinTemperatureCoordinatesX');
  const minY = parseNumericAttribute(attributes, 'MinTemperatureCoordinatesY');
  if (
    maxTemperature === undefined ||
    maxX === undefined ||
    maxY === undefined ||
    minTemperature === undefined ||
    minX === undefined ||
    minY === undefined
  ) {
    return null;
  }
  const itemId = attributes.ItemID;
  const areaName = attributes.AreaName;
  return {
    utcTime,
    itemId: typeof itemId === 'string' ? itemId : undefined,
    areaName: typeof areaName === 'string' ? areaName : undefined,
    max: { x: maxX, y: maxY, temperature: maxTemperature },
    min: { x: minX, y: minY, temperature: minTemperature },
    average: parseNumericAttribute(attributes, 'AverageTemperature')
  };
}

/**
 * Same as `parseOnvifBoxTemperatureReadings`, but takes the already-parsed
 * value directly -- see `parseOnvifVideoAnalyticsFrameFromValue`'s own doc
 * comment for why callers with `ParsedMetaData.jsonValue` should prefer this.
 * Walks `tt:MetadataStream/tt:Event/wsnt:NotificationMessage`, matches on
 * `wsnt:Topic` (see `readTopicText`), then
 * `wsnt:Message/tt:Message/tt:Data/tt:ElementItem/ttr:BoxTemperatureReading`'s
 * `@attributes`. `tt:Event`/`wsnt:NotificationMessage`/`tt:ElementItem` are
 * all normalized via `toArray` (same single-vs-array ambiguity as
 * `tt:Object` above).
 *
 * Returns **every** matching, fully-valid reading found, not just the first
 * -- a real multi-area-configured device was found live to send one
 * `ItemID`'s reading per metadata message (not all areas batched into a
 * single message), so a single call to this function only ever sees at most
 * one `ttr:BoxTemperatureReading` in practice today; it still collects every
 * match rather than returning early; on the (unobserved but
 * schema-plausible) chance a device batches more than one into one message.
 * `RTSPOverWebSocket` is what actually accumulates readings *across*
 * messages, keyed by `ItemID` -- this function has no cross-call state of
 * its own, matching every other function in this file. Returns an empty
 * array (never throws) for a metadata frame carrying an unrelated event
 * topic or missing required fields, same not-an-error contract as
 * `parseOnvifVideoAnalyticsFrameFromValue`.
 */
export function parseOnvifBoxTemperatureReadingsFromValue(parsed: unknown): OnvifBoxTemperatureReading[] {
  const readings: OnvifBoxTemperatureReading[] = [];
  if (typeof parsed !== 'object' || parsed === null) {
    return readings;
  }
  const metadataStream = (parsed as Record<string, unknown>)['tt:MetadataStream'] as Record<string, unknown> | undefined;
  if (metadataStream === undefined || metadataStream === null) {
    return readings;
  }
  for (const event of toArray(metadataStream['tt:Event'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    for (const notification of toArray(event['wsnt:NotificationMessage'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      const topic = readTopicText(notification['wsnt:Topic']);
      if (typeof topic !== 'string' || !topic.endsWith(RADIOMETRY_BOX_TEMPERATURE_TOPIC_SUFFIX)) {
        continue;
      }
      const message = (notification['wsnt:Message'] as Record<string, unknown> | undefined)?.['tt:Message'] as Record<string, unknown> | undefined;
      if (message === undefined || message === null) {
        continue;
      }
      const utcTime = (message['@attributes'] as Record<string, unknown> | undefined)?.UtcTime;
      if (typeof utcTime !== 'string') {
        continue;
      }
      const data = message['tt:Data'] as Record<string, unknown> | undefined;
      for (const elementItem of toArray(data?.['tt:ElementItem'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
        const parsedReading = parseBoxTemperatureReadingElement(elementItem['ttr:BoxTemperatureReading'] as Record<string, unknown> | undefined, utcTime);
        if (parsedReading !== null) {
          readings.push(parsedReading);
        }
      }
    }
  }
  return readings;
}

/**
 * Parses `MetaDataParser`'s already-produced JSON string into typed
 * `OnvifBoxTemperatureReading`s. Returns an empty array (never throws), same
 * not-an-error contract as `parseOnvifVideoAnalyticsFrame`. Prefer
 * `parseOnvifBoxTemperatureReadingsFromValue` when the caller already has the
 * parsed value.
 */
export function parseOnvifBoxTemperatureReadings(json: string): OnvifBoxTemperatureReading[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  return parseOnvifBoxTemperatureReadingsFromValue(parsed);
}

const RULE_ENGINE_TEMPERATURE_DIFFERENCE_TOPIC_SUFFIX = 'RuleEngine/Detection/TemperatureDifference';

/**
 * `tns1:RuleEngine/Detection/TemperatureDifference` -- a real Wisenet
 * thermal-channel capability (`attributes.cgi`'s per-channel
 * `TemperatureDifference`, a separate rule system from `BoxTemperatureDetection`
 * -- confirmed live via `attributes.cgi`'s independent `MaxBoxTemperatureDetectionArea`/
 * `MaxTemperatureDifferenceRule` limits), requested directly by the user.
 * Structurally the same ONVIF *Event* shape as `OnvifBoxTemperatureReading`
 * above (`tt:Event/wsnt:NotificationMessage`), but with `tt:SimpleItem`
 * Name/Value pairs under `tt:Source`/`tt:Data` instead of a
 * `ttr:BoxTemperatureReading` element -- no coordinates at all, just a rule
 * name and an on/off state. The rule's own `ThresholdTemperature` is NOT
 * carried on this event; it's fetched separately via
 * `SunapiManager.getTemperatureDifferenceRules()` (`/stw-cgi/eventsources.cgi?
 * msubmenu=temperaturedifference&action=view&Channel=<N>`) and joined by
 * `ruleName` on the consuming side (`RTSPOverWebSocket`).
 */
export interface OnvifTemperatureDifferenceEvent {
  utcTime: string;
  ruleName: string;
  /** `tt:Data`'s `State` `tt:SimpleItem`, `"true"`/`"false"` in the wire
   *  format -- parsed to a real boolean here. */
  state: boolean;
}

/** Reads the `Value` attribute of whichever `tt:SimpleItem` (single-or-array,
 *  same ambiguity as `tt:Object`/`tt:ElementItem` above) has a `Name`
 *  attribute equal to `name` -- the flat Name/Value-pair convention
 *  `tt:Source`/`tt:Data` use here, distinct from `OnvifBoxTemperatureReading`'s
 *  dedicated `ttr:BoxTemperatureReading` element with its own named
 *  attributes. */
function findSimpleItemValue(simpleItem: unknown, name: string): string | undefined {
  for (const item of toArray(simpleItem as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    const attributes = item['@attributes'] as Record<string, unknown> | undefined;
    if (attributes?.Name === name) {
      const value = attributes.Value;
      return typeof value === 'string' ? value : undefined;
    }
  }
  return undefined;
}

/**
 * Same as `parseOnvifTemperatureDifferenceEvents`, but takes the
 * already-parsed value directly -- see `parseOnvifVideoAnalyticsFrameFromValue`'s
 * own doc comment for why callers with `ParsedMetaData.jsonValue` should
 * prefer this. Walks `tt:MetadataStream/tt:Event/wsnt:NotificationMessage`,
 * matches on `wsnt:Topic` (see `readTopicText`), then reads `RuleName` off
 * `wsnt:Message/tt:Message/tt:Source`'s `tt:SimpleItem`s and `State` off
 * `tt:Data`'s. Returns **every** matching event found (an array, same
 * plural-from-the-start shape `parseOnvifBoxTemperatureReadingsFromValue`
 * already settled on after that function's own single-vs-multiple lesson --
 * see `MEMORY.md`), never throws, empty array for a metadata frame on an
 * unrelated topic or missing `RuleName`/`State`.
 */
export function parseOnvifTemperatureDifferenceEventsFromValue(parsed: unknown): OnvifTemperatureDifferenceEvent[] {
  const events: OnvifTemperatureDifferenceEvent[] = [];
  if (typeof parsed !== 'object' || parsed === null) {
    return events;
  }
  const metadataStream = (parsed as Record<string, unknown>)['tt:MetadataStream'] as Record<string, unknown> | undefined;
  if (metadataStream === undefined || metadataStream === null) {
    return events;
  }
  for (const event of toArray(metadataStream['tt:Event'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    for (const notification of toArray(event['wsnt:NotificationMessage'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      const topic = readTopicText(notification['wsnt:Topic']);
      if (typeof topic !== 'string' || !topic.endsWith(RULE_ENGINE_TEMPERATURE_DIFFERENCE_TOPIC_SUFFIX)) {
        continue;
      }
      const message = (notification['wsnt:Message'] as Record<string, unknown> | undefined)?.['tt:Message'] as Record<string, unknown> | undefined;
      if (message === undefined || message === null) {
        continue;
      }
      const utcTime = (message['@attributes'] as Record<string, unknown> | undefined)?.UtcTime;
      if (typeof utcTime !== 'string') {
        continue;
      }
      const source = message['tt:Source'] as Record<string, unknown> | undefined;
      const data = message['tt:Data'] as Record<string, unknown> | undefined;
      const ruleName = findSimpleItemValue(source?.['tt:SimpleItem'], 'RuleName');
      const stateText = findSimpleItemValue(data?.['tt:SimpleItem'], 'State');
      if (ruleName === undefined || stateText === undefined) {
        continue;
      }
      events.push({ utcTime, ruleName, state: stateText === 'true' });
    }
  }
  return events;
}

/**
 * Parses `MetaDataParser`'s already-produced JSON string into typed
 * `OnvifTemperatureDifferenceEvent`s. Returns an empty array (never throws),
 * same not-an-error contract as `parseOnvifVideoAnalyticsFrame`. Prefer
 * `parseOnvifTemperatureDifferenceEventsFromValue` when the caller already
 * has the parsed value.
 */
export function parseOnvifTemperatureDifferenceEvents(json: string): OnvifTemperatureDifferenceEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  return parseOnvifTemperatureDifferenceEventsFromValue(parsed);
}

const VIDEO_ANALYTICS_MOTION_DETECTION_TOPIC_SUFFIX = 'VideoAnalytics/tnssamsung:MotionDetection';
const VIDEO_SOURCE_MOTION_ALARM_TOPIC_SUFFIX = 'VideoSource/MotionAlarm';

/**
 * Motion Detection window state (REQ-PLY-131, Onvif Event group, requested
 * directly by the user with four real `onmeta` captures as proof). Two genuinely
 * different ONVIF Event shapes report the same underlying "this configured
 * motion window just turned on/off" fact, both accepted here per explicit
 * user answer rather than picking one:
 *  - `tns1:VideoAnalytics/tnssamsung:MotionDetection` (a Wisenet vendor
 *    topic, `tnssamsung:` namespace): `tt:Source`'s `VideoSource`
 *    `SimpleItem`, `tt:Data`'s `Motion` `SimpleItem` (`"1"`/`"0"`).
 *  - `tns1:VideoSource/MotionAlarm` (the standard ONVIF Core topic):
 *    `tt:Source`'s `Source` `SimpleItem`, `tt:Data`'s `State` `SimpleItem`
 *    (`"true"`/`"false"`).
 * Both captures share an identical `tt:Key/tt:SimpleItemDescription`
 * Name="Window" Value=`"0"`/`"1"`/`"2"`... for which configured window
 * fired -- **but only on an active-condition event**. A real device capture
 * (reported directly by the user) proved `tt:Key` is entirely absent on the
 * *inactive*-condition event of either topic (`Motion="0"`/`State="false"`)
 * -- the device says "motion cleared" without saying which window. See
 * `windowIndex`'s own doc comment below for how that's modeled.
 */
export interface OnvifMotionDetectionEvent {
  utcTime: string;
  videoSourceToken?: string;
  /** `tt:Key/tt:SimpleItemDescription`'s `Window` value -- a 0-based
   *  configured-window index, not itself the number shown on screen (see
   *  `OnvifOverlay`'s own "Motion Detection N" = `windowIndex + 1`
   *  labeling, requested directly by the user). `undefined` when `tt:Key`
   *  is absent entirely -- confirmed live, only on an inactive-condition
   *  event (a real device never omits it while `active` is `true`) --
   *  callers (`RTSPOverWebSocket.mergeMotionDetectionEvents()`) treat an
   *  `undefined` `windowIndex` on an inactive event as "clear every
   *  currently-active window" rather than dropping the event, since there is
   *  no way to know which single window it refers to. */
  windowIndex?: number;
  /** `true` when this window's `Motion`/`State` SimpleItem reports an active
   *  condition (`"1"`/`"true"`). */
  active: boolean;
}

/**
 * Same walk shape as `parseOnvifTemperatureDifferenceEventsFromValue` above,
 * but reading `tt:Source`'s `VideoSource`/`Source` SimpleItem, `tt:Key`'s
 * `Window` `SimpleItemDescription`, and `tt:Data`'s `Motion`/`State`
 * SimpleItem instead of `RuleName`/`State` under `tt:Source`/`tt:Data`
 * directly. `findSimpleItemValue()` is reused as-is for
 * `tt:SimpleItemDescription` too -- both element shapes carry the same
 * `@attributes.Name`/`@attributes.Value` pair, just under a different tag
 * name, and this file's `attributesGroupName: '@attributes'` config parses
 * them identically. Returns every matching, fully-valid event found (an
 * array), same not-an-error contract as every other parser in this file.
 */
export function parseOnvifMotionDetectionEventsFromValue(parsed: unknown): OnvifMotionDetectionEvent[] {
  const events: OnvifMotionDetectionEvent[] = [];
  if (typeof parsed !== 'object' || parsed === null) {
    return events;
  }
  const metadataStream = (parsed as Record<string, unknown>)['tt:MetadataStream'] as Record<string, unknown> | undefined;
  if (metadataStream === undefined || metadataStream === null) {
    return events;
  }
  for (const event of toArray(metadataStream['tt:Event'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    for (const notification of toArray(event['wsnt:NotificationMessage'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      const topic = readTopicText(notification['wsnt:Topic']);
      if (
        typeof topic !== 'string' ||
        !(topic.endsWith(VIDEO_ANALYTICS_MOTION_DETECTION_TOPIC_SUFFIX) || topic.endsWith(VIDEO_SOURCE_MOTION_ALARM_TOPIC_SUFFIX))
      ) {
        continue;
      }
      const message = (notification['wsnt:Message'] as Record<string, unknown> | undefined)?.['tt:Message'] as Record<string, unknown> | undefined;
      if (message === undefined || message === null) {
        continue;
      }
      const utcTime = (message['@attributes'] as Record<string, unknown> | undefined)?.UtcTime;
      if (typeof utcTime !== 'string') {
        continue;
      }
      const source = message['tt:Source'] as Record<string, unknown> | undefined;
      const key = message['tt:Key'] as Record<string, unknown> | undefined;
      const data = message['tt:Data'] as Record<string, unknown> | undefined;

      const videoSourceToken = findSimpleItemValue(source?.['tt:SimpleItem'], 'VideoSource') ?? findSimpleItemValue(source?.['tt:SimpleItem'], 'Source');
      // Real bug fix, reported directly by the user: `tt:Key` (and so
      // `windowText`) can be entirely absent -- a real device's own
      // inactive-condition event omits it, unlike every active-condition
      // event captured so far. Only a `Window` value present but not a
      // finite number (malformed, not simply missing) is dropped -- a
      // genuinely missing `tt:Key` produces `windowIndex: undefined`
      // instead, handled below by the caller's own "clear every active
      // window" fallback rather than silently discarding the event.
      const windowText = findSimpleItemValue(key?.['tt:SimpleItemDescription'], 'Window');
      const windowIndex = windowText !== undefined ? Number(windowText) : undefined;
      if (windowIndex !== undefined && !Number.isFinite(windowIndex)) {
        continue;
      }
      const stateText = findSimpleItemValue(data?.['tt:SimpleItem'], 'State');
      const motionText = findSimpleItemValue(data?.['tt:SimpleItem'], 'Motion');
      let active: boolean | undefined;
      if (stateText !== undefined) {
        active = stateText === 'true';
      } else if (motionText !== undefined) {
        active = motionText === '1';
      }
      if (active === undefined) {
        continue;
      }
      events.push({ utcTime, videoSourceToken, windowIndex, active });
    }
  }
  return events;
}

/**
 * Parses `MetaDataParser`'s already-produced JSON string into typed
 * `OnvifMotionDetectionEvent`s. Returns an empty array (never throws), same
 * not-an-error contract as every other parser in this file. Prefer
 * `parseOnvifMotionDetectionEventsFromValue` when the caller already has the
 * parsed value.
 */
export function parseOnvifMotionDetectionEvents(json: string): OnvifMotionDetectionEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  return parseOnvifMotionDetectionEventsFromValue(parsed);
}

const RULE_ENGINE_TEMPERATURE_ALARM_TOPIC_SUFFIX = 'RuleEngine/Radiometry/TemperatureAlarm';

/**
 * `tns1:RuleEngine/Radiometry/TemperatureAlarm` -- a live per-ROI alarm event
 * for Box Temperature Detection (REQ-PLY-134, requested directly by the user
 * with a real device capture as proof):
 * ```xml
 * <tt:Source>
 *   <tt:SimpleItem Name="VideoSource" Value="VideoSourceToken-1"/>
 *   <tt:SimpleItem Name="Areaname" Value="B"/>
 *   <tt:SimpleItem Name="RuleName" Value="TemperatureDetection-B"/>
 * </tt:Source>
 * <tt:Data>
 *   <tt:SimpleItem Name="AlarmActive" Value="true"/>
 * </tt:Data>
 * ```
 * `Areaname` (exact wire casing, lowercase `n` -- distinct from
 * `ttr:BoxTemperatureReading`'s own `AreaName` attribute elsewhere in this
 * file) is the join key this event is matched against `getBoxTemperatureDetectionConfig()`'s
 * `BoxTemperatureDetectionRoi.areaName` by, on the consuming side
 * (`RTSPOverWebSocket.mergeTemperatureAlarmEvents()`) -- not `RuleName`,
 * confirmed by the user's own real capture (`Areaname="B"` matches the ROI
 * catalog's `AreaName: "B"` directly).
 */
export interface OnvifTemperatureAlarmEvent {
  utcTime: string;
  videoSourceToken?: string;
  areaName: string;
  ruleName: string;
  /** `tt:Data`'s `AlarmActive` `tt:SimpleItem`, `"true"`/`"false"` in the wire
   *  format -- parsed to a real boolean here. */
  alarmActive: boolean;
}

/**
 * Same walk shape as `parseOnvifTemperatureDifferenceEventsFromValue` above
 * (`tt:MetadataStream/tt:Event/wsnt:NotificationMessage`, topic suffix match
 * via `readTopicText`, `tt:Source`/`tt:Data` `tt:SimpleItem`s via
 * `findSimpleItemValue`), reading `Areaname`/`RuleName`/`VideoSource` off
 * `tt:Source` and `AlarmActive` off `tt:Data`. Returns every matching,
 * fully-valid event found (an array), never throws, empty array for a
 * metadata frame on an unrelated topic or missing `Areaname`/`AlarmActive` --
 * same not-an-error contract as every other parser in this file.
 */
export function parseOnvifTemperatureAlarmEventsFromValue(parsed: unknown): OnvifTemperatureAlarmEvent[] {
  const events: OnvifTemperatureAlarmEvent[] = [];
  if (typeof parsed !== 'object' || parsed === null) {
    return events;
  }
  const metadataStream = (parsed as Record<string, unknown>)['tt:MetadataStream'] as Record<string, unknown> | undefined;
  if (metadataStream === undefined || metadataStream === null) {
    return events;
  }
  for (const event of toArray(metadataStream['tt:Event'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    for (const notification of toArray(event['wsnt:NotificationMessage'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      const topic = readTopicText(notification['wsnt:Topic']);
      if (typeof topic !== 'string' || !topic.endsWith(RULE_ENGINE_TEMPERATURE_ALARM_TOPIC_SUFFIX)) {
        continue;
      }
      const message = (notification['wsnt:Message'] as Record<string, unknown> | undefined)?.['tt:Message'] as Record<string, unknown> | undefined;
      if (message === undefined || message === null) {
        continue;
      }
      const utcTime = (message['@attributes'] as Record<string, unknown> | undefined)?.UtcTime;
      if (typeof utcTime !== 'string') {
        continue;
      }
      const source = message['tt:Source'] as Record<string, unknown> | undefined;
      const data = message['tt:Data'] as Record<string, unknown> | undefined;
      const videoSourceToken = findSimpleItemValue(source?.['tt:SimpleItem'], 'VideoSource');
      const areaName = findSimpleItemValue(source?.['tt:SimpleItem'], 'Areaname');
      const ruleName = findSimpleItemValue(source?.['tt:SimpleItem'], 'RuleName');
      const alarmActiveText = findSimpleItemValue(data?.['tt:SimpleItem'], 'AlarmActive');
      if (areaName === undefined || ruleName === undefined || alarmActiveText === undefined) {
        continue;
      }
      events.push({ utcTime, videoSourceToken, areaName, ruleName, alarmActive: alarmActiveText === 'true' });
    }
  }
  return events;
}

/**
 * Parses `MetaDataParser`'s already-produced JSON string into typed
 * `OnvifTemperatureAlarmEvent`s. Returns an empty array (never throws), same
 * not-an-error contract as every other parser in this file. Prefer
 * `parseOnvifTemperatureAlarmEventsFromValue` when the caller already has the
 * parsed value.
 */
export function parseOnvifTemperatureAlarmEvents(json: string): OnvifTemperatureAlarmEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  return parseOnvifTemperatureAlarmEventsFromValue(parsed);
}

const RULE_ENGINE_EARLY_FIRE_DETECTION_TOPIC_SUFFIX = 'RuleEngine/Detection/EarlyFireDetection';

/**
 * `tns1:RuleEngine/Detection/EarlyFireDetection` -- a live per-rule
 * active/inactive ONVIF Event for Early Fire Detection (REQ-PLY-141,
 * requested directly by the user with two real device captures as proof):
 * ```xml
 * <tt:Source>
 *   <tt:SimpleItem Name="VideoSourceToken" Value="VideoSourceToken-0"/>
 *   <tt:SimpleItem Name="RuleName" Value="F"/>
 * </tt:Source>
 * <tt:Data>
 *   <tt:SimpleItem Name="State" Value="false"/>
 * </tt:Data>
 * ```
 * Structurally the same ONVIF Event envelope as `OnvifMotionDetectionEvent`/
 * `OnvifTemperatureDifferenceEvent` above (`tt:Event/wsnt:NotificationMessage`,
 * flat `tt:SimpleItem` Name/Value pairs under `tt:Source`/`tt:Data`), and per
 * the user's own explicit description ("발생하면 State가 true, 종료되면 false") a
 * live, genuinely bidirectional on/off signal -- `RTSPOverWebSocket`'s own
 * consumer (`mergeFireDetectionEvents()`) therefore adds/removes by `RuleName`
 * immediately, the same shape `OnvifMotionDetectionEvent`'s own consumer
 * already uses, not Temperature Difference's auto-expiry workaround (that
 * workaround exists specifically because Temperature Difference's `State` was
 * confirmed one-shot-`true`-only on real hardware -- REQ-PLY-133 -- which this
 * event is not).
 *
 * Naming note: this parser/type keep the ONVIF topic's own name
 * (`EarlyFireDetection`), but the *context-menu row and overlay* this feeds
 * are named "Fire Detection" (REQ-PLY-141/`OnvifOverlay`'s own
 * `fireDetectionContainer`) -- a deliberately distinct name from the
 * pre-existing, unrelated "Early Fire Detection" row (REQ-PLY-121/124), which
 * draws a completely different data source (a `SunapiManager`-polled rule
 * catalog + coordinate-mapped boxes, not this live bottom-label event), per
 * the user's own explicit choice of a separate, independent row rather than
 * folding this into that existing switch.
 */
export interface OnvifEarlyFireDetectionEvent {
  utcTime: string;
  videoSourceToken?: string;
  ruleName: string;
  /** `tt:Data`'s `State` `tt:SimpleItem`, `"true"`/`"false"` in the wire
   *  format -- parsed to a real boolean here. */
  active: boolean;
}

/**
 * Same walk shape as `parseOnvifMotionDetectionEventsFromValue`/
 * `parseOnvifTemperatureDifferenceEventsFromValue` above (`tt:MetadataStream/
 * tt:Event/wsnt:NotificationMessage`, topic suffix match via `readTopicText`,
 * `tt:Source`/`tt:Data` `tt:SimpleItem`s via `findSimpleItemValue`), reading
 * `RuleName`/`VideoSourceToken` off `tt:Source` and `State` off `tt:Data`.
 * Returns every matching, fully-valid event found (an array), never throws,
 * empty array for a metadata frame on an unrelated topic or missing
 * `RuleName`/`State` -- same not-an-error contract as every other parser in
 * this file.
 */
export function parseOnvifEarlyFireDetectionEventsFromValue(parsed: unknown): OnvifEarlyFireDetectionEvent[] {
  const events: OnvifEarlyFireDetectionEvent[] = [];
  if (typeof parsed !== 'object' || parsed === null) {
    return events;
  }
  const metadataStream = (parsed as Record<string, unknown>)['tt:MetadataStream'] as Record<string, unknown> | undefined;
  if (metadataStream === undefined || metadataStream === null) {
    return events;
  }
  for (const event of toArray(metadataStream['tt:Event'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    for (const notification of toArray(event['wsnt:NotificationMessage'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      const topic = readTopicText(notification['wsnt:Topic']);
      if (typeof topic !== 'string' || !topic.endsWith(RULE_ENGINE_EARLY_FIRE_DETECTION_TOPIC_SUFFIX)) {
        continue;
      }
      const message = (notification['wsnt:Message'] as Record<string, unknown> | undefined)?.['tt:Message'] as Record<string, unknown> | undefined;
      if (message === undefined || message === null) {
        continue;
      }
      const utcTime = (message['@attributes'] as Record<string, unknown> | undefined)?.UtcTime;
      if (typeof utcTime !== 'string') {
        continue;
      }
      const source = message['tt:Source'] as Record<string, unknown> | undefined;
      const data = message['tt:Data'] as Record<string, unknown> | undefined;
      const videoSourceToken = findSimpleItemValue(source?.['tt:SimpleItem'], 'VideoSourceToken');
      const ruleName = findSimpleItemValue(source?.['tt:SimpleItem'], 'RuleName');
      const stateText = findSimpleItemValue(data?.['tt:SimpleItem'], 'State');
      if (ruleName === undefined || stateText === undefined) {
        continue;
      }
      events.push({ utcTime, videoSourceToken, ruleName, active: stateText === 'true' });
    }
  }
  return events;
}

/**
 * Parses `MetaDataParser`'s already-produced JSON string into typed
 * `OnvifEarlyFireDetectionEvent`s. Returns an empty array (never throws), same
 * not-an-error contract as every other parser in this file. Prefer
 * `parseOnvifEarlyFireDetectionEventsFromValue` when the caller already has
 * the parsed value.
 */
export function parseOnvifEarlyFireDetectionEvents(json: string): OnvifEarlyFireDetectionEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  return parseOnvifEarlyFireDetectionEventsFromValue(parsed);
}

const DEVICE_TRIGGER_DIGITAL_INPUT_TOPIC_SUFFIX = 'Device/tns1:Trigger/tnssamsung:DigitalInput';
// REQ-PLY-143: a shorter topic form without the embedded "tns1:" before
// "Trigger" -- confirmed by the user to also arrive on real hardware,
// alongside the longer form above (both endsWith()-matched, not either/or
// picked once).
const DEVICE_TRIGGER_DIGITAL_INPUT_SHORT_TOPIC_SUFFIX = 'Device/Trigger/DigitalInput';
const DEVICE_TRIGGER_RELAY_TOPIC_SUFFIX = 'Device/tns1:Trigger/tns1:Relay';
const DEVICE_TRIGGER_RELAY_SHORT_TOPIC_SUFFIX = 'Device/Trigger/Relay';
const AUDIO_SOURCE_AUDIO_DETECTION_TOPIC_SUFFIX = 'AudioSource/tnssamsung:AudioDetection';

/**
 * `tns1:Device/tns1:Trigger/tnssamsung:DigitalInput` -- a physical alarm
 * input pin's active/inactive state (REQ-PLY-142, requested directly by the
 * user, one of three device-status events found batched together in a real
 * initial-connect `onmeta` dump alongside Motion Detection/Early Fire
 * Detection):
 * ```xml
 * <tt:Source>
 *   <tt:SimpleItem Name="Index" Value="0"/>
 *   <tt:SimpleItem Name="AlarmInID" Value="1"/>
 * </tt:Source>
 * <tt:Data>
 *   <tt:SimpleItem Name="Level" Value="false"/>
 * </tt:Data>
 * ```
 * `alarmInId` (not `index`) is the join key the "Digital Input" overlay row
 * labels by (`"Digital Input <alarmInId>"`) -- the user-facing configured
 * alarm input number, as opposed to `index`, a 0-based hardware pin index
 * this file otherwise has no use for beyond carrying it through.
 *
 * **Two topic forms, both accepted** (REQ-PLY-143, confirmed by the user):
 * real hardware has been observed sending both `tns1:Device/tns1:Trigger/
 * tnssamsung:DigitalInput` (embedding `tns1:` before `Trigger`) and the
 * shorter `tns1:Device/Trigger/DigitalInput` (no embedded prefix) -- treated
 * as equivalent, same "accept every topic-shape variant a real device sends"
 * precedent `OnvifMotionDetectionEvent`'s own two topic shapes already set.
 */
export interface OnvifDigitalInputEvent {
  utcTime: string;
  index?: number;
  alarmInId: string;
  /** `tt:Data`'s `Level` `tt:SimpleItem`, `"true"`/`"false"` in the wire
   *  format -- parsed to a real boolean here. */
  active: boolean;
}

/**
 * Same walk shape as `parseOnvifEarlyFireDetectionEventsFromValue` above,
 * reading `Index`/`AlarmInID` off `tt:Source` and `Level` off `tt:Data`.
 * Returns every matching, fully-valid event found, never throws, empty array
 * for an unrelated topic or missing `AlarmInID`/`Level`.
 */
export function parseOnvifDigitalInputEventsFromValue(parsed: unknown): OnvifDigitalInputEvent[] {
  const events: OnvifDigitalInputEvent[] = [];
  if (typeof parsed !== 'object' || parsed === null) {
    return events;
  }
  const metadataStream = (parsed as Record<string, unknown>)['tt:MetadataStream'] as Record<string, unknown> | undefined;
  if (metadataStream === undefined || metadataStream === null) {
    return events;
  }
  for (const event of toArray(metadataStream['tt:Event'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    for (const notification of toArray(event['wsnt:NotificationMessage'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      const topic = readTopicText(notification['wsnt:Topic']);
      if (typeof topic !== 'string' || !(topic.endsWith(DEVICE_TRIGGER_DIGITAL_INPUT_TOPIC_SUFFIX) || topic.endsWith(DEVICE_TRIGGER_DIGITAL_INPUT_SHORT_TOPIC_SUFFIX))) {
        continue;
      }
      const message = (notification['wsnt:Message'] as Record<string, unknown> | undefined)?.['tt:Message'] as Record<string, unknown> | undefined;
      if (message === undefined || message === null) {
        continue;
      }
      const utcTime = (message['@attributes'] as Record<string, unknown> | undefined)?.UtcTime;
      if (typeof utcTime !== 'string') {
        continue;
      }
      const source = message['tt:Source'] as Record<string, unknown> | undefined;
      const data = message['tt:Data'] as Record<string, unknown> | undefined;
      const indexText = findSimpleItemValue(source?.['tt:SimpleItem'], 'Index');
      const alarmInId = findSimpleItemValue(source?.['tt:SimpleItem'], 'AlarmInID');
      const levelText = findSimpleItemValue(data?.['tt:SimpleItem'], 'Level');
      if (alarmInId === undefined || levelText === undefined) {
        continue;
      }
      const index = indexText !== undefined ? Number(indexText) : NaN;
      events.push({ utcTime, index: Number.isFinite(index) ? index : undefined, alarmInId, active: levelText === 'true' });
    }
  }
  return events;
}

/**
 * Parses `MetaDataParser`'s already-produced JSON string into typed
 * `OnvifDigitalInputEvent`s. Returns an empty array (never throws), same
 * not-an-error contract as every other parser in this file. Prefer
 * `parseOnvifDigitalInputEventsFromValue` when the caller already has the
 * parsed value.
 */
export function parseOnvifDigitalInputEvents(json: string): OnvifDigitalInputEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  return parseOnvifDigitalInputEventsFromValue(parsed);
}

/**
 * `tns1:Device/tns1:Trigger/tns1:Relay` -- the standard ONVIF Core relay
 * output state event (REQ-PLY-142, requested directly by the user, found
 * batched alongside Digital Input/Audio Detection/Motion Detection/Early
 * Fire Detection in a real initial-connect `onmeta` dump). **Two wire
 * shapes, both accepted** (REQ-PLY-143, confirmed by the user):
 * ```xml
 * <!-- Shape 1: the standard ONVIF Core RelayToken/LogicalState shape -->
 * <tt:Source><tt:SimpleItem Name="RelayToken" Value="Relay-1"/></tt:Source>
 * <tt:Data><tt:SimpleItem Name="LogicalState" Value="inactive"/></tt:Data>
 *
 * <!-- Shape 2: the same Index/AlarmXxxID/Level shape OnvifDigitalInputEvent
 *      uses, "AlarmOutID" instead of "AlarmInID" (per the user's own naming) -->
 * <tt:Source>
 *   <tt:SimpleItem Name="Index" Value="0"/>
 *   <tt:SimpleItem Name="AlarmOutID" Value="1"/>
 * </tt:Source>
 * <tt:Data><tt:SimpleItem Name="Level" Value="false"/></tt:Data>
 * ```
 * Shape 1's `LogicalState` is `"active"`/`"inactive"` (the standard ONVIF
 * `RelayLogicalState` enum) -- **not** the `"true"`/`"false"` convention
 * every other boolean event in this file uses, Shape 2's `Level` included.
 * `relayToken` normalizes both shapes to one join key/label-number source
 * (`RelayToken` verbatim for Shape 1, e.g. `"Relay-1"`; `AlarmOutID` for
 * Shape 2, e.g. `"1"`) -- `RTSPOverWebSocket`/`OnvifOverlay` extract a
 * trailing digit from it for the "Relay <N>" label, this file just carries
 * the normalized identifier through unparsed. Shape 1 is preferred when a
 * notification carries both `RelayToken`/`LogicalState` AND `AlarmOutID`/
 * `Level` (unobserved on any real device so far, but Shape 1's fields are
 * checked first either way).
 */
export interface OnvifRelayEvent {
  utcTime: string;
  relayToken: string;
  /** Shape 2 only (`Index`/`AlarmOutID`/`Level`) -- `undefined` for Shape 1
   *  (`RelayToken`/`LogicalState`), which carries no index of its own. */
  index?: number;
  /** Parsed to a real boolean from whichever shape matched -- `LogicalState
   *  === 'active'` for Shape 1, `Level === 'true'` for Shape 2. */
  active: boolean;
}

/**
 * Same walk shape as `parseOnvifDigitalInputEventsFromValue` above. Tries
 * Shape 1 (`RelayToken`/`LogicalState`) first, falling back to Shape 2
 * (`AlarmOutID`/`Level`) when `RelayToken`/`LogicalState` aren't both present
 * -- see `OnvifRelayEvent`'s own doc comment for both shapes. Returns every
 * matching, fully-valid event found, never throws, empty array for an
 * unrelated topic or a notification matching neither shape.
 */
export function parseOnvifRelayEventsFromValue(parsed: unknown): OnvifRelayEvent[] {
  const events: OnvifRelayEvent[] = [];
  if (typeof parsed !== 'object' || parsed === null) {
    return events;
  }
  const metadataStream = (parsed as Record<string, unknown>)['tt:MetadataStream'] as Record<string, unknown> | undefined;
  if (metadataStream === undefined || metadataStream === null) {
    return events;
  }
  for (const event of toArray(metadataStream['tt:Event'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    for (const notification of toArray(event['wsnt:NotificationMessage'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      const topic = readTopicText(notification['wsnt:Topic']);
      if (typeof topic !== 'string' || !(topic.endsWith(DEVICE_TRIGGER_RELAY_TOPIC_SUFFIX) || topic.endsWith(DEVICE_TRIGGER_RELAY_SHORT_TOPIC_SUFFIX))) {
        continue;
      }
      const message = (notification['wsnt:Message'] as Record<string, unknown> | undefined)?.['tt:Message'] as Record<string, unknown> | undefined;
      if (message === undefined || message === null) {
        continue;
      }
      const utcTime = (message['@attributes'] as Record<string, unknown> | undefined)?.UtcTime;
      if (typeof utcTime !== 'string') {
        continue;
      }
      const source = message['tt:Source'] as Record<string, unknown> | undefined;
      const data = message['tt:Data'] as Record<string, unknown> | undefined;

      const relayToken = findSimpleItemValue(source?.['tt:SimpleItem'], 'RelayToken');
      const logicalState = findSimpleItemValue(data?.['tt:SimpleItem'], 'LogicalState');
      if (relayToken !== undefined && logicalState !== undefined) {
        events.push({ utcTime, relayToken, active: logicalState === 'active' });
        continue;
      }

      const indexText = findSimpleItemValue(source?.['tt:SimpleItem'], 'Index');
      const alarmOutId = findSimpleItemValue(source?.['tt:SimpleItem'], 'AlarmOutID');
      const levelText = findSimpleItemValue(data?.['tt:SimpleItem'], 'Level');
      if (alarmOutId === undefined || levelText === undefined) {
        continue;
      }
      const index = indexText !== undefined ? Number(indexText) : NaN;
      events.push({ utcTime, relayToken: alarmOutId, index: Number.isFinite(index) ? index : undefined, active: levelText === 'true' });
    }
  }
  return events;
}

/**
 * Parses `MetaDataParser`'s already-produced JSON string into typed
 * `OnvifRelayEvent`s. Returns an empty array (never throws), same
 * not-an-error contract as every other parser in this file. Prefer
 * `parseOnvifRelayEventsFromValue` when the caller already has the parsed
 * value.
 */
export function parseOnvifRelayEvents(json: string): OnvifRelayEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  return parseOnvifRelayEventsFromValue(parsed);
}

/**
 * `tns1:AudioSource/tnssamsung:AudioDetection` (REQ-PLY-142, requested
 * directly by the user, found batched alongside Digital Input/Relay/Motion
 * Detection/Early Fire Detection in a real initial-connect `onmeta` dump):
 * ```xml
 * <tt:Source>
 *   <tt:SimpleItem Name="AudioSourceToken" Value="AudioSource-0"/>
 * </tt:Source>
 * <tt:Data>
 *   <tt:SimpleItem Name="Audio" Value="false"/>
 *   <tt:SimpleItem Name="State" Value="false"/>
 * </tt:Data>
 * ```
 * Unlike every other event in this file, `tt:Data` here carries *two*
 * `"true"`/`"false"` fields, `Audio` and `State` -- both `"false"` in the one
 * real capture seen so far, so which one is authoritative (or whether they
 * always agree) is unverified. `active` is read from `State`, matching this
 * file's own established convention for the primary on/off field name
 * (`VideoSource/MotionAlarm`, `RuleEngine/Detection/TemperatureDifference`,
 * `RuleEngine/Detection/EarlyFireDetection` all use `State` as their
 * canonical active/inactive field) -- `Audio` is parsed too but not used to
 * decide `active`; adjust if a real capture where the two fields disagree
 * disproves this choice.
 */
export interface OnvifAudioDetectionEvent {
  utcTime: string;
  audioSourceToken?: string;
  /** `tt:Data`'s `Audio` `tt:SimpleItem` -- captured for completeness, not
   *  used to decide `active` (see this type's own doc comment). */
  audio?: boolean;
  /** `tt:Data`'s `State` `tt:SimpleItem` -- this file's canonical
   *  active/inactive field, see this type's own doc comment. */
  active: boolean;
}

/**
 * Same walk shape as `parseOnvifDigitalInputEventsFromValue`/
 * `parseOnvifRelayEventsFromValue` above, reading `AudioSourceToken` off
 * `tt:Source` and `Audio`/`State` off `tt:Data`. Returns every matching,
 * fully-valid event found, never throws, empty array for an unrelated topic
 * or missing `State`.
 */
export function parseOnvifAudioDetectionEventsFromValue(parsed: unknown): OnvifAudioDetectionEvent[] {
  const events: OnvifAudioDetectionEvent[] = [];
  if (typeof parsed !== 'object' || parsed === null) {
    return events;
  }
  const metadataStream = (parsed as Record<string, unknown>)['tt:MetadataStream'] as Record<string, unknown> | undefined;
  if (metadataStream === undefined || metadataStream === null) {
    return events;
  }
  for (const event of toArray(metadataStream['tt:Event'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    for (const notification of toArray(event['wsnt:NotificationMessage'] as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      const topic = readTopicText(notification['wsnt:Topic']);
      if (typeof topic !== 'string' || !topic.endsWith(AUDIO_SOURCE_AUDIO_DETECTION_TOPIC_SUFFIX)) {
        continue;
      }
      const message = (notification['wsnt:Message'] as Record<string, unknown> | undefined)?.['tt:Message'] as Record<string, unknown> | undefined;
      if (message === undefined || message === null) {
        continue;
      }
      const utcTime = (message['@attributes'] as Record<string, unknown> | undefined)?.UtcTime;
      if (typeof utcTime !== 'string') {
        continue;
      }
      const source = message['tt:Source'] as Record<string, unknown> | undefined;
      const data = message['tt:Data'] as Record<string, unknown> | undefined;
      const audioSourceToken = findSimpleItemValue(source?.['tt:SimpleItem'], 'AudioSourceToken');
      const audioText = findSimpleItemValue(data?.['tt:SimpleItem'], 'Audio');
      const stateText = findSimpleItemValue(data?.['tt:SimpleItem'], 'State');
      if (stateText === undefined) {
        continue;
      }
      events.push({ utcTime, audioSourceToken, audio: audioText !== undefined ? audioText === 'true' : undefined, active: stateText === 'true' });
    }
  }
  return events;
}

/**
 * Parses `MetaDataParser`'s already-produced JSON string into typed
 * `OnvifAudioDetectionEvent`s. Returns an empty array (never throws), same
 * not-an-error contract as every other parser in this file. Prefer
 * `parseOnvifAudioDetectionEventsFromValue` when the caller already has the
 * parsed value.
 */
export function parseOnvifAudioDetectionEvents(json: string): OnvifAudioDetectionEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  return parseOnvifAudioDetectionEventsFromValue(parsed);
}
