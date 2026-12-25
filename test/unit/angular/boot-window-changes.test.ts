/** Host values that change between construction and `isReady`, and quick `data` changes. */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';

vi.mock('@bloklabs/core', async () => ({ Blok: (await import('./_mock-blok')).MockBlok }));

import { blokRegistry } from './_mock-blok';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';

type OnSave = (data: OutputData, api: unknown) => void;

const doc = (text: string): OutputData => ({ blocks: [{ id: '1', type: 'paragraph', data: { text } }] });

const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
};

const mountBooting = async (inputs: Record<string, unknown>): Promise<ComponentFixture<BlokEditorComponent>> => {
  const fixture = TestBed.createComponent(BlokEditorComponent);

  for (const [key, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(key, value);
  }
  await settle(fixture);

  return fixture;
};

const change = async (fixture: ComponentFixture<unknown>, inputs: Record<string, unknown>): Promise<void> => {
  for (const [key, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(key, value);
  }
  await settle(fixture);
};

const becomeReady = async (fixture: ComponentFixture<unknown>): Promise<void> => {
  blokRegistry.last.resolveReady();
  await settle(fixture);
};

describe('host values changed while the editor boots', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    blokRegistry.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends a new [i18n] once the editor is ready', async () => {
    const fixture = await mountBooting({ i18n: { locale: 'en' } });

    await change(fixture, { i18n: { locale: 'ru' } });
    await becomeReady(fixture);

    expect(blokRegistry.last.i18n.update.mock.calls).toEqual([[{ locale: 'ru' }]]);
  });

  it('sends nothing when [i18n] has the same content', async () => {
    const fixture = await mountBooting({ i18n: { locale: 'en' } });

    await change(fixture, { i18n: { locale: 'en' } });
    await becomeReady(fixture);

    expect(blokRegistry.last.i18n.update).not.toHaveBeenCalled();
  });

  it('installs an onSubmit gained by [config]', async () => {
    const fixture = await mountBooting({ config: {} });

    await change(fixture, { config: { onSubmit: (): void => undefined } });
    await becomeReady(fixture);

    expect(blokRegistry.last.handlers.set.mock.calls).toEqual([[{ onSubmit: expect.any(Function) as unknown }]]);
  });

  it('clears an onSubmit dropped by [config]', async () => {
    const fixture = await mountBooting({ config: { onSubmit: (): void => undefined } });

    await change(fixture, { config: {} });
    await becomeReady(fixture);

    expect(blokRegistry.last.handlers.set.mock.calls).toEqual([[{ onSubmit: undefined }]]);
  });

  it('renders [data] that only gained a cover', async () => {
    const fixture = await mountBooting({ data: doc('a') });
    const covered = { ...doc('a'), cover: { url: 'x.png' } };

    await change(fixture, { data: covered });
    await becomeReady(fixture);

    expect(blokRegistry.last.render).toHaveBeenCalledWith(covered);
  });
});

describe('[data] changes that race a render or a save', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    blokRegistry.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('goes back to A when [data] is set to B and back while B renders', async () => {
    const fixture = await mountBooting({ data: doc('A') });

    await becomeReady(fixture);
    const editor = blokRegistry.last;
    const release: Array<() => void> = [];

    editor.render.mockImplementation(() => new Promise<void>((resolve) => release.push(resolve)));
    fixture.componentRef.setInput('data', doc('B'));
    fixture.detectChanges();
    await vi.waitFor(() => expect(editor.render).toHaveBeenCalledTimes(1));
    fixture.componentRef.setInput('data', doc('A'));
    fixture.detectChanges();
    release[0]?.();
    await vi.waitFor(() => expect(editor.render).toHaveBeenCalledTimes(2));

    expect(editor.render).toHaveBeenLastCalledWith(doc('A'));
    release[1]?.();
  });

  it('ignores a late echo that is the first defined [data]', async () => {
    const fixture = await mountBooting({ config: { onSave: (): void => undefined } });

    await becomeReady(fixture);
    const editor = blokRegistry.last;
    const onSave = editor.config.onSave as OnSave;

    onSave(doc('one'), {});
    onSave(doc('one two'), {});
    await change(fixture, { data: doc('one') });

    expect(editor.render).not.toHaveBeenCalled();
  });

  it('renders a document the previous editor had emitted', async () => {
    const fixture = await mountBooting({ config: { onSave: (): void => undefined }, recreateKey: 1 });

    await becomeReady(fixture);
    (blokRegistry.last.config.onSave as OnSave)(doc('X'), {});
    await change(fixture, { recreateKey: 2 });
    await becomeReady(fixture);
    await change(fixture, { data: doc('X') });

    expect(blokRegistry.last.render).toHaveBeenCalledWith(doc('X'));
  });

  it('keeps a late save of the old editor away from the new one', async () => {
    const fixture = await mountBooting({ config: { onSave: (): void => undefined }, recreateKey: 1 });

    await becomeReady(fixture);
    const old = blokRegistry.last.config.onSave as OnSave;

    await change(fixture, { recreateKey: 2 });
    await becomeReady(fixture);
    old(doc('X'), {});
    await change(fixture, { data: doc('X') });

    expect(blokRegistry.last.render).toHaveBeenCalledWith(doc('X'));
  });
});
