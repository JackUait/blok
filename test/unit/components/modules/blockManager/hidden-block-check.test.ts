import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hiddenAncestors, hiddenAncestorsOnce, hiddenBlockCheck } from '../../../../../src/components/modules/blockManager/new-block-placement';
import type { Block } from '../../../../../src/components/block';

const makeBlock = (id: string, parentId: string | null, open?: boolean): Block => {
  const holder = document.createElement('div');

  holder.setAttribute('data-blok-element', '');
  if (open !== undefined) {
    const marker = document.createElement('div');

    marker.setAttribute('data-blok-toggle-open', String(open));
    holder.append(marker);
  }

  return { id, parentId, holder } as unknown as Block;
};

describe('hiddenBlockCheck', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const children = (parent: string, count: number): Block[] =>
    Array.from({ length: count }, (_, at) => makeBlock(`${parent}-${at}`, parent));

  const blocks = [
    makeBlock('root', null),
    makeBlock('open', null, true), ...children('open', 3),
    makeBlock('closed', null, false), ...children('closed', 30),
    makeBlock('inner', 'closed', true), ...children('inner', 3),
  ];
  const getBlock = (id: string): Block | undefined => blocks.find((block) => block.id === id);

  it('says the same as the list of hiding ancestors', () => {
    const isHidden = hiddenBlockCheck(getBlock);

    expect(blocks.map(isHidden)).toEqual(blocks.map((block) => hiddenAncestors(block, getBlock).length > 0));
    expect(blocks.filter(isHidden)).toHaveLength(34);
  });

  it('gives the same ancestors in the same order', () => {
    const hiddenAbove = hiddenAncestorsOnce(getBlock);

    expect(blocks.map((block) => hiddenAbove(block).map(({ id }) => id)))
      .toEqual(blocks.map((block) => hiddenAncestors(block, getBlock).map(({ id }) => id)));
  });

  it('reads a parent once for all its children', () => {
    const isHidden = hiddenBlockCheck(getBlock);
    const search = vi.spyOn(Element.prototype, 'querySelector');
    const searchAll = vi.spyOn(Element.prototype, 'querySelectorAll');
    const reads = (): number => search.mock.calls.length + searchAll.mock.calls.length;
    const [first, ...rest] = blocks.filter((block) => block.parentId === 'closed' && block.id !== 'inner');

    expect(isHidden(first)).toBe(true);
    const once = reads();

    expect(once).toBeGreaterThan(0);
    expect(rest.every(isHidden)).toBe(true);
    expect(reads()).toBe(once);
  });
});
