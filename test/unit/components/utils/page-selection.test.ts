import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getCaretOffset } from '../../../../src/components/utils/caret';
import { pageSelection } from '../../../../src/components/utils/page-selection';

describe('pageSelection', () => {
  let field: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    field = document.createElement('div');
    field.tabIndex = 0;
    field.textContent = 'text';
    document.body.append(field);
    window.getSelection()?.removeAllRanges();
  });

  afterEach(async () => {
    field.remove();
    vi.restoreAllMocks();
    await Promise.resolve();
  });

  it('reads a page without a selection once per task', async () => {
    const read = vi.spyOn(window, 'getSelection');

    expect(pageSelection()).toBeNull();
    expect(pageSelection()).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    expect(pageSelection()).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('sees a caret put in a focused field later in the same task', () => {
    expect(pageSelection()).toBeNull();

    field.focus();
    window.getSelection()?.collapse(field.firstChild, 1);

    expect(pageSelection()?.anchorOffset).toBe(1);
  });

  it('getCaretOffset shares the one read', () => {
    const read = vi.spyOn(window, 'getSelection');

    expect(getCaretOffset(field)).toBe(0);
    expect(getCaretOffset(field)).toBe(0);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
