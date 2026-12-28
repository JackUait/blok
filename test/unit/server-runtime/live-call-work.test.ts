// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = Record<string, unknown>;

const actor = { id: 'agent:c', name: 'c', kind: 'agent' };
const revision = { now: 'l1', afterWrite: 'l2' };
const document = {
  title: 'Page',
  blocks: Array.from({ length: 300 }, (_, at) => ({ id: `b${at}`, type: 'paragraph', data: { text: [{ text: `words ${at}` }] } })),
};
const setText = (text: string): Answer => ({ name: 'block.update', args: { id: 'b7', data: { text: [{ text }] } } });
const EXPORT = { name: 'markdown.export', args: {} };
const setTitle = (title: string): Answer => ({ name: 'doc.setTitle', args: { title } });

describe('the work of a call on a live room', () => {
  const keys = { count: 0 };
  const newKey = (): string => `h${++keys.count}`;
  const made = { hashes: 0 };
  const hash = (text: string): string => {
    made.hashes += 1;

    return `${text.length}-${text}`;
  };

  /** Runs the command in a new engine state, and gives its answer with the hashes made for it. */
  const run = async (mode: 'live' | 'stored', ...commands: Answer[]): Promise<{ answer: Answer; hashes: number }> => {
    const { invoke } = await import('../../../src/view/server-runtime');
    const input = {
      mcp: { mode, write: true }, actor, document, documentKey: newKey(), nextDocumentKey: newKey(),
      ...(mode === 'live' ? { revision } : { history: {} }), batch: { commands },
    };

    made.hashes = 0;
    const answer = JSON.parse(await invoke('agentExecute', JSON.stringify(input))) as Answer;

    return { answer, hashes: made.hashes };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.stubGlobal('blokHashText', hash);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is no hash for an export: the room counts its revisions itself', async () => {
    const { answer, hashes } = await run('live', EXPORT);

    expect(answer).toMatchObject({ result: { ok: true, revision: 'l1' }, writes: false, save: false, unchanged: true });
    expect(hashes).toBe(0);
  });

  it('is no hash for a write, which still says whether it changed the document', async () => {
    const changed = await run('live', setText('other'));
    const titled = await run('live', setTitle('Other'));
    const same = await run('live', setTitle('Page'));
    const thereAndBack = await run('live', setTitle('Other'), setTitle('Page'));

    expect(changed.answer).toMatchObject({ result: { ok: true, revision: 'l2' }, writes: true, save: true });
    expect(titled.answer).toMatchObject({ result: { ok: true }, writes: true, save: true });
    expect(same.answer).toMatchObject({ result: { ok: true }, writes: true, save: false });
    expect(thereAndBack.answer).toMatchObject({ result: { ok: true }, writes: true, save: false });
    expect([changed, titled, same, thereAndBack].map(({ hashes }) => hashes)).toEqual([0, 0, 0, 0]);
  });

  it('is still a hash for a stored file, whose revision it is', async () => {
    const { answer, hashes } = await run('stored', setText('other'));

    expect(answer).toMatchObject({ result: { ok: true }, writes: true, save: true });
    expect(hashes).toBeGreaterThan(0);
  });

  /** Exports in a room, with how often the call looked at a value or wrote the whole document as text. */
  const exported = async (input: Answer): Promise<{ markdown: string; looks: number; written: number }> => {
    const { invoke } = await import('../../../src/view/server-runtime');
    const { DocSnapshot } = await import('../../../src/shared/agent/snapshot');
    const looks = vi.spyOn(Array, 'isArray');
    const texts = vi.spyOn(DocSnapshot.prototype, 'outputText');
    const answer = JSON.parse(await invoke('agentExecute', JSON.stringify({
      mcp: { mode: 'live', write: true }, actor, revision, nextDocumentKey: newKey(), batch: { commands: [EXPORT] }, ...input,
    }))) as { result: { results: Array<{ markdown: string }> } };
    const work = { looks: looks.mock.calls.length, written: texts.mock.calls.length };

    vi.restoreAllMocks();

    return { markdown: answer.result.results[0].markdown, ...work };
  };

  it('is a small part of the first export for the second one', async () => {
    const documentKey = newKey();
    const first = await exported({ documentKey, document });
    const second = await exported({ documentKey });

    expect(second.markdown).toBe(first.markdown);
    expect(second.looks * 4).toBeLessThan(first.looks);
  });

  it('is no text of the whole document after the edit of another person', async () => {
    const [documentFrom, documentKey] = [newKey(), newKey()];
    const changed = [{ ...document.blocks[7], data: { text: [{ text: 'By a peer' }] } }];

    await exported({ documentKey: documentFrom, document });
    const { markdown, written } = await exported({
      documentKey, documentFrom, documentChange: { changed, removed: [], root: document.blocks.map(({ id }) => id), page: { title: 'Page' } },
    });

    expect(markdown).toContain('By a peer');
    expect(written).toBe(0);
  });

  /** Reads a page of the room, with how many blocks were asked for their children. */
  const read = async (input: Answer, view: Answer): Promise<{ answer: string; asked: number }> => {
    const { invoke } = await import('../../../src/view/server-runtime');
    const { DocSnapshot } = await import('../../../src/shared/agent/snapshot');
    const children = vi.spyOn(DocSnapshot.prototype, 'childrenOf');
    const answer = await invoke('mcpRead', JSON.stringify({ mcp: { mode: 'live', write: true }, actor, revision, view, ...input }));
    const asked = children.mock.calls.length;

    vi.restoreAllMocks();

    return { answer, asked };
  };

  it('is no walk through the document for a second read of it', async () => {
    const documentKey = newKey();
    const view = { detail: 'outline', limit: 20 };
    const first = await read({ documentKey, document }, view);
    const second = await read({ documentKey }, view);

    expect(second.answer).toBe(first.answer);
    expect(first.asked).toBeGreaterThan(300);
    expect(second.asked).toBe(0);
  });
});
