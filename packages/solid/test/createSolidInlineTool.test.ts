import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, InlineToolConstructorOptions, MarkSpec } from '@/types';
import { createSolidInlineTool } from '../src/createSolidInlineTool';
import type { CreateSolidInlineToolSpec } from '../src/inline-tool';
import { InlineIcon, InlineNested } from './fixtures/components';
import { cleanup, renderComponent } from './fixtures/harness';
import { fakeEditor, type FakeEditor } from './fixtures/tool-options';

interface Item {
  name: string;
  title?: string;
  icon: HTMLElement;
  onActivate(): void;
  isActive(): boolean;
}

const mark: MarkSpec = { tag: 'span', className: 'hl' };

const make = (spec: Partial<CreateSolidInlineToolSpec> = {}) =>
  createSolidInlineTool({ type: 'highlight', component: InlineIcon, ...spec });

/** A matcher for objects does not take a class. */
const staticsOf = (tool: ReturnType<typeof make>): Record<string, unknown> =>
  Object.fromEntries(Object.getOwnPropertyNames(tool).map((key) => [key, Reflect.get(tool, key) as unknown]));

describe('createSolidInlineTool', () => {
  let editor: FakeEditor;
  const marks = { has: vi.fn(() => false), toggle: vi.fn(() => true), apply: vi.fn(() => []), remove: vi.fn(() => []), read: vi.fn(() => null) };

  const options = (config: Record<string, unknown> = {}, toolName = 'highlight'): InlineToolConstructorOptions => {
    const full = editor.options({ config, toolName });

    return { api: { ...full.api, marks } as unknown as API, config: full.config as Record<string, unknown> };
  };
  const itemOf = (tool: { render(): unknown }): Item => {
    const item = tool.render() as Item;

    document.body.appendChild(item.icon);

    return item;
  };
  const text = (item: Item, selector: string): string | null | undefined => item.icon.querySelector(selector)?.textContent;

  beforeEach(() => {
    vi.clearAllMocks();
    marks.has.mockReturnValue(false);
    editor = fakeEditor();
  });

  afterEach(async () => {
    editor.detach();
    await cleanup();
    vi.restoreAllMocks();
  });

  it('has the statics core and createBlok read', () => {
    const Tool = make({ title: 'Highlight', shortcut: 'CMD+H', mark });

    expect(staticsOf(Tool)).toMatchObject({
      __isBlokSolidInlineTool: true, isInline: true, type: 'highlight', title: 'Highlight',
      titleKey: 'highlight', shortcut: 'CMD+H', mark, isReadOnlySupported: false,
    });
    expect(Tool.sanitize).toHaveProperty('span');
    expect(staticsOf(make({ titleKey: 'other', isReadOnlySupported: true }))).toMatchObject({ titleKey: 'other', isReadOnlySupported: true });
    expect(make({ mark, sanitize: { b: true } }).sanitize).toEqual({ b: true });
    expect(make().sanitize).toBeUndefined();
  });

  it('draws the icon at once, under the name in the tools map', () => {
    const item = itemOf(new (make({ title: 'Highlight' }))(options({ color: 'red' }, 'marker')));

    expect(item).toMatchObject({ name: 'marker', title: 'Highlight' });
    expect(item.icon.getAttribute('data-blok-mutation-free')).toBe('true');
    expect(text(item, '.inline-icon')).toBe('false:red');
  });

  it('toggles the mark and shows the active state in place', () => {
    const item = itemOf(new (make({ mark }))(options()));

    item.icon.querySelector<HTMLElement>('.inline-icon')?.click();
    item.onActivate();
    expect(marks.toggle).toHaveBeenCalledWith(mark, undefined);
    marks.has.mockReturnValue(true);
    expect(item.isActive()).toBe(true);

    expect(text(item, '.inline-icon')).toBe('true:');
    expect(text(item, '.nested')).toBe('true:');
    expect(item.icon.querySelector<HTMLElement>('.inline-icon')?.dataset.clicks).toBe('1');
  });

  it('lets surround and checkState win over the mark', () => {
    const surround = vi.fn();
    const checkState = vi.fn(() => true);
    const given = options();
    const item = itemOf(new (make({ mark, surround, checkState }))(given));

    window.getSelection()?.removeAllRanges();
    item.onActivate();
    expect(surround).not.toHaveBeenCalled();
    const range = document.createRange();

    range.selectNodeContents(document.body);
    window.getSelection()?.addRange(range);
    item.onActivate();

    expect(surround).toHaveBeenCalledWith(expect.any(Range), given.api);
    expect(item.isActive()).toBe(true);
    expect(checkState).toHaveBeenCalledWith(window.getSelection(), given.api);
    expect(marks.toggle).not.toHaveBeenCalled();
    expect(marks.has).not.toHaveBeenCalled();
  });

  it('gives nested components the tool through useInlineTool', () => {
    const item = itemOf(new (make({ mark }))(options({ color: 'red' })));
    const nested = item.icon.querySelector<HTMLElement>('.nested');

    expect(nested?.dataset).toMatchObject({ hasApi: 'true', hasMark: 'true' });
    nested?.click();
    expect(marks.apply).toHaveBeenCalledWith(mark, { color: 'red' });
  });

  it('shows the new state when the icon itself sets the mark, before core asks for it', () => {
    const item = itemOf(new (make({ mark, surround: () => undefined }))(options()));

    marks.apply.mockImplementationOnce(() => {
      marks.has.mockReturnValue(true);

      return [];
    });
    item.icon.querySelector<HTMLElement>('.nested')?.click();

    expect(text(item, '.nested')).toBe('true:');
  });

  it('has no mark operations without a mark', () => {
    const item = itemOf(new (make())(options()));

    expect(item.icon.querySelector<HTMLElement>('.nested')?.dataset.hasMark).toBe('false');
    expect(() => item.onActivate()).not.toThrow();
    expect(item.isActive()).toBe(false);
  });

  it('throws from useInlineTool outside of a tool', () => {
    expect(() => renderComponent(InlineNested, {})).toThrow('useInlineTool() works only in');
  });

  it('updates a mounted icon when the host passes new options', () => {
    const item = itemOf(new (make())(options({ color: 'red' })));

    editor.registry.setToolConfig('highlight', { color: 'blue' });

    expect(text(item, '.inline-icon')).toBe('false:blue');
    expect(text(item, '.nested')).toBe('false:blue');
  });

  it('keeps two tools of one kind apart and unmounts on destroy, also when called twice', () => {
    const onGone = vi.fn();
    const Tool = make();
    const [first, second] = [new Tool(options({ onGone })), new Tool(options())];

    itemOf(first);
    const item = itemOf(second);

    expect(editor.registry.size).toBe(2);
    first.destroy?.();
    first.destroy?.();

    expect(onGone).toHaveBeenCalledTimes(1);
    expect(editor.registry.size).toBe(1);
    expect(text(item, '.inline-icon')).toBe('false:');
  });

  it('works without a registry, as in a unit test of the host', () => {
    const tool = new (make({ mark }))({ api: { marks } as unknown as API, config: undefined });
    const item = tool.render() as unknown as Item;

    expect(item.name).toBe('highlight');
    expect(item.isActive()).toBe(false);
    expect(() => tool.destroy?.()).not.toThrow();
  });

  it('puts the statics object on the class, and only what it has', () => {
    const describeTool = () => ({ summary: 'Highlights text' }) as never;
    const hydrate = vi.fn();
    const Tool = make({
      statics: { describe: describeTool, allowCaretShortcut: true, replacesToolbar: true, tetheredMenu: true, nativeCaretShortcut: true, hydrate },
    });

    expect(staticsOf(Tool)).toMatchObject({ allowCaretShortcut: true, replacesToolbar: true, tetheredMenu: true, nativeCaretShortcut: true });
    expect(Tool.describe).toBe(describeTool);
    expect(Tool.hydrate).toBe(hydrate);
    expect('hydrate' in make()).toBe(false);
    expect('allowCaretShortcut' in make({ statics: { replacesToolbar: true } })).toBe(false);
  });

  it('ignores statics that have a field of their own', () => {
    const statics = { title: 'No', isInline: false } as CreateSolidInlineToolSpec['statics'];

    expect(staticsOf(make({ title: 'Yes', statics }))).toMatchObject({ title: 'Yes', isInline: true });
  });
});
