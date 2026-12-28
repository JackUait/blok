import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { Database, DatabaseRow, Paragraph } from '../../../../src/tools';
import { buildDatabase, makeDoc, rowSeed } from './structure-harness';
import type { DatabaseData } from '../../../../src/tools/database/types';

const data: DatabaseData = {
  schema: [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }],
  views: [{ id: 'v', name: 'View', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
  activeViewId: 'v',
};

describe('what destroys a database', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('the editor destroys its databases', async () => {
    const holder = document.createElement('div');
    const destroyed = vi.spyOn(Database.prototype, 'destroy');

    document.body.appendChild(holder);
    const editor = new Blok({
      holder,
      tools: { paragraph: { class: Paragraph }, database: { class: Database }, 'database-row': { class: DatabaseRow } },
      data: { blocks: [{ id: 'db', type: 'database', data }] },
    });

    await editor.isReady;
    expect(destroyed).not.toHaveBeenCalled();
    editor.destroy();

    expect(destroyed).toHaveBeenCalledTimes(1);
  }, 30_000);

  describe('the test helper', () => {
    const left: { destroyed: number } = { destroyed: 0 };

    it('builds one', () => {
      const doc = makeDoc([{ id: 'db', name: 'database', parentId: null, data: {} }, rowSeed('r1', 'db', { properties: { title: 'One' } })]);
      const { tool } = buildDatabase(doc, 'db', data);
      const destroy = tool.destroy.bind(tool);

      tool.destroy = (): void => {
        left.destroyed += 1;
        destroy();
      };
      expect(left.destroyed).toBe(0);
    });

    it('has destroyed it before the next test', () => {
      expect(left.destroyed).toBe(1);
    });
  });
});
