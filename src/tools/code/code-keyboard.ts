import { INDENT_UNIT } from './constants';
import { positionIn, textRuns } from './line-geometry';

/**
 * Handle keydown events inside the code block.
 * Returns true if the event was handled (caller should preventDefault).
 */
export function handleCodeKeydown(
  event: KeyboardEvent,
  codeElement: HTMLElement,
  onExit: () => void
): boolean {
  if (event.key === 'Enter' && event.shiftKey) {
    onExit();
    return true;
  }

  if (event.key === 'Enter') {
    insertNewline(codeElement);
    return true;
  }

  if (event.key === 'Tab' && !event.shiftKey) {
    insertTab();
    return true;
  }

  if (event.key === 'Tab' && event.shiftKey) {
    removeTab(codeElement);
    return true;
  }

  return false;
}

/**
 * Map of opening brackets to their matching closers. Used by Enter handling to
 * decide whether the caret sits between a paired set of brackets, in which
 * case the closer is pushed to its own dedented line and the caret lands on
 * an indented middle line — same shape as VSCode/JetBrains defaults.
 */
const BRACKET_PAIRS: Record<string, string> = {
  '{': '}',
  '(': ')',
  '[': ']',
};

function insertNewline(codeElement: HTMLElement): void {
  const selection = window.getSelection();

  if (!selection || selection.rangeCount === 0) return;

  const range = selection.getRangeAt(0);

  const startOffset = computeCaretOffset(codeElement, range.startContainer, range.startOffset);
  const endOffset = computeCaretOffset(codeElement, range.endContainer, range.endOffset);

  const text = codeElement.textContent ?? '';
  const before = text.substring(0, startOffset);
  const after = text.substring(endOffset);

  // Leading whitespace of the line where the caret sits — auto-indent baseline.
  const lineStart = before.lastIndexOf('\n') + 1;
  const indentMatch = before.substring(lineStart).match(/^[ \t]*/);
  const indent = indentMatch ? indentMatch[0] : '';

  const charBefore = before.length > 0 ? before.charAt(before.length - 1) : '';
  const expectedCloser = BRACKET_PAIRS[charBefore];
  const charAfter = after.charAt(0);

  const { inserted, caretDelta } = computeNewlineInsertion({
    indent,
    afterOpener: expectedCloser !== undefined,
    betweenMatchedPair: expectedCloser !== undefined && charAfter === expectedCloser,
  });

  replaceText(codeElement, startOffset, endOffset, inserted);
  restoreCaretOffset(codeElement, startOffset + caretDelta);
}

function computeNewlineInsertion(opts: {
  indent: string;
  afterOpener: boolean;
  betweenMatchedPair: boolean;
}): { inserted: string; caretDelta: number } {
  const { indent, afterOpener, betweenMatchedPair } = opts;

  if (betweenMatchedPair) {
    return {
      inserted: `\n${indent}${INDENT_UNIT}\n${indent}`,
      caretDelta: 1 + indent.length + INDENT_UNIT.length,
    };
  }

  if (afterOpener) {
    return {
      inserted: `\n${indent}${INDENT_UNIT}`,
      caretDelta: 1 + indent.length + INDENT_UNIT.length,
    };
  }

  return {
    inserted: `\n${indent}`,
    caretDelta: 1 + indent.length,
  };
}

function computeCaretOffset(root: HTMLElement, container: Node, offset: number): number {
  const range = document.createRange();

  range.selectNodeContents(root);
  range.setEnd(container, offset);

  return range.toString().length;
}

function insertTab(): void {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;

  const range = selection.getRangeAt(0);
  range.deleteContents();

  const tab = document.createTextNode(INDENT_UNIT);
  range.insertNode(tab);
  range.setStartAfter(tab);
  range.collapse(true);

  selection.removeAllRanges();
  selection.addRange(range);
}

const SPACE_INDENT_WIDTH = 2;

/**
 * How many leading characters one outdent removes: a tab, or up to two spaces of old space-indented code.
 */
function countLeadingSpaces(lineContent: string): number {
  if (lineContent.startsWith('\t')) {
    return 1;
  }

  const limit = Math.min(SPACE_INDENT_WIDTH, lineContent.length);
  const match = lineContent.substring(0, limit).match(/^ */);

  return match ? match[0].length : 0;
}

function removeTab(codeElement: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;

  const range = selection.getRangeAt(0);
  const textContent = codeElement.textContent ?? '';

  const preCaretRange = range.cloneRange();
  preCaretRange.selectNodeContents(codeElement);
  preCaretRange.setEnd(range.startContainer, range.startOffset);

  const caretOffset = preCaretRange.toString().length;
  const lineStart = textContent.lastIndexOf('\n', caretOffset - 1) + 1;
  const lineContent = textContent.substring(lineStart);

  const spacesToRemove = countLeadingSpaces(lineContent);

  if (spacesToRemove === 0) return;

  replaceText(codeElement, lineStart, lineStart + spacesToRemove, '');

  const newCaretOffset = Math.max(lineStart, caretOffset - spacesToRemove);
  restoreCaretOffset(codeElement, newCaretOffset);
}

/**
 * Puts `inserted` in place of the text from `start` to `end`. Highlighted code
 * keeps its elements: a long file is tens of thousands of them, and making
 * them again on each Enter is felt.
 */
function replaceText(codeElement: HTMLElement, start: number, end: number, inserted: string): void {
  const text = codeElement.textContent ?? '';
  const runs = textRuns(codeElement);
  const from = positionIn(runs, start);
  const to = positionIn(runs, end);

  if (codeElement.firstElementChild === null || from === null || to === null) {
    codeElement.replaceChildren(text.substring(0, start) + inserted + text.substring(end));

    return;
  }

  const range = document.createRange();

  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  range.deleteContents();

  if (inserted === '') {
    return;
  }
  if (end === text.length) {
    // Right before the block's own line break, where WebKit needs the caret.
    const last = codeElement.lastChild;

    codeElement.insertBefore(document.createTextNode(inserted), last instanceof HTMLBRElement ? last : null);

    return;
  }

  range.insertNode(document.createTextNode(inserted));
}

function restoreCaretOffset(element: HTMLElement, offset: number): void {
  const selection = window.getSelection();
  const position = positionIn(textRuns(element), offset);

  if (!selection || !position) return;

  const range = document.createRange();

  range.setStart(position.node, position.offset);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}
