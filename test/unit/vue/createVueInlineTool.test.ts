import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { BlockPortalHost } from '../../../packages/vue/src/BlockPortalHost';
import {
  createVueInlineTool,
  useInlineTool,
  type CreateVueInlineToolSpec,
  type VueInlineTool,
} from '../../../packages/vue/src/createVueInlineTool';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY,
  createBlockPortalRegistry,
} from '../../../packages/vue/src/block-portal-registry';
import type { InlineToolDescription } from '@/types/tools/tool-description';
import type { InlineTool, InlineToolConstructorOptions } from '@/types/tools';

interface Item {
  name: string;
  title?: string;
  icon: HTMLElement;
  onActivate: () => void;
  isActive: () => boolean;
}

const mark = { tag: 'span' as const, className: 'hl' };

const createMarks = (): Record<'has' | 'toggle' | 'apply' | 'remove' | 'read', ReturnType<typeof vi.fn>> => ({
  has: vi.fn().mockReturnValue(false),
  toggle: vi.fn().mockReturnValue(true),
  apply: vi.fn().mockReturnValue([]),
  remove: vi.fn().mockReturnValue([]),
  read: vi.fn().mockReturnValue(null),
});

const define = (extra: Partial<CreateVueInlineToolSpec> = {}): VueInlineTool =>
  createVueInlineTool({
    type: 'hl',
    title: 'Highlight',
    setup: ({ active }) => () => h('i', active.value ? 'on' : 'off'),
    ...extra,
  });

const open = (Tool: VueInlineTool, api: unknown = undefined): { tool: InlineTool; item: Item } => {
  const registry = createBlockPortalRegistry();

  mount(BlockPortalHost, { props: { registry } });

  const tool = new Tool({
    api,
    config: { [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry },
  } as unknown as InlineToolConstructorOptions);
  const item = tool.render() as unknown as Item;

  document.body.appendChild(item.icon);

  return { tool, item };
};

enableAutoUnmount(afterEach);

describe('createVueInlineTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });
  afterEach(() => vi.restoreAllMocks());

  it('draws the icon, follows the selection, and unmounts on destroy', async () => {
    const marks = createMarks();
    const { tool, item } = open(define({ mark }), { marks });

    await nextTick();
    expect([item.name, item.title, item.icon.textContent]).toEqual(['hl', 'Highlight', 'off']);

    marks.has.mockReturnValue(true);
    expect(item.isActive()).toBe(true);
    await nextTick();
    expect(item.icon.textContent).toBe('on');

    tool.destroy?.();
    await nextTick();
    expect(item.icon.textContent).toBe('');
  });

  it('toggles the mark, and derives the sanitizer rule from it', () => {
    const marks = createMarks();
    const Tool = define({ mark });

    open(Tool, { marks }).item.onActivate();

    expect(marks.toggle).toHaveBeenCalledWith(mark, undefined);
    expect(Object.keys(Tool.sanitize ?? {})).toEqual(['span']);
  });

  it('runs an own surround and checkState instead of the mark', () => {
    const marks = createMarks();
    const surround = vi.fn();
    const checkState = vi.fn().mockReturnValue(true);
    const api = { marks };
    const { item } = open(define({ mark, surround, checkState }), api);
    const line = document.body.appendChild(document.createElement('p'));

    line.textContent = 'text';
    window.getSelection()?.selectAllChildren(line);
    item.onActivate();

    expect(String(surround.mock.calls[0][0])).toBe('text');
    expect(surround.mock.calls[0][1]).toBe(api);
    expect(item.isActive()).toBe(true);
    expect(marks.toggle).not.toHaveBeenCalled();
    expect(marks.has).not.toHaveBeenCalled();
  });

  it('reaches a nested component through useInlineTool', async () => {
    const marks = createMarks();
    const Swatch = defineComponent({
      setup() {
        const { mark: ops } = useInlineTool();

        return () => h('button', { onClick: () => ops?.remove() }, 'x');
      },
    });
    const { item } = open(define({ mark, setup: () => () => h(Swatch) }), { marks });

    await nextTick();
    item.icon.querySelector('button')?.click();

    expect(marks.remove).toHaveBeenCalledWith(mark);
  });

  it('fails clearly when useInlineTool is used elsewhere', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const Stray = defineComponent({
      setup() {
        useInlineTool();

        return () => null;
      },
    });

    expect(() => mount(Stray)).toThrow('useInlineTool() works only in a component of createVueInlineTool');
  });

  it('puts only the given statics on the class', () => {
    const describeTool = (): InlineToolDescription => ({ summary: 'Marks text', effect: { clears: 'marks' } });
    const hydrate = (): void => undefined;
    const Tool = define({ statics: { describe: describeTool, allowCaretShortcut: true, hydrate } });

    expect(Tool.allowCaretShortcut).toBe(true);
    expect(Tool.hydrate).toBe(hydrate);
    expect(Reflect.get(Tool, 'describe')).toBe(describeTool);
    expect(['replacesToolbar', 'tetheredMenu', 'nativeCaretShortcut'].filter((name) => name in Tool)).toEqual([]);
  });
});
