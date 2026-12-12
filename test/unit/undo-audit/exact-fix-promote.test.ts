import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, type Booted } from './helpers/exactness';

type Fn = (...args: unknown[]) => unknown;

interface AgentTurn {
  execute: (batch: { commands: Array<{ name: string; args: Record<string, unknown> }> }) => Promise<{ ok: boolean }>;
  end: () => void;
}

const api = (b: Booted): Record<string, Fn> => b.editor.blocks as unknown as Record<string, Fn>;
const indexOf = (b: Booted, id: string): number => api(b).getBlockIndex(id) as number;

const toggle = (id: string, content: string[], parent?: string): OutputBlockData =>
  ({ id, type: 'toggle', data: { text: `T ${id}`, isOpen: true }, content, ...(parent === undefined ? {} : { parent }) });
const callout = (id: string, content: string[], parent?: string): OutputBlockData =>
  ({ id, type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content, ...(parent === undefined ? {} : { parent }) });

describe('deleting a container undoes and redoes exactly', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  const cases: Array<[string, OutputBlockData[]]> = [
    ['top toggle', [toggle('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
    ['top callout', [callout('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
    ['top paragraph with children', [{ ...P('box', 'parent'), content: ['c1', 'c2'] }, P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
    ['inside a toggle', [toggle('outer', ['box']), toggle('box', ['c1', 'c2'], 'outer'), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
    ['inside a callout', [callout('outer', ['box']), toggle('box', ['c1', 'c2'], 'outer'), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
  ];

  for (const [name, blocks] of cases) {
    it(`blocks.delete: ${name}`, async () => {
      booted = await bootExact(blocks);
      const b = booted;

      const { after } = await expectExactUndo(b, () => (api(b).delete(indexOf(b, 'box')) as Promise<unknown>).then(() => undefined));
      const kept = (after.saved as Array<{ id: string }>).map(block => block.id);

      // A toggle or callout takes its children; a paragraph promotes them.
      expect(kept.includes('c1')).toBe(name === 'top paragraph with children');
      expect(kept).not.toContain('box');
    });
  }

  for (const [name, box] of [['toggle', toggle('box', ['c1', 'c2'])], ['callout', callout('box', ['c1', 'c2'])]] as const) {
    it(`agent block.delete: ${name}`, async () => {
      booted = await bootExact([box, P('c1', 'first', 'box'), P('c2', 'second', 'box'), P('out', 'outside')]);
      const b = booted;

      const { after } = await expectExactUndo(b, async () => {
        const turn = (b.editor as unknown as { agent: { begin: (o: { agent: { id: string; name: string } }) => AgentTurn } })
          .agent.begin({ agent: { id: 'bot', name: 'Bot' } });
        const result = await turn.execute({ commands: [{ name: 'block.delete', args: { id: 'box' } }] });

        turn.end();
        expect(result.ok, `agent refused: ${JSON.stringify(result)}`).toBe(true);
      });

      expect((after.saved as Array<{ id: string }>).map(block => block.id)).toEqual(['out']);
    });
  }
});
