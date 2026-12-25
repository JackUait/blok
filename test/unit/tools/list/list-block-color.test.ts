/**
 * A list item carries block colour like a paragraph: kept in data, offered in its
 * settings menu. The fill goes on the item's row, so it covers the marker or checkbox.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { API } from '../../../../types';
import { ListItem } from '../../../../src/tools/list';
import type { ListItemData, ListItemStyle } from '../../../../src/tools/list/types';
import { blockFillVar, colorVarName } from '../../../../src/components/shared/color-presets';
import '../../helpers/editor-color-picker';

const createApi = (): API => ({
  i18n: { t: (key: string) => key, has: () => false },
  events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
  blocks: {
    getById: vi.fn().mockReturnValue(null),
    getBlockIndex: vi.fn().mockReturnValue(0),
    getBlockByIndex: vi.fn().mockReturnValue(undefined),
    getBlocksCount: vi.fn().mockReturnValue(1),
    getCurrentBlockIndex: vi.fn().mockReturnValue(0),
  },
} as unknown as API);

const dispatchChange = vi.fn();

const createItem = (data: Partial<ListItemData>, config = {}): ListItem => new ListItem({
  data: { text: 'Item', style: 'unordered', ...data },
  config,
  api: createApi(),
  readOnly: false,
  block: { id: 'l', dispatchChange } as never,
});

const rowOf = (element: HTMLElement): HTMLElement => {
  const row = element.querySelector<HTMLElement>('[role="listitem"]');

  if (row === null) {
    throw new Error('list item has no row');
  }

  return row;
};

const textOf = (element: HTMLElement): HTMLElement => {
  const text = element.querySelector<HTMLElement>('[data-blok-testid="list-content-container"], [data-blok-testid="list-checklist-content"]');

  if (text === null) {
    throw new Error('list item has no text');
  }

  return text;
};

const STYLES: ListItemStyle[] = ['unordered', 'ordered', 'checklist'];

describe('list item block colour', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(STYLES)('a %s item saves the colour it was given', (style) => {
    const item = createItem({ style, textColor: 'red', backgroundColor: 'blue' });

    item.render();

    expect(item.save()).toMatchObject({ text: 'Item', style, textColor: 'red', backgroundColor: 'blue' });
  });

  it('saves no colour keys when it has none', () => {
    const item = createItem({});

    item.render();

    expect(item.save()).toEqual({ text: 'Item', style: 'unordered' });
  });

  it('drops a colour that is not a preset name string', () => {
    const item = createItem({ backgroundColor: 42 as unknown as string });

    item.render();

    expect(item.save()).toEqual({ text: 'Item', style: 'unordered' });
  });

  it.each(STYLES)('a %s item paints the fill on the row that holds the marker', (style) => {
    const element = createItem({ style, textColor: 'red', backgroundColor: 'blue' }).render();
    const row = rowOf(element);

    expect(row.style.getPropertyValue('background-color')).toBe(blockFillVar('blue'));
    expect(row.getAttribute('data-blok-block-fill')).toBe('line');
    expect(textOf(element).style.getPropertyValue('color')).toBe(colorVarName('red', 'text'));
  });

  it('keeps the itemColor config on the row when it has no text colour', () => {
    const element = createItem({ backgroundColor: 'blue' }, { itemColor: 'rgb(1, 2, 3)' }).render();

    expect(rowOf(element).style.color).toBe('rgb(1, 2, 3)');
  });

  describe('checkbox ink', () => {
    const boxOf = (element: HTMLElement): HTMLInputElement => {
      const box = element.querySelector<HTMLInputElement>('input[type="checkbox"]');

      if (box === null) {
        throw new Error('checklist item has no checkbox');
      }

      return box;
    };

    it('takes the text colour, so a red to-do has a red box', () => {
      const element = createItem({ style: 'checklist', textColor: 'red' }).render();

      expect(boxOf(element).style.getPropertyValue('--_blok-checklist-ink')).toBe(colorVarName('red', 'text'));
    });

    it('takes the host itemColor when the item has no text colour', () => {
      const element = createItem({ style: 'checklist' }, { itemColor: 'rgb(1, 2, 3)' }).render();

      expect(boxOf(element).style.getPropertyValue('--_blok-checklist-ink')).toBe('rgb(1, 2, 3)');
    });

    it('has no ink of its own on a plain or background-only item', () => {
      const element = createItem({ style: 'checklist', backgroundColor: 'blue' }).render();

      expect(boxOf(element).style.getPropertyValue('--_blok-checklist-ink')).toBe('');
    });

    it('drops the ink when undo clears the text colour', () => {
      const item = createItem({ style: 'checklist', textColor: 'red' });
      const element = item.render();

      item.setData({ text: 'Item', style: 'checklist' });

      expect(boxOf(element).style.getPropertyValue('--_blok-checklist-ink')).toBe('');
    });
  });

  it('gives an empty to-do the focus-only placeholder that paragraphs use', () => {
    const element = createItem({ style: 'checklist', text: '' }).render();
    const text = textOf(element);

    expect(text.getAttribute('data-blok-placeholder-visible')).toBe('focus');
    expect(text.getAttribute('data-blok-placeholder-active')).toBe('tools.list.todoPlaceholder');
  });

  it('keeps the always-on placeholder on bulleted items', () => {
    const text = textOf(createItem({ style: 'unordered', text: '' }).render());

    expect(text.getAttribute('data-blok-placeholder-visible')).toBe('always');
  });

  it('declares the colour fields in its sanitize config', () => {
    expect(ListItem.sanitize).toHaveProperty('textColor', false);
    expect(ListItem.sanitize).toHaveProperty('backgroundColor', false);
  });

  it('offers the block colour menu in its settings', () => {
    const item = createItem({});

    item.render();
    const settings = item.renderSettings();
    const items = Array.isArray(settings) ? settings : [settings];

    expect(items.some(entry => 'name' in entry && entry.name === 'block-color')).toBe(true);
  });

  it('repaints and saves the new colour after setData (undo/redo)', () => {
    const item = createItem({ backgroundColor: 'blue' });
    const element = item.render();

    item.setData({ text: 'Item', style: 'unordered', textColor: 'green' });

    expect(textOf(element).style.getPropertyValue('color')).toBe(colorVarName('green', 'text'));
    expect(rowOf(element).style.getPropertyValue('background-color')).toBe('');
    expect(rowOf(element).hasAttribute('data-blok-block-fill')).toBe(false);
    expect(item.save()).toEqual({ text: 'Item', style: 'unordered', textColor: 'green' });
  });
});
