import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { constructed } = vi.hoisted(() => ({ constructed: [] as Array<Record<string, unknown>> }));

vi.mock('../../../../src/components/utils/popover', async (importOriginal) => {
  const real = await importOriginal<{ PopoverDesktop: abstract new (...args: never[]) => unknown }>();
  const { stubMissingMethods } = await import('../../helpers/stub-missing-methods');

  class MockPopoverDesktop {
    constructor(params: Record<string, unknown>) {
      constructed.push(params);
    }

    on(): void { /* no-op */ }

    show(): void { /* no-op */ }

    destroy(): void { /* no-op */ }
  }

  stubMissingMethods(MockPopoverDesktop, real.PopoverDesktop);

  return { PopoverDesktop: MockPopoverDesktop, popoverOrSheet: (params: Record<string, unknown>) => new MockPopoverDesktop(params) };
});

import { openMenu, rowMenuFooter, headerViewItems } from '../../../../src/tools/database/database-table-menus';
import type { HeaderMenuContext } from '../../../../src/tools/database/database-table-menus';
import type { PopoverItemParams } from '@/types/utils/popover/popover-item';
import type { PropertyDefinition } from '../../../../src/tools/database/types';
import en from '../../../../src/components/i18n/locales/en.json';
import { IconArrowRightLine20, IconColumnInsertLeft20, IconColumnInsertRight20, IconGroup20, IconPin20, IconPinSlash20, IconUTurnLeft20 } from '../../../../src/components/icons';

describe('table view menus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    constructed.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('open with the database menu motion, like every other database menu', () => {
    openMenu(document.createElement('button'), []);

    expect(constructed[0]?.class).toBe('blok-database-menu');
  });

  // notion-motion.md Round 35 "Table row ⋮⋮ menu": the card menu's look, 265 wide with 14px 400 text,
  // its right edge 5px before the handle and centred on it.
  it('opens the table row menu with the card menu look, 5px left of its handle and centred on it', () => {
    openMenu(document.createElement('button'), [], { kind: 'row' });

    expect(constructed[0]?.minWidth).toBe('265px');
    expect(constructed[0]?.placeLeftOfAnchor).toBe(true);
    expect(constructed[0]?.offset).toBe(5);
  });

  it('takes a set width in place of the kind\'s floor, and picks the handle side with it', () => {
    const handle = document.createElement('button');

    handle.getBoundingClientRect = () => DOMRect.fromRect({ x: 272, y: 0, width: 24, height: 24 });
    openMenu(handle, [], { kind: 'row', width: '265px' });
    openMenu(handle, [], { kind: 'row', width: '275px' });

    expect(constructed[0]).toMatchObject({ width: '265px', asideSide: 'left' });
    expect(constructed[0]).not.toHaveProperty('minWidth');
    expect(constructed[1]).toMatchObject({ width: '275px', asideSide: 'right' });
  });

  // notion-motion.md Round 36 §4: the table row menu scales in from its centre, as the list's handle menu
  // (the handle class carries transform-origin: center), and stops about 12px above the window bottom.
  it('opens the table row menu from its centre, 12px from the window top and bottom', () => {
    openMenu(document.createElement('button'), [], { kind: 'row' });

    expect(String(constructed[0]?.class).split(' ')).toEqual(['blok-database-menu', 'blok-database-row-menu', 'blok-database-card-menu', 'blok-database-handle-menu']);
    expect(constructed[0]?.viewportMargin).toBe(12);
  });

  // notion-motion.md Round 85c §1 (Escape), Round 105 §1 #2 (a click away, an item click): the row handle menu
  // goes at once on every close. Round 108 §1 #1, #5: so does a card's (Escape ≤ 11 ms, gone by +120 ms after a
  // click away). Every other menu fades.
  it('closes the row handle and card menus at once on every close, and no other menu', () => {
    const anchor = (): HTMLElement => document.createElement('button');

    expect(openMenu(anchor(), [], { kind: 'row' }).closesAtOnce).toBe(true);
    expect(openMenu(anchor(), [], { kind: 'handle' }).closesAtOnce).toBe(true);
    expect(openMenu(anchor(), [], { kind: 'card' }).closesAtOnce).toBe(true);
    expect(openMenu(anchor(), [], { kind: 'header' }).closesAtOnce).not.toBe(true);
    expect(openMenu(anchor(), []).closesAtOnce).not.toBe(true);
    expect(openMenu(anchor(), []).escapeClosesAtOnce).not.toBe(true);
  });

  // notion-motion.md Round 105, Round 107 §1 #1, Round 108 §1 #1: the row and card menus sit on a full-window
  // backdrop, so a click away acts on nothing under it. Other menus let it through.
  it('gives the row handle and card menus a click-away backdrop, and no other menu', () => {
    const anchor = (): HTMLElement => document.createElement('button');

    expect(openMenu(anchor(), [], { kind: 'row' }).swallowsOutsideClick).toBe(true);
    expect(openMenu(anchor(), [], { kind: 'handle' }).swallowsOutsideClick).toBe(true);
    expect(openMenu(anchor(), [], { kind: 'card' }).swallowsOutsideClick).toBe(true);
    expect(openMenu(anchor(), [], { kind: 'header' }).swallowsOutsideClick).not.toBe(true);
    expect(openMenu(anchor(), []).swallowsOutsideClick).not.toBe(true);
  });

  // notion-motion.md Round 86 §1 #1: with "Open in" open, the first Escape closes only that submenu.
  it('closes an open submenu of a row handle menu first on Escape', () => {
    const anchor = (): HTMLElement => document.createElement('button');

    expect(openMenu(anchor(), [], { kind: 'row' }).escapeClosesSubmenuFirst).toBe(true);
    expect(openMenu(anchor(), [], { kind: 'handle' }).escapeClosesSubmenuFirst).toBe(true);
  });

  it('marks a column header menu, so only it takes the header row size', () => {
    openMenu(document.createElement('button'), [], { kind: 'header' });

    expect(String(constructed[0]?.class).split(' ')).toEqual(['blok-database-menu', 'blok-database-header-menu']);
  });

  // feel findings B15: a card's row menu is Notion's 265 wide, keeps the row size, and CSS lifts its height cap.
  it('opens a card menu 265 wide with the row menu size, marked so CSS lifts its height cap', () => {
    openMenu(document.createElement('button'), [], { kind: 'card' });

    // notion-motion.md Round 36 §4: the card ⋯ menu only fades in; the fade class drops the scale (database.css).
    expect(String(constructed[0]?.class).split(' ')).toEqual(['blok-database-menu', 'blok-database-row-menu', 'blok-database-card-menu', 'blok-database-fade-menu']);
    expect(constructed[0]?.minWidth).toBe('265px');
    expect(constructed[0]?.placeLeftOfAnchor).toBeUndefined();
  });

  // 09-notion-card-menu.png: the menu opens over its "•••" at the button's left and shifts up to fit.
  it('opens a card menu over its button, kept inside the window; the table row menu does not', () => {
    openMenu(document.createElement('button'), [], { kind: 'card' });
    openMenu(document.createElement('button'), [], { kind: 'row' });

    expect(constructed[0]?.cover).toBe(true);
    expect(constructed[1]?.cover).toBeUndefined();
  });

  // notion-motion.md Round 35 "Board card ⋯ menu": a tall menu stops 12.1px above the window bottom.
  it('keeps a card menu 12px from the window edge', () => {
    openMenu(document.createElement('button'), [], { kind: 'card' });

    expect(constructed[0]?.viewportMargin).toBe(12);
  });

  // notion-motion.md Round 10 "List view row menu anchor": the row menu opens left of the list row's handle,
  // its right edge 5px before it, centred on it, 265 wide; the timeline menu ends about 12px over the window bottom.
  it('opens a handle menu as the card menu, left of its handle with a 5px gap and 12px from the window edge', () => {
    openMenu(document.createElement('button'), [], { kind: 'handle' });

    expect(String(constructed[0]?.class).split(' ')).toEqual(['blok-database-menu', 'blok-database-row-menu', 'blok-database-card-menu', 'blok-database-handle-menu']);
    expect(constructed[0]?.minWidth).toBe('265px');
    expect(constructed[0]?.placeLeftOfAnchor).toBe(true);
    expect(constructed[0]?.offset).toBe(5);
    expect(constructed[0]?.viewportMargin).toBe(12);
    expect(constructed[0]?.cover).toBeUndefined();
  });

  // notion-motion.md Round 16 §7: with no room on its left, the handle menu flips to the right, 5px past the handle.
  it('opens a handle menu on the right of its handle when the 265px menu has no room on the left', () => {
    const handle = (left: number): HTMLButtonElement => {
      const button = document.createElement('button');

      button.getBoundingClientRect = () => new DOMRect(left, 345, 18, 24);

      return button;
    };

    openMenu(handle(84), [], { kind: 'handle' });
    openMenu(handle(519), [], { kind: 'handle' });

    expect(constructed[0]?.asideSide).toBe('right');
    expect(constructed[0]?.placeLeftOfAnchor).toBe(true);
    expect(constructed[0]?.offset).toBe(5);
    expect(constructed[1]?.asideSide).toBe('left');
  });

  // notion-motion.md Round 38 §3: near the window's left edge the table ⋮⋮ menu flips to the right, 5px past the handle.
  it('opens the table row menu on the right of its handle when the 265px menu has no room on the left', () => {
    const handle = (left: number): HTMLButtonElement => {
      const button = document.createElement('button');

      button.getBoundingClientRect = () => new DOMRect(left, 87, 18, 24);

      return button;
    };

    openMenu(handle(42), [], { kind: 'row' });
    openMenu(handle(477), [], { kind: 'row' });

    expect(constructed[0]?.asideSide).toBe('right');
    expect(constructed[0]?.placeLeftOfAnchor).toBe(true);
    expect(constructed[0]?.offset).toBe(5);
    expect(constructed[1]?.asideSide).toBe('left');
  });
});

// research/30 B6 measured the date cell only; the row menu's last-edited time keeps "N days ago".
describe('row menu footer time', () => {
  it('writes an edit three days back as "3 days ago"', () => {
    const now = new Date(2026, 9, 21, 12);
    const footer = rowMenuFooter({
      row: { properties: {}, meta: { lastEditedAt: new Date(2026, 9, 18, 12).getTime() } },
      titlePropertyId: 'p-title',
      locale: 'en-US',
      now,
      hourCycle: 'h12',
    });

    expect(footer.lastEdited?.time).toBe('3 days ago 12:00 PM');
  });

  it('writes an edit from today as "Today at 4:54 AM" through one translated phrase (research/35 §19)', () => {
    const at = new Date(2026, 9, 22, 4, 54);
    const t = vi.fn((key: string, vars?: Record<string, string | number>) => `${key}|${String(vars?.time)}`);
    const footer = rowMenuFooter({
      row: { properties: {}, meta: { lastEditedAt: at.getTime() } },
      titlePropertyId: 'p-title',
      locale: 'en-US',
      now: new Date(2026, 9, 22, 5, 10),
      hourCycle: 'h12',
      i18n: { t },
    });
    const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }).format(at);

    expect(footer.lastEdited?.time).toBe(`tools.database.rowEditedTodayAt|${time}`);
    expect(time.replace(/\s/g, ' ')).toBe('4:54 AM');
  });

  it('keeps yesterday as it was: only "Today at" is measured', () => {
    const t = vi.fn((key: string) => key);
    const footer = rowMenuFooter({
      row: { properties: {}, meta: { lastEditedAt: new Date(2026, 9, 21, 12).getTime() } },
      titlePropertyId: 'p-title',
      locale: 'en-US',
      now: new Date(2026, 9, 22, 5),
      hourCycle: 'h12',
      i18n: { t },
    });

    expect(footer.lastEdited?.time).toBe('Yesterday 12:00 PM');
    expect(t).not.toHaveBeenCalled();
  });
});

// research/08 shots-08/22: every row of Notion's column header menu has a glyph.
describe('column header menu glyphs', () => {
  const ctx = (type: PropertyDefinition['type'], over: Partial<HeaderMenuContext> = {}): HeaderMenuContext => ({
    i18n: { t: (key: string) => key },
    property: { id: 'p', name: 'P', type } as PropertyDefinition,
    frozenHere: false,
    wrapped: false,
    showPageIcon: true,
    calculation: undefined,
    onFilter: vi.fn(),
    onSort: vi.fn(),
    onGroup: vi.fn(),
    onCalculate: vi.fn(),
    onFreeze: vi.fn(),
    onUnfreeze: vi.fn(),
    onHide: vi.fn(),
    onWrap: vi.fn(),
    onShowPageIcon: vi.fn(),
    onInsert: vi.fn(),
    ...over,
  });
  const untitled = (items: PopoverItemParams[]): string[] => items
    .filter((item) => !('icon' in item) || typeof item.icon !== 'string' || item.icon === '')
    .map((item) => ('title' in item ? String(item.title) : String(item.type)));

  it.each([
    ['text', {}],
    ['title', {}],
    ['number', { frozenHere: true, wrapped: true }],
    ['checkbox', {}],
  ] as const)('gives every %s row an icon', (type, over) => {
    expect(untitled(headerViewItems(ctx(type, over)))).toEqual([]);
  });

  // notion-spec-2 §25.5: the row reads "Freeze" on every column.
  it('labels the freeze row "Freeze", as Notion', () => {
    const messages: Record<string, string> = en;
    const items = headerViewItems(ctx('number', { i18n: { t: (key: string) => messages[key] ?? key } }));
    const freeze = items.find((item) => 'name' in item && item.name === 'database-header-freeze');

    expect(freeze && 'title' in freeze ? freeze.title : undefined).toBe('Freeze');
  });

  // notion-live-7/80-menu-text.png, 81-menu-*.png: Sort carries a "›"; Filter and Group do not.
  it('draws a "›" on Sort only, since Sort opens its two choices', () => {
    const items = headerViewItems(ctx('text'));
    const chevron = (name: string): unknown => {
      const found = items.find((item) => 'name' in item && item.name === name);

      return found !== undefined && 'chevron' in found ? found.chevron : undefined;
    };

    expect(chevron('database-header-sort')).toBe(true);
    expect(chevron('database-header-filter')).toBeUndefined();
    expect(chevron('database-header-group')).toBeUndefined();
  });

  // notion-motion.md Round 11, r11-calc-submenu-number.png: the Calculate submenu is the footer's 200-wide menu.
  it('opens Calculate as the 200-wide calculation menu', () => {
    const calculate = headerViewItems(ctx('number')).find((item) => 'title' in item && item.title === 'tools.database.tableCalculate');
    const children = calculate !== undefined && 'children' in calculate ? calculate.children : undefined;

    expect(children?.minWidth).toBe('200px');
    expect(children?.class).toBe('blok-database-calc-menu');
  });

  // notion-live-8/80-menu-number.png: Group is a dot grid; Insert left and right push an arrow into a bar.
  it('draws Notion\'s Group and Insert glyphs', () => {
    const items = headerViewItems(ctx('text'));
    const icon = (name: string): unknown => {
      const found = items.find((item) => 'name' in item && item.name === name);

      return found !== undefined && 'icon' in found ? found.icon : undefined;
    };

    expect(icon('database-header-group')).toBe(IconGroup20);
    expect(icon('database-header-insert-left')).toBe(IconColumnInsertLeft20);
    expect(icon('database-header-insert-right')).toBe(IconColumnInsertRight20);
  });

  // notion-motion.md Round 94 §1 #5 (r94-n-unwrap-text-mo.raw): a click on Wrap or Unwrap closes the menu.
  it.each([
    [false, 'database-header-wrap'],
    [true, 'database-header-unwrap'],
  ] as const)('closes the menu on a click on its wrap row (wrapped: %s)', (wrapped, name) => {
    const found = headerViewItems(ctx('text', { wrapped })).find((item) => 'name' in item && item.name === name);

    expect(found !== undefined && 'closeOnActivate' in found ? found.closeOnActivate : undefined).toBe(true);
  });

  // notion-motion.md Round 29 §2 and §5: Wrap and Unwrap differ, and Unfreeze crosses out Freeze's pin.
  it('draws different glyphs for Wrap and Unwrap, and a crossed-out pin for Unfreeze', () => {
    const icon = (over: Partial<HeaderMenuContext>, name: string): unknown => {
      const found = headerViewItems(ctx('text', over)).find((item) => 'name' in item && item.name === name);

      return found !== undefined && 'icon' in found ? found.icon : undefined;
    };

    expect(icon({ wrapped: false }, 'database-header-wrap')).toBe(IconUTurnLeft20);
    expect(icon({ wrapped: true }, 'database-header-unwrap')).toBe(IconArrowRightLine20);
    expect(icon({ frozenHere: false }, 'database-header-freeze')).toBe(IconPin20);
    expect(icon({ frozenHere: true }, 'database-header-unfreeze')).toBe(IconPinSlash20);
  });
});
