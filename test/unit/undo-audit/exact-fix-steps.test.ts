import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import { act, render as renderReact } from '@testing-library/react';
import { h } from 'vue';
import { mount as mountVue } from '@vue/test-utils';

import type { OutputBlockData, OutputData } from '../../../types';
import { createReactBlock, type ReactBlockRenderProps } from '../../../packages/react/src/createReactBlock';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY as REACT_REGISTRY_KEY,
  createBlockPortalRegistry as createReactRegistry,
} from '../../../packages/react/src/block-portal-registry';
import { BlockPortalHost as ReactPortalHost } from '../../../packages/react/src/BlockPortalHost';
import { createVueBlock } from '../../../packages/vue/src/createVueBlock';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY as VUE_REGISTRY_KEY,
  createBlockPortalRegistry as createVueRegistry,
} from '../../../packages/vue/src/block-portal-registry';
import { BlockPortalHost as VuePortalHost } from '../../../packages/vue/src/BlockPortalHost';
import { ALL_TOOLS, bootExact, P, settle, sleep, snapshot, type Booted, type Snapshot } from './helpers/exactness';

/**
 * Step boundaries for host writes that skipped the gesture start: clear,
 * marks, a block's own change from a timer, an async update inside an
 * untracked scope, and an agent batch that was rolled back.
 */

type AnyFn = (...args: unknown[]) => unknown;

interface Command { name: string; args: Record<string, unknown> }
interface AgentTurnLike {
  execute: (batch: { commands: Command[] }) => Promise<{ ok: boolean; [k: string]: unknown }>;
  end: () => void;
}
interface MarkSpecLike { tag: string; aliasTags?: string[] }
interface Rich {
  blocks: Record<string, AnyFn>;
  marks: { apply: (spec: MarkSpecLike, state?: unknown, range?: Range) => HTMLElement[] };
  agent: { begin: (options: { agent: { id: string; name: string } }) => AgentTurnLike };
  save: () => Promise<OutputData>;
}
interface CardData { count: number }

const rich = (b: Booted): Rich => b.editor as unknown as Rich;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> => await rich(b).blocks[method](...args);
const snap = (b: Booted): Promise<Snapshot> => snapshot(b.editor, b.root);
const undo = async (b: Booted): Promise<void> => {
  b.editor.history.undo();
  await settle();
};
const redo = async (b: Booted): Promise<void> => {
  b.editor.history.redo();
  await settle();
};
const nextTask = (): Promise<void> => sleep(0);

const expectSame = (actual: Snapshot, expected: Snapshot, when: string): void => {
  expect(actual.saved, `${when}: saved`).toEqual(expected.saved);
  expect(actual.model, `${when}: model`).toEqual(expected.model);
  expect(actual.dom, `${when}: dom`).toEqual(expected.dom);
};

const withId = (entries: unknown[], id: string): unknown =>
  entries.find(entry => (entry as { id?: string }).id === id);

const plain = (value: unknown): string => {
  if (Array.isArray(value)) {
    return value.map(run => plain((run as { text?: unknown }).text)).join('');
  }

  return typeof value === 'string' ? value : '';
};

const textIn = (blocks: unknown[], id: string): string =>
  plain((blocks as Array<{ id: string; data: { text?: unknown } }>).find(x => x.id === id)?.data.text);

const savedText = async (b: Booted, id: string): Promise<string> => textIn((await rich(b).save()).blocks, id);

const textNodeOf = (b: Booted, id: string): Text => {
  const editable = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);
  const node = document.createTreeWalker(editable ?? document.body, NodeFilter.SHOW_TEXT).nextNode();

  if (!(node instanceof Text)) {
    throw new Error(`no text in ${id}`);
  }

  return node;
};

const rangeOver = (b: Booted, id: string, start: number, end: number): Range => {
  const range = document.createRange();
  const node = textNodeOf(b, id);

  range.setStart(node, start);
  range.setEnd(node, end);

  return range;
};

const TOP: OutputBlockData[] = [P('c1', 'first'), P('c2', 'second'), P('out', 'outside')];
// The kids sit in cell (0,0) of a 2x2 table.
const TABLE_CELL: OutputBlockData[] = [
  P('before', 'before'),
  {
    id: 'tbl',
    type: 'table',
    data: {
      withHeadings: false,
      withHeadingColumn: false,
      content: [
        [{ blocks: ['a', 'b'], id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ],
    },
    content: ['a', 'b', 'c01', 'c10', 'c11'],
  },
  P('a', 'Alpha', 'tbl'),
  P('b', 'Beta', 'tbl'),
  P('c01', 'B1', 'tbl'),
  P('c10', 'A2', 'tbl'),
  P('c11', 'B2', 'tbl'),
  P('out', 'outside'),
];

const BOLD = { tag: 'b', aliasTags: ['strong'] };

const cardBlocks: OutputBlockData[] = [P('c1', 'first'), { id: 'k1', type: 'card', data: { count: 0 } }, P('out', 'outside')];

// Each case boots a full editor and walks undo and redo; under a loaded CI runner that tops 5 s.
describe('undo step boundaries for host writes', { timeout: 20_000 }, () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[], config: Record<string, unknown> = {}): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks), config);

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('CORE-36 blocks.clear() right after an update opens its own step', async () => {
    const b = await boot([P('a', 'a'), P('out', 'out')]);

    await call(b, 'update', 'a', { text: 'edited' });
    const middle = await snap(b);

    await call(b, 'clear');
    await settle();
    await undo(b);

    expect(await snap(b)).toEqual(middle);
  });

  it('API-37 clear right after an update undoes only the clear', async () => {
    const b = await boot(TOP);

    await call(b, 'update', 'c1', { text: 'edited' });
    await nextTask();
    await call(b, 'clear');
    await settle();
    await undo(b);

    expect(await savedText(b, 'c1'), 'one undo also reverted the update before the clear').toBe('edited');
    expect((await rich(b).save()).blocks.map(block => block.id)).toEqual(['c1', 'c2', 'out']);
  });

  it('API-57 marks.apply right after an update undoes only the mark', async () => {
    const b = await boot(TOP);

    await call(b, 'update', 'c2', { text: 'changed' });
    await nextTask();
    rich(b).marks.apply(BOLD, undefined, rangeOver(b, 'c1', 0, 3));
    await settle();
    await undo(b);

    expect(await savedText(b, 'c2'), 'one undo also reverted the update before the mark').toBe('changed');
    expect(JSON.stringify((await rich(b).save()).blocks.find(x => x.id === 'c1')?.data)).not.toMatch(/bold|<b>/);
  });

  const untrackedCases: Array<[string, OutputBlockData[]]> = [
    ['top', [P('a', 'Alpha'), P('b', 'Beta'), P('out', 'outside')]],
    ['table-cell', TABLE_CELL],
  ];

  for (const [ctx, blocks] of untrackedCases) {
    it(`CORE-71 transactWithoutCapture write is not an undo step (${ctx})`, async () => {
      const b = await boot(blocks);
      const before = await snap(b);

      rich(b).blocks.transactWithoutCapture(() => {
        void call(b, 'update', 'a', { text: 'fix' });
      });
      await settle();
      const after = await snap(b);

      expect(after.saved).not.toEqual(before.saved);
      expect(textIn(after.saved, 'a')).toBe('fix');
      expect(b.editor.history.canUndo(), 'an untracked repair became an undo step').toBe(false);
    });
  }

  it('API-71 a batch that fails midway is rolled back and leaves no redo', async () => {
    const b = await boot(TOP);
    const s0 = await snap(b);

    await call(b, 'update', 'c2', { text: 'human' });
    await settle();
    const edited = await snap(b);
    const manager = (b.editor.module as unknown as { blockManager: { update: AnyFn } }).blockManager;
    const seen = { inserted: false };
    // Fault injection: the second command fails after the first one really wrote.
    const update = vi.spyOn(manager, 'update').mockImplementation(async () => {
      seen.inserted = b.editor.module.yjsManager.toJSON().some(block => block.id === 'n1');
      throw new Error('The fixture refuses this write.');
    });
    const turn = rich(b).agent.begin({ agent: { id: 'bot', name: 'Bot' } });
    const result = await turn.execute({ commands: [
      { name: 'block.insert', args: { id: 'n1', type: 'paragraph', parentId: null, position: 'end', data: { text: 'agent n1' } } },
      { name: 'block.update', args: { id: 'c1', data: { text: 'Refused' } } },
    ] });

    turn.end();
    update.mockRestore();
    await settle();
    expect(result.ok, 'the update must fail').toBe(false);
    expect(seen.inserted, 'the insert landed before the failure').toBe(true);
    expectSame(await snap(b), edited, 'after the failed batch');
    expect(b.editor.history.canRedo(), 'the rolled-back batch is left as a redo step').toBe(false);

    await undo(b);
    expectSame(await snap(b), s0, 'undo of the earlier edit');
    expect(b.editor.history.canUndo()).toBe(false);
    await redo(b);
    expectSame(await snap(b), edited, 'redo of the earlier edit');
  });

  it('a batch that moves a block and then fails leaves no redo', async () => {
    const b = await boot(TOP);

    await call(b, 'update', 'c2', { text: 'human' });
    await settle();
    const edited = await snap(b);
    const manager = (b.editor.module as unknown as { blockManager: { update: AnyFn } }).blockManager;
    const update = vi.spyOn(manager, 'update').mockImplementation(async () => {
      throw new Error('The fixture refuses this write.');
    });
    const turn = rich(b).agent.begin({ agent: { id: 'bot', name: 'Bot' } });
    const result = await turn.execute({ commands: [
      { name: 'block.move', args: { id: 'c1', position: 'end' } },
      { name: 'block.update', args: { id: 'c2', data: { text: 'Refused' } } },
    ] });

    turn.end();
    update.mockRestore();
    await settle();
    expect(result.ok, 'the update must fail').toBe(false);
    expectSame(await snap(b), edited, 'after the failed batch');
    expect(b.editor.history.canRedo(), 'the rolled-back batch is left as a redo step').toBe(false);
  });

  describe('a framework block commit', () => {
    const commits = new Map<string, (patch: Partial<CardData>) => void>();
    const ReactCard = createReactBlock<CardData>({
      type: 'card',
      propSchema: { count: { default: 0 } },
      component: ({ data, commit, block }: ReactBlockRenderProps<CardData>): ReactElement => {
        commits.set(block.id, commit);

        return createElement('button', { type: 'button', onClick: () => commit({ count: data.count + 1 }) }, `count ${data.count}`);
      },
    });
    const vueCommits = new Map<string, (patch: Partial<CardData>) => void>();
    const VueCard = createVueBlock<CardData>({
      type: 'card',
      propSchema: { count: { default: 0 } },
      setup({ data, commit, block }) {
        vueCommits.set(block.id, commit);

        return () => h('button', { type: 'button', onClick: () => commit({ count: data.value.count + 1 }) }, `count ${data.value.count}`);
      },
    });

    const bootReact = async (): Promise<Booted> => {
      const registry = createReactRegistry();
      const host = renderReact(createElement(ReactPortalHost, { registry }));
      const inner = await bootExact(structuredClone(cardBlocks), { tools: { ...ALL_TOOLS, card: { class: ReactCard, config: { [REACT_REGISTRY_KEY]: registry } } } });

      await act(async () => {
        await settle();
      });
      booted = { ...inner, destroy: async () => {
        await inner.destroy();
        host.unmount();
      } };

      return booted;
    };

    const bootVue = async (): Promise<Booted> => {
      const registry = createVueRegistry();
      const host = mountVue(VuePortalHost, { props: { registry } });
      const inner = await bootExact(structuredClone(cardBlocks), { tools: { ...ALL_TOOLS, card: { class: VueCard, config: { [VUE_REGISTRY_KEY]: registry } } } });

      await settle();
      booted = { ...inner, destroy: async () => {
        await inner.destroy();
        host.unmount();
      } };

      return booted;
    };

    const cardButton = (b: Booted): HTMLElement => {
      const button = b.root.querySelector<HTMLElement>('[data-blok-id="k1"] button');

      if (button === null) {
        throw new Error('the card did not render');
      }

      return button;
    };

    it('a React click commit is still one step with nothing else', async () => {
      const b = await bootReact();
      const before = await snap(b);

      await act(async () => {
        cardButton(b).click();
      });
      await settle();
      expect(withId((await snap(b)).saved, 'k1')).toMatchObject({ data: { count: 1 } });
      await undo(b);
      expectSame(await snap(b), before, 'undo of the click');
    });

    it('API-87 a React commit from a timer right after an API update undoes alone', async () => {
      const b = await bootReact();

      await call(b, 'update', 'c1', { text: 'api edit' });
      await nextTask();
      const updated = await snap(b);

      await act(async () => {
        await new Promise<void>(resolve => {
          setTimeout(() => {
            commits.get('k1')?.({ count: 5 });
            resolve();
          }, 50);
        });
      });
      await settle();

      expect(withId((await snap(b)).saved, 'k1')).toMatchObject({ data: { count: 5 } });
      await undo(b);
      expectSame(await snap(b), updated, 'one undo takes back only the commit');
    });

    it('API-88 a Vue commit from a timer right after an API update undoes alone', async () => {
      const b = await bootVue();

      await call(b, 'update', 'c1', { text: 'api edit' });
      await nextTask();
      const updated = await snap(b);

      await new Promise<void>(resolve => {
        setTimeout(() => {
          vueCommits.get('k1')?.({ count: 5 });
          resolve();
        }, 50);
      });
      await settle();

      expect(withId((await snap(b)).saved, 'k1')).toMatchObject({ data: { count: 5 } });
      await undo(b);
      expectSame(await snap(b), updated, 'one undo takes back only the commit');
    });
  });
});
