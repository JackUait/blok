/** Angular forms with the real core and the real form directives. */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok, OutputData } from '@/types';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import { provideBlok } from '../../../packages/angular/src/provide-blok';
import { Paragraph } from '../../../src/tools/paragraph';
import { destroyHosts, doc, mountHost, savedText, shownText, typeInto, wait, whenReady } from './_real-editor';

const TOOLS = { paragraph: { class: Paragraph } };

vi.setConfig({ testTimeout: 60000 });

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent, ReactiveFormsModule],
  template: `<blok-editor
    [tools]="tools"
    [formControl]="control"
    [recreateKey]="key"
    (ready)="editor = $event"
  ></blok-editor>`,
})
class FormHost {
  key = 1;
  tools = TOOLS;
  control = new FormControl<OutputData>(doc('original'), { nonNullable: true });
  editor: Blok | null = null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent, ReactiveFormsModule],
  template: `<blok-editor
    [tools]="tools"
    [readOnly]="readOnly"
    [formControl]="control"
    (ready)="editor = $event"
  ></blok-editor>`,
})
class LockedFormHost {
  readOnly: boolean | undefined = true;
  tools = TOOLS;
  control = new FormControl<OutputData>(doc('original'), { nonNullable: true });
  editor: Blok | null = null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent, FormsModule],
  template: `<blok-editor
    [tools]="tools"
    [(ngModel)]="docs[open]"
    [recreateKey]="open"
    (ready)="editor = $event"
  ></blok-editor>`,
})
class NgModelDocsHost {
  open = 'a';
  tools = TOOLS;
  docs: Record<string, OutputData> = { a: doc('first'), b: doc('second') };
  editor: Blok | null = null;
}

afterEach(() => {
  destroyHosts();
  vi.restoreAllMocks();
});

describe('a form-bound editor follows the form after the user typed', () => {
  it('shows the initial document again after control.reset()', async () => {
    const { fixture, host, root } = await mountHost(FormHost);

    typeInto(root, 'edited');
    await wait(900);
    expect(savedText(host.control.value)).toBe('edited');

    host.control.reset();
    fixture.detectChanges();
    await wait(600);

    expect({ form: savedText(host.control.value), shown: shownText(root) }).toEqual({ form: 'original', shown: 'original' });
  });

  it('shows the initial document after control.reset() even when the editor saved that text itself', async () => {
    const { fixture, host, root } = await mountHost(FormHost);

    for (const text of ['edited', 'original', 'edited again']) {
      typeInto(root, text);
      await wait(900);
      expect(savedText(host.control.value)).toBe(text);
    }

    host.control.reset();
    fixture.detectChanges();
    await wait(600);

    expect({ form: savedText(host.control.value), shown: shownText(root) }).toEqual({ form: 'original', shown: 'original' });
  });

  it.each([
    ['saved', 900],
    ['inside the save window', 50],
  ])('keeps an edit that is %s when recreateKey changes', async (_name, delay) => {
    const { fixture, host, root } = await mountHost(FormHost);

    typeInto(root, 'edited');
    await wait(delay);
    host.editor = null;
    host.key = 2;
    fixture.detectChanges();
    await whenReady(host);

    expect({ form: savedText(host.control.value), shown: shownText(root) }).toEqual({ form: 'edited', shown: 'edited' });
  });

  it('saves the last edit into the control it was made in when the control is swapped', async () => {
    const { fixture, host, root } = await mountHost(FormHost);
    const first = host.control;

    typeInto(root, 'edited');
    await wait(50);
    host.editor = null;
    host.control = new FormControl<OutputData>(doc('second'), { nonNullable: true });
    host.key = 2;
    fixture.detectChanges();
    await whenReady(host);

    expect(savedText(first.value)).toBe('edited');
    expect({ form: savedText(host.control.value), shown: shownText(root) }).toEqual({ form: 'second', shown: 'second' });
  });

  it('does not write the old document into the next [(ngModel)] document', async () => {
    const { fixture, host, root } = await mountHost(NgModelDocsHost);

    typeInto(root, 'first edited');
    await wait(50);
    host.editor = null;
    host.open = 'b';
    fixture.detectChanges();
    await whenReady(host);
    await wait(600);

    expect({ model: savedText(host.docs.b), shown: shownText(root) }).toEqual({ model: 'second', shown: 'second' });
  });
});

describe('read-only on a form-bound editor', () => {
  it('stays on while the control is enabled', async () => {
    const { host } = await mountHost(LockedFormHost);

    expect(host.editor?.readOnly.isEnabled).toBe(true);
  });

  it('follows the control when the input is off', async () => {
    const { fixture, host } = await mountHost(LockedFormHost);

    host.readOnly = false;
    fixture.detectChanges();
    await wait(100);
    expect(host.editor?.readOnly.isEnabled).toBe(false);

    host.control.disable();
    fixture.detectChanges();
    await wait(100);
    expect(host.editor?.readOnly.isEnabled).toBe(true);

    host.control.enable();
    fixture.detectChanges();
    await wait(100);
    expect(host.editor?.readOnly.isEnabled).toBe(false);
  });

  it('keeps the provideBlok default while the control is enabled', async () => {
    TestBed.configureTestingModule({ providers: [provideBlok({ readOnly: true })] });
    const { fixture, host } = await mountHost(LockedFormHost);

    host.readOnly = undefined;
    fixture.detectChanges();
    await wait(100);

    expect(host.editor?.readOnly.isEnabled).toBe(true);
  });
});
