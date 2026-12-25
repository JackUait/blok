import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as BlockColor from '../../../../src/components/shared/block-color';
import type { MenuConfigItem } from '../../../../types/tools/menu-config';

const loaded = vi.hoisted(() => ({ picker: false }));

vi.mock('../../../../src/components/shared/color-picker', async (importOriginal) => {
  loaded.picker = true;

  return importOriginal();
});

const i18n = { t: (key: string): string => key } as never;

const elementOf = (blockColor: typeof BlockColor): unknown => {
  const items = blockColor.buildBlockColorTunes({ data: {}, i18n, onPick: vi.fn() }) as MenuConfigItem[];
  const item = items[0] ?? {};
  const html = 'children' in item ? item.children?.items?.[0] : undefined;

  return html !== undefined && 'element' in html ? html.element : undefined;
};

describe('the color picker of the block menu comes from the editor', () => {
  beforeEach(() => {
    vi.resetModules();
    loaded.picker = false;
  });

  it('a tool with a Color entry does not load the picker', async () => {
    const blockColor = await import('../../../../src/components/shared/block-color');

    blockColor.buildBlockColorTunes({ data: {}, i18n, onPick: vi.fn() });
    blockColor.getBlockColorToolboxEntries({ t: (key: string) => key, getEnglishTranslation: (key: string) => key } as never);
    expect(loaded.picker).toBe(false);
  });

  it('opens the picker the editor gave', async () => {
    const blockColor = await import('../../../../src/components/shared/block-color');
    const { provideColorPicker } = await import('../../../../src/components/shared/provided-color-picker');
    const { createColorPicker } = await import('../../../../src/components/shared/color-picker');

    provideColorPicker(createColorPicker);
    expect(elementOf(blockColor)).toHaveAttribute('data-blok-testid', 'block-color-picker');
  });

  it('shows no Color entry when no editor gave one', async () => {
    const blockColor = await import('../../../../src/components/shared/block-color');

    expect(blockColor.buildBlockColorTunes({ data: {}, i18n, onPick: vi.fn() })).toEqual([]);
  });

  it('the block menu of the editor gives it before any menu opens', async () => {
    const { BlockSettings } = await import('../../../../src/components/modules/toolbar/blockSettings');
    const { EventsDispatcher } = await import('../../../../src/components/utils/events');
    const blockColor = await import('../../../../src/components/shared/block-color');

    new BlockSettings({ config: {}, eventsDispatcher: new EventsDispatcher() } as never);
    expect(elementOf(blockColor)).toHaveAttribute('data-blok-testid', 'block-color-picker');
  });
});
