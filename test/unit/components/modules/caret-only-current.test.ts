import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Caret } from '../../../../src/components/modules/caret';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type { Block } from '../../../../src/components/block';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';

describe('Caret.setToBlock with onlyCurrent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('makes the block and its last input current and leaves the page caret alone', () => {
    const inputs = [document.createElement('div'), document.createElement('div')];
    const block = { focusable: true, inputs, firstInput: inputs[0], lastInput: inputs[1], currentInput: undefined };
    const manager: { currentBlock?: unknown } = {};
    const clearSelection = vi.fn();
    const caret = new Caret({ config: {}, eventsDispatcher: new EventsDispatcher() });

    caret.state = { BlockManager: manager, BlockSelection: { clearSelection } } as unknown as BlokModules;
    const select = vi.spyOn(window, 'getSelection');

    caret.setToBlock(block as unknown as Block, caret.positions.END, 0, { onlyCurrent: true });

    expect(manager.currentBlock).toBe(block);
    expect(block.currentInput).toBe(inputs[1]);
    expect(select).not.toHaveBeenCalled();
    expect(clearSelection).not.toHaveBeenCalled();
  });
});
