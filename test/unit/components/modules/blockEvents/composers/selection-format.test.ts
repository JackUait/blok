import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

import { toggleWholeTextMark, turnIntoShortcut, turnIntoTarget } from '../../../../../../src/components/modules/blockEvents/composers/selection-format';
import { usePlatform } from '../../../../helpers/platform';

const host = (html: string): HTMLElement => {
  const element = document.createElement('div');

  element.contentEditable = 'true';
  element.innerHTML = html;

  return element;
};

const BOLD = { tag: 'strong', aliasTags: ['b'] };

describe('selection-format', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('turnIntoTarget', () => {
    it('follows Notion for 0-3 and 7-9', () => {
      expect(turnIntoTarget('Digit0', 'paragraph')).toEqual({ tool: 'paragraph', data: {} });
      expect(turnIntoTarget('Digit1', 'paragraph')).toEqual({ tool: 'header', data: { level: 1 } });
      expect(turnIntoTarget('Digit2', 'paragraph')).toEqual({ tool: 'header', data: { level: 2 } });
      expect(turnIntoTarget('Digit3', 'paragraph')).toEqual({ tool: 'header', data: { level: 3 } });
      expect(turnIntoTarget('Digit7', 'paragraph')).toEqual({ tool: 'toggle', data: {} });
      expect(turnIntoTarget('Digit8', 'paragraph')).toEqual({ tool: 'code', data: {} });
      expect(turnIntoTarget('Digit9', 'paragraph')).toEqual({ tool: 'page', data: {} });
    });

    it('keeps Blok headings on 4-6 until Q7 is answered', () => {
      expect(turnIntoTarget('Digit4', 'paragraph')).toEqual({ tool: 'header', data: { level: 4 } });
      expect(turnIntoTarget('Digit6', 'paragraph')).toEqual({ tool: 'header', data: { level: 6 } });
    });

    it('turns 0 into the configured default block', () => {
      expect(turnIntoTarget('Digit0', 'text')).toEqual({ tool: 'text', data: {} });
    });

    it('has no target for other keys', () => {
      expect(turnIntoTarget('KeyA', 'paragraph')).toBeUndefined();
    });
  });

  describe('turnIntoShortcut', () => {
    const digit = (code: string, held: KeyboardEventInit): KeyboardEvent => new KeyboardEvent('keydown', { code, ...held });

    it('on a Mac takes Command only', () => {
      usePlatform('mac');

      expect(turnIntoShortcut(digit('Digit1', { metaKey: true, altKey: true }), 'paragraph')).toEqual({ tool: 'header', data: { level: 1 } });
      expect(turnIntoShortcut(digit('Digit5', { metaKey: true, shiftKey: true }), 'paragraph')).toEqual({ tool: 'list', data: { style: 'unordered' } });
      expect(turnIntoShortcut(digit('Digit1', { ctrlKey: true, shiftKey: true }), 'paragraph')).toBeUndefined();
      expect(turnIntoShortcut(digit('Digit5', { ctrlKey: true, shiftKey: true }), 'paragraph')).toBeUndefined();
    });

    it('on Windows keeps Ctrl+Shift', () => {
      usePlatform('windows');

      expect(turnIntoShortcut(digit('Digit1', { ctrlKey: true, shiftKey: true }), 'paragraph')).toEqual({ tool: 'header', data: { level: 1 } });
      expect(turnIntoShortcut(digit('Digit5', { ctrlKey: true, shiftKey: true }), 'paragraph')).toEqual({ tool: 'list', data: { style: 'unordered' } });
    });
  });

  describe('toggleWholeTextMark', () => {
    it('marks every host when one is not fully marked', () => {
      const plain = host('plain');
      const bold = host('<strong>bold</strong>');

      expect(toggleWholeTextMark([plain, bold], BOLD)).toBe(true);

      expect(plain.innerHTML).toBe('<strong>plain</strong>');
      expect(bold.innerHTML).toBe('<strong>bold</strong>');
    });

    it('wraps the whole text once and folds inner marks of the same kind', () => {
      const mixed = host('one <b>two</b> <em>three</em>');

      toggleWholeTextMark([mixed], BOLD);

      expect(mixed.innerHTML).toBe('<strong>one two <em>three</em></strong>');
    });

    it('removes the mark from every host when all of the text has it', () => {
      const first = host('<strong>a</strong><b>b</b>');
      const second = host('<i><strong>c</strong></i>');

      expect(toggleWholeTextMark([first, second], BOLD)).toBe(false);

      expect(first.innerHTML).toBe('ab');
      expect(second.innerHTML).toBe('<i>c</i>');
    });

    it('treats partly marked text as unmarked', () => {
      const partly = host('<strong>half</strong> plain');

      expect(toggleWholeTextMark([partly], BOLD)).toBe(true);
      expect(partly.innerHTML).toBe('<strong>half plain</strong>');
    });

    it('ignores empty hosts when deciding, and leaves them empty', () => {
      const empty = host('');
      const bold = host('<strong>x</strong>');

      expect(toggleWholeTextMark([empty, bold], BOLD)).toBe(false);
      expect(empty.innerHTML).toBe('');
      expect(bold.innerHTML).toBe('x');
    });
  });
});
