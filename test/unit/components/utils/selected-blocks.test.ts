import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DATA_ATTR } from '../../../../src/components/constants';
import { SelectionFakeCursor } from '../../../../src/components/selection/fake-cursor';
import { selectOnly } from '../../../../src/components/utils/selected-blocks';

interface Fake { selected: boolean; writes: boolean[] }

const block = (selected: boolean): Fake => {
  const state = { selected };
  const writes: boolean[] = [];

  return {
    writes,
    get selected() {
      return state.selected;
    },
    set selected(next: boolean) {
      writes.push(next);
      state.selected = next;
    },
  };
};

const placeFakeCursor = (): HTMLElement => {
  const line = document.createElement('div');

  line.textContent = 'text';
  document.body.appendChild(line);

  const range = document.createRange();

  range.selectNodeContents(line);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  SelectionFakeCursor.addFakeCursor();
  expect(line.querySelector(`[${DATA_ATTR.fakeCursor}]`)).not.toBeNull();

  return line;
};

describe('selectOnly', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('leaves exactly the given blocks selected', () => {
    const blocks = [block(true), block(false), block(true), block(false)];

    selectOnly(blocks, new Set([blocks[1], blocks[2]]));

    expect(blocks.map((one) => one.selected)).toEqual([false, true, true, false]);
  });

  it('does not write to a block that was not selected and stays so', () => {
    const blocks = [block(true), block(false), block(false)];

    selectOnly(blocks, new Set());

    expect(blocks.map((one) => one.writes)).toEqual([[false], [], []]);
  });

  it('writes to every block while a fake cursor is on the page: the setter takes it away', () => {
    const line = placeFakeCursor();
    const blocks = [block(false), block(false)];

    selectOnly(blocks, new Set());
    expect(blocks.map((one) => one.writes)).toEqual([[false], [false]]);

    SelectionFakeCursor.removeFakeCursor(line);
    selectOnly(blocks, new Set());
    expect(blocks.map((one) => one.writes)).toEqual([[false], [false]]);
  });
});
