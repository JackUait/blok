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

