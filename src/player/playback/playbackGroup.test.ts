import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RTSPOverWebSocketPlayState as State } from '../elements/RTSPOverWebSocketTypes';
import { PlaybackGroup } from './playbackGroup';

const START = '2027-01-01T00:00:00.000Z';
const T0 = Date.parse(START);

/** A recording that is played `pace` times as fast as it should. Requests need 100 ms. */
class FakePlayer extends EventTarget {
  observe(observer: (event: Event) => void): () => void {
    const types = ['timestamp', 'statechange'];
    for (const type of types) this.addEventListener(type, observer);
    return () => types.forEach((type) => this.removeEventListener(type, observer));
  }
  startTime: string | null = null;
  readyState: number = State.STOPPED;
  clock = 0;
  calls: string[] = [];
  refuses = false;
  private rate = 1;
  constructor(readonly pace = 1, readonly delay = 0, readonly gap: [number, number] | null = null, readonly end = Infinity) {
    super();
    setInterval(() => {
      if (this.readyState !== State.PLAYING) return;
      const next = this.clock + 50 * this.pace * this.rate;
      if (next > T0 + this.end) return;
      // no recording from gap[0] on for 5 s, then it goes on at gap[1]
      if (this.gap && next > T0 + this.gap[0] && next < T0 + this.gap[1]) {
        this.waiting += 50;
        if (this.waiting < 5000) return;
        this.clock = T0 + this.gap[1];
      } else this.clock = next;
      this.dispatchEvent(new CustomEvent('timestamp', { detail: { clock: this.clock } }));
    }, 50);
  }
  private waiting = 0;
  private later(name: string, ms: number, act: () => void): void {
    if (this.refuses) throw new Error('refused');
    this.calls.push(name);
    setTimeout(act, ms);
  }
  private become(state: number): void {
    this.readyState = state;
    this.dispatchEvent(new CustomEvent('statechange', { detail: { readyState: state } }));
  }
  play() { this.later('play', this.delay + 100, () => { this.clock = Date.parse(this.startTime!); this.become(State.PLAYING); }); }
  pause() { this.later('pause', 100, () => this.become(State.PAUSED)); }
  resume() { this.later('resume', 100, () => this.become(State.PLAYING)); }
  stop() { this.later('stop', 0, () => this.become(State.STOPPED)); }
  set seekingTime(time: string) { this.later(`seek ${time}`, 100, () => { this.clock = Date.parse(time); }); }
  set playSpeed(speed: number | string) { this.later(`speed ${speed}`, 0, () => { this.rate = Number(speed); }); }
}

const spread = (players: FakePlayer[]) => Math.max(...players.map((p) => p.clock)) - Math.min(...players.map((p) => p.clock));
/** The largest distance during `ms`. */
async function run(players: FakePlayer[], ms: number): Promise<number> {
  let most = 0;
  for (let t = 0; t < ms; t += 50) {
    await vi.advanceTimersByTimeAsync(50);
    most = Math.max(most, spread(players));
  }
  return most;
}

let group: PlaybackGroup;
beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance', 'Date'] }));
afterEach(() => {
  group.destroy();
  vi.useRealTimers();
});

describe('REQ-PLY-177: playback of several channels at the same moment', () => {
  it('brings together channels that start at different times', async () => {
    const players = [new FakePlayer(1, 0), new FakePlayer(1, 2000), new FakePlayer(1, 900)];
    group = new PlaybackGroup(players);
    group.play(START);
    await run(players, 6000);
    expect(await run(players, 10000)).toBeLessThan(500);
    expect(players[1].calls).toEqual(['play']); // the last one is not touched
    expect(players[0].calls).toEqual(['play', 'pause', 'resume', 'pause', 'resume']); // for the third, then for the second
  });

  it('holds back a channel that is sent too fast, without stopping all the time', async () => {
    const players = [new FakePlayer(1), new FakePlayer(1.05)];
    group = new PlaybackGroup(players);
    group.play(START);
    expect(await run(players, 60000)).toBeLessThan(600);
    expect(players[0].calls).toEqual(['play']);
    expect(players[1].calls.filter((call) => call === 'pause').length).toBeLessThan(20);
  });

  it('does not wait for a channel without a recording, and holds it when it is ahead after the gap', async () => {
    const players = [new FakePlayer(1), new FakePlayer(1, 0, [5000, 30000])];
    group = new PlaybackGroup(players);
    group.play(START);
    await run(players, 11000);
    expect(players[0].clock - T0).toBeGreaterThan(9000); // went on
    expect(group.state[1]).toMatchObject({ held: true, silent: false });
    await run(players, 22000);
    expect(await run(players, 5000)).toBeLessThan(500);
    expect(group.state[1].held).toBe(false);
  });

  it('goes on with the rest when one ends', async () => {
    const players = [new FakePlayer(1, 2000, null, 5000), new FakePlayer(1)];
    group = new PlaybackGroup(players);
    group.play(START);
    await run(players, 15000);
    expect(players[1].clock - T0).toBeGreaterThan(8000);
    expect(group.state[0].silent).toBe(true);
  });

  it('pauses and goes on together, also in the middle of holding', async () => {
    const players = [new FakePlayer(1, 2000), new FakePlayer(1)];
    group = new PlaybackGroup(players);
    group.play(START);
    await run(players, 2400);
    group.pause();
    await run(players, 1000);
    expect(players.map((p) => p.readyState)).toEqual([State.PAUSED, State.PAUSED]);
    const before = players.map((p) => p.clock);
    await run(players, 5000);
    expect(players.map((p) => p.clock)).toEqual(before);
    group.resume();
    await run(players, 5000);
    expect(players.map((p) => p.readyState)).toEqual([State.PLAYING, State.PLAYING]);
    expect(await run(players, 5000)).toBeLessThan(500);
  });

  it('pauses a channel that was still connecting', async () => {
    const players = [new FakePlayer(1), new FakePlayer(1, 2000)];
    group = new PlaybackGroup(players);
    group.play(START);
    await run(players, 500);
    group.pause();
    await run(players, 4000);
    expect(players[1].readyState).toBe(State.PAUSED);
  });

  it('seeks all: while playing, held, and paused', async () => {
    const players = [new FakePlayer(1, 2000), new FakePlayer(1)];
    group = new PlaybackGroup(players);
    group.play(START);
    await run(players, 3000);
    expect(group.state[1].held).toBe(true);
    const later = new Date(T0 + 600000).toISOString();
    group.seek(later);
    await run(players, 3000);
    expect(players.map((p) => p.clock > T0 + 600000)).toEqual([true, true]);
    expect(await run(players, 5000)).toBeLessThan(500);
    group.pause();
    await run(players, 1000);
    group.seek(START);
    await run(players, 1000);
    expect(players[0].clock).toBeGreaterThan(T0 + 600000);
    group.resume();
    await run(players, 3000);
    for (const { clock } of players) expect(Math.abs(clock - T0)).toBeLessThan(4000);
    expect(() => group.seek('yesterday')).toThrow(TypeError);
  });

  it('works backwards and faster', async () => {
    const players = [new FakePlayer(1), new FakePlayer(1.1)];
    group = new PlaybackGroup(players);
    group.play(START);
    await run(players, 1000);
    group.speed = -4;
    await run(players, 3000);
    expect(players[0].clock).toBeLessThan(T0);
    expect(await run(players, 20000)).toBeLessThan(2400);
    expect(players[0].calls).not.toContain('pause');
    expect(() => (group.speed = 0)).toThrow(RangeError);
  });

  it('one that refuses does not keep the others from it', async () => {
    const players = [new FakePlayer(1), new FakePlayer(1)];
    group = new PlaybackGroup(players);
    const errors = vi.fn();
    group.addEventListener('membererror', errors);
    players[0].refuses = true;
    group.play(START);
    await run(players, 1000);
    expect(players[1].readyState).toBe(State.PLAYING);
    expect(errors.mock.calls[0][0].detail.player).toBe(players[0]);
    expect(group.currentTime).toMatch(/^2027-01-01T00:00:0/);
  });

  it('destroy() leaves the players playing', async () => {
    const players = [new FakePlayer(1, 2000), new FakePlayer(1)];
    group = new PlaybackGroup(players);
    group.play(START);
    await run(players, 3000);
    group.destroy();
    await run(players, 1000);
    expect(players.map((p) => p.readyState)).toEqual([State.PLAYING, State.PLAYING]);
    const calls = players[1].calls.length;
    await run(players, 5000);
    expect(players[1].calls.length).toBe(calls);
  });
});
