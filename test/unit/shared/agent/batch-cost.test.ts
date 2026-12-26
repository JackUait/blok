// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocSnapshot } from '../../../../src/shared/agent/snapshot';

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
});
