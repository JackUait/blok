/** An option that is set and then taken away goes back to the default of core. The placeholder keeps its text. */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok } from '../../../types';
import { BlokEditor, type BlokEditorProps } from '../../../packages/react/src/BlokEditor';
import { BlokProvider } from '../../../packages/react/src/provide-blok';
import { Paragraph } from '../../../src/tools/paragraph';

const TIMEOUT = 60_000;

const FIXED = {
  tools: { paragraph: { class: Paragraph } },
  data: { blocks: [{ id: 'p1', type: 'paragraph', data: { text: '' } }] },
} satisfies Partial<BlokEditorProps>;

const OPTIONS = {
  theme: 'dark',
  contrast: 'high',
  width: 'full',
  placeholder: 'Write here',
  toolbarPosition: 'right',
  inlineToolbar: false,
  style: { tokens: { '--blok-popover-bg': '#123456' } },
} satisfies Partial<BlokEditorProps>;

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

/** Core has no call that brings the default hint back, so the last text stays. */
const DROPPED = { ...DEFAULTS, placeholder: 'Write here', hint: 'Write here' };

/** What the live editor shows for each option. */
const shown = (root: Element, editor: Blok): Record<string, unknown> => ({
  theme: editor.theme.get(),
  contrast: editor.contrast.get(),
  width: editor.width.get(),
  placeholder: editor.placeholder.get(),
  hint: root.querySelector('[data-blok-id="p1"] [data-blok-tool="paragraph"]')?.getAttribute('data-blok-placeholder-active'),
  toolbarPosition: root.querySelector('[data-blok-toolbar-position]')?.getAttribute('data-blok-toolbar-position'),
  inlineToolbar: editor.tools.getToolsConfig().inlineToolbar,
  tokens: editor.tokens.get(),
});

const open = async (
  props: Partial<BlokEditorProps>,
  defaults: Partial<BlokEditorProps> = {}
): Promise<{ editor: Blok; look: () => Record<string, unknown>; change: (next: Partial<BlokEditorProps>) => void }> => {
  const seen: { editor?: Blok } = {};
  const onReady = (editor: Blok): void => {
    seen.editor = editor;
  };
  const page = (own: Partial<BlokEditorProps>): React.JSX.Element => (
    <BlokProvider defaults={defaults}><BlokEditor {...FIXED} {...own} onReady={onReady} /></BlokProvider>
  );
  const view = render(page(props));

  await waitFor(() => expect(seen.editor).toBeDefined(), { timeout: 30_000 });
  await act(async () => {
    await seen.editor?.isReady;
  });
  await waitFor(() => expect(view.container.querySelector('[data-blok-id="p1"]')).not.toBeNull());
  const { editor } = seen;

  if (editor === undefined) {
    throw new Error('the editor never became ready');
  }

  return {
    editor,
    look: () => shown(view.container, editor),
    change: (next) => view.rerender(page(next)),
  };
};

describe('an option that is taken away', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('has the default of core in an editor that never got it', async () => {
    const { look } = await open({});

    expect(look()).toEqual(DEFAULTS);
  }, TIMEOUT);

  it('goes back to the default, and can be set again', async () => {
    const { look, change } = await open(OPTIONS);

    expect(look()).toEqual(SET);
    change({});
    expect(look()).toEqual(DROPPED);
    change(OPTIONS);
    expect(look()).toEqual(SET);
  }, TIMEOUT);

  it('goes back to the value of BlokProvider when there is one', async () => {
    const { look, change } = await open(OPTIONS, { theme: 'light', placeholder: 'Shared' });

    change({});

    expect(look()).toEqual({ ...DEFAULTS, theme: 'light', placeholder: 'Shared', hint: 'Shared' });
  }, TIMEOUT);

  it('leaves what the host changed by hand when the option was never set', async () => {
    const { editor, look, change } = await open({});

    editor.width.set('full');
    change({ theme: 'dark' });

    expect(look()).toEqual({ ...DEFAULTS, theme: 'dark', width: 'full' });
  }, TIMEOUT);
});
