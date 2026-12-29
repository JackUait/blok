import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabasePropertyMenu } from '../../../../src/tools/database/database-property-menu';
import { PopoverRegistry } from '../../../../src/components/utils/popover/popover-registry';
import type { PropertyDefinition } from '../../../../src/tools/database/types';

/** The real popover, unlike database-property-menu.test.ts: the submenu's own opening is what is tested. */
const PROPERTY: PropertyDefinition = {
  id: 'p', name: 'Stage', type: 'select', position: 'a1', optionSort: 'alphabetical',
  config: { options: [{ id: 'o1', label: 'Idea', position: 'a0' }, { id: 'o2', label: 'Build', position: 'a1' }] },
};

const list = (): HTMLElement => {
  const row = document.querySelector<HTMLElement>('[data-blok-database-select-option="o1"]');

  if (row === null) throw new Error('no options list');

  return row;
};

describe('a drop in a sorted option list (shots/notion db-option-reorder-while-sorted.f1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    PopoverRegistry.resetForTests();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('shows the Manual menu at once, with the focus still in it', () => {
    const anchor = document.body.appendChild(document.createElement('button'));
    const menu = new DatabasePropertyMenu({
      i18n: { t: (key: string) => key, getLocale: () => 'en' } as never,
      hasPeople: false,
      onRename: vi.fn(), onUpdate: vi.fn(), onOptionsChange: vi.fn(), onChangeType: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn(),
    });

    menu.open(PROPERTY, anchor, []);
    document.querySelector<HTMLElement>('[data-blok-item-name="editProperty"]')?.click();
    ['o2', 'o1'].forEach((id, index) => {
      const row = document.querySelector(`[data-blok-database-select-option="${id}"]`);

      if (row !== null) vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, index * 28, 200, 28));
    });
    list().querySelector('[data-blok-database-select-option-handle]')
      ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientY: 38, button: 0 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: 2 }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientY: 2 }));

    const submenu = list().closest<HTMLElement>('[data-blok-popover-container]');

    expect(document.querySelector('[data-blok-item-name="optionSort"]')?.textContent).toContain('tools.database.groupSortManual');
    expect(submenu?.style.transition).toBe('none');
    expect(submenu?.contains(document.activeElement)).toBe(true);
    menu.destroy();
  });
});
