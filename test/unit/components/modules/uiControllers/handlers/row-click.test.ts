import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';
import { placeCaretBesideRow } from '../../../../../../src/components/modules/uiControllers/handlers/row-click';

/**
 * Notion U179 (RM2 item 4): a click in the editor beside a block's row puts
 * the caret at the end of that row's line.
 */
describe('placeCaretBesideRow', () => {
  let redactor: HTMLElement;
  let holder: HTMLElement;
  let content: HTMLElement;
  let input: HTMLElement;
  let setToInput: ReturnType<typeof vi.fn>;
  let anyBlockSelected: boolean;
  let readOnly: boolean;
  let inputs: HTMLElement[];

  const blok = (): BlokModules => ({
    BlockManager: {
      getBlockByChildNode: (node: Node) => (holder.contains(node) ? { id: 'b1', holder, inputs } : undefined),
      blocks: [{ id: 'b1', holder, inputs, parentId: null }],
      setCurrentBlockByChildNode: vi.fn(),
    },
    BlockSelection: {
      get anyBlockSelected() {
        return anyBlockSelected;
      },
    },
    ReadOnly: {
      get isEnabled() {
        return readOnly;
      },
    },
    Caret: { setToInput, positions: { END: 'end' } },
  } as unknown as BlokModules);

  const click = (target: Element, init: MouseEventInit = {}): MouseEvent => {
    const event = new MouseEvent('click', { bubbles: true, button: 0, clientX: 900, clientY: 10, ...init });

    Object.defineProperty(event, 'target', { value: target });

    return event;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    anyBlockSelected = false;
    readOnly = false;
    setToInput = vi.fn();
    redactor = document.createElement('div');
    holder = document.createElement('div');
    holder.setAttribute('data-blok-id', 'b1');
    content = document.createElement('div');
    content.setAttribute('data-blok-element-content', '');
    input = document.createElement('div');
    input.contentEditable = 'true';
    input.textContent = 'Alp xha';
    content.appendChild(input);
    inputs = [input];
    holder.appendChild(content);
    redactor.appendChild(holder);
    document.body.appendChild(redactor);
  });

  afterEach(() => {
    redactor.remove();
    Reflect.deleteProperty(document, 'caretPositionFromPoint');
    vi.restoreAllMocks();
  });

  const boxAt = (element: HTMLElement, top: number, bottom: number): void => {
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 700, bottom - top));
  };

  it('puts the caret at the line end of the block whose holder was clicked beside its content', () => {
    expect(placeCaretBesideRow(blok(), redactor, click(holder))).toBe(true);
    expect(setToInput).toHaveBeenCalledWith(input, 'end');
  });

  it('leaves a click inside the block content to the browser', () => {
    expect(placeCaretBesideRow(blok(), redactor, click(input))).toBe(false);
    expect(setToInput).not.toHaveBeenCalled();
  });

  it('leaves a click outside the editor alone', () => {
    const outside = document.createElement('div');

    document.body.appendChild(outside);
    expect(placeCaretBesideRow(blok(), redactor, click(outside))).toBe(false);
    expect(setToInput).not.toHaveBeenCalled();
    outside.remove();
  });

  it.each([
    ['a Shift-click', { shiftKey: true }],
    ['a right click', { button: 2 }],
  ])('leaves %s alone', (_name, init) => {
    expect(placeCaretBesideRow(blok(), redactor, click(holder, init))).toBe(false);
    expect(setToInput).not.toHaveBeenCalled();
  });

  it('keeps a block selection a drag just made', () => {
    anyBlockSelected = true;
    expect(placeCaretBesideRow(blok(), redactor, click(holder))).toBe(false);
    expect(setToInput).not.toHaveBeenCalled();
  });

  it('leaves a click on the toolbar the block holds to the toolbar', () => {
    const toolbar = document.createElement('div');
    const plus = document.createElement('div');

    toolbar.setAttribute('data-blok-toolbar', '');
    toolbar.appendChild(plus);
    holder.appendChild(toolbar);

    expect(placeCaretBesideRow(blok(), redactor, click(plus))).toBe(false);
    expect(setToInput).not.toHaveBeenCalled();
  });

  it('places nothing in read-only mode', () => {
    readOnly = true;
    expect(placeCaretBesideRow(blok(), redactor, click(holder))).toBe(false);
    expect(setToInput).not.toHaveBeenCalled();
  });

  it('never puts the caret in an input a hidden tab holds', () => {
    // A hidden tab panel is display:none: its input has an empty box at 0,0,
    // so "the last input above the click" would always pick it.
    const hidden = document.createElement('div');

    hidden.contentEditable = 'true';
    content.appendChild(hidden);
    inputs = [input, hidden];
    boxAt(input, 100, 130);
    boxAt(hidden, 0, 0);
    Object.defineProperty(input, 'checkVisibility', { value: () => true });
    Object.defineProperty(hidden, 'checkVisibility', { value: () => false });

    expect(placeCaretBesideRow(blok(), redactor, click(holder, { clientY: 160 }))).toBe(true);
    expect(setToInput).toHaveBeenCalledWith(input, 'end');
  });

  it('puts the caret at the line end for a click above the line, not in the top padding', () => {
    // Chrome hit-tests the input's top padding to offset 0; only the text line gives its end.
    const text = input.firstChild;

    if (text === null) {
      throw new Error('text missing');
    }
    input.style.padding = '7px 0';
    boxAt(input, 100, 134);
    Object.defineProperty(document, 'caretPositionFromPoint', {
      configurable: true,
      value: (_x: number, y: number) => ({ offsetNode: text, offset: y < 107 || y > 127 ? 0 : 7 }),
    });

    expect(placeCaretBesideRow(blok(), redactor, click(holder, { clientY: 90 }))).toBe(true);
    expect(window.getSelection()?.focusOffset).toBe(7);
  });
});
