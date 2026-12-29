import type { BlokModules } from '../../../types-internal/blok-modules';
import type { Block } from '../../block';
import { caretPointFromCoords, rangeBetween } from '../../selection/cross-block-range';
import { textOffsetOf } from '../../utils/caret/selection';
import { isModKey } from '../../utils/mod-key';
import { Shortcuts } from '../../utils/shortcuts';
import { snapshotOf } from '../paste/clipboard-snapshot';
import type * as EditingKit from './kit';

/** A place in a block's text. Blocks can be redrawn by the switch; their text stays. */
export interface TextPlace {
  blockId: string;
  offset: number;
}

/** A pointer's place, measured from its block: the page can scroll or be redrawn before the step is done. */
export interface PointerPlace {
  target: Element;
  blockId: string;
  x: number;
  y: number;
}

type DomPoint = { node: Node; offset: number };

/** A file held over the page, or dropped on it. */
interface FileDrag {
  kind: 'file';
  isDropped: boolean;
  place: PointerPlace;
  data: DataTransfer;
}

/** One thing a person did, as data: the code that does it again is in the editing kit. */
export type EarlyStep =
  | { kind: 'select'; anchor: TextPlace; focus: TextPlace }
  | { kind: 'press'; target: HTMLElement }
  | { kind: 'key'; event: KeyboardEvent }
  | { kind: 'pause' }
  | { kind: 'cut' }
  | { kind: 'paste'; data: DataTransfer }
  | FileDrag;

const TEXT_KEYS = new Set([
  'Enter', 'Backspace', 'Delete', 'Tab', 'Escape', 'Home', 'End', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
]);

const HISTORY_KEYS = new Set(['z', 'y']);

const EDITABLE = '[contenteditable="true"], [contenteditable="plaintext-only"]';
const CONTROLS = `a, button, input, textarea, select, ${EDITABLE}`;

/**
 * Clicks, keys and file drops a person makes on the page while its editing code downloads.
 * They are done again, in order, once editing works.
 */
export class EarlyInput {
  private readonly steps: EarlyStep[] = [];
  private listening = new AbortController();
  private held = false;
  /** Blocks whose tool can be typed in while the page is only read. */
  private readonly typedIn = new Set<string>();
  /** A click moved the selection, and its new place is not kept yet. */
  private hasClicked = false;
  /** The selection kept last. The one from before the wait goes with the switch, as it always did. */
  private seen: unknown[];
  /** A click put a caret in a block's text, so the keys after it are typing. */
  private isTyping = false;
  /** Where the last press began and ended. A page that is only read selects whole blocks for a drag across them. */
  private drag: { from: DomPoint | null; to: DomPoint | null } = { from: null, to: null };
  /** The text the last kept selection covers. */
  private range: Range | null = null;
  /** The file held over the page now. */
  private heldFile: FileDrag | null = null;
  private replaying: Promise<void> | null = null;
  private replayStep: typeof EditingKit.replayStep | null = null;
  /** The event on its way is one of our own. So a step sends its event at once: a late one would be kept again, forever. */
  private isActing = false;

  constructor(private readonly Blok: BlokModules) {
    const selection = window.getSelection();

    this.seen = [selection?.anchorNode ?? null, selection?.anchorOffset ?? 0, selection?.focusNode ?? null, selection?.focusOffset ?? 0];
    this.listen();
  }

  private listen(): void {
    const options = { capture: true, signal: this.listening.signal };

    // On the window, so a kept key does not also do what it does on a page that is only read.
    window.addEventListener('keydown', (event) => this.keepKey(event), options);
    window.addEventListener('cut', (event) => this.keepCut(event), options);
    window.addEventListener('paste', (event) => this.keepPaste(event), options);
    window.addEventListener('pointerdown', (event) => this.press(event), options);
    window.addEventListener('pointerup', (event) => {
      this.drag.to = caretPointFromCoords(event.clientX, event.clientY, document);
    }, options);
    // Unhandled, the browser opens a dropped file in place of the page.
    window.addEventListener('dragover', (event) => this.noteFile(event), options);
    window.addEventListener('dragleave', (event) => this.noteFileLeft(event), options);
    window.addEventListener('drop', (event) => this.keepDrop(event), options);
    window.addEventListener('input', (event) => this.noteTyped(event), options);
  }

  /** True between `hold` and `resume`. */
  public get isHeld(): boolean {
    return this.held;
  }

  /** Stops taking and doing steps, and keeps the ones not done yet for `resume`. */
  public hold(): void {
    if (!this.held) {
      this.keepSelection();
      this.held = true;
      this.heldFile = null;
      this.listening.abort();
    }
  }

  /** Takes steps again. The kept ones run with the next `replay`. */
  public resume(): void {
    if (this.held) {
      this.held = false;
      this.listening = new AbortController();
      this.listen();
    }
  }

  /** Forgets everything: the page stays read-only. */
  public drop(): void {
    this.listening.abort();
    this.steps.length = 0;
    this.heldFile = null;
    this.typedIn.clear();
  }

  /**
   * Keeps the selection that is on the page now. Call it before the switch, which clears it.
   */
  public keepSelection(): void {
    const { anchorNode = null, anchorOffset = 0, focusNode = null, focusOffset = 0 } = window.getSelection() ?? {};
    const seen = [anchorNode, anchorOffset, focusNode, focusOffset];
    // While the steps run, they move the selection themselves.
    const isNew = this.hasClicked || (this.replaying === null && seen.some((part, index) => part !== this.seen[index]));

    this.seen = seen;
    this.hasClicked = false;
    if (!isNew) {
      return;
    }
    const { from, to } = anchorNode === null || focusNode === null
      ? this.drag
      : { from: { node: anchorNode, offset: anchorOffset }, to: { node: focusNode, offset: focusOffset } };
    const anchor = this.placeOf(from);
    const focus = this.placeOf(to);

    // Without a selection, only a drag from one block to another says what was meant.
    if (from === null || to === null || anchor === undefined || focus === undefined || (anchorNode === null && anchor.blockId === focus.blockId)) {
      return;
    }
    this.range = rangeBetween(from, to);
    this.isTyping = true;
    this.steps.push({ kind: 'select', anchor, focus });
  }

  /** Hands over text typed into a tool that ignores read-only. Call it before the switch redraws the blocks. */
  public commitTyped(): void {
    this.typedIn.forEach((id) => this.Blok.BlockManager.getBlockById(id)?.dispatchChange());
    this.typedIn.clear();
  }

  /**
   * Does it all again. Call it in the task that turned editing on.
   * Keys pressed before it ends wait their turn.
   */
  public replay({ replayStep }: typeof EditingKit): Promise<void> {
    this.replayStep = replayStep;
    this.replaying ??= this.runAll();

    return this.replaying;
  }

  private async runAll(): Promise<void> {
    const { activeElement } = document;

    try {
      await this.runSteps();
      // Its line shows at once, and a drop with no further move lands at it.
      if (this.heldFile !== null) {
        this.steps.push(this.heldFile);
        void this.act();
      }
    } finally {
      this.listening.abort();
      this.replaying = this.held ? null : this.replaying;
    }

    // The person went on to a field of the host.
    if (activeElement instanceof HTMLElement && activeElement !== document.body && !this.redactor.contains(activeElement)) {
      activeElement.focus({ preventScroll: true });
    }
  }

  private get redactor(): HTMLElement {
    return this.Blok.UI.nodes.redactor;
  }

  /** Waits only for a step that takes time, so most replays end in the task that turned editing on. */
  private async runSteps(): Promise<void> {
    const settled = this.act();

    if (settled !== undefined) {
      await settled;
    }
    if (this.steps.length > 0 && !this.held) {
      await this.runSteps();
    }
  }

  private runNow(): void {
    if (this.replaying !== null) {
      Array.from(this.steps).forEach(() => void this.act());
    }
  }

  private act(): Promise<void> | undefined {
    const step = this.steps.shift();

    this.isActing = true;
    try {
      return step === undefined ? undefined : this.replayStep?.(this.Blok, step);
    } finally {
      this.isActing = false;
    }
  }

  private press({ target, clientX, clientY }: PointerEvent): void {
    // What was typed before this click belongs where the caret still is.
    this.runNow();
    this.isTyping = false;
    this.hasClicked = target instanceof Node && this.redactor.contains(target);
    this.drag = { from: this.hasClicked ? caretPointFromCoords(clientX, clientY, document) : null, to: null };

    if (this.hasClicked && target instanceof HTMLInputElement && target.disabled) {
      this.hasClicked = false;
      this.steps.push({ kind: 'press', target });
    }
  }

  private noteTyped({ target }: Event): void {
    if (this.replaying === null && target instanceof HTMLElement && target.isContentEditable && this.redactor.contains(target)) {
      const block = this.Blok.BlockManager.getBlockByChildNode(target);

      if (block !== undefined) {
        this.typedIn.add(block.id);
      }
    }
  }

  private keepKey(event: KeyboardEvent): void {
    if (!event.isComposing && this.isTextKey(event) && this.isForText(event)) {
      // Undo must see the text typed just before it, and that is written a little after the key.
      if (isModKey(event) && HISTORY_KEYS.has(event.key.toLowerCase())) {
        this.steps.push({ kind: 'pause' });
      }
      this.keep(event, { kind: 'key', event });
    }
  }

  private isTextKey(event: KeyboardEvent): boolean {
    const isCommand = (event.ctrlKey || event.metaKey) && !event.getModifierState('AltGraph');

    return TEXT_KEYS.has(event.key) ||
      (isCommand ? HISTORY_KEYS.has(event.key.toLowerCase()) || Shortcuts.has(event) : event.key.length === 1);
  }

  private keepCut(event: ClipboardEvent): void {
    if (this.replaying !== null || !this.isForText(event)) {
      return;
    }
    const range = this.rangeToCut();
    const block = range === null ? undefined : this.Blok.BlockManager.getBlockByChildNode(range.startContainer);
    const last = range === null ? undefined : this.Blok.BlockManager.getBlockByChildNode(range.endContainer);

    if (range === null || range.collapsed || block === undefined || last === undefined) {
      return;
    }
    // The browser lets a page write the clipboard only during the event.
    if (block === last) {
      this.Blok.BlockSelection.copyHostTextSelection(event, range, block.holder);
    } else {
      void this.Blok.BlockSelection.copySelectedBlocks(event, { blocks: this.Blok.BlockManager.getSelectionSiblingRange(block, last), range });
    }
    this.keep(event, { kind: 'cut' });
  }

  /** The selected text, or null after a kept key that made it another one: then nothing is cut. */
  private rangeToCut(): Range | null {
    const [before, last] = [this.steps.at(-2), this.steps.at(-1)];

    if (last?.kind === 'select') {
      return this.range;
    }
    const field = this.range?.startContainer.parentElement?.closest('[contenteditable]') ?? null;
    const isAll = before?.kind === 'select' && last?.kind === 'key' && last.event.code === 'KeyA' && isModKey(last.event);

    if (!isAll || field === null) {
      return null;
    }
    const all = document.createRange();

    all.selectNodeContents(field);

    return all;
  }

  private keepPaste(event: ClipboardEvent): void {
    if (event.clipboardData !== null && this.isForText(event)) {
      this.keep(event, { kind: 'paste', data: snapshotOf(event.clipboardData) });
    }
  }

  private noteFile(event: DragEvent): void {
    // Once the switch is done, the editor takes a held file itself.
    if (this.replaying !== null || this.isActing || !this.isFileOverEditor(event)) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer !== null) {
      Object.assign(event.dataTransfer, { dropEffect: 'copy' });
    }
    this.heldFile = this.fileDrag(event, false);
  }

  private noteFileLeft({ relatedTarget }: DragEvent): void {
    if (!(relatedTarget instanceof Node && this.Blok.UI.nodes.holder.contains(relatedTarget))) {
      this.heldFile = null;
    }
  }

  private keepDrop(event: DragEvent): void {
    if (this.isActing || !this.isFileOverEditor(event)) {
      return;
    }
    const step = this.fileDrag(event, true);

    this.heldFile = null;
    // A click before the drop comes first.
    this.keepSelection();
    this.isTyping = false;
    event.preventDefault();
    if (step !== null) {
      this.keep(event, step);
    }
  }

  private isFileOverEditor({ target, dataTransfer }: DragEvent): boolean {
    return target instanceof Element && this.Blok.UI.nodes.holder.contains(target) && Array.from(dataTransfer?.types ?? []).includes('Files');
  }

  /** Null beside the blocks, where a file has no place. */
  private fileDrag({ target, clientX, clientY, dataTransfer }: DragEvent, isDropped: boolean): FileDrag | null {
    const block: Block | undefined = target instanceof Element ? this.Blok.BlockManager.getBlockByChildNode(target) : undefined;

    if (!(target instanceof Element) || block === undefined || dataTransfer === null) {
      return null;
    }
    const { left, top } = block.holder.getBoundingClientRect();

    return { kind: 'file', isDropped, place: { target, blockId: block.id, x: clientX - left, y: clientY - top }, data: snapshotOf(dataTransfer) };
  }

  private keep(event: Event, step: EarlyStep): void {
    // Or Space scrolls the page.
    event.preventDefault();
    event.stopImmediatePropagation();
    this.steps.push(step);
  }

  /** Whether the event is typing in a block's text. */
  private isForText({ target }: Event): boolean {
    if (this.isActing) {
      return false;
    }
    const control = target instanceof Element ? target.closest(CONTROLS) : null;

    // A block's own text can take keys already: in a tool that ignores read-only, and while the steps run.
    if (control !== null && !(control.matches(EDITABLE) && this.redactor.contains(control))) {
      return false;
    }
    this.keepSelection();

    return this.isTyping;
  }

  private placeOf(point: DomPoint | null): TextPlace | undefined {
    const block: Block | undefined = point === null ? undefined : this.Blok.BlockManager.getBlockByChildNode(point.node);

    return point === null || block === undefined
      ? undefined
      : { blockId: block.id, offset: textOffsetOf(block.holder, point.node, point.offset) };
  }
}
