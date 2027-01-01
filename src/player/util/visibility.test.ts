// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { profileFor, VisibilityWatch } from './visibility';

describe('REQ-PLY-171: VisibilityWatch', () => {
  let tell: (isIntersecting: boolean) => void;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: (entries: object[]) => void) { tell = (isIntersecting) => callback([{ isIntersecting }]); }
      observe() {}
      disconnect() {}
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('waits before it says hidden, asks again when refused, and says visible at once', () => {
    const onChange = vi.fn((isVisible: boolean) => isVisible || onChange.mock.calls.length > 1);
    const watch = new VisibilityWatch(document.createElement('div'), onChange);
    tell(false);
    vi.advanceTimersByTime(4999);
    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(20000);
    expect(onChange.mock.calls).toEqual([[false], [false]]);
    tell(true);
    expect(onChange).toHaveBeenLastCalledWith(true);
    tell(false);
    watch.stop();
    vi.advanceTimersByTime(20000);
    expect(onChange).toHaveBeenCalledTimes(3);
  });
});

describe('REQ-PLY-172: profileFor', () => {
  const profiles = { small: 's', large: 'l', width: 600 };
  it('changes only when it is clearly on the other side', () => {
    expect(profileFor(300, 'l', profiles)).toBe('s');
    expect(profileFor(580, 'l', profiles)).toBeNull();
    expect(profileFor(620, 's', profiles)).toBeNull();
    expect(profileFor(900, 's', profiles)).toBe('l');
    expect(profileFor(580, null, profiles)).toBe('s');
    expect(profileFor(0, 'l', profiles)).toBeNull();
  });
});
