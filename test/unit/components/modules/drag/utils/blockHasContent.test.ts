import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blockHasContent, type ContentBlock } from '../../../../../../src/components/modules/drag/utils/blockHasContent';
import { registerBlockArray } from '../../../../../../src/components/utils/block-structure';

/** A block whose holder holds one editable with `text`, or no editable at all. */
const makeBlock = (id: string, options: { text?: string; parentId?: string; isEmpty?: boolean; holder?: HTMLDivElement } = {}): ContentBlock => {
  const holder = options.holder ?? document.createElement('div');

  holder.setAttribute('data-blok-element', '');

  if (options.text !== undefined) {
    const editable = document.createElement('div');

    editable.setAttribute('contenteditable', 'true');
    editable.textContent = options.text;
    holder.appendChild(editable);
  }

  return {
    id,
    parentId: options.parentId ?? null,
    holder,
    isEmpty: options.isEmpty ?? (options.text === undefined || options.text.trim() === ''),
  };
};

describe('blockHasContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is false for an empty text block', () => {
    const block = makeBlock('p', { text: '' });

    expect(blockHasContent(block, [ block ])).toBe(false);
  });

  it('is true for a text block with text', () => {
    const block = makeBlock('p', { text: 'Hello' });

    expect(blockHasContent(block, [ block ])).toBe(true);
  });

  it('is true for a block with nothing to type into, like a divider', () => {
    const block = makeBlock('d', { isEmpty: true });

    expect(blockHasContent(block, [ block ])).toBe(true);
  });

  it('is false for a container whose only child is empty', () => {
    const callout = makeBlock('c', { isEmpty: false });
    const child = makeBlock('in', { text: '', parentId: 'c' });

    callout.holder.appendChild(child.holder);

    expect(blockHasContent(callout, [ callout, child ])).toBe(false);
  });

  it('is true for a container with a filled child, at any depth', () => {
    const callout = makeBlock('c', { isEmpty: false });
    const toggle = makeBlock('t', { text: '', parentId: 'c', isEmpty: false });
    const leaf = makeBlock('leaf', { text: 'Deep', parentId: 't' });

    callout.holder.appendChild(toggle.holder);
    toggle.holder.appendChild(leaf.holder);

    expect(blockHasContent(callout, [ callout, toggle, leaf ])).toBe(true);
  });

  it('is true for a container with its own text and an empty child', () => {
    const toggle = makeBlock('t', { text: 'Title', isEmpty: false });
    const child = makeBlock('in', { text: '', parentId: 't' });

    toggle.holder.appendChild(child.holder);

    expect(blockHasContent(toggle, [ toggle, child ])).toBe(true);
  });

  it('finds the children without asking every block, once it knows the array', () => {
    const asked = { count: 0 };
    const blocks = Array.from({ length: 40 }, (_, index) => {
      const holder = document.createElement('div');

      holder.innerHTML = '<div contenteditable="true"></div>';

      return {
        id: `b${index}`,
        get parentId(): string | null {
          asked.count++;

          return index === 1 ? 'b0' : null;
        },
        holder,
        isEmpty: index !== 1,
      };
    });

    registerBlockArray(blocks);
    expect(blockHasContent(blocks[0], blocks)).toBe(true);
    asked.count = 0;
    expect(blockHasContent(blocks[0], blocks)).toBe(true);
    expect(blockHasContent(blocks[2], blocks)).toBe(false);
    expect(asked.count).toBe(0);
  });
});
