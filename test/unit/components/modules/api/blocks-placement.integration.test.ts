/**
 * `blocks.insertAt` / `blocks.moveTo`: sibling-relative placement on a real
 * editor. The save gate (`Saver.assertTreePlacement`) throws under
 * NODE_ENV=test, so a resolving `save()` also proves the flat order is
 * depth-first and every holder sits in its home slot.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import type { Block } from '../../../../../src/components/block';
import { BlockChanged } from '../../../../../src/components/events/BlockChanged';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { ToggleItem } from '../../../../../src/tools/toggle';
import { Header } from '../../../../../src/tools/header';
import { ListItem } from '../../../../../src/tools/list';
import { Table } from '../../../../../src/tools/table/index';
import { ColumnList } from '../../../../../src/tools/column-list';
import { Column } from '../../../../../src/tools/column';
import type { API, BlockMutationEvent, OutputBlockData, OutputData } from '../../../../../types';
import type { BlockPosition } from '../../../../../types/api';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  blocks: API['blocks'];
  history: { undo: () => void; redo: () => void };
  module: {
    blockManager: {
      blocks: Block[];
      currentBlockIndex: number;
      insert: (options: { id?: string; tool?: string; data?: Record<string, unknown>; placement?: { parentId: string | null; afterId: string | null } }) => Block;
      split: () => Block;
      moveCurrentBlockUp: () => void;
      moveCurrentBlockDown: () => void;
    };
    yjsManager: { stopCapturing: () => void; toJSON: () => OutputBlockData[]; addBlock: (...args: unknown[]) => unknown; addBlockAt: (...args: unknown[]) => unknown };
    paste: { processText: (data: string, isHTML?: boolean) => Promise<void> };
    caret: { extractFragmentFromCaretPosition: () => DocumentFragment | void };
  };
}

interface Dispatcher {
  on: (name: typeof BlockChanged, cb: (payload: { event: BlockMutationEvent }) => void) => void;
}

const P = (id: string, parent?: string, content?: string[]): OutputBlockData => ({
  id,
  type: 'paragraph',
  data: { text: id },
  ...(parent !== undefined ? { parent } : {}),
  ...(content !== undefined ? { content } : {}),
});

const T = (id: string, content: string[], parent?: string): OutputBlockData => ({
  id,
  type: 'toggle',
  data: { text: id, isOpen: true },
  content,
  ...(parent !== undefined ? { parent } : {}),
});

/** A container that only takes paragraphs. */
class ParagraphsOnly {
  public static get childTools(): { allow: string[] } {
    return { allow: ['paragraph'] };
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): Record<string, never> {
    return {};
  }
}

/** A container whose children are its own machinery. */
class Owner {
  public static get ownsChildren(): boolean {
    return true;
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): Record<string, never> {
    return {};
  }
}

/** A block that never has children, like a page that points at another document. */
class Leaf {
  public static get acceptsChildren(): boolean {
    return false;
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): Record<string, never> {
    return {};
  }
}

const settle = (): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, 0);
});

const nextFrames = async (count: number): Promise<void> => {
  for (let i = 0; i < count; i++) {
    await new Promise(resolve => {
      requestAnimationFrame(() => resolve(undefined));
    });
  }
};

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;

/** a, t{c1, c2}, b */
const doc = (): OutputBlockData[] => [
  P('a'),
  T('t', ['c1', 'c2']),
  P('c1', 't'),
  P('c2', 't'),
  P('b'),
];

const INITIAL = ['a^-', 't^-', 'c1^t', 'c2^t', 'b^-'];

/** The name of the error `run` throws, or 'no throw'. */
const thrownName = (run: () => void): string => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.name : 'not an Error';
  }

  return 'no throw';
};

const table = (id: string): OutputBlockData => ({
  id,
  type: 'table',
  data: {
    withHeadings: false,
    content: [
      [{ blocks: [], text: 'a1' }, { blocks: [], text: 'a2' }],
    ],
  },
});

const H = (id: string): OutputBlockData => ({ id, type: 'header', data: { text: id, level: 2 } });

/** Root-level ids, in flat order. */
const roots = (instance: TestEditor): string[] =>
  instance.module.blockManager.blocks.filter(block => block.parentId === null).map(block => block.id);

const boot = async (blocks: OutputBlockData[] = doc()): Promise<TestEditor> => {
  const instance = new Blok({
    holder,
    tools: { paragraph: Paragraph, toggle: ToggleItem, header: Header, list: ListItem, table: Table, column_list: ColumnList, column: Column, only: ParagraphsOnly, owner: Owner, leaf: Leaf },
    data: { blocks },
  }) as unknown as TestEditor;

  editor = instance;
  await instance.isReady;
  await settle();
  await nextFrames(2);
  instance.module.yjsManager.stopCapturing();

  return instance;
};

/** `id^parent` for every block, in flat order. */
const flat = (instance: TestEditor): string[] =>
  instance.module.blockManager.blocks.map(block => `${block.id}^${block.parentId ?? '-'}`);

/** Saved `id^parent`; the save itself asserts tree placement. */
const saved = async (instance: TestEditor): Promise<string[]> => {
  const output = await instance.save();

  return output.blocks.map(block => `${block.id ?? '?'}^${block.parent ?? '-'}`);
};

/** Each holder in document order, as `id<id of the block whose holder contains it`. */
const dom = (): string[] =>
  Array.from(holder?.querySelectorAll('[data-blok-id]') ?? []).map(element =>
    `${element.getAttribute('data-blok-id') ?? '?'}<${element.parentElement?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? '-'}`
  );

/** The shared document, as `id^parent`. */
const shared = (instance: TestEditor): string[] =>
  instance.module.yjsManager.toJSON().map(block => `${block.id ?? '?'}^${block.parent ?? '-'}`);

const contentOf = (instance: TestEditor, id: string): string[] =>
  instance.module.blockManager.blocks.find(block => block.id === id)?.contentIds ?? [];

const undoOnce = async (instance: TestEditor): Promise<void> => {
  instance.module.yjsManager.stopCapturing();
  instance.history.undo();
  await nextFrames(3);
};

const events = (instance: TestEditor): BlockMutationEvent[] => {
  const seen: BlockMutationEvent[] = [];
  const dispatcher = (instance.module.blockManager as unknown as { eventsDispatcher: Dispatcher }).eventsDispatcher;

  dispatcher.on(BlockChanged, ({ event }) => {
    seen.push(event);
  });

  return seen;
};

describe('blocks.insertAt / blocks.moveTo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NODE_ENV', 'test');
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    editor?.destroy();
    holder?.remove();
    editor = undefined;
    holder = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe('insertAt', () => {
    const cases: Array<{ name: string; parentId?: string | null; position?: BlockPosition; expected: string[] }> = [
      { name: 'defaults to the root end', expected: [...INITIAL, 'n^-'] },
      { name: 'root start', parentId: null, position: 'start', expected: ['n^-', ...INITIAL] },
      { name: 'root end is after the toggle subtree', parentId: null, position: 'end', expected: [...INITIAL, 'n^-'] },
      { name: 'toggle start', parentId: 't', position: 'start', expected: ['a^-', 't^-', 'n^t', 'c1^t', 'c2^t', 'b^-'] },
      { name: 'toggle end', parentId: 't', position: 'end', expected: ['a^-', 't^-', 'c1^t', 'c2^t', 'n^t', 'b^-'] },
      { name: 'before a child, parent from the ref', position: { before: 'c2' }, expected: ['a^-', 't^-', 'c1^t', 'n^t', 'c2^t', 'b^-'] },
      { name: 'after a child, explicit parent', parentId: 't', position: { after: 'c1' }, expected: ['a^-', 't^-', 'c1^t', 'n^t', 'c2^t', 'b^-'] },
      { name: 'after the last child', position: { after: 'c2' }, expected: ['a^-', 't^-', 'c1^t', 'c2^t', 'n^t', 'b^-'] },
      { name: 'after the toggle skips its subtree', position: { after: 't' }, expected: ['a^-', 't^-', 'c1^t', 'c2^t', 'n^-', 'b^-'] },
      { name: 'before the toggle', parentId: null, position: { before: 't' }, expected: ['a^-', 'n^-', 't^-', 'c1^t', 'c2^t', 'b^-'] },
    ];

    it.each(cases)('$name', async ({ parentId, position, expected }) => {
      const instance = await boot();
      const options = {
        id: 'n',
        ...(parentId !== undefined ? { parentId } : {}),
        ...(position !== undefined ? { position } : {}),
      };

      const block = instance.blocks.insertAt('paragraph', { text: 'n' }, options);

      expect(block.id).toBe('n');
      expect(flat(instance)).toEqual(expected);
      expect(contentOf(instance, 't')).toEqual(expected.filter(entry => entry.endsWith('^t')).map(entry => entry.split('^')[0]));
      expect(dom()).toEqual(domFor(expected));
      expect(await saved(instance)).toEqual(expected);
      expect(shared(instance)).toEqual(expected);
    }, 30_000);

    it.each([
      { name: 'the root start', options: { position: 'start' as const }, placement: { parentId: null, afterId: null } },
      { name: 'the root end', options: {}, placement: { parentId: null, afterId: 'b' } },
      { name: 'after the toggle', options: { position: { after: 't' } }, placement: { parentId: null, afterId: 't' } },
      { name: 'before the toggle', options: { position: { before: 't' } }, placement: { parentId: null, afterId: 'a' } },
      { name: 'before the first child', options: { position: { before: 'c1' } }, placement: { parentId: 't', afterId: null } },
      { name: 'the toggle end', options: { parentId: 't', position: 'end' as const }, placement: { parentId: 't', afterId: 'c2' } },
    ])('writes the placement to the shared doc at $name', async ({ options, placement }) => {
      const instance = await boot();
      const addBlock = vi.spyOn(instance.module.yjsManager, 'addBlock');
      const addBlockAt = vi.spyOn(instance.module.yjsManager, 'addBlockAt');

      instance.blocks.insertAt('paragraph', { text: 'n' }, { id: 'n', ...options });

      expect(addBlock).not.toHaveBeenCalled();
      expect(addBlockAt).toHaveBeenCalledWith(expect.objectContaining({ id: 'n' }), placement);
    }, 30_000);

    it('hides a block inserted into a collapsed toggle', async () => {
      const instance = await boot([P('a'), { ...T('t', ['c1']), data: { text: 't', isOpen: false } }, P('c1', 't')]);

      const block = instance.blocks.insertAt('paragraph', { text: 'n' }, { id: 'n', parentId: 't', position: 'end' });

      expect(block.holder.classList.contains('hidden')).toBe(true);
      expect(await saved(instance)).toEqual(['a^-', 't^-', 'c1^t', 'n^t']);
    }, 30_000);

    it('uses the default tool when type is omitted', async () => {
      const instance = await boot();

      expect(instance.blocks.insertAt(undefined, { text: 'n' }, { parentId: 't' }).name).toBe('paragraph');
    }, 30_000);

    it('does not move the current block unless focus is set', async () => {
      const instance = await boot();

      instance.module.blockManager.currentBlockIndex = 0;
      instance.blocks.insertAt('paragraph', { text: 'n' }, { id: 'n', position: 'start' });

      expect(instance.module.blockManager.blocks[instance.module.blockManager.currentBlockIndex].id).toBe('a');

      instance.blocks.insertAt('paragraph', { text: 'm' }, { id: 'm', parentId: 't', position: 'start' });

      expect(instance.module.blockManager.blocks[instance.module.blockManager.currentBlockIndex].id).toBe('a');

      instance.blocks.insertAt('paragraph', { text: 'f' }, { id: 'f', parentId: 't', focus: true });

      expect(instance.module.blockManager.blocks[instance.module.blockManager.currentBlockIndex].id).toBe('f');
    }, 30_000);

    it.each([
      { name: 'into a toggle', options: { id: 'n', parentId: 't', position: { after: 'c1' } } },
      { name: 'at the root', options: { id: 'n', position: { after: 't' } } },
    ])('is one undo step: $name', async ({ options }) => {
      const instance = await boot();

      instance.blocks.insertAt('paragraph', { text: 'n' }, options);
      await undoOnce(instance);

      expect(await saved(instance)).toEqual(INITIAL);
    }, 30_000);

    it.each([
      { name: 'into a toggle', options: { id: 'n', parentId: 't', position: { after: 'c1' } } },
      { name: 'at the root', options: { id: 'n', position: { after: 't' } } },
    ])('is its own undo step after an earlier edit: $name', async ({ options }) => {
      const instance = await boot();

      await instance.blocks.update('a', { text: 'edited' });
      await settle();
      instance.blocks.insertAt('paragraph', { text: 'n' }, options);
      instance.history.undo();
      await nextFrames(3);

      const output = await instance.save();

      expect(output.blocks.map(block => block.id)).toEqual(['a', 't', 'c1', 'c2', 'b']);
      expect(output.blocks[0].data.text).toEqual([{ text: 'edited' }]);
    }, 30_000);

    it('replace takes the replaced block\'s slot and parent', async () => {
      const instance = await boot();

      const block = instance.blocks.insertAt('paragraph', { text: 'n' }, { id: 'n', replace: 'c1' });

      expect(block.id).toBe('n');
      expect(await saved(instance)).toEqual(['a^-', 't^-', 'n^t', 'c2^t', 'b^-']);
    }, 30_000);

    it.each([
      { name: 'an unknown parent', options: { parentId: 'nope' }, message: /parent block "nope" not found/ },
      { name: 'an unknown ref', options: { position: { after: 'nope' } }, message: /block "nope" not found/ },
      { name: 'a ref that is not a child of parentId', options: { parentId: null, position: { after: 'c1' } }, message: /"c1" is not a child of the root/ },
      { name: 'a ref that is not a child of a parent', options: { parentId: 't', position: { before: 'a' } }, message: /"a" is not a child of "t"/ },
      { name: 'an unknown replace target', options: { replace: 'nope' }, message: /block "nope" not found/ },
      { name: 'replace with a position', options: { replace: 'c1', position: 'end' as const }, message: /replace cannot be combined/ },
    ])('throws on $name and inserts nothing', async ({ options, message }) => {
      const instance = await boot();

      expect(() => instance.blocks.insertAt('paragraph', { text: 'n' }, options)).toThrow(message);
      expect(flat(instance)).toEqual(INITIAL);
    }, 30_000);

    it.each([
      { name: 'the root end of a document ending in a table', position: 'end' as const },
      { name: 'right after a table', position: { after: 'tbl' } },
    ])('keeps a header a header at $name', async ({ position }) => {
      const instance = await boot([P('a'), table('tbl')]);

      const block = instance.blocks.insertAt('header', { text: 'h', level: 2 }, { id: 'h', position });

      expect(block.name).toBe('header');
      expect(block.parentId).toBeNull();
      expect(roots(instance)).toEqual(['a', 'tbl', 'h']);
      await expect(instance.save()).resolves.toBeDefined();
    }, 30_000);

    /** Every block-added that names a placement names the block's final one. */
    const placementsAreTrue = (instance: TestEditor, seen: BlockMutationEvent[]): Array<{ id: string; said: unknown; is: unknown }> =>
      seen
        .filter(event => event.type === 'block-added' && 'parentId' in event.detail)
        .map(event => ({
          id: event.detail.target.id,
          said: pick({ ...event.detail }),
          is: pickActual(instance, event.detail.target.id),
        }))
        .filter(entry => JSON.stringify(entry.said) !== JSON.stringify(entry.is));

    it('reports the real parent for a split (Enter) inside a toggle', async () => {
      const instance = await boot();
      const seen = events(instance);

      instance.blocks.splitBlock('c1', { text: 'c' }, 'paragraph', { text: '1' }, 3);

      const added = seen.filter(event => event.type === 'block-added').at(-1);

      expect(pick({ ...added?.detail })).toEqual({ parentId: 't', previousSiblingId: 'c1' });
      expect(placementsAreTrue(instance, seen)).toEqual([]);
    }, 30_000);

    it('reports the real parent for an index insert that infers its parent', async () => {
      const instance = await boot();
      const seen = events(instance);

      instance.blocks.insert('paragraph', { text: 'n' }, {}, 3);

      expect(pick({ ...seen.filter(event => event.type === 'block-added').at(-1)?.detail })).toEqual({ parentId: 't', previousSiblingId: 'c1' });
      expect(placementsAreTrue(instance, seen)).toEqual([]);
    }, 30_000);

    it('reports the real parent for insertMany', async () => {
      const instance = await boot();
      const seen = events(instance);

      instance.blocks.insertMany([{ id: 'm', type: 'paragraph', data: { text: 'm' } }]);

      expect(pick({ ...seen.filter(event => event.type === 'block-added').at(-1)?.detail })).toEqual({ parentId: null, previousSiblingId: 'b' });
      expect(placementsAreTrue(instance, seen)).toEqual([]);
    }, 30_000);

    it('never reports a wrong parent for a paste into a toggle child', async () => {
      const instance = await boot();
      const seen = events(instance);

      instance.module.blockManager.currentBlockIndex = 2;
      await instance.module.paste.processText('<p>one</p><p>two</p>', true);
      await nextFrames(2);

      expect(seen.some(event => event.type === 'block-added')).toBe(true);
      expect(placementsAreTrue(instance, seen)).toEqual([]);
    }, 30_000);

    it('reports parentId and previousSiblingId on block-added', async () => {
      const instance = await boot();
      const seen = events(instance);

      instance.blocks.insertAt('paragraph', { text: 'n' }, { id: 'n', parentId: 't', position: { after: 'c1' } });
      instance.blocks.insertAt('paragraph', { text: 'm' }, { id: 'm', parentId: 't', position: 'start' });
      instance.blocks.insertAt('paragraph', { text: 'r' }, { id: 'r', position: { after: 't' } });

      const added = seen
        .filter(event => event.type === 'block-added')
        .map(event => ({ id: event.detail.target.id, ...pick({ ...event.detail }) }));

      expect(added).toEqual([
        { id: 'n', parentId: 't', previousSiblingId: 'c1' },
        { id: 'm', parentId: 't', previousSiblingId: null },
        { id: 'r', parentId: null, previousSiblingId: 't' },
      ]);
    }, 30_000);
  });

  describe('moveTo', () => {
    const cases: Array<{ name: string; id: string; parentId?: string | null; position: BlockPosition; expected: string[] }> = [
      { name: 'a root leaf into a toggle, after a child', id: 'a', position: { after: 'c1' }, expected: ['t^-', 'c1^t', 'a^t', 'c2^t', 'b^-'] },
      { name: 'a root leaf to the toggle start', id: 'b', parentId: 't', position: 'start', expected: ['a^-', 't^-', 'b^t', 'c1^t', 'c2^t'] },
      { name: 'a root leaf to the toggle end', id: 'a', parentId: 't', position: 'end', expected: ['t^-', 'c1^t', 'c2^t', 'a^t', 'b^-'] },
      { name: 'a child out to after the toggle', id: 'c1', position: { after: 't' }, expected: ['a^-', 't^-', 'c2^t', 'c1^-', 'b^-'] },
      { name: 'the last child out to after the toggle', id: 'c2', position: { after: 't' }, expected: ['a^-', 't^-', 'c1^t', 'c2^-', 'b^-'] },
      { name: 'a child to the root start', id: 'c2', parentId: null, position: 'start', expected: ['c2^-', 'a^-', 't^-', 'c1^t', 'b^-'] },
      { name: 'a child to the root end', id: 'c1', parentId: null, position: 'end', expected: ['a^-', 't^-', 'c2^t', 'b^-', 'c1^-'] },
      { name: 'a reorder inside the toggle', id: 'c2', position: { before: 'c1' }, expected: ['a^-', 't^-', 'c2^t', 'c1^t', 'b^-'] },
      { name: 'the toggle with children forward', id: 't', position: { after: 'b' }, expected: ['a^-', 'b^-', 't^-', 'c1^t', 'c2^t'] },
      { name: 'the toggle with children backward', id: 't', position: { before: 'a' }, expected: ['t^-', 'c1^t', 'c2^t', 'a^-', 'b^-'] },
      { name: 'a root leaf backward', id: 'b', position: { before: 't' }, expected: ['a^-', 'b^-', 't^-', 'c1^t', 'c2^t'] },
      { name: 'a root leaf forward past the toggle', id: 'a', position: { after: 't' }, expected: ['t^-', 'c1^t', 'c2^t', 'a^-', 'b^-'] },
      { name: 'to where it already is', id: 'c1', position: { before: 'c2' }, expected: INITIAL },
    ];

    it.each(cases)('$name', async ({ id, parentId, position, expected }) => {
      const instance = await boot();

      instance.blocks.moveTo(id, { position, ...(parentId !== undefined ? { parentId } : {}) });

      expect(flat(instance)).toEqual(expected);
      expect(contentOf(instance, 't')).toEqual(expected.filter(entry => entry.endsWith('^t')).map(entry => entry.split('^')[0]));
      expect(await saved(instance)).toEqual(expected);
    }, 30_000);

    it.each(cases.filter(({ expected }) => expected !== INITIAL))('is one undo step and redoes: $name', async ({ id, parentId, position, expected }) => {
      const instance = await boot();

      instance.blocks.moveTo(id, { position, ...(parentId !== undefined ? { parentId } : {}) });
      await undoOnce(instance);

      expect(await saved(instance)).toEqual(INITIAL);

      instance.history.redo();
      await nextFrames(3);

      expect(await saved(instance)).toEqual(expected);
    }, 30_000);

    it('moves a toggle with children into another toggle', async () => {
      const instance = await boot([...doc(), T('u', ['d1']), P('d1', 'u')]);

      instance.blocks.moveTo('t', { parentId: 'u', position: 'end' });

      const expected = ['a^-', 'b^-', 'u^-', 'd1^u', 't^u', 'c1^t', 'c2^t'];

      expect(flat(instance)).toEqual(expected);
      expect(await saved(instance)).toEqual(expected);
    }, 30_000);

    it('carries the children of a parent without a child slot', async () => {
      const instance = await boot([P('x', undefined, ['x1']), P('x1', 'x'), P('y'), P('z')]);

      instance.blocks.moveTo('x', { position: { after: 'z' } });

      const expected = ['y^-', 'z^-', 'x^-', 'x1^x'];

      expect(flat(instance)).toEqual(expected);
      expect(await saved(instance)).toEqual(expected);

      await undoOnce(instance);

      expect(await saved(instance)).toEqual(['x^-', 'x1^x', 'y^-', 'z^-']);
    }, 30_000);

    it.each([
      { name: 'an unknown block', id: 'nope', target: { position: 'end' as const }, message: /block "nope" not found/ },
      { name: 'an unknown ref', id: 'a', target: { position: { after: 'nope' } }, message: /block "nope" not found/ },
      { name: 'an unknown parent', id: 'a', target: { parentId: 'nope', position: 'end' as const }, message: /parent block "nope" not found/ },
      { name: 'the block itself as the ref', id: 'a', target: { position: { after: 'a' } }, message: /relative to itself/ },
      { name: 'a ref inside its own subtree', id: 't', target: { position: { after: 'c1' } }, message: /inside its own subtree/ },
      { name: 'itself as the parent', id: 't', target: { parentId: 't', position: 'end' as const }, message: /inside its own subtree/ },
      { name: 'a ref that is not a child of parentId', id: 'a', target: { parentId: 't', position: { after: 'b' } }, message: /"b" is not a child of "t"/ },
    ])('throws on $name and moves nothing', async ({ id, target, message }) => {
      const instance = await boot();

      expect(() => instance.blocks.moveTo(id, target)).toThrow(message);
      expect(flat(instance)).toEqual(INITIAL);
    }, 30_000);

    it('throws when the parent does not allow the tool', async () => {
      const instance = await boot([...doc(), { id: 'o', type: 'only', data: {} }]);

      expect(() => instance.blocks.moveTo('t', { parentId: 'o', position: 'end' })).toThrow(/does not allow "toggle"/);
      expect(flat(instance)).toEqual([...INITIAL, 'o^-']);
    }, 30_000);

    it('throws when the parent owns its children', async () => {
      const instance = await boot([...doc(), { id: 'w', type: 'owner', data: {} }]);

      expect(() => instance.blocks.moveTo('a', { parentId: 'w', position: 'end' })).toThrow(/owns its children/);
      expect(flat(instance)).toEqual([...INITIAL, 'w^-']);
    }, 30_000);

    // BlockManager.move refuses a header whose pre-removal neighbour is a cell
    // block, even for the slot right after the table. moveTo throws on it.
    it.fails('blocks.move puts a header right after a table', async () => {
      const instance = await boot([H('h'), P('a'), table('tbl'), P('z')]);
      const beforeZ = (instance.blocks.getBlockIndex('z') ?? 0) - 1;

      instance.blocks.move(beforeZ, 0);

      expect(roots(instance)).toEqual(['a', 'tbl', 'h', 'z']);
    }, 30_000);

    it('throws instead of silently not moving a header to right after a table', async () => {
      const instance = await boot([H('h'), P('a'), table('tbl'), P('z')]);

      expect(() => instance.blocks.moveTo('h', { position: { after: 'tbl' } })).toThrow(/next to a table cell block/);
      expect(roots(instance)).toEqual(['h', 'a', 'tbl', 'z']);
      await expect(instance.save()).resolves.toBeDefined();
    }, 30_000);

    it('moves a paragraph to right after a table', async () => {
      const instance = await boot([P('p'), P('a'), table('tbl'), P('z')]);

      instance.blocks.moveTo('p', { position: { after: 'tbl' } });

      expect(roots(instance)).toEqual(['a', 'tbl', 'p', 'z']);
      await expect(instance.save()).resolves.toBeDefined();
    }, 30_000);

    const columns = (): OutputBlockData[] => [
      { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
      { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['x1'] },
      P('x1', 'k1'),
      { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['y1'] },
      P('y1', 'k2'),
      P('r'),
    ];
    const COLUMNS = ['cl^-', 'k1^cl', 'x1^k1', 'k2^cl', 'y1^k2', 'r^-'];

    // Column membership belongs to the drag UI, as with blocks.move.
    it.each([
      { name: 'a root block into a column', id: 'r', target: { parentId: 'k2', position: 'start' as const } },
      { name: 'the last child out of a column', id: 'x1', target: { position: { after: 'cl' } } },
      { name: 'a column out of its column_list', id: 'k1', target: { parentId: null, position: 'end' as const } },
      { name: 'a child from one column to another', id: 'x1', target: { parentId: 'k2', position: 'end' as const } },
    ])('throws and changes nothing when moving $name', async ({ id, target }) => {
      const instance = await boot(columns());

      expect(thrownName(() => instance.blocks.moveTo(id, target))).toBe('BlockPlacementError');
      await nextFrames(2);
      expect(flat(instance)).toEqual(COLUMNS);
      await expect(instance.save()).resolves.toBeDefined();
    }, 30_000);

    it('reorders inside a column', async () => {
      const instance = await boot([
        { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
        { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['x1', 'x2'] },
        P('x1', 'k1'),
        P('x2', 'k1'),
        { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['y1'] },
        P('y1', 'k2'),
        P('r'),
      ]);

      expect(flat(instance)).toEqual(['cl^-', 'k1^cl', 'x1^k1', 'x2^k1', 'k2^cl', 'y1^k2', 'r^-']);

      instance.blocks.moveTo('x2', { position: { before: 'x1' } });

      expect(flat(instance)).toEqual(['cl^-', 'k1^cl', 'x2^k1', 'x1^k1', 'k2^cl', 'y1^k2', 'r^-']);
      await expect(instance.save()).resolves.toBeDefined();
    }, 30_000);

    it.each([
      { name: 'to the root', target: { parentId: null, position: 'end' as const } },
      { name: 'into a toggle outside the table', target: { parentId: 't', position: 'end' as const } },
    ])('throws and changes nothing when moving a table cell block $name', async ({ target }) => {
      const instance = await boot([...doc(), table('tbl')]);
      const before = flat(instance);
      const cellBlock = instance.module.blockManager.blocks.find(block => block.parentId === 'tbl');

      expect(cellBlock).toBeDefined();
      expect(thrownName(() => instance.blocks.moveTo(cellBlock?.id ?? '', target))).toBe('BlockPlacementError');
      expect(flat(instance)).toEqual(before);
      await expect(instance.save()).resolves.toBeDefined();
    }, 30_000);

    /** A table whose first cell holds p1, p2 and whose second cell holds q1. */
    const blockCells = (): OutputBlockData[] => [
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, content: [[{ blocks: ['p1', 'p2'] }, { blocks: ['q1'] }]] },
        content: ['p1', 'p2', 'q1'],
      },
      P('p1', 'tbl'),
      P('p2', 'tbl'),
      P('q1', 'tbl'),
    ];

    /** Which cell each block's holder sits in, as `id@cellIndex`. */
    const cellsOf = (): string[] =>
      Array.from(holder?.querySelectorAll('[data-blok-table-cell-blocks]') ?? []).flatMap((cell, cellIndex) =>
        Array.from(cell.querySelectorAll('[data-blok-id]')).map(el => `${el.getAttribute('data-blok-id') ?? '?'}@${cellIndex}`)
      );

    const savedCells = async (instance: TestEditor): Promise<unknown> =>
      (await instance.save()).blocks.find(block => block.id === 'tbl')?.data.content;

    it('throws and changes nothing when moving a block to another cell of the same table', async () => {
      const instance = await boot(blockCells());
      const before = { flat: flat(instance), cells: cellsOf(), saved: await savedCells(instance) };

      expect(before.cells).toEqual(['p1@0', 'p2@0', 'q1@1']);
      expect(thrownName(() => instance.blocks.moveTo('p1', { position: { after: 'q1' } }))).toBe('BlockPlacementError');
      await nextFrames(2);

      expect({ flat: flat(instance), cells: cellsOf(), saved: await savedCells(instance) }).toEqual(before);
    }, 30_000);

    it('reorders blocks inside one table cell', async () => {
      const instance = await boot(blockCells());

      instance.blocks.moveTo('p2', { position: { before: 'p1' } });
      await nextFrames(2);

      expect(flat(instance)).toEqual(['tbl^-', 'p2^tbl', 'p1^tbl', 'q1^tbl']);
      expect(cellsOf()).toEqual(['p2@0', 'p1@0', 'q1@1']);
      expect(await savedCells(instance)).toMatchObject([[{ blocks: ['p2', 'p1'] }, { blocks: ['q1'] }]]);
    }, 30_000);

    /** blockCells() with a second block, q2, in the second cell. */
    const twoPerCell = (): OutputBlockData[] => [
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, content: [[{ blocks: ['p1', 'p2'] }, { blocks: ['q1', 'q2'] }]] },
        content: ['p1', 'p2', 'q1', 'q2'],
      },
      P('p1', 'tbl'),
      P('p2', 'tbl'),
      P('q1', 'tbl'),
      P('q2', 'tbl'),
    ];

    it('reorders blocks inside a table cell that is not the first', async () => {
      const instance = await boot(twoPerCell());

      instance.blocks.moveTo('q2', { position: { before: 'q1' } });
      await nextFrames(2);

      expect(cellsOf()).toEqual(['p1@0', 'p2@0', 'q2@1', 'q1@1']);
      expect(flat(instance)).toEqual(['tbl^-', 'p1^tbl', 'p2^tbl', 'q2^tbl', 'q1^tbl']);
      expect(await savedCells(instance)).toMatchObject([[{ blocks: ['p1', 'p2'] }, { blocks: ['q2', 'q1'] }]]);
    }, 30_000);

    it.each([
      { name: 'after the first line of a cell', index: 2, afterId: 'p1', order: ['tbl', 'p1', 'n', 'p2', 'q1', 'q2'] },
      { name: 'before the first line of the table', index: 1, afterId: null, order: ['tbl', 'n', 'p1', 'p2', 'q1', 'q2'] },
      { name: 'after the last line of the table', index: 5, afterId: 'q2', order: ['tbl', 'p1', 'p2', 'q1', 'q2', 'n'] },
    ])('adds a line $name to the shared doc without the order of the whole document', async ({ index, afterId, order }) => {
      const instance = await boot(twoPerCell());
      const addBlock = vi.spyOn(instance.module.yjsManager, 'addBlock');
      const addBlockAt = vi.spyOn(instance.module.yjsManager, 'addBlockAt');
      const { id } = instance.blocks.insertInsideParent('tbl', index, { text: 'n' });

      expect(addBlock).not.toHaveBeenCalled();
      expect(addBlockAt).toHaveBeenCalledWith(expect.objectContaining({ id }), { parentId: 'tbl', afterId });
      expect(instance.module.yjsManager.toJSON().map(block => (block.id === id ? 'n' : block.id))).toEqual(order);
    }, 30_000);

    it('splits a line of a cell in the shared doc without the order of the whole document', async () => {
      const instance = await boot(twoPerCell());
      const addBlock = vi.spyOn(instance.module.yjsManager, 'addBlock');
      const tail = document.createDocumentFragment();

      tail.append('tail');
      vi.spyOn(instance.module.caret, 'extractFragmentFromCaretPosition').mockReturnValue(tail);
      instance.module.blockManager.currentBlockIndex = 1;
      const { id } = instance.module.blockManager.split();

      expect(addBlock).not.toHaveBeenCalled();
      expect(instance.module.yjsManager.toJSON().map(block => (block.id === id ? 'n' : block.id))).toEqual(['tbl', 'p1', 'n', 'p2', 'q1', 'q2']);
    }, 30_000);

    it('undo and redo of a reorder inside a table cell move the holders back and forth', async () => {
      const instance = await boot(twoPerCell());

      instance.blocks.moveTo('q2', { position: { before: 'q1' } });
      await nextFrames(2);
      await undoOnce(instance);

      expect(cellsOf()).toEqual(['p1@0', 'p2@0', 'q1@1', 'q2@1']);
      expect(await savedCells(instance)).toMatchObject([[{ blocks: ['p1', 'p2'] }, { blocks: ['q1', 'q2'] }]]);

      instance.history.redo();
      await nextFrames(3);

      expect(cellsOf()).toEqual(['p1@0', 'p2@0', 'q2@1', 'q1@1']);
      expect(await savedCells(instance)).toMatchObject([[{ blocks: ['p1', 'p2'] }, { blocks: ['q2', 'q1'] }]]);
    }, 30_000);

    it.each([
      { name: 'a no-op', act: (instance: TestEditor) => instance.blocks.moveTo('q2', { position: { before: 'q1' } }) },
      { name: 'a refused cross-cell index move', act: (instance: TestEditor) => instance.blocks.move(1, 3) },
    ])('$name inside a cell does not consume the preceding move undo step', async ({ act }) => {
      const instance = await boot(twoPerCell());

      instance.blocks.moveTo('q2', { position: { before: 'q1' } });
      await nextFrames(2);
      expect(cellsOf()).toEqual(['p1@0', 'p2@0', 'q2@1', 'q1@1']);

      act(instance);
      await nextFrames(2);
      await undoOnce(instance);

      expect(cellsOf()).toEqual(['p1@0', 'p2@0', 'q1@1', 'q2@1']);
      expect(await savedCells(instance)).toMatchObject([[{ blocks: ['p1', 'p2'] }, { blocks: ['q1', 'q2'] }]]);

      instance.history.redo();
      await nextFrames(3);

      expect(cellsOf()).toEqual(['p1@0', 'p2@0', 'q2@1', 'q1@1']);
      expect(await savedCells(instance)).toMatchObject([[{ blocks: ['p1', 'p2'] }, { blocks: ['q2', 'q1'] }]]);
    }, 30_000);

    it.each([
      { name: 'the first cell', from: 2, to: 1, cells: ['p2@0', 'p1@0', 'q1@1', 'q2@1'] },
      { name: 'the second cell', from: 4, to: 3, cells: ['p1@0', 'p2@0', 'q2@1', 'q1@1'] },
    ])('blocks.move reorders blocks inside $name', async ({ from, to, cells }) => {
      const instance = await boot(twoPerCell());

      instance.blocks.move(to, from);
      await nextFrames(2);

      expect(cellsOf()).toEqual(cells);
      expect(flat(instance).slice(1).map(entry => entry.split('^')[0])).toEqual(cells.map(entry => entry.split('@')[0]));
    }, 30_000);

    it.each([
      { name: 'the first cell', id: 'p2', cells: ['p2@0', 'p1@0', 'q1@1', 'q2@1'] },
      { name: 'the second cell', id: 'q2', cells: ['p1@0', 'p2@0', 'q2@1', 'q1@1'] },
    ])('keyboard move up reorders blocks inside $name', async ({ id, cells }) => {
      const instance = await boot(twoPerCell());
      const blockManager = instance.module.blockManager;

      blockManager.currentBlockIndex = blockManager.blocks.findIndex(block => block.id === id);
      blockManager.moveCurrentBlockUp();
      await nextFrames(2);

      expect(cellsOf()).toEqual(cells);
      expect(flat(instance).slice(1).map(entry => entry.split('^')[0])).toEqual(cells.map(entry => entry.split('@')[0]));
    }, 30_000);

    it.each([
      { name: 'up from the top', id: 'q1', move: 'moveCurrentBlockUp' as const },
      { name: 'down from the bottom', id: 'p2', move: 'moveCurrentBlockDown' as const },
    ])('keyboard move $name of a cell stays in its cell', async ({ id, move }) => {
      const instance = await boot(blockCells());
      const blockManager = instance.module.blockManager;
      const before = { flat: flat(instance), cells: cellsOf(), saved: await savedCells(instance) };

      blockManager.currentBlockIndex = blockManager.blocks.findIndex(block => block.id === id);
      blockManager[move]();
      await nextFrames(2);

      expect({ flat: flat(instance), cells: cellsOf(), saved: await savedCells(instance) }).toEqual(before);
    }, 30_000);

    it.each([
      { name: 'the start of the table', target: { parentId: 'tbl', position: 'start' as const } },
      { name: 'the end of the table', target: { parentId: 'tbl', position: 'end' as const } },
    ])('throws when a cell block moves to $name, which names no cell', async ({ target }) => {
      const instance = await boot(blockCells());
      const before = flat(instance);

      expect(thrownName(() => instance.blocks.moveTo('q1', target))).toBe('BlockPlacementError');
      expect(flat(instance)).toEqual(before);
    }, 30_000);

    // A block cannot change cells by index, as moveTo refuses it; move() never throws.
    it('blocks.move to another cell changes nothing', async () => {
      const instance = await boot(blockCells());
      const before = { flat: flat(instance), cells: cellsOf(), saved: await savedCells(instance) };

      instance.blocks.move(3, 1);
      await nextFrames(3);

      expect({ flat: flat(instance), cells: cellsOf(), saved: await savedCells(instance) }).toEqual(before);
    }, 30_000);

    it('throws and changes nothing when moving a root block into a table cell', async () => {
      const instance = await boot([...doc(), table('tbl')]);
      const before = flat(instance);
      const cellBlock = instance.module.blockManager.blocks.find(block => block.parentId === 'tbl');

      expect(thrownName(() => instance.blocks.moveTo('a', { position: { before: cellBlock?.id ?? '' } }))).toBe('BlockPlacementError');
      expect(flat(instance)).toEqual(before);
      await expect(instance.save()).resolves.toBeDefined();
    }, 30_000);

    it('throws when moving a block straight into a column_list', async () => {
      const instance = await boot([
        { id: 'cl', type: 'column_list', data: {}, content: ['k1'] },
        { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['x1'] },
        P('x1', 'k1'),
        P('r'),
      ]);

      expect(() => instance.blocks.moveTo('r', { parentId: 'cl', position: 'end' })).toThrow(/owns its children/);
    }, 30_000);

    it('reports parentId, oldParentId and previousSiblingId on block-moved', async () => {
      const instance = await boot();
      const seen = events(instance);

      instance.blocks.moveTo('a', { position: { after: 'c1' } });

      const moved = seen.filter(event => event.type === 'block-moved');

      // No event may report a placement the block does not have yet.
      expect(moved.map(event => ({ id: event.detail.target.id, ...pickMoved({ ...event.detail }) }))).toEqual([
        ...moved.slice(0, -1).map(event => ({ id: event.detail.target.id, parentId: undefined, oldParentId: undefined, previousSiblingId: undefined })),
        { id: 'a', parentId: 't', oldParentId: null, previousSiblingId: 'c1' },
      ]);

    }, 30_000);

    it('reports the placement of a same-parent moveTo', async () => {
      const instance = await boot();
      const seen = events(instance);

      instance.blocks.moveTo('c2', { position: { before: 'c1' } });

      const last = seen.filter(event => event.type === 'block-moved').at(-1);

      expect(last?.detail.target.id).toBe('c2');
      expect(pickMoved({ ...last?.detail })).toEqual({ parentId: 't', oldParentId: 't', previousSiblingId: null });
    }, 30_000);

    it('reports the placement of a plain blocks.move', async () => {
      const instance = await boot();
      const seen = events(instance);

      instance.blocks.move(2, 3);

      const last = seen.filter(event => event.type === 'block-moved').at(-1);

      expect(last?.detail.target.id).toBe('c2');
      expect(pickMoved({ ...last?.detail })).toEqual({ parentId: 't', oldParentId: 't', previousSiblingId: null });

      instance.blocks.move(3, 0);

      // t starts collapsed (open state is view state), so `a` lands after it, not hidden inside.
      expect(pickMoved({ ...seen.filter(event => event.type === 'block-moved').at(-1)?.detail })).toEqual({ parentId: null, oldParentId: null, previousSiblingId: 't' });
    }, 30_000);
  });

  describe('a block that takes no children', () => {
    const LEAF_DOC = (): OutputBlockData[] => [P('a'), { id: 'lf', type: 'leaf', data: {} }, P('b')];
    const LEAF_INITIAL = ['a^-', 'lf^-', 'b^-'];

    it('insertInsideParent throws and adds nothing', async () => {
      const instance = await boot(LEAF_DOC());

      expect(thrownName(() => instance.blocks.insertInsideParent('lf', 2, { text: 'n' }, 'paragraph', { id: 'n' }))).toBe('BlockPlacementError');
      expect(flat(instance)).toEqual(LEAF_INITIAL);
      expect(shared(instance)).toEqual(LEAF_INITIAL);
    }, 30_000);

    it('insertAt with it as the parent throws and adds nothing', async () => {
      const instance = await boot(LEAF_DOC());

      expect(() => instance.blocks.insertAt('paragraph', { text: 'n' }, { id: 'n', parentId: 'lf' })).toThrow(/takes no children/);
      expect(flat(instance)).toEqual(LEAF_INITIAL);
      expect(shared(instance)).toEqual(LEAF_INITIAL);
    }, 30_000);

    it('an insert with it as the placement parent throws and adds nothing', async () => {
      const instance = await boot(LEAF_DOC());

      expect(thrownName(() => instance.module.blockManager.insert({ id: 'n', tool: 'paragraph', placement: { parentId: 'lf', afterId: null } }))).toBe('BlockPlacementError');
      expect(flat(instance)).toEqual(LEAF_INITIAL);
      expect(shared(instance)).toEqual(LEAF_INITIAL);
    }, 30_000);

    it('moveTo into it throws and moves nothing', async () => {
      const instance = await boot(LEAF_DOC());

      expect(() => instance.blocks.moveTo('b', { parentId: 'lf', position: 'end' })).toThrow(/takes no children/);
      expect(flat(instance)).toEqual(LEAF_INITIAL);
    }, 30_000);

    it('insertMany puts a block naming it as parent at the root', async () => {
      const instance = await boot(LEAF_DOC());

      instance.blocks.insertMany([{ id: 'k', type: 'paragraph', data: { text: 'k' }, parent: 'lf' }], 2);

      const expected = ['a^-', 'lf^-', 'k^-', 'b^-'];

      expect(flat(instance)).toEqual(expected);
      expect(await saved(instance)).toEqual(expected);
      expect(shared(instance)).toEqual(expected);
    }, 30_000);

    it('setBlockParent onto it changes nothing', async () => {
      const instance = await boot(LEAF_DOC());

      instance.blocks.setBlockParent('b', 'lf');

      expect(flat(instance)).toEqual(LEAF_INITIAL);
      expect(await saved(instance)).toEqual(LEAF_INITIAL);
      expect(shared(instance)).toEqual(LEAF_INITIAL);
    }, 30_000);
  });

  describe('blocks.move', () => {
    it('lands a child moved out of its parent at the index it was given', async () => {
      const instance = await boot([P('q'), P('p', undefined, ['a', 'b']), P('a', 'p'), P('b', 'p', ['b1']), P('b1', 'b')]);

      instance.blocks.move(1, 3);

      expect(flat(instance)).toEqual(['q^-', 'b^-', 'b1^b', 'p^-', 'a^p']);
      await expect(instance.save()).resolves.toBeDefined();
    }, 30_000);

    it('adds no undo step when the block stays where it is', async () => {
      const instance = await boot([P('a'), P('b'), P('c')]);

      instance.blocks.move(2, 0);
      instance.module.yjsManager.stopCapturing();
      instance.blocks.move(1, 1);
      await undoOnce(instance);

      expect(roots(instance)).toEqual(['a', 'b', 'c']);
    }, 30_000);
  });

  describe('inside blocks.transact', () => {
    it('an insert and moves are one undo step, and redo re-applies them', async () => {
      const instance = await boot();

      instance.blocks.transact?.(() => {
        instance.blocks.insert('paragraph', { text: 'n' }, {}, 0, false, false, 'n');
        instance.blocks.moveTo('b', { position: { before: 'a' } });
        instance.blocks.moveTo('c2', { parentId: 't', position: { before: 'c1' } });
        instance.blocks.move(0, 2);
      });
      await nextFrames(2);

      const after = { flat: flat(instance), dom: dom(), shared: shared(instance) };

      await undoOnce(instance);

      expect(flat(instance)).toEqual(INITIAL);
      expect(shared(instance)).toEqual(INITIAL);
      expect(dom()).toEqual(['a<-', 't<-', 'c1<t', 'c2<t', 'b<-']);
      expect(await saved(instance)).toEqual(INITIAL);

      instance.history.redo();
      await nextFrames(3);

      expect({ flat: flat(instance), dom: dom(), shared: shared(instance) }).toEqual(after);
    }, 30_000);

    it('a reparent is one undo step with the rest of the transaction', async () => {
      const instance = await boot();

      instance.blocks.transact?.(() => {
        instance.blocks.insert('paragraph', { text: 'n' }, {}, 0, false, false, 'n');
        instance.blocks.moveTo('a', { parentId: 't', position: 'end' });
      });
      await nextFrames(2);

      expect(flat(instance)).toEqual(['n^-', 't^-', 'c1^t', 'c2^t', 'a^t', 'b^-']);

      await undoOnce(instance);

      expect(flat(instance)).toEqual(INITIAL);
      expect(shared(instance)).toEqual(INITIAL);
      expect(dom()).toEqual(['a<-', 't<-', 'c1<t', 'c2<t', 'b<-']);

      instance.history.redo();
      await nextFrames(3);

      expect(flat(instance)).toEqual(['n^-', 't^-', 'c1^t', 'c2^t', 'a^t', 'b^-']);
      expect(shared(instance)).toEqual(['n^-', 't^-', 'c1^t', 'c2^t', 'a^t', 'b^-']);
    }, 30_000);

    const snapshot = (instance: TestEditor): { flat: string[]; dom: string[]; shared: string[] } =>
      ({ flat: flat(instance), dom: dom(), shared: shared(instance) });

    /** plain move, then a tracked step; undo both, redo both. */
    const undoRedoAfterPlainMove = async (instance: TestEditor, plainMove: () => void, trackedStep: () => void): Promise<void> => {
      const initial = snapshot(instance);

      plainMove();
      await nextFrames(2);
      instance.module.yjsManager.stopCapturing();
      const afterPlain = snapshot(instance);

      instance.blocks.transact?.(trackedStep);
      await nextFrames(2);
      const afterStep = snapshot(instance);

      await undoOnce(instance);
      expect(snapshot(instance)).toEqual(afterPlain);
      await undoOnce(instance);
      expect(snapshot(instance)).toEqual(initial);
      instance.history.redo();
      await nextFrames(3);
      expect(snapshot(instance)).toEqual(afterPlain);
      instance.history.redo();
      await nextFrames(3);

      expect(snapshot(instance)).toEqual(afterStep);
    };

    // Yjs redoes a tracked order item after its tombstone's left neighbour,
    // and the plain move's redo puts its block there first.
    it.fails('redo of a moves-only transact after a plain move puts every block back', async () => {
      const instance = await boot();

      await undoRedoAfterPlainMove(
        instance,
        () => instance.blocks.moveTo('b', { position: { before: 'a' } }),
        () => {
          instance.blocks.moveTo('a', { parentId: 't', position: 'end' });
          instance.blocks.moveTo('c1', { position: { before: 'b' } });
        }
      );
    }, 30_000);

    // Same Yjs redo anchoring, through a tracked reparent. Also red on HEAD
    // before moves joined the step.
    it.fails('redo of a tracked reparent after a plain move puts the block back', async () => {
      const instance = await boot([P('b'), P('a'), T('t', ['c1', 'c2']), P('c1', 't'), P('c2', 't')]);

      await undoRedoAfterPlainMove(
        instance,
        () => instance.blocks.moveTo('b', { position: { after: 't' } }),
        () => instance.blocks.setBlockParent('c1', null)
      );
    }, 30_000);
  });

  describe('blocks.insert by index next to columns', () => {
    const columns = (): OutputBlockData[] => [
      { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
      { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['x'] },
      P('x', 'k1'),
      { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['y'] },
      P('y', 'k2'),
    ];

    it.each([
      { name: 'index 0 lands before the column list', index: 0, expected: ['n^-', 'cl^-', 'k1^cl', 'x^k1', 'k2^cl', 'y^k2'] },
      { name: 'the column list\'s first child slot lands at the top of the first column', index: 1, expected: ['cl^-', 'k1^cl', 'n^k1', 'x^k1', 'k2^cl', 'y^k2'] },
      { name: 'the first column\'s first child slot', index: 2, expected: ['cl^-', 'k1^cl', 'n^k1', 'x^k1', 'k2^cl', 'y^k2'] },
    ])('$name', async ({ index, expected }) => {
      const instance = await boot(columns());

      instance.blocks.insert('paragraph', { text: 'n' }, {}, index, false, false, 'n');

      expect(flat(instance)).toEqual(expected);
      expect(dom()).toEqual(domFor(expected));
      expect(await saved(instance)).toEqual(expected);
      expect(shared(instance)).toEqual(expected);
    }, 30_000);

    it('makes a column inserted at the column list\'s first child slot its first column', async () => {
      const instance = await boot(columns());

      instance.blocks.insert('column', {}, {}, 1, false, false, 'n');

      const expected = ['cl^-', 'n^cl', 'k1^cl', 'x^k1', 'k2^cl', 'y^k2'];

      expect(flat(instance).filter(entry => !entry.endsWith('^n'))).toEqual(expected);
      expect(contentOf(instance, 'cl')).toEqual(['n', 'k1', 'k2']);
    }, 30_000);

    it('lands in an empty column at the end of its slot', async () => {
      const instance = await boot([
        { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
        { id: 'k1', type: 'column', data: {}, parent: 'cl' },
        { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['y'] },
        P('y', 'k2'),
      ]);

      instance.blocks.insert('paragraph', { text: 'n' }, {}, 2, false, false, 'n');

      const expected = ['cl^-', 'k1^cl', 'n^k1', 'k2^cl', 'y^k2'];

      expect(flat(instance)).toEqual(expected);
      expect(await saved(instance)).toEqual(expected);
      expect(shared(instance)).toEqual(expected);
    }, 30_000);

    it('lands in the first column of a column list inside a collapsed toggle', async () => {
      const instance = await boot([
        { ...T('t', ['cl']), data: { text: 't', isOpen: false } },
        { id: 'cl', type: 'column_list', data: {}, parent: 't', content: ['k1'] },
        { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['x'] },
        P('x', 'k1'),
        P('z'),
      ]);

      // Index 2 is the column list's first child slot.
      instance.blocks.insert('header', { text: 'n', level: 2 }, {}, 2, false, false, 'n');

      const expected = ['t^-', 'cl^t', 'k1^cl', 'n^k1', 'x^k1', 'z^-'];

      expect(flat(instance)).toEqual(expected);
      expect(await saved(instance)).toEqual(expected);
      expect(shared(instance)).toEqual(expected);
    }, 30_000);
  });

  describe('list depth after a keyboard move', () => {
    it('keeps a list parent at its depth when it moves down past a paragraph with its nested item', async () => {
      const instance = await boot([
        P('a'),
        { id: 'x', type: 'list', data: { text: 'x', style: 'unordered' }, content: ['xc'] },
        { id: 'xc', type: 'list', data: { text: 'xc', style: 'unordered', depth: 1 }, parent: 'x' },
        P('b'),
      ]);

      instance.module.blockManager.currentBlockIndex = 0;
      instance.module.blockManager.moveCurrentBlockDown();

      const depths = (await instance.save()).blocks.map(block => [block.id, block.data.depth ?? 0]);

      expect(depths).toEqual([['x', 0], ['xc', 1], ['a', 0], ['b', 0]]);
    }, 30_000);
  });

  describe('a listener that edits the document while a move is announced', () => {
    const toggleDoc = (): OutputBlockData[] => [T('t', ['c1', 'c2']), P('c1', 't'), P('c2', 't'), P('p1'), P('p2')];
    /** The same tree under a paragraph, whose children sit flat after it. */
    const slotlessDoc = (): OutputBlockData[] => [P('t', undefined, ['c1', 'c2']), P('c1', 't'), P('c2', 't'), P('p1'), P('p2')];
    const moves: Array<{ name: string; run: (instance: TestEditor) => void }> = [
      { name: 'blocks.move', run: instance => instance.blocks.move(4, 0) },
      {
        name: 'a keyboard move',
        run: (instance) => {
          const blockManager = instance.module.blockManager;

          blockManager.currentBlockIndex = 0;
          blockManager.moveCurrentBlockDown();
        },
      },
      { name: 'blocks.moveTo', run: instance => instance.blocks.moveTo('t', { position: { after: 'p2' } }) },
    ];

    /** Runs `edit` once, inside the first block-moved listener call. */
    const onFirstMove = (instance: TestEditor, edit: () => void): void => {
      const dispatcher = (instance.module.blockManager as unknown as { eventsDispatcher: Dispatcher }).eventsDispatcher;
      const state = { done: false };

      dispatcher.on(BlockChanged, ({ event }) => {
        if (event.type !== 'block-moved' || state.done) {
          return;
        }
        state.done = true;
        edit();
      });
    };

    const domIds = (): string[] =>
      Array.from(holder?.querySelectorAll('[data-blok-id]') ?? []).map(element => element.getAttribute('data-blok-id') ?? '?');

    it.each(moves.flatMap(move => [
      { doc: 'a toggle', blocks: toggleDoc, ...move },
      { doc: 'a paragraph with children', blocks: slotlessDoc, ...move },
    ]))('keeps a move made by the listener during $name of $doc', async ({ blocks, run }) => {
      const instance = await boot(blocks());

      onFirstMove(instance, () => instance.blocks.move(0, instance.blocks.getBlockIndex('p2') ?? -1));
      run(instance);
      await nextFrames(2);

      expect(instance.module.blockManager.blocks.map(block => block.id)).toEqual(domIds());
    }, 30_000);

    it.each(moves.flatMap(move => [
      { doc: 'a toggle', blocks: toggleDoc, ...move },
      { doc: 'a paragraph with children', blocks: slotlessDoc, ...move },
    ]))('keeps a block the listener inserts during $name of $doc', async ({ blocks, run }) => {
      const instance = await boot(blocks());

      onFirstMove(instance, () => instance.blocks.insert('paragraph', { text: 'n' }, {}, 1, false, false, 'n'));
      run(instance);
      await nextFrames(2);

      expect(instance.module.blockManager.blocks.map(block => block.id)).toEqual(domIds());
      expect(instance.module.blockManager.blocks.map(block => block.id)).toContain('n');
    }, 30_000);
  });

  /** `id^parent` entries as `id<container` DOM entries: toggle children sit in its slot. */
  const domFor = (expected: string[]): string[] => expected.map(entry => entry.replace('^', '<'));

  describe('BlockManager.insert with a placement', () => {
    const cases: Array<{ name: string; placement: { parentId: string | null; afterId: string | null }; expected: string[] }> = [
      { name: 'the root start', placement: { parentId: null, afterId: null }, expected: ['n^-', ...INITIAL] },
      { name: 'after the toggle, past its subtree', placement: { parentId: null, afterId: 't' }, expected: ['a^-', 't^-', 'c1^t', 'c2^t', 'n^-', 'b^-'] },
      { name: 'the first child of the toggle', placement: { parentId: 't', afterId: null }, expected: ['a^-', 't^-', 'n^t', 'c1^t', 'c2^t', 'b^-'] },
      { name: 'between two children', placement: { parentId: 't', afterId: 'c1' }, expected: ['a^-', 't^-', 'c1^t', 'n^t', 'c2^t', 'b^-'] },
    ];

    it.each(cases)('puts the block at $name in memory, DOM, save and the shared doc', async ({ placement, expected }) => {
      const instance = await boot();

      instance.module.blockManager.currentBlockIndex = 0;
      const block = instance.module.blockManager.insert({ id: 'n', tool: 'paragraph', data: { text: 'n' }, placement });

      expect(flat(instance)).toEqual(expected);
      expect(block.parentId).toBe(placement.parentId);
      expect(contentOf(instance, 't')).toEqual(expected.filter(entry => entry.endsWith('^t')).map(entry => entry.split('^')[0]));
      expect(dom()).toEqual(domFor(expected));
      expect(await saved(instance)).toEqual(expected);
      expect(shared(instance)).toEqual(expected);
    }, 30_000);

    it('reports the placement and the final index on block-added', async () => {
      const instance = await boot();
      const seen = events(instance);

      instance.module.blockManager.insert({ id: 'n', tool: 'paragraph', placement: { parentId: 't', afterId: 'c1' } });

      const added = seen.filter(event => event.type === 'block-added').at(-1);

      expect({ index: indexOf(added), ...pick({ ...added?.detail }) }).toEqual({ index: 3, parentId: 't', previousSiblingId: 'c1' });
    }, 30_000);

    it('writes the placement to the shared doc, not a flat index', async () => {
      const instance = await boot();
      const addBlock = vi.spyOn(instance.module.yjsManager, 'addBlock');
      const addBlockAt = vi.spyOn(instance.module.yjsManager, 'addBlockAt');

      instance.module.blockManager.insert({ id: 'n', tool: 'paragraph', placement: { parentId: 't', afterId: 'c1' } });

      expect(addBlock).not.toHaveBeenCalled();
      expect(addBlockAt).toHaveBeenCalledWith(expect.objectContaining({ id: 'n' }), { parentId: 't', afterId: 'c1' });
    }, 30_000);

    it('demotes a tool the parent does not allow', async () => {
      const instance = await boot([...doc(), { id: 'o', type: 'only', data: {} }]);

      const block = instance.module.blockManager.insert({ id: 'n', tool: 'header', placement: { parentId: 'o', afterId: null } });

      expect(block.name).toBe('paragraph');
      expect(block.parentId).toBe('o');
    }, 30_000);

    it('is one undo step', async () => {
      const instance = await boot();

      instance.module.blockManager.insert({ id: 'n', tool: 'paragraph', placement: { parentId: 't', afterId: 'c1' } });
      await undoOnce(instance);

      expect(await saved(instance)).toEqual(INITIAL);
      expect(shared(instance)).toEqual(INITIAL);
    }, 30_000);
  });

  describe('insertInsideParent', () => {
    // Flat indexes into INITIAL: 2 = the toggle's first child slot, 3 = between c1 and c2, 4 = after c2.
    const cases = [
      { name: 'the start', index: 2, expected: ['a^-', 't^-', 'n^t', 'c1^t', 'c2^t', 'b^-'] },
      { name: 'the middle', index: 3, expected: ['a^-', 't^-', 'c1^t', 'n^t', 'c2^t', 'b^-'] },
      { name: 'the end', index: 4, expected: ['a^-', 't^-', 'c1^t', 'c2^t', 'n^t', 'b^-'] },
    ];

    it.each(cases)('puts the child at $name in memory, DOM, save and the shared doc', async ({ index, expected }) => {
      const instance = await boot();

      instance.blocks.insertInsideParent('t', index, { text: 'n' }, 'paragraph', { id: 'n' });

      expect(flat(instance)).toEqual(expected);
      expect(contentOf(instance, 't')).toEqual(expected.filter(entry => entry.endsWith('^t')).map(entry => entry.split('^')[0]));
      expect(dom()).toEqual(domFor(expected));
      expect(await saved(instance)).toEqual(expected);
      expect(shared(instance)).toEqual(expected);
    }, 30_000);

    it('lands after the whole subtree of the child it would split, and says so', async () => {
      const instance = await boot([T('t', ['c1', 'c2']), P('c1', 't', ['c1a']), P('c1a', 'c1'), P('c2', 't')]);
      const seen = events(instance);

      // Index 2 is between c1 and its own child c1a.
      instance.blocks.insertInsideParent('t', 2, { text: 'n' }, 'paragraph', { id: 'n' });

      const expected = ['t^-', 'c1^t', 'c1a^c1', 'n^t', 'c2^t'];
      const added = seen.filter(event => event.type === 'block-added').at(-1);

      expect({ index: indexOf(added), ...pick({ ...added?.detail }) }).toEqual({ index: 3, parentId: 't', previousSiblingId: 'c1' });
      expect(flat(instance)).toEqual(expected);
      expect(await saved(instance)).toEqual(expected);
      expect(shared(instance)).toEqual(expected);
    }, 30_000);

    it('writes the placement to the shared doc, not a flat index', async () => {
      const instance = await boot();
      const addBlock = vi.spyOn(instance.module.yjsManager, 'addBlock');
      const addBlockAt = vi.spyOn(instance.module.yjsManager, 'addBlockAt');

      instance.blocks.insertInsideParent('t', 3, { text: 'n' }, 'paragraph', { id: 'n' });

      expect(addBlock).not.toHaveBeenCalled();
      expect(addBlockAt).toHaveBeenCalledWith(expect.objectContaining({ id: 'n' }), { parentId: 't', afterId: 'c1' });
    }, 30_000);

    it('hides a child added to a collapsed toggle', async () => {
      const instance = await boot([P('a'), { ...T('t', ['c1']), data: { text: 't', isOpen: false } }, P('c1', 't')]);

      const block = instance.blocks.insertInsideParent('t', 3, { text: 'n' }, 'paragraph', { id: 'n' });

      expect(block.holder.classList.contains('hidden')).toBe(true);
      expect(await saved(instance)).toEqual(['a^-', 't^-', 'c1^t', 'n^t']);
    }, 30_000);

    it.each([
      { name: 'insertInsideParent', insert: (instance: TestEditor) => instance.blocks.insertInsideParent('t', 3, { text: 'n' }, 'paragraph', { id: 'n' }) },
      { name: 'insertAt', insert: (instance: TestEditor) => instance.blocks.insertAt('paragraph', { text: 'n' }, { id: 'n', parentId: 't' }) },
    ])('a reparent right after $name still announces its move', async ({ insert }) => {
      const instance = await boot();
      const seen = events(instance);
      const moving = instance.module.blockManager.blocks.find(block => block.id === 'b');

      if (moving === undefined) {
        throw new Error('no block b');
      }

      const call = vi.spyOn(moving, 'call');

      insert(instance);
      instance.blocks.setBlockParent('b', 't');

      expect(seen.filter(event => event.type === 'block-moved').map(event => event.detail.target.id)).toEqual(['b']);
      expect(call).toHaveBeenCalledWith('moved', expect.anything());
    }, 30_000);

    it('is one undo step and redoes', async () => {
      const instance = await boot();

      instance.blocks.insertInsideParent('t', 3, { text: 'n' }, 'paragraph', { id: 'n' });
      await undoOnce(instance);

      expect(await saved(instance)).toEqual(INITIAL);

      instance.history.redo();
      await nextFrames(3);

      expect(await saved(instance)).toEqual(['a^-', 't^-', 'c1^t', 'n^t', 'c2^t', 'b^-']);
    }, 30_000);
  });

  describe('split', () => {
    /** The new block's id replaced by `n`. */
    const named = (entries: string[], newId: string): string[] =>
      entries.map(entry => entry.replace(newId, 'n'));

    const newIdOf = (instance: TestEditor, before: string[]): string =>
      instance.module.blockManager.blocks.find(block => !before.includes(block.id))?.id ?? '?';

    it.each([
      {
        name: 'a root toggle with children',
        blocks: [T('t', ['c1']), P('c1', 't'), P('z')],
        target: 't',
        tool: 'toggle',
        expected: ['t^-', 'c1^t', 'n^-', 'z^-'],
      },
      {
        name: 'a root paragraph with children',
        blocks: [P('x', undefined, ['x1']), P('x1', 'x'), P('y')],
        target: 'x',
        tool: 'paragraph',
        expected: ['x^-', 'x1^x', 'n^-', 'y^-'],
      },
      {
        name: 'a nested paragraph with children',
        blocks: [T('t', ['c1', 'c2']), P('c1', 't', ['c1a']), P('c1a', 'c1'), P('c2', 't'), P('z')],
        target: 'c1',
        tool: 'paragraph',
        expected: ['t^-', 'c1^t', 'c1a^c1', 'n^t', 'c2^t', 'z^-'],
      },
    ])('puts the tail of $name after its subtree, as its next sibling', async ({ blocks, target, tool, expected }) => {
      const instance = await boot(blocks);
      const before = instance.module.blockManager.blocks.map(block => block.id);
      const index = instance.blocks.getBlockIndex(target) ?? -1;

      instance.blocks.splitBlock(target, { text: target }, tool, { text: 'n' }, index + 1);

      const newId = newIdOf(instance, before);

      expect(named(await saved(instance), newId)).toEqual(expected);
      expect(named(flat(instance), newId)).toEqual(expected);
      expect(named(shared(instance), newId)).toEqual(expected);
      expect(named(dom(), newId)).toEqual(domFor(expected).map(entry => entry.replace(/<x$/, '<-').replace(/<c1$/, '<t')));
    }, 30_000);

    it('puts the tail of a Tab-nested list item after its own nested items', async () => {
      const L = (id: string, depth: number, parent?: string, content?: string[]): OutputBlockData => ({
        id,
        type: 'list',
        data: { text: id, style: 'unordered', depth },
        ...(parent !== undefined ? { parent } : {}),
        ...(content !== undefined ? { content } : {}),
      });
      const instance = await boot([L('l', 0, undefined, ['m']), L('m', 1, 'l', ['m1']), L('m1', 2, 'm'), L('z', 0)]);
      const before = instance.module.blockManager.blocks.map(block => block.id);
      const index = instance.blocks.getBlockIndex('m') ?? -1;

      instance.blocks.splitBlock('m', { text: 'm' }, 'list', { text: 'tail', style: 'unordered', depth: 1 }, index + 1);

      const newId = newIdOf(instance, before);
      const expected = ['l^-', 'm^l', 'm1^m', 'n^l', 'z^-'];

      expect(named(dom(), newId).map(entry => entry.split('<')[0])).toEqual(['l', 'm', 'm1', 'n', 'z']);
      expect(named(flat(instance), newId)).toEqual(expected);
      expect(named(await saved(instance), newId)).toEqual(expected);
      expect(named(shared(instance), newId)).toEqual(expected);
    }, 30_000);

    it('writes the split tail to the shared doc as the next sibling', async () => {
      const instance = await boot();
      const addBlock = vi.spyOn(instance.module.yjsManager, 'addBlock');
      const addBlockAt = vi.spyOn(instance.module.yjsManager, 'addBlockAt');

      instance.blocks.splitBlock('c1', { text: 'c' }, 'paragraph', { text: '1' }, 3);

      expect(addBlock).not.toHaveBeenCalled();
      expect(addBlockAt).toHaveBeenCalledWith(expect.objectContaining({ type: 'paragraph' }), { parentId: 't', afterId: 'c1' });
    }, 30_000);

    it('is one undo step and redoes for a block with children', async () => {
      const instance = await boot([T('t', ['c1']), P('c1', 't'), P('z')]);

      instance.blocks.splitBlock('t', { text: 't' }, 'toggle', { text: 'n' }, 1);
      await undoOnce(instance);

      expect(await saved(instance)).toEqual(['t^-', 'c1^t', 'z^-']);

      instance.history.redo();
      await nextFrames(3);

      expect((await saved(instance)).filter(entry => !['t^-', 'c1^t', 'z^-'].includes(entry))).toHaveLength(1);
      expect((await saved(instance)).slice(0, 2)).toEqual(['t^-', 'c1^t']);
    }, 30_000);

    it('splits a root paragraph with children on Enter (BlockManager.split) after its subtree', async () => {
      const instance = await boot([P('x', undefined, ['x1']), P('x1', 'x'), P('y')]);
      const before = instance.module.blockManager.blocks.map(block => block.id);
      const tail = document.createDocumentFragment();

      tail.append('tail');
      vi.spyOn(instance.module.caret, 'extractFragmentFromCaretPosition').mockReturnValue(tail);
      instance.module.blockManager.currentBlockIndex = 0;

      instance.module.blockManager.split();

      const newId = newIdOf(instance, before);
      const expected = ['x^-', 'x1^x', 'n^-', 'y^-'];

      expect(named(await saved(instance), newId)).toEqual(expected);
      expect(named(shared(instance), newId)).toEqual(expected);
      expect(named(dom(), newId)).toEqual(['x<-', 'x1<-', 'n<-', 'y<-']);
    }, 30_000);
  });

  describe('a replacement takes the replaced child\'s place', () => {
    it.each([
      { name: 'the first child', target: 'c1', expected: ['a^-', 't^-', 'n^t', 'c2^t', 'b^-'] },
      { name: 'the last child', target: 'c2', expected: ['a^-', 't^-', 'c1^t', 'n^t', 'b^-'] },
    ])('insertAt replace of $name', async ({ target, expected }) => {
      const instance = await boot();

      instance.blocks.insertAt('header', { text: 'n', level: 2 }, { id: 'n', replace: target });

      expect(flat(instance)).toEqual(expected);
      expect(contentOf(instance, 't')).toEqual(expected.filter(entry => entry.endsWith('^t')).map(entry => entry.split('^')[0]));
      expect(dom()).toEqual(domFor(expected));
      expect(await saved(instance)).toEqual(expected);
      expect(shared(instance)).toEqual(expected);
    }, 30_000);

    it('convert keeps the child in its slot', async () => {
      const instance = await boot();

      await instance.blocks.convert('c1', 'header');
      await nextFrames(2);

      const converted = instance.module.blockManager.blocks[2];
      const expected = ['a^-', 't^-', 'c1^t', 'c2^t', 'b^-'];

      expect(converted.name).toBe('header');
      expect(flat(instance)).toEqual(expected);
      expect(contentOf(instance, 't')).toEqual(['c1', 'c2']);
      expect(dom()).toEqual(domFor(expected));
      expect(await saved(instance)).toEqual(expected);
      expect(shared(instance)).toEqual(expected);
    }, 30_000);

    it('stays hidden in a collapsed toggle', async () => {
      const instance = await boot([P('a'), { ...T('t', ['c1', 'c2']), data: { text: 't', isOpen: false } }, P('c1', 't'), P('c2', 't')]);

      const block = instance.blocks.insertAt('header', { text: 'n', level: 2 }, { id: 'n', replace: 'c1' });

      expect(block.holder.classList.contains('hidden')).toBe(true);
      expect(await saved(instance)).toEqual(['a^-', 't^-', 'n^t', 'c2^t']);
    }, 30_000);

    it('is one undo step', async () => {
      const instance = await boot();

      instance.blocks.insertAt('header', { text: 'n', level: 2 }, { id: 'n', replace: 'c1' });
      await undoOnce(instance);

      expect(await saved(instance)).toEqual(INITIAL);
      expect(shared(instance)).toEqual(INITIAL);
    }, 30_000);
  });
});

/** The `index` of a block-added event. */
const indexOf = (event: BlockMutationEvent | undefined): unknown =>
  event !== undefined && 'index' in event.detail ? event.detail.index : undefined;

/** The placement fields of a block-added detail. */
const pick = (detail: Record<string, unknown>): { parentId?: unknown; previousSiblingId?: unknown } => {
  return { parentId: detail.parentId, previousSiblingId: detail.previousSiblingId };
};

/** A block's actual parent and previous sibling, as block-added reports them. */
const pickActual = (instance: TestEditor, id: string): { parentId: unknown; previousSiblingId: unknown } => {
  const blocks = instance.module.blockManager.blocks;
  const block = blocks.find(candidate => candidate.id === id);
  const parentId = block?.parentId ?? null;
  const siblings = blocks.filter(candidate => candidate.parentId === parentId).map(candidate => candidate.id);
  const at = siblings.indexOf(id);

  return { parentId, previousSiblingId: at > 0 ? siblings[at - 1] : null };
};

/** The placement fields of a block-moved detail. */
const pickMoved = (detail: Record<string, unknown>): { parentId?: unknown; oldParentId?: unknown; previousSiblingId?: unknown } => {
  return { parentId: detail.parentId, oldParentId: detail.oldParentId, previousSiblingId: detail.previousSiblingId };
};
