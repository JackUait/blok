/**
 * Keyboard handlers for toggle headings.
 *
 * Mirrors the toggle list keyboard behaviour (toggle-keyboard.ts) but operates
 * on header blocks: splits produce new toggle headings at the same level, and
 * Backspace on an empty heading removes the toggle state rather than converting
 * to a paragraph.
 */

import type { API } from '../../../types';

import { isCaretAtStartOfInput } from '../../components/utils/caret';
import { runConvert } from '../../components/utils/convert-refusal';
import { getInsertAfterLastDescendantIndex, insertEmptyBlockAboveOnEnterAtStart, splitContentAtRange } from '../toggle/toggle-keyboard';

export interface HeaderToggleKeyboardContext {
  api: API;
  blockId: string | undefined;
  /** Current innerHTML of the heading element */
  getText: () => string;
  getContentElement: () => HTMLElement | null;
  syncContentFromDOM: () => void;
  isOpen: boolean;
  currentLevel: number;
}

/**
 * Handle Enter in a toggle heading.
 *
 * - Open + caret at end → create a child paragraph inside the toggle.
 * - Collapsed + caret at end → insert a plain paragraph sibling below the
 *   collapsed block (matches Notion; not a toggle split, not a hidden child).
 * - Caret at the start of a title with text → empty block above, caret stays.
 * - Otherwise (caret mid-text) → split into two toggle headings at the same
 *   level.
 */
export const handleHeaderToggleEnter = async (
  context: HeaderToggleKeyboardContext
): Promise<void> => {
  const { api, blockId, getContentElement, syncContentFromDOM, isOpen, currentLevel } = context;

  syncContentFromDOM();

  if (blockId === undefined) {
    return;
  }

  const contentEl = getContentElement();
  const selection = window.getSelection();

  if (!contentEl || !selection || selection.rangeCount === 0) {
    return;
  }

  const range = selection.getRangeAt(0);
  const { beforeContent, afterContent } = splitContentAtRange(contentEl, range);

  const currentBlockIndex = api.blocks.getBlockIndex(blockId) ?? api.blocks.getCurrentBlockIndex();

  if (insertEmptyBlockAboveOnEnterAtStart(api, currentBlockIndex, beforeContent, afterContent)) {
    return;
  }

  if (isOpen && afterContent === '') {
    // Caret at end of an open toggle heading → insert child paragraph.
    // insertInsideParent() groups both block creation and parent assignment into
    // a single Yjs undo entry, so one CMD+Z removes the new block completely.
    const insertIndex = getInsertAfterLastDescendantIndex(api, blockId, currentBlockIndex);
    const newBlock = api.blocks.insertInsideParent(blockId, insertIndex);

    api.caret.setToBlock(newBlock.id, 'start');

    return;
  }

  if (!isOpen && afterContent === '') {
    // Collapsed toggle, caret at end → insert ONE plain paragraph sibling below
    // the whole collapsed subtree (after the last descendant), matching Notion.
    // insert() (not insertInsideParent) keeps it a sibling, not a hidden child.
    const insertIndex = getInsertAfterLastDescendantIndex(api, blockId, currentBlockIndex);
    const newBlock = api.blocks.insert('paragraph', undefined, undefined, insertIndex, false);

    api.caret.setToBlock(newBlock.id, 'start');

    return;
  }

  // Split into two toggle headings at the same level
  const newBlock = api.blocks.splitBlock(
    blockId,
    { text: beforeContent, level: currentLevel, isToggleable: true },
    'header',
    { text: afterContent, level: currentLevel, isToggleable: true },
    currentBlockIndex + 1
  );

  // splitBlock does not focus the new block; see toggle-keyboard.ts.
  api.caret.setToBlock(newBlock.id, 'start');
};

/**
 * Handle Backspace in a toggle heading.
 *
 * When the caret is at the very start of an empty or collapsed heading,
 * removes the toggle state (converts to a regular heading at the same level)
 * instead of letting the editor merge it with the block above.
 */
export const handleHeaderToggleBackspace = async (
  context: HeaderToggleKeyboardContext,
  event: KeyboardEvent
): Promise<void> => {
  const { api, blockId, getText, getContentElement, syncContentFromDOM, currentLevel } = context;

  syncContentFromDOM();

  if (blockId === undefined) {
    return;
  }

  const contentEl = getContentElement();

  if (!contentEl) {
    return;
  }

  if (!isCaretAtStartOfInput(contentEl)) {
    return;
  }

  const text = getText();

  if (text !== '' && context.isOpen) {
    return;
  }

  event.preventDefault();

  // A collapsed heading with text drops the toggle in place; its children stay nested and show (user decision).
  if (text !== '') {
    await api.blocks.update(blockId, { text, level: currentLevel, isToggleable: false });
    api.caret.setToBlock(blockId, 'start');

    return;
  }

  await runConvert(api, () => api.blocks.convert(blockId, 'header', { text, level: currentLevel }));
};
