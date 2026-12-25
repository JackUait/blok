import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from './helpers/exactness';
import { usePlatform } from '../helpers/platform';

/**
 * Cmd/Ctrl+Enter on a to-do flips `checked` only. A root item must not gain
 * a `depth` key in the document, or redo, which replays saved data, lands on
 * a different document than the key press did.
 */

const todo: OutputBlockData = { id: 'l', type: 'list', data: { text: 'Task', style: 'checklist' } };

const pressCheckShortcut = async (b: Booted, id: string, held: KeyboardEventInit = { metaKey: true, ctrlKey: true }): Promise<void> => {
  const block: Block | undefined = b.editor.module.blockManager.getBlockById(id);
  const editable = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

  if (block === undefined || editable === null) {
    throw new Error(`no list item ${id}`);
  }
  const { blockManager } = b.editor.module;

  blockManager.currentBlock = block;
  editable.focus();
  const range = document.createRange();

  range.setStart(editable.firstChild ?? editable, 2);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, ...held, bubbles: true, cancelable: true }));
  await settle();
  await settle();
};

const depthKeys = (model: unknown): number => JSON.stringify(model).split('"depth"').length - 1;

describe('Cmd/Ctrl+Enter on a root to-do', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('writes only checked, undone and redone exactly', async () => {
    booted = await bootExact([todo, P('out', 'outside')]);
    const b = booted;
    const { after } = await expectExactUndo(b, () => pressCheckShortcut(b, 'l'));

    expect(depthKeys(after.model)).toBe(0);
    expect(JSON.stringify(after.model)).toContain('"checked":true');
  });

  it('on a Mac checks with Cmd+Enter, not with Control+Enter', async () => {
    usePlatform('mac');
    booted = await bootExact([todo, P('out', 'outside')]);
    const b = booted;
    const isChecked = (): boolean | undefined => b.root.querySelector<HTMLInputElement>('[data-blok-id="l"] input[type="checkbox"]')?.checked;

    await pressCheckShortcut(b, 'l', { ctrlKey: true });

    expect(isChecked()).toBe(false);

    await pressCheckShortcut(b, 'l', { metaKey: true });

    expect(isChecked()).toBe(true);
  });
});
