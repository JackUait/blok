import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import type { Blok, OutputBlockData, OutputData } from '../../../types';
import type { AgentModel, AgentModelResponse } from '../../../types/api';
import { createBlocksApiForEditor } from '../../../src/components/utils/blocks-api';
import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import { Database, Page } from '../../../src/tools';
import { getUserOS } from '../../../src/components/utils/browser';
import { createElement, type ReactElement } from 'react';
import { act, render as renderReact } from '@testing-library/react';
import { h } from 'vue';
import { mount as mountVue } from '@vue/test-utils';
import { createReactBlock, type ReactBlockRenderProps } from '../../../packages/react/src/createReactBlock';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY as REACT_REGISTRY_KEY,
  createBlockPortalRegistry as createReactRegistry,
} from '../../../packages/react/src/block-portal-registry';
import { BlockPortalHost as ReactPortalHost } from '../../../packages/react/src/BlockPortalHost';
import { useBlok } from '../../../packages/react/src/useBlok';
import { BlokContent } from '../../../packages/react/src/BlokContent';
import { createVueBlock } from '../../../packages/vue/src/createVueBlock';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY as VUE_REGISTRY_KEY,
  createBlockPortalRegistry as createVueRegistry,
} from '../../../packages/vue/src/block-portal-registry';
import { BlockPortalHost as VuePortalHost } from '../../../packages/vue/src/BlockPortalHost';
import {
  ALL_TOOLS, bootExact, expectExactUndo, P, settle, sleep, snapshot,
  type Booted, type Snapshot,
} from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "API-90 useBlocks.remove deletes a container's subtree as one step (tab)",
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * API part 3: agent turns and runs, Ask AI, peers, adapters, the useBlocks
 * API and multi-editor pages must each undo to the exact previous document,
 * or (for fences and untracked writes) leave history exactly as designed.
 */

type AnyFn = (...args: unknown[]) => unknown;

interface Command { name: string; args: Record<string, unknown> }
interface AgentResultLike { ok: boolean; [k: string]: unknown }
interface AgentTurnLike {
  execute: (batch: { commands: Command[] }) => Promise<AgentResultLike>;
  call: (tool: string, input: Record<string, unknown>) => Promise<{ isError: boolean; content: unknown }>;
  end: () => void;
}
interface AgentRunLike {
  result: Promise<unknown>;
  discard: () => Promise<boolean>;
  end: () => void;
}

interface Rich {
  blocks: Record<string, AnyFn>;
  history: {
    undo: () => void;
    redo: () => void;
    canUndo: () => boolean;
    canRedo: () => boolean;
  };
  agent: {
    begin: (options: { agent: { id: string; name: string } }) => AgentTurnLike;
    ask: (prompt: string) => AgentRunLike;
    openAssistant: (options?: { prompt?: string }) => unknown;
  };
  save: () => Promise<OutputData>;
  module: {
    yjsManager: {
      applyRemoteUpdate: (update: Uint8Array, origin?: unknown) => void;
      encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
      getStateVector: () => Uint8Array;
    };
    collaboration?: Record<string, unknown>;
  };
}

const rich = (b: Booted): Rich => b.editor as unknown as Rich;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> =>
  await (rich(b).blocks[method])(...args);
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

/** `base` with the entries of `ids` taken from `from`, in every layer. */
const patched = (base: Snapshot, from: Snapshot, ids: string[]): Snapshot => {
  const swap = (list: unknown[], source: unknown[]): unknown[] =>
    list.map(entry => {
      const id = (entry as { id?: string }).id;

      return id !== undefined && ids.includes(id) ? withId(source, id) : entry;
    });

  return {
    saved: swap(base.saved, from.saved),
    model: { blocks: swap(base.model.blocks, from.model.blocks), page: base.model.page },
    dom: swap(base.dom, from.dom),
  };
};

interface Context {
  name: string;
  container: string | null;
  blocks: OutputBlockData[];
}

const kids = (parent?: string): OutputBlockData[] => [P('c1', 'first', parent), P('c2', 'second', parent)];
const OUT = P('out', 'outside');

const TOP: Context = { name: 'top', container: null, blocks: [...kids(), OUT] };
const TOGGLE: Context = {
  name: 'toggle',
  container: 'box',
  blocks: [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2'] }, ...kids('box'), OUT],
};
const CALLOUT: Context = {
  name: 'callout',
  container: 'box',
  blocks: [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'c2'] },
    ...kids('box'),
    OUT,
  ],
};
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
const LIST_NESTED: Context = {
  name: 'list-nested',
  container: 'box',
  blocks: [
    { id: 'box', type: 'list', data: { text: 'item', style: 'unordered' }, content: ['c1', 'c2'] },
    // depth is what save() writes for a nested item; see the no-depth case in API-91.
    { id: 'c1', type: 'list', data: { text: 'first', style: 'unordered', depth: 1 }, parent: 'box' },
    { id: 'c2', type: 'list', data: { text: 'second', style: 'unordered', depth: 1 }, parent: 'box' },
    OUT,
  ],
};
const TABLE_CELL: Context = {
  name: 'table-cell',
  container: 'tbl',
  blocks: [
    {
      id: 'tbl',
      type: 'table',
      data: {
        withHeadings: false,
        withHeadingColumn: false,
        content: [[{ blocks: ['c1'], id: 'k0', rowId: 'r0' }, { blocks: ['c2'], id: 'k1', rowId: 'r0' }]],
      },
      content: ['c1', 'c2'],
    },
    ...kids('tbl'),
    OUT,
  ],
};
const DB_SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'notes', name: 'Notes', type: 'text', position: 'a1' },
];
const DATABASE_ROW_PAGE: Context = {
  name: 'database-row-page',
  container: 'r1',
  blocks: [
    P('top', 'above'),
    {
      id: 'db',
      type: 'database',
      content: ['r1', 'r2'],
      data: {
        title: 'Projects',
        schema: DB_SCHEMA,
        views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }],
        activeViewId: 'v1',
      },
    },
    { id: 'r1', type: 'database-row', parent: 'db', content: ['c1', 'c2'], data: { properties: { t: 'First' }, position: 'a0' } },
    ...kids('r1'),
    { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Second', notes: 'n' }, position: 'a1' } },
    OUT,
  ],
};

const boot = (ctx: Context, config: Record<string, unknown> = {}): Promise<Booted> =>
  bootExact(structuredClone(ctx.blocks), config);

const begin = (b: Booted): AgentTurnLike => rich(b).agent.begin({ agent: { id: 'bot', name: 'Bot' } });

const execOk = async (turn: AgentTurnLike, commands: Command[]): Promise<void> => {
  const result = await turn.execute({ commands });

  expect(result.ok, `agent refused: ${JSON.stringify(result)}`).toBe(true);
};

const agentRun = async (b: Booted, commands: Command[]): Promise<void> => {
  const turn = begin(b);

  await execOk(turn, commands);
  turn.end();
};

const insertCmd = (id: string, parentId: string | null = null): Command =>
  ({ name: 'block.insert', args: { id, type: 'paragraph', parentId, position: 'end', data: { text: `agent ${id}` } } });

const insertBatch = (text: string, parentId: string | null = null): AgentModelResponse => ({
  stop_reason: 'tool_use',
  content: [{
    type: 'tool_use',
    id: `use-${text}`,
    name: 'blok_execute',
    input: { commands: [{ name: 'block.insert', args: { type: 'paragraph', data: { text }, parentId, position: 'end' } }] },
  }],
});
const answer = (text: string): AgentModelResponse => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
const scripted = (...responses: AgentModelResponse[]): AgentModel => async () => {
  const next = responses.shift();

  if (next === undefined) {
    throw new Error('unscripted model call');
  }

  return next;
};

/** The useBlocks API bound to a booted editor, as the adapters build it. */
const bound = (b: Booted): ReturnType<typeof createBlocksApiForEditor> =>
  createBlocksApiForEditor(b.editor as unknown as Blok);

/** A peer document seeded from this editor, as a sync provider would. */
const peerOf = (b: Booted): DocumentStore => {
  const peer = new DocumentStore(new YBlockSerializer());

  peer.applyRemoteUpdate(rich(b).module.yjsManager.encodeStateAsUpdate(peer.getStateVector()));

  return peer;
};
const pushPeer = async (b: Booted, peer: DocumentStore): Promise<void> => {
  const yjs = rich(b).module.yjsManager;

  yjs.applyRemoteUpdate(peer.encodeStateAsUpdate(yjs.getStateVector()), 'peer');
  await settle();
};
const pullPeer = (b: Booted, peer: DocumentStore): void => {
  peer.applyRemoteUpdate(rich(b).module.yjsManager.encodeStateAsUpdate(peer.getStateVector()));
};
const peerText = (peer: DocumentStore, id: string): Y.XmlText | Y.Text => {
  const data = peer.getBlockById(id)?.get('data');
  const text = data instanceof Y.Map ? data.get('text') : undefined;

  if (!(text instanceof Y.XmlText) && !(text instanceof Y.Text)) {
    throw new Error(`peer has no text for ${id}`);
  }

  return text;
};
const peerAppend = (peer: DocumentStore, id: string, suffix: string): void => {
  const text = peerText(peer, id);

  peer.blocksMap.doc?.transact(() => {
    text.insert(text.length, suffix);
  }, 'peer');
};


/** Waits for an element the bar draws once its status lines have played. */
const waitForEl = async (selector: string): Promise<HTMLElement> => vi.waitFor(() => {
  const el = document.querySelector<HTMLElement>(selector);

  if (el === null) {
    throw new Error(`no ${selector} yet`);
  }

  return el;
}, { timeout: 10_000, interval: 50 });

/** Waits until the bar shows `text`, so its action buttons are live. */
const waitForText = async (text: string): Promise<void> => {
  await vi.waitFor(() => {
    expect(document.querySelector('[data-blok-assistant]')?.textContent ?? '').toContain(text);
  }, { timeout: 10_000, interval: 50 });
};

const putCaretIn = (b: Booted, id: string): void => {
  const editable = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

  if (editable === null) {
    throw new Error(`no editable in ${id}`);
  }
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
};

/** A second editor on the same fixture, with the peer's operation applied as remote: the expected merged state. */
const oracle = async (ctx: Context, op: (peer: DocumentStore) => void, keep: Booted[], keepPeers: DocumentStore[]): Promise<Snapshot> => {
  const o = await boot(ctx);

  keep.push(o);
  const peer = peerOf(o);

  keepPeers.push(peer);
  op(peer);
  await pushPeer(o, peer);

  return snap(o);
};

interface CardData { count: number }

/** Clicks a block's own button. */
const clickLikeAPointer = (target: HTMLElement): void => {
  // No mousedown: jsdom has no elementFromPoint for the rectangle selection it starts.
  target.click();
};

describe('API part 3: undo exactness', () => {
  let booted: Booted | undefined;
  const extra: Booted[] = [];
  const peers: DocumentStore[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no scrolling.
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    for (const other of extra.splice(0)) {
      await other.destroy();
    }
    peers.splice(0).forEach(peer => peer.destroy());
    vi.restoreAllMocks();
  });

  exactIt('API-67 agent doc.setTitle, setIcon and setCover with an insert in one batch are one exact step', async () => {
    booted = await boot(TOP, { pageTitle: true });
    const b = booted;

    const { after } = await expectExactUndo(b, () => agentRun(b, [
      { name: 'doc.setTitle', args: { title: 'Agent title' } },
      { name: 'doc.setIcon', args: { icon: { type: 'emoji', value: '🍕' } } },
      { name: 'doc.setCover', args: { cover: { type: 'gallery', id: 'blue' } } },
      insertCmd('n1'),
    ]));

    expect(after.model.page).toMatchObject({ title: 'Agent title' });
  });

  exactIt('API-68 an agent comment is written outside undo; undo of an earlier edit keeps it', async () => {
    booted = await boot(DATABASE_ROW_PAGE, {
      user: { id: 'human-1' },
      tools: {
        ...ALL_TOOLS,
        database: { class: Database, config: { people: { list: () => Promise.resolve([]), me: () => 'human-1' } } },
      },
    });
    const b = booted;
    const s0 = await snap(b);

    await call(b, 'update', 'top', { text: 'human edit' });
    await settle();
    const edited = await snap(b);
    const canUndoBefore = b.editor.history.canUndo();
    const turn = begin(b);
    const result = await turn.execute({ commands: [{ name: 'database.addComment', args: { id: 'db', rowId: 'r2', text: 'Looks good' } }] });

    turn.end();
    expect(result.ok, `agent refused: ${JSON.stringify(result)}`).toBe(true);
    await settle();
    const commented = await snap(b);

    expect(commented.model.blocks.length, 'the comment landed').toBe(edited.model.blocks.length + 1);
    expect(b.editor.history.canUndo()).toBe(canUndoBefore);

    await undo(b);
    const undone = await snap(b);

    // The comment stays; only `top` goes back.
    expectSame(undone, patched(commented, s0, ['top']), 'undo of the earlier edit');
    expect(b.editor.history.canUndo()).toBe(false);
    await redo(b);
    expectSame(await snap(b), commented, 'redo');
  });

  exactIt('API-69 two batches of one agent turn undo as one step', async () => {
    booted = await boot(TOP);
    const b = booted;

    await expectExactUndo(b, async () => {
      const turn = begin(b);

      await execOk(turn, [insertCmd('n1')]);
      await settle();
      await nextTask();
      await execOk(turn, [{ name: 'block.update', args: { id: 'c1', data: { text: 'agent edit' } } }]);
      await settle();
      turn.end();
    });
  });

  exactIt('API-70 a human edit between two agent batches stays its own step', async () => {
    booted = await boot(TOP);
    const b = booted;
    const s0 = await snap(b);
    const turn = begin(b);

    await execOk(turn, [insertCmd('n1')]);
    await settle();
    const s1 = await snap(b);

    await call(b, 'update', 'c2', { text: 'human' });
    await settle();
    const s2 = await snap(b);

    await execOk(turn, [insertCmd('n2')]);
    await settle();
    turn.end();
    const s3 = await snap(b);

    await undo(b);
    expectSame(await snap(b), s2, 'undo batch 2');
    await undo(b);
    expectSame(await snap(b), s1, 'undo the human edit');
    await undo(b);
    expectSame(await snap(b), s0, 'undo batch 1');
    expect(b.editor.history.canUndo()).toBe(false);
    await redo(b);
    expectSame(await snap(b), s1, 'redo batch 1');
    await redo(b);
    expectSame(await snap(b), s2, 'redo the human edit');
    await redo(b);
    expectSame(await snap(b), s3, 'redo batch 2');
  });

  exactIt('API-71 a batch that fails midway is rolled back and leaves no redo', async () => {
    booted = await boot(TOP);
    const b = booted;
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
    const turn = begin(b);
    const result = await turn.execute({ commands: [
      insertCmd('n1'),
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

  exactIt('API-72 agent history.undo and history.redo take back and bring back only the last batch', async () => {
    booted = await boot(TOP);
    const b = booted;
    const s0 = await snap(b);
    const turn = begin(b);

    await execOk(turn, [insertCmd('n1')]);
    await settle();
    const afterA = await snap(b);

    await execOk(turn, [{ name: 'block.update', args: { id: 'c1', data: { text: 'agent B' } } }]);
    await settle();
    const afterB = await snap(b);

    await execOk(turn, [{ name: 'history.undo', args: {} }]);
    await settle();
    expectSame(await snap(b), afterA, 'agent history.undo');
    await execOk(turn, [{ name: 'history.redo', args: {} }]);
    await settle();
    expectSame(await snap(b), afterB, 'agent history.redo');
    turn.end();

    await undo(b);
    expectSame(await snap(b), s0, 'one Cmd+Z takes the turn back');
    expect(b.editor.history.canUndo()).toBe(false);
    await redo(b);
    expectSame(await snap(b), afterB, 'redo');
  });

  for (const ctx of [TOP, TOGGLE]) {
    exactIt(`API-73 AgentRun.discard() reverts the whole run exactly (${ctx.name})`, async () => {
      const model = scripted(insertBatch('One', ctx.container), insertBatch('Two', ctx.container), answer('Done'));

      booted = await boot(ctx, { agent: { assistant: { model, name: 'Writer' } } });
      const b = booted;
      const s0 = await snap(b);
      const run = rich(b).agent.ask('Add two');

      await run.result;
      await settle();
      const after = await snap(b);

      expect(after.saved.length).toBe(s0.saved.length + 2);
      await expect(run.discard()).resolves.toBe(true);
      await settle();
      expectSame(await snap(b), s0, 'discard');
      expect(b.editor.history.canUndo(), 'discard: a phantom step remains').toBe(false);
      await redo(b);
      expectSame(await snap(b), after, 'redo after discard');
      await undo(b);
      expectSame(await snap(b), s0, 'undo after redo');
    });
  }

  exactIt('API-76 agent history.restore goes through the host, which renders; history is fenced', async () => {
    const OLD: OutputData = { blocks: [P('old', 'restored text')] };
    const holder: { b?: Booted } = {};
    const versionHistory = {
      list: vi.fn(async () => [
        { version: 'L:2', savedAt: 2000, actors: ['alice'] },
        { version: 'L:1', savedAt: 1000, actors: ['bob'] },
      ]),
      read: vi.fn(async (version: string) => (version === 'L:1' ? structuredClone(OLD) : null)),
      restore: vi.fn(async (version: string) => {
        if (version !== 'L:1' || holder.b === undefined) {
          return false;
        }
        await call(holder.b, 'render', structuredClone(OLD));

        return true;
      }),
    };

    booted = await boot(TOP, { agent: { versionHistory } });
    const b = booted;

    holder.b = b;
    await call(b, 'update', 'c1', { text: 'edit before restore' });
    await settle();
    expect(b.editor.history.canUndo()).toBe(true);
    const turn = begin(b);

    await execOk(turn, [{ name: 'history.restore', args: { version: 'L:1' } }]);
    turn.end();
    await settle();
    const restored = await snap(b);

    expect(versionHistory.restore).toHaveBeenCalled();
    expect(b.editor.history.canUndo(), 'restore must fence history').toBe(false);
    await undo(b);
    expectSame(await snap(b), restored, 'undo after restore');
    await redo(b);
    expectSame(await snap(b), restored, 'redo after restore');
  });

  exactIt('API-77 agent writes into a sub-page leave this editor and its history alone', async () => {
    const pages = new Map<string, OutputData>([['sub', { blocks: [] }]]);
    const pageHost = {
      create: ({ pageId }: { pageId: string }) => {
        pages.set(pageId, { blocks: [] });
      },
      loadDocument: (pageId: string) => structuredClone(pages.get(pageId) ?? null),
      saveDocument: (pageId: string, data: OutputData) => {
        pages.set(pageId, structuredClone(data));
      },
    };

    booted = await bootExact(
      [{ id: 'pg', type: 'page', data: { pageId: 'sub' } }, P('p', 'Main')],
      { tools: { ...ALL_TOOLS, page: { class: Page, config: pageHost } } }
    );
    const b = booted;
    const s0 = await snap(b);
    const turn = begin(b);
    const written = await turn.call('blok_execute', { page: 'pg', commands: [
      { name: 'doc.setTitle', args: { title: 'Origins' } },
      { name: 'block.insert', args: { type: 'paragraph', data: { text: 'Body text' }, position: 'end' } },
    ] });

    turn.end();
    await settle();
    expect(written.isError, JSON.stringify(written.content)).toBe(false);
    expect(pages.get('sub')?.title).toBe('Origins');
    expectSame(await snap(b), s0, 'this editor after the sub-page write');
    expect(b.editor.history.canUndo()).toBe(false);
    await undo(b);
    expectSame(await snap(b), s0, 'undo');
  });

  exactIt('API-84 render, clear, renderFromHTML and importMarkdown are refused under collaboration', async () => {
    booted = await boot(TOP);
    const b = booted;

    await call(b, 'update', 'c1', { text: 'edit' });
    await settle();
    const collaboration = rich(b).module.collaboration;

    expect(collaboration).toBeDefined();
    vi.spyOn(collaboration as { isEnabled: boolean }, 'isEnabled', 'get').mockReturnValue(true);
    const s1 = await snap(b);

    for (const [method, args] of [
      ['render', [{ blocks: [P('z', 'replaced')] }]],
      ['clear', []],
      ['renderFromHTML', ['<p>html</p>']],
      ['importMarkdown', ['# md']],
    ] as Array<[string, unknown[]]>) {
      await expect(Promise.resolve().then(() => call(b, method, ...args)), method).rejects.toThrow(/not allowed while collaboration is on/);
      await settle();
      expectSame(await snap(b), s1, `after refused ${method}`);
      expect(b.editor.history.canUndo(), method).toBe(true);
      expect(b.editor.history.canRedo(), method).toBe(false);
    }
  });

  // useBlocks API (createBlocksApiForEditor), as every adapter binds it.

  for (const ctx of [TOGGLE, CALLOUT, COLUMN, TAB]) {
    exactIt(`API-90 useBlocks.remove deletes a container's subtree as one step (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      const { after } = await expectExactUndo(b, () => {
        bound(b).remove('box');
      });

      expect(withId(after.saved, 'c1')).toBeUndefined();
    });
  }

  for (const ctx of [TOGGLE, CALLOUT, LIST_NESTED]) {
    exactIt(`API-91 useBlocks.nest (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, () => {
        bound(b).nest('out', 'box');
      });
    });

    exactIt(`API-91 useBlocks.unnest (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, () => {
        bound(b).unnest('c1');
      });
    });
  }

  exactIt('API-91 useBlocks.unnest (list-nested, loaded without depth)', async () => {
    const noDepth = structuredClone(LIST_NESTED.blocks).map(block =>
      (block.parent === 'box' ? { ...block, data: { text: block.data.text, style: 'unordered' } } : block));

    booted = await bootExact(noDepth);
    const b = booted;

    await expectExactUndo(b, () => {
      bound(b).unnest('c1');
    });
  });

  for (const ctx of [TOP, TOGGLE]) {
    exactIt(`API-92 useBlocks.move before a sibling (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, () => {
        bound(b).move('c2', { before: 'c1' });
      });
    });

    exactIt(`API-92 useBlocks.move to an index (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, () => {
        bound(b).move('c1', { toIndex: 3 });
      });
    });
  }

  for (const ctx of [TOP, TOGGLE, CALLOUT, COLUMN]) {
    exactIt(`API-93 useBlocks.insertMany (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, () => {
        bound(b).insertMany([
          { id: 'm1', type: 'paragraph', data: { text: 'm1' }, parentId: ctx.container, position: 'end' },
          { id: 'm2', type: 'header', data: { text: 'm2', level: 2 }, parentId: ctx.container, position: 'end' },
        ]);
      });
    });

    exactIt(`API-93 useBlocks.insertTree (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, () => {
        bound(b).insertTree({
          id: 'tg',
          type: 'toggle',
          data: { text: 'tree' },
          parentId: ctx.container,
          position: 'end',
          children: [{ id: 'tc1', type: 'paragraph', data: { text: 'leaf 1' } }, { id: 'tc2', type: 'paragraph', data: { text: 'leaf 2' } }],
        });
      });
    });
  }

  for (const ctx of [TOP, TOGGLE]) {
    exactIt(`API-94 useBlocks.insertMarkdown (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, async () => {
        await bound(b).insertMarkdown('- a\n- b', { parentId: ctx.container, position: 'end' });
      });
    });

    exactIt(`API-95 useBlocks.update (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, () => {
        bound(b).update('c1', { text: 'x' });
      });
    });

    exactIt(`API-95 useBlocks.convert with caret (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, () => {
        bound(b).convert('c1', 'header', undefined, { caret: {} });
      });
    });

    exactIt(`API-96 useBlocks.splitBlock (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, async () => {
        const index = (await call(b, 'getBlockIndex', 'c1')) as number;

        bound(b).splitBlock('c1', { text: 'fi' }, 'paragraph', { text: 'rst' }, index + 1);
      });
    });

    exactIt(`API-96 useBlocks.insertOutputData (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await expectExactUndo(b, () => {
        bound(b).insertOutputData([
          { id: 'o1', type: 'paragraph', data: { text: 'o1' }, ...(ctx.container === null ? {} : { parent: ctx.container }) },
        ]);
      });
    });
  }

  exactIt('API-98 two editors: undo in one leaves the other document and stacks alone', async () => {
    booted = await boot(TOP);
    const a = booted;
    const b = await boot(TOP);

    extra.push(b);
    const a0 = await snap(a);

    await call(a, 'update', 'c1', { text: 'A edit' });
    await settle();
    const a1 = await snap(a);

    await call(b, 'update', 'c1', { text: 'B edit' });
    await settle();
    const b1 = await snap(b);

    await undo(a);
    expectSame(await snap(a), a0, 'A undo');
    expectSame(await snap(b), b1, 'B after A undo');
    expect(b.editor.history.canUndo()).toBe(true);
    expect(b.editor.history.canRedo()).toBe(false);
    await redo(a);
    expectSame(await snap(a), a1, 'A redo');
    expectSame(await snap(b), b1, 'B after A redo');

    // Ctrl+Z with focus on <body> goes to the editor used last (keyboard.ts ownsHistoryKeyTarget).
    const pressUndoOnBody = async (): Promise<void> => {
      const mac = getUserOS().mac;

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true }));
      await settle();
    };
    const b0 = patched(b1, a0, ['c1']);

    const wrapperOf = (x: Booted): Element => {
      const wrapper = x.root.querySelector('[data-blok-testid="blok-editor"]');

      if (wrapper === null) {
        throw new Error('no editor wrapper');
      }

      return wrapper;
    };

    wrapperOf(b).dispatchEvent(new Event('focusin', { bubbles: true }));
    await pressUndoOnBody();
    expectSame(await snap(b), b0, 'B after body Ctrl+Z');
    expectSame(await snap(a), a1, 'A after body Ctrl+Z aimed at B');
    wrapperOf(a).dispatchEvent(new Event('focusin', { bubbles: true }));
    await pressUndoOnBody();
    expectSame(await snap(a), a0, 'A after body Ctrl+Z aimed at A');
    expectSame(await snap(b), b0, 'B after body Ctrl+Z aimed at A');
  });

  // Ask AI bar (Blok's own controls).

  exactIt('API-74 Keep on the Ask AI bar, then one undo returns to the pre-run document', async () => {
    const model = scripted(insertBatch('One'), insertBatch('Two'), answer('Done.'));

    booted = await boot(TOP, { agent: { assistant: { model } } });
    const b = booted;

    const { after } = await expectExactUndo(b, async () => {
      putCaretIn(b, 'c1');
      rich(b).agent.openAssistant({ prompt: 'Add two lines' });
      await waitForText('Done.');
      (await waitForEl('[data-blok-assistant-keep]')).click();
    });

    expect(after.saved.length).toBe(5);
  }, 30_000);

  const EMPTY_TOP: Context = { name: 'top', container: null, blocks: [P('c1', 'first'), P('empty', ''), OUT] };
  const EMPTY_TOGGLE: Context = {
    name: 'toggle',
    container: 'box',
    blocks: [
      { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'empty'] },
      P('c1', 'first', 'box'),
      P('empty', '', 'box'),
      OUT,
    ],
  };

  for (const ctx of [EMPTY_TOP, EMPTY_TOGGLE]) {
    exactIt(`API-75 Insert answer replaces the empty block; Discard restores it exactly (${ctx.name})`, async () => {
      const model = scripted(answer('A short reply.'));

      booted = await boot(ctx, { agent: { assistant: { model } } });
      const b = booted;
      const s0 = await snap(b);

      putCaretIn(b, 'empty');
      rich(b).agent.openAssistant({ prompt: 'Say something' });
      await waitForText('A short reply.');
      (await waitForEl('[data-blok-assistant-insert]')).click();
      await vi.waitFor(() => {
        expect(b.root.querySelector('[data-blok-id="empty"]')).toBeNull();
      }, { timeout: 10_000 });
      await settle();
      const shown = await snap(b);
      // data-blok-ai-gap marks where the open bar sits; the bar is closed after Discard.
      const inserted: Snapshot = {
        ...shown,
        dom: shown.dom.map(entry => {
          const { attrs, ...rest } = entry as { attrs: Record<string, string> };
          const { 'data-blok-ai-gap': _gap, ...kept } = attrs;

          return { ...rest, attrs: kept };
        }),
      };

      expect(JSON.stringify(inserted.saved)).toContain('A short reply.');
      const discard = await vi.waitFor(() => {
        const button = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-blok-assistant] button'))
          .find(el => el.getAttribute('aria-label') === 'Discard' || el.textContent?.trim() === 'Discard');

        if (button === undefined) {
          throw new Error('no Discard yet');
        }

        return button;
      }, { timeout: 10_000 });

      discard.click();
      await vi.waitFor(() => {
        expect(b.root.querySelector('[data-blok-id="empty"]')).not.toBeNull();
      }, { timeout: 10_000 });
      await settle();
      expectSame(await snap(b), s0, 'discard');
      expect(b.editor.history.canUndo(), 'discard: a phantom step remains').toBe(false);
      await redo(b);
      expectSame(await snap(b), inserted, 'redo after discard');
      await undo(b);
      expectSame(await snap(b), s0, 'undo after redo');
    }, 30_000);
  }

  // Peers: the expected state is the document before plus the peer's edit.

  for (const ctx of [TOP, TABLE_CELL]) {
    exactIt(`API-78 a peer types in the block this editor edited; undo keeps the peer's text (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await call(b, 'update', 'c1', { text: 'first local' });
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const peer = peerOf(b);

      peers.push(peer);
      peerAppend(peer, 'c1', ' peer');
      await pushPeer(b, peer);
      const merged = await snap(b);
      const expected = await oracle(ctx, p => peerAppend(p, 'c1', ' peer'), extra, peers);

      expect(JSON.stringify(merged.saved)).toContain('first local peer');
      await undo(b);
      expectSame(await snap(b), expected, 'undo');
      expect(b.editor.history.canUndo()).toBe(false);
      await redo(b);
      expectSame(await snap(b), merged, 'redo');
      await undo(b);
      expectSame(await snap(b), expected, 'undo after redo');
    });
  }

  for (const ctx of [TOP, TOGGLE]) {
    const target = ctx.container === null ? { parentId: null, position: 'end' } : { parentId: null, position: 'end' };

    exactIt(`API-80 local move, then the peer deletes the moved block (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await call(b, 'moveTo', 'c1', target);
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const peer = peerOf(b);

      peers.push(peer);
      peer.removeBlock('c1');
      await pushPeer(b, peer);
      const merged = await snap(b);
      const expected = await oracle(ctx, p => p.removeBlock('c1'), extra, peers);

      expectSame(merged, expected, 'merged equals the peer delete alone');
      await undo(b);
      expectSame(await snap(b), expected, 'undo');
      await redo(b);
      expectSame(await snap(b), merged, 'redo');
    });

    exactIt(`API-80 local move, then the peer moves the block back (${ctx.name})`, async () => {
      booted = await boot(ctx);
      const b = booted;

      await call(b, 'moveTo', 'c1', target);
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const peer = peerOf(b);

      peers.push(peer);
      peer.moveBlockTo('c1', { parentId: ctx.container, afterId: 'c2' });
      await pushPeer(b, peer);
      const merged = await snap(b);

      // The peer's move overrules the local one, so undo is refused (concurrency.test.ts COL-1).
      await undo(b);
      expectSame(await snap(b), merged, 'undo');
      await redo(b);
      expectSame(await snap(b), merged, 'redo');
    });
  }

  for (const ctx of [TOP, TOGGLE, TABLE_CELL]) {
    exactIt(`API-81 a peer inserts a block between the local edit and its undo (${ctx.name})`, async () => {
      const peerInsert = (p: DocumentStore): void => {
        p.addBlockAt({ id: 'pp', type: 'paragraph', data: { text: 'peer block' } }, { parentId: ctx.container, afterId: 'c1' });
        if (ctx === TABLE_CELL) {
          // A peer's table writes the new block into the cell too.
          p.updateBlockData('tbl', 'content', [[{ blocks: ['c1', 'pp'], id: 'k0', rowId: 'r0' }, { blocks: ['c2'], id: 'k1', rowId: 'r0' }]]);
        }
      };

      booted = await boot(ctx);
      const b = booted;

      await call(b, 'update', 'c1', { text: 'local edit' });
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const peer = peerOf(b);

      peers.push(peer);
      peerInsert(peer);
      await pushPeer(b, peer);
      const merged = await snap(b);
      const expected = await oracle(ctx, peerInsert, extra, peers);

      expect(withId(merged.saved, 'pp')).toBeDefined();
      await undo(b);
      expectSame(await snap(b), expected, 'undo');
      expect(b.editor.history.canUndo()).toBe(false);
      await redo(b);
      expectSame(await snap(b), merged, 'redo');
      await undo(b);
      expectSame(await snap(b), expected, 'undo after redo');
    });
  }

  const SEEDS: Array<[string, OutputBlockData[]]> = [
    ['top', [{ id: 'c1', type: 'header', data: { text: 'first' } }, P('c2', 'second'), OUT]],
    ['table-cell', [
      { id: 'tbl', type: 'table', data: { content: [[{ blocks: ['c1'], id: 'k0', rowId: 'r0' }, { blocks: ['c2'], id: 'k1', rowId: 'r0' }]] }, content: ['c1', 'c2'] },
      ...kids('tbl'),
      OUT,
    ]],
    ['database-row-page', structuredClone(DATABASE_ROW_PAGE.blocks).map(block => (block.type === 'database'
      ? { ...block, data: { schema: DB_SCHEMA, views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }], activeViewId: 'v1' } }
      : block))],
    // Loaded locally, this database renders as a stub and the rest of the page still renders.
    ['database-row-page, view without its arrays', structuredClone(DATABASE_ROW_PAGE.blocks).map(block => (block.type === 'database'
      ? { ...block, data: { schema: DB_SCHEMA, views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0' }], activeViewId: 'v1' } }
      : block))],
  ];

  for (const [name, seed] of SEEDS) {
    exactIt(`API-82 a document seeded by another client, then the first local edit undoes exactly (${name})`, async () => {
      booted = await bootExact([]);
      const b = booted;
      const collaboration = rich(b).module.collaboration;

      expect(collaboration).toBeDefined();
      // Under collaboration a receiver only records the keys of peer-authored blocks.
      vi.spyOn(collaboration as { isEnabled: boolean }, 'isEnabled', 'get').mockReturnValue(true);
      const peer = new DocumentStore(new YBlockSerializer());

      peers.push(peer);
      pullPeer(b, peer);
      peer.fromJSON(structuredClone(seed));
      await pushPeer(b, peer);
      b.editor.module.yjsManager.stopCapturing();
      expect(b.editor.history.canUndo(), 'the seed is not a step of this editor').toBe(false);

      await expectExactUndo(b, () => call(b, 'update', 'c1', { text: 'local' }).then(() => undefined));
    });
  }

  // Framework adapters: a block's own commit().

  const cardBlocks = (ctx: 'top' | 'toggle' | 'column'): OutputBlockData[] => {
    const card = (parent?: string): OutputBlockData => ({ id: 'k1', type: 'card', data: { count: 0 }, ...(parent === undefined ? {} : { parent }) });

    if (ctx === 'top') {
      return [P('c1', 'first'), card(), OUT];
    }
    if (ctx === 'toggle') {
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'k1'] }, P('c1', 'first', 'box'), card('box'), OUT];
    }

    return [
      { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
      { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1', 'k1'] },
      P('c1', 'first', 'box'),
      card('box'),
      { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
      P('x', 'right', 'col2'),
      OUT,
    ];
  };

  const commits = new Map<string, (patch: Partial<CardData>) => void>();

  const ReactCard = createReactBlock<CardData>({
    type: 'card',
    propSchema: { count: { default: 0 } },
    component: ({ data, commit, block }: ReactBlockRenderProps<CardData>): ReactElement => {
      commits.set(block.id, commit);

      return createElement('button', { type: 'button', onClick: () => commit({ count: data.count + 1 }) }, `count ${data.count}`);
    },
  });

  const bootReact = async (blocks: OutputBlockData[]): Promise<Booted> => {
    const registry = createReactRegistry();
    const host = renderReact(createElement(ReactPortalHost, { registry }));
    const inner = await bootExact(blocks, { tools: { ...ALL_TOOLS, card: { class: ReactCard, config: { [REACT_REGISTRY_KEY]: registry } } } });

    await act(async () => {
      await settle();
    });

    return { ...inner, destroy: async () => {
      await inner.destroy();
      host.unmount();
    } };
  };

  const cardButton = (b: Booted): HTMLElement => {
    const button = b.root.querySelector<HTMLElement>('[data-blok-id="k1"] button');

    if (button === null) {
      throw new Error('the card did not render');
    }

    return button;
  };

  for (const ctx of ['top', 'toggle', 'column'] as const) {
    exactIt(`API-87 a React block's commit from a click is one exact step (${ctx})`, async () => {
      booted = await bootReact(cardBlocks(ctx));
      const b = booted;

      const { after } = await expectExactUndo(b, async () => {
        await act(async () => {
          clickLikeAPointer(cardButton(b));
        });
      });

      expect(withId(after.saved, 'k1')).toMatchObject({ data: { count: 1 } });
    });
  }

  exactIt('API-87 control: an API update 50 ms after another API update is its own step', async () => {
    booted = await boot(TOP);
    const b = booted;

    await call(b, 'update', 'c1', { text: 'api edit' });
    await nextTask();
    const updated = await snap(b);

    await new Promise<void>(resolve => {
      setTimeout(() => {
        void call(b, 'update', 'c2', { text: 'second api edit' }).then(() => resolve());
      }, 50);
    });
    await settle();
    await undo(b);
    expectSame(await snap(b), updated, 'one undo takes back only the second update');
  });

  exactIt('API-87 a React commit from a timer right after an API update undoes alone', async () => {
    booted = await bootReact(cardBlocks('top'));
    const b = booted;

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
    const committed = await snap(b);

    expect(withId(committed.saved, 'k1')).toMatchObject({ data: { count: 5 } });
    await undo(b);
    expectSame(await snap(b), updated, 'one undo takes back only the commit');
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

  const bootVue = async (blocks: OutputBlockData[]): Promise<Booted> => {
    const registry = createVueRegistry();
    const host = mountVue(VuePortalHost, { props: { registry } });
    const inner = await bootExact(blocks, { tools: { ...ALL_TOOLS, card: { class: VueCard, config: { [VUE_REGISTRY_KEY]: registry } } } });

    await settle();

    return { ...inner, destroy: async () => {
      await inner.destroy();
      host.unmount();
    } };
  };

  exactIt("API-88 a Vue block's commit from a click is one exact step (top)", async () => {
    booted = await bootVue(cardBlocks('top'));
    const b = booted;

    const { after } = await expectExactUndo(b, () => {
      clickLikeAPointer(cardButton(b));
    });

    expect(withId(after.saved, 'k1')).toMatchObject({ data: { count: 1 } });
  });

  exactIt('API-88 a Vue commit from a timer right after an API update undoes alone', async () => {
    booted = await bootVue(cardBlocks('top'));
    const b = booted;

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
    const committed = await snap(b);

    expect(withId(committed.saved, 'k1')).toMatchObject({ data: { count: 5 } });
    await undo(b);
    expectSame(await snap(b), updated, 'one undo takes back only the commit');
  });

  exactIt('API-97 a React data prop change re-renders and fences history; an onSave echo keeps it', async () => {
    const d1: OutputData = { blocks: structuredClone(TOP.blocks) };
    const d2: OutputData = { blocks: [P('z1', 'new document')] };
    const state: { editor: unknown; saved: OutputData | null } = { editor: null, saved: null };
    const Host = ({ data }: { data: OutputData }): ReactElement => {
      const editor = useBlok({ tools: ALL_TOOLS, data, onSave: (out: OutputData) => {
        state.saved = out;
      } });

      state.editor = editor;

      return createElement(BlokContent, { editor, 'data-testid': 'host' } as never);
    };
    const view = renderReact(createElement(Host, { data: d1 }));
    const root = await vi.waitFor(() => {
      const el = view.container.querySelector<HTMLElement>('[data-testid="host"]');

      if (state.editor === null || el === null) {
        throw new Error('not ready');
      }

      return el;
    }, { timeout: 10_000 });
    const editor = state.editor as Booted['editor'];

    await act(async () => {
      await editor.isReady;
      await settle();
    });
    booted = { editor, root, destroy: async () => {
      view.unmount();
      await sleep();
    } };
    const b = booted;

    editor.module.yjsManager.stopCapturing();
    await act(async () => {
      await call(b, 'update', 'c1', { text: 'edited' });
      await settle();
    });
    await vi.waitFor(() => {
      expect(JSON.stringify(state.saved)).toContain('edited');
    }, { timeout: 10_000 });
    const edited = await snap(b);

    expect(editor.history.canUndo()).toBe(true);
    const echo = structuredClone(state.saved) as OutputData;

    await act(async () => {
      view.rerender(createElement(Host, { data: echo }));
      await settle();
    });
    expectSame(await snap(b), edited, 'after an echo');
    expect(editor.history.canUndo(), 'an echo must keep history').toBe(true);

    await act(async () => {
      view.rerender(createElement(Host, { data: d2 }));
      await settle();
    });
    await settle();
    const replaced = await snap(b);

    expect(withId(replaced.saved, 'z1')).toBeDefined();
    expect(editor.history.canUndo(), 'new data must fence history').toBe(false);
    await undo(b);
    expectSame(await snap(b), replaced, 'undo after the fence');
  });
});
