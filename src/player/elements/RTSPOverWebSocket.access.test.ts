// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RTSPOverWebSocket } from './RTSPOverWebSocket';
import { textsFor, translate } from '../util/language';

type Internals = { applyNetworkStateDotClass(): void; networkstateDiv(): void; _network: boolean; _networkState: string; announce(text: string): void };
type Player = RTSPOverWebSocket & Internals;

function make(): Player {
  const el = new RTSPOverWebSocket() as unknown as Player;
  el.tabIndex = 0;
  document.body.append(el);
  return el;
}
function openMenu(el: Player): HTMLElement {
  el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  return el.querySelector<HTMLElement>('.menu')!;
}
const item = (menu: HTMLElement, text: string) => menu.querySelector(`[data-text="${text}"]`)!.closest<HTMLElement>('[role^="menuitem"]')!;
const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const here = () => (document.activeElement as HTMLElement).textContent;

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute('lang');
  vi.useRealTimers();
});

describe('REQ-PLY-175: the language of the menu', () => {
  it('finds the table for a language tag', () => {
    expect(textsFor('ko-KR')?.Volume).toBe('볼륨');
    expect(textsFor('zh')).toBe(textsFor('zh-Hans-CN'));
    for (const tag of ['zh-TW', 'zh-Hant', 'zh_hk']) expect(textsFor(tag)?.Volume).toBe('音量');
    expect(textsFor('zh-TW')).not.toBe(textsFor('zh-CN'));
    for (const tag of ['en', 'xx', '', null, undefined, 'constructor']) expect(textsFor(tag)).toBeNull();
  });

  it('keeps every placeholder', () => {
    for (const tag of ['ko', 'ja', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt']) {
      for (const [english, text] of Object.entries(textsFor(tag)!)) {
        expect(text.match(/\{\w+\}/g), `${tag}: ${english}`).toEqual(english.match(/\{\w+\}/g));
        expect(text.trim(), `${tag}: ${english}`).toBe(text);
        expect(text).not.toBe('');
      }
    }
  });

  it('is English without `lang`, follows the page, and the nearest `lang` wins', async () => {
    const el = make();
    const menu = openMenu(el);
    expect(item(menu, 'Statistics').textContent).toBe('Statistics');
    document.documentElement.lang = 'ko-KR';
    await vi.waitFor(() => expect(item(menu, 'Statistics').textContent).toBe('통계'));
    expect(item(menu, 'Motion Detection').textContent).toContain('움직임 감지');
    expect(menu.querySelector('[data-volume="3"]')!.getAttribute('aria-label')).toBe('볼륨 3');
    el.lang = 'ja';
    await vi.waitFor(() => expect(item(menu, 'Statistics').textContent).toBe('統計'));
    el.lang = 'en';
    await vi.waitFor(() => expect(item(menu, 'Statistics').textContent).toBe('Statistics'));
  });

  it('works inside a shadow root', () => {
    document.documentElement.lang = 'ko';
    const host = document.createElement('div');
    document.body.append(host);
    const inside = document.createElement('p');
    host.attachShadow({ mode: 'open' }).append(inside);
    expect(translate(inside, '{n} seconds', { n: 20 })).toBe('20초');
  });

  it('does what it says in every language', () => {
    document.documentElement.lang = 'ko';
    const el = make();
    const menu = openMenu(el);
    const before = el.statistics;
    item(menu, 'Statistics').click();
    expect(el.statistics).toBe(!before);
    openMenu(el);
    expect(item(menu, 'Statistics').getAttribute('aria-checked')).toBe(String(!before));
  });
});

describe('REQ-PLY-176: keyboard and screen reader', () => {
  it('every row of the menu has a role and a name', () => {
    const menu = openMenu(make());
    expect(menu.getAttribute('role')).toBe('menu');
    const items = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
    expect(items.length).toBeGreaterThan(25);
    for (const row of items) {
      expect(row.getAttribute('aria-label') ?? row.textContent!.trim()).not.toBe('');
      expect(row.hasAttribute('aria-checked') || row.hasAttribute('aria-expanded') || ['FullScreen', 'Save diagnostics'].includes(row.dataset.text!), row.textContent!).toBe(true);
      expect(row.tabIndex).toBe(-1);
    }
  });

  it('takes the focus only from the player', () => {
    const el = make();
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    openMenu(el);
    expect(document.activeElement).toBe(field);
    el.focus();
    openMenu(el);
    expect(here()).toBe('Statistics');
  });

  it('moves through the rows that can be seen', () => {
    const el = make();
    el.focus();
    const menu = openMenu(el);
    press('ArrowDown');
    expect(here()).toBe('Network State');
    press('ArrowUp');
    press('ArrowUp');
    expect(here()).toContain('Onvif Event'); // from the first to the last; its rows are closed
    press('ArrowRight');
    expect(item(menu, 'Onvif Event').getAttribute('aria-expanded')).toBe('true');
    expect(here()).toBe('Object Detection');
    press('End');
    expect(here()).toBe('Audio Detection'); // the rows below are for cameras that have them
    press('ArrowLeft');
    expect(here()).toContain('Onvif Event');
    expect(item(menu, 'Onvif Event').getAttribute('aria-expanded')).toBe('false');
    press('Home');
    expect(here()).toBe('Statistics');
  });

  it('Space and Enter use a row, and no key reaches the page', () => {
    const el = make();
    el.focus();
    const menu = openMenu(el);
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    const before = el.statistics;
    press(' ');
    expect(el.statistics).toBe(!before);
    expect(document.activeElement).toBe(el); // closed, and the focus is back
    openMenu(el);
    press('End');
    press('Enter');
    press('ArrowDown');
    press('ArrowDown');
    const row = document.activeElement as HTMLElement;
    press('Enter');
    openMenu(el);
    expect(row.getAttribute('aria-checked')).toBe('true');
    expect(row.querySelector('.ui-switch')!.classList.contains('on')).toBe(true);
    press('m');
    press('Escape');
    expect(menu.style.display).toBe('none');
    expect(document.activeElement).toBe(el);
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outside);
  });

  it('the network ball is a button with a name, and one click is one click', () => {
    const el = make();
    el._network = true;
    for (let n = 0; n < 2; n++) el.networkstateDiv();
    const ball = el.querySelector<HTMLElement>('.ball')!;
    expect(ball.getAttribute('aria-label')).toBe('Network: good');
    el._networkState = 'very_good';
    el.networkstateDiv();
    expect(ball.getAttribute('aria-label')).toBe('Network: very good');
    el.setAttribute('statistics', 'false');
    ball.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(el.getAttribute('statistics')).toBeNull();
  });

  it('announces in the language of the page', () => {
    vi.useFakeTimers();
    document.documentElement.lang = 'ko';
    const el = make();
    expect(el.querySelector('[role="status"]')).toBeNull();
    el.announce('Playing again.');
    vi.advanceTimersByTime(200);
    expect(el.querySelector('[role="status"]')!.textContent).toBe('다시 재생합니다.');
  });
});
