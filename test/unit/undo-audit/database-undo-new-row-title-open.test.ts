import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PropertyDefinition } from '../../../src/shared/database/types';
import type { OutputBlockData } from '../../../types';
import { bootExact, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * "+ New" on a board or list opens the new row's title for typing. Undo with
 * that title still open removes the row from the data AND from the screen:
 * a held redraw must not leave a phantom card behind.
 * (Redo brings the row back without reopening its title: that is UI state.)
 */

const POINTER = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

const SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  {
    id: 's',
    name: 'Status',
    type: 'select',
    position: 'a1',
    config: { options: [{ id: 'o1', label: 'Todo', color: 'gray', position: 'a0' }, { id: 'o2', label: 'Done', color: 'green', position: 'a1' }] },
  },
] as PropertyDefinition[];

const db = (view: Record<string, unknown>): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: { title: 'Tasks', schema: SCHEMA, views: [{ position: 'a0', sorts: [], filters: [], ...view }], activeViewId: view.id },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', s: 'o1' }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', s: 'o2' }, position: 'a1' } },
  P('out', 'outside'),
];

const VIEWS = [
  { name: 'board', blocks: db({ id: 'b', name: 'Board', type: 'board', groupBy: 's' }), add: '[data-blok-database-add-card]', row: '[data-blok-database-card]' },
  { name: 'list', blocks: db({ id: 'l', name: 'List', type: 'list' }), add: '[data-blok-database-add-row]', row: '[data-row-id]' },
];

describe('database: undo a new row while its title is open', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const view of VIEWS) {
    it(`${view.name}: undo removes the new row from data and screen; redo brings it back`, async () => {
      booted = await bootExact(structuredClone(view.blocks));
      const b = booted;
      const dbHolder = holderOf(b.root, 'db');
      const rowsShown = (): number => dbHolder.querySelectorAll(view.row).length;
      const before = await snapshot(b.editor, b.root);
      const shownBefore = rowsShown();
      const add = dbHolder.querySelector<HTMLElement>(view.add);

      expect(add).not.toBeNull();
      add?.dispatchEvent(new PointerEvent('pointerdown', POINTER));
      add?.dispatchEvent(new PointerEvent('pointerup', POINTER));
      add?.click();
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(rowsShown()).toBeGreaterThan(shownBefore);

      b.editor.history.undo();
      await settle();
      const undone = await snapshot(b.editor, b.root);

      expect(rowsShown()).toBe(shownBefore);
      expect(undone.saved).toEqual(before.saved);
      expect(undone.model).toEqual(before.model);

      b.editor.history.redo();
      await settle();
      const redone = await snapshot(b.editor, b.root);

      expect(redone.saved).toEqual(after.saved);
      expect(redone.model).toEqual(after.model);
    });
  }
});
