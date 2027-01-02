/**
 * REQ-PLY-179: what happened in a player, for a report that can be sent to somebody else. It is always
 * kept, in memory only, because nobody turns something on before a problem.
 *
 * Only what is listed here gets in. Addresses, user names, passwords, session keys and what the camera sees
 * (pictures, event data) are not listed, and are taken out of free text.
 */

const MAX_EVENTS = 500;
/** With one sample in 5 s: two hours. */
const MAX_SAMPLES = 1440;
const MAX_TEXT = 300;

/** Event of the player → fields of its detail. */
const EVENTS: Record<string, readonly string[]> = {
  statechange: ['readyState', 'error', 'message'],
  error: ['error', 'message', 'place'],
  waiting: ['codec', 'media', 'waiting', 'message'],
  resize: ['width', 'height'],
  reconnecting: ['error', 'attempt', 'delay'],
  reconnectfailed: ['error', 'attempts'],
  stalled: ['seconds'],
  suspended: ['suspended'],
  profilechange: ['profile'],
  changeplayermode: ['mode'],
  recordingerror: ['message']
};
const RTSP_HEADERS = /^(CSeq|Transport|Range|Scale|Speed|Rate-Control|Content-Type|Content-Length|Public|Unsupported|Retry-After|Connection): /i;
const SDP_LINES = /^(v=|t=|b=|m=|a=(rtpmap|fmtp|control|framerate|range|sendonly|recvonly|x-dimensions|framesize|cliprect))/;

export interface DiagnosticEvent {
  /** ISO 8601. */
  time: string;
  type: string;
  [field: string]: unknown;
}
export interface DiagnosticSample {
  time: string;
  /** Received since the sample before, in kbit/s. */
  kbps: number;
  /** Shown since the sample before, per second. */
  fps: number;
  /** Seconds between the last data and the picture; `<video>` only. */
  buffered?: number;
  dropped?: number;
}

export class Diagnostics {
  private readonly events: DiagnosticEvent[] = [];
  private readonly samples: DiagnosticSample[] = [];
  private readonly counts: Record<string, number> = {};
  /** CSeq of requests that only keep the connection: they and their answers say nothing. */
  private readonly keepAlive = new Set<string>();

  /** `secrets`: words that must not get into the report, as they are now. */
  constructor(private readonly secrets: () => (string | null | undefined)[]) {}

  onEvent(event: Event): void {
    const detail = ((event as CustomEvent).detail ?? {}) as Record<string, unknown>;
    if (event.type === 'rtsp') {
      this.onRtsp(detail.message);
      return;
    }
    if (!Object.keys(EVENTS).includes(event.type)) return;
    const entry: Record<string, unknown> = {};
    for (const field of EVENTS[event.type]) {
      const value = detail[field];
      if (typeof value === 'string') entry[field] = this.clean(value);
      else if (typeof value === 'number' || typeof value === 'boolean') entry[field] = field === 'error' ? `0x${value.toString(16).padStart(4, '0')}` : value;
    }
    this.add(event.type, entry);
  }

  add(type: string, fields: Record<string, unknown> = {}): void {
    this.counts[type] = (this.counts[type] ?? 0) + 1;
    this.events.push({ time: new Date().toISOString(), type, ...fields });
    // The beginning says how the connection was made; it stays.
    if (this.events.length > MAX_EVENTS) this.events.splice(MAX_EVENTS / 5, 1);
  }

  addSample(sample: Omit<DiagnosticSample, 'time'>): void {
    this.samples.push({ time: new Date().toISOString(), ...sample });
    if (this.samples.length > MAX_SAMPLES) this.samples.shift();
  }

  get report(): { counts: Record<string, number>; events: DiagnosticEvent[]; samples: DiagnosticSample[] } {
    return structuredClone({ counts: this.counts, events: this.events, samples: this.samples });
  }

  private onRtsp(message: unknown): void {
    if (typeof message !== 'string') return;
    const [head, ...bodies] = message.split(/\r?\n\r?\n/);
    const [first = '', ...headers] = head.split(/\r?\n/);
    const cseq = /^CSeq: *(\d+)/im.exec(head)?.[1] ?? '';
    const isAnswer = first.startsWith('RTSP/');
    if (!isAnswer && /^GET_PARAMETER /.test(first)) {
      this.keepAlive.add(cseq);
      if (this.keepAlive.size > 20) this.keepAlive.delete(this.keepAlive.values().next().value as string);
      return;
    }
    if (isAnswer && this.keepAlive.delete(cseq) && / 200 /.test(first)) return;
    this.add('rtsp', {
      way: isAnswer ? 'in' : 'out',
      line: this.clean(first),
      headers: headers.filter((line) => RTSP_HEADERS.test(line)).map((line) => this.clean(line)),
      ...(/^Content-Type: *application\/sdp/im.test(head) ? { sdp: bodies.join('\n').split(/\r?\n/).filter((line) => SDP_LINES.test(line)).map((line) => this.clean(line)) } : {})
    });
  }

  private clean(text: string): string {
    let result = text.replace(/\b(rtsps?|https?|wss?):\/\/[^/\s"']*/gi, '$1://…').replace(/\b(session(?:key|id)?|user(?:name)?|pass(?:word|wd)?|pwd|token|key|nonce|response)=("[^"]*"|[^\s&;,/]*)/gi, '$1=…');
    // Longest first: a user name may be a part of the address.
    for (const secret of this.secrets().filter((word): word is string => typeof word === 'string' && word.length > 1).sort((a, b) => b.length - a.length)) {
      for (const form of new Set([secret, encodeURIComponent(secret)])) result = result.split(form).join('…');
    }
    return result.length > MAX_TEXT ? `${result.slice(0, MAX_TEXT)}…` : result;
  }
}
