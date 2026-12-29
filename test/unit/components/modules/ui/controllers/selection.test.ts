import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SelectionController } from '../../../../../../src/components/modules/uiControllers/controllers/selection';
import { inlineToolbarShowDelay } from '../../../../../../src/components/constants';
import { SelectionUtils as Selection } from '../../../../../../src/components/selection';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';
import type { BlokConfig } from '../../../../../../types';
import type { ModuleConfig } from '../../../../../../src/types-internal/module-config';

const createBlokStub = (): BlokModules => {
  return {
    BlockManager: {
      setCurrentBlockByChildNode: vi.fn(),
      blocks: [],
    },
    CrossBlockSelection: {
      isCrossBlockSelectionStarted: false,
    },
    BlockSelection: {
      anyBlockSelected: false,
    },
    InlineToolbar: {
      opened: false,
      close: vi.fn(),
      clearDismissal: vi.fn(),
      tryToShow: vi.fn(() => Promise.resolve()),
      containsNode: vi.fn(() => false),
      hasFlipperFocus: false,
      hasNestedPopoverOpen: false,
      isRestoredRange: vi.fn(() => false),
    },
  } as unknown as BlokModules;
};

/** Runs the release frame and the whole wait before the toolbar shows. */
const passToolbarWait = (): void => {
  vi.advanceTimersToNextFrame();
  vi.advanceTimersByTime(inlineToolbarShowDelay);
};

describe('SelectionController', () => {
  const controllers: SelectionController[] = [];

  const createSelectionController = (options?: {
    blokOverrides?: Partial<BlokModules>;
    configOverrides?: Partial<BlokConfig>;
  }): {
    controller: SelectionController;
    blok: BlokModules;
    wrapper: HTMLElement;
    eventsDispatcher: ModuleConfig['eventsDispatcher'];
  } => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute('data-blok-testid', 'blok-editor');
    document.body.appendChild(wrapper);

    const eventsDispatcher = {
      on: vi.fn(),
      off: vi.fn(),
      emit: vi.fn(),
    } as unknown as ModuleConfig['eventsDispatcher'];

    const blok = createBlokStub();

    if (options?.blokOverrides) {
      Object.assign(blok, options.blokOverrides);
    }

    const controller = new SelectionController({
      config: {
        holder: document.createElement('div'),
        minHeight: 50,
        ...options?.configOverrides,
      },
      eventsDispatcher: eventsDispatcher,
    });

    controller.state = blok;
    controller.setWrapperElement(wrapper);

    // Register for cleanup
    controllers.push(controller);

    return { controller, blok, wrapper, eventsDispatcher };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    // Disable all controllers to remove event listeners
    controllers.forEach((controller) => {
      (controller as unknown as { disable: () => void }).disable();
    });
    controllers.length = 0;

    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('initialization', () => {
    it('creates controller with dependencies', () => {
      const { controller } = createSelectionController();

      expect(controller).toBeInstanceOf(SelectionController);
    });

    it('can be enabled and disabled', () => {
      const { controller } = createSelectionController();

      expect(() => {
        (controller as unknown as { enable: () => void }).enable();
        (controller as unknown as { disable: () => void }).disable();
      }).not.toThrow();
    });

    it('binds selectionchange listener on enable', () => {
      const { controller } = createSelectionController();

      const onSpy = vi.spyOn(
        (controller as unknown as { listeners: { on: ReturnType<typeof vi.fn> } }).listeners,
        'on'
      );

      (controller as unknown as { enable: () => void }).enable();

      expect(onSpy).toHaveBeenCalledWith(document, 'selectionchange', expect.any(Function));
    });

    it('does not handle a queued selection change after disable', () => {
      const { controller } = createSelectionController();
      const anchorElementSpy = vi.spyOn(Selection, 'anchorElement', 'get');

      controller.enable();
      document.dispatchEvent(new Event('selectionchange'));
      controller.disable();
      vi.runAllTimers();

      expect(anchorElementSpy).not.toHaveBeenCalled();
    });

    it('binds pointerup listener on enable', () => {
      const { controller } = createSelectionController();

      const onSpy = vi.spyOn(
        (controller as unknown as { listeners: { on: ReturnType<typeof vi.fn> } }).listeners,
        'on'
      );

      (controller as unknown as { enable: () => void }).enable();

      expect(onSpy).toHaveBeenCalledWith(document, 'pointerup', expect.any(Function));
    });

    it('binds pointerdown listener on enable', () => {
      const { controller } = createSelectionController();

      const onSpy = vi.spyOn(
        (controller as unknown as { listeners: { on: ReturnType<typeof vi.fn> } }).listeners,
        'on'
      );

      (controller as unknown as { enable: () => void }).enable();

      expect(onSpy).toHaveBeenCalledWith(document, 'pointerdown', expect.any(Function));
    });
  });

  describe('showing after a pointer release', () => {
    const setupValidSelection = (
      controller: SelectionController,
      blok: BlokModules,
      wrapper: HTMLElement
    ): HTMLElement => {
      const blockContent = document.createElement('div');

      blockContent.contentEditable = 'true';
      blockContent.setAttribute('contenteditable', 'true');
      blockContent.setAttribute('data-blok-testid', 'block-content');
      wrapper.appendChild(blockContent);

      (controller as unknown as { enable: () => void }).enable();

      const inlineToolbar = blok.InlineToolbar as {
        opened: boolean;
        hasNestedPopoverOpen: boolean;
      };

      inlineToolbar.opened = false;
      inlineToolbar.hasNestedPopoverOpen = false;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(blockContent);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('selected text');

      return blockContent;
    };

    it('shows the toolbar 250 ms after the release, not sooner', () => {
      const { controller, blok, wrapper } = createSelectionController();

      const blockContent = setupValidSelection(controller, blok, wrapper);
      const markedText = document.createElement('strong');

      markedText.textContent = 'selected text';
      blockContent.appendChild(markedText);
      markedText.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      document.dispatchEvent(new Event('selectionchange'));
      // The pointer rests before the release: that time does not count.
      vi.advanceTimersByTime(1000);
      markedText.dispatchEvent(new Event('pointerup', { bubbles: true }));

      vi.advanceTimersByTime(249);
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledTimes(1);
      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledWith(true);
    });

    it('counts from the first key step of a selection, and more steps do not start the wait again', () => {
      const { controller, blok, wrapper } = createSelectionController();

      setupValidSelection(controller, blok, wrapper);
      document.dispatchEvent(new Event('selectionchange'));
      vi.advanceTimersByTime(100);
      document.dispatchEvent(new Event('selectionchange'));
      vi.advanceTimersByTime(100);
      document.dispatchEvent(new Event('selectionchange'));

      vi.advanceTimersByTime(49);
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledTimes(1);
    });

    it('starts the wait again when the selection was empty in between', () => {
      const { controller, blok, wrapper } = createSelectionController();

      setupValidSelection(controller, blok, wrapper);
      const selected = Selection.get();

      document.dispatchEvent(new Event('selectionchange'));
      vi.advanceTimersByTime(100);
      vi.mocked(Selection.get).mockReturnValue({ isCollapsed: true } as unknown as ReturnType<typeof Selection.get>);
      document.dispatchEvent(new Event('selectionchange'));
      vi.advanceTimersByTime(50);
      vi.mocked(Selection.get).mockReturnValue(selected);
      document.dispatchEvent(new Event('selectionchange'));

      vi.advanceTimersByTime(249);
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledTimes(1);
    });

    it('leaves a toolbar alone that something else opened during the wait', () => {
      const { controller, blok, wrapper } = createSelectionController();

      const blockContent = setupValidSelection(controller, blok, wrapper);

      blockContent.dispatchEvent(new Event('pointerup', { bubbles: true }));
      vi.advanceTimersByTime(100);
      Object.assign(blok.InlineToolbar, { opened: true, hasNestedPopoverOpen: true });
      vi.runAllTimers();

      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
      expect(blok.InlineToolbar.close).not.toHaveBeenCalled();
    });

    it('does not show inline toolbar on selectionchange while the pointer is held down', () => {
      const { controller, blok, wrapper } = createSelectionController();

      const blockContent = setupValidSelection(controller, blok, wrapper);

      // User is still dragging: pointer is down and the selection grows. Even if the
      // selectionchange debounce fires mid-drag (e.g. a pause), the toolbar must stay hidden.
      blockContent.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
    });

    it('shows inline toolbar only once the pointer is released after dragging', () => {
      const { controller, blok, wrapper } = createSelectionController();

      const blockContent = setupValidSelection(controller, blok, wrapper);

      blockContent.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();

      blockContent.dispatchEvent(new Event('pointerup', { bubbles: true }));
      passToolbarWait();

      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledWith(true);
    });

    it('does not show the toolbar over the word a right press selects, as Notion', () => {
      const { controller, blok, wrapper } = createSelectionController();

      const blockContent = setupValidSelection(controller, blok, wrapper);

      blockContent.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }));
      document.dispatchEvent(new Event('selectionchange'));
      blockContent.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 2 }));
      passToolbarWait();
      vi.runAllTimers();

      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();

      blockContent.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      blockContent.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
      passToolbarWait();

      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledWith(true);
    });

    it('shows the toolbar again when a key changes the selection after a right press', () => {
      const { controller, blok, wrapper } = createSelectionController();

      const blockContent = setupValidSelection(controller, blok, wrapper);

      blockContent.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }));
      blockContent.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 2 }));
      passToolbarWait();
      blockContent.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight', shiftKey: true }));
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledWith(true);
    });

    it('restores the current block for a collapsed caret before a menu item click', () => {
      const { controller, blok, wrapper } = createSelectionController();
      const blockContent = document.createElement('div');
      const text = document.createTextNode(':fi');
      const item = document.createElement('button');
      const selection = window.getSelection();

      if (!selection) {
        throw new Error('Selection is unavailable');
      }

      blockContent.setAttribute('data-blok-testid', 'block-content');
      blockContent.appendChild(text);
      wrapper.appendChild(blockContent);
      document.body.appendChild(item);
      selection.collapse(text, text.length);
      controller.enable();

      const handled: Array<Node | string> = [];

      vi.mocked(blok.BlockManager.setCurrentBlockByChildNode).mockImplementation(node => {
        handled.push(node);

        return undefined;
      });
      item.addEventListener('click', () => handled.push('click'));

      item.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      item.dispatchEvent(new Event('pointerup', { bubbles: true }));
      item.click();

      expect(handled).toEqual([blockContent, 'click']);
    });

    it('does not read the stale range that a click collapses after pointerup', () => {
      const { controller, blok, wrapper } = createSelectionController();
      const blockContent = document.createElement('div');
      const selection = window.getSelection();

      if (!selection) {
        throw new Error('Selection is unavailable');
      }

      blockContent.contentEditable = 'true';
      blockContent.setAttribute('contenteditable', 'true');
      blockContent.setAttribute('data-blok-testid', 'block-content');
      blockContent.textContent = 'Fully selected paragraph';
      wrapper.appendChild(blockContent);
      selection.selectAllChildren(blockContent);
      controller.enable();

      const selectionsAtShow: string[] = [];

      vi.mocked(blok.InlineToolbar.tryToShow).mockImplementation(() => {
        selectionsAtShow.push(selection.toString());

        return Promise.resolve();
      });

      blockContent.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      blockContent.dispatchEvent(new Event('pointerup', { bubbles: true }));
      selection.collapse(blockContent, 0);
      passToolbarWait();

      expect(selectionsAtShow).not.toContain('Fully selected paragraph');
    });

    it.each(['release', 'drag', 'cancel'])('refreshes an open toolbar when the pointer changes the range during %s', (phase) => {
      const { controller, blok, wrapper } = createSelectionController();
      const blockContent = document.createElement('div');
      const text = document.createTextNode('first second');
      const selection = window.getSelection();

      if (!selection) {
        throw new Error('Selection is unavailable');
      }

      blockContent.contentEditable = 'true';
      blockContent.setAttribute('contenteditable', 'true');
      blockContent.setAttribute('data-blok-testid', 'block-content');
      blockContent.appendChild(text);
      wrapper.appendChild(blockContent);
      selection.setBaseAndExtent(text, 0, text, 5);
      blok.InlineToolbar.opened = true;
      vi.mocked(blok.InlineToolbar.close).mockImplementation(() => {
        blok.InlineToolbar.opened = false;
      });
      controller.enable();

      blockContent.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      selection.setBaseAndExtent(text, 6, text, 12);

      if (phase === 'drag') {
        document.dispatchEvent(new Event('selectionchange'));
        vi.advanceTimersByTime(200);
        expect(blok.InlineToolbar.opened).toBe(false);
        expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
      }

      blockContent.dispatchEvent(new Event(phase === 'cancel' ? 'pointercancel' : 'pointerup', { bubbles: true }));
      passToolbarWait();

      expect(blok.InlineToolbar.opened).toBe(false);
      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledWith(true);
    });

    it('keeps the toolbar of a pressed range where it opened through the drag, as Notion', () => {
      const { controller, blok, wrapper } = createSelectionController();
      const blockContent = document.createElement('div');
      const text = document.createTextNode('first second');
      const selection = window.getSelection();

      if (!selection) {
        throw new Error('Selection is unavailable');
      }

      blockContent.setAttribute('contenteditable', 'true');
      blockContent.setAttribute('data-blok-testid', 'block-content');
      blockContent.appendChild(text);
      wrapper.appendChild(blockContent);
      selection.setBaseAndExtent(text, 0, text, 5);
      blok.InlineToolbar.opened = true;
      Object.assign(blok.CrossBlockSelection, { dragsFromPressedRange: true });
      controller.enable();

      blockContent.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      selection.setBaseAndExtent(text, 2, text, 12);
      document.dispatchEvent(new Event('selectionchange'));
      vi.advanceTimersByTime(200);

      expect(blok.InlineToolbar.close).not.toHaveBeenCalled();
      // Notion keeps the card where it opened until the release.
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
    });

    it('refreshes the original toolbar when a second pointer gesture retains the changed range before the next frame', () => {
      const { controller, blok, wrapper } = createSelectionController();
      const blockContent = document.createElement('div');
      const text = document.createTextNode('first second');
      const selection = window.getSelection();

      if (!selection) {
        throw new Error('Selection is unavailable');
      }

      blockContent.contentEditable = 'true';
      blockContent.setAttribute('contenteditable', 'true');
      blockContent.setAttribute('data-blok-testid', 'block-content');
      blockContent.appendChild(text);
      wrapper.appendChild(blockContent);
      selection.setBaseAndExtent(text, 0, text, 5);
      blok.InlineToolbar.opened = true;
      vi.mocked(blok.InlineToolbar.close).mockImplementation(() => {
        blok.InlineToolbar.opened = false;
      });
      controller.enable();

      blockContent.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      selection.setBaseAndExtent(text, 6, text, 12);
      blockContent.dispatchEvent(new Event('pointerup', { bubbles: true }));
      blockContent.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      blockContent.dispatchEvent(new Event('pointerup', { bubbles: true }));
      passToolbarWait();

      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledWith(true);
      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledTimes(1);
      expect(blok.InlineToolbar.close).toHaveBeenCalledTimes(1);
      expect(blok.BlockManager.setCurrentBlockByChildNode).toHaveBeenCalledWith(blockContent);
      expect(selection.toString()).toBe('second');
    });

    it('does not reopen from a queued release after disable and re-enable', () => {
      const { controller, blok, wrapper } = createSelectionController();

      const blockContent = setupValidSelection(controller, blok, wrapper);
      blockContent.dispatchEvent(new Event('pointerup', { bubbles: true }));
      controller.disable();
      controller.enable();
      passToolbarWait();

      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
    });

    it('does not reopen from a queued release during the next click', () => {
      const { controller, blok, wrapper } = createSelectionController();

      const blockContent = setupValidSelection(controller, blok, wrapper);
      blockContent.dispatchEvent(new Event('pointerup', { bubbles: true }));
      blockContent.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      passToolbarWait();

      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
    });
  });

  describe('selection change handling', () => {
    it('removes all ranges when cross block selection is started', async () => {
      const { controller, blok } = createSelectionController();
      const removeRangesSpy = vi.fn();

      (controller as unknown as { enable: () => void }).enable();

      Object.assign(blok.BlockSelection, { anyBlockSelected: true });
      Object.assign(blok.CrossBlockSelection, { isCrossBlockSelectionStarted: true });
      vi.spyOn(Selection, 'get').mockReturnValue({
        removeAllRanges: removeRangesSpy,
      } as unknown as ReturnType<typeof Selection.get>);

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      // Verify the selection removeAllRanges method was called
      expect(removeRangesSpy).toHaveBeenCalled();
      // Verify the Selection.get method was called to access the selection
      expect(Selection.get).toHaveBeenCalledWith();
    });

    it('ignores selection change when fake background exists and toolbar is open', async () => {
      const { controller, blok } = createSelectionController();
      const fakeBackground = document.createElement('div');

      fakeBackground.setAttribute('data-blok-fake-background', 'true');
      document.body.appendChild(fakeBackground);

      (controller as unknown as { enable: () => void }).enable();

      blok.InlineToolbar.opened = true;

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      // tryToShow should not be called when we ignore the selection change
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
    });

    it('closes inline toolbar when no focused element and no range', async () => {
      const { controller, blok } = createSelectionController();

      (controller as unknown as { enable: () => void }).enable();

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(null);
      vi.spyOn(Selection, 'range', 'get').mockReturnValue(null);

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      // Verify the inline toolbar close method was called
      expect(blok.InlineToolbar.close).toHaveBeenCalledWith();
      // Verify that no further processing happened (tryToShow was not called)
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
    });

    it('does nothing when focused element is null', async () => {
      const { controller, blok } = createSelectionController();

      (controller as unknown as { enable: () => void }).enable();

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(null);
      vi.spyOn(Selection, 'range', 'get').mockReturnValue(null);

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
      expect(blok.BlockManager.setCurrentBlockByChildNode).not.toHaveBeenCalled();
    });
  });

  describe('inline toolbar closing conditions', () => {
    it('closes inline toolbar when selection is empty and no flipper focus', async () => {
      const { controller, blok } = createSelectionController();
      const focusedElement = document.createElement('div');

      document.body.appendChild(focusedElement);

      (controller as unknown as { enable: () => void }).enable();

      blok.InlineToolbar.opened = true;
      (blok.InlineToolbar as { hasFlipperFocus: boolean }).hasFlipperFocus = false;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = false;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(focusedElement);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: true,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      // Verify the inline toolbar close method was called
      expect(blok.InlineToolbar.close).toHaveBeenCalledWith();
      // Verify that tryToShow was not called since toolbar was closed
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
    });

    it('does not close inline toolbar when flipper has focus', async () => {
      const { controller, blok } = createSelectionController();
      const focusedElement = document.createElement('div');

      document.body.appendChild(focusedElement);

      (controller as unknown as { enable: () => void }).enable();

      blok.InlineToolbar.opened = true;
      (blok.InlineToolbar as { hasFlipperFocus: boolean }).hasFlipperFocus = true;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(focusedElement);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: true,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      expect(blok.InlineToolbar.close).not.toHaveBeenCalled();
    });

    it('does not re-render toolbar when open without nested popover', async () => {
      const { controller, blok, wrapper } = createSelectionController();
      const focusedElement = document.createElement('div');

      focusedElement.setAttribute('contenteditable', 'true');
      focusedElement.setAttribute('data-blok-testid', 'block-content');
      wrapper.appendChild(focusedElement);

      (controller as unknown as { enable: () => void }).enable();

      blok.InlineToolbar.opened = true;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = false;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(focusedElement);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('selected text');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      // Should not try to show or close - toolbar is already open without nested popover
      expect(blok.InlineToolbar.close).not.toHaveBeenCalled();
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
    });

    it.each([ true, false ])('shows the open toolbar anew when the selected text has other tools: %s', (hasOtherTools) => {
      const { controller, blok, wrapper } = createSelectionController();
      const content = document.createElement('div');

      content.setAttribute('data-blok-testid', 'block-content');
      content.textContent = 'text';
      wrapper.appendChild(content);
      Object.assign(blok.InlineToolbar, { opened: true, hasOtherTools });
      vi.mocked(blok.InlineToolbar.close).mockImplementation(() => {
        Object.assign(blok.InlineToolbar, { opened: false, hasOtherTools: false });
      });
      window.getSelection()?.selectAllChildren(content);

      controller.enable();
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      expect(blok.InlineToolbar.close).toHaveBeenCalledTimes(hasOtherTools ? 1 : 0);
      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledTimes(hasOtherTools ? 1 : 0);
      window.getSelection()?.removeAllRanges();
    });

    it('closes inline toolbar when clicked outside block content', async () => {
      const { controller, blok } = createSelectionController();
      const outsideElement = document.createElement('div');

      document.body.appendChild(outsideElement);

      (controller as unknown as { enable: () => void }).enable();

      blok.InlineToolbar.opened = true;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = false;
      vi.mocked(blok.InlineToolbar.containsNode).mockReturnValue(false);

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(outsideElement);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: true,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      // Verify the inline toolbar close method was called
      expect(blok.InlineToolbar.close).toHaveBeenCalledTimes(1);
      // Verify that containsNode was checked to determine if clicked element is in toolbar
      expect(blok.InlineToolbar.containsNode).toHaveBeenCalledWith(outsideElement);
      // Verify that tryToShow was not called since toolbar was closed
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
    });
  });

  describe('current block updates', () => {
    it('updates current block when focus moves to different block', async () => {
      const { controller, blok, wrapper } = createSelectionController();
      const blockContent = document.createElement('div');

      blockContent.setAttribute('data-blok-testid', 'block-content');
      wrapper.appendChild(blockContent);

      (controller as unknown as { enable: () => void }).enable();

      blok.InlineToolbar.opened = false;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = false;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(blockContent);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('text');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      expect(blok.BlockManager.setCurrentBlockByChildNode).toHaveBeenCalledWith(blockContent);
    });

    it('does not update current block when clicked outside wrapper', async () => {
      const { controller, blok } = createSelectionController();
      const outsideElement = document.createElement('div');

      document.body.appendChild(outsideElement);

      (controller as unknown as { enable: () => void }).enable();

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(outsideElement);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: true,
      } as unknown as ReturnType<typeof Selection.get>);

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      expect(blok.BlockManager.setCurrentBlockByChildNode).not.toHaveBeenCalled();
    });

    it('handles external tool elements with inline toolbar attribute', async () => {
      const { controller, blok } = createSelectionController();
      const externalElement = document.createElement('div');

      externalElement.setAttribute('data-blok-inline-toolbar', 'true');
      document.body.appendChild(externalElement);

      (controller as unknown as { enable: () => void }).enable();

      blok.InlineToolbar.opened = false;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = false;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(externalElement);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('text');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      // Verify that tryToShow was called with the force parameter
      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledWith(true);
    });
  });

  describe('nested popover handling', () => {
    it.each(['nested', 'root'])('does not reopen after a %s item closes the toolbar between pointerup and the next frame', (location) => {
      const { controller, blok, wrapper } = createSelectionController();
      const blockContent = document.createElement('div');
      const popover = document.createElement('div');
      const item = document.createElement('button');
      const selection = window.getSelection();

      if (!selection) {
        throw new Error('Selection is unavailable');
      }

      blockContent.setAttribute('data-blok-testid', 'block-content');
      blockContent.textContent = 'Selected text';
      wrapper.appendChild(blockContent);
      popover.appendChild(item);
      document.body.appendChild(popover);
      blok.InlineToolbar.opened = true;
      Object.assign(blok.InlineToolbar, { hasNestedPopoverOpen: location === 'nested' });
      vi.mocked(blok.InlineToolbar.containsNode).mockImplementation(node => popover.contains(node));
      item.addEventListener('click', () => {
        blok.InlineToolbar.opened = false;
        Object.assign(blok.InlineToolbar, { hasNestedPopoverOpen: false });
        popover.remove();
      });
      controller.enable();
      item.focus();
      selection.selectAllChildren(blockContent);

      item.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      item.dispatchEvent(new Event('pointerup', { bubbles: true }));
      item.click();
      vi.advanceTimersToNextFrame();

      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
      expect(selection.toString()).toBe('Selected text');
    });

    it.each(['pointerup', 'selectionchange'])('keeps a focused nested popover open without a document range on %s', (eventName) => {
      const { controller, blok } = createSelectionController();
      const popover = document.createElement('div');
      const search = document.createElement('input');
      const items = document.createElement('div');

      items.tabIndex = 0;
      popover.append(search, items);
      document.body.appendChild(popover);
      blok.InlineToolbar.opened = true;
      Object.assign(blok.InlineToolbar, { hasNestedPopoverOpen: true });
      vi.mocked(blok.InlineToolbar.containsNode).mockImplementation(node => popover.contains(node));
      controller.enable();

      search.focus();
      items.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      items.focus();
      window.getSelection()?.removeAllRanges();
      items.dispatchEvent(new Event(eventName, { bubbles: true }));
      vi.runAllTimers();

      expect(blok.InlineToolbar.close).not.toHaveBeenCalled();
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
      expect(items).toHaveFocus();
    });

    it.each([
      ['outside', true],
      ['another toolbar', true],
      ['this toolbar without a submenu', false],
    ] as const)('dismisses an empty-range toolbar when focus is in %s', (focusLocation, hasNestedPopoverOpen) => {
      const { controller, blok } = createSelectionController();
      const popover = document.createElement('div');
      const focusedHost = document.createElement('div');
      const input = document.createElement('input');

      if (focusLocation === 'another toolbar') {
        focusedHost.setAttribute('data-blok-interface', 'inline-toolbar');
      }
      focusedHost.appendChild(input);
      document.body.append(popover, focusedHost);
      if (focusLocation === 'this toolbar without a submenu') {
        popover.appendChild(focusedHost);
      }
      blok.InlineToolbar.opened = true;
      Object.assign(blok.InlineToolbar, { hasNestedPopoverOpen });
      vi.mocked(blok.InlineToolbar.containsNode).mockImplementation(node => popover.contains(node));
      controller.enable();

      input.focus();
      window.getSelection()?.removeAllRanges();
      input.dispatchEvent(new Event('pointerup', { bubbles: true }));

      expect(blok.InlineToolbar.close).toHaveBeenCalledTimes(1);
      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
    });

    it('keeps the toolbar and its open sub-menu over a range an undo put back', () => {
      const { controller, blok, wrapper } = createSelectionController();
      const blockContent = document.createElement('div');

      blockContent.setAttribute('data-blok-testid', 'block-content');
      blockContent.textContent = 'Selected text';
      wrapper.appendChild(blockContent);
      blok.InlineToolbar.opened = true;
      Object.assign(blok.InlineToolbar, { hasNestedPopoverOpen: true });
      vi.mocked(blok.InlineToolbar.isRestoredRange).mockReturnValue(true);
      controller.enable();

      window.getSelection()?.selectAllChildren(blockContent);
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      expect(blok.InlineToolbar.tryToShow).not.toHaveBeenCalled();
      expect(blok.InlineToolbar.close).not.toHaveBeenCalled();
    });

    it('does not close toolbar when nested popover is open', async () => {
      const { controller, blok, wrapper } = createSelectionController();
      const blockContent = document.createElement('div');

      blockContent.setAttribute('data-blok-testid', 'block-content');
      wrapper.appendChild(blockContent);

      (controller as unknown as { enable: () => void }).enable();

      blok.InlineToolbar.opened = true;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = true;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(blockContent);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('text');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      // Should not close when nested popover is open
      expect(blok.InlineToolbar.close).not.toHaveBeenCalled();
    });
  });

  describe('debouncing', () => {
    it('debounces selection change events', async () => {
      const { controller, blok, wrapper } = createSelectionController();

      (controller as unknown as { enable: () => void }).enable();

      const blockContent = document.createElement('div');
      blockContent.setAttribute('data-blok-testid', 'block-content');
      wrapper.appendChild(blockContent);

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(blockContent);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('text');

      // Trigger multiple selection changes rapidly
      document.dispatchEvent(new Event('selectionchange'));
      document.dispatchEvent(new Event('selectionchange'));
      document.dispatchEvent(new Event('selectionchange'));

      // Should only call once after debounce
      vi.runAllTimers();

      // Verify debouncing behavior: handler runs once despite multiple events
      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledTimes(1);
      // Verify the correct parameters were passed
      expect(blok.InlineToolbar.tryToShow).toHaveBeenCalledWith(true);
    });
  });

  describe('nested editor instance guard', () => {
    it('does not update currentBlock when focus is inside a different editor instance', async () => {
      const { controller, blok, wrapper } = createSelectionController();

      (controller as unknown as { enable: () => void }).enable();

      /**
       * Build DOM mimicking a database block with a nested editor inside its drawer.
       * The inner editor sits inside the database block-content, so the focused element's
       * closest block-content resolves to the OUTER database block — making the handler
       * think we're inside this editor instance and reach shouldUpdateCurrentBlock().
       *
       * outer-editor [data-blok-testid="blok-editor"]  ← wrapper (this instance)
       *   database-block [data-blok-testid="block-content"]
       *     inner-editor [data-blok-testid="blok-editor"]
       *       contenteditable  ← focusedElement
       */
      const databaseBlockContent = document.createElement('div');

      databaseBlockContent.setAttribute('data-blok-testid', 'block-content');
      wrapper.appendChild(databaseBlockContent);

      const innerEditorWrapper = document.createElement('div');

      innerEditorWrapper.setAttribute('data-blok-testid', 'blok-editor');
      databaseBlockContent.appendChild(innerEditorWrapper);

      const innerContentEditable = document.createElement('div');

      innerContentEditable.setAttribute('contenteditable', 'true');
      innerEditorWrapper.appendChild(innerContentEditable);

      blok.InlineToolbar.opened = false;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = false;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(innerContentEditable);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('text');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.advanceTimersByTime(200);

      expect(blok.BlockManager.setCurrentBlockByChildNode).not.toHaveBeenCalled();
    });

    it('updates currentBlock when focus is inside this editor instance', async () => {
      const { controller, blok, wrapper } = createSelectionController();

      (controller as unknown as { enable: () => void }).enable();

      // Create block content directly inside this editor's wrapper
      const blockContent = document.createElement('div');

      blockContent.setAttribute('data-blok-testid', 'block-content');
      wrapper.appendChild(blockContent);

      const contentEditable = document.createElement('div');

      contentEditable.setAttribute('contenteditable', 'true');
      blockContent.appendChild(contentEditable);

      blok.InlineToolbar.opened = false;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = false;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(contentEditable);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('text');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.advanceTimersByTime(200);

      expect(blok.BlockManager.setCurrentBlockByChildNode).toHaveBeenCalledWith(contentEditable);
    });

    it('updates currentBlock when focus is outside any editor (e.g. document body)', async () => {
      const { controller, blok, wrapper } = createSelectionController();

      (controller as unknown as { enable: () => void }).enable();

      // Create block content inside this wrapper so it passes the clickedOutsideBlockContent check
      const blockContent = document.createElement('div');

      blockContent.setAttribute('data-blok-testid', 'block-content');
      wrapper.appendChild(blockContent);

      // Element with no [data-blok-testid="blok-editor"] ancestor
      const orphanElement = document.createElement('div');

      blockContent.appendChild(orphanElement);

      blok.InlineToolbar.opened = false;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = false;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(orphanElement);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('text');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.advanceTimersByTime(200);

      expect(blok.BlockManager.setCurrentBlockByChildNode).toHaveBeenCalledWith(orphanElement);
    });
  });

  describe('edge cases', () => {
    it('handles null wrapper element gracefully', async () => {
      const { controller, blok } = createSelectionController();

      // Set wrapper to null
      (controller as unknown as { wrapperElement: HTMLElement | null }).wrapperElement = null;

      (controller as unknown as { enable: () => void }).enable();

      const focusedElement = document.createElement('div');
      document.body.appendChild(focusedElement);

      blok.InlineToolbar.opened = false;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = false;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(focusedElement);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('text');

      // Should not throw
      expect(() => {
        document.dispatchEvent(new Event('selectionchange'));
        vi.runAllTimers();
      }).not.toThrow();
    });

    it('handles element inside nested blok editor', async () => {
      const { controller, blok } = createSelectionController();
      const parentWrapper = document.createElement('div');

      parentWrapper.setAttribute('data-blok-testid', 'blok-editor');
      document.body.appendChild(parentWrapper);

      const blockContent = document.createElement('div');
      blockContent.setAttribute('data-blok-testid', 'block-content');
      parentWrapper.appendChild(blockContent);

      (controller as unknown as { enable: () => void }).enable();

      blok.InlineToolbar.opened = false;
      (blok.InlineToolbar as { hasNestedPopoverOpen: boolean }).hasNestedPopoverOpen = false;

      vi.spyOn(Selection, 'anchorElement', 'get').mockReturnValue(blockContent);
      vi.spyOn(Selection, 'get').mockReturnValue({
        isCollapsed: false,
      } as unknown as ReturnType<typeof Selection.get>);
      vi.spyOn(Selection, 'text', 'get').mockReturnValue('text');

      // Trigger selection change
      document.dispatchEvent(new Event('selectionchange'));
      vi.runAllTimers();

      // Should not update current block for nested blok instance
      expect(blok.BlockManager.setCurrentBlockByChildNode).not.toHaveBeenCalled();
    });
  });
});
