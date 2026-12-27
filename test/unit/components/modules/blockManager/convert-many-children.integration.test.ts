/**
 * A turn-into that moves a whole section into a block, or out of it: the work
 * grows with the section, not with its square, and the result is the one that
 * moving the blocks one by one gives.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../types';
import { Blocks } from '../../../../../src/components/blocks';
import { BlocksAPI } from '../../../../../src/components/modules/api/blocks';
import { BlockHierarchy } from '../../../../../src/components/modules/blockManager/hierarchy';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { bootExact, expectExactUndo, P, settle, snapshot, type Booted, type Snapshot } from '../../../undo-audit/helpers/exactness';

const heading = (id: string, data: Record<string, unknown> = {}, content?: string[]): OutputBlockData =>
  ({ id, type: 'header', data: { text: id, level: 2, ...data }, ...(content === undefined ? {} : { content }) });

const list = (id: string, style: string, parent?: string, content?: string[]): OutputBlockData => ({
  id,
  type: 'list',
  data: { text: id, style },
  ...(parent === undefined ? {} : { parent }),
  ...(content === undefined ? {} : { content }),
});

const under = (parent: string | undefined, block: OutputBlockData): OutputBlockData =>
  (parent === undefined || block.parent !== undefined ? block : { ...block, parent });

/** One of each way a block holds children: none, beside it, in its slot, in cells. */
const section = (parent?: string): OutputBlockData[] => [
  P('p1', 'one'),
  { ...P('p2', 'has a child'), content: ['p2a'] },
  P('p2a', 'beside its parent', 'p2'),
  list('n1', 'ordered'),
  list('n2', 'ordered', undefined, ['n2a']),
  list('n2a', 'ordered', 'n2'),
  list('u1', 'unordered'),
  { id: 't', type: 'toggle', data: { text: 't', isOpen: true }, content: ['t1', 't2'] },
  P('t1', 'in a toggle', 't'),
  P('t2', 'in a toggle', 't'),
  { id: 'c', type: 'callout', data: { emoji: 'x', textColor: null, backgroundColor: null }, content: ['c1'] },
  P('c1', 'in a callout', 'c'),
  { id: 'tb', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['r1'] }, { blocks: ['r2'] }]] }, content: ['r1', 'r2'] },
  P('r1', 'in a cell', 'tb'),
  P('r2', 'in a cell', 'tb'),
  heading('small', { level: 3 }),
  P('p3', 'last'),
].map(block => under(parent, block));

const TOP = ['p1', 'p2', 'n1', 'n2', 'u1', 't', 'c', 'tb', 'small', 'p3'];

const calloutAround = (children: OutputBlockData[], ids: string[]): OutputBlockData[] => [
  { id: 'box', type: 'callout', data: { emoji: 'x', textColor: null, backgroundColor: null }, content: ids },
  ...children.map(block => under('box', block)),
];

interface Case {
  name: string;
  blocks: OutputBlockData[];
  to: [string, Record<string, unknown>?];
  /** Undo does not close a toggle again. */
  keepsOpen?: string[];
}

const toggleWith = (type: 'toggle' | 'header', isOpen: boolean): OutputBlockData => (type === 'toggle'
  ? { id: 'h', type, data: { text: 'h', isOpen }, content: TOP }
  : heading('h', { isToggleable: true, isOpen }, TOP));

const CASES: Case[] = [
  { name: 'a heading takes its section', blocks: [P('a', 'a'), heading('h'), ...section(), heading('stop'), P('z', 'z')], to: ['header', { level: 2, isToggleable: true }] },
  { name: 'a heading takes the rest of the document', blocks: [heading('h'), ...section()], to: ['header', { level: 2, isToggleable: true }] },
  { name: 'a heading in a callout takes its section', blocks: [...calloutAround([heading('h'), ...section()], ['h', ...TOP]), P('z', 'z')], to: ['header', { level: 2, isToggleable: true }] },
  { name: 'an open toggle heading lets its children go', blocks: [toggleWith('header', true), ...section('h'), P('z', 'z')], to: ['header', { level: 2 }] },
  { name: 'a closed toggle heading lets its children go', blocks: [toggleWith('header', false), ...section('h'), P('z', 'z')], to: ['header', { level: 2 }] },
  { name: 'a toggle heading in a callout lets its children go', blocks: [...calloutAround([toggleWith('header', true), ...section('h')], ['h']), P('z', 'z')], to: ['paragraph'] },
  { name: 'a closed toggle heading in a callout lets its children go', blocks: [...calloutAround([toggleWith('header', false), ...section('h')], ['h']), P('z', 'z')], to: ['paragraph'], keepsOpen: ['h'] },
  { name: 'a toggle becomes a quote and keeps its children', blocks: [toggleWith('toggle', true), ...section('h'), P('z', 'z')], to: ['quote'] },
  { name: 'a closed toggle becomes text and keeps its children', blocks: [toggleWith('toggle', false), ...section('h'), P('z', 'z')], to: ['paragraph'] },
  { name: 'a toggle becomes a list item and keeps its children', blocks: [toggleWith('toggle', true), ...section('h'), P('z', 'z')], to: ['list', { style: 'ordered' }] },
  { name: 'a toggle becomes a toggle heading and keeps its children', blocks: [toggleWith('toggle', true), ...section('h'), P('z', 'z')], to: ['header', { level: 2, isToggleable: true }] },
];

type Convert = (id: string, type: string, data?: Record<string, unknown>) => Promise<unknown>;

const convert = async (booted: Booted, to: Case['to']): Promise<void> => {
  await (booted.editor.blocks as unknown as { convert: Convert }).convert('h', ...to);
};

const state: { booted: Booted | null } = { booted: null };

const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
  await state.booted?.destroy();
  state.booted = await bootExact(blocks);

  return state.booted;
};

interface Outcome {
  after: Snapshot;
  events: string[];
}

const outcomeOf = async ({ blocks, to }: Case): Promise<Outcome> => {
  const booted = await boot(blocks);
  const events: string[] = [];
  const emitter = booted.editor as unknown as { on: (name: string, listener: (data: unknown) => void) => void };

  emitter.on('block changed', (data) => {
    const { event } = data as { event: CustomEvent<Record<string, unknown> & { target: { id: string } }> };
    const { target, fromIndex, toIndex, parentId, oldParentId, previousSiblingId } = event.detail;

    events.push(JSON.stringify([event.type, target.id, fromIndex, toIndex, parentId, oldParentId, previousSiblingId]));
  });
  await convert(booted, to);

  return { after: await snapshot(booted.editor, booted.root), events };
};

describe('turning a block that takes, frees or keeps many blocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await state.booted?.destroy();
    state.booted = null;
  });

  for (const scenario of CASES) {
    it(`${scenario.name}: the same as one block at a time`, async () => {
      const together = await outcomeOf(scenario);

      vi.spyOn(BlockHierarchy.prototype, 'setParentOfRun').mockReturnValue(false);

      const oneByOne = await outcomeOf(scenario);

      expect(together.after).toEqual(oneByOne.after);
      expect(together.events).toEqual(oneByOne.events);
    });

    it(`${scenario.name}: one undo takes it back`, async () => {
      const booted = await boot(scenario.blocks);

      await expectExactUndo(booted, () => convert(booted, scenario.to), { keepsOpen: scenario.keepsOpen });
    });
  }

  /** Turns a toggle with `count` numbered items into a numbered item: what they show, and how many blocks the numbering reads. */
  const toggleToItem = async (count: number): Promise<{ shown: string[]; reads: number }> => {
    const ids = Array.from({ length: count }, (_, at) => `n${at}`);
    const booted = await boot([
      { id: 'h', type: 'toggle', data: { text: 'h', isOpen: true }, content: ids },
      ...ids.map((id): OutputBlockData => ({ id, type: 'list', data: { text: id, style: 'ordered' }, parent: 'h' })),
    ]);
    const read = vi.spyOn(BlocksAPI.prototype, 'getBlockByIndex');

    await convert(booted, ['list', { style: 'ordered' }]);
    await settle();
    const reads = read.mock.calls.length;

    read.mockRestore();

    return { shown: ids.map(id => booted.root.querySelector(`[data-blok-id="${id}"] [data-list-marker]`)?.textContent ?? '-'), reads };
  };

  it('numbers the items in a toggle that becomes an item one level deeper, in one count', async () => {
    const few = await toggleToItem(20);
    const many = await toggleToItem(80);

    expect(few.shown.slice(0, 3)).toEqual(['a.', 'b.', 'c.']);
    expect(many.reads).toBeLessThanOrEqual(few.reads * 5);
  });

  /** Times a block of the section is put into the page while `action` runs. */
  const putsOf = async (root: HTMLElement, action: () => void): Promise<number> => {
    const puts: Node[] = [];
    const note = (records: MutationRecord[]): void => records.forEach(({ addedNodes }) =>
      puts.push(...[...addedNodes].filter(node => node instanceof HTMLElement && node.dataset.blokId?.startsWith('s') === true)));
    const observer = new MutationObserver(note);

    observer.observe(root, { childList: true, subtree: true });
    action();
    await settle();
    note(observer.takeRecords());
    observer.disconnect();

    return puts.length;
  };

  it('undo and redo of a heading that takes its section put each block into the page once', async () => {
    const ids = Array.from({ length: 30 }, (_, at) => `s${at}`);
    const booted = await boot([heading('h'), ...ids.map(id => P(id, id))]);

    await convert(booted, ['header', { level: 2, isToggleable: true }]);
    await settle();
    booted.editor.module.yjsManager.stopCapturing();

    // The last one finds the place for the others, so it can move once more.
    expect(await putsOf(booted.root, () => booted.editor.history.undo())).toBeLessThanOrEqual(ids.length + 1);
    expect(await putsOf(booted.root, () => booted.editor.history.redo())).toBeLessThanOrEqual(ids.length + 1);
  });

  it('undo and redo of a short section do not read the order of the whole document', async () => {
    const booted = await boot([heading('h'), P('s0', 's0'), P('s1', 's1'), heading('stop'), P('z', 'z')]);

    await convert(booted, ['header', { level: 2, isToggleable: true }]);
    await settle();
    booted.editor.module.yjsManager.stopCapturing();

    const reads = vi.spyOn(DocumentStore.prototype, 'orderedIds');

    booted.editor.history.undo();
    await settle();
    booted.editor.history.redo();
    await settle();
    expect(reads).not.toHaveBeenCalled();
  });

  /** Holders that look for their place, and document writes, for a turn-into, its undo and its redo with `count` blocks in the section. */
  const costOf = async (count: number, open: (ids: string[]) => OutputBlockData, to: Case['to']): Promise<Record<string, number>> => {
    const ids = Array.from({ length: count }, (_, at) => `s${at}`);
    const host = open(ids);
    const booted = await boot([host, ...ids.map(id => under(host.content === undefined ? undefined : 'h', P(id, id)))]);
    const mount = vi.spyOn(Blocks.prototype, 'mount');
    const write = vi.spyOn(DocumentStore.prototype, 'transact');

    await convert(booted, to);
    await settle();

    const cost = { mounts: mount.mock.calls.length, writes: write.mock.calls.length, undoMounts: 0, redoMounts: 0 };

    booted.editor.module.yjsManager.stopCapturing();
    booted.editor.history.undo();
    await settle();
    cost.undoMounts = mount.mock.calls.length - cost.mounts;
    booted.editor.history.redo();
    await settle();
    cost.redoMounts = mount.mock.calls.length - cost.mounts - cost.undoMounts;

    mount.mockRestore();
    write.mockRestore();

    return cost;
  };

  it.each<[string, (ids: string[]) => OutputBlockData, Case['to']]>([
    ['a heading takes its section', () => heading('h'), ['header', { level: 2, isToggleable: true }]],
    ['a closed toggle heading lets its children go', ids => heading('h', { isToggleable: true, isOpen: false }, ids), ['header', { level: 2 }]],
    ['a toggle heading lets its children go', ids => heading('h', { isToggleable: true, isOpen: true }, ids), ['header', { level: 2 }]],
    ['a toggle becomes a quote', ids => ({ id: 'h', type: 'toggle', data: { text: 'h', isOpen: true }, content: ids }), ['quote']],
  ])('%s: a longer section costs no more searches for a place and no more document writes', async (_name, open, to) => {
    const short = await costOf(5, open, to);

    expect(await costOf(60, open, to)).toEqual(short);
  });
});
