import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolboxConfig, ToolboxConfigEntry } from '@/types';
import { BlockToolAdapter } from '../../../src/components/tools/block';
import type { SvelteToolboxConfig } from '../src/block-types.js';
import { createSvelteBlock } from '../src/createSvelteBlock.js';
import { CounterBlock, ToolIcon, ToolTitle, type CounterData } from './fixtures/components.js';
import { fakeEditor, type FakeEditor } from './fixtures/tool-options.js';

const make = (toolbox?: SvelteToolboxConfig) =>
  createSvelteBlock<CounterData>({ type: 'quote', propSchema: {}, component: CounterBlock, toolbox });

const only = (toolbox: ToolboxConfig | undefined): ToolboxConfigEntry => {
  if (toolbox === undefined || Array.isArray(toolbox)) {
    throw new Error('expected one entry');
  }

  return toolbox;
};

describe('the toolbox of a Svelte block', () => {
  let editor: FakeEditor;

  beforeEach(() => {
    vi.clearAllMocks();
    editor = fakeEditor(new Map<unknown, unknown>([['i18n', { quote: 'Zitat' }]]));
  });

  afterEach(() => {
    editor.detach();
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

    flushSync();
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
