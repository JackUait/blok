// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { invoke } from '../../../src/view/server-runtime';

type Answer = Record<string, unknown>;
interface Block { id: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] }
interface Doc { blocks: Block[]; title?: string }

const mcp = { mode: 'live', write: true };
const actor = { id: 'agent:c', name: 'c', kind: 'agent' };
const revision = { now: 'l1', afterWrite: 'l2' };
const notKept = { documentNotKept: true };

const call = async (op: string, input: Record<string, unknown>): Promise<Answer> =>
  JSON.parse(await invoke(op, JSON.stringify({ mcp, actor, revision, ...input }))) as Answer;

const read = (input: Record<string, unknown>): Promise<Answer> => call('mcpRead', { view: { detail: 'full' }, ...input });

const text = (id: string, value: string, links: Partial<Block> = {}): Block =>
  ({ id, type: 'paragraph', data: { text: [{ text: value }] }, ...links });

/** What a room's host sends of `after` to an engine that holds `before`. */
const between = (before: Doc, after: Doc): Answer => {
  const known = new Map(before.blocks.map(block => [block.id, JSON.stringify(block)]));
  const ids = new Set(after.blocks.map(block => block.id));
  const { blocks, ...page } = after;

  return {
    changed: blocks.filter(block => known.get(block.id) !== JSON.stringify(block)),
    removed: before.blocks.map(block => block.id).filter(id => !ids.has(id)),
    root: blocks.filter(block => block.parent === undefined).map(block => block.id),
    page,
  };
};

const base: Doc = {
  title: 'Page',
  blocks: [
    { id: 't', type: 'toggle', data: { text: [{ text: 'open' }] }, content: ['a', 'b'] },
    text('a', 'one', { parent: 't' }),
    text('b', 'two', { parent: 't' }),
    text('c', 'three'),
  ],
};

const keys = { count: 0 };
const newKey = (): string => {
  keys.count += 1;

  return `changed-${keys.count}`;
};

/** The answer to a read of `after`, sent as its difference from `before`. */
const readChanged = async (before: Doc, after: Doc): Promise<Answer> => {
  const [from, key] = [newKey(), newKey()];

  await read({ documentKey: from, document: before });

  return read({ documentKey: key, documentFrom: from, documentChange: between(before, after) });
};

describe('a kept document that another person changed', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each<[string, Doc]>([
    ['a text', { ...base, blocks: base.blocks.map(block => block.id === 'a' ? text('a', 'uno', { parent: 't' }) : block) }],
    ['a new block', { ...base, blocks: [...base.blocks, text('d', 'four')] }],
    ['a block out', { ...base, blocks: base.blocks.filter(block => block.id !== 'c') }],
    ['a move', {
      ...base,
      blocks: [{ ...base.blocks[0], content: ['a'] }, base.blocks[1], base.blocks[3], text('b', 'two')],
    }],
    ['the order of the children', { ...base, blocks: [{ ...base.blocks[0], content: ['b', 'a'] }, ...base.blocks.slice(1)] }],
    ['the title', { ...base, title: 'Other' }],
    ['no title', { blocks: base.blocks }],
  ])('reads the same as the whole document: %s', async (_name, after) => {
    const whole = await read({ documentKey: newKey(), document: after });

    expect(whole).toHaveProperty('answer');
    await expect(readChanged(base, after)).resolves.toEqual(whole);
  });

  it('keeps the order of the root when the change names none', async () => {
    const [from, key] = [newKey(), newKey()];
    const after = { ...base, blocks: [...base.blocks.slice(0, 3), text('c', 'drei')] };
    const { root: _root, ...documentChange } = between(base, after);

    await read({ documentKey: from, document: base });

    await expect(read({ documentKey: key, documentFrom: from, documentChange })).resolves.toEqual(await read({ documentKey: newKey(), document: after }));
  });

  it('is kept under its own key, and the one before it is let go', async () => {
    const [from, key] = [newKey(), newKey()];
    const after = { ...base, title: 'Other' };

    await read({ documentKey: from, document: base });
    const first = await read({ documentKey: key, documentFrom: from, documentChange: between(base, after) });

    await expect(read({ documentKey: key })).resolves.toEqual(first);
    await expect(read({ documentKey: from })).resolves.toEqual(notKept);
  });

  it('asks for the document when it does not hold the one before', async () => {
    await expect(read({ documentKey: newKey(), documentFrom: 'never-sent', documentChange: between(base, base) })).resolves.toEqual(notKept);
  });

  it('takes a write on the changed document, under the revision the host gave', async () => {
    const [from, key, next] = [newKey(), newKey(), newKey()];
    const after: Doc = { ...base, blocks: [...base.blocks, text('d', 'four')] };
    const batch = { commands: [{ name: 'text.insert', args: { id: 'd', at: 0, text: 'x' } }] };

    await read({ documentKey: from, document: base });
    const { result, edits } = await call('agentExecute', {
      documentKey: key, documentFrom: from, documentChange: between(base, after), nextDocumentKey: next, batch, revision: { now: 'l7', afterWrite: 'l8' },
    });

    expect(result).toMatchObject({ ok: true, revision: 'l8' });
    expect(edits).toHaveLength(1);
  });

  // Reading the whole document repairs or refuses each of these, so its changed blocks alone are not enough.
  it.each<[string, Doc, Doc]>([
    ['a child whose parent is gone', base, { ...base, blocks: base.blocks.slice(1) }],
    ['a parent that still names a block that is gone', base, { ...base, blocks: base.blocks.filter(block => block.id !== 'b') }],
    ['a child its parent does not name', base, { ...base, blocks: [...base.blocks, text('d', 'four', { parent: 't' })] }],
    ['a child its parent no longer names', base, { ...base, blocks: [{ ...base.blocks[0], content: ['a'] }, ...base.blocks.slice(1)] }],
    ['a child named twice', base, { ...base, blocks: [{ ...base.blocks[0], content: ['a', 'b', 'a'] }, ...base.blocks.slice(1)] }],
    ['two blocks that are each other\'s parent', base, {
      ...base,
      blocks: [...base.blocks, text('x', 'x', { parent: 'y', content: ['y'] }), text('y', 'y', { parent: 'x', content: ['x'] })],
    }],
    ['a document that was repaired before the change', { ...base, blocks: base.blocks.slice(1) }, {
      ...base, blocks: [...base.blocks.slice(1), text('d', 'four')],
    }],
    ['a document that named a child twice before the change', { ...base, blocks: [{ ...base.blocks[0], content: ['a', 'b', 'a'] }, ...base.blocks.slice(1)] }, {
      ...base, blocks: [{ ...base.blocks[0], content: ['a', 'b', 'a'] }, ...base.blocks.slice(1), text('d', 'four')],
    }],
    ['a block with no id', base, { ...base, blocks: [...base.blocks, { ...text('d', 'four'), id: '' }] }],
    ['a block with no data', base, { ...base, blocks: [...base.blocks, JSON.parse('{"id":"d","type":"paragraph"}') as Block] }],
  ])('asks for the whole document: %s', async (_name, before, after) => {
    await expect(readChanged(before, after)).resolves.toEqual(notKept);
  });

  it('counts for what it holds now, not for every change so far', async () => {
    const large = (fill: string): Doc => ({ blocks: [text('l', fill.repeat(1_000_000))] });
    const other = newKey();
    const [first, ...fills] = [...'abcdefghijkl'];

    await read({ documentKey: other, document: base });
    const start = newKey();

    await call('agentKeepDocument', { documentKey: start, document: large(first) });
    await fills.reduce<Promise<{ from: string; before: Doc }>>(async (last, fill) => {
      const { from, before } = await last;
      const [key, after] = [newKey(), large(fill)];

      await call('agentKeepDocument', { documentKey: key, documentFrom: from, documentChange: between(before, after) });

      return { from: key, before: after };
    }, Promise.resolve({ from: start, before: large(first) }));

    await expect(read({ documentKey: other })).resolves.toHaveProperty('answer');
  });

  it('makes room for what a change adds', async () => {
    const [other, from, key] = [newKey(), newKey(), newKey()];
    const after: Doc = { ...base, blocks: [...base.blocks, text('l', 'a'.repeat(9_000_000))] };

    await read({ documentKey: other, document: base });
    await read({ documentKey: from, document: base });
    await call('agentKeepDocument', { documentKey: key, documentFrom: from, documentChange: between(base, after) });

    await expect(read({ documentKey: other })).resolves.toEqual(notKept);
  });
});
