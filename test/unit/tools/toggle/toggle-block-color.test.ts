/**
 * A toggle carries Notion-style block colour like a paragraph or heading:
 * kept in data, offered in its settings menu. The text color goes on its title;
 * the fill goes on the title's row, so it covers the arrow like Notion's bullet fill covers the marker.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { API } from '../../../../types';
import { ToggleItem } from '../../../../src/tools/toggle';
import type { ToggleItemData } from '../../../../src/tools/toggle/types';
import { blockFillVar, colorVarName } from '../../../../src/components/shared/color-presets';
import { TOGGLE_ATTR } from '../../../../src/tools/toggle/constants';
import { createMemoryViewState } from '../../../helpers/view-state';
import '../../helpers/editor-color-picker';

const createApi = (): API => ({
  i18n: { t: (key: string) => key, has: () => false },
  events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
  blocks: {
    getChildren: vi.fn().mockReturnValue([]),
    getBlocksCount: vi.fn().mockReturnValue(1),
    getCurrentBlockIndex: vi.fn().mockReturnValue(0),
  },
  viewState: createMemoryViewState(),
} as unknown as API);

const dispatchChange = vi.fn();

const createToggle = (data: Partial<ToggleItemData>): ToggleItem => new ToggleItem({
  data: { text: 'Title', ...data },
  config: {},
  api: createApi(),
  readOnly: false,
  block: { id: 't', dispatchChange } as never,
});

const titleOf = (element: HTMLElement): HTMLElement => {
  const title = element.querySelector<HTMLElement>(`[${TOGGLE_ATTR.toggleContent}]`);

  if (title === null) {
    throw new Error('toggle has no title');
  }

  return title;
};

describe('toggle block colour', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('saves the colour it was given', () => {
    const toggle = createToggle({ textColor: 'red', backgroundColor: 'blue' });

    toggle.render();

    expect(toggle.save()).toEqual({ text: 'Title', textColor: 'red', backgroundColor: 'blue' });
  });

  it('saves no colour keys when it has none', () => {
    const toggle = createToggle({});

    toggle.render();

    expect(toggle.save()).toEqual({ text: 'Title' });
  });

  it('paints the text colour on its title and the fill on the row that holds the arrow', () => {
    const title = titleOf(createToggle({ textColor: 'red', backgroundColor: 'blue' }).render());
    const row = title.parentElement;

    expect(title.style.getPropertyValue('color')).toBe(colorVarName('red', 'text'));
    expect(title.style.getPropertyValue('background-color')).toBe('');
    expect(row?.style.getPropertyValue('background-color')).toBe(blockFillVar('blue'));
    expect(row?.getAttribute('data-blok-block-fill')).toBe('line');
  });

  it('declares the colour fields in its sanitize config', () => {
    expect(ToggleItem.sanitize).toHaveProperty('textColor', false);
    expect(ToggleItem.sanitize).toHaveProperty('backgroundColor', false);
  });

  it('offers the block colour menu in its settings', () => {
    const settings = createToggle({}).renderSettings();
    const items = Array.isArray(settings) ? settings : [settings];

    expect(items.some(item => 'name' in item && item.name === 'block-color')).toBe(true);
  });

  it('repaints and saves the new colour after setData (undo/redo)', () => {
    const toggle = createToggle({ backgroundColor: 'blue' });
    const title = titleOf(toggle.render());

    toggle.setData({ text: 'Title', textColor: 'green' });

    expect(title.style.getPropertyValue('color')).toBe(colorVarName('green', 'text'));
    expect(title.parentElement?.style.getPropertyValue('background-color')).toBe('');
    expect(title.parentElement?.hasAttribute('data-blok-block-fill')).toBe(false);
    expect(toggle.save()).toEqual({ text: 'Title', textColor: 'green' });
  });
});
