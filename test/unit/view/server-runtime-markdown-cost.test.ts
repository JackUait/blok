// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { invoke } from '../../../src/view/server-runtime';

const TYPES = ['paragraph', 'paragraph', 'list', 'header', 'quote'];

const documentOf = (blocks: number): Record<string, unknown> => ({
  blocks: Array.from({ length: blocks }, (_, at) => ({
    id: `b${at}`, type: TYPES[at % TYPES.length], data: { text: [{ text: `Plain words of block ${at}` }], ...(at % TYPES.length === 3 && { level: 2 }) },
  })),
});

/** What the export did: looks at a value, and searches through a text. */
const workOf = async (blocks: number): Promise<{ looks: number; searches: number }> => {
  const looks = vi.spyOn(Array, 'isArray');
  const searches = [
    vi.spyOn(RegExp.prototype, 'exec'), vi.spyOn(RegExp.prototype, 'test'), vi.spyOn(String.prototype, 'replace'),
    vi.spyOn(String.prototype, 'split'), vi.spyOn(String.prototype, 'match'),
  ];
  const answer: unknown = JSON.parse(await invoke('agentExecute', JSON.stringify({
    mcp: { mode: 'stored', write: true }, actor: { id: 'agent:c', name: 'c', kind: 'agent' },
    documentKey: `md-${blocks}`, document: documentOf(blocks), history: {}, batch: { commands: [{ name: 'markdown.export', args: {} }] },
  })));
  const work = { looks: looks.mock.calls.length, searches: searches.reduce((sum, spy) => sum + spy.mock.calls.length, 0) };

  vi.restoreAllMocks();
  expect(answer).toMatchObject({ result: { ok: true } });

  return work;
};

beforeEach(() => {
  vi.clearAllMocks();
  // The server engines have none, and it hides copies from the count.
  vi.stubGlobal('structuredClone', undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the Markdown export of a document of plain texts', () => {
  it('searches each text a few times, and looks at each block a few times', async () => {
    const [small, large] = [await workOf(50), await workOf(550)];
    const perBlock = { looks: (large.looks - small.looks) / 500, searches: (large.searches - small.searches) / 500 };

    expect(perBlock.searches).toBeLessThan(9);
    expect(perBlock.looks).toBeLessThan(24);
  });
});
