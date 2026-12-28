import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InlineToolbar } from '../../../../../../src/components/modules/toolbar/inline/index';
import type { InlinePositioningOptions } from '../../../../../../src/components/modules/toolbar/inline/types';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';
import { SelectionUtils } from '../../../../../../src/components/selection/index';
import { DATA_ATTR } from '../../../../../../src/components/constants';
import { isPhoneTouch } from '../../../../../../src/components/utils/touch-hold';
import { IconDotsHorizontal20 } from '../../../../../../src/components/icons';

/**
 * Mock the helper classes that InlineToolbar instantiates in its constructor.
 * We need to prevent real initialization side-effects (DOM, shortcuts, timers).
 */
vi.mock('../../../../../../src/components/modules/toolbar/inline/shortcuts-manager', () => ({
  InlineShortcutManager: class MockShortcutManager {
    tryRegisterShortcuts = vi.fn();
    destroy = vi.fn();
  },
}));

vi.mock('../../../../../../src/components/modules/toolbar/inline/lifecycle-manager', () => ({
  InlineLifecycleManager: class MockLifecycleManager {
    isInitialized = true;
    markInitialized = vi.fn();
    schedule = vi.fn();
    destroy = vi.fn();
  },
}));

const positionerHolder = vi.hoisted<{ side: 'below' | 'above' }>(() => ({ side: 'below' }));

vi.mock('../../../../../../src/components/modules/toolbar/inline/positioner', () => ({
  InlinePositioner: class MockPositioner {
    apply = vi.fn(() => positionerHolder.side);
  },
}));

vi.mock('../../../../../../src/components/utils/touch-hold', async (original) => ({
  ...await original<Record<string, unknown>>(),
  isPhoneTouch: vi.fn(() => false),
}));

const ghostHolder = vi.hoisted(() => ({ mount: vi.fn() }));

vi.mock('../../../../../../src/components/modules/toolbar/inline/toolbar-ghost', () => ({
  mountToolbarGhost: ghostHolder.mount,
}));

vi.mock('../../../../../../src/components/modules/toolbar/inline/tools-manager', () => ({
  InlineToolsManager: class MockToolsManager {
    getAvailableTools = vi.fn(() => []);
    createInstances = vi.fn(() => new Map());
  },
}));

vi.mock('../../../../../../src/components/modules/toolbar/inline/selection-validator', () => ({
  InlineSelectionValidator: class MockSelectionValidator {
    canShow = vi.fn(() => ({ allowed: true }));
  },
}));

vi.mock('../../../../../../src/components/modules/toolbar/inline/popover-builder', () => ({
  InlinePopoverBuilder: class MockPopoverBuilder {
    build = vi.fn(() => []);
  },
}));

vi.mock('../../../../../../src/components/modules/toolbar/inline/keyboard-handler', () => ({
  InlineKeyboardHandler: class MockKeyboardHandler {
    handle = vi.fn();
    isShiftArrow = vi.fn(() => false);
    hasNestedPopoverOpen = false;
    closeNestedPopover = vi.fn(() => false);
    hasFlipperFocus = false;
  },
}));

vi.mock('../../../../../../src/components/dom', () => ({
  Dom: {
    make: vi.fn((tag: string) => document.createElement(tag)),
    append: vi.fn((parent: HTMLElement, child: HTMLElement) => {
      parent.appendChild(child);
    }),
  },
}));

vi.mock('../../../../../../src/components/utils', () => {
  let counter = 0;

  return {
    isMobileScreen: vi.fn(() => false),
    generateId: vi.fn(() => `mock-id-${++counter}`),
    keyCodes: {},
    log: vi.fn(),
  };
});

vi.mock('../../../../../../src/components/utils/tw', () => ({
  twMerge: vi.fn((...args: string[]) => args.join(' ')),
}));

vi.mock('../../../../../../src/components/selection/index', () => {
  class MockSelectionUtils {
    removeFakeBackground = vi.fn();
    setFakeBackground = vi.fn();
    clearFakeBackground = vi.fn();
  }

  // Add static properties
  Object.assign(MockSelectionUtils, {
    text: 'selected text',
    rect: new DOMRect(0, 0, 100, 20),
    get: vi.fn(() => null),
  });

  return { SelectionUtils: MockSelectionUtils };
});

/**
 * Mock PopoverInline so that constructing it throws when we want it to.
 * We use vi.hoisted so the factory fn is accessible inside vi.mock.
 * The mock is a real class (satisfies `new` calls) whose constructor
 * delegates to `popoverFactory` — reassign that to control behavior.
 */
const popoverHolder = vi.hoisted<{
  factory: () => Record<string, unknown>;
  params: unknown;
}>(() => {
  return {
    factory: (): Record<string, unknown> => ({}),
    params: null,
  };
});

vi.mock('../../../../../../src/components/utils/popover/popover-inline', () => ({
  PopoverInline: class MockPopoverInline {
    hide;
    destroy;
    show;
    getElement;
    getMountElement;
    hasNode;
    size;
    activateItemByName;

    constructor(params: unknown) {
      popoverHolder.params = params;
      const instance = popoverHolder.factory();

      this.hide = instance.hide;
      this.destroy = instance.destroy;
      this.show = instance.show;
      this.getElement = instance.getElement;
      this.getMountElement = instance.getMountElement;
      this.hasNode = instance.hasNode;
      this.size = instance.size;
      this.activateItemByName = instance.activateItemByName;
    }
  },
}));

const wrapperNode = (toolbar: InlineToolbar): HTMLElement =>
  (toolbar as unknown as { nodes: { wrapper: HTMLElement } }).nodes.wrapper;

describe('InlineToolbar.tryToShow error recovery', () => {
  let inlineToolbar: InlineToolbar;
  let mockBlok: BlokModules;

  beforeEach(async () => {
    vi.clearAllMocks();
    popoverHolder.params = null;

    // Default: PopoverInline constructor succeeds with a stub popover
    popoverHolder.factory = () => ({
      hide: vi.fn(),
      destroy: vi.fn(),
      show: vi.fn(),
      getElement: vi.fn(() => document.createElement('div')),
      getMountElement: vi.fn(() => document.createElement('div')),
      hasNode: vi.fn(() => false),
      size: { width: 200 },
      activateItemByName: vi.fn(),
    });

    mockBlok = {
      UI: {
        nodes: {
          wrapper: document.createElement('div'),
          redactor: document.createElement('div'),
        },
        contentRect: new DOMRect(0, 0, 800, 600),
      },
      Toolbar: {
        hideBlockActions: vi.fn(),
      },
      CrossBlockSelection: {
        textSelection: null,
      },
      Tools: {
        inlineTools: new Map(),
        internal: { inlineTools: new Map() },
      },
      I18n: {
        t: vi.fn((key: string) => key),
        getLocale: vi.fn(() => 'en'),
      },
      API: {
        methods: {
          ui: {
            nodes: {
              redactor: document.createElement('div'),
            },
          },
        },
      },
      BlockManager: {
        currentBlock: null,
      },
      ReadOnly: {
        isEnabled: false,
      },
    } as unknown as BlokModules;

    const eventsDispatcher = {
      on: vi.fn(),
      off: vi.fn(),
    };

    inlineToolbar = new InlineToolbar({
      config: {},
      eventsDispatcher: eventsDispatcher as unknown as InlineToolbar['eventsDispatcher'],
    });

    inlineToolbar.state = mockBlok;

    // Set up wrapper node (normally created by make() during initialize())
    const wrapper = document.createElement('div');

    (inlineToolbar as unknown as { nodes: { wrapper: HTMLElement } }).nodes.wrapper = wrapper;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exposes the wrapper as a horizontal ARIA toolbar with a label', () => {
    (inlineToolbar as unknown as { make: () => void }).make();

    const wrapper = (inlineToolbar as unknown as { nodes: { wrapper: HTMLElement } }).nodes.wrapper;

    expect(wrapper.getAttribute('role')).toBe('toolbar');
    expect(wrapper.getAttribute('aria-orientation')).toBe('horizontal');
    expect(wrapper.getAttribute('aria-label')).toBe('a11y.textFormatting');
  });

  it('grows the card from the bottom edge when it opens above the selection', async () => {
    positionerHolder.side = 'above';

    await inlineToolbar.tryToShow();

    const wrapper = (inlineToolbar as unknown as { nodes: { wrapper: HTMLElement } }).nodes.wrapper;

    expect(wrapper.style.getPropertyValue('--_blok-inline-toolbar-origin')).toBe('left bottom');
    positionerHolder.side = 'below';
  });

  it('grows the card from the top edge when it opens below the selection', async () => {
    await inlineToolbar.tryToShow();

    const wrapper = (inlineToolbar as unknown as { nodes: { wrapper: HTMLElement } }).nodes.wrapper;

    expect(wrapper.style.getPropertyValue('--_blok-inline-toolbar-origin')).toBe('left top');
  });

  it('moves Equation into a ⋯ button with its own icon and name', async () => {
    const builder = (inlineToolbar as unknown as { popoverBuilder: { build: ReturnType<typeof vi.fn> } }).popoverBuilder;

    builder.build.mockResolvedValue([
      { name: 'bold', icon: 'B', onActivate: vi.fn() },
      { name: 'equation', icon: 'E', hint: { title: 'Equation' }, onActivate: vi.fn() },
    ]);

    await inlineToolbar.tryToShow();

    const items = (popoverHolder.params as { items: Array<{ name?: string; icon?: string; ariaLabel?: string }> }).items;

    expect(items.map((item) => item.name)).toEqual(['bold', 'more']);
    expect(items[1].icon).toBe(IconDotsHorizontal20);
    expect(items[1].ariaLabel).toBe('a11y.moreOptions');
  });

  describe('when the window changes size', () => {
    const card = document.createElement('div');
    const placed = (): Array<Partial<InlinePositioningOptions>> =>
      (inlineToolbar as unknown as { positioner: { apply: ReturnType<typeof vi.fn> } }).positioner.apply.mock.calls.map(([options]) => options as Partial<InlinePositioningOptions>);

    beforeEach(() => {
      vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 220, 90));
      popoverHolder.factory = () => ({ hide: vi.fn(), destroy: vi.fn(), show: vi.fn(), getElement: () => card, getMountElement: () => card, size: { width: 200 } });
    });

    it('places the open card again', async () => {
      await inlineToolbar.tryToShow();
      const before = (inlineToolbar as unknown as { positioner: unknown }).positioner;

      window.dispatchEvent(new Event('resize'));

      expect((inlineToolbar as unknown as { positioner: unknown }).positioner).not.toBe(before);
      expect(placed()).toHaveLength(1);
      expect(placed()[0]).toMatchObject({ popoverWidth: 220, popoverHeight: 90 });
    });

    it('opens the tools again in the place of the bar when the window becomes a phone\'s', async () => {
      await inlineToolbar.tryToShow();
      expect(inlineToolbar.standsInBar).toBe(false);

      vi.mocked(isPhoneTouch).mockReturnValue(true);
      window.dispatchEvent(new Event('resize'));
      await vi.waitFor(() => expect(inlineToolbar.standsInBar).toBe(true));
      vi.mocked(isPhoneTouch).mockReturnValue(false);

      expect(inlineToolbar.opened).toBe(true);
    });

    it('measures the card, as the popover around it keeps its old height', async () => {
      const container = document.createElement('div');

      container.setAttribute(DATA_ATTR.popoverContainer, '');
      Object.defineProperty(container, 'offsetHeight', { value: 60 });
      card.replaceChildren(container);
      await inlineToolbar.tryToShow();
      window.dispatchEvent(new Event('resize'));
      card.replaceChildren();

      expect(placed()[0]).toMatchObject({ popoverWidth: 220, popoverHeight: 60 });
    });

    it('places nothing while closed', () => {
      window.dispatchEvent(new Event('resize'));

      expect(placed()).toHaveLength(0);
    });
  });

  // USER 2026-12-22: the card is placed as Notion's, from the range's last line and, across blocks, the column.
  describe('what the card is placed from', () => {
    const lastApply = (toolbar: InlineToolbar): Partial<InlinePositioningOptions> => {
      const apply = (toolbar as unknown as { positioner: { apply: ReturnType<typeof vi.fn> } }).positioner.apply;

      return apply.mock.calls.at(-1)?.[0] as Partial<InlinePositioningOptions>;
    };
    const selectLines = (rects: DOMRect[]): void => {
      vi.mocked(SelectionUtils.get).mockReturnValue({
        rangeCount: 1,
        getRangeAt: () => ({ getClientRects: () => rects }),
      } as unknown as Selection);
    };

    afterEach(() => {
      vi.mocked(SelectionUtils.get).mockReturnValue(null);
    });

    it('passes the range\'s last line box, skipping empty boxes, and no column in one block', async () => {
      selectLines([new DOMRect(10, 0, 200, 20), new DOMRect(10, 24, 80, 20), new DOMRect(90, 24, 0, 20)]);
      await inlineToolbar.tryToShow();

      expect(lastApply(inlineToolbar).endRect).toEqual(new DOMRect(10, 24, 80, 20));
      expect(lastApply(inlineToolbar).column).toBeNull();
    });

    it('asks only the last block for the last line of a range across blocks', async () => {
      const hosts = ['one', 'two', 'three'].map((text) => {
        const host = document.createElement('div');

        host.setAttribute('contenteditable', 'true');
        host.textContent = text;
        document.body.appendChild(host);

        return host;
      });
      const range = document.createRange();
      const asked: string[] = [];

      range.setStart(hosts[0], 0);
      range.setEnd(hosts[2], 1);
      vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(function (this: Range) {
        asked.push(this.toString());

        return [new DOMRect(10, 48, 60, 20)] as unknown as DOMRectList;
      });
      vi.mocked(SelectionUtils.get).mockReturnValue({ rangeCount: 1, getRangeAt: () => range } as unknown as Selection);
      await inlineToolbar.tryToShow();
      vi.mocked(Range.prototype.getClientRects).mockRestore();
      hosts.forEach((host) => host.remove());

      expect(new Set(asked)).toEqual(new Set(['three']));
      expect(lastApply(inlineToolbar).endRect).toEqual(new DOMRect(10, 48, 60, 20));
    });

    it('does not place the text card as a tool\'s own menu', async () => {
      await inlineToolbar.tryToShow();

      expect(lastApply(inlineToolbar).underSelection).toBe(false);
    });

    it('passes the column, Notion\'s 720px block box, for a range across blocks', async () => {
      Object.assign(mockBlok.UI, { contentRect: new DOMRect(381, 0, 708, 600) });
      Object.assign(mockBlok.CrossBlockSelection, { textSelection: {} });
      selectLines([new DOMRect(383, 0, 200, 20)]);
      await inlineToolbar.tryToShow();

      expect(lastApply(inlineToolbar).column).toEqual({ left: 375, right: 1095 });
    });

    // gate r11: UI.contentRect is cached until a resize, so a column that moved left the card on its old spot.
    it('reads the column where it is now, not where the cached rect last saw it', async () => {
      const content = document.createElement('div');

      content.setAttribute(DATA_ATTR.elementContent, '');
      vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(new DOMRect(481, 0, 708, 600));
      mockBlok.UI.nodes.wrapper.appendChild(content);
      Object.assign(mockBlok.UI, { contentRect: new DOMRect(381, 0, 708, 600) });
      Object.assign(mockBlok.CrossBlockSelection, { textSelection: {} });
      selectLines([new DOMRect(483, 0, 200, 20)]);
      await inlineToolbar.tryToShow();

      expect(lastApply(inlineToolbar).column).toEqual({ left: 475, right: 1195 });
    });
  });

  describe('selection inside a top-layer panel', () => {
    const selectInside = (host: HTMLElement): void => {
      const text = document.createTextNode('cell');

      host.appendChild(text);
      vi.mocked(SelectionUtils.get).mockReturnValue({ anchorNode: text } as unknown as Selection);
    };
    const wrapperOf = (toolbar: InlineToolbar): HTMLElement =>
      (toolbar as unknown as { nodes: { wrapper: HTMLElement } }).nodes.wrapper;

    afterEach(() => {
      vi.mocked(SelectionUtils.get).mockReturnValue(null);
      document.body.innerHTML = '';
    });

    it('joins the top layer above a panel the selection sits in', async () => {
      const panel = document.createElement('div');

      panel.setAttribute('data-blok-top-layer', 'true');
      document.body.appendChild(panel);
      selectInside(panel);

      await inlineToolbar.tryToShow();

      expect(wrapperOf(inlineToolbar).getAttribute('data-blok-top-layer')).toBe('true');
      expect(wrapperOf(inlineToolbar).style.position).toBe('fixed');
    });

    it('leaves the top layer when it closes', async () => {
      const panel = document.createElement('div');

      panel.setAttribute('data-blok-top-layer', 'true');
      document.body.appendChild(panel);
      selectInside(panel);
      await inlineToolbar.tryToShow();

      inlineToolbar.close();

      expect(wrapperOf(inlineToolbar).hasAttribute('data-blok-top-layer')).toBe(false);
      expect(wrapperOf(inlineToolbar).style.position).toBe('');
    });

    it('stays in the page for a selection in the page', async () => {
      const block = document.createElement('div');

      document.body.appendChild(block);
      selectInside(block);

      await inlineToolbar.tryToShow();

      expect(wrapperOf(inlineToolbar).hasAttribute('data-blok-top-layer')).toBe(false);
      expect(wrapperOf(inlineToolbar).style.position).toBe('');
    });
  });

  it('goes at once when it closes, with no fading copy', async () => {
    await inlineToolbar.tryToShow();
    ghostHolder.mount.mockClear();

    inlineToolbar.close();

    expect(ghostHolder.mount).not.toHaveBeenCalled();
    expect(inlineToolbar.opened).toBe(false);
  });

  it('takes the card out before destroying its popover, so no exit box is measured', async () => {
    const root = document.createElement('div');
    const seen: Record<string, boolean> = {};

    popoverHolder.factory = () => ({
      hide: vi.fn(() => {
        seen.hide = root.isConnected;
      }),
      destroy: vi.fn(() => {
        seen.destroy = root.isConnected;
      }),
      show: vi.fn(),
      getElement: vi.fn(() => root),
      getMountElement: vi.fn(() => root),
      hasNode: vi.fn(() => false),
      size: { width: 200 },
      activateItemByName: vi.fn(),
    });
    document.body.appendChild(wrapperNode(inlineToolbar));
    await inlineToolbar.tryToShow();

    inlineToolbar.close();

    expect(seen).toEqual({ hide: true, destroy: false });
    expect(wrapperNode(inlineToolbar).childElementCount).toBe(0);
    wrapperNode(inlineToolbar).remove();
  });

  it('stays closed when close() lands while open() awaits its items', async () => {
    const opening = inlineToolbar.tryToShow();

    inlineToolbar.close();
    await opening;

    expect(popoverHolder.params).toBeNull();
    expect(inlineToolbar.opened).toBe(false);
    expect(wrapperNode(inlineToolbar).childElementCount).toBe(0);
  });

  it('mounts one card when a reopen starts before a cancelled open resumes', async () => {
    const shows: Array<ReturnType<typeof vi.fn>> = [];

    popoverHolder.factory = () => {
      const show = vi.fn();

      shows.push(show);

      return {
        hide: vi.fn(),
        destroy: vi.fn(),
        show,
        getElement: vi.fn(() => document.createElement('div')),
        getMountElement: vi.fn(() => document.createElement('div')),
        hasNode: vi.fn(() => false),
        size: { width: 200 },
        activateItemByName: vi.fn(),
      };
    };

    const cancelled = inlineToolbar.tryToShow();

    inlineToolbar.close();
    const reopened = inlineToolbar.tryToShow();

    await Promise.all([cancelled, reopened]);

    expect(shows).toHaveLength(1);
    expect(wrapperNode(inlineToolbar).childElementCount).toBe(1);
    expect(inlineToolbar.opened).toBe(true);
  });

  it('passes the localized action-group label to its popover', async () => {
    await inlineToolbar.tryToShow();

    const params = popoverHolder.params as {
      messages?: { actions?: string };
    } | null;

    expect(params?.messages?.actions).toBe('popover.actions');
  });

  it('resets opened and openingPromise when open() throws', async () => {
    // Make PopoverInline constructor throw to simulate open() failing
    popoverHolder.factory = () => {
      throw new Error('DOM in flux during paste');
    };

    // Call tryToShow — it should not throw to the caller
    await inlineToolbar.tryToShow();

    // After error recovery: opened should be false and openingPromise should be null
    expect(inlineToolbar.opened).toBe(false);

    const openingPromise = (
      inlineToolbar as unknown as { openingPromise: Promise<void> | null }
    ).openingPromise;

    expect(openingPromise).toBeNull();
  });

  it('destroys partial popover if one was created before the error', async () => {
    // Make PopoverInline constructor throw
    popoverHolder.factory = () => {
      throw new Error('PopoverInline construction failed');
    };

    await inlineToolbar.tryToShow();

    // State should be cleaned up
    expect(inlineToolbar.opened).toBe(false);

    const popover = (
      inlineToolbar as unknown as { popover: null }
    ).popover;

    expect(popover).toBeNull();
  });

  it('applies a tool shortcut directly when the tool exposes applyShortcut (no picker)', async () => {
    const applyShortcut = vi.fn();
    const markerInstance = {
      applyShortcut,
      render: () => ({ name: 'marker', children: { items: [] } }),
    };
    const markerTool = { create: () => markerInstance };

    (mockBlok.Tools as { inlineTools: BlokModules['Tools']['inlineTools'] }).inlineTools = new Map([
      ['marker', markerTool],
    ]) as unknown as BlokModules['Tools']['inlineTools'];

    await (
      inlineToolbar as unknown as { activateToolByShortcut: (name: string) => Promise<void> }
    ).activateToolByShortcut('marker');

    // The shortcut applies the last-used color directly instead of opening the picker.
    expect(applyShortcut).toHaveBeenCalledTimes(1);
    expect(inlineToolbar.opened).toBe(false);
  });

  it('does not corrupt state for subsequent tryToShow calls after an error', async () => {
    // First call: open() throws
    popoverHolder.factory = () => {
      throw new Error('Transient error');
    };

    await inlineToolbar.tryToShow();

    // Verify state is clean after error
    expect(inlineToolbar.opened).toBe(false);

    // Second call: open() succeeds
    popoverHolder.factory = () => ({
      hide: vi.fn(),
      destroy: vi.fn(),
      show: vi.fn(),
      getElement: vi.fn(() => document.createElement('div')),
      getMountElement: vi.fn(() => document.createElement('div')),
      hasNode: vi.fn(() => false),
      size: { width: 200 },
      activateItemByName: vi.fn(),
    });

    await inlineToolbar.tryToShow();

    // Now toolbar should be properly opened
    expect(inlineToolbar.opened).toBe(true);

    const openingPromise = (
      inlineToolbar as unknown as { openingPromise: Promise<void> | null }
    ).openingPromise;

    expect(openingPromise).toBeNull();
  });
});
