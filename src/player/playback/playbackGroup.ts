/**
 * Plays recordings of several channels at the same moment (REQ-PLY-177).
 *
 * Every channel is a stream of its own: they start at different times, and a device does not send
 * them equally fast. The group compares the recording times that the players report and holds (pauses)
 * those that are ahead until the slowest has come after them. It does not seek for this: a device
 * seeks to a key frame, often a second or more away, which would only make new differences.
 */

import { RTSPOverWebSocketPlayState as State } from '../elements/RTSPOverWebSocketTypes';

/** What the group uses of `<rtsp-over-websocket>`. */
export interface GroupPlayer {
  observe(observer: (event: Event) => void): () => void;
  startTime: string | null | undefined;
  seekingTime: string;
  playSpeed: number | string;
  readonly readyState: number;
  play(): void;
  pause(): void;
  resume(): void;
  stop(): void;
}

export interface PlaybackGroupOptions {
  /** Channels may be this far apart, in milliseconds of the recording at normal speed. Default 300. */
  tolerance?: number;
}

export interface PlaybackGroupMember {
  player: GroupPlayer;
  /** Recording time of its picture, in milliseconds since 1970; null: nothing received yet. */
  time: number | null;
  /** Paused by the group, so that the others catch up. */
  held: boolean;
  /** Sends nothing at the moment: no recording here, ended, or no connection. The others go on. */
  silent: boolean;
}

interface Member {
  player: GroupPlayer;
  clock: number | null;
  /** `performance.now()` when `clock` came. */
  at: number;
  held: boolean;
  /** Time to go to as soon as it plays: a device cannot seek while it is paused. */
  seekTo: string | null;
  /** No correction before this: requests need time to take effect. */
  settled: number;
  /** Recording times before this are from before a seek. */
  blindUntil: number;
  /** When it was asked to go on; null: not waiting for its first picture. */
  resumedAt: number | null;
  /** From that to its first picture, as measured the last time. */
  startsAfter: number;
  release: () => void;
}

const CHECK_MS = 100;
/** Nothing for this long: the channel is silent. Longer than the distance of key frames at high speeds. */
const SILENT_MS = 3000;
const SETTLE_MS = 700;
const MAX_START_MS = 2000;

/** Events: `change` (detail: `PlaybackGroupMember[]`, when a member is held, goes on, or is silent) and
 * `membererror` (detail: `{ player, error }`, a request that a player refused). */
export class PlaybackGroup extends EventTarget {
  private readonly members: Member[];
  private readonly tolerance: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private rate = 1;
  private isPaused = false;
  private last = '';

  constructor(players: Iterable<GroupPlayer>, options: PlaybackGroupOptions = {}) {
    super();
    this.tolerance = options.tolerance ?? 300;
    this.members = Array.from(new Set(players), (player) => {
      const member: Member = { player, clock: null, at: 0, held: false, seekTo: null, settled: 0, blindUntil: 0, resumedAt: null, startsAfter: 200, release: () => {} };
      member.release = player.observe((event) => {
        if (event.type === 'timestamp') this.onTimestamp(member, (event as CustomEvent<{ clock?: number }>).detail?.clock);
        else if (event.type === 'statechange') {
          member.settled = 0; // the request is done
          member.at = performance.now(); // it has not played on while it was paused
          if (this.timer !== null) this.apply(member, member.at);
        }
      });
      return member;
    });
  }

  /** Starts all channels, from `from` (ISO 8601) or from their own `startTime`. */
  play(from?: string): void {
    this.isPaused = false;
    for (const member of this.members) {
      Object.assign(member, { clock: null, held: false, seekTo: null, settled: 0, blindUntil: 0 });
      this.ask(member, (player) => {
        if (from !== undefined) player.startTime = from;
        player.play();
      });
    }
    this.timer ??= setInterval(() => this.check(), CHECK_MS);
  }

  pause(): void {
    this.isPaused = true;
    this.applyAll();
  }

  resume(): void {
    this.isPaused = false;
    this.applyAll();
  }

  /** All channels to one moment (ISO 8601). While the group is paused: when it goes on. */
  seek(time: string): void {
    if (Number.isNaN(Date.parse(time))) throw new TypeError(`not a time: "${time}"`);
    for (const member of this.members) Object.assign(member, { clock: null, held: false, seekTo: time });
    this.applyAll();
  }

  /** As `playSpeed` of the player; negative: backwards. */
  get speed(): number {
    return this.rate;
  }
  set speed(speed: number) {
    if (!Number.isFinite(speed) || speed === 0) throw new RangeError('speed must be a number other than 0');
    this.rate = speed;
    for (const member of this.members) {
      this.ask(member, (player) => {
        player.playSpeed = speed;
      });
    }
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.isPaused = false;
    for (const member of this.members) {
      Object.assign(member, { clock: null, held: false, seekTo: null });
      if (member.player.readyState !== State.STOPPED) this.ask(member, (player) => player.stop());
    }
  }

  /** Lets go of the players. They play on, each for itself; held ones go on. */
  destroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const member of this.members) {
      member.held = false;
      if (!this.isPaused) this.apply(member, 0);
      member.release();
    }
  }

  get paused(): boolean {
    return this.isPaused;
  }

  get state(): PlaybackGroupMember[] {
    const now = performance.now();
    return this.members.map((member) => ({ player: member.player, time: this.position(member, now), held: member.held, silent: this.isSilent(member, now) }));
  }

  /** Recording time of the group: that of the channel the others wait for. */
  get currentTime(): string | null {
    const now = performance.now();
    const slowest = this.slowest(this.members.filter((member) => member.clock !== null), now);
    return slowest === null ? null : new Date(this.position(slowest, now) as number).toISOString();
  }

  private onTimestamp(member: Member, clock: unknown): void {
    const now = performance.now();
    if (typeof clock !== 'number' || !Number.isFinite(clock) || now < member.blindUntil) return;
    if (member.resumedAt !== null) {
      member.startsAfter = Math.min(now - member.resumedAt, MAX_START_MS);
      member.resumedAt = null;
    }
    member.clock = clock;
    member.at = now;
  }

  private ask(member: Member, request: (player: GroupPlayer) => void): void {
    member.settled = performance.now() + SETTLE_MS;
    try {
      request(member.player);
    } catch (error) {
      // One camera that refuses must not keep the others from it.
      this.dispatchEvent(new CustomEvent('membererror', { detail: { player: member.player, error } }));
    }
  }

  private applyAll(): void {
    for (const member of this.members) this.apply(member, 0);
  }

  /** Brings a player to what the group wants of it. Again and again, as a request can come while an
   * earlier one is under way, or while the player still connects. `now`: 0 does not wait for that. */
  private apply(member: Member, now: number): void {
    const { player } = member;
    if (now !== 0 && now < member.settled && member.seekTo === null) return;
    const wantsPause = this.isPaused || member.held;
    if (wantsPause && player.readyState === State.PLAYING) this.ask(member, () => player.pause());
    else if (!wantsPause && player.readyState === State.PAUSED) {
      member.resumedAt = performance.now();
      this.ask(member, () => player.resume());
    } else if (!wantsPause && player.readyState === State.PLAYING && member.seekTo !== null) {
      const time = member.seekTo;
      member.seekTo = null;
      this.ask(member, () => {
        player.seekingTime = time;
      });
      member.blindUntil = member.settled;
    }
  }

  private isSilent(member: Member, now: number): boolean {
    return !member.held && !this.isPaused && (member.clock === null || now - member.at > SILENT_MS);
  }

  /** Time of the picture now: the last one reported, and what has played since. */
  private position(member: Member, now: number): number | null {
    if (member.clock === null) return null;
    const runs = member.player.readyState === State.PLAYING && !member.held && !this.isPaused;
    return member.clock + (runs ? Math.min(now - member.at, 1000) * this.rate : 0);
  }

  private slowest(members: Member[], now: number): Member | null {
    const way = Math.sign(this.rate);
    return members.reduce<Member | null>((least, member) => (least === null || (this.position(member, now) as number) * way < (this.position(least, now) as number) * way ? member : least), null);
  }

  private check(): void {
    const now = performance.now();
    for (const member of this.members) this.apply(member, now);
    if (this.isPaused) return;
    const way = Math.sign(this.rate);
    const tolerance = this.tolerance * Math.max(1, Math.abs(this.rate));
    const ready = this.members.filter((member) => member.clock !== null);
    const sending = ready.filter((member) => !member.held && !this.isSilent(member, now));
    // Nobody sends any more: the held one that is next goes on.
    const reference = this.slowest(sending.length > 0 ? sending : ready.filter((member) => member.held), now);
    if (reference !== null) {
      const at = this.position(reference, now) as number;
      for (const member of ready) {
        const ahead = ((this.position(member, now) as number) - at) * way;
        if (member.held) {
          // So much earlier as it needs to start; otherwise it is behind then, and the others are held for it.
          if (ahead <= member.startsAfter * Math.abs(this.rate) && member.player.readyState === State.PAUSED) {
            member.held = false;
            this.apply(member, now);
          }
        } else if (member !== reference && ahead > tolerance && now >= member.settled && !this.isSilent(member, now) && member.player.readyState === State.PLAYING) {
          member.held = true;
          this.apply(member, now);
        }
      }
    }
    const state = this.state;
    const summary = state.map(({ held, silent }) => `${held}${silent}`).join();
    if (summary !== this.last) {
      this.last = summary;
      this.dispatchEvent(new CustomEvent('change', { detail: state }));
    }
  }
}
