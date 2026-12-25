/** An option that is set and then taken away goes back to the default of core. The placeholder keeps its text. */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok, BlokConfig, EditorWidth } from '@/types';
import { BlokEditorComponent } from '../../../packages/angular/src/blok-editor.component';
import { provideBlok } from '../../../packages/angular/src/provide-blok';
import { Paragraph } from '../../../src/tools/paragraph';
import { destroyHosts, doc, mountHost, type MountedHost } from './_real-editor';

vi.setConfig({ testTimeout: 60000 });

type Options = Pick<BlokConfig, 'theme' | 'contrast' | 'placeholder' | 'toolbarPosition' | 'inlineToolbar' | 'style'> & {
  width?: EditorWidth;
};

const OPTIONS = {
  theme: 'dark',
  contrast: 'high',
  width: 'full',
  placeholder: 'Write here',
  toolbarPosition: 'right',
  inlineToolbar: false,
  style: { tokens: { '--blok-popover-bg': '#123456' } },
} satisfies Options;

const DEFAULTS = {
  theme: 'auto',
  contrast: 'auto',
  width: 'narrow',
  placeholder: false,
  hint: 'Write something or press / to select a tool',
  toolbarPosition: 'left',
  inlineToolbar: true,
  tokens: {},
};

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor
    [tools]="tools" [data]="data" [config]="config"
    [theme]="own.theme" [contrast]="own.contrast" [width]="own.width" [placeholder]="own.placeholder"
    [toolbarPosition]="own.toolbarPosition" [inlineToolbar]="own.inlineToolbar" [styleTokens]="own.style?.tokens"
    (ready)="editor = $event"></blok-editor>`,
})
class Host {
  readonly tools = { paragraph: { class: Paragraph } };
  readonly data = doc('');
  own: Options = {};
  config: Options = {};
  editor: Blok | null = null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: true,
  imports: [BlokEditorComponent],
  template: `<blok-editor [tools]="tools" [data]="data" [config]="config" (ready)="editor = $event"></blok-editor>`,
})
class ConfigHost extends Host {
  override config: Options = OPTIONS;
}

/** Core has no call that brings the default hint back, so the last text stays. */
const DROPPED = { ...DEFAULTS, placeholder: 'Write here', hint: 'Write here' };

/** What the live editor shows for each option. */
const shown = (root: Element, editor: Blok | null): Record<string, unknown> => ({
  theme: editor?.theme.get(),
  contrast: editor?.contrast.get(),
  width: editor?.width.get(),
  placeholder: editor?.placeholder.get(),
  hint: root.querySelector('[data-blok-id="p1"] [data-blok-tool="paragraph"]')?.getAttribute('data-blok-placeholder-active'),
  toolbarPosition: root.querySelector('[data-blok-toolbar-position]')?.getAttribute('data-blok-toolbar-position'),
  inlineToolbar: editor?.tools.getToolsConfig().inlineToolbar,
  tokens: editor?.tokens.get(),
});

const SET = {
  theme: 'dark',
  contrast: 'high',
  width: 'full',
  placeholder: 'Write here',
  hint: 'Write here',
  toolbarPosition: 'right',
  inlineToolbar: false,
  tokens: OPTIONS.style.tokens,
};

const refresh = async (fixture: ComponentFixture<Host>): Promise<void> => {
  fixture.changeDetectorRef.markForCheck();
  fixture.detectChanges();
  await fixture.whenStable();
};

describe('an option that is taken away', () => {
  afterEach(() => {
    destroyHosts();
    vi.restoreAllMocks();
  });

  it('has the default of core in an editor that never got it', async () => {
    const { root, host } = await mountHost(Host);

    expect(shown(root, host.editor)).toEqual(DEFAULTS);
  });

  it('goes back to the default as an input, and can be set again', async () => {
    const { fixture, root, host }: MountedHost<Host> = await mountHost(Host);

    host.own = OPTIONS;
    await refresh(fixture);
    expect(shown(root, host.editor)).toEqual(SET);

    host.own = {};
    await refresh(fixture);
    expect(shown(root, host.editor)).toEqual(DROPPED);

    host.own = OPTIONS;
    await refresh(fixture);
    expect(shown(root, host.editor)).toEqual(SET);
  });

  it('goes back to the default inside [config]', async () => {
    const { fixture, root, host } = await mountHost(ConfigHost);

    expect(shown(root, host.editor)).toEqual(SET);

    host.config = {};
    await refresh(fixture);

    expect(shown(root, host.editor)).toEqual(DROPPED);
  });

  it('goes back to the value of provideBlok() when there is one', async () => {
    TestBed.configureTestingModule({ providers: [provideBlok({ theme: 'light', placeholder: 'Shared' })] });
    const { fixture, root, host } = await mountHost(Host);

    host.own = OPTIONS;
    await refresh(fixture);
    host.own = {};
    await refresh(fixture);

    expect(shown(root, host.editor)).toEqual({ ...DEFAULTS, theme: 'light', placeholder: 'Shared', hint: 'Shared' });
  });

  it('leaves what the host changed by hand when the option was never set', async () => {
    const { fixture, root, host } = await mountHost(Host);

    host.editor?.width.set('full');
    host.own = { theme: 'dark' };
    await refresh(fixture);

    expect(shown(root, host.editor)).toEqual({ ...DEFAULTS, theme: 'dark', width: 'full' });
  });
});
