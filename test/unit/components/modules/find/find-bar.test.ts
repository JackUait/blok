import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import { FindBar } from '../../../../../src/components/modules/find/find-bar';
import type { FindBarCallbacks } from '../../../../../src/components/modules/find/find-bar';
import { DATA_ATTR } from '../../../../../src/components/constants/data-attributes';
import { menuWidthPx } from '../../../../../src/components/utils/popover/menu-width';
import { IconArrowUpSmall20, IconCrossSmall20, IconLetterCase20, IconReplaceLoop20, IconReturn16 } from '../../../../../src/components/icons';
import { HINT_DELAY, destroy as destroyTooltip } from '../../../../../src/components/utils/tooltip';

const t = (key: string, vars?: Record<string, string | number>): string =>
  vars === undefined ? key : `${key}${JSON.stringify(vars)}`;

const makeCallbacks = (): { [K in keyof FindBarCallbacks]: ReturnType<typeof vi.fn> } & FindBarCallbacks => {
  const callbacks = {
    onQueryChange: vi.fn(),
    onNext: vi.fn(),
    onPrevious: vi.fn(),
    onClose: vi.fn(),
    onOptionsChange: vi.fn(),
    onReplace: vi.fn(),
    onReplaceAll: vi.fn(),
    onReplaceChange: vi.fn(),
  };

  return callbacks;
};

const byTestId = <T extends HTMLElement = HTMLElement>(root: HTMLElement, id: string): T => {
  const found = root.querySelector<T>(`[data-blok-testid="${id}"]`);

  if (found === null) {
    throw new Error(`No element with data-blok-testid="${id}"`);
  }

  return found;
};

const button = (root: HTMLElement, label: string): HTMLButtonElement => {
  const found = Array.from(root.querySelectorAll('button')).find((el) => el.getAttribute('aria-label') === label);

  if (found === undefined) {
    throw new Error(`No button labelled ${label}`);
  }

  return found;
};

const press = (target: HTMLElement, init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });

  target.dispatchEvent(event);

  return event;
};

const type = (input: HTMLInputElement, value: string): void => {
  Object.assign(input, { value });
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

/** jsdom has neither `CSS.supports` nor `KeyframeEffect`; `linear` says whether this engine parses linear(). */
const stubEngine = (linear: boolean): void => {
  Object.defineProperty(CSS, 'supports', {
    value: (_property: string, value: string): boolean => linear || !value.includes('linear('),
    configurable: true,
    writable: true,
  });
  vi.stubGlobal('KeyframeEffect', class { public get pseudoElement(): string | null { return null; } });
};

describe('FindBar', () => {
  let callbacks: ReturnType<typeof makeCallbacks>;
  let bar: FindBar;

  const create = (isMac = true): FindBar => {
    const created = new FindBar({ t, callbacks, isMac });

    document.body.appendChild(created.element);

    return created;
  };

  const findInput = (): HTMLInputElement => byTestId<HTMLInputElement>(bar.element, 'find-input');
  const replaceInput = (): HTMLInputElement => byTestId<HTMLInputElement>(bar.element, 'find-replace-input');
  const replaceAll = (): HTMLButtonElement => byTestId<HTMLButtonElement>(bar.element, 'find-replace-all');
  const drawingOf = (markup: string): string => new DOMParser().parseFromString(markup, 'text/html').querySelector('path')?.getAttribute('d') ?? '';

  beforeEach(() => {
    vi.clearAllMocks();
    callbacks = makeCallbacks();
    bar = create();
  });

  afterEach(() => {
    bar.destroy();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('structure', () => {
    it('makes the dock a keyboard owner so Blok stands down inside it', () => {
      expect(bar.element.hasAttribute(DATA_ATTR.keyboardOwner)).toBe(true);
    });

    it('exposes the bar as a search landmark with a labelled search field', () => {
      expect(bar.element.querySelector('[role="search"]')).not.toBeNull();
      expect(findInput().type).toBe('search');
      expect(findInput().getAttribute('aria-label')).toBe('find.placeholder');
      expect(findInput().placeholder).toBe('find.placeholder');
    });

    it('invites a replace too in an editor that can be edited', () => {
      bar.open({ readOnly: false });

      expect(findInput().placeholder).toBe('find.findOrReplace');
      expect(findInput().getAttribute('aria-label')).toBe('find.findOrReplace');
    });

    it('offers only to find in a read-only editor', () => {
      bar.open({ readOnly: false });
      bar.setReadOnly(true);

      expect(findInput().placeholder).toBe('find.placeholder');
      expect(findInput().getAttribute('aria-label')).toBe('find.placeholder');
    });

    it('starts the find field with the input, not a search icon', () => {
      expect(byTestId(bar.element, 'find-field').firstElementChild).toBe(findInput());
      expect(byTestId(bar.element, 'find-field').querySelector('svg')).toBeNull();
    });

    // The shared field look is a filled box with a focus ring. These fields are bare text on the card.
    it('draws both fields bare, without the shared field box', () => {
      expect(byTestId(bar.element, 'find-field').hasAttribute('data-blok-field')).toBe(false);
      expect(byTestId(bar.element, 'find-replace-field').hasAttribute('data-blok-field')).toBe(false);
    });

    it('puts the Replace button after the arrows and before the close, with no control before the field', () => {
      const order = Array.from(byTestId(bar.element, 'find-bar').firstElementChild?.querySelectorAll('[data-blok-testid]') ?? [])
        .map((part) => part.getAttribute('data-blok-testid'))
        .filter((id) => id !== 'find-options-count');

      expect(order).toEqual(['find-field', 'find-input', 'find-counter', 'find-options', 'find-previous', 'find-next', 'find-replace-toggle', 'find-close']);
    });

    it('labels every icon button', () => {
      for (const key of ['find.previous', 'find.next', 'find.close', 'find.options', 'find.toggleReplace']) {
        expect(button(bar.element, key).type).toBe('button');
      }
    });

    it('draws the Replace button as the loop', () => {
      expect(drawingOf(byTestId(bar.element, 'find-replace-toggle').innerHTML)).toBe(drawingOf(IconReplaceLoop20));
    });

    it('closes with the small cross', () => {
      expect(button(bar.element, 'find.close').querySelector('path')?.getAttribute('d')).toBe(drawingOf(IconCrossSmall20));
    });

    // The small arrow is as wide as the small cross. A full-size one stands out of the row.
    it('steps with the small arrow, one drawing for both ways', () => {
      expect(button(bar.element, 'find.previous').querySelector('path')?.getAttribute('d')).toBe(drawingOf(IconArrowUpSmall20));
      expect(button(bar.element, 'find.next').querySelector('path')?.getAttribute('d')).toBe(drawingOf(IconArrowUpSmall20));
    });

    // find.css turns the arrow down by this attribute.
    it('marks Next, and only Next, as the arrow to turn down', () => {
      expect(button(bar.element, 'find.next').hasAttribute('data-blok-find-next')).toBe(true);
      expect(button(bar.element, 'find.previous').hasAttribute('data-blok-find-next')).toBe(false);
    });

    it('marks search options with Aa, not a gear', () => {
      const drawing = new DOMParser().parseFromString(IconLetterCase20, 'text/html').querySelector('path')?.getAttribute('d');

      expect(drawing).toBeTruthy();
      expect(button(bar.element, 'find.options').querySelector('path')?.getAttribute('d')).toBe(drawing);
    });

    it('announces the counter politely', () => {
      expect(byTestId(bar.element, 'find-counter').getAttribute('aria-live')).toBe('polite');
    });

    it('starts closed and hidden', () => {
      expect(bar.isOpen).toBe(false);
      expect(bar.element.hidden).toBe(true);
    });
  });

  describe('open', () => {
    it('shows the bar and focuses the find field', () => {
      bar.open({ readOnly: false });

      expect(bar.isOpen).toBe(true);
      expect(bar.element.hidden).toBe(false);
      expect(findInput()).toHaveFocus();
    });

    it('prefills the query, reports it, and selects it', () => {
      bar.open({ query: 'needle', readOnly: false });

      expect(findInput().value).toBe('needle');
      expect(bar.query).toBe('needle');
      expect(callbacks.onQueryChange).toHaveBeenCalledWith('needle');
      expect(findInput().selectionStart).toBe(0);
      expect(findInput().selectionEnd).toBe('needle'.length);
    });

    it('does not report a query when none is given', () => {
      bar.open({ readOnly: false });

      expect(callbacks.onQueryChange).not.toHaveBeenCalled();
    });

    it('when already open, refocuses and selects all without clearing', () => {
      bar.open({ readOnly: false });
      type(findInput(), 'abc');
      replaceInput().focus();

      bar.open({ readOnly: false });

      expect(findInput()).toHaveFocus();
      expect(findInput().value).toBe('abc');
      expect(findInput().selectionStart).toBe(0);
      expect(findInput().selectionEnd).toBe(3);
    });

    it('when already open, takes a new query, reports it, and selects it', () => {
      bar.open({ readOnly: false });
      type(findInput(), 'old');
      vi.clearAllMocks();

      bar.open({ query: 'new', readOnly: false });

      expect(findInput().value).toBe('new');
      expect(callbacks.onQueryChange).toHaveBeenCalledWith('new');
      expect(findInput()).toHaveFocus();
      expect(findInput().selectionStart).toBe(0);
      expect(findInput().selectionEnd).toBe('new'.length);
    });

    it('reports the kept query again when reopened', () => {
      bar.open({ query: 'kept', readOnly: false });
      bar.close();
      vi.clearAllMocks();

      bar.open({ readOnly: false });

      expect(callbacks.onQueryChange).toHaveBeenCalledWith('kept');
    });

    it('opens the replace row when asked', () => {
      bar.open({ readOnly: false });

      expect(byTestId(bar.element, 'find-replace-row').hidden).toBe(true);

      bar.open({ replace: true, readOnly: false });

      expect(byTestId(bar.element, 'find-replace-row').hidden).toBe(false);
      expect(button(bar.element, 'find.toggleReplace').getAttribute('aria-expanded')).toBe('true');
    });
  });

  describe('close button tooltip', () => {
    // The tooltip is a singleton; afterEach empties <body> and detaches it. The bar binds on construction.
    // Matches the delay FindBar passes to onHover.
    const FIND_HINT_DELAY = 400;
    const closeTooltipText = (isMac: boolean): string => {
      bar.destroy();
      destroyTooltip();
      bar = create(isMac);
      vi.useFakeTimers();
      try {
        byTestId<HTMLButtonElement>(bar.element, 'find-close').dispatchEvent(new MouseEvent('mouseenter'));
        vi.advanceTimersByTime(FIND_HINT_DELAY);
      } finally {
        vi.useRealTimers();
      }

      return document.getElementById('blok-tooltip')?.textContent ?? '';
    };

    it('names the key as Esc on macOS', () => {
      const text = closeTooltipText(true);

      expect(text).toContain('Esc');
      expect(text).not.toContain('⎋');
    });

    it('names the key as Esc elsewhere', () => {
      expect(closeTooltipText(false)).toContain('Esc');
    });
  });

  describe('replace toggle', () => {
    it('says Replace on hover, and keeps its label for screen readers', () => {
      bar.destroy();
      destroyTooltip();
      bar = create();
      const toggle = byTestId<HTMLButtonElement>(bar.element, 'find-replace-toggle');

      vi.useFakeTimers();
      try {
        toggle.focus();
        toggle.dispatchEvent(new MouseEvent('mouseenter'));
        toggle.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        vi.advanceTimersByTime(HINT_DELAY);
      } finally {
        vi.useRealTimers();
      }

      expect(document.getElementById('blok-tooltip')?.textContent).toBe('find.replace');
      expect(toggle.getAttribute('aria-label')).toBe('find.toggleReplace');
    });
  });

  describe('close', () => {
    it('is immediately closed and non-interactive', () => {
      bar.open({ readOnly: false });
      bar.close();

      expect(bar.isOpen).toBe(false);
      expect(bar.element.hasAttribute('inert')).toBe(true);
    });

    it('ends hidden once the exit animation is over', () => {
      bar.open({ readOnly: false });
      bar.close();

      // `hidden` lands at once; find.css keeps it painted through the exit.
      expect(bar.element.hidden).toBe(true);
    });

    it('stops reacting to its buttons after closing', () => {
      bar.open({ readOnly: false });
      bar.setResults({ current: 0, total: 3 });
      bar.close();

      button(bar.element, 'find.next').click();

      expect(callbacks.onNext).not.toHaveBeenCalled();
    });

    it('can reopen after closing', () => {
      bar.open({ readOnly: false });
      bar.close();
      bar.open({ readOnly: false });

      expect(bar.isOpen).toBe(true);
      expect(bar.element.hidden).toBe(false);
      expect(bar.element.hasAttribute('inert')).toBe(false);
    });
  });

  describe('find field keys', () => {
    beforeEach(() => {
      bar.open({ readOnly: false });
    });

    it('reports every edit', () => {
      type(findInput(), 'a');
      type(findInput(), 'ab');

      expect(callbacks.onQueryChange).toHaveBeenNthCalledWith(1, 'a');
      expect(callbacks.onQueryChange).toHaveBeenNthCalledWith(2, 'ab');
    });

    it('goes to the next match on Enter', () => {
      const event = press(findInput(), { key: 'Enter' });

      expect(callbacks.onNext).toHaveBeenCalledTimes(1);
      expect(callbacks.onPrevious).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });

    it('goes to the previous match on Shift+Enter', () => {
      press(findInput(), { key: 'Enter', shiftKey: true });

      expect(callbacks.onPrevious).toHaveBeenCalledTimes(1);
      expect(callbacks.onNext).not.toHaveBeenCalled();
    });

    it('goes to the next match on ArrowDown', () => {
      const event = press(findInput(), { key: 'ArrowDown' });

      expect(callbacks.onNext).toHaveBeenCalledTimes(1);
      expect(callbacks.onPrevious).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });

    it('goes to the previous match on ArrowUp', () => {
      const event = press(findInput(), { key: 'ArrowUp' });

      expect(callbacks.onPrevious).toHaveBeenCalledTimes(1);
      expect(callbacks.onNext).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });

    it.each([
      { shiftKey: true },
      { altKey: true },
      { metaKey: true },
      { ctrlKey: true },
    ])('leaves a modified arrow to the field (%o)', (modifier) => {
      const up = press(findInput(), { key: 'ArrowUp', ...modifier });
      const down = press(findInput(), { key: 'ArrowDown', ...modifier });

      expect(callbacks.onPrevious).not.toHaveBeenCalled();
      expect(callbacks.onNext).not.toHaveBeenCalled();
      expect(up.defaultPrevented).toBe(false);
      expect(down.defaultPrevented).toBe(false);
    });

    it('ignores arrows while an IME is composing', () => {
      press(findInput(), { key: 'ArrowDown', isComposing: true });

      expect(callbacks.onNext).not.toHaveBeenCalled();
    });

    it('ignores Enter while an IME is composing', () => {
      press(findInput(), { key: 'Enter', isComposing: true });

      expect(callbacks.onNext).not.toHaveBeenCalled();
    });

    it('closes on Escape', () => {
      const event = press(findInput(), { key: 'Escape' });

      expect(callbacks.onClose).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    });
  });

  describe('search options', () => {
    const optionsButton = (): HTMLButtonElement => button(bar.element, 'find.options');
    const row = (label: string): HTMLElement => {
      const found = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]'))
        .find((el) => (el.textContent ?? '').includes(label));

      if (found === undefined) {
        throw new Error(`No menu row ${label}`);
      }

      return found;
    };
    const menuRows = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]'));

    beforeEach(() => {
      bar.open({ readOnly: false });
    });

    it('folds match case and whole word into one menu button', () => {
      expect(optionsButton().getAttribute('aria-haspopup')).toBe('menu');
      expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
      expect(Array.from(bar.element.querySelectorAll('button')).some((el) =>
        el.getAttribute('aria-label') === 'find.matchCase' || el.getAttribute('aria-label') === 'find.wholeWord')).toBe(false);
    });

    // The lock sets overflow on <body>, and that cuts a smooth scroll to a match short: the page jumps.
    it('leaves the page free to scroll while the options menu is open', () => {
      optionsButton().click();

      expect(document.body.style.overflow).not.toBe('hidden');
      expect(document.body.hasAttribute('data-blok-scroll-locked')).toBe(false);
      expect(menuRows()).toHaveLength(2);
    });

    it('opens the options menu at its table width, in the editor locale', () => {
      for (const code of ['en', 'el']) {
        bar.destroy();
        bar = new FindBar({ t, callbacks, isMac: true, locale: () => code });
        document.body.appendChild(bar.element);
        bar.open({ readOnly: false });
        optionsButton().click();

        const menu = document.querySelector<HTMLElement>('[data-blok-find-options-menu]');

        expect(menu?.style.getPropertyValue('--width')).toBe(menuWidthPx('find-options', code));
        optionsButton().click();
      }
      expect(menuWidthPx('find-options', 'el')).not.toBe('240px');
    });

        it('opens a menu with a checkbox row per option', () => {
      optionsButton().click();

      expect(optionsButton().getAttribute('aria-expanded')).toBe('true');
      expect(menuRows()).toHaveLength(2);
      expect(row('find.matchCase').getAttribute('aria-checked')).toBe('false');
      expect(row('find.wholeWord').getAttribute('aria-checked')).toBe('false');
    });

    it('starts each row with its label, and ends a row that is on with a check', () => {
      optionsButton().click();

      menuRows().forEach((item) => {
        expect(item.querySelector('[data-blok-testid="popover-item-icon"]')).toBeNull();
        expect(item.lastElementChild?.getAttribute('data-blok-testid')).toBe('popover-item-trailing-icon');
        expect(item.lastElementChild?.querySelector('svg')).not.toBeNull();
      });
    });

    it('toggles an option from its row and keeps the menu open', () => {
      optionsButton().click();
      row('find.matchCase').click();

      expect(row('find.matchCase').getAttribute('aria-checked')).toBe('true');
      expect(bar.options).toEqual({ matchCase: true, wholeWord: false });
      expect(callbacks.onOptionsChange).toHaveBeenLastCalledWith({ matchCase: true, wholeWord: false });
      expect(optionsButton().getAttribute('aria-expanded')).toBe('true');

      row('find.wholeWord').click();
      row('find.matchCase').click();

      expect(callbacks.onOptionsChange).toHaveBeenLastCalledWith({ matchCase: false, wholeWord: true });
      expect(row('find.matchCase').getAttribute('aria-checked')).toBe('false');
    });

    it('marks the button while any option is on', () => {
      expect(optionsButton().hasAttribute('data-blok-find-options-active')).toBe(false);

      press(findInput(), { key: '∑', code: 'KeyW', altKey: true });

      expect(optionsButton().hasAttribute('data-blok-find-options-active')).toBe(true);

      press(findInput(), { key: '∑', code: 'KeyW', altKey: true });

      expect(optionsButton().hasAttribute('data-blok-find-options-active')).toBe(false);
    });

    it('shows how many options are on, on the button', () => {
      const count = (): HTMLElement | null => optionsButton().querySelector('[data-blok-testid="find-options-count"]');

      expect(count()?.hidden).toBe(true);

      press(findInput(), { key: '∑', code: 'KeyW', altKey: true });

      expect(count()?.hidden).toBe(false);
      expect(count()?.textContent).toBe('1');

      press(findInput(), { key: 'ç', code: 'KeyC', altKey: true });

      expect(count()?.textContent).toBe('2');

      press(findInput(), { key: '∑', code: 'KeyW', altKey: true });
      press(findInput(), { key: 'ç', code: 'KeyC', altKey: true });

      expect(count()?.hidden).toBe(true);
    });

    it('closes only the menu on Escape', () => {
      optionsButton().click();
      press(row('find.matchCase'), { key: 'Escape' });

      expect(callbacks.onClose).not.toHaveBeenCalled();
      expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
      expect(menuRows()).toHaveLength(0);
      expect(bar.isOpen).toBe(true);
    });

    it('closes the menu with the bar', () => {
      optionsButton().click();
      bar.close();

      expect(menuRows()).toHaveLength(0);
    });

    it('reads Alt+C and Alt+W by key code, since macOS Option changes event.key', () => {
      const matchCase = press(findInput(), { key: 'ç', code: 'KeyC', altKey: true });

      expect(callbacks.onOptionsChange).toHaveBeenLastCalledWith({ matchCase: true, wholeWord: false });
      expect(matchCase.defaultPrevented).toBe(true);

      press(findInput(), { key: '∑', code: 'KeyW', altKey: true });

      expect(callbacks.onOptionsChange).toHaveBeenLastCalledWith({ matchCase: true, wholeWord: true });

      optionsButton().click();

      expect(row('find.matchCase').getAttribute('aria-checked')).toBe('true');
      expect(row('find.wholeWord').getAttribute('aria-checked')).toBe('true');
    });

    it('also takes Alt+C from the replace field', () => {
      bar.open({ replace: true, readOnly: false });
      press(replaceInput(), { key: 'ç', code: 'KeyC', altKey: true });

      expect(callbacks.onOptionsChange).toHaveBeenLastCalledWith({ matchCase: true, wholeWord: false });
    });

    it('leaves plain C alone', () => {
      press(findInput(), { key: 'c', code: 'KeyC' });

      expect(callbacks.onOptionsChange).not.toHaveBeenCalled();
    });
  });

  describe('navigation buttons', () => {
    beforeEach(() => {
      bar.open({ readOnly: false });
    });

    it('are disabled with no matches', () => {
      bar.setResults({ current: -1, total: 0 });

      expect(button(bar.element, 'find.next').disabled).toBe(true);
      expect(button(bar.element, 'find.previous').disabled).toBe(true);
    });

    it('call next and previous', () => {
      bar.setResults({ current: 0, total: 2 });

      button(bar.element, 'find.next').click();
      button(bar.element, 'find.previous').click();

      expect(callbacks.onNext).toHaveBeenCalledTimes(1);
      expect(callbacks.onPrevious).toHaveBeenCalledTimes(1);
    });

    it('close from the close button', () => {
      button(bar.element, 'find.close').click();

      expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('counter', () => {
    const counter = (): string => byTestId(bar.element, 'find-counter').textContent ?? '';

    beforeEach(() => {
      bar.open({ readOnly: false });
    });

    it('is empty with no query', () => {
      bar.setResults({ current: -1, total: 0 });

      expect(counter()).toBe('');
    });

    it('shows a one-based position out of the total', () => {
      type(findInput(), 'a');
      bar.setResults({ current: 2, total: 7 });

      expect(counter()).toBe('find.count{"current":3,"total":7}');
    });

    it('says there are no results for a query that matches nothing', () => {
      type(findInput(), 'zzz');
      bar.setResults({ current: -1, total: 0 });

      expect(counter()).toBe('find.notFound');
    });

    describe('with nothing found', () => {
      const hiddenParts = (): Record<string, boolean> => Object.fromEntries(
        ['find-options', 'find-previous', 'find-next', 'find-replace-toggle', 'find-close']
          .map((id) => [id, byTestId<HTMLButtonElement>(bar.element, id).hasAttribute('hidden')])
      );
      const ALL_SHOWN = { 'find-options': false, 'find-previous': false, 'find-next': false, 'find-replace-toggle': false, 'find-close': false };

      beforeEach(() => {
        bar.open({ readOnly: false });
      });

      it('hides the options, the arrows and the Replace button, and keeps the close', () => {
        type(findInput(), 'zzz');
        bar.setResults({ current: -1, total: 0 });

        expect(hiddenParts()).toEqual({ 'find-options': true, 'find-previous': true, 'find-next': true, 'find-replace-toggle': true, 'find-close': false });
      });

      // The spacers between button groups would leave a wide gap before the close.
      it('drops the spacers between the hidden groups too', () => {
        const spacers = (): boolean[] => Array.from(bar.element.querySelectorAll<HTMLElement>('[data-blok-find-divider]')).map((spacer) => spacer.hasAttribute('hidden'));

        expect(spacers()).toEqual([false, false]);

        type(findInput(), 'zzz');
        bar.setResults({ current: -1, total: 0 });

        expect(spacers()).toEqual([true, true]);

        bar.setResults({ current: 0, total: 2 });

        expect(spacers()).toEqual([false, false]);
      });

      it('shows them all while the field is empty', () => {
        bar.setResults({ current: -1, total: 0 });

        expect(hiddenParts()).toEqual(ALL_SHOWN);
      });

      it('brings them back when a match shows up', () => {
        type(findInput(), 'zzz');
        bar.setResults({ current: -1, total: 0 });
        bar.setResults({ current: 0, total: 2 });

        expect(hiddenParts()).toEqual(ALL_SHOWN);
      });

      it('keeps the Replace button hidden in a read-only editor once matches are back', () => {
        bar.setReadOnly(true);
        type(findInput(), 'zzz');
        bar.setResults({ current: -1, total: 0 });
        bar.setResults({ current: 0, total: 2 });

        expect(hiddenParts()).toEqual({ ...ALL_SHOWN, 'find-replace-toggle': true });
      });

      it('moves focus from a button it hides back to the find field', () => {
        type(findInput(), 'zzz');
        byTestId<HTMLButtonElement>(bar.element, 'find-options').focus();
        bar.setResults({ current: -1, total: 0 });

        expect(findInput()).toHaveFocus();
      });
    });
  });

  describe('counter roll', () => {
    const interpolate = (key: string, vars?: Record<string, string | number>): string =>
      key === 'find.count' && vars !== undefined ? `${vars.current} of ${vars.total}` : key;
    const counter = (): HTMLElement => byTestId(bar.element, 'find-counter');
    const roll = (): HTMLElement | null => counter().querySelector('[data-blok-find-roll]');

    beforeEach(() => {
      bar.destroy();
      bar = new FindBar({ t: interpolate, callbacks, isMac: true });
      document.body.appendChild(bar.element);
      bar.open({ readOnly: false });
      type(findInput(), 'a');
      bar.setResults({ current: 15, total: 20 });
    });

    it('rolls only the digits that changed, up when the number grows', () => {
      bar.setResults({ current: 18, total: 20 });

      expect(roll()?.textContent).toBe('9');
      expect(roll()?.getAttribute('data-blok-find-roll')).toBe('up');
      expect(roll()?.getAttribute('data-blok-find-roll-from')).toBe('6');
      expect(counter().textContent).toBe('19 of 20');
    });

    it('rolls down when the number shrinks', () => {
      bar.setResults({ current: 13, total: 20 });

      expect(roll()?.textContent).toBe('4');
      expect(roll()?.getAttribute('data-blok-find-roll')).toBe('down');
      expect(roll()?.getAttribute('data-blok-find-roll-from')).toBe('6');
      expect(counter().textContent).toBe('14 of 20');
    });

    it('rolls the whole number when its length changes', () => {
      bar.setResults({ current: 8, total: 20 });

      expect(roll()?.textContent).toBe('9');
      expect(roll()?.getAttribute('data-blok-find-roll-from')).toBe('16');
      expect(counter().textContent).toBe('9 of 20');
    });

    it('does not roll when the total changes', () => {
      bar.setResults({ current: 16, total: 21 });

      expect(roll()).toBeNull();
      expect(counter().textContent).toBe('17 of 21');
    });
  });

  describe('no-results state', () => {
    const field = (): HTMLElement => byTestId(bar.element, 'find-field');

    beforeEach(() => {
      bar.open({ readOnly: false });
      type(findInput(), 'zzz');
    });

    it('tints the field, without a shake', () => {
      bar.setResults({ current: -1, total: 0 });

      expect(field().hasAttribute('data-blok-find-empty')).toBe(true);
      expect(field().hasAttribute('data-blok-find-shake')).toBe(false);
      expect(findInput().getAttribute('aria-invalid')).toBe('true');
    });

    it('clears the tint once there are results again', () => {
      bar.setResults({ current: -1, total: 0 });
      bar.setResults({ current: 0, total: 1 });

      expect(field().hasAttribute('data-blok-find-empty')).toBe(false);
      expect(findInput().hasAttribute('aria-invalid')).toBe(false);
    });

    it('is not a no-results state when the query is empty', () => {
      type(findInput(), '');
      bar.setResults({ current: -1, total: 0 });

      expect(field().hasAttribute('data-blok-find-empty')).toBe(false);
      expect(field().hasAttribute('data-blok-find-shake')).toBe(false);
    });
  });

  describe('placement', () => {
    const placed = (init: Partial<ConstructorParameters<typeof FindBar>[0]>): FindBar => {
      bar.destroy();
      bar = new FindBar({ t, callbacks, isMac: true, ...init });
      document.body.appendChild(bar.element);
      bar.open({ readOnly: false });

      return bar;
    };

    it('rises into the top layer, above everything on the page', () => {
      bar.open({ readOnly: false });

      expect(bar.element.getAttribute('data-blok-top-layer')).toBe('true');
    });

    it('sits where browsers put their own find bar unless told otherwise', () => {
      bar.open({ readOnly: false });

      expect(bar.element.getAttribute('data-blok-find-placement')).toBe('top-end');
      expect(bar.element.style.getPropertyValue('--blok-find-offset-x')).toBe('');
    });

    it('takes the placement and offset the host configured', () => {
      const configured = placed({ placement: 'bottom-start', offset: { x: 24, y: 80 } });

      expect(configured.element.getAttribute('data-blok-find-placement')).toBe('bottom-start');
      expect(configured.element.style.getPropertyValue('--blok-find-offset-x')).toBe('24px');
      expect(configured.element.style.getPropertyValue('--blok-find-offset-y')).toBe('80px');
    });

    it('falls back to the default spot for a placement it does not know', () => {
      const configured = placed({ placement: 'middle' as unknown as 'top-end', offset: { x: Number.NaN } });

      expect(configured.element.getAttribute('data-blok-find-placement')).toBe('top-end');
      expect(configured.element.style.getPropertyValue('--blok-find-offset-x')).toBe('');
    });

    it('cannot be moved by the people using the editor', () => {
      bar.open({ readOnly: false });
      bar.element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 800, clientY: 20 }));
      bar.element.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 300, clientY: 400 }));

      expect(bar.element.style.left).toBe('');
      expect(bar.element.style.top).toBe('');
      expect(bar.element.querySelector('[data-blok-testid="find-grip"]')).toBeNull();
    });
  });

  describe('replace', () => {
    beforeEach(() => {
      bar.open({ readOnly: false });
    });

    it('is collapsed by default and opens from its toggle', () => {
      const toggle = button(bar.element, 'find.toggleReplace');

      expect(toggle.getAttribute('aria-expanded')).toBe('false');

      toggle.click();

      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(byTestId(bar.element, 'find-replace-row').hidden).toBe(false);
      expect(replaceInput().placeholder).toBe('find.replacePlaceholder');
    });

    it('reports the replacement as it is typed, for the preview', () => {
      button(bar.element, 'find.toggleReplace').click();
      callbacks.onReplaceChange.mockClear();
      type(replaceInput(), 'dog');

      expect(callbacks.onReplaceChange).toHaveBeenCalledTimes(1);
      expect(bar.replacement).toBe('dog');
    });

    it('reports an empty replacement while the open row is empty, so the preview shows a delete', () => {
      button(bar.element, 'find.toggleReplace').click();

      expect(bar.replacement).toBe('');
    });

    it('reports no replacement once the replace row closes, and the typed one when it opens again', () => {
      const toggle = button(bar.element, 'find.toggleReplace');

      toggle.click();
      type(replaceInput(), 'dog');
      callbacks.onReplaceChange.mockClear();
      toggle.click();

      expect(callbacks.onReplaceChange).toHaveBeenCalledTimes(1);
      expect(bar.replacement).toBeNull();

      toggle.click();

      expect(callbacks.onReplaceChange).toHaveBeenCalledTimes(2);
      expect(bar.replacement).toBe('dog');
    });

    it('puts the caret in the replace field when opened from its toggle', () => {
      button(bar.element, 'find.toggleReplace').click();

      expect(replaceInput()).toHaveFocus();
    });

    it('keeps the caret in the find field when the bar opens with replace', () => {
      bar.close();
      bar.open({ replace: true, readOnly: false });

      expect(findInput()).toHaveFocus();
    });

    it('gives the caret back to the find field when closed from its toggle', () => {
      const toggle = button(bar.element, 'find.toggleReplace');

      toggle.click();
      toggle.click();

      expect(findInput()).toHaveFocus();
    });

    it('closes again from its toggle', () => {
      const toggle = button(bar.element, 'find.toggleReplace');

      toggle.click();
      toggle.click();

      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(byTestId(bar.element, 'find-replace-row').hidden).toBe(true);
    });

    it.each([
      { name: 'Replace all', testId: 'find-replace-all', field: 'replace' },
      { name: 'Replace', testId: 'find-replace', field: 'replace' },
      { name: 'Next', testId: 'find-next', field: 'find' },
    ])('keeps focus in the bar when $name disables itself', ({ testId, field }) => {
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: 0, total: 1 });
      byTestId<HTMLButtonElement>(bar.element, testId).focus();

      bar.setResults({ current: -1, total: 0 });

      expect(field === 'replace' ? replaceInput() : findInput()).toHaveFocus();
    });

    it('disables both replace buttons with no matches', () => {
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: -1, total: 0 });

      expect(byTestId<HTMLButtonElement>(bar.element, 'find-replace').disabled).toBe(true);
      expect(byTestId<HTMLButtonElement>(bar.element, 'find-replace-all').disabled).toBe(true);
    });

    it('disables both replace buttons when no match can be replaced', () => {
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: 0, total: 3, replaceable: 0, currentReplaceable: false });
      replaceInput().value = 'x';

      press(replaceInput(), { key: 'Enter' });
      press(replaceInput(), { key: 'Enter', metaKey: true });

      expect(byTestId<HTMLButtonElement>(bar.element, 'find-replace').disabled).toBe(true);
      expect(byTestId<HTMLButtonElement>(bar.element, 'find-replace-all').disabled).toBe(true);
      expect(byTestId<HTMLButtonElement>(bar.element, 'find-next').disabled).toBe(false);
      expect(callbacks.onReplace).not.toHaveBeenCalled();
      expect(callbacks.onReplaceAll).not.toHaveBeenCalled();
    });

    it('disables only Replace when the current match cannot be replaced but others can', () => {
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: 0, total: 3, replaceable: 2, currentReplaceable: false });
      replaceInput().value = 'x';

      press(replaceInput(), { key: 'Enter' });

      expect(byTestId<HTMLButtonElement>(bar.element, 'find-replace').disabled).toBe(true);
      expect(byTestId<HTMLButtonElement>(bar.element, 'find-replace-all').disabled).toBe(false);
      expect(callbacks.onReplace).not.toHaveBeenCalled();
    });

    describe('hint on a disabled replace button', () => {
      const hoverText = (testId: string): string => {
        vi.useFakeTimers();
        try {
          byTestId<HTMLButtonElement>(bar.element, testId).dispatchEvent(new MouseEvent('mouseenter'));
          vi.runAllTimers();
        } finally {
          vi.useRealTimers();
        }

        return document.getElementById('blok-tooltip')?.textContent ?? '';
      };

      beforeEach(() => {
        bar.destroy();
        destroyTooltip();
        bar = create();
        bar.open({ replace: true, readOnly: false });
      });

      it('says the current match cannot be edited', () => {
        bar.setResults({ current: 0, total: 3, replaceable: 2, currentReplaceable: false });

        expect(hoverText('find-replace')).toContain('find.replaceUnavailable');
      });

      // A plain string line would paint its first word bright ("This match can't be edited").
      it('paints only the label bright, never a word of the reason', () => {
        bar.destroy();
        destroyTooltip();
        bar = new FindBar({ t: (key) => (key === 'find.replaceUnavailable' ? 'This match stays' : key), callbacks, isMac: true });
        document.body.appendChild(bar.element);
        bar.open({ replace: true, readOnly: false });
        bar.setResults({ current: 0, total: 3, replaceable: 2, currentReplaceable: false });

        expect(hoverText('find-replace')).toContain('This match stays');

        const bright = Array.from(document.querySelectorAll<HTMLElement>('#blok-tooltip span')).map((span) => span.textContent);

        expect(bright).toEqual(['find.replace']);
      });

      it('says no match can be edited', () => {
        bar.setResults({ current: 0, total: 3, replaceable: 0, currentReplaceable: false });

        expect(hoverText('find-replace-all')).toContain('find.replaceAllUnavailable');
      });

      it('says the current match already reads like the replacement', () => {
        bar.setResults({ current: 0, total: 3, replaceable: 2, currentReplaceable: false, currentUnchanged: true });

        expect(hoverText('find-replace')).toContain('find.replaceUnchanged');
        expect(hoverText('find-replace')).not.toContain('find.replaceUnavailable');
      });

      it('says every match already reads like the replacement', () => {
        bar.setResults({ current: 0, total: 3, replaceable: 0, currentReplaceable: false, currentUnchanged: true, unchanged: true });

        expect(hoverText('find-replace-all')).toContain('find.replaceUnchanged');
        expect(hoverText('find-replace-all')).not.toContain('find.replaceAllUnavailable');
      });

      it('says there are no results', () => {
        bar.setResults({ current: -1, total: 0 });

        expect(hoverText('find-replace')).toContain('find.notFound');
      });

      it('goes back to the label and shortcut once the button works again', () => {
        bar.setResults({ current: 0, total: 3, replaceable: 2, currentReplaceable: false });
        bar.setResults({ current: 1, total: 3, replaceable: 2, currentReplaceable: true });

        const text = hoverText('find-replace');

        expect(text).not.toContain('find.replaceUnavailable');
        expect(text).toContain('find.replace');
        expect(text).toContain('⏎');
      });
    });

    it('moves focus to the replace field when the focused Replace stops applying', () => {
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: 0, total: 2 });
      byTestId<HTMLButtonElement>(bar.element, 'find-replace').focus();

      bar.setResults({ current: 1, total: 2, replaceable: 1, currentReplaceable: false });

      expect(replaceInput()).toHaveFocus();
    });

    it('replaces from the buttons with the typed text', () => {
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: 0, total: 2 });
      replaceInput().value = 'new';

      byTestId(bar.element, 'find-replace').click();
      replaceAll().click();

      expect(callbacks.onReplace).toHaveBeenCalledWith('new');
      expect(callbacks.onReplaceAll).toHaveBeenCalledWith('new');
      expect(byTestId(bar.element, 'find-replace').textContent).toBe('find.replace');
    });

    describe('replace buttons', () => {
      beforeEach(() => {
        bar.open({ replace: true, readOnly: false });
        bar.setResults({ current: 0, total: 2 });
      });

      it('shows Replace all in plain sight, before Replace, with no menu', () => {
        const actions = byTestId(bar.element, 'find-replace').parentElement;

        expect(Array.from(actions?.children ?? [])).toEqual([replaceAll(), byTestId(bar.element, 'find-replace')]);
        expect(replaceAll().textContent).toBe('find.replaceAll');
        expect(replaceAll().hasAttribute('aria-haspopup')).toBe(false);
        expect(bar.element.querySelector('[data-blok-testid="find-replace-menu"]')).toBeNull();
      });

      it('replaces all from its button and opens nothing', () => {
        replaceInput().value = 'new';
        replaceAll().click();

        expect(callbacks.onReplaceAll).toHaveBeenCalledWith('new');
        expect(callbacks.onReplace).not.toHaveBeenCalled();
        expect(document.querySelector('[data-blok-popover]')).toBeNull();
      });

      it('ends Replace with the Enter sign, the key that presses it', () => {
        expect(drawingOf(byTestId(bar.element, 'find-replace').innerHTML)).toBe(drawingOf(IconReturn16));
      });

      it('names the Replace all shortcut on hover', () => {
        bar.destroy();
        destroyTooltip();
        bar = create();
        bar.open({ replace: true, readOnly: false });
        bar.setResults({ current: 0, total: 2 });

        vi.useFakeTimers();
        try {
          replaceAll().dispatchEvent(new MouseEvent('mouseenter'));
          vi.runAllTimers();
        } finally {
          vi.useRealTimers();
        }

        expect(document.getElementById('blok-tooltip')?.textContent).toContain('⌘⏎');
      });
    });

    it('replaces one on Enter in the replace field', () => {
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: 0, total: 2 });
      replaceInput().value = 'x';

      press(replaceInput(), { key: 'Enter' });

      expect(callbacks.onReplace).toHaveBeenCalledWith('x');
      expect(callbacks.onReplaceAll).not.toHaveBeenCalled();
      expect(callbacks.onNext).not.toHaveBeenCalled();
    });

    it('replaces all on Cmd+Enter on a Mac', () => {
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: 0, total: 2 });
      replaceInput().value = 'x';

      press(replaceInput(), { key: 'Enter', ctrlKey: true });

      expect(callbacks.onReplaceAll).not.toHaveBeenCalled();

      press(replaceInput(), { key: 'Enter', metaKey: true });

      expect(callbacks.onReplaceAll).toHaveBeenCalledWith('x');
      expect(callbacks.onReplace).not.toHaveBeenCalled();
    });

    it('replaces all on Ctrl+Enter elsewhere', () => {
      bar.destroy();
      bar = create(false);
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: 0, total: 2 });
      replaceInput().value = 'x';

      press(replaceInput(), { key: 'Enter', metaKey: true });

      expect(callbacks.onReplaceAll).not.toHaveBeenCalled();

      press(replaceInput(), { key: 'Enter', ctrlKey: true });

      expect(callbacks.onReplaceAll).toHaveBeenCalledWith('x');
    });

    it('does not replace from the keyboard with no matches', () => {
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: -1, total: 0 });

      press(replaceInput(), { key: 'Enter' });
      press(replaceInput(), { key: 'Enter', metaKey: true });

      expect(callbacks.onReplace).not.toHaveBeenCalled();
      expect(callbacks.onReplaceAll).not.toHaveBeenCalled();
    });

    it('closes on Escape in the replace field', () => {
      bar.open({ replace: true, readOnly: false });
      press(replaceInput(), { key: 'Escape' });

      expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('read-only', () => {
    it('hides the replace toggle and row when opened read-only', () => {
      bar.open({ replace: true, readOnly: true });

      expect(button(bar.element, 'find.toggleReplace').hidden).toBe(true);
      expect(byTestId(bar.element, 'find-replace-row').hidden).toBe(true);
    });

    it('hides and restores replace when switched at runtime', () => {
      bar.open({ replace: true, readOnly: false });
      bar.setReadOnly(true);

      expect(button(bar.element, 'find.toggleReplace').hidden).toBe(true);
      expect(byTestId(bar.element, 'find-replace-row').hidden).toBe(true);

      bar.setReadOnly(false);

      expect(button(bar.element, 'find.toggleReplace').hidden).toBe(false);
    });

    it('reports no replacement while read-only', () => {
      bar.open({ replace: true, readOnly: false });
      type(replaceInput(), 'dog');
      callbacks.onReplaceChange.mockClear();
      bar.setReadOnly(true);

      expect(bar.replacement).toBeNull();
      expect(callbacks.onReplaceChange).toHaveBeenCalledTimes(1);
    });

    it('ignores replace keys while read-only', () => {
      bar.open({ replace: true, readOnly: false });
      bar.setResults({ current: 0, total: 1 });
      bar.setReadOnly(true);

      press(replaceInput(), { key: 'Enter' });

      expect(callbacks.onReplace).not.toHaveBeenCalled();
    });
  });

  describe('match map', () => {
    it('draws no match map under the find row', () => {
      bar.open({ readOnly: false });
      type(findInput(), 'a');
      bar.setResults({ current: 1, total: 3 });

      expect(bar.element.querySelector('[data-blok-find-map], [data-blok-find-tick]')).toBeNull();
    });
  });

  describe('motion', () => {
    interface StubAnimation {
      cancel: Mock<() => void>;
      pause: Mock<() => void>;
      playState: AnimationPlayState;
      finished: Promise<void>;
    }

    type Animate = (keyframes: Keyframe[], options?: KeyframeAnimationOptions) => StubAnimation;

    let animate: Mock<Animate>;
    let made: StubAnimation[];
    let cancels: Array<Mock<() => void>>;

    beforeEach(() => {
      made = [];
      cancels = [];
      animate = vi.fn<Animate>(() => {
        const animation: StubAnimation = {
          playState: 'running',
          finished: new Promise<void>(() => undefined),
          cancel: vi.fn(() => {
            animation.playState = 'idle';
          }),
          pause: vi.fn(() => {
            animation.playState = 'paused';
          }),
        };

        made.push(animation);
        cancels.push(animation.cancel);

        return animation;
      });
      Object.defineProperty(Element.prototype, 'animate', { value: animate, configurable: true, writable: true });
      vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: false, media: query })));
      stubEngine(true);
    });

    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'animate');
      Reflect.deleteProperty(CSS, 'supports');
      vi.unstubAllGlobals();
    });

    // The geometry calls only: the bloom also fades the skin on its own ::before animation.
    const skinCalls = (): Array<Parameters<Animate>> => animate.mock.calls.filter((call) =>
      call[1]?.pseudoElement === '::before' && 'width' in call[0][0]);

    it('blooms when it opens', () => {
      bar.open({ readOnly: false });

      expect(skinCalls()).toHaveLength(1);
    });

    it('does not bloom again when a second Mod+F lands on an open bar', () => {
      bar.open({ readOnly: false });
      bar.open({ readOnly: false });

      expect(skinCalls()).toHaveLength(1);
    });

    // Cancelling would snap a half-grown bar to full size for the length of the fade.
    it('freezes the bloom when it closes, so the fade starts from the current frame', () => {
      bar.open({ readOnly: false });
      const opened = made.slice();

      bar.close();

      expect(opened.length).toBeGreaterThan(0);
      expect(opened.every((animation) => animation.pause.mock.calls.length === 1)).toBe(true);
      expect(opened.every((animation) => animation.cancel.mock.calls.length === 0)).toBe(true);
    });

    it('drops the frozen bloom on a quick reopen, so it starts clean', () => {
      bar.open({ readOnly: false });
      const opened = made.slice();

      bar.close();
      bar.open({ readOnly: false });

      expect(opened.every((animation) => animation.cancel.mock.calls.length === 1)).toBe(true);
    });

    it('drops the frozen bloom once the bar has faded out', () => {
      bar.open({ readOnly: false });
      const opened = made.slice();

      bar.close();
      byTestId(bar.element, 'find-input').dispatchEvent(new Event('transitionend', { bubbles: true }));

      expect(opened.every((animation) => animation.cancel.mock.calls.length === 0)).toBe(true);

      bar.element.dispatchEvent(new Event('transitionend', { bubbles: true }));

      expect(opened.every((animation) => animation.cancel.mock.calls.length === 1)).toBe(true);
    });

    // Chrome ends the fade with transitioncancel, not transitionend: display:none lands as it finishes.
    it('drops the frozen bloom when the fade ends by display:none', () => {
      bar.open({ readOnly: false });
      const opened = made.slice();

      bar.close();
      bar.element.dispatchEvent(new Event('transitioncancel', { bubbles: true }));

      expect(opened.every((animation) => animation.cancel.mock.calls.length === 1)).toBe(true);
    });

    it('keeps its motion when a fade is cut short by a reopen', () => {
      bar.open({ readOnly: false });
      bar.close();
      bar.open({ readOnly: false });
      const reopened = made.slice(-3);

      bar.element.dispatchEvent(new Event('transitioncancel', { bubbles: true }));

      expect(reopened.every((animation) => animation.cancel.mock.calls.length === 0)).toBe(true);
    });

    it('drops the frozen bloom when destroyed', () => {
      bar.open({ readOnly: false });
      const opened = made.slice();

      bar.close();
      bar.destroy();

      expect(opened.every((animation) => animation.cancel.mock.calls.length === 1)).toBe(true);
    });

    // pause() on a cancelled animation would bring back its first frame.
    it('does not freeze an animation that already ended', () => {
      bar.open({ readOnly: false, query: 'this', hop: source });
      const counter = byTestId(bar.element, 'find-counter');
      const roll = made.find((_, index) => animate.mock.contexts[index] === counter);

      bar.close();

      expect(roll?.pause).not.toHaveBeenCalled();
      expect(roll?.cancel).toHaveBeenCalledTimes(1);
    });

    it('forgets ended animations, so hops on an open bar do not pile up', () => {
      bar.open({ readOnly: false });

      for (let i = 0; i < 5; i++) {
        bar.open({ readOnly: false, query: 'this', hop: source });
      }
      const counter = byTestId(bar.element, 'find-counter');
      const counterAnimations = made.filter((_, index) => animate.mock.contexts[index] === counter);

      // The last roll is still live: destroy both ends its flight and stops it.
      const ended = counterAnimations.slice(0, -1);

      bar.destroy();

      expect(ended.length).toBeGreaterThan(4);
      expect(ended.every((animation) => animation.cancel.mock.calls.length === 1)).toBe(true);
    });

    it('stretches the skin when the replace row opens on an open bar', () => {
      bar.open({ readOnly: false });
      button(bar.element, 'find.toggleReplace').click();

      expect(skinCalls()).toHaveLength(2);
    });

    it('reads no layout when the replace row does not change', () => {
      const barBox = byTestId(bar.element, 'find-bar');
      const width = vi.spyOn(barBox, 'offsetWidth', 'get');
      const height = vi.spyOn(barBox, 'offsetHeight', 'get');

      // Read-only closes the row, which is already closed.
      bar.setReadOnly(true);

      expect(width).not.toHaveBeenCalled();
      expect(height).not.toHaveBeenCalled();
    });

    it('stretches from the one-row size when the row opens', () => {
      bar.open({ readOnly: false });
      const barBox = byTestId(bar.element, 'find-bar');
      const row = byTestId(bar.element, 'find-replace-row');

      vi.spyOn(barBox, 'offsetWidth', 'get').mockReturnValue(470);
      vi.spyOn(barBox, 'offsetHeight', 'get').mockImplementation(() => (row.hidden ? 44 : 84));
      button(bar.element, 'find.toggleReplace').click();

      expect(skinCalls().at(-1)?.[0][0]).toMatchObject({ height: '44px' });
    });

    it('covers both rows with one bloom when it opens with replace', () => {
      bar.open({ readOnly: false, replace: true });

      expect(skinCalls()).toHaveLength(1);
    });

    it('does not stretch when the replace row closes', () => {
      bar.open({ readOnly: false, replace: true });
      button(bar.element, 'find.toggleReplace').click();

      expect(skinCalls()).toHaveLength(1);
    });

    it('stops the stretch when the replace row closes, so the skin follows the row up', () => {
      bar.open({ readOnly: false });
      const beforeStretch = cancels.length;

      button(bar.element, 'find.toggleReplace').click();
      const stretched = cancels.slice(beforeStretch);

      button(bar.element, 'find.toggleReplace').click();

      expect(stretched.length).toBeGreaterThan(0);
      expect(stretched.every((cancel) => cancel.mock.calls.length === 1)).toBe(true);
    });

    const source = {
      rect: { left: 50, top: 100, width: 30, height: 20 },
      text: 'this',
      font: { family: 'serif', size: '16px', weight: '400', style: 'normal', color: 'rgb(0, 0, 0)' },
    };
    const chip = (): Element | null => bar.element.querySelector('[data-blok-find-hop-chip]');
    const field = (): HTMLElement => byTestId(bar.element, 'find-field');

    it('flies the selected word in and hides the field text until it lands', () => {
      bar.open({ readOnly: false, query: 'this', hop: source });

      expect(chip()).not.toBeNull();
      expect(field().hasAttribute('data-blok-find-hopping')).toBe(true);
      expect(findInput().value).toBe('this');
      expect(findInput()).toHaveFocus();
    });

    it('hops with no bloom when the bar is already open', () => {
      bar.open({ readOnly: false });
      const blooms = skinCalls().length;

      bar.open({ readOnly: false, query: 'this', hop: source });

      expect(chip()).not.toBeNull();
      expect(skinCalls()).toHaveLength(blooms);
    });

    it('ends the hop at once when the reader types', () => {
      bar.open({ readOnly: false, query: 'this', hop: source });

      expect(chip()).not.toBeNull();
      type(findInput(), 'thi');

      expect(chip()).toBeNull();
      expect(field().hasAttribute('data-blok-find-hopping')).toBe(false);
    });

    it('ends the hop when the bar closes', () => {
      bar.open({ readOnly: false, query: 'this', hop: source });

      expect(chip()).not.toBeNull();
      bar.close();

      expect(chip()).toBeNull();
      expect(field().hasAttribute('data-blok-find-hopping')).toBe(false);
    });

    it('shows the counter at once when the reader types mid-flight', () => {
      bar.open({ readOnly: false, query: 'this', hop: source });
      const counter = byTestId(bar.element, 'find-counter');
      const counterCancels = animate.mock.contexts
        .map((context, index) => (context === counter ? cancels[index] : undefined))
        .filter((cancel) => cancel !== undefined);

      expect(counterCancels.length).toBeGreaterThan(0);
      type(findInput(), 'x');

      expect(counterCancels.every((cancel) => cancel.mock.calls.length === 1)).toBe(true);
    });

    const inputFades = (): Keyframe[][] => animate.mock.calls
      .filter((_, index) => animate.mock.contexts[index] === findInput())
      .map(([frames]) => (Array.isArray(frames) ? frames : []))
      .filter((frames) => frames.some((frame) => frame.color === 'transparent'));

    it('fades the field\'s text out when the same word hops in again', () => {
      bar.open({ readOnly: false, query: 'this' });
      bar.open({ readOnly: false, query: 'this', hop: source });

      expect(inputFades()).toHaveLength(1);
    });

    it('does not flash a new word in the field before it hops in', () => {
      bar.open({ readOnly: false, query: 'that' });
      bar.open({ readOnly: false, query: 'this', hop: source });

      expect(inputFades()).toHaveLength(0);
    });

    it('fades the counter out before it rolls back in', () => {
      bar.open({ readOnly: false, query: 'this' });
      const counter = byTestId(bar.element, 'find-counter');
      const before = animate.mock.calls.length;

      bar.open({ readOnly: false, query: 'this', hop: source });
      const roll = animate.mock.calls.slice(before).find((_, index) => animate.mock.contexts[before + index] === counter);
      const frames = Array.isArray(roll?.[0]) ? roll[0] : [];

      expect(frames[0]?.opacity).toBe(1);
      expect(frames.at(-1)?.opacity).toBe(1);
      expect(frames.some((frame) => frame.opacity === 0)).toBe(true);
    });

    it('opens without moving the typed text apart from its field', () => {
      bar.open({ readOnly: false, query: 'this' });

      expect(animate.mock.contexts).not.toContain(findInput());
    });

    it('lands the word without squashing the field', async () => {
      const landed = animate.getMockImplementation();

      animate.mockImplementation((keyframes, options) => {
        const animation = landed?.(keyframes, options);

        if (animation === undefined) {
          throw new Error('no stub');
        }

        return { ...animation, finished: Promise.resolve() };
      });
      bar.open({ readOnly: false });
      const before = animate.mock.calls.length;

      bar.open({ readOnly: false, query: 'this', hop: source });
      await Promise.resolve();
      await Promise.resolve();

      expect(chip()).toBeNull();
      expect(animate.mock.calls.slice(before).some(([frames]) => Array.isArray(frames) && frames.some((frame) => 'scale' in frame))).toBe(false);
    });

    it('rolls the counter back in without passing its place', () => {
      bar.open({ readOnly: false, query: 'this' });
      const counter = byTestId(bar.element, 'find-counter');
      const before = animate.mock.calls.length;

      bar.open({ readOnly: false, query: 'this', hop: source });
      const roll = animate.mock.calls.slice(before).find((_, index) => animate.mock.contexts[before + index] === counter);
      const frames = Array.isArray(roll?.[0]) ? roll[0] : [];
      const easing = String(frames.find((frame) => String(frame.easing).startsWith('linear('))?.easing ?? '');

      expect(easing).not.toBe('');
      expect(easing.slice(7, -1).split(',').map(Number).every((point) => point <= 1)).toBe(true);
    });

    it('lands without nudging the field\'s text off where the word put it', async () => {
      const landed = animate.getMockImplementation();

      animate.mockImplementation((keyframes, options) => {
        const animation = landed?.(keyframes, options);

        if (animation === undefined) {
          throw new Error('no stub');
        }

        return { ...animation, finished: Promise.resolve() };
      });
      // Already open, so no bloom moves the input too.
      bar.open({ readOnly: false });
      const before = animate.mock.calls.length;

      bar.open({ readOnly: false, query: 'this', hop: source });
      await Promise.resolve();
      await Promise.resolve();

      expect(chip()).toBeNull();
      expect(animate.mock.calls.slice(before).some(([frames], index) => animate.mock.contexts[before + index] === findInput()
        && Array.isArray(frames) && frames.some((frame) => 'translate' in frame))).toBe(false);
    });

    it('keeps the counter text live during the flight', () => {
      bar.open({ readOnly: false, query: 'this', hop: source });
      bar.setResults({ current: 0, total: 3 });

      expect(byTestId(bar.element, 'find-counter').textContent).toBe('find.count{"current":1,"total":3}');
    });
  });

  // Chrome 105-112, Firefox 110-111 and Safari 16 throw on a linear() easing.
  describe('on an engine without linear()', () => {
    const source = {
      rect: { left: 50, top: 100, width: 30, height: 20 },
      text: 'this',
      font: { family: 'serif', size: '16px', weight: '400', style: 'normal', color: 'rgb(0, 0, 0)' },
    };

    beforeEach(() => {
      const animate = (_keyframes: Keyframe[], options?: KeyframeAnimationOptions): { cancel: () => void; finished: Promise<void> } => {
        if (options?.easing?.includes('linear(') === true) {
          throw new TypeError(`Invalid easing: ${options.easing}`);
        }

        return { cancel: vi.fn(), finished: new Promise<void>(() => undefined) };
      };

      Object.defineProperty(Element.prototype, 'animate', { value: animate, configurable: true, writable: true });
      vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: false, media: query })));
      stubEngine(false);
    });

    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'animate');
      Reflect.deleteProperty(CSS, 'supports');
      vi.unstubAllGlobals();
    });

    it('opens on a selected word focused and searching, with no word in flight', () => {
      bar.open({ readOnly: false, query: 'this', hop: source });

      expect(findInput()).toHaveFocus();
      expect(callbacks.onQueryChange).toHaveBeenCalledWith('this');
      expect(bar.element.querySelector('[data-blok-find-hop-chip]')).toBeNull();
      expect(byTestId(bar.element, 'find-field').hasAttribute('data-blok-find-hopping')).toBe(false);
    });

    it('still opens the replace row', () => {
      bar.open({ readOnly: false });
      button(bar.element, 'find.toggleReplace').click();

      expect(callbacks.onReplaceChange).toHaveBeenCalledTimes(1);
      expect(byTestId(bar.element, 'find-replace-row').hidden).toBe(false);
    });
  });

  describe('destroy', () => {
    it('removes the element', () => {
      bar.destroy();

      expect(bar.element.isConnected).toBe(false);
    });

    it('stops reacting to keys', () => {
      bar.open({ readOnly: false });
      const input = findInput();

      bar.destroy();
      document.body.appendChild(bar.element);
      press(input, { key: 'Enter' });

      expect(callbacks.onNext).not.toHaveBeenCalled();
    });
  });
});
