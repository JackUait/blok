import { describe, expect, it } from 'vitest';

import { SlotWatch } from '../../../../src/components/utils/slot-watch';

const slotWith = (count: number): HTMLElement => {
  const slot = document.createElement('div');

  slot.append(...Array.from({ length: count }, () => document.createElement('p')));

  return slot;
};

describe('SlotWatch', () => {
  it('sees a child that came, one that left and one that took the place of another', () => {
    for (const change of [
      (slot: Element) => slot.append(document.createElement('p')),
      (slot: Element) => slot.children[1].remove(),
      (slot: Element) => slot.children[1].replaceWith(document.createElement('p')),
    ]) {
      const slot = slotWith(3);
      const watch = new SlotWatch();

      watch.start(slot);
      expect(watch.changedOnlyBy(slot.children[0])).toBe(true);
      change(slot);
      expect(watch.changedOnlyBy(slot.children[0])).toBe(false);
    }
  });

  it('allows the one holder that is asked about, and no other beside it', () => {
    const slot = slotWith(2);
    const holder = document.createElement('p');
    const watch = new SlotWatch();

    watch.start(slot);
    slot.append(holder);
    expect(watch.changedOnlyBy(holder)).toBe(true);
    slot.append(document.createElement('p'));
    expect(watch.changedOnlyBy(holder)).toBe(false);
  });

  it('still knows a change after the task that made it', async () => {
    const slot = slotWith(2);
    const watch = new SlotWatch();

    watch.start(slot);
    slot.append(document.createElement('p'));
    await Promise.resolve();
    expect(watch.changedOnlyBy(slot.children[0])).toBe(false);
  });

  it('forgets old changes on a new start, and follows only the new slot', () => {
    const [first, second] = [slotWith(2), slotWith(2)];
    const watch = new SlotWatch();

    watch.start(first);
    first.append(document.createElement('p'));
    watch.start(second);
    first.append(document.createElement('p'));
    expect(watch.changedOnlyBy(second.children[0])).toBe(true);
    second.append(document.createElement('p'));
    expect(watch.changedOnlyBy(second.children[0])).toBe(false);
  });
});
