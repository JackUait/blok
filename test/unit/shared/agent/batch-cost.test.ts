// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocSnapshot } from '../../../../src/shared/agent/snapshot';
import { invoke } from '../../../../src/view/server-runtime';

import { planOn } from './fixtures';

import type { AgentCommand } from '../../../../types/agent';
import type { OutputData } from '../../../../types/data-formats/output-data';

const documentOf = (count: number): OutputData => ({
  blocks: Array.from({ length: count }, (_, index) => ({
    id: `b${index}`, type: 'paragraph', data: { text: [{ text: `Line ${index}` }] },
  })),
});

// A list of every id, once per command, makes a long batch cost commands times blocks.
const listsOfIds = (commands: AgentCommand[]): number => {
  const ids = vi.spyOn(DocSnapshot.prototype, 'ids');

  planOn(documentOf(30), commands);

  return ids.mock.calls.length;
};

const isEditList = (list: unknown): boolean =>
  Array.isArray(list) && list.some((item: unknown) => typeof item === 'object' && item !== null && 'op' in item);

describe('planning a batch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists no ids to delete a block', () => {
    expect(listsOfIds(Array.from({ length: 10 }, (_, index) => ({ name: 'block.delete', args: { id: `b${index}` } })))).toBe(0);
  });

  it('lists no ids to name a new block with a ref', () => {
    expect(listsOfIds(Array.from({ length: 10 }, (_, index) => ({
      name: 'block.insert', args: { type: 'paragraph', data: { text: 'New' } }, ref: `r${index}`,
    })))).toBe(0);
  });

  const runStored = async (batch: Record<string, unknown>): Promise<unknown> => JSON.parse(await invoke('agentExecute', JSON.stringify({
    actor: { id: 'agent:c', name: 'c', kind: 'agent' }, document: documentOf(20), batch,
  })));
  const updates = Array.from({ length: 10 }, (_, index) => ({ name: 'block.update', args: { id: `b${index}`, data: { text: [{ text: 'New' }] } } }));

  it('hashes only the document it leaves when the batch names no revision', async () => {
    const revision = vi.spyOn(DocSnapshot.prototype, 'revision');

    expect(await runStored({ commands: updates })).toMatchObject({ result: { ok: true } });
    expect(revision).toHaveBeenCalledTimes(1);
    expect(await runStored({ commands: updates, expectRevision: 'h1' })).toMatchObject({ result: { ok: false, error: { code: 'STALE' } } });
  });

  it('writes a text into one copy of the document, not two', async () => {
    const write = vi.spyOn(DocSnapshot.prototype, 'editFields');

    expect(await runStored({ commands: updates })).toMatchObject({ result: { ok: true } });
    expect(write).toHaveBeenCalledTimes(updates.length);
  });

  it('searches its edits as often for 40 inserted blocks as for 4', async () => {
    const find = vi.spyOn(Array.prototype, 'find');
    const searches = async (count: number): Promise<number> => {
      const insert = { name: 'block.insert', args: { type: 'paragraph', data: { text: 'New' } } };

      find.mockClear();
      const answer = await invoke('agentExecute', JSON.stringify({
        mcp: { mode: 'stored', write: true }, actor: { id: 'agent:c', name: 'c', kind: 'agent' },
        document: documentOf(3), history: {}, batch: { commands: Array.from({ length: count }, () => insert) },
      }));

      expect(JSON.parse(answer)).toMatchObject({ result: { ok: true } });

      return find.mock.contexts.filter(isEditList).length;
    };

    expect(await searches(40)).toBe(await searches(4));
  });
});
