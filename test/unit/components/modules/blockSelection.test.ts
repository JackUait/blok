import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BlockSelection } from '../../../../src/components/modules/blockSelection';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../src/components/events';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';
import type { BlokConfig } from '../../../../types';
import { SelectionUtils } from '../../../../src/components/selection';
import { Shortcuts } from '../../../../src/components/utils/shortcuts';
import type { SanitizerConfig } from '../../../../types/configs';
import type { Block } from '../../../../src/components/block';
import { clean } from '../../../../src/components/utils/sanitizer';
import { announce } from '../../../../src/components/utils/announcer';
import { DATA_ATTR } from '../../../../src/components/constants';
import { KEYBOARD_OWNER_EDGE_EVENT } from '../../../../src/components/constants/data-attributes';
import { usePlatform } from '../../helpers/platform';

vi.mock('../../../../src/components/utils/announcer', () => ({
  announce: vi.fn(),
}));

type ModuleOverrides = Partial<BlokModules>;

type SelectionSpy = {
  save: ReturnType<typeof vi.fn>;
  restore: ReturnType<typeof vi.fn>;
  clearSaved: ReturnType<typeof vi.fn>;
};

type BlockSelectionSetup = {
  blockSelection: BlockSelection;
  modules: BlokModules;
  blocks: Block[];
  selectionSpy: SelectionSpy;
  redactor: HTMLDivElement;
};

const createBlockStub = (options?: {
  html?: string;
  inputs?: HTMLElement[];
  initiallySelected?: boolean;
  id?: string;
  parentId?: string | null;
  contentIds?: string[];
}): Block => {
  const holder = document.createElement('div');

  holder.setAttribute('data-blok-testid', 'blok-element');
  holder.innerHTML = options?.html ?? '<p>Sample text</p>';

  /**
   * Mock scrollIntoView for test environment
   */
  holder.scrollIntoView = vi.fn();

  const inputs = options?.inputs ?? [ document.createElement('div') ];
  let isSelected = options?.initiallySelected ?? false;

  const blockStub = {
    holder,
    inputs,
    id: options?.id ?? 'test-id',
    name: 'paragraph',
    parentId: options?.parentId ?? null,
    contentIds: options?.contentIds ?? [],
    save: vi.fn().mockResolvedValue({
      id: 'test',
      tool: 'paragraph',
      data: { text: 'Sample text' },
      tunes: {},
      time: 0,
    }),
    // Mock preservedData and preservedTunes for clipboard operations
    preservedData: { text: 'Sample text' },
    preservedTunes: {},
    getActiveToolboxEntry: vi.fn().mockResolvedValue({
      titleKey: 'text',
    }),
  };

  Object.defineProperty(blockStub, 'selected', {
    configurable: true,
    enumerable: true,
    get(): boolean {
      return isSelected;
    },
    set(nextState: boolean) {
      isSelected = nextState;
      holder.setAttribute('data-blok-selected', nextState ? 'true' : 'false');
    },
  });

  return blockStub as unknown as Block;
};

const createBlockSelection = (overrides: ModuleOverrides = {}): BlockSelectionSetup => {
  const redactor = document.createElement('div');
  const blocks = [
    createBlockStub(),
    createBlockStub(),
    createBlockStub(),
  ];

  const blockManager = {
    blocks,
    currentBlock: blocks[0],
    getBlockByIndex: vi.fn((index: number) => blocks[index]),
    withCoveredLayouts: (selected: Block[]): Block[] => selected,
    getBlock: vi.fn((element: HTMLElement) => blocks.find((block) => block.holder === element) ?? null),
    getBlockByChildNode: vi.fn((node: Node) => blocks.find((block) => block.holder.contains(node))),
    getBlockById: vi.fn((id: string) => blocks.find((block) => block.id === id) ?? undefined),
      getBlockDepth: vi.fn(() => 0),
    removeSelectedBlocks: vi.fn(() => 0),
    insertDefaultBlockAtIndex: vi.fn(),
    replaceSelectedBlocks: vi.fn(),
  };

  const defaults: ModuleOverrides = {
    BlockManager: blockManager as unknown as BlokModules['BlockManager'],
    Caret: {
      setToBlock: vi.fn(),
      insertContentAtCaretPosition: vi.fn(),
    } as unknown as BlokModules['Caret'],
    RectangleSelection: {
      clearSelection: vi.fn(),
      isRectActivated: vi.fn(() => false),
    } as unknown as BlokModules['RectangleSelection'],
    CrossBlockSelection: {
      clear: vi.fn(),
    } as unknown as BlokModules['CrossBlockSelection'],
    InlineToolbar: {
      close: vi.fn(),
    } as unknown as BlokModules['InlineToolbar'],
    Toolbar: {
      close: vi.fn(),
      moveAndOpenForMultipleBlocks: vi.fn(),
    } as unknown as BlokModules['Toolbar'],
    ReadOnly: {
      isEnabled: false,
    } as unknown as BlokModules['ReadOnly'],
    BlockEvents: {
      handleSelectionKey: vi.fn(() => false),
    } as unknown as BlokModules['BlockEvents'],
    UI: {
      nodes: {
        redactor,
      },
    } as unknown as BlokModules['UI'],
    Paste: {
      MIME_TYPE: 'application/x-blok',
    } as unknown as BlokModules['Paste'],
    YjsManager: { currentHistory: {} } as unknown as BlokModules['YjsManager'],
    ViewStateAPI: {
      methods: { get: vi.fn(() => undefined) },
    } as unknown as BlokModules['ViewStateAPI'],
    I18n: {
      t: vi.fn((key: string) => key === 'toolNames.text' ? 'Текст' : key),
      has: vi.fn((key: string) => key === 'toolNames.text'),
    } as unknown as BlokModules['I18n'],
  };

  const mergedState = { ...defaults,
    ...overrides } as BlokModules;
  const blockSelection = new BlockSelection({
    config: { sanitizer: {} },
    eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
  });

  blockSelection.state = mergedState;

  const selectionSpy: SelectionSpy = {
    save: vi.fn(),
    restore: vi.fn(),
    clearSaved: vi.fn(),
  };

  (blockSelection as unknown as { selection: SelectionUtils }).selection = selectionSpy as unknown as SelectionUtils;

  return {
    blockSelection,
    modules: mergedState,
    blocks,
    selectionSpy,
    redactor,
  };
};

describe('BlockSelection', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('allBlocksSelected', () => {
    it('returns true only when every block is selected', () => {
      const { blockSelection, blocks } = createBlockSelection();

      for (const currentBlock of blocks) {
        currentBlock.selected = true;
      }

      expect(blockSelection.allBlocksSelected).toBe(true);

      blocks[1].selected = false;

      expect(blockSelection.allBlocksSelected).toBe(false);
    });

    it('setter selects every block and clears cache', () => {
      const { blockSelection, blocks } = createBlockSelection();

      const cacheAware = blockSelection as unknown as { anyBlockSelectedCache: boolean | null };

      // Warm the cache with false
      expect(blockSelection.anyBlockSelected).toBe(false);
      expect(cacheAware.anyBlockSelectedCache).toBe(false);

      blockSelection.allBlocksSelected = true;

      expect(blocks.every((block) => block.selected)).toBe(true);
      expect(cacheAware.anyBlockSelectedCache).toBeNull();
    });
  });

  describe('anyBlockSelected', () => {
    it('reuses cached value until cache is cleared', () => {
      const { blockSelection, blocks } = createBlockSelection();

      expect(blockSelection.anyBlockSelected).toBe(false);

      blocks[0].selected = true;

      expect(blockSelection.anyBlockSelected).toBe(false);

      blockSelection.clearCache();

      expect(blockSelection.anyBlockSelected).toBe(true);
    });
  });

  describe('selectedBlocks', () => {
    it('returns only the blocks marked as selected', () => {
      const { blockSelection, blocks } = createBlockSelection();

      blocks[0].selected = true;
      blocks[2].selected = true;

      expect(blockSelection.selectedBlocks).toEqual([blocks[0], blocks[2]]);
    });
  });

  describe('selectBlock', () => {
    it('saves selection, clears native selection and selects block', () => {
      const { blockSelection, blocks, modules, selectionSpy } = createBlockSelection();

      window.getSelection()?.selectAllChildren(document.body);

      const inlineToolbarClose = modules.InlineToolbar.close as ReturnType<typeof vi.fn>;

      blockSelection.selectBlock(blocks[0]);

      expect(selectionSpy.save).toHaveBeenCalledTimes(1);
      expect(window.getSelection()?.rangeCount).toBe(0);
      expect(blocks[0].selected).toBe(true);
      expect(inlineToolbarClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('unSelectBlockByIndex', () => {
    it('unselects the block by explicit index', () => {
      const { blockSelection, blocks, modules } = createBlockSelection();
      const blockManager = modules.BlockManager as unknown as {
        getBlockByIndex: (index: number) => Block | undefined;
      };

      blocks[2].selected = true;
      blockSelection.unSelectBlockByIndex(2);

      expect(blocks[2].selected).toBe(false);
      expect(blockManager.getBlockByIndex).toHaveBeenCalledWith(2);
    });

    it('falls back to current block when index is not provided', () => {
      const { blockSelection, blocks, modules } = createBlockSelection();
      const blockManager = modules.BlockManager as unknown as { currentBlock: Block | null };

      blockManager.currentBlock = blocks[1];
      blocks[1].selected = true;
      blockSelection.unSelectBlockByIndex(undefined);

      expect(blocks[1].selected).toBe(false);
    });
  });

  describe('unselectBlock', () => {
    it('clears selection on provided block and resets cache', () => {
      const { blockSelection, blocks } = createBlockSelection();
      const cacheAware = blockSelection as unknown as { anyBlockSelectedCache: boolean | null };

      cacheAware.anyBlockSelectedCache = true;
      blocks[1].selected = true;

      blockSelection.unselectBlock(blocks[1]);

      expect(blocks[1].selected).toBe(false);
      expect(cacheAware.anyBlockSelectedCache).toBeNull();
    });
  });

  describe('selectBlockByIndex', () => {
    it('selects block returned by block manager', () => {
      const { blockSelection, blocks } = createBlockSelection();

      blocks[2].selected = false;

      blockSelection.selectBlockByIndex(2);

      expect(blocks[2].selected).toBe(true);
    });

    it('ignores unknown block indexes', () => {
      const { blockSelection, modules } = createBlockSelection();
      const blockManager = modules.BlockManager as unknown as {
        getBlockByIndex: (index: number) => Block | undefined;
      };

      (blockManager.getBlockByIndex as ReturnType<typeof vi.fn>).mockReturnValueOnce(undefined);

      expect(() => blockSelection.selectBlockByIndex(99)).not.toThrow();
    });
  });

  describe('clearSelection', () => {
    it('clears selected blocks on pointer interaction', () => {
      const { blockSelection, blocks, modules } = createBlockSelection();
      const rectangleSelection = modules.RectangleSelection as unknown as {
        clearSelection: () => void;
        isRectActivated: () => boolean;
      };
      const crossBlockSelection = modules.CrossBlockSelection as unknown as {
        clear: (reason?: Event) => void;
      };

      blocks[0].selected = true;
      blocks[1].selected = true;

      const event = new MouseEvent('click');

      blockSelection.clearSelection(event);

      expect(blocks[0].selected).toBe(false);
      expect(blocks[1].selected).toBe(false);
      expect(crossBlockSelection.clear).toHaveBeenCalledWith(event);
      expect(rectangleSelection.clearSelection).not.toHaveBeenCalled();
    });

    it('clears all but the kept blocks, and does not touch those', () => {
      const { blockSelection, blocks, modules } = createBlockSelection();

      blocks[0].selected = true;
      blocks[1].selected = true;
      const written = vi.spyOn(blocks[0], 'selected', 'set');

      blockSelection.clearSelectionExcept(new Set([blocks[0], blocks[2]]));

      expect(blocks.map((block) => block.selected)).toEqual([true, false, false]);
      expect(written).not.toHaveBeenCalled();
      expect((modules.CrossBlockSelection as unknown as { clear: () => void }).clear).toHaveBeenCalled();
      expect(blockSelection.anyBlockSelected).toBe(true);
    });

    it('restores previous selection when requested', () => {
      const { blockSelection, selectionSpy } = createBlockSelection();
      const selectionAccessor = blockSelection as unknown as {
        needToSelectAll: boolean;
        readyToBlockSelection: boolean;
      };

      selectionAccessor.needToSelectAll = true;
      selectionAccessor.readyToBlockSelection = true;

      blockSelection.clearSelection(undefined, true);

      expect(selectionSpy.restore).toHaveBeenCalledTimes(1);
      expect(selectionAccessor.needToSelectAll).toBe(false);
      expect(selectionAccessor.readyToBlockSelection).toBe(false);
    });

    it('clears selected blocks even when rectangle selection is active', () => {
      const isRectActivatedMock = vi.fn(() => true);
      const rectangleClearSelectionMock = vi.fn();

      const { blockSelection, blocks } = createBlockSelection({
        RectangleSelection: {
          clearSelection: rectangleClearSelectionMock,
          isRectActivated: isRectActivatedMock,
        } as unknown as BlokModules['RectangleSelection'],
      });

      blocks[0].selected = true;
      blocks[1].selected = true;

      blockSelection.clearSelection();

      expect(blocks[0].selected).toBe(false);
      expect(blocks[1].selected).toBe(false);
      expect(rectangleClearSelectionMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('copy and cut of a block that copies as a link (page)', () => {
    const PAGE_URL = 'https://x.test/editor/page/p1';
    const LINK_HTML = `<a href="${PAGE_URL}">Plans</a>`;

    const setupPage = (): { setup: BlockSelectionSetup; page: Block; child: Block } => {
      const page = createBlockStub({ id: 'page-block', html: '<a href="/editor/page/p1">Plans</a>', contentIds: ['page-child'] });
      const child = createBlockStub({ id: 'page-child', html: '<p>Child</p>', parentId: 'page-block' });

      Object.assign(page, {
        name: 'page',
        preservedData: { pageId: 'p1', cache: { title: 'Plans' } },
        tool: { copyAsLink: (data: { pageId: string }) => ({ url: `https://x.test/editor/page/${data.pageId}`, text: 'Plans' }) },
      });

      const paragraph = { name: 'paragraph', conversionConfig: { import: 'text', export: 'text' }, settings: {} };
      const setup = createBlockSelection({
        Tools: {
          defaultTool: paragraph,
          blockTools: new Map([['paragraph', paragraph]]),
        } as unknown as BlokModules['Tools'],
        PageReferences: { shownLink: () => undefined } as unknown as BlokModules['PageReferences'],
      });

      setup.blocks.splice(0, setup.blocks.length, page, child);
      page.selected = true;

      return { setup, page, child };
    };

    const clipboardEventWith = (setData: ReturnType<typeof vi.fn>): ClipboardEvent =>
      ({ preventDefault: vi.fn(), clipboardData: { setData } }) as unknown as ClipboardEvent;

    const payloadOf = (setData: ReturnType<typeof vi.fn>): Array<Record<string, unknown>> => {
      const call = setData.mock.calls.find(([type]) => type === 'application/x-blok');

      return JSON.parse(String(call?.[1])) as Array<Record<string, unknown>>;
    };

    const flavorOf = (setData: ReturnType<typeof vi.fn>, type: string): unknown =>
      setData.mock.calls.find(([candidate]) => candidate === type)?.[1];

    it('copy keeps the page block for Blok and its link for other apps, with no cut token', async () => {
      const { setup } = setupPage();
      const setData = vi.fn();

      await setup.blockSelection.copySelectedBlocks(clipboardEventWith(setData));

      const [entry] = payloadOf(setData);

      expect(entry).toMatchObject({
        id: 'page-block',
        tool: 'page',
        data: { pageId: 'p1' },
        link: { url: PAGE_URL, text: 'Plans' },
      });
      expect(entry).not.toHaveProperty('cut');
      expect(flavorOf(setData, 'text/html')).toBe(`<p>${LINK_HTML}</p>`);
      expect(flavorOf(setData, 'text/plain')).toBe(`[Plans](${PAGE_URL})`);
    });

    it('cut keeps the real page block with a one-time token, and html/plain still carry the link', async () => {
      const { setup } = setupPage();
      const setData = vi.fn();

      await setup.blockSelection.copySelectedBlocks(clipboardEventWith(setData), { cut: true });

      const [entry, ...rest] = payloadOf(setData);

      expect(entry).toMatchObject({
        id: 'page-block',
        tool: 'page',
        data: { pageId: 'p1', cache: { title: 'Plans' } },
        link: { url: PAGE_URL, text: 'Plans' },
      });
      expect(typeof entry.cut).toBe('string');
      // A cut moves the block, so its subtree moves with it.
      expect(rest).toEqual([expect.objectContaining({ id: 'page-child', parentId: 'page-block' })]);
      expect(flavorOf(setData, 'text/html')).toBe(`<p>${LINK_HTML}</p>`);
      expect(flavorOf(setData, 'text/plain')).toBe(`[Plans](${PAGE_URL})`);
    });

    it('copy as Markdown writes the page as [title](url)', async () => {
      const { setup } = setupPage();
      const writeText = vi.fn().mockResolvedValue(undefined);

      Object.defineProperty(globalThis.navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      });

      await setup.blockSelection.copySelectedBlocksAsMarkdown();

      expect(writeText).toHaveBeenCalledWith(`[Plans](${PAGE_URL})`);
    });

    it('copies a page without an href as itself, and as a non-owning reference for other apps', async () => {
      const { setup, page } = setupPage();
      const setData = vi.fn();

      Object.assign(page, { tool: { copyAsLink: () => null } });

      await setup.blockSelection.copySelectedBlocks(clipboardEventWith(setData));

      const [entry] = payloadOf(setData);

      expect(entry).toMatchObject({ tool: 'page', data: { pageId: 'p1' } });
      expect(entry).not.toHaveProperty('link');
      expect(flavorOf(setData, 'text/html')).toBe('<p><a data-blok-page-id="p1">Page</a></p>');
      expect(flavorOf(setData, 'text/plain')).toBe('Page');
    });
  });

  describe('copySelectedBlocks', () => {
    it('serializes selected blocks and writes clipboard data', async () => {
      const { blockSelection, blocks, modules } = createBlockSelection();
      const clipboardData = {
        setData: vi.fn(),
      };
      const clipboardEvent = {
        preventDefault: vi.fn(),
        clipboardData,
      } as unknown as ClipboardEvent;

      const firstBlock = blocks[0];
      const secondBlock = blocks[1];

      firstBlock.holder.innerHTML = '<p>First</p>';
      secondBlock.holder.innerHTML = '<p>Second</p>';
      (firstBlock as unknown as { id: string }).id = 'block-first';
      (secondBlock as unknown as { id: string }).id = 'block-second';
      (firstBlock as unknown as { preservedData: unknown }).preservedData = { text: 'First' };
      (secondBlock as unknown as { preservedData: unknown }).preservedData = { text: 'Second' };
      firstBlock.selected = true;
      secondBlock.selected = true;

      await blockSelection.copySelectedBlocks(clipboardEvent);

      expect(clipboardEvent.preventDefault).toHaveBeenCalledTimes(1);
      expect(clipboardData.setData).toHaveBeenCalledWith('text/plain', 'First\n\nSecond');
      expect(clipboardData.setData).toHaveBeenCalledWith('text/html', '<p>First</p><p>Second</p>');
      expect(clipboardData.setData).toHaveBeenCalledWith(
        (modules.Paste as unknown as { MIME_TYPE: string }).MIME_TYPE,
        expect.stringContaining('"tool":"paragraph"')
      );
      // copySelectedBlocks now uses preservedData instead of calling async block.save()
      // This ensures clipboard operations are synchronous for browser compatibility
      expect(firstBlock.save).not.toHaveBeenCalled();
      expect(secondBlock.save).not.toHaveBeenCalled();
    });

    it('m17: writes Markdown markers to text/plain on a default copy, matching Notion', async () => {
      const { blockSelection, blocks } = createBlockSelection();
      const clipboardData = { setData: vi.fn() };
      const clipboardEvent = {
        preventDefault: vi.fn(),
        clipboardData,
      } as unknown as ClipboardEvent;

      const heading = blocks[0];
      const paragraph = blocks[1];

      heading.holder.innerHTML = '<h2>Title</h2>';
      paragraph.holder.innerHTML = '<p>a <b>bold</b> word</p>';
      (heading as unknown as { id: string }).id = 'block-heading';
      (paragraph as unknown as { id: string }).id = 'block-paragraph';
      (heading as unknown as { name: string }).name = 'header';
      (heading as unknown as { preservedData: unknown }).preservedData = { text: 'Title', level: 2 };
      (paragraph as unknown as { preservedData: unknown }).preservedData = { text: 'a <b>bold</b> word' };
      heading.selected = true;
      paragraph.selected = true;

      await blockSelection.copySelectedBlocks(clipboardEvent);

      // Notion's default Cmd+C puts Markdown markers (#, **) into text/plain.
      expect(clipboardData.setData).toHaveBeenCalledWith('text/plain', '## Title\n\na **bold** word');
    });

    it('m17: default copy of a bulleted/numbered list writes list markers to text/plain', async () => {
      const { blockSelection, blocks } = createBlockSelection();
      const clipboardData = { setData: vi.fn() };
      const clipboardEvent = {
        preventDefault: vi.fn(),
        clipboardData,
      } as unknown as ClipboardEvent;

      const bullet = blocks[0];
      const numbered = blocks[1];

      bullet.holder.innerHTML = '<li>first</li>';
      numbered.holder.innerHTML = '<li>second</li>';
      (bullet as unknown as { id: string }).id = 'block-bullet';
      (numbered as unknown as { id: string }).id = 'block-numbered';
      (bullet as unknown as { name: string }).name = 'list';
      (numbered as unknown as { name: string }).name = 'list';
      (bullet as unknown as { preservedData: unknown }).preservedData = { text: 'first', style: 'unordered' };
      (numbered as unknown as { preservedData: unknown }).preservedData = { text: 'second', style: 'ordered' };
      bullet.selected = true;
      numbered.selected = true;

      await blockSelection.copySelectedBlocks(clipboardEvent);

      expect(clipboardData.setData).toHaveBeenCalledWith('text/plain', '- first\n1. second');
    });

    it('m18: default copy of a to-do list writes - [x]/- [ ] markers to text/plain', async () => {
      const { blockSelection, blocks } = createBlockSelection();
      const clipboardData = { setData: vi.fn() };
      const clipboardEvent = {
        preventDefault: vi.fn(),
        clipboardData,
      } as unknown as ClipboardEvent;

      const done = blocks[0];
      const todo = blocks[1];

      done.holder.innerHTML = '<li>done task</li>';
      todo.holder.innerHTML = '<li>open task</li>';
      (done as unknown as { id: string }).id = 'block-done';
      (todo as unknown as { id: string }).id = 'block-todo';
      (done as unknown as { name: string }).name = 'list';
      (todo as unknown as { name: string }).name = 'list';
      (done as unknown as { preservedData: unknown }).preservedData = { text: 'done task', style: 'checklist', checked: true };
      (todo as unknown as { preservedData: unknown }).preservedData = { text: 'open task', style: 'checklist', checked: false };
      done.selected = true;
      todo.selected = true;

      await blockSelection.copySelectedBlocks(clipboardEvent);

      expect(clipboardData.setData).toHaveBeenCalledWith('text/plain', '- [x] done task\n- [ ] open task');
    });

    it('reads each block once when no block is copied as a link', async () => {
      const { blockSelection, blocks, modules } = createBlockSelection();
      const clipboardData = { setData: vi.fn() };

      blocks.forEach((block, index) => {
        Object.assign(block, { id: `block-${index}`, selected: true });
      });
      await blockSelection.copySelectedBlocks({ preventDefault: vi.fn(), clipboardData } as unknown as ClipboardEvent);

      const saved = clipboardData.setData.mock.calls.find(([format]) => format === 'application/x-blok')?.[1] as string;

      expect((JSON.parse(saved) as Array<{ id: string }>).map(({ id }) => id)).toEqual(['block-0', 'block-1', 'block-2']);
      expect(modules.BlockManager.getBlockDepth).toHaveBeenCalledTimes(blocks.length);
    });

    it('bug1: default copy of a list writes SEMANTIC list HTML (not paragraphs) to text/html', async () => {
      const { blockSelection, blocks } = createBlockSelection();
      const clipboardData = { setData: vi.fn() };
      const clipboardEvent = {
        preventDefault: vi.fn(),
        clipboardData,
      } as unknown as ClipboardEvent;

      const bullet = blocks[0];
      const nested = blocks[1];

      // The rendered DOM is the non-semantic div/marker structure that used to
      // collapse into <p> with a leaked bullet glyph.
      bullet.holder.innerHTML = '<div role="listitem"><span data-list-marker>•</span><div>Buy milk</div></div>';
      nested.holder.innerHTML = '<div role="listitem"><span data-list-marker>◦</span><div>Buy oat milk</div></div>';
      (bullet as unknown as { id: string }).id = 'block-bullet';
      (nested as unknown as { id: string }).id = 'block-nested';
      (bullet as unknown as { name: string }).name = 'list';
      (nested as unknown as { name: string }).name = 'list';
      (bullet as unknown as { preservedData: unknown }).preservedData = { text: 'Buy milk', style: 'unordered', depth: 0 };
      (nested as unknown as { preservedData: unknown }).preservedData = { text: 'Buy oat milk', style: 'unordered', depth: 1 };
      bullet.selected = true;
      nested.selected = true;

      await blockSelection.copySelectedBlocks(clipboardEvent);

      const htmlCall = clipboardData.setData.mock.calls.find(([format]) => format === 'text/html');
      const html = htmlCall?.[1] as string;

      expect(html).toContain('<ul>');
      expect(html).toContain('<li>Buy milk');
      expect(html).toContain('<li>Buy oat milk');
      // No <p> collapse and no leaked marker glyph.
      expect(html).not.toContain('<p>');
      expect(html).not.toContain('•');
      expect(html).not.toContain('◦');
    });

    it('bug: block-level copy of a TABLE keeps the table/tr/td grid in text/html', async () => {
      // The copy-side sanitizer whitelist had no table tags, so pasting a copied
      // table into Word / Google Docs unwrapped the grid into loose paragraphs.
      const { blockSelection, blocks } = createBlockSelection();
      const clipboardData = { setData: vi.fn() };
      const clipboardEvent = {
        preventDefault: vi.fn(),
        clipboardData,
      } as unknown as ClipboardEvent;

      const [table, cellBlock] = blocks;

      (table as unknown as { id: string }).id = 'block-table';
      (table as unknown as { name: string }).name = 'table';
      (table as unknown as { preservedData: unknown }).preservedData = {
        withHeadings: false,
        content: [[{ blocks: ['cell-a'], colspan: 2 }, { blocks: [], mergedInto: [0, 0] }], ['c', 'd']],
      };
      Object.assign(cellBlock, { id: 'cell-a', parentId: 'block-table', preservedData: { text: 'a' } });
      table.selected = true;

      await blockSelection.copySelectedBlocks(clipboardEvent);

      const htmlCall = clipboardData.setData.mock.calls.find(([format]) => format === 'text/html');
      const html = htmlCall?.[1] as string;

      // The table tag carries layout marks (data-blok-table-headings), so match its name only.
      expect(html).toMatch(/<table[\s>]/);
      expect(html).toContain('<tr>');
      expect(html).toContain('<td');
      expect(html).toContain('colspan="2"');
      expect(html).toContain('a');
      expect(html).toContain('d');
    });

    describe('text/html of a container and its nested children', () => {
      const htmlOf = (setData: ReturnType<typeof vi.fn>): string =>
        (setData.mock.calls.find(([format]) => format === 'text/html')?.[1] as string | undefined) ?? '';
      const count = (html: string, text: string): number => html.split(text).length - 1;

      /** Real holders nest a child's holder inside the container's slot. */
      const nestToggle = (toggle: Block, child: Block): void => {
        const toggleHolder = toggle.holder;
        const childHolder = child.holder;

        toggleHolder.setAttribute('data-blok-element', '');
        childHolder.setAttribute('data-blok-element', '');
        toggleHolder.innerHTML =
          '<div>TOGTITLE</div>' +
          '<div data-blok-toggle-body-placeholder data-blok-chrome>Empty toggle. Click to add a block, or drag blocks here.</div>' +
          '<div data-blok-toggle-children></div>';
        childHolder.innerHTML = '<div>KIDTEXT</div>';
        toggleHolder.querySelector('[data-blok-toggle-children]')?.appendChild(childHolder);
        Object.assign(toggle, { id: 'toggle', name: 'toggle', contentIds: ['kid'], preservedData: { text: 'TOGTITLE' } });
        Object.assign(child, { id: 'kid', parentId: 'toggle' });
      };

      it('writes a selected toggle\'s child once, without the empty-toggle placeholder', async () => {
        const { blockSelection, blocks } = createBlockSelection();
        const clipboardData = { setData: vi.fn() };
        const [toggle, child] = blocks;

        nestToggle(toggle, child);
        toggle.selected = true;
        child.selected = true;

        await blockSelection.copySelectedBlocks({ preventDefault: vi.fn(), clipboardData } as unknown as ClipboardEvent);

        const html = htmlOf(clipboardData.setData);

        expect(count(html, 'KIDTEXT')).toBe(1);
        expect(html).not.toContain('Empty toggle');
        expect(html.indexOf('TOGTITLE')).toBeGreaterThan(-1);
        expect(html.indexOf('TOGTITLE')).toBeLessThan(html.indexOf('KIDTEXT'));
        // Title and child stay separate paragraphs, not one run-on line.
        expect(html).not.toContain('TOGTITLEKIDTEXT');
        expect(html).toBe('<details><summary>TOGTITLE</summary><p>KIDTEXT</p></details>');
      });

      it('writes a selected callout as an aside around its child, without its emoji', async () => {
        const { blockSelection, blocks } = createBlockSelection();
        const clipboardData = { setData: vi.fn() };
        const [callout, child] = blocks;
        const calloutHolder = callout.holder;
        const childHolder = child.holder;

        calloutHolder.setAttribute('data-blok-element', '');
        childHolder.setAttribute('data-blok-element', '');
        calloutHolder.innerHTML = '<div><button>💡</button><div data-blok-nested-blocks></div></div>';
        childHolder.innerHTML = '<div>INCALLOUT</div>';
        calloutHolder.querySelector('[data-blok-nested-blocks]')?.appendChild(childHolder);
        Object.assign(callout, { id: 'callout', name: 'callout', contentIds: ['kid'] });
        Object.assign(child, { id: 'kid', parentId: 'callout' });
        callout.selected = true;
        child.selected = true;

        await blockSelection.copySelectedBlocks({ preventDefault: vi.fn(), clipboardData } as unknown as ClipboardEvent);

        const html = htmlOf(clipboardData.setData);

        expect(count(html, 'INCALLOUT')).toBe(1);
        expect(html).toBe('<aside><p>INCALLOUT</p></aside>');
      });

      it('still writes an unselected child of a selected collapsed toggle', async () => {
        const { blockSelection, blocks } = createBlockSelection();
        const clipboardData = { setData: vi.fn() };
        const [toggle, child] = blocks;

        nestToggle(toggle, child);
        toggle.selected = true;

        await blockSelection.copySelectedBlocks({ preventDefault: vi.fn(), clipboardData } as unknown as ClipboardEvent);

        expect(count(htmlOf(clipboardData.setData), 'KIDTEXT')).toBe(1);
      });

      it('keeps table cell blocks inside the table grid and does not repeat them after it', async () => {
        const { blockSelection, blocks } = createBlockSelection();
        const clipboardData = { setData: vi.fn() };
        const [table, cellBlock] = blocks;

        table.holder.setAttribute('data-blok-element', '');
        cellBlock.holder.setAttribute('data-blok-element', '');
        table.holder.innerHTML =
          '<table><tbody><tr><td><div data-blok-table-cell-blocks data-blok-nested-blocks></div></td></tr></tbody></table>';
        cellBlock.holder.innerHTML = '<div>CELLTEXT</div>';
        table.holder.querySelector('[data-blok-table-cell-blocks]')?.appendChild(cellBlock.holder);
        Object.assign(table, { id: 'table', name: 'table', contentIds: ['cell'], preservedData: { withHeadings: false, content: [[{ blocks: ['cell'] }]] } });
        Object.assign(cellBlock, { id: 'cell', parentId: 'table', preservedData: { text: 'CELLTEXT' } });
        table.selected = true;
        cellBlock.selected = true;

        await blockSelection.copySelectedBlocks({ preventDefault: vi.fn(), clipboardData } as unknown as ClipboardEvent);

        const html = htmlOf(clipboardData.setData);

        expect(count(html, 'CELLTEXT')).toBe(1);
        expect(html).toMatch(/<td>[^<]*CELLTEXT/);
      });
    });

    it('copySelectedBlocksAsMarkdown writes Markdown to the clipboard (Notion Cmd+Shift+C)', async () => {
      const { blockSelection, blocks } = createBlockSelection();
      const writeText = vi.fn().mockResolvedValue(undefined);

      Object.defineProperty(globalThis.navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      });

      const heading = blocks[0];
      const paragraph = blocks[1];

      (heading as unknown as { id: string }).id = 'block-heading';
      (paragraph as unknown as { id: string }).id = 'block-paragraph';
      (heading as unknown as { name: string }).name = 'header';
      (heading as unknown as { preservedData: unknown }).preservedData = { text: 'Title', level: 2 };
      (paragraph as unknown as { preservedData: unknown }).preservedData = { text: 'a <b>bold</b> word' };
      heading.selected = true;
      paragraph.selected = true;

      await blockSelection.copySelectedBlocksAsMarkdown();

      expect(writeText).toHaveBeenCalledWith('## Title\n\na **bold** word');
    });

    it('includes parentId and contentIds in serialized clipboard data for hierarchical blocks', async () => {
      const parentBlock = createBlockStub({
        id: 'parent-1',
        html: '<p>Parent</p>',
        contentIds: ['child-1', 'child-2'],
      });
      const childBlock1 = createBlockStub({
        id: 'child-1',
        html: '<p>Child 1</p>',
        parentId: 'parent-1',
      });
      const childBlock2 = createBlockStub({
        id: 'child-2',
        html: '<p>Child 2</p>',
        parentId: 'parent-1',
      });

      const allHierarchyBlocks = [parentBlock, childBlock1, childBlock2];
      const { blockSelection, modules } = createBlockSelection({
        BlockManager: {
          blocks: allHierarchyBlocks,
          currentBlock: parentBlock,
          getBlockByIndex: vi.fn((index: number) => allHierarchyBlocks[index]),
          withCoveredLayouts: (selected: Block[]): Block[] => selected,
          getBlock: vi.fn(),
          getBlockById: vi.fn((id: string) => allHierarchyBlocks.find(b => b.id === id) ?? undefined),
      getBlockDepth: vi.fn(() => 0),
          removeSelectedBlocks: vi.fn(),
          insertDefaultBlockAtIndex: vi.fn(),
          replaceSelectedBlocks: vi.fn(),
        } as unknown as BlokModules['BlockManager'],
      });

      parentBlock.selected = true;
      childBlock1.selected = true;
      childBlock2.selected = true;

      const clipboardData = { setData: vi.fn() };
      const clipboardEvent = {
        preventDefault: vi.fn(),
        clipboardData,
      } as unknown as ClipboardEvent;

      await blockSelection.copySelectedBlocks(clipboardEvent);

      const mimeType = (modules.Paste as unknown as { MIME_TYPE: string }).MIME_TYPE;
      const blokDataCall = (clipboardData.setData.mock.calls as Array<[string, string]>).find(
        (call) => call[0] === mimeType
      );

      if (blokDataCall === undefined) {
        throw new Error('Expected blok MIME_TYPE clipboard data to be set');
      }

      const serializedData = JSON.parse(blokDataCall[1]) as Array<{
        id: string;
        tool: string;
        parentId?: string | null;
        contentIds?: string[];
      }>;

      // Parent block should have contentIds
      const parentData = serializedData.find(b => b.id === 'parent-1');

      expect(parentData).toBeDefined();
      expect(parentData?.contentIds).toEqual(['child-1', 'child-2']);

      // Child blocks should have parentId
      const child1Data = serializedData.find(b => b.id === 'child-1');
      const child2Data = serializedData.find(b => b.id === 'child-2');

      expect(child1Data?.parentId).toBe('parent-1');
      expect(child2Data?.parentId).toBe('parent-1');
    });
  });

  describe('Bug 4 regression: copying a toggle includes its unselected children', () => {
    it('includes child blocks in clipboard data when only the parent toggle is selected', async () => {
      /**
       * Regression test for Bug 4:
       * When only the toggle block is selected (children are hidden/unselected),
       * copying it should serialize the children too so paste can restore them.
       *
       * Previously: only selected blocks were serialized, so pasting a toggle
       * produced an empty toggle with no children.
       *
       * Fix: copySelectedBlocks must include child blocks of selected blocks,
       * even if those children are not themselves selected.
       */
      const toggleBlock = createBlockStub({
        id: 'toggle-id',
        html: '<p>Toggle text</p>',
        contentIds: ['child-1', 'child-2'],
      });
      const childBlock1 = createBlockStub({
        id: 'child-1',
        html: '<p>Child 1</p>',
        parentId: 'toggle-id',
      });
      const childBlock2 = createBlockStub({
        id: 'child-2',
        html: '<p>Child 2</p>',
        parentId: 'toggle-id',
      });

      const allBlocks = [toggleBlock, childBlock1, childBlock2];

      const { blockSelection, modules } = createBlockSelection({
        BlockManager: {
          blocks: allBlocks,
          currentBlock: toggleBlock,
          getBlockByIndex: vi.fn((index: number) => allBlocks[index]),
          withCoveredLayouts: (selected: Block[]): Block[] => selected,
          getBlock: vi.fn(),
          getBlockById: vi.fn((id: string) => allBlocks.find(b => b.id === id) ?? undefined),
      getBlockDepth: vi.fn(() => 0),
          removeSelectedBlocks: vi.fn(),
          insertDefaultBlockAtIndex: vi.fn(),
          replaceSelectedBlocks: vi.fn(),
        } as unknown as BlokModules['BlockManager'],
      });

      // Only the toggle is selected — children are hidden and NOT selected
      toggleBlock.selected = true;
      childBlock1.selected = false;
      childBlock2.selected = false;

      const clipboardData = { setData: vi.fn() };
      const clipboardEvent = {
        preventDefault: vi.fn(),
        clipboardData,
      } as unknown as ClipboardEvent;

      await blockSelection.copySelectedBlocks(clipboardEvent);

      const mimeType = (modules.Paste as unknown as { MIME_TYPE: string }).MIME_TYPE;
      const blokDataCall = (clipboardData.setData.mock.calls as Array<[string, string]>).find(
        (call) => call[0] === mimeType
      );

      if (blokDataCall === undefined) {
        throw new Error('Expected blok MIME_TYPE clipboard data to be set');
      }

      const serializedData = JSON.parse(blokDataCall[1]) as Array<{
        id: string;
        tool: string;
        parentId?: string | null;
        contentIds?: string[];
      }>;

      // The serialized data must include toggle AND its children
      const ids = serializedData.map(b => b.id);
      expect(ids).toContain('toggle-id');
      expect(ids).toContain('child-1');
      expect(ids).toContain('child-2');

      // Toggle must reference its children
      const toggleData = serializedData.find(b => b.id === 'toggle-id');
      expect(toggleData?.contentIds).toEqual(['child-1', 'child-2']);

      // Children must reference the toggle as their parent
      const child1Data = serializedData.find(b => b.id === 'child-1');
      const child2Data = serializedData.find(b => b.id === 'child-2');
      expect(child1Data?.parentId).toBe('toggle-id');
      expect(child2Data?.parentId).toBe('toggle-id');
    });
  });

  describe('open state in the Blok clipboard', () => {
    it('records whether each copied block is open in this browser, outside its data', async () => {
      const outer = createBlockStub({ id: 'outer', contentIds: ['inner', 'plain'] });
      const inner = createBlockStub({ id: 'inner', parentId: 'outer' });
      const plain = createBlockStub({ id: 'plain', parentId: 'outer' });
      const allBlocks = [outer, inner, plain];
      const openIds = new Set(['outer']);

      const { blockSelection, modules } = createBlockSelection({
        BlockManager: {
          blocks: allBlocks,
          currentBlock: outer,
          getBlockByIndex: vi.fn((index: number) => allBlocks[index]),
          withCoveredLayouts: (selected: Block[]): Block[] => selected,
          getBlock: vi.fn(),
          getBlockById: vi.fn((id: string) => allBlocks.find(b => b.id === id) ?? undefined),
          getBlockDepth: vi.fn(() => 0),
        } as unknown as BlokModules['BlockManager'],
        ViewStateAPI: {
          methods: { get: vi.fn((id: string, key: string) => (key === 'open' && openIds.has(id) ? true : undefined)) },
        } as unknown as BlokModules['ViewStateAPI'],
      });

      outer.selected = true;

      const clipboardData = { setData: vi.fn() };

      await blockSelection.copySelectedBlocks({ preventDefault: vi.fn(), clipboardData } as unknown as ClipboardEvent);

      const mimeType = (modules.Paste as unknown as { MIME_TYPE: string }).MIME_TYPE;
      const payload = (clipboardData.setData.mock.calls as Array<[string, string]>).find((call) => call[0] === mimeType)?.[1] ?? '[]';
      const entries = JSON.parse(payload) as Array<{ id: string; open?: unknown; data: Record<string, unknown> }>;

      expect(entries.map((entry) => [entry.id, entry.open])).toEqual([['outer', true], ['inner', false], ['plain', false]]);
      expect(entries.every((entry) => !('open' in entry.data))).toBe(true);
    });
  });

  describe('sanitizerConfig', () => {
    it('provides default tag white-list when no overrides supplied', () => {
      const { blockSelection } = createBlockSelection();
      const config = (blockSelection as unknown as { sanitizerConfig: SanitizerConfig }).sanitizerConfig;

      expect(config).toMatchObject({
        p: {},
        img: {
          src: true,
          width: true,
          height: true,
        },
        a: { href: true },
      });
    });

    it('merges provided sanitizer overrides with defaults', () => {
      const { blockSelection } = createBlockSelection();
      const override: SanitizerConfig = {
        a: { rel: 'nofollow' },
      };
      const internals = blockSelection as unknown as { config: BlokConfig };

      internals.config = {
        ...internals.config,
        sanitizer: override,
      };

      const config = (blockSelection as unknown as { sanitizerConfig: SanitizerConfig }).sanitizerConfig;

      expect(config.a).toMatchObject({
        href: true,
        rel: 'nofollow',
      });
    });

    it('preserves mark elements with style attribute during sanitization', () => {
      const { blockSelection } = createBlockSelection();
      const config = (blockSelection as unknown as { sanitizerConfig: SanitizerConfig }).sanitizerConfig;

      const html = '<p>Some <mark style="color: #d44c47">colored</mark> text</p>';
      const result = clean(html, config);

      expect(result).toContain('<mark');
      expect(result).toContain('style="color: #d44c47"');
      expect(result).toBe('<p>Some <mark style="color: #d44c47">colored</mark> text</p>');
    });

    it('preserves mark elements with background-color style during sanitization', () => {
      const { blockSelection } = createBlockSelection();
      const config = (blockSelection as unknown as { sanitizerConfig: SanitizerConfig }).sanitizerConfig;

      const html = '<p>Some <mark style="background-color: #ffd43b">highlighted</mark> text</p>';
      const result = clean(html, config);

      expect(result).toContain('<mark');
      expect(result).toContain('style="background-color: #ffd43b"');
    });
  });

  describe('toggleReadOnly', () => {
    const editorOnPage = (): BlockSelectionSetup & { wrapper: HTMLElement } => {
      const wrapper = document.createElement('div');
      const setup = createBlockSelection();

      wrapper.setAttribute(DATA_ATTR.editor, '');
      setup.redactor.append(...setup.blocks.map((block) => block.holder));
      wrapper.appendChild(setup.redactor);
      document.body.appendChild(wrapper);
      setup.modules.UI.nodes.wrapper = wrapper;

      return { ...setup,
        wrapper };
    };

    const select = (node: Node): void => {
      const range = document.createRange();

      range.selectNodeContents(node);
      document.getSelection()?.removeAllRanges();
      document.getSelection()?.addRange(range);
    };

    it('removes the text selection inside the editor and unselects blocks', () => {
      const { blockSelection, blocks } = editorOnPage();

      for (const currentBlock of blocks) {
        currentBlock.selected = true;
      }
      select(blocks[0].holder);

      blockSelection.toggleReadOnly();

      expect(document.getSelection()?.rangeCount).toBe(0);
      expect(blocks.every((block) => !block.selected)).toBe(true);
    });

    it('keeps a selection outside the editor, and still unselects blocks', () => {
      const { blockSelection, blocks } = editorOnPage();
      const outside = document.createElement('p');

      outside.textContent = 'words of the host';
      document.body.appendChild(outside);
      blocks[0].selected = true;
      select(outside);

      blockSelection.toggleReadOnly();

      expect(document.getSelection()?.toString()).toBe('words of the host');
      expect(blocks[0].selected).toBe(false);
    });

    it('keeps a selection in another editor on the page', () => {
      const { blockSelection } = editorOnPage();
      const other = editorOnPage();

      select(other.blocks[0].holder);

      blockSelection.toggleReadOnly();

      expect(document.getSelection()?.rangeCount).toBe(1);
    });

    it('keeps a selection in an editor nested in this one', () => {
      const { blockSelection, blocks } = editorOnPage();
      const inner = editorOnPage();

      blocks[0].holder.appendChild(inner.wrapper);
      select(inner.blocks[0].holder);

      blockSelection.toggleReadOnly();

      expect(document.getSelection()?.rangeCount).toBe(1);
    });

    it('keeps the selection of the page while the editor has no DOM yet', () => {
      const { blockSelection, modules } = createBlockSelection();
      const outside = document.createElement('p');

      outside.textContent = 'words of the host';
      document.body.appendChild(outside);
      Reflect.deleteProperty(modules, 'UI');
      select(outside);

      blockSelection.toggleReadOnly();

      expect(document.getSelection()?.rangeCount).toBe(1);
    });
  });

  describe('handleCommandA', () => {
    const ownerTarget = (holder: HTMLElement, value: string, tag = 'div'): HTMLElement => {
      const owner = document.createElement('div');
      const target = document.createElement(tag);

      owner.setAttribute('data-blok-keyboard-owner', value);
      owner.appendChild(target);
      holder.appendChild(owner);

      return target;
    };

    it('selects every block on the first press from a non-text target in a select-all keyboard owner', () => {
      const { blockSelection, blocks } = createBlockSelection();
      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const preventDefault = vi.fn();
      const event = { target: ownerTarget(blocks[0].holder, 'select-all'), preventDefault } as unknown as KeyboardEvent;

      (blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void }).handleCommandA(event);

      expect(selectAllSpy).toHaveBeenCalledTimes(1);
      expect(preventDefault).toHaveBeenCalled();
    });

    it('leaves a second press from a select-all owner alone once every block is selected', () => {
      const { blockSelection, blocks } = createBlockSelection();
      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const event = { target: ownerTarget(blocks[0].holder, 'select-all'), preventDefault: vi.fn() } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      handler.handleCommandA(event);
      handler.handleCommandA(event);

      expect(selectAllSpy).toHaveBeenCalledTimes(1);
    });

    it('keeps the text stage for a text field inside a select-all owner, and for a plain owner', () => {
      const { blockSelection, blocks } = createBlockSelection();
      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      handler.handleCommandA({ target: ownerTarget(blocks[0].holder, 'select-all', 'input'), preventDefault: vi.fn() } as unknown as KeyboardEvent);
      handler.handleCommandA({ target: ownerTarget(blocks[1].holder, ''), preventDefault: vi.fn() } as unknown as KeyboardEvent);

      expect(selectAllSpy).not.toHaveBeenCalled();
    });

    it('does not jump straight to all-blocks on the second Cmd+A for single-input tools', () => {
      const { blockSelection, blocks } = createBlockSelection();
      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const event = {
        target: blocks[0].holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;

      (blockSelection as unknown as { selection: SelectionUtils }).selection = {
        save: vi.fn(),
        restore: vi.fn(),
        clearSaved: vi.fn(),
      } as unknown as SelectionUtils;

      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      handler.handleCommandA(event);
      handler.handleCommandA(event);

      // The second press selects the block, not all blocks (Notion's intermediate stage).
      expect(selectAllSpy).not.toHaveBeenCalled();
    });

    it('selects the current block on second Cmd+A, then all blocks on third, for single-input tools', () => {
      const { blockSelection, blocks } = createBlockSelection();
      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const selectBlockSpy = vi.spyOn(blockSelection, 'selectBlock');
      const event = {
        target: blocks[0].holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;

      (blockSelection as unknown as { selection: SelectionUtils }).selection = {
        save: vi.fn(),
        restore: vi.fn(),
        clearSaved: vi.fn(),
      } as unknown as SelectionUtils;

      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      // 1st press: native text selection only — no block-level selection yet.
      handler.handleCommandA(event);
      expect(selectBlockSpy).not.toHaveBeenCalled();
      expect(selectAllSpy).not.toHaveBeenCalled();

      // 2nd press: select just this block (the stage Notion has that Blok was skipping).
      handler.handleCommandA(event);
      expect(selectBlockSpy).toHaveBeenCalledWith(blocks[0]);
      expect(selectAllSpy).not.toHaveBeenCalled();

      // 3rd press: escalate to all blocks.
      handler.handleCommandA(event);
      expect(selectAllSpy).toHaveBeenCalledTimes(1);
    });

    it('reaches all-blocks in two presses for an empty block (no native text to select)', () => {
      const { blockSelection, blocks } = createBlockSelection();
      (blocks[0] as unknown as { isEmpty: boolean }).isEmpty = true;
      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const selectBlockSpy = vi.spyOn(blockSelection, 'selectBlock');
      const event = {
        target: blocks[0].holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      // 1st press on an empty block goes straight to block selection.
      handler.handleCommandA(event);
      expect(selectBlockSpy).toHaveBeenCalledWith(blocks[0]);
      expect(selectAllSpy).not.toHaveBeenCalled();

      // 2nd press escalates to all blocks.
      handler.handleCommandA(event);
      expect(selectAllSpy).toHaveBeenCalledTimes(1);
    });

    it('is a terminal no-op once all blocks are selected (does not loop back to text selection)', () => {
      const { blockSelection, blocks } = createBlockSelection();
      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const selectBlockSpy = vi.spyOn(blockSelection, 'selectBlock');
      const event = {
        target: blocks[0].holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      handler.handleCommandA(event); // text
      handler.handleCommandA(event); // block
      handler.handleCommandA(event); // all blocks
      expect(selectAllSpy).toHaveBeenCalledTimes(1);

      const selectBlockCallsAfterAll = selectBlockSpy.mock.calls.length;

      // 4th and 5th presses must NOT re-enter the cycle.
      handler.handleCommandA(event);
      handler.handleCommandA(event);

      expect(selectAllSpy).toHaveBeenCalledTimes(1);
      expect(selectBlockSpy.mock.calls.length).toBe(selectBlockCallsAfterAll);
    });

    it('promotes straight to block selection on the first press when the text is already fully selected', () => {
      const { blockSelection, blocks } = createBlockSelection();
      const pluginsContent = document.createElement('div');

      pluginsContent.textContent = 'Sample text';
      Object.defineProperty(blocks[0], 'pluginsContent', {
        configurable: true,
        get: () => pluginsContent,
      });
      const selectBlockSpy = vi.spyOn(blockSelection, 'selectBlock');
      const getSpy = vi.spyOn(SelectionUtils, 'get').mockReturnValue({
        isCollapsed: false,
        rangeCount: 1,
        toString: () => 'Sample text',
        removeAllRanges: vi.fn(),
      } as unknown as Selection);
      const event = {
        target: blocks[0].holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      handler.handleCommandA(event);

      expect(selectBlockSpy).toHaveBeenCalledWith(blocks[0]);

      getSpy.mockRestore();
    });

    it('selects current block when tool exposes multiple inputs', () => {
      const multiInput = document.createElement('div');
      const { blockSelection, blocks } = createBlockSelection();
      const blockManager = (blockSelection as unknown as { Blok: BlokModules }).Blok.BlockManager;
      const targetBlock = blocks[0];

      (targetBlock as unknown as { inputs: HTMLElement[] }).inputs = [multiInput, document.createElement('div')];
      const selectBlockSpy = vi.spyOn(blockSelection, 'selectBlock');
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      const event = {
        target: targetBlock.holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;

      (blockManager.getBlock as (element: HTMLElement) => Block | null).call(blockManager, targetBlock.holder);

      handler.handleCommandA(event);
      expect(selectBlockSpy).not.toHaveBeenCalled();

      handler.handleCommandA(event);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
      expect(selectBlockSpy).toHaveBeenCalledWith(targetBlock);
    });

    it('defers to native input selection before enabling block selection', () => {
      const { blockSelection, modules } = createBlockSelection();
      const rectangleSelection = modules.RectangleSelection as unknown as { clearSelection: ReturnType<typeof vi.fn> };
      const handler = blockSelection as unknown as {
        handleCommandA: (event: KeyboardEvent) => void;
        readyToBlockSelection: boolean;
      };
      const event = {
        target: document.createElement('input'),
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;

      handler.handleCommandA(event);

      expect(rectangleSelection.clearSelection).toHaveBeenCalledTimes(1);
      expect(handler.readyToBlockSelection).toBe(true);
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('M6: when nested, escalates block → container siblings → all blocks', () => {
      const container = createBlockStub({ id: 'container', contentIds: ['c1', 'c2'] });
      const c1 = createBlockStub({ id: 'c1', parentId: 'container' });
      const c2 = createBlockStub({ id: 'c2', parentId: 'container' });
      const root = createBlockStub({ id: 'root' });
      const allBlocks = [container, c1, c2, root];

      const { blockSelection } = createBlockSelection({
        BlockManager: {
          blocks: allBlocks,
          currentBlock: c1,
          getBlockByIndex: vi.fn((index: number) => allBlocks[index]),
          withCoveredLayouts: (selected: Block[]): Block[] => selected,
          getBlock: vi.fn((element: HTMLElement) => allBlocks.find((block) => block.holder === element) ?? null),
          getBlockById: vi.fn((id: string) => allBlocks.find((block) => block.id === id) ?? undefined),
          getBlockDepth: vi.fn(() => 0),
          removeSelectedBlocks: vi.fn(),
          insertDefaultBlockAtIndex: vi.fn(),
          replaceSelectedBlocks: vi.fn(),
        } as unknown as BlokModules['BlockManager'],
      });

      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const event = {
        target: c1.holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      // 1st press: native text selection only.
      handler.handleCommandA(event);
      expect(c1.selected).toBe(false);

      // 2nd press: select just the nested block.
      handler.handleCommandA(event);
      expect(c1.selected).toBe(true);
      expect(c2.selected).toBe(false);
      expect(selectAllSpy).not.toHaveBeenCalled();

      // 3rd press: container-scoped intermediate stage — select the container's siblings.
      handler.handleCommandA(event);
      expect(c1.selected).toBe(true);
      expect(c2.selected).toBe(true);
      expect(root.selected).toBe(false);
      expect(blockSelection.allBlocksSelected).toBe(false);
      expect(selectAllSpy).not.toHaveBeenCalled();

      // 4th press: escalate to the whole document.
      handler.handleCommandA(event);
      expect(selectAllSpy).toHaveBeenCalledTimes(1);

      // 5th press: terminal no-op once everything is selected.
      handler.handleCommandA(event);
      expect(selectAllSpy).toHaveBeenCalledTimes(1);
    });

    it('M6: a root parent with Tab-nested children escalates block → block+subtree → all blocks', () => {
      // A root-level parent (parentId === null) whose children were nested via Tab.
      const parent = createBlockStub({ id: 'parent', contentIds: ['child-1', 'child-2'] });
      const child1 = createBlockStub({ id: 'child-1', parentId: 'parent', contentIds: ['grandchild'] });
      const grandchild = createBlockStub({ id: 'grandchild', parentId: 'child-1' });
      const child2 = createBlockStub({ id: 'child-2', parentId: 'parent' });
      const sibling = createBlockStub({ id: 'sibling' });
      const allBlocks = [parent, child1, grandchild, child2, sibling];

      const { blockSelection } = createBlockSelection({
        BlockManager: {
          blocks: allBlocks,
          currentBlock: parent,
          getBlockByIndex: vi.fn((index: number) => allBlocks[index]),
          withCoveredLayouts: (selected: Block[]): Block[] => selected,
          getBlock: vi.fn((element: HTMLElement) => allBlocks.find((block) => block.holder === element) ?? null),
          getBlockById: vi.fn((id: string) => allBlocks.find((block) => block.id === id) ?? undefined),
          getBlockDepth: vi.fn(() => 0),
          removeSelectedBlocks: vi.fn(),
          insertDefaultBlockAtIndex: vi.fn(),
          replaceSelectedBlocks: vi.fn(),
        } as unknown as BlokModules['BlockManager'],
      });

      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const event = {
        target: parent.holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      // 1st press: native text selection only.
      handler.handleCommandA(event);
      expect(parent.selected).toBe(false);

      // 2nd press: select just the parent block.
      handler.handleCommandA(event);
      expect(parent.selected).toBe(true);
      expect(child1.selected).toBe(false);
      expect(selectAllSpy).not.toHaveBeenCalled();

      // 3rd press: select the parent PLUS its entire nested subtree (DFS over contentIds).
      handler.handleCommandA(event);
      expect(parent.selected).toBe(true);
      expect(child1.selected).toBe(true);
      expect(grandchild.selected).toBe(true);
      expect(child2.selected).toBe(true);
      expect(sibling.selected).toBe(false);
      expect(blockSelection.allBlocksSelected).toBe(false);
      expect(selectAllSpy).not.toHaveBeenCalled();

      // 4th press: escalate to the whole document.
      handler.handleCommandA(event);
      expect(selectAllSpy).toHaveBeenCalledTimes(1);
    });

    it('M6: a nested parent escalates block → block+subtree → container siblings → all blocks', () => {
      // A nested parent (parentId set) that itself owns children: the subtree
      // stage fires before the container-siblings stage.
      const container = createBlockStub({ id: 'container', contentIds: ['p', 'uncle'] });
      const parent = createBlockStub({ id: 'p', parentId: 'container', contentIds: ['kid'] });
      const kid = createBlockStub({ id: 'kid', parentId: 'p' });
      const uncle = createBlockStub({ id: 'uncle', parentId: 'container' });
      const root = createBlockStub({ id: 'root' });
      const allBlocks = [container, parent, kid, uncle, root];

      const { blockSelection } = createBlockSelection({
        BlockManager: {
          blocks: allBlocks,
          currentBlock: parent,
          getBlockByIndex: vi.fn((index: number) => allBlocks[index]),
          withCoveredLayouts: (selected: Block[]): Block[] => selected,
          getBlock: vi.fn((element: HTMLElement) => allBlocks.find((block) => block.holder === element) ?? null),
          getBlockById: vi.fn((id: string) => allBlocks.find((block) => block.id === id) ?? undefined),
          getBlockDepth: vi.fn(() => 0),
          removeSelectedBlocks: vi.fn(),
          insertDefaultBlockAtIndex: vi.fn(),
          replaceSelectedBlocks: vi.fn(),
        } as unknown as BlokModules['BlockManager'],
      });

      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const event = {
        target: parent.holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      handler.handleCommandA(event); // text
      handler.handleCommandA(event); // this block
      expect(parent.selected).toBe(true);
      expect(kid.selected).toBe(false);

      // subtree stage: parent + its own descendants only.
      handler.handleCommandA(event);
      expect(parent.selected).toBe(true);
      expect(kid.selected).toBe(true);
      expect(uncle.selected).toBe(false);
      expect(selectAllSpy).not.toHaveBeenCalled();

      // container stage: parent's container siblings.
      handler.handleCommandA(event);
      expect(uncle.selected).toBe(true);
      expect(root.selected).toBe(false);
      expect(selectAllSpy).not.toHaveBeenCalled();

      // all blocks.
      handler.handleCommandA(event);
      expect(selectAllSpy).toHaveBeenCalledTimes(1);
    });

    it('M7: a block pre-selected via selectBlock escalates to all-blocks on the next Cmd+A', () => {
      const { blockSelection, blocks } = createBlockSelection();
      const selectAllSpy = vi.spyOn(blockSelection as unknown as { selectAllBlocks: () => void }, 'selectAllBlocks');
      const event = {
        target: blocks[0].holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      // Pre-select the block through a non-Cmd+A path (caret / rectangle / public API).
      blockSelection.selectBlock(blocks[0]);

      // The next Cmd+A must escalate, not drop back into the text-selection stage.
      handler.handleCommandA(event);
      expect(selectAllSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('prepare', () => {
    it('creates selection instance and registers shortcut handler', () => {
      const { blockSelection, redactor } = createBlockSelection();
      const shortcutsAdd = vi.spyOn(Shortcuts, 'add').mockImplementation(() => undefined);

      blockSelection.prepare();

      expect(shortcutsAdd).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'CMD+A',
          on: redactor })
      );
      expect((blockSelection as unknown as { selection: SelectionUtils }).selection).toBeInstanceOf(SelectionUtils);
    });

    it('handles read-only mode by selecting all blocks via shortcut handler', () => {
      const { blockSelection, modules, blocks } = createBlockSelection();

      Object.defineProperty(modules.ReadOnly, 'isEnabled', {
        value: true,
        writable: true,
        configurable: true,
      });
      const shortcutsAdd = vi.spyOn(Shortcuts, 'add').mockImplementation(() => undefined);

      blockSelection.prepare();

      expect(shortcutsAdd).toHaveBeenCalledTimes(1);

      const handler = (shortcutsAdd.mock.calls[0]?.[0] as { handler: (event: KeyboardEvent) => void }).handler;
      const event = {
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;

      handler(event);

      // Verify the observable outcome: all blocks should be selected
      expect(blocks.every((block) => block.selected)).toBe(true);
      expect(blockSelection.allBlocksSelected).toBe(true);
    });
  });

  describe('Cmd+A in read-only that lands outside the redactor', () => {
    const pressCommandA = (target: EventTarget, held: KeyboardEventInit = { metaKey: true }): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { code: 'KeyA', key: 'a', ...held, bubbles: true, cancelable: true });

      target.dispatchEvent(event);

      return event;
    };

    const setup = (): ReturnType<typeof createBlockSelection> => {
      const setupResult = createBlockSelection();

      Object.defineProperty(setupResult.modules.ReadOnly, 'isEnabled', { value: true, configurable: true });
      setupResult.redactor.textContent = 'read-only text';
      document.body.appendChild(setupResult.redactor);
      vi.spyOn(Shortcuts, 'add').mockImplementation(() => undefined);
      setupResult.blockSelection.prepare();

      return setupResult;
    };

    const teardown = (blockSelection: BlockSelection): void => {
      (blockSelection as unknown as { listeners: { removeAll: () => void } }).listeners.removeAll();
    };

    it('selects every block when the page selection is in this editor', () => {
      const { blockSelection, blocks, redactor } = setup();

      window.getSelection()?.collapse(redactor.firstChild, 2);
      const event = pressCommandA(document.body);

      expect(blocks.every((block) => block.selected)).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      teardown(blockSelection);
    });

    it('on a Mac, Control+A is the text\'s: no block is selected', () => {
      usePlatform('mac');
      const { blockSelection, blocks, redactor } = setup();

      window.getSelection()?.collapse(redactor.firstChild, 2);

      expect(pressCommandA(document.body, { ctrlKey: true }).defaultPrevented).toBe(false);
      expect(blocks.some((block) => block.selected)).toBe(false);

      pressCommandA(document.body);

      expect(blocks.every((block) => block.selected)).toBe(true);
      teardown(blockSelection);
    });

    it('leaves the page alone when the selection is in another editor', () => {
      const { blockSelection, blocks } = setup();
      const other = document.createElement('div');

      other.textContent = 'another editor';
      document.body.appendChild(other);
      window.getSelection()?.collapse(other.firstChild, 2);
      const event = pressCommandA(document.body);

      expect(blocks.some((block) => block.selected)).toBe(false);
      expect(event.defaultPrevented).toBe(false);
      teardown(blockSelection);
    });
  });

  describe('a key on a block selection in read-only (RULES L1)', () => {
    const setup = (readOnly: boolean): ReturnType<typeof createBlockSelection> => {
      const setupResult = createBlockSelection();

      Object.defineProperty(setupResult.modules.ReadOnly, 'isEnabled', { value: readOnly, configurable: true });
      document.body.appendChild(setupResult.redactor);
      vi.spyOn(Shortcuts, 'add').mockImplementation(() => undefined);
      setupResult.blockSelection.prepare();

      return setupResult;
    };

    const teardown = (blockSelection: BlockSelection): void => {
      (blockSelection as unknown as { listeners: { removeAll: () => void } }).listeners.removeAll();
    };

    it('reaches the selection action table, since the keyboard controller is off', () => {
      const { blockSelection, modules } = setup(true);
      const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });

      document.body.dispatchEvent(event);

      expect(modules.BlockEvents.handleSelectionKey).toHaveBeenCalledWith(event);
      teardown(blockSelection);
    });

    it('stands down inside a keyboard owner', () => {
      const { blockSelection, modules, redactor } = setup(true);
      const owner = document.createElement('div');
      const field = document.createElement('div');

      owner.setAttribute('data-blok-keyboard-owner', '');
      field.tabIndex = 0;
      owner.appendChild(field);
      redactor.appendChild(owner);
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));

      expect(modules.BlockEvents.handleSelectionKey).not.toHaveBeenCalled();
      teardown(blockSelection);
    });

    it('leaves an editable page to the keyboard controller', () => {
      const { blockSelection, modules } = setup(false);

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));

      expect(modules.BlockEvents.handleSelectionKey).not.toHaveBeenCalled();
      teardown(blockSelection);
    });
  });

  describe('a keyboard owner hands an arrow back at its edge', () => {
    const setup = (): ReturnType<typeof createBlockSelection> & { row: HTMLElement } => {
      const setupResult = createBlockSelection();
      const owner = document.createElement('div');
      const row = document.createElement('div');

      setupResult.blocks.forEach((block) => setupResult.redactor.appendChild(block.holder));
      owner.setAttribute('data-blok-keyboard-owner', '');
      row.tabIndex = 0;
      owner.appendChild(row);
      setupResult.blocks[0].holder.appendChild(owner);
      document.body.appendChild(setupResult.redactor);
      vi.spyOn(Shortcuts, 'add').mockImplementation(() => undefined);
      setupResult.blockSelection.prepare();
      row.focus();

      return { ...setupResult, row };
    };

    const handOff = (target: HTMLElement, direction: 'next' | 'previous'): boolean =>
      target.dispatchEvent(new CustomEvent(KEYBOARD_OWNER_EDGE_EVENT, { bubbles: true, cancelable: true, detail: { direction } }));

    afterEach(() => {
      vi.mocked(announce).mockClear();
    });

    it('selects only the next block, drops focus to the body and cancels the event', () => {
      const { blockSelection, blocks, row } = setup();

      expect(handOff(row, 'next')).toBe(false);
      expect(blocks.map((block) => block.selected)).toEqual([false, true, false]);
      expect(document.body).toHaveFocus();
      expect(blockSelection.navigationFocusedBlock).toBe(blocks[1]);
    });

    it('skips a block in a hidden slot, as arrow navigation does', () => {
      const { blocks, row } = setup();
      const slot = document.createElement('div');

      slot.hidden = true;
      blocks[1].holder.replaceWith(slot);
      slot.appendChild(blocks[1].holder);

      handOff(row, 'next');

      expect(blocks.map((block) => block.selected)).toEqual([false, false, true]);
    });

    it('leaves everything alone when no block follows', () => {
      const { blockSelection, blocks, row } = setup();

      blocks[2].holder.appendChild(row.parentElement ?? row);
      row.focus();

      expect(handOff(row, 'next')).toBe(true);
      expect(blocks.some((block) => block.selected)).toBe(false);
      expect(row).toHaveFocus();
      expect(blockSelection.navigationModeEnabled).toBe(false);
    });

    it('a plain arrow inside an owner that does not hand off changes nothing', () => {
      const { blockSelection, blocks, row } = setup();

      row.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));

      expect(blocks.some((block) => block.selected)).toBe(false);
      expect(row).toHaveFocus();
      expect(blockSelection.navigationModeEnabled).toBe(false);
    });
  });

  describe('destroy', () => {
    it('removes the CMD+A shortcut', () => {
      const { blockSelection, modules } = createBlockSelection();
      const shortcutsRemove = vi.spyOn(Shortcuts, 'remove').mockImplementation(() => undefined);

      blockSelection.destroy();

      expect(shortcutsRemove).toHaveBeenCalledWith(modules.UI.nodes.redactor, 'CMD+A');
    });
  });

  describe('navigation mode', () => {
    describe('navigationModeEnabled', () => {
      it('returns false by default', () => {
        const { blockSelection } = createBlockSelection();

        expect(blockSelection.navigationModeEnabled).toBe(false);
      });

      it('returns true after enabling navigation mode', () => {
        const { blockSelection } = createBlockSelection();

        blockSelection.enableNavigationMode();

        expect(blockSelection.navigationModeEnabled).toBe(true);
      });
    });

    describe('navigationFocusedBlock', () => {
      it('returns undefined when navigation mode is disabled', () => {
        const { blockSelection } = createBlockSelection();

        expect(blockSelection.navigationFocusedBlock).toBeUndefined();
      });

      it('returns the focused block when navigation mode is enabled', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 1;

        blockSelection.enableNavigationMode();

        expect(blockSelection.navigationFocusedBlock).toBe(blocks[1]);
      });
    });

    describe('enableNavigationMode', () => {
      it('sets navigation focus to current block', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 1;

        blockSelection.enableNavigationMode();

        expect(blockSelection.navigationModeEnabled).toBe(true);
        expect(blockSelection.navigationFocusedBlock).toBe(blocks[1]);
        expect(blocks[1].holder).toHaveAttribute('data-blok-navigation-focused', 'true');
      });

      it('starts from first block when no current block', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = -1;

        blockSelection.enableNavigationMode();

        expect(blockSelection.navigationFocusedBlock).toBe(blocks[0]);
      });

      it('does nothing if already enabled', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 0;

        blockSelection.enableNavigationMode();
        blockManager.currentBlockIndex = 2;
        blockSelection.enableNavigationMode();

        expect(blockSelection.navigationFocusedBlock).toBe(blocks[0]);
      });
    });

    describe('disableNavigationMode', () => {
      it('removes navigation highlight from focused block', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 1;

        blockSelection.enableNavigationMode();
        blockSelection.disableNavigationMode();

        expect(blockSelection.navigationModeEnabled).toBe(false);
        expect(blocks[1].holder).not.toHaveAttribute('data-blok-navigation-focused');
      });

      it('focuses block for editing when requested', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };
        const caret = modules.Caret as unknown as {
          setToBlock: ReturnType<typeof vi.fn>;
          positions: { END: string };
        };

        caret.positions = { END: 'end' };
        blockManager.currentBlockIndex = 1;

        blockSelection.enableNavigationMode();
        blockSelection.disableNavigationMode(true);

        expect(caret.setToBlock).toHaveBeenCalledWith(blocks[1], 'end');
        expect(blockManager.currentBlockIndex).toBe(1);
      });

      it('does nothing if not enabled', () => {
        const { blockSelection, modules } = createBlockSelection();
        const caret = modules.Caret as unknown as { setToBlock: ReturnType<typeof vi.fn> };

        blockSelection.disableNavigationMode(true);

        expect(caret.setToBlock).not.toHaveBeenCalled();
      });
    });

    describe('navigateNext', () => {
      it('moves focus to next block', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 0;

        blockSelection.enableNavigationMode();

        const result = blockSelection.navigateNext();

        expect(result).toBe(true);
        expect(blockSelection.navigationFocusedBlock).toBe(blocks[1]);
        expect(blocks[0].holder).not.toHaveAttribute('data-blok-navigation-focused');
        expect(blocks[1].holder).toHaveAttribute('data-blok-navigation-focused', 'true');
      });

      it('returns false when at last block', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 2;

        blockSelection.enableNavigationMode();

        const result = blockSelection.navigateNext();

        expect(result).toBe(false);
        expect(blockSelection.navigationFocusedBlock).toBe(blocks[2]);
      });

      it('returns false when navigation mode is disabled', () => {
        const { blockSelection } = createBlockSelection();

        const result = blockSelection.navigateNext();

        expect(result).toBe(false);
      });
    });

    describe('navigatePrevious', () => {
      it('moves focus to previous block', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 2;

        blockSelection.enableNavigationMode();

        const result = blockSelection.navigatePrevious();

        expect(result).toBe(true);
        expect(blockSelection.navigationFocusedBlock).toBe(blocks[1]);
        expect(blocks[2].holder).not.toHaveAttribute('data-blok-navigation-focused');
        expect(blocks[1].holder).toHaveAttribute('data-blok-navigation-focused', 'true');
      });

      it('returns false when at first block', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 0;

        blockSelection.enableNavigationMode();

        const result = blockSelection.navigatePrevious();

        expect(result).toBe(false);
        expect(blockSelection.navigationFocusedBlock).toBe(blocks[0]);
      });

      it('returns false when navigation mode is disabled', () => {
        const { blockSelection } = createBlockSelection();

        const result = blockSelection.navigatePrevious();

        expect(result).toBe(false);
      });
    });

    describe('blocks a container keeps hidden', () => {
      const hideMiddle = (blocks: Block[]): void => {
        const pool = document.createElement('div');

        pool.hidden = true;
        pool.appendChild(blocks[1].holder);
      };

      it('steps over a block inside a hidden slot on ArrowDown', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();

        hideMiddle(blocks);
        (modules.BlockManager as unknown as { currentBlockIndex: number }).currentBlockIndex = 0;
        blockSelection.enableNavigationMode();

        expect(blockSelection.navigateNext()).toBe(true);
        expect(blockSelection.navigationFocusedBlock).toBe(blocks[2]);
      });

      it('steps over a block inside a hidden slot on ArrowUp', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();

        hideMiddle(blocks);
        (modules.BlockManager as unknown as { currentBlockIndex: number }).currentBlockIndex = 2;
        blockSelection.enableNavigationMode();

        expect(blockSelection.navigatePrevious()).toBe(true);
        expect(blockSelection.navigationFocusedBlock).toBe(blocks[0]);
      });
    });

    describe('focus survives blocks inserted above it', () => {
      it('keeps the focused block when a block is inserted above it', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };
        const [first, focused, last] = blocks;

        blockManager.currentBlockIndex = 1;
        blockSelection.enableNavigationMode();

        // A remote peer (or the API) inserts a block at the top.
        blocks.unshift(createBlockStub({ id: 'inserted' }));

        expect(blockSelection.navigationFocusedBlock).toBe(focused);
        expect(blockSelection.navigateNext()).toBe(true);
        expect(blockSelection.navigationFocusedBlock).toBe(last);
        expect(blockSelection.navigatePrevious()).toBe(true);
        expect(blockSelection.navigationFocusedBlock).toBe(focused);
        expect(first.holder).not.toHaveAttribute('data-blok-navigation-focused');
      });

      it('follows the focused block when a peer convert swaps its Block object', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blocks.forEach((block, index) => Object.assign(block, { id: `b${index}` }));
        blockManager.currentBlockIndex = 1;
        blockSelection.enableNavigationMode();

        const converted = createBlockStub({ id: 'b1' });

        blocks.splice(1, 1, converted);

        expect(blockSelection.navigationFocusedBlock).toBe(converted);
        expect(blockSelection.navigateNext()).toBe(true);
        expect(blockSelection.navigationFocusedBlock).toBe(blocks[2]);
      });

      it('does not refocus a block a peer deleted when the peer re-adds its id', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blocks.forEach((block, index) => Object.assign(block, { id: `b${index}` }));
        blockManager.currentBlockIndex = 1;
        blockSelection.enableNavigationMode();

        const [deleted] = blocks.splice(1, 1);

        blockSelection.forgetRemovedBlock(deleted);
        blocks.splice(1, 0, createBlockStub({ id: 'b1' }));

        expect(blockSelection.navigationFocusedBlock).toBeUndefined();
      });

      it('edits the focused block, not its old index, after a block is inserted above it', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number; currentBlock: Block | undefined };
        const caret = modules.Caret as unknown as { setToBlock: ReturnType<typeof vi.fn>; positions: { END: string } };
        const focused = blocks[1];

        caret.positions = { END: 'end' };
        blockManager.currentBlockIndex = 1;
        blockSelection.enableNavigationMode();

        blocks.unshift(createBlockStub({ id: 'inserted' }));
        blockSelection.disableNavigationMode(true);

        expect(caret.setToBlock).toHaveBeenCalledWith(focused, 'end');
        expect(blockManager.currentBlock).toBe(focused);
      });
    });

    describe('real block selection (Notion parity)', () => {
      it('enableNavigationMode marks the focused block as a REAL selection', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 1;

        blockSelection.enableNavigationMode();

        // Escape must produce a genuine block selection so Backspace/Delete,
        // Cmd+C and Shift+Arrow (all gated on anyBlockSelected) actually fire.
        expect(blocks[1].selected).toBe(true);
        expect(blockSelection.anyBlockSelected).toBe(true);
      });

      it('navigateNext moves the real selection to the adjacent block (stays single-selection)', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 0;

        blockSelection.enableNavigationMode();
        blockSelection.navigateNext();

        expect(blocks[0].selected).toBe(false);
        expect(blocks[1].selected).toBe(true);
        expect(blockSelection.selectedBlocks).toEqual([blocks[1]]);
      });

      it('navigatePrevious moves the real selection to the previous block (stays single-selection)', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 2;

        blockSelection.enableNavigationMode();
        blockSelection.navigatePrevious();

        expect(blocks[2].selected).toBe(false);
        expect(blocks[1].selected).toBe(true);
        expect(blockSelection.selectedBlocks).toEqual([blocks[1]]);
      });

      it('navigating collapses any Shift+Arrow extension back to a single selection', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 0;

        blockSelection.enableNavigationMode();
        // Simulate a Shift+Arrow extension leaving a second block selected.
        blocks[1].selected = true;
        blockSelection.clearCache();

        blockSelection.navigateNext();

        expect(blockSelection.selectedBlocks).toEqual([blocks[1]]);
      });

      it('disableNavigationMode clears the real selection', () => {
        const { blockSelection, blocks, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 1;

        blockSelection.enableNavigationMode();
        blockSelection.disableNavigationMode(false);

        expect(blocks[1].selected).toBe(false);
        expect(blockSelection.anyBlockSelected).toBe(false);
      });
    });

    describe('clearSelection disables navigation mode', () => {
      it('disables navigation mode when selection is cleared', () => {
        const { blockSelection, modules } = createBlockSelection();
        const blockManager = modules.BlockManager as unknown as { currentBlockIndex: number };

        blockManager.currentBlockIndex = 1;

        blockSelection.enableNavigationMode();
        expect(blockSelection.navigationModeEnabled).toBe(true);

        blockSelection.clearSelection();

        expect(blockSelection.navigationModeEnabled).toBe(false);
      });
    });
  });

  describe('screen-reader announcements (H9)', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      (announce as ReturnType<typeof vi.fn>).mockClear();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('announces an assertive entry hint when navigation mode is enabled', () => {
      const { blockSelection, modules } = createBlockSelection();

      blockSelection.enableNavigationMode();

      expect(modules.I18n.t).toHaveBeenCalledWith('a11y.navigationModeEntered');
      expect(announce).toHaveBeenCalledWith('a11y.navigationModeEntered', { politeness: 'assertive' });
    });

    it('announces the focused block position after the throttle window', async () => {
      const { blockSelection, modules } = createBlockSelection();

      blockSelection.enableNavigationMode();

      await vi.advanceTimersByTimeAsync(300);

      expect(modules.I18n.t).toHaveBeenCalledWith('a11y.navigationPosition', {
        tool: 'Текст',
        position: 1,
        total: 3,
      });
      expect(announce).toHaveBeenCalledWith('a11y.navigationPosition', { politeness: 'polite' });
    });

    it('coalesces rapid navigation into a single throttled position announcement', async () => {
      const { blockSelection, modules } = createBlockSelection();

      blockSelection.enableNavigationMode();
      blockSelection.navigateNext();
      blockSelection.navigateNext();

      await vi.advanceTimersByTimeAsync(300);

      const positionCalls = (modules.I18n.t as ReturnType<typeof vi.fn>).mock.calls.filter(
        (call) => call[0] === 'a11y.navigationPosition'
      );

      expect(positionCalls).toHaveLength(1);
      expect(positionCalls[0][1]).toEqual({ tool: 'Текст', position: 3, total: 3 });
    });

    it('announces a polite exit hint when navigation mode is disabled', () => {
      const { blockSelection } = createBlockSelection();

      blockSelection.enableNavigationMode();
      (announce as ReturnType<typeof vi.fn>).mockClear();

      blockSelection.disableNavigationMode();

      expect(announce).toHaveBeenCalledWith('a11y.navigationModeExited', { politeness: 'polite' });
    });

    it('does not announce a stale position when returning to the last-announced block within the throttle window', async () => {
      const { blockSelection, modules } = createBlockSelection();

      blockSelection.enableNavigationMode();

      // First announcement fires for index 0 (position 1).
      await vi.advanceTimersByTimeAsync(300);

      (modules.I18n.t as ReturnType<typeof vi.fn>).mockClear();
      (announce as ReturnType<typeof vi.fn>).mockClear();

      // Move away and back within the throttle window: the pending index 1
      // must NOT fire — the user is back on the already-announced index 0.
      blockSelection.navigateNext();
      blockSelection.navigatePrevious();

      await vi.advanceTimersByTimeAsync(300);

      const positionCalls = (modules.I18n.t as ReturnType<typeof vi.fn>).mock.calls.filter(
        (call) => call[0] === 'a11y.navigationPosition'
      );

      expect(positionCalls).toHaveLength(0);
    });

    it('still announces a new position reached within the throttle window after returning and moving again', async () => {
      const { blockSelection, modules } = createBlockSelection();

      blockSelection.enableNavigationMode();
      await vi.advanceTimersByTimeAsync(300);

      (modules.I18n.t as ReturnType<typeof vi.fn>).mockClear();

      // 0 → 1 → 0 → 1 → 2 within the window: only the final index 2 fires.
      blockSelection.navigateNext();
      blockSelection.navigatePrevious();
      blockSelection.navigateNext();
      blockSelection.navigateNext();

      await vi.advanceTimersByTimeAsync(300);

      const positionCalls = (modules.I18n.t as ReturnType<typeof vi.fn>).mock.calls.filter(
        (call) => call[0] === 'a11y.navigationPosition'
      );

      expect(positionCalls).toHaveLength(1);
      expect(positionCalls[0][1]).toEqual({ tool: 'Текст', position: 3, total: 3 });
    });

    // A late announce() after the last editor is gone re-creates the shared
    // live regions with no owner, so nothing ever removes them.
    it('does not announce the position after the editor is destroyed inside the throttle window', async () => {
      const { blockSelection } = createBlockSelection();

      blockSelection.enableNavigationMode();
      (announce as ReturnType<typeof vi.fn>).mockClear();

      blockSelection.markDestroyed();
      blockSelection.destroy();

      await vi.advanceTimersByTimeAsync(300);

      expect(announce).not.toHaveBeenCalled();
    });

    it('does not announce the position when the editor is destroyed while the tool name resolves', async () => {
      const { blockSelection, blocks } = createBlockSelection();
      const resolveEntry: { current: (entry: { titleKey: string }) => void } = { current: () => undefined };
      const entry = new Promise<{ titleKey: string }>((resolve) => {
        resolveEntry.current = resolve;
      });

      vi.mocked(blocks[0].getActiveToolboxEntry).mockReturnValueOnce(entry);

      blockSelection.enableNavigationMode();
      await vi.advanceTimersByTimeAsync(300);
      (announce as ReturnType<typeof vi.fn>).mockClear();

      blockSelection.markDestroyed();
      blockSelection.destroy();
      resolveEntry.current({ titleKey: 'text' });
      await vi.advanceTimersByTimeAsync(0);

      expect(announce).not.toHaveBeenCalled();
    });
  });

  describe('Cmd+A escalation announcements', () => {
    beforeEach(() => {
      (announce as ReturnType<typeof vi.fn>).mockClear();
    });

    const createNestedSetup = (): ReturnType<typeof createBlockSelection> & { allBlocks: Block[] } => {
      const container = createBlockStub({ id: 'container', contentIds: ['c1', 'c2'] });
      const c1 = createBlockStub({ id: 'c1', parentId: 'container', contentIds: ['kid'] });
      const kid = createBlockStub({ id: 'kid', parentId: 'c1' });
      const c2 = createBlockStub({ id: 'c2', parentId: 'container' });
      const root = createBlockStub({ id: 'root' });
      const allBlocks = [container, c1, kid, c2, root];

      const setup = createBlockSelection({
        BlockManager: {
          blocks: allBlocks,
          currentBlock: c1,
          getBlockByIndex: vi.fn((index: number) => allBlocks[index]),
          withCoveredLayouts: (selected: Block[]): Block[] => selected,
          getBlock: vi.fn((element: HTMLElement) => allBlocks.find((block) => block.holder === element) ?? null),
          getBlockById: vi.fn((id: string) => allBlocks.find((block) => block.id === id) ?? undefined),
          getBlockDepth: vi.fn(() => 0),
          removeSelectedBlocks: vi.fn(),
          insertDefaultBlockAtIndex: vi.fn(),
          replaceSelectedBlocks: vi.fn(),
        } as unknown as BlokModules['BlockManager'],
      });

      return { ...setup, allBlocks };
    };

    it('announces the selected block count when the subtree stage fires', () => {
      const { blockSelection, modules, allBlocks } = createNestedSetup();
      const event = {
        target: allBlocks[1].holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      handler.handleCommandA(event); // text
      handler.handleCommandA(event); // this block
      (announce as ReturnType<typeof vi.fn>).mockClear();

      handler.handleCommandA(event); // subtree: c1 + kid

      expect(modules.I18n.t).toHaveBeenCalledWith('a11y.blocksSelected', { count: 2 });
      expect(announce).toHaveBeenCalledWith('a11y.blocksSelected', { politeness: 'polite' });
    });

    it('announces the selected block count when the container stage fires', () => {
      const { blockSelection, modules, allBlocks } = createNestedSetup();
      const event = {
        target: allBlocks[1].holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      handler.handleCommandA(event); // text
      handler.handleCommandA(event); // this block
      handler.handleCommandA(event); // subtree
      (announce as ReturnType<typeof vi.fn>).mockClear();

      handler.handleCommandA(event); // container siblings: c1, kid (still selected), c2

      expect(modules.I18n.t).toHaveBeenCalledWith('a11y.blocksSelected', { count: 3 });
      expect(announce).toHaveBeenCalledWith('a11y.blocksSelected', { politeness: 'polite' });
    });

    it('announces the all-blocks stage with a distinct message and the total block count', () => {
      const { blockSelection, blocks, modules } = createBlockSelection();
      const event = {
        target: blocks[0].holder,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;
      const handler = blockSelection as unknown as { handleCommandA: (keyboardEvent: KeyboardEvent) => void };

      handler.handleCommandA(event); // text
      handler.handleCommandA(event); // this block
      (announce as ReturnType<typeof vi.fn>).mockClear();

      handler.handleCommandA(event); // all blocks

      expect(modules.I18n.t).toHaveBeenCalledWith('a11y.allBlocksSelected', { count: 3 });
      expect(announce).toHaveBeenCalledWith('a11y.allBlocksSelected', { politeness: 'polite' });
    });
  });
});
