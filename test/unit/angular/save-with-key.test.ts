/** Real core, slow last save: a save must say which document it belongs to. */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok, OutputData } from '@/types';
import { BlokContentDirective } from '../../../packages/angular/src/blok-content.directive';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import { provideBlok } from '../../../packages/angular/src/provide-blok';
import type { BlokAngularConfig, SavedWithKey } from '../../../packages/angular/src/types';
import { Paragraph, type ParagraphData } from '../../../src/tools/paragraph';
import { destroyHosts, doc, mountHost, savedText, typeInto, wait, whenReady } from './_real-editor';

vi.setConfig({ testTimeout: 60000 });

/** Its save() ends after the page has moved on. */
class SlowParagraph extends Paragraph {
  public override save(toolsContent: HTMLDivElement): ParagraphData {
    const data = super.save(toolsContent);

    return new Promise((resolve) => setTimeout(() => resolve(data), 60)) as unknown as ParagraphData;
  }
}

const TOOLS = { paragraph: { class: SlowParagraph } };

class DocumentHost {
  docId = 'a';
  tools = TOOLS;
  docs: Record<string, OutputData> = { a: doc('first'), b: doc('second') };
  saved: string[] = [];
  editor: Blok | null = null;

  put(id: unknown, data: OutputData): void {
    this.saved.push(`${String(id)}:${savedText(data)}`);
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor
    [tools]="tools"
    [data]="docs[docId]"
    [recreateKey]="docId"
    (saveWithKey)="store($event)"
    (ready)="editor = $event"
  ></blok-editor>`,
})
class RecreateHost extends DocumentHost {
  store({ data, recreateKey }: SavedWithKey): void {
    this.put(recreateKey, data);
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `@for (id of [docId]; track id) {
    <blok-editor
      [tools]="tools"
      [data]="docs[id]"
      [recreateKey]="id"
      (saveWithKey)="put($event.recreateKey, $event.data)"
      (ready)="editor = $event"
    ></blok-editor>
  }`,
})
class RemountHost extends DocumentHost {}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `@for (id of [docId]; track id) {
    <blok-editor [tools]="tools" [data]="docs[id]" (save)="put(docId, $event)" (ready)="editor = $event"></blok-editor>
  }`,
})
class PlainSaveHost extends DocumentHost {}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokContentDirective],
  template: `<div
    blokContent
    [config]="{ tools, data: docs[docId] }"
    [recreateKey]="docId"
    (saveWithKey)="put($event.recreateKey, $event.data)"
    (ready)="editor = $event"
  ></div>`,
})
class DirectiveRecreateHost extends DocumentHost {}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokContentDirective],
  template: `@for (id of [docId]; track id) {
    <div
      blokContent
      [config]="{ tools, data: docs[id] }"
      [recreateKey]="id"
      (saveWithKey)="put($event.recreateKey, $event.data)"
      (ready)="editor = $event"
    ></div>
  }`,
})
class DirectiveRemountHost extends DocumentHost {}

/** Counts what `onSave` really gets. */
class ArgumentsHost extends DocumentHost {
  config: Partial<BlokAngularConfig> = { tools: TOOLS, data: this.docs.a };
  calls: unknown[][] = [];

  onSave = (...args: unknown[]): void => {
    this.calls.push(args);
  };
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [config]="config" [recreateKey]="docId" (ready)="editor = $event"></blok-editor>`,
})
class ConfigHost extends ArgumentsHost {}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokContentDirective],
  template: `<div blokContent [config]="config" [recreateKey]="docId" (ready)="editor = $event"></div>`,
})
class DirectiveHost extends ArgumentsHost {}

afterEach(() => {
  destroyHosts();
  vi.restoreAllMocks();
});

describe('a slow last save after a document switch', () => {
  it.each([
    ['(saveWithKey)', RecreateHost],
    ['(saveWithKey) of a remounted editor', RemountHost],
    ['(saveWithKey) of [blokContent]', DirectiveRecreateHost],
    ['(saveWithKey) of a remounted [blokContent]', DirectiveRemountHost],
  ])('%s names the old document', async (_name, type) => {
    const { fixture, host, root } = await mountHost<DocumentHost>(type);

    typeInto(root, 'edited');
    await wait(50);
    host.saved = [];
    host.editor = null;
    host.docId = 'b';
    fixture.detectChanges();
    expect(host.saved).toEqual([]);
    await whenReady(host);

    expect(host.saved).toEqual(['a:edited']);

    typeInto(root, 'next');
    await wait(900);

    expect(host.saved).toEqual(['a:edited', 'b:next']);
  });

  it('(save) gives only the data, so the page id is already the new one', async () => {
    const { fixture, host, root } = await mountHost<DocumentHost>(PlainSaveHost);

    typeInto(root, 'edited');
    await wait(50);
    host.saved = [];
    host.editor = null;
    host.docId = 'b';
    fixture.detectChanges();
    await whenReady(host);

    expect(host.saved).toEqual(['b:edited']);
  });
});

describe('onSave gets exactly (data, api)', () => {
  it.each([
    ['in [config]', ConfigHost],
    ['in [blokContent]', DirectiveHost],
  ])('%s', async (_name, type) => {
    const { fixture, host, root } = await mountHost<ArgumentsHost>(type);

    host.config = { ...host.config, onSave: host.onSave };
    fixture.detectChanges();
    typeInto(root, 'edited');
    await wait(900);

    expect(host.calls.length).toBeGreaterThan(0);
    expect(host.calls.map((args) => args.length)).toEqual(host.calls.map(() => 2));
  });

  it.each([
    ['<blok-editor>', ConfigHost],
    ['[blokContent]', DirectiveHost],
  ])('in provideBlok() for %s', async (_name, type) => {
    const calls: unknown[][] = [];

    TestBed.configureTestingModule({
      providers: [provideBlok({ onSave: (...args: unknown[]): void => void calls.push(args) })],
    });
    const { root } = await mountHost<ArgumentsHost>(type);

    typeInto(root, 'edited');
    await wait(900);

    expect(calls.length).toBeGreaterThan(0);
    expect(calls.map((args) => args.length)).toEqual(calls.map(() => 2));
  });
});
