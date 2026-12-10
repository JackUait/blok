import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, P, type Booted } from './helpers/exactness';

/**
 * Agent commands must undo to the exact previous document: an inserted tree
 * keeps its tunes through redo, and a key deleted with null comes back.
 */

interface AgentTurnLike {
  execute: (batch: { commands: Array<{ name: string; args: Record<string, unknown> }> }) => Promise<{ ok: boolean; [k: string]: unknown }>;
  end: () => void;
}

interface WithAgent {
  agent: { begin: (options: { agent: { id: string; name: string } }) => AgentTurnLike };
}

interface Context {
  name: string;
  container: string;
  blocks: OutputBlockData[];
}

const kids = (parent?: string): OutputBlockData[] => [P('c1', 'first', parent), P('c2', 'second', parent)];
const OUT = P('out', 'outside');

const COLUMN: Context = {
  name: 'column',
  container: 'box',
  blocks: [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1', 'c2'] },
    ...kids('box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    OUT,
  ],
};
const TAB: Context = {
  name: 'tab',
  container: 'box',
  blocks: [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
    { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['c1', 'c2'] },
    ...kids('box'),
    { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
    P('y', 'beta body', 'tab2'),
    OUT,
  ],
};

/** A host block tune that stores data, so tune writes can be undone. */
class MarkTune {
  public static isTune = true;
  private readonly data: { on: boolean };

  constructor({ data }: { data?: { on: boolean } }) {
    this.data = data ?? { on: false };
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): { on: boolean } {
    return this.data;
  }
}

const TUNE_CONFIG = { tools: { ...ALL_TOOLS, mark: MarkTune }, tunes: ['mark'] };

const agentRun = async (b: Booted, commands: Array<{ name: string; args: Record<string, unknown> }>): Promise<void> => {
  const turn = (b.editor as unknown as WithAgent).agent.begin({ agent: { id: 'bot', name: 'Bot' } });
  const result = await turn.execute({ commands });

  turn.end();
  expect(result.ok, `agent refused: ${JSON.stringify(result)}`).toBe(true);
};

describe('agent commands: undo exactness', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const ctx of [COLUMN, TAB]) {
    it(`agent insert tree with tunes keeps them through redo (${ctx.name})`, async () => {
      booted = await bootExact(structuredClone(ctx.blocks), TUNE_CONFIG);
      const b = booted;

      await expectExactUndo(b, () => agentRun(b, [
        {
          name: 'block.insert',
          args: {
            id: 'n1',
            type: 'toggle',
            parentId: ctx.container,
            position: 'end',
            data: { text: 'agent toggle' },
            tunes: { mark: { on: true } },
            children: [{ id: 'n2', type: 'paragraph', data: { text: 'kid' }, tunes: { mark: { on: true } } }],
          },
        },
      ]));
    });
  }

  it('agent block.update with null keys: undo restores them', async () => {
    booted = await bootExact([
      { id: 'c1', type: 'callout', data: { emoji: '💡', textColor: 'red', backgroundColor: null } },
      P('c2', 'second'),
      OUT,
    ]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => agentRun(b, [{ name: 'block.update', args: { id: 'c1', data: { emoji: null, textColor: null } } }]));

    // The tool puts the deleted key back as null; that write must have landed.
    expect(after.model.blocks.find(block => (block as { id?: string }).id === 'c1')).toMatchObject({ data: { textColor: null } });
  });
});
