/** Every config key is an input or an output of `<blok-editor>`. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ChangeDetectionStrategy, Component, reflectComponentType } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';

vi.mock('@bloklabs/core', async () => ({ Blok: (await import('./_mock-blok')).MockBlok }));

import { blokRegistry } from './_mock-blok';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import { CONFIG_INPUT_KEYS } from '../../../packages/angular/src/config-inputs';
import { provideBlok } from '../../../packages/angular/src/provide-blok';

/** The type system keeps this list of React's complete. Read as text: its types need React. */
const CONFIG_KEYS = Array.from(
  readFileSync(join(__dirname, '../../../packages/react/src/config-keys.ts'), 'utf-8').matchAll(/^ {2}'(\w+)',$/gm),
  ([, key]) => key
);

/** Keys whose input or output has another name. */
const OTHER_NAMES: Partial<Record<string, string>> = {
  style: 'styleTokens',
  onReady: 'ready',
  onSave: 'save',
  onSaveWithKey: 'saveWithKey',
  onChange: 'change',
  onAfterRender: 'afterRender',
  onThemeChange: 'themeChange',
  onContrastChange: 'contrastChange',
};

const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
};

const mount = async (inputs: Record<string, unknown>, ready = true): Promise<ComponentFixture<BlokEditorComponent>> => {
  const fixture = TestBed.createComponent(BlokEditorComponent);

  Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
  await settle(fixture);
  if (ready) {
    blokRegistry.last.resolveReady();
    await settle(fixture);
  }

  return fixture;
};

const paragraph = (text: string): OutputData => ({ blocks: [{ id: 'p', type: 'paragraph', data: { text } }] });

beforeEach(() => {
  vi.clearAllMocks();
  blokRegistry.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('config keys of <blok-editor>', () => {
  it('knows the config keys', () => {
    expect(CONFIG_KEYS).toEqual(expect.arrayContaining([...CONFIG_INPUT_KEYS]));
  });

  it.each(CONFIG_KEYS)('%s has an input or an output', (key) => {
    const mirror = reflectComponentType(BlokEditorComponent);
    const names = [...(mirror?.inputs ?? []), ...(mirror?.outputs ?? [])].map(({ templateName }) => templateName);

    expect(names).toContain(OTHER_NAMES[key] ?? key);
  });

  it.each(CONFIG_INPUT_KEYS.filter((key) => !['onEnter', 'onSubmit', 'resolveUser', 'pageTitle', 'notifier'].includes(key)))(
    '[%s] reaches the editor and wins over [config]',
    async (key) => {
      const own = { own: key };

      await mount({ config: { [key]: { fromConfig: key } }, [key]: own }, false);

      expect(blokRegistry.last.config[key]).toEqual(own);
    }
  );

  it('an input that is not set leaves [config] and provideBlok() alone', async () => {
    TestBed.configureTestingModule({ providers: [provideBlok({ minHeight: 50 })] });
    await mount({ config: { documentId: 'doc' }, minHeight: undefined, documentId: undefined }, false);

    expect(blokRegistry.last.config).toMatchObject({ minHeight: 50, documentId: 'doc' });
  });

  it('[onEnter] and [onSubmit] are installed, replaced and removed on the live editor', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const fixture = await mount({ onSubmit: first });
    const { config, handlers } = blokRegistry.last;

    expect(config.onEnter).toBeUndefined();
    fixture.componentRef.setInput('onSubmit', second);
    await settle(fixture);
    (config.onSubmit as (data: OutputData) => void)(paragraph('x'));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('onSubmit', undefined);
    await settle(fixture);
    expect(handlers.set.mock.calls).toEqual([[{ onSubmit: undefined }]]);
  });

  it('[notifier] wins over [config], and the latest function is called', async () => {
    const fromConfig = vi.fn();
    const first = vi.fn();
    const second = vi.fn();
    const fixture = await mount({ config: { notifier: fromConfig }, notifier: first });
    const { notifier } = blokRegistry.last.config as { notifier(options: { message: string }): void };

    notifier({ message: 'one' });
    fixture.componentRef.setInput('notifier', second);
    await settle(fixture);
    notifier({ message: 'two' });

    expect(fromConfig).not.toHaveBeenCalled();
    expect(first.mock.calls).toEqual([[{ message: 'one' }]]);
    expect(second.mock.calls).toEqual([[{ message: 'two' }]]);
  });

  it('[pageTitle] and [resolveUser] call the latest function', async () => {
    const calls: string[] = [];
    const inputs = (name: string): Record<string, unknown> => ({
      pageTitle: { onChange: () => calls.push(`title ${name}`) },
      resolveUser: () => {
        calls.push(`user ${name}`);

        return null;
      },
    });
    const fixture = await mount(inputs('old'));
    const { pageTitle, resolveUser } = blokRegistry.last.config as {
      pageTitle: { onChange(title: string): void };
      resolveUser(id: string): unknown;
    };

    Object.entries(inputs('new')).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    await settle(fixture);
    pageTitle.onChange('T');
    resolveUser('ada');

    expect(calls).toEqual(['title new', 'user new']);
  });
});

describe('[locale]', () => {
  it('starts the editor in that language and wins over i18n.locale', async () => {
    await mount({ locale: 'ru', i18n: { locale: 'en', messages: { a: 'b' } } }, false);

    expect(blokRegistry.last.config.i18n).toEqual({ locale: 'ru', messages: { a: 'b' } });
  });

  it('keeps the messages of [config]', async () => {
    await mount({ locale: 'ru', config: { i18n: { messages: { a: 'b' } } } }, false);

    expect(blokRegistry.last.config.i18n).toEqual({ locale: 'ru', messages: { a: 'b' } });
  });

  it('changes the language of the live editor', async () => {
    const fixture = await mount({ locale: 'en' });

    fixture.componentRef.setInput('locale', 'ru');
    await settle(fixture);

    expect(blokRegistry.instances).toHaveLength(1);
    expect(blokRegistry.last.i18n.update.mock.calls).toEqual([[{ locale: 'ru' }]]);
  });
});

describe('methods of <blok-editor>', () => {
  it('clear() empties the editor, and the same [data] set again is drawn', async () => {
    const fixture = await mount({ data: paragraph('A') });

    await fixture.componentInstance.clear();
    expect(blokRegistry.last.clear).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('data', paragraph('A'));
    await settle(fixture);
    expect(blokRegistry.last.render).toHaveBeenCalledTimes(1);
  });

  it('a clear() that fails leaves the document as it was', async () => {
    const fixture = await mount({ data: paragraph('A') });

    blokRegistry.last.clear.mockRejectedValueOnce(new Error('busy'));
    await expect(fixture.componentInstance.clear()).rejects.toThrow('busy');
    fixture.componentRef.setInput('data', paragraph('A'));
    await settle(fixture);

    expect(blokRegistry.last.render).not.toHaveBeenCalled();
  });

  it('setReadOnly() sets the mode, and without an argument switches it', async () => {
    const fixture = await mount({});
    const { readOnly } = blokRegistry.last;

    readOnly.set.mockClear();
    void fixture.componentInstance.setReadOnly(true);
    readOnly.isEnabled = true;
    void fixture.componentInstance.setReadOnly();

    expect(readOnly.set.mock.calls).toEqual([[true], [false]]);
  });

  it('setReadOnly() holds while [config] changes something else', async () => {
    const fixture = await mount({ config: { theme: 'light' } });

    void fixture.componentInstance.setReadOnly(true);
    blokRegistry.last.readOnly.set.mockClear();
    fixture.componentRef.setInput('config', { theme: 'dark' });
    await settle(fixture);

    expect(blokRegistry.last.theme.set).toHaveBeenCalledWith('dark');
    expect(blokRegistry.last.readOnly.set).not.toHaveBeenCalled();
  });

  it('do nothing before the editor is ready', async () => {
    const { componentInstance } = await mount({}, false);

    expect(componentInstance.clear()).toBeUndefined();
    expect(componentInstance.setReadOnly(true)).toBeUndefined();
    expect(blokRegistry.last.clear).not.toHaveBeenCalled();
  });
});

@Component({
  standalone: true,
  imports: [BlokEditorComponent],
  changeDetection: ChangeDetectionStrategy.Default,
  template: `<blok-editor locale="ru" documentId="doc" [minHeight]="40"></blok-editor>`,
})
class TemplateHost {}

describe('the inputs in a template', () => {
  it('bind like any other input', async () => {
    const fixture = TestBed.createComponent(TemplateHost);

    await settle(fixture);

    expect(blokRegistry.last.config).toMatchObject({ documentId: 'doc', minHeight: 40, i18n: { locale: 'ru' } });
  });
});
