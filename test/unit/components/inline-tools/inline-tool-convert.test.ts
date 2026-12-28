import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConvertInlineTool } from '../../../../src/components/inline-tools/inline-tool-convert';
import { SelectionUtils } from '../../../../src/components/selection';
import * as Utils from '../../../../src/components/utils';
import * as BlocksUtils from '../../../../src/components/utils/blocks';
import * as ToolsUtils from '../../../../src/components/utils/tools';
import type { API } from '../../../../types';
import type { BlockToolAdapter } from '../../../../src/components/tools/block';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';

type MenuConfigWithChildren = {
  icon?: string;
  name?: string;
  children?: {
    width?: string;
    items?: Array<{
      title?: string;
      onActivate?: () => Promise<void> | void;
    }>;
    onOpen?: () => void;
    onClose?: () => void;
  };
};

const createSelectionMock = (anchorNode: Node): Selection => {
  return { anchorNode } as unknown as Selection;
};

const createTool = (): {
  tool: ConvertInlineTool;
  blocksAPI: { getBlockByElement: ReturnType<typeof vi.fn>; convert: ReturnType<typeof vi.fn> };
  selectionAPI: {
    setFakeBackground: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    restore: ReturnType<typeof vi.fn>;
    removeFakeBackground: ReturnType<typeof vi.fn>;
  };
  toolsAPI: { getBlockTools: ReturnType<typeof vi.fn> };
  caretAPI: { setToBlock: ReturnType<typeof vi.fn> };
} => {
  const blocksAPI = {
    getBlockByElement: vi.fn(),
    convert: vi.fn(),
  };

  const selectionAPI = {
    setFakeBackground: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    removeFakeBackground: vi.fn(),
  };

  const toolsAPI = {
    getBlockTools: vi.fn(),
  };

  const caretAPI = {
    setToBlock: vi.fn(),
  };

  const api = {
    blocks: blocksAPI,
    selection: selectionAPI,
    tools: toolsAPI,
    caret: caretAPI,
    i18n: {
      t: vi.fn((key: string) => key),
      getLocale: vi.fn(() => 'el'),
    },
  } as unknown as API;

  return {
    tool: new ConvertInlineTool({ api }),
    blocksAPI,
    selectionAPI,
    toolsAPI,
    caretAPI,
  };
};

describe('ConvertInlineTool', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exposes inline metadata', () => {
    expect(ConvertInlineTool.isInline).toBe(true);
  });

  it('returns empty config when selection is missing', async () => {
    const { tool } = createTool();

    vi.spyOn(SelectionUtils, 'get').mockReturnValue(null);

    await expect(tool.render()).resolves.toEqual([]);
  });

  it('returns empty config when current block cannot be resolved', async () => {
    const { tool, blocksAPI } = createTool();
    const anchorNode = document.createElement('div');

    vi.spyOn(SelectionUtils, 'get').mockReturnValue(createSelectionMock(anchorNode));
    blocksAPI.getBlockByElement.mockReturnValue(undefined);

    await expect(tool.render()).resolves.toEqual([]);
    expect(blocksAPI.getBlockByElement).toHaveBeenCalledWith(anchorNode);
  });

  describe('the title over several blocks', () => {
    const renderOver = async (names: string[], reached = names.length): Promise<{ title?: string; asked: number }> => {
      const { tool, blocksAPI, toolsAPI } = createTool();
      const hosts = names.map((name) => {
        const host = document.createElement('div');

        host.setAttribute('contenteditable', 'true');
        host.textContent = name;
        document.body.appendChild(host);

        return host;
      });
      const blockOf = (node: Node): Record<string, unknown> => {
        const at = hosts.findIndex((host) => host.contains(node));

        return { id: String(at), name: names[at], getActiveToolboxEntry: () => Promise.resolve({ title: 'Current' }) };
      };
      const range = document.createRange();

      range.setStart(hosts[0], 0);
      range.setEnd(hosts[reached - 1], reached < names.length ? 0 : 1);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      blocksAPI.getBlockByElement.mockImplementation(blockOf);
      toolsAPI.getBlockTools.mockReturnValue([]);
      vi.spyOn(BlocksUtils, 'getConvertibleToolsForBlock').mockResolvedValue([
        { name: 'header', toolbox: [{ title: 'Heading', icon: 'H' }] } as unknown as BlockToolAdapter,
      ]);

      const config = await tool.render() as { title?: string };

      return { title: config.title, asked: blocksAPI.getBlockByElement.mock.calls.length };
    };

    it('says so when the types differ, and stops at the second type', async () => {
      const { title, asked } = await renderOver(['quote', 'paragraph', ...Array.from({ length: 40 }, () => 'quote')]);

      expect(title).toBe('popover.multipleTypes');
      expect(asked).toBeLessThan(6);
    });

    it('names the type when all blocks have the same one', async () => {
      expect((await renderOver(['quote', 'quote', 'quote'])).title).not.toBe('popover.multipleTypes');
    });

    it('does not count a block the selection only touches', async () => {
      expect((await renderOver(['quote', 'quote', 'paragraph', 'quote'], 3)).title).not.toBe('popover.multipleTypes');
    });
  });

  it('returns empty config when no convertible tools found', async () => {
    const { tool, blocksAPI, toolsAPI } = createTool();
    const anchorNode = document.createElement('div');
    const currentBlock = {
      id: 'block-1',
      name: 'paragraph',
      getActiveToolboxEntry: vi.fn(),
    };

    vi.spyOn(SelectionUtils, 'get').mockReturnValue(createSelectionMock(anchorNode));
    blocksAPI.getBlockByElement.mockReturnValue(currentBlock);
    toolsAPI.getBlockTools.mockReturnValue([]);
    vi.spyOn(BlocksUtils, 'getConvertibleToolsForBlock').mockResolvedValue([]);

    await expect(tool.render()).resolves.toEqual([]);
    expect(BlocksUtils.getConvertibleToolsForBlock).toHaveBeenCalledWith(currentBlock, [], { keepCurrentVariant: true });
  });

  it('returns empty config when only the current ungrouped variant is retained', async () => {
    const { tool, blocksAPI, toolsAPI } = createTool();
    const anchorNode = document.createElement('div');
    const currentBlock = {
      id: 'list-1',
      name: 'list',
      save: async () => ({ data: { text: 'Item', style: 'unordered' } }),
      getActiveToolboxEntry: async () => ({ title: 'List', icon: '<svg>list</svg>' }),
    };
    const list = {
      name: 'list',
      conversionConfig: { import: 'text', export: 'text' },
      toolbox: [{ title: 'List', icon: '<svg>list</svg>', data: { style: 'unordered' } }],
    } as unknown as BlockToolAdapter;

    vi.spyOn(SelectionUtils, 'get').mockReturnValue(createSelectionMock(anchorNode));
    blocksAPI.getBlockByElement.mockReturnValue(currentBlock);
    toolsAPI.getBlockTools.mockReturnValue([list]);

    await expect(tool.render()).resolves.toEqual([]);
  });

  it('builds menu config and handles desktop-only selection behavior', async () => {
    const { tool, blocksAPI, toolsAPI, selectionAPI, caretAPI } = createTool();
    const anchorNode = document.createElement('div');
    const currentBlock = {
      id: 'block-1',
      name: 'paragraph',
      getActiveToolboxEntry: vi.fn().mockResolvedValue({ icon: '<svg>current</svg>' }),
    };
    const toolboxItem = {
      title: 'Heading',
      icon: '<svg>H</svg>',
      data: {
        level: 2,
      },
    };
    const convertibleTool = {
      name: 'header',
      toolbox: [
        toolboxItem,
      ],
    } as unknown as BlockToolAdapter;
    const convertedBlock = {
      id: 'converted',
    };

    vi.spyOn(SelectionUtils, 'get').mockReturnValue(createSelectionMock(anchorNode));
    blocksAPI.getBlockByElement.mockReturnValue(currentBlock);
    toolsAPI.getBlockTools.mockReturnValue([ convertibleTool ]);
    vi.spyOn(BlocksUtils, 'getConvertibleToolsForBlock').mockResolvedValue([ convertibleTool ]);
    vi.spyOn(Utils, 'isMobileScreen').mockReturnValue(false);
    const translateToolTitleSpy = vi.spyOn(ToolsUtils, 'translateToolTitle').mockImplementation((_i18n, entry) => {
      return `${entry.title} translated`;
    });
    blocksAPI.convert.mockResolvedValue(convertedBlock);

    const config = await tool.render();

    expect(Array.isArray(config)).toBe(false);

    const menuConfig = config as MenuConfigWithChildren;

    // Its name shows, so it has no hint. The key must be there: the toolbar gives a hint to a tool without one.
    expect(Object.entries(menuConfig)).toContainEqual(['hint', undefined]);

    // the convert row leads with the current block type's icon (like "T Normal Text")
    expect((menuConfig as { icon?: string }).icon).toBe('<svg>current</svg>');

    const children = menuConfig.children;

    expect(children?.width).toBe(menuWidthPx('inline-turn-into', 'el'));
    expect(menuWidthPx('inline-turn-into', 'el')).not.toBe('240px');
    expect(children?.items).toHaveLength(1);

    const items = children?.items ?? [];
    const firstItem = items[0];

    expect(firstItem?.title).toBe('Heading translated');
    expect(translateToolTitleSpy).toHaveBeenCalledWith(expect.anything(), toolboxItem, 'header');

    children?.onOpen?.();
    expect(selectionAPI.setFakeBackground).toHaveBeenCalled();
    expect(selectionAPI.save).toHaveBeenCalled();

    children?.onClose?.();
    expect(selectionAPI.restore).toHaveBeenCalled();
    expect(selectionAPI.removeFakeBackground).toHaveBeenCalled();

    await firstItem?.onActivate?.();
    expect(blocksAPI.convert).toHaveBeenCalledWith(currentBlock.id, convertibleTool.name, toolboxItem.data);
    expect(caretAPI.setToBlock).toHaveBeenCalledWith(convertedBlock, 'default', 0);
  });

  it('preserves the caret offset when converting (Notion parity)', async () => {
    const { tool, blocksAPI, toolsAPI, caretAPI } = createTool();

    /**
     * Real selection collapsed in the middle of the block input. Converting must
     * keep the caret at this offset rather than forcing it to the block's end.
     */
    const editable = document.createElement('div');

    editable.setAttribute('contenteditable', 'true');
    editable.textContent = 'Hello world';
    document.body.appendChild(editable);

    const range = document.createRange();

    range.setStart(editable.firstChild as Node, 4);
    range.collapse(true);

    const selection = window.getSelection();

    selection?.removeAllRanges();
    selection?.addRange(range);

    const currentBlock = {
      id: 'paragraph-block',
      name: 'paragraph',
      getActiveToolboxEntry: vi.fn().mockResolvedValue({ title: 'Text' }),
    };
    const convertibleTool = {
      name: 'header',
      toolbox: [{ title: 'Heading', icon: '<svg>H</svg>', data: { level: 2 } }],
    } as unknown as BlockToolAdapter;
    const convertedBlock = { id: 'converted-header' };

    vi.spyOn(SelectionUtils, 'get').mockReturnValue(createSelectionMock(editable.firstChild as Node));
    blocksAPI.getBlockByElement.mockReturnValue(currentBlock);
    blocksAPI.convert.mockResolvedValue(convertedBlock);
    toolsAPI.getBlockTools.mockReturnValue([convertibleTool]);
    vi.spyOn(BlocksUtils, 'getConvertibleToolsForBlock').mockResolvedValue([convertibleTool]);
    vi.spyOn(Utils, 'isMobileScreen').mockReturnValue(false);
    vi.spyOn(ToolsUtils, 'translateToolTitle').mockImplementation(() => 'Heading');

    const config = await tool.render();
    const menuConfig = config as MenuConfigWithChildren;
    const items = menuConfig.children?.items ?? [];

    await items[0]?.onActivate?.();

    expect(caretAPI.setToBlock).toHaveBeenCalledWith(convertedBlock, 'default', 4);

    editable.remove();
  });

  it('skips fake selection on mobile', async () => {
    const { tool, blocksAPI, toolsAPI, selectionAPI } = createTool();
    const anchorNode = document.createElement('div');
    const currentBlock = {
      id: 'block-2',
      name: 'paragraph',
      getActiveToolboxEntry: vi.fn().mockResolvedValue(undefined),
    };
    const toolboxItem = {
      title: 'Paragraph',
      icon: '<svg>P</svg>',
    };
    const convertibleTool = {
      name: 'paragraph',
      toolbox: [ toolboxItem ],
    } as unknown as BlockToolAdapter;

    vi.spyOn(SelectionUtils, 'get').mockReturnValue(createSelectionMock(anchorNode));
    blocksAPI.getBlockByElement.mockReturnValue(currentBlock);
    toolsAPI.getBlockTools.mockReturnValue([ convertibleTool ]);
    vi.spyOn(BlocksUtils, 'getConvertibleToolsForBlock').mockResolvedValue([ convertibleTool ]);
    vi.spyOn(Utils, 'isMobileScreen').mockReturnValue(true);
    vi.spyOn(ToolsUtils, 'translateToolTitle').mockImplementation(() => 'Paragraph');

    const config = await tool.render();

    expect(Array.isArray(config)).toBe(false);

    const menuConfig = config as MenuConfigWithChildren;

    menuConfig.children?.onOpen?.();
    menuConfig.children?.onClose?.();

    expect(selectionAPI.setFakeBackground).not.toHaveBeenCalled();
    expect(selectionAPI.save).not.toHaveBeenCalled();
    expect(selectionAPI.restore).not.toHaveBeenCalled();
    expect(selectionAPI.removeFakeBackground).not.toHaveBeenCalled();
  });

  it('uses standard convert for all block types', async () => {
    const { tool, blocksAPI, toolsAPI, caretAPI } = createTool();
    const anchorNode = document.createElement('div');

    anchorNode.textContent = 'Some paragraph text';

    const currentBlock = {
      id: 'paragraph-block',
      name: 'paragraph',
      getActiveToolboxEntry: vi.fn().mockResolvedValue({ title: 'Text' }),
    };

    const convertibleTool = {
      name: 'header',
      toolbox: [{ title: 'Heading', icon: '<svg>H</svg>', data: { level: 2 } }],
    } as unknown as BlockToolAdapter;

    const convertedBlock = { id: 'converted-header' };

    vi.spyOn(SelectionUtils, 'get').mockReturnValue(createSelectionMock(anchorNode));
    blocksAPI.getBlockByElement.mockReturnValue(currentBlock);
    blocksAPI.convert.mockResolvedValue(convertedBlock);
    toolsAPI.getBlockTools.mockReturnValue([convertibleTool]);
    vi.spyOn(BlocksUtils, 'getConvertibleToolsForBlock').mockResolvedValue([convertibleTool]);
    vi.spyOn(Utils, 'isMobileScreen').mockReturnValue(false);
    vi.spyOn(ToolsUtils, 'translateToolTitle').mockImplementation(() => 'Heading');

    const config = await tool.render();
    const menuConfig = config as MenuConfigWithChildren;
    const items = menuConfig.children?.items ?? [];

    await items[0]?.onActivate?.();

    // Should use standard convert for blocks
    expect(blocksAPI.convert).toHaveBeenCalledWith('paragraph-block', 'header', { level: 2 });
    expect(caretAPI.setToBlock).toHaveBeenCalledWith(convertedBlock, 'default', 0);
  });
});
