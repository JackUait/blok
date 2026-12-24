/** `recreateKey` with the real core: destroy() really strips the old instance. */
import { ChangeDetectionStrategy, Component, ViewChild, computed, signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok, OutputData } from '@/types';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import { injectBlocks } from '../../../packages/angular/src/useBlocks';
import type { BlokAngularConfig } from '../../../packages/angular/src/types';
import { Paragraph } from '../../../src/tools/paragraph';
import { destroyHosts, doc, mountHost, savedText, shownText, typeInto, wait, whenReady } from './_real-editor';

const TOOLS = { paragraph: { class: Paragraph } };

vi.setConfig({ testTimeout: 60000 });

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor
    [tools]="tools"
    [(data)]="data"
    [recreateKey]="key"
    [styleTokens]="tokens"
    (save)="saves.push($event)"
    (ready)="editor = $event"
  ></blok-editor>`,
})
class TwoWayHost {
  key = 'a';
  tools = TOOLS;
  tokens: Record<string, string> = { '--blok-popover-bg': 'rgb(1, 2, 3)' };
  data: OutputData | undefined = doc('original');
  saves: OutputData[] = [];
  editor: Blok | null = null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor
    [tools]="tools"
    [data]="data"
    [config]="config"
    [recreateKey]="key"
    (ready)="editor = $event"
  ></blok-editor>`,
})
class ConfigSaveHost {
  key = 'a';
  tools = TOOLS;
  data = doc('original');
  saved: string[] = [];
  config: Partial<BlokAngularConfig> = { onSave: (data) => this.saved.push(`a:${savedText(data)}`) };
  editor: Blok | null = null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor
    [tools]="tools"
    [recreateKey]="key"
    (blocksRendered)="batches = batches + 1"
    (blockRendered)="blocks = blocks + 1"
    (ready)="editor = $event"
  ></blok-editor>`,
})
class RenderedEventsHost {
  key = 1;
  batches = 0;
  blocks = 0;
  tools = TOOLS;
  editor: Blok | null = null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [tools]="tools" [recreateKey]="key" (ready)="editor = $event"></blok-editor>`,
})
class InjectBlocksHost {
  key = 1;
  tools = TOOLS;
  editor: Blok | null = null;
  readonly component = signal<BlokEditorComponent | null>(null);
  @ViewChild(BlokEditorComponent) set child(value: BlokEditorComponent) {
    this.component.set(value);
  }
  readonly blocks = injectBlocks(computed(() => this.component()?.instance() ?? null));
}

afterEach(() => {
  destroyHosts();
  vi.restoreAllMocks();
});

describe('recreateKey with [(data)]', () => {
  it.each([
    ['already saved', 900],
    ['still inside the save window', 50],
  ])('keeps an edit that is %s', async (_name, delay) => {
    const { fixture, host, root } = await mountHost(TwoWayHost);

    typeInto(root, 'edited');
    await wait(delay);
    host.editor = null;
    host.key = 'b';
    fixture.detectChanges();
    await whenReady(host);

    expect({ host: savedText(host.data), shown: shownText(root) }).toEqual({ host: 'edited', shown: 'edited' });
  });

  it('does not write the old document over a new one opened in the same pass', async () => {
    const { fixture, host, root } = await mountHost(TwoWayHost);

    typeInto(root, 'edited');
    await wait(50);
    host.saves = [];
    host.editor = null;
    host.data = doc('second');
    host.key = 'b';
    fixture.detectChanges();
    await whenReady(host);

    expect({ host: savedText(host.data), shown: shownText(root) }).toEqual({ host: 'second', shown: 'second' });
    expect(savedText(host.saves[0])).toBe('edited');
  });

  it('shows the same document again when it loads after the recreate', async () => {
    const { fixture, host, root } = await mountHost(TwoWayHost);

    typeInto(root, 'edited');
    await wait(900);
    const loaded = host.data;

    host.editor = null;
    host.data = undefined;
    host.key = 'b';
    fixture.detectChanges();
    await whenReady(host);
    host.data = structuredClone(loaded);
    fixture.detectChanges();
    await wait(600);

    expect(shownText(root)).toBe('edited');
  });

  it('keeps [styleTokens]', async () => {
    const { fixture, host } = await mountHost(TwoWayHost);

    host.editor = null;
    host.key = 'b';
    fixture.detectChanges();
    const next = await whenReady(host);

    expect(next.tokens.get()).toEqual(host.tokens);
  });

  it('leaves no trace of the old editor in the page', async () => {
    const { fixture, host, root } = await mountHost(TwoWayHost);
    const mount = root.querySelector('[blokContent]');
    const before = mount?.children.length;

    for (const key of ['b', 'c']) {
      host.editor = null;
      host.key = key;
      fixture.detectChanges();
      await whenReady(host);
    }

    expect(mount?.children.length).toBe(before);
  });
});

describe('recreateKey with an onSave in [config]', () => {
  it('sends the last edit of the old document to the onSave it was opened with', async () => {
    const { fixture, host, root } = await mountHost(ConfigSaveHost);

    typeInto(root, 'edited');
    await wait(50);
    host.saved = [];
    host.editor = null;
    host.data = doc('second');
    host.config = { onSave: (data) => host.saved.push(`b:${savedText(data)}`) };
    host.key = 'b';
    fixture.detectChanges();
    await whenReady(host);

    expect(host.saved).toEqual(['a:edited']);
  });

  it('still sends it when the new config has no onSave', async () => {
    const { fixture, host, root } = await mountHost(ConfigSaveHost);

    typeInto(root, 'edited');
    await wait(50);
    host.saved = [];
    host.editor = null;
    host.config = {};
    host.key = 'b';
    fixture.detectChanges();
    await whenReady(host);

    expect(host.saved).toEqual(['a:edited']);
  });
});

describe('subscriptions on an editor that is gone', () => {
  it('recreates with (blocksRendered) and (blockRendered) bound', async () => {
    const { fixture, host } = await mountHost(RenderedEventsHost);

    host.editor = null;
    host.key = 2;
    expect(() => fixture.detectChanges()).not.toThrow();
    await whenReady(host);
  });

  it('recreates with injectBlocks bound, and reads the new editor', async () => {
    const { fixture, host } = await mountHost(InjectBlocksHost);

    host.editor = null;
    host.key = 2;
    expect(() => fixture.detectChanges()).not.toThrow();
    expect(() => host.blocks.getBlocksCount()).not.toThrow();
    const next = await whenReady(host);

    fixture.detectChanges();
    expect(host.blocks.getBlocksCount()).toBe(next.blocks.getBlocksCount());
  });

  it('destroys the page with injectBlocks bound', async () => {
    const { fixture } = await mountHost(InjectBlocksHost);

    expect(() => fixture.destroy()).not.toThrow();
  });
});
