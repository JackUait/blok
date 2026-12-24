/**
 * The core tool hooks an Angular block may implement in its spec. Core asks the
 * tool whether some of them exist, so a block without one must not have it.
 */
import { ApplicationRef, ChangeDetectionStrategy, Component, EnvironmentInjector, ErrorHandler, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, BlockAPI } from '@/types';
import type { BlockOrigin, BlockToolConstructorOptions, MoveEvent, PasteEvent } from '@/types/tools';
import { BLOK_BLOCK_CONTEXT, type AngularBlockRenderContext } from '../../../packages/angular/src/block-context';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY,
  BLOK_TOOL_NAME_CONFIG_KEY,
  createBlockPortalRegistry,
  type BlockPortalRegistry,
} from '../../../packages/angular/src/block-portal-registry';
import { createAngularBlock, type CreateAngularBlockSpec } from '../../../packages/angular/src/createAngularBlock';
import { BlockToolAdapter } from '../../../src/components/tools/block';

type Data = { text: string };
type Config = { max: number };
type Spec = CreateAngularBlockSpec<Data, Config>;

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Default,
  template: `<p>{{ ctx.data().text }}|{{ ctx.config().max }}</p>`,
})
class NoteComponent {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<Data, Config>;
}

const block = { id: 'b1', dispatchChange: vi.fn(), getChildren: () => [] } as unknown as BlockAPI;
const api = { blocks: { isPointerDragActive: false } } as unknown as API;

const createClass = (hooks: Partial<Spec>): ReturnType<typeof createAngularBlock<Data, Config>> =>
  createAngularBlock<Data, Config>({
    type: 'note',
    propSchema: { text: { default: '' } },
    component: NoteComponent,
    ...hooks,
  });

const createTool = (
  hooks: Partial<Spec>,
  options: Partial<BlockToolConstructorOptions> = {}
): InstanceType<ReturnType<typeof createClass>> => {
  const Tool = createClass(hooks);

  return new Tool({ data: { text: 'one' }, block, api, readOnly: false, config: { max: 3 }, ...options });
};

const createRegistry = (): BlockPortalRegistry => createBlockPortalRegistry(
  TestBed.inject(EnvironmentInjector),
  TestBed.inject(ApplicationRef),
  TestBed.inject(ErrorHandler)
);

const key = new KeyboardEvent('keydown', { key: 'Escape' });
const paste = new CustomEvent('tag', { detail: { data: document.createElement('hr') } }) as PasteEvent;
const hovered = document.createElement('div');

const HOOKS = [
  { name: 'onPaste', args: [paste], answer: undefined },
  { name: 'merge', args: [{ text: 'two' }], answer: undefined },
  { name: 'validate', args: [{ text: '' }], answer: false },
  { name: 'renderSettings', args: [], answer: { title: 'Item' } },
  { name: 'getContentOffset', args: [hovered], answer: { left: 4 } },
  { name: 'onNavigationEscape', args: [key], answer: true },
  { name: 'pageHeaderActions', args: [], answer: [] },
  { name: 'confirmDelete', args: [['b1']], answer: false },
  { name: 'contentBlockIds', args: [], answer: ['r1'] },
  { name: 'isLocked', args: [], answer: true },
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  TestBed.configureTestingModule({});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('block tool hooks in a createAngularBlock spec', () => {
  it.each(HOOKS)('$name gets the tool context first, then what core passed, and its answer goes back', ({ name, args, answer }) => {
    const hook = vi.fn(() => answer);
    const tool = createTool({ [name]: hook });
    const method: unknown = Reflect.get(tool, name);

    if (typeof method !== 'function') {
      throw new Error(`${name} is not on the tool`);
    }

    expect(Reflect.apply(method, tool, [...args])).toEqual(answer);
    expect(hook).toHaveBeenCalledWith(
      expect.objectContaining({ block, api, data: { text: 'one' }, readOnly: false, config: { max: 3 } }),
      ...args
    );
  });

  it.each(HOOKS)('$name is absent when the spec leaves it out', ({ name }) => {
    expect(name in createTool({})).toBe(false);
  });

  it('merge commits through the context, and the block shows and saves the merged data', () => {
    const registry = createRegistry();
    const tool = createTool({
      merge: ({ data, commit }, incoming) => {
        commit({ text: `${data.text} ${incoming.text}` });
      },
    }, { config: { max: 3, [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry } });
    const host = tool.render();

    tool.merge?.({ text: 'two' });

    expect(tool.save()).toEqual({ text: 'one two' });
    expect(host.textContent).toBe('one two|3');
    registry.destroyAll();
  });

  it('sees data and read-only as they are now, not as constructed', async () => {
    const isLocked = vi.fn(() => false);
    const tool = createTool({ isLocked });

    await tool.setData({ text: 'later' });
    tool.setReadOnly(true);
    tool.isLocked?.();

    expect(isLocked).toHaveBeenCalledWith(expect.objectContaining({ data: { text: 'later' }, readOnly: true }));
  });

  it('sees the latest config', () => {
    const registry = createRegistry();
    const isLocked = vi.fn(() => false);
    const tool = createTool({ isLocked }, {
      config: { max: 3, [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry, [BLOK_TOOL_NAME_CONFIG_KEY]: 'note' },
    });

    registry.setToolConfig('note', { max: 9 });
    tool.isLocked?.();

    expect(isLocked).toHaveBeenCalledWith(expect.objectContaining({ config: { max: 9 } }));
  });

  it('lets core register the paste tags of a block with onPaste', () => {
    const adapterFor = (hooks: Partial<Spec>): BlockToolAdapter => new BlockToolAdapter({
      name: 'note',
      constructable: createClass({ statics: { pasteConfig: { tags: ['HR'] } }, ...hooks }),
      config: {},
      api,
      isDefault: false,
      isInternal: false,
      defaultPlaceholder: false,
    });

    expect(adapterFor({ onPaste: () => undefined }).hasOnPasteHandler).toBe(true);
    expect(adapterFor({}).hasOnPasteHandler).toBe(false);
  });

  it('onMoved gets the move event', () => {
    const onMoved = vi.fn();
    const event: MoveEvent = { fromIndex: 0, toIndex: 2, isGroupMove: true };

    createTool({ onMoved }).moved(event);

    expect(onMoved).toHaveBeenCalledWith(block, event);
  });
});

describe('the block component', () => {
  it('reads the tool config without the keys of the adapter', () => {
    const registry = createRegistry();
    const seen: unknown[] = [];

    @Component({ standalone: true, changeDetection: ChangeDetectionStrategy.Default, template: '' })
    class ConfigProbe {
      constructor() {
        seen.push(inject(BLOK_BLOCK_CONTEXT).config());
      }
    }

    createTool({ component: ConfigProbe }, {
      config: { max: 3, [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry, [BLOK_TOOL_NAME_CONFIG_KEY]: 'note' },
    }).render();

    expect(seen).toEqual([{ max: 3 }]);
    registry.destroyAll();
  });
});

describe('replaySource in the mounted context', () => {
  it.each<[BlockOrigin, 'history' | 'remote' | undefined]>([
    ['replay', 'history'],
    ['replay', 'remote'],
    ['user', undefined],
  ])('for origin %s is %s', (origin, replaySource) => {
    const registry = createRegistry();
    const onMounted = vi.fn();
    const tool = createTool({ onMounted }, {
      origin,
      ...(replaySource === undefined ? {} : { replaySource }),
      config: { [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry },
    });

    tool.render();
    tool.rendered();

    expect(onMounted).toHaveBeenCalledWith(block, {
      origin,
      api,
      ...(replaySource === undefined ? {} : { replaySource }),
    });
    registry.destroyAll();
  });
});
