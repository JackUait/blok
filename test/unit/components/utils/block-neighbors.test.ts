import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchBlockNeighbors } from '../../../../src/components/utils/block-neighbors';

const holder = (tool: string, id: string): HTMLElement => {
  const el = document.createElement('div');

  el.setAttribute('data-blok-element', '');
  el.setAttribute('data-blok-component', tool);
  el.setAttribute('data-blok-id', id);

  return el;
};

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
});
