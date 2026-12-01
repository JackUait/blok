import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import type { I18n } from '../../../../types';
import type { PopoverItemParams } from '../../../../types/utils/popover/popover-item';
import { groupMenuItems, type GroupMenuParams } from '../../../../src/tools/database/database-group-menu';
import { OPTION_COLORS } from '../../../../src/tools/database/cells/option-colors';
import { IconCheck16, IconEyeSlash20, IconGroup20 } from '../../../../src/components/icons';
import { PopoverItemType } from '../../../../src/components/utils/popover/components/popover-item';

const i18n = { t: (key: string) => key, has: () => true } as unknown as I18n;

const params = (overrides: Partial<GroupMenuParams> = {}): GroupMenuParams => ({
  i18n,
  isNoValue: false,
  color: 'yellow',
  aggregationHidden: false,
  isStatus: false,
  onEditGroups: vi.fn(),
  onToggleAggregation: vi.fn(),
  onHide: vi.fn(),
  onTrash: vi.fn(),
  onRecolor: vi.fn(),
  ...overrides,
});

type Item = PopoverItemParams & { name?: string; title?: string; trailingIcon?: string; isDestructive?: boolean;
  onActivate?: () => void; children?: { items?: PopoverItemParams[] }; icon?: string | HTMLElement };

const named = (items: PopoverItemParams[], name: string): Item => {
  const found = (items as Item[]).find((item) => item.name === name);

  if (found === undefined) throw new Error(`no item named ${name}`);

  return found;
};

describe('groupMenuItems', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists Edit groups, Hide aggregation, Hide group and Move to Trash, then the ten colors', () => {
    const items = groupMenuItems(params()) as Item[];
    const names = items.map((item) => item.name ?? item.type);

    expect(names.slice(0, 4)).toEqual(['edit-groups', 'toggle-aggregation', 'hide-group', 'move-to-trash']);
    expect(names.slice(6)).toEqual(OPTION_COLORS.map((color) => `color-${color}`));
    expect(named(items, 'move-to-trash').isDestructive).toBe(true);
  });

  // A board's sub-group band shows no count, so its menu has no aggregation row.
  it('leaves out the aggregation row when there is no count to toggle', () => {
    const { onToggleAggregation: _omit, ...rest } = params();
    const names = (groupMenuItems(rest) as Item[]).map((item) => item.name ?? item.type);

    expect(names.slice(0, 3)).toEqual(['edit-groups', 'hide-group', 'move-to-trash']);
  });

  // notion-motion.md Round 10 "Group header ⋯ menu": a "Colors" label under the line, over the swatches.
  it('heads the colors with a Colors label', () => {
    const items = groupMenuItems(params()) as Item[];
    const heading = items[5] as Item & { element?: HTMLElement };

    expect(items[4].type).toBe(PopoverItemType.Separator);
    expect(heading.name).toBe('colors-heading');
    expect(heading.type).toBe(PopoverItemType.Html);
    expect(heading.element?.textContent).toBe('tools.database.optionColors');
    expect(heading.element?.hasAttribute('data-blok-database-group-menu-heading')).toBe(true);
  });

  it('marks the current color with a check mark, and no other', () => {
    const items = groupMenuItems(params({ color: 'yellow' }));

    expect(named(items, 'color-yellow').trailingIcon).toBe(IconCheck16);
    expect(OPTION_COLORS.filter((color) => named(items, `color-${color}`).trailingIcon !== undefined)).toEqual(['yellow']);
  });

  it('recolors the group with the picked color', () => {
    const p = params();

    named(groupMenuItems(p), 'color-pink').onActivate?.();

    expect(p.onRecolor).toHaveBeenCalledWith('pink');
  });

  it('gives the no-value group no colors', () => {
    const names = (groupMenuItems(params({ isNoValue: true, color: undefined })) as Item[]).map((item) => item.name);

    expect(names.some((name) => name?.startsWith('color-'))).toBe(false);
  });

  // notion-motion.md Round 30 §2: Edit groups draws `squareGridBelowLines`, the glyph of the header menu's Group (IconGroup20).
  it('draws Edit groups with the Group glyph', () => {
    expect(named(groupMenuItems(params()), 'edit-groups').icon).toBe(IconGroup20);
  });

  // findings-board B14: Edit groups opens the view settings Group page.
  it('opens the Group settings page from Edit groups, with no submenu', () => {
    const p = params();
    const edit = named(groupMenuItems(p), 'edit-groups');

    edit.onActivate?.();

    expect(edit.children).toBeUndefined();
    expect(p.onEditGroups).toHaveBeenCalledTimes(1);
  });

  // findings-board B13: a Status group has no colours; Hide aggregation and Hide group show an eye-slash.
  it('gives a status group no colors', () => {
    const names = (groupMenuItems(params({ isStatus: true })) as Item[]).map((item) => item.name ?? item.type);

    expect(names).toEqual(['edit-groups', 'toggle-aggregation', 'hide-group', 'move-to-trash']);
  });

  it('draws Hide aggregation and Hide group with the eye-slash', () => {
    const items = groupMenuItems(params());

    expect(named(items, 'toggle-aggregation').icon).toBe(IconEyeSlash20);
    expect(named(items, 'hide-group').icon).toBe(IconEyeSlash20);
  });

  it('offers to show the counts again once they are hidden', () => {
    expect(named(groupMenuItems(params()), 'toggle-aggregation').title).toBe('tools.database.groupHideAggregation');
    expect(named(groupMenuItems(params({ aggregationHidden: true })), 'toggle-aggregation').title).toBe('tools.database.groupShowAggregation');
  });

  it('routes Hide group, Move to Trash and the count toggle to their handlers', () => {
    const p = params();
    const items = groupMenuItems(p);

    named(items, 'hide-group').onActivate?.();
    named(items, 'move-to-trash').onActivate?.();
    named(items, 'toggle-aggregation').onActivate?.();

    expect(p.onHide).toHaveBeenCalledTimes(1);
    expect(p.onTrash).toHaveBeenCalledTimes(1);
    expect(p.onToggleAggregation).toHaveBeenCalledTimes(1);
  });
});
