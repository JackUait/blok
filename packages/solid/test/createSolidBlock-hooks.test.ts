import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoveEvent } from '@/types';
import { BlockToolAdapter } from '../../../src/components/tools/block';
import type { CreateSolidBlockSpec, SolidBlockToolContext } from '../src/block-types';
import { createSolidBlock } from '../src/createSolidBlock';
import { solid } from '../src/solid-runtime';
import { CounterBlock, type CounterData } from './fixtures/components';
import { cleanup, renderView } from './fixtures/harness';
import { fakeEditor, type FakeEditor } from './fixtures/tool-options';

type Context = SolidBlockToolContext<CounterData>;

const HOOKS = [
  'onPaste', 'merge', 'validate', 'renderSettings', 'getContentOffset', 'onNavigationEscape',
  'pageHeaderActions', 'confirmDelete', 'contentBlockIds', 'isLocked',
] as const;

const make = (hooks: Partial<CreateSolidBlockSpec<CounterData>> = {}) =>
  createSolidBlock<CounterData>({
    type: 'counter',
    propSchema: { count: { default: 0 }, label: { default: 'n' } },
    component: CounterBlock,
    ...hooks,
  });

const adapterOf = (constructable: ReturnType<typeof make>): BlockToolAdapter =>
  new BlockToolAdapter({
    name: 'counter',
    constructable,
    config: {},
    api: {},
    isDefault: false,
    isInternal: false,
    defaultPlaceholder: false,
  } as unknown as ConstructorParameters<typeof BlockToolAdapter>[0]);

describe('tool hooks of createSolidBlock', () => {
  let editor: FakeEditor;

  beforeEach(() => {
    vi.clearAllMocks();
    editor = fakeEditor();
  });

  afterEach(async () => {
    editor.detach();
    await cleanup();
    vi.restoreAllMocks();
  });

  it.each(HOOKS)('has %s only when the spec gives it', (name) => {
    expect(name in new (make())(editor.options())).toBe(false);
    expect(typeof new (make({ [name]: () => undefined }))(editor.options())[name]).toBe('function');
  });

  it('gives each hook the block first and then the arguments of core', async () => {
    const calls: Array<[string, unknown[]]> = [];
    const spy = (name: string, answer: unknown) => (_context: Context, ...args: unknown[]) => {
      calls.push([name, args]);

      return answer;
    };
    const offset = { left: 4 };
    const Tool = make({
      validate: spy('validate', false),
      renderSettings: spy('renderSettings', []),
      getContentOffset: spy('getContentOffset', offset),
      onNavigationEscape: spy('onNavigationEscape', true),
      pageHeaderActions: spy('pageHeaderActions', []),
      confirmDelete: spy('confirmDelete', Promise.resolve(false)),
      contentBlockIds: spy('contentBlockIds', ['x']),
      isLocked: spy('isLocked', true),
    } as unknown as Partial<CreateSolidBlockSpec<CounterData>>);
    const tool = new Tool(editor.options());
    const element = document.createElement('p');
    const escape = new KeyboardEvent('keydown', { key: 'Escape' });

    expect(tool.validate?.({ count: 1 })).toBe(false);
    expect(tool.renderSettings?.()).toEqual([]);
    expect(tool.getContentOffset?.(element)).toBe(offset);
    expect(tool.onNavigationEscape?.(escape)).toBe(true);
    expect(tool.pageHeaderActions?.()).toEqual([]);
    await expect(tool.confirmDelete?.(['b1'])).resolves.toBe(false);
    expect(tool.contentBlockIds?.()).toEqual(['x']);
    expect(tool.isLocked?.()).toBe(true);
    expect(calls).toEqual([
      ['validate', [{ count: 1 }]],
      ['renderSettings', []],
      ['getContentOffset', [element]],
      ['onNavigationEscape', [escape]],
      ['pageHeaderActions', []],
      ['confirmDelete', [['b1']]],
      ['contentBlockIds', []],
      ['isLocked', []],
    ]);
  });

  it('has the current data, config and read-only state in the context', async () => {
    const seen: Context[] = [];
    const Tool = make({
      isLocked: (context) => {
        seen.push(context);

        return false;
      },
    });
    const options = editor.options({ config: { accent: 'red' }, toolName: 'counter' });
    const tool = new Tool(options);

    tool.render();
    await tool.setData({ count: 7 });
    tool.setReadOnly(true);
    editor.registry.setToolConfig('counter', { accent: 'blue' });
    tool.isLocked?.();

    expect(seen[0]).toMatchObject({ data: { count: 7 }, readOnly: true, config: { accent: 'blue' } });
    expect(seen[0].block).toBe(options.block);
    expect(seen[0].api).toBe(options.api);
  });

  it('merges the next block and has drawn the result when merge returns', () => {
    const Tool = make({ merge: ({ data, commit }, next) => commit({ label: `${data.label}${next.label ?? ''}` }) });
    const tool = new Tool(editor.options({ data: { label: 'a' } }));
    const host = tool.render();

    tool.merge?.({ label: 'b' });

    expect(host.querySelector('.view')?.textContent).toBe('ab:0');
    expect(tool.save()).toMatchObject({ label: 'ab' });
  });

  it('settles the promise of merge after the draw, also when it runs in an effect', async () => {
    const Tool = make({ merge: ({ commit }, next) => commit({ label: next.label }) });
    const tool = new Tool(editor.options());
    const host = tool.render();
    const seen: Promise<string | null | undefined>[] = [];

    renderView(() => {
      solid.effect(
        () => 1,
        () => {
          seen.push(Promise.resolve(tool.merge?.({ label: 'b' })).then(() => host.querySelector('.view')?.textContent));
        }
      );

      return null;
    });

    expect(await Promise.all(seen)).toEqual(['b:0']);
  });

  it('fills the block from a paste, and takes the paste rules in core', () => {
    const onPaste: CreateSolidBlockSpec<CounterData>['onPaste'] = ({ commit }, event) =>
      commit({ label: (event as unknown as { detail: { data: HTMLElement } }).detail.data.textContent ?? '' });
    const pasteConfig = { tags: ['ASIDE'] };
    const Tool = make({ onPaste, statics: { pasteConfig } });
    const tool = new Tool(editor.options());
    const data = document.createElement('aside');

    data.textContent = 'pasted';
    tool.onPaste?.(new CustomEvent('tag', { detail: { data } }));

    expect(tool.save()).toMatchObject({ label: 'pasted' });
    expect(adapterOf(Tool).hasOnPasteHandler).toBe(true);
    expect(adapterOf(make({ statics: { pasteConfig } })).hasOnPasteHandler).toBe(false);
  });

  it('lets a throw of isLocked reach core, which counts it as locked', () => {
    const Tool = make({
      isLocked: () => {
        throw new Error('no answer');
      },
    });

    expect(() => new Tool(editor.options()).isLocked?.()).toThrow('no answer');
  });

  it('hands the move event to onMoved', () => {
    const onMoved = vi.fn();
    const options = editor.options();
    const event = { detail: { fromIndex: 1, toIndex: 3 } } as unknown as MoveEvent;

    new (make({ onMoved }))(options).moved(event);

    expect(onMoved).toHaveBeenCalledWith(options.block, event);
  });
});
