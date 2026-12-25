import { onCleanup } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolboxConfig, ToolboxConfigEntry } from '@/types';
import { BlockToolAdapter } from '../../../src/components/tools/block';
import type { SolidToolboxConfig } from '../src/block-types';
import { createSolidBlock } from '../src/createSolidBlock';
import { solid } from '../src/solid-runtime';
import { CounterBlock, ToolIcon, ToolTitle, type CounterData } from './fixtures/components';
import { el } from './fixtures/element';
import { cleanup, renderView } from './fixtures/harness';
import { fakeEditor, type FakeEditor } from './fixtures/tool-options';

const make = (toolbox?: SolidToolboxConfig) =>
  createSolidBlock<CounterData>({ type: 'quote', propSchema: {}, component: CounterBlock, toolbox });

const only = (toolbox: ToolboxConfig | undefined): ToolboxConfigEntry => {
  if (toolbox === undefined || Array.isArray(toolbox)) {
    throw new Error('expected one entry');
  }

  return toolbox;
};

describe('the toolbox of a Solid block', () => {
  let editor: FakeEditor;

  beforeEach(() => {
    vi.clearAllMocks();
    editor = fakeEditor({ theme: 'Zitat' });
  });

  afterEach(async () => {
    editor.detach();
    await cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps an authored entry as it is', () => {
    expect(make({ title: 'Quote', icon: '<svg></svg>', titleKey: 'quote' }).toolbox).toEqual({
      title: 'Quote', icon: '<svg></svg>', titleKey: 'quote',
    });
    expect(make().toolbox).toBeUndefined();
  });

  it('gives core a component icon as clean markup, the same on each read', () => {
    const Tool = make({ title: 'Quote', icon: ToolIcon });
    const { icon } = only(Tool.toolbox);

    expect(icon).toBe('<svg data-testid="icon" viewBox="0 0 20 20"><path d="M0 0"></path></svg>');
    expect(Tool.toolbox).toBe(Tool.toolbox);
  });

  it('ends an icon after it was read, and an effect that reads the toolbox does not follow it', () => {
    const onGone = vi.fn();
    const size = solid.cell(20);
    const runs = vi.fn();
    const Icon = (): unknown => {
      onCleanup(onGone);

      return el('svg', { get width() { return size.get(); } });
    };
    const Tool = make({ title: 'Quote', icon: Icon });

    renderView(() => {
      solid.effect(() => only(Tool.toolbox).icon, (icon) => {
        runs(icon);
      });

      return null;
    });
    size.set(30);
    solid.settle();

    expect(runs).toHaveBeenCalledExactlyOnceWith('<svg width="20"></svg>');
    expect(onGone).toHaveBeenCalledTimes(1);
  });

  it('keeps the entry when its icon throws, and says so once', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Tool = make({
      title: 'Quote',
      icon: () => {
        throw new Error('no icon');
      },
    });

    expect([only(Tool.toolbox).title, only(Tool.toolbox).title]).toEqual(['Quote', 'Quote']);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('leaves a component icon out on the server, and draws it later', () => {
    const Tool = make({ title: 'Quote', icon: ToolIcon });

    vi.stubGlobal('document', undefined);
    expect(Tool.toolbox).toEqual({ title: 'Quote' });
    vi.unstubAllGlobals();

    expect(only(Tool.toolbox).icon).toContain('<svg');
  });

  it('keeps each entry of a list', () => {
    const Tool = make([{ title: 'One', icon: ToolIcon }, { title: 'Two', name: 'two' }]);

    expect(Tool.toolbox).toMatchObject([{ title: 'One' }, { title: 'Two', name: 'two' }]);
  });

  it('draws a component title live in a mutation-free element, with the host context', () => {
    const Tool = make({ title: ToolTitle, titleKey: 'quote', icon: ToolIcon });
    const entry = only(Tool.__buildPortalToolbox(editor.registry, 'quote'));

    expect(entry.titleEl?.getAttribute('data-blok-mutation-free')).toBe('true');
    expect(entry.titleEl?.textContent).toBe('Zitat');
    expect(entry.titleKey).toBe('quote');
    expect(entry.icon).toContain('<svg');
    expect('title' in entry).toBe(false);
  });

  it('never hands core a component as a title', () => {
    expect(only(make({ title: ToolTitle, titleKey: 'quote' }).toolbox)).toEqual({ titleKey: 'quote' });
  });

  it('builds a live toolbox only for a component title', () => {
    expect(make({ title: 'Quote', icon: ToolIcon }).__buildPortalToolbox(editor.registry, 'quote')).toBeUndefined();
    expect(editor.registry.size).toBe(0);
  });

  it('reaches core as one entry', () => {
    const adapter = new BlockToolAdapter({
      name: 'quote',
      constructable: make({ title: 'Quote', icon: ToolIcon }),
      config: {},
      api: {},
      isDefault: false,
      isInternal: false,
      defaultPlaceholder: false,
    } as unknown as ConstructorParameters<typeof BlockToolAdapter>[0]);

    expect(adapter.toolbox).toMatchObject([{ title: 'Quote' }]);
  });
});
