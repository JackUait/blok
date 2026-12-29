import type { BlokModules } from '../../../types-internal/blok-modules';
import type { Block } from '../../block';
import { applyDirectedSpanningSelection } from '../../selection/cross-block-range';
import { rangeAtTextOffsets, textOffsetOf } from '../../utils/caret/selection';
import { getUserOS } from '../../utils/browser';
import { isModKey } from '../../utils/mod-key';
import { markPasteContinuation, pasteContinuationSettled } from '../../utils/paste-continuation';
import type { EarlyStep, PointerPlace, TextPlace } from './early-input';

/* eslint-disable @typescript-eslint/no-deprecated -- no other API edits text as a person does. jsdom has none. */
const command = (name: string, value?: string): void => {
  if (typeof document.execCommand === 'function') {
    document.execCommand(name, false, value);
  }
};
/* eslint-enable @typescript-eslint/no-deprecated */

const MOVES = new Map([
  ['ArrowLeft', ['left', 'character']],
  ['ArrowRight', ['right', 'character']],
  ['ArrowUp', ['backward', 'line']],
  ['ArrowDown', ['forward', 'line']],
  ['Home', ['backward', 'lineboundary']],
  ['End', ['forward', 'lineboundary']],
  ['Backspace', ['backward', 'character']],
  ['Delete', ['forward', 'character']],
]);

/** Moves or extends the selection as the browser does for the key. */
const moveSelection = (event: KeyboardEvent, alter: 'move' | 'extend'): void => {
  const [direction, unit] = MOVES.get(event.key) ?? [];
  const selection = window.getSelection();
  const isPlain = !event.altKey && !event.ctrlKey && !event.metaKey;

  // On a Mac only Chromium moves the caret for these two.
  if (selection === null || (['Home', 'End'].includes(event.key) && getUserOS().mac && !navigator.userAgent.includes('Chrome/'))) {
    return;
  }
  // Firefox moves on from the selection's end instead of closing it.
  if (alter === 'move' && unit === 'character' && isPlain && !selection.isCollapsed) {
    const isRtl = getComputedStyle(document.activeElement ?? document.body).direction === 'rtl';

    if ((direction === 'left') === isRtl) {
      selection.collapseToEnd();
    } else {
      selection.collapseToStart();
    }

    return;
  }
  const isWord = getUserOS().mac ? event.altKey : event.ctrlKey;
  const far = getUserOS().mac && event.metaKey ? 'lineboundary' : unit;

  selection.modify(alter, direction, isWord && unit === 'character' ? 'word' : far);
};

/** What the browser would have done with the key. A script cannot press a key, so this does its work. */
const typeKey = (event: KeyboardEvent): void => {
  const isDelete = event.key === 'Backspace' || event.key === 'Delete';

  if (isDelete) {
    if (window.getSelection()?.isCollapsed === true && (event.altKey || event.ctrlKey || event.metaKey)) {
      moveSelection(event, 'extend');
    }
    command(event.key === 'Backspace' ? 'delete' : 'forwardDelete');
  } else if (MOVES.has(event.key)) {
    moveSelection(event, event.shiftKey ? 'extend' : 'move');
  } else if (event.key === 'Enter') {
    command(event.shiftKey ? 'insertLineBreak' : 'insertParagraph');
  } else if (isModKey(event) && event.key.toLowerCase() === 'a') {
    command('selectAll');
  } else if (event.key.length === 1 && !event.metaKey && (!event.ctrlKey || event.getModifierState('AltGraph'))) {
    command('insertText', event.key);
  }
};

/** The field that holds a place in the block's text, and the place inside it. */
const fieldAt = (block: Block, offset: number): { input: HTMLElement; offset: number } | undefined => {
  const starts = block.inputs.map((input) => ({ input, start: textOffsetOf(block.holder, input, 0) }));
  const field = starts.filter(({ start }) => start <= offset).at(-1) ?? starts.at(0);

  return field === undefined ? undefined : { input: field.input, offset: Math.max(0, offset - field.start) };
};

const select = (Blok: BlokModules, anchor: TextPlace, focus: TextPlace): void => {
  const { BlockManager, BlockSelection, Caret } = Blok;
  const block = BlockManager.getBlockById(anchor.blockId);
  const focusBlock = BlockManager.getBlockById(focus.blockId);
  const from = block === undefined ? undefined : fieldAt(block, anchor.offset);
  const to = focusBlock === undefined ? undefined : fieldAt(focusBlock, focus.offset);

  if (block === undefined || from === undefined) {
    return;
  }
  // A page that is only read selected whole blocks for a drag across them.
  BlockSelection.clearSelection();
  BlockManager.currentBlock = block;
  Caret.setToInput(from.input, Caret.positions.DEFAULT, from.offset);

  if (to === undefined || (anchor.blockId === focus.blockId && to.input !== from.input)) {
    return;
  }
  // Also for a caret: focusing the field can move it to the start.
  const start = rangeAtTextOffsets(from.input, from.offset, from.offset);
  const end = rangeAtTextOffsets(to.input, to.offset, to.offset);

  applyDirectedSpanningSelection(
    { node: start.startContainer, offset: start.startOffset },
    { node: end.startContainer, offset: end.startOffset }
  );
};

const send = (event: Event): boolean => (document.activeElement ?? document.body).dispatchEvent(event);

const paste = async (data: DataTransfer): Promise<void> => {
  const event = new Event('paste', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', { value: data });
  // Marked only to learn when it has landed.
  markPasteContinuation(event);
  send(event);
  await pasteContinuationSettled(event);
  if (!event.defaultPrevented) {
    command('insertText', data.getData('text/plain'));
  }
};

/** Holds a file over its place, as the browser does before every drop, and drops it there. */
const moveFile = (Blok: BlokModules, place: PointerPlace, data: DataTransfer, isDropped: boolean): Promise<void> => {
  const { BlockManager } = Blok;
  // Someone else may have deleted the block meanwhile.
  const holder = (BlockManager.getBlockById(place.blockId) ?? BlockManager.lastBlock)?.holder;

  if (holder === undefined) {
    return Promise.resolve();
  }
  const { left, top } = holder.getBoundingClientRect();
  const [clientX, clientY] = [left + place.x, top + place.y];
  const under = document.elementFromPoint?.(clientX, clientY) ?? null;
  const redrawn = under !== null && holder.contains(under) ? under : holder;
  const target = holder.contains(place.target) ? place.target : redrawn;
  const sendDrag = (type: string): Event => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });

    Object.defineProperty(event, 'dataTransfer', { value: data });
    markPasteContinuation(event);
    target.dispatchEvent(event);

    return event;
  };
  const over = sendDrag('dragover');

  return pasteContinuationSettled(isDropped ? sendDrag('drop') : over);
};

/** Lets work that starts right after an event finish. */
const nextTask = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve);
});

const press = (event: KeyboardEvent): void => {
  const state = { isFree: false };
  // WebKit goes back a page for a Backspace a script sends, so the browser's own action is always stopped.
  const end = (sent: KeyboardEvent): void => {
    state.isFree = !sent.defaultPrevented;
    sent.preventDefault();
  };

  window.addEventListener('keydown', end);
  const isFree = send(new KeyboardEvent('keydown', event));

  window.removeEventListener('keydown', end);
  if (isFree || state.isFree) {
    typeKey(event);
  }
};

/**
 * Does one thing a person did before editing worked.
 * @param Blok - the editor's modules
 * @param step - what the person did
 * @returns a promise when the next step must wait for this one
 */
export const replayStep = (Blok: BlokModules, step: EarlyStep): Promise<void> | undefined => {
  switch (step.kind) {
    case 'select':
      select(Blok, step.anchor, step.focus);

      return undefined;
    case 'press':
      step.target.click();

      return undefined;
    case 'key':
      press(step.event);

      // Blok can place the caret a little after such a key. Letters need no wait.
      return step.event.key.length === 1 ? undefined : nextTask();
    case 'pause':
      return nextTask();
    case 'cut':
      send(new ClipboardEvent('cut', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }));

      // Whole blocks go a little after the event.
      return nextTask();
    case 'paste':
      return paste(step.data);
    case 'file':
      return moveFile(Blok, step.place, step.data, step.isDropped);
  }
};
