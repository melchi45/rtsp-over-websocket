import { isEditableTarget } from './fullscreen';

/** What a key does while the player has the focus and `shortcuts` is on (REQ-PLY-163). */
export type ShortcutAction = 'playPause' | 'mute' | 'fullscreen' | 'capture' | 'pip' | 'volumeUp' | 'volumeDown';

const ACTIONS: Record<string, ShortcutAction> = {
  ' ': 'playPause', k: 'playPause', m: 'mute', f: 'fullscreen', c: 'capture', p: 'pip', arrowup: 'volumeUp', arrowdown: 'volumeDown'
};

export interface ShortcutEvent {
  key: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  defaultPrevented?: boolean;
  repeat?: boolean;
  target?: unknown;
}

/** null: not for the player. A key held down repeats only the volume. Buttons keep their Space. */
export function shortcutFor(event: ShortcutEvent): ShortcutAction | null {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isEditableTarget(event.target)) return null;
  const action = ACTIONS[event.key.toLowerCase()] ?? null;
  const tag = (event.target as { tagName?: string } | null)?.tagName;
  if (action === 'playPause' && tag === 'BUTTON') return null;
  return event.repeat && action !== 'volumeUp' && action !== 'volumeDown' ? null : action;
}
