import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PopoverDesktop } from '../../../../../src/components/utils/popover/popover-desktop';
import { DATA_ATTR } from '../../../../../src/components/constants/data-attributes';

const row = (title: string, name: string): { icon: string; title: string; name: string; onActivate: () => void } =>
  ({ icon: '<svg></svg>', title, name, onActivate: () => {} });

const names = (list: Element): string[] => [...list.children].map(child => child.getAttribute(DATA_ATTR.itemName) ?? '?');

/** Rows a filter moved in the DOM. A moved row is restyled with everything inside it. */
const movedBy = (list: Element, filter: () => void): string[] => {
  const observer = new MutationObserver(() => undefined);

  observer.observe(list, { childList: true });
  filter();

  const moved = observer.takeRecords().flatMap(record => [...record.addedNodes]);

  observer.disconnect();

  return moved.map(node => (node as Element).getAttribute(DATA_ATTR.itemName) ?? '?');
};

describe('search moves only rows that are out of place', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const build = (): { popover: PopoverDesktop; list: Element } => {
    const popover = new PopoverDesktop({
      items: [
        row('Heading', 'heading'),
        row('Text', 'text'),
        row('Header row', 'headerRow'),
        row('Table', 'table'),
        row('Health', 'health'),
      ],
    });
    const list = popover.getElement().querySelector(`[${DATA_ATTR.popoverItems}]`);

    if (list === null) {
      throw new Error('no list');
    }

    return { popover, list };
  };

  it('a narrower query that keeps the ranking moves no row', () => {
    const { popover, list } = build();

    popover.filterItems('head');
    const order = names(list);

    expect(movedBy(list, () => popover.filterItems('heade'))).toEqual([]);
    expect(names(list)).toEqual(order);
  });

  it('ends in the order of appending every match: other rows first in their order, then the matches by rank', () => {
    const { popover, list } = build();

    for (const query of ['h', 'he', 'ta', 'hea', 'e', 't', 'head', 'x', 'a']) {
      const before = names(list);

      popover.filterItems(query);

      const after = names(list);
      const shown = [...list.children].filter(child => !child.hasAttribute(DATA_ATTR.hidden)).map(child => child.getAttribute(DATA_ATTR.itemName) ?? '?');
      const others = before.filter(name => !shown.includes(name));

      expect(after).toEqual([...others, ...after.slice(others.length)]);
      expect(after.slice(others.length).sort()).toEqual([...shown].sort());
    }
  });

  it('clearing the query moves back only rows that left their place', () => {
    const { popover, list } = build();

    popover.filterItems('table');
    const moved = movedBy(list, () => popover.filterItems(''));

    expect(names(list)).toEqual(['heading', 'text', 'headerRow', 'table', 'health']);
    expect(moved).not.toContain('heading');
    expect(moved).not.toContain('text');
  });
});
