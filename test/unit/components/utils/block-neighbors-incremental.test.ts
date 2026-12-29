import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchBlockNeighbors } from '../../../../src/components/utils/block-neighbors';

const TOOLS = ['paragraph', 'list', 'toggle', 'page', 'page-link', 'header'];
const MARKS = /^data-blok-(follows|nest-out|plate-|precedes|place)/;

const randomFrom = (seed: number): (() => number) => {
  const state = { value: seed };

  return () => {
    state.value = (state.value * 16807) % 2147483647;

    return state.value / 2147483647;
  };
};

const holderOf = (random: () => number, depth: number): HTMLElement => {
  const holder = document.createElement('div');
  const tool = TOOLS[Math.floor(random() * TOOLS.length)];

  holder.setAttribute('data-blok-element', '');
  holder.setAttribute('data-blok-component', tool);
  if (depth > 0) {
    holder.setAttribute('data-blok-depth', String(depth));
  }
  holder.innerHTML = '<div data-blok-element-content></div>';
  if (tool === 'toggle' && random() < 0.7) {
    const slot = document.createElement('div');

    slot.setAttribute('data-blok-nested-blocks', '');
    slot.append(...Array.from({ length: 1 + Math.floor(random() * 3) }, () => holderOf(random, 0)));
    holder.firstElementChild?.append(slot);
  }
  if (tool === 'header' && random() < 0.5) {
    const cell = document.createElement('div');

    cell.setAttribute('data-blok-nested-blocks', '');
    cell.setAttribute('data-blok-table-cell-blocks', '');
    cell.append(holderOf(random, 0));
    holder.firstElementChild?.append(cell);
  }

  return holder;
};

/** One random edit: add, remove, select, indent or move a block, or put a list's blocks in a new list. */
const editOnce = (root: HTMLElement, random: () => number, levels: number): void => {
  const holders = [...root.querySelectorAll('[data-blok-element]')].slice(1);
  const holder = holders[Math.floor(random() * holders.length)];
  const other = holders[Math.floor(random() * holders.length)];
  const kind = random();

  if (kind < 0.3) {
    holder.before(holderOf(random, Math.floor(random() * levels)));
  } else if (kind < 0.5) {
    holders.length > 5 && holder.remove();
  } else if (kind < 0.7) {
    holder.getAttribute('data-blok-selected') === 'true'
      ? holder.removeAttribute('data-blok-selected')
      : holder.setAttribute('data-blok-selected', 'true');
  } else if (kind < 0.75) {
    const lists = [...root.querySelectorAll('[data-blok-nested-blocks]')];
    const old = lists.at(Math.floor(random() * lists.length));
    const next = old?.cloneNode(false) as Element | undefined;

    next?.append(...old?.children ?? []);
    next !== undefined && old?.replaceWith(next);
  } else if (kind < 0.85) {
    holder.setAttribute('data-blok-depth', String(Math.floor(random() * levels)));
  } else if (!holder.contains(other)) {
    other.after(holder);
  }
};

/** The same tree marked from nothing. */
const markedFresh = (root: HTMLElement): string => {
  const copy = root.cloneNode(true) as HTMLElement;

  copy.querySelectorAll('*').forEach((element) => {
    element.getAttributeNames().filter((name) => MARKS.test(name) && name !== 'data-blok-plate-leaving').forEach((name) => element.removeAttribute(name));
  });
  watchBlockNeighbors(copy)();

  return normalized(copy);
};

/** The markup with sorted attributes: only their values matter, not the order they were set in. */
const normalized = (root: HTMLElement): string => [root, ...root.querySelectorAll('*')]
  .map((element) => element.getAttributeNames().sort().map((name) => `${name}=${element.getAttribute(name)}`).join(' '))
  .join('\n');

describe('watchBlockNeighbors after small changes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it.each(Array.from({ length: 24 }, (_, index) => index + 1))('ends with the marks a full pass gives (seed %i)', async (seed) => {
    const random = randomFrom(seed * 7919);
    const root = document.createElement('div');
    // Two levels: always a valid tree. Three: often turns flat and back. Five: mostly flat.
    const levels = [2, 3, 5][seed % 3];

    root.setAttribute('data-blok-redactor', '');
    root.append(...Array.from({ length: 25 }, () => holderOf(random, Math.floor(random() * 2))));
    root.firstElementChild?.removeAttribute('data-blok-depth');
    document.body.append(root);
    const stop = watchBlockNeighbors(root);

    for (let step = 0; step < 60; step++) {
      Array.from({ length: 1 + Math.floor(random() * 3) }).forEach(() => editOnce(root, random, levels));
      await Promise.resolve();

      expect(normalized(root)).toBe(markedFresh(root));
    }
    stop();
  });

  it.each([
    ['', '0'],
    [' in a list that is not a tree', '3'],
  ])('reads a fixed number of holders for one added block%s, however long the document is', async (_, strayDepth) => {
    const readsFor = async (length: number): Promise<number> => {
      const root = document.createElement('div');
      const paragraph = (): HTMLElement => {
        const holder = document.createElement('div');

        holder.setAttribute('data-blok-element', '');
        holder.setAttribute('data-blok-component', 'paragraph');

        return holder;
      };

      root.setAttribute('data-blok-redactor', '');
      root.append(...Array.from({ length }, paragraph));
      root.children[5].setAttribute('data-blok-depth', strayDepth);
      const stop = watchBlockNeighbors(root);

      root.children[length / 2].after(paragraph());
      const reads = vi.spyOn(Element.prototype, 'getAttribute');

      await Promise.resolve();
      const count = reads.mock.calls.length;

      reads.mockRestore();
      stop();

      return count;
    };

    expect(await readsFor(400)).toBe(await readsFor(40));
  });

  it('reads a group once when several of its blocks change together', async () => {
    const readsFor = async (changed: number): Promise<number> => {
      const root = document.createElement('div');

      root.setAttribute('data-blok-redactor', '');
      root.append(...Array.from({ length: 200 }, (_, index) => {
        const holder = document.createElement('div');

        holder.setAttribute('data-blok-element', '');
        holder.setAttribute('data-blok-component', 'paragraph');
        holder.setAttribute('data-blok-depth', index === 0 ? '0' : '1');

        return holder;
      }));
      const stop = watchBlockNeighbors(root);

      [...root.children].slice(50, 50 + changed).forEach((holder) => holder.setAttribute('data-blok-depth', '2'));
      const reads = vi.spyOn(Element.prototype, 'getAttribute');

      await Promise.resolve();
      const count = reads.mock.calls.length;

      reads.mockRestore();
      stop();

      return count;
    };

    expect(await readsFor(10)).toBeLessThan(2 * await readsFor(1));
  });
});
