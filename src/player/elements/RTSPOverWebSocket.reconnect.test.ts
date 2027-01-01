// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RTSPOverWebSocket } from './RTSPOverWebSocket';

const LOST = 0x0005;

type Internals = { player: object | null; onRTSPOverWebSocketError(error: unknown): void };
type Player = RTSPOverWebSocket & Internals;

function makePlayer(): { el: Player; control: ReturnType<typeof vi.fn> } {
  const el = new RTSPOverWebSocket() as Player;
  el.setAttribute('mode', 'live');
  const control = vi.fn();
  el.player = { control, controlWorker: vi.fn(), getCurrentState: () => 'Teardown' };
  (el as unknown as { _source: string })._source = 'rtsp://127.0.0.1/0/H.264/media.smp';
  return { el, control };
}

const lose = (el: Player) => el.onRTSPOverWebSocketError({ errorCode: LOST, description: 'lost' });
const playing = (el: Player) => el.onRTSPOverWebSocketError({ errorCode: 0, currentState: 'Playing' });
/** control() gets the same object each time: read the command as it comes. */
function countOpens(control: ReturnType<typeof vi.fn>): () => number {
  let opens = 0;
  control.mockImplementation((info: { media: { requestInfo: { cmd: string } } }) => {
    if (info.media.requestInfo.cmd === 'open') opens += 1;
  });
  return () => opens;
}

describe('REQ-PLY-157: connecting again after a lost stream', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('connects at once the first time, then waits longer each time, up to the longest wait', () => {
    const { el, control } = makePlayer();
    const opens = countOpens(control);
    const delays: number[] = [];
    el.addEventListener('reconnecting', (e: Event) => delays.push((e as CustomEvent).detail.delay));

    lose(el);
    expect(opens()).toBe(1); // synchronously, as before
    for (let n = 2; n <= 7; n++) {
      lose(el);
      expect(opens()).toBe(n - 1);
      vi.advanceTimersByTime(delays.at(-1)!);
      expect(opens()).toBe(n);
    }
    expect(delays).toEqual([0, 1000, 2000, 4000, 8000, 10000, 10000]);
  });

  it('starts from the beginning after a stream that worked, not after one that broke at once', () => {
    const { el } = makePlayer();
    const attempts: number[] = [];
    el.addEventListener('reconnecting', (e: Event) => attempts.push((e as CustomEvent).detail.attempt));
    lose(el);
    playing(el);
    vi.advanceTimersByTime(500);
    lose(el);
    playing(el);
    vi.advanceTimersByTime(10000);
    lose(el);
    expect(attempts).toEqual([1, 2, 1]);
  });

  it('gives up after reconnectMaxAttempts and says so', () => {
    const { el, control } = makePlayer();
    const opens = countOpens(control);
    el.reconnectMaxAttempts = 2;
    const failed = vi.fn();
    const states: unknown[] = [];
    el.addEventListener('reconnectfailed', (e: Event) => failed((e as CustomEvent).detail));
    el.addEventListener('statechange', (e: Event) => states.push((e as CustomEvent).detail.readyState));
    lose(el);
    lose(el);
    vi.advanceTimersByTime(1000);
    lose(el);
    vi.advanceTimersByTime(60000);
    expect(opens()).toBe(2);
    expect(failed).toHaveBeenCalledOnce();
    expect(failed.mock.calls[0][0]).toMatchObject({ error: LOST, attempts: 2 });
    expect(states).toEqual([0]);
  });

  it.each<[string, (el: Player) => void]>([
    ['stop()', (el) => el.stop()],
    ['a discarded player', (el) => { el.player = null; }]
  ])('%s during the wait ends it', (_name, act) => {
    const { el, control } = makePlayer();
    const opens = countOpens(control);
    lose(el);
    lose(el);
    act(el);
    vi.advanceTimersByTime(60000);
    expect(opens()).toBe(1);
  });

  it('play() during the wait connects once, at once', () => {
    const { el, control } = makePlayer();
    const opens = countOpens(control);
    lose(el);
    lose(el);
    el.play();
    vi.advanceTimersByTime(60000);
    expect(opens()).toBe(2);
  });

  it('stop() and play() from a reconnecting listener are respected', () => {
    for (const [act, expected] of [['stop', 0], ['play', 1]] as const) {
      const { el, control } = makePlayer();
      const opens = countOpens(control);
      el.addEventListener('reconnecting', () => el[act]());
      lose(el);
      vi.advanceTimersByTime(60000);
      expect(opens()).toBe(expected);
    }
  });

  it('takes the settings as attributes too, and refuses what is not a whole number', () => {
    const { el } = makePlayer();
    expect([el.reconnectMaxAttempts, el.reconnectMaxDelay]).toEqual([0, 10000]);
    el.setAttribute('reconnectmaxattempts', '5');
    el.reconnectMaxDelay = 3000;
    expect([el.reconnectMaxAttempts, el.reconnectMaxDelay]).toEqual([5, 3000]);
    el.removeAttribute('reconnectmaxdelay');
    expect(el.reconnectMaxDelay).toBe(10000);
    expect(() => { el.reconnectMaxAttempts = -1; }).toThrow();
    expect(() => { el.reconnectMaxAttempts = NaN; }).toThrow();
  });
});
