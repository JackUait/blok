/** `[config]` and `provideBlok()`: merge rules, and changes on a live editor. */
import { ChangeDetectionStrategy, Component, type EnvironmentProviders } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BlokAngularConfig } from '../../../packages/angular/src/types';

vi.mock('@bloklabs/core', async () => ({ Blok: (await import('./_mock-blok')).MockBlok }));

import { blokRegistry } from './_mock-blok';
import { BlokContentDirective } from '../../../packages/angular/src/blok-content.directive';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import { provideBlok } from '../../../packages/angular/src/provide-blok';

type Config = Partial<BlokAngularConfig>;

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [config]="config" [recreateKey]="key"></blok-editor>`,
})
class ComponentHost {
  key = 1;
  config: Config = {};
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokContentDirective],
  template: `<div blokContent [config]="config" [recreateKey]="key"></div>`,
})
class DirectiveHost {
  key = 1;
  config: Config = {};
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokContentDirective],
  template: `<div blokContent [recreateKey]="key" [config]="config"></div>`,
})
class KeyFirstDirectiveHost extends DirectiveHost {}

type Host = ComponentHost | DirectiveHost;

const settle = async (fixture: ComponentFixture<unknown>): Promise<void> => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
};

const mountReady = async (
  type: new () => Host,
  config: Config,
  providers: EnvironmentProviders[] = []
): Promise<ComponentFixture<Host>> => {
  TestBed.configureTestingModule({ providers });
  const fixture = TestBed.createComponent<Host>(type);

  fixture.componentInstance.config = config;
  await settle(fixture);
  blokRegistry.last.resolveReady();
  await settle(fixture);

  return fixture;
};

const setConfig = async (fixture: ComponentFixture<Host>, config: Config): Promise<void> => {
  fixture.componentInstance.config = config;
  await settle(fixture);
};

beforeEach(() => {
  vi.clearAllMocks();
  blokRegistry.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('provideBlok() defaults', () => {
  it.each([['<blok-editor>', ComponentHost], ['[blokContent]', DirectiveHost]])(
    'survive an undefined value in [config] on %s',
    async (_name, type) => {
      const user = { id: 'ada' };

      await mountReady(type, { user: undefined, minHeight: undefined }, [provideBlok({ user, minHeight: 50 })]);

      expect(blokRegistry.last.config).toMatchObject({ user, minHeight: 50 });
    }
  );

  it('keep the editor read-only after it is ready', async () => {
    await mountReady(ComponentHost, {}, [provideBlok({ readOnly: true })]);

    expect(blokRegistry.last.readOnly.set).toHaveBeenLastCalledWith(true);
  });
});

describe.each([['<blok-editor>', ComponentHost], ['[blokContent]', DirectiveHost]])('a changed [config] on %s', (_name, type) => {
  it('reaches the live editor', async () => {
    const fixture = await mountReady(type, { theme: 'light' });

    await setConfig(fixture, {
      theme: 'dark',
      contrast: 'high',
      width: 'full',
      placeholder: 'Write',
      hideToolbar: true,
      toolbarPosition: 'right',
      inlineToolbar: ['bold'],
      readOnly: true,
      style: { tokens: { '--blok-x': '1' } },
      i18n: { locale: 'ru' },
    });
    const editor = blokRegistry.last;

    expect(blokRegistry.instances).toHaveLength(1);
    expect(editor.theme.set.mock.calls).toEqual([['dark']]);
    expect(editor.contrast.set.mock.calls).toEqual([['high']]);
    expect(editor.width.set.mock.calls).toEqual([['full']]);
    expect(editor.placeholder.set.mock.calls).toEqual([['Write']]);
    expect(editor.toolbar.setHidden.mock.calls).toEqual([[true]]);
    expect(editor.toolbar.setPosition.mock.calls).toEqual([['right']]);
    expect(editor.tools.setInlineToolbar.mock.calls).toEqual([[['bold']]]);
    expect(editor.readOnly.set).toHaveBeenLastCalledWith(true);
    expect(editor.tokens.set.mock.calls).toEqual([[{ '--blok-x': '1' }]]);
    expect(editor.i18n.update.mock.calls).toEqual([[{ locale: 'ru' }]]);
  });

  it('sends nothing for a new object with the same content', async () => {
    const config = (): Config => ({ theme: 'dark', style: { tokens: { '--blok-x': '1' } }, inlineToolbar: ['bold'] });
    const fixture = await mountReady(type, config());

    await setConfig(fixture, config());
    const editor = blokRegistry.last;

    expect(editor.theme.set).not.toHaveBeenCalled();
    expect(editor.tokens.set).not.toHaveBeenCalled();
    expect(editor.tools.setInlineToolbar).not.toHaveBeenCalled();
    expect(editor.handlers.set).not.toHaveBeenCalled();
  });

  it('calls the latest function for hooks core reads once', async () => {
    const hooks = (name: string, calls: string[]): Config => ({
      onBeforePaste: (html) => {
        calls.push(`${name}:paste`);

        return html;
      },
      onError: () => {
        calls.push(`${name}:error`);
      },
      onImageFailure: () => {
        calls.push(`${name}:image`);

        return false;
      },
      resolveUser: () => {
        calls.push(`${name}:user`);

        return { name: 'Ada' };
      },
      onThemeChange: () => {
        calls.push(`${name}:theme`);
      },
      onContrastChange: () => {
        calls.push(`${name}:contrast`);
      },
    });
    const calls: string[] = [];
    const fixture = await mountReady(type, hooks('old', calls));

    await setConfig(fixture, hooks('new', calls));
    const built = blokRegistry.last.config as Record<string, (...args: unknown[]) => unknown>;

    expect(built.onBeforePaste('<b>x</b>')).toBe('<b>x</b>');
    built.onError(new Error('x'), { source: 'save' });
    expect(built.onImageFailure({ reason: 'fail', failures: [] })).toBe(false);
    expect(built.resolveUser('ada')).toEqual({ name: 'Ada' });
    built.onThemeChange('dark');
    built.onContrastChange('high');
    expect(calls).toEqual(['new:paste', 'new:error', 'new:image', 'new:user', 'new:theme', 'new:contrast']);
  });

  it('calls onThemeChange and onContrastChange gained after the editor is ready', async () => {
    const fixture = await mountReady(type, {});
    const onThemeChange = vi.fn();
    const onContrastChange = vi.fn();

    await setConfig(fixture, { onThemeChange, onContrastChange });
    const built = blokRegistry.last.config as Record<string, ((value: string) => void) | undefined>;

    built.onThemeChange?.('dark');
    built.onContrastChange?.('high');
    expect(onThemeChange.mock.calls).toEqual([['dark']]);
    expect(onContrastChange.mock.calls).toEqual([['high']]);
  });

  it('calls the latest page title callback and onReady', async () => {
    const calls: string[] = [];
    const config = (name: string): Config => ({
      pageTitle: { onChange: () => calls.push(`${name}:title`) },
      onReady: () => {
        calls.push(`${name}:ready`);
      },
    });
    const fixture = await mountReady(type, config('old'));

    await setConfig(fixture, config('new'));
    const { pageTitle, onReady } = blokRegistry.last.config as {
      pageTitle: { onChange(title: string): void };
      onReady(): void;
    };

    pageTitle.onChange('T');
    onReady();
    expect(calls).toEqual(['new:title', 'new:ready']);
  });

  it('pastes the html as it is once onBeforePaste is dropped', async () => {
    const fixture = await mountReady(type, { onBeforePaste: () => null });

    await setConfig(fixture, {});

    expect((blokRegistry.last.config.onBeforePaste as (html: string) => string | null)('x')).toBe('x');
  });

  it('shows the controls again when readOnly drops hideControls', async () => {
    const fixture = await mountReady(type, { readOnly: { hideControls: true } });

    await setConfig(fixture, { readOnly: true });
    expect(blokRegistry.last.readOnly.set).toHaveBeenLastCalledWith(true, { hideControls: false });

    await setConfig(fixture, { readOnly: false });
    expect(blokRegistry.last.readOnly.set).toHaveBeenLastCalledWith(false);
  });

  it('shows the toolbar again when hideToolbar is dropped', async () => {
    const fixture = await mountReady(type, { hideToolbar: true });

    await setConfig(fixture, {});
    expect(blokRegistry.last.toolbar.setHidden.mock.calls).toEqual([[false]]);

    await setConfig(fixture, { hideToolbar: true });
    expect(blokRegistry.last.toolbar.setHidden.mock.calls).toEqual([[false], [true]]);
  });

  it('calls the latest notifier, and the one it was built with once it is dropped', async () => {
    const first = vi.fn();
    const next = vi.fn();
    const fixture = await mountReady(type, { notifier: first });
    const built = blokRegistry.last.config.notifier as (options: { message: string }) => void;

    await setConfig(fixture, { notifier: next });
    built({ message: 'one' });
    await setConfig(fixture, {});
    built({ message: 'two' });

    expect(next.mock.calls).toEqual([[{ message: 'one' }]]);
    expect(first.mock.calls).toEqual([[{ message: 'two' }]]);
  });

  it('keeps the built-in notifier when the host passes none', async () => {
    await mountReady(type, {});

    expect(blokRegistry.last.config.notifier).toBeUndefined();
  });

  it('calls onBeforePaste, onError and onImageFailure gained after the editor is ready', async () => {
    const fixture = await mountReady(type, {});
    const onError = vi.fn();

    await setConfig(fixture, { onBeforePaste: (html) => html.toUpperCase(), onError, onImageFailure: () => false });
    const built = blokRegistry.last.config as Record<string, ((...args: unknown[]) => unknown) | undefined>;

    expect(built.onBeforePaste?.('x')).toBe('X');
    expect(built.onImageFailure?.({ reason: 'fail', failures: [] })).toBe(false);
    built.onError?.('boom', { source: 'save' });
    expect(onError.mock.calls).toEqual([['boom', { source: 'save' }]]);
  });
});

describe('a changed callback', () => {
  it.each(['onBeforePaste', 'onError', 'onImageFailure'])('input %s is the one the editor calls', async (name) => {
    const old = vi.fn();
    const next = vi.fn();
    const fixture = TestBed.createComponent(BlokEditorComponent);

    fixture.componentRef.setInput(name, old);
    await settle(fixture);
    blokRegistry.last.resolveReady();
    await settle(fixture);
    fixture.componentRef.setInput(name, next);
    await settle(fixture);
    (blokRegistry.last.config[name] as (value: string) => unknown)('x');

    expect(old).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it.each(['themeChange', 'contrastChange'] as const)('%s reaches a listener added after mount', async (output) => {
    const fixture = TestBed.createComponent(BlokEditorComponent);

    await settle(fixture);
    blokRegistry.last.resolveReady();
    await settle(fixture);
    const listener = vi.fn();

    fixture.componentInstance[output].subscribe(listener);
    const name = output === 'themeChange' ? 'onThemeChange' : 'onContrastChange';

    (blokRegistry.last.config[name] as ((value: string) => void) | undefined)?.('dark');

    expect(listener.mock.calls).toEqual([['dark']]);
  });

  it('of [blokContent] replaces the installed handler', async () => {
    const first = (): void => undefined;
    const second = (): void => undefined;
    const fixture = await mountReady(DirectiveHost, { onSave: first });

    await setConfig(fixture, { onSave: second });
    await setConfig(fixture, {});

    expect(blokRegistry.last.handlers.set.mock.calls).toEqual([[{ onSave: second }], [{ onSave: undefined }]]);
  });
});

describe('[blokContent] recreateKey', () => {
  it.each([['config first', DirectiveHost], ['recreateKey first', KeyFirstDirectiveHost]])(
    'builds the new editor from the new config with %s',
    async (_name, type) => {
      const fixture = await mountReady(type, { minHeight: 1 });

      fixture.componentInstance.key = 2;
      await setConfig(fixture, { minHeight: 2 });

      expect(blokRegistry.instances).toHaveLength(2);
      expect(blokRegistry.last.config.minHeight).toBe(2);
    }
  );

  it('still rebuilds when code sets it on the directive', async () => {
    const fixture = TestBed.createComponent(DirectiveHost);

    await settle(fixture);
    const directive = fixture.debugElement.children[0].injector.get(BlokContentDirective);

    directive.recreateKey = 'other';
    await settle(fixture);

    expect(blokRegistry.instances).toHaveLength(2);
    expect(blokRegistry.instances[0].destroy).toHaveBeenCalledTimes(1);
  });
});
