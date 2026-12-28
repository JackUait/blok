// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DocSnapshot } from '../../../src/shared/agent/snapshot';
import { KEPT_DOCUMENT_LIMITS, keptDocument } from '../../../src/view/kept-documents';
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

/** What the engine holds for a state, counted from nothing: the document, and each step's blocks that the state next to it has not. */
const countOf = ({ document, past, future }: NonNullable<ReturnType<typeof keptDocument>>): number => {
  const beside = (steps: typeof past): number => steps.filter(step => step !== 'other').reduce((sum, step, index, all) => {
    const neighbor = all[index + 1] ?? document;

    return [...blockTexts(step)].filter(([id]) => step.get(id) !== neighbor.get(id)).reduce((total, [, text]) => total + text.length, sum);
  }, 0);

  return JSON.stringify(document.toOutput()).length + beside(past) + beside(future);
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

      if (answer.unchanged === true) {
        return at;
      }
      const state = stateAt(name(at + 1));

      counts.push([state.size, countOf(state)]);

      return at + 1;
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
    expect(stateAt('room 1').size).toBe(countOf(stateAt('room 1')));
  });

  it('is that of the document alone in a room, which holds the steps itself', async () => {
    const room = { mcp: { mode: 'live', write: true } };

    await call('agentExecute', { ...room, documentKey: 'alone 0', nextDocumentKey: 'alone 1', document: start, batch: one('text.insert', { id: 's0', at: 0, text: 'one ' }) });

    expect(stateAt('alone 1')).toMatchObject({ past: [], future: [] });
    expect(stateAt('alone 1').size).toBe(countOf(stateAt('alone 1')));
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
});
