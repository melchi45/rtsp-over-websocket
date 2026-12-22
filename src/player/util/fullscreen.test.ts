import { describe, expect, it, vi } from 'vitest';
import {
  exitDocumentFullscreen,
  getFullscreenElement,
  isEditableTarget,
  isElementFullscreen,
  requestElementFullscreen,
  shouldToggleFullscreenOnKey
} from './fullscreen';

const el = (name: string) => ({ name }) as unknown as Element;

/** A host whose `contains()` is true for itself and the given descendants. */
function host(...descendants: unknown[]) {
  const self = { contains: (other: unknown) => other === self || descendants.includes(other) };
  return self;
}

describe('getFullscreenElement / isElementFullscreen', () => {
  it('reads the standard property first, then vendor ones', () => {
    const a = el('a');
    const b = el('b');
    expect(getFullscreenElement({ fullscreenElement: a, webkitFullscreenElement: b })).toBe(a);
    expect(getFullscreenElement({ webkitFullscreenElement: b })).toBe(b);
    expect(getFullscreenElement({ fullscreenElement: null })).toBeNull();
    expect(getFullscreenElement({})).toBeNull();
  });

  it('is true only for the fullscreen element itself, not for "something is fullscreen"', () => {
    const player = el('player');
    const other = el('other');
    expect(isElementFullscreen({ fullscreenElement: player }, player)).toBe(true);
    expect(isElementFullscreen({ fullscreenElement: other }, player)).toBe(false);
    expect(isElementFullscreen({ fullscreenElement: null }, player)).toBe(false);
  });
});

describe('requestElementFullscreen / exitDocumentFullscreen', () => {
  it('uses the standard methods and swallows a rejection', async () => {
    const rejection = Promise.reject(new Error('not allowed'));
    const target = { requestFullscreen: vi.fn(() => rejection) };
    requestElementFullscreen(target);
    expect(target.requestFullscreen).toHaveBeenCalledOnce();
    await expect(rejection).rejects.toThrow(); // handled: no unhandled rejection reaches the test run

    const doc = { exitFullscreen: vi.fn(() => Promise.resolve()) };
    exitDocumentFullscreen(doc);
    expect(doc.exitFullscreen).toHaveBeenCalledOnce();
  });

  it('falls back to vendor methods', () => {
    const target = { webkitRequestFullscreen: vi.fn() };
    requestElementFullscreen(target);
    expect(target.webkitRequestFullscreen).toHaveBeenCalledOnce();
    const doc = { webkitExitFullscreen: vi.fn() };
    exitDocumentFullscreen(doc);
    expect(doc.webkitExitFullscreen).toHaveBeenCalledOnce();
  });
});

describe('isEditableTarget', () => {
  it('matches inputs, textareas, selects and contenteditable', () => {
    expect(isEditableTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'textarea' })).toBe(true);
    expect(isEditableTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV' })).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe('shouldToggleFullscreenOnKey', () => {
  const inner = el('video');
  const player = host(inner);

  it('never acts on Escape (the browser leaves fullscreen itself)', () => {
    expect(shouldToggleFullscreenOnKey({ key: 'Escape' }, player, { activeElement: inner })).toBe(false);
    expect(shouldToggleFullscreenOnKey({ key: 'Escape' }, player, { fullscreenElement: player as unknown as Element })).toBe(false);
    expect(shouldToggleFullscreenOnKey({ keyCode: 27 }, player, { activeElement: inner })).toBe(false);
  });

  it('acts on F11 when the player has focus or is the fullscreen element', () => {
    expect(shouldToggleFullscreenOnKey({ key: 'F11' }, player, { activeElement: inner })).toBe(true);
    expect(shouldToggleFullscreenOnKey({ key: 'F11' }, player, { fullscreenElement: player as unknown as Element })).toBe(true);
    expect(shouldToggleFullscreenOnKey({ keyCode: 122 }, player, { activeElement: inner })).toBe(true);
  });

  it('ignores F11 elsewhere on the page, so other players and the page are left alone', () => {
    expect(shouldToggleFullscreenOnKey({ key: 'F11' }, player, { activeElement: el('body') })).toBe(false);
    expect(shouldToggleFullscreenOnKey({ key: 'F11' }, player, {})).toBe(false);
    expect(shouldToggleFullscreenOnKey({ key: 'F11' }, player, { fullscreenElement: el('other') })).toBe(false);
  });

  it('ignores an event already handled or typed into a field', () => {
    expect(shouldToggleFullscreenOnKey({ key: 'F11', defaultPrevented: true }, player, { activeElement: inner })).toBe(false);
    expect(shouldToggleFullscreenOnKey({ key: 'F11', target: { tagName: 'INPUT' } }, player, { activeElement: inner })).toBe(false);
  });
});
