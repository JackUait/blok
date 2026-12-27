// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { invoke } from '../../../src/view/server-runtime';

const ROWS = 300;

const documentOf = (rows: number): Record<string, unknown> => {
  const ids = Array.from({ length: rows }, (_, index) => `r${index}`);

  return { blocks: [
    { id: 'db', type: 'database', content: ids, data: {
      title: 'T', activeViewId: 'v', views: [{ id: 'v', name: 'V', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['name', 'num'] }],
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }, { id: 'num', name: 'N', type: 'number', position: 'a1' }],
    } },
    ...ids.map((id, index) => ({
      id, type: 'database-row', parent: 'db', data: { position: `a${String(index).padStart(5, '0')}V`, properties: { name: id, num: index } },
    })),
  ] };
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a command that writes every row of a database', () => {
  it('does not search the rows again for each one', async () => {
    const found = vi.spyOn(Array.prototype, 'find');
    const answer: unknown = JSON.parse(await invoke('agentExecute', JSON.stringify({
      mcp: { mode: 'stored', write: true }, actor: { id: 'agent:c', name: 'c', kind: 'agent' }, document: documentOf(ROWS), history: {},
      batch: { commands: [{ name: 'database.changePropertyType', args: { id: 'db', propertyId: 'num', type: 'text' } }] },
    })));
    const longSearches = found.mock.contexts.filter(list => Array.isArray(list) && list.length >= ROWS).length;

    found.mockRestore();
    expect(answer).toMatchObject({ result: { ok: true } });
    expect(longSearches).toBeLessThan(10);
  });
});
