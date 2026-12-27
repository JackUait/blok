// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useHostNesting, useHostSortKeys } from '../../../src/shared/agent/revision';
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
  useHostSortKeys(() => undefined);
  useHostNesting(() => undefined);
  vi.unstubAllGlobals();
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

  it.each([
    { name: 'database.duplicateProperty', args: { propertyId: 'num' }, limit: 2 },
    { name: 'database.changePropertyType', args: { propertyId: 'num', type: 'text' }, limit: 5 },
  ])('$name writes few texts for each row', async (command) => {
    // The server engines have none, and it hides copies from the count.
    vi.stubGlobal('structuredClone', undefined);
    // They have these two of their own.
    useHostSortKeys(text => text);
    useHostNesting(() => 4);
    const textsFor = async (rows: number): Promise<number> => {
      const written = vi.spyOn(JSON, 'stringify');
      const answer: unknown = JSON.parse(await invoke('agentExecute', JSON.stringify({
        mcp: { mode: 'stored', write: true }, actor: { id: 'agent:c', name: 'c', kind: 'agent' }, document: documentOf(rows), history: {},
        batch: { commands: [{ name: command.name, args: { id: 'db', ...command.args } }] },
      })));
      const count = written.mock.calls.length;

      written.mockRestore();
      expect(answer).toMatchObject({ result: { ok: true } });

      return count;
    };

    await textsFor(3);
    expect(((await textsFor(ROWS)) - (await textsFor(20))) / (ROWS - 20)).toBeLessThan(command.limit);
  });

  it('names every edit in the answer for a stored file, in order', async () => {
    const answer = JSON.parse(await invoke('agentExecute', JSON.stringify({
      mcp: { mode: 'stored', write: true }, actor: { id: 'agent:c', name: 'c', kind: 'agent' }, document: documentOf(3), history: {},
      batch: { commands: [{ name: 'database.duplicateProperty', args: { id: 'db', propertyId: 'num' } }] },
    }))) as { result: { ok: boolean; results: Array<{ propertyId: string }> }; edits: unknown[] };
    const [{ propertyId }] = answer.result.results;

    expect(answer.result.ok).toBe(true);
    expect(answer.edits).toEqual([
      { op: 'setData', id: 'db', patch: expect.objectContaining({ schema: expect.arrayContaining([expect.objectContaining({ id: propertyId, type: 'number' })]) }) },
      ...['r0', 'r1', 'r2'].map((id, index) => ({ op: 'setData', id, patch: { properties: { name: id, num: index, [propertyId]: index } } })),
    ]);
  });
});
