import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createShimPage, keepHostStill } from '../../../src/playground/menu-shim';

const TIMEOUT = 200;

/** jsdom has no layout: every element gets a 100×20 box at 10,10 unless it says otherwise. */
const stubLayout = (): void => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const zero = this.closest('[data-zero]') !== null;
    const left = Number(this.getAttribute('data-x') ?? 10);

    return DOMRect.fromRect({ x: left, y: 10, width: zero ? 0 : 100, height: zero ? 0 : 20 });
  });
};

const html = (markup: string): void => {
  document.body.innerHTML = markup;
};

describe('createShimPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubLayout();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('locators', () => {
    it('locator() finds by CSS, and :visible at the end of a selector keeps only visible elements', async () => {
      html('<div class="a" data-zero>hidden</div><div class="a">shown</div>');
      const page = createShimPage({ timeout: TIMEOUT });

      await expect(page.locator('.a').count()).resolves.toBe(2);
      await expect(page.locator('.a:visible').evaluate((el) => el.textContent)).resolves.toBe('shown');
      await expect(page.locator('.b:visible, .a:visible').count()).resolves.toBe(1);
    });

    it('locator().locator() searches inside the first match only as descendants', async () => {
      html('<section><p data-k>in</p></section><p data-k>out</p>');
      const page = createShimPage({ timeout: TIMEOUT });

      await expect(page.locator('section').locator('[data-k]').evaluate((el) => el.textContent)).resolves.toBe('in');
    });

    it('first(), last() and nth() pick by document order', async () => {
      html('<i>1</i><i>2</i><i>3</i>');
      const page = createShimPage({ timeout: TIMEOUT });
      const text = (el: Element): string | null => el.textContent;

      await expect(page.locator('i').first().evaluate(text)).resolves.toBe('1');
      await expect(page.locator('i').last().evaluate(text)).resolves.toBe('3');
      await expect(page.locator('i').nth(1).evaluate(text)).resolves.toBe('2');
    });

    it('getByTestId() matches an id holding quotes and backslashes', async () => {
      const id = 'a\\b"c';
      const el = document.createElement('i');

      el.setAttribute('data-blok-testid', id);
      document.body.append(el);
      const page = createShimPage({ timeout: TIMEOUT });

      await expect(page.getByTestId(id).count()).resolves.toBe(1);
    });

    it('getByTestId() reads data-blok-testid', async () => {
      html('<button data-blok-testid="settings-toggler">x</button>');
      const page = createShimPage({ timeout: TIMEOUT });

      await expect(page.getByTestId('settings-toggler').count()).resolves.toBe(1);
    });

    it('getByText() matches the smallest element: substring and any case, or the whole text with exact', async () => {
      html('<div><p>Every block has this menu.</p></div><span>every</span>');
      const page = createShimPage({ timeout: TIMEOUT });

      await expect(page.getByText('Every block has this menu.').evaluate((el) => el.tagName)).resolves.toBe('P');
      await expect(page.getByText('every').count()).resolves.toBe(2);
      await expect(page.getByText('every', { exact: true }).evaluate((el) => el.tagName)).resolves.toBe('SPAN');
    });

    it('getByRole() reads explicit and implicit roles and the accessible name', async () => {
      html([
        '<div role="menuitem">Turn into</div>',
        '<div role="menuitem"><span aria-hidden="true">*</span>Color</div>',
        '<button aria-label="Add property">+</button>',
        '<textarea placeholder="Add a comment…"></textarea>',
        '<table><thead><tr><th>Amount</th></tr></thead></table>',
        '<div role="menuitem" style="display:none">Color</div>',
      ].join(''));
      const page = createShimPage({ timeout: TIMEOUT });

      await expect(page.getByRole('menuitem', { name: 'Color', exact: true }).count()).resolves.toBe(1);
      await expect(page.getByRole('menuitem', { name: 'turn' }).count()).resolves.toBe(1);
      await expect(page.getByRole('menuitem', { name: /Col/ }).count()).resolves.toBe(1);
      await expect(page.getByRole('button', { name: 'Add property' }).count()).resolves.toBe(1);
      await expect(page.getByRole('textbox', { name: 'Add a comment…' }).count()).resolves.toBe(1);
      await expect(page.getByRole('columnheader', { name: 'Amount' }).count()).resolves.toBe(1);
    });

    it('filter() keeps elements that have a descendant match or contain the text', async () => {
      html('<li><b class="x"></b>one</li><li>two Looks good</li>');
      const page = createShimPage({ timeout: TIMEOUT });

      await expect(page.locator('li').filter({ has: page.locator('.x') }).evaluate((el) => el.textContent)).resolves.toBe('one');
      await expect(page.getByRole('listitem').filter({ hasText: 'looks good' }).count()).resolves.toBe(1);
    });

    it('an action on a locator that matches more than one element throws, as Playwright strict mode does', async () => {
      html('<i>1</i><i>2</i>');
      const page = createShimPage({ timeout: TIMEOUT });

      await expect(page.locator('i').click()).rejects.toThrow(/strict mode/);
    });

    it('an action times out with the locator in the message when nothing matches', async () => {
      const page = createShimPage({ timeout: TIMEOUT });

      await expect(page.getByTestId('nope').click()).rejects.toThrow(/getByTestId\('nope'\)/);
    });

    it('waitFor() resolves once the element appears and is visible', async () => {
      const page = createShimPage({ timeout: 1000 });
      const waiting = page.locator('.late').waitFor();

      setTimeout(() => html('<div class="late">x</div>'), 30);
      await expect(waiting).resolves.toBeUndefined();
    });

    it('boundingBox() returns the element box', async () => {
      html('<div class="a" data-x="40">x</div>');
      const page = createShimPage({ timeout: TIMEOUT });

      await expect(page.locator('.a').boundingBox()).resolves.toEqual({ x: 40, y: 10, width: 100, height: 20 });
    });
  });

  describe('translation', () => {
    it('getByRole names, getByText and hasText also match the translated text', async () => {
      html('<div role="menuitem">Цвет</div><p>Группа</p><li>Группа Нет</li>');
      const translate = (text: string): string[] => ({ Color: ['Цвет'], Group: ['Группа'] }[text] ?? [text]);
      const page = createShimPage({ timeout: TIMEOUT, translate });

      await expect(page.getByRole('menuitem', { name: 'Color', exact: true }).count()).resolves.toBe(1);
      await expect(page.getByText('Group', { exact: true }).count()).resolves.toBe(1);
      await expect(page.locator('li').filter({ hasText: 'Group' }).count()).resolves.toBe(1);
    });

    it('a RegExp of plain words also matches the words\' translation', async () => {
      html('<div role="menuitem">Комментарий 2</div>');
      const translate = (text: string): string[] => ({ Comment: ['Комментарий'] }[text] ?? [text]);
      const page = createShimPage({ timeout: TIMEOUT, translate });

      await expect(page.getByRole('menuitem', { name: /Comment/ }).count()).resolves.toBe(1);
    });
  });

  describe('actions', () => {
    const record = (types: string[]): string[] => {
      const seen: string[] = [];

      types.forEach((type) => document.addEventListener(type, (event) => seen.push(`${event.type}:${(event as MouseEvent).button ?? ''}`), true));

      return seen;
    };

    it('click() moves the pointer over the element, then presses and releases it', async () => {
      html('<button class="b">go</button>');
      const button = document.querySelector('.b');

      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => button });
      const seen = record(['pointerover', 'mousemove', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']);
      const page = createShimPage({ timeout: TIMEOUT });

      await page.locator('.b').click();
      expect(seen).toEqual(['pointerover:0', 'mousemove:0', 'pointerdown:0', 'mousedown:0', 'pointerup:0', 'mouseup:0', 'click:0']);
      expect(button).toHaveFocus();
    });

    it('click() waits until the element box holds still for two frames, as Playwright does', async () => {
      html('<button class="b" data-x="10">go</button>');
      const button = document.querySelector('.b');
      const points: number[] = [];

      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number) => {
        points.push(x);

        return button;
      } });
      setTimeout(() => button?.setAttribute('data-x', '300'), 5);
      const page = createShimPage({ timeout: 1000 });

      await page.locator('.b').click();
      expect(points.at(-1)).toBe(350);
    });

    it('click() sends no mousedown or mouseup after a prevented pointerdown, as browsers do', async () => {
      html('<div class="pill">pill</div>');
      const pill = document.querySelector('.pill');

      pill?.addEventListener('pointerdown', (event) => event.preventDefault());
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => pill });
      const seen = record(['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']);
      const page = createShimPage({ timeout: TIMEOUT });

      await page.locator('.pill').click();
      expect(seen).toEqual(['pointerdown:0', 'pointerup:0', 'click:0']);
    });

    it('click({ button: "right" }) ends in contextmenu, and position offsets from the box corner', async () => {
      html('<div class="v">video</div>');
      const video = document.querySelector('.v');
      const points: number[][] = [];

      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number, y: number) => {
        points.push([x, y]);

        return video;
      } });
      const seen = record(['contextmenu', 'click']);
      const page = createShimPage({ timeout: TIMEOUT });

      await page.locator('.v').click({ button: 'right', position: { x: 40, y: 5 } });
      expect(seen).toEqual(['contextmenu:2']);
      expect(points.at(-1)).toEqual([50, 15]);
    });

    it('click() waits while another element covers the point, unless force is set', async () => {
      html('<button class="b">go</button><div class="cover"></div>');
      const cover = document.querySelector('.cover');

      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => cover });
      const page = createShimPage({ timeout: TIMEOUT });
      const clicked = vi.fn();

      document.querySelector('.b')?.addEventListener('click', clicked);
      await expect(page.locator('.b').click()).rejects.toThrow(/intercepts pointer events/);
      await page.locator('.b').click({ force: true });
      expect(clicked).toHaveBeenCalledTimes(1);
    });

    it('hover() sends enter and over events to the element and leave events to the one before', async () => {
      html('<div class="a">a</div><div class="b">b</div>');
      const [a, b] = [document.querySelector('.a'), document.querySelector('.b')];
      let under: Element | null = a;

      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => under });
      const leave = vi.fn();
      const enter = vi.fn();

      a?.addEventListener('mouseleave', leave);
      b?.addEventListener('mouseenter', enter);
      const page = createShimPage({ timeout: TIMEOUT });

      await page.locator('.a').hover();
      under = b;
      await page.locator('.b').hover();
      expect(leave).toHaveBeenCalledTimes(1);
      expect(enter).toHaveBeenCalledTimes(1);
    });

    it('click() on toolbar chrome keeps the text selection, as a real mousedown outside text does', async () => {
      // A div, not a button: jsdom drops the selection on any focus() call, which Chrome does not.
      html('<p contenteditable="true">Color this word</p><div class="b" role="button">marker</div>');
      const button = document.querySelector('.b');
      const text = document.querySelector('p')?.firstChild;

      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => button });
      Object.defineProperty(document, 'caretPositionFromPoint', { configurable: true, value: () => ({ offsetNode: document.body, offset: 0 }) });
      const range = document.createRange();

      if (text) {
        range.setStart(text, 6);
        range.setEnd(text, 10);
      }
      document.getSelection()?.removeAllRanges();
      document.getSelection()?.addRange(range);
      const page = createShimPage({ timeout: TIMEOUT });

      expect(document.getSelection()?.toString()).toBe('this');
      await page.locator('.b').click();
      expect(document.getSelection()?.toString()).toBe('this');
    });

    it('hover() turns on :hover rules for the element and its ancestors, and off for the one before', async () => {
      html('<style>.row:hover .open { display: block; } .open { display: none; }</style><div class="row"><span class="open">open</span></div><div class="other">x</div>');
      const [row, other] = [document.querySelector('.row'), document.querySelector('.other')];
      let under: Element | null = row;

      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => under });
      const open = document.querySelector('.open');
      const page = createShimPage({ timeout: TIMEOUT });

      expect(open && getComputedStyle(open).display).toBe('none');
      await page.locator('.row').hover();
      expect(open && getComputedStyle(open).display).toBe('block');
      under = other;
      await page.locator('.other').hover();
      expect(open && getComputedStyle(open).display).toBe('none');
    });

    it('click() scrolls the element into view when something else is under its point', async () => {
      html('<button class="b">go</button><div class="cover"></div>');
      const [button, cover] = [document.querySelector('.b'), document.querySelector('.cover')];
      let under: Element | null = cover;
      const scroll = vi.fn(() => {
        under = button;
      });

      Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scroll });
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => under });
      const page = createShimPage({ timeout: TIMEOUT });

      await page.locator('.b').click();
      expect(scroll).toHaveBeenCalled();
    });

    it('mouse.move() and mouse.click() hit the element under the point', async () => {
      html('<div class="pill">pill</div>');
      const pill = document.querySelector('.pill');

      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => pill });
      const seen = record(['mousemove', 'click']);
      const page = createShimPage({ timeout: TIMEOUT });

      await page.mouse.move(5, 5);
      await page.mouse.click(5, 5);
      expect(seen).toEqual(['mousemove:0', 'mousemove:0', 'click:0']);
    });

    it('fill() replaces an input value and fires input', async () => {
      html('<input data-blok-testid="find-input" value="old">');
      const input = document.querySelector('input');
      const onInput = vi.fn();

      input?.addEventListener('input', onInput);
      const page = createShimPage({ timeout: TIMEOUT });

      await page.getByTestId('find-input').fill('word');
      expect(input?.value).toBe('word');
      expect(onInput).toHaveBeenCalled();
      expect(input).toHaveFocus();
    });
  });

  describe('keyboard', () => {
    it('press() sends modifiers and key with key and code, ControlOrMeta following the platform', async () => {
      html('<input>');
      document.querySelector('input')?.focus();
      const seen: string[] = [];

      document.addEventListener('keydown', (event) => seen.push(`${event.key}|${event.code}|${event.metaKey || event.ctrlKey}|${event.altKey}`));
      const page = createShimPage({ timeout: TIMEOUT, mac: true });

      await page.keyboard.press('ControlOrMeta+KeyJ');
      await page.keyboard.press('Meta+Alt+f');
      await page.keyboard.press('Enter');
      expect(seen).toEqual(['Meta|MetaLeft|true|false', 'j|KeyJ|true|false', 'Meta|MetaLeft|true|false', 'Alt|AltLeft|true|true', 'f|KeyF|true|true', 'Enter|Enter|false|false']);
    });

    it('type() sends keydown for each character and inserts the ones not prevented', async () => {
      html('<input>');
      const input = document.querySelector('input');

      input?.focus();
      input?.addEventListener('keydown', (event) => {
        if (event.key === '@') event.preventDefault();
      });
      const codes: string[] = [];

      document.addEventListener('keydown', (event) => codes.push(event.code));
      const page = createShimPage({ timeout: TIMEOUT });

      await page.keyboard.type('a/@');
      expect(input?.value).toBe('a/');
      expect(codes).toEqual(['KeyA', 'Slash', 'Digit2']);
    });
  });

  describe('page', () => {
    it('evaluate() runs the function with a copy of the argument', async () => {
      const page = createShimPage({ timeout: TIMEOUT });
      const input = { n: 1 };

      await expect(page.evaluate((arg: { n: number }) => {
        Object.assign(arg, { n: 2 });

        return arg.n + 1;
      }, input)).resolves.toBe(3);
      expect(input.n).toBe(1);
    });

    it('waitForFunction() resolves once the function returns truthy, and times out otherwise', async () => {
      const page = createShimPage({ timeout: TIMEOUT });
      let ready = false;

      setTimeout(() => {
        ready = true;
      }, 30);
      await expect(page.waitForFunction(() => ready)).resolves.toBeDefined();
      await expect(page.waitForFunction(() => false)).rejects.toThrow(/Timed out/);
    });
  });
});

describe('keepHostStill', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('focuses without scrolling, so a card that opens does not pull the Menus page to itself', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');

    keepHostStill(window);
    const field = document.createElement('input');

    document.body.append(field);
    field.focus({ focusVisible: true });

    expect(focus).toHaveBeenCalledWith({ focusVisible: true, preventScroll: true });
    expect(field).toHaveFocus();
  });

  it('scrolls an element into view inside the frame only, leaving the page and the card where they were', () => {
    const card = document.createElement('div');
    const frame = document.createElement('iframe');

    card.append(frame);
    document.body.append(card);
    const inner = frame.contentWindow as (Window & typeof globalThis) | null;
    const scroll = { card: 40, page: 1200 };

    Object.defineProperty(card, 'scrollTop', { configurable: true, get: () => scroll.card, set: (value: number) => { scroll.card = value; } });
    Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, get: () => scroll.page, set: (value: number) => { scroll.page = value; } });
    if (inner === null) {
      throw new Error('no frame window');
    }
    const native = vi.fn(() => {
      scroll.card = 0;
      scroll.page = 3000;
    });

    inner.Element.prototype.scrollIntoView = native;
    keepHostStill(inner);
    const target = inner.document.createElement('div');

    inner.document.body.append(target);
    target.scrollIntoView({ block: 'center' });

    expect(native).toHaveBeenCalledWith({ block: 'center' });
    expect(scroll).toEqual({ card: 40, page: 1200 });
    Reflect.deleteProperty(document.documentElement, 'scrollTop');
  });
});
