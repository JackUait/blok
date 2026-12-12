import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PopoverDesktop } from '../../../../../src/components/utils/popover/popover-desktop';
import { PopoverItemType } from '../../../../../src/components/utils/popover/components/popover-item';
import { DATA_ATTR } from '../../../../../src/components/constants/data-attributes';

const label = (text: string): HTMLElement => {
  const el = document.createElement('div');

  el.setAttribute(DATA_ATTR.menuLabel, '');
  el.textContent = text;

  return el;
};

const row = (title: string, name: string): { icon: string; title: string; name: string; onActivate: () => void } =>
  ({ icon: '<svg></svg>', title, name, onActivate: () => {} });

/** Html rows of the list, each with whether it carries the mark and whether a line sits right before it. */
const marks = (popover: PopoverDesktop): Array<{ marked: boolean; afterLine: boolean }> => {
  const list = popover.getElement().querySelector(`[${DATA_ATTR.popoverItems}]`);

  return [...(list?.children ?? [])]
    .filter(child => child.hasAttribute(DATA_ATTR.popoverItemHtml))
    .map(child => ({
      marked: child.hasAttribute(DATA_ATTR.popoverItemAfterSeparator),
      afterLine: child.previousElementSibling?.hasAttribute(DATA_ATTR.popoverItemSeparator) === true,
    }));
};

/**
 * A label under a line gets its own top padding. A `+` rule drew it, but with
 * Chrome's MathML sheet loaded any sibling rule makes every list change restyle
 * the whole list, so the popover marks those rows instead.
 */
describe('popover rows right after a line', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const build = (): PopoverDesktop => new PopoverDesktop({
    items: [
      { type: PopoverItemType.Html, element: label('First') },
      row('Alpha', 'alpha'),
      { type: PopoverItemType.Separator },
      row('Beta', 'beta'),
      { type: PopoverItemType.Html, element: label('Second') },
      row('Gamma', 'gamma'),
      { type: PopoverItemType.Separator },
      { type: PopoverItemType.Html, element: label('Third') },
    ],
  });

  it('marks exactly the html rows a line sits right before', () => {
    const popover = build();

    expect(marks(popover)).toEqual([
      { marked: false, afterLine: false },
      { marked: false, afterLine: false },
      { marked: true, afterLine: true },
    ]);
  });

  it('keeps the marks in step while a search moves rows and after it clears', () => {
    const popover = build();

    // Beta moves to the end, so the line now sits right before "Second".
    popover.filterItems('beta');
    expect(marks(popover)[1]).toEqual({ marked: true, afterLine: true });
    marks(popover).forEach(({ marked, afterLine }) => expect(marked).toBe(afterLine));

    popover.filterItems('a');
    marks(popover).forEach(({ marked, afterLine }) => expect(marked).toBe(afterLine));

    popover.filterItems('');
    expect(marks(popover)).toEqual([
      { marked: false, afterLine: false },
      { marked: false, afterLine: false },
      { marked: true, afterLine: true },
    ]);
  });
});
