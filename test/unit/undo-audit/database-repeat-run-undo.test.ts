import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PropertyDefinition } from '../../../src/shared/database/types';
import { Database } from '../../../src/tools';
import type { OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, P, type Booted, type Snapshot } from './helpers/exactness';

/**
 * A host's createRow for a due repeating template makes a row and stamps the
 * template's lastRunAt in one step. Undo takes back both, so the template is
 * due again exactly as before.
 */

const SCHEMA = [{ id: 't', name: 'Name', type: 'title', position: 'a0' }] as PropertyDefinition[];

const DOC: OutputBlockData[] = [
  {
    id: 'db', type: 'database', content: ['r1', 'tpl'],
    data: { title: 'Tasks', schema: SCHEMA, views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'] }], activeViewId: 'v' },
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Row' }, position: 'a0' } },
  {
    id: 'tpl', type: 'database-row', parent: 'db',
    data: { properties: { t: 'Task' }, position: 'a1', template: true, repeat: { frequency: 'daily', start: '2020-01-01T09:00:00.000Z' } },
  },
  P('out', 'outside'),
];

type Saved = Array<{ id: string; data: Record<string, unknown> }>;

const templateOf = (snap: Snapshot): Record<string, unknown> | undefined =>
  (snap.saved as Saved).find(block => block.id === 'tpl')?.data;

describe('host createRow for a due repeating template', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    if (typeof document.elementFromPoint !== 'function') {
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
    }
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('undo takes back the row and the lastRunAt stamp together', async () => {
    const offers: Array<{ createRow: () => string | null }> = [];

    booted = await bootExact(structuredClone(DOC), {
      tools: { ...ALL_TOOLS, database: { class: Database, config: { templates: { onRepeatDue: (input: { createRow: () => string | null }) => offers.push(input) } } } },
    });
    const b = booted;

    expect(offers.length, 'the due template was offered').toBeGreaterThan(0);
    const made: Array<string | null> = [];
    const { after } = await expectExactUndo(b, () => {
      made.push(offers[0].createRow());
    });

    expect(templateOf(after)).toHaveProperty('repeat.lastRunAt');
    expect((after.saved as Saved).map(block => block.id)).toContain(made[0]);
  });
});
