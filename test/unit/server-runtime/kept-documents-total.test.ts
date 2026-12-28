// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocSnapshot } from '../../../src/shared/agent/snapshot';
import { KEPT_DOCUMENT_LIMITS, keptDocument, keptStates, totalCost } from '../../../src/view/kept-documents';
import { invoke } from '../../../src/view/server-runtime';

type Answer = Record<string, unknown>;
interface Block { id: string; type: string; data: { text: unknown } }
interface Room { key: string; title: string; blocks: Block[] }

const ROOM = { mcp: { mode: 'live', write: true }, actor: { id: 'agent:c', name: 'c', kind: 'agent' }, revision: { now: 'l1', afterWrite: 'l2' } };
const call = async (op: string, input: Answer): Promise<Answer> => JSON.parse(await invoke(op, JSON.stringify({ ...ROOM, ...input }))) as Answer;
const paragraph = (id: string, text: string): Block => ({ id, type: 'paragraph', data: { text: [{ text }] } });
const keys = { count: 0 };
const newKey = (): string => `total ${++keys.count}`;
const pageOf = ({ title }: Room): Answer => ({ title });
const documentOf = (room: Room): Answer => ({ ...pageOf(room), blocks: room.blocks });

const membersOf = (value: unknown, name: string): unknown => typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined;

/** Characters the engine holds, each block, title and piece of Markdown once, found by walking all that is kept. */
const heldNow = (): number => {
  const documents = new Set(keptStates().flatMap(({ document, past, future }) => [document, ...past, ...future]).filter(step => step instanceof DocSnapshot));
  const blocks = new Set<unknown>();
  const markdown = new Set<unknown>();
  const titles = new Set<string>();

  documents.forEach((document) => {
    document.ids().forEach(id => blocks.add(document.get(id)));
    titles.add(document.title ?? '');
    const runs = membersOf(membersOf(document, 'order'), 'runs');

    (Array.isArray(runs) ? runs : []).forEach((run: unknown) => markdown.add(membersOf(membersOf(membersOf(run, 'kept'), 'trees'), 'made')));
  });
  const blockText = [...blocks].map((block) => {
    const { id, type, data, parent, content } = block as Block & { parent: string | null; content: string[] };

    return JSON.stringify({ id, type, data, ...(parent !== null && { parent }), ...(content.length > 0 && { content }) }).length;
  });
  const markdownText = [...markdown].map((made) => {
    const text = membersOf(made, 'text');

    return typeof text === 'string' ? text.length : 0;
  });

  return [...blockText, ...markdownText, ...[...titles].map(title => title.length)].reduce((sum, size) => sum + size, 0);
};

const open = async (blocks: Block[], title = 'Room'): Promise<Room> => {
  const room = { key: newKey(), title, blocks };

  await call('mcpRead', { documentKey: room.key, document: documentOf(room), view: { limit: 1 } });

  return room;
};

/** Another person's edit, and a read of what it leaves. */
const peerEdit = async (room: Room, changed: Block[], after: Partial<Room>): Promise<Room> => {
  const next = { ...room, ...after, key: newKey() };
  const kept = new Set(next.blocks.map(({ id }) => id));
  const answer = await call('mcpRead', {
    documentKey: next.key, documentFrom: room.key, view: { limit: 1 },
    documentChange: { changed, removed: room.blocks.map(({ id }) => id).filter(id => !kept.has(id)), root: next.blocks.map(({ id }) => id), page: pageOf(next) },
  });

  if (answer.documentNotKept === true) {
    await call('mcpRead', { documentKey: next.key, document: documentOf(next), view: { limit: 1 } });
  }

  return next;
};

const typed = (room: Room, id: string, text: string): Promise<Room> => {
  const block = paragraph(id, text);

  return peerEdit(room, [block], { blocks: room.blocks.map(each => each.id === id ? block : each) });
};

const execute = async (room: Room, name: string, args: Answer): Promise<Room> => {
  const nextDocumentKey = newKey();
  const input = { nextDocumentKey, batch: { commands: [{ name, args }] } };
  const answer = await call('agentExecute', { ...input, documentKey: room.key });
  const known = answer.documentNotKept === true ? await call('agentExecute', { ...input, documentKey: room.key, document: documentOf(room) }) : answer;
  const written = known.document as { blocks: Block[]; title?: string } | undefined;

  return written === undefined ? room : { key: nextDocumentKey, title: written.title ?? '', blocks: written.blocks };
};

const numbersFrom = (seed: number): ((below: number) => number) => {
  const state = { value: seed };

  return (below) => {
    state.value = (state.value * 48271) % 2147483647;

    return state.value % below;
  };
};

describe('the count of all an engine keeps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const start = (): Block[] => Array.from({ length: 80 }, (_, at) => paragraph(`b${at}`, `words ${at}`));

  it('is never below what it holds while a document is edited many times', async () => {
    const texts = Array.from({ length: 60 }, (_, at) => (at % 3 === 0 ? 'x' : 'long '.repeat(at * 20)));

    await texts.reduce<Promise<Room>>(async (last, text, at) => {
      const next = await typed(await last, `b${at % 7}`, text);

      expect(totalCost()).toBeGreaterThanOrEqual(heldNow());

      return next;
    }, open(start()));
  });

  it('counts two rooms with equal content twice', async () => {
    const text = 'e'.repeat(KEPT_DOCUMENT_LIMITS.size / 8);
    const before = totalCost();
    const rooms = [await open([paragraph('same', text)]), await open([paragraph('same', text)])];

    expect(rooms.map(({ key }) => keptStates().includes(keptDocument(key) ?? keptStates()[0]))).toEqual([true, true]);
    expect(totalCost() - before).toBeGreaterThanOrEqual(2 * text.length - before);
    expect(totalCost()).toBeGreaterThanOrEqual(heldNow());
  });

  it('counts the blocks of a dropped state that a later one still uses', async () => {
    const text = 'k'.repeat(KEPT_DOCUMENT_LIMITS.size / 8);
    const next = await typed(await open([paragraph('large', text), paragraph('small', 's')]), 'small', 'typed');

    // Asked for: the state it was made from goes, its large block stays in use.
    const state = keptDocument(next.key);

    expect(state?.document.get('large')?.data.text).toEqual([{ text }]);
    expect(totalCost()).toBeGreaterThanOrEqual(heldNow());
    expect(heldNow()).toBeGreaterThan(text.length);
  });

  it('counts a long title another person gave the page', async () => {
    const room = await open(start());
    const title = 't'.repeat(50_000);
    const next = await peerEdit(room, [], { title });

    expect(keptDocument(next.key)?.document.title).toBe(title);
    expect(totalCost()).toBeGreaterThanOrEqual(heldNow());
  });

  it('counts a state again when the one it was made from is sent whole again', async () => {
    const room = await open([paragraph('large', 'r'.repeat(KEPT_DOCUMENT_LIMITS.size / 8)), paragraph('small', 's')]);

    await typed(room, 'small', 'typed');
    await call('mcpRead', { documentKey: room.key, document: documentOf(room), view: { limit: 1 } });

    expect(totalCost()).toBeGreaterThanOrEqual(heldNow());
  });

  it('counts the Markdown of an export in the same call as the edit before it', async () => {
    const room = await open(start());
    const title = 'After';
    const changed = room.blocks.map(({ id }) => paragraph(id, 'markdown '.repeat(200)));

    await call('agentExecute', {
      documentKey: newKey(), documentFrom: room.key, nextDocumentKey: newKey(), batch: { commands: [{ name: 'markdown.export', args: {} }] },
      documentChange: { changed, removed: [], root: changed.map(({ id }) => id), page: { title } },
    });

    expect(totalCost()).toBeGreaterThanOrEqual(heldNow());
  });

  it.each(['live', 'stored'])('counts what a %s document grows by when it loads', async (mode) => {
    const legacy = (id: string, text: string, links: Answer = {}): Answer => ({ id, type: 'paragraph', data: { text }, ...links });
    const children = Array.from({ length: 300 }, (_, at) => `child ${at}`);
    const documents: Record<string, Answer[]> = {
      'old HTML text': [legacy('p', '<b>a</b>b'.repeat(2000))],
      'no ids': children.map(text => ({ type: 'paragraph', data: { text: [{ text }] } })),
      'children only name their parent': [legacy('top', 't'), ...children.map(id => legacy(id, 'c', { parent: 'top' }))],
      'parents only name their children': [legacy('top', 't', { content: children }), ...children.map(id => legacy(id, 'c'))],
    };
    const counts = await Object.entries(documents).reduce<Promise<Answer>>(async (last, [name, blocks]) => {
      const before = await last;
      const documentKey = newKey();

      await call('mcpRead', { mcp: { mode, write: true }, documentKey, document: { blocks }, view: { limit: 1 } });
      const state = keptDocument(documentKey);

      return { ...before, [name]: state !== undefined && state.size >= state.document.outputText().length };
    }, Promise.resolve({}));

    expect(counts).toEqual(Object.fromEntries(Object.keys(documents).map(name => [name, true])));
  });

  it.each([1, 2, 3, 4, 5, 6])('is never below what it holds in random chain %i over three rooms', async (seed) => {
    const pick = numbersFrom(seed * 7919);
    const rooms = [await open(start()), await open(start()), await open(start(), 'Other')];
    const low: string[] = [];

    await Array.from({ length: 150 }).reduce<Promise<void>>(async (last, _, step) => {
      await last;
      const at = pick(3);
      const room = rooms[at];
      const { id } = room.blocks[pick(room.blocks.length)];
      const text = 'word '.repeat(pick(2) === 0 ? 1 : pick(3000));
      const kinds: Record<string, () => Promise<Room>> = {
        typed: () => typed(room, id, text),
        'typed again': () => typed(room, id, 'short'),
        added: () => peerEdit(room, [paragraph(`n${step}`, text)], { blocks: [paragraph(`n${step}`, text), ...room.blocks] }),
        removed: () => peerEdit(room, [], { blocks: room.blocks.length < 9 ? room.blocks : room.blocks.filter(block => block.id !== id) }),
        titled: () => peerEdit(room, [], { title: text }),
        written: () => execute(room, 'block.update', { id, data: { text: [{ text }] } }),
        renamed: () => execute(room, 'doc.setTitle', { title: `T ${text}`.trim() }),
        exported: () => execute(room, 'markdown.export', {}),
        'sent whole': async () => {
          await call('mcpRead', { documentKey: room.key, document: documentOf(room), view: { limit: 1 } });

          return room;
        },
        opened: () => open(room.blocks),
      };
      const names = Object.keys(kinds);
      const kind = names[pick(names.length)];

      rooms[at] = await kinds[kind]();
      const [counted, held] = [totalCost(), heldNow()];

      if (counted < held) {
        low.push(`step ${step} ${kind}: counted ${counted}, holds ${held}`);
      }
    }, Promise.resolve());

    expect(low).toEqual([]);
  });
});
