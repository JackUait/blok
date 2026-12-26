import type { BlokModules } from '../../../types-internal/blok-modules';
import type { Block } from '../../block';

/** Keys that change text, with what the browser does for each when no block takes it. */
const EDIT_KEYS = new Map([
  ['Enter', 'insertParagraph'],
  ['Backspace', 'delete'],
  ['Delete', 'forwardDelete'],
]);

const CONTROLS = 'a, button, input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]';

/** How much of the block's text comes before a point. Blocks can be redrawn by the switch; their text stays. */
const textBefore = (holder: HTMLElement, node: Node, offset: number): number => {
  const range = document.createRange();

  range.setStart(holder, 0);
  range.setEnd(node, offset);

  return range.toString().length;
};

/** What the browser would have done with the key. A script cannot press a key, so this does its work. */
const typeKey = (event: KeyboardEvent): void => {
  /* eslint-disable @typescript-eslint/no-deprecated -- no other API inserts text as a user edit. jsdom has none. */
  if (typeof document.execCommand === 'function') {
    document.execCommand(EDIT_KEYS.get(event.key) ?? 'insertText', false, event.key);
  }
  /* eslint-enable @typescript-eslint/no-deprecated */
};

/**
 * Clicks and keys a person makes on the page while its editing code downloads.
 * They are done again, in order, once editing works.
 */
export class EarlyInput {
  private readonly steps: Array<() => void> = [];
  private readonly listening = new AbortController();
  /** A click moved the selection, and its new place is not kept yet. */
  private hasClicked = false;
  /** A click put a caret in a block's text, so the keys after it are typing. */
  private isTyping = false;

  constructor(private readonly Blok: BlokModules) {
    const options = { capture: true, signal: this.listening.signal };

    document.addEventListener('pointerdown', (event) => this.press(event), options);
    document.addEventListener('keydown', (event) => this.keepKey(event), options);
  }

  /** Forgets everything: the page stays read-only. */
  public drop(): void {
    this.listening.abort();
    this.steps.length = 0;
  }

  /** Does it all again. Call it in the task that turned editing on. */
  public replay(): void {
    this.keepCaret();
    this.listening.abort();
    const { activeElement } = document;

    this.steps.splice(0).forEach((step) => step());

    // The person went on to a field of the host.
    if (activeElement instanceof HTMLElement && activeElement !== document.body && !this.Blok.UI.nodes.redactor.contains(activeElement)) {
      activeElement.focus({ preventScroll: true });
    }
  }

  private press({ target }: PointerEvent): void {
    this.isTyping = false;
    this.hasClicked = target instanceof Node && this.Blok.UI.nodes.redactor.contains(target);

    if (this.hasClicked && target instanceof HTMLInputElement && target.disabled) {
      this.hasClicked = false;
      this.steps.push(() => target.click());
    }
  }

  private keepKey(event: KeyboardEvent): void {
    const isEdit = event.key.length === 1 || EDIT_KEYS.has(event.key);
    const isInControl = event.target instanceof Element && event.target.closest(CONTROLS) !== null;

    if (!isEdit || isInControl || event.isComposing || event.ctrlKey || event.metaKey) {
      return;
    }
    this.keepCaret();
    if (!this.isTyping) {
      return;
    }
    // Or Space scrolls the page.
    event.preventDefault();
    this.steps.push(() => {
      if ((document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', event))) {
        typeKey(event);
      }
    });
  }

  private keepCaret(): void {
    const selection = window.getSelection();
    const { anchorNode = null, anchorOffset = 0, focusNode = null, focusOffset = 0 } = selection ?? {};
    const block = this.hasClicked && focusNode !== null ? this.Blok.BlockManager.getBlockByChildNode(focusNode) : undefined;

    this.hasClicked = false;
    if (block === undefined || focusNode === null) {
      return;
    }
    const offset = textBefore(block.holder, focusNode, focusOffset);

    this.isTyping = true;
    this.steps.push(() => {
      const now = this.Blok.BlockManager.getBlockById(block.id);
      const input = now === undefined ? undefined : this.placeCaret(now, offset);

      // Words the reader selected stay selected.
      if (input !== undefined && anchorNode !== null && input.contains(anchorNode) && input.contains(focusNode)) {
        window.getSelection()?.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
      }
    });
  }

  /** @returns the field the caret is in now */
  private placeCaret(block: Block, offset: number): HTMLElement | undefined {
    const starts = block.inputs.map((input) => ({ input, start: textBefore(block.holder, input, 0) }));
    const { input, start } = starts.filter((field) => field.start <= offset).at(-1) ?? starts.at(0) ?? { input: undefined, start: 0 };

    if (input !== undefined) {
      this.Blok.BlockManager.currentBlock = block;
      this.Blok.Caret.setToInput(input, this.Blok.Caret.positions.DEFAULT, Math.max(0, offset - start));
    }

    return input;
  }
}
