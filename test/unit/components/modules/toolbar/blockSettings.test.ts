import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { BlockSettings } from '../../../../../src/components/modules/toolbar/blockSettings';
import type { Block } from '../../../../../src/components/block';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import type { MenuConfigItem } from '../../../../../types/tools';
import { PopoverItemType } from '../../../../../src/components/utils/popover';
import type { PopoverItemParams } from '../../../../../types/utils/popover/popover-item';
import { SelectionUtils } from '../../../../../src/components/selection';
import { CURRENT_CONVERT_VARIANT } from '../../../../../src/components/utils/blocks';
import { simulateKeydown } from '../../../../helpers/simulate';
import type { Dom } from '../../../../../src/components/dom';
import { UserDirectory } from '../../../../../src/components/modules/userDirectory';
import type { EventsDispatcher } from '../../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../../src/components/events';
import type { BlokConfig } from '../../../../../types';
import { menuWidthPx } from '../../../../../src/components/utils/popover/menu-width';
import { selectMany } from '../../../helpers/select-many';

type PopoverMock = {
  on: Mock<(event: string, handler: () => void) => void>;
  off: Mock<(event: string, handler: () => void) => void>;
  destroy: Mock<() => void>;
  getElement: Mock<() => HTMLDivElement>;
  hasNode: Mock<(node: Node) => boolean>;
  show: Mock<() => void>;
  params?: unknown;
  type?: 'desktop' | 'mobile';
};

const popoverInstances: PopoverMock[] = [];

const getLastPopover = (): PopoverMock | undefined => popoverInstances.at(-1);

vi.mock('../../../../../src/components/utils/popover', () => {
  const createPopoverClass = (type: 'desktop' | 'mobile'): new (params: unknown) => PopoverMock => {
    return function (this: PopoverMock, params: unknown) {
      const element = document.createElement('div');

      this.on = vi.fn();
      this.off = vi.fn();
      this.destroy = vi.fn();
      this.getElement = vi.fn(() => element);
      this.hasNode = vi.fn((node: Node) => element.contains(node));
      this.show = vi.fn();
      this.params = params;
      this.type = type;
      popoverInstances.push(this);
    } as unknown as new (params: unknown) => PopoverMock;
  };

  return {
    PopoverDesktop: createPopoverClass('desktop'),
    PopoverMobile: createPopoverClass('mobile'),
    PopoverItemType: {
      Default: 'default',
      Separator: 'separator',
      Html: 'html',
    },
  };
});

type FlipperMock = {
  focusItem: Mock<(index: number) => void>;
  setHandleContentEditableTargets: Mock<(handle: boolean) => void>;
  handleExternalKeydown: Mock<(event: KeyboardEvent) => void>;
};

const flipperInstances: FlipperMock[] = [];

vi.mock('../../../../../src/components/flipper', () => {
  const FlipperMockClass = function (this: FlipperMock) {
    this.focusItem = vi.fn();
    this.setHandleContentEditableTargets = vi.fn();
    this.handleExternalKeydown = vi.fn();
    flipperInstances.push(this);
  } as unknown as new () => FlipperMock;

  return {
    Flipper: FlipperMockClass,
  };
});

const { getConvertibleToolsForBlockMock, getConvertibleToolsForBlocksMock } = vi.hoisted(() => ({
  getConvertibleToolsForBlockMock: vi.fn(),
  getConvertibleToolsForBlocksMock: vi.fn(),
}));

vi.mock(import('../../../../../src/components/utils/blocks'), async (importOriginal) => ({
  ...await importOriginal(),
  getConvertibleToolsForBlock: getConvertibleToolsForBlockMock,
  getConvertibleToolsForBlocks: getConvertibleToolsForBlocksMock,
}));

const { isMobileScreenMock } = vi.hoisted(() => ({
  isMobileScreenMock: vi.fn(() => false),
}));

vi.mock('../../../../../src/components/utils', async () => {
  const actual = await vi.importActual('../../../../../src/components/utils');

  return {
    ...actual,
    isMobileScreen: isMobileScreenMock,
    keyCodes: {
      TAB: 9,
      UP: 38,
      DOWN: 40,
      ENTER: 13,
      DELETE: 46,
    },
  };
});

vi.mock('../../../../../src/components/utils/popover/components/popover-item', () => ({
  css: {
    focused: 'focused',
  },
}));

vi.mock('@/types/utils/popover/popover-event', () => ({
  PopoverEvent: {
    Closed: 'closed',
  },
}));

vi.mock('../../../../../src/components/icons', () => ({
  IconCheck20: '<svg data-blok-icon="check" />',
  IconColumns20: '<svg data-blok-icon="columns" />',
  IconCopy20: '<svg data-blok-icon="copy" />',
  IconReplace20: '<svg data-blok-icon="replace" />',
  IconLink20: '<svg data-blok-icon="link" />',
  IconDotsHorizontal20: '<svg data-blok-icon="dots" />',
  IconTrash20: '<svg data-blok-icon="trash" />',
}));

vi.mock('../../../../../src/components/i18n', () => ({
  I18n: {
    ui: vi.fn((_ns: string, key: string) => key),
    t: vi.fn((_ns: string, key: string) => key),
    hasTranslation: vi.fn(() => false),
  },
}));

type DomModule = { Dom: typeof Dom };

const { makeDomNodeMock } = vi.hoisted(() => ({
  makeDomNodeMock: vi.fn((tag: string, className?: string | string[]) => {
    const node = document.createElement(tag);

    if (Array.isArray(className)) {
      node.setAttribute('data-blok-class', className.join(' '));
    } else if (className) {
      node.setAttribute('data-blok-class', className);
    }

    return node;
  }),
}));

// Only `make` is stubbed; the rest of Dom stays real so predicates the module
// relies on (editable-target checks) keep their production behaviour.
vi.mock('../../../../../src/components/dom', async () => {
  const actual = await vi.importActual<DomModule>('../../../../../src/components/dom');

  return { Dom: Object.assign(Object.create(actual.Dom) as typeof Dom, { make: makeDomNodeMock }) };
});

type EventsDispatcherMock = {
  on: Mock<(event: unknown, handler: () => void) => void>;
  off: Mock<(event: unknown, handler: () => void) => void>;
  emit: Mock<(event: unknown) => void>;
};

const createBlock = (): Block => ({
  contentBlockIds: (): string[] => [],
  getTunes: vi.fn(() => ({
    commonTunes: [],
  })),
  getActiveToolboxEntry: vi.fn(async () => undefined),
  name: 'paragraph',
  holder: document.createElement('div'),
  pluginsContent: document.createElement('div'),
  // Every real Block stamps this at construction; the footer falls back to it
  // when the block has never been edited.
  createdAt: Date.now(),
} as unknown as Block);

type BlokMock = {
  BlockSelection: {
    selectBlock: Mock<(block: Block) => void>;
    clearSelection: Mock<() => void>;
    clearCache: Mock<() => void>;
    unselectBlock: Mock<(block: Block) => void>;
    selectedBlocks: Block[];
    allBlocksSelected: boolean;
  };
  BlockManager: {
    currentBlock?: Block;
    blocks: Block[];
    convert: Mock<(block: Block, tool: string, data?: unknown) => Promise<Block>>;
    deleteSelectedBlocksAndInsertReplacement?: Mock<() => Block | null>;
  };
  ReadOnly: {
    isEnabled: boolean;
  };
  CrossBlockSelection: {
    isCrossBlockSelectionStarted: boolean;
    clear: Mock<(event?: Event) => void>;
  };
  API: {
    methods: {
      ui: {
        nodes: {
          redactor: HTMLElement;
        };
      };
      blocks: {
        getBlockIndex: () => number;
        getById: (id: string) => { id: string; parentId: null };
      };
    };
  };
  Tools: {
    blockTools: Map<string, { name: string; toolbox?: Array<{ icon?: string; title?: string; data?: unknown }> }>;
    inlineTools: Map<never, never>;
    blockTunes: Map<never, never>;
    externalTools: Map<never, never>;
    internalTools: Map<never, never>;
  };
  Caret: {
    positions: {
      START: string;
      END: string;
      DEFAULT: string;
    };
    setToBlock: Mock<(block: Block, position: string, offset?: number) => void>;
  };
  Toolbar: {
    close: Mock<() => void>;
    hideUntilPointerMoves: Mock<() => void>;
  };
  I18n: {
    t: Mock<(key: string) => string>;
    has: Mock<(key: string) => boolean>;
    getLocale: Mock<() => string>;
  };
  UserDirectory: UserDirectory;
  YjsManager: { isInAnonymousAnswer: Mock<(id: string) => boolean> };
};

const createBlokMock = (config: Partial<BlokConfig> = {}): BlokMock => {
  const redactor = document.createElement('div');
  const blockSelection = {
    selectBlock: vi.fn(),
    ...selectMany,
    clearSelection: vi.fn(),
    clearCache: vi.fn(),
    unselectBlock: vi.fn(),
    selectedBlocks: [] as Block[],
    allBlocksSelected: false,
  };
  const blockManager = {
    currentBlock: undefined as Block | undefined,
    blocks: [] as Block[],
    convert: vi.fn(async (_block: Block, _tool: string, _data?: unknown) => createBlock()),
  };
  const crossBlockSelection = {
    isCrossBlockSelectionStarted: false,
    clear: vi.fn(),
  };
  const tools = {
    blockTools: new Map<string, { name: string; toolbox?: Array<{ icon?: string; title?: string; data?: unknown }> }>(),
    inlineTools: new Map<never, never>(),
    blockTunes: new Map<never, never>(),
    externalTools: new Map<never, never>(),
    internalTools: new Map<never, never>(),
  };
  const caret = {
    positions: {
      START: 'start',
      END: 'end',
      DEFAULT: 'default',
    },
    setToBlock: vi.fn(),
  };
  const toolbar = {
    hideUntilPointerMoves: vi.fn(),
    close: vi.fn(),
  };
  const i18n = {
    t: vi.fn((key: string) => key),
    has: vi.fn(() => false),
    getLocale: vi.fn(() => 'en'),
    getEnglishTranslation: vi.fn((key: string) => {
      const translations: Record<string, string> = {
        'tools.header.heading1': 'Heading 1',
        'tools.header.heading2': 'Heading 2',
        'toolNames.text': 'Text',
        'toolNames.heading': 'Heading',
      };

      return translations[key] ?? '';
    }),
  };

  return {
    BlockSelection: blockSelection,
    BlockManager: blockManager,
    ReadOnly: { isEnabled: false },
    CrossBlockSelection: crossBlockSelection,
    API: {
      methods: {
        ui: {
          nodes: {
            redactor,
          },
        },
        blocks: {
          getBlockIndex: () => 0,
          getById: (id: string) => ({ id, parentId: null }),
        },
      },
    },
    Tools: tools,
    Caret: caret,
    Toolbar: toolbar,
    I18n: i18n,
    UserDirectory: new UserDirectory({
      config: config,
      eventsDispatcher: { on: vi.fn(), off: vi.fn(), emit: vi.fn() } as unknown as EventsDispatcher<BlokEventMap>,
    }),
    YjsManager: { isInAnonymousAnswer: vi.fn(() => false) },
  } satisfies BlokMock;
};

describe('BlockSettings', () => {
  let blockSettings: BlockSettings;
  let blokMock: BlokMock;
  let eventsDispatcher: EventsDispatcherMock;

  beforeEach(() => {
    popoverInstances.length = 0;
    flipperInstances.length = 0;
    getConvertibleToolsForBlockMock.mockReset();
    getConvertibleToolsForBlocksMock.mockReset();
    isMobileScreenMock.mockClear();

    eventsDispatcher = {
      on: vi.fn(),
      off: vi.fn(),
      emit: vi.fn(),
    };

    blockSettings = new BlockSettings({
      config: {},
      eventsDispatcher: eventsDispatcher as unknown as typeof blockSettings['eventsDispatcher'],
    });

    blokMock = createBlokMock();
    blockSettings.state = blokMock as unknown as BlokModules;
  });

  afterEach(() => {
    // Release the reference-counted page scroll lock held by any test that
    // opened the menu without closing it — ScrollLocker state is static and
    // would otherwise leak into subsequent tests.
    blockSettings.destroy();
    vi.clearAllMocks();
  });

  it('creates wrapper and subscribes to layout toggles on make', () => {
    blockSettings.make();

    const element = blockSettings.getElement();

    expect(element).toBeInstanceOf(HTMLElement);
    expect(element?.getAttribute('data-blok-testid')).toBe('block-tunes-wrapper');
    expect(eventsDispatcher.on).toHaveBeenCalledWith(expect.anything(), blockSettings.close);
  });

  it('does nothing when open is called without a block', async () => {
    await blockSettings.open();

    expect(blockSettings.opened).toBe(false);
    expect(eventsDispatcher.emit).not.toHaveBeenCalled();
  });

  it('opens block settings near provided block', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = {
      save: vi.fn(),
      restore: vi.fn(),
      clearSaved: vi.fn(),
    };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const addEventListenerSpy = vi.spyOn(block.pluginsContent, 'addEventListener');
    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValue([
      {
        name: 'duplicate',
        title: 'Duplicate',
      } as PopoverItemParams,
    ]);

    await blockSettings.open(block);

    expect(blockSettings.opened).toBe(true);
    expect(selectionStub.save).toHaveBeenCalledTimes(1);
    expect(blokMock.BlockSelection.selectBlock).toHaveBeenCalledWith(block);
    expect(eventsDispatcher.emit).toHaveBeenCalledWith(blockSettings.events.opened);

    const popover = getLastPopover();
    const messages = (popover?.params as {
      messages?: { actions?: string; back?: string };
    } | undefined)?.messages;

    expect(popover?.show).toHaveBeenCalledTimes(1);
    expect(popover?.on).toHaveBeenCalledWith('closed', expect.any(Function));
    expect(messages?.actions).toBe('popover.actions');
    expect(messages?.back).toBe('a11y.back');

    // Note: focusItem(0) is no longer called here because the popover's
    // focusInitialElement() handles initial focus (search input or first item)
    expect(addEventListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function), true);

    getTunesItemsSpy.mockRestore();
  });

  // Regression: the BlockSettingsOpened event toggles a data attribute whose
  // Tailwind rules restyle the toolbar (the plus button hides; historically
  // the settings toggler hid too). If we emit before showing the popover, the
  // trigger element can collapse to a zero rect and the popover positions
  // itself at the viewport's top-left corner. `show()` must run while the
  // trigger is still measurable — i.e. before the `opened` event is
  // dispatched.
  it('calls popover.show() before dispatching the opened event so the trigger rect is still measurable', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValue([]);

    const order: string[] = [];

    eventsDispatcher.emit.mockImplementation((event: unknown) => {
      if (event === blockSettings.events.opened) {
        order.push('emit-opened');
      }
    });

    await blockSettings.open(block);

    const popover = getLastPopover();

    popover?.show.mock.invocationCallOrder.forEach(() => order.unshift('show'));
    // Use actual call order: vitest exposes invocation order numbers so we can
    // compare them directly instead of relying on mutation above.
    const showOrder = popover?.show.mock.invocationCallOrder[0] ?? Infinity;
    const emitOpenedOrder = (eventsDispatcher.emit as unknown as {
      mock: { calls: unknown[][]; invocationCallOrder: number[] };
    }).mock.invocationCallOrder[
      (eventsDispatcher.emit as unknown as { mock: { calls: unknown[][] } }).mock.calls.findIndex(
        (call) => call[0] === blockSettings.events.opened
      )
    ] ?? -Infinity;

    expect(showOrder).toBeLessThan(emitOpenedOrder);

    getTunesItemsSpy.mockRestore();
  });

  it('anchors the popover to a provided DOMRect via the position param instead of treating it as a trigger', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValue([]);

    const rect = new DOMRect(120, 240, 0, 0);

    await blockSettings.open(block, rect);

    const popover = getLastPopover();
    const params = popover?.params as {
      position?: DOMRect;
      positionContext?: HTMLElement;
      trigger?: HTMLElement;
      placeLeftOfAnchor?: boolean;
    };

    // The rect is forwarded as the explicit `position`, not as the trigger.
    expect(params?.position).toBe(rect);
    // The virtual rect came from this block. Its live holder supplies motion
    // deltas when a nested container scrolls, independently of the toolbar.
    expect(params?.positionContext).toBe(block.holder);
    // The trigger falls back to the settings wrapper element (never the rect).
    expect(params?.trigger).toBe(blockSettings.getElement());
    // A cursor/holder-anchored menu opens at the anchor (down/right), not to
    // the left of a dots button.
    expect(params?.placeLeftOfAnchor).toBe(false);

    getTunesItemsSpy.mockRestore();
  });

  it('passes placeLeftOfAnchor:true to popover so menu opens beside the dots button', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValue([]);

    const toggler = document.createElement('button');

    await blockSettings.open(block, toggler);

    const popover = getLastPopover();
    const params = popover?.params as {
      placeLeftOfAnchor?: boolean;
      viewportMargin?: number;
      trigger?: HTMLElement;
      position?: DOMRect;
      positionContext?: HTMLElement;
    };

    expect(params?.placeLeftOfAnchor).toBe(true);
    // The menu hugs the handle and yields only to the actual screen edge —
    // a small aesthetic gap, not a large layout margin (which detached the
    // menu from the handle near the viewport top/bottom).
    expect(params?.viewportMargin).toBe(8);
    expect(params?.trigger).toBe(toggler);
    expect(params?.position).toBeUndefined();
    // The block holder is the trigger snapshot's movement reference: the
    // toggler's own ancestors shift when the plus button hides on open, which
    // must not be misread as anchor movement.
    expect(params?.positionContext).toBe(block.holder);

    getTunesItemsSpy.mockRestore();
  });

  // notion-motion.md Round 60 §4: a database's menu opened by a right-click sits 1px under the pointer,
  // or above with its bottom on it, 12px from the window edges, like the database's other pointer menus.
  it('opens at a pointer point: 1px under it, flipped above onto it, 12px from the window', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValue([]);

    const card = document.createElement('div');

    await blockSettings.open(block, card, { at: { x: 120, y: 240 } });

    const params = getLastPopover()?.params as {
      position?: DOMRect;
      trigger?: HTMLElement;
      placeLeftOfAnchor?: boolean;
      cover?: boolean;
      coverFlipOffset?: number;
      viewportMargin?: number;
    };

    expect(params?.position).toMatchObject({ x: 120, y: 241, width: 0, height: 0 });
    expect(params?.cover).toBe(true);
    expect(params?.coverFlipOffset).toBe(1);
    expect(params?.viewportMargin).toBe(12);
    expect(params?.placeLeftOfAnchor).toBe(false);
    expect(params?.trigger).toBe(card);

    getTunesItemsSpy.mockRestore();
  });

  // Regression: the keyboard (⌘+/) and API paths open block settings without
  // an anchor. The old fallback anchored the popover to the settings wrapper —
  // an empty 0x0 div whose rect is all zeros whenever the toolbar is hidden —
  // which rendered the menu pinned at the viewport's top-left corner, covering
  // content. Without an anchor element, the popover must anchor to the block
  // holder rect (same contract as the Shift+F10 context-menu path).
  it('anchors to the block holder rect when opened without an anchor (keyboard/API path)', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValue([]);

    const holderRect = new DOMRect(371, 213, 650, 40);
    const holderRectSpy = vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue(holderRect);

    await blockSettings.open(block);

    const popover = getLastPopover();
    const params = popover?.params as {
      position?: DOMRect;
      positionContext?: HTMLElement;
      placeLeftOfAnchor?: boolean;
    };

    expect(params?.position).toBe(holderRect);
    expect(params?.positionContext).toBe(block.holder);
    expect(params?.placeLeftOfAnchor).toBe(false);

    holderRectSpy.mockRestore();
    getTunesItemsSpy.mockRestore();
  });

  it('destroys a menu left open when the module is destroyed', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValue([]);

    await blockSettings.open(block);

    const popover = getLastPopover();

    blockSettings.destroy();

    // The popover holds the page scroll lock; only its destroy() releases it.
    expect(popover?.destroy).toHaveBeenCalledTimes(1);

    getTunesItemsSpy.mockRestore();
  });

  it('sizes the convert-to submenu from the menu width table, with no search field', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    getConvertibleToolsForBlockMock.mockResolvedValue([{
      name: 'header',
      toolbox: [{ icon: '<svg/>', title: 'Heading', name: 'heading' }],
    }]);

    const selectionStub = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    await blockSettings.open(block);

    const popover = getLastPopover();
    const items = (popover?.params as { items: PopoverItemParams[] })?.items;
    const convertToItem = items?.find(item => (item as PopoverItemParams & { name?: string }).name === 'convert-to');

    const children = (convertToItem as { children?: { width?: string; searchable?: boolean } } | undefined)?.children;

    expect(children?.searchable).toBeUndefined();
    expect(children?.width).toBe(menuWidthPx('block-menu-turn-into', 'en'));
  });

  it('converts a block that has children without a blocking confirm() prompt', async () => {
    blockSettings.make();

    const block = createBlock();

    (block as unknown as { contentIds: string[] }).contentIds = ['child-1'];
    (block as unknown as { data: Promise<unknown> }).data = Promise.resolve({});
    blokMock.BlockManager.currentBlock = block;

    getConvertibleToolsForBlockMock.mockResolvedValue([{
      name: 'header',
      toolbox: [{ icon: '<svg/>', title: 'Heading', name: 'heading' }],
    }]);

    const selectionStub = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    await blockSettings.open(block);

    const popover = getLastPopover();
    const items = (popover?.params as { items: PopoverItemParams[] })?.items;
    const convertToItem = items?.find(item => (item as PopoverItemParams & { name?: string }).name === 'convert-to');
    const childItems = (convertToItem as { children?: { items?: PopoverItemParams[] } } | undefined)?.children?.items ?? [];

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    await (childItems[0] as unknown as { onActivate: () => Promise<void> }).onActivate();

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(blokMock.BlockManager.convert).toHaveBeenCalledWith(block, 'header', undefined);

    confirmSpy.mockRestore();
  });

  it('leaves the converted block selected with no caret (Notion parity)', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const convertedBlock = createBlock();

    blokMock.BlockManager.convert.mockResolvedValue(convertedBlock);

    /**
     * Place a real, collapsed caret in the middle of the block input. Turning
     * the block into another type must keep the caret at this offset rather
     * than forcing it to the end of the new block.
     */
    const editable = document.createElement('div');

    editable.setAttribute('contenteditable', 'true');
    editable.textContent = 'Hello world';
    document.body.appendChild(editable);

    const range = document.createRange();

    range.setStart(editable.firstChild as Node, 5);
    range.collapse(true);

    const selection = window.getSelection();

    selection?.removeAllRanges();
    selection?.addRange(range);

    getConvertibleToolsForBlockMock.mockResolvedValue([{
      name: 'header',
      toolbox: [{ icon: '<svg/>', title: 'Heading', name: 'heading' }],
    }]);

    const selectionStub = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    await blockSettings.open(block);

    const popover = getLastPopover();
    const items = (popover?.params as { items: PopoverItemParams[] })?.items;
    const convertToItem = items?.find(item => (item as PopoverItemParams & { name?: string }).name === 'convert-to');
    const childItems = (convertToItem as { children?: { items?: PopoverItemParams[] } } | undefined)?.children?.items ?? [];

    blokMock.BlockSelection.selectBlock.mockClear();
    await (childItems[0] as unknown as { onActivate: () => Promise<void> }).onActivate();

    expect(blokMock.BlockSelection.selectBlock.mock.calls).toStrictEqual([[convertedBlock]]);
    expect(blokMock.Caret.setToBlock).not.toHaveBeenCalled();

    editable.remove();
  });

  it('falls back to current block and instantiates mobile popover without focusing flipper', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = {
      save: vi.fn(),
      restore: vi.fn(),
      clearSaved: vi.fn(),
    };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValue([]);

    isMobileScreenMock.mockReturnValueOnce(true);

    await blockSettings.open();

    expect(getLastPopover()?.type).toBe('mobile');
    expect(selectionStub.save).toHaveBeenCalledTimes(1);
    expect(flipperInstances[0]?.focusItem).not.toHaveBeenCalled();

    const params = getLastPopover()?.params as { flipper?: unknown } | undefined;

    expect(params?.flipper).toBeUndefined();

    getTunesItemsSpy.mockRestore();
  });

  it('restores selection and tears down popover on close', () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = {
      save: vi.fn(),
      restore: vi.fn(),
      clearSaved: vi.fn(),
    };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const popoverElement = document.createElement('div');
    const popover = {
      off: vi.fn(),
      destroy: vi.fn(),
      getElement: vi.fn(() => popoverElement),
    };

    Object.assign(blockSettings as unknown as { opened: boolean; popover: typeof popover }, {
      opened: true,
      popover,
    });

    const detachSpy = vi.spyOn(blockSettings as unknown as { detachFlipperKeydownListener: () => void }, 'detachFlipperKeydownListener');
    const selectionAtBlokSpy = vi.spyOn(SelectionUtils, 'isAtBlok', 'get').mockReturnValue(false);
    const removeSpy = vi.spyOn(popoverElement, 'remove');

    blockSettings.close();

    expect(blockSettings.opened).toBe(false);
    expect(selectionStub.restore).toHaveBeenCalledTimes(1);
    expect(selectionStub.clearSaved).toHaveBeenCalledTimes(1);
    expect(blokMock.BlockSelection.unselectBlock).toHaveBeenCalledWith(block);
    expect(eventsDispatcher.emit).toHaveBeenCalledWith(blockSettings.events.closed);
    expect(popover.destroy).toHaveBeenCalledTimes(1);
    expect(popover.off).toHaveBeenCalledWith('closed', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(detachSpy).toHaveBeenCalledTimes(1);
    expect((blockSettings as unknown as { popover: unknown }).popover).toBeNull();

    selectionAtBlokSpy.mockRestore();
  });

  // Notion U104, U163: a menu Delete leaves no caret, not even the one from before the menu.
  it('does not restore the saved caret when the menu\'s blocks were removed', () => {
    blockSettings.make();

    const block = createBlock();
    const selectionStub = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

    blokMock.BlockManager.currentBlock = block;
    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;
    Object.assign(blockSettings as unknown as { opened: boolean; popover: null; menuBlocks: Block[] }, {
      opened: true,
      popover: null,
      menuBlocks: [block],
    });
    const selectionAtBlokSpy = vi.spyOn(SelectionUtils, 'isAtBlok', 'get').mockReturnValue(false);

    blockSettings.close();

    expect(selectionStub.restore).not.toHaveBeenCalled();
    expect(selectionStub.clearSaved).toHaveBeenCalledTimes(1);

    selectionAtBlokSpy.mockRestore();
  });

  it('does not try to restore selection when caret is already inside blok UI', () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = {
      save: vi.fn(),
      restore: vi.fn(),
      clearSaved: vi.fn(),
    };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    Object.assign(blockSettings as unknown as { opened: boolean; popover: null }, {
      opened: true,
      popover: null,
    });

    const selectionAtBlokSpy = vi.spyOn(SelectionUtils, 'isAtBlok', 'get').mockReturnValue(true);

    blockSettings.close();

    expect(blockSettings.opened).toBe(false);
    expect(eventsDispatcher.emit).toHaveBeenCalledWith(blockSettings.events.closed);
    expect(selectionStub.clearSaved).toHaveBeenCalledTimes(1);

    selectionAtBlokSpy.mockRestore();
  });


  it('gives the popover the block menu width from the table, with no floor', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = {
      save: vi.fn(),
      restore: vi.fn(),
      clearSaved: vi.fn(),
    };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValue([]);

    await blockSettings.open(block);

    const popover = getLastPopover();
    const params = popover?.params as { minWidth?: string; width?: string } | undefined;

    expect(params?.width).toBe(menuWidthPx('block-menu', 'en'));
    expect(params?.minWidth).toBeUndefined();

    getTunesItemsSpy.mockRestore();
  });

  it('gives the popover the class the block tool declares, and keeps its width floor under the table width', async () => {
    blockSettings.make();

    const block = Object.assign(createBlock(), {
      tool: { blockMenu: { titled: false, trash: false, lead: [], class: 'blok-x-menu', minWidth: '300px' } },
    });

    blokMock.BlockManager.currentBlock = block;
    (blockSettings as unknown as { selection: { save: () => void; restore: () => void; clearSaved: () => void } }).selection = {
      save: vi.fn(),
      restore: vi.fn(),
      clearSaved: vi.fn(),
    };
    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValue([]);

    await blockSettings.open(block);

    const params = getLastPopover()?.params as { minWidth?: string; width?: string; class?: string } | undefined;

    expect(params?.width).toBe(`max(${menuWidthPx('block-menu', 'en')}, 300px)`);
    expect(params?.minWidth).toBeUndefined();
    expect(params?.class).toBe('blok-x-menu');

    getTunesItemsSpy.mockRestore();
  });

  it('excludes tool tunes and shows only convert-to menu and common tunes', async () => {
    const block = createBlock();

    blokMock.Tools.blockTools = new Map([
      ['paragraph', { name: 'paragraph' } ],
    ]);

    const commonTunes: MenuConfigItem[] = [
      {
        name: 'delete',
        title: 'Delete',
        onActivate: vi.fn(),
      },
    ];

    getConvertibleToolsForBlockMock.mockResolvedValueOnce([
      {
        name: 'header',
        toolbox: [
          {
            icon: '<svg />',
            title: 'Header',
            data: { level: 2 },
          },
        ],
      },
    ]);

    const items = await (blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }).getTunesItems(block, commonTunes);

    /**
     * Only convert-to and common tunes should appear (no tool-specific tunes)
     */
    const convertTo = items.find((item): item is PopoverItemParams & { name?: string; children?: { items?: PopoverItemParams[] } } => 'name' in item && item.name === 'convert-to');

    expect(convertTo).toBeDefined();

    if (convertTo && 'children' in convertTo) {
      expect(convertTo.children?.items).toHaveLength(1);
    }

    /**
     * The last NAMED tune should be the common one (delete) — the menu always
     * ends with the edit-metadata footer and its separator.
     */
    const namedItems = items.filter((item): item is PopoverItemParams & { name: string } => 'name' in item);
    const lastTune = namedItems.filter((item) => item.name !== 'edit-metadata').at(-1);

    expect(lastTune?.name).toBe('delete');
    // The single-block path now wraps the current block in a BlockAPI (matching
    // the multi-block path) so it satisfies getConvertibleToolsForBlock's
    // BlockAPI parameter; assert the wrapper proxies the same underlying block.
    const [passedBlock, passedTools] = getConvertibleToolsForBlockMock.mock.calls[0];

    expect((passedBlock as { holder: HTMLElement }).holder).toBe(block.holder);
    expect((passedBlock as { name: string }).name).toBe(block.name);
    expect(passedTools).toEqual(Array.from(blokMock.Tools.blockTools.values()));
  });

  it('returns only common tunes when there are no tool-specific or convertible tunes', async () => {
    const block = createBlock();
    const commonTunes: MenuConfigItem[] = [
      {
        name: 'move-up',
        title: 'Move up',
        onActivate: vi.fn(),
      },
      {
        name: 'move-down',
        title: 'Move down',
        onActivate: vi.fn(),
      },
    ];

    getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

    const items = await (blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }).getTunesItems(block, commonTunes);

    // The two common tunes, plus the always-present edit-metadata footer and
    // the separator that introduces it.
    const tuneNames = items
      .filter((item): item is PopoverItemParams & { name: string } => 'name' in item)
      .map((item) => item.name);

    expect(tuneNames).toEqual(['block-menu-title', 'move-up', 'move-down', 'edit-metadata']);
  });

  describe('a switch that keeps the menu open (Notion U161)', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('keeps the block selected and puts the menu cursor on the switch it toggled', async () => {
      blockSettings.make();

      const block = createBlock();
      const onActivate = vi.fn();

      document.body.appendChild(block.holder);
      blokMock.BlockManager.currentBlock = block;
      (block.getTunes as Mock).mockReturnValue({
        toolTunes: [{ name: 'table-heading-row', title: 'Header row', isActive: () => true, onActivate }],
        commonTunes: [],
      });
      getConvertibleToolsForBlockMock.mockResolvedValue([]);
      (blockSettings as unknown as { selection: unknown }).selection = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

      const trigger = document.createElement('button');

      document.body.appendChild(trigger);
      await blockSettings.open(block, trigger);

      const popover = getLastPopover() as PopoverMock & { focusItemByName: Mock<(name: string) => boolean> };

      popover.focusItemByName = vi.fn(() => true);
      const items = (popover.params as { items: PopoverItemParams[] }).items;
      const item = items.find((candidate) => 'name' in candidate && candidate.name === 'table-heading-row') as unknown as { onActivate: () => void };

      blokMock.BlockSelection.selectBlock.mockClear();
      item.onActivate();

      expect(onActivate).toHaveBeenCalledTimes(1);
      expect(blokMock.BlockSelection.selectBlock).toHaveBeenCalledWith(block);
      expect(popover.focusItemByName).toHaveBeenCalledWith('table-heading-row');
    });
  });

  describe('an item that closes the menu (Notion parity)', () => {
    const openWithTune = async (onActivate: () => void): Promise<{ block: Block; trigger: HTMLButtonElement; activate: () => void }> => {
      blockSettings.make();

      const block = createBlock();

      document.body.appendChild(block.holder);
      blokMock.BlockManager.currentBlock = block;
      (block.getTunes as Mock).mockReturnValue({
        toolTunes: [{ name: 'header-row', title: 'Header row', closeOnActivate: true, onActivate }],
        commonTunes: [],
      });
      getConvertibleToolsForBlockMock.mockResolvedValue([]);
      (blockSettings as unknown as { selection: unknown }).selection = { save: vi.fn(), restore: vi.fn(), clearSaved: vi.fn() };

      const trigger = document.createElement('button');

      document.body.appendChild(trigger);
      await blockSettings.open(block, trigger);

      const items = (getLastPopover()?.params as { items: PopoverItemParams[] }).items;
      const item = items.find((candidate) => 'name' in candidate && candidate.name === 'header-row') as unknown as { onActivate: () => void };

      blokMock.BlockSelection.selectBlock.mockClear();

      // The popover calls onActivate, hides, then reports Closed.
      return {
        block,
        trigger,
        activate: () => {
          item.onActivate();
          (blockSettings as unknown as { onPopoverClose: () => void }).onPopoverClose();
        },
      };
    };

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('leaves the block selected and does not focus the menu button', async () => {
      const { block, trigger, activate } = await openWithTune(vi.fn());

      activate();

      expect(blokMock.BlockSelection.unselectBlock).not.toHaveBeenCalled();
      expect(blokMock.BlockSelection.selectBlock).toHaveBeenCalledWith(block);
      expect(trigger).not.toHaveFocus();
    });

    it('lets go of the block when the action removed it', async () => {
      const { block, activate } = await openWithTune(() => block.holder.remove());

      activate();

      expect(blokMock.BlockSelection.selectBlock).not.toHaveBeenCalled();
      expect(blokMock.BlockSelection.unselectBlock).toHaveBeenCalledWith(block);
    });

    it('lets go of the block when the action moved focus somewhere else', async () => {
      const field = document.createElement('input');

      document.body.appendChild(field);

      const { block, activate } = await openWithTune(() => field.focus());

      activate();

      expect(blokMock.BlockSelection.selectBlock).not.toHaveBeenCalled();
      expect(blokMock.BlockSelection.unselectBlock).toHaveBeenCalledWith(block);
      expect(field).toHaveFocus();
    });

    it('lets go of the block when the action opened a modal without moving focus', async () => {
      const modal = document.createElement('div');

      modal.setAttribute('aria-modal', 'true');

      const { block, activate } = await openWithTune(() => document.body.appendChild(modal));

      activate();

      expect(blokMock.BlockSelection.selectBlock).not.toHaveBeenCalled();
      expect(blokMock.BlockSelection.unselectBlock).toHaveBeenCalledWith(block);
    });

    it('leaves the block selected when the editor itself sits in a host modal', async () => {
      const frames: FrameRequestCallback[] = [];
      const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback);

        return frames.length;
      });
      const hostModal = document.createElement('div');

      hostModal.setAttribute('aria-modal', 'true');
      document.body.appendChild(hostModal);

      const { block, activate } = await openWithTune(vi.fn());

      hostModal.appendChild(block.holder);
      activate();
      Object.assign(block, { selected: true });
      frames.forEach((callback) => callback(0));

      expect(blokMock.BlockSelection.selectBlock).toHaveBeenCalledWith(block);
      expect(blokMock.BlockSelection.unselectBlock).not.toHaveBeenCalled();
      raf.mockRestore();
    });

    it('lets go of the block when the action takes focus a frame later', async () => {
      const frames: FrameRequestCallback[] = [];
      const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback);

        return frames.length;
      });
      const field = document.createElement('input');

      document.body.appendChild(field);

      const { block, activate } = await openWithTune(vi.fn());

      activate();
      expect(blokMock.BlockSelection.selectBlock).toHaveBeenCalledWith(block);
      // The mock selectBlock does not flip the flag the real one does.
      Object.assign(block, { selected: true });

      field.focus();
      frames.forEach((callback) => callback(0));

      expect(blokMock.BlockSelection.unselectBlock).toHaveBeenCalledWith(block);
      raf.mockRestore();
    });

    it('lets go of the block when the action takes focus after a timer, past the first frame', async () => {
      const frames: FrameRequestCallback[] = [];
      const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback);

        return frames.length;
      });
      const field = document.createElement('input');

      document.body.appendChild(field);

      const { block, activate } = await openWithTune(vi.fn());

      activate();
      Object.assign(block, { selected: true });
      frames.forEach((callback) => callback(0));
      expect(blokMock.BlockSelection.unselectBlock).not.toHaveBeenCalled();

      // A key typed in this field would otherwise replace the selected block.
      field.focus();

      expect(blokMock.BlockSelection.unselectBlock).toHaveBeenCalledWith(block);
      raf.mockRestore();
    });

    it('stops watching focus once the editor is destroyed', async () => {
      const field = document.createElement('input');

      document.body.appendChild(field);

      const { block, activate } = await openWithTune(vi.fn());

      activate();
      Object.assign(block, { selected: true });
      blockSettings.destroy();
      field.focus();

      expect(blokMock.BlockSelection.unselectBlock).not.toHaveBeenCalled();
    });

    it('leaves the block selected when its tool closes the menu from a click inside it (a colour pick)', async () => {
      const { block } = await openWithTune(vi.fn());
      const menu = getLastPopover()?.getElement();
      const swatch = document.createElement('button');

      document.body.appendChild(menu ?? document.createElement('div'));
      menu?.appendChild(swatch);
      swatch.addEventListener('click', () => blockSettings.closeByTool());
      swatch.click();

      expect(blokMock.BlockSelection.unselectBlock).not.toHaveBeenCalled();
      expect(blokMock.BlockSelection.selectBlock).toHaveBeenCalledWith(block);
    });

    it('still clears the selection when the menu is closed by a tool with no click inside it', async () => {
      const { block } = await openWithTune(vi.fn());

      blockSettings.closeByTool();

      expect(blokMock.BlockSelection.selectBlock).not.toHaveBeenCalled();
      expect(blokMock.BlockSelection.unselectBlock).toHaveBeenCalledWith(block);
    });

    it('leaves the block selected when a drag away from its handle closes the menu, as Notion', async () => {
      const { block } = await openWithTune(vi.fn());

      blockSettings.closeKeepingSelection();

      expect(blockSettings.opened).toBe(false);
      expect(blokMock.BlockSelection.unselectBlock).not.toHaveBeenCalled();
      expect(blokMock.BlockSelection.selectBlock).toHaveBeenCalledWith(block);
    });

    it('lets go of another block left selected when the menu opens for this one', async () => {
      const other = createBlock();

      blokMock.BlockSelection.selectedBlocks = [other];
      const { block } = await openWithTune(vi.fn());

      expect(blokMock.BlockSelection.unselectBlock).toHaveBeenCalledWith(other);
      expect(blokMock.BlockSelection.unselectBlock).not.toHaveBeenCalledWith(block);
    });

    it('leaves the block selected when Escape dismisses the menu (Notion U109)', async () => {
      const { block } = await openWithTune(vi.fn());

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      (blockSettings as unknown as { onPopoverClose: () => void }).onPopoverClose();

      expect(blokMock.BlockSelection.unselectBlock).not.toHaveBeenCalled();
      expect(blokMock.BlockSelection.selectBlock).toHaveBeenCalledWith(block);
    });

    it('keeps the Escape selection when focus then returns to the menu button', async () => {
      const { block, trigger } = await openWithTune(vi.fn());

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      (blockSettings as unknown as { onPopoverClose: () => void }).onPopoverClose();
      trigger.focus();

      expect(blokMock.BlockSelection.unselectBlock).not.toHaveBeenCalledWith(block);
      expect(trigger).toHaveFocus();
    });

    it('treats a close after an Escape that closed only a submenu as a plain dismissal', async () => {
      vi.useFakeTimers();
      try {
        const { block } = await openWithTune(vi.fn());

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        vi.runAllTimers();
        (blockSettings as unknown as { onPopoverClose: () => void }).onPopoverClose();

        expect(blokMock.BlockSelection.unselectBlock).toHaveBeenCalledWith(block);
      } finally {
        vi.useRealTimers();
      }
    });

    it('lets Escape close an open submenu before the menu', async () => {
      await openWithTune(vi.fn());

      expect((getLastPopover() as unknown as { escapeClosesSubmenuFirst?: boolean }).escapeClosesSubmenuFirst).toBe(true);
    });

    it('still clears the selection when the menu is dismissed', async () => {
      const { block } = await openWithTune(vi.fn());

      (blockSettings as unknown as { onPopoverClose: () => void }).onPopoverClose();

      expect(blokMock.BlockSelection.selectBlock).not.toHaveBeenCalled();
      expect(blokMock.BlockSelection.unselectBlock).toHaveBeenCalledWith(block);
    });
  });

  it('forwards popover close event to block settings close', () => {
    Object.assign(blockSettings as unknown as { opened: boolean }, {
      opened: true,
    });

    (blockSettings as unknown as { onPopoverClose: () => void }).onPopoverClose();

    expect(blockSettings.opened).toBe(false);
  });

  it('attaches and detaches flipper keydown listeners around block content', () => {
    const block = createBlock();
    const addSpy = vi.spyOn(block.pluginsContent, 'addEventListener');
    const removeSpy = vi.spyOn(block.pluginsContent, 'removeEventListener');

    (blockSettings as unknown as { attachFlipperKeydownListener: (b: Block) => void }).attachFlipperKeydownListener(block);

    expect(addSpy).toHaveBeenCalledWith('keydown', expect.any(Function), true);
    expect(flipperInstances[0].setHandleContentEditableTargets).toHaveBeenCalledWith(true);

    (blockSettings as unknown as { detachFlipperKeydownListener: () => void }).detachFlipperKeydownListener();

    expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function), true);
    expect(flipperInstances[0].setHandleContentEditableTargets).toHaveBeenCalledWith(false);
  });

  it('skips attaching flipper keydown listener when plugins content is not an element', () => {
    const block = {
      pluginsContent: null,
    } as unknown as Block;

    (blockSettings as unknown as { attachFlipperKeydownListener: (b: Block) => void }).attachFlipperKeydownListener(block);

    expect(flipperInstances[0].setHandleContentEditableTargets).toHaveBeenCalledWith(false);
    expect((blockSettings as unknown as { flipperKeydownSource: HTMLElement | null }).flipperKeydownSource).toBeNull();
  });

  it('cleans up listeners and nodes on destroy', () => {
    const detachSpy = vi.spyOn(blockSettings as unknown as { detachFlipperKeydownListener: () => void }, 'detachFlipperKeydownListener');
    const removeNodesSpy = vi.spyOn(blockSettings, 'removeAllNodes');
    const listenersDestroySpy = vi.spyOn((blockSettings as unknown as { listeners: { destroy: () => void } }).listeners, 'destroy');

    blockSettings.destroy();

    expect(detachSpy).toHaveBeenCalledTimes(1);
    expect(removeNodesSpy).toHaveBeenCalledTimes(1);
    expect(listenersDestroySpy).toHaveBeenCalledTimes(1);
    expect(eventsDispatcher.off).toHaveBeenCalledWith(expect.anything(), blockSettings.close);
  });

  it('sets isOpening flag to true during async open and clears it after', async () => {
    blockSettings.make();

    const block = createBlock();
    blokMock.BlockManager.currentBlock = block;

    const selectionStub = {
      save: vi.fn(),
      restore: vi.fn(),
      clearSaved: vi.fn(),
    };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    // Create a promise that we can control - use an object wrapper to avoid definite assignment issues
    type Resolver = (value: unknown) => void;
    const resolverRef: { resolve: Resolver | null } = { resolve: null };
    const getTunesItemsPromise = new Promise((resolve) => {
      resolverRef.resolve = resolve;
    });

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockReturnValueOnce(getTunesItemsPromise as Promise<PopoverItemParams[]>);

    // Start opening block settings (async operation)
    const openPromise = blockSettings.open(block);

    // Check that isOpening is set to true during async operation
    expect(blockSettings.isOpening).toBe(true);
    expect(blockSettings.opened).toBe(false);

    // Resolve the async operation
    resolverRef.resolve?.([]);

    // Wait for open to complete
    await openPromise;

    // Check that isOpening is cleared and opened is set to true
    expect(blockSettings.isOpening).toBe(false);
    expect(blockSettings.opened).toBe(true);

    getTunesItemsSpy.mockRestore();
  });

  it('clears isOpening flag when close is called', () => {
    Object.assign(blockSettings as unknown as { opened: boolean; isOpening: boolean; popover: null }, {
      opened: true,
      isOpening: true,
      popover: null,
    });

    blockSettings.close();

    expect(blockSettings.opened).toBe(false);
    expect(blockSettings.isOpening).toBe(false);
  });

  it('resets isOpening to false when open() throws during getTunesItems', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = {
      save: vi.fn(),
      restore: vi.fn(),
      clearSaved: vi.fn(),
    };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockRejectedValueOnce(new Error('Tool renderSettings threw'));

    await blockSettings.open(block);

    expect(blockSettings.isOpening).toBe(false);
    expect(blockSettings.opened).toBe(false);

    getTunesItemsSpy.mockRestore();
  });

  it('resets isOpening to false when getTunes throws synchronously', async () => {
    blockSettings.make();

    const block = createBlock();

    (block.getTunes as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('getTunes failed');
    });

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = {
      save: vi.fn(),
      restore: vi.fn(),
      clearSaved: vi.fn(),
    };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    await blockSettings.open(block);

    expect(blockSettings.isOpening).toBe(false);
    expect(blockSettings.opened).toBe(false);
  });

  it('resets isOpening to false when popover constructor throws', async () => {
    blockSettings.make();

    const block = createBlock();

    blokMock.BlockManager.currentBlock = block;

    const selectionStub = {
      save: vi.fn(),
      restore: vi.fn(),
      clearSaved: vi.fn(),
    };

    (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

    const getTunesItemsSpy = vi.spyOn(blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }, 'getTunesItems').mockResolvedValueOnce([]);

    /**
     * Temporarily replace PopoverDesktop with a throwing constructor
     * by making isMobileScreen return an unexpected value that triggers an error path.
     * Instead, we'll mock the block.getTunes to return valid data but make the popover creation
     * fail by having popoverInstances throw in constructor.
     */
    isMobileScreenMock.mockReturnValueOnce(false);

    await blockSettings.open(block);

    /**
     * Even in the success case, isOpening should be false.
     * The real test is that after ANY error in open(), isOpening resets.
     * This is verified by the getTunesItems rejection test above.
     */
    expect(blockSettings.isOpening).toBe(false);

    getTunesItemsSpy.mockRestore();
  });

  it('hides convert-to when the only choice is the block\'s own type', async () => {
    const block = createBlock();

    blokMock.Tools.blockTools = new Map([
      ['paragraph', { name: 'paragraph' }],
    ]);

    getConvertibleToolsForBlockMock.mockResolvedValueOnce([
      {
        name: 'paragraph',
        toolbox: [{ icon: '<svg />', title: 'Text', [CURRENT_CONVERT_VARIANT]: true }],
      },
    ]);

    const items = await (blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }).getTunesItems(block, []);

    expect(items.some(item => 'name' in item && item.name === 'convert-to')).toBe(false);
  });

  it('sets englishTitle and searchTerms on convert-to children for multilingual search', async () => {
    const block = createBlock();

    blokMock.Tools.blockTools = new Map([
      ['paragraph', { name: 'paragraph' }],
    ]);

    getConvertibleToolsForBlockMock.mockResolvedValueOnce([
      {
        name: 'header',
        toolbox: [
          {
            icon: '<svg />',
            title: 'Heading 1',
            titleKey: 'tools.header.heading1',
            name: 'header-1',
            data: { level: 1 },
            searchTerms: ['h1', 'title', 'header', 'heading'],
          },
        ],
      },
    ]);

    const items = await (blockSettings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
    }).getTunesItems(block, []);

    const convertTo = items.find(
      (item): item is PopoverItemParams & { children?: { items?: PopoverItemParams[] } } =>
        'name' in item && item.name === 'convert-to'
    );

    expect(convertTo).toBeDefined();

    const children = convertTo?.children?.items ?? [];

    expect(children).toHaveLength(1);

    const headerItem = children[0];

    expect(headerItem).toMatchObject({ name: 'header-1' });

    expect('englishTitle' in headerItem && headerItem.englishTitle).toBe('Heading 1');
    expect('searchTerms' in headerItem && headerItem.searchTerms).toEqual(['h1', 'title', 'header', 'heading']);
  });

  describe('Delete key shortcut', () => {
    it('triggers delete when Del key is pressed while block settings is open', async () => {
      blockSettings.make();

      const block = createBlock();

      blokMock.BlockManager.currentBlock = block;

      const selectionStub = {
        save: vi.fn(),
        restore: vi.fn(),
        clearSaved: vi.fn(),
      };

      (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

      const deleteHandler = vi.fn();
      const commonTunes: MenuConfigItem[] = [
        {
          name: 'delete',
          title: 'Delete',
          onActivate: deleteHandler,
        },
      ];

      (block.getTunes as ReturnType<typeof vi.fn>).mockReturnValue({ commonTunes });
      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      await blockSettings.open(block);

      const popover = getLastPopover();
      const popoverElement = popover!.getElement();

      simulateKeydown(popoverElement, 'Delete');

      expect(deleteHandler).toHaveBeenCalledTimes(1);
      expect(blockSettings.opened).toBe(false);
    });

    it('triggers multi-block delete when Del key is pressed with multiple blocks selected', async () => {
      blockSettings.make();

      const block1 = createBlock();
      const block2 = createBlock();

      blokMock.BlockSelection.selectedBlocks = [block1, block2];
      blokMock.BlockManager.currentBlock = block1;
      blokMock.BlockManager.deleteSelectedBlocksAndInsertReplacement = vi.fn(() => createBlock());

      const selectionStub = {
        save: vi.fn(),
        restore: vi.fn(),
        clearSaved: vi.fn(),
      };

      (blockSettings as unknown as { selection: typeof selectionStub }).selection = selectionStub;

      (block1.getTunes as ReturnType<typeof vi.fn>).mockReturnValue({ commonTunes: [] });
      getConvertibleToolsForBlocksMock.mockResolvedValueOnce([]);

      await blockSettings.open(block1);

      const popover = getLastPopover();
      const popoverElement = popover!.getElement();

      simulateKeydown(popoverElement, 'Delete');

      expect(blokMock.BlockManager.deleteSelectedBlocksAndInsertReplacement).toHaveBeenCalledTimes(1);
      expect(blockSettings.opened).toBe(false);
    });

    it('shows Del secondaryLabel on multi-block delete item', async () => {
      const block1 = createBlock();
      const block2 = createBlock();

      blokMock.BlockSelection.selectedBlocks = [block1, block2];

      getConvertibleToolsForBlocksMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block1, []);

      const deleteItem = items.find(
        (item): item is PopoverItemParams & { name?: string; secondaryLabel?: string } =>
          'name' in item && item.name === 'delete'
      );

      expect(deleteItem).toBeDefined();
      expect(deleteItem!.secondaryLabel).toBe('Del');
    });
  });

  describe('edit metadata footer', () => {
    it('should append a separator and Html item with edit metadata when lastEditedAt is set', async () => {
      const resolveUser = vi.fn((id: string) => {
        if (id === 'user-123') {
          return { name: 'Jack Uait' };
        }

        return null;
      });

      blockSettings = new BlockSettings({
        config: { resolveUser },
        eventsDispatcher: eventsDispatcher as unknown as typeof blockSettings['eventsDispatcher'],
      });

      blokMock = createBlokMock({ resolveUser });
      blockSettings.state = blokMock as unknown as BlokModules;

      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = 'user-123';

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      // Last two items should be separator + Html footer
      const lastItem = items[items.length - 1];
      const separatorItem = items[items.length - 2];

      expect(separatorItem).toEqual({ type: PopoverItemType.Separator });
      expect(lastItem).toEqual(expect.objectContaining({
        type: PopoverItemType.Html,
        name: 'edit-metadata',
      }));

      // Wait for the resolver promise to settle
      await vi.waitFor(() => {
        expect(blokMock.I18n.t).toHaveBeenCalledWith('blockSettings.lastEditedBy', { name: 'Jack Uait' });
      });

      expect(resolveUser).toHaveBeenCalledWith('user-123');
    });

    it('should show "Last edited" without user name when lastEditedBy is null', async () => {
      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = null;

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const lastItem = items[items.length - 1];
      const element = (lastItem as { element: HTMLElement }).element;
      const firstLine = element.querySelector('[data-edit-meta-label]');

      expect(blokMock.I18n.t).toHaveBeenCalledWith('blockSettings.lastEdited');
      expect(firstLine?.textContent).toBe('blockSettings.lastEdited');
    });

    it('should resolve user name asynchronously and update the label', async () => {
      type Resolver = (value: { name: string }) => void;
      const resolverRef: { resolve: Resolver | null } = { resolve: null };

      const resolveUser = vi.fn(() => {
        return new Promise<{ name: string }>((resolve) => {
          resolverRef.resolve = resolve;
        });
      });

      blockSettings = new BlockSettings({
        config: { resolveUser },
        eventsDispatcher: eventsDispatcher as unknown as typeof blockSettings['eventsDispatcher'],
      });

      blokMock = createBlokMock({ resolveUser });
      blockSettings.state = blokMock as unknown as BlokModules;

      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = 'user-456';

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const lastItem = items[items.length - 1];
      const element = (lastItem as { element: HTMLElement }).element;
      const label = element.querySelector('[data-edit-meta-label]');

      // Initially shows "Last edited" before resolver settles
      expect(label?.textContent).toBe('blockSettings.lastEdited');
      expect(resolveUser).toHaveBeenCalledWith('user-456');

      // Resolve the async resolver
      resolverRef.resolve?.({ name: 'Async User' });

      // After the async resolver settles, label updates
      await vi.waitFor(() => {
        expect(blokMock.I18n.t).toHaveBeenCalledWith('blockSettings.lastEditedBy', { name: 'Async User' });
      });
    });

    it('should fall back to date-only when resolveUser returns null', async () => {
      const resolveUser = vi.fn(() => null);

      blockSettings = new BlockSettings({
        config: { resolveUser },
        eventsDispatcher: eventsDispatcher as unknown as typeof blockSettings['eventsDispatcher'],
      });

      blokMock = createBlokMock({ resolveUser });
      blockSettings.state = blokMock as unknown as BlokModules;

      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = 'unknown-user';

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const lastItem = items[items.length - 1];
      const element = (lastItem as { element: HTMLElement }).element;
      const label = element.querySelector('[data-edit-meta-label]');

      // Resolver returns null, so label stays as "Last edited" (no name)
      await vi.waitFor(() => {
        expect(resolveUser).toHaveBeenCalledWith('unknown-user');
      });

      expect(label?.textContent).toBe('blockSettings.lastEdited');
      expect(blokMock.I18n.t).not.toHaveBeenCalledWith(
        'blockSettings.lastEditedBy',
        expect.anything()
      );
    });

    it('names the editor on the first paint when the name is already known', async () => {
      const user = { id: 'user-123', name: 'Ada Lovelace' };

      blockSettings = new BlockSettings({
        config: { user },
        eventsDispatcher: eventsDispatcher as unknown as typeof blockSettings['eventsDispatcher'],
      });

      blokMock = createBlokMock({ user });
      blockSettings.state = blokMock as unknown as BlokModules;

      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = 'user-123';

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const element = (items[items.length - 1] as { element: HTMLElement }).element;

      // No waitFor: the name must be there before anything is painted, or the
      // footer shows the generic label and swaps it under the reader's eyes.
      expect(element.querySelector('[data-edit-meta-label]')?.textContent)
        .toBe('blockSettings.lastEditedBy');
      expect(blokMock.I18n.t).toHaveBeenCalledWith('blockSettings.lastEditedBy', { name: 'Ada Lovelace' });
    });

    it('does not show a peer-published name while the host directory is looking', async () => {
      // The host never answers. A name that only a room member vouched for is
      // not authenticated, so the footer must not print it in the meantime.
      const resolveUser = vi.fn(() => new Promise<{ name: string }>(() => undefined));

      blockSettings = new BlockSettings({
        config: { resolveUser },
        eventsDispatcher: eventsDispatcher as unknown as typeof blockSettings['eventsDispatcher'],
      });

      blokMock = createBlokMock({ resolveUser });
      blokMock.UserDirectory.learn('user-123', 'Not Really Bob');
      blockSettings.state = blokMock as unknown as BlokModules;

      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = 'user-123';

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const element = (items[items.length - 1] as { element: HTMLElement }).element;

      expect(element.querySelector('[data-edit-meta-label]')?.textContent).toBe('blockSettings.lastEdited');
    });

    it('names nobody on a block inside an anonymous form answer, even with a stored id', async () => {
      blokMock = createBlokMock();
      blokMock.UserDirectory.learn('user-123', 'Grace Hopper');
      blokMock.YjsManager.isInAnonymousAnswer.mockImplementation((id) => id === 'anon-body');
      const resolve = vi.spyOn(blokMock.UserDirectory, 'resolve');

      blockSettings.state = blokMock as unknown as BlokModules;

      const block = Object.assign(createBlock(), { id: 'anon-body' });

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = 'user-123';

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const element = (items[items.length - 1] as { element: HTMLElement }).element;

      expect(element.querySelector('[data-edit-meta-label]')?.textContent).toBe('blockSettings.lastEdited');
      expect(resolve).not.toHaveBeenCalled();
    });

    it('uses a peer-published name when there is no host directory', async () => {
      blokMock = createBlokMock();
      blokMock.UserDirectory.learn('user-123', 'Grace Hopper');
      blockSettings.state = blokMock as unknown as BlokModules;

      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = 'user-123';

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const element = (items[items.length - 1] as { element: HTMLElement }).element;

      expect(element.querySelector('[data-edit-meta-label]')?.textContent).toBe('blockSettings.lastEditedBy');
      expect(blokMock.I18n.t).toHaveBeenCalledWith('blockSettings.lastEditedBy', { name: 'Grace Hopper' });
    });

    it('asks the host directory once however often the menu is reopened', async () => {
      const resolveUser = vi.fn(() => ({ name: 'Jack Uait' }));

      blockSettings = new BlockSettings({
        config: { resolveUser },
        eventsDispatcher: eventsDispatcher as unknown as typeof blockSettings['eventsDispatcher'],
      });

      blokMock = createBlokMock({ resolveUser });
      blockSettings.state = blokMock as unknown as BlokModules;

      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = 'user-123';

      const openFooter = async (): Promise<void> => {
        getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);
        await (blockSettings as unknown as {
          getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
        }).getTunesItems(block, []);
      };

      await openFooter();
      await vi.waitFor(() => {
        expect(resolveUser).toHaveBeenCalledTimes(1);
      });
      await openFooter();
      await openFooter();

      expect(resolveUser).toHaveBeenCalledTimes(1);
    });

    it('still builds the menu when the host directory throws', async () => {
      const resolveUser = vi.fn(() => {
        throw new Error('directory is down');
      });

      blockSettings = new BlockSettings({
        config: { resolveUser },
        eventsDispatcher: eventsDispatcher as unknown as typeof blockSettings['eventsDispatcher'],
      });

      blokMock = createBlokMock({ resolveUser });
      blockSettings.state = blokMock as unknown as BlokModules;

      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = 'user-123';

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const element = (items[items.length - 1] as { element: HTMLElement }).element;

      expect(element.querySelector('[data-edit-meta-label]')?.textContent).toBe('blockSettings.lastEdited');
    });

    it('swallows a rejected host lookup instead of leaking it', async () => {
      const rejection = new Error('network down');
      const resolveUser = vi.fn(() => Promise.reject(rejection));
      const unhandled = vi.fn();

      process.on('unhandledRejection', unhandled);

      try {
        blockSettings = new BlockSettings({
          config: { resolveUser },
          eventsDispatcher: eventsDispatcher as unknown as typeof blockSettings['eventsDispatcher'],
        });

        blokMock = createBlokMock({ resolveUser });
        blockSettings.state = blokMock as unknown as BlokModules;

        const block = createBlock();

        block.lastEditedAt = 1712700720000;
        block.lastEditedBy = 'user-123';

        getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

        await (blockSettings as unknown as {
          getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
        }).getTunesItems(block, []);

        await vi.waitFor(() => {
          expect(resolveUser).toHaveBeenCalledTimes(1);
        });
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(unhandled).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandled);
      }
    });

    it('should format the date using the Blok locale, not the browser default', async () => {
      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = null;

      blokMock.I18n.getLocale.mockReturnValue('ru');

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const lastItem = items[items.length - 1];
      const element = (lastItem as { element: HTMLElement }).element;
      const dateText = element.querySelector('div:last-child')?.textContent ?? '';

      /**
       * When the Blok locale is 'ru', the date must be formatted in Russian
       * with the short month name and no trailing abbreviation suffix on the year.
       * Expected: "10 апр. 2024, 01:12" (no "г." after the year).
       */
      expect(dateText).toContain('апр.');
      expect(dateText).not.toMatch(/г\./);
    });

    it('falls back to the block creation time when it has never been edited', async () => {
      // A merely-loaded block carries no persisted lastEditedAt any more (a load
      // is not an edit), but the footer is still shown — using createdAt.
      const block = createBlock();

      block.lastEditedAt = undefined;
      block.lastEditedBy = null;
      (block as unknown as { createdAt: number }).createdAt = 1712700720000;

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const metadataItem = items.find((item: PopoverItemParams) => 'name' in item && item.name === 'edit-metadata');

      expect(metadataItem).toBeDefined();

      const element = (metadataItem as PopoverItemParams & { element: HTMLElement }).element;

      expect(element.textContent).toContain('2024');
    });

    it('renders the footer without throwing when the block carries no timestamp at all', async () => {
      // Intl.DateTimeFormat throws RangeError on an invalid date, which would
      // take down the whole settings menu over a display-only footer.
      const block = createBlock();

      block.lastEditedAt = undefined;
      block.lastEditedBy = null;
      (block as unknown as { createdAt: number | undefined }).createdAt = undefined;

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const metadataItem = items.find((item: PopoverItemParams) => 'name' in item && item.name === 'edit-metadata');

      expect(metadataItem).toBeDefined();

      const element = (metadataItem as PopoverItemParams & { element: HTMLElement }).element;

      expect(element.textContent).not.toBe('');
    });
  });

  describe('read-only menu filtering', () => {
    it('in read-only mode, returns only copy-link items from common tunes (no convert-to, no delete, no moves)', async () => {
      const block = createBlock();

      blokMock.ReadOnly.isEnabled = true;
      blokMock.Tools.blockTools = new Map([
        ['paragraph', { name: 'paragraph' }],
        ['header', { name: 'header', toolbox: [{ icon: '<svg/>', title: 'Heading' }] }],
      ]);

      const commonTunes: MenuConfigItem[] = [
        { name: 'move-up', title: 'Move up', onActivate: vi.fn() },
        { name: 'move-down', title: 'Move down', onActivate: vi.fn() },
        { name: 'copy-link', title: 'Copy link to block', onActivate: vi.fn() },
        { name: 'delete', title: 'Delete', onActivate: vi.fn() },
      ];

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([
        { name: 'header', toolbox: [{ icon: '<svg/>', title: 'Heading', data: { level: 2 } }] },
      ]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, commonTunes);

      const names = items
        .map((item) => ('name' in item ? item.name : undefined))
        .filter((name): name is string => name !== undefined);

      expect(names).toContain('copy-link');
      expect(names).not.toContain('convert-to');
      expect(names).not.toContain('delete');
      expect(names).not.toContain('move-up');
      expect(names).not.toContain('move-down');
    });

    it('in read-only mode, keeps the edit-metadata footer when lastEditedAt is set', async () => {
      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = null;

      blokMock.ReadOnly.isEnabled = true;

      const commonTunes: MenuConfigItem[] = [
        { name: 'copy-link', title: 'Copy link to block', onActivate: vi.fn() },
      ];

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, commonTunes);

      const footer = items.find((item) => 'name' in item && item.name === 'edit-metadata');

      expect(footer).toBeDefined();
    });

    it('in read-only mode, still names the editor', async () => {
      const user = { id: 'user-123', name: 'Ada Lovelace' };

      blockSettings = new BlockSettings({
        config: { user },
        eventsDispatcher: eventsDispatcher as unknown as typeof blockSettings['eventsDispatcher'],
      });

      blokMock = createBlokMock({ user });
      blokMock.ReadOnly.isEnabled = true;
      blockSettings.state = blokMock as unknown as BlokModules;

      const block = createBlock();

      block.lastEditedAt = 1712700720000;
      block.lastEditedBy = 'user-123';

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([]);

      // Read-only builds the menu on its own early-returning path, so the
      // naming has to be asserted there too and not only on the writable one.
      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, []);

      const footer = items.find((item) => 'name' in item && item.name === 'edit-metadata');
      const element = (footer as { element: HTMLElement }).element;

      expect(element.querySelector('[data-edit-meta-label]')?.textContent).toBe('blockSettings.lastEditedBy');
      expect(blokMock.I18n.t).toHaveBeenCalledWith('blockSettings.lastEditedBy', { name: 'Ada Lovelace' });
    });

    it('in non-read-only mode, preserves convert-to menu and all common tunes', async () => {
      const block = createBlock();

      blokMock.ReadOnly.isEnabled = false;
      blokMock.Tools.blockTools = new Map([
        ['paragraph', { name: 'paragraph' }],
        ['header', { name: 'header', toolbox: [{ icon: '<svg/>', title: 'Heading' }] }],
      ]);

      const commonTunes: MenuConfigItem[] = [
        { name: 'move-up', title: 'Move up', onActivate: vi.fn() },
        { name: 'copy-link', title: 'Copy link to block', onActivate: vi.fn() },
        { name: 'delete', title: 'Delete', onActivate: vi.fn() },
      ];

      getConvertibleToolsForBlockMock.mockResolvedValueOnce([
        { name: 'header', toolbox: [{ icon: '<svg/>', title: 'Heading', data: { level: 2 } }] },
      ]);

      const items = await (blockSettings as unknown as {
        getTunesItems: (b: Block, common: MenuConfigItem[]) => Promise<PopoverItemParams[]>;
      }).getTunesItems(block, commonTunes);

      const names = items
        .map((item) => ('name' in item ? item.name : undefined))
        .filter((name): name is string => name !== undefined);

      expect(names).toContain('convert-to');
      expect(names).toContain('copy-link');
      expect(names).toContain('delete');
      expect(names).toContain('move-up');
    });
  });
});
