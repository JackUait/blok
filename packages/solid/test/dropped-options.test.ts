/** An option that is set and then taken away goes back to the default of core. The placeholder keeps its text. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
import type { BlokEditorProps } from '../src/types';
import { cleanup, settle } from './fixtures/harness';
import { startEditor } from './fixtures/real-editor';

vi.setConfig({ testTimeout: 60_000 });

const FIXED: BlokEditorProps = {
  tools: { paragraph: Paragraph },
  data: { blocks: [{ id: 'p1', type: 'paragraph', data: { text: '' } }] },
};
const tokens = { '--blok-popover-bg': '#123456' };
const OPTIONS = {
  theme: 'dark',
  contrast: 'high',
  width: 'full',
  placeholder: 'Write here',
  toolbarPosition: 'right',
  inlineToolbar: false,
  style: { tokens },
} satisfies Partial<BlokEditorProps>;
const TAKEN_AWAY: Partial<BlokEditorProps> = Object.fromEntries(Object.keys(OPTIONS).map((key) => [key, undefined]));

const SET = {
  theme: 'dark',
  contrast: 'high',
  width: 'full',
  hint: 'Write here',
  toolbarPosition: 'right',
  inlineToolbar: false,
  tokens,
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

/** What the live editor shows for each option. */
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
  const { editor, target, set } = await startEditor({ ...FIXED, ...props });

  return {
    editor,
    look: () => shown(target, editor),
    change: async (next: Partial<BlokEditorProps>): Promise<void> => {
      set(next);
      await settle();
    },
  };
};

describe('an option that is taken away', () => {
  afterEach(async () => {
    await cleanup();
    vi.restoreAllMocks();
  });

  it('goes back to the default, and can be set again', async () => {
    const { look, change } = await open(OPTIONS);

    expect(look()).toEqual(SET);
    await change(TAKEN_AWAY);
    // Core has no call that brings the default hint back, so the last text stays.
    expect(look()).toEqual({ ...DEFAULTS, hint: 'Write here' });
    await change(OPTIONS);
    expect(look()).toEqual(SET);
  });

  it('leaves what the host changed by hand when the option was never set', async () => {
    const { editor, look, change } = await open({ theme: undefined });

    expect(look()).toEqual(DEFAULTS);
    editor.width.set('full');
    await change({ theme: 'dark' });
    expect(look()).toEqual({ ...DEFAULTS, theme: 'dark', width: 'full' });
  });
});
