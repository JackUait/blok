/** A component or a template as the toolbox icon and title of an Angular block. */
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  TemplateRef,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolboxConfigEntry } from '@/types/tools';

vi.mock('@bloklabs/core', async () => ({ Blok: (await import('./_mock-blok')).MockBlok }));

import { blokRegistry } from './_mock-blok';
import { BlokContentDirective } from '../../../packages/angular/src/blok-content.directive';
import { createAngularBlock, type AngularToolboxConfig } from '../../../packages/angular/src/createAngularBlock';
import type { BlokAngularConfig } from '../../../packages/angular/src/types';

const label = signal('Note');

@Component({ standalone: true, changeDetection: ChangeDetectionStrategy.Default, template: '' })
class BlockComponent {}

@Component({
  standalone: true,
  selector: 'test-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (true) {<svg width="20"><path d="M0 0" /></svg>}`,
})
class IconComponent {}

@Component({
  standalone: true,
  selector: 'test-comment-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg width="20"></svg>`,
})
class CommentIconComponent {
  constructor() {
    const host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    host.append(document.createComment('one --> two'));
  }
}

@Component({
  standalone: true,
  selector: 'test-title',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ label() }}`,
})
class TitleComponent {
  readonly label = label;
}

@Component({
  standalone: true,
  imports: [BlokContentDirective],
  changeDetection: ChangeDetectionStrategy.Default,
  template: `
    <ng-template #icon><svg width="16"><path d="M1 1" /></svg></ng-template>
    <ng-template #title><em>{{ name }}</em></ng-template>
    @if (config) {
      <div blokContent [config]="config"></div>
    }
  `,
})
class Host {
  @ViewChild('icon', { static: true }) icon!: TemplateRef<unknown>;
  @ViewChild('title', { static: true }) title!: TemplateRef<unknown>;
  name = 'From template';
  config: Partial<BlokAngularConfig> | null = null;
}

const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
};

const createNote = (toolbox: AngularToolboxConfig): ReturnType<typeof createAngularBlock> =>
  createAngularBlock({ type: 'note', propSchema: {}, component: BlockComponent, toolbox });

type NoteTool = ReturnType<typeof createNote>;

const open = async (
  toolbox: (host: Host) => AngularToolboxConfig,
  settings: Record<string, unknown> = {}
): Promise<{ fixture: ComponentFixture<Host>; Tool: NoteTool; setting: unknown }> => {
  const fixture = TestBed.createComponent(Host);

  fixture.detectChanges();
  const Tool = createNote(toolbox(fixture.componentInstance));

  fixture.componentInstance.config = { tools: { note: { class: Tool, ...settings } } } as Partial<BlokAngularConfig>;
  await settle(fixture);
  blokRegistry.last.resolveReady();
  await settle(fixture);
  const tools = blokRegistry.last.config.tools as Record<string, { toolbox?: unknown }>;

  return { fixture, Tool, setting: tools.note.toolbox };
};

const single = (setting: unknown): ToolboxConfigEntry => setting as ToolboxConfigEntry;

beforeEach(() => {
  vi.clearAllMocks();
  blokRegistry.reset();
  label.set('Note');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a toolbox icon', () => {
  it('from a component is plain markup on the class', async () => {
    const { Tool } = await open(() => ({ title: 'Note', icon: IconComponent }));

    expect(Tool.toolbox).toEqual({ title: 'Note', icon: '<svg width="20"><path d="M0 0"></path></svg>' });
  });

  it('keeps nothing of a comment that holds an end mark', async () => {
    const { Tool } = await open(() => ({ title: 'Note', icon: CommentIconComponent }));

    expect(Tool.toolbox).toEqual({ title: 'Note', icon: '<svg width="20"></svg>' });
  });

  it('from a template is plain markup on the class', async () => {
    const { Tool } = await open((host) => ({ title: 'Note', icon: host.icon }));

    expect(Tool.toolbox).toEqual({ title: 'Note', icon: '<svg width="16"><path d="M1 1"></path></svg>' });
  });

  it('is left out before an editor can draw it', () => {
    expect(createNote({ title: 'Note', icon: IconComponent }).toolbox).toEqual({ title: 'Note' });
  });

  it('that throws is left out and reported', async () => {
    @Component({ standalone: true, changeDetection: ChangeDetectionStrategy.Default, template: '' })
    class BrokenIcon {
      constructor() {
        throw new Error('no icon');
      }
    }
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    TestBed.configureTestingModule({ rethrowApplicationErrors: false });
    const { Tool } = await open(() => ({ title: 'Note', icon: BrokenIcon }));

    expect(Tool.toolbox).toEqual({ title: 'Note' });
    expect(report).toHaveBeenCalled();
  });
});

describe('a toolbox title', () => {
  it('from a component stays live', async () => {
    const { fixture, setting } = await open(() => ({ title: TitleComponent, titleKey: 'note', icon: '<svg></svg>' }));
    const { titleEl, ...rest } = single(setting);

    expect(rest).toEqual({ titleKey: 'note', icon: '<svg></svg>' });
    expect(titleEl?.textContent).toBe('Note');

    label.set('Заметка');
    await settle(fixture);

    expect(titleEl?.textContent).toBe('Заметка');
  });

  it('from a template stays live', async () => {
    const { fixture, setting } = await open((host) => ({ title: host.title, icon: '<svg></svg>' }));
    const { titleEl } = single(setting);

    expect(titleEl?.innerHTML).toBe('<em>From template</em>');
    fixture.componentInstance.name = 'Renamed';
    await settle(fixture);
    TestBed.tick();

    expect(titleEl?.innerHTML).toBe('<em>Renamed</em>');
  });

  it('is not in the static toolbox, where core would print it', () => {
    expect(createNote({ title: TitleComponent, icon: '<svg></svg>' }).toolbox).toEqual({ icon: '<svg></svg>' });
  });

  it('keeps a list of entries a list', async () => {
    const { setting } = await open(() => [
      { title: TitleComponent, icon: '<svg></svg>' },
      { title: 'Plain', icon: IconComponent },
    ]);
    const entries = setting as ToolboxConfigEntry[];

    expect(entries.map(({ title, titleEl }) => title ?? titleEl?.textContent)).toEqual(['Note', 'Plain']);
    expect(entries[1].icon).toContain('<svg width="20">');
  });

  it('gives way to the toolbox setting of the host', async () => {
    const { setting } = await open(() => ({ title: TitleComponent, icon: '<svg></svg>' }), { toolbox: false });

    expect(setting).toBe(false);
  });

  it('comes back when the host drops its toolbox setting', async () => {
    const { fixture, Tool } = await open(() => ({ title: TitleComponent, icon: '<svg></svg>' }), { toolbox: false });

    fixture.componentInstance.config = { tools: { note: { class: Tool } } } as Partial<BlokAngularConfig>;
    await settle(fixture);
    const [name, update] = blokRegistry.last.tools.update.mock.calls[0] as [string, { toolbox: ToolboxConfigEntry }];

    expect(name).toBe('note');
    expect(update.toolbox.titleEl?.textContent).toBe('Note');
  });

  it('stays when the toolbox setting of the host has none', async () => {
    const { fixture, Tool, setting } = await open(
      () => ({ title: TitleComponent, icon: '<svg></svg>' }),
      { toolbox: { icon: '<b></b>' } }
    );

    expect(single(setting).icon).toBe('<b></b>');
    expect(single(setting).titleEl?.textContent).toBe('Note');

    fixture.componentInstance.config = {
      tools: { note: { class: Tool, toolbox: { icon: '<i></i>' } } },
    } as Partial<BlokAngularConfig>;
    await settle(fixture);
    const [, update] = blokRegistry.last.tools.update.mock.calls[0] as [string, { toolbox: ToolboxConfigEntry }];

    expect(update.toolbox.icon).toBe('<i></i>');
    expect(update.toolbox.titleEl?.textContent).toBe('Note');
  });

  it('stays per entry when both toolboxes are lists', async () => {
    const { setting } = await open(
      () => [{ title: TitleComponent, icon: '<svg></svg>' }, { title: TitleComponent, icon: '<svg></svg>' }],
      { toolbox: [{ icon: '<b></b>' }, { title: 'Own' }, { icon: '<i></i>' }] }
    );
    const entries = setting as ToolboxConfigEntry[];

    expect(entries.map(({ title, titleEl }) => title ?? titleEl?.textContent)).toEqual(['Note', 'Own', undefined]);
  });

  it('gives way to a title in the toolbox setting of the host', async () => {
    const { setting } = await open(() => ({ title: TitleComponent, icon: '<svg></svg>' }), { toolbox: { title: 'Own' } });

    expect(setting).toEqual({ title: 'Own' });
  });

  it('gives way to a titleKey in the toolbox setting of the host', async () => {
    const { fixture, Tool, setting } = await open(
      () => ({ title: TitleComponent, icon: '<svg></svg>' }),
      { toolbox: { titleKey: 'myNote' } }
    );

    expect(setting).toEqual({ titleKey: 'myNote' });

    fixture.componentInstance.config = {
      tools: { note: { class: Tool, toolbox: { titleKey: 'otherNote' } } },
    } as Partial<BlokAngularConfig>;
    await settle(fixture);

    expect(blokRegistry.last.tools.update).toHaveBeenCalledWith('note', { toolbox: { titleKey: 'otherNote' } });
  });

  it('is destroyed with the editor', async () => {
    const { fixture, setting } = await open(() => ({ title: TitleComponent, icon: '<svg></svg>' }));

    fixture.destroy();

    expect(single(setting).titleEl?.textContent).toBe('');
  });
});

describe('a toolbox of plain strings', () => {
  it('adds no setting to the tool', async () => {
    const { setting } = await open(() => ({ title: 'Note', icon: '<svg></svg>' }));

    expect(setting).toBeUndefined();
  });
});
