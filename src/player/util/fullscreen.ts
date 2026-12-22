/**
 * Fullscreen helpers for `<rtsp-over-websocket>` (issue #6). Kept free of the element so they can be
 * unit-tested with plain objects.
 *
 * The element used to test `document.fullScreenElement` (capital S), which no current browser defines,
 * and only worked through the `webkitIsFullScreen` fallback. It also treated "something on the page is
 * fullscreen" as "this player is fullscreen". These helpers read the standard property first and compare
 * the element itself.
 */

/** The subset of `Document` these helpers read; vendor-prefixed fields are optional. */
export interface FullscreenDocument {
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  exitFullscreen?: () => Promise<void> | void;
  webkitExitFullscreen?: () => void;
  webkitCancelFullScreen?: () => void;
  mozCancelFullScreen?: () => void;
  msExitFullscreen?: () => void;
  activeElement?: Element | null;
}

/** The subset of `Element` these helpers call; vendor-prefixed methods are optional. */
export interface FullscreenElement {
  requestFullscreen?: () => Promise<void> | void;
  webkitRequestFullscreen?: () => void;
  webkitRequestFullScreen?: () => void;
  mozRequestFullScreen?: () => void;
  msRequestFullscreen?: () => void;
}

/** The element currently in fullscreen, or `null` (standard property first, then vendor ones). */
export function getFullscreenElement(doc: FullscreenDocument): Element | null {
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? doc.mozFullScreenElement ?? doc.msFullscreenElement ?? null;
}

/** Whether `el` itself is the fullscreen element. */
export function isElementFullscreen(doc: FullscreenDocument, el: unknown): boolean {
  const current = getFullscreenElement(doc);
  return current !== null && current === el;
}

/** Asks for fullscreen on `el`. A rejected promise (no user activation, not allowed) is swallowed: the
 *  `fullscreenchange` that never comes is the only signal callers rely on. */
export function requestElementFullscreen(el: FullscreenElement): void {
  let result: Promise<void> | void = undefined;
  if (el.requestFullscreen) {
    result = el.requestFullscreen();
  } else if (el.webkitRequestFullscreen) {
    el.webkitRequestFullscreen();
  } else if (el.webkitRequestFullScreen) {
    el.webkitRequestFullScreen();
  } else if (el.mozRequestFullScreen) {
    el.mozRequestFullScreen();
  } else if (el.msRequestFullscreen) {
    el.msRequestFullscreen();
  }
  if (result && typeof (result as Promise<void>).catch === 'function') {
    (result as Promise<void>).catch(() => undefined);
  }
}

/** Leaves fullscreen for the whole document. Rejections are swallowed, as above. */
export function exitDocumentFullscreen(doc: FullscreenDocument): void {
  let result: Promise<void> | void = undefined;
  if (doc.exitFullscreen) {
    result = doc.exitFullscreen();
  } else if (doc.webkitExitFullscreen) {
    doc.webkitExitFullscreen();
  } else if (doc.webkitCancelFullScreen) {
    doc.webkitCancelFullScreen();
  } else if (doc.mozCancelFullScreen) {
    doc.mozCancelFullScreen();
  } else if (doc.msExitFullscreen) {
    doc.msExitFullscreen();
  }
  if (result && typeof (result as Promise<void>).catch === 'function') {
    (result as Promise<void>).catch(() => undefined);
  }
}

/** Whether a key event's target is a place where the user types (the page owns those keys). */
export function isEditableTarget(target: unknown): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  if (el === null || typeof el !== 'object') {
    return false;
  }
  if (el.isContentEditable === true) {
    return true;
  }
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/** The fields of a `KeyboardEvent` the shortcut check reads. */
export interface ShortcutKeyEvent {
  key?: string;
  keyCode?: number;
  defaultPrevented?: boolean;
  target?: unknown;
}

/**
 * Whether a document-level key event should toggle `host`'s fullscreen.
 *
 * - **F11 only.** Escape is not handled: the browser already leaves element fullscreen on Escape, and
 *   acting on it also *entered* fullscreen whenever the page used Escape to close its own popup.
 * - **Not already handled** (`defaultPrevented`) and **not typed into an editable field**.
 * - **Only when this player is involved**: it is the fullscreen element, or it holds the focus. With
 *   several players on a page, one key press no longer toggles all of them.
 */
export function shouldToggleFullscreenOnKey(
  evt: ShortcutKeyEvent,
  host: { contains(other: Node | null): boolean },
  doc: FullscreenDocument
): boolean {
  const isF11 = evt.key === 'F11' || (evt.key === undefined && evt.keyCode === 122);
  if (!isF11 || evt.defaultPrevented === true || isEditableTarget(evt.target)) {
    return false;
  }
  if (isElementFullscreen(doc, host)) {
    return true;
  }
  const active = doc.activeElement ?? null;
  return active !== null && host.contains(active as Node);
}
