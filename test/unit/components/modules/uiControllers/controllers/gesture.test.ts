import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GestureController } from '../../../../../../src/components/modules/uiControllers/controllers/gesture';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';
import type { ModuleConfig } from '../../../../../../src/types-internal/module-config';
import { usePlatform } from '../../../../helpers/platform';

describe('GestureController', () => {
  let wrapper: HTMLElement;
  let input: HTMLElement;
  let controller: GestureController;
  let yjs: { beginGesture: ReturnType<typeof vi.fn>; holdCapture: ReturnType<typeof vi.fn>; releaseCapture: ReturnType<typeof vi.fn>; stepHeld: boolean };
  let selectedBlocks: boolean;
  let lineBreaks: boolean;
  let blockMenu: HTMLElement | null;
  let noteUserInput: ReturnType<typeof vi.fn>;
  let landHeldUserEdits: ReturnType<typeof vi.fn>;
  let noteUserAct: ReturnType<typeof vi.fn>;

  const key = (init: KeyboardEventInit): void => {
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
  };

  const caretAt = (offset: number): void => {
    const text = input.firstChild;

    if (text === null) {
      throw new Error('empty input');
    }
    window.getSelection()?.collapse(text, offset);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    selectedBlocks = false;
    lineBreaks = false;
    blockMenu = null;
    wrapper = document.createElement('div');
    wrapper.setAttribute('data-blok-editor', '');
    input = document.createElement('div');
    input.contentEditable = 'true';
    input.textContent = 'Hello';
    wrapper.appendChild(input);
    document.body.appendChild(wrapper);

    yjs = { beginGesture: vi.fn(), holdCapture: vi.fn(), releaseCapture: vi.fn(), stepHeld: false };
    noteUserInput = vi.fn();
    landHeldUserEdits = vi.fn();
    noteUserAct = vi.fn();
    controller = new GestureController({ config: {}, eventsDispatcher: {} } as unknown as ModuleConfig);
    controller.state = {
      YjsManager: yjs,
      BlockSelection: { get anyBlockSelected() {
        return selectedBlocks;
      } },
      BlockManager: { getBlockByChildNode: () => ({ inputs: [input], tool: { isLineBreaksEnabled: lineBreaks } }), noteUserInput, noteUserAct, landHeldUserEdits },
      ModificationsObserver: { awaitsTouches: false },
      BlockSettings: { contains: (node: HTMLElement) => blockMenu?.contains(node) === true },
      // Bold defers to the browser at a caret; code writes a placeholder.
      Tools: { inlineTools: new Map([
        ['bold', { shortcut: 'CMD+B', nativeCaretShortcut: true, allowCaretShortcut: false }],
        ['code', { shortcut: 'CMD+E', nativeCaretShortcut: false, allowCaretShortcut: false }],
      ]) },
    } as unknown as BlokModules;
    controller.setWrapperElement(wrapper);
    controller.enable();
    caretAt(2);
  });

  afterEach(() => {
    controller.disable();
    wrapper.remove();
    vi.restoreAllMocks();
  });

  it('treats a printable key as typing', () => {
    key({ key: 'a' });

    expect(yjs.beginGesture).toHaveBeenCalledWith('typing');
  });

  it('treats a printable key over a block selection as discrete', () => {
    selectedBlocks = true;
    key({ key: 'a' });

    expect(yjs.beginGesture).toHaveBeenCalledWith('discrete');
  });

  describe('a key on the page body in navigation mode (focus left the editor)', () => {
    const bodyKey = (init: KeyboardEventInit): void => {
      window.getSelection()?.removeAllRanges();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
    };

    it('starts a gesture when this editor has blocks selected', () => {
      selectedBlocks = true;
      bodyKey({ key: 'Backspace' });

      expect(yjs.beginGesture).toHaveBeenCalledWith('discrete');
    });

    it('starts none when this editor has no blocks selected', () => {
      bodyKey({ key: 'Backspace' });

      expect(yjs.beginGesture).not.toHaveBeenCalled();
    });

    it('starts none for a key typed into a field mounted on the body (a menu search)', () => {
      const field = document.createElement('input');

      document.body.appendChild(field);
      selectedBlocks = true;
      window.getSelection()?.removeAllRanges();
      field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' }));
      field.remove();

      expect(yjs.beginGesture).not.toHaveBeenCalled();
    });

    it('leaves a key from another editor to that editor', () => {
      const other = document.createElement('div');
      const otherInput = document.createElement('div');

      other.setAttribute('data-blok-editor', '');
      other.appendChild(otherInput);
      wrapper.appendChild(other);
      selectedBlocks = true;
      window.getSelection()?.removeAllRanges();
      otherInput.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Backspace' }));

      expect(yjs.beginGesture).not.toHaveBeenCalled();
    });
  });

  // A tool that handles a key itself (Tab in code) fires no beforeinput. The
  // mark must come before the tool's own listener edits the DOM.
  it('marks an editing key as the user\'s own edit before any tool handles it', () => {
    const seen: unknown[] = [];

    input.addEventListener('keydown', () => seen.push(noteUserInput.mock.calls.length), { once: true });
    key({ key: 'Tab' });

    expect(seen).toEqual([1]);
    for (const init of [{ key: 'Tab', shiftKey: true }, { key: 'Enter' }, { key: 'Backspace' }, { key: 'Delete' }, { key: 'x' }]) {
      key(init);
    }
    expect(noteUserInput).toHaveBeenCalledTimes(6);
    expect(noteUserInput).toHaveBeenCalledWith(input);
  });

  it.each(['paste', 'cut', 'drop', 'click', 'pointerdown', 'compositionstart', 'beforeinput', 'input'])('tells that a person acts on a %s before the editor handles it', (type) => {
    const seen: number[] = [];

    input.addEventListener(type, () => seen.push(noteUserAct.mock.calls.length), { once: true });
    input.dispatchEvent(new Event(type, { bubbles: true }));

    expect(seen).toEqual([1]);
  });

  it('tells that a person acts on any key but one that only moves or modifies', () => {
    [{ key: 'b', metaKey: true }, { key: 'Enter' }, { key: 'x' }].forEach(key);
    expect(noteUserAct).toHaveBeenCalledTimes(3);

    [{ key: 'Meta' }, { key: 'ArrowLeft' }].forEach(key);
    expect(noteUserAct).toHaveBeenCalledTimes(3);
  });

  // The last key's edit is still held in the frame after an undo. It belongs
  // to the step this gesture closes, so it must land first.
  it('lands edits held from the last key before a gesture starts', () => {
    const order: string[] = [];

    landHeldUserEdits.mockImplementation(() => order.push('land'));
    yjs.beginGesture.mockImplementation(() => order.push('begin'));
    key({ key: 'Tab' });
    input.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText' }));
    input.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(order).toEqual(['land', 'begin', 'land', 'begin', 'land', 'begin']);
  });

  // Cmd+Z marked as an edit would make the undo's own rewrite a new step.
  it('never marks a shortcut, Escape or a caret move as an edit', () => {
    for (const init of [{ key: 'z', metaKey: true }, { key: 'z', ctrlKey: true }, { key: 'Tab', altKey: true }, { key: 'Escape' }, { key: 'ArrowLeft' }, { key: 'Shift' }]) {
      key(init);
    }

    expect(noteUserInput).not.toHaveBeenCalled();
  });

  it('treats a shortcut as discrete', () => {
    key({ key: 'b', code: 'KeyB', metaKey: true });

    expect(yjs.beginGesture).toHaveBeenCalledWith('discrete');
  });

  it('treats a mark shortcut at a collapsed caret as typing, so its placeholder joins the next text', () => {
    key({ key: 'e', code: 'KeyE', metaKey: true });

    expect(yjs.beginGesture).toHaveBeenCalledWith('typing');
  });

  it('on a Mac, Control+E is no mark shortcut', () => {
    usePlatform('mac');
    key({ key: 'e', code: 'KeyE', ctrlKey: true });

    expect(yjs.beginGesture).not.toHaveBeenCalledWith('typing');
  });

  it('treats the same mark shortcut over selected text as discrete', () => {
    const text = input.firstChild;

    if (text === null) {
      throw new Error('empty input');
    }
    window.getSelection()?.setBaseAndExtent(text, 0, text, 3);
    key({ key: 'e', code: 'KeyE', metaKey: true });

    expect(yjs.beginGesture).toHaveBeenCalledWith('discrete');
  });

  it('treats Backspace inside the text as typing and at its start as a merge', () => {
    key({ key: 'Backspace' });
    caretAt(0);
    key({ key: 'Backspace' });

    expect(yjs.beginGesture.mock.calls).toEqual([['typing'], ['merge']]);
  });

  it('treats Delete inside the text as typing and at its end as discrete', () => {
    key({ key: 'Delete' });
    caretAt(5);
    key({ key: 'Delete' });

    expect(yjs.beginGesture.mock.calls).toEqual([['typing'], ['discrete']]);
  });

  it('treats Enter in a block that takes line breaks (code) as typing', () => {
    lineBreaks = true;
    key({ key: 'Enter' });

    expect(yjs.beginGesture).toHaveBeenCalledWith('typing');
  });

  it('treats Enter in a text block as a split and Shift+Enter there as typing (Notion U032, U044)', () => {
    key({ key: 'Enter' });
    key({ key: 'Enter', shiftKey: true });

    expect(yjs.beginGesture.mock.calls).toEqual([['split'], ['typing']]);
  });

  it('keeps Shift+Enter in code as discrete', () => {
    lineBreaks = true;
    key({ key: 'Enter', shiftKey: true });

    expect(yjs.beginGesture).toHaveBeenCalledWith('discrete');
  });

  it('keeps Enter and Backspace with a selection or a modifier discrete', () => {
    key({ key: 'Enter', altKey: true });
    window.getSelection()?.setBaseAndExtent(input.firstChild as Node, 0, input.firstChild as Node, 2);
    key({ key: 'Enter' });
    key({ key: 'Backspace' });

    expect(yjs.beginGesture.mock.calls).toEqual([['discrete'], ['discrete'], ['discrete']]);
  });

  it('treats a soft line break the browser inserts as typing', () => {
    input.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'insertLineBreak' }));

    expect(yjs.beginGesture).toHaveBeenCalledWith('typing');
  });

  it('ignores caret moves, modifiers and composition keys', () => {
    key({ key: 'ArrowLeft' });
    key({ key: 'Shift' });
    key({ key: 'a', isComposing: true });

    expect(yjs.beginGesture).not.toHaveBeenCalled();
  });

  it('ignores gestures outside the editor while the caret is elsewhere', () => {
    const outside = document.createElement('button');

    document.body.appendChild(outside);
    window.getSelection()?.removeAllRanges();
    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(yjs.beginGesture).not.toHaveBeenCalled();
    outside.remove();
  });

  it('takes a pointer press on a toolbar outside the editor while the caret is inside', () => {
    const toolbar = document.createElement('button');

    document.body.appendChild(toolbar);
    toolbar.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(yjs.beginGesture).toHaveBeenCalledWith('discrete');
    expect(yjs.holdCapture).not.toHaveBeenCalled();
    toolbar.remove();
  });

  it('holds the step through a pointer press inside the editor until release', () => {
    input.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(yjs.holdCapture).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new Event('pointerup'));
    document.dispatchEvent(new Event('pointerup'));

    expect(yjs.releaseCapture).toHaveBeenCalledTimes(1);
  });

  it('does not hold the step for a right-button press, which may never get its pointerup', () => {
    input.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true,
      button: 2 }));

    expect(yjs.beginGesture).toHaveBeenCalledWith('discrete');
    expect(yjs.holdCapture).not.toHaveBeenCalled();
  });

  it('releases the hold when a context menu opens (Ctrl+click on macOS)', () => {
    input.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true,
      button: 0,
      ctrlKey: true }));
    input.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));

    expect(yjs.releaseCapture).toHaveBeenCalledTimes(1);
  });

  it('holds the step through an IME composition', () => {
    input.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    input.dispatchEvent(new Event('compositionend', { bubbles: true }));

    expect(yjs.beginGesture).toHaveBeenCalledWith('typing');
    expect(yjs.holdCapture).toHaveBeenCalledTimes(1);
    expect(yjs.releaseCapture).toHaveBeenCalledTimes(1);
  });

  it('starts a discrete gesture on paste, cut and drop', () => {
    for (const type of ['paste', 'cut', 'drop']) {
      input.dispatchEvent(new Event(type, { bubbles: true }));
    }

    expect(yjs.beginGesture.mock.calls).toEqual([['discrete'], ['discrete'], ['discrete']]);
  });

  it('lets typing and a pick inside the open block menu continue the step that opened it', () => {
    const popover = document.createElement('div');
    const item = document.createElement('div');

    popover.setAttribute('data-blok-popover', '');
    popover.appendChild(item);
    document.body.appendChild(popover);
    wrapper.setAttribute('data-blok-toolbox-opened', 'true');

    key({ key: 'Enter' });
    item.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(yjs.beginGesture).not.toHaveBeenCalled();
    popover.remove();
  });

  describe('while a menu session holds the step (a "/" pick, an equation menu)', () => {
    let popover: HTMLElement;
    let item: HTMLElement;

    beforeEach(() => {
      popover = document.createElement('div');
      item = document.createElement('div');
      popover.setAttribute('data-blok-popover', '');
      popover.appendChild(item);
      document.body.appendChild(popover);
      yjs.stepHeld = true;
    });

    afterEach(() => {
      popover.remove();
    });

    it('lets typing in the block and a press in the menu continue the held step', () => {
      key({ key: 'm' });
      input.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText', data: 'm' }));
      item.dispatchEvent(new Event('pointerdown', { bubbles: true }));

      expect(yjs.beginGesture).not.toHaveBeenCalled();
    });

    it('still starts a gesture for a press in the editor outside the menu', () => {
      input.dispatchEvent(new Event('pointerdown', { bubbles: true }));

      expect(yjs.beginGesture).toHaveBeenCalledWith('discrete');
    });
  });

  describe('in the block menu, mounted on the body while its block is selected', () => {
    let search: HTMLInputElement;
    let item: HTMLElement;

    beforeEach(() => {
      blockMenu = document.createElement('div');
      search = document.createElement('input');
      item = document.createElement('div');
      blockMenu.append(search, item);
      document.body.appendChild(blockMenu);
      selectedBlocks = true;
      window.getSelection()?.removeAllRanges();
    });

    afterEach(() => {
      blockMenu?.remove();
    });

    it('starts a gesture when an item is pressed, so the step starts from the block selection', () => {
      item.dispatchEvent(new Event('pointerdown', { bubbles: true }));

      expect(yjs.beginGesture).toHaveBeenCalledWith('discrete');
      expect(yjs.holdCapture).not.toHaveBeenCalled();
    });

    it('starts a gesture when an item is picked with Enter', () => {
      search.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));

      expect(yjs.beginGesture).toHaveBeenCalledWith('discrete');
    });

    it('starts none for a letter typed into its search field', () => {
      search.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' }));
      search.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText', data: 'a' }));

      expect(yjs.beginGesture).not.toHaveBeenCalled();
    });
  });

  describe('with another editor nested inside (a database card page)', () => {
    let nestedInput: HTMLElement;

    beforeEach(() => {
      const nested = document.createElement('div');

      nested.setAttribute('data-blok-editor', '');
      nestedInput = document.createElement('div');
      nestedInput.contentEditable = 'true';
      nestedInput.textContent = 'body';
      nested.appendChild(nestedInput);
      wrapper.appendChild(nested);
    });

    it('leaves keys, typing and presses in the nested editor to that editor', () => {
      nestedInput.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' }));
      nestedInput.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText' }));
      nestedInput.dispatchEvent(new Event('pointerdown', { bubbles: true }));

      expect(yjs.beginGesture).not.toHaveBeenCalled();
      expect(yjs.holdCapture).not.toHaveBeenCalled();
    });

    it('leaves a toolbar press to the nested editor while its caret is there', () => {
      const text = nestedInput.firstChild;

      if (text === null) {
        throw new Error('empty input');
      }
      window.getSelection()?.collapse(text, 1);
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));

      expect(yjs.beginGesture).not.toHaveBeenCalled();
    });

    it('still takes keys in its own blocks', () => {
      key({ key: 'a' });

      expect(yjs.beginGesture).toHaveBeenCalledWith('typing');
    });
  });

  it('starts a gesture even when an earlier document listener swallows the event', () => {
    // A page-level singleton (the inline tools' shortcut manager) binds its
    // document listeners once, so a later editor's controller registers after it.
    const swallow = (event: Event): void => event.stopImmediatePropagation();

    controller.disable();
    document.addEventListener('keydown', swallow, true);
    document.addEventListener('beforeinput', swallow, true);
    controller.enable();

    try {
      key({ key: 'b', metaKey: true });
      input.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'formatBold' }));
    } finally {
      document.removeEventListener('keydown', swallow, true);
      document.removeEventListener('beforeinput', swallow, true);
    }

    expect(yjs.beginGesture.mock.calls).toEqual([['discrete'], ['discrete']]);
  });

  it('starts a gesture in its page title when the title is mounted outside the editor', () => {
    const title = document.createElement('div');

    title.contentEditable = 'true';
    title.textContent = 'Lab';
    document.body.appendChild(title);
    controller.state = {
      ModificationsObserver: { awaitsTouches: false },
      YjsManager: yjs,
      BlockSelection: { anyBlockSelected: false },
      BlockManager: { getBlockByChildNode: () => undefined, noteUserInput, noteUserAct, landHeldUserEdits },
      PageTitle: { titleElement: title },
    } as unknown as BlokModules;

    try {
      const text = title.firstChild;

      if (text === null) {
        throw new Error('empty title');
      }
      window.getSelection()?.collapse(text, 1);
      title.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'X' }));
      title.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    } finally {
      title.remove();
    }

    expect(yjs.beginGesture.mock.calls).toEqual([['typing'], ['discrete']]);
  });

  it('releases a hold when disabled mid-press', () => {
    input.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    controller.disable();

    expect(yjs.releaseCapture).toHaveBeenCalledTimes(1);
  });
});
