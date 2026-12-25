import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { SettingsTogglerHandler } from '../../../../../src/components/modules/toolbar/settings-toggler';
import { ClickDragHandler } from '../../../../../src/components/modules/toolbar/click-handler';
import { PopoverRegistry } from '../../../../../src/components/utils/popover/popover-registry';
import type { PopoverAbstract } from '../../../../../src/components/utils/popover/popover-abstract';
import type { Block } from '../../../../../src/components/block';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import type { BlockSettings } from '../../../../../src/components/modules/toolbar/blockSettings';

/**
 * Test helper type to expose private handleClick method for testing
 * Double cast is needed because the private property is not part of the public type
 */
const exposeHandleClick = (handler: SettingsTogglerHandler): { handleClick: () => void } => {
  return handler as unknown as { handleClick: () => void };
};

/**
 * Test helper type to mock BlockSettings open method
 */
type MockBlockSettings = Partial<Pick<BlockSettings, 'open' | 'close' | 'closeKeepingSelection'>> & {
  opened: boolean;
};

vi.mock('../../../../../src/components/utils/tooltip', () => ({
  PASSING_HINT_DELAY: 330,
  hide: vi.fn(),
  onHover: vi.fn(),
}));

vi.mock('../../../../../src/components/modules/toolbar/tooltip', () => ({
  createTooltipContent: vi.fn(() => 'tooltip content'),
}));

vi.mock('../../../../../src/components/dom', () => ({
  Dom: {
    make: vi.fn((tag: string) => document.createElement(tag)),
  },
}));

vi.mock('../../../../../src/components/icons', () => ({
  IconBlockHandle20: '<svg></svg>',
}));

vi.mock('../../../../../src/components/utils', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getUserOS: vi.fn(() => ({ mac: true, win: false, other: false })),
  };
});

describe('SettingsTogglerHandler', () => {
  let settingsTogglerHandler: SettingsTogglerHandler;
  let clickDragHandler: ClickDragHandler;
  let mockBlock: Block;
  let getBlok: () => BlokModules;
  let setHoveredBlockSpy: ReturnType<typeof vi.fn>;
  let cancelTrackingSpy: ReturnType<typeof vi.fn>;
  let readOnlyEnabled: boolean;

  beforeEach(() => {
    vi.clearAllMocks();

    readOnlyEnabled = false;

    clickDragHandler = new ClickDragHandler();

    mockBlock = {
      id: 'test-block-id',
      name: 'paragraph',
      holder: document.createElement('div'),
      isEmpty: true,
    } as unknown as Block;

    setHoveredBlockSpy = vi.fn();
    cancelTrackingSpy = vi.fn();

    /**
     * This simulates the actual Blok modules reference from the Toolbar's perspective.
     * Note that Toolbar is NOT included because getModulesDiff() excludes the current module.
     */
    const blokModules = {
      BlockSettings: {
        opened: false,
        close: vi.fn(),
        closeKeepingSelection: vi.fn(),
        open: vi.fn(),
      } satisfies MockBlockSettings,
      BlockManager: {
        currentBlock: mockBlock,
        blocks: [mockBlock],
      },
      DragManager: {
        cancelTracking: cancelTrackingSpy,
      },
      ReadOnly: {
        get isEnabled(): boolean {
          return readOnlyEnabled;
        },
      },
      I18n: {
        t: vi.fn((key: string) => key),
      },
      // Toolbar is NOT here - this is the root cause of the bug
    } as unknown as BlokModules;

    getBlok = () => blokModules;

    settingsTogglerHandler = new SettingsTogglerHandler(
      getBlok,
      clickDragHandler,
      {
        setHoveredBlock: setHoveredBlockSpy as (block: Block) => void,
        getToolboxOpened: () => false,
        closeToolbox: vi.fn(),
      }
    );
  });

  describe('make', () => {
    it('builds tooltip with segment-based second line showing Click and shortcut highlighted on Mac', async () => {
      const { createTooltipContent } = await import('../../../../../src/components/modules/toolbar/tooltip');
      const { getUserOS } = await import('../../../../../src/components/utils');

      (getUserOS as Mock).mockReturnValue({ mac: true, win: false, other: false });

      settingsTogglerHandler.make({
        wrapper: undefined,
        content: undefined,
        actions: undefined,
        plusButton: undefined,
        settingsToggler: undefined,
      });

      expect(createTooltipContent).toHaveBeenCalledWith([
        'blockSettings.dragToMove',
        [
          { text: 'blockSettings.clickAction', highlight: true },
          { text: 'blockSettings.orConjunction', highlight: false },
          { text: 'blockSettings.menuShortcutMac', highlight: true, direction: 'ltr' },
          { text: 'blockSettings.openMenuAction', highlight: false },
        ],
      ]);
    });

    it('uses Windows shortcut in tooltip second line on Windows', async () => {
      const { createTooltipContent } = await import('../../../../../src/components/modules/toolbar/tooltip');
      const { getUserOS } = await import('../../../../../src/components/utils');

      (getUserOS as Mock).mockReturnValue({ mac: false, win: true, other: false });

      settingsTogglerHandler.make({
        wrapper: undefined,
        content: undefined,
        actions: undefined,
        plusButton: undefined,
        settingsToggler: undefined,
      });

      expect(createTooltipContent).toHaveBeenCalledWith([
        'blockSettings.dragToMove',
        [
          { text: 'blockSettings.clickAction', highlight: true },
          { text: 'blockSettings.orConjunction', highlight: false },
          { text: 'blockSettings.menuShortcutWin', highlight: true, direction: 'ltr' },
          { text: 'blockSettings.openMenuAction', highlight: false },
        ],
      ]);
    });
  });

  describe('read-only tooltip', () => {
    const emptyNodes = (): Parameters<SettingsTogglerHandler['make']>[0] => ({
      wrapper: undefined,
      content: undefined,
      actions: undefined,
      plusButton: undefined,
      settingsToggler: undefined,
    });

    it('drops the drag line and the shortcut when read-only is enabled', async () => {
      const { createTooltipContent } = await import('../../../../../src/components/modules/toolbar/tooltip');

      readOnlyEnabled = true;

      settingsTogglerHandler.make(emptyNodes());

      expect(createTooltipContent).toHaveBeenCalledWith([
        'blockSettings.clickToOpenMenu',
      ]);
    });

    it('re-binds the tooltip when read-only is toggled after creation', async () => {
      const { createTooltipContent } = await import('../../../../../src/components/modules/toolbar/tooltip');
      const { onHover } = await import('../../../../../src/components/utils/tooltip');

      const settingsToggler = settingsTogglerHandler.make(emptyNodes());

      (createTooltipContent as Mock).mockClear();
      (onHover as Mock).mockClear();

      readOnlyEnabled = true;
      settingsTogglerHandler.refreshTooltip();

      expect(createTooltipContent).toHaveBeenCalledWith([
        'blockSettings.clickToOpenMenu',
      ]);
      expect(onHover).toHaveBeenCalledWith(settingsToggler, 'tooltip content', { delay: 330 });
    });
  });

  describe('read-only cursor', () => {
    const emptyNodes = (): Parameters<SettingsTogglerHandler['make']>[0] => ({
      wrapper: undefined,
      content: undefined,
      actions: undefined,
      plusButton: undefined,
      settingsToggler: undefined,
    });

    const grabClasses = [
      'active:cursor-grabbing',
      'can-hover:hover:cursor-grab',
      'group-data-[blok-dragging=true]:cursor-grabbing',
    ];

    it('keeps the grab cursors while editing', () => {
      const settingsToggler = settingsTogglerHandler.make(emptyNodes());

      grabClasses.forEach((className) => {
        expect(settingsToggler.classList.contains(className)).toBe(true);
      });
    });

    it('drops the grab cursors when read-only is enabled', () => {
      readOnlyEnabled = true;

      const settingsToggler = settingsTogglerHandler.make(emptyNodes());

      grabClasses.forEach((className) => {
        expect(settingsToggler.classList.contains(className)).toBe(false);
      });
    });

    it('re-applies the cursors when read-only is toggled after creation', () => {
      const settingsToggler = settingsTogglerHandler.make(emptyNodes());

      readOnlyEnabled = true;
      settingsTogglerHandler.refreshCursor();

      grabClasses.forEach((className) => {
        expect(settingsToggler.classList.contains(className)).toBe(false);
      });

      readOnlyEnabled = false;
      settingsTogglerHandler.refreshCursor();

      grabClasses.forEach((className) => {
        expect(settingsToggler.classList.contains(className)).toBe(true);
      });
    });
  });

  describe('read-only aria-label', () => {
    const emptyNodes = (): Parameters<SettingsTogglerHandler['make']>[0] => ({
      wrapper: undefined,
      content: undefined,
      actions: undefined,
      plusButton: undefined,
      settingsToggler: undefined,
    });

    it('announces the drag affordance while editing', () => {
      const settingsToggler = settingsTogglerHandler.make(emptyNodes());

      expect(settingsToggler.getAttribute('aria-label')).toBe('a11y.dragHandle');
      expect(settingsToggler.getAttribute('aria-roledescription')).toBe('a11y.dragHandleRole');
    });

    it('announces only the menu when read-only is enabled', () => {
      readOnlyEnabled = true;

      const settingsToggler = settingsTogglerHandler.make(emptyNodes());

      expect(settingsToggler.getAttribute('aria-label')).toBe('blockSettings.clickToOpenMenu');
      expect(settingsToggler.hasAttribute('aria-roledescription')).toBe(false);
      expect(settingsToggler.hasAttribute('aria-keyshortcuts')).toBe(false);
    });

    it('re-applies the labels when read-only is toggled after creation', async () => {
      const { getUserOS } = await import('../../../../../src/components/utils');

      (getUserOS as Mock).mockReturnValue({ mac: true, win: false, other: false });

      const settingsToggler = settingsTogglerHandler.make(emptyNodes());

      readOnlyEnabled = true;
      settingsTogglerHandler.refreshAriaLabel();

      expect(settingsToggler.getAttribute('aria-label')).toBe('blockSettings.clickToOpenMenu');
      expect(settingsToggler.hasAttribute('aria-roledescription')).toBe(false);

      readOnlyEnabled = false;
      settingsTogglerHandler.refreshAriaLabel();

      expect(settingsToggler.getAttribute('aria-label')).toBe('a11y.dragHandle');
      expect(settingsToggler.getAttribute('aria-roledescription')).toBe('a11y.dragHandleRole');
      expect(settingsToggler.getAttribute('aria-keyshortcuts')).toBe(
        'Meta+Shift+ArrowUp Meta+Shift+ArrowDown'
      );
    });
  });

  describe('make - keyboard activation', () => {
    it('activates handleClick on Enter', () => {
      const settingsToggler = settingsTogglerHandler.make({
        wrapper: undefined,
        content: undefined,
        actions: undefined,
        plusButton: undefined,
        settingsToggler: undefined,
      });

      settingsTogglerHandler.setHoveredBlock(mockBlock);
      const handleClickSpy = vi.spyOn(exposeHandleClick(settingsTogglerHandler), 'handleClick');

      settingsToggler.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

      expect(handleClickSpy).toHaveBeenCalledTimes(1);
    });

    it('activates handleClick on Space and prevents default scroll', () => {
      const settingsToggler = settingsTogglerHandler.make({
        wrapper: undefined,
        content: undefined,
        actions: undefined,
        plusButton: undefined,
        settingsToggler: undefined,
      });

      settingsTogglerHandler.setHoveredBlock(mockBlock);
      const handleClickSpy = vi.spyOn(exposeHandleClick(settingsTogglerHandler), 'handleClick');

      const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });

      settingsToggler.dispatchEvent(event);

      expect(handleClickSpy).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    });

    it('ignores other keys', () => {
      const settingsToggler = settingsTogglerHandler.make({
        wrapper: undefined,
        content: undefined,
        actions: undefined,
        plusButton: undefined,
        settingsToggler: undefined,
      });

      const handleClickSpy = vi.spyOn(exposeHandleClick(settingsTogglerHandler), 'handleClick');

      settingsToggler.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));

      expect(handleClickSpy).not.toHaveBeenCalled();
    });
  });

  describe('mouse buttons on the handle', () => {
    const makeToggler = (): HTMLElement => settingsTogglerHandler.make({
      wrapper: undefined,
      content: undefined,
      actions: undefined,
      plusButton: undefined,
      settingsToggler: undefined,
    });

    it('opens the block menu at a right press, before the release, as Notion', () => {
      makeToggler();
      settingsTogglerHandler.setHoveredBlock(mockBlock);
      const open = vi.fn();

      (getBlok().BlockSettings as MockBlockSettings).open = open;

      settingsTogglerHandler.createMousedownHandler()(new MouseEvent('mousedown', { button: 2, cancelable: true }));

      expect(open).toHaveBeenCalledWith(mockBlock, expect.any(HTMLSpanElement));
    });

    it('keeps the browser menu and the editor\'s right-click menu off the handle', () => {
      const settingsToggler = makeToggler();
      const editor = document.createElement('div');
      const editorMenu = vi.fn();
      const event = new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true });

      editor.appendChild(settingsToggler);
      editor.addEventListener('contextmenu', editorMenu);
      settingsToggler.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(editorMenu).not.toHaveBeenCalled();
    });

    it('opens nothing on a middle press and its release', () => {
      makeToggler();
      settingsTogglerHandler.setHoveredBlock(mockBlock);
      const open = vi.fn();

      (getBlok().BlockSettings as MockBlockSettings).open = open;

      settingsTogglerHandler.createMousedownHandler()(new MouseEvent('mousedown', { button: 1, cancelable: true }));
      document.dispatchEvent(new MouseEvent('mouseup', { button: 1 }));

      expect(open).not.toHaveBeenCalled();
    });
  });

  describe('make - aria-keyshortcuts', () => {
    it('surfaces the Meta-based move shortcut on Mac', async () => {
      const { getUserOS } = await import('../../../../../src/components/utils');

      (getUserOS as Mock).mockReturnValue({ mac: true, win: false, other: false });

      const settingsToggler = settingsTogglerHandler.make({
        wrapper: undefined,
        content: undefined,
        actions: undefined,
        plusButton: undefined,
        settingsToggler: undefined,
      });

      expect(settingsToggler.getAttribute('aria-keyshortcuts')).toBe(
        'Meta+Shift+ArrowUp Meta+Shift+ArrowDown'
      );
    });

    it('surfaces the Control-based move shortcut on Windows', async () => {
      const { getUserOS } = await import('../../../../../src/components/utils');

      (getUserOS as Mock).mockReturnValue({ mac: false, win: true, other: false });

      const settingsToggler = settingsTogglerHandler.make({
        wrapper: undefined,
        content: undefined,
        actions: undefined,
        plusButton: undefined,
        settingsToggler: undefined,
      });

      expect(settingsToggler.getAttribute('aria-keyshortcuts')).toBe(
        'Control+Shift+ArrowUp Control+Shift+ArrowDown'
      );
    });
  });

  describe('handleClick', () => {
    beforeEach(() => {
      // Call make() to set the settingsTogglerElement
      settingsTogglerHandler.make({
        wrapper: undefined,
        content: undefined,
        actions: undefined,
        plusButton: undefined,
        settingsToggler: undefined,
      });
    });

    it('should not throw when Toolbar is not in Blok modules (Toolbar module excludes itself)', () => {
      // Set the hovered block
      settingsTogglerHandler.setHoveredBlock(mockBlock);

      // This should NOT throw even though blok.Toolbar is undefined
      // This is the core fix - the handler now uses stored element reference
      expect(() => {
        exposeHandleClick(settingsTogglerHandler).handleClick();
      }).not.toThrow();
    });

    describe('same-trigger no-op (clicking the item that opened the popover does nothing)', () => {
      afterEach(() => {
        PopoverRegistry.resetForTests();
      });

      /**
       * Registers a mock popover in the registry with the given trigger,
       * simulating an open block settings menu anchored to that element.
       */
      const registerOpenPopoverFor = (trigger: HTMLElement): void => {
        const popoverEl = document.createElement('div');
        const popover = {
          hide: vi.fn(),
          hasNode: vi.fn((node: Node) => popoverEl.contains(node)),
          getElement: vi.fn(() => popoverEl),
          getFocusHost: vi.fn(() => null),
        } as unknown as PopoverAbstract;

        PopoverRegistry.instance.register(popover, trigger);
      };

      it('does nothing when the open menu was opened by this toggler', () => {
        settingsTogglerHandler.setHoveredBlock(mockBlock);
        const blok = getBlok();
        const blockSettings = blok.BlockSettings as MockBlockSettings;

        blockSettings.opened = true;
        const togglerElement = (settingsTogglerHandler as unknown as {
          settingsTogglerElement: HTMLElement;
        }).settingsTogglerElement;

        registerOpenPopoverFor(togglerElement);

        exposeHandleClick(settingsTogglerHandler).handleClick();

        expect(blockSettings.close).not.toHaveBeenCalled();
        expect(blockSettings.open).not.toHaveBeenCalled();
      });

      it('closes the menu it opened when a press on it is dragged away and released, as Notion', () => {
        const togglerElement = settingsTogglerHandler.make({
          wrapper: undefined,
          content: undefined,
          actions: undefined,
          plusButton: undefined,
          settingsToggler: undefined,
        });
        const blockSettings = getBlok().BlockSettings as MockBlockSettings;

        settingsTogglerHandler.setHoveredBlock(mockBlock);
        blockSettings.opened = true;
        registerOpenPopoverFor(togglerElement);

        settingsTogglerHandler.createMousedownHandler()(new MouseEvent('mousedown', { button: 0, clientX: 10, clientY: 10, cancelable: true }));
        document.dispatchEvent(new MouseEvent('mouseup', { button: 0, clientX: 10, clientY: 70 }));

        expect(blockSettings.closeKeepingSelection).toHaveBeenCalledTimes(1);
        expect(blockSettings.open).not.toHaveBeenCalled();
      });

      it('keeps a closed menu shut when a press on the handle is dragged away', () => {
        settingsTogglerHandler.make({
          wrapper: undefined,
          content: undefined,
          actions: undefined,
          plusButton: undefined,
          settingsToggler: undefined,
        });
        const blockSettings = getBlok().BlockSettings as MockBlockSettings;

        settingsTogglerHandler.setHoveredBlock(mockBlock);

        settingsTogglerHandler.createMousedownHandler()(new MouseEvent('mousedown', { button: 0, clientX: 10, clientY: 10, cancelable: true }));
        document.dispatchEvent(new MouseEvent('mouseup', { button: 0, clientX: 10, clientY: 70 }));

        expect(blockSettings.close).not.toHaveBeenCalled();
        expect(blockSettings.closeKeepingSelection).not.toHaveBeenCalled();
        expect(blockSettings.open).not.toHaveBeenCalled();
      });

      it('still closes the menu when it was opened from a different trigger', () => {
        settingsTogglerHandler.setHoveredBlock(mockBlock);
        const blok = getBlok();
        const blockSettings = blok.BlockSettings as MockBlockSettings;

        blockSettings.opened = true;
        registerOpenPopoverFor(document.createElement('button'));

        exposeHandleClick(settingsTogglerHandler).handleClick();

        expect(blockSettings.close).toHaveBeenCalledTimes(1);
      });
    });

    it('should open BlockSettings without changing hovered block when settings toggler is clicked', () => {
      settingsTogglerHandler.setHoveredBlock(mockBlock);
      const blok = getBlok();
      const blockSettingsOpenSpy = vi.fn();
      (blok.BlockSettings as MockBlockSettings).open = blockSettingsOpenSpy;

      exposeHandleClick(settingsTogglerHandler).handleClick();

      // Verify BlockSettings.open was called with the target block and settings toggler element
      expect(blockSettingsOpenSpy).toHaveBeenCalledWith(mockBlock, expect.any(HTMLSpanElement));
      // Verify the callback to set hovered block was NOT invoked (to prevent toolbar repositioning)
      expect(setHoveredBlockSpy).not.toHaveBeenCalled();
      // Verify the current block was updated on BlockManager
      expect(blok.BlockManager.currentBlock).toBe(mockBlock);
    });
  });
});
