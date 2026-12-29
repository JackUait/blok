import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isTextReadOnly } from '../../../../src/components/utils/read-only-text';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';

interface Line {
  id: string;
  holder: HTMLElement;
  toolReadOnly: boolean;
  parentId: string | null;
}

const line = (id: string, toolReadOnly = false, parentId: string | null = null): Line => {
  const holder = document.createElement('p');

  holder.textContent = `line ${id}`;
  document.body.append(holder);

  return { id, holder, toolReadOnly, parentId };
};

const blokOf = (lines: Line[], isEnabled = false): Pick<BlokModules, 'ReadOnly' | 'BlockManager'> => ({
  ReadOnly: { isEnabled },
  BlockManager: {
    blocks: lines,
    getBlock: (element: HTMLElement): Line | undefined => lines.find(({ holder }) => holder.contains(element)),
    getBlockById: (id: string): Line | undefined => lines.find((one) => one.id === id),
  },
} as unknown as Pick<BlokModules, 'ReadOnly' | 'BlockManager'>);

const textOf = ({ holder }: Line): Text => holder.firstChild as Text;

/** Selects from an offset in one line to an offset in another; the first is where the drag began. */
const select = (from: Line, start: number, to: Line, end: number): Selection | null => {
  const selection = window.getSelection();

  selection?.setBaseAndExtent(textOf(from), start, textOf(to), end);

  return selection;
};

describe('isTextReadOnly', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    document.body.replaceChildren();
  });

  it('follows the editor when the whole of it is read-only', () => {
    expect(isTextReadOnly(blokOf([], true), null)).toBe(true);
    expect(isTextReadOnly(blokOf([]), null)).toBe(false);
  });

  it('asks the block of the text, and every block above it', () => {
    const lines = [line('open'), line('closed', true), line('inside', false, 'closed')];

    expect(lines.map((one) => isTextReadOnly(blokOf(lines), select(one, 0, one, 4)))).toEqual([false, true, true]);
  });

  it.each(['down', 'up'])('sees a closed block between two open ones, selected %s', (way) => {
    const lines = [line('first'), line('closed', true), line('last')];
    const selection = way === 'down' ? select(lines[0], 2, lines[2], 3) : select(lines[2], 3, lines[0], 2);

    expect(isTextReadOnly(blokOf(lines), selection)).toBe(true);
  });

  it.each(['down', 'up'])('leaves out a closed block the selection only touches, selected %s', (way) => {
    const lines = [line('open'), line('closed', true)];
    const selection = way === 'down' ? select(lines[0], 0, lines[1], 0) : select(lines[1], 0, lines[0], 0);

    expect(isTextReadOnly(blokOf(lines), selection)).toBe(false);
  });
});
