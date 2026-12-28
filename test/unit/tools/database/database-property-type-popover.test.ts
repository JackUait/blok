import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { DatabasePropertyTypePopover } from '../../../../src/tools/database/database-property-type-popover';
import type { PropertyType } from '../../../../src/tools/database/types';
import type { I18n } from '../../../../types';
import { propertyTypeMeta } from '../../../../src/tools/database/database-property-types';
import { HINT_DELAY, destroy as destroyTooltip } from '../../../../src/components/utils/tooltip';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hover, shownHint } from './hint-harness';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';
import { readyPicker } from '../../../../src/components/shared/late-emoji-picker';

const rect = (overrides: Partial<DOMRect>): DOMRect => ({
  x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0,
  toJSON: () => ({}),
  ...overrides,
});

// With the code there, a click opens the picker at once.
beforeAll(async () => {
  await readyPicker.load();
});

describe('DatabasePropertyTypePopover', () => {
  let onSelect: ReturnType<typeof vi.fn<(type: PropertyType, name: string) => void>>;
  let popover: DatabasePropertyTypePopover;
  let anchor: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    onSelect = vi.fn<(type: PropertyType, name: string) => void>();
    anchor = document.createElement('button');
    document.body.appendChild(anchor);
    popover = new DatabasePropertyTypePopover({ onSelect });
  });

  afterEach(() => {
    popover.destroy();
    anchor.remove();
    vi.restoreAllMocks();
  });

  it('draws its scrollbar with the shared thumb, which stays out of the rounded corners', () => {
    popover.open(anchor);

    const card = document.querySelector('[data-blok-database-property-type-popover]');

    expect(card?.querySelector(':scope > [data-blok-scroll-thumb]')).not.toBeNull();
    expect(card?.querySelector('[data-blok-database-property-type-body]')?.hasAttribute('data-blok-thumb-scroller')).toBe(true);
  });

  // notion-motion.md Round 26 §5 (r26-type-qtip.raw): a "?" on the type row hints what the type does. Only Number's
  // text was recorded, so only Number has one. The hint waits Blok's hint delay, on hover only.
  describe('type help', () => {
    const help = (type: string): HTMLElement | null =>
      document.querySelector<HTMLElement>(`[data-blok-database-property-type-option="${type}"] [data-blok-database-property-type-help]`);

    it('hints Number\'s description after the delay, on hover only', () => {
      destroyTooltip();
      vi.useFakeTimers();
      try {
        const i18n = { t: vi.fn((key: string) => key), has: vi.fn(() => true), getEnglishTranslation: vi.fn(() => ''), getLocale: vi.fn(() => 'en') } as unknown as I18n;
        const withHelp = new DatabasePropertyTypePopover({ onSelect, i18n });

        withHelp.open(anchor);
        expect(help('number')).not.toBeNull();

        help('number')?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        vi.advanceTimersByTime(HINT_DELAY);
        expect(shownHint()).toBeNull();

        hover(help('number'));
        vi.advanceTimersByTime(HINT_DELAY - 1);
        expect(shownHint()).toBeNull();
        vi.advanceTimersByTime(1);
        expect(shownHint()).toEqual({ text: 'tools.database.propertyTypeHelpNumber', placement: 'right' });
        // notion-motion.md Round 27 §1: the box's left edge sits 6 after the "?" (hover() puts its right edge at 720).
        expect(document.querySelector<HTMLElement>('[data-blok-testid="tooltip"]')?.style.left).toBe('726px');
        withHelp.destroy();
      } finally {
        vi.useRealTimers();
        destroyTooltip();
      }
    });

    // notion-motion.md Round 27 §1 (r27-tip-*.raw) recorded the text of every type but ID; Round 28 §3 (r28-idtip.raw) read ID's.
    // Blok's Verification is not in Notion's list.
    it('puts a "?" with its own text on every type Notion has, and none on Verification', () => {
      const keyed = new DatabasePropertyTypePopover({ onSelect, hasPeople: true, i18n: { t: (key: string) => key } as unknown as I18n });
      const read: Array<[string, string]> = [
        ['text', 'Text'], ['number', 'Number'], ['select', 'Select'], ['multiSelect', 'MultiSelect'], ['status', 'Status'],
        ['date', 'Date'], ['person', 'Person'], ['files', 'Files'], ['checkbox', 'Checkbox'], ['url', 'Url'], ['email', 'Email'],
        ['phone', 'Phone'], ['formula', 'Formula'], ['relation', 'Relation'], ['rollup', 'Rollup'], ['createdTime', 'CreatedTime'],
        ['createdBy', 'CreatedBy'], ['lastEditedTime', 'LastEditedTime'], ['lastEditedBy', 'LastEditedBy'], ['button', 'Button'],
        ['place', 'Place'], ['uniqueId', 'UniqueId'],
      ];

      destroyTooltip();
      vi.useFakeTimers();
      try {
        keyed.open(anchor);
        for (const [type] of read) expect(help(type), type).not.toBeNull();
        expect(help('verification')).toBeNull();
        for (const [type, suffix] of read) {
          hover(help(type));
          vi.advanceTimersByTime(HINT_DELAY);
          expect(shownHint()?.text, type).toBe(`tools.database.propertyTypeHelp${suffix}`);
          help(type)?.dispatchEvent(new MouseEvent('mouseleave'));
          vi.advanceTimersByTime(HINT_DELAY);
        }
      } finally {
        keyed.destroy();
        vi.useRealTimers();
        destroyTooltip();
      }
    });

    // notion-motion.md Round 28 §3 (r28-idtip.raw): the type help box is `text-align: start`.
    it('lines its help text up at the start', () => {
      const keyed = new DatabasePropertyTypePopover({ onSelect, i18n: { t: (key: string) => key } as unknown as I18n });
      const lines = (): Element | null | undefined => document.querySelector('[data-blok-testid="tooltip-content"]')?.firstElementChild;

      destroyTooltip();
      vi.useFakeTimers();
      try {
        keyed.open(anchor);
        hover(help('uniqueId'));
        vi.advanceTimersByTime(HINT_DELAY);
        expect(lines()?.classList.contains('text-start')).toBe(true);
        expect(lines()?.textContent).toBe('tools.database.propertyTypeHelpUniqueId');
        help('uniqueId')?.dispatchEvent(new MouseEvent('mouseleave'));
        vi.advanceTimersByTime(HINT_DELAY);
      } finally {
        keyed.destroy();
        vi.useRealTimers();
        destroyTooltip();
      }
    });

    // notion-motion.md Round 28 §3 (r28-addprop.raw): the grid's "?" rows step 34 within a group and 48 across a rule,
    // so the rules part Text…Email, Relation…Place and the four automatic types.
    it('parts the header "+" grid into three groups with a rule before Relation and before Created time', () => {
      const grid = new DatabasePropertyTypePopover({ onSelect, layout: 'grid', hasPeople: true });

      grid.open(anchor);
      const body = document.querySelector('[data-blok-database-property-type-grid]');
      const after = [...(body?.querySelectorAll('[data-blok-database-property-type-rule]') ?? [])]
        .map((rule) => rule.nextElementSibling?.getAttribute('data-blok-database-property-type-option'));

      expect(after).toEqual(['relation', 'createdTime']);
      grid.destroy();
    });

    it('keeps the list layout without rules', () => {
      popover.open(anchor);
      expect(document.querySelector('[data-blok-database-property-type-rule]')).toBeNull();
    });

    // notion-motion.md Round 28 §3 (r28-addprop.raw, r28-idtip.png): the header "+" grid has a 14px "?" in every cell too.
    it('puts the "?" in the header "+" grid as well', () => {
      const grid = new DatabasePropertyTypePopover({ onSelect, layout: 'grid', i18n: { t: (key: string) => key } as unknown as I18n });

      destroyTooltip();
      vi.useFakeTimers();
      try {
        grid.open(anchor);
        expect(help('text')).not.toBeNull();
        expect(help('uniqueId')).not.toBeNull();
        hover(help('uniqueId'));
        vi.advanceTimersByTime(HINT_DELAY);
        expect(shownHint()).toEqual({ text: 'tools.database.propertyTypeHelpUniqueId', placement: 'right' });
        help('uniqueId')?.dispatchEvent(new MouseEvent('mouseleave'));
        vi.advanceTimersByTime(HINT_DELAY);
      } finally {
        grid.destroy();
        vi.useRealTimers();
        destroyTooltip();
      }
    });
  });

  describe('open()', () => {
    it('appends a popover element to document body', () => {
      popover.open(anchor);
      const el = document.querySelector('[data-blok-database-property-type-popover]');
      expect(el).not.toBeNull();
    });

    // A top-layer modal pulls focus back into itself; a menu on body would hide under it.
    it('mounts inside the top-layer modal that holds its anchor, and focuses its name field there', () => {
      const dialog = document.createElement('div');
      const named = new DatabasePropertyTypePopover({ onSelect, withNameField: true });

      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('data-blok-top-layer', 'true');
      dialog.appendChild(anchor);
      document.body.appendChild(dialog);
      named.open(anchor);
      const el = document.querySelector('[data-blok-database-property-type-popover]');

      expect(el?.parentElement).toBe(dialog);
      expect(el?.querySelector('[data-blok-database-property-name-input]')).toHaveFocus();
      named.destroy();
      dialog.remove();

      expect(document.querySelector('[data-blok-database-property-type-popover]')).toBeNull();
    });

    // The side peek is in the top layer but not modal: on body the menu would paint under it.
    it('mounts inside a top-layer panel that is not modal, like the side peek', () => {
      const peek = document.createElement('div');

      peek.setAttribute('data-blok-top-layer', 'true');
      peek.appendChild(anchor);
      document.body.appendChild(peek);
      popover.open(anchor);

      expect(document.querySelector('[data-blok-database-property-type-popover]')?.parentElement).toBe(peek);
      popover.destroy();
      peek.remove();
    });

    it('stays on body for a modal outside the top layer', () => {
      const peek = document.createElement('div');

      peek.setAttribute('aria-modal', 'true');
      peek.appendChild(anchor);
      document.body.appendChild(peek);
      popover.open(anchor);

      expect(document.querySelector('[data-blok-database-property-type-popover]')?.parentElement).toBe(document.body);
      popover.destroy();
      peek.remove();
    });

    it('takes the anchor direction so it mirrors in an RTL editor', () => {
      anchor.style.direction = 'rtl';
      popover.open(anchor);
      const el = document.querySelector('[data-blok-database-property-type-popover]');
      expect(el?.getAttribute('dir')).toBe('rtl');
    });

    it('uses fixed positioning for correct scroll behavior', () => {
      popover.open(anchor);
      const el = document.querySelector('[data-blok-database-property-type-popover]') as HTMLElement;
      expect(el.style.position).toBe('fixed');
    });

    it('stays attached when a nested ancestor scrolls after opening', () => {
      const scrollHost = document.createElement('div');

      scrollHost.appendChild(anchor);
      document.body.appendChild(scrollHost);
      const anchorRectSpy = vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(
        rect({ top: 100, bottom: 140, left: 50, right: 90, width: 40, height: 40 })
      );

      popover.open(anchor);
      const el = document.querySelector('[data-blok-database-property-type-popover]') as HTMLElement;

      expect(el.style.top).toBe('144px');

      anchorRectSpy.mockReturnValue(
        rect({ top: 60, bottom: 100, left: 50, right: 90, width: 40, height: 40 })
      );
      scrollHost.dispatchEvent(new Event('scroll'));

      expect(el.style.top).toBe('104px');
    });

    it('flips above the anchor instead of overflowing the viewport bottom', () => {
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(
        rect({ top: 700, bottom: 740, left: 50, right: 90, width: 40, height: 40 })
      );
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function getOffsetHeight(this: HTMLElement): number {
        return this.hasAttribute('data-blok-database-property-type-popover') ? 200 : 0;
      });

      popover.open(anchor);
      const el = document.querySelector('[data-blok-database-property-type-popover]') as HTMLElement;

      // notion-spec-2 §18.5: above, its bottom sits 1px over the button.
      expect(el.style.top).toBe('499px');
      expect(el.getAttribute('data-side')).toBe('top');
    });

    // notion-spec-2 §18.5: too tall for either side, it covers its button with its bottom 11px over the viewport's.
    it('covers the anchor, bottom pinned 11px above the viewport bottom, when it fits neither below nor above', () => {
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(717);
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(
        rect({ top: 390, bottom: 424, left: 50, right: 182, width: 132, height: 34 })
      );
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function getOffsetHeight(this: HTMLElement): number {
        return this.hasAttribute('data-blok-database-property-type-popover') ? 600 : 0;
      });

      popover.open(anchor);
      const el = document.querySelector('[data-blok-database-property-type-popover]') as HTMLElement;

      expect(el.style.top).toBe('106px');
    });

    // notion-spec-2 §18.5: a search shrinks the list and it stays bottom-anchored; it never jumps under the button.
    it('keeps the side it opened on when a search shrinks it', () => {
      const scrollHost = document.createElement('div');
      let height = 600;

      scrollHost.appendChild(anchor);
      document.body.appendChild(scrollHost);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(717);
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(
        rect({ top: 390, bottom: 424, left: 50, right: 182, width: 132, height: 34 })
      );
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function getOffsetHeight(this: HTMLElement): number {
        return this.hasAttribute('data-blok-database-property-type-popover') ? height : 0;
      });

      popover.open(anchor);
      const el = document.querySelector('[data-blok-database-property-type-popover]') as HTMLElement;

      height = 200;
      scrollHost.dispatchEvent(new Event('scroll'));

      expect(el.style.top).toBe('506px');
      expect(el.getAttribute('data-side')).toBe('bottom');
    });

    it('renders every user-addable property type', () => {
      popover.open(anchor);
      const types: PropertyType[] = ['text', 'number', 'select', 'multiSelect', 'status', 'date', 'files', 'checkbox', 'url', 'phone', 'email', 'uniqueId', 'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy'];
      for (const type of types) {
        const item = document.querySelector(`[data-blok-database-property-type-option="${type}"]`);
        expect(item).not.toBeNull();
      }
    });

    it('offers Person only when the host has a people directory', () => {
      popover.open(anchor);
      expect(document.querySelector('[data-blok-database-property-type-option="person"]')).toBeNull();

      const withPeople = new DatabasePropertyTypePopover({ onSelect, hasPeople: true });

      withPeople.open(anchor);
      expect(document.querySelector('[data-blok-database-property-type-option="person"]')).not.toBeNull();
      withPeople.destroy();
    });

    it('names the new property from its name field, as Notion\'s "+" flow does', () => {
      const named = vi.fn<(type: PropertyType, name: string) => void>();
      const flow = new DatabasePropertyTypePopover({ onSelect: named, withNameField: true });

      flow.open(anchor);
      const field = document.querySelector<HTMLInputElement>('[data-blok-database-property-name-input]');

      expect(field).not.toBeNull();
      expect(field).toHaveFocus();
      if (field === null) return;
      field.value = 'Budget';
      field.dispatchEvent(new Event('input'));
      document.querySelector<HTMLElement>('[data-blok-database-property-type-option="number"]')?.click();

      expect(named).toHaveBeenCalledWith('number', 'Budget');
      flow.destroy();
    });

    // notion-spec-2 §18.5: a typed name then Enter makes a Text property with that name.
    it('makes a Text property from the typed name on Enter', () => {
      const named = vi.fn<(type: PropertyType, name: string) => void>();
      const flow = new DatabasePropertyTypePopover({ onSelect: named, withNameField: true });

      flow.open(anchor);
      const field = document.querySelector<HTMLInputElement>('[data-blok-database-property-name-input]');

      if (field === null) throw new Error('no name field');
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(named).not.toHaveBeenCalled();
      field.value = 'Budget';
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

      expect(named).toHaveBeenCalledWith('text', 'Budget');
      expect(flow.isOpen).toBe(false);
      flow.destroy();
    });

    // notion-spec-2 §18.5: arrows highlight a type, Enter makes it at once.
    it('walks the shown types with the arrows and makes the highlighted one on Enter', () => {
      const named = vi.fn<(type: PropertyType, name: string) => void>();
      const flow = new DatabasePropertyTypePopover({ onSelect: named, withNameField: true });

      flow.open(anchor);
      const field = document.querySelector<HTMLInputElement>('[data-blok-database-property-name-input]');
      const key = (k: string): void => {
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      };
      const active = (): string[] => [...document.querySelectorAll('[data-blok-database-property-type-option-active]')]
        .map((el) => el.getAttribute('data-blok-database-property-type-option') ?? '');

      if (field === null) throw new Error('no name field');
      field.value = 'Cost';
      key('ArrowDown');
      expect(active()).toEqual(['text']);
      key('ArrowDown');
      key('ArrowDown');
      key('ArrowUp');
      expect(active()).toEqual(['number']);
      key('Enter');

      expect(named).toHaveBeenCalledTimes(1);
      expect(named).toHaveBeenCalledWith('number', 'Cost');
      expect(flow.isOpen).toBe(false);
      flow.destroy();
    });

    // notion-spec-2 §19.8: the arrows walk the menu from its top, AI Autofill rows first; a 🔍 click drops the highlight.
    it('walks from "Search types" into the AI Autofill rows first, then the types', () => {
      const autofill = vi.fn<(mode: 'summary' | 'translate', name: string) => void>();
      const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, onAutofill: autofill });
      const active = (): string[] => [...document.querySelectorAll('[data-blok-database-property-type-option-active]')]
        .map((el) => el.getAttribute('data-blok-database-property-autofill-option') ?? el.getAttribute('data-blok-database-property-type-option') ?? '');

      flow.open(anchor);
      const field = document.querySelector<HTMLInputElement>('[data-blok-database-property-name-input]');

      field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      expect(active()).toEqual(['summary']);
      document.querySelector<HTMLElement>('[data-blok-database-property-type-search]')?.click();
      expect(active()).toEqual([]);
      const search = document.querySelector<HTMLInputElement>('[data-blok-database-property-type-search-input]');
      const key = (k: string): void => {
        search?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      };

      key('ArrowDown');
      expect(active()).toEqual(['summary']);
      key('ArrowDown');
      expect(active()).toEqual(['translate']);
      key('ArrowDown');
      expect(active()).toEqual(['text']);
      key('ArrowUp');
      key('Enter');

      expect(autofill).toHaveBeenCalledWith('translate', '');
      expect(flow.isOpen).toBe(false);
      flow.destroy();
    });

    it('skips types the search hid', () => {
      const named = vi.fn<(type: PropertyType, name: string) => void>();
      const flow = new DatabasePropertyTypePopover({ onSelect: named, withNameField: true, i18n: { t: (k: string) => k.replace('tools.database.propertyType', ''), has: () => true } as unknown as I18n });

      flow.open(anchor);
      document.querySelector<HTMLElement>('[data-blok-database-property-type-search]')?.click();
      const search = document.querySelector<HTMLInputElement>('[data-blok-database-property-type-search-input]');

      if (search === null) throw new Error('no search field');
      search.value = 'phone';
      search.dispatchEvent(new Event('input'));
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

      expect(named).toHaveBeenCalledWith('phone', '');
      flow.destroy();
    });

    // research/08, research/12 §1, research/14 §1, notion-spec-2 §17.9: the table header "+" picker.
    it('draws the grid layout with "Select type", the header order and a "Type property name…" field', () => {
      const i18n = { t: (key: string) => `i18n:${key}`, has: () => true } as unknown as I18n;
      const grid = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, i18n, layout: 'grid' });

      grid.open(anchor);
      const root = document.querySelector('[data-blok-database-property-type-popover]');
      const order = [...document.querySelectorAll('[data-blok-database-property-type-option]')]
        .map((el) => el.getAttribute('data-blok-database-property-type-option'));

      expect(root?.getAttribute('data-blok-database-property-type-layout')).toBe('grid');
      expect(root?.querySelector('[data-blok-database-property-type-list-heading]')?.textContent?.trim()).toBe('i18n:tools.database.formSelectType');
      expect(root?.querySelector('[data-blok-database-property-name-input]')?.getAttribute('placeholder')).toBe('i18n:tools.database.propertyNamePlaceholder');
      expect(order).toEqual([
        'text', 'number', 'select', 'multiSelect', 'status', 'date', 'files', 'checkbox', 'url', 'phone', 'email',
        'relation', 'rollup', 'formula', 'button', 'uniqueId', 'place', 'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy',
        'verification',
      ]);
      grid.destroy();
    });

    // notion-400-500.md §1: Notion keeps the card's width and cuts a long name with "…" on one line.
    it('cuts a long type name to one line with "…" and keeps the card\'s width', () => {
      const long = 'Čas zadnjega urejanja in še nekaj besed';
      const i18n = { t: () => long, has: () => true } as unknown as I18n;
      const grid = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, i18n, layout: 'grid' });

      grid.open(anchor);
      const label = document.querySelector('[data-blok-database-property-type-option="text"] [data-blok-database-property-type-label]');

      // The full name stays in the text, so a screen reader reads it whole.
      expect(label?.textContent).toBe(long);
      grid.destroy();

      const css = readFileSync(resolve(__dirname, '../../../../src/styles/database.css'), 'utf8');
      const body = (selector: string): string => css.match(new RegExp(`${selector.replace(/[[\]().*+?^$|\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
      const labelRule = body('[data-blok-database-property-type-label]');

      expect(labelRule).toContain('white-space: nowrap');
      expect(labelRule).toContain('overflow-x: clip');
      expect(labelRule).toContain('text-overflow: ellipsis');
      expect(labelRule).toContain('min-width: 0');
      expect(body("[data-blok-database-property-type-layout='grid'] [data-blok-database-property-type-grid]")).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    });

    it.each(['en', 'ru'])('sets the grid and the list to their table widths in %s', (locale) => {
      const i18n = { t: (key: string) => key, has: () => true, getLocale: () => locale } as unknown as I18n;
      const grid = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, i18n, layout: 'grid' });

      grid.open(anchor);
      expect(document.querySelector<HTMLElement>('[data-blok-database-property-type-popover]')?.style.width).toBe(menuWidthPx('db-property-type-picker', locale));
      grid.destroy();

      const list = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, i18n });

      list.open(anchor);
      expect(document.querySelector<HTMLElement>('[data-blok-database-property-type-popover]')?.style.width).toBe(menuWidthPx('db-peek-add-property', locale));
      list.destroy();
    });

    // notion-spec-2 §19.11: the table header "+" puts its name box in the header cell, at the "+", and the type grid under the header row.
    describe('header "+" grid', () => {
      const ACTIVE = '[data-blok-database-property-type-option-active]';
      const active = (): string[] => [...document.querySelectorAll(ACTIVE)]
        .map((el) => el.getAttribute('data-blok-database-property-autofill-option') ?? el.getAttribute('data-blok-database-property-type-option') ?? '');
      const press = (k: string): KeyboardEvent => {
        const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });

        document.activeElement?.dispatchEvent(event);

        return event;
      };

      it('puts the name box over the "+" and the grid 4px under it, at the header row\'s bottom', () => {
        vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(rect({ x: 654, left: 654, y: 170.4, top: 170.4, width: 28, height: 28, right: 682, bottom: 198.4 }));
        const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, layout: 'grid', nameOverAnchor: true });

        flow.open(anchor);
        const root = document.querySelector<HTMLElement>('[data-blok-database-property-type-popover]');
        const header = root?.querySelector<HTMLElement>(':scope > [data-blok-database-property-type-header]');

        expect(root?.hasAttribute('data-blok-database-property-type-name-over-anchor')).toBe(true);
        expect(root?.style.top).toBe('202.4px');
        expect(header?.style.top).toBe('-32px');
        expect(header?.style.left).toBe('0px');
        expect(header?.querySelector('[data-blok-database-property-name-input]')).toHaveFocus();
        flow.destroy();
      });

      // notion-motion.md Round 44 §3 (r44-tp-add-head.raw; r34-typemenu-*.raw agree): the name box stays in the new
      // column's slot and the 400 menu starts 11 left of it (field 1111.5, menu 1100.5; field 819, menu 808).
      it('starts the menu 11 left of the name box, which stays at the "+"', () => {
        const widths = new Map([['data-blok-database-property-type-popover', 400], ['data-blok-database-property-type-header', 378]]);

        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
          return [...widths].find(([attr]) => this.hasAttribute(attr))?.[1] ?? 0;
        });
        vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(rect({ x: 500, left: 500, y: 170.4, top: 170.4, width: 28, height: 28, right: 528, bottom: 198.4 }));
        const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, layout: 'grid', nameOverAnchor: true });

        flow.open(anchor);
        const root = document.querySelector<HTMLElement>('[data-blok-database-property-type-popover]');
        const header = root?.querySelector<HTMLElement>(':scope > [data-blok-database-property-type-header]');

        expect(root?.style.left).toBe('489px');
        expect(header?.style.left).toBe('11px');
        flow.destroy();
      });

      // Pushed in from the window's right, the menu ends 12 from it. Notion was never read pushed this far; the name box
      // keeps as close to the "+" as the menu allows.
      it('keeps the name box inside the menu when the menu is pushed in from the window edge', () => {
        const widths = new Map([['data-blok-database-property-type-popover', 400], ['data-blok-database-property-type-header', 378]]);

        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
          return [...widths].find(([attr]) => this.hasAttribute(attr))?.[1] ?? 0;
        });
        vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(rect({ x: 900, left: 900, y: 170.4, top: 170.4, width: 28, height: 28, right: 928, bottom: 198.4 }));
        const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, layout: 'grid', nameOverAnchor: true });

        flow.open(anchor);
        const root = document.querySelector<HTMLElement>('[data-blok-database-property-type-popover]');
        const header = root?.querySelector<HTMLElement>(':scope > [data-blok-database-property-type-header]');
        const menuLeft = parseFloat(root?.style.left ?? '');
        const headerLeft = parseFloat(header?.style.left ?? '');

        expect(menuLeft + 400).toBe(window.innerWidth - 12);
        expect(headerLeft).toBe(400 - 378);
        expect(header?.style.top).toBe('-32px');
        flow.destroy();
      });

      // notion-motion.md Round 34 §6 (r34-typemenu-plus-midscreen.raw): with no room below or above, the whole menu moves up,
      // its bottom 12.3 above the window, and the name row rides up with it, right on the grid's top.
      it('moves the name row up with the menu when there is no room below', () => {
        // Taller than the room above or below the "+" in jsdom's 768 window.
        const heights = new Map([['data-blok-database-property-type-popover', 400], ['data-blok-database-property-type-header', 28]]);

        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
          return [...heights].find(([attr]) => this.hasAttribute(attr))?.[1] ?? 0;
        });
        vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(rect({ x: 654, left: 654, y: 380, top: 380, width: 28, height: 28, right: 682, bottom: 408 }));
        const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, layout: 'grid', nameOverAnchor: true });

        flow.open(anchor);
        const root = document.querySelector<HTMLElement>('[data-blok-database-property-type-popover]');
        const header = root?.querySelector<HTMLElement>(':scope > [data-blok-database-property-type-header]');

        expect(header?.style.top).toBe('-28px');
        expect(parseFloat(root?.style.top ?? '') + 400).toBeCloseTo(window.innerHeight - 12.3, 5);
        flow.destroy();
      });

      it('opens with the first row highlighted, and Enter on an empty name makes it', () => {
        const named = vi.fn<(type: PropertyType, name: string) => void>();
        const flow = new DatabasePropertyTypePopover({ onSelect: named, withNameField: true, layout: 'grid', nameOverAnchor: true });

        flow.open(anchor);
        expect(active()).toEqual(['text']);
        press('Enter');

        expect(named).toHaveBeenCalledWith('text', '');
        flow.destroy();
      });

      it('highlights Summarize on open when AI Autofill heads the grid', () => {
        const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, layout: 'grid', onAutofill: vi.fn() });

        flow.open(anchor);
        expect(active()).toEqual(['summary']);
        flow.destroy();
      });

      it('walks two columns: Down to the same column of the next row, Right to the other column', () => {
        const named = vi.fn<(type: PropertyType, name: string) => void>();
        const flow = new DatabasePropertyTypePopover({ onSelect: named, withNameField: true, layout: 'grid', onAutofill: vi.fn() });

        flow.open(anchor);
        press('ArrowDown');
        expect(active()).toEqual(['translate']);
        press('ArrowDown');
        expect(active()).toEqual(['text']);
        press('ArrowDown');
        expect(active()).toEqual(['select']);
        press('ArrowRight');
        expect(active()).toEqual(['multiSelect']);
        press('ArrowUp');
        expect(active()).toEqual(['number']);
        press('ArrowLeft');
        expect(active()).toEqual(['text']);
        press('ArrowUp');
        expect(active()).toEqual(['translate']);
        press('ArrowDown');
        press('ArrowDown');
        press('ArrowRight');
        press('Enter');

        expect(named).toHaveBeenCalledWith('multiSelect', '');
        flow.destroy();
      });

      // Without Person, Email is alone on its line before the rule; Relation starts the next group at the first column.
      it('walks across a rule by line, not by count', () => {
        const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, layout: 'grid' });

        flow.open(anchor);
        for (const _ of [1, 2, 3, 4]) press('ArrowDown');
        press('ArrowRight');
        expect(active()).toEqual(['phone']);
        press('ArrowDown');
        expect(active()).toEqual(['email']);
        press('ArrowRight');
        expect(active()).toEqual(['email']);
        press('ArrowDown');
        expect(active()).toEqual(['relation']);
        press('ArrowRight');
        expect(active()).toEqual(['rollup']);
        press('ArrowUp');
        expect(active()).toEqual(['email']);
        flow.destroy();
      });

      // notion-spec-2 §18.5: a typed name then Enter makes Text. Typing drops the on-open highlight, so Enter never starts Summarize.
      it.each<'grid' | 'list'>(['grid', 'list'])('makes Text from a typed name on Enter in the %s, not the highlighted row', (layout) => {
        const named = vi.fn<(type: PropertyType, name: string) => void>();
        const autofill = vi.fn<(mode: 'summary' | 'translate', name: string) => void>();
        const flow = new DatabasePropertyTypePopover({ onSelect: named, withNameField: true, layout, onAutofill: autofill });

        flow.open(anchor);
        press('ArrowDown');
        const field = document.querySelector<HTMLInputElement>('[data-blok-database-property-name-input]');

        if (field === null) throw new Error('no name field');
        field.value = 'Budget';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        expect(active()).toEqual([]);
        press('Enter');

        expect(autofill).not.toHaveBeenCalled();
        expect(named).toHaveBeenCalledWith('text', 'Budget');
        flow.destroy();
      });

      it('leaves Left and Right to the name field while an AI row is highlighted', () => {
        const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, layout: 'grid', onAutofill: vi.fn() });

        flow.open(anchor);

        expect(press('ArrowRight').defaultPrevented).toBe(false);
        expect(active()).toEqual(['summary']);
        flow.destroy();
      });
    });

    it('keeps the list layout by default', () => {
      popover.open(anchor);

      expect(document.querySelector('[data-blok-database-property-type-popover]')?.hasAttribute('data-blok-database-property-type-layout')).toBe(false);
    });

    // feel/findings-table T12: Notion's name field heads the menu; the types sit in a grid that scrolls under it.
    it('puts the name field in a header and the types in one scrolling grid', () => {
      const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true });

      flow.open(anchor);
      const root = document.querySelector('[data-blok-database-property-type-popover]');
      const header = root?.querySelector(':scope > [data-blok-database-property-type-header]');
      const grid = root?.querySelector(':scope > [data-blok-database-property-type-body] > [data-blok-database-property-type-grid]');

      expect(header?.querySelector('[data-blok-database-property-name-input]')).not.toBeNull();
      expect(grid?.querySelectorAll(':scope > [data-blok-database-property-type-option]').length).toBeGreaterThan(10);
      expect(root?.querySelector('[data-blok-database-property-type-body] > [data-blok-database-property-type-heading]')).not.toBeNull();
      flow.destroy();
    });

    // Notion 2026-10-25: a Text glyph, then "Property name".
    it('heads the menu with a Text glyph and a "Property name" field', () => {
      const i18n = { t: (key: string) => `i18n:${key}`, has: () => true } as unknown as I18n;
      const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, i18n });

      flow.open(anchor);
      const root = document.querySelector('[data-blok-database-property-type-popover]');
      const header = root?.querySelector('[data-blok-database-property-type-header]');
      const glyph = header?.querySelector(':scope > [data-blok-database-property-type-glyph]');
      const field = header?.querySelector<HTMLInputElement>('[data-blok-database-property-name-input]');

      expect(glyph?.nextElementSibling).toBe(field);
      const textIcon = document.createElement('div');

      textIcon.innerHTML = propertyTypeMeta('text').icon;
      expect(glyph?.innerHTML).toBe(textIcon.innerHTML);
      expect(field?.placeholder).toBe('i18n:tools.database.propertyName');
      // The shared field look draws the box and its focus ring.
      expect(field?.getAttribute('data-blok-field')).toBe('text');
      expect(root?.querySelector('[data-blok-database-property-type-heading]')?.textContent?.trim()).toBe('i18n:tools.database.propertyTypeListHeading');
      flow.destroy();
    });

    // Notion 2026-10-25: the list is headed "Type" with a magnifier that turns into a filter field.
    it('heads the list "Type" with a search button that filters the types', () => {
      const i18n = { t: (key: string) => `i18n:${key}`, has: () => true } as unknown as I18n;
      const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, i18n });

      flow.open(anchor);
      const root = document.querySelector('[data-blok-database-property-type-popover]');
      const heading = root?.querySelector('[data-blok-database-property-type-list-heading]');
      const search = heading?.querySelector<HTMLButtonElement>('button[data-blok-database-property-type-search]');

      expect(heading?.textContent?.trim()).toBe('i18n:tools.database.propertyTypeListHeading');
      expect(search?.getAttribute('aria-label')).toBe('i18n:tools.database.csvSearchTypes');
      search?.click();
      const field = root?.querySelector<HTMLInputElement>('[data-blok-database-property-type-search-input]');

      expect(field).toHaveFocus();
      expect(field?.getAttribute('aria-label')).toBe('i18n:tools.database.csvSearchTypes');
      // notion-spec-2 §18.5: the label stays, and the field opens under it.
      expect(heading?.textContent?.trim()).toBe('i18n:tools.database.propertyTypeListHeading');
      expect(heading?.nextElementSibling).toBe(field);
      search?.click();
      expect(root?.querySelectorAll('[data-blok-database-property-type-search-input]')).toHaveLength(1);
      if (field === null || field === undefined) return;
      field.value = 'TIME';
      field.dispatchEvent(new Event('input'));
      const shown = [...document.querySelectorAll<HTMLElement>('[data-blok-database-property-type-option]')]
        .filter((option) => !option.hidden)
        .map((option) => option.getAttribute('data-blok-database-property-type-option'));

      // Labels here are the i18n keys; the match ignores case.
      expect(shown).toEqual(['createdTime', 'lastEditedTime']);
      field.value = '';
      field.dispatchEvent(new Event('input'));
      expect([...document.querySelectorAll<HTMLElement>('[data-blok-database-property-type-option]')].every((option) => !option.hidden)).toBe(true);
      flow.destroy();
    });

    // notion-motion.md Round 44 §3 (r44-tp-search.raw): in the header "+" grid too, "Select type" stays and the field opens under it.
    it('keeps "Select type" and opens the search field under it in the header grid', () => {
      const i18n = { t: (key: string) => `i18n:${key}`, has: () => true } as unknown as I18n;
      const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, i18n, layout: 'grid', nameOverAnchor: true });

      flow.open(anchor);
      const heading = document.querySelector('[data-blok-database-property-type-list-heading]');

      heading?.querySelector<HTMLButtonElement>('[data-blok-database-property-type-search]')?.click();
      const field = document.querySelector<HTMLInputElement>('[data-blok-database-property-type-search-input]');

      expect(heading?.textContent?.trim()).toBe('i18n:tools.database.formSelectType');
      expect(heading?.nextElementSibling).toBe(field);
      expect(field).toHaveFocus();
      flow.destroy();
    });

    // notion-motion.md Round 41 Part A: a 1px line closes the AI Autofill rows, before "Select type".
    it('closes the AI Autofill rows with a line, and draws none without them', () => {
      const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, onAutofill: vi.fn() });

      flow.open(anchor);
      const translate = document.querySelector('[data-blok-database-property-autofill-option="translate"]');

      expect(translate?.nextElementSibling?.hasAttribute('data-blok-database-property-autofill-rule')).toBe(true);
      flow.destroy();

      const plain = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true });

      plain.open(anchor);
      expect(document.querySelector('[data-blok-database-property-autofill-rule]')).toBeNull();
      plain.destroy();
    });

    it('draws Summarize with the Text lines glyph', () => {
      const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, onAutofill: vi.fn() });
      const lines = document.createElement('div');

      lines.innerHTML = propertyTypeMeta('text').icon;
      flow.open(anchor);

      expect(document.querySelector('[data-blok-database-property-autofill-option="summary"] [data-blok-database-property-type-option-icon]')?.innerHTML).toBe(lines.innerHTML);
      flow.destroy();
    });

    it('lists the types in Notion\'s order, one per row', () => {
      const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), hasPeople: true });

      flow.open(anchor);
      const order = [...document.querySelectorAll('[data-blok-database-property-type-option]')]
        .map((option) => option.getAttribute('data-blok-database-property-type-option'));

      expect(order).toEqual([
        'text', 'number', 'select', 'multiSelect', 'status', 'date', 'person', 'files', 'checkbox', 'url', 'email', 'phone',
        'formula', 'relation', 'rollup', 'createdTime', 'createdBy', 'lastEditedTime', 'lastEditedBy', 'button', 'place', 'uniqueId',
        'verification',
      ]);
      flow.destroy();
    });

    it('does not render title or richText options', () => {
      popover.open(anchor);
      expect(document.querySelector('[data-blok-database-property-type-option="title"]')).toBeNull();
      expect(document.querySelector('[data-blok-database-property-type-option="richText"]')).toBeNull();
    });

    it('calls onSelect with "text" when text option is clicked', () => {
      popover.open(anchor);
      const item = document.querySelector('[data-blok-database-property-type-option="text"]') as HTMLElement;
      item.click();
      expect(onSelect).toHaveBeenCalledWith('text', '');
    });

    it('calls onSelect with "number" when number option is clicked', () => {
      popover.open(anchor);
      const item = document.querySelector('[data-blok-database-property-type-option="number"]') as HTMLElement;
      item.click();
      expect(onSelect).toHaveBeenCalledWith('number', '');
    });

    it('calls onSelect with "select" when select option is clicked', () => {
      popover.open(anchor);
      const item = document.querySelector('[data-blok-database-property-type-option="select"]') as HTMLElement;
      item.click();
      expect(onSelect).toHaveBeenCalledWith('select', '');
    });

    it('calls onSelect with "multiSelect" when multiSelect option is clicked', () => {
      popover.open(anchor);
      const item = document.querySelector('[data-blok-database-property-type-option="multiSelect"]') as HTMLElement;
      item.click();
      expect(onSelect).toHaveBeenCalledWith('multiSelect', '');
    });

    it('calls onSelect with "date" when date option is clicked', () => {
      popover.open(anchor);
      const item = document.querySelector('[data-blok-database-property-type-option="date"]') as HTMLElement;
      item.click();
      expect(onSelect).toHaveBeenCalledWith('date', '');
    });

    it('calls onSelect with "checkbox" when checkbox option is clicked', () => {
      popover.open(anchor);
      const item = document.querySelector('[data-blok-database-property-type-option="checkbox"]') as HTMLElement;
      item.click();
      expect(onSelect).toHaveBeenCalledWith('checkbox', '');
    });

    it('calls onSelect with "url" when url option is clicked', () => {
      popover.open(anchor);
      const item = document.querySelector('[data-blok-database-property-type-option="url"]') as HTMLElement;
      item.click();
      expect(onSelect).toHaveBeenCalledWith('url', '');
    });

    it('closes the popover after selecting a type', () => {
      popover.open(anchor);
      const item = document.querySelector('[data-blok-database-property-type-option="text"]') as HTMLElement;
      item.click();
      const el = document.querySelector('[data-blok-database-property-type-popover]');
      expect(el).toBeNull();
    });

    it('each option has an icon element', () => {
      popover.open(anchor);
      const types: PropertyType[] = ['text', 'number', 'select', 'multiSelect', 'date', 'checkbox', 'url'];
      for (const type of types) {
        const item = document.querySelector(`[data-blok-database-property-type-option="${type}"]`);
        expect(item).not.toBeNull();
        const icon = item!.querySelector('[data-blok-database-property-type-option-icon]');
        expect(icon).not.toBeNull();
      }
    });

    it('each option has a label with non-empty text', () => {
      popover.open(anchor);
      const types: PropertyType[] = ['text', 'number', 'select', 'multiSelect', 'date', 'checkbox', 'url'];
      for (const type of types) {
        const item = document.querySelector(`[data-blok-database-property-type-option="${type}"]`);
        const label = item!.querySelector('span');
        expect(label).not.toBeNull();
        if (label !== null) {
          expect((label.textContent ?? '').trim().length).toBeGreaterThan(0);
        }
      }
    });

    it('sets data-blok-popover-opened on the popover element so the card drawer does not close on mousedown', () => {
      popover.open(anchor);
      const el = document.querySelector('[data-blok-database-property-type-popover]');
      expect(el).not.toBeNull();
      expect(el!.hasAttribute('data-blok-popover-opened')).toBe(true);
    });

    it('closing and reopening replaces the old popover with a new one', () => {
      popover.open(anchor);
      popover.open(anchor);
      const els = document.querySelectorAll('[data-blok-database-property-type-popover]');
      expect(els.length).toBe(1);
    });
  });

  describe('close()', () => {
    it('removes the popover element from the DOM', () => {
      popover.open(anchor);
      popover.close();
      const el = document.querySelector('[data-blok-database-property-type-popover]');
      expect(el).toBeNull();
    });

    it('is safe to call when popover is not open', () => {
      expect(() => popover.close()).not.toThrow();
    });
  });

  // notion-spec-2 §19.22: Escape plays the open in reverse (opacity → 0, scale → 0.96, ~200ms), then the menu leaves.
  describe('close motion', () => {
    const SELECTOR = '[data-blok-database-property-type-popover]';
    let finish: () => void = () => undefined;

    beforeEach(() => {
      const finished = new Promise<void>((resolve) => { finish = resolve; });

      Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
        configurable: true,
        value: () => [{ finished }],
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations');
    });

    it('keeps the menu on screen, closed, until the Escape fade ends', async () => {
      popover.open(anchor);
      const el = document.querySelector<HTMLElement>(SELECTOR);

      el?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(el?.isConnected).toBe(true);
      expect(el?.hasAttribute('data-blok-closing')).toBe(true);
      expect(el?.hasAttribute('inert')).toBe(true);
      expect(popover.isOpen).toBe(false);
      finish();
      await Promise.resolve();
      await Promise.resolve();

      expect(el?.isConnected).toBe(false);
    });

    it('drops a fading menu at once when it opens again', () => {
      popover.open(anchor);
      document.querySelector<HTMLElement>(SELECTOR)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      popover.open(anchor);

      expect(document.querySelectorAll(SELECTOR)).toHaveLength(1);
      expect(document.querySelector(SELECTOR)?.hasAttribute('data-blok-closing')).toBe(false);
    });

    it('removes the menu at once when a type is picked, so it never sits over the panel that follows', () => {
      popover.open(anchor);
      document.querySelector<HTMLElement>('[data-blok-database-property-type-option="number"]')?.click();

      expect(document.querySelector(SELECTOR)).toBeNull();
    });
  });

  describe('destroy()', () => {
    it('removes the popover element from the DOM', () => {
      popover.open(anchor);
      popover.destroy();
      const el = document.querySelector('[data-blok-database-property-type-popover]');
      expect(el).toBeNull();
    });
  });

  describe('outside click', () => {
    it('closes popover when clicking outside', () => {
      popover.open(anchor);
       
      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      const el = document.querySelector('[data-blok-database-property-type-popover]');
      expect(el).toBeNull();
    });

    it('does not close popover when clicking inside the popover', () => {
      popover.open(anchor);
      const el = document.querySelector('[data-blok-database-property-type-popover]') as HTMLElement;
       
      el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      const stillOpen = document.querySelector('[data-blok-database-property-type-popover]');
      expect(stillOpen).not.toBeNull();
    });
  });

  // notion-motion.md Round 44 §3 (r44-tp-add-head.raw): the header "+" name box opens with a 24 "Select icon" button at +4,
  // a gray emoji glyph, then the field at +32. Property icons are saved data (PropertySettingsV2.icon).
  describe('header "+" Select icon', () => {
    const shown: Element[] = [];

    beforeEach(() => {
      shown.length = 0;
      vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
      // jsdom has no Popover API.
      Object.defineProperty(HTMLElement.prototype, 'popover', { configurable: true, get(this: HTMLElement) { return this.getAttribute('popover'); } });
      Object.defineProperty(HTMLElement.prototype, 'showPopover', { configurable: true, writable: true, value(this: HTMLElement) { shown.push(this); } });
      Object.defineProperty(HTMLElement.prototype, 'hidePopover', { configurable: true, writable: true, value(this: HTMLElement) { shown.splice(shown.indexOf(this), 1); } });
    });

    afterEach(() => {
      for (const key of ['popover', 'showPopover', 'hidePopover']) Reflect.deleteProperty(HTMLElement.prototype, key);
      vi.unstubAllGlobals();
      document.body.innerHTML = '';
    });

    const i18n = { t: (key: string) => key, has: () => true, getLocale: () => 'en' } as unknown as I18n;
    const openFlow = (pick: (type: PropertyType, name: string, icon?: string) => void): { flow: DatabasePropertyTypePopover; button: HTMLElement } => {
      const flow = new DatabasePropertyTypePopover({ onSelect: pick, withNameField: true, i18n, layout: 'grid', nameOverAnchor: true });

      flow.open(anchor);
      const header = document.querySelector('[data-blok-database-property-type-header]');
      const button = header?.querySelector<HTMLElement>(':scope > button[data-blok-database-property-type-icon-button]');

      if (button === null || button === undefined) throw new Error('no Select icon button');

      return { flow, button };
    };
    const pickEmoji = async (): Promise<string> => {
      const emoji = await vi.waitFor(() => {
        const button = document.querySelector<HTMLElement>('[data-blok-emoji-picker] [data-emoji-grid] button[data-emoji-native]');
        const native = button?.querySelector('[data-emoji-glyph]')?.textContent ?? '';

        if (button === null || native === '') throw new Error('grid not ready');

        return { button, native };
      }, { timeout: 5000 });

      // The menu's outside-press check runs first, as for a real click.
      emoji.button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      emoji.button.click();

      return emoji.native;
    };

    it('heads the name box with a Select icon button in place of the type glyph', () => {
      const { flow, button } = openFlow(vi.fn());
      const header = button.parentElement;

      expect(button.getAttribute('aria-label')).toBe('tools.database.propertyIcon');
      expect(button.querySelector('svg')).not.toBeNull();
      expect(button.nextElementSibling?.hasAttribute('data-blok-database-property-name-input')).toBe(true);
      expect(header?.querySelector('[data-blok-database-property-type-glyph]')).toBeNull();
      flow.destroy();
    });

    it('keeps the bordered type glyph in the row page list', () => {
      const flow = new DatabasePropertyTypePopover({ onSelect: vi.fn(), withNameField: true, i18n });

      flow.open(anchor);
      expect(document.querySelector('[data-blok-database-property-type-glyph]')).not.toBeNull();
      expect(document.querySelector('[data-blok-database-property-type-icon-button]')).toBeNull();
      flow.destroy();
    });

    it('opens the emoji picker above the menu, shows the pick, and gives it to the new property', async () => {
      const pick = vi.fn<(type: PropertyType, name: string, icon?: string) => void>();
      const { flow, button } = openFlow(pick);

      button.click();
      const picker = document.querySelector('[data-blok-emoji-picker]');

      expect(shown.at(-1)?.contains(picker)).toBe(true);
      const native = await pickEmoji();

      expect(button.textContent).toBe(native);
      expect(document.querySelector('[data-blok-database-property-type-popover]')).not.toBeNull();
      document.querySelector<HTMLElement>('[data-blok-database-property-type-option="number"]')?.click();
      expect(pick).toHaveBeenCalledWith('number', '', native);
      expect(shown.some((el) => el.contains(picker))).toBe(false);
      flow.destroy();
    });

    it('gives the picked icon to the Text property Enter makes from a typed name', async () => {
      const pick = vi.fn<(type: PropertyType, name: string, icon?: string) => void>();
      const { flow, button } = openFlow(pick);

      button.click();
      const native = await pickEmoji();
      const field = document.querySelector<HTMLInputElement>('[data-blok-database-property-name-input]');

      if (field === null) throw new Error('no name field');
      field.value = 'Mood';
      field.dispatchEvent(new Event('input'));
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      expect(pick).toHaveBeenCalledWith('text', 'Mood', native);
      flow.destroy();
    });

    // Notion's focus after a pick is unmeasured; Blok goes back to the name field, so the name can be typed next.
    it('puts focus back in the name field after a pick', async () => {
      const { flow, button } = openFlow(vi.fn());

      // A real click focuses the button first.
      button.focus();
      button.click();
      await pickEmoji();
      expect(document.querySelector('[data-blok-database-property-name-input]')).toHaveFocus();
      flow.destroy();
    });

    // r44-tp-add-head.raw: while the menu is open Notion's "+" is the new column's 378-wide slot, so the header ⋯ sits past the name box.
    it('marks the "+" as the open slot while the menu is open', () => {
      const { flow } = openFlow(vi.fn());

      expect(anchor.hasAttribute('data-blok-database-property-type-slot')).toBe(true);
      flow.close(true);
      expect(anchor.hasAttribute('data-blok-database-property-type-slot')).toBe(false);
      flow.destroy();
    });

    it('takes the picker down with the menu', () => {
      const { flow, button } = openFlow(vi.fn());

      button.click();
      const picker = document.querySelector('[data-blok-emoji-picker]');

      flow.destroy();
      expect(shown.some((el) => el.contains(picker))).toBe(false);
    });
  });
});
