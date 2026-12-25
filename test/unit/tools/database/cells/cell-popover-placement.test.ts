/**
 * A database panel (Filter, Sort…) opens under its button and slides up only
 * as far as it must to stay 12px inside the window, like view settings does
 * (side-by-side-v1.md "Filter / Sort popovers": Notion fits the card, Blok ran
 * 37px past a 717px window).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PopoverParams } from '../../../../../types/utils/popover/popover';

const { seen } = vi.hoisted(() => ({ seen: [] as PopoverParams[] }));

vi.mock('../../../../../src/components/utils/popover', async (importOriginal) => {
  const real = await importOriginal<{ PopoverDesktop: new (params: PopoverParams) => Record<string, unknown> }>();

  class RecordingPopover extends real.PopoverDesktop {
    constructor(params: PopoverParams) {
      seen.push(params);
      super(params);
    }
  }

  return { ...real, PopoverDesktop: RecordingPopover };
});

import { CellPopover } from '../../../../../src/tools/database/cells/cell-popover';

const anchorAt = (rect: DOMRect): HTMLElement => {
  const anchor = document.createElement('button');

  anchor.getBoundingClientRect = () => rect;
  document.body.appendChild(anchor);

  return anchor;
};

describe('CellPopover placement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seen.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('opens a panel 8px under its button and lets it slide to stay 12px inside the window', () => {
    const anchor = anchorAt(new DOMRect(1193, 262, 28, 28));
    const popover = new CellPopover({ anchor, content: document.createElement('div'), onEscape: vi.fn(), onDismiss: vi.fn() });

    popover.show();

    const params = seen[0];

    expect(params.cover).toBe(true);
    expect(params.viewportMargin).toBe(12);
    expect(params.positionContext).toBe(anchor);
    expect(params.position?.x).toBe(1193);
    expect(params.position?.y).toBe(262 + 28 + 8);
    expect(params.position?.width).toBe(28);
    popover.close();
  });

  // notion-motion.md Round 18 §2 (r18-filter-more.raw): the rule ⋯ menu's left is the button's right + 2, its top the button's top.
  it('opens beside its button when asked: left on the button\'s right plus the gap, top on the button\'s top', () => {
    const anchor = anchorAt(new DOMRect(727, 313, 20, 20));
    const popover = new CellPopover({ anchor, content: document.createElement('div'), beside: 2, onEscape: vi.fn(), onDismiss: vi.fn() });

    popover.show();

    const params = seen[0];

    expect(params.position?.x).toBe(749);
    expect(params.position?.y).toBe(313);
    popover.close();
  });
  // notion-motion.md Round 32 §1 (r32-a-movequestion-*): Move question's flyout sits on the panel's left, its right
  // edge on the row's left (the panel's left + 4), centred on the row, kept 12px inside the window.
  it('opens on the anchor\'s left, centred on it, when asked for the left aside', () => {
    const anchor = anchorAt(new DOMRect(1153, 617, 282, 28));
    const popover = new CellPopover({ anchor, content: document.createElement('div'), aside: { side: 'left', gap: 0 }, onEscape: vi.fn(), onDismiss: vi.fn() });

    popover.show();

    const params = seen[0];

    expect(params.placeLeftOfAnchor).toBe(true);
    expect(params.asideSide).toBe('left');
    expect(params.offset).toBe(0);
    expect(params.viewportMargin).toBe(12);
    expect(params.cover).toBeUndefined();
    expect(params.position).toBeUndefined();
    popover.close();
  });

  it.each([
    { name: 'over its cell', options: { cover: true as const }, covered: true },
    { name: 'under its cell', options: { cover: true as const, below: true }, covered: false },
    { name: 'over a value of a row page', options: { cover: 'value' as const }, covered: false },
    { name: 'as a panel', options: {}, covered: false },
  ])('an editor $name marks the cell as covered: $covered', ({ options, covered }) => {
    const anchor = anchorAt(new DOMRect(100, 100, 200, 37));
    const popover = new CellPopover({ anchor, content: document.createElement('div'), onEscape: vi.fn(), onDismiss: vi.fn(), ...options });

    popover.show();
    expect(anchor.hasAttribute('data-blok-database-cell-covered')).toBe(covered);

    popover.close();
    expect(anchor.hasAttribute('data-blok-database-cell-covered')).toBe(false);
  });
});
