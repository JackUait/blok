import { openModalDialog } from '../../components/utils/modal-dialog';
import { createPositionTracker } from '../../components/utils/popover/anchored-position';
import { tr } from './i18n';
import type { I18nInstance } from '../../components/utils/tools';

export interface OpenAltPopoverOptions {
  anchor: HTMLElement;
  /** The picture the tag sits on. The field is never wider than it allows. */
  frame?: HTMLElement;
  value: string;
  onSave(next: string): void;
  onCancel(): void;
  i18n?: I18nInstance;
}

/**
 * Incrementing counter minting unique ids for the description paragraph so it
 * can be referenced via `aria-describedby`.
 */
const descriptionIdSeq = { current: 0 };

/**
 * How long (ms) after an outside-pointer dismissal a re-open on the same
 * anchor is ignored. The modal primitive marks the editor subtree `inert`
 * while the popover is open, so in real browsers a pointerdown on the trigger
 * retargets to `body` and dismisses the popover; by the time the paired
 * `click` fires the inert marker is gone, the trigger's handler runs, and the
 * popover would instantly re-open. The guard swallows that bounce.
 */
const REOPEN_GUARD_MS = 200;

/**
 * Timestamps of the last outside-pointer dismissal, keyed by the anchor whose
 * popover was dismissed, so only the dismiss→click bounce on the same trigger
 * is suppressed.
 */
const lastOutsideDismissal = new WeakMap<HTMLElement, number>();

const MAX_WIDTH = 300;
const MIN_WIDTH = 200;
/** Must match the alt tag's inset in image.css. */
const FRAME_INSET = 8;

export function openAltPopover(opts: OpenAltPopoverOptions): () => void {
  const dismissedAt = lastOutsideDismissal.get(opts.anchor);

  if (dismissedAt !== undefined && Date.now() - dismissedAt < REOPEN_GUARD_MS) {
    return () => {};
  }

  const popover = document.createElement('div');
  popover.className = 'blok-image-alt-popover';
  popover.setAttribute('data-role', 'image-alt-popover');

  const description = document.createElement('p');
  descriptionIdSeq.current += 1;
  description.id = `blok-image-alt-popover-description-${descriptionIdSeq.current}`;
  description.className = 'blok-image-alt-popover__description';
  description.textContent = tr(opts.i18n, 'tools.image.altDescription');

  const textarea = document.createElement('textarea');
  textarea.className = 'blok-image-alt-popover__input';
  textarea.setAttribute('data-blok-field', 'text');
  textarea.rows = 2;
  textarea.value = opts.value;
  textarea.placeholder = tr(opts.i18n, 'tools.image.altExample');
  textarea.setAttribute('aria-label', tr(opts.i18n, 'tools.image.altPlaceholder'));
  popover.append(textarea, description);

  const state = { detached: false };

  // The shared modal primitive owns mounting, Top Layer promotion, background
  // `inert`, the focus trap, focus restore, and dismissal wiring. Escape cancels
  // (discards edits); a pointer press outside the popover and its anchor commits
  // (mirrors the field's blur-to-save behaviour). Presses on the anchor itself
  // are treated as inside so re-clicking the trigger does not immediately close.
  const dialogHandle = openModalDialog({
    content: popover,
    role: 'dialog',
    label: tr(opts.i18n, 'tools.image.altEdit'),
    describedBy: description.id,
    initialFocus: () => textarea,
    anchor: opts.anchor,
    onDirectionResync: () => reposition(),
    onDismiss: (reason) => {
      if (reason === 'escape') {
        cancel();
      } else {
        lastOutsideDismissal.set(opts.anchor, Date.now());
        commit();
      }
    },
    // Typed words are kept, as after a press outside.
    onBack: () => commit(),
    onClose: () => {
      tracker.detach();
    },
  });

  // The tracker re-runs reposition on scroll, resize and own size changes.
  const tracker = createPositionTracker(popover, reposition);

  reposition();
  tracker.attach();

  // The primitive focuses the textarea synchronously; place the caret at the end.
  textarea.setSelectionRange(textarea.value.length, textarea.value.length);

  const detach = (): void => {
    if (state.detached) {
      return;
    }
    state.detached = true;
    dialogHandle.close();
  };

  const commit = (): void => {
    if (state.detached) {
      return;
    }
    const next = textarea.value;
    detach();
    opts.onSave(next);
  };

  const cancel = (): void => {
    if (state.detached) {
      return;
    }
    detach();
    opts.onCancel();
  };

  function reposition(): void {
    if (state.detached) {
      return;
    }

    // The field takes the tag's place: same inline-start edge, same bottom edge.
    const tag = opts.anchor.getBoundingClientRect();

    if (opts.frame) {
      const room = opts.frame.getBoundingClientRect().width - 2 * FRAME_INSET;

      popover.style.setProperty('width', `${Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, room))}px`);
    }
    const rtl = getComputedStyle(opts.anchor).direction === 'rtl';

    popover.style.setProperty('position', 'fixed');
    popover.style.setProperty('left', `${rtl ? tag.right - popover.offsetWidth : tag.left}px`);
    popover.style.setProperty('top', `${tag.bottom - popover.offsetHeight}px`);
  }

  textarea.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      commit();
    }
  });

  return detach;
}
