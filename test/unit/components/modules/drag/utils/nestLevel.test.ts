import { describe, expect, it } from 'vitest';
import type { Block } from '../../../../../../src/components/block';
import { ancestorLevel, boxLevel, containerLevel, drawnEndInset, NEST_END_STEP } from '../../../../../../src/components/modules/drag/utils/nestLevel';

interface Stub { id: string; parentId: string | null; holder: HTMLElement; tool: { isLayout: boolean } }

const make = (id: string, parentId: string | null, inside: HTMLElement | null, isLayout = false): Stub => {
  const holder = document.createElement('div');

  (inside ?? document.body).appendChild(holder);

  return { id, parentId, holder, tool: { isLayout } };
};

const lookup = (stubs: Stub[]) => (id: string): Block | undefined => stubs.find(stub => stub.id === id) as unknown as Block | undefined;

describe('nest levels (Notion steps a nested block box in 6px on the right per level)', () => {
  it('steps 6px per level', () => {
    expect(NEST_END_STEP).toBe(6);
  });

  it('reads how far in a holder\'s own box ends from its margin, not from its depth', () => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    holder.style.setProperty('--_blok-block-depth', '1');
    expect(drawnEndInset(holder)).toBe(0);

    holder.style.marginRight = '12px';
    expect(drawnEndInset(holder)).toBe(12);

    holder.style.direction = 'rtl';
    holder.style.marginLeft = '6px';
    expect(drawnEndInset(holder)).toBe(6);
    holder.remove();
  });

  it('counts the containers whose holder wraps the block, not layout pieces', () => {
    const list = make('list', null, null, true);
    const column = make('col', 'list', list.holder, true);
    const callout = make('co', 'col', column.holder);
    const quote = make('qt', 'co', callout.holder);
    const child = make('p', 'qt', quote.holder);
    const get = lookup([list, column, callout, quote, child]);

    expect(containerLevel(child as unknown as Block, get)).toBe(2);
    expect(containerLevel(callout as unknown as Block, get)).toBe(0);
  });

  it('a flat child (its parent does not wrap it) is no container level, but is an ancestor level', () => {
    const parent = make('a', null, null);
    const child = make('b', 'a', null);
    const grandchild = make('c', 'b', null);
    const get = lookup([parent, child, grandchild]);

    expect(containerLevel(grandchild as unknown as Block, get)).toBe(0);
    expect(ancestorLevel(grandchild as unknown as Block, get)).toBe(2);
  });

  it('a box level counts the wrapping container and the flat levels it sits at', () => {
    const bullet = make('b', null, null);
    const toggle = make('t', 'b', null);
    const child = make('c', 't', toggle.holder);
    const get = lookup([bullet, toggle, child]);

    expect(boxLevel(child as unknown as Block, get)).toBe(2);
    expect(boxLevel(toggle as unknown as Block, get)).toBe(0);
  });

  it('stops on a parent cycle', () => {
    const a = make('a', 'b', null);
    const b = make('b', 'a', null);
    const get = lookup([a, b]);

    expect(ancestorLevel(a as unknown as Block, get)).toBe(1);
  });
});
