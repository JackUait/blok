import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';

import { Paste } from '../../../../src/components/modules/paste';
import { ToolRegistry } from '../../../../src/components/modules/paste/tool-registry';
import { SanitizerConfigBuilder } from '../../../../src/components/modules/paste/sanitizer-config';
import type { TagSubstitute } from '../../../../src/components/modules/paste/types';
import { collectTagNames, SAFE_STRUCTURAL_TAGS } from '../../../../src/components/modules/paste/constants';
import { BlokDataHandler } from '../../../../src/components/modules/paste/handlers/blok-data-handler';
import { FilesHandler } from '../../../../src/components/modules/paste/handlers/files-handler';
import { HtmlHandler } from '../../../../src/components/modules/paste/handlers/html-handler';
import { PatternHandler } from '../../../../src/components/modules/paste/handlers/pattern-handler';
import { PlainGridHandler } from '../../../../src/components/modules/paste/handlers/plain-grid-handler';
import { TableCellsHandler } from '../../../../src/components/modules/paste/handlers/table-cells-handler';
import { TextHandler } from '../../../../src/components/modules/paste/handlers/text-handler';
import { MarkdownHandler } from '../../../../src/markdown/markdown-handler';
import { ToolsCollection } from '../../../../src/components/tools/collection';
import type { BlockToolAdapter } from '../../../../src/components/tools/block';
import type { SanitizerConfig } from '../../../../types/configs/sanitizer-config';
import type { BlokConfig } from '../../../../types/configs/blok-config';
import * as sanitizer from '../../../../src/components/utils/sanitizer';
import { Listeners } from '../../../../src/components/utils/listeners';
import * as utils from '../../../../src/components/utils';

/**
 * Mock DataTransfer class for testing.
 * In Node.js environment, DataTransfer is not available.
 */
class MockDataTransfer implements DataTransfer {
  dropEffect: 'none' | 'copy' | 'link' | 'move' = 'none';
  effectAllowed: 'none' | 'copy' | 'copyLink' | 'copyMove' | 'link' | 'linkMove' | 'all' | 'move' | 'uninitialized' = 'uninitialized';
  files: FileList;
  items: DataTransferItemList;
  types: string[];

  private data: Record<string, string> = {};

  constructor(data: Record<string, string>, files: FileList = {} as FileList, types: string[] = []) {
    this.data = data;
    this.files = files;
    this.types = types;
    this.items = [] as unknown as DataTransferItemList;
  }

  getData(format: string): string {
    return this.data[format] || '';
  }

  setData(format: string, data: string): void {
    this.data[format] = data;
  }

  clearData(format?: string): void {
    if (format) {
      const newData: Record<string, string> = {};
      Object.keys(this.data).forEach(key => {
        if (key !== format) {
          newData[key] = this.data[key];
        }
      });
      this.data = newData;
    } else {
      this.data = {};
    }
  }

  setDragImage(_image: Element, _x: number, _y: number): void {
    // Mock implementation
  }

  readonly element: HTMLElement | null = null;
}

interface CreatePasteOptions {
  defaultBlock?: string;
  sanitizer?: SanitizerConfig;
  defaultTool?: BlockToolAdapter;
  onBeforePaste?: BlokConfig['onBeforePaste'];
  link?: BlokConfig['link'];
}

type ListenersMock = {
  instance: Listeners;
  on: MockInstance<Listeners['on']>;
  off: MockInstance<Listeners['off']>;
};

type BlockManagerMock = {
  currentBlock: {
    tool: {
      isDefault: boolean;
      baseSanitizeConfig?: SanitizerConfig;
    };
    isEmpty: boolean;
    name?: string;
    currentInput?: HTMLElement | null;
  } | null;
  paste: ReturnType<typeof vi.fn<(tool: string, event: CustomEvent, replace?: boolean, data?: Record<string, unknown>) => unknown>>;
  insert: ReturnType<typeof vi.fn<(payload: { tool?: string; data?: unknown; replace?: boolean; placement?: { parentId: string | null; afterId: string } }) => unknown>>;
  setCurrentBlockByChildNode: ReturnType<typeof vi.fn<(node: HTMLElement) => unknown>>;
  setBlockParent: ReturnType<typeof vi.fn<(block: unknown, parentId: string | null) => void>>;
  replaceSelectedBlocks: ReturnType<typeof vi.fn<() => unknown>>;
  getBlockById: ReturnType<typeof vi.fn<(id: string) => unknown>>;
  landHeldUserEdits: ReturnType<typeof vi.fn<() => void>>;
  blocks: Array<{ id: string; selected: boolean; parentId: string | null }>;
};

type BlockSelectionMock = {
  anyBlockSelected: boolean;
  clearSelection: ReturnType<typeof vi.fn<() => void>>;
  selectBlock: ReturnType<typeof vi.fn<(block: unknown) => void>>;
};

type CrossBlockSelectionMock = {
  textSelection: unknown;
};

type CaretMock = {
  positions: {
    END: string;
    START: string;
  };
  setToBlock: ReturnType<typeof vi.fn<(block: unknown, position: string) => void>>;
  insertContentAtCaretPosition: ReturnType<typeof vi.fn<(content: string) => void>>;
};

type ToolsMock = {
  blockTools: Map<string, BlockToolAdapter>;
  defaultTool: BlockToolAdapter;
  getAllInlineToolsSanitizeConfig: ReturnType<typeof vi.fn<() => SanitizerConfig>>;
};

type ToolbarMock = {
  close: ReturnType<typeof vi.fn<() => void>>;
  moveAndOpen: ReturnType<typeof vi.fn<() => void>>;
  hideUntilPointerMoves: ReturnType<typeof vi.fn<() => void>>;
};

type DragManagerMock = {
  isDragging: boolean;
  outsideDropSlot: ReturnType<typeof vi.fn<(target: Element, clientX: number, clientY: number, toolName: string, clearOwn: () => void) => { parentId: string | null; afterId: string | null } | null>>;
  clearOutsideDrop: ReturnType<typeof vi.fn<() => void>>;
  fitOutsideLineEnds: ReturnType<typeof vi.fn<() => void>>;
};

type PasteMocks = {
  listeners: ListenersMock;
  BlockManager: BlockManagerMock;
  Caret: CaretMock;
  Tools: ToolsMock;
  Toolbar: ToolbarMock;
  DragManager: DragManagerMock;
  BlockSelection: BlockSelectionMock;
  CrossBlockSelection: CrossBlockSelectionMock;
  holder: HTMLElement;
};

/** Pasted Blok blocks of a tool the editor lacks become stubs, so register the ones a test pastes. */
const registerBlockTools = (tools: ToolsMock, names: string[]): void => {
  names.forEach(name => {
    if (!tools.blockTools.has(name)) {
      tools.blockTools.set(name, { name } as unknown as BlockToolAdapter);
    }
  });
};

const createPaste = (options?: CreatePasteOptions): { paste: Paste; mocks: PasteMocks } => {
  const holder = document.createElement('div');
  const defaultBlockName = options?.defaultBlock ?? 'paragraph';
  const defaultTool = options?.defaultTool ?? ({
    name: defaultBlockName,
    pasteConfig: {},
    baseSanitizeConfig: {},
  } as unknown as BlockToolAdapter);

  const listenersInstance = new Listeners();
  const listeners: ListenersMock = {
    instance: listenersInstance,
    on: vi.spyOn(listenersInstance, 'on'),
    off: vi.spyOn(listenersInstance, 'off'),
  };

  const blockManager: BlockManagerMock = {
    currentBlock: null,
    paste: vi.fn<(tool: string, event: CustomEvent, replace?: boolean, data?: Record<string, unknown>) => unknown>(),
    insert: vi.fn<(payload: { tool?: string; data?: unknown; replace?: boolean; placement?: { parentId: string | null; afterId: string } }) => unknown>(),
    setCurrentBlockByChildNode: vi.fn<(node: HTMLElement) => unknown>(),
    setBlockParent: vi.fn<(block: unknown, parentId: string | null) => void>(),
    replaceSelectedBlocks: vi.fn<() => unknown>(),
    getBlockById: vi.fn<(id: string) => unknown>(),
    landHeldUserEdits: vi.fn<() => void>(),
    blocks: [],
  };

  const blockSelection: BlockSelectionMock = {
    anyBlockSelected: false,
    clearSelection: vi.fn<() => void>(),
    selectBlock: vi.fn<(block: unknown) => void>(),
  };

  const crossBlockSelection: CrossBlockSelectionMock = {
    textSelection: null,
  };

  const caret: CaretMock = {
    positions: {
      END: 'end',
      START: 'start',
    },
    setToBlock: vi.fn<(block: unknown, position: string) => void>(),
    insertContentAtCaretPosition: vi.fn<(content: string) => void>(),
  };

  const tools: ToolsMock = {
    blockTools: new Map<string, BlockToolAdapter>(),
    defaultTool,
    getAllInlineToolsSanitizeConfig: vi.fn<() => SanitizerConfig>(() => ({})),
  };

  const toolbar: ToolbarMock = {
    close: vi.fn<() => void>(),
    moveAndOpen: vi.fn<() => void>(),
    hideUntilPointerMoves: vi.fn<() => void>(),
  };

  const dragManager: DragManagerMock = {
    isDragging: false,
    outsideDropSlot: vi.fn<() => { parentId: string | null; afterId: string | null } | null>(() => null),
    clearOutsideDrop: vi.fn<() => void>(),
    fitOutsideLineEnds: vi.fn<() => void>(),
  };

  const paste = new Paste({
    config: {
      defaultBlock: options?.defaultBlock ?? 'paragraph',
      sanitizer: options?.sanitizer ?? {},
      onBeforePaste: options?.onBeforePaste,
      link: options?.link,
    },
    eventsDispatcher: {
      on: vi.fn(),
      off: vi.fn(),
    } as unknown as Paste['eventsDispatcher'],
  });

  const pasteWithInternals = paste as unknown as { listeners: Listeners; state: Paste['Blok'] };

  pasteWithInternals.listeners = listeners.instance;

  const yjsManager = {
    stopCapturing: vi.fn(),
    beginGesture: vi.fn(),
  };

  const blockEvents = {
    clearCrossBlockTextSelectionForPaste: vi.fn(() => Promise.resolve(crossBlockSelection.textSelection !== null)),
  };

  const blokState = {
    BlockEvents: blockEvents,
    BlockManager: blockManager,
    BlockSelection: blockSelection,
    CrossBlockSelection: crossBlockSelection,
    Caret: caret,
    Tools: tools,
    Toolbar: toolbar,
    YjsManager: yjsManager,
    DragManager: dragManager,
    ReadOnly: { isEnabled: false },
    UI: {
      nodes: {
        holder,
      },
    },
  };

  pasteWithInternals.state = blokState as unknown as Paste['Blok'];

  return {
    paste,
    mocks: {
      listeners,
      BlockManager: blockManager,
      Caret: caret,
      Tools: tools,
      Toolbar: toolbar,
      DragManager: dragManager,
      BlockSelection: blockSelection,
      CrossBlockSelection: crossBlockSelection,
      holder,
    },
  };
};

describe('Paste module', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('ToolRegistry', () => {
    it('collects tool configurations during processTools', async () => {
      const { paste, mocks } = createPaste();

      const firstTool = {
        name: 'first',
        create: vi.fn(() => ({ onPaste: vi.fn() })),
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      const secondTool = {
        name: 'second',
        create: vi.fn(() => ({ onPaste: vi.fn() })),
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('first', firstTool);
      mocks.Tools.blockTools.set('second', secondTool);

      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.toolsTags).toBeDefined();
      expect(toolRegistry.tagsByTool).toBeDefined();
      expect(toolRegistry.toolsFiles).toBeDefined();
      expect(toolRegistry.toolsPatterns).toBeDefined();
    });

    it('adds tools with disabled paste config to exception list', async () => {
      const { paste, mocks } = createPaste();

      const tool = {
        name: 'skip-tool',
        create: vi.fn(() => ({ onPaste: vi.fn() })),
        pasteConfig: false,
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('skip-tool', tool);

      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.exceptionList).toContain('skip-tool');
    });

    it('skips tools without onPaste handler when processing paste config', async () => {
      const { paste, mocks } = createPaste();

      const tool = {
        name: 'incompatible',
        create: vi.fn(() => ({})),
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: false,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('incompatible', tool);

      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.tagsByTool[tool.name]).toBeUndefined();
    });

    it('collects tag, file and pattern configs for eligible tools', async () => {
      const { paste, mocks } = createPaste();

      const tool = {
        name: 'handler',
        create: vi.fn(() => ({ onPaste: vi.fn() })),
        hasOnPasteHandler: true,
        pasteConfig: {
          tags: ['P'],
          files: {
            extensions: ['jpg'],
            mimeTypes: ['image/png'],
          },
          patterns: {
            link: /example/,
          },
        },
        baseSanitizeConfig: {},
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('handler', tool);

      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.toolsTags['P']).toBeDefined();
      expect(toolRegistry.toolsFiles['handler']).toBeDefined();
      expect(toolRegistry.toolsPatterns).toHaveLength(1);
    });

    it('collects tags from paste config and prevents duplicates', async () => {
      const { paste, mocks } = createPaste();
      const logSpy = vi.spyOn(utils, 'log').mockImplementation(() => undefined);

      const firstTool = {
        name: 'first',
        pasteConfig: {
          tags: ['DIV', { table: { tr: {} } }],
        },
        hasOnPasteHandler: true,
        baseSanitizeConfig: {},
      } as unknown as BlockToolAdapter;

      const secondTool = {
        name: 'second',
        pasteConfig: {
          tags: ['DIV'],
        },
        hasOnPasteHandler: true,
        baseSanitizeConfig: {},
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('first', firstTool);
      mocks.Tools.blockTools.set('second', secondTool);

      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.toolsTags['DIV'].tool).toBe(firstTool);
      expect(toolRegistry.toolsTags['TABLE'].tool).toBe(firstTool);
      expect(toolRegistry.tagsByTool[firstTool.name]).toEqual(['DIV', 'TABLE']);
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('Paste handler for «second» Tool on «DIV» tag is skipped'),
        'warn'
      );

      logSpy.mockRestore();
    });

    it('normalizes file configurations and warns for invalid values', async () => {
      const { paste, mocks } = createPaste();
      const logSpy = vi.spyOn(utils, 'log').mockImplementation(() => undefined);

      const tool = {
        name: 'files',
        pasteConfig: {
          files: {
            extensions: 'jpg' as unknown as string[],
            mimeTypes: ['image/png', 'invalid'],
          },
        },
        hasOnPasteHandler: true,
        baseSanitizeConfig: {},
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('files', tool);

      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.toolsFiles['files']).toEqual({
        extensions: [],
        mimeTypes: ['image/png'],
      });
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('«extensions» property of the paste config')
      );
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('MIME type value «invalid»'),
        'warn'
      );

      logSpy.mockRestore();
    });

    it('stores valid patterns and warns when non-RegExp values are provided', async () => {
      const { paste, mocks } = createPaste();
      const logSpy = vi.spyOn(utils, 'log').mockImplementation(() => undefined);

      const tool = {
        name: 'patterns',
        pasteConfig: {
          patterns: {
            link: /example/,
            invalid: 'string' as unknown as RegExp,
          },
        },
        hasOnPasteHandler: true,
        baseSanitizeConfig: {},
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('patterns', tool);

      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.toolsPatterns).toHaveLength(2);
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('should be a Regexp instance'),
        'warn'
      );

      logSpy.mockRestore();
    });
  });

  describe('Paste class public API', () => {
    it('registers and removes paste, drop, and dragover listeners when toggling read-only state', () => {
      const { paste, mocks } = createPaste();

      paste.toggleReadOnly(false);

      expect(mocks.listeners.on).toHaveBeenCalledWith(
        mocks.holder,
        'paste',
        expect.any(Function)
      );
      expect(mocks.listeners.on).toHaveBeenCalledWith(
        mocks.holder,
        'drop',
        expect.any(Function)
      );
      expect(mocks.listeners.on).toHaveBeenCalledWith(
        mocks.holder,
        'dragover',
        expect.any(Function)
      );

      const registeredCount = mocks.listeners.on.mock.calls.length;

      mocks.listeners.on.mockClear();

      paste.toggleReadOnly(true);

      const removedEvents = mocks.listeners.off.mock.calls.map(([, eventName]) => eventName);

      expect(removedEvents).toEqual(expect.arrayContaining(['paste', 'drop', 'dragover']));
      expect(removedEvents.length).toBe(registeredCount);
      expect(mocks.listeners.on).not.toHaveBeenCalled();
    });

    it('prevents default on dragover when dataTransfer contains files', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      paste.toggleReadOnly(false);

      const dataTransfer = new MockDataTransfer({}, { length: 0 } as FileList, ['Files']);
      const event = new Event('dragover', { bubbles: true, cancelable: true });

      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });

      mocks.holder.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(dataTransfer.dropEffect).toBe('copy');
    });

    describe('text dragged in from outside, as Notion', () => {
      const textTransfer = (): MockDataTransfer => new MockDataTransfer(
        { 'text/plain': 'hello', 'text/html': '<p>hello</p>' },
        { length: 0 } as FileList,
        ['text/plain', 'text/html']
      );

      const blockIn = (holder: HTMLElement): HTMLElement => {
        const blockHolder = document.createElement('div');

        blockHolder.setAttribute('data-blok-element', '');
        Object.defineProperty(blockHolder, 'getBoundingClientRect', {
          value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
        });
        holder.appendChild(blockHolder);

        return blockHolder;
      };

      const fire = (type: string, target: HTMLElement, clientY = 80): Event => {
        const event = new Event(type, { bubbles: true, cancelable: true });

        Object.defineProperty(event, 'dataTransfer', { value: textTransfer() });
        Object.defineProperty(event, 'clientX', { value: 50 });
        Object.defineProperty(event, 'clientY', { value: clientY });
        target.dispatchEvent(event);

        return event;
      };

      it('shows the block drop line during the drag', async () => {
        const { paste, mocks } = createPaste();

        await paste.prepare();
        paste.toggleReadOnly(false);

        const blockHolder = blockIn(mocks.holder);
        const event = fire('dragover', blockHolder);

        expect(event.defaultPrevented).toBe(true);
        expect(blockHolder.getAttribute('data-drop-indicator')).toBe('bottom');
      });

      it('inserts nothing on drop and clears the line', async () => {
        const { paste, mocks } = createPaste();

        await paste.prepare();
        paste.toggleReadOnly(false);

        const blockHolder = blockIn(mocks.holder);

        fire('dragover', blockHolder);

        const drop = fire('drop', blockHolder);

        expect(drop.defaultPrevented).toBe(true);
        expect(blockHolder.hasAttribute('data-drop-indicator')).toBe(false);
        await Promise.resolve();
        expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
      });

      it('leaves a text drag that started in the editor to the browser', async () => {
        const { paste, mocks } = createPaste();

        await paste.prepare();
        paste.toggleReadOnly(false);

        const blockHolder = blockIn(mocks.holder);

        blockHolder.dispatchEvent(new Event('dragstart', { bubbles: true }));

        expect(fire('dragover', blockHolder).defaultPrevented).toBe(false);

        blockHolder.dispatchEvent(new Event('dragend', { bubbles: true }));

        expect(fire('dragover', blockHolder).defaultPrevented).toBe(true);
      });

      const linkTransfer = (types: string[]): MockDataTransfer => new MockDataTransfer(
        { 'text/uri-list': 'https://example.com/article', 'text/plain': 'https://example.com/article', 'text/html': '<img src="https://example.com/a.jpg">' },
        { length: 0 } as FileList,
        types
      );

      const fireLink = (type: string, target: HTMLElement, types: string[]): Event => {
        const event = new Event(type, { bubbles: true, cancelable: true });

        Object.defineProperty(event, 'dataTransfer', { value: linkTransfer(types) });
        Object.defineProperty(event, 'clientX', { value: 50 });
        Object.defineProperty(event, 'clientY', { value: 80 });
        target.dispatchEvent(event);

        return event;
      };

      it('shows the line for a dragged link and inserts nothing on drop', async () => {
        const { paste, mocks } = createPaste();

        await paste.prepare();
        paste.toggleReadOnly(false);

        const blockHolder = blockIn(mocks.holder);

        expect(fireLink('dragover', blockHolder, ['text/uri-list', 'text/plain']).defaultPrevented).toBe(true);
        expect(blockHolder.getAttribute('data-drop-indicator')).toBe('bottom');

        const drop = fireLink('drop', blockHolder, ['text/uri-list', 'text/plain']);

        expect(drop.defaultPrevented).toBe(true);
        expect(blockHolder.hasAttribute('data-drop-indicator')).toBe(false);
        await Promise.resolve();
        expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
        expect(mocks.BlockManager.insert).not.toHaveBeenCalled();
      });

      // A real drag of a page's <img> carries only these two types to the page.
      it('takes a picture dragged from a web page with no file', async () => {
        const { paste, mocks } = createPaste();

        await paste.prepare();
        paste.toggleReadOnly(false);

        const blockHolder = blockIn(mocks.holder);

        expect(fireLink('dragover', blockHolder, ['text/uri-list', 'text/html']).defaultPrevented).toBe(true);
        expect(blockHolder.getAttribute('data-drop-indicator')).toBe('bottom');
      });

      it('draws no line where a part of a block already took the drag', async () => {
        const { paste, mocks } = createPaste();

        await paste.prepare();
        paste.toggleReadOnly(false);

        const blockHolder = blockIn(mocks.holder);
        const card = document.createElement('div');

        blockHolder.appendChild(card);
        card.addEventListener('dragover', event => event.preventDefault());

        fireLink('dragover', blockHolder, ['text/uri-list', 'text/plain']);
        expect(blockHolder.getAttribute('data-drop-indicator')).toBe('bottom');

        fireLink('dragover', card, ['text/uri-list', 'text/plain']);
        expect(blockHolder.hasAttribute('data-drop-indicator')).toBe(false);
      });

      it('leaves a text drop into a native field to the field', async () => {
        const { paste, mocks } = createPaste();

        await paste.prepare();
        paste.toggleReadOnly(false);

        const input = document.createElement('input');

        blockIn(mocks.holder).appendChild(input);

        expect(fire('dragover', input).defaultPrevented).toBe(false);
      });
    });

    it('inserts image block when an image file is dropped on the editor', async () => {
      const { paste, mocks } = createPaste();

      const imageTool = {
        name: 'image',
        pasteConfig: {
          files: {
            mimeTypes: ['image/*'],
          },
        },
        hasOnPasteHandler: true,
        baseSanitizeConfig: {},
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('image', imageTool);

      await paste.prepare();
      paste.toggleReadOnly(false);

      const currentBlock = {
        tool: { isDefault: true },
        isEmpty: true,
        name: 'paragraph',
      };

      mocks.BlockManager.currentBlock = currentBlock;
      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(currentBlock);

      const file = new File(['content'], 'photo.png', { type: 'image/png' });
      const fileList = {
        length: 1,
        item(index: number): File | null {
          return index === 0 ? file : null;
        },
        [0]: file,
      } as unknown as FileList;
      const dataTransfer = new MockDataTransfer({}, fileList, ['Files']);

      const event = new Event('drop', { bubbles: true, cancelable: true });

      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });

      mocks.holder.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      await vi.waitFor(() => {
        expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);
      });

      const [tool, pasteEvent] = mocks.BlockManager.paste.mock.calls[0] as [string, CustomEvent];

      expect(tool).toBe('image');
      expect(pasteEvent.type).toBe('file');
      expect((pasteEvent.detail as { file: File }).file).toBe(file);
    });

    it('selects the blocks a file drop inserts, as Notion', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('image', {
        name: 'image',
        pasteConfig: { files: { mimeTypes: ['image/*'] } },
        hasOnPasteHandler: true,
        baseSanitizeConfig: {},
      } as unknown as BlockToolAdapter);

      await paste.prepare();
      paste.toggleReadOnly(false);

      const currentBlock = { tool: { isDefault: true }, isEmpty: true, name: 'paragraph' };
      const dropped = { id: 'img', selected: false, parentId: null };

      mocks.BlockManager.blocks.push({ id: 'p0', selected: false, parentId: null });
      mocks.BlockManager.currentBlock = currentBlock;
      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(currentBlock);
      mocks.BlockManager.paste.mockImplementation(() => {
        mocks.BlockManager.blocks.push(dropped);

        return dropped;
      });

      const file = new File(['content'], 'photo.png', { type: 'image/png' });
      const fileList = { length: 1, item: (i: number): File | null => (i === 0 ? file : null), [0]: file } as unknown as FileList;
      const event = new Event('drop', { bubbles: true, cancelable: true });

      Object.defineProperty(event, 'dataTransfer', { value: new MockDataTransfer({}, fileList, ['Files']) });
      mocks.holder.dispatchEvent(event);

      await vi.waitFor(() => {
        expect(mocks.BlockSelection.selectBlock).toHaveBeenCalledWith(dropped);
      });
      expect(mocks.BlockSelection.selectBlock).toHaveBeenCalledTimes(1);
    });

    it('sets data-drop-indicator on the block under the pointer during file dragover', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      paste.toggleReadOnly(false);

      const blockHolder = document.createElement('div');

      blockHolder.setAttribute('data-blok-element', '');
      Object.defineProperty(blockHolder, 'getBoundingClientRect', {
        value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
      });
      mocks.holder.appendChild(blockHolder);

      const dataTransfer = new MockDataTransfer({}, { length: 0 } as FileList, ['Files']);
      const event = new Event('dragover', { bubbles: true, cancelable: true });

      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
      Object.defineProperty(event, 'clientX', { value: 50 });
      Object.defineProperty(event, 'clientY', { value: 20 });

      blockHolder.dispatchEvent(event);

      expect(blockHolder.getAttribute('data-drop-indicator')).toBe('top');
    });

    it('draws no insert line over a placeholder that shows its own plate', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      paste.toggleReadOnly(false);

      const blockHolder = document.createElement('div');
      const card = document.createElement('div');

      blockHolder.setAttribute('data-blok-element', '');
      card.setAttribute('data-blok-drop-cue', 'plate');
      blockHolder.appendChild(card);
      Object.defineProperty(blockHolder, 'getBoundingClientRect', {
        value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
      });
      mocks.holder.appendChild(blockHolder);

      const over = (target: HTMLElement): void => {
        const event = new Event('dragover', { bubbles: true, cancelable: true });

        Object.defineProperty(event, 'dataTransfer', { value: new MockDataTransfer({}, { length: 0 } as FileList, ['Files']) });
        Object.defineProperty(event, 'clientX', { value: 50 });
        Object.defineProperty(event, 'clientY', { value: 20 });
        target.dispatchEvent(event);
      };

      over(blockHolder);
      expect(blockHolder.getAttribute('data-drop-indicator')).toBe('top');

      over(card);
      expect(blockHolder.hasAttribute('data-drop-indicator')).toBe(false);
    });

    describe('a file over a block of the tool it goes to, as Notion', () => {
      const pictureBlock = (holder: HTMLElement): { blockHolder: HTMLElement; picture: HTMLElement; block: { id: string; name: string; holder: HTMLElement; parentId: null; selected: boolean; tool: { isDefault: boolean }; isEmpty: boolean } } => {
        const blockHolder = document.createElement('div');
        const content = document.createElement('div');
        const root = document.createElement('div');
        const picture = document.createElement('figure');

        blockHolder.setAttribute('data-blok-element', '');
        content.setAttribute('data-blok-element-content', '');
        root.setAttribute('data-blok-plate-parts', '');
        picture.setAttribute('data-blok-plate-part', '');
        picture.setAttribute('data-blok-plate-hug', '');
        root.appendChild(picture);
        content.appendChild(root);
        blockHolder.appendChild(content);
        Object.defineProperty(blockHolder, 'getBoundingClientRect', {
          value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
        });
        holder.appendChild(blockHolder);

        return { blockHolder, picture, block: { id: 'im', name: 'image', holder: blockHolder, parentId: null, selected: false, tool: { isDefault: false }, isEmpty: false } };
      };

      const fileTransfer = (type: string): MockDataTransfer => {
        const file = new File(['x'], 'drop.bin', { type });
        const transfer = new MockDataTransfer({}, { length: 1, item: (i: number): File | null => (i === 0 ? file : null), [0]: file } as unknown as FileList, ['Files']);

        transfer.items = [{ kind: 'file', type, getAsFile: () => file }] as unknown as DataTransferItemList;

        return transfer;
      };

      const fireFile = (type: string, target: HTMLElement, mime: string, clientY: number): Event => {
        const event = new Event(type, { bubbles: true, cancelable: true });

        Object.defineProperty(event, 'dataTransfer', { value: fileTransfer(mime) });
        Object.defineProperty(event, 'clientX', { value: 50 });
        Object.defineProperty(event, 'clientY', { value: clientY });
        target.dispatchEvent(event);

        return event;
      };

      const setUp = async (): Promise<ReturnType<typeof createPaste> & ReturnType<typeof pictureBlock>> => {
        const created = createPaste();

        created.mocks.Tools.blockTools.set('image', {
          name: 'image',
          pasteConfig: { files: { mimeTypes: ['image/*'] } },
          hasOnPasteHandler: true,
          baseSanitizeConfig: {},
        } as unknown as BlockToolAdapter);
        created.mocks.Tools.blockTools.set('file', {
          name: 'file',
          pasteConfig: { files: { mimeTypes: ['application/*'] } },
          hasOnPasteHandler: true,
          baseSanitizeConfig: {},
        } as unknown as BlockToolAdapter);
        await created.paste.prepare();
        created.paste.toggleReadOnly(false);

        const parts = pictureBlock(created.mocks.holder);

        created.mocks.BlockManager.blocks.push(parts.block);
        created.mocks.BlockManager.currentBlock = parts.block;
        created.mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(parts.block);
        created.mocks.BlockManager.getBlockById.mockReturnValue(parts.block);

        return { ...created, ...parts };
      };

      it('plates the picture and draws no line, at the top as at the bottom', async () => {
        const { blockHolder, picture } = await setUp();

        fireFile('dragover', picture, 'image/png', 20);
        expect(picture.hasAttribute('data-blok-drop-plate')).toBe(true);
        expect(blockHolder.hasAttribute('data-drop-indicator')).toBe(false);

        fireFile('dragover', picture, 'image/png', 90);
        expect(picture.hasAttribute('data-blok-drop-plate')).toBe(true);
        expect(blockHolder.hasAttribute('data-drop-indicator')).toBe(false);
      });

      it('replaces the picture on a drop at the top, not inserting above it', async () => {
        const { picture, mocks } = await setUp();

        fireFile('dragover', picture, 'image/png', 20);
        fireFile('drop', picture, 'image/png', 20);

        // The pipeline loads on the first drop.
        await vi.waitFor(() => {
          expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);
        }, { timeout: 10000 });
        expect(mocks.BlockManager.paste.mock.calls[0][0]).toBe('image');
        expect(mocks.BlockManager.paste.mock.calls[0][2]).toBe(true);
        expect(picture.hasAttribute('data-blok-drop-plate')).toBe(false);
      }, 15000);

      it('keeps the line for a file that goes to another tool', async () => {
        const { blockHolder, picture } = await setUp();

        fireFile('dragover', picture, 'application/pdf', 20);
        expect(picture.hasAttribute('data-blok-drop-plate')).toBe(false);
        expect(blockHolder.getAttribute('data-drop-indicator')).toBe('top');
      });

      it('takes the plate off when the drag moves to another block', async () => {
        const { picture, mocks } = await setUp();
        const other = document.createElement('div');

        other.setAttribute('data-blok-element', '');
        Object.defineProperty(other, 'getBoundingClientRect', {
          value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
        });
        mocks.holder.appendChild(other);

        fireFile('dragover', picture, 'image/png', 20);
        fireFile('dragover', other, 'image/png', 90);

        expect(picture.hasAttribute('data-blok-drop-plate')).toBe(false);
        expect(other.getAttribute('data-drop-indicator')).toBe('bottom');
      });
    });

    describe('a file over an empty audio placeholder, as Notion', () => {
      const setUp = async (): Promise<{ mocks: ReturnType<typeof createPaste>['mocks']; card: HTMLElement; blockHolder: HTMLElement }> => {
        const { paste, mocks } = createPaste();

        mocks.Tools.blockTools.set('audio', {
          name: 'audio',
          pasteConfig: { files: { mimeTypes: ['audio/*'] } },
          hasOnPasteHandler: true,
          baseSanitizeConfig: {},
        } as unknown as BlockToolAdapter);
        await paste.prepare();
        paste.toggleReadOnly(false);

        const blockHolder = document.createElement('div');
        const card = document.createElement('div');

        blockHolder.setAttribute('data-blok-element', '');
        card.setAttribute('data-blok-drop-cue', 'line');
        blockHolder.appendChild(card);
        Object.defineProperty(blockHolder, 'getBoundingClientRect', {
          value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
        });
        mocks.holder.appendChild(blockHolder);

        const block = { id: 'au', name: 'audio', holder: blockHolder, parentId: null, selected: false, tool: { isDefault: false }, isEmpty: true };

        mocks.BlockManager.blocks.push(block);
        mocks.BlockManager.currentBlock = block;
        mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(block);
        mocks.BlockManager.getBlockById.mockReturnValue(block);
        mocks.BlockManager.paste.mockResolvedValue({ id: 'new' });

        return { mocks, card, blockHolder };
      };

      const fireMp3 = (type: string, target: HTMLElement, clientY: number): void => {
        const file = new File(['x'], 'song.mp3', { type: 'audio/mpeg' });
        const transfer = new MockDataTransfer({}, { length: 1, item: (i: number): File | null => (i === 0 ? file : null), [0]: file } as unknown as FileList, ['Files']);
        const event = new Event(type, { bubbles: true, cancelable: true });

        transfer.items = [{ kind: 'file', type: 'audio/mpeg', getAsFile: () => file }] as unknown as DataTransferItemList;
        Object.defineProperty(event, 'dataTransfer', { value: transfer });
        Object.defineProperty(event, 'clientX', { value: 50 });
        Object.defineProperty(event, 'clientY', { value: clientY });
        target.dispatchEvent(event);
      };

      it('inserts a new audio block at the line below and leaves the placeholder empty', async () => {
        const { mocks, card, blockHolder } = await setUp();

        fireMp3('dragover', card, 90);
        expect(blockHolder.getAttribute('data-drop-indicator')).toBe('bottom');
        fireMp3('drop', card, 90);

        await vi.waitFor(() => {
          expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);
        }, { timeout: 10000 });
        expect(mocks.BlockManager.paste.mock.calls[0][0]).toBe('audio');
        expect(mocks.BlockManager.paste.mock.calls[0][2]).toBe(false);
        expect((mocks.BlockManager.paste.mock.calls[0] as unknown[])[4]).toEqual({ placement: { parentId: null, afterId: 'au' } });
      }, 15000);
    });

    describe('a file over a list row', () => {
      it('leaves the line to the block drag and lands in the slot it names', async () => {
        const { paste, mocks } = createPaste();

        mocks.Tools.blockTools.set('audio', {
          name: 'audio',
          pasteConfig: { files: { mimeTypes: ['audio/*'] } },
          hasOnPasteHandler: true,
          baseSanitizeConfig: {},
        } as unknown as BlockToolAdapter);
        await paste.prepare();
        paste.toggleReadOnly(false);

        const row = document.createElement('div');

        row.setAttribute('data-blok-element', '');
        mocks.holder.appendChild(row);

        const block = { id: 'li', name: 'list', holder: row, parentId: null, selected: false, tool: { isDefault: false }, isEmpty: false };

        mocks.BlockManager.blocks.push(block);
        mocks.BlockManager.currentBlock = block;
        mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(block);
        mocks.BlockManager.getBlockById.mockReturnValue(block);
        mocks.BlockManager.paste.mockResolvedValue({ id: 'new' });
        mocks.DragManager.outsideDropSlot.mockReturnValue({ parentId: 'li', afterId: null });

        const fire = (type: string): void => {
          const file = new File(['x'], 'song.mp3', { type: 'audio/mpeg' });
          const transfer = new MockDataTransfer({}, { length: 1, item: (i: number): File | null => (i === 0 ? file : null), [0]: file } as unknown as FileList, ['Files']);
          const event = new Event(type, { bubbles: true, cancelable: true });

          transfer.items = [{ kind: 'file', type: 'audio/mpeg', getAsFile: () => file }] as unknown as DataTransferItemList;
          Object.defineProperty(event, 'dataTransfer', { value: transfer });
          Object.defineProperty(event, 'clientX', { value: 50 });
          Object.defineProperty(event, 'clientY', { value: 90 });
          row.dispatchEvent(event);
        };

        fire('dragover');
        expect(mocks.DragManager.outsideDropSlot).toHaveBeenCalledWith(row, 50, 90, 'audio', expect.any(Function));
        expect(row.hasAttribute('data-drop-indicator')).toBe(false);

        fire('drop');
        expect(mocks.DragManager.clearOutsideDrop).toHaveBeenCalled();
        await vi.waitFor(() => {
          expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);
        }, { timeout: 10000 });
        expect((mocks.BlockManager.paste.mock.calls[0] as unknown[])[4]).toEqual({ placement: { parentId: 'li', afterId: null } });
      }, 15000);
    });

    describe('a file on the line below a filled block of the same kind', () => {
      it('inserts a new block after it and keeps the filled block', async () => {
        const { paste, mocks } = createPaste();

        mocks.Tools.blockTools.set('audio', {
          name: 'audio',
          pasteConfig: { files: { mimeTypes: ['audio/*'] } },
          hasOnPasteHandler: true,
          baseSanitizeConfig: {},
        } as unknown as BlockToolAdapter);
        await paste.prepare();
        paste.toggleReadOnly(false);

        const blockHolder = document.createElement('div');

        blockHolder.setAttribute('data-blok-element', '');
        Object.defineProperty(blockHolder, 'getBoundingClientRect', {
          value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
        });
        mocks.holder.appendChild(blockHolder);

        const block = { id: 'au', name: 'audio', holder: blockHolder, parentId: null, selected: false, tool: { isDefault: false }, isEmpty: false };

        mocks.BlockManager.blocks.push(block);
        mocks.BlockManager.currentBlock = block;
        mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(block);
        mocks.BlockManager.getBlockById.mockReturnValue(block);
        mocks.BlockManager.paste.mockResolvedValue({ id: 'new' });

        const fire = (type: string): void => {
          const file = new File(['x'], 'song.mp3', { type: 'audio/mpeg' });
          const transfer = new MockDataTransfer({}, { length: 1, item: (i: number): File | null => (i === 0 ? file : null), [0]: file } as unknown as FileList, ['Files']);
          const event = new Event(type, { bubbles: true, cancelable: true });

          transfer.items = [{ kind: 'file', type: 'audio/mpeg', getAsFile: () => file }] as unknown as DataTransferItemList;
          Object.defineProperty(event, 'dataTransfer', { value: transfer });
          Object.defineProperty(event, 'clientX', { value: 50 });
          Object.defineProperty(event, 'clientY', { value: 90 });
          blockHolder.dispatchEvent(event);
        };

        fire('dragover');
        expect(blockHolder.getAttribute('data-drop-indicator')).toBe('bottom');
        fire('drop');

        await vi.waitFor(() => {
          expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);
        }, { timeout: 10000 });
        expect(mocks.BlockManager.paste.mock.calls[0][2]).toBe(false);
        expect((mocks.BlockManager.paste.mock.calls[0] as unknown[])[4]).toEqual({ placement: { parentId: null, afterId: 'au' } });
      }, 15000);
    });

    describe('a file over a child of a container, as Notion', () => {
      type TreeBlock = { id: string; name: string; holder: HTMLElement; parentId: string | null; selected: boolean; tool: { isLayout: boolean; isDefault: boolean }; isEmpty: boolean };

      const holderIn = (parent: HTMLElement): HTMLElement => {
        const holder = document.createElement('div');
        const content = document.createElement('div');

        holder.setAttribute('data-blok-element', '');
        content.setAttribute('data-blok-element-content', '');
        holder.appendChild(content);
        Object.defineProperty(holder, 'getBoundingClientRect', {
          configurable: true,
          value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
        });
        parent.appendChild(holder);

        return holder;
      };

      const setUp = async (containerName: string, isLayout: boolean): Promise<{ mocks: ReturnType<typeof createPaste>['mocks']; container: HTMLElement; child: HTMLElement; root: HTMLElement }> => {
        const { paste, mocks } = createPaste();

        await paste.prepare();
        paste.toggleReadOnly(false);

        const container = holderIn(mocks.holder);
        const child = holderIn(container);
        const root = holderIn(mocks.holder);
        const blocks: TreeBlock[] = [
          { id: 'c', name: containerName, holder: container, parentId: null, selected: false, tool: { isLayout, isDefault: false }, isEmpty: false },
          { id: 'c-1', name: 'paragraph', holder: child, parentId: 'c', selected: false, tool: { isLayout: false, isDefault: true }, isEmpty: false },
          { id: 'r', name: 'paragraph', holder: root, parentId: null, selected: false, tool: { isLayout: false, isDefault: true }, isEmpty: false },
        ];

        mocks.BlockManager.blocks.push(...blocks);
        mocks.BlockManager.getBlockById.mockImplementation((id: string) => mocks.BlockManager.blocks.find(block => block.id === id));

        return { mocks, container, child, root };
      };

      const over = (target: HTMLElement, clientY: number): void => {
        const event = new Event('dragover', { bubbles: true, cancelable: true });

        Object.defineProperty(event, 'dataTransfer', { value: new MockDataTransfer({}, { length: 0 } as FileList, ['Files']) });
        Object.defineProperty(event, 'clientX', { value: 50 });
        Object.defineProperty(event, 'clientY', { value: clientY });
        target.dispatchEvent(event);
      };

      it('tints the container the file lands in, at either line', async () => {
        const { container, child } = await setUp('toggle', false);

        over(child, 90);
        expect(child.getAttribute('data-drop-indicator')).toBe('bottom');
        expect(container.getAttribute('data-blok-drop-parent')).toBe('');

        over(child, 10);
        expect(container.getAttribute('data-blok-drop-parent')).toBe('');
      });

      it('draws the tint of a nested container on its own box, with no step added', async () => {
        const { mocks, container, child, root } = await setUp('callout', false);
        const nested = mocks.BlockManager.blocks.find(block => block.id === 'c');

        if (nested === undefined) {
          throw new Error('missing container');
        }
        nested.parentId = 'r';
        root.appendChild(container);

        over(child, 90);

        expect(container.getAttribute('data-blok-drop-parent')).toBe('');
        expect(container.style.getPropertyValue('--drop-parent-left')).toBe('0px');
      });

      it('fades the tint out when the line moves to the page', async () => {
        const { container, root } = await setUp('callout', false);

        over(container.querySelector<HTMLElement>('[data-blok-element]') ?? container, 90);
        over(root, 90);

        expect(container.getAttribute('data-blok-drop-parent')).toBe('leaving');
      });

      it('takes the tint off when the drag leaves the editor', async () => {
        const { mocks, container, child } = await setUp('toggle', false);

        over(child, 90);

        const leave = new Event('dragleave', { bubbles: true, cancelable: true });

        Object.defineProperty(leave, 'relatedTarget', { value: null });
        mocks.holder.dispatchEvent(leave);

        expect(container.hasAttribute('data-blok-drop-parent')).toBe(false);
      });

      it('reads no layout again while the line stays in the same container', async () => {
        const { mocks, container, child } = await setUp('toggle', false);
        const outer = holderIn(mocks.holder);

        const inner = mocks.BlockManager.blocks.find(block => block.id === 'c');

        if (inner === undefined) {
          throw new Error('the container block is missing');
        }
        outer.appendChild(container);
        inner.parentId = 'o';
        mocks.BlockManager.blocks.push({ id: 'o', name: 'toggle', holder: outer, parentId: null, selected: false, tool: { isLayout: false, isDefault: false }, isEmpty: false } as TreeBlock);

        over(child, 90);

        const reads = vi.spyOn(container, 'getBoundingClientRect');

        over(child, 90);
        over(child, 92);

        expect(reads).not.toHaveBeenCalled();
      });

      it('never tints a layout piece such as a column', async () => {
        const { container, child } = await setUp('column', true);

        over(child, 90);

        expect(container.hasAttribute('data-blok-drop-parent')).toBe(false);
      });
    });

    it('switches data-drop-indicator edge based on pointer vertical position', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      paste.toggleReadOnly(false);

      const blockHolder = document.createElement('div');

      blockHolder.setAttribute('data-blok-element', '');
      Object.defineProperty(blockHolder, 'getBoundingClientRect', {
        value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
      });
      mocks.holder.appendChild(blockHolder);

      const dispatch = (clientY: number): void => {
        const dataTransfer = new MockDataTransfer({}, { length: 0 } as FileList, ['Files']);
        const event = new Event('dragover', { bubbles: true, cancelable: true });

        Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
        Object.defineProperty(event, 'clientX', { value: 50 });
        Object.defineProperty(event, 'clientY', { value: clientY });
        blockHolder.dispatchEvent(event);
      };

      dispatch(80);
      expect(blockHolder.getAttribute('data-drop-indicator')).toBe('bottom');

      dispatch(20);
      expect(blockHolder.getAttribute('data-drop-indicator')).toBe('top');
    });

    // Notion's file walk flips 26px down a 40px line, and its 65px audio card is below at 75%.
    it('flips the file-drop line where Notion does: 65% down any block', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      paste.toggleReadOnly(false);

      const holderOf = (height: number): HTMLElement => {
        const holder = document.createElement('div');

        holder.setAttribute('data-blok-element', '');
        Object.defineProperty(holder, 'getBoundingClientRect', {
          value: () => ({ top: 0, bottom: height, height, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
        });
        mocks.holder.appendChild(holder);

        return holder;
      };
      const dispatch = (holder: HTMLElement, clientY: number): string | null => {
        const dataTransfer = new MockDataTransfer({}, { length: 0 } as FileList, ['Files']);
        const event = new Event('dragover', { bubbles: true, cancelable: true });

        Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
        Object.defineProperty(event, 'clientX', { value: 50 });
        Object.defineProperty(event, 'clientY', { value: clientY });
        holder.dispatchEvent(event);

        return holder.getAttribute('data-drop-indicator');
      };

      const short = holderOf(40);

      expect(dispatch(short, 25)).toBe('top');
      expect(dispatch(short, 26)).toBe('bottom');

      const tall = holderOf(160);

      expect(dispatch(tall, 100)).toBe('top');
      expect(dispatch(tall, 120)).toBe('bottom');
    });

    it('indents the file-drop indicator by the container\'s own depth, not a nested list\'s', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      paste.toggleReadOnly(false);

      const container = document.createElement('div');

      container.setAttribute('data-blok-element', '');
      container.innerHTML =
        '<div data-blok-testid="own-part"></div>' +
        '<div data-blok-nested-blocks><div data-blok-element><div data-list-depth="2"></div></div></div>';
      Object.defineProperty(container, 'getBoundingClientRect', {
        value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
      });
      mocks.holder.appendChild(container);

      const ownPart = container.querySelector('[data-blok-testid="own-part"]');
      const dataTransfer = new MockDataTransfer({}, { length: 0 } as FileList, ['Files']);
      const event = new Event('dragover', { bubbles: true, cancelable: true });

      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
      Object.defineProperty(event, 'clientX', { value: 50 });
      Object.defineProperty(event, 'clientY', { value: 20 });
      ownPart?.dispatchEvent(event);

      expect(container.style.getPropertyValue('--drop-indicator-depth')).toBe('0');
    });

    it('clears data-drop-indicator after drop', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      paste.toggleReadOnly(false);

      const blockHolder = document.createElement('div');

      blockHolder.setAttribute('data-blok-element', '');
      Object.defineProperty(blockHolder, 'getBoundingClientRect', {
        value: () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) }),
      });
      mocks.holder.appendChild(blockHolder);

      mocks.BlockManager.currentBlock = { tool: { isDefault: true }, isEmpty: true, name: 'paragraph' };
      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(mocks.BlockManager.currentBlock);

      const dragOverDt = new MockDataTransfer({}, { length: 0 } as FileList, ['Files']);
      const dragOver = new Event('dragover', { bubbles: true, cancelable: true });

      Object.defineProperty(dragOver, 'dataTransfer', { value: dragOverDt });
      Object.defineProperty(dragOver, 'clientX', { value: 50 });
      Object.defineProperty(dragOver, 'clientY', { value: 20 });
      blockHolder.dispatchEvent(dragOver);

      expect(blockHolder.getAttribute('data-drop-indicator')).toBe('top');

      const dropDt = new MockDataTransfer({}, { length: 0 } as FileList, ['Files']);
      const drop = new Event('drop', { bubbles: true, cancelable: true });

      Object.defineProperty(drop, 'dataTransfer', { value: dropDt });
      mocks.holder.dispatchEvent(drop);

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(blockHolder.hasAttribute('data-drop-indicator')).toBe(false);
    });

    // Notion, measured: a dragged link shows the line and its drop inserts nothing.
    it('takes a URL-only drop and inserts nothing, so it never becomes an embed or inline text', async () => {
      const { paste, mocks } = createPaste();
      const patternCheck = vi.spyOn(PatternHandler.prototype, 'canHandle');

      await paste.prepare();
      paste.toggleReadOnly(false);

      mocks.BlockManager.currentBlock = { tool: { isDefault: true }, isEmpty: true, name: 'paragraph' };
      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(mocks.BlockManager.currentBlock);

      const url = 'http://plain.example/';
      const dropDt = new MockDataTransfer(
        { 'text/uri-list': url, 'text/plain': url },
        { length: 0 } as FileList,
        ['text/uri-list', 'text/plain']
      );
      const drop = new Event('drop', { bubbles: true, cancelable: true });

      Object.defineProperty(drop, 'dataTransfer', { value: dropDt });
      mocks.holder.dispatchEvent(drop);

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(drop.defaultPrevented).toBe(true);
      expect(patternCheck).not.toHaveBeenCalled();
      expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
      expect(mocks.BlockManager.insert).not.toHaveBeenCalled();
    });

    it('routes a URL in a file drop through the same pattern handler as a paste', async () => {
      const { paste, mocks } = createPaste();
      const patternCheck = vi.spyOn(PatternHandler.prototype, 'canHandle');

      await paste.prepare();
      paste.toggleReadOnly(false);

      mocks.BlockManager.currentBlock = { tool: { isDefault: true }, isEmpty: true, name: 'paragraph' };
      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(mocks.BlockManager.currentBlock);

      const url = 'http://plain.example/';
      const dropDt = new MockDataTransfer({ 'text/plain': url }, { length: 0 } as FileList, ['Files', 'text/plain']);
      const drop = new Event('drop', { bubbles: true, cancelable: true });

      Object.defineProperty(drop, 'dataTransfer', { value: dropDt });
      mocks.holder.dispatchEvent(drop);

      await vi.waitFor(() => {
        expect(patternCheck).toHaveBeenCalledWith(url);
      });
    });

    it('ignores drop during internal block drag', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      paste.toggleReadOnly(false);

      mocks.DragManager.isDragging = true;

      const file = new File(['x'], 'photo.png', { type: 'image/png' });
      const fileList = {
        length: 1,
        item(index: number): File | null {
          return index === 0 ? file : null;
        },
        [0]: file,
      } as unknown as FileList;
      const dataTransfer = new MockDataTransfer({}, fileList, ['Files']);
      const event = new Event('drop', { bubbles: true, cancelable: true });

      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });

      mocks.holder.dispatchEvent(event);

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
    });

    it('processes plain text via processText', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      mocks.BlockManager.currentBlock = {
        tool: {
          isDefault: true,
        },
        isEmpty: true,
      };

      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });

      await paste.processText('Hello world', false);

      expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);

      const [tool, event, shouldReplace] = mocks.BlockManager.paste.mock.calls[0];

      expect(tool).toBe('paragraph');
      expect(event).toBeInstanceOf(CustomEvent);
      expect(event.type).toBe('tag');
      expect(shouldReplace).toBe(true);
    });

    it('processes HTML via processText with isHTML flag', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      mocks.BlockManager.currentBlock = {
        tool: {
          isDefault: true,
        },
        isEmpty: true,
      };

      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });

      await paste.processText('<p>Hello world</p>', true);

      expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);

      const [tool, event, shouldReplace] = mocks.BlockManager.paste.mock.calls[0];

      expect(tool).toBe('paragraph');
      expect(event).toBeInstanceOf(CustomEvent);
      expect(event.type).toBe('tag');
      expect(shouldReplace).toBe(true);
    });

    it('detects native inputs when checking for native behaviour', () => {
      const { paste } = createPaste();

      const input = document.createElement('input');
      const div = document.createElement('div');

      expect((paste as unknown as { isNativeBehaviour(element: EventTarget): boolean }).isNativeBehaviour(input)).toBe(true);
      expect((paste as unknown as { isNativeBehaviour(element: EventTarget): boolean }).isNativeBehaviour(div)).toBe(false);
    });

    it('treats contenteditable="plaintext-only" elements as native behaviour', () => {
      const { paste } = createPaste();

      const codeEl = document.createElement('code');

      codeEl.setAttribute('contenteditable', 'plaintext-only');

      expect((paste as unknown as { isNativeBehaviour(element: EventTarget): boolean }).isNativeBehaviour(codeEl)).toBe(true);
    });

    it('treats a highlight span inside a plaintext-only host as native behaviour', () => {
      const { paste } = createPaste();
      const codeEl = document.createElement('code');
      const token = document.createElement('span');

      codeEl.setAttribute('contenteditable', 'plaintext-only');
      codeEl.appendChild(token);

      expect((paste as unknown as { isNativeBehaviour(element: EventTarget): boolean }).isNativeBehaviour(token)).toBe(true);
    });

    it('does not intercept paste when target is a plaintext-only contenteditable element', async () => {
      const { paste, mocks } = createPaste();

      const codeTool = {
        name: 'code',
        create: vi.fn(() => ({ onPaste: vi.fn() })),
        pasteConfig: { tags: ['PRE'], patterns: { code: /^```/ } },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('code', codeTool);
      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      // Create a contenteditable="plaintext-only" code element inside the holder
      const codeEl = document.createElement('code');

      codeEl.setAttribute('contenteditable', 'plaintext-only');
      codeEl.textContent = 'existing code';
      mocks.holder.appendChild(codeEl);

      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue({
        name: 'code',
        tool: { isDefault: false },
        isEmpty: false,
      });

      paste.toggleReadOnly(false);

      // Create a paste event targeting the plaintext-only contenteditable
      const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
      const clipboardData = new MockDataTransfer(
        { 'text/plain': 'pasted text' },
        {} as FileList,
        ['text/plain']
      );

      Object.defineProperty(event, 'clipboardData', { value: clipboardData });

      codeEl.dispatchEvent(event);

      await new Promise(resolve => setTimeout(resolve, 10));

      // Paste module should NOT have processed this — it should let the browser handle natively
      expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
      expect(mocks.Caret.insertContentAtCaretPosition).not.toHaveBeenCalled();
    });

    it('pastes a Blok block copy into a plaintext-only host as the blocks\' text, not the Markdown fence', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);
      await paste.prepare();

      const codeEl = document.createElement('code');

      codeEl.setAttribute('contenteditable', 'plaintext-only');
      codeEl.textContent = 'outer\nend';
      mocks.holder.appendChild(codeEl);
      // A selection only holds a range inside the document.
      document.body.appendChild(mocks.holder);

      const range = document.createRange();

      range.setStart(codeEl.firstChild ?? codeEl, 5);
      range.collapse(true);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);

      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue({ name: 'code', tool: { isDefault: false }, isEmpty: false });
      paste.toggleReadOnly(false);

      const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
      const blok = JSON.stringify([
        { id: 'a', tool: 'code', data: { code: '  inner()\n\tx', language: 'javascript' } },
        { id: 'b', tool: 'paragraph', data: { text: 'and <b>bold</b>' } },
      ]);
      const clipboardData = new MockDataTransfer(
        { 'application/x-blok': blok, 'text/plain': '```javascript\n  inner()\n\tx\n```\n\nand **bold**' },
        {} as FileList,
        ['application/x-blok', 'text/plain']
      );

      Object.defineProperty(event, 'clipboardData', { value: clipboardData });

      try {
        codeEl.dispatchEvent(event);
        await new Promise(resolve => setTimeout(resolve, 10));
      } finally {
        mocks.holder.remove();
      }

      expect(codeEl.textContent).toBe('outer  inner()\n\tx\nand bold\nend');
      expect(event.defaultPrevented).toBe(true);
      expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
    });

    // Firefox pastes by itself as soon as the listeners return, so anything later is too late.
    describe('what the browser is told before the listeners return', () => {
      const pasteInto = async (kind: 'text' | 'code' | 'input' | 'exception', options: { textSelection?: boolean; caretIn?: 'text' | 'code' | 'exception' } = {}): Promise<{
        prevented: boolean; mocks: PasteMocks; hosts: Record<string, HTMLElement>;
      }> => {
        const { paste, mocks } = createPaste();
        const hosts: Record<string, HTMLElement> = {
          text: document.createElement('div'),
          code: document.createElement('code'),
          input: document.createElement('input'),
          exception: document.createElement('div'),
        };

        hosts.text.setAttribute('contenteditable', 'true');
        hosts.exception.setAttribute('contenteditable', 'true');
        hosts.code.setAttribute('contenteditable', 'plaintext-only');
        mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);
        mocks.Tools.blockTools.set('exception', { name: 'exception', pasteConfig: false } as unknown as BlockToolAdapter);
        await paste.prepare();
        mocks.holder.append(...Object.values(hosts));
        document.body.appendChild(mocks.holder);

        const blockOf = (name: string): NonNullable<BlockManagerMock['currentBlock']> => ({
          name: name === 'text' ? 'paragraph' : name, tool: { isDefault: name === 'text', baseSanitizeConfig: {} }, isEmpty: false, currentInput: hosts[name],
        });

        if (options.textSelection === true) {
          await paste.load();
        }
        mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(blockOf(kind));
        mocks.CrossBlockSelection.textSelection = options.textSelection === true ? {} : null;
        if (options.caretIn !== undefined) {
          mocks.BlockManager.currentBlock = blockOf(options.caretIn);
          hosts[options.caretIn].textContent = 'kept ';
          window.getSelection()?.selectAllChildren(hosts[options.caretIn]);
          window.getSelection()?.collapseToEnd();
        }
        paste.toggleReadOnly(false);

        const event = new Event('paste', { bubbles: true, cancelable: true });

        Object.defineProperty(event, 'clipboardData', { value: new MockDataTransfer({ 'text/plain': 'pasted' }, {} as FileList, ['text/plain']) });
        try {
          hosts[kind].dispatchEvent(event);
          const prevented = event.defaultPrevented;

          await new Promise(resolve => setTimeout(resolve, 10));

          return { prevented, mocks, hosts };
        } finally {
          mocks.holder.remove();
        }
      };

      it('a plain paste is Blok\'s own', async () => {
        expect((await pasteInto('text')).prevented).toBe(true);
      });

      it.each(['code', 'input', 'exception'] as const)('a paste into %s stays the browser\'s', async (kind) => {
        expect((await pasteInto(kind)).prevented).toBe(false);
      });

      it('a paste over text of several blocks is Blok\'s own', async () => {
        expect((await pasteInto('text', { textSelection: true, caretIn: 'text' })).prevented).toBe(true);
      });

      it.each(['code', 'exception'] as const)('text pasted over several blocks lands when the caret ends in %s', async (caretIn) => {
        const { hosts, prevented } = await pasteInto('text', { textSelection: true, caretIn });

        expect(prevented).toBe(true);
        expect(hosts[caretIn].textContent).toBe('kept pasted');
      });

      it('text pasted over several blocks lands when the event came from code but the caret is in text', async () => {
        const { mocks } = await pasteInto('code', { textSelection: true, caretIn: 'text' });

        expect(mocks.Toolbar.moveAndOpen).toHaveBeenCalled();
      });
    });

    it('skips processing when event.defaultPrevented is true', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      // Set up a current block so the handler would normally proceed
      const div = document.createElement('div');

      mocks.holder.appendChild(div);
      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue({
        name: 'paragraph',
        tool: { isDefault: true },
        isEmpty: false,
      });

      // Register the paste listener
      paste.toggleReadOnly(false);

      // Create a paste event and call preventDefault() to simulate
      // that another handler (e.g., table grid paste) already handled it
      const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
      const clipboardData = new MockDataTransfer({ 'text/html': '<p>test</p>' }, {} as FileList, ['text/html']);

      Object.defineProperty(event, 'clipboardData', { value: clipboardData });

      event.preventDefault();

      // Dispatch the pre-prevented event
      div.dispatchEvent(event);

      // Allow any async handlers to settle
      await new Promise(resolve => setTimeout(resolve, 10));

      // processDataTransfer should NOT have been called
      expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
      expect(mocks.Toolbar.close).not.toHaveBeenCalled();
    });

    it('skips processing while a drag is in progress (regression: wrong-block-dropped)', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      const div = document.createElement('div');

      mocks.holder.appendChild(div);
      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue({
        name: 'paragraph',
        tool: { isDefault: true },
        isEmpty: false,
      });

      paste.toggleReadOnly(false);

      // Simulate active drag
      mocks.DragManager.isDragging = true;

      const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
      const clipboardData = new MockDataTransfer({ 'text/html': '<p>test</p>' }, {} as FileList, ['text/html']);

      Object.defineProperty(event, 'clipboardData', { value: clipboardData });

      div.dispatchEvent(event);

      await new Promise(resolve => setTimeout(resolve, 10));

      // Paste must not mutate the block array while DragController holds
      // live block references — otherwise the flat array is reshuffled under
      // the drag's feet and handleDrop operates on stale indices.
      expect(mocks.BlockManager.setCurrentBlockByChildNode).not.toHaveBeenCalled();
      expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
    });

    describe('over a block selection', () => {
      const setUp = async (): Promise<{ paste: Paste; mocks: PasteMocks; replacementInput: HTMLElement; processSpy: MockInstance<Paste['processDataTransfer']> }> => {
        const { paste, mocks } = createPaste();

        await paste.prepare();

        const replacementInput = document.createElement('div');
        const replacement = { id: 'target', name: 'paragraph', tool: { isDefault: true }, isEmpty: true, currentInput: replacementInput, parentId: null };
        const processSpy = vi.spyOn(paste, 'processDataTransfer').mockResolvedValue(undefined);

        mocks.BlockSelection.anyBlockSelected = true;
        // RULES E36: b and c are selected; the paste goes after c, not over them.
        mocks.BlockManager.blocks = [
          { id: 'a', selected: false, parentId: null },
          { id: 'b', selected: true, parentId: null },
          { id: 'c', selected: true, parentId: null },
        ];
        mocks.BlockManager.getBlockById.mockImplementation((id) => mocks.BlockManager.blocks.find(block => block.id === id));
        mocks.BlockManager.insert.mockImplementation(() => replacement);
        // As the real one: a cleared selection leaves no block selected.
        mocks.BlockSelection.clearSelection.mockImplementation(() => {
          mocks.BlockSelection.anyBlockSelected = false;
          mocks.BlockManager.blocks = mocks.BlockManager.blocks.map((block) => ({ ...block, selected: false }));
        });
        paste.toggleReadOnly(false);

        return { paste, mocks, replacementInput, processSpy };
      };

      const pasteEvent = (): ClipboardEvent => {
        const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;

        Object.defineProperty(event, 'clipboardData', {
          value: new MockDataTransfer({ 'text/plain': 'pasted' }, {} as FileList, ['text/plain']),
        });

        return event;
      };

      afterEach(() => {
        document.body.innerHTML = '';
      });

      it('pastes after the last selected block and keeps the selected blocks', async () => {
        const { mocks, replacementInput, processSpy } = await setUp();
        const selectedInput = document.createElement('div');

        mocks.holder.appendChild(selectedInput);
        document.body.appendChild(mocks.holder);

        const event = pasteEvent();

        selectedInput.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        await vi.waitFor(() => expect(processSpy).toHaveBeenCalledWith(expect.anything(), replacementInput, expect.objectContaining({ isPrepared: true })));
        expect(mocks.BlockManager.insert).toHaveBeenCalledWith({ placement: { parentId: null, afterId: 'c' } });
        expect(mocks.BlockManager.replaceSelectedBlocks).not.toHaveBeenCalled();
        expect(mocks.BlockManager.setCurrentBlockByChildNode).not.toHaveBeenCalled();
      });

      it('handles a paste fired at body while blocks are selected', async () => {
        const { mocks, replacementInput, processSpy } = await setUp();

        document.body.appendChild(mocks.holder);

        const event = pasteEvent();

        document.body.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        await vi.waitFor(() => expect(processSpy).toHaveBeenCalledWith(expect.anything(), replacementInput, expect.objectContaining({ isPrepared: true })));
        expect(mocks.BlockManager.insert).toHaveBeenCalledWith({ placement: { parentId: null, afterId: 'c' } });
      });

      it('leaves a paste fired at body alone when no block is selected', async () => {
        const { mocks, processSpy } = await setUp();

        mocks.BlockSelection.anyBlockSelected = false;
        mocks.BlockManager.blocks = mocks.BlockManager.blocks.map((block) => ({ ...block, selected: false }));
        document.body.appendChild(mocks.holder);

        const event = pasteEvent();

        document.body.dispatchEvent(event);
        await new Promise(resolve => setTimeout(resolve, 10));

        expect(event.defaultPrevented).toBe(false);
        expect(processSpy).not.toHaveBeenCalled();
        expect(mocks.BlockManager.replaceSelectedBlocks).not.toHaveBeenCalled();
      });

      it('leaves a paste into a host input outside the editor alone', async () => {
        const { mocks, processSpy } = await setUp();
        const hostInput = document.createElement('input');

        document.body.append(mocks.holder, hostInput);

        const event = pasteEvent();

        hostInput.dispatchEvent(event);
        await new Promise(resolve => setTimeout(resolve, 10));

        expect(event.defaultPrevented).toBe(false);
        expect(processSpy).not.toHaveBeenCalled();
        expect(mocks.BlockManager.replaceSelectedBlocks).not.toHaveBeenCalled();
      });

      it('keeps a cross-block text selection paste on its own path', async () => {
        const { paste, mocks } = await setUp();
        const input = document.createElement('div');

        await paste.load();
        mocks.CrossBlockSelection.textSelection = {};
        mocks.holder.appendChild(input);
        document.body.appendChild(mocks.holder);

        input.dispatchEvent(pasteEvent());
        await new Promise(resolve => setTimeout(resolve, 10));

        expect(mocks.BlockManager.replaceSelectedBlocks).not.toHaveBeenCalled();
      });

      it('stops listening on document in read-only mode', async () => {
        const { paste, mocks } = createPaste();

        paste.toggleReadOnly(false);
        paste.toggleReadOnly(true);

        expect(mocks.listeners.off).toHaveBeenCalledWith(document, 'paste', expect.any(Function));
      });
    });

    it('inserts raw plain text and bypasses markdown conversion when Shift is held (paste-without-formatting)', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      // Guard: markdown conversion must not run for the Shift paste.
      const markdownSpy = vi.spyOn(MarkdownHandler.prototype, 'handle').mockResolvedValue(true);

      const div = document.createElement('div');

      mocks.holder.appendChild(div);

      const currentBlock = {
        name: 'paragraph',
        tool: { isDefault: true, baseSanitizeConfig: {} },
        isEmpty: false,
        currentInput: document.createElement('div'),
      };

      mocks.BlockManager.currentBlock = currentBlock;
      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(currentBlock);

      paste.toggleReadOnly(false);

      // Cmd/Ctrl+Shift+V: the browser paste event itself carries no shiftKey,
      // so the module must track Shift via a preceding keydown.
      const keydown = new KeyboardEvent('keydown', { bubbles: true, shiftKey: true, key: 'v' });

      div.dispatchEvent(keydown);

      const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
      const clipboardData = new MockDataTransfer(
        { 'text/plain': '# Title', 'text/html': '<h1>Title</h1>' },
        {} as FileList,
        ['text/plain', 'text/html']
      );

      Object.defineProperty(event, 'clipboardData', { value: clipboardData });

      div.dispatchEvent(event);

      await new Promise(resolve => setTimeout(resolve, 10));

      // Markdown/HTML conversion is bypassed; the literal text is inserted.
      expect(markdownSpy).not.toHaveBeenCalled();
      expect(mocks.Caret.insertContentAtCaretPosition).toHaveBeenCalledWith('# Title');

      markdownSpy.mockRestore();
    });

    it('still converts markdown text on a normal paste (no Shift)', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      const markdownSpy = vi.spyOn(MarkdownHandler.prototype, 'handle').mockResolvedValue(true);

      const div = document.createElement('div');

      mocks.holder.appendChild(div);

      const currentBlock = {
        name: 'paragraph',
        tool: { isDefault: true, baseSanitizeConfig: {} },
        isEmpty: false,
        currentInput: document.createElement('div'),
      };

      mocks.BlockManager.currentBlock = currentBlock;
      mocks.BlockManager.setCurrentBlockByChildNode.mockReturnValue(currentBlock);

      paste.toggleReadOnly(false);

      const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
      const clipboardData = new MockDataTransfer(
        { 'text/plain': '# Title' },
        {} as FileList,
        ['text/plain']
      );

      Object.defineProperty(event, 'clipboardData', { value: clipboardData });

      div.dispatchEvent(event);

      await vi.waitFor(() => expect(markdownSpy).toHaveBeenCalledWith('# Title', expect.anything()), { timeout: 5000 });

      markdownSpy.mockRestore();
    });
  });

  describe('FilesHandler', () => {
    it('processes matched files via BlockManager and replaces current default block', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();

      // Register a file tool
      const imageTool = {
        name: 'imageTool',
        pasteConfig: {
          files: {
            extensions: ['png'],
            mimeTypes: ['image/*'],
          },
        },
        hasOnPasteHandler: true,
        baseSanitizeConfig: {},
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('imageTool', imageTool);

      // Re-prepare to reprocess tools
      await paste.prepare();

      mocks.BlockManager.currentBlock = {
        tool: {
          isDefault: true,
        },
        isEmpty: true,
      };

      const file = new File(['content'], 'example.png', { type: 'image/png' });
      const fileList = {
        length: 1,
        item(index: number): File | null {
          return index === 0 ? file : null;
        },
        [0]: file,
      } as unknown as FileList;

      const dataTransfer = new MockDataTransfer({}, fileList, ['Files']);

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);

      const [tool, event, shouldReplace] = mocks.BlockManager.paste.mock.calls[0] as [string, CustomEvent, boolean];

      expect(tool).toBe('imageTool');
      expect(event).toBeInstanceOf(CustomEvent);
      expect(event.type).toBe('file');
      expect((event.detail as { file: File }).file).toBe(file);
      expect(shouldReplace).toBe(true);
    });
  });

  describe('PatternHandler', () => {
    // URLs are routed to the link paste menu (covered separately); a non-URL
    // pattern still auto-substitutes its block on inline paste.
    it('substitutes a non-URL pattern match on inline paste and replaces current default block', async () => {
      const { paste, mocks } = createPaste();

      const patternTool = {
        name: 'link',
        pasteConfig: {
          patterns: {
            link: /^::link::$/,
          },
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('link', patternTool);

      await paste.prepare();

      mocks.BlockManager.currentBlock = {
        tool: {
          isDefault: true,
          baseSanitizeConfig: {},
        },
        isEmpty: true,
        name: 'paragraph',
        currentInput: document.createElement('div'),
      };

      mocks.BlockManager.paste.mockImplementation((_tool, _event, replace) => {
        expect(replace).toBe(true);

        return { id: 'link-block' };
      });

      const dataTransfer = new MockDataTransfer(
        { 'text/plain': '::link::' },
        { length: 0 } as FileList,
        ['text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);

      const [tool, event] = mocks.BlockManager.paste.mock.calls[0] as [string, CustomEvent];

      expect(tool).toBe('link');
      expect(event).toBeInstanceOf(CustomEvent);
      expect(event.type).toBe('pattern');
      expect((event.detail as { data: string; key: string }).data).toBe('::link::');
      expect((event.detail as { data: string; key: string }).key).toBe('link');
      expect(mocks.Caret.setToBlock).toHaveBeenCalledWith({ id: 'link-block' }, mocks.Caret.positions.END);
    });

    it('inserts sanitized inline content when no pattern matches and current input exists', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();

      const cleanSpy = vi.spyOn(sanitizer, 'clean').mockReturnValue('sanitized-content');

      mocks.BlockManager.currentBlock = {
        tool: {
          isDefault: false,
          baseSanitizeConfig: {
            b: {},
          },
        },
        isEmpty: false,
        name: 'paragraph',
        currentInput: document.createElement('div'),
      };

      const dataTransfer = new MockDataTransfer(
        {
          'text/plain': '<b>Example</b>',
          'text/html': '<b>Example</b>',
        },
        { length: 0 } as FileList,
        ['text/plain', 'text/html']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(cleanSpy).toHaveBeenCalled();
      expect(mocks.Caret.insertContentAtCaretPosition).toHaveBeenCalledWith('sanitized-content');
      expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
    });
  });

  describe('BlokDataHandler', () => {
    it('inserts sanitized Blok data and updates caret position', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      registerBlockTools(mocks.Tools, ['image', 'paragraph']);

      const sanitizeBlocksSpy = vi.spyOn(sanitizer, 'sanitizeBlocks').mockReturnValue([
        {
          tool: 'image',
          data: { src: 'image.png' },
        },
        {
          tool: 'paragraph',
          data: { text: 'Hello' },
        },
      ]);

      mocks.BlockManager.currentBlock = {
        tool: {
          isDefault: true,
        },
        isEmpty: true,
      };

      const insertedBlocks: Array<{ tool?: string; data?: unknown; replace?: boolean }> = [];

      mocks.BlockManager.insert.mockImplementation((payload) => {
        insertedBlocks.push(payload);

        return { id: `${payload.tool}-id` };
      });

      const dataTransfer = new MockDataTransfer(
        {
          'application/x-blok': JSON.stringify([
            {
              id: '1',
              tool: 'image',
              data: { src: 'image.png' },
            },
            {
              id: '2',
              tool: 'paragraph',
              data: { text: 'Hello' },
            },
          ]),
          'text/plain': '',
        },
        { length: 0 } as FileList,
        ['application/x-blok', 'text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(sanitizeBlocksSpy).toHaveBeenCalledTimes(1);
      expect(insertedBlocks).toEqual([
        {
          tool: 'image',
          data: { src: 'image.png' },
          replace: true,
          origin: 'paste',
        },
        {
          tool: 'paragraph',
          data: { text: 'Hello' },
          replace: false,
          origin: 'paste',
        },
      ]);
      expect(mocks.Caret.setToBlock).toHaveBeenNthCalledWith(1, { id: 'image-id' }, mocks.Caret.positions.END, 0, { onlyCurrent: true });
      expect(mocks.Caret.setToBlock).toHaveBeenNthCalledWith(2, { id: 'paragraph-id' }, mocks.Caret.positions.END);
    });

    it('inserts Blok data even when its plain text matches a tool pattern', async () => {
      const { paste, mocks } = createPaste();

      const patternTool = {
        name: 'embed',
        pasteConfig: {
          patterns: {
            url: /^https:\/\/example\.com$/,
          },
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('embed', patternTool);

      await paste.prepare();
      registerBlockTools(mocks.Tools, ['paragraph']);

      mocks.BlockManager.currentBlock = {
        tool: {
          isDefault: true,
          baseSanitizeConfig: {},
        },
        isEmpty: true,
        name: 'paragraph',
        currentInput: document.createElement('div'),
      };

      vi.spyOn(sanitizer, 'sanitizeBlocks').mockReturnValue([
        {
          tool: 'paragraph',
          data: { text: 'https://example.com' },
        },
      ]);

      mocks.BlockManager.insert.mockReturnValue({ id: 'paragraph-id' });

      // Simulate pasting Blok data that contains a URL
      const dataTransfer = new MockDataTransfer(
        {
          'application/x-blok': JSON.stringify([
            {
              id: '1',
              tool: 'paragraph',
              data: { text: 'https://example.com' },
            },
          ]),
          'text/plain': 'https://example.com',
          'text/html': '',
        },
        { length: 0 } as FileList,
        ['application/x-blok', 'text/plain', 'text/html']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
      expect(mocks.BlockManager.insert).toHaveBeenCalledWith({
        tool: 'paragraph',
        data: { text: 'https://example.com' },
        replace: true,
        origin: 'paste',
      });
    });

    it('uses Blok data directly when no pattern matches', async () => {
      const { paste, mocks } = createPaste();

      const patternTool = {
        name: 'embed',
        pasteConfig: {
          patterns: {
            youtube: /^https:\/\/www\.youtube\.com\/watch/,
          },
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('embed', patternTool);

      await paste.prepare();
      registerBlockTools(mocks.Tools, ['paragraph']);

      mocks.BlockManager.currentBlock = {
        tool: {
          isDefault: true,
        },
        isEmpty: true,
      };

      vi.spyOn(sanitizer, 'sanitizeBlocks').mockReturnValue([
        {
          tool: 'paragraph',
          data: { text: 'Hello world' },
        },
      ]);

      mocks.BlockManager.insert.mockReturnValue({ id: 'paragraph-id' });

      const dataTransfer = new MockDataTransfer(
        {
          'application/x-blok': JSON.stringify([
            {
              id: '1',
              tool: 'paragraph',
              data: { text: 'Hello world' },
            },
          ]),
          'text/plain': 'Hello world',
          'text/html': '',
        },
        { length: 0 } as FileList,
        ['application/x-blok', 'text/plain', 'text/html']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
      expect(mocks.BlockManager.insert).toHaveBeenCalledWith({
        tool: 'paragraph',
        data: { text: 'Hello world' },
        replace: true,
        origin: 'paste',
      });
    });

    it('uses Blok data when plain text does not match any pattern', async () => {
      const { paste, mocks } = createPaste();

      const patternTool = {
        name: 'embed',
        pasteConfig: {
          patterns: {
            url: /^https:\/\/example\.com$/,
          },
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('embed', patternTool);

      await paste.prepare();
      registerBlockTools(mocks.Tools, ['paragraph']);

      mocks.BlockManager.currentBlock = {
        tool: {
          isDefault: true,
        },
        isEmpty: true,
      };

      vi.spyOn(sanitizer, 'sanitizeBlocks').mockReturnValue([
        {
          tool: 'paragraph',
          data: { text: 'First block' },
        },
        {
          tool: 'paragraph',
          data: { text: 'Second block' },
        },
      ]);

      mocks.BlockManager.insert.mockReturnValue({ id: 'block-id' });

      const dataTransfer = new MockDataTransfer(
        {
          'application/x-blok': JSON.stringify([
            {
              id: '1',
              tool: 'paragraph',
              data: { text: 'First block' },
            },
            {
              id: '2',
              tool: 'paragraph',
              data: { text: 'Second block' },
            },
          ]),
          'text/plain': 'First block\n\nSecond block',
          'text/html': '',
        },
        { length: 0 } as FileList,
        ['application/x-blok', 'text/plain', 'text/html']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
      expect(mocks.BlockManager.insert).toHaveBeenCalledTimes(2);

      const firstCall = mocks.BlockManager.insert.mock.calls[0][0];
      const secondCall = mocks.BlockManager.insert.mock.calls[1][0];

      expect(firstCall).toEqual({
        tool: 'paragraph',
        data: { text: 'First block' },
        replace: true,
        origin: 'paste',
      });
      expect(secondCall).toEqual({
        tool: 'paragraph',
        data: { text: 'Second block' },
        replace: false,
        origin: 'paste',
      });

      expect(mocks.Caret.setToBlock).toHaveBeenCalledWith({ id: 'block-id' }, mocks.Caret.positions.END);
    });
  });

  describe('TextHandler', () => {
    it('splits plain text by new lines and creates entries', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      const textHandler = new TextHandler(
        paste as unknown as Paste['Blok'],
        (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
        (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
        { defaultBlock: 'paragraph' }
      );

      const result = (textHandler as unknown as { processPlain(plain: string): unknown[] }).processPlain('First\n\nSecond');

      expect(result).toHaveLength(2);
      expect(result[0]).toMatchObject({
        tool: 'paragraph',
      });
      expect((result[0] as { content: HTMLElement }).content).toHaveTextContent('First');
      expect((result[0] as { event: CustomEvent }).event.type).toBe('tag');
      expect((result[1] as { content: HTMLElement }).content).toHaveTextContent('Second');
    });

    it('filters out whitespace-only lines when processing plain text', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      const textHandler = new TextHandler(
        paste as unknown as Paste['Blok'],
        (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
        (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
        { defaultBlock: 'paragraph' }
      );

      const result = (textHandler as unknown as { processPlain(plain: string): unknown[] }).processPlain('line1\n   \nline2\n\nline3');

      // Whitespace-only lines should be filtered out
      expect(result).toHaveLength(3);
      expect((result[0] as { content: HTMLElement }).content).toHaveTextContent('line1');
      expect((result[1] as { content: HTMLElement }).content).toHaveTextContent('line2');
      expect((result[2] as { content: HTMLElement }).content).toHaveTextContent('line3');
    });

    it('filters out tabs-only lines when processing plain text', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      const textHandler = new TextHandler(
        paste as unknown as Paste['Blok'],
        (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
        (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
        { defaultBlock: 'paragraph' }
      );

      const result = (textHandler as unknown as { processPlain(plain: string): unknown[] }).processPlain('line1\n\t\t\nline2');

      expect(result).toHaveLength(2);
      expect((result[0] as { content: HTMLElement }).content).toHaveTextContent('line1');
      expect((result[1] as { content: HTMLElement }).content).toHaveTextContent('line2');
    });

    it('filters out mixed whitespace-only lines when processing plain text', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      const textHandler = new TextHandler(
        paste as unknown as Paste['Blok'],
        (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
        (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
        { defaultBlock: 'paragraph' }
      );

      const result = (textHandler as unknown as { processPlain(plain: string): unknown[] }).processPlain('line1\n \t \nline2');

      expect(result).toHaveLength(2);
      expect((result[0] as { content: HTMLElement }).content).toHaveTextContent('line1');
      expect((result[1] as { content: HTMLElement }).content).toHaveTextContent('line2');
    });
  });

  describe('HtmlHandler', () => {
    it('applies the link config to pasted anchors', async () => {
      const transformHref = vi.fn((href: string) => `https://public.example/?u=${encodeURIComponent(href)}`);
      const { paste, mocks } = createPaste({
        link: { target: '_top', rel: 'noreferrer', transformHref },
      });

      const defaultTool = {
        name: 'paragraph',
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.defaultTool = defaultTool;
      mocks.Tools.blockTools.set('paragraph', defaultTool);
      mocks.Tools.getAllInlineToolsSanitizeConfig.mockReturnValue({ a: { href: true, target: true, rel: true } });

      await paste.prepare();

      // Passthrough clean so the anchor survives sanitization in this unit test.
      vi.spyOn(sanitizer, 'clean').mockImplementation((html: string) => html);

      mocks.BlockManager.currentBlock = {
        tool: { isDefault: true },
        isEmpty: true,
      };
      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });

      const dataTransfer = new MockDataTransfer(
        {
          'text/html': '<p>See <a href="https://kb.internal/page">this</a></p>',
          'text/plain': 'See this',
        },
        {} as FileList,
        ['text/html', 'text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.paste).toHaveBeenCalled();

      const [, event] = mocks.BlockManager.paste.mock.calls[0];
      const detail = event.detail as { data: HTMLElement };
      const anchor = detail.data.querySelector('a');

      expect(transformHref).toHaveBeenCalledWith('https://kb.internal/page');
      expect(anchor?.getAttribute('href')).toBe('https://public.example/?u=https%3A%2F%2Fkb.internal%2Fpage');
      expect(anchor?.getAttribute('target')).toBe('_top');
      expect(anchor?.getAttribute('rel')).toBe('noreferrer');
    });

    it('preserves Google Docs bold/italic through processDataTransfer flow', async () => {
      const { paste, mocks } = createPaste();

      const defaultTool = {
        name: 'paragraph',
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.defaultTool = defaultTool;
      mocks.Tools.blockTools.set('paragraph', defaultTool);
      mocks.Tools.getAllInlineToolsSanitizeConfig.mockReturnValue({ b: {}, i: {}, a: { href: true } });

      await paste.prepare();

      // Mock clean to strip <span> tags (simulating real sanitizer behavior)
      vi.spyOn(sanitizer, 'clean').mockImplementation((html: string) => {
        return html.replace(/<\/?span[^>]*>/g, '');
      });

      mocks.BlockManager.currentBlock = {
        tool: { isDefault: true },
        isEmpty: true,
      };

      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });

      const googleDocsHtml = '<b id="docs-internal-guid-abc123"><div><span style="font-weight:700">bold text</span> and <span style="font-style:italic">italic text</span></div></b>';

      const dataTransfer = new MockDataTransfer(
        {
          'text/html': googleDocsHtml,
          'text/plain': 'bold text and italic text',
        },
        {} as FileList,
        ['text/html', 'text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.paste).toHaveBeenCalled();

      const [, event] = mocks.BlockManager.paste.mock.calls[0];
      const detail = event.detail as { data: HTMLElement };

      // Bold is normalized to <strong> at paste time (the html handler runs the
      // same legacy <b> → <strong> conversion the live editor applies), so Google
      // Docs bold survives as <strong>; italic is preserved as <i>.
      expect(detail.data.innerHTML).toContain('<strong>');
      expect(detail.data.innerHTML).toContain('<i>');
    });

    it('preserves <br> tags inside table cells during sanitization', async () => {
      const { paste, mocks } = createPaste();

      const tableTool = {
        name: 'table',
        pasteConfig: {
          tags: ['TABLE', 'TR', 'TH', 'TD'],
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.defaultTool = {
        name: 'paragraph',
        pasteConfig: {},
        baseSanitizeConfig: {},
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);
      mocks.Tools.blockTools.set('table', tableTool);

      await paste.prepare();

      mocks.BlockManager.currentBlock = {
        tool: { isDefault: true },
        isEmpty: true,
      };

      mocks.BlockManager.paste.mockReturnValue({ id: 'table-block' });

      const html = '<table><tr><td>line one<br>line two</td></tr></table>';

      await paste.processText(html, true);

      expect(mocks.BlockManager.paste).toHaveBeenCalled();

      const [, event] = mocks.BlockManager.paste.mock.calls[0];
      const detail = event.detail as { data: HTMLElement };

      const cellContent = detail.data.querySelector('td')?.innerHTML;

      expect(cellContent).toContain('<br>');
      expect(cellContent).toContain('line one');
      expect(cellContent).toContain('line two');
    });

    it('processes HTML fragments, default block content and substituted tags', async () => {
      const { paste, mocks } = createPaste();

      const defaultTool = {
        name: 'paragraph',
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      const headingTool = {
        name: 'header',
        pasteConfig: {
          tags: ['h1'],
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.defaultTool = defaultTool;
      mocks.Tools.blockTools.set('paragraph', defaultTool);
      mocks.Tools.blockTools.set('header', headingTool);

      await paste.prepare();

      const cleanSpy = vi.spyOn(sanitizer, 'clean').mockImplementation((html: string) => html.replace(/<script>.*?<\/script>/gi, ''));

      mocks.BlockManager.currentBlock = {
        tool: {
          isDefault: true,
        },
        isEmpty: true,
      };

      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });

      const html = '<span>Inline</span><div>Content</div><h1><script>bad()</script>Heading</h1>';

      await paste.processText(html, true);

      expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(3);
      expect(cleanSpy).toHaveBeenCalled();

      // Verify first call: inline span fragment (replaces default block)
      const [tool1, event1, shouldReplace1] = mocks.BlockManager.paste.mock.calls[0];
      expect(tool1).toBe('paragraph');
      expect(event1).toBeInstanceOf(CustomEvent);
      expect(event1.type).toBe('tag');
      expect(shouldReplace1).toBe(true);

      // Verify second call: div (inserted without replacement, no initial data)
      const [tool2, event2, shouldReplace2, toolData2] = mocks.BlockManager.paste.mock.calls[1];
      expect(tool2).toBe('paragraph');
      expect(event2).toBeInstanceOf(CustomEvent);
      expect(event2.type).toBe('tag');
      expect(shouldReplace2).toBe(false);
      expect(toolData2).toBeUndefined();

      // Verify third call: h1 (substituted with header tool, inserted without replacement)
      const [tool3, event3, shouldReplace3, toolData3] = mocks.BlockManager.paste.mock.calls[2];
      expect(tool3).toBe('header');
      expect(event3).toBeInstanceOf(CustomEvent);
      expect(event3.type).toBe('tag');
      expect(shouldReplace3).toBe(false);
      expect(toolData3).toBeUndefined();
    });

    it('processes multi-table HTML as separate table blocks via processText', async () => {
      const { paste, mocks } = createPaste();

      const tableTool = {
        name: 'table',
        pasteConfig: {
          tags: ['TABLE', 'TR', 'TH', 'TD'],
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      const defaultTool = {
        name: 'paragraph',
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.defaultTool = defaultTool;
      mocks.Tools.blockTools.set('paragraph', defaultTool);
      mocks.Tools.blockTools.set('table', tableTool);

      await paste.prepare();

      mocks.BlockManager.currentBlock = {
        tool: { isDefault: true },
        isEmpty: true,
      };

      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });

      const html = '<p>Intro</p><table><tr><td>Table 1</td></tr></table><p>Middle</p><table><tr><td>Table 2</td></tr></table>';

      await paste.processText(html, true);

      const tableCalls = mocks.BlockManager.paste.mock.calls.filter(
        ([tool]) => tool === 'table'
      );

      expect(tableCalls.length).toBe(2);

      // Verify first table content
      const firstTableEvent = tableCalls[0][1];
      const firstTableData = (firstTableEvent.detail as { data: HTMLElement }).data;

      expect(firstTableData.querySelector('td')?.textContent).toBe('Table 1');

      // Verify second table content
      const secondTableEvent = tableCalls[1][1];
      const secondTableData = (secondTableEvent.detail as { data: HTMLElement }).data;

      expect(secondTableData.querySelector('td')?.textContent).toBe('Table 2');
    });

    it('keeps structural and tool tags in the first sanitize pass when a custom global sanitizer is configured', async () => {
      const { paste, mocks } = createPaste({
        sanitizer: { b: true, a: { href: true } } as unknown as SanitizerConfig,
      });

      const tableTool = {
        name: 'table',
        pasteConfig: {
          tags: [
            'TABLE',
            'TR',
            { TH: { colspan: true, rowspan: true } },
            { TD: { colspan: true, rowspan: true } },
          ],
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      const headerTool = {
        name: 'header',
        pasteConfig: {
          tags: ['H1', 'H2', 'H3'],
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      const listTool = {
        name: 'list',
        pasteConfig: {
          tags: ['OL', 'UL', 'LI'],
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      const defaultTool = {
        name: 'paragraph',
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.defaultTool = defaultTool;
      mocks.Tools.blockTools.set('paragraph', defaultTool);
      mocks.Tools.blockTools.set('table', tableTool);
      mocks.Tools.blockTools.set('header', headerTool);
      mocks.Tools.blockTools.set('list', listTool);

      await paste.prepare();

      mocks.BlockManager.currentBlock = {
        tool: { isDefault: true },
        isEmpty: true,
      };

      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });

      const html = '<h2>title</h2><table><tbody><tr><td colspan="2">X</td><td>Y</td></tr></tbody></table><ul><li>item</li></ul>';

      const dataTransfer = new MockDataTransfer(
        {
          'text/html': html,
          'text/plain': 'title\nX\tY\nitem',
        },
        {} as FileList,
        ['text/html', 'text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      const pastedTools = mocks.BlockManager.paste.mock.calls.map(([tool]) => tool);

      expect(pastedTools).toContain('header');
      expect(pastedTools).toContain('table');
      expect(pastedTools).toContain('list');

      const tableCall = mocks.BlockManager.paste.mock.calls.find(([tool]) => tool === 'table');
      const tableData = (tableCall?.[1].detail as { data: HTMLElement }).data;

      expect(tableData.querySelector('td')?.getAttribute('colspan')).toBe('2');

      const headerCall = mocks.BlockManager.paste.mock.calls.find(([tool]) => tool === 'header');
      const headerData = (headerCall?.[1].detail as { data: HTMLElement }).data;

      expect(headerData.textContent).toContain('title');
    });

    it('lets a custom global sanitizer restrict attributes for tags it does specify in the first pass', async () => {
      const { paste, mocks } = createPaste({
        sanitizer: { a: { href: true } } as unknown as SanitizerConfig,
      });

      const defaultTool = {
        name: 'paragraph',
        pasteConfig: {},
        // Downstream per-fragment sanitize keeps anchors, so the final result
        // reflects what the whole-document first pass let through.
        baseSanitizeConfig: { a: { href: true, target: true } },
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.defaultTool = defaultTool;
      mocks.Tools.blockTools.set('paragraph', defaultTool);
      mocks.Tools.getAllInlineToolsSanitizeConfig.mockReturnValue({
        a: { href: true, target: true },
      });

      await paste.prepare();

      mocks.BlockManager.currentBlock = {
        tool: { isDefault: true },
        isEmpty: true,
      };

      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });

      const dataTransfer = new MockDataTransfer(
        {
          'text/html': '<p>See <a href="https://example.com" target="_blank">link</a></p>',
          'text/plain': 'See link',
        },
        {} as FileList,
        ['text/html', 'text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.paste).toHaveBeenCalled();

      const [, event] = mocks.BlockManager.paste.mock.calls[0];
      const anchor = (event.detail as { data: HTMLElement }).data.querySelector('a');

      expect(anchor?.getAttribute('href')).toBe('https://example.com');
      // The user's global rule for <a> (href only) wins over the inline tools'
      // config, so target is stripped in the first pass.
      expect(anchor?.getAttribute('target')).toBeNull();
    });

    it('processes multi-table Google Docs HTML through full processDataTransfer flow', async () => {
      const { paste, mocks } = createPaste();

      const tableTool = {
        name: 'table',
        pasteConfig: {
          tags: ['TABLE', 'TR', 'TH', 'TD'],
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      const defaultTool = {
        name: 'paragraph',
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.defaultTool = defaultTool;
      mocks.Tools.blockTools.set('paragraph', defaultTool);
      mocks.Tools.blockTools.set('table', tableTool);

      await paste.prepare();

      mocks.BlockManager.currentBlock = {
        tool: { isDefault: true },
        isEmpty: true,
      };

      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });

      const googleDocsHtml = [
        '<meta charset="utf-8">',
        '<b style="font-weight:normal;" id="docs-internal-guid-abc123">',
        '<p dir="ltr"><span>Intro</span></p>',
        '<div dir="ltr" align="left">',
        '<table><tbody>',
        // Two rows per table: a lone-cell gdocs table is unwrapped as a layout
        // callout box, so multi-row text-only tables keep these genuine tables.
        '<tr><td><p><span>T1 Cell</span></p></td></tr>',
        '<tr><td><p><span>T1 Row 2</span></p></td></tr>',
        '</tbody></table></div>',
        '<p dir="ltr"><span>Middle</span></p>',
        '<div dir="ltr" align="left">',
        '<table><tbody>',
        '<tr><td><p><span>T2 Cell</span></p></td></tr>',
        '<tr><td><p><span>T2 Row 2</span></p></td></tr>',
        '</tbody></table></div>',
        '</b>',
      ].join('');

      const dataTransfer = new MockDataTransfer(
        {
          'text/html': googleDocsHtml,
          'text/plain': 'Intro\nT1 Cell\nT1 Row 2\nMiddle\nT2 Cell\nT2 Row 2',
        },
        {} as FileList,
        ['text/html', 'text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      const tableCalls = mocks.BlockManager.paste.mock.calls.filter(
        ([tool]) => tool === 'table'
      );

      expect(tableCalls.length).toBe(2);
    });
  });

  describe('Handler priority system', () => {
    it('uses correct handler priority for different data types', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      await paste.prepare();

      // The handlers live in the paste pipeline, which loads on the first paste.
      const engine = await (paste as unknown as { engine: () => Promise<unknown> }).engine();
      const handlers = (engine as { handlers: unknown[] }).handlers;

      expect(handlers).toBeDefined();
      expect(handlers.length).toBeGreaterThan(0);

      // BlokDataHandler should have highest priority (100)
      const blokHandler = handlers.find((h): h is BlokDataHandler => h instanceof BlokDataHandler);
      expect(blokHandler).toBeDefined();

      // TableCellsHandler should have priority 90
      const tableCellsHandler = handlers.find((h): h is TableCellsHandler => h instanceof TableCellsHandler);
      expect(tableCellsHandler).toBeDefined();

      // FilesHandler should have priority 80
      const filesHandler = handlers.find((h): h is FilesHandler => h instanceof FilesHandler);
      expect(filesHandler).toBeDefined();

      // PatternHandler should have priority 60
      const patternHandler = handlers.find((h): h is PatternHandler => h instanceof PatternHandler);
      expect(patternHandler).toBeDefined();

      // MarkdownHandler should have priority 30
      const markdownHandler = handlers.find((h): h is MarkdownHandler => h instanceof MarkdownHandler);
      expect(markdownHandler).toBeDefined();

      // HtmlHandler should have priority 40
      const htmlHandler = handlers.find((h): h is HtmlHandler => h instanceof HtmlHandler);
      expect(htmlHandler).toBeDefined();

      // PlainGridHandler runs before Markdown, so a `#` in a cell stays text
      const plainGridHandler = handlers.find((h): h is PlainGridHandler => h instanceof PlainGridHandler);
      expect(plainGridHandler).toBeDefined();

      // TextHandler should have lowest priority (10)
      const textHandler = handlers.find((h): h is TextHandler => h instanceof TextHandler);
      expect(textHandler).toBeDefined();

      // Verify order - highest priority first
      expect(handlers[0]).toBe(blokHandler);
      expect(handlers[1]).toBe(tableCellsHandler);
      expect(handlers[2]).toBe(filesHandler);
      expect(handlers[3]).toBe(patternHandler);
      expect(handlers[4]).toBe(htmlHandler);
      expect(handlers[5]).toBe(plainGridHandler);
      expect(handlers[6]).toBe(markdownHandler);
      expect(handlers[7]).toBe(textHandler);
    });

    it('prefers HtmlHandler over MarkdownHandler when paste carries both rich HTML and markdown-like text (Notion paste)', async () => {
      const { paste, mocks } = createPaste();

      const defaultTool = {
        name: 'paragraph',
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.defaultTool = defaultTool;
      mocks.Tools.blockTools.set('paragraph', defaultTool);

      await paste.prepare();

      // Keep the cleaned HTML as real HTML so HtmlHandler is eligible.
      vi.spyOn(sanitizer, 'clean').mockImplementation((html: string) => html);

      mocks.BlockManager.currentBlock = {
        tool: { isDefault: true },
        isEmpty: true,
      };
      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });

      // MarkdownHandler routes through insertMany/composeBlock; if it wrongly
      // wins, these run instead of BlockManager.paste.
      const insertMany = vi.fn();
      const composeBlock = vi.fn(() => ({ id: 'composed' }));
      (mocks.BlockManager as unknown as { insertMany: unknown }).insertMany = insertMany;
      (mocks.BlockManager as unknown as { composeBlock: unknown }).composeBlock = composeBlock;

      // Notion's clipboard ships rich HTML *and* a markdown plain-text twin
      // (note the `# ` heading and `**bold**` markdown signals).
      const html = '<h1>Heading</h1><p>Some <strong>bold</strong> words</p>';
      const plain = '# Heading\n\nSome **bold** words';

      const dataTransfer = new MockDataTransfer(
        {
          'text/html': html,
          'text/plain': plain,
        },
        {} as FileList,
        ['text/html', 'text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      // HtmlHandler (priority 40) must win over MarkdownHandler (priority 30).
      expect(mocks.BlockManager.paste).toHaveBeenCalled();
      expect(insertMany).not.toHaveBeenCalled();
    });

    describe('html that cleans down to its plain text', () => {
      const pasteWith = async (data: Record<string, string>): Promise<{ markdown: ReturnType<typeof vi.fn>; text: ReturnType<typeof vi.fn> }> => {
        const { paste, mocks } = createPaste();

        mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);
        await paste.prepare();

        const markdown = vi.spyOn(MarkdownHandler.prototype, 'handle').mockResolvedValue(true);
        const plain = vi.spyOn(TextHandler.prototype, 'handle').mockResolvedValue(true);
        const text = vi.spyOn(TextHandler.prototype, 'handleLiteralText').mockResolvedValue(true);

        await paste.processDataTransfer(new MockDataTransfer(data, {} as FileList, Object.keys(data)));

        // The html's text has its own entry, so the shared plain-text input never carries it.
        expect(plain).not.toHaveBeenCalled();

        return { markdown, text };
      };

      it('pastes markdown-looking text literally when the html flavour is the same text', async () => {
        const literal = '# not a heading **not bold** - not list';
        const { markdown, text } = await pasteWith({ 'text/html': literal, 'text/plain': literal });

        expect(markdown).not.toHaveBeenCalled();
        expect(text).toHaveBeenCalledWith(literal, expect.anything());
      });

      it('pastes markdown-looking text literally when the html is one span the sanitizer unwraps', async () => {
        const { markdown, text } = await pasteWith({
          'text/html': '<meta charset="utf-8"><span style="color: rgb(0, 0, 0);"># not a heading **not bold**</span>',
          'text/plain': '# not a heading **not bold**',
        });

        expect(markdown).not.toHaveBeenCalled();
        expect(text).toHaveBeenCalledWith('# not a heading **not bold**', expect.anything());
      });

      it('keeps the non-breaking spaces the html carries and text/plain lost', async () => {
        const { text } = await pasteWith({
          'text/html': '<meta charset="utf-8"><span style="color: rgb(0, 0, 0);">a&nbsp;b&nbsp;&nbsp;c d</span>',
          'text/plain': 'a b  c d',
        });

        expect(text).toHaveBeenCalledWith('a b  c d', expect.anything());
      });

      it('still converts markdown from a plain-only clipboard', async () => {
        const { markdown } = await pasteWith({ 'text/plain': '# Heading' });

        expect(markdown).toHaveBeenCalledWith('# Heading', expect.anything());
      });
    });

    it('BlokDataHandler returns priority 100 for valid JSON', () => {
      const { paste } = createPaste();

      const handler = new BlokDataHandler(
        paste as unknown as Paste['Blok'],
        (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
        (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
        {}
      );

      const validJson = JSON.stringify([{ tool: 'paragraph', data: { text: 'test' } }]);

      expect(handler.canHandle(validJson)).toBe(100);
      expect(handler.canHandle('not json')).toBe(0);
      expect(handler.canHandle(123)).toBe(0);
    });

    it('FilesHandler returns priority 80 for DataTransfer with files', () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);

      const handler = new FilesHandler(
        paste as unknown as Paste['Blok'],
        (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
        (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
      );

      const file = new File(['content'], 'test.png', { type: 'image/png' });
      const dataTransferWithFiles = new MockDataTransfer({}, {
        length: 1,
        0: file,
        item: (index: number) => index === 0 ? file : null,
        [Symbol.iterator]: () => [file].values(),
      }, ['Files']);

      const dataTransferWithoutFiles = new MockDataTransfer({}, { length: 0 } as FileList, ['text/plain']);

      expect(handler.canHandle(dataTransferWithFiles)).toBe(80);
      expect(handler.canHandle(dataTransferWithoutFiles)).toBe(0);
      expect(handler.canHandle('string')).toBe(0);
    });

    it('PatternHandler returns priority 60 for matching patterns', async () => {
      const { paste, mocks } = createPaste();

      const patternTool = {
        name: 'link',
        pasteConfig: {
          patterns: {
            url: /^https:\/\/example\.com$/,
          },
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('link', patternTool);

      await paste.prepare();

      const handler = new PatternHandler(
        paste as unknown as Paste['Blok'],
        (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
        (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
      );

      expect(handler.canHandle('https://example.com')).toBe(60);
      expect(handler.canHandle('no match')).toBe(0);
      expect(handler.canHandle(123)).toBe(0);
    });

    it('HtmlHandler returns priority 40 for HTML strings', () => {
      const { paste } = createPaste();

      const handler = new HtmlHandler(
        paste as unknown as Paste['Blok'],
        (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
        (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
      );

      expect(handler.canHandle('<p>Hello</p>')).toBe(40);
      expect(handler.canHandle('   <p>Hello</p>   ')).toBe(40);
      expect(handler.canHandle('plain text')).toBe(0);
      expect(handler.canHandle('')).toBe(0);
      expect(handler.canHandle(123)).toBe(0);
    });

    it('TextHandler returns priority 10 for any string', () => {
      const { paste } = createPaste();

      const handler = new TextHandler(
        paste as unknown as Paste['Blok'],
        (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
        (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
        { defaultBlock: 'paragraph' }
      );

      expect(handler.canHandle('any string')).toBe(10);
      expect(handler.canHandle('')).toBe(0);
      expect(handler.canHandle(123)).toBe(0);
    });
  });

  describe('ToolRegistry edge cases', () => {
    it('returns undefined when finding tool for non-existent tag', async () => {
      const { paste } = createPaste();
      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.findToolForTag('NONEXISTENT')).toBeUndefined();
      expect(toolRegistry.findToolForTag('')).toBeUndefined();
    });

    it('returns undefined when finding tool for file with no matching tool', () => {
      const toolsCollection = new ToolsCollection<BlockToolAdapter>();
      const toolRegistry = new ToolRegistry(toolsCollection, {});

      const unknownFile = new File(['content'], 'unknown.xyz', { type: 'application/unknown' });
      expect(toolRegistry.findToolForFile(unknownFile)).toBeUndefined();
    });

    it('finds tool for file by extension only', async () => {
      const fileTool = {
        name: 'image',
        pasteConfig: {
          files: {
            extensions: ['png', 'jpg'],
            mimeTypes: [],
          },
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      const toolsCollection = new ToolsCollection<BlockToolAdapter>([['image', fileTool]]);
      const toolRegistry = new ToolRegistry(toolsCollection, {});

      await toolRegistry.processTools();

      const pngFile = new File(['content'], 'test.png', { type: 'image/png' });
      const jpgFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      const txtFile = new File(['content'], 'test.txt', { type: 'text/plain' });

      expect(toolRegistry.findToolForFile(pngFile)).toBe('image');
      expect(toolRegistry.findToolForFile(jpgFile)).toBe('image');
      expect(toolRegistry.findToolForFile(txtFile)).toBeUndefined();
    });

    it('finds tool for file by MIME type with wildcard', async () => {
      const fileTool = {
        name: 'image',
        pasteConfig: {
          files: {
            extensions: [],
            mimeTypes: ['image/*'],
          },
        },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      const toolsCollection = new ToolsCollection<BlockToolAdapter>([['image', fileTool]]);
      const toolRegistry = new ToolRegistry(toolsCollection, {});

      await toolRegistry.processTools();

      const pngFile = new File(['content'], 'test.png', { type: 'image/png' });
      const jpegFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      const txtFile = new File(['content'], 'test.txt', { type: 'text/plain' });

      expect(toolRegistry.findToolForFile(pngFile)).toBe('image');
      expect(toolRegistry.findToolForFile(jpegFile)).toBe('image');
      expect(toolRegistry.findToolForFile(txtFile)).toBeUndefined();
    });

    it('returns undefined when finding tool for non-existent pattern', async () => {
      const { paste } = createPaste();
      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.findToolForPattern('no match here')).toBeUndefined();
      expect(toolRegistry.findToolForPattern('')).toBeUndefined();
    });

    it('returns empty array for tool with no tags', async () => {
      const { paste, mocks } = createPaste();

      const tool = {
        name: 'no-tags',
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('no-tags', tool);
      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.getToolTags('no-tags')).toEqual([]);
      expect(toolRegistry.getToolTags('nonexistent')).toEqual([]);
    });

    it('returns true for tool in exception list', async () => {
      const { paste, mocks } = createPaste();

      const tool = {
        name: 'exception-tool',
        pasteConfig: false,
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      mocks.Tools.blockTools.set('exception-tool', tool);
      await paste.prepare();

      const toolRegistry = (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry;

      expect(toolRegistry.isException('exception-tool')).toBe(true);
      expect(toolRegistry.isException('nonexistent')).toBe(false);
    });
  });

  describe('Paste constants utilities', () => {
    describe('collectTagNames', () => {
      it('returns array with single tag name when input is string', () => {
        expect(collectTagNames('DIV')).toEqual(['DIV']);
        expect(collectTagNames('p')).toEqual(['p']);
      });

      it('returns array of keys when input is object', () => {
        const config1: SanitizerConfig = { 'p': {}, 'div': { class: 'test' } };
        const config2: SanitizerConfig = { 'table': {} };

        expect(collectTagNames(config1)).toEqual(['p', 'div']);
        expect(collectTagNames(config2)).toEqual(['table']);
      });

      it('returns empty array for null input at runtime', () => {
        expect(collectTagNames(null as unknown as SanitizerConfig)).toEqual([]);
      });

      it('returns empty array for undefined input at runtime', () => {
        expect(collectTagNames(undefined as unknown as SanitizerConfig)).toEqual([]);
      });

      it('returns empty array for non-object non-string input at runtime', () => {
        expect(collectTagNames(123 as unknown as SanitizerConfig)).toEqual([]);
        expect(collectTagNames(true as unknown as SanitizerConfig)).toEqual([]);
        expect(collectTagNames([] as unknown as SanitizerConfig)).toEqual([]);
      });
    });

    describe('SAFE_STRUCTURAL_TAGS', () => {
      it('contains all expected table tags', () => {
        expect(SAFE_STRUCTURAL_TAGS.has('table')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('thead')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('tbody')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('tfoot')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('tr')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('th')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('td')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('caption')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('colgroup')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('col')).toBe(true);
      });

      it('contains all expected list tags', () => {
        expect(SAFE_STRUCTURAL_TAGS.has('ul')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('ol')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('li')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('dl')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('dt')).toBe(true);
        expect(SAFE_STRUCTURAL_TAGS.has('dd')).toBe(true);
      });

      it('does not contain non-structural tags', () => {
        expect(SAFE_STRUCTURAL_TAGS.has('div')).toBe(false);
        expect(SAFE_STRUCTURAL_TAGS.has('span')).toBe(false);
        expect(SAFE_STRUCTURAL_TAGS.has('p')).toBe(false);
        expect(SAFE_STRUCTURAL_TAGS.has('h1')).toBe(false);
        expect(SAFE_STRUCTURAL_TAGS.has('b')).toBe(false);
        expect(SAFE_STRUCTURAL_TAGS.has('i')).toBe(false);
        expect(SAFE_STRUCTURAL_TAGS.has('a')).toBe(false);
      });
    });
  });

  describe('SanitizerConfigBuilder', () => {
    let builder: SanitizerConfigBuilder;

    beforeEach(() => {
      builder = new SanitizerConfigBuilder(
        new Map() as unknown as SanitizerConfigBuilder['tools'],
        {}
      );
    });

    it('buildToolsTagsConfig creates config with lowercase tag names', () => {
      const toolsTags: { [tag: string]: TagSubstitute } = {
        'P': { tool: {} as BlockToolAdapter, sanitizationConfig: {} },
        'DIV': { tool: {} as BlockToolAdapter, sanitizationConfig: { class: 'test' } },
        'H1': { tool: {} as BlockToolAdapter },
      };

      const result = builder.buildToolsTagsConfig(toolsTags);

      expect(result).toEqual({
        'p': {},
        'div': { class: 'test' },
        'h1': {},
      });
    });

    it('buildToolsTagsConfig uses empty config when sanitizationConfig is undefined', () => {
      const toolsTags = {
        'SPAN': { tool: {} as BlockToolAdapter },
      };

      const result = builder.buildToolsTagsConfig(toolsTags);

      expect(result).toEqual({
        'span': {},
      });
    });

    it('getStructuralTagsConfig detects table tags in HTML', () => {
      const html = '<table><thead><tr><th>Header</th></tr></thead><tbody><tr><td>Data</td></tr></tbody></table>';
      const wrapper = document.createElement('div');
      wrapper.innerHTML = html;

      const result = builder.getStructuralTagsConfig(wrapper);

      expect(result).toEqual({
        'table': {},
        'thead': {},
        'tbody': {},
        'tr': {},
        'th': {},
        'td': {},
      });
    });

    it('getStructuralTagsConfig detects list tags in HTML', () => {
      const html = '<ul><li>Item 1</li><li>Item 2</li></ul><ol><li>Ordered</li></ol>';
      const wrapper = document.createElement('div');
      wrapper.innerHTML = html;

      const result = builder.getStructuralTagsConfig(wrapper);

      // li keeps its paste-metadata attributes (depth/style stamps) — see
      // STRUCTURAL_TAG_ATTRIBUTES.
      expect(result).toEqual({
        'ul': {},
        'li': { style: true, 'aria-level': true, 'data-list-style': true, 'data-list-start': true },
        'ol': { start: true },
      });
    });

    it('getStructuralTagsConfig detects definition list tags', () => {
      const html = '<dl><dt>Term</dt><dd>Definition</dd></dl>';
      const wrapper = document.createElement('div');
      wrapper.innerHTML = html;

      const result = builder.getStructuralTagsConfig(wrapper);

      expect(result).toEqual({
        'dl': {},
        'dt': {},
        'dd': {},
      });
    });

    it('getStructuralTagsConfig handles nested structural tags', () => {
      const html = '<table><tr><td><ul><li>Nested</li></ul></td></tr></table>';
      const wrapper = document.createElement('div');
      wrapper.innerHTML = html;

      const result = builder.getStructuralTagsConfig(wrapper);

      // Note: browser automatically adds tbody to tables
      expect(result).toEqual({
        'table': {},
        'tbody': {},
        'tr': {},
        'td': {},
        'ul': {},
        'li': { style: true, 'aria-level': true, 'data-list-style': true, 'data-list-start': true },
      });
    });

    it('getStructuralTagsConfig ignores non-structural tags', () => {
      const html = '<div><span>Text</span><p>Paragraph</p><b>Bold</b></div>';
      const wrapper = document.createElement('div');
      wrapper.innerHTML = html;

      const result = builder.getStructuralTagsConfig(wrapper);

      expect(result).toEqual({});
    });

    it('getStructuralTagsConfig handles empty element', () => {
      const emptyElement = document.createElement('div');

      const result = builder.getStructuralTagsConfig(emptyElement);

      expect(result).toEqual({});
    });

    it('buildToolConfig returns empty config when pasteConfig is false', () => {
      const tool = {
        pasteConfig: false,
      } as unknown as BlockToolAdapter;

      const result = builder.buildToolConfig(tool);

      expect(result).toEqual({});
    });

    it('buildToolConfig extracts tags from string array', () => {
      const tool = {
        pasteConfig: {
          tags: ['P', 'DIV', 'H1'],
        },
      } as unknown as BlockToolAdapter;

      const result = builder.buildToolConfig(tool);

      expect(result).toEqual({
        'p': {},
        'div': {},
        'h1': {},
      });
    });

    it('buildToolConfig extracts tags and sanitization configs from object', () => {
      const tool = {
        pasteConfig: {
          tags: [
            { 'p': { class: 'paragraph' } },
            { 'div': { id: true } },
          ],
        },
      } as unknown as BlockToolAdapter;

      const result = builder.buildToolConfig(tool);

      expect(result).toEqual({
        'p': { class: 'paragraph' },
        'div': { id: true },
      });
    });

    it('buildToolConfig handles mixed string and config array', () => {
      const tool = {
        pasteConfig: {
          tags: [
            'P',
            { 'div': { class: 'wrapper' } },
            'SPAN',
          ],
        },
      } as unknown as BlockToolAdapter;

      const result = builder.buildToolConfig(tool);

      expect(result).toEqual({
        'p': {},
        'div': { class: 'wrapper' },
        'span': {},
      });
    });

    it('buildToolConfig handles nested tag object with multiple tags', () => {
      const tool = {
        pasteConfig: {
          tags: [
            {
              'table': {
                'tr': {
                  'td': {},
                },
              },
            },
          ],
        },
      } as unknown as BlockToolAdapter;

      const result = builder.buildToolConfig(tool);

      // The function preserves nested structure: tag -> its sanitization config
      expect(result).toEqual({
        'table': {
          'tr': {
            'td': {},
          },
        },
      });
    });

    it('buildToolConfig returns empty object when pasteConfig has no tags', () => {
      const tool = {
        pasteConfig: {},
      } as unknown as BlockToolAdapter;

      const result = builder.buildToolConfig(tool);

      expect(result).toEqual({});
    });

    it('buildToolConfig converts tag names to lowercase', () => {
      const tool = {
        pasteConfig: {
          tags: ['P', 'DIV', 'CUSTOM-TAG'],
        },
      } as unknown as BlockToolAdapter;

      const result = builder.buildToolConfig(tool);

      expect(Object.keys(result)).toEqual(['p', 'div', 'custom-tag']);
    });

    it('composeConfigs merges multiple configs', () => {
      const config1 = { 'p': {} };
      const config2 = { 'div': { class: 'test' } };
      const config3 = { 'span': { id: true } };

      const result = builder.composeConfigs(config1, config2, config3);

      expect(result).toEqual({
        'p': {},
        'div': { class: 'test' },
        'span': { id: true },
      });
    });

    it('composeConfigs handles empty configs', () => {
      const result = builder.composeConfigs({}, {}, {});

      expect(result).toEqual({});
    });

    it('sanitizeTable cleans table HTML and returns sanitized element', () => {
      const table = document.createElement('table');
      table.innerHTML = '<tr><td><script>bad()</script>Data</td></tr>';

      const result = builder.sanitizeTable(table, { 'table': {}, 'tr': {}, 'td': {} });

      expect(result).toBeInstanceOf(HTMLElement);
      expect(result?.tagName.toLowerCase()).toBe('table');
      expect(result?.outerHTML).not.toContain('<script>');
    });

    it('sanitizeTable returns null when sanitization removes table', () => {
      const table = document.createElement('table');
      table.innerHTML = '<tr><td>Data</td></tr>';

      const result = builder.sanitizeTable(table, {}); // Empty config removes everything

      expect(result).toBeNull();
    });

    it('sanitizeTable returns null when result is not an element', () => {
      const table = document.createElement('table');
      table.innerHTML = '<tr><td>Data</td></tr>';

      // Empty config will remove the table element
      const result = builder.sanitizeTable(table, {});

      expect(result).toBeNull();
    });

    it('isStructuralTag returns true for table tags', () => {
      expect(builder.isStructuralTag('table')).toBe(true);
      expect(builder.isStructuralTag('thead')).toBe(true);
      expect(builder.isStructuralTag('tbody')).toBe(true);
      expect(builder.isStructuralTag('tfoot')).toBe(true);
      expect(builder.isStructuralTag('tr')).toBe(true);
      expect(builder.isStructuralTag('th')).toBe(true);
      expect(builder.isStructuralTag('td')).toBe(true);
      expect(builder.isStructuralTag('caption')).toBe(true);
      expect(builder.isStructuralTag('colgroup')).toBe(true);
      expect(builder.isStructuralTag('col')).toBe(true);
    });

    it('isStructuralTag returns true for list tags', () => {
      expect(builder.isStructuralTag('ul')).toBe(true);
      expect(builder.isStructuralTag('ol')).toBe(true);
      expect(builder.isStructuralTag('li')).toBe(true);
      expect(builder.isStructuralTag('dl')).toBe(true);
      expect(builder.isStructuralTag('dt')).toBe(true);
      expect(builder.isStructuralTag('dd')).toBe(true);
    });

    it('isStructuralTag returns false for non-structural tags', () => {
      expect(builder.isStructuralTag('div')).toBe(false);
      expect(builder.isStructuralTag('span')).toBe(false);
      expect(builder.isStructuralTag('p')).toBe(false);
      expect(builder.isStructuralTag('h1')).toBe(false);
      expect(builder.isStructuralTag('b')).toBe(false);
      expect(builder.isStructuralTag('i')).toBe(false);
    });

    it('isStructuralTag handles case insensitive input', () => {
      expect(builder.isStructuralTag('TABLE')).toBe(true);
      expect(builder.isStructuralTag('Table')).toBe(true);
      expect(builder.isStructuralTag('UL')).toBe(true);
      expect(builder.isStructuralTag('DIV')).toBe(false);
    });
  });

  describe('Handler edge cases', () => {
    describe('BlokDataHandler edge cases', () => {
      it('returns priority 0 for non-string data', () => {
        const { paste } = createPaste();

        const handler = new BlokDataHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
          {}
        );

        expect(handler.canHandle(null)).toBe(0);
        expect(handler.canHandle(undefined)).toBe(0);
        expect(handler.canHandle(123)).toBe(0);
        expect(handler.canHandle({})).toBe(0);
        expect(handler.canHandle([])).toBe(0);
      });

      it('returns priority 0 for invalid JSON strings', () => {
        const { paste } = createPaste();

        const handler = new BlokDataHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
          {}
        );

        expect(handler.canHandle('not json')).toBe(0);
        expect(handler.canHandle('{invalid}')).toBe(0);
        expect(handler.canHandle('')).toBe(0);
      });

      it('handles empty Blok JSON array', async () => {
        const { paste, mocks } = createPaste();
        await paste.prepare();

        const sanitizeBlocksSpy = vi.spyOn(sanitizer, 'sanitizeBlocks').mockReturnValue([]);

        mocks.BlockManager.currentBlock = {
          tool: { isDefault: true },
          isEmpty: true,
        };

        const dataTransfer = new MockDataTransfer(
          {
            'application/x-blok': JSON.stringify([]),
            'text/plain': '',
          },
          { length: 0 } as FileList,
          ['application/x-blok', 'text/plain']
        );

        await paste.processDataTransfer(dataTransfer);

        // Verify sanitizer was called with the empty Blok blocks array
        expect(sanitizeBlocksSpy).toHaveBeenCalledWith(
          [],  // Empty Blok data array
          expect.any(Function),
          {}
        );
        // Verify no blocks were inserted since array was empty
        expect(mocks.BlockManager.insert).not.toHaveBeenCalled();
      });

      it('handles Blok data with missing required fields gracefully', async () => {
        const { paste, mocks } = createPaste();
        await paste.prepare();
        registerBlockTools(mocks.Tools, ['paragraph']);

        const malformedBlocks = [
          { id: '1', tool: 'paragraph', data: {} },
          { tool: 'paragraph', data: { text: 'hello' } },
          { tool: 'paragraph', data: { text: 'world' } },
        ] as Array<{ tool: string; data: Record<string, unknown>; id?: string }>;

        vi.spyOn(sanitizer, 'sanitizeBlocks').mockReturnValue(malformedBlocks);

        mocks.BlockManager.currentBlock = {
          tool: { isDefault: true },
          isEmpty: true,
        };

        const insertedBlocks: Array<{ tool: string; data: Record<string, unknown> }> = [];
        mocks.BlockManager.insert.mockImplementation((block) => {
          insertedBlocks.push({
            tool: (block as { tool: string }).tool,
            data: (block as { data: Record<string, unknown> }).data,
          });
          return { id: 'block-id' };
        });

        const dataTransfer = new MockDataTransfer(
          {
            'application/x-blok': JSON.stringify(malformedBlocks),
            'text/plain': '',
          },
          { length: 0 } as FileList,
          ['application/x-blok', 'text/plain']
        );

        await paste.processDataTransfer(dataTransfer);

        // Verify all 3 blocks were inserted despite missing id field
        expect(insertedBlocks).toHaveLength(3);
        expect(insertedBlocks[0]).toEqual({ tool: 'paragraph', data: {} });
        expect(insertedBlocks[1]).toEqual({ tool: 'paragraph', data: { text: 'hello' } });
        expect(insertedBlocks[2]).toEqual({ tool: 'paragraph', data: { text: 'world' } });
      });
    });

    describe('FilesHandler edge cases', () => {
      it('returns priority 0 for non-DataTransfer data', () => {
        const { paste } = createPaste();

        const handler = new FilesHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
        );

        expect(handler.canHandle('string')).toBe(0);
        expect(handler.canHandle(null)).toBe(0);
        expect(handler.canHandle(undefined)).toBe(0);
        expect(handler.canHandle(123)).toBe(0);
        expect(handler.canHandle({})).toBe(0);
      });

      it('returns priority 0 for DataTransfer without files', async () => {
        const { paste, mocks } = createPaste();

        mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);
        await paste.prepare();

        const handler = new FilesHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
        );

        const dataTransferWithoutFiles = new MockDataTransfer({}, { length: 0 } as FileList, ['text/plain']);

        expect(handler.canHandle(dataTransferWithoutFiles)).toBe(0);
      });

      it('handles empty FileList', async () => {
        const { paste, mocks } = createPaste();
        await paste.prepare();

        const emptyFileList = {
          length: 0,
          item: () => null,
        } as unknown as FileList;

        const dataTransfer = new MockDataTransfer({}, emptyFileList, []);

        await paste.processDataTransfer(dataTransfer);

        expect(mocks.BlockManager.paste).not.toHaveBeenCalled();
      });
    });

    describe('PatternHandler edge cases', () => {
      it('returns priority 0 for text exceeding max length', async () => {
        const { paste, mocks } = createPaste();

        const patternTool = {
          name: 'link',
          pasteConfig: {
            patterns: {
              link: /https:\/\/example\.com/,
            },
          },
          baseSanitizeConfig: {},
          hasOnPasteHandler: true,
        } as unknown as BlockToolAdapter;

        mocks.Tools.blockTools.set('link', patternTool);
        await paste.prepare();

        const handler = new PatternHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
        );

        const longText = 'a'.repeat(PatternHandler.PATTERN_PROCESSING_MAX_LENGTH + 1);

        expect(handler.canHandle(longText)).toBe(0);
      });

      it('returns priority 0 for empty string', async () => {
        const { paste, mocks } = createPaste();

        mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);
        await paste.prepare();

        const handler = new PatternHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
        );

        expect(handler.canHandle('')).toBe(0);
      });

      it('returns priority 0 for non-string data', async () => {
        const { paste } = createPaste();

        const handler = new PatternHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
        );

        expect(handler.canHandle(null)).toBe(0);
        expect(handler.canHandle(undefined)).toBe(0);
        expect(handler.canHandle(123)).toBe(0);
        expect(handler.canHandle({})).toBe(0);
      });
    });

    describe('HtmlHandler edge cases', () => {
      it('returns priority 0 for empty string', () => {
        const { paste } = createPaste();

        const handler = new HtmlHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
        );

        expect(handler.canHandle('')).toBe(0);
        expect(handler.canHandle('   ')).toBe(0);
      });

      it('returns priority 0 for non-HTML string', () => {
        const { paste } = createPaste();

        const handler = new HtmlHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
        );

        expect(handler.canHandle('plain text')).toBe(0);
        expect(handler.canHandle('just words')).toBe(0);
      });

      it('returns priority 0 for non-string data', () => {
        const { paste } = createPaste();

        const handler = new HtmlHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder
        );

        expect(handler.canHandle(null)).toBe(0);
        expect(handler.canHandle(undefined)).toBe(0);
        expect(handler.canHandle(123)).toBe(0);
        expect(handler.canHandle({})).toBe(0);
      });
    });

    describe('TextHandler edge cases', () => {
      it('returns priority 0 for empty string', () => {
        const { paste } = createPaste();

        const handler = new TextHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
          { defaultBlock: 'paragraph' }
        );

        expect(handler.canHandle('')).toBe(0);
        // Note: TextHandler returns 10 for non-empty strings (including spaces)
        // The whitespace filtering happens in processPlain()
        expect(handler.canHandle('   ')).toBe(10);
      });

      it('returns priority 0 for non-string data', () => {
        const { paste } = createPaste();

        const handler = new TextHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
          { defaultBlock: 'paragraph' }
        );

        expect(handler.canHandle(null)).toBe(0);
        expect(handler.canHandle(undefined)).toBe(0);
        expect(handler.canHandle(123)).toBe(0);
        expect(handler.canHandle({})).toBe(0);
      });

      it('handles mixed line endings (\\r\\n and \\n)', async () => {
        const { paste, mocks } = createPaste();

        mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);
        await paste.prepare();

        const textHandler = new TextHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
          { defaultBlock: 'paragraph' }
        );

        const result = (textHandler as unknown as { processPlain(plain: string): unknown[] }).processPlain('line1\r\nline2\nline3');

        expect(result).toHaveLength(3);
        expect((result[0] as { content: HTMLElement }).content).toHaveTextContent('line1');
        expect((result[1] as { content: HTMLElement }).content).toHaveTextContent('line2');
        expect((result[2] as { content: HTMLElement }).content).toHaveTextContent('line3');
      });

      it('handles string with only newlines', async () => {
        const { paste, mocks } = createPaste();

        mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);
        await paste.prepare();

        const textHandler = new TextHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
          { defaultBlock: 'paragraph' }
        );

        const result = (textHandler as unknown as { processPlain(plain: string): unknown[] }).processPlain('\n\n\n');

        expect(result).toHaveLength(0);
      });

      it('handles Unicode and emoji characters', async () => {
        const { paste, mocks } = createPaste();

        mocks.Tools.blockTools.set('paragraph', mocks.Tools.defaultTool);
        await paste.prepare();

        const textHandler = new TextHandler(
          paste as unknown as Paste['Blok'],
          (paste as unknown as { toolRegistry: ToolRegistry }).toolRegistry,
          (paste as unknown as { sanitizerBuilder: SanitizerConfigBuilder }).sanitizerBuilder,
          { defaultBlock: 'paragraph' }
        );

        const text = 'Hello 🚀 World\n你好\nمرحبا';

        const result = (textHandler as unknown as { processPlain(plain: string): unknown[] }).processPlain(text);

        expect(result).toHaveLength(3);
        expect((result[0] as { content: HTMLElement }).content).toHaveTextContent('Hello 🚀 World');
        expect((result[1] as { content: HTMLElement }).content).toHaveTextContent('你好');
        expect((result[2] as { content: HTMLElement }).content).toHaveTextContent('مرحبا');
      });
    });
  });

  describe('Notion v3 clipboard flavor', () => {
    const notionV3 = JSON.stringify({
      blocks: [
        {
          blockId: 'a',
          blockSubtree: {
            __version__: 3,
            block: {
              a: {
                value: {
                  id: 'a',
                  type: 'text',
                  properties: { title: [['hi from notion']] },
                  parent_id: 'page',
                  parent_table: 'block',
                  alive: true,
                },
              },
            },
          },
        },
      ],
      action: 'paste',
      wasContiguousSelection: true,
    });

    it('routes the lossless Notion JSON through the Blok data handler', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      registerBlockTools(mocks.Tools, ['paragraph']);
      mocks.BlockManager.insert.mockReturnValue({ id: 'new-a' });

      const dataTransfer = new MockDataTransfer({
        'text/_notion-blocks-v3-production': notionV3,
        'text/plain': 'hi from notion',
      });

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.insert).toHaveBeenCalledTimes(1);
      expect(mocks.BlockManager.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          tool: 'paragraph',
          data: expect.objectContaining({ text: 'hi from notion' }),
        })
      );
    });

    it('keeps the tool pattern route for a Notion payload whose plain text matches it', async () => {
      const { paste, mocks } = createPaste();

      mocks.Tools.blockTools.set('embed', {
        name: 'embed',
        pasteConfig: { patterns: { url: /^https:\/\/example\.com$/ } },
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter);

      await paste.prepare();
      mocks.BlockManager.paste.mockReturnValue({ id: 'embed-block' });

      await paste.processDataTransfer(new MockDataTransfer({
        'text/_notion-blocks-v3-production': notionV3,
        'text/plain': 'https://example.com',
      }));

      expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);
      expect(mocks.BlockManager.paste.mock.calls[0][0]).toBe('embed');
      expect(mocks.BlockManager.insert).not.toHaveBeenCalled();
    });

    it('prefers native application/x-blok data over the Notion flavor', async () => {
      const { paste, mocks } = createPaste();

      await paste.prepare();
      registerBlockTools(mocks.Tools, ['paragraph']);
      mocks.BlockManager.insert.mockReturnValue({ id: 'new-x' });

      const dataTransfer = new MockDataTransfer({
        'application/x-blok': JSON.stringify([{ id: 'x', tool: 'paragraph', data: { text: 'native' } }]),
        'text/_notion-blocks-v3-production': notionV3,
        'text/plain': 'hi',
      });

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.insert).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ text: 'native' }) })
      );
    });
  });

  describe('onBeforePaste hook', () => {
    const setUpDefaultTool = (mocks: PasteMocks): void => {
      const defaultTool = {
        name: 'paragraph',
        pasteConfig: {},
        baseSanitizeConfig: {},
        hasOnPasteHandler: true,
      } as unknown as BlockToolAdapter;

      // eslint-disable-next-line no-param-reassign -- configuring shared test mocks by design
      mocks.Tools.defaultTool = defaultTool;
      mocks.Tools.blockTools.set('paragraph', defaultTool);
      // eslint-disable-next-line no-param-reassign -- configuring shared test mocks by design
      mocks.BlockManager.currentBlock = {
        tool: { isDefault: true },
        isEmpty: true,
      };
      mocks.BlockManager.paste.mockReturnValue({ id: 'block-id' });
    };

    it('passes raw clipboard HTML through unchanged when no hook is configured', async () => {
      const { paste, mocks } = createPaste();

      setUpDefaultTool(mocks);

      await paste.prepare();

      const dataTransfer = new MockDataTransfer(
        {
          'text/html': '<p>hello world</p>',
          'text/plain': 'hello world',
        },
        {} as FileList,
        ['text/html', 'text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(mocks.BlockManager.paste).toHaveBeenCalled();

      const [, event] = mocks.BlockManager.paste.mock.calls[0];
      const detail = event.detail as { data: HTMLElement };

      expect(detail.data.textContent).toBe('hello world');
    });

    it('feeds the transformed HTML into the pipeline when the hook returns a string', async () => {
      const onBeforePaste = vi.fn((_html: string) => '<p>transformed text</p>');
      const { paste, mocks } = createPaste({ onBeforePaste });

      setUpDefaultTool(mocks);

      await paste.prepare();

      // Pass the (transformed) HTML straight through sanitization so we can
      // observe exactly what reached the handler.
      vi.spyOn(sanitizer, 'clean').mockImplementation((html: string) => html);

      const dataTransfer = new MockDataTransfer(
        {
          'text/html': '<p>original text</p>',
          'text/plain': 'original text',
        },
        {} as FileList,
        ['text/html', 'text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(onBeforePaste).toHaveBeenCalledWith('<p>original text</p>');
      expect(mocks.BlockManager.paste).toHaveBeenCalled();

      const [, event] = mocks.BlockManager.paste.mock.calls[0];
      const detail = event.detail as { data: HTMLElement };

      expect(detail.data.textContent).toBe('transformed text');
    });

    it('skips the HTML paste path and falls through to plain text when the hook returns null', async () => {
      const onBeforePaste = vi.fn((_html: string): string | null => null);
      const { paste, mocks } = createPaste({ onBeforePaste });

      setUpDefaultTool(mocks);

      await paste.prepare();

      const dataTransfer = new MockDataTransfer(
        {
          'text/html': '<p><strong>rich</strong> html</p>',
          'text/plain': 'plain fallback',
        },
        {} as FileList,
        ['text/html', 'text/plain']
      );

      await paste.processDataTransfer(dataTransfer);

      expect(onBeforePaste).toHaveBeenCalledWith('<p><strong>rich</strong> html</p>');
      expect(mocks.BlockManager.paste).toHaveBeenCalledTimes(1);

      const [, event] = mocks.BlockManager.paste.mock.calls[0];
      const detail = event.detail as { data: HTMLElement };

      // The rich HTML must be ignored; only the plain-text fallback is inserted.
      expect(detail.data.textContent).toBe('plain fallback');
      expect(detail.data.querySelector('strong')).toBeNull();
    });
  });
});
