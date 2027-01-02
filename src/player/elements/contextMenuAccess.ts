/**
 * Makes the player's context menu usable with a keyboard and a screen reader, and shows it in the
 * language of the page (REQ-PLY-175, 176). `contextmenuDiv()` builds the menu in English with plain
 * elements; this adds to what it built, so the many rows there do not each need it.
 */
import { isText, translate } from '../util/language';

const ITEM = '[role^="menuitem"]';
/** A switch or the audio toggle: what a click on the row's own text does not reach. */
const TOGGLE = '.ui-switch, [data-action="toggle-mute"]';

/** Once, after the menu is built. */
export function prepareMenu(menu: HTMLElement, options: HTMLElement): void {
  menu.setAttribute('role', 'menu');
  options.setAttribute('role', 'none');
  for (const element of options.querySelectorAll<HTMLElement>('*')) {
    const text = element.textContent ?? '';
    if (element.childElementCount === 0 && isText(text)) element.dataset.text = text;
  }
  options.querySelectorAll('.menu-separator').forEach((line) => line.setAttribute('role', 'separator'));
  options.querySelectorAll('.submenu').forEach((submenu) => submenu.setAttribute('role', 'group'));
  // A group is a row that holds other rows: its header is the item.
  for (const row of options.querySelectorAll<HTMLElement>('.menu-option:not(.submenu-trigger):not(.audio-volume-row), .submenu-trigger-header, .audio-volume-level')) {
    const isHeader = row.classList.contains('submenu-trigger-header');
    const isChoice = row.matches('.dewarp-mode-row, .audio-volume-level');
    const isAction = isHeader || ['FullScreen', 'Save diagnostics'].includes(row.dataset.text ?? '');
    row.setAttribute('role', isAction ? 'menuitem' : isChoice ? 'menuitemradio' : 'menuitemcheckbox');
    row.tabIndex = -1;
  }
  for (const toggle of options.querySelectorAll<HTMLElement>(TOGGLE)) {
    toggle.setAttribute('aria-hidden', 'true'); // the row says it
    toggle.removeAttribute('tabindex');
  }
  options.querySelectorAll('.submenu-trigger-arrow, .onvif-overlay-state-dot').forEach((element) => element.setAttribute('aria-hidden', 'true'));
}

/** Texts and states as they are now. `isOn`: state of the plain rows, by their English text. */
export function updateMenu(menu: HTMLElement, isOn: (text: string) => boolean): void {
  menu.setAttribute('aria-label', translate(menu, 'Player menu'));
  for (const element of menu.querySelectorAll<HTMLElement>('[data-text]')) {
    const text = translate(menu, element.dataset.text as 'Video');
    if (element.textContent !== text) element.textContent = text;
  }
  for (const item of menu.querySelectorAll<HTMLElement>(ITEM)) {
    const group = item.parentElement as HTMLElement;
    if (item.classList.contains('submenu-trigger-header')) {
      item.setAttribute('aria-expanded', String(group.classList.contains('expanded')));
      group.querySelector('.submenu')?.setAttribute('aria-label', item.querySelector('.submenu-trigger-label')?.textContent ?? '');
      continue;
    }
    if (item.dataset.volume !== undefined) {
      const label = `${translate(menu, 'Volume')} ${item.dataset.volume}`;
      item.setAttribute('aria-label', label);
      item.title = label;
    }
    if (item.getAttribute('role') === 'menuitem') continue;
    const toggle = item.querySelector(TOGGLE);
    const checked = toggle !== null ? toggle.classList.contains('on') : item.getAttribute('role') === 'menuitemradio' ? item.classList.contains('active') : isOn(item.dataset.text ?? '');
    item.setAttribute('aria-checked', String(checked));
    if (toggle?.classList.contains('disabled')) item.setAttribute('aria-disabled', 'true');
    else item.removeAttribute('aria-disabled');
  }
}

/** Rows that can be seen, in order. Rows are hidden with `display: none` on them or on what holds them. */
export function visibleItems(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(ITEM)].filter((item) => {
    for (let element: HTMLElement | null = item; element !== null && element !== menu; element = element.parentElement) {
      if (element.style.display === 'none') return false;
      if (element.classList.contains('submenu') && !element.parentElement?.classList.contains('expanded')) return false;
    }
    return true;
  });
}

/** Keys as in the menu of an operating system. Nothing leaves the menu, so that a key does not also
 * control the player or the page. */
export function handleMenuKey(menu: HTMLElement, event: KeyboardEvent, close: () => void): void {
  const items = visibleItems(menu);
  const current = (event.target as HTMLElement).closest<HTMLElement>(ITEM);
  const at = current === null ? -1 : items.indexOf(current);
  const trigger = current?.closest<HTMLElement>('.submenu-trigger') ?? null;
  const header = trigger?.querySelector<HTMLElement>('.submenu-trigger-header') ?? null;
  const isOpen = trigger?.classList.contains('expanded') === true;
  const focus = (index: number): void => items[(index + items.length) % items.length]?.focus();

  event.stopPropagation();
  switch (event.key) {
    case 'ArrowDown': focus(at + 1); break;
    case 'ArrowUp': focus(at <= 0 ? items.length - 1 : at - 1); break;
    case 'Home': focus(0); break;
    case 'End': focus(items.length - 1); break;
    case 'ArrowRight':
      if (current !== null && current === header) {
        if (!isOpen) header.click();
        const first = visibleItems(menu)[at + 1];
        if (first !== undefined && trigger?.contains(first)) first.focus();
      }
      break;
    case 'ArrowLeft':
      if (header !== null && isOpen) {
        header.focus();
        header.click();
      }
      break;
    case 'Enter':
    case ' ':
      if (current !== null) (current.querySelector<HTMLElement>(TOGGLE) ?? current).click();
      break;
    case 'Escape':
    case 'Tab':
      close();
      if (event.key === 'Tab') return; // the focus goes on from the player
      break;
    default:
      return;
  }
  event.preventDefault();
}
