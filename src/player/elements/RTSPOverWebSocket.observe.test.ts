// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { RTSPOverWebSocket } from './RTSPOverWebSocket';

it('REQ-PLY-178: observe() hears events besides the one listener of addEventListener()', () => {
  const el = new RTSPOverWebSocket();
  const [first, second, a, b] = [vi.fn(), vi.fn(), vi.fn(() => { throw new Error('x'); }), vi.fn()];
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  el.addEventListener('timestamp', first);
  el.addEventListener('timestamp', second); // ignored, as ever
  const end = el.observe(a);
  el.observe(b);
  el.dispatchEvent(new CustomEvent('timestamp', { detail: 1 }));
  end();
  el.dispatchEvent(new CustomEvent('statechange', { detail: 2 }));
  expect([first, second, a, b].map((listener) => listener.mock.calls.length)).toEqual([1, 0, 1, 2]);
  expect(error).toHaveBeenCalledTimes(1);
  error.mockRestore();
});
