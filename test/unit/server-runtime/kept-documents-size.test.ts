// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DocSnapshot } from '../../../src/shared/agent/snapshot';
import { KEPT_DOCUMENT_LIMITS, keptDocument, keptSize } from '../../../src/view/kept-documents';
import { invoke } from '../../../src/view/server-runtime';

type Answer = Record<string, unknown>;
type Batch = { commands: Array<{ name: string; args: Record<string, unknown> }> };

const actor = { id: 'agent:c', name: 'c', kind: 'agent' };
const STORED = { mode: 'stored', write: true };

const call = async (op: string, input: Record<string, unknown>): Promise<Answer> =>
  JSON.parse(await invoke(op, JSON.stringify({ mcp: STORED, actor, ...input }))) as Answer;

const paragraph = (id: string, text: string): Record<string, unknown> => ({ id, type: 'paragraph', data: { text: [{ text }] } });
const one = (name: string, args: Record<string, unknown> = {}): Batch => ({ commands: [{ name, args }] });

/** Numbers from 0 to 1, the same for one seed. */
const numbersFrom = (seed: number): (() => number) => {
  const state = { value: seed };

  return () => {
    state.value = (state.value * 48271) % 2147483647;

    return state.value / 2147483647;
  };
};

const blockTexts = (document: DocSnapshot): Map<string, string> =>
  new Map((document.toOutput().blocks as Array<{ id: string }>).map(block => [block.id, JSON.stringify(block)]));

/** What the engine holds for a state, counted from nothing: the document, and each step's blocks and Markdown that the state next to it has not. */
const countOf = ({ document, past, future }: NonNullable<ReturnType<typeof keptDocument>>): number => {
  const beside = (steps: typeof past): number => steps.filter(step => step !== 'other').reduce((sum, step, index, all) => {
    const neighbor = all[index + 1] ?? document;

    return [...blockTexts(step)].filter(([id]) => step.get(id) !== neighbor.get(id)).reduce((total, [, text]) => total + text.length, sum + step.markdownSize(neighbor));
  }, 0);

  return JSON.stringify(document.toOutput()).length + document.markdownSize() + beside(past) + beside(future);
};

const stateAt = (key: string): NonNullable<ReturnType<typeof keptDocument>> => {
  const state = keptDocument(key);

  if (state === undefined) {
    throw new Error(`The engine does not hold ${key}.`);
  }

  return state;
};

describe('the size of what an engine keeps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const start = { blocks: Array.from({ length: 6 }, (_, index) => paragraph(`s${index}`, `start ${index}`)) };

  it.each([[1, 60], [2, 60], [3, 60], [4, 60], [5, 160]])('is a fresh count after every step of random chain %i', async (seed, steps) => {
    const random = numbersFrom(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
    const next = (key: string, step: number): Batch => {
      const ids = [...blockTexts(stateAt(key).document).keys()];
      const text = 'x'.repeat(Math.floor(random() * 400));
      const kinds: Array<() => Batch> = [
        () => one('block.insert', { id: `n${step}`, type: 'paragraph', data: { text: [{ text }] } }),
        () => one('text.insert', { id: pick(ids), at: 0, text: `${text}.` }),
        () => one('block.delete', { id: pick(ids) }),
        () => one('history.undo'), () => one('history.undo'), () => one('history.undo'),
        () => one('history.redo'), () => one('history.redo'),
        () => one('markdown.export'),
      ];

      return ids.length < 3 ? kinds[0]() : pick(kinds)();
    };
    // The steps the chain starts with come from another engine.
    const before = await call('agentExecute', { document: start, history: {}, batch: one('text.insert', { id: 's0', at: 0, text: 'one ' }) });
    const earlier = await call('agentExecute', { document: before.document, history: before.history, batch: one('text.insert', { id: 's1', at: 0, text: 'two ' }) });
    const name = (at: number): string => `chain ${seed} ${at}`;
    const counts: Array<[number, number]> = [];

    await call('agentKeepDocument', { documentKey: name(0), document: earlier.document, history: earlier.history });
    await Array.from({ length: steps }).reduce<Promise<number>>(async (last, _, step) => {
      const at = await last;
      const answer = await call('agentExecute', { documentKey: name(at), nextDocumentKey: name(at + 1), batch: next(name(at), step) });

      const now = answer.unchanged === true ? at : at + 1;
      const state = stateAt(name(now));

      // Until the first write, the length of the call stands for the size.
      if (now > 0) {
        counts.push([keptSize(state), countOf(state)]);
      }

      return now;
    }, Promise.resolve(0));

    expect(counts.length).toBeGreaterThan(steps / 3);
    expect(counts.map(([size]) => size)).toEqual(counts.map(([, count]) => count));
  });

  it('is that of the document a room replayed', async () => {
    const grown = [...start.blocks, paragraph('big', 'b'.repeat(5000))];
    const room = { mcp: { mode: 'live', write: true } };

    await call('agentKeepDocument', { ...room, documentKey: 'room 0', document: start });
    const { revision } = await call('mcpRead', { ...room, documentKey: 'room 0', view: {} });
    const replay = { changed: [paragraph('big', 'b'.repeat(5000))], removed: [], root: grown.map(({ id }) => id) };
    const undone = await call('agentExecute', { ...room, documentKey: 'room 0', nextDocumentKey: 'room 1', revision, batch: one('history.undo'), replay });

    expect(undone).toMatchObject({ kept: true });
    expect(keptSize(stateAt('room 1'))).toBe(countOf(stateAt('room 1')));
  });

  it('is that of the document alone in a room, which holds the steps itself', async () => {
    const room = { mcp: { mode: 'live', write: true } };

    await call('agentExecute', { ...room, documentKey: 'alone 0', nextDocumentKey: 'alone 1', document: start, batch: one('text.insert', { id: 's0', at: 0, text: 'one ' }) });

    expect(stateAt('alone 1')).toMatchObject({ past: [], future: [] });
    expect(keptSize(stateAt('alone 1'))).toBe(countOf(stateAt('alone 1')));
  });

  it('drops the oldest documents once a replay grows past the limit', async () => {
    const room = { mcp: { mode: 'live', write: true } };
    const text = 'b'.repeat(KEPT_DOCUMENT_LIMITS.size);

    await call('agentKeepDocument', { documentKey: 'other', document: start });
    await call('agentKeepDocument', { ...room, documentKey: 'large 0', document: start });
    const { revision } = await call('mcpRead', { ...room, documentKey: 'large 0', view: {} });
    const replay = { changed: [paragraph('big', text)], removed: [], root: [...start.blocks.map(({ id }) => id), 'big'] };

    await call('agentExecute', { ...room, documentKey: 'large 0', nextDocumentKey: 'large 1', revision, batch: one('history.undo'), replay });

    expect(keptDocument('other')).toBeUndefined();
    expect(keptDocument('large 1')).toBeDefined();
  });

  describe('with the Markdown it keeps', () => {
    const exported = async (key: string): Promise<string> => {
      const { result } = await call('agentExecute', { documentKey: key, nextDocumentKey: `${key} next`, batch: one('markdown.export') });

      return JSON.stringify(result);
    };

    it('counts an export, and what a step holds of it after a write', async () => {
      await call('agentExecute', { documentKey: 'md 0', nextDocumentKey: 'md 1', document: start, history: {}, batch: one('text.insert', { id: 's0', at: 0, text: 'one ' }) });
      const before = keptSize(stateAt('md 1'));

      await exported('md 1');
      const [{ document }, after] = [stateAt('md 1'), keptSize(stateAt('md 1'))];

      expect(document.markdownSize()).toBeGreaterThan(start.blocks.length * 'start 0'.length);
      expect(after - before).toBe(document.markdownSize());

      await call('agentExecute', { documentKey: 'md 1', nextDocumentKey: 'md 2', batch: one('text.insert', { id: 's0', at: 0, text: 'two ' }) });
      const written = stateAt('md 2');

      expect(written.document.markdownSize()).toBe(0);
      expect(document.markdownSize(written.document)).toBe(document.markdownSize());
      expect(keptSize(written)).toBe(countOf(written));
    });

    it('counts for a step only the Markdown that the document no longer shares', async () => {
      const long = { blocks: Array.from({ length: 300 }, (_, index) => paragraph(`s${index}`, `start ${index}`)) };

      await call('agentKeepDocument', { documentKey: 'long 0', document: long });
      await exported('long 0');
      const { document } = stateAt('long 0');

      await call('agentExecute', { documentKey: 'long 0', nextDocumentKey: 'long 1', batch: one('text.insert', { id: 's0', at: 0, text: 'one ' }) });
      const next = stateAt('long 1').document;

      expect(document.markdownSize(next)).toBeGreaterThan(0);
      expect(document.markdownSize(next)).toBe(document.markdownSize() - next.markdownSize());
      expect(next.markdownSize()).toBeGreaterThan(document.markdownSize() / 2);
    });

    it('drops the oldest documents once an export passes the limit', async () => {
      const large = { blocks: [paragraph('big', 'b'.repeat(KEPT_DOCUMENT_LIMITS.size * 0.6))] };

      await call('agentKeepDocument', { documentKey: 'small', document: start });
      await call('agentKeepDocument', { documentKey: 'exported', document: large });
      expect(keptDocument('small')).toBeDefined();
      expect(keptDocument('exported')).toBeDefined();
      await exported('exported');

      expect(keptDocument('small')).toBeUndefined();
      expect(keptDocument('exported')).toBeDefined();
    });
  });

  it('follows the edits of other people in a room', async () => {
    const live = { mcp: { mode: 'live', write: true }, revision: { now: 'l1', afterWrite: 'l2' }, view: { detail: 'outline' } };
    const root = start.blocks.map(({ id }) => id);
    const edit = async (from: string, key: string, text: string): Promise<number> => {
      await call('mcpRead', { ...live, documentKey: key, documentFrom: from, documentChange: { changed: [paragraph('s2', text)], removed: [], root, page: {} } });

      return stateAt(key).size;
    };

    await call('mcpRead', { ...live, documentKey: 'peer0', document: start });
    const { size } = stateAt('peer0');

    expect(await edit('peer0', 'peer1', 'x'.repeat(5007))).toBe(size + 5000);
    expect(await edit('peer1', 'peer2', 'start 2')).toBe(size);
  });

  describe('of a room after an edit', () => {
    const room = { mcp: { mode: 'live', write: true }, revision: { now: 'l1', afterWrite: 'l2' } };
    const large = (name: string): Answer[] => [paragraph('big', name.repeat(KEPT_DOCUMENT_LIMITS.size / 4)), paragraph('small', name)];
    const edits: Record<string, (from: string, key: string, blocks: Answer[]) => Promise<Answer>> = {
      'another person made': (documentFrom, documentKey, blocks) => call('mcpRead', {
        ...room, documentFrom, documentKey, view: { limit: 1 },
        documentChange: { changed: [paragraph('small', 'edited')], removed: [], root: blocks.map(({ id }) => id), page: {} },
      }),
      'the agent made': (documentKey, nextDocumentKey) =>
        call('agentExecute', { ...room, documentKey, nextDocumentKey, batch: one('text.insert', { id: 'small', at: 0, text: 'edited ' }) }),
    };
    const open = async (name: string, edit: string): Promise<void> => {
      const blocks = large(name);

      await call('mcpRead', { ...room, documentKey: `${edit} ${name}0`, document: { blocks }, view: { limit: 1 } });
      await edits[edit](`${edit} ${name}0`, `${edit} ${name}1`, blocks);
    };

    it.each(Object.keys(edits))('that %s counts only what the state before it has not', async (edit) => {
      await open('a', edit);
      await open('b', edit);
      await open('c', edit);

      // Three rooms of a quarter of the limit each.
      expect(['a', 'b', 'c'].map(name => keptDocument(`${edit} ${name}1`) !== undefined)).toEqual([true, true, true]);
    });

    it.each(Object.keys(edits))('that %s counts all of it once the state before it is gone', async (edit) => {
      await open('d', edit);
      // Asked for: the state before it goes.
      expect(keptDocument(`${edit} d1`)).toBeDefined();
      await open('e', edit);
      await open('f', edit);
      await open('g', edit);

      expect(keptDocument(`${edit} d1`)).toBeUndefined();
      expect(keptDocument(`${edit} g1`)).toBeDefined();
    });

    it.each(Object.keys(edits))('that %s counts all of it when the state before it is loaded anew', async (edit) => {
      await open('h', edit);
      // The same name again, sharing nothing with what was made from the first.
      await call('mcpRead', { ...room, documentKey: `${edit} h0`, document: { blocks: large('h') }, view: { limit: 1 } });
      await open('i', edit);
      await open('j', edit);

      expect(keptDocument(`${edit} h1`)).toBeUndefined();
    });
  });
});
