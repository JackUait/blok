/** An option that is set and then taken away goes back to the default of core. The placeholder keeps its text. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok } from '@/types';
import type { BlokEditorProps } from '../src/types.js';
import { Paragraph } from '../../../src/tools/paragraph';
import { BlokEditor } from './fixtures/components.js';
import { cleanup, renderComponent, settle } from './fixtures/harness.svelte.js';

const OPTIONS = {
  theme: 'dark',
  contrast: 'high',
  width: 'full',
  placeholder: 'Write here',
  toolbarPosition: 'right',
  inlineToolbar: false,
  style: { tokens: { '--blok-popover-bg': '#123456' } },
} satisfies Partial<BlokEditorProps>;

const NONE: Partial<BlokEditorProps> = {
  theme: undefined,
  contrast: undefined,
  width: undefined,
  placeholder: undefined,
  toolbarPosition: undefined,
  inlineToolbar: undefined,
  style: undefined,
};

const SET = {
  theme: 'dark',
  contrast: 'high',
  width: 'full',
  hint: 'Write here',
  toolbarPosition: 'right',
  inlineToolbar: false,
  tokens: OPTIONS.style.tokens,
};

const DEFAULTS = {
  theme: 'auto',
  contrast: 'auto',
  width: 'narrow',
  hint: 'Write something or press / to select a tool',
  toolbarPosition: 'left',
  inlineToolbar: true,
  tokens: {},
};

/** Core has no call that brings the default hint back, so the last text stays. */
const DROPPED = { ...DEFAULTS, hint: 'Write here' };

const shown = (root: Element, editor: Blok): Record<string, unknown> => ({
  theme: editor.theme.get(),
  contrast: editor.contrast.get(),
  width: editor.width.get(),
  hint: root.querySelector('[data-blok-id="p1"] [data-blok-tool="paragraph"]')?.getAttribute('data-blok-placeholder-active'),
  toolbarPosition: root.querySelector('[data-blok-toolbar-position]')?.getAttribute('data-blok-toolbar-position'),
  inlineToolbar: editor.tools.getToolsConfig().inlineToolbar,
  tokens: editor.tokens.get(),
});

const open = async (props: Partial<BlokEditorProps>) => {
  const view = renderComponent(BlokEditor, {
    tools: { paragraph: { class: Paragraph } },
    data: { blocks: [{ id: 'p1', type: 'paragraph', data: { text: '' } }] },
    ...props,
  });

  await vi.waitFor(() => expect(view.app.instance()).not.toBeNull(), { timeout: 30_000 });
  await settle();
  const editor = view.app.instance();

  if (editor === null) {
    throw new Error('the editor never became ready');
  }

  return {
    editor,
    look: () => shown(view.target, editor),
    change: async (next: Partial<BlokEditorProps>) => {
      view.set(next);
      await settle();
    },
  };
};

describe('an option that is taken away', () => {
  afterEach(cleanup);

  it('has the default of core in an editor that never got it', async () => {
    const { look } = await open({});

    expect(look()).toEqual(DEFAULTS);
  }, 60_000);

  it('goes back to the default, and can be set again', async () => {
    const { look, change } = await open(OPTIONS);

    expect(look()).toEqual(SET);
    await change(NONE);
    expect(look()).toEqual(DROPPED);
    await change(OPTIONS);
    expect(look()).toEqual(SET);
  }, 60_000);

  it('leaves what the host changed by hand when the option was never set', async () => {
    const { editor, look, change } = await open({});

    editor.width.set('full');
    await change({ theme: 'dark' });

    expect(look()).toEqual({ ...DEFAULTS, theme: 'dark', width: 'full' });
  }, 60_000);
});
