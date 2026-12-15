// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { OnvifOverlay } from './OnvifOverlay';
import type { OnvifVideoAnalyticsFrame } from '../../../util/onvifMetadata';

function makeFrame(overrides: Partial<OnvifVideoAnalyticsFrame> = {}): OnvifVideoAnalyticsFrame {
  return {
    utcTime: '2026-09-04T00:00:00.000Z',
    objects: [
      {
        objectId: '0',
        boundingBox: { left: 0, top: 0, right: 1920, bottom: 1080 },
        classCandidates: [{ type: 'Human', likelihood: 0.9 }]
      }
    ],
    ...overrides
  };
}

describe('OnvifOverlay', () => {
  it('mounts a hidden <div class="onvif-overlay"> as a child of the host element', () => {
    const host = document.createElement('div');
    new OnvifOverlay(host);

    const overlay = host.querySelector('div.onvif-overlay') as HTMLDivElement;
    expect(overlay).not.toBeNull();
    expect(overlay.hidden).toBe(true);
  });

  it('maps a full-frame bounding box 1:1 when container matches intrinsic size exactly (no letterbox)', () => {
    const host = document.createElement('div');
    const overlay = new OnvifOverlay(host);

    overlay.render({
      frame: makeFrame(),
      videoIntrinsicSize: { width: 1920, height: 1080 },
      containerSize: { width: 1920, height: 1080 }
    });

    const box = host.querySelector('div.onvif-overlay-box') as HTMLDivElement;
    expect(box).not.toBeNull();
    expect(box.style.left).toBe('0px');
    expect(box.style.top).toBe('0px');
    expect(box.style.width).toBe('1920px');
    expect(box.style.height).toBe('1080px');
  });

  it('accounts for pillarboxing when the container is wider than the video aspect ratio', () => {
    const host = document.createElement('div');
    const overlay = new OnvifOverlay(host);

    // 1920x1080 (16:9) video in an 800x800 (1:1) box: object-fit: contain
    // scales by min(800/1920, 800/1080) = 0.4167, rendered 800x450,
    // vertically centered -> offsetX=0, offsetY=175.
    overlay.render({
      frame: makeFrame({
        objects: [
          {
            objectId: '0',
            boundingBox: { left: 960, top: 540, right: 1920, bottom: 1080 }, // bottom-right quadrant
            classCandidates: []
          }
        ]
      }),
      videoIntrinsicSize: { width: 1920, height: 1080 },
      containerSize: { width: 800, height: 800 }
    });

    const scale = Math.min(800 / 1920, 800 / 1080);
    const offsetY = (800 - 1080 * scale) / 2;

    const box = host.querySelector('div.onvif-overlay-box') as HTMLDivElement;
    expect(parseFloat(box.style.left)).toBeCloseTo(960 * scale, 5);
    expect(parseFloat(box.style.top)).toBeCloseTo(540 * scale + offsetY, 5);
    expect(parseFloat(box.style.width)).toBeCloseTo((1920 - 960) * scale, 5);
    expect(parseFloat(box.style.height)).toBeCloseTo((1080 - 540) * scale, 5);
  });

  it('colors the box by the highest-likelihood class candidate', () => {
    const host = document.createElement('div');
    const overlay = new OnvifOverlay(host);

    overlay.render({
      frame: makeFrame({
        objects: [
          {
            objectId: '0',
            boundingBox: { left: 0, top: 0, right: 100, bottom: 100 },
            classCandidates: [
              { type: 'Other', likelihood: 0.2 },
              { type: 'Vehicle', likelihood: 0.8 }
            ]
          }
        ]
      }),
      videoIntrinsicSize: { width: 100, height: 100 },
      containerSize: { width: 100, height: 100 }
    });

    const box = host.querySelector('div.onvif-overlay-box') as HTMLDivElement;
    expect(box.style.borderColor).toBe('rgb(59, 130, 246)'); // Vehicle's color, #3B82F6

    const label = host.querySelector('div.onvif-overlay-label') as HTMLDivElement;
    expect(label.textContent).toContain('Vehicle');
    expect(label.textContent).toContain('80%');
  });

  // REQ-PLY-140, real bug reported directly by the user with a real device
  // capture: a near-full-frame Fire detection (BoundingBox spanning almost
  // the entire 2048x1536 video, top=0) left the label -- Object Id, Type,
  // Likelihood, all of it -- rendered entirely above this container's own
  // top edge (the default `translateY(-100%)` "sit above the anchor"
  // placement), outside its visible bounds.
  it('flips the label below the anchor instead of above when the box top is near the container\'s own top edge', () => {
    const host = document.createElement('div');
    const overlay = new OnvifOverlay(host);

    // Verbatim real device capture (2026-09-16T07:23:17.901Z, VideoSourceToken-0):
    // BoundingBox left=0 top=0 right=2047 bottom=1535 (near-full 2048x1536
    // frame), classified Fire via the standard, non-deprecated tt:Type
    // (StringLikelihood) field.
    overlay.render({
      frame: makeFrame({
        objects: [
          {
            objectId: '0',
            boundingBox: { left: 0, top: 0, right: 2047, bottom: 1535 },
            classCandidates: [{ type: 'Fire', likelihood: 0.55 }]
          }
        ]
      }),
      videoIntrinsicSize: { width: 2048, height: 1536 },
      containerSize: { width: 2048, height: 1536 }
    });

    const box = host.querySelector('div.onvif-overlay-box') as HTMLDivElement;
    expect(box.style.display).not.toBe('none');
    expect(box.style.left).toBe('0px');
    expect(box.style.top).toBe('0px');
    expect(box.style.width).toBe('2047px');
    expect(box.style.height).toBe('1535px');

    const label = host.querySelector('div.onvif-overlay-label') as HTMLDivElement;
    expect(label.style.display).not.toBe('none');
    expect(label.textContent).toBe('#0 Fire 55%');
    // Flipped below (not the default "above the anchor" translateY(-100%)),
    // since the box's top edge (y=0) leaves no room above it.
    expect(label.style.transform).toBe('translateY(0)');
  });

  it('keeps the default above-the-anchor placement when there is enough room above the box', () => {
    const host = document.createElement('div');
    const overlay = new OnvifOverlay(host);

    overlay.render({
      frame: makeFrame({
        objects: [{ objectId: '0', boundingBox: { left: 0, top: 200, right: 100, bottom: 300 }, classCandidates: [] }]
      }),
      videoIntrinsicSize: { width: 1000, height: 1000 },
      containerSize: { width: 1000, height: 1000 }
    });

    const label = host.querySelector('div.onvif-overlay-label') as HTMLDivElement;
    expect(label.style.transform).toBe('translateY(-100%)');
  });

  it('clears all previously-drawn objects on the next render()', () => {
    const host = document.createElement('div');
    const overlay = new OnvifOverlay(host);
    const size = { width: 100, height: 100 };

    overlay.render({ frame: makeFrame(), videoIntrinsicSize: size, containerSize: size });
    expect(host.querySelectorAll('div.onvif-overlay-box')).toHaveLength(1);

    overlay.render({ frame: null, videoIntrinsicSize: size, containerSize: size });
    expect(host.querySelectorAll('div.onvif-overlay-box')).toHaveLength(0);
  });

  // Regression test for the per-frame DOM-churn overload found live (see
  // docs/player/10-onvif-metadata-overlay.md's History): render() used to
  // removeChild()+createElement() every box/label on every single call, even
  // when consecutive metadata frames described the same number of objects
  // (the common case for a tracked object) -- directly competing with video
  // decode/paint on the main thread. Locks in that consecutive renders with
  // the same object count now reuse the same DOM node instances.
  it('reuses the same box/label DOM nodes across renders with an unchanged object count', () => {
    const host = document.createElement('div');
    const overlay = new OnvifOverlay(host);
    const size = { width: 100, height: 100 };

    overlay.render({ frame: makeFrame(), videoIntrinsicSize: size, containerSize: size });
    const boxBefore = host.querySelector('div.onvif-overlay-box');
    const labelBefore = host.querySelector('div.onvif-overlay-label');

    overlay.render({
      frame: makeFrame({
        objects: [{ objectId: '0', boundingBox: { left: 10, top: 10, right: 50, bottom: 50 }, classCandidates: [] }]
      }),
      videoIntrinsicSize: size,
      containerSize: size
    });

    expect(host.querySelectorAll('div.onvif-overlay-box')).toHaveLength(1);
    expect(host.querySelector('div.onvif-overlay-box')).toBe(boxBefore);
    expect(host.querySelector('div.onvif-overlay-label')).toBe(labelBefore);
    expect((boxBefore as HTMLDivElement).style.left).toBe('10px');
  });

  it('setVisible toggles the hidden property without clearing content', () => {
    const host = document.createElement('div');
    const overlay = new OnvifOverlay(host);
    const size = { width: 100, height: 100 };
    overlay.render({ frame: makeFrame(), videoIntrinsicSize: size, containerSize: size });

    overlay.setVisible(true);
    const div = host.querySelector('div.onvif-overlay') as HTMLDivElement;
    expect(div.hidden).toBe(false);
    expect(host.querySelectorAll('div.onvif-overlay-box')).toHaveLength(1);

    overlay.setVisible(false);
    expect(div.hidden).toBe(true);
    expect(host.querySelectorAll('div.onvif-overlay-box')).toHaveLength(1);
  });

  // Regression test for a real bug: this container is `position: absolute`,
  // appended after `this.video` in RTSPOverWebSocket -- the same stacking
  // shape videoContainerElement already had a fix for -- so once the "ONVIF
  // Event" toggle was on, it visually swallowed the native <video controls>
  // bar's overflow "more options" popup. setSuppressed() must be able to
  // force it hidden independent of the user's own setVisible() preference,
  // and that preference must survive being suppressed and later unsuppressed.
  it('setSuppressed hides the overlay regardless of setVisible, and setVisible\'s own preference survives it', () => {
    const host = document.createElement('div');
    const overlay = new OnvifOverlay(host);
    const div = host.querySelector('div.onvif-overlay') as HTMLDivElement;

    overlay.setVisible(true);
    expect(div.hidden).toBe(false);

    overlay.setSuppressed(true); // native controls just turned on
    expect(div.hidden).toBe(true);

    overlay.setSuppressed(false); // native controls turned back off
    expect(div.hidden).toBe(false); // setVisible(true) preference is restored, no re-toggle needed

    overlay.setVisible(false);
    overlay.setSuppressed(true);
    overlay.setSuppressed(false);
    expect(div.hidden).toBe(true); // user's own OFF preference is respected once controls clear
  });

  it('destroy() removes the overlay <div> from the host', () => {
    const host = document.createElement('div');
    const overlay = new OnvifOverlay(host);

    overlay.destroy();

    expect(host.querySelector('div.onvif-overlay')).toBeNull();
    expect(host.querySelector('div.onvif-temperature-roi-overlay')).toBeNull();
  });

  // REQ-PLY-134: Box Temperature Detection ROI boxes, colored per-area by the
  // latest live TemperatureAlarm event (matched by areaName), independent of
  // frame/objects -- same "static config drawn independently of the live
  // analytics stream" shape as Early Fire Detection's own rule boxes.
  describe('temperature ROI overlay (REQ-PLY-134)', () => {
    const size = { width: 100, height: 100 };
    const roi = { areaName: 'B', coordinates: [{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 50, y: 50 }, { x: 50, y: 0 }] };

    it('colors a box red when the matching areaName is alarming', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);

      overlay.render({
        frame: null,
        temperatureRois: [roi],
        temperatureAlarmStates: [{ areaName: 'B', alarmActive: true }],
        videoIntrinsicSize: size,
        containerSize: size
      });

      const box = host.querySelector('div.onvif-temperature-roi-box') as HTMLDivElement;
      expect(box).not.toBeNull();
      expect(box.style.borderColor).toBe('rgb(239, 68, 68)'); // #EF4444
      const label = host.querySelector('div.onvif-temperature-roi-label') as HTMLDivElement;
      expect(label.textContent).toBe('B');
    });

    it('colors a box green when the matching areaName is confirmed not alarming', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);

      overlay.render({
        frame: null,
        temperatureRois: [roi],
        temperatureAlarmStates: [{ areaName: 'B', alarmActive: false }],
        videoIntrinsicSize: size,
        containerSize: size
      });

      const box = host.querySelector('div.onvif-temperature-roi-box') as HTMLDivElement;
      expect(box.style.borderColor).toBe('rgb(34, 197, 94)'); // #22C55E
    });

    it('colors a box neutral gray when no alarm event has been received for that area yet', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);

      overlay.render({
        frame: null,
        temperatureRois: [roi],
        temperatureAlarmStates: [],
        videoIntrinsicSize: size,
        containerSize: size
      });

      const box = host.querySelector('div.onvif-temperature-roi-box') as HTMLDivElement;
      expect(box.style.borderColor).toBe('rgb(148, 163, 184)'); // #94A3B8, DEFAULT_ONVIF_EVENT_COLOR
    });

    it('setTemperatureRoiVisible toggles the container hidden property without clearing content', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.render({ frame: null, temperatureRois: [roi], temperatureAlarmStates: [], videoIntrinsicSize: size, containerSize: size });

      const container = host.querySelector('div.onvif-temperature-roi-overlay') as HTMLDivElement;
      expect(container.hidden).toBe(true);

      overlay.setTemperatureRoiVisible(true);
      expect(container.hidden).toBe(false);
      expect(host.querySelectorAll('div.onvif-temperature-roi-box')).toHaveLength(1);

      overlay.setTemperatureRoiVisible(false);
      expect(container.hidden).toBe(true);
      expect(host.querySelectorAll('div.onvif-temperature-roi-box')).toHaveLength(1);
    });

    it('clears the pool when no ROIs are given', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);

      overlay.render({ frame: null, temperatureRois: [roi], temperatureAlarmStates: [], videoIntrinsicSize: size, containerSize: size });
      expect(host.querySelectorAll('div.onvif-temperature-roi-box')).toHaveLength(1);

      overlay.render({ frame: null, temperatureRois: [], temperatureAlarmStates: [], videoIntrinsicSize: size, containerSize: size });
      expect(host.querySelectorAll('div.onvif-temperature-roi-box')).toHaveLength(0);
    });
  });

  // REQ-PLY-136/137: Motion Detection ROI boxes, blinking only the box whose
  // roiIndex matches a currently-active window. REQ-PLY-137 is a real bug fix
  // -- a real ROI2 capture (non-axis-aligned quadrilateral) proved the
  // original bounding-box-of-polygon rendering drew the zone in the wrong
  // place/shape; these boxes now clip to the exact polygon instead.
  describe('Motion Detection ROI overlay (REQ-PLY-136/137)', () => {
    const size = { width: 640, height: 480 };
    // Verbatim from a real device's eventsources.cgi?msubmenu=videoanalysis2
    // response -- a rotated quadrilateral, not axis-aligned, which is exactly
    // what REQ-PLY-137 fixes rendering for.
    const roi2 = {
      roiIndex: 2,
      coordinates: [
        { x: 350, y: 126 },
        { x: 553, y: 153 },
        { x: 537, y: 446 },
        { x: 90, y: 478 }
      ]
    };

    it('sizes/positions the box to the polygon\'s own bounding rect and clips to the exact polygon shape', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);

      overlay.render({
        frame: null,
        motionDetectionRois: [roi2],
        motionDetectionWindows: [],
        videoIntrinsicSize: size,
        containerSize: size
      });

      const box = host.querySelector('div.onvif-motion-detection-roi') as HTMLDivElement;
      expect(box).not.toBeNull();
      // Bounding rect of the four points above: x [90, 553], y [126, 478].
      expect(box.style.left).toBe('90px');
      expect(box.style.top).toBe('126px');
      expect(box.style.width).toBe('463px');
      expect(box.style.height).toBe('352px');
      // REQ-PLY-139: a hollow ring (outer polygon XOR an inward-scaled inner
      // polygon, via evenodd), not a filled clip-path region -- the
      // "-ring" class is what actually gives it a visible stroke (via
      // background-color), "-rect" (bordered, unclipped) must NOT be present.
      expect(box.classList.contains('onvif-motion-detection-roi-ring')).toBe(true);
      expect(box.classList.contains('onvif-motion-detection-roi-rect')).toBe(false);
      expect(box.style.clipPath).toContain('path(evenodd');
      expect((box.style.clipPath.match(/ Z M /g) ?? []).length).toBe(1); // exactly two subpaths (outer + inner)

      const label = host.querySelector('div.onvif-motion-detection-roi-label') as HTMLDivElement;
      expect(label.textContent).toBe('ROI 2');
    });

    it('blinks (.active) only the box whose roiIndex matches windowIndex + 1', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      const roi1 = { roiIndex: 1, coordinates: [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 }] };

      overlay.render({
        frame: null,
        motionDetectionRois: [roi1, roi2],
        motionDetectionWindows: [1], // 0-based window index 1 -> roiIndex 2
        videoIntrinsicSize: size,
        containerSize: size
      });

      const boxes = host.querySelectorAll('div.onvif-motion-detection-roi');
      expect(boxes).toHaveLength(2);
      expect(boxes[0].classList.contains('active')).toBe(false); // ROI 1
      expect(boxes[1].classList.contains('active')).toBe(true); // ROI 2
    });

    it('stops blinking immediately once the matching window turns inactive, without removing the box', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);

      overlay.render({ frame: null, motionDetectionRois: [roi2], motionDetectionWindows: [1], videoIntrinsicSize: size, containerSize: size });
      let box = host.querySelector('div.onvif-motion-detection-roi') as HTMLDivElement;
      expect(box.classList.contains('active')).toBe(true);

      overlay.render({ frame: null, motionDetectionRois: [roi2], motionDetectionWindows: [], videoIntrinsicSize: size, containerSize: size });
      box = host.querySelector('div.onvif-motion-detection-roi') as HTMLDivElement;
      expect(box).not.toBeNull();
      expect(box.classList.contains('active')).toBe(false);
    });

    // REQ-PLY-138: attributes.cgi's device-wide ROIType decides how
    // coordinates are interpreted -- "Rectangle" means exactly two points,
    // [topLeft, bottomRight], not an arbitrary polygon.
    it('draws a plain rectangle (no clip-path) when motionDetectionRoiType is "Rectangle"', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      const rect = { roiIndex: 1, coordinates: [{ x: 10, y: 20 }, { x: 110, y: 220 }] }; // [topLeft, bottomRight]

      overlay.render({
        frame: null,
        motionDetectionRois: [rect],
        motionDetectionWindows: [],
        motionDetectionRoiType: 'Rectangle',
        videoIntrinsicSize: size,
        containerSize: size
      });

      const box = host.querySelector('div.onvif-motion-detection-roi') as HTMLDivElement;
      expect(box.style.left).toBe('10px');
      expect(box.style.top).toBe('20px');
      expect(box.style.width).toBe('100px');
      expect(box.style.height).toBe('200px');
      expect(box.style.clipPath).toBe('');
      // REQ-PLY-139: bordered, unclipped -- a real continuous CSS `border`
      // works here precisely because there's no clip-path to fragment it.
      expect(box.classList.contains('onvif-motion-detection-roi-rect')).toBe(true);
      expect(box.classList.contains('onvif-motion-detection-roi-ring')).toBe(false);
    });

    it('defaults to "Polygon" (ring clip-path applied) when motionDetectionRoiType is not given', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);

      overlay.render({ frame: null, motionDetectionRois: [roi2], motionDetectionWindows: [], videoIntrinsicSize: size, containerSize: size });

      const box = host.querySelector('div.onvif-motion-detection-roi') as HTMLDivElement;
      expect(box.classList.contains('onvif-motion-detection-roi-ring')).toBe(true);
      expect(box.style.clipPath).toContain('path(evenodd');
    });

    it('falls back to a plain rectangle even when motionDetectionRoiType is "Polygon" if only two points are given (a 2-point clip-path polygon is invalid)', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      const rect = { roiIndex: 1, coordinates: [{ x: 10, y: 20 }, { x: 110, y: 220 }] };

      overlay.render({
        frame: null,
        motionDetectionRois: [rect],
        motionDetectionWindows: [],
        motionDetectionRoiType: 'Polygon',
        videoIntrinsicSize: size,
        containerSize: size
      });

      const box = host.querySelector('div.onvif-motion-detection-roi') as HTMLDivElement;
      expect(box.style.clipPath).toBe('');
      expect(box.classList.contains('onvif-motion-detection-roi-rect')).toBe(true);
    });

    // REQ-PLY-139: real bug fix, reported directly by the user with a
    // screenshot -- an inactive event turning a window off must clear the
    // blink, and a real device's own Motion=0/State=false event omits
    // tt:Key/Window entirely (unlike its own active-condition event), which
    // an earlier version of the parser silently dropped, leaving the blink
    // stuck on.
    it('clears every active window (not just one) when an inactive Motion Detection event omits windowIndex entirely', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      const roi1 = { roiIndex: 1, coordinates: [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 }] };

      overlay.render({ frame: null, motionDetectionRois: [roi1, roi2], motionDetectionWindows: [0, 1], videoIntrinsicSize: size, containerSize: size });
      let boxes = host.querySelectorAll('div.onvif-motion-detection-roi');
      expect(boxes[0].classList.contains('active')).toBe(true);
      expect(boxes[1].classList.contains('active')).toBe(true);

      // Simulates RTSPOverWebSocket.mergeMotionDetectionEvents() already
      // having cleared onvifActiveMotionDetectionWindows in response to a
      // windowIndex-less inactive event -- OnvifOverlay itself only ever
      // sees the resulting (now-empty) window list, not the raw event.
      overlay.render({ frame: null, motionDetectionRois: [roi1, roi2], motionDetectionWindows: [], videoIntrinsicSize: size, containerSize: size });
      boxes = host.querySelectorAll('div.onvif-motion-detection-roi');
      expect(boxes[0].classList.contains('active')).toBe(false);
      expect(boxes[1].classList.contains('active')).toBe(false);
    });

    // REQ-PLY-147: real bug reported directly by the user -- the "ROI N"
    // label sits above the box's top-left corner via translateY(-100%),
    // which pushes it past the container's own top edge (out of the visible
    // video) whenever the ROI itself is at or near the very top. Same flip
    // renderObject() already applies for REQ-PLY-140.
    it('flips the "ROI N" label to sit below the box\'s top edge instead of above it when the ROI is near the top of the video', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      const roiNearTop = { roiIndex: 1, coordinates: [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 }] };

      overlay.render({
        frame: null,
        motionDetectionRois: [roiNearTop],
        motionDetectionWindows: [],
        videoIntrinsicSize: size,
        containerSize: size
      });

      const label = host.querySelector('div.onvif-motion-detection-roi-label') as HTMLDivElement;
      expect(label.style.top).toBe('0px');
      expect(label.style.transform).toBe('translateY(0)');
    });

    it('keeps the "ROI N" label above the box\'s top edge when there is enough room', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);

      overlay.render({
        frame: null,
        motionDetectionRois: [roi2], // top y = 126, well past LABEL_MIN_TOP_MARGIN_PX
        motionDetectionWindows: [],
        videoIntrinsicSize: size,
        containerSize: size
      });

      const label = host.querySelector('div.onvif-motion-detection-roi-label') as HTMLDivElement;
      expect(label.style.transform).toBe('translateY(-100%)');
    });
  });

  // REQ-PLY-141: "Fire Detection <RuleName>" bottom-label row, requested
  // directly by the user with two real device captures as proof -- same
  // bottom-anchored, rendered-video-rect-tracking placement as Motion
  // Detection's own label row, but its own independent toggle/container.
  // REQ-PLY-144/145, real bug fix reported directly by the user with a
  // screenshot: Motion Detection/Fire Detection/Digital Input/Relay/Audio
  // Detection used to each own a *separate* bottom-anchored label
  // container, all five independently computing the identical position --
  // whenever more than one was visible at once, their rows rendered
  // directly on top of each other, producing illegible overlapping text
  // ("Motion Dete[ction]"/"Digital Input 1"/"...n Detection 6" smashed into
  // one line). Fixed by merging all five into one shared
  // `onvif-bottom-event-labels-overlay` container/`onvif-bottom-event-label`
  // pool, laid out via ordinary `flex-wrap` flow -- each type's own
  // `setXVisible()` flag now decides whether *that* type's labels are
  // included in the one combined list, not whether a dedicated container is
  // shown.
  describe('shared bottom event labels overlay (REQ-PLY-141/142/145)', () => {
    const size = { width: 1000, height: 1000 };

    it('shows nothing for a type whose own switch is still off, even with active data', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);

      overlay.render({ frame: null, fireDetectionRuleNames: ['F'], videoIntrinsicSize: size, containerSize: size });

      expect(host.querySelectorAll('div.onvif-bottom-event-label')).toHaveLength(0);
    });

    it('shows a "Fire Detection <RuleName>" label for each currently-active rule, sorted alphabetically, once the switch is on', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.setFireDetectionVisible(true);

      overlay.render({ frame: null, fireDetectionRuleNames: ['G', 'F'], videoIntrinsicSize: size, containerSize: size });

      const labels = host.querySelectorAll('div.onvif-bottom-event-label');
      expect(labels).toHaveLength(2);
      expect(labels[0].textContent).toBe('Fire Detection F');
      expect(labels[1].textContent).toBe('Fire Detection G');
    });

    it('shows "Digital Input <AlarmInID>" labels, sorted alphabetically, once the switch is on', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.setDigitalInputVisible(true);

      overlay.render({ frame: null, digitalInputIds: ['2', '1'], videoIntrinsicSize: size, containerSize: size });

      const labels = host.querySelectorAll('div.onvif-bottom-event-label');
      expect(labels).toHaveLength(2);
      expect(labels[0].textContent).toBe('Digital Input 1');
      expect(labels[1].textContent).toBe('Digital Input 2');
    });

    it('shows "Relay <N>" labels, extracting the trailing digit from RelayToken, once the switch is on', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.setRelayVisible(true);

      overlay.render({ frame: null, relayTokens: ['Relay-1'], videoIntrinsicSize: size, containerSize: size });

      expect(host.querySelector('div.onvif-bottom-event-label')?.textContent).toBe('Relay 1');
    });

    it('falls back to the raw token for a Relay label when it has no trailing digit', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.setRelayVisible(true);

      overlay.render({ frame: null, relayTokens: ['MainRelay'], videoIntrinsicSize: size, containerSize: size });

      expect(host.querySelector('div.onvif-bottom-event-label')?.textContent).toBe('Relay MainRelay');
    });

    it('shows a plain "Audio Detection" label regardless of token, once the switch is on', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.setAudioDetectionVisible(true);

      overlay.render({ frame: null, audioDetectionTokens: ['AudioSource-0'], videoIntrinsicSize: size, containerSize: size });

      expect(host.querySelector('div.onvif-bottom-event-label')?.textContent).toBe('Audio Detection');
    });

    it('setXVisible(false) removes only that type\'s labels from the shared row on the next render, not the others', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.setFireDetectionVisible(true);
      overlay.setDigitalInputVisible(true);
      overlay.render({ frame: null, fireDetectionRuleNames: ['F'], digitalInputIds: ['1'], videoIntrinsicSize: size, containerSize: size });
      expect(host.querySelectorAll('div.onvif-bottom-event-label')).toHaveLength(2);

      overlay.setFireDetectionVisible(false);
      // Simulates RTSPOverWebSocket's own onChange handler, which now always
      // re-renders (REQ-PLY-145), not just when turning a switch on.
      overlay.render({ frame: null, fireDetectionRuleNames: ['F'], digitalInputIds: ['1'], videoIntrinsicSize: size, containerSize: size });
      const labels = host.querySelectorAll('div.onvif-bottom-event-label');
      expect(labels).toHaveLength(1);
      expect(labels[0].textContent).toBe('Digital Input 1');
    });

    it('removes a label immediately once its rule is no longer in the active list', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.setFireDetectionVisible(true);

      overlay.render({ frame: null, fireDetectionRuleNames: ['F', 'G'], videoIntrinsicSize: size, containerSize: size });
      expect(host.querySelectorAll('div.onvif-bottom-event-label')).toHaveLength(2);

      // Simulates RTSPOverWebSocket.mergeFireDetectionEvents() already having
      // removed "F" from onvifActiveFireDetectionRuleNames in response to a
      // State="false" event -- OnvifOverlay itself only ever sees the
      // resulting (already-filtered) rule name list.
      overlay.render({ frame: null, fireDetectionRuleNames: ['G'], videoIntrinsicSize: size, containerSize: size });
      const labels = host.querySelectorAll('div.onvif-bottom-event-label');
      expect(labels).toHaveLength(1);
      expect(labels[0].textContent).toBe('Fire Detection G');
    });

    it('clears the pool when nothing is active', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.setFireDetectionVisible(true);

      overlay.render({ frame: null, fireDetectionRuleNames: ['F'], videoIntrinsicSize: size, containerSize: size });
      expect(host.querySelectorAll('div.onvif-bottom-event-label')).toHaveLength(1);

      overlay.render({ frame: null, fireDetectionRuleNames: [], videoIntrinsicSize: size, containerSize: size });
      expect(host.querySelectorAll('div.onvif-bottom-event-label')).toHaveLength(0);
    });

    // The actual regression this whole describe block exists for: every
    // type visible simultaneously must produce distinct labels in the SAME
    // wrapper (not five overlapping wrappers at the identical position).
    it('renders all five event types together as distinct, non-overlapping labels in one shared row', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.setMotionDetectionVisible(true);
      overlay.setFireDetectionVisible(true);
      overlay.setDigitalInputVisible(true);
      overlay.setRelayVisible(true);
      overlay.setAudioDetectionVisible(true);

      overlay.render({
        frame: null,
        motionDetectionWindows: [5], // 0-based -> "Motion Detection 6"
        fireDetectionRuleNames: ['Name1'],
        digitalInputIds: ['1'],
        relayTokens: ['Relay-1'],
        audioDetectionTokens: ['AudioSource-0'],
        videoIntrinsicSize: size,
        containerSize: size
      });

      // Exactly one shared wrapper, not five.
      expect(host.querySelectorAll('div.onvif-bottom-event-labels-overlay')).toHaveLength(1);
      const labels = Array.from(host.querySelectorAll('div.onvif-bottom-event-label')).map((el) => el.textContent);
      expect(labels).toEqual(['Motion Detection 6', 'Fire Detection Name1', 'Digital Input 1', 'Relay 1', 'Audio Detection']);
      // Every label is a plain-flow child of the one wrapper (no per-label
      // `position: absolute`), so normal flex-wrap layout is what actually
      // keeps them from overlapping -- not five independently-computed
      // absolute positions landing on the same spot.
      const wrapper = host.querySelector('div.onvif-bottom-event-labels-overlay > div') as HTMLDivElement;
      for (const label of Array.from(wrapper.children)) {
        expect((label as HTMLDivElement).style.position).not.toBe('absolute');
      }
    });

    it('applyBottomEventLabelsHidden: suppressedByControls hides the shared container regardless of any type\'s own switch', () => {
      const host = document.createElement('div');
      const overlay = new OnvifOverlay(host);
      overlay.setFireDetectionVisible(true);
      overlay.render({ frame: null, fireDetectionRuleNames: ['F'], videoIntrinsicSize: size, containerSize: size });

      const container = host.querySelector('div.onvif-bottom-event-labels-overlay') as HTMLDivElement;
      expect(container.hidden).toBe(false);

      overlay.setSuppressed(true);
      expect(container.hidden).toBe(true);

      overlay.setSuppressed(false);
      expect(container.hidden).toBe(false);
    });
  });
});
