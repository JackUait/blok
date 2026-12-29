import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  checkContenteditableSliceForEmptiness,
  isCaretAtStartOfInput,
  isCaretAtEndOfInput
} from '../../../../src/components/utils/caret/boundaries';

/**
 * Helper function to set up selection in jsdom
 * jsdom has limited Selection API support, so we need to manually set focusNode and focusOffset
 */
const setupSelection = (node: Node, offset: number): void => {
  const range = document.createRange();

  range.setStart(node, offset);
  range.setEnd(node, offset);

  const selection = window.getSelection();

  if (!selection) {
    return;
  }

  selection.removeAllRanges();
  selection.addRange(range);

  // jsdom doesn't properly set focusNode/focusOffset, so we need to set them manually
  Object.defineProperty(selection, 'focusNode', {
    value: node,
    writable: true,
    configurable: true,
  });

  Object.defineProperty(selection, 'focusOffset', {
    value: offset,
    writable: true,
    configurable: true,
  });

  Object.defineProperty(selection, 'anchorNode', {
    value: node,
    writable: true,
    configurable: true,
  });

  Object.defineProperty(selection, 'anchorOffset', {
    value: offset,
    writable: true,
    configurable: true,
  });

  // Focus the element if it's an HTMLElement
  if (node.nodeType === Node.ELEMENT_NODE) {
    (node as HTMLElement).focus?.();
  } else if (node.parentElement) {
    node.parentElement.focus?.();
  }
};

describe('caret/boundaries', () => {
  const containerState = { element: null as HTMLElement | null };

  beforeEach(() => {
    containerState.element = document.createElement('div');
    document.body.appendChild(containerState.element);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // Clear selection
    window.getSelection()?.removeAllRanges();
    if (containerState.element) {
      containerState.element.remove();
      containerState.element = null;
    }
  });

  const getContainer = (): HTMLElement => {
    if (!containerState.element) {
      throw new Error('Container not initialized');
    }

    return containerState.element;
  };

  describe('checkContenteditableSliceForEmptiness', () => {
    it('should return true for left direction when content is empty', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');

      contenteditable.appendChild(textNode);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode, 0, 'left');

      expect(result).toBe(true);
    });

    it('should return false for left direction when content has visible text', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode1 = document.createTextNode('Hello');
      const textNode2 = document.createTextNode(' World');

      contenteditable.appendChild(textNode1);
      contenteditable.appendChild(textNode2);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode2, 0, 'left');

      expect(result).toBe(false);
    });

    it('should return true for left direction when content has only whitespace', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode1 = document.createTextNode('   \t\n');
      const textNode2 = document.createTextNode('Hello');

      contenteditable.appendChild(textNode1);
      contenteditable.appendChild(textNode2);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode2, 0, 'left');

      expect(result).toBe(true);
    });

    it('should return false for left direction when content has only non-breaking spaces', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode1 = document.createTextNode('\u00A0\u00A0\u00A0'); // Non-breaking spaces
      const textNode2 = document.createTextNode('Hello');

      contenteditable.appendChild(textNode1);
      contenteditable.appendChild(textNode2);
      getContainer().appendChild(contenteditable);

      // Non-breaking spaces are visible, so should return false
      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode2, 0, 'left');

      expect(result).toBe(false);
    });

    it('should return true for right direction when content is empty', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');

      contenteditable.appendChild(textNode);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode, textNode.length, 'right');

      expect(result).toBe(true);
    });

    it('should return false for right direction when content has visible text', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode1 = document.createTextNode('Hello');
      const textNode2 = document.createTextNode(' World');

      contenteditable.appendChild(textNode1);
      contenteditable.appendChild(textNode2);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode1, textNode1.length, 'right');

      expect(result).toBe(false);
    });

    it('should return true for right direction when content has only whitespace', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode1 = document.createTextNode('Hello');
      const textNode2 = document.createTextNode('   \t\n');

      contenteditable.appendChild(textNode1);
      contenteditable.appendChild(textNode2);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode1, textNode1.length, 'right');

      expect(result).toBe(true);
    });

    it('should handle nested elements correctly for left direction', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const span = document.createElement('span');
      const textNode = document.createTextNode('Hello');

      span.appendChild(textNode);
      contenteditable.appendChild(span);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode, 0, 'left');

      expect(result).toBe(true);
    });

    it('should handle nested elements correctly for right direction', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const span = document.createElement('span');
      const textNode = document.createTextNode('Hello');

      span.appendChild(textNode);
      contenteditable.appendChild(span);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode, textNode.length, 'right');

      expect(result).toBe(true);
    });

    it('should return true for right direction when only a trailing <br> remains', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');
      const br = document.createElement('br');

      contenteditable.appendChild(textNode);
      contenteditable.appendChild(br);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode, textNode.length, 'right');

      expect(result).toBe(true);
    });

    it('should return true for right direction when multiple trailing <br> tags remain', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');
      const br1 = document.createElement('br');
      const br2 = document.createElement('br');

      contenteditable.appendChild(textNode);
      contenteditable.appendChild(br1);
      contenteditable.appendChild(br2);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode, textNode.length, 'right');

      expect(result).toBe(true);
    });

    it('should return false for right direction when <br> is followed by text', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode1 = document.createTextNode('Hello');
      const br = document.createElement('br');
      const textNode2 = document.createTextNode('World');

      contenteditable.appendChild(textNode1);
      contenteditable.appendChild(br);
      contenteditable.appendChild(textNode2);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode1, textNode1.length, 'right');

      expect(result).toBe(false);
    });

    it('should return false for left direction when <br> is present', () => {
      const contenteditable = document.createElement('div');

      contenteditable.contentEditable = 'true';
      const textNode1 = document.createTextNode('Hello');
      const br = document.createElement('br');
      const textNode2 = document.createTextNode('World');

      contenteditable.appendChild(textNode1);
      contenteditable.appendChild(br);
      contenteditable.appendChild(textNode2);
      getContainer().appendChild(contenteditable);

      const result = checkContenteditableSliceForEmptiness(contenteditable, textNode2, 0, 'left');

      expect(result).toBe(false);
    });
  });

  describe('measuring', () => {
    const sliceOf = (html: string, offset: number, direction: 'left' | 'right'): { empty: boolean; measured: number } => {
      const input = document.createElement('div');

      input.innerHTML = html;
      document.body.appendChild(input);

      const measure = vi.spyOn(document.body, 'appendChild');
      const text = input.firstChild;

      if (text === null) {
        throw new Error('the slice needs a text node');
      }

      const empty = checkContenteditableSliceForEmptiness(input, text, offset, direction);
      const measured = measure.mock.calls.length;

      measure.mockRestore();
      input.remove();

      return { empty, measured };
    };

    it.each(['left', 'right'] as const)('answers for visible text on the %s without adding to the page', (direction) => {
      expect(sliceOf('some text', 4, direction)).toEqual({ empty: false, measured: 0 });
    });

    it('answers at the very start and end of a text without adding to the page', () => {
      expect(sliceOf('some text', 0, 'left')).toEqual({ empty: true, measured: 0 });
      expect(sliceOf('some text', 9, 'right')).toEqual({ empty: true, measured: 0 });
    });

    it('still measures spaces, which may or may not take room', () => {
      expect(sliceOf('text ', 4, 'right').measured).toBe(1);
    });
  });

  describe('isCaretAtStartOfInput', () => {
    it('should return true for empty input', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      getContainer().appendChild(input);

      const result = isCaretAtStartOfInput(input);

      expect(result).toBe(true);
    });

    it('should return true for native input at start', () => {
      const input = document.createElement('input');

      input.type = 'text';
      input.value = 'Hello';
      getContainer().appendChild(input);
      input.focus();
      input.setSelectionRange(0, 0);

      const result = isCaretAtStartOfInput(input);

      expect(result).toBe(true);
    });

    it('should return false for native input not at start', () => {
      const input = document.createElement('input');
      const CARET_POSITION = 3;

      input.type = 'text';
      input.value = 'Hello';
      getContainer().appendChild(input);
      input.focus();
      input.setSelectionRange(CARET_POSITION, CARET_POSITION);

      const result = isCaretAtStartOfInput(input);

      expect(result).toBe(false);
    });

    it('should return true for contenteditable at start with offset 0', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');

      input.appendChild(textNode);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode, 0);

      const result = isCaretAtStartOfInput(input);

      expect(result).toBe(true);
    });

    it('should return false for contenteditable not at start', () => {
      const input = document.createElement('div');
      const CARET_POSITION = 3;

      input.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');

      input.appendChild(textNode);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode, CARET_POSITION);

      const result = isCaretAtStartOfInput(input);

      expect(result).toBe(false);
    });

    it('should return false when there is no selection', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');

      input.appendChild(textNode);
      getContainer().appendChild(input);

      const selection = window.getSelection();

      if (selection) {
        selection.removeAllRanges();
        // Clear selection properties to simulate no selection
        Object.defineProperty(selection, 'focusNode', {
          value: null,
          writable: true,
          configurable: true,
        });
        Object.defineProperty(selection, 'focusOffset', {
          value: 0,
          writable: true,
          configurable: true,
        });
      }

      const result = isCaretAtStartOfInput(input);

      expect(result).toBe(false);
    });

    it('should return true when caret is after whitespace-only content', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode1 = document.createTextNode('   \t\n');
      const textNode2 = document.createTextNode('Hello');

      input.appendChild(textNode1);
      input.appendChild(textNode2);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode2, 0);

      const result = isCaretAtStartOfInput(input);

      expect(result).toBe(true);
    });

    it('should return false when caret is after visible content', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode1 = document.createTextNode('Hello');
      const textNode2 = document.createTextNode(' World');

      input.appendChild(textNode1);
      input.appendChild(textNode2);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode2, 0);

      const result = isCaretAtStartOfInput(input);

      expect(result).toBe(false);
    });
  });

  describe('isCaretAtEndOfInput', () => {
    it.each([
      ['ends the line', 'a <time contenteditable="false">Today</time>', 2, true],
      ['has text after it', 'a <time contenteditable="false">Today</time> b', 2, false],
    ])('reads a caret behind a chip that %s', (_case, html, offset, atEnd) => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      input.innerHTML = html;
      getContainer().appendChild(input);
      setupSelection(input, offset);

      expect(isCaretAtEndOfInput(input)).toBe(atEnd);
      expect(isCaretAtStartOfInput(input)).toBe(false);
    });

    it('does not read a chip\'s own padding as content behind the caret', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      input.innerHTML = 'a <time contenteditable="false">Today</time>';
      getContainer().appendChild(input);
      setupSelection(input, 2);
      // An empty chip is still 8 wide: its padding.
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return new DOMRect(0, 0, this.childNodes.length === 0 ? 0 : 8, 0);
      });

      expect(isCaretAtEndOfInput(input)).toBe(true);
    });

    it('should return true for empty input', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      getContainer().appendChild(input);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(true);
    });

    it('should return true for native input at end', () => {
      const input = document.createElement('input');

      input.type = 'text';
      input.value = 'Hello';
      getContainer().appendChild(input);
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(true);
    });

    it('should return false for native input not at end', () => {
      const input = document.createElement('input');
      const CARET_POSITION = 3;

      input.type = 'text';
      input.value = 'Hello';
      getContainer().appendChild(input);
      input.focus();
      input.setSelectionRange(CARET_POSITION, CARET_POSITION);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(false);
    });

    it('should return true for contenteditable at end', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');

      input.appendChild(textNode);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode, textNode.length);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(true);
    });

    it('should return false for contenteditable not at end', () => {
      const input = document.createElement('div');
      const CARET_POSITION = 3;

      input.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');

      input.appendChild(textNode);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode, CARET_POSITION);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(false);
    });

    it('should return false when there is no selection', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');

      input.appendChild(textNode);
      getContainer().appendChild(input);

      const selection = window.getSelection();

      if (selection) {
        selection.removeAllRanges();
        // Clear selection properties to simulate no selection
        Object.defineProperty(selection, 'focusNode', {
          value: null,
          writable: true,
          configurable: true,
        });
        Object.defineProperty(selection, 'focusOffset', {
          value: 0,
          writable: true,
          configurable: true,
        });
      }

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(false);
    });

    it('should return true when caret is before whitespace-only content', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode1 = document.createTextNode('Hello');
      const textNode2 = document.createTextNode('   \t\n');

      input.appendChild(textNode1);
      input.appendChild(textNode2);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode1, textNode1.length);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(true);
    });

    it('should return false when caret is before visible content', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode1 = document.createTextNode('Hello');
      const textNode2 = document.createTextNode(' World');

      input.appendChild(textNode1);
      input.appendChild(textNode2);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode1, textNode1.length);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(false);
    });

    it('should handle nested elements correctly', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const span = document.createElement('span');
      const textNode = document.createTextNode('Hello');

      span.appendChild(textNode);
      input.appendChild(span);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode, textNode.length);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(true);
    });

    it('should return true when caret is before a trailing <br> (browser artifact)', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode = document.createTextNode('Hello');
      const br = document.createElement('br');

      input.appendChild(textNode);
      input.appendChild(br);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode, textNode.length);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(true);
    });

    it('should return true when caret is at end of last line in multi-line content with trailing <br>', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode1 = document.createTextNode('First line');
      const br1 = document.createElement('br');
      const textNode2 = document.createTextNode('Second line');
      const br2 = document.createElement('br');

      input.appendChild(textNode1);
      input.appendChild(br1);
      input.appendChild(textNode2);
      input.appendChild(br2);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode2, textNode2.length);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(true);
    });

    it('should return false when caret is at end of first line in multi-line content', () => {
      const input = document.createElement('div');

      input.contentEditable = 'true';
      const textNode1 = document.createTextNode('First line');
      const br = document.createElement('br');
      const textNode2 = document.createTextNode('Second line');

      input.appendChild(textNode1);
      input.appendChild(br);
      input.appendChild(textNode2);
      getContainer().appendChild(input);
      input.focus();

      setupSelection(textNode1, textNode1.length);

      const result = isCaretAtEndOfInput(input);

      expect(result).toBe(false);
    });
  });
});
