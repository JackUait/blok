import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PropertyDefinition } from '../../../src/shared/database/types';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * A block change dispatched while core is still applying an insert is the
 * caller's own write, not the insert's echo. Inside one transact it joins the
 * insert's undo step.
 */

const SCHEMA = [{ id: 't', name: 'Name', type: 'title', position: 'a0' }] as PropertyDefinition[];

const DOC: OutputBlockData[] = [
  {
    id: 'db', type: 'database', content: ['r1'],
    data: { title: 'Tasks', schema: SCHEMA, views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'] }], activeViewId: 'v' },
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Row' }, position: 'a0' } },
  P('out', 'outside'),
];

type Api = {
  transact: (fn: () => void) => void;
  insertAt: (tool: string, data: Record<string, unknown>, options: { parentId: string; position: 'end'; id: string }) => unknown;
  getById: (id: string) => { dispatchChange: () => void } | null;
};

type Saved = Array<{ id: string; data: Record<string, unknown> }>;

describe('a change dispatched while an insert is applied', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    if (typeof document.elementFromPoint !== 'function') {
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
    }
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('one undo takes back the insert and the change together', async () => {
    booted = await bootExact(structuredClone(DOC));
    const b = booted;
    const api = b.editor.blocks as unknown as Api;

    const { after } = await expectExactUndo(b, () => {
      api.transact(() => {
        api.insertAt('database-row', { properties: { t: 'New' }, position: 'a1' }, { parentId: 'db', position: 'end', id: 'r2' });
        const editable = holderOf(b.root, 'out').querySelector('[contenteditable="true"]');

        if (editable === null) {
          throw new Error('no editable in out');
        }
        editable.innerHTML = 'changed';
        api.getById('out')?.dispatchChange();
      });
    });

    const saved = after.saved as Saved;

    expect(saved.find(block => block.id === 'out')?.data).toEqual({ text: [{ text: 'changed' }] });
    expect(saved.map(block => block.id)).toContain('r2');
  });

  it('a change dispatched while an undo is applied stays out of history', async () => {
    booted = await bootExact(structuredClone(DOC));
    const b = booted;
    const api = b.editor.blocks as unknown as Api;

    api.insertAt('database-row', { properties: { t: 'New' }, position: 'a1' }, { parentId: 'db', position: 'end', id: 'r2' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();

    b.editor.history.undo();
    const editable = holderOf(b.root, 'out').querySelector('[contenteditable="true"]');

    if (editable === null) {
      throw new Error('no editable in out');
    }
    editable.innerHTML = 'changed';
    api.getById('out')?.dispatchChange();
    await settle();

    expect(b.editor.history.canRedo(), 'the echo cleared redo').toBe(true);
  });
});
