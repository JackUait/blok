import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { API, OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * "Linked view of data source" inserts a database that shows a source picker.
 * A pick ends the picker. Undo of the pick must show the picker again, and
 * redo must take it away: the picker state lives in the block's data.
 */

type Tool = Record<string, (...args: never[]) => unknown>;

const POINTER = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

/** Block.toolInstance is private; the tool's own handlers are what the UI calls. */
const toolOf = (b: Booted, id: string): Tool => {
  const block: Block | undefined = b.editor.module.blockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return (block as unknown as { toolInstance: Tool }).toolInstance;
};

const isPicker = (b: Booted): boolean => holderOf(b.root, 'ndb').querySelector('[data-blok-database-unlinked]') !== null;

describe('linked view source picker', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('New empty database from the picker: undo shows the picker again, exactly', async () => {
    booted = await bootExact([P('c1', 'first'), P('out', 'outside')]);
    const b = booted;

    // The toolbox's "Linked view of data source" pick.
    await (b.editor.blocks as unknown as API['blocks']).insert('database', { initialView: 'table', linkPicker: true }, undefined, undefined, undefined, undefined, 'ndb');
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    expect(isPicker(b), 'the picker shows').toBe(true);

    const { after } = await expectExactUndo(b, async () => {
      const holder = holderOf(b.root, 'ndb');

      holder.dispatchEvent(new PointerEvent('pointerdown', POINTER));
      holder.dispatchEvent(new PointerEvent('pointerup', POINTER));
      await toolOf(b, 'ndb').unlinkPicker.call(toolOf(b, 'ndb'), 'Reading list' as never);
    }, { freshLoad: false });

    const ndb = (after.saved as OutputBlockData[]).find(block => block.id === 'ndb');

    expect(ndb?.data.title).toBe('Reading list');
    expect(ndb?.data.linkPicker).toBeUndefined();
  });
});
