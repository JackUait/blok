import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockSettings } from '../../../../../src/components/modules/toolbar/blockSettings';
import { BlockToolAdapter } from '../../../../../src/components/tools/block';
import { Header } from '../../../../../src/tools/header';
import type { API } from '../../../../../types';
import type { Block } from '../../../../../src/components/block';
import { EventsDispatcher } from '../../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../../src/components/events';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import type { MenuConfigItem } from '../../../../../types/tools';
import { PopoverItemType } from '../../../../../src/components/utils/popover';
import en from '../../../../../src/components/i18n/locales/en.json';
import { selectMany } from '../../../helpers/select-many';

const translations: Record<string, string> = en;
const settingsInstances: BlockSettings[] = [];

const createSettings = (commonTunes: MenuConfigItem[], toolTunes: MenuConfigItem[] = []) => {
  const holder = document.createElement('div');
  const content = document.createElement('p');

  holder.append(content);
  document.body.append(holder);
  const block = {
    id: 'section', name: 'custom-heading', parentId: null, holder, pluginsContent: content,
    createdAt: 0, lastEditedAt: 0,
    contentBlockIds: (): string[] => [],
    getTunes: () => ({ commonTunes, toolTunes }),
    getActiveToolboxEntry: async () => ({ title: 'Custom title', icon: '<svg></svg>' }),
    save: async () => ({ data: { text: 'Section' } }),
  } as unknown as Block;
  const settings = new BlockSettings({ config: {}, eventsDispatcher: new EventsDispatcher<BlokEventMap>() });
  const duplicate = vi.fn();
  const modules = {
    ReadOnly: { isEnabled: false, isControlsHidden: false },
    BlockSelection: { selectedBlocks: [] as Block[], selectBlock: vi.fn(), ...selectMany, clearCache: vi.fn(), unselectBlock: vi.fn() },
    BlockManager: { currentBlock: block },
    CrossBlockSelection: { isCrossBlockSelectionStarted: false },
    Tools: { blockTools: new Map<string, BlockToolAdapter>() },
    API: {
      methods: {
        blocks: {
          getBlockIndex: () => 0,
          getById: (id: string) => ({ id, parentId: null }),
        } as unknown as API['blocks'],
      },
      // BlockAPI.save() hands its data to the API module for host output.
      blockDataForHost: (_tool: unknown, data: unknown) => data,
    },
    Toolbar: { close: vi.fn(), isDockedPhysicallyRight: false },
    DragManager: { duplicateBlocksInPlace: duplicate },
    I18n: {
      t: (key: string, vars: Record<string, string | number> = {}) => Object.entries(vars)
        .reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), translations[key] ?? key),
      has: (key: string) => key in translations,
      getLocale: () => 'en',
      getEnglishTranslation: (key: string) => translations[key] ?? key,
    },
  };

  settings.state = modules as unknown as BlokModules;
  settings.make();
  settingsInstances.push(settings);

  return { settings, block, duplicate, modules };
};

describe('Block settings control groups', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    settingsInstances.splice(0).forEach(settings => {
      settings.close();
      settings.destroy();
    });
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it.each(['heading', 'color'])('heads the menu with the block kind, then %s controls (RULES M3)', async (firstControl) => {
    const { settings, block } = createSettings([], [
      { name: firstControl, title: firstControl === 'heading' ? 'Heading' : 'Color', onActivate: vi.fn() },
    ]);

    await settings.open(block);
    const menu = document.querySelector('[data-blok-testid="block-tunes-popover"]');
    const items = menu?.querySelector('[data-blok-popover-items]');

    expect(items?.firstElementChild?.querySelector('[data-blok-testid="block-menu-title"]')).not.toBeNull();
    expect(items?.firstElementChild?.textContent).toBe('custom-heading');
    expect(menu?.querySelector('[role="menuitem"]')?.getAttribute('data-blok-item-name')).toBe(firstControl);
    expect(menu?.textContent).not.toContain('Custom title');
    expect(menu?.querySelector('[data-blok-item-name="block-identity"]')).toBeNull();
  });

  it.each([false, true])('keeps tool tunes and conversion in one formatting group (selected: %s)', async (selected) => {
    const { settings, block, modules } = createSettings([
      { name: 'first-custom', title: 'First custom', onActivate: vi.fn() },
      { name: 'delete', title: 'Delete', onActivate: vi.fn() },
      { name: 'last-custom', title: 'Last custom', onActivate: vi.fn() },
    ], [
      { name: 'heading', title: 'Heading', onActivate: vi.fn() },
      { name: 'color', title: 'Color', onActivate: vi.fn() },
    ]);

    modules.Tools.blockTools.set('header', new BlockToolAdapter({
      name: 'header', constructable: Header, config: {}, api: modules.API.methods as API,
      isDefault: false, isInternal: false,
    }));
    modules.BlockSelection.selectedBlocks = selected ? [block] : [];

    await settings.open(block);
    const menu = document.querySelector('[data-blok-testid="block-tunes-popover"]');
    const convert = menu?.querySelector('[data-blok-item-name="convert-to"]');

    // Turn into leads the first group, the tool rows follow (RULES M5).
    expect(convert?.previousElementSibling?.querySelector('[data-blok-testid="block-menu-title"]')).not.toBeNull();
    expect(convert?.nextElementSibling?.getAttribute('data-blok-item-name')).toBe('heading');
    const items = Array.from(menu?.querySelectorAll('[role="menuitem"], [role="separator"]') ?? []);

    expect(items.map(item => item.getAttribute('data-blok-item-name') ?? item.getAttribute('role'))).toEqual([
      'convert-to', 'heading', 'color', 'separator',
      'first-custom', 'last-custom', 'duplicate', 'separator', 'delete', 'separator',
    ]);
  });

  it('separates tool controls from actions when the block converts to nothing', async () => {
    const { settings, block } = createSettings([
      { name: 'first-custom', title: 'First custom', onActivate: vi.fn() },
      { name: 'delete', title: 'Delete', onActivate: vi.fn() },
    ], [{ name: 'text-size', title: 'Text size', onActivate: vi.fn() }]);

    await settings.open(block);
    const menu = document.querySelector('[data-blok-testid="block-tunes-popover"]');
    const items = Array.from(menu?.querySelectorAll('[role="menuitem"], [role="separator"]') ?? []);

    expect(items.map(item => item.getAttribute('data-blok-item-name') ?? item.getAttribute('role'))).toEqual([
      'text-size', 'separator', 'first-custom', 'duplicate', 'separator', 'delete', 'separator',
    ]);
  });

  it('keeps read-only menus limited to copy link', async () => {
    const { settings, block, modules } = createSettings([
      { name: 'delete', title: 'Delete', onActivate: vi.fn() },
      { name: 'copy-link', title: 'Copy link', onActivate: vi.fn() },
    ], [{ name: 'color', title: 'Color', onActivate: vi.fn() }]);

    modules.Tools.blockTools.set('header', new BlockToolAdapter({
      name: 'header', constructable: Header, config: {}, api: modules.API.methods as API,
      isDefault: false, isInternal: false,
    }));
    modules.ReadOnly.isEnabled = true;

    await settings.open(block);
    const menu = document.querySelector('[data-blok-testid="block-tunes-popover"]');
    const actions = Array.from(menu?.querySelectorAll('[role="menuitem"]') ?? []);

    expect(actions.map(item => item.getAttribute('data-blok-item-name'))).toEqual(['copy-link']);
  });

  it('keeps multi-selection formatting separate from duplicate and delete', async () => {
    const { settings, block, modules } = createSettings([
      { name: 'custom-action', title: 'Custom action', onActivate: vi.fn() },
      { name: 'delete', title: 'Delete', onActivate: vi.fn() },
    ], [{ name: 'color', title: 'Color', onActivate: vi.fn() }]);

    modules.BlockSelection.selectedBlocks = [block, { ...block, id: 'second' } as Block];

    await settings.open(block);
    const menu = document.querySelector('[data-blok-testid="block-tunes-popover"]');
    const items = Array.from(menu?.querySelectorAll('[role="menuitem"], [role="separator"]') ?? []);

    expect(items.map(item => item.getAttribute('data-blok-item-name') ?? item.getAttribute('role'))).toEqual([
      'convert-to', 'separator', 'copy-links', 'duplicate', 'separator', 'delete', 'separator',
    ]);
  });

  it('titles a mixed selection "N blocks" and one kind by its name (RULES M3)', async () => {
    const { settings, block, modules } = createSettings([]);

    modules.BlockSelection.selectedBlocks = [block, { ...block, id: 'second', name: 'other-kind' } as Block];
    await settings.open(block);

    expect(document.querySelector('[data-blok-testid="block-menu-title"]')?.textContent).toBe('2 blocks');
    settings.close();

    modules.BlockSelection.selectedBlocks = [block, { ...block, id: 'second' } as Block];
    await settings.open(block);

    expect(Array.from(document.querySelectorAll('[data-blok-testid="block-menu-title"]')).at(-1)?.textContent).toBe('custom-heading');
  });

  it('copies one link per selected block with "Copy links to all" (RULES M15)', async () => {
    const { settings, block, modules } = createSettings([]);
    const writeText = vi.fn(async () => undefined);

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    Object.assign(modules.API.methods, { notifier: { show: vi.fn() } });
    modules.BlockSelection.selectedBlocks = [block, { ...block, id: 'second' } as Block];
    const items = await (settings as unknown as {
      getTunesItems: (b: Block, common: MenuConfigItem[], tool: MenuConfigItem[]) => Promise<Array<{ name?: string; onActivate?: () => Promise<void> }>>;
    }).getTunesItems(block, [], []);

    await items.find((item) => item.name === 'copy-links')?.onActivate?.();

    const base = window.location.href.split('#')[0];

    // Notion's format: the links a blank line apart.
    expect(writeText).toHaveBeenCalledWith(`${base}#section\n\n${base}#second`);
    vi.unstubAllGlobals();
  });

  it.each(['root', 'nested'] as const)('keeps Delete editing the %s search without deleting the block', async (level) => {
    const { settings, block } = createSettings([
      { name: 'delete', title: 'Delete', onActivate: () => block.holder.remove() },
    ], [{
      name: 'search-submenu',
      title: 'More actions',
      children: {
        searchable: true,
        items: [{ name: 'nested-action', title: 'Nested action', onActivate: vi.fn() }],
      },
    }]);

    await settings.open(block);
    const menu = document.querySelector('[data-blok-testid="block-tunes-popover"]');

    if (!(menu instanceof HTMLElement)) {
      throw new Error('Block settings did not open');
    }
    if (level === 'nested') {
      const trigger = menu.querySelector('[data-blok-item-name="search-submenu"]');

      if (!(trigger instanceof HTMLElement)) {
        throw new Error('Nested menu trigger is missing');
      }
      trigger.click();
    }

    const inputs = menu.querySelectorAll('input[type="search"]');

    expect(inputs).toHaveLength(level === 'root' ? 1 : 2);
    const input = inputs.item(inputs.length - 1);

    if (!(input instanceof HTMLInputElement)) {
      throw new Error('Search input is missing');
    }
    input.focus();
    input.value = 'Heading';
    const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });

    input.dispatchEvent(event);

    expect(block.holder.isConnected).toBe(true);
    expect(settings.opened).toBe(true);
    expect(event.defaultPrevented).toBe(false);
  });

  it.each(['textarea', 'contenteditable', 'plaintext-only'] as const)(
    'keeps Delete editing a custom %s control without deleting the block',
    async (kind) => {
      const input = document.createElement(kind === 'textarea' ? 'textarea' : 'div');

      if (kind !== 'textarea') {
        input.contentEditable = kind === 'plaintext-only' ? 'plaintext-only' : 'true';
      }
      const { settings, block } = createSettings([
        { name: 'delete', title: 'Delete', onActivate: () => block.holder.remove() },
      ], [{ type: PopoverItemType.Html, element: input }]);

      await settings.open(block);
      expect(settings.contains(input)).toBe(true);
      const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });

      input.dispatchEvent(event);

      expect(block.holder.isConnected).toBe(true);
      expect(settings.opened).toBe(true);
      expect(event.defaultPrevented).toBe(false);
    }
  );

  it('keeps Delete removing the block from a noneditable menu action', async () => {
    const { settings, block } = createSettings([
      { name: 'delete', title: 'Delete', onActivate: () => block.holder.remove() },
    ]);

    await settings.open(block);
    const action = document.querySelector('[data-blok-testid="block-tunes-popover"] [data-blok-item-name="duplicate"]');

    if (!(action instanceof HTMLElement)) {
      throw new Error('Noneditable menu action is missing');
    }
    const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });

    action.dispatchEvent(event);

    expect(block.holder.isConnected).toBe(false);
    expect(settings.opened).toBe(false);
    expect(event.defaultPrevented).toBe(true);
  });

  it('keeps custom action order and duplicate behavior while separating delete last', async () => {
    const first = vi.fn();
    const last = vi.fn();
    const remove = vi.fn();
    const { settings, block, duplicate } = createSettings([
      { name: 'first-custom', title: 'First custom', onActivate: first },
      { name: 'delete', title: 'Delete', onActivate: remove },
      { name: 'last-custom', title: 'Last custom', onActivate: last },
    ]);

    await settings.open(block);
    const menu = document.querySelector('[data-blok-testid="block-tunes-popover"]');
    const actions = Array.from(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

    expect(actions.map(item => item.getAttribute('data-blok-item-name'))).toEqual(['first-custom', 'last-custom', 'duplicate', 'delete']);
    const deleteElement = actions.at(-1);

    expect(deleteElement?.previousElementSibling?.getAttribute('role')).toBe('separator');
    actions[1].click();
    expect(last).toHaveBeenCalledTimes(1);
    actions[2].click();
    expect(duplicate).toHaveBeenCalledWith(block, { leaveOut: [], numberCopies: true });
    expect(remove).not.toHaveBeenCalled();
  });
});
