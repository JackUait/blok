/** An Angular `effect()` that writes through `injectBlocks`, with the real core. */
import { ChangeDetectionStrategy, Component, effect, signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok } from '@/types';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import { injectBlocks } from '../../../packages/angular/src/useBlocks';
import { Paragraph } from '../../../src/tools/paragraph';
import { destroyHosts, doc, mountHost, wait } from './_real-editor';

vi.setConfig({ testTimeout: 60000 });

/** Stops the effects from writing, so a runaway one fails the test instead of hanging it. */
const RUN_LIMIT = 20;

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [tools]="tools" [data]="data" (ready)="live.set($event)"></blok-editor>`,
})
class WriterHost {
  readonly tools = { paragraph: { class: Paragraph } };
  readonly data = doc('first');
  readonly live = signal<Blok | null>(null);
  readonly within = signal<string | null>('p1');
  readonly blocks = injectBlocks(this.live, { within: this.within });
  readonly runs: string[] = [];

  constructor() {
    for (const name of ['one', 'two']) {
      effect(() => {
        if (this.live() === null || this.runs.length >= RUN_LIMIT) {
          return;
        }
        this.runs.push(name);
        this.blocks.insert({ type: 'paragraph', data: { text: name } });
      });
    }
  }

  get editor(): Blok | null {
    return this.live();
  }
}

describe('injectBlocks inside an effect that only writes', () => {
  afterEach(() => {
    destroyHosts();
    vi.restoreAllMocks();
  });

  it('runs once for its own insert, for another effect, and for a later change', async () => {
    const { host } = await mountHost(WriterHost);

    expect(host.runs).toEqual(['one', 'two']);

    host.blocks.update('p1', { text: 'changed' });
    await wait(300);

    expect(host.runs).toEqual(['one', 'two']);
  });

  it('does not run again when the within signal changes', async () => {
    const { host } = await mountHost(WriterHost);

    host.within.set('other');
    await wait(300);

    expect(host.runs).toEqual(['one', 'two']);
  });
});
