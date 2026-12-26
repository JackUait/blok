import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Header, type HeaderData } from '../../../../../src/tools/header';
import { BlockSettings } from '../../../../../src/components/modules/toolbar/blockSettings';
import { BlockToolAdapter } from '../../../../../src/components/tools/block';
import { EventsDispatcher } from '../../../../../src/components/utils/events';
import { PopoverDesktop } from '../../../../../src/components/utils/popover';
import { menuWidthPx } from '../../../../../src/components/utils/popover/menu-width';
import type { Block } from '../../../../../src/components/block';
import type { BlokEventMap } from '../../../../../src/components/events';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import type { API, BlockAPI } from '../../../../../types';
import en from '../../../../../src/components/i18n/locales/en.json';
import ru from '../../../../../src/components/i18n/locales/ru.json';
import { createMemoryViewState } from '../../../../helpers/view-state';
import { selectMany } from '../../../helpers/select-many';

const translations: Record<string, string> = en;
const settingsInstances: BlockSettings[] = [];
const customPopovers: PopoverDesktop[] = [];

const createSettings = (data: Partial<HeaderData> = {}, locale: 'en' | 'ru' = 'en') => {
  const localizedTranslations: Record<string, string> = locale === 'ru' ? ru : en;
  const i18n = {
    t: (key: string) => localizedTranslations[key] ?? key,
    has: (key: string) => key in localizedTranslations,
    getLocale: () => locale,
    getEnglishTranslation: (key: string) => translations[key] ?? key,
  };
  const api = {
    styles: { block: 'blok-block' },
    i18n,
    events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
    blocks: { getChildren: () => [] },
    viewState: createMemoryViewState(),
  } as unknown as API;
  const header = new Header({
    api,
    block: { id: 'section', dispatchChange: vi.fn() } as unknown as BlockAPI,
    config: {},
    readOnly: false,
    data: { text: 'Section', level: 2, anchor: 'original-anchor', ...data },
  });
  const holder = document.createElement('div');

  holder.append(header.render());
  document.body.append(holder);
  const block = {
    id: 'section', name: 'header', holder, parentId: null,
    get pluginsContent() { return holder.firstElementChild; },
    createdAt: 0, lastEditedAt: 0,
    contentBlockIds: (): string[] => [],
    getTunes: () => ({ commonTunes: [], toolTunes: header.renderSettings() }),
    getActiveToolboxEntry: async () => ({ title: 'Heading 2' }),
    save: async () => ({ data: header.save(holder) }),
  } as unknown as Block;
  const tool = new BlockToolAdapter({
    name: 'header', constructable: Header, config: {}, api, isDefault: false, isInternal: false,
  });
  const convert = vi.fn(async () => null);
  const closeToolbar = vi.fn();
  const setCaret = vi.fn();
  const settings = new BlockSettings({ config: {}, eventsDispatcher: new EventsDispatcher<BlokEventMap>() });

  settings.state = {
    ReadOnly: { isEnabled: false, isControlsHidden: false },
    BlockSelection: { selectedBlocks: [], selectBlock: vi.fn(), ...selectMany, clearCache: vi.fn(), unselectBlock: vi.fn() },
    BlockManager: { currentBlock: block, convert },
    CrossBlockSelection: { isCrossBlockSelectionStarted: false },
    Tools: { blockTools: new Map([['header', tool]]) },
    // BlockAPI.save() hands its data to the API module for host output.
    API: { methods: api, blockDataForHost: (_tool: unknown, data: unknown) => data },
    Toolbar: { close: closeToolbar, isDockedPhysicallyRight: false },
    Caret: { setToBlock: setCaret, positions: { DEFAULT: 'default', END: 'end' } },
    I18n: i18n,
  } as unknown as BlokModules;
  settings.make();
  settingsInstances.push(settings);

  return { settings, block, header, holder, convert, closeToolbar, setCaret };
};

const getMenu = (): HTMLElement => {
  const menu = document.querySelector<HTMLElement>('[data-blok-testid="block-tunes-popover"]');

  if (menu === null) {
    throw new Error('Missing block settings');
  }

  return menu;
};

const search = (menu: HTMLElement, query: string): HTMLInputElement => {
  const input = menu.querySelector('input');

  if (input === null) {
    throw new Error('Missing settings search');
  }
  input.value = query;
  input.dispatchEvent(new Event('input', { bubbles: true }));

  return input;
};

describe('Heading search in real block settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    settingsInstances.splice(0).forEach(settings => {
      settings.close();
      settings.destroy();
    });
    customPopovers.splice(0).forEach(popover => popover.destroy());
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it.each([
    { locale: 'en', title: 'Heading 3' },
    { locale: 'ru', title: 'Заголовок 3' },
  ] as const)('finds Turn into\'s heading level for an English search and converts through it ($locale)', async ({ locale, title }) => {
    const { settings, block, convert } = createSettings({}, locale);

    await settings.open(block);
    const menu = getMenu();

    search(menu, 'Heading 3');
    const firstResult = menu.querySelector<HTMLElement>('[data-blok-popover-item]:not([data-blok-hidden])');

    expect(firstResult?.getAttribute('data-blok-item-name')).toBe('header-3');
    expect(firstResult?.textContent).toContain(title);
    expect(menu.querySelector('[data-blok-header-level]')).toBeNull();
    if (firstResult === null) {
      throw new Error('Missing heading search result');
    }
    firstResult.click();

    await vi.waitFor(() => expect(convert).toHaveBeenCalledTimes(1));
    expect(convert).toHaveBeenCalledWith(block, 'header', { level: 3 });
  });

  it.each([false, true])('keeps the current heading unchanged and closes the toolbar with toggle state %s', async (isToggleable) => {
    const { settings, block, header, holder, convert, closeToolbar, setCaret } = createSettings({
      textColor: 'red', backgroundColor: 'blue',
      ...(isToggleable ? { isToggleable: true } : {}),
    });
    const child = document.createElement('p');

    child.textContent = 'Nested content';
    holder.querySelector('[data-blok-nested-blocks]')?.append(child);
    const saved = header.save(holder);
    const originalRoot = holder.firstChild;

    await settings.open(block);
    const convertTo = getMenu().querySelector<HTMLElement>('[data-blok-item-name="convert-to"]');

    if (convertTo === null) {
      throw new Error('Missing conversion menu');
    }
    convertTo.click();
    const currentName = isToggleable ? 'toggle-header-2' : 'header-2';
    const current = document.querySelector<HTMLElement>(`[data-blok-item-name="${currentName}"]`);

    expect(current).not.toBeNull();
    if (current === null) {
      throw new Error('Missing current heading');
    }
    current.click();
    await vi.waitFor(() => expect(closeToolbar).toHaveBeenCalledTimes(1));

    expect(convert).not.toHaveBeenCalled();
    expect(setCaret).not.toHaveBeenCalled();
    expect(header.save(holder)).toEqual(saved);
    expect(block.holder).toBe(holder);
    expect(holder.firstChild).toBe(originalRoot);
    expect(holder.isConnected).toBe(true);
    if (isToggleable) {
      expect(holder.querySelector('[data-blok-nested-blocks]')?.firstChild).toBe(child);
    }
  });

  it('offers the other heading levels under Turn into for a toggle heading', async () => {
    const { settings, block } = createSettings({ isToggleable: true });

    await settings.open(block);
    const menu = getMenu();
    const convertTo = menu.querySelector<HTMLElement>('[data-blok-item-name="convert-to"]');

    if (convertTo === null) {
      throw new Error('Missing conversion menu');
    }
    convertTo.click();

    expect(document.querySelector('[data-blok-item-name="header-3"]')?.textContent).toContain('Heading 3');
  });

  it('gives the built-in menu the block menu width from the table', async () => {
    const { settings, block } = createSettings();

    await settings.open(block);

    expect(getMenu().style.getPropertyValue('--width')).toBe(menuWidthPx('block-menu', 'en'));
  });

  it('does not change a custom popover width', () => {
    const popover = new PopoverDesktop({ items: [], width: '340px' });

    customPopovers.push(popover);
    popover.show();

    expect(popover.getElement().style.getPropertyValue('--width')).toBe('340px');
  });
});
