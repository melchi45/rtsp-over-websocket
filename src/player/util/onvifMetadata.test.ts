import { describe, expect, it } from 'vitest';
import { XMLParser } from 'fast-xml-parser';
import {
  parseOnvifVideoAnalyticsFrame,
  parseOnvifVideoAnalyticsFrameFromValue,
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
  parseOnvifAudioDetectionEventsFromValue
} from './onvifMetadata';

// Same fast-xml-parser configuration MetaDataParser.ts uses in production --
// kept in sync deliberately (not imported from there) so this test exercises
// the exact JSON shape onvifMetadata.ts must handle, independent of that
// module's own internals.
const xmlParser = new XMLParser({
  attributeNamePrefix: '',
  attributesGroupName: '@attributes',
  textNodeName: 'value',
  ignoreAttributes: false,
  removeNSPrefix: false,
  allowBooleanAttributes: true,
  parseTagValue: true,
  parseAttributeValue: false,
  htmlEntities: true
});

function toJson(xml: string): string {
  return JSON.stringify(xmlParser.parse(xml));
}

const ONE_OBJECT_WITH_TRANSFORMATION_XML = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream
    xmlns:tt="http://www.onvif.org/ver10/schema"
    xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2">
    <tt:VideoAnalytics>
        <tt:Frame UtcTime="2026-09-04T01:53:30.158Z" VideoSourceToken="VideoSourceToken-0">
            <tt:Transformation>
                <tt:Translate x="0" y="0"/>
                <tt:Scale x="1" y="1"/>
            </tt:Transformation>
            <tt:Object ObjectId="0">
                <tt:Appearance>
                    <tt:Shape>
                        <tt:BoundingBox left="0.0" top="0.0" right="1511.0" bottom="1535.0"/>
                        <tt:CenterOfGravity x="755.5" y="767.5"/>
                    </tt:Shape>
                    <tt:Class>
                        <tt:ClassCandidate>
                            <tt:Type>Other</tt:Type>
                            <tt:Likelihood>0.55</tt:Likelihood>
                        </tt:ClassCandidate>
                    </tt:Class>
                </tt:Appearance>
            </tt:Object>
        </tt:Frame>
    </tt:VideoAnalytics>
</tt:MetadataStream>`;

// Verbatim capture from a real live Wisenet/Samsung camera (2048x1536 MJPEG
// profile), reported live as producing no visible bounding box -- see
// MEMORY.md. Locks in both the Transformation fix (parseBoundingBox) and
// (since REQ-PLY-121's reversal, requested directly by the user with two
// real Early Fire Detection captures as proof) parsing the vendor's
// non-standard bare `<tt:Type Likelihood="...">` sibling under `tt:Class` as
// its own class candidate, ahead of the generic `Other` `ClassCandidate` --
// see `parseClassCandidates`'s doc comment.
const REAL_DEVICE_CAPTURE_XML = `<?xml version="1.0"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry"
    xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics"
    xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface"
    xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
    <tt:VideoAnalytics>
        <tt:Frame UtcTime="2026-09-04T04:06:07.109Z" VideoSourceToken="VideoSourceToken-0">
            <tt:Transformation>
                <tt:Translate x="-1.0" y="1.0"/>
                <tt:Scale x="0.000977" y="-0.001302"/>
            </tt:Transformation>
            <tt:Object ObjectId="0">
                <tt:Appearance>
                    <tt:Shape>
                        <tt:BoundingBox left="0.0" top="0.0" right="1455.0" bottom="1535.0"/>
                        <tt:CenterOfGravity x="727.5" y="767.5"/>
                    </tt:Shape>
                    <tt:Class>
                        <tt:ClassCandidate>
                            <tt:Type>Other</tt:Type>
                            <tt:Likelihood>0.55</tt:Likelihood>
                        </tt:ClassCandidate>
                        <tt:Type Likelihood="0.55">Fire</tt:Type>
                    </tt:Class>
                </tt:Appearance>
            </tt:Object>
        </tt:Frame>
    </tt:VideoAnalytics>
</tt:MetadataStream>`;

const NO_TRANSFORMATION_MULTI_OBJECT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema">
    <tt:VideoAnalytics>
        <tt:Frame UtcTime="2026-09-04T02:00:00.000Z">
            <tt:Object ObjectId="1">
                <tt:Appearance>
                    <tt:Shape>
                        <tt:BoundingBox left="10.0" top="20.0" right="30.0" bottom="40.0"/>
                    </tt:Shape>
                    <tt:Class>
                        <tt:ClassCandidate>
                            <tt:Type>Human</tt:Type>
                            <tt:Likelihood>0.91</tt:Likelihood>
                        </tt:ClassCandidate>
                        <tt:ClassCandidate>
                            <tt:Type>Other</tt:Type>
                            <tt:Likelihood>0.09</tt:Likelihood>
                        </tt:ClassCandidate>
                    </tt:Class>
                </tt:Appearance>
            </tt:Object>
            <tt:Object ObjectId="2">
                <tt:Appearance>
                    <tt:Class>
                        <tt:ClassCandidate>
                            <tt:Type>Vehicle</tt:Type>
                            <tt:Likelihood>0.77</tt:Likelihood>
                        </tt:ClassCandidate>
                    </tt:Class>
                </tt:Appearance>
            </tt:Object>
        </tt:Frame>
    </tt:VideoAnalytics>
</tt:MetadataStream>`;

describe('parseOnvifVideoAnalyticsFrame', () => {
  it('parses a real single-object ONVIF sample with an identity Transformation', () => {
    const frame = parseOnvifVideoAnalyticsFrame(toJson(ONE_OBJECT_WITH_TRANSFORMATION_XML));

    expect(frame).not.toBeNull();
    expect(frame?.utcTime).toBe('2026-09-04T01:53:30.158Z');
    expect(frame?.videoSourceToken).toBe('VideoSourceToken-0');
    expect(frame?.objects).toHaveLength(1);

    const object = frame!.objects[0];
    expect(object.objectId).toBe('0');
    // Shape coordinates are read directly, unaffected by Transformation.
    expect(object.boundingBox).toEqual({ left: 0, top: 0, right: 1511, bottom: 1535 });
    expect(object.centerOfGravity).toEqual({ x: 755.5, y: 767.5 });
    expect(object.classCandidates).toEqual([{ type: 'Other', likelihood: 0.55 }]);
  });

  it('ignores a non-identity Transformation -- BoundingBox/CenterOfGravity pass through as-is', () => {
    // Exact Translate/Scale values captured from a real Wisenet/Samsung
    // camera (2048x1536) -- see onvifMetadata.ts's parseBoundingBox doc
    // comment and MEMORY.md: this Transformation is a pixel-to-normalized
    // ONVIF-compliance recipe (scaleX/scaleY ~= 2/width, ~= -2/height), not
    // something to apply to already-pixel Shape data. An earlier version of
    // this parser *did* apply it (inverse-divided), which blew these exact
    // numbers up into coordinates far outside the video frame and silently
    // broke the overlay on real hardware despite every synthetic test (this
    // one included, before this fix) passing.
    const xml = ONE_OBJECT_WITH_TRANSFORMATION_XML.replace(
      '<tt:Translate x="0" y="0"/>\n                <tt:Scale x="1" y="1"/>',
      '<tt:Translate x="-1.0" y="1.0"/>\n                <tt:Scale x="0.000977" y="-0.001302"/>'
    );
    const frame = parseOnvifVideoAnalyticsFrame(toJson(xml));

    expect(frame!.objects[0].boundingBox).toEqual({ left: 0, top: 0, right: 1511, bottom: 1535 });
    expect(frame!.objects[0].centerOfGravity).toEqual({ x: 755.5, y: 767.5 });
  });

  it('normalizes multiple tt:Object / tt:ClassCandidate entries into arrays', () => {
    const frame = parseOnvifVideoAnalyticsFrame(toJson(NO_TRANSFORMATION_MULTI_OBJECT_XML));

    expect(frame?.objects).toHaveLength(2);
    expect(frame?.objects[0].objectId).toBe('1');
    expect(frame?.objects[0].classCandidates).toEqual([
      { type: 'Human', likelihood: 0.91 },
      { type: 'Other', likelihood: 0.09 }
    ]);
    // No Transformation in this sample -- coordinates pass through as-is.
    expect(frame?.objects[0].boundingBox).toEqual({ left: 10, top: 20, right: 30, bottom: 40 });

    // Second object has no Shape at all -- boundingBox/centerOfGravity stay
    // undefined, classCandidates still populate.
    expect(frame?.objects[1].objectId).toBe('2');
    expect(frame?.objects[1].boundingBox).toBeUndefined();
    expect(frame?.objects[1].centerOfGravity).toBeUndefined();
    expect(frame?.objects[1].classCandidates).toEqual([{ type: 'Vehicle', likelihood: 0.77 }]);
  });

  it('parses the real device capture (2048x1536 Wisenet/Samsung camera) with a pixel-space BoundingBox that must survive its Transformation unchanged', () => {
    const frame = parseOnvifVideoAnalyticsFrame(toJson(REAL_DEVICE_CAPTURE_XML));

    expect(frame).not.toBeNull();
    expect(frame?.objects).toHaveLength(1);
    const object = frame!.objects[0];
    // Within the live 2048x1536 frame -- not the ~1,490,286 / ~-1,178,187
    // garbage the pre-fix inverse-Transformation formula produced for these
    // exact numbers (which also made the SVG <rect> height negative, so
    // browsers silently refused to render it at all).
    expect(object.boundingBox).toEqual({ left: 0, top: 0, right: 1455, bottom: 1535 });
    expect(object.centerOfGravity).toEqual({ x: 727.5, y: 767.5 });
    // Confirmed against ONVIF's own published metadatastream.xsd: the bare
    // `<tt:Type Likelihood="0.55">Fire</tt:Type>` element is the current,
    // non-deprecated classification field (`StringLikelihood`); the sibling
    // `ClassCandidate` (`Other` at the same Likelihood) is explicitly marked
    // `<!-- Deprecated -->` in the schema itself. `parseClassCandidates()`
    // therefore returns ONLY the `Type` entries when present, not a merge --
    // the deprecated `Other` candidate is dropped entirely, not just
    // outranked. See parseClassCandidates's own doc comment.
    expect(object.classCandidates).toEqual([{ type: 'Fire', likelihood: 0.55 }]);
  });

  it('parses a second real device capture (near-full-frame Fire detection) confirming the same Transformation/pixel-space behavior', () => {
    // Verbatim second real capture, provided directly by the user (2026-09-16T07:23:17.901Z),
    // proving REQ-PLY-112's finding at 68 above generalizes: same camera
    // (2048x1536), a different BoundingBox (near the full frame this time,
    // left=0 top=0 right=2047 bottom=1535) and the exact same Transformation
    // values (Translate -1/1, Scale 0.000977/-0.001302 -- the standard
    // pixel-to-normalized recipe for this resolution: 2/2048≈0.000977,
    // 2/1536≈0.001302). CenterOfGravity (1023.5, 767.5) is again exactly the
    // BoundingBox's own midpoint, reconfirming both are already the same
    // untransformed pixel-space coordinates.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:VideoAnalytics>
  <tt:Frame UtcTime="2026-09-16T07:23:17.901Z" VideoSourceToken="VideoSourceToken-0">
    <tt:Transformation>
      <tt:Translate x="-1.0" y="1.0"/>
      <tt:Scale x="0.000977" y="-0.001302"/>
    </tt:Transformation>
    <tt:Object ObjectId="0">
      <tt:Appearance>
        <tt:Shape>
          <tt:BoundingBox left="0.0" top="0.0" right="2047.0" bottom="1535.0"/>
          <tt:CenterOfGravity x="1023.5" y="767.5"/>
        </tt:Shape>
        <tt:Class>
          <tt:ClassCandidate>
            <tt:Type>Other</tt:Type>
            <tt:Likelihood>0.55</tt:Likelihood>
          </tt:ClassCandidate>
          <tt:Type Likelihood="0.55">Fire</tt:Type>
        </tt:Class>
      </tt:Appearance>
    </tt:Object>
  </tt:Frame>
</tt:VideoAnalytics>
</tt:MetadataStream>`;
    const frame = parseOnvifVideoAnalyticsFrame(toJson(xml));

    expect(frame).not.toBeNull();
    expect(frame?.utcTime).toBe('2026-09-16T07:23:17.901Z');
    expect(frame?.objects[0].boundingBox).toEqual({ left: 0, top: 0, right: 2047, bottom: 1535 });
    expect(frame?.objects[0].centerOfGravity).toEqual({ x: 1023.5, y: 767.5 });
    expect(frame?.objects[0].classCandidates).toEqual([{ type: 'Fire', likelihood: 0.55 }]);
  });

  it('parses multiple sibling tt:Type (StringLikelihood) entries under one tt:Class -- schema allows maxOccurs="unbounded", not just one', () => {
    // Real gap found while verifying against ONVIF's own metadatastream.xsd:
    // an earlier version of parseClassCandidates() read `classDescriptor['tt:Type']`
    // as a single object, which silently returned zero candidates the moment
    // a device reported more than one Type element (fast-xml-parser only
    // produces an array for a *repeated* element) -- e.g. a device reporting
    // both Fire and Smoke on the same object simultaneously.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema">
    <tt:VideoAnalytics>
        <tt:Frame UtcTime="2026-09-15T00:00:00.000Z">
            <tt:Object ObjectId="0">
                <tt:Appearance>
                    <tt:Class>
                        <tt:Type Likelihood="0.62">Fire</tt:Type>
                        <tt:Type Likelihood="0.31">Smoke</tt:Type>
                    </tt:Class>
                </tt:Appearance>
            </tt:Object>
        </tt:Frame>
    </tt:VideoAnalytics>
</tt:MetadataStream>`;
    const frame = parseOnvifVideoAnalyticsFrame(toJson(xml));

    expect(frame?.objects[0].classCandidates).toEqual([
      { type: 'Fire', likelihood: 0.62 },
      { type: 'Smoke', likelihood: 0.31 }
    ]);
  });

  it('returns null for JSON that is not a VideoAnalytics Frame', () => {
    expect(parseOnvifVideoAnalyticsFrame(JSON.stringify({ 'tt:MetadataStream': {} }))).toBeNull();
    expect(parseOnvifVideoAnalyticsFrame(JSON.stringify({ notOnvifAtAll: true }))).toBeNull();
  });

  it('returns null (does not throw) for malformed JSON', () => {
    expect(parseOnvifVideoAnalyticsFrame('{not valid json')).toBeNull();
  });
});

describe('parseOnvifVideoAnalyticsFrameFromValue', () => {
  // RTSPOverWebSocket now calls this directly with MetaDataParser's
  // pre-stringify parsed object (ParsedMetaData.jsonValue) instead of
  // JSON.parse()-ing meta.json straight back out of the string that same
  // object was just JSON.stringify()'d into on every metadata frame -- see
  // docs/player/10-onvif-metadata-overlay.md's History. Locks in that both
  // entry points agree on the same result for the same underlying data.
  it('produces the same result as parseOnvifVideoAnalyticsFrame(JSON.stringify(value))', () => {
    const value = xmlParser.parse(ONE_OBJECT_WITH_TRANSFORMATION_XML);

    const fromValue = parseOnvifVideoAnalyticsFrameFromValue(value);
    const fromString = parseOnvifVideoAnalyticsFrame(JSON.stringify(value));

    expect(fromValue).toEqual(fromString);
    expect(fromValue?.objects[0].boundingBox).toEqual({ left: 0, top: 0, right: 1511, bottom: 1535 });
  });

  it('returns null for a non-object value without throwing', () => {
    expect(parseOnvifVideoAnalyticsFrameFromValue(null)).toBeNull();
    expect(parseOnvifVideoAnalyticsFrameFromValue('not an object')).toBeNull();
    expect(parseOnvifVideoAnalyticsFrameFromValue(undefined)).toBeNull();
  });
});

// Verbatim captures from a real device, requested directly by the user as
// proof that Motion Detection arrives as two genuinely different ONVIF Event
// shapes -- see OnvifMotionDetectionEvent's own doc comment.
const TNSSAMSUNG_MOTION_DETECTION_ACTIVE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:VideoAnalytics/tnssamsung:MotionDetection</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-15T07:41:10.964Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="VideoSource" Value="VideoSourceToken-1"/>
        </tt:Source>
        <tt:Key>
          <tt:SimpleItemDescription Name="Window" Value="0"/>
        </tt:Key>
        <tt:Data>
          <tt:SimpleItem Name="Motion" Value="1"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;

const VIDEO_SOURCE_MOTION_ALARM_ACTIVE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:VideoSource/MotionAlarm</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-15T07:41:10.964Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="Source" Value="VideoSourceToken-1"/>
        </tt:Source>
        <tt:Key>
          <tt:SimpleItemDescription Name="Window" Value="2"/>
        </tt:Key>
        <tt:Data>
          <tt:SimpleItem Name="State" Value="true"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;

describe('parseOnvifMotionDetectionEvents', () => {
  it('parses the vendor tnssamsung:MotionDetection topic (Motion="1" SimpleItem) as active', () => {
    const events = parseOnvifMotionDetectionEvents(toJson(TNSSAMSUNG_MOTION_DETECTION_ACTIVE_XML));

    expect(events).toEqual([{ utcTime: '2026-09-15T07:41:10.964Z', videoSourceToken: 'VideoSourceToken-1', windowIndex: 0, active: true }]);
  });

  it('parses the standard VideoSource/MotionAlarm topic (State="true" SimpleItem) as active', () => {
    const events = parseOnvifMotionDetectionEvents(toJson(VIDEO_SOURCE_MOTION_ALARM_ACTIVE_XML));

    expect(events).toEqual([{ utcTime: '2026-09-15T07:41:10.964Z', videoSourceToken: 'VideoSourceToken-1', windowIndex: 2, active: true }]);
  });

  it('parses Motion="0"/State="false" as inactive', () => {
    const motionInactiveXml = TNSSAMSUNG_MOTION_DETECTION_ACTIVE_XML.replace('Name="Motion" Value="1"', 'Name="Motion" Value="0"');
    const stateInactiveXml = VIDEO_SOURCE_MOTION_ALARM_ACTIVE_XML.replace('Name="State" Value="true"', 'Name="State" Value="false"');

    expect(parseOnvifMotionDetectionEvents(toJson(motionInactiveXml))[0].active).toBe(false);
    expect(parseOnvifMotionDetectionEvents(toJson(stateInactiveXml))[0].active).toBe(false);
  });

  it('returns an empty array for an unrelated topic or malformed JSON', () => {
    expect(parseOnvifMotionDetectionEvents(toJson(NO_TRANSFORMATION_MULTI_OBJECT_XML))).toEqual([]);
    expect(parseOnvifMotionDetectionEvents('{not valid json')).toEqual([]);
  });

  // REQ-PLY-139, real bug fix reported directly by the user with two
  // verbatim real-device captures: unlike every active-condition capture
  // seen so far, a real inactive-condition event omits tt:Key entirely (no
  // Window index at all) on BOTH topic shapes -- confirmed live, not a
  // synthetic edge case.
  it('parses a real inactive-condition capture with no tt:Key as windowIndex: undefined, active: false', () => {
    const motionInactiveNoKeyXml = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:VideoAnalytics/tnssamsung:MotionDetection</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T06:49:04.038Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="VideoSource" Value="VideoSourceToken-0"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="Motion" Value="0"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;
    const stateInactiveNoKeyXml = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:VideoSource/MotionAlarm</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T06:49:04.038Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="Source" Value="VideoSourceToken-0"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="State" Value="false"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;

    expect(parseOnvifMotionDetectionEvents(toJson(motionInactiveNoKeyXml))).toEqual([
      { utcTime: '2026-09-16T06:49:04.038Z', videoSourceToken: 'VideoSourceToken-0', windowIndex: undefined, active: false }
    ]);
    expect(parseOnvifMotionDetectionEvents(toJson(stateInactiveNoKeyXml))).toEqual([
      { utcTime: '2026-09-16T06:49:04.038Z', videoSourceToken: 'VideoSourceToken-0', windowIndex: undefined, active: false }
    ]);
  });

  // Follow-up question from the user, confirmed via a separate real capture:
  // unlike the tt:Key-less case above, a device CAN also send an
  // inactive-condition event WITH tt:Key/Window present (both topic shapes,
  // Window="2" and Window="5" seen in the same capture) -- this is the
  // ordinary per-window case REQ-PLY-131's own merge logic already handled
  // correctly (`.delete(windowIndex)`, not the REQ-PLY-139 "clear everything"
  // fallback, which only applies when windowIndex is absent).
  it('parses an inactive-condition event that DOES include tt:Key/Window, keeping that specific windowIndex', () => {
    const motionInactiveWithKeyXml = TNSSAMSUNG_MOTION_DETECTION_ACTIVE_XML.replace('Name="Motion" Value="1"', 'Name="Motion" Value="0"').replace(
      'Name="Window" Value="0"',
      'Name="Window" Value="2"'
    );
    const stateInactiveWithKeyXml = VIDEO_SOURCE_MOTION_ALARM_ACTIVE_XML.replace('Name="State" Value="true"', 'Name="State" Value="false"').replace(
      'Name="Window" Value="2"',
      'Name="Window" Value="5"'
    );

    expect(parseOnvifMotionDetectionEvents(toJson(motionInactiveWithKeyXml))[0]).toMatchObject({ windowIndex: 2, active: false });
    expect(parseOnvifMotionDetectionEvents(toJson(stateInactiveWithKeyXml))[0]).toMatchObject({ windowIndex: 5, active: false });
  });
});

describe('parseOnvifMotionDetectionEventsFromValue', () => {
  it('produces the same result as parseOnvifMotionDetectionEvents(JSON.stringify(value))', () => {
    const value = xmlParser.parse(TNSSAMSUNG_MOTION_DETECTION_ACTIVE_XML);

    expect(parseOnvifMotionDetectionEventsFromValue(value)).toEqual(parseOnvifMotionDetectionEvents(JSON.stringify(value)));
  });

  it('returns an empty array for a non-object value without throwing', () => {
    expect(parseOnvifMotionDetectionEventsFromValue(null)).toEqual([]);
    expect(parseOnvifMotionDetectionEventsFromValue('not an object')).toEqual([]);
    expect(parseOnvifMotionDetectionEventsFromValue(undefined)).toEqual([]);
  });
});

// Verbatim capture from a real device, provided directly by the user as proof
// for REQ-PLY-134's Box Temperature Detection ROI overlay -- note "Areaname"
// (lowercase "n"), a different wire casing from ttr:BoxTemperatureReading's
// own "AreaName" attribute elsewhere in this file.
const TEMPERATURE_ALARM_ACTIVE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:RuleEngine/Radiometry/TemperatureAlarm</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-15T11:51:50.516Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="VideoSource" Value="VideoSourceToken-1"/>
          <tt:SimpleItem Name="VideoAnalyticsConfigurationToken" Value="VideoAnalyticsConfigToken-1"/>
          <tt:SimpleItem Name="Areaname" Value="B"/>
          <tt:SimpleItem Name="RuleName" Value="TemperatureDetection-B"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="AlarmActive" Value="true"/>
          <tt:SimpleItem Name="TimeStamp" Value="2026-09-15T11:51:50.516Z"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;

// Second verbatim capture, confirmed directly by the user as real device
// output (not a synthetic AlarmActive="true"->"false" string substitution) --
// proves this event is genuinely bidirectional, unlike REQ-PLY-133's
// Temperature Difference `State` (which turned out to be one-shot-`true`-only
// on real hardware, requiring a blink+auto-expiry redesign). See
// onvifMetadata.ts's OnvifTemperatureAlarmEvent doc comment.
const TEMPERATURE_ALARM_INACTIVE_XML = TEMPERATURE_ALARM_ACTIVE_XML.replace('Name="AlarmActive" Value="true"', 'Name="AlarmActive" Value="false"');

describe('parseOnvifTemperatureAlarmEvents', () => {
  it('parses the real device capture (AlarmActive="true")', () => {
    const events = parseOnvifTemperatureAlarmEvents(toJson(TEMPERATURE_ALARM_ACTIVE_XML));

    expect(events).toEqual([
      {
        utcTime: '2026-09-15T11:51:50.516Z',
        videoSourceToken: 'VideoSourceToken-1',
        areaName: 'B',
        ruleName: 'TemperatureDetection-B',
        alarmActive: true
      }
    ]);
  });

  it('parses the real device capture (AlarmActive="false") as alarmActive: false', () => {
    const events = parseOnvifTemperatureAlarmEvents(toJson(TEMPERATURE_ALARM_INACTIVE_XML));

    expect(events).toEqual([
      {
        utcTime: '2026-09-15T11:51:50.516Z',
        videoSourceToken: 'VideoSourceToken-1',
        areaName: 'B',
        ruleName: 'TemperatureDetection-B',
        alarmActive: false
      }
    ]);
  });

  it('returns an empty array for an unrelated topic or malformed JSON', () => {
    expect(parseOnvifTemperatureAlarmEvents(toJson(NO_TRANSFORMATION_MULTI_OBJECT_XML))).toEqual([]);
    expect(parseOnvifTemperatureAlarmEvents('{not valid json')).toEqual([]);
  });
});

describe('parseOnvifTemperatureAlarmEventsFromValue', () => {
  it('produces the same result as parseOnvifTemperatureAlarmEvents(JSON.stringify(value))', () => {
    const value = xmlParser.parse(TEMPERATURE_ALARM_ACTIVE_XML);

    expect(parseOnvifTemperatureAlarmEventsFromValue(value)).toEqual(parseOnvifTemperatureAlarmEvents(JSON.stringify(value)));
  });

  it('returns an empty array for a non-object value without throwing', () => {
    expect(parseOnvifTemperatureAlarmEventsFromValue(null)).toEqual([]);
    expect(parseOnvifTemperatureAlarmEventsFromValue('not an object')).toEqual([]);
    expect(parseOnvifTemperatureAlarmEventsFromValue(undefined)).toEqual([]);
  });
});

// Verbatim captures from a real device, provided directly by the user as
// proof for REQ-PLY-141's "Fire Detection" bottom-label row -- two separate
// rules ("F"/"G") both reporting State="false" in the same batch.
const EARLY_FIRE_DETECTION_RULE_F_INACTIVE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:RuleEngine/Detection/EarlyFireDetection</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T07:33:14.888Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="VideoSourceToken" Value="VideoSourceToken-0"/>
          <tt:SimpleItem Name="RuleName" Value="F"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="State" Value="false"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;

const EARLY_FIRE_DETECTION_RULE_G_INACTIVE_XML = EARLY_FIRE_DETECTION_RULE_F_INACTIVE_XML.replace('Value="F"', 'Value="G"').replace('07:33:14.888Z', '07:33:14.889Z');

const EARLY_FIRE_DETECTION_RULE_F_ACTIVE_XML = EARLY_FIRE_DETECTION_RULE_F_INACTIVE_XML.replace('Name="State" Value="false"', 'Name="State" Value="true"');

describe('parseOnvifEarlyFireDetectionEvents', () => {
  it('parses the real device capture (RuleName="F", State="false")', () => {
    const events = parseOnvifEarlyFireDetectionEvents(toJson(EARLY_FIRE_DETECTION_RULE_F_INACTIVE_XML));

    expect(events).toEqual([{ utcTime: '2026-09-16T07:33:14.888Z', videoSourceToken: 'VideoSourceToken-0', ruleName: 'F', active: false }]);
  });

  it('parses the real device capture (RuleName="G", State="false")', () => {
    const events = parseOnvifEarlyFireDetectionEvents(toJson(EARLY_FIRE_DETECTION_RULE_G_INACTIVE_XML));

    expect(events).toEqual([{ utcTime: '2026-09-16T07:33:14.889Z', videoSourceToken: 'VideoSourceToken-0', ruleName: 'G', active: false }]);
  });

  it('parses State="true" as active: true', () => {
    const events = parseOnvifEarlyFireDetectionEvents(toJson(EARLY_FIRE_DETECTION_RULE_F_ACTIVE_XML));

    expect(events[0].active).toBe(true);
  });

  it('returns an empty array for an unrelated topic or malformed JSON', () => {
    expect(parseOnvifEarlyFireDetectionEvents(toJson(NO_TRANSFORMATION_MULTI_OBJECT_XML))).toEqual([]);
    expect(parseOnvifEarlyFireDetectionEvents('{not valid json')).toEqual([]);
  });
});

describe('parseOnvifEarlyFireDetectionEventsFromValue', () => {
  it('produces the same result as parseOnvifEarlyFireDetectionEvents(JSON.stringify(value))', () => {
    const value = xmlParser.parse(EARLY_FIRE_DETECTION_RULE_F_INACTIVE_XML);

    expect(parseOnvifEarlyFireDetectionEventsFromValue(value)).toEqual(parseOnvifEarlyFireDetectionEvents(JSON.stringify(value)));
  });

  it('returns an empty array for a non-object value without throwing', () => {
    expect(parseOnvifEarlyFireDetectionEventsFromValue(null)).toEqual([]);
    expect(parseOnvifEarlyFireDetectionEventsFromValue('not an object')).toEqual([]);
    expect(parseOnvifEarlyFireDetectionEventsFromValue(undefined)).toEqual([]);
  });
});

// Verbatim capture from a real device, provided directly by the user as part
// of a batched initial-connect onmeta dump (REQ-PLY-142).
const DIGITAL_INPUT_INACTIVE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:Device/tns1:Trigger/tnssamsung:DigitalInput</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T08:04:00.247Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="Index" Value="0"/>
          <tt:SimpleItem Name="AlarmInID" Value="1"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="Level" Value="false"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;

describe('parseOnvifDigitalInputEvents', () => {
  it('parses the real device capture (Index="0", AlarmInID="1", Level="false")', () => {
    const events = parseOnvifDigitalInputEvents(toJson(DIGITAL_INPUT_INACTIVE_XML));

    expect(events).toEqual([{ utcTime: '2026-09-16T08:04:00.247Z', index: 0, alarmInId: '1', active: false }]);
  });

  it('parses Level="true" as active: true', () => {
    const xml = DIGITAL_INPUT_INACTIVE_XML.replace('Name="Level" Value="false"', 'Name="Level" Value="true"');

    expect(parseOnvifDigitalInputEvents(toJson(xml))[0].active).toBe(true);
  });

  it('returns an empty array for an unrelated topic or malformed JSON', () => {
    expect(parseOnvifDigitalInputEvents(toJson(NO_TRANSFORMATION_MULTI_OBJECT_XML))).toEqual([]);
    expect(parseOnvifDigitalInputEvents('{not valid json')).toEqual([]);
  });

  // REQ-PLY-143, confirmed by the user: the shorter topic form (no "tns1:"
  // embedded before "Trigger") also arrives on real hardware.
  it('also matches the shorter "Device/Trigger/DigitalInput" topic form (no embedded tns1: before Trigger)', () => {
    const xml = DIGITAL_INPUT_INACTIVE_XML.replace(
      'tns1:Device/tns1:Trigger/tnssamsung:DigitalInput',
      'tns1:Device/Trigger/DigitalInput'
    );

    expect(parseOnvifDigitalInputEvents(toJson(xml))).toEqual([{ utcTime: '2026-09-16T08:04:00.247Z', index: 0, alarmInId: '1', active: false }]);
  });
});

describe('parseOnvifDigitalInputEventsFromValue', () => {
  it('produces the same result as parseOnvifDigitalInputEvents(JSON.stringify(value))', () => {
    const value = xmlParser.parse(DIGITAL_INPUT_INACTIVE_XML);

    expect(parseOnvifDigitalInputEventsFromValue(value)).toEqual(parseOnvifDigitalInputEvents(JSON.stringify(value)));
  });

  it('returns an empty array for a non-object value without throwing', () => {
    expect(parseOnvifDigitalInputEventsFromValue(null)).toEqual([]);
    expect(parseOnvifDigitalInputEventsFromValue('not an object')).toEqual([]);
    expect(parseOnvifDigitalInputEventsFromValue(undefined)).toEqual([]);
  });
});

// Verbatim capture from a real device, provided directly by the user as part
// of the same batched initial-connect onmeta dump (REQ-PLY-142). Note
// LogicalState uses "active"/"inactive", not "true"/"false".
const RELAY_INACTIVE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:Device/tns1:Trigger/tns1:Relay</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-14T13:34:05.004Z" PropertyOperation="Initialized">
        <tt:Source>
          <tt:SimpleItem Name="RelayToken" Value="Relay-1"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="LogicalState" Value="inactive"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;

// Second verbatim capture, confirmed directly by the user as real device
// output (not a synthetic "inactive"->"active" string substitution) -- same
// RelayToken, LogicalState="active" this time, proving Shape 1 is genuinely
// bidirectional on real hardware, same as REQ-PLY-134's TemperatureAlarm.
const RELAY_ACTIVE_XML = RELAY_INACTIVE_XML.replace('Name="LogicalState" Value="inactive"', 'Name="LogicalState" Value="active"').replace(
  '2026-09-14T13:34:05.004Z',
  '2026-09-16T11:52:13.566Z'
);

describe('parseOnvifRelayEvents', () => {
  it('parses the real device capture (RelayToken="Relay-1", LogicalState="inactive")', () => {
    const events = parseOnvifRelayEvents(toJson(RELAY_INACTIVE_XML));

    expect(events).toEqual([{ utcTime: '2026-09-14T13:34:05.004Z', relayToken: 'Relay-1', active: false }]);
  });

  it('parses the real device capture (RelayToken="Relay-1", LogicalState="active")', () => {
    const events = parseOnvifRelayEvents(toJson(RELAY_ACTIVE_XML));

    expect(events).toEqual([{ utcTime: '2026-09-16T11:52:13.566Z', relayToken: 'Relay-1', active: true }]);
  });

  it('returns an empty array for an unrelated topic or malformed JSON', () => {
    expect(parseOnvifRelayEvents(toJson(NO_TRANSFORMATION_MULTI_OBJECT_XML))).toEqual([]);
    expect(parseOnvifRelayEvents('{not valid json')).toEqual([]);
  });

  // REQ-PLY-143, confirmed by the user: the shorter topic form also arrives
  // on real hardware, same as Digital Input.
  it('also matches the shorter "Device/Trigger/Relay" topic form (no embedded tns1: before Trigger)', () => {
    const xml = RELAY_INACTIVE_XML.replace('tns1:Device/tns1:Trigger/tns1:Relay', 'tns1:Device/Trigger/Relay');

    expect(parseOnvifRelayEvents(toJson(xml))).toEqual([{ utcTime: '2026-09-14T13:34:05.004Z', relayToken: 'Relay-1', active: false }]);
  });

  // REQ-PLY-143, confirmed by the user: Relay can also arrive in the same
  // Index/AlarmOutID/Level shape OnvifDigitalInputEvent uses, not just the
  // RelayToken/LogicalState shape above -- both are accepted.
  it('also parses the Index/AlarmOutID/Level shape (same structure as Digital Input)', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:Device/tns1:Trigger/tns1:Relay</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T08:44:01.938Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="Index" Value="0"/>
          <tt:SimpleItem Name="AlarmOutID" Value="1"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="Level" Value="false"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;

    expect(parseOnvifRelayEvents(toJson(xml))).toEqual([{ utcTime: '2026-09-16T08:44:01.938Z', relayToken: '1', index: 0, active: false }]);
  });
});

describe('parseOnvifRelayEventsFromValue', () => {
  it('produces the same result as parseOnvifRelayEvents(JSON.stringify(value))', () => {
    const value = xmlParser.parse(RELAY_INACTIVE_XML);

    expect(parseOnvifRelayEventsFromValue(value)).toEqual(parseOnvifRelayEvents(JSON.stringify(value)));
  });

  it('returns an empty array for a non-object value without throwing', () => {
    expect(parseOnvifRelayEventsFromValue(null)).toEqual([]);
    expect(parseOnvifRelayEventsFromValue('not an object')).toEqual([]);
    expect(parseOnvifRelayEventsFromValue(undefined)).toEqual([]);
  });
});

// Verbatim capture from a real device, provided directly by the user as part
// of the same batched initial-connect onmeta dump (REQ-PLY-142). Both Audio
// and State report "false" in this capture -- see OnvifAudioDetectionEvent's
// own doc comment for why `active` reads from State specifically.
const AUDIO_DETECTION_INACTIVE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:AudioSource/tnssamsung:AudioDetection</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T08:04:00.247Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="AudioSourceToken" Value="AudioSource-0"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="Audio" Value="false"/>
          <tt:SimpleItem Name="State" Value="false"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;

describe('parseOnvifAudioDetectionEvents', () => {
  it('parses the real device capture (AudioSourceToken="AudioSource-0", Audio="false", State="false")', () => {
    const events = parseOnvifAudioDetectionEvents(toJson(AUDIO_DETECTION_INACTIVE_XML));

    expect(events).toEqual([{ utcTime: '2026-09-16T08:04:00.247Z', audioSourceToken: 'AudioSource-0', audio: false, active: false }]);
  });

  it('reads active from State, not Audio, when the two disagree', () => {
    const xml = AUDIO_DETECTION_INACTIVE_XML.replace('Name="State" Value="false"', 'Name="State" Value="true"');

    expect(parseOnvifAudioDetectionEvents(toJson(xml))[0]).toMatchObject({ audio: false, active: true });
  });

  it('returns an empty array for an unrelated topic or malformed JSON', () => {
    expect(parseOnvifAudioDetectionEvents(toJson(NO_TRANSFORMATION_MULTI_OBJECT_XML))).toEqual([]);
    expect(parseOnvifAudioDetectionEvents('{not valid json')).toEqual([]);
  });
});

describe('parseOnvifAudioDetectionEventsFromValue', () => {
  it('produces the same result as parseOnvifAudioDetectionEvents(JSON.stringify(value))', () => {
    const value = xmlParser.parse(AUDIO_DETECTION_INACTIVE_XML);

    expect(parseOnvifAudioDetectionEventsFromValue(value)).toEqual(parseOnvifAudioDetectionEvents(JSON.stringify(value)));
  });

  it('returns an empty array for a non-object value without throwing', () => {
    expect(parseOnvifAudioDetectionEventsFromValue(null)).toEqual([]);
    expect(parseOnvifAudioDetectionEventsFromValue('not an object')).toEqual([]);
    expect(parseOnvifAudioDetectionEventsFromValue(undefined)).toEqual([]);
  });
});

// Verbatim capture from a real device, provided directly by the user: a
// single initial-connect `onmeta` message batching SIX different
// `wsnt:NotificationMessage`s under one `tt:Event` (Digital Input, Motion
// Detection x2 [both topic shapes for the same window], Audio Detection,
// Early Fire Detection, Relay). Locks in that each parser independently
// walks the *entire* batch and extracts only its own matching topic(s),
// rather than only ever seeing the first notification -- the real question
// this regression test answers.
const BATCHED_INITIAL_CONNECT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<tt:MetadataStream xmlns:tt="http://www.onvif.org/ver10/schema" xmlns:ttr="https://www.onvif.org/ver20/analytics/radiometry" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" xmlns:tns1="http://www.onvif.org/ver10/topics" xmlns:tnssamsung="http://www.samsungcctv.com/2011/event/topics" xmlns:fc="http://www.onvif.org/ver20/analytics/humanface" xmlns:bd="http://www.onvif.org/ver20/analytics/humanbody">
<tt:Event>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:Device/tns1:Trigger/tnssamsung:DigitalInput</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T08:04:00.247Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="Index" Value="0"/>
          <tt:SimpleItem Name="AlarmInID" Value="1"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="Level" Value="false"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:VideoAnalytics/tnssamsung:MotionDetection</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T07:57:22.954Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="VideoSource" Value="VideoSourceToken-0"/>
        </tt:Source>
        <tt:Key>
          <tt:SimpleItemDescription Name="Window" Value="0"/>
        </tt:Key>
        <tt:Data>
          <tt:SimpleItem Name="Motion" Value="1"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:VideoSource/MotionAlarm</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T07:57:22.954Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="Source" Value="VideoSourceToken-0"/>
        </tt:Source>
        <tt:Key>
          <tt:SimpleItemDescription Name="Window" Value="0"/>
        </tt:Key>
        <tt:Data>
          <tt:SimpleItem Name="State" Value="true"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:AudioSource/tnssamsung:AudioDetection</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T08:04:00.247Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="AudioSourceToken" Value="AudioSource-0"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="Audio" Value="false"/>
          <tt:SimpleItem Name="State" Value="false"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:RuleEngine/Detection/EarlyFireDetection</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-16T08:04:23.152Z" PropertyOperation="Changed">
        <tt:Source>
          <tt:SimpleItem Name="VideoSourceToken" Value="VideoSourceToken-0"/>
          <tt:SimpleItem Name="RuleName" Value="Name1"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="State" Value="false"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">tns1:Device/tns1:Trigger/tns1:Relay</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-09-14T13:34:05.004Z" PropertyOperation="Initialized">
        <tt:Source>
          <tt:SimpleItem Name="RelayToken" Value="Relay-1"/>
        </tt:Source>
        <tt:Data>
          <tt:SimpleItem Name="LogicalState" Value="inactive"/>
        </tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>
</tt:Event>
</tt:MetadataStream>`;

describe('batched initial-connect onmeta dump (REQ-PLY-142)', () => {
  const json = toJson(BATCHED_INITIAL_CONNECT_XML);

  it('each parser extracts only its own matching notification(s) out of all six batched together', () => {
    expect(parseOnvifDigitalInputEvents(json)).toEqual([{ utcTime: '2026-09-16T08:04:00.247Z', index: 0, alarmInId: '1', active: false }]);

    expect(parseOnvifMotionDetectionEvents(json)).toEqual([
      { utcTime: '2026-09-16T07:57:22.954Z', videoSourceToken: 'VideoSourceToken-0', windowIndex: 0, active: true },
      { utcTime: '2026-09-16T07:57:22.954Z', videoSourceToken: 'VideoSourceToken-0', windowIndex: 0, active: true }
    ]);

    expect(parseOnvifAudioDetectionEvents(json)).toEqual([{ utcTime: '2026-09-16T08:04:00.247Z', audioSourceToken: 'AudioSource-0', audio: false, active: false }]);

    expect(parseOnvifEarlyFireDetectionEvents(json)).toEqual([{ utcTime: '2026-09-16T08:04:23.152Z', videoSourceToken: 'VideoSourceToken-0', ruleName: 'Name1', active: false }]);

    expect(parseOnvifRelayEvents(json)).toEqual([{ utcTime: '2026-09-14T13:34:05.004Z', relayToken: 'Relay-1', active: false }]);
  });
});
