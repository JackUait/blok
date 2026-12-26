import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchBlockNeighbors } from '../../../../src/components/utils/block-neighbors';

const holder = (tool: string, id: string, depth = 0): HTMLElement => {
  const el = document.createElement('div');

  el.setAttribute('data-blok-element', '');
  el.setAttribute('data-blok-component', tool);
  el.setAttribute('data-blok-id', id);
  if (depth > 0) {
    el.setAttribute('data-blok-depth', String(depth));
  }

  return el;
};

const follows = (root: Element): Array<string | null> => [...root.children].map((el) => el.getAttribute('data-blok-follows'));
const closes = (root: Element): string[] => [...root.children].map((el) => el.getAttribute('data-blok-nest-out') ?? '');

/** Mutation records arrive in a microtask. */
const settle = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 0);
});

describe('watchBlockNeighbors', () => {
  let root: HTMLElement;
  let stop: () => void;

  beforeEach(() => {
    vi.clearAllMocks();
    root = document.createElement('div');
    root.setAttribute('data-blok-redactor', '');
    document.body.append(root);
  });

  afterEach(() => {
    stop();
    root.remove();
    vi.restoreAllMocks();
  });

  it('marks a list item or toggle that follows another one, and nothing else', () => {
    root.append(holder('paragraph', 'p'), holder('list', 'a'), holder('toggle', 'b'), holder('paragraph', 'q'), holder('list', 'c'));
    stop = watchBlockNeighbors(root);

    expect([...root.children].map((el) => el.getAttribute('data-blok-follows'))).toEqual([null, null, 'list', null, null]);
  });

  it('marks a page link that follows another page link', () => {
    root.append(holder('page', 'a'), holder('page', 'b'), holder('list', 'c'));
    stop = watchBlockNeighbors(root);

    expect([...root.children].map((el) => el.getAttribute('data-blok-follows'))).toEqual([null, 'page', null]);
  });

  // Notion draws a link to page (alias) with the same row as a sub-page.
  it('treats a link to page as a page row: it closes up to its neighbour and its parent the same way', () => {
    root.append(
      holder('page-link', 'a'), holder('page-link', 'b'), holder('page', 'c'), holder('page-link', 'd'),
      holder('list', 'm'), holder('page-link', 'mc', 1),
      holder('paragraph', 'p'), holder('page-link', 'pc', 1)
    );
    stop = watchBlockNeighbors(root);

    expect(follows(root)).toEqual([null, 'page', 'page', 'page', null, 'parent-list', null, 'parent']);
    expect(closes(root)).toEqual(['', '', '', '', '', '', '', '1']);
    expect(root.querySelector('[data-blok-id="p"]')?.getAttribute('data-blok-precedes')).toBe('parent-page');
  });

  it('marks the item after a toggle whose last child is a list item', () => {
    const toggle = holder('toggle', 't');
    const children = document.createElement('div');

    children.setAttribute('data-blok-nested-blocks', '');
    children.append(holder('list', 'child'));
    toggle.append(children);
    root.append(toggle, holder('list', 'after'));
    stop = watchBlockNeighbors(root);

    expect(root.lastElementChild?.getAttribute('data-blok-follows')).toBe('list-tail');
  });

  it('keeps the marks right as blocks come and go, in nested lists too', async () => {
    const callout = holder('callout', 'c');
    const nested = document.createElement('div');

    nested.setAttribute('data-blok-nested-blocks', '');
    callout.append(nested);
    root.append(holder('list', 'a'), callout);
    stop = watchBlockNeighbors(root);

    const moved = holder('list', 'b');

    root.insertBefore(moved, callout);
    nested.append(holder('page', 'x'), holder('page', 'y'));
    await settle();

    expect(moved.getAttribute('data-blok-follows')).toBe('list');
    expect(nested.lastElementChild?.getAttribute('data-blok-follows')).toBe('page');

    root.firstElementChild?.remove();
    await settle();

    expect(moved.hasAttribute('data-blok-follows')).toBe(false);
  });

  it('marks a first child by its parent: a page link under a list item closes up more', () => {
    root.append(
      holder('paragraph', 'p'), holder('paragraph', 'pc', 1),
      holder('list', 'l'), holder('list', 'lc', 1),
      holder('list', 'm'), holder('page', 'mc', 1),
      holder('paragraph', 'q'), holder('list', 'qc', 1)
    );
    stop = watchBlockNeighbors(root);

    expect(follows(root)).toEqual([null, 'parent', null, 'list', 'list', 'parent-list', null, 'parent']);
  });

  it('pairs a block with its tree sibling, skipping the sibling\'s children', () => {
    root.append(holder('paragraph', 'p'), holder('list', 'pc', 1), holder('list', 'after'), holder('list', 'l'), holder('paragraph', 'lc', 1), holder('list', 'after2'));
    stop = watchBlockNeighbors(root);

    expect(follows(root)).toEqual([null, 'parent', null, 'list', 'parent', 'list']);
  });

  it('counts the levels a last child closes, except a list item\'s list, toggle or page link', () => {
    root.append(
      holder('paragraph', 'a'), holder('paragraph', 'b', 1), holder('paragraph', 'c', 2), holder('paragraph', 'd', 3),
      holder('list', 'e'), holder('list', 'f', 1), holder('paragraph', 'g', 2),
      holder('list', 'h'), holder('toggle', 'i', 1),
      holder('list', 'j'), holder('page', 'k', 1),
      holder('paragraph', 'm'), holder('page', 'n', 1)
    );
    stop = watchBlockNeighbors(root);

    expect(closes(root)).toEqual(['', '', '', '3', '', '', '1', '', '', '', '', '', '1']);
  });

  it('counts down to the first block of a nested list', () => {
    const toggle = holder('toggle', 't');
    const children = document.createElement('div');

    children.setAttribute('data-blok-nested-blocks', '');
    children.append(holder('paragraph', 'x', 1), holder('paragraph', 'y', 2));
    toggle.append(children);
    root.append(toggle);
    stop = watchBlockNeighbors(root);

    expect(closes(children)).toEqual(['', '1']);
    expect(follows(children)).toEqual([null, 'parent']);
  });

  it('re-marks when Tab or Shift+Tab changes a block\'s depth', async () => {
    const second = holder('paragraph', 'b');

    root.append(holder('paragraph', 'a'), second, holder('paragraph', 'c'));
    stop = watchBlockNeighbors(root);

    second.setAttribute('data-blok-depth', '1');
    await settle();

    expect(follows(root)).toEqual([null, 'parent', null]);
    expect(closes(root)).toEqual(['', '1', '']);

    second.setAttribute('data-blok-depth', '0');
    await settle();

    expect(follows(root)).toEqual([null, null, null]);
    expect(closes(root)).toEqual(['', '', '']);
  });

  it('reads a list as flat when its depths cannot be a tree, as under columns', () => {
    root.append(holder('paragraph', 'p'), holder('list', 'a', 2), holder('paragraph', 'q'), holder('list', 'b', 2), holder('list', 'c', 2));
    stop = watchBlockNeighbors(root);

    expect(follows(root)).toEqual([null, null, null, null, 'list']);
    expect(closes(root)).toEqual(['', '', '', '', '']);
  });

  it('caps the closed levels at 8', () => {
    root.append(...Array.from({ length: 11 }, (_, index) => holder('paragraph', `d${index}`, index)), holder('paragraph', 'after'));
    stop = watchBlockNeighbors(root);

    expect(root.children[10].getAttribute('data-blok-nest-out')).toBe('8');
  });

  it('writes no inline style, so nothing inherits into a container', () => {
    root.append(holder('paragraph', 'p'), holder('callout', 'c', 1), holder('paragraph', 'after'));
    stop = watchBlockNeighbors(root);

    expect(root.children[1].getAttribute('style')).toBeNull();
  });
});


/**
 * The selection plate (main.css, CLAUDE.md "Block selection paint law") reads these marks:
 * a list item's edge insets, the mark of the holder below, and how flat children join
 * their selected parent's plate.
 */
describe('watchBlockNeighbors: plate marks', () => {
  let root: HTMLElement;
  let stop: () => void;

  const attr = (name: string): Array<string | null> => [...root.children].map((el) => el.getAttribute(name));
  const select = (el: Element | undefined, on = true): void => {
    if (on) {
      el?.setAttribute('data-blok-selected', 'true');
    } else {
      el?.removeAttribute('data-blok-selected');
    }
  };

  beforeEach(() => {
    vi.clearAllMocks();
    root = document.createElement('div');
    root.setAttribute('data-blok-redactor', '');
    document.body.append(root);
  });

  afterEach(() => {
    stop();
    root.remove();
    vi.restoreAllMocks();
  });

  it('insets a list edge 1px next to a list sibling and leaves other blocks alone', () => {
    root.append(holder('header', 'h'), holder('list', 'a'), holder('list', 'b'), holder('toggle', 't'), holder('paragraph', 'p'));
    stop = watchBlockNeighbors(root);

    expect(attr('data-blok-plate-top')).toEqual([null, null, '1', '1', null]);
    expect(attr('data-blok-plate-bottom')).toEqual([null, '1', '1', null, null]);
  });

  it('insets a list edge 0px under a list parent where no list sibling touches it', () => {
    const toggle = holder('toggle', 't');
    const children = document.createElement('div');

    children.setAttribute('data-blok-nested-blocks', '');
    children.append(holder('header', 'h'), holder('list', 'a'), holder('list', 'b'));
    toggle.append(children);
    root.append(toggle, holder('list', 'x'), holder('list', 'x1', 1));
    stop = watchBlockNeighbors(root);

    const kids = [...children.children];

    expect(kids.map((el) => el.getAttribute('data-blok-plate-top'))).toEqual([null, '0', '1']);
    expect(kids.map((el) => el.getAttribute('data-blok-plate-bottom'))).toEqual([null, '1', '0']);
    // A flat child under a list item: no siblings, so both edges sit on the parent.
    expect(root.children[2].getAttribute('data-blok-plate-top')).toBe('0');
    expect(root.children[2].getAttribute('data-blok-plate-bottom')).toBe('0');
  });

  it('marks a holder with the mark of the holder right below it', () => {
    root.append(holder('list', 'a'), holder('list', 'b'), holder('paragraph', 'p'), holder('paragraph', 'c', 1), holder('page', 'g', 1));
    stop = watchBlockNeighbors(root);

    expect(attr('data-blok-precedes')).toEqual(['list', null, 'parent', null, null]);
  });

  it('tells a page link first child apart from other first children', () => {
    root.append(holder('paragraph', 'p'), holder('page', 'g', 1));
    stop = watchBlockNeighbors(root);

    expect(attr('data-blok-precedes')).toEqual(['parent-page', null]);
  });

  it('joins a selected parent with its flat children into one plate, children reaching back to the parent', async () => {
    root.append(holder('paragraph', 'p'), holder('paragraph', 'c', 1), holder('paragraph', 'g', 2), holder('list', 'l', 1), holder('paragraph', 'after'));
    stop = watchBlockNeighbors(root);

    select(root.children[0]);
    await settle();

    expect(attr('data-blok-plate-join')).toEqual(['start', 'middle', 'middle', 'end', null]);
    // Covered, not selected themselves: they paint because the parent is selected.
    expect(attr('data-blok-plate-cover')).toEqual([null, 'in', 'in', 'in', null]);
    // A list holder is flush, so it needs no reach; the others reach back by their indent levels.
    expect(attr('data-blok-plate-reach')).toEqual([null, '1', '2', null, null]);

    select(root.children[0], false);
    await settle();

    expect(attr('data-blok-plate-join')).toEqual([null, null, null, null, null]);
    expect(attr('data-blok-plate-cover')).toEqual([null, null, null, null, null]);
  });

  it('ends a joined plate with the parent\'s own bottom edge', async () => {
    root.append(holder('list', 'a'), holder('list', 'a1', 1), holder('list', 'b'));
    stop = watchBlockNeighbors(root);

    expect(root.children[1].getAttribute('data-blok-plate-bottom')).toBe('0');

    select(root.children[0]);
    await settle();

    expect(attr('data-blok-plate-join')).toEqual(['start', 'end', null]);
    expect(root.children[1].getAttribute('data-blok-plate-bottom')).toBe('1');
  });

  it('keeps two selected siblings as two plates', async () => {
    root.append(holder('paragraph', 'a'), holder('paragraph', 'b'));
    stop = watchBlockNeighbors(root);

    select(root.children[0]);
    select(root.children[1]);
    await settle();

    expect(attr('data-blok-plate-join')).toEqual([null, null]);
  });

  it('fades covered children out with a leaving parent', async () => {
    root.append(holder('paragraph', 'p'), holder('paragraph', 'c', 1));
    stop = watchBlockNeighbors(root);

    root.children[0].setAttribute('data-blok-plate-leaving', '');
    await settle();

    expect(attr('data-blok-plate-cover')).toEqual([null, 'out']);
    expect(attr('data-blok-plate-join')).toEqual(['start', 'end']);
  });

  it('mirrors the cover onto the content element the plate is drawn on', async () => {
    const child = holder('paragraph', 'c', 1);
    const content = document.createElement('div');

    content.setAttribute('data-blok-element-content', '');
    child.append(content);
    root.append(holder('paragraph', 'p'), child);
    stop = watchBlockNeighbors(root);

    select(root.children[0]);
    await settle();
    expect(content.getAttribute('data-blok-plate-cover')).toBe('in');

    select(root.children[0], false);
    await settle();
    expect(content.hasAttribute('data-blok-plate-cover')).toBe(false);
  });

  it('starts a selected nested list item\'s plate at its own indent, and its family\'s too', async () => {
    const nested = (id: string, depth: number): HTMLElement => {
      const el = holder('list', id, depth);
      const wrapper = document.createElement('div');

      wrapper.setAttribute('data-list-depth', String(depth));
      el.append(wrapper);

      return el;
    };

    root.append(nested('a', 0), nested('b', 1), nested('c', 2), holder('paragraph', 'p', 3));
    stop = watchBlockNeighbors(root);

    expect(attr('data-blok-plate-indent')).toEqual([null, null, null, null]);

    select(root.children[1]);
    await settle();

    expect(attr('data-blok-plate-indent')).toEqual([null, '1', '1', '1']);
  });

  /** A callout with an empty child slot. */
  const container = (): { block: HTMLElement; slot: HTMLElement } => {
    const block = holder('callout', 'box');
    const slot = document.createElement('div');

    slot.setAttribute('data-blok-nested-blocks', '');
    block.append(slot);

    return { block, slot };
  };
  const places = (list: Element): Array<string | null> => [...list.children].map((el) => el.getAttribute('data-blok-place'));

  it('says which child of a container is first, second and last, and nothing on the page', () => {
    const { block, slot } = container();

    slot.append(holder('paragraph', 'a'), holder('paragraph', 'b'), holder('paragraph', 'c'), holder('paragraph', 'd'));
    root.append(block, holder('paragraph', 'p'));
    stop = watchBlockNeighbors(root);

    expect(places(slot)).toEqual(['first', 'second', null, 'last']);
    expect(places(root)).toEqual([null, null]);
  });

  it('keeps the places right as children come, go and leave for the page', async () => {
    const { block, slot } = container();

    slot.append(holder('paragraph', 'a'), holder('paragraph', 'b'));
    root.append(block);
    stop = watchBlockNeighbors(root);
    expect(places(slot)).toEqual(['first', 'second last']);

    slot.append(holder('paragraph', 'c'));
    await settle();
    expect(places(slot)).toEqual(['first', 'second', 'last']);

    root.append(slot.children[0]);
    await settle();
    expect(places(slot)).toEqual(['first', 'second last']);
    expect(places(root)).toEqual([null, null]);

    slot.children[1].remove();
    await settle();
    expect(places(slot)).toEqual(['first last']);

    slot.prepend(document.createElement('span'));
    await settle();
    expect(places(slot)).toEqual([null, 'second last']);
  });

  it('takes the marks off a block that moves into a table cell', async () => {
    const { block, slot } = container();
    const cell = document.createElement('div');
    const moved = holder('list', 'b');

    cell.setAttribute('data-blok-nested-blocks', '');
    cell.setAttribute('data-blok-table-cell-blocks', '');
    slot.append(holder('list', 'a'), moved);
    root.append(block, cell);
    stop = watchBlockNeighbors(root);
    expect([moved.getAttribute('data-blok-place'), moved.getAttribute('data-blok-follows')]).toEqual(['second last', 'list']);

    cell.append(moved);
    await settle();
    expect(moved.getAttributeNames().sort()).toEqual(['data-blok-component', 'data-blok-element', 'data-blok-id']);
  });

  it('takes the marks off blocks that come back inside a new table', async () => {
    const { block, slot } = container();
    const table = document.createElement('div');

    table.innerHTML = '<div data-blok-nested-blocks data-blok-table-cell-blocks></div>';
    slot.append(holder('paragraph', 'a'));
    root.append(block);
    stop = watchBlockNeighbors(root);

    const [ moved ] = slot.children;

    table.firstElementChild?.append(moved);
    root.append(table);
    await settle();
    expect(moved.hasAttribute('data-blok-place')).toBe(false);
  });

  it('marks blocks that arrive inside a new slot of their container', async () => {
    const { block, slot } = container();

    slot.remove();
    root.append(block);
    stop = watchBlockNeighbors(root);

    slot.append(holder('paragraph', 'a'), holder('paragraph', 'b'));
    block.append(slot);
    await settle();
    expect(places(slot)).toEqual(['first', 'second last']);
  });

  // An open row's holder is in its page, so the rows left behind would get another place.
  it('gives the rows of a database no marks, also while one of them is open', async () => {
    const { block, slot } = container();

    slot.setAttribute('data-blok-database-row-pool', '');
    slot.append(holder('database-row', 'a'), holder('database-row', 'b'));
    root.append(block);
    stop = watchBlockNeighbors(root);
    expect(places(slot)).toEqual([null, null]);

    block.append(slot.children[0]);
    await settle();
    expect(places(slot)).toEqual([null]);
  });

  it('tells which holders got another space, and not when only a plate changed', async () => {
    const changed = vi.fn();

    root.append(holder('list', 'a'), holder('paragraph', 'b'), holder('list', 'c'), holder('paragraph', 'd'));
    stop = watchBlockNeighbors(root, changed);
    expect(changed).not.toHaveBeenCalled();

    select(root.children[3]);
    await settle();
    expect(changed).not.toHaveBeenCalled();

    root.children[1].remove();
    await settle();
    expect(changed.mock.calls).toEqual([[ root.children[1] ]]);
  });
});
