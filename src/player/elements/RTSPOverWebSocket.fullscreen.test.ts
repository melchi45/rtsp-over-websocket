// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RTSPOverWebSocket } from './RTSPOverWebSocket';

let fullscreenElement: Element | null = null;
Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement });
const exitFullscreen = vi.fn(() => Promise.resolve());
Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exitFullscreen });

function makePlayer(): RTSPOverWebSocket & { requestFullscreen: ReturnType<typeof vi.fn> } {
  const el = new RTSPOverWebSocket() as RTSPOverWebSocket & { requestFullscreen: ReturnType<typeof vi.fn> };
  el.requestFullscreen = vi.fn(() => Promise.resolve());
  el.appendChild(document.createElement('canvas'));
  document.body.appendChild(el);
  return el;
}

function changeFullscreen(to: Element | null): void {
  fullscreenElement = to;
  document.dispatchEvent(new Event('fullscreenchange'));
}

afterEach(() => {
  fullscreenElement = null;
  exitFullscreen.mockClear();
  document.body.replaceChildren();
});

describe('issue #6: fullscreen follows the real state of this element', () => {
  it('the getter reads document.fullscreenElement, not a stored flag', () => {
    const a = makePlayer();
    const b = makePlayer();
    expect(a.fullscreen).toBe(false);
    fullscreenElement = a;
    expect(a.fullscreen).toBe(true);
    expect(b.fullscreen).toBe(false);
  });

  it('the setter enters or leaves only when the value differs', () => {
    const a = makePlayer();
    a.fullscreen = true;
    expect(a.requestFullscreen).toHaveBeenCalledOnce();
    fullscreenElement = a;
    a.fullscreen = true; // already fullscreen: no toggle back out
    expect(a.requestFullscreen).toHaveBeenCalledOnce();
    expect(exitFullscreen).not.toHaveBeenCalled();
    a.fullscreen = false;
    expect(exitFullscreen).toHaveBeenCalledOnce();
  });

  it('changefullscreen fires only on the instance that entered or left', () => {
    const a = makePlayer();
    const b = makePlayer();
    const seenA: boolean[] = [];
    const seenB: boolean[] = [];
    a.addEventListener('changefullscreen', (e: Event) => seenA.push((e as CustomEvent).detail.fullscreen));
    b.addEventListener('changefullscreen', (e: Event) => seenB.push((e as CustomEvent).detail.fullscreen));
    changeFullscreen(a);
    changeFullscreen(null);
    expect(seenA).toEqual([true, false]);
    expect(seenB).toEqual([]);
  });

  it('Escape anywhere does not enter fullscreen; F11 elsewhere on the page does nothing', () => {
    const a = makePlayer();
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape' }));
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'F11' }));
    expect(a.requestFullscreen).not.toHaveBeenCalled();
    expect(exitFullscreen).not.toHaveBeenCalled();
  });

  it('F11 toggles the player that is fullscreen', () => {
    const a = makePlayer();
    fullscreenElement = a;
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'F11' }));
    expect(exitFullscreen).toHaveBeenCalledOnce();
  });
});
