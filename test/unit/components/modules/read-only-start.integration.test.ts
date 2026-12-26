/** What a page that is only read builds, and what the switch to editing adds. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok as Editor } from '../../../../src/blok';
import type * as LazyStyles from '../../../../src/components/utils/lazy-styles';
import { Paragraph } from '../../../../src/tools/paragraph';
import type { Blok } from '../../../../types';
import type { Toolbar } from '../../../../src/components/modules/toolbar';

const loadSheet = vi.hoisted(() => vi.fn((_name: string) => Promise.resolve()));

vi.mock('../../../../src/components/utils/lazy-styles', async (importOriginal) => ({
  ...(await importOriginal<typeof LazyStyles>()),
  loadSheet,
}));

const state: { editor: Blok | null; idle: Array<() => void> } = { editor: null, idle: [] };

const runIdle = async (): Promise<void> => {
  while (state.idle.length > 0) {
    state.idle.splice(0).forEach((task) => task());
    await Promise.resolve();
  }
};

/** The renderer waits for an idle page too. Newest first, so what was asked at boot stays for later. */
const idleUntil = async (work: Promise<unknown>): Promise<void> => {
  const wait = { done: false };

  void work.finally(() => {
    wait.done = true;
  });
  while (!wait.done) {
    state.idle.pop()?.();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
  await work;
};

const open = async (readOnly: boolean): Promise<Blok> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const created: unknown = new Editor({
    holder,
    readOnly,
    tools: { paragraph: Paragraph },
    data: { blocks: [{ id: 'p1', type: 'paragraph', data: { text: 'Text' } }] },
  });
  const editor = created as Blok;

  state.editor = editor;
  await idleUntil(editor.isReady);
  await runIdle();

  return editor;
};

const toolboxes = (): number => document.querySelectorAll('[data-blok-testid="toolbox"]').length;
const toolbars = (): number => document.querySelectorAll('[data-blok-testid="toolbar"]').length;

describe('a page opened to read', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.idle = [];
    vi.stubGlobal('requestIdleCallback', (task: IdleRequestCallback) => state.idle.push(() => task({ didTimeout: false, timeRemaining: () => 50 })));
  });

  afterEach(async () => {
    await state.editor?.destroy();
    state.editor = null;
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('draws the toolbar, which holds "Copy link", without a toolbox or its preview sheet', async () => {
    await open(true);

    expect(toolbars()).toBe(1);
    expect(toolboxes()).toBe(0);
    expect(loadSheet).not.toHaveBeenCalledWith('block-preview');
  });

  it('builds the toolbox on the switch to editing, and warms its preview sheet', async () => {
    const editor = await open(true);

    await editor.readOnly.toggle(false);
    expect(toolboxes()).toBe(1);

    await runIdle();
    expect(loadSheet).toHaveBeenCalledWith('block-preview');
  });

  it('keeps one toolbar and one toolbox over later switches', async () => {
    const editor = await open(true);

    await editor.readOnly.toggle(false);
    await editor.readOnly.toggle(true);
    await editor.readOnly.toggle(false);
    await runIdle();

    expect(toolbars()).toBe(1);
    expect(toolboxes()).toBe(1);
  });

  it('draws one toolbar when the switch comes before the browser is idle', async () => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const editor: unknown = new Editor({ holder, readOnly: true, tools: { paragraph: Paragraph } });

    state.editor = editor as Blok;
    await idleUntil(state.editor.isReady);
    await state.editor.readOnly.toggle(false);
    await runIdle();

    expect(toolbars()).toBe(1);
    expect(toolboxes()).toBe(1);
  });

  it('builds the toolbox when a host opens it while reading', async () => {
    const editor = await open(true);

    (editor as unknown as { module: { toolbar: Toolbar } }).module.toolbar.toolbox.open();

    await vi.waitFor(() => expect(toolboxes()).toBe(1));
  });

  it('an editable page still gets both when idle', async () => {
    await open(false);

    expect(toolboxes()).toBe(1);
    expect(loadSheet).toHaveBeenCalledWith('block-preview');
  });
});
