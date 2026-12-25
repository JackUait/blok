import { DATA_ATTR } from '../../components/constants/data-attributes';
import { openModalDialog } from '../../components/utils/modal-dialog';
import { createPositionTracker } from '../../components/utils/popover/anchored-position';
import { IconReturn16 } from '../../components/icons';
import { applyPrismHighlight, ensurePrismStyles } from '../code/prism-applier';
import { tokenizePrism } from '../code/prism-loader';
import { releasePrismStyles, retainPrismStyles } from '../code/prism-users';
import { safeHref } from '../../shared/sanitize-url';
import type { I18nInstance } from '../../components/utils/tools';

/** Notion's width for the equation editor card. */
const EDITOR_WIDTH = 400;

const KATEX_HELP_URL = 'https://katex.org/docs/supported.html';

/** Notion's example source, shown while the field is empty. */
const PLACEHOLDER = '|x| = \\begin{cases}\n  x, &\\quad x \\geq 0 \\\\\n -x, &\\quad x < 0\n\\end{cases}';

export type MathEditorCloseReason = 'done' | 'escape' | 'outside';

export interface OpenMathEditorOptions {
  /** The card the editor opens under. */
  anchor: HTMLElement;
  value: string;
  i18n: I18nInstance;
  /** Every edit, as typed. */
  onInput(latex: string): void;
  onClose(reason: MathEditorCloseReason): void;
}

export interface MathEditorHandle {
  /** Show or clear the parse error; Done is off while there is one. */
  setError(message: string | null): void;
  close(): void;
}

/**
 * The field's text with a <br> read as the line break it shows.
 * @param node - the field or a node in it
 */
const textOf = (node: Node): string => {
  if (node instanceof Text) {
    return node.data;
  }

  if (node instanceof HTMLBRElement) {
    return '\n';
  }

  return Array.from(node.childNodes, textOf).join('');
};

/**
 * The source as typed. The field always ends in one "\n" the user never typed,
 * as Notion's does: without it a line break typed at the end has no line to
 * show, and the next highlight pass drops it.
 * @param box - the text box
 */
const readSource = (box: HTMLElement): string => textOf(box).replace(/\n$/, '');

/**
 * Put the trailing "\n" back when an edit or a highlight pass removed it.
 * @param box - the text box
 */
const keepSentinel = (box: HTMLElement): void => {
  if (!textOf(box).endsWith('\n')) {
    box.append(document.createTextNode('\n'));
  }
};

/**
 * Insert text at the caret the way typing does, so the browser's own undo
 * inside the field keeps working.
 * @param box - the text box
 * @param text - what to insert
 */
const insertAtCaret = (box: HTMLElement, text: string): void => {
  // execCommand keeps the field's native undo. A line break is a <br> to it, which the source never sees.
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
  if (!text.includes('\n') && typeof document.execCommand === 'function' && document.execCommand('insertText', false, text)) {
    return;
  }
  const selection = window.getSelection();
  const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  if (range === null || !box.contains(range.startContainer)) {
    return;
  }
  const node = document.createTextNode(text);

  range.deleteContents();
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  selection?.removeAllRanges();
  selection?.addRange(range);
  box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
};

/**
 * Notion's block equation editor: a LaTeX field with a Done button, under the
 * equation's card. The block redraws on every key; an error line shows while
 * the source does not parse.
 * @param opts - where to open, the source, and what to call
 */
export const openMathEditor = (opts: OpenMathEditorOptions): MathEditorHandle => {
  const { i18n } = opts;
  const surface = document.createElement('div');

  surface.setAttribute('data-blok-interface', 'math-editor');
  surface.setAttribute('data-blok-math-editor', '');
  // Its keys are its own: the editor's arrow and Enter handling would move the block selection.
  surface.setAttribute(DATA_ATTR.keyboardOwner, '');
  surface.style.setProperty('width', `${EDITOR_WIDTH}px`);

  const row = document.createElement('div');

  row.setAttribute('data-blok-math-editor-row', '');

  const box = document.createElement('div');

  box.setAttribute('role', 'textbox');
  box.setAttribute('aria-multiline', 'true');
  box.setAttribute('aria-label', i18n.t('tools.math.editorLabel'));
  box.setAttribute('contenteditable', 'plaintext-only');
  box.setAttribute('spellcheck', 'false');
  box.setAttribute('data-blok-math-source', '');
  box.setAttribute('data-placeholder', PLACEHOLDER);
  // `blok-code` takes the code block's token colors (prism-applier.ts).
  box.className = 'blok-code';
  box.textContent = `${opts.value}\n`;

  const done = document.createElement('button');

  done.type = 'button';
  done.setAttribute('data-blok-math-done', '');
  done.append(document.createTextNode(i18n.t('tools.equation.done')));
  done.insertAdjacentHTML('beforeend', IconReturn16);
  row.append(box, done);
  surface.append(row);

  // `selectAll`: the source is still selected as it opened, so the first highlight keeps it selected.
  const state = { closed: false, error: null as string | null, highlight: 0, selectAll: true };
  const alert = document.createElement('div');

  alert.setAttribute('role', 'alert');
  alert.setAttribute('data-blok-math-alert', '');

  const close = (reason: MathEditorCloseReason): void => {
    if (state.closed) {
      return;
    }
    state.closed = true;
    tracker.detach();
    cardObserver?.disconnect();
    dialog.close();
    releasePrismStyles(box);
    opts.onClose(reason);
  };

  const dialog = openModalDialog({
    content: surface,
    role: 'dialog',
    label: i18n.t('tools.math.editorLabel'),
    anchor: opts.anchor,
    initialFocus: () => box,
    onDirectionResync: () => reposition(),
    onDismiss: (reason) => close(reason === 'escape' ? 'escape' : 'outside'),
  });

  const reposition = (): void => {
    if (state.closed) {
      return;
    }
    const card = opts.anchor.getBoundingClientRect();
    const rtl = getComputedStyle(opts.anchor).direction === 'rtl';

    surface.style.setProperty('position', 'fixed');
    surface.style.setProperty('left', `${rtl ? card.right - surface.offsetWidth : card.left}px`);
    surface.style.setProperty('top', `${card.bottom}px`);
  };

  const tracker = createPositionTracker(surface, reposition);
  // The card grows and shrinks as the formula redraws; the editor hangs from its bottom.
  const cardObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => reposition());

  reposition();
  tracker.attach();
  cardObserver?.observe(opts.anchor);

  // The whole source, without the trailing "\n".
  const selectSource = (): void => {
    const range = document.createRange();
    const last = box.lastChild;

    range.selectNodeContents(box);

    if (last instanceof Text && last.data.endsWith('\n')) {
      range.setEnd(last, last.data.length - 1);
    }
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  };

  const highlight = async (): Promise<void> => {
    const source = readSource(box);
    const run = ++state.highlight;

    if (source.trim() === '') {
      return;
    }
    const html = await tokenizePrism(source, 'latex');

    // A newer key already changed the text; this markup is stale.
    if (html === null || run !== state.highlight || state.closed || readSource(box) !== source) {
      return;
    }
    // The same markup again would only cost a restyle and the caret.
    if (box.innerHTML === `${html}\n`) {
      return;
    }
    retainPrismStyles(box);
    ensurePrismStyles();
    applyPrismHighlight(box, html, 'latex');
    // The markup is the source alone: a source ending in a line break would pass for the sentinel.
    box.append(document.createTextNode('\n'));

    if (state.selectAll) {
      selectSource();
    }
  };


  box.addEventListener('input', () => {
    state.selectAll = false;
    keepSentinel(box);
    box.toggleAttribute('data-empty', readSource(box) === '');
    opts.onInput(readSource(box));
    void highlight();
  });

  box.addEventListener('pointerdown', () => {
    state.selectAll = false;
  });

  box.addEventListener('keydown', (event: KeyboardEvent) => {
    state.selectAll = false;

    if (event.isComposing) {
      return;
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();

      if (state.error === null) {
        close('done');
      }

      return;
    }

    // Chrome types a <br> here, which textContent drops: insert a real "\n".
    if (event.key === 'Enter' && event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      insertAtCaret(box, '\n');

      return;
    }

    if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      insertAtCaret(box, '\t');
    }
  });

  // A pasted line break would become a <br> too.
  box.addEventListener('paste', (event: ClipboardEvent) => {
    const text = event.clipboardData?.getData('text/plain');

    if (text === undefined || text === '') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    insertAtCaret(box, text.replace(/\r\n?/g, '\n'));
  });

  // Keep the field focused so its caret survives the press.
  done.addEventListener('mousedown', (event) => event.preventDefault());
  done.addEventListener('click', () => {
    if (state.error === null) {
      close('done');
    }
  });

  box.toggleAttribute('data-empty', opts.value === '');

  // Notion opens with the whole source selected.
  selectSource();
  void highlight();

  const setError = (message: string | null): void => {
    state.error = message;

    if (message === null) {
      done.removeAttribute('aria-disabled');
      alert.remove();

      return;
    }
    done.setAttribute('aria-disabled', 'true');

    const lead = document.createElement('strong');

    lead.textContent = `${i18n.t('tools.math.invalid')}:`;

    const link = document.createElement('a');

    link.href = safeHref(KATEX_HELP_URL) ?? '';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = i18n.t('tools.math.learnMore');
    alert.replaceChildren(lead, document.createTextNode(` ${message}. `), link);

    if (!alert.isConnected) {
      surface.append(alert);
    }
  };

  return {
    setError,
    close: () => close('outside'),
  };
};
