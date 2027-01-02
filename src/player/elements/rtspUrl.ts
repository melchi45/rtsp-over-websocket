import { RTSPOverWebSocketError } from '../exceptions/RTSPOverWebSocketError';
import { fromHex } from '../util/hex';
import { RTSPOverWebSocketBestshotFilter } from './RTSPOverWebSocketTypes';

/** What the address depends on: the attributes of the element, as it keeps them. */
export interface RtspUrlSettings {
  /** `camera` or `nvr`. */
  device: string | null;
  /** `live`, `playback` or `backup`. */
  mode: string;
  /** From 0. */
  channelIndex: number | null;
  /** From 1, for error messages. */
  channel: number;
  /** `id` of the element, for error messages. */
  id: string | undefined;
  multicast: boolean;
  profile: string | null;
  profileNumber: number | null;
  profileUsage: string | null;
  android: boolean;
  startTime: string | null | undefined;
  endTime: string | null | undefined;
  seekingTime: string | null | undefined;
  /** Time of the camera at the place of the picture shown last. */
  localTimestamp: string | null;
  /** Hours. */
  gmt: number;
  overlappedId: string | null | undefined;
  sessionKey: string | null;
  bestshotFilter: number | null;
  useSubstream: boolean | null;
  camChannel: number | null;
  codec: string | null;
  limitWidth: number | null;
  limitHeight: number | null;
  iframe: boolean;
}

/** Path and query of the RTSP address. `bestshot`: what the element has to remember with it, for playback from a recorder. */
export function buildRtspUrl(s: RtspUrlSettings): { url: string; bestshot?: boolean } {
  let bestshot: boolean | undefined;
  let playType = '';
  let strStart: string | undefined;
  let strEnd: string | undefined;
  let strRtspURL = '';

  if (s.device === 'camera') {
    if (s.mode !== null && s.mode !== undefined) {
      playType = s.mode === 'live' ? '' : 'recording';
    }

    if (typeof s.channelIndex !== 'undefined' && s.channelIndex !== null && !isNaN(s.channelIndex)) {
      strRtspURL += Number(s.channelIndex) + '/';
    }

    if (s.mode === 'live') {
      if (s.multicast === true) {
        strRtspURL += 'multicast/';
      }

      if (s.profile && s.profileNumber) {
        throw new RTSPOverWebSocketError({
          channelId: s.channel,
          elementId: s.id,
          errorCode: fromHex('0x0406'),
          place: 'RTSPOverWebSocket.ts:1054',
          message: 'profile information is duplicated, you have to use only single attribute from both.'
        });
      }

      if (s.profile !== null && s.profile !== undefined) {
        strRtspURL += s.profile;
      } else if (s.profileNumber !== null && s.profileNumber !== undefined) {
        strRtspURL += 'profile' + s.profileNumber;
      } else {
        throw new RTSPOverWebSocketError({
          channelId: s.channel,
          elementId: s.id,
          errorCode: fromHex('0x0406'),
          place: 'RTSPOverWebSocket.ts:1054',
          message: 'profile information is empty, you have to check profile attribute or profile_number attribute.'
        });
      }

      if (!s.android) {
        strRtspURL += '/media.smp';
      }
    } else if (s.mode === 'playback') {
      console.log('[generateRTSPURL] camera playback times:', { startTime: s.startTime, endTime: s.endTime, seekingTime: s.seekingTime });
      strRtspURL += playType + '/';

      // `_useIso` removed (see MEMORY.md) -- its `true` branch here was
      // a literal `// TODO: camera iso time style generate (legacy:
      // unimplemented)` no-op, meaning checking it produced a URL with
      // no start/end embedded in the path at all. Always use the real
      // implementation that used to be the `false` branch.
      //
      // `startTime`/`seekingTime`/`endTime` are now unconditionally
      // normalized to true UTC at the setter (see MEMORY.md) -- unlike
      // before, they no longer arrive pre-shifted to local wall clock, so
      // this camera branch (which needs local-wall-clock digits for the
      // camera's own `samsung-replay-timezone` RTSP extension) now shifts
      // them forward by `GMT` itself before stripping punctuation,
      // matching what `_localTimestamp` (below) has always done.
      //
      // Real bug fix (found live, 2026-09-02, immediately after the
      // `_currentTimestamp` -> `_localTimestamp` fix above shipped): a
      // *fresh* Play (no prior playback yet, so `_localTimestamp` -- only
      // ever populated by a live `'timestamp'` event -- is still `null`)
      // fell through both branches entirely, leaving `strStart` `undefined`
      // and the URL missing its start segment outright (confirmed live:
      // `.../recording/-20260902090643/OverlappedID=0/play.smp`, no digits
      // before the `-`). The old `_currentTimestamp`-based code never hit
      // this, because the `startTime` setter always mirrors into
      // `_currentTimestamp` immediately, with no live stream required.
      // `startTime` (now true UTC, like `_currentTimestamp` always was)
      // restores that fresh-play fallback, kept lower priority than
      // `_localTimestamp` so an already-flowing stream's *current* position
      // (not the original search start) is what pause/resume/speed
      // changes reuse.
      if (s.localTimestamp !== null && s.localTimestamp !== undefined) {
        strStart = (s.localTimestamp.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
      } else if (s.startTime !== null && s.startTime !== undefined) {
        const localStartTime = new Date(new Date(s.startTime).getTime() + s.gmt * 3600 * 1000).toISOString();
        strStart = (localStartTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
      }
      if (s.seekingTime !== null && s.seekingTime !== undefined) {
        const localSeekingTime = new Date(new Date(s.seekingTime).getTime() + s.gmt * 3600 * 1000).toISOString();
        strStart = (localSeekingTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
      }
      if (s.endTime !== null && s.endTime !== undefined) {
        const localEndTime = new Date(new Date(s.endTime).getTime() + s.gmt * 3600 * 1000).toISOString();
        strEnd = (localEndTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
      }
      if (strStart !== undefined) {
        strRtspURL += strStart;
      }
      if (strEnd !== undefined) {
        strRtspURL += '-' + strEnd;
      }
      strRtspURL += '/';
      if (s.overlappedId !== null && s.overlappedId !== undefined) {
        strRtspURL += 'OverlappedID=' + s.overlappedId + '/';
      }

      strRtspURL += 'play.smp';
    } else if (s.mode === 'backup') {
      strRtspURL += playType + '/';

      // `_useIso` removed (see MEMORY.md) -- its `true` branch here was
      // a literal `// TODO: camera iso time style generate (legacy:
      // unimplemented)` no-op, meaning checking it produced a URL with
      // no start/end embedded in the path at all. Always use the real
      // implementation that used to be the `false` branch.
      //
      // `startTime`/`seekingTime`/`endTime` are now unconditionally
      // normalized to true UTC at the setter (see MEMORY.md) -- shift
      // forward by `GMT` before stripping punctuation, matching the
      // camera playback branch above.
      if (s.startTime !== null && s.startTime !== undefined) {
        const localStartTime = new Date(new Date(s.startTime).getTime() + s.gmt * 3600 * 1000).toISOString();
        strStart = (localStartTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
      }
      if (s.seekingTime !== null && s.seekingTime !== undefined) {
        const localSeekingTime = new Date(new Date(s.seekingTime).getTime() + s.gmt * 3600 * 1000).toISOString();
        strStart = (localSeekingTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
      }
      if (s.endTime !== null && s.endTime !== undefined) {
        const localEndTime = new Date(new Date(s.endTime).getTime() + s.gmt * 3600 * 1000).toISOString();
        strEnd = (localEndTime.split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').replace(/T/gi, '').replace(/Z/gi, '').slice(0, 16);
      }
      if (strStart !== undefined) {
        strRtspURL += strStart;
      }
      if (strEnd !== undefined) {
        strRtspURL += '-' + strEnd;
      }
      strRtspURL += '/';
      if (s.overlappedId !== null && s.overlappedId !== undefined) {
        strRtspURL += 'OverlappedID=' + s.overlappedId + '/';
      }

      strRtspURL += 'backup.smp';
    } else {
      throw new RTSPOverWebSocketError({
        channelId: s.channel,
        elementId: s.id,
        errorCode: fromHex('0x0906'),
        place: 'RTSPOverWebSocket.ts:632',
        message: 'Invalidate play mode: [' + s.mode + ']'
      });
    }
  } else if (s.device === 'nvr') {
    if (s.mode !== null && s.mode !== undefined) {
      // Legacy bug preserved: the `' live'` case (leading space typo) can
      // never match `s.mode.toLowerCase()`'s real value
      // `'live'` — this switch always falls to `default`.
      switch (s.mode.toLowerCase()) {
        case ' live':
          playType = 'LiveChannel';
          break;
        case 'playback':
          playType = 'PlaybackChannel';
          break;
        case 'backup':
          playType = 'BackupChannel';
          break;
        default:
          playType = 'LiveChannel';
          break;
      }
    }

    strRtspURL = playType + '/';

    if (typeof s.channelIndex !== 'undefined' && s.channelIndex !== null) {
      strRtspURL += s.channelIndex;
      if (!s.android) {
        strRtspURL += '/media.smp';
      }
    } else {
      throw new RTSPOverWebSocketError({
        channelId: s.channel,
        elementId: s.id,
        errorCode: fromHex('0x0408'),
        place: 'RTSPOverWebSocket.ts:1093',
        message: 'channel attribute is empty for nvr device type'
      });
    }

    // Everything below is collected as real `key=value` query-string
    // entries and joined with exactly one `?`/`&` at the end (fixed
    // 2026-08-26), instead of the previous approach of gluing each piece
    // directly onto the path string with `/`/`&` chosen ad hoc per field
    // (`/session=`, then `&start=`/`&end=`/... only *if* a session key had
    // already opened the chain, else nothing — the exact bug that made
    // `applySrcAttribute()` unable to tell `device`/`profile`/etc. apart
    // from the path at all, since none of this was ever real
    // `URLSearchParams`-parseable syntax). `device=<nvr|camera>` is added
    // explicitly so a self-generated `src` is always unambiguous when
    // re-parsed — no longer relies on the reader guessing 'camera' by
    // default (see `applySrcAttribute()`'s own comment on that default).
    // A real device/server may or may not honor a `?`-based query string
    // the way this legacy path-embedded scheme was originally written for
    // — this is a deliberate, requested protocol-format change, not a
    // cosmetic one (`generateRTSPURL()`'s return value is the literal
    // outgoing RTSP request URI, not just a display string — see
    // `RtspClient.ts`'s `_request(cmd, requestInfo.url, ...)`).
    const queryParams: string[] = ['device=' + (s.device as string)];
    if (s.sessionKey) {
      queryParams.push('session=' + s.sessionKey);
    } else {
      console.warn('If you do not use session key, you could not play more 10 channel.');
    }

    if (s.mode.toLowerCase() === 'playback' || s.mode.toLowerCase() === 'backup') {
      if (s.mode.toLowerCase() === 'playback') {
        console.log('[generateRTSPURL] nvr playback times:', { startTime: s.startTime, endTime: s.endTime, seekingTime: s.seekingTime });
      }
      if (typeof s.gmt !== 'undefined' && s.gmt !== null) {
        if (s.startTime !== null || s.endTime !== null || s.overlappedId !== null) {
          // Dead code removed here, confirmed correct as-is (found live,
          // reviewed with the user, 2026-09-02): a `const timezone =
          // s.gmt * 3600 * 1000;` was computed and then explicitly
          // discarded (`void timezone;`), left over from an earlier fix to
          // a real double-GMT-application bug -- `startTime`/`endTime`
          // digits already represent the intended wall-clock instant (the
          // same convention `seekingTime` uses elsewhere in this class),
          // so no further GMT shift belongs here; applying `timezone`
          // would have reintroduced that bug. Nothing to compute.
          if (typeof s.startTime !== 'undefined' && s.startTime !== null) {
            strStart = (new Date(new Date(s.startTime).getTime()).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
          } else {
            throw new RTSPOverWebSocketError({
              channelId: s.channel,
              elementId: s.id,
              errorCode: fromHex('0x0413'),
              place: 'RTSPOverWebSocket.ts:generateRTSPURL()',
              message: 'The start time is required for the playback function.'
            });
          }
          if (typeof s.endTime !== 'undefined' && s.endTime !== null) {
            strEnd = (new Date(new Date(s.endTime).getTime()).toISOString().split('.')[0] + 'Z').replace(/-/g, '').replace(/:/gi, '').slice(0, 20);
          }
        }
      } else {
        // `GMT` is unconditionally defaulted to `0` now (see MEMORY.md)
        // -- reaching here means something upstream left it
        // unset/cleared.
        throw new RTSPOverWebSocketError({
          channelId: s.channel,
          elementId: s.id,
          errorCode: fromHex('0x0414'),
          place: 'RTSPOverWebSocket.ts:generateRTSPURL()',
          message: 'GMT is required but not set'
        });
      }
      if (typeof strStart !== 'undefined' && strStart !== null) {
        queryParams.push('start=' + strStart);
      }
      if (typeof strEnd !== 'undefined' && strEnd !== null) {
        queryParams.push('end=' + strEnd);
      }
      if (s.overlappedId !== null && s.overlappedId !== undefined) {
        queryParams.push('overlap=' + s.overlappedId);
      }

      if (typeof s.bestshotFilter !== 'undefined' && s.bestshotFilter !== null) {
        queryParams.push('BestshotFilter=' + Object.keys(RTSPOverWebSocketBestshotFilter)[s.bestshotFilter]);
        bestshot = true;
      } else {
        bestshot = false;
      }

      if (typeof s.useSubstream !== 'undefined' && s.useSubstream !== null && s.useSubstream) {
        queryParams.push('substream');
      }
    } else {
      if (s.profileNumber !== null && s.profileNumber !== undefined) {
        queryParams.push('profile=' + s.profileNumber);
      } else if (s.profile !== null && s.profile !== undefined) {
        queryParams.push('profile=' + s.profile);
      } else if (typeof s.profileUsage !== 'undefined' && s.profileUsage !== null) {
        queryParams.push('ProfileUsage=' + s.profileUsage);
      } else {
        throw new RTSPOverWebSocketError({
          channelId: s.channel,
          elementId: s.id,
          errorCode: fromHex('0x0406'),
          place: 'RTSPOverWebSocket.ts:1054',
          message: 'profile information is empty.'
        });
      }

      if (typeof s.camChannel !== 'undefined' && s.camChannel !== null) {
        queryParams.push('camchannel=' + s.camChannel);
      }
      if (typeof s.codec !== 'undefined' && s.codec !== null) {
        queryParams.push('codec=' + s.codec);
      }
      if (typeof s.limitWidth !== 'undefined' && s.limitWidth !== null) {
        queryParams.push('limitWidth=' + s.limitWidth);
      }
      if (typeof s.limitHeight !== 'undefined' && s.limitHeight !== null) {
        queryParams.push('limitHeight=' + s.limitHeight);
      }
    }

    if (s.iframe) {
      queryParams.push('iframe');
    }

    strRtspURL += '?' + queryParams.join('&');
  } else {
    throw new RTSPOverWebSocketError({
      channelId: s.channel,
      elementId: s.id,
      errorCode: fromHex('0x0404'),
      place: 'RTSPOverWebSocket.ts:1174',
      message: 'device attribute is not define.'
    });
  }

  return { url: strRtspURL, bestshot };
}
