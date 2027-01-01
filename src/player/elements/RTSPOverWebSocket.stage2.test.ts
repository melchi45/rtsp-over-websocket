// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RTSPOverWebSocket } from './RTSPOverWebSocket';
import { containedPicture } from '../util/captureOverlay';
import { shortcutFor } from '../util/shortcuts';

type Internals = {
  player: object | null;
  _readyState: number;
  onvifOverlay: { render: ReturnType<typeof vi.fn> };
  onvifContainerSize: { width: number; height: number };
  onRTSPOverWebSocketMeta(meta: unknown): void;
};

const make = () => new RTSPOverWebSocket() as unknown as RTSPOverWebSocket & Internals;

describe('REQ-PLY-160: event boxes without new metadata', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const metadata = { xml: '', jsonValue: { 'tt:MetadataStream': { 'tt:VideoAnalytics': { 'tt:Frame': { '@attributes': { UtcTime: '2027-01-01T00:00:00Z' }, 'tt:Object': { '@attributes': { ObjectId: '1' } } } } } } };
  const shown = (el: Internals) => el.onvifOverlay.render.mock.lastCall?.[0].frame.objects.length;

  function playing(): RTSPOverWebSocket & Internals {
    const el = make();
    el._readyState = 1;
    el.onvifOverlay = { render: vi.fn() };
    el.onvifContainerSize = { width: 640, height: 360 };
    el.onRTSPOverWebSocketMeta(metadata);
    expect(shown(el)).toBe(1);
    return el;
  }

  it('disappear after the time-out, counted from the latest metadata', () => {
    const el = playing();
    vi.advanceTimersByTime(4000);
    el.onRTSPOverWebSocketMeta(metadata);
    vi.advanceTimersByTime(4000);
    expect(shown(el)).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(shown(el)).toBe(0);
  });

  it('stay in a pause, and with the time-out off', () => {
    const paused = playing();
    paused._readyState = 2;
    vi.advanceTimersByTime(60000);
    expect(shown(paused)).toBe(1);
    const el = playing();
    el.onvifFrameTimeout = 0;
    el.onRTSPOverWebSocketMeta(metadata);
    vi.advanceTimersByTime(60000);
    expect(shown(el)).toBe(1);
  });
});

describe('REQ-PLY-163: shortcuts', () => {
  it('leaves modifiers, text fields, handled keys and the Space of a button alone', () => {
    expect(shortcutFor({ key: 'M' })).toBe('mute');
    expect(shortcutFor({ key: 'c', ctrlKey: true })).toBeNull();
    expect(shortcutFor({ key: 'm', defaultPrevented: true })).toBeNull();
    expect(shortcutFor({ key: 'm', target: { tagName: 'INPUT' } })).toBeNull();
    expect(shortcutFor({ key: ' ', target: { tagName: 'BUTTON' } })).toBeNull();
    expect(shortcutFor({ key: 'm', repeat: true })).toBeNull();
    expect(shortcutFor({ key: 'ArrowUp', repeat: true })).toBe('volumeUp');
    expect(shortcutFor({ key: 'x' })).toBeNull();
  });

  it('is off until asked for, and can be turned off again', () => {
    const el = make();
    el.player = {};
    el._readyState = 1;
    const pause = vi.spyOn(el, 'pause').mockImplementation(() => undefined);
    // The element replaces dispatchEvent(); real keys do not go through that.
    const press = () => EventTarget.prototype.dispatchEvent.call(el, new KeyboardEvent('keydown', { key: ' ', cancelable: true }));
    press();
    expect(pause).not.toHaveBeenCalled();
    el.shortcuts = true;
    press();
    expect(pause).toHaveBeenCalledOnce();
    expect(el.tabIndex).toBe(0);
    el.removeAttribute('shortcuts');
    expect(el.shortcuts).toBe(false);
    press();
    expect(pause).toHaveBeenCalledOnce();
  });
});

describe('REQ-PLY-164: where the picture lies under the overlay', () => {
  it('is centred, with bars at the sides or above and below', () => {
    expect(containedPicture({ width: 800, height: 360 }, { width: 1280, height: 720 })).toEqual({ x: 80, y: 0, scale: 0.5 });
    expect(containedPicture({ width: 640, height: 400 }, { width: 1280, height: 720 })).toEqual({ x: 0, y: 20, scale: 0.5 });
  });
});
