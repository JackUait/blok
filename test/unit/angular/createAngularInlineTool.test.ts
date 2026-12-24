/** Inline tools whose toolbar icon is an Angular component. */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, MarkSpec } from '@/types';
import type { InlineTool, InlineToolConstructorOptions, MenuConfig } from '@/types/tools';

vi.mock('@bloklabs/core', async () => ({
  Blok: (await import('./_mock-blok')).MockBlok,
  markSanitizerConfig: (await import('../../../src/components/marks/mark-engine')).markSanitizerConfig,
}));

import { blokRegistry } from './_mock-blok';
import { BlokContentDirective } from '../../../packages/angular/src/blok-content.directive';
import {
  createAngularInlineTool,
  injectInlineTool,
  type AngularInlineTool,
  type CreateAngularInlineToolSpec,
} from '../../../packages/angular/src/createAngularInlineTool';
import type { BlokAngularConfig } from '../../../packages/angular/src/types';

type Config = { colors: string[] };

@Component({
  standalone: true,
  selector: 'test-swatch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<button (click)="tool.mark?.apply()">{{ tool.config().colors?.join(',') }}</button>`,
})
class SwatchComponent {
  readonly tool = injectInlineTool<Config>();
}

@Component({
  standalone: true,
  imports: [SwatchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="state">{{ tool.active() ? 'on' : 'off' }}</span><test-swatch />`,
})
class HighlightIcon {
  readonly tool = injectInlineTool<Config>();
}

@Component({
  standalone: true,
  imports: [BlokContentDirective],
  changeDetection: ChangeDetectionStrategy.Default,
  template: `<div blokContent [config]="config"></div>`,
})
class Host {
  config: Partial<BlokAngularConfig> = {};
}

const mark: MarkSpec = { tag: 'mark', className: 'hl' };

const createTool = (spec: Partial<CreateAngularInlineToolSpec> = {}): AngularInlineTool =>
  createAngularInlineTool({ type: 'highlight', component: HighlightIcon, ...spec });

const staticsOf = (Tool: WeakKey, names: string[]): Record<string, unknown> =>
  Object.fromEntries(names.map((name) => [name, Reflect.get(Tool, name)]));

const marks = { has: vi.fn(() => false), toggle: vi.fn(() => true), apply: vi.fn(() => []), remove: vi.fn(() => []), read: vi.fn(() => null) };
const api = { marks } as unknown as API;

type Item = { name: string; title?: string; icon: HTMLElement; onActivate(): void; isActive(): boolean };

const itemOf = (tool: InlineTool): Item => tool.render() as MenuConfig as unknown as Item;

const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
};

const toolsWith = (Tool: unknown, colors: string[]): Partial<BlokAngularConfig> =>
  ({ tools: { marker: { class: Tool, config: { colors } } } }) as Partial<BlokAngularConfig>;

const open = async (Tool: ReturnType<typeof createTool>): Promise<{
  fixture: ComponentFixture<Host>;
  options: InlineToolConstructorOptions;
}> => {
  const fixture = TestBed.createComponent(Host);

  fixture.componentInstance.config = toolsWith(Tool, ['red']);
  await settle(fixture);
  blokRegistry.last.resolveReady();
  await settle(fixture);
  const tools = blokRegistry.last.config.tools as Record<string, { config: Record<string, unknown> }>;

  return { fixture, options: { api, config: tools.marker.config } };
};

beforeEach(() => {
  vi.clearAllMocks();
  marks.has.mockReturnValue(false);
  blokRegistry.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('createAngularInlineTool', () => {
  it('gives core the statics of an inline tool', () => {
    const Tool = createTool({ title: 'Highlight', shortcut: 'CMD+SHIFT+H', isReadOnlySupported: true, mark });
    const expected = {
      isInline: true,
      type: 'highlight',
      title: 'Highlight',
      titleKey: 'highlight',
      shortcut: 'CMD+SHIFT+H',
      isReadOnlySupported: true,
      mark,
    };

    expect(staticsOf(Tool, Object.keys(expected))).toEqual(expected);
    expect(Object.keys(Tool.sanitize ?? {})).toEqual(['mark']);
    expect(createTool({ titleKey: 'marker' }).titleKey).toBe('marker');
    expect(createTool({ sanitize: { b: true }, mark }).sanitize).toEqual({ b: true });
    expect(createTool().sanitize).toBeUndefined();
    expect(createTool().isReadOnlySupported).toBe(false);
  });

  it('puts the statics bag on the class, and nothing the bag leaves out', () => {
    const statics = {
      describe: () => ({ summary: 'Highlights text' }),
      allowCaretShortcut: true,
      replacesToolbar: true,
      tetheredMenu: true,
      nativeCaretShortcut: true,
      hydrate: vi.fn(),
    } as unknown as NonNullable<CreateAngularInlineToolSpec['statics']>;

    const names = Object.keys(statics);

    expect(staticsOf(createTool({ statics }), names)).toEqual(statics);
    expect(names.filter((name) => name in createTool())).toEqual([]);
  });

  it('draws the icon with the name, config and live state of the tool', async () => {
    const Tool = createTool({ title: 'Highlight', mark });
    const { options } = await open(Tool);
    const item = itemOf(new Tool(options));

    expect(item).toMatchObject({ name: 'marker', title: 'Highlight' });
    expect(item.icon.getAttribute('data-blok-mutation-free')).toBe('true');
    expect(item.icon.textContent).toBe('offred');

    marks.has.mockReturnValue(true);
    expect(item.isActive()).toBe(true);
    expect(item.icon.textContent).toBe('onred');
  });

  it('shows a changed config in an open toolbar', async () => {
    const Tool = createTool({ mark });
    const { fixture, options } = await open(Tool);
    const item = itemOf(new Tool(options));

    fixture.componentInstance.config = toolsWith(Tool, ['blue', 'green']);
    await settle(fixture);

    expect(item.icon.textContent).toBe('offblue,green');
  });

  it('toggles the mark, also from a component inside the icon', async () => {
    const Tool = createTool({ mark });
    const { options } = await open(Tool);
    const item = itemOf(new Tool(options));

    item.onActivate();
    expect(marks.toggle).toHaveBeenCalledWith(mark, undefined);
    item.icon.querySelector('button')?.click();
    expect(marks.apply).toHaveBeenCalledWith(mark, undefined);
  });

  it('prefers surround and checkState, called with the live selection and the api', async () => {
    const surround = vi.fn();
    const checkState = vi.fn(() => true);
    const Tool = createTool({ mark, surround, checkState });
    const { options } = await open(Tool);
    const item = itemOf(new Tool(options));

    document.body.textContent = 'text';
    window.getSelection()?.selectAllChildren(document.body);
    item.onActivate();

    expect(surround).toHaveBeenCalledWith(expect.any(Range), api);
    expect(item.isActive()).toBe(true);
    expect(checkState).toHaveBeenCalledWith(window.getSelection(), api);
    expect(marks.toggle).not.toHaveBeenCalled();
    expect(marks.has).not.toHaveBeenCalled();
  });

  it('unmounts the icon on destroy, and leaves another copy of the tool alone', async () => {
    const Tool = createTool({ mark });
    const { options } = await open(Tool);
    const first = new Tool(options);
    const second = new Tool(options);
    const [firstItem, secondItem] = [itemOf(first), itemOf(second)];

    first.destroy?.();
    first.destroy?.();

    expect(firstItem.icon.textContent).toBe('');
    expect(secondItem.icon.textContent).toBe('offred');
  });

  it('gives core a valid item without an Angular editor', () => {
    const Tool = createTool({ mark });
    const tool = new Tool({ api, config: {} });
    const item = itemOf(tool);

    expect(item.name).toBe('highlight');
    expect(item.isActive()).toBe(false);
    expect(() => tool.destroy?.()).not.toThrow();
  });
});

describe('injectInlineTool', () => {
  it('says where it works when it is called elsewhere', () => {
    expect(() => TestBed.createComponent(SwatchComponent)).toThrow(/injectInlineTool\(\).*createAngularInlineTool/);
  });
});
