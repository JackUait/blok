import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getCaretOffset } from '../../../../src/components/utils/caret';
import { forgetNoSelection, holdNoSelection, pageSelection, setSelectionAside } from '../../../../src/components/utils/page-selection';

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

  it('sees a selection made in the same task without focus once the work before it lets go', () => {
    expect(pageSelection()).toBeNull();

    forgetNoSelection();
    window.getSelection()?.selectAllChildren(field);

    expect(pageSelection()?.anchorNode).toBe(field);
  });

  it('getCaretOffset shares the one read', () => {
    const read = vi.spyOn(window, 'getSelection');

    expect(getCaretOffset(field)).toBe(0);
    expect(getCaretOffset(field)).toBe(0);
    expect(read).toHaveBeenCalledTimes(1);
  });

  describe('setSelectionAside', () => {
    it('drops the selection once and answers the later reads', () => {
      window.getSelection()?.selectAllChildren(field);
      setSelectionAside();
      const read = vi.spyOn(window, 'getSelection');

      expect(pageSelection()).toBeNull();
      expect(read).not.toHaveBeenCalled();
    });

    it.each([['forward', 1, 3], ['backward', 3, 1]])('puts a %s selection back', (_name, anchor, focus) => {
      const text = field.firstChild;

      if (text === null) throw new Error('no text');
      window.getSelection()?.setBaseAndExtent(text, anchor, text, focus);
      setSelectionAside()();

      expect([window.getSelection()?.anchorOffset, window.getSelection()?.focusOffset]).toEqual([anchor, focus]);
    });

    it('leaves a selection made meanwhile, and one in a focused field', () => {
      window.getSelection()?.selectAllChildren(field);
      const back = setSelectionAside();

      field.focus();
      window.getSelection()?.collapse(field.firstChild, 2);
      back();
      expect(window.getSelection()?.anchorOffset).toBe(2);

      setSelectionAside();
      expect(window.getSelection()?.rangeCount).toBe(1);
    });
  });

  describe('holdNoSelection', () => {
    it('reads a page without a selection once while awaited work runs', async () => {
      const read = vi.spyOn(window, 'getSelection');

      await holdNoSelection(async () => {
        pageSelection();
        await Promise.resolve();
        pageSelection();
        await Promise.resolve();
        pageSelection();
      });
      expect(read).toHaveBeenCalledTimes(1);

      pageSelection();
      expect(read).toHaveBeenCalledTimes(2);
    });

    it('sees a selection made while the work runs', async () => {
      await holdNoSelection(async () => {
        expect(pageSelection()).toBeNull();
        window.getSelection()?.collapse(field.firstChild, 2);
        document.dispatchEvent(new Event('selectionchange'));
        await Promise.resolve();

        expect(pageSelection()?.anchorOffset).toBe(2);
      });
    });

    it('forgets when the work throws', async () => {
      await expect(holdNoSelection(async () => {
        pageSelection();
        await Promise.reject(new Error('no'));
      })).rejects.toThrow('no');

      const read = vi.spyOn(window, 'getSelection');

      pageSelection();
      expect(read).toHaveBeenCalledTimes(1);
    });
  });
});
