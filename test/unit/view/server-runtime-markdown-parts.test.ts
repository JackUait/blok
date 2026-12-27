// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { invoke } from '../../../src/view/server-runtime';

interface Block { id: string; type: string; parent?: string; content?: string[]; data: Record<string, unknown> }

const plain = (id: string, type = 'paragraph', text: unknown = [{ text: `Words of ${id}` }]): Block => ({ id, type, data: { text } });

/** More blocks than one part holds, before and after the ones a test is about. */
const filler = (name: string, type?: string): Block[] => Array.from({ length: 150 }, (_, at) => plain(`${name}${at}`, type));

interface Answer { result: { ok: boolean; results?: Array<{ markdown: string }>; warnings: Array<{ message: string }> }; document?: unknown }

const run = async (key: string, next: string, command: unknown, more: Record<string, unknown> = {}): Promise<Answer> => {
  const answer = JSON.parse(await invoke('agentExecute', JSON.stringify({
    mcp: { mode: 'stored', write: true }, actor: { id: 'agent:c', name: 'c', kind: 'agent' },
    documentKey: key, nextDocumentKey: next, batch: { commands: [command] }, ...more,
  }))) as Answer;

  expect(answer).toMatchObject({ result: { ok: true } });

  return answer;
};

const EXPORT = { name: 'markdown.export', args: {} };

const read = ({ result }: Answer): unknown => ({ markdown: result.results?.[0].markdown, warnings: result.warnings.map(({ message }) => message) });

/** `blocksToMarkdown` always writes the whole document. */
const wholeOf = async (document: unknown): Promise<unknown> => {
  const { markdown, warnings } = JSON.parse(await invoke('blocksToMarkdown', JSON.stringify(document))) as
    { markdown: string; warnings: Array<{ construct: string; action: string; detail: string }> };

  return { markdown, warnings: warnings.map(({ construct, action, detail }) => `${construct} ${action}: ${detail}`) };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('structuredClone', undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the Markdown export of a kept document', () => {
  const colored = [{ text: 'Red', marks: { color: 'red' } }];
  const hinted = (hint: string): unknown => [{ text: 'Term', marks: { annotation: { text: hint } } }];
  const cases: Array<[string, Block[], unknown]> = [
    ['one list over many parts', filler('l', 'list'), { name: 'text.insert', args: { id: 'l70', at: 0, text: 'New ' } }],
    ['a kind of loss in two parts, named once', [plain('c', 'paragraph', colored), ...filler('a'), plain('d', 'paragraph', colored)],
      { name: 'text.replace', args: { id: 'c', with: 'No color' } }],
    ['footnotes, counted over all parts', [plain('h', 'paragraph', hinted('First')), ...filler('a'), plain('i', 'paragraph', hinted('Second'))],
      { name: 'text.insert', args: { id: 'a100', at: 0, text: 'New ' } }],
    ['a table cell that holds a block of another part', [
      { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['z'] }, { blocks: ['t1'] }]] }, content: ['t1'] },
      { ...plain('t1'), parent: 't' }, ...filler('a'), plain('z'),
    ], { name: 'text.insert', args: { id: 'z', at: 0, text: 'New ' } }],
    ['a relation to a row of another part', [
      { id: 'd', type: 'database', data: { schema: [{ id: 'n', name: 'Name', type: 'title' }, { id: 'r', name: 'Link', type: 'relation' }] }, content: ['r1'] },
      { id: 'r1', type: 'database-row', parent: 'd', data: { properties: { n: 'One', r: ['r2'] }, position: 'a0' } },
      ...filler('a'),
      { id: 'e', type: 'database', data: { schema: [{ id: 'n', name: 'Name', type: 'title' }] }, content: ['r2'] },
      { id: 'r2', type: 'database-row', parent: 'e', data: { properties: { n: 'Two' }, position: 'a0' } },
    ], { name: 'text.insert', args: { id: 'a3', at: 0, text: 'New ' } }],
    ['a tree longer than a part', [
      { ...plain('g', 'toggle'), content: filler('a').map(({ id }) => id) }, ...filler('a').map(block => ({ ...block, parent: 'g' })), plain('z'),
    ], { name: 'text.insert', args: { id: 'a149', at: 0, text: 'New ' } }],
  ];

  it.each(cases)('is what the whole document gives, before and after a write: %s', async (name, blocks, command) => {
    const first = await run(`${name}0`, `${name}1`, EXPORT, { document: { blocks }, history: {} });

    expect(read(first)).toEqual(await wholeOf({ blocks }));

    const { document } = await run(`${name}0`, `${name}1`, command);

    expect(read(await run(`${name}1`, `${name}2`, EXPORT))).toEqual(await wholeOf(document));
  });

  it('writes again only the part with the changed block', async () => {
    await run('p0', 'p1', EXPORT, { document: { blocks: [...filler('a'), ...filler('b'), ...filler('c')] }, history: {} });
    await run('p0', 'p1', { name: 'text.insert', args: { id: 'b7', at: 0, text: 'New ' } });
    const looked = vi.spyOn(RegExp.prototype, 'test');

    await run('p1', 'p2', EXPORT);

    // 450 blocks, and each asks more than once.
    expect(looked.mock.calls.length).toBeLessThan(450);
  });
});
