/** Container blocks and page-level behavior with the real core. */
import { ChangeDetectionStrategy, Component, ElementRef, InjectionToken, ViewChild, inject, signal, type AfterViewInit } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok, OutputData } from '@/types';
import { BLOK_BLOCK_CONTEXT } from '../../../packages/angular/src/block-context';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import { createAngularBlock } from '../../../packages/angular/src/createAngularBlock';
import { Paragraph } from '../../../src/tools/paragraph';
import { destroyHosts, mountHost, savedText, typeInto, wait } from './_real-editor';

vi.setConfig({ testTimeout: 60000 });

const activeTab = signal(0);

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  template: `<div #slot></div>`,
})
class BoxComponent implements AfterViewInit {
  private readonly ctx = inject(BLOK_BLOCK_CONTEXT);
  @ViewChild('slot') private slot!: ElementRef<HTMLElement>;

  ngAfterViewInit(): void {
    this.ctx.mountChildren(this.slot.nativeElement, (_child, index) => ({ 'data-active': index === activeTab() }));
  }
}

const container = (type: string): ReturnType<typeof createAngularBlock> => createAngularBlock({
  type,
  propSchema: { title: { default: '' } },
  component: BoxComponent,
  statics: { conversionConfig: { export: 'title', import: 'title' } },
});

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  template: `<i class="view"></i><div #slot></div>`,
})
class BoxViewComponent extends BoxComponent {}

const SURFACE = new InjectionToken<string>('SURFACE');

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  template: `<span class="surface">{{ surface ?? 'none' }}</span>`,
})
class SurfaceComponent {
  readonly surface = inject(SURFACE, { optional: true });
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `@if (show) {
    <blok-editor
      [tools]="tools"
      [data]="data"
      [readOnly]="readOnly"
      (save)="saves.push($event)"
      (ready)="editor = $event"
    ></blok-editor>
  }`,
})
class SwitchHost {
  show = true;
  readOnly = false;
  tools = {
    paragraph: { class: Paragraph },
    box: createAngularBlock({ type: 'box', propSchema: {}, component: BoxComponent, viewComponent: BoxViewComponent }),
  };
  data: OutputData = {
    blocks: [
      { id: 'b', type: 'box', data: {}, content: ['q'] },
      { id: 'q', type: 'paragraph', parent: 'b', data: { text: 'Q' } },
    ],
  };
  saves: OutputData[] = [];
  editor: Blok | null = null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  providers: [{ provide: SURFACE, useValue: 'host' }],
  template: `<blok-editor [tools]="tools" [data]="data" (ready)="editor = $event"></blok-editor>`,
})
class Host {
  tools = {
    paragraph: { class: Paragraph },
    box: container('box'),
    card: container('card'),
    surface: createAngularBlock({ type: 'surface', propSchema: {}, component: SurfaceComponent }),
  };
  data: OutputData = {
    blocks: [
      { id: 'b', type: 'box', data: { title: 'T' }, content: ['q', 'r'] },
      { id: 'q', type: 'paragraph', parent: 'b', data: { text: 'Q' } },
      { id: 'r', type: 'paragraph', parent: 'b', data: { text: 'R' } },
      { id: 's', type: 'surface', data: {} },
    ],
  };
  editor: Blok | null = null;
}

const slotChildren = (root: Element): Array<string | null> =>
  Array.from(root.querySelectorAll('[data-blok-id="b"] [data-blok-nested-blocks] > [data-blok-id]'), (child) => child.textContent);

const activeFlags = (root: Element): Array<string | null> =>
  ['q', 'r'].map((id) => root.querySelector(`[data-blok-id="${id}"]`)?.getAttribute('data-active') ?? null);

afterEach(() => {
  destroyHosts();
  activeTab.set(0);
  window.history.replaceState(null, '', window.location.pathname);
  vi.restoreAllMocks();
});

describe('children of an Angular container', () => {
  it('sit inside the container after load', async () => {
    const { root } = await mountHost(Host);

    expect(slotChildren(root)).toEqual(['Q', 'R']);
  });

  it('stay inside it through a turn-into, undo and redo', async () => {
    const { host, root } = await mountHost(Host);
    const seen: Record<string, unknown> = {};

    await host.editor?.blocks.convert('b', 'card');
    await wait(500);
    seen.convert = slotChildren(root);
    host.editor?.history.undo();
    await wait(500);
    seen.undo = slotChildren(root);
    host.editor?.history.redo();
    await wait(500);
    seen.redo = slotChildren(root);

    expect(seen).toEqual({ convert: ['Q', 'R'], undo: ['Q', 'R'], redo: ['Q', 'R'] });
  });

  it('get their attributes again after a new order, its undo and its redo', async () => {
    const { host, root } = await mountHost(Host);
    const seen: Record<string, unknown> = {};
    const order = (): unknown => ({ children: slotChildren(root), flags: activeFlags(root) });

    host.editor?.blocks.moveTo('r', { parentId: 'b', position: 'start' });
    await wait(500);
    seen.move = order();
    host.editor?.history.undo();
    await wait(500);
    seen.undo = order();
    host.editor?.history.redo();
    await wait(500);
    seen.redo = order();

    const moved = { children: ['R', 'Q'], flags: ['false', 'true'] };

    expect(seen).toEqual({ move: moved, undo: { children: ['Q', 'R'], flags: ['true', 'false'] }, redo: moved });
  });

  it('get their attributes again when a signal the callback reads changes', async () => {
    const { fixture, root } = await mountHost(Host);

    expect(activeFlags(root)).toEqual(['true', 'false']);

    activeTab.set(1);
    fixture.detectChanges();
    await fixture.whenStable();
    await wait(50);

    expect(activeFlags(root)).toEqual(['false', 'true']);
  });
});

describe('a container with a viewComponent', () => {
  it('stays in the page with its children through read-only and back, and saves nothing', async () => {
    const { fixture, host, root } = await mountHost(SwitchHost);
    const shown = (): unknown => ({ views: root.querySelectorAll('.view').length, children: slotChildren(root) });

    host.readOnly = true;
    fixture.detectChanges();
    await wait(300);
    expect(shown()).toEqual({ views: 1, children: ['Q'] });

    host.readOnly = false;
    fixture.detectChanges();
    await wait(900);
    expect(shown()).toEqual({ views: 0, children: ['Q'] });
    expect(host.saves).toEqual([]);
  });

  it('saves the last edit of a child when an @if removes the editor', async () => {
    const { fixture, host, root } = await mountHost(SwitchHost);

    typeInto(root, 'edited', 'q');
    await wait(50);
    host.saves = [];
    host.show = false;
    fixture.detectChanges();
    await wait(600);

    expect(host.saves.map((data) => savedText(data, 1))).toEqual(['edited']);
  });
});

describe('an Angular block inside a host component', () => {
  it('can inject what the host component provides', async () => {
    const { root } = await mountHost(Host);

    expect(root.querySelector('.surface')?.textContent).toBe('host');
  });
});

describe('a page opened with #<block id>', () => {
  it('scrolls to the block', async () => {
    window.history.replaceState(null, '', '#r');
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, this.isConnected && this.getAttribute('data-blok-id') === 'r' ? 500 : 0, 10, 10);
    });
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

    await mountHost(Host);

    expect(scrollTo.mock.calls.map((call) => (call[0] as unknown as ScrollToOptions).top)).toContain(500);
  });
});
