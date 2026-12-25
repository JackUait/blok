/**
 * The block menu and the inline toolbar build their tools on every open, and
 * the toolbar asks for a block's tunes on every hover. The swatch picker is
 * built only when its submenu reads it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as colorPicker from '../../../../src/components/shared/color-picker';
import { buildBlockColorTunes } from '../../../../src/components/shared/block-color';
import { MarkerInlineTool } from '../../../../src/components/inline-tools/inline-tool-marker';
import type { MenuConfigItem } from '../../../../types/tools/menu-config';
import '../../helpers/editor-color-picker';

vi.mock('../../../../src/components/shared/color-picker', async (importOriginal) => {
  const actual = await importOriginal<typeof colorPicker>();

  return { ...actual, createColorPicker: vi.fn(actual.createColorPicker) };
});

const i18n = { t: (key: string): string => key, has: (): boolean => false };

const pickerElementOf = (item: MenuConfigItem): HTMLElement => {
  const html = 'children' in item ? item.children?.items?.[0] : undefined;

  if (html === undefined || !('element' in html) || !(html.element instanceof HTMLElement)) {
    throw new Error('no picker item');
  }

  return html.element;
};

describe('lazy swatch picker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('block color tunes build the picker when the submenu reads it, once', () => {
    const [item] = buildBlockColorTunes({ data: {}, i18n: i18n as never, onPick: vi.fn() }) as MenuConfigItem[];

    expect(colorPicker.createColorPicker).not.toHaveBeenCalled();

    const element = pickerElementOf(item);

    expect(element.querySelector('[data-blok-testid^="block-color"]')).not.toBeNull();
    expect(pickerElementOf(item)).toBe(element);
    expect(colorPicker.createColorPicker).toHaveBeenCalledTimes(1);
  });

  it('the marker tool builds the picker when its submenu reads it', () => {
    const api = { toolbar: {}, inlineToolbar: { close: vi.fn() }, notifier: {}, i18n, blocks: {}, selection: {}, caret: {}, tools: {} };
    const tool = new MarkerInlineTool({ api: api as never, config: undefined });
    const item = tool.render() as MenuConfigItem;

    expect(colorPicker.createColorPicker).not.toHaveBeenCalled();

    const element = pickerElementOf(item);

    expect(element.querySelector('[data-blok-testid^="marker"]')).not.toBeNull();
    expect(pickerElementOf(item)).toBe(element);
    expect(colorPicker.createColorPicker).toHaveBeenCalledTimes(1);
  });
});
