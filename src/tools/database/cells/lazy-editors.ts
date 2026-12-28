import { isMobileScreen } from '../../../components/utils/browser';
import { isKeyboardModality } from '../../../components/utils/input-modality';
import { onDemand, type OnDemand } from '../../../components/utils/on-demand';
import { whenIdle } from '../../../components/utils/slices';
import { overlayMountFor } from '../../../components/utils/top-layer';
import type { PropertyType } from '../types';
import type { CellEditorHandle } from './types';

export const lateEditors = /* @__PURE__ */ onDemand(() => import('./late-editors'));

const warmed = { done: false };

/** Downloads, when the browser is idle, the editors these columns need, so the first click on a cell opens at once. */
export const warmCellEditors = (types: readonly PropertyType[]): void => {
  if (warmed.done || !types.some((type) => type === 'date' || type === 'person')) return;
  warmed.done = true;
  whenIdle(() => void lateEditors.load().catch(() => undefined));
};

/** What was typed before one key, and the key. The last step has no key. */
interface TypedStep {
  text: string;
  key?: KeyboardEvent;
}

const writeText = (field: HTMLInputElement, text: string, from: number, to: number): void => {
  field.setRangeText(text, from, to, 'end');
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

/** Does in the open editor what the person did before it came. */
const replay = (steps: TypedStep[]): void => {
  for (const { text, key } of steps) {
    const field = document.activeElement;

    if (!(field instanceof HTMLInputElement)) return;
    if (text !== '') writeText(field, text, field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length);
    // A script's key does not edit the field, so Backspace is done by hand.
    if (key === undefined || !field.dispatchEvent(new KeyboardEvent('keydown', key)) || key.key !== 'Backspace') continue;
    const end = field.selectionEnd ?? 0;
    const start = field.selectionStart === end ? Math.max(0, end - 1) : field.selectionStart ?? 0;

    if (start < end) writeText(field, '', start, end);
  }
};

/** Out of sight, but focusable. It holds typed, composed and pasted text until the editor comes. */
const makeField = (label: string): HTMLInputElement => {
  const field = document.createElement('input');

  field.type = 'text';
  field.setAttribute('aria-label', label);
  // Without a z-index WebKit restyles every block for a new fixed element. iOS zooms into a field under 16px.
  field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;font-size:16px;opacity:0;pointer-events:none;z-index:0';

  return field;
};

const KEPT_KEYS = new Set(['Enter', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown']);

/**
 * Opens an editor whose code may still be downloading. Until it comes the handle counts as open.
 * A press elsewhere, Escape, a lost cell or a failed download closes it; the next click asks again.
 * @param options.open - opens the editor; its own callbacks take over from there
 */
export const openWhenLoaded = <T>(options: {
  part: OnDemand<T>;
  label: string;
  anchor: HTMLElement;
  open: (code: T) => CellEditorHandle;
  onClose?: () => void;
}): CellEditorHandle => {
  const { part, anchor, open, onClose } = options;

  if (part.loaded !== null) return open(part.loaded);

  const state: { editor: CellEditorHandle | null; waiting: boolean } = { editor: null, waiting: true };
  const steps: TypedStep[] = [];
  // The editors do not focus their field on a touched phone either: it would raise the keyboard.
  const field = isMobileScreen() && !isKeyboardModality() ? null : makeField(options.label);
  const stopWaiting = (): void => {
    state.waiting = false;
    window.removeEventListener('pointerdown', onPointerDown, true);
    field?.remove();
  };
  const giveUp = (): void => {
    if (!state.waiting) return;
    stopWaiting();
    onClose?.();
  };
  /** A press on the same cell puts the focus on the cell, its table or nothing. Only a focus elsewhere is a new place. */
  const hasMovedOn = (): boolean => {
    const focused = document.activeElement;

    return field !== null && focused !== null && focused !== field && !focused.contains(anchor) && !anchor.contains(focused);
  };
  const onPointerDown = (event: Event): void => {
    if (!(event.target instanceof Node && anchor.contains(event.target))) giveUp();
  };

  window.addEventListener('pointerdown', onPointerDown, true);
  if (field !== null) {
    field.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === 'Escape' && field.value === '' && steps.length === 0) {
        event.preventDefault();
        giveUp();

        return;
      }
      if (!KEPT_KEYS.has(event.key) && !(event.key === 'Backspace' && field.value === '')) return;
      event.preventDefault();
      steps.push({ text: field.value, key: event });
      field.value = '';
    });
    overlayMountFor(anchor).append(field);
    field.focus({ preventScroll: true });
  }

  void part.load().then((code) => {
    if (!state.waiting) return;
    if (!anchor.isConnected || hasMovedOn()) {
      giveUp();

      return;
    }
    steps.push({ text: field?.value ?? '' });
    stopWaiting();
    state.editor = open(code);
    replay(steps);
  }, giveUp);

  return {
    get isOpen() {
      return state.editor?.isOpen ?? state.waiting;
    },
    close: () => (state.editor === null ? giveUp() : state.editor.close()),
    cancel: () => (state.editor === null ? giveUp() : state.editor.cancel()),
  };
};
