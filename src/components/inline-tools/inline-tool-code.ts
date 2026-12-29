import { BUILT_IN_INLINE_DESCRIPTIONS } from '../../shared/tool-descriptions/inline';
import { inlineCodeSanitize } from '../../shared/tool-descriptions/sanitize/inline';
import type { InlineTool, SanitizerConfig } from '../../../types';
import type { MenuConfig } from '../../../types/tools';
import { editEachHost, hasMark } from '../marks/mark-engine';
import { unwrapElement } from '../utils/unwrap-element';
import { wrapContents } from '../utils/wrap-contents';
import { IconCode20 } from '../icons';

import {
  isRangeFormatted,
  findFormattingAncestor,
  collectFormattingAncestors,
  extendRangeToTrailingWhitespace,
} from './utils/formatting-range-utils';

/**
 * Check if an element is a code tag (<code>)
 * @param element - The element to check
 */
const isCodeTag = (element: Element): boolean => {
  return element.tagName === 'CODE';
};

const CODE_MARK = { tag: 'code' };

/**
 * Code Inline Tool
 *
 * Inline Toolbar Tool
 *
 * Style selected text with inline code
 */
export class CodeInlineTool implements InlineTool {
  public static describe = BUILT_IN_INLINE_DESCRIPTIONS.inlineCode;

  /**
   * Specifies Tool as Inline Toolbar Tool
   * @returns {boolean}
   */
  public static isInline = true;

  /**
   * Title for the Inline Tool
   */
  public static title = 'Code';

  /**
   * Translation key for i18n
   */
  public static titleKey = 'inlineCode';

  /**
   * Sanitizer Rule
   * Leave <code> tags
   * @returns {object}
   */
  public static get sanitize(): SanitizerConfig {
    return inlineCodeSanitize();
  }

  /**
   * Create button for Inline Toolbar
   */
  public render(): MenuConfig {
    return {
      icon: IconCode20,
      name: 'inlineCode',
      onActivate: () => {
        this.toggleCode();
      },
      isActive: () => {
        const selection = window.getSelection();

        return selection ? this.isSelectionVisuallyCode(selection) : false;
      },
    };
  }

  /**
   * Shortcut for code tool
   */
  public static shortcut = 'CMD+E';

  /**
   * Apply or remove code formatting using modern Selection API
   */
  private toggleCode(): void {
    const selection = window.getSelection();

    if (!selection || selection.rangeCount === 0) {
      return;
    }

    const range = selection.getRangeAt(0);

    if (range.collapsed) {
      this.toggleCollapsedCode(range, selection);

      return;
    }

    const shouldUnwrap = hasMark(CODE_MARK, range);
    const edit = (part: Range): Range | undefined => shouldUnwrap ? this.unwrapCodeTags(part) : this.wrapWithCode(part);

    if (editEachHost(range, { inRange: edit, inHost: (host) => shouldUnwrap ? this.removeNestedCode(host) : this.wrapHostWithCode(host) })) {
      return;
    }

    const edited = edit(range);

    if (edited) {
      selection.removeAllRanges();
      selection.addRange(edited);
    } else if (shouldUnwrap) {
      selection.removeAllRanges();
    }
  }

  /**
   * Handle toggle for collapsed selection (caret)
   * @param range - Current range
   * @param selection - Current selection
   */
  private toggleCollapsedCode(range: Range, selection: Selection): void {
    const isCode = this.isRangeCode(range, { ignoreWhitespace: true });

    if (isCode) {
      const textNode = document.createTextNode('\u200B');

      range.insertNode(textNode);
      range.selectNode(textNode);
      this.unwrapCodeTags(range);

      const newRange = document.createRange();

      newRange.setStart(textNode, 1);
      newRange.setEnd(textNode, 1);

      selection.removeAllRanges();
      selection.addRange(newRange);
    } else {
      const code = document.createElement('code');
      const textNode = document.createTextNode('\u200B');

      code.appendChild(textNode);
      range.insertNode(code);

      const newRange = document.createRange();

      newRange.setStart(textNode, 1);
      newRange.setEnd(textNode, 1);

      selection.removeAllRanges();
      selection.addRange(newRange);
    }
  }

  /**
   * Check if current selection is within a code tag
   * @param selection - The Selection object to check
   */
  private isSelectionVisuallyCode(selection: Selection): boolean {
    if (selection.rangeCount === 0) {
      return false;
    }

    const range = selection.getRangeAt(0);

    return this.isRangeCode(range, { ignoreWhitespace: true });
  }

  /**
   * Check if a range contains code text
   * @param range - The range to check
   * @param options - Options for checking code status
   */
  private isRangeCode(range: Range, options: { ignoreWhitespace: boolean }): boolean {
    return isRangeFormatted(range, isCodeTag, options);
  }

  /**
   * Wrap selection with <code> tag
   * @param range - The Range object containing the selection to wrap
   * @returns the range of the new tag's contents
   */
  private wrapWithCode(range: Range): Range | undefined {
    extendRangeToTrailingWhitespace(range);
    const html = this.getRangeHtmlWithoutCode(range);
    const insertedRange = this.replaceRangeWithHtml(range, `<code>${html}</code>`);
    const wrapped = insertedRange?.startContainer.childNodes[insertedRange.startOffset];

    if (!(wrapped instanceof HTMLElement)) {
      return insertedRange;
    }

    const contents = document.createRange();

    this.normalizeNbspInElement(wrapped);
    contents.selectNodeContents(wrapped);

    return contents;
  }

  /**
   * {@link wrapWithCode} for all of an editing host's text
   * @param host - the editing host
   */
  private wrapHostWithCode(host: HTMLElement): boolean {
    const code = document.createElement('code');

    this.removeNestedCode(host);
    wrapContents(host, code);
    this.normalizeNbspInElement(code);

    return true;
  }

  /**
   * Replace non-breaking spaces (\u00A0) with regular spaces in all text nodes of an element
   * @param element - The element to normalize
   */
  private normalizeNbspInElement(element: HTMLElement): void {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);

    while (true) {
      const node = walker.nextNode();

      if (node === null) {
        break;
      }
      if (!node.textContent?.includes('\u00A0')) {
        continue;
      }

      node.textContent = node.textContent.replace(/\u00A0/g, ' ');
    }
  }

  /**
   * Remove code tags (<code>) while preserving content
   * @param range - The Range object containing the selection to unwrap
   * @returns the range of the kept content
   */
  private unwrapCodeTags(range: Range): Range | undefined {
    const codeAncestors = this.collectCodeAncestors(range);
    const marker = document.createElement('span');
    const fragment = range.extractContents();

    marker.appendChild(fragment);
    this.removeNestedCode(marker);

    range.insertNode(marker);

    for (; ;) {
      const currentCode = this.findCodeElement(marker);

      if (!currentCode) {
        break;
      }

      this.moveMarkerOutOfCode(marker, currentCode);
    }

    const firstChild = marker.firstChild;
    const lastChild = marker.lastChild;

    unwrapElement(marker);

    const kept = firstChild && lastChild ? document.createRange() : undefined;

    if (firstChild && lastChild) {
      kept?.setStartBefore(firstChild);
      kept?.setEndAfter(lastChild);
    }

    codeAncestors.forEach((element) => {
      if (element.textContent.length === 0) {
        element.remove();
      }
    });

    return kept;
  }

  /**
   * Find a code element in the parent chain
   * @param node - The node to start searching from
   */
  private findCodeElement(node: Node | null): HTMLElement | null {
    return findFormattingAncestor(node, isCodeTag);
  }

  /**
   * Collect all code ancestor elements within a range
   * @param range - The range to search for code ancestors
   */
  private collectCodeAncestors(range: Range): HTMLElement[] {
    return collectFormattingAncestors(range, isCodeTag);
  }

  /**
   * Get HTML content of a range with code tags removed
   * @param range - The range to extract HTML from
   */
  private getRangeHtmlWithoutCode(range: Range): string {
    const contents = range.cloneContents();

    this.removeNestedCode(contents);

    const container = document.createElement('div');

    container.appendChild(contents);

    return container.innerHTML;
  }

  /**
   * Remove nested code tags from a root node
   * @param root - The root node to process
   * @returns whether there was any
   */
  private removeNestedCode(root: ParentNode): boolean {
    const codeNodes = root.querySelectorAll('code');

    codeNodes.forEach((node) => {
      unwrapElement(node);
    });

    return codeNodes.length > 0;
  }

  /**
   * Replace the current range contents with provided HTML snippet
   * @param range - Range to replace
   * @param html - HTML string to insert
   */
  private replaceRangeWithHtml(range: Range, html: string): Range | undefined {
    const fragment = this.createFragmentFromHtml(html);
    const firstInserted = fragment.firstChild ?? null;
    const lastInserted = fragment.lastChild ?? null;

    range.deleteContents();

    if (!firstInserted || !lastInserted) {
      return;
    }

    range.insertNode(fragment);

    const newRange = document.createRange();

    newRange.setStartBefore(firstInserted);
    newRange.setEndAfter(lastInserted);

    return newRange;
  }

  /**
   * Convert an HTML snippet to a document fragment
   * @param html - HTML string to convert
   */
  private createFragmentFromHtml(html: string): DocumentFragment {
    const template = document.createElement('template');

    template.innerHTML = html;

    return template.content;
  }

  /**
   * Move a temporary marker element outside of a code ancestor while preserving content order
   * @param marker - Marker element wrapping the selection contents
   * @param codeElement - Code ancestor containing the marker
   */
  private moveMarkerOutOfCode(marker: HTMLElement, codeElement: HTMLElement): void {
    const parent = codeElement.parentNode;

    if (!parent) {
      return;
    }

    // Remove empty text nodes to ensure accurate child count
    Array.from(codeElement.childNodes).forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').length === 0) {
        node.remove();
      }
    });

    const isOnlyChild = codeElement.childNodes.length === 1 && codeElement.firstChild === marker;

    if (isOnlyChild) {
      codeElement.replaceWith(marker);

      return;
    }

    const isFirstChild = codeElement.firstChild === marker;

    if (isFirstChild) {
      parent.insertBefore(marker, codeElement);

      return;
    }

    const isLastChild = codeElement.lastChild === marker;

    if (isLastChild) {
      parent.insertBefore(marker, codeElement.nextSibling);

      return;
    }

    const trailingClone = codeElement.cloneNode(false) as HTMLElement;

    while (marker.nextSibling) {
      trailingClone.appendChild(marker.nextSibling);
    }

    parent.insertBefore(trailingClone, codeElement.nextSibling);
    parent.insertBefore(marker, trailingClone);
  }
}
