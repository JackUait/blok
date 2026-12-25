/** A block's text direction with the real editor and `<blok-editor>`. */
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok, OutputData } from '@/types';
import { BLOK_BLOCK_CONTEXT, type AngularBlockRenderContext } from '../../../packages/angular/src/block-context';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import { createAngularBlock } from '../../../packages/angular/src/createAngularBlock';
import { Paragraph } from '../../../src/tools/paragraph';
import { destroyHosts, mountHost, wait } from './_real-editor';

vi.setConfig({ testTimeout: 60000 });

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  template: `<div [attr.contenteditable]="!ctx.readOnly()">{{ ctx.data().text }}</div><button (click)="swap()"></button>`,
})
class NoteComponent {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ text: string }>;

  swap(): void {
    this.ctx.commit({ text: this.ctx.data().text === 'Hello' ? 'مرحبا' : 'Hello' });
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [tools]="tools" [data]="data" [readOnly]="readOnly" (ready)="editor = $event"></blok-editor>`,
})
class Host {
  tools = {
    paragraph: { class: Paragraph },
    note: createAngularBlock<{ text: string }>({ type: 'note', propSchema: { text: { default: '' } }, component: NoteComponent }),
  };
  data: OutputData = { blocks: [{ id: 'n', type: 'note', data: { text: 'مرحبا' } }] };
  readOnly = false;
  editor: Blok | null = null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [tools]="tools" [data]="data" [readOnly]="readOnly" (ready)="editor = $event"></blok-editor>`,
})
class ReadOnlyHost extends Host {
  override readOnly = true;
}

const dirOf = (root: Element): string | null | undefined =>
  root.querySelector('[data-blok-id="n"] [data-blok-element-content]')?.getAttribute('dir');

describe('text direction of an Angular block in the real editor', () => {
  afterEach(() => {
    destroyHosts();
    vi.restoreAllMocks();
  });

  it('is set on the first draw', async () => {
    const { root } = await mountHost(Host);

    expect(dirOf(root)).toBe('rtl');
  });

  it('is set on the first draw in read-only', async () => {
    const { root } = await mountHost(ReadOnlyHost);

    expect(dirOf(root)).toBe('rtl');
  });

  it('follows a data update both ways', async () => {
    const { host, root } = await mountHost(Host);

    await host.editor?.blocks.update('n', { text: 'Hello' });
    await wait(50);
    expect(dirOf(root)).toBe('ltr');
    await host.editor?.blocks.update('n', { text: 'مرحبا' });
    await wait(50);
    expect(dirOf(root)).toBe('rtl');
  });

  it('follows a commit from the block both ways', async () => {
    const { root } = await mountHost(Host);
    const button = root.querySelector<HTMLElement>('[data-blok-id="n"] button');

    button?.click();
    await wait(50);
    expect(dirOf(root)).toBe('ltr');
    button?.click();
    await wait(50);
    expect(dirOf(root)).toBe('rtl');
  });

  it('stays through a read-only switch and back', async () => {
    const { fixture, host, root } = await mountHost(Host);
    const show = async (readOnly: boolean): Promise<void> => {
      host.readOnly = readOnly;
      fixture.changeDetectorRef.markForCheck();
      await wait(100);
    };

    await show(true);
    expect(root.querySelector('[data-blok-id="n"] [contenteditable="false"]')).not.toBeNull();
    expect(dirOf(root)).toBe('rtl');
    await show(false);
    expect(root.querySelector('[data-blok-id="n"] [contenteditable="true"]')).not.toBeNull();
    expect(dirOf(root)).toBe('rtl');
  });
});
