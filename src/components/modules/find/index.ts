/**
 * Find in page: Cmd/Ctrl+F opens Blok's own find bar.
 *
 * Search runs over the page DOM (see text-index.ts), so it sees host text,
 * read-only content and the children of collapsed toggles. Matches are painted with the
 * Custom Highlight API and never wrapped in markup, so finding never edits the
 * document. Replacing does: it edits text nodes the way typing does.
 */
import { Module } from '../../__module';
import type { Block } from '../../block';
import { blockOfHolder, indexIn } from '../../utils/block-structure';
import { blocksBetween } from '../../utils/blocks-between';
import { getUserOS } from '../../utils/browser';
import { hiddenAncestors } from '../blockManager/new-block-placement';
import { syncPortalDirection } from '../../utils/portal-direction';
import { prefersReducedMotion } from '../../utils/reduced-motion';
import type { FindBar } from './find-bar';
import type { Cap, FindMarks, MarkRect, MatchBox, MatchMarks } from './find-marks';
import type { FindPass, PassSide } from './find-pass';
import type * as Kit from './find-kit';
import { clearFindHighlights, paintFindHighlights, sweepFindHighlights } from './find-highlight';
import type { FindOptions } from '../../../shared/text-match';
import { getCaretPositionFromPoint } from '../../utils/caret/navigation';
import type { ReplacePreview } from './replace-preview';
import { editableHostOf, replaceRangeText } from './replace-text';
import { findRanges } from './text-index';
import type { TextPoint } from './text-point';
import { pointOf, startsAtOrAfter } from './text-point';
import { isModKey } from '../../utils/mod-key';

/** The bar code. Shared by every editor on the page; loaded on the first Cmd+F. */
const kit: { loaded: typeof Kit | null; pending: Promise<typeof Kit> | null } = { loaded: null, pending: null };

/** One shared load; a failed one is dropped so the next Cmd+F tries again. */
const loadKit = (): Promise<typeof Kit> => {
  kit.pending ??= import('./find-kit').then((loaded) => {
    kit.loaded = loaded;

    return loaded;
  }, (error: unknown) => {
    kit.pending = null;
    throw error;
  });

  return kit.pending;
};

const EDITOR_SELECTOR = '[data-blok-testid="blok-editor"]';
const editorOf = (node: Node): Element | null =>
  (node instanceof Element ? node : node.parentElement)?.closest(EDITOR_SELECTOR) ?? null;
/**
 * Put the caret at a point on screen, in the editable text there.
 * @param x - client x
 * @param y - client y
 */
const placeCaretAt = (x: number, y: number): void => {
  const point = getCaretPositionFromPoint(x, y);
  const host = point === null ? null : (point.node instanceof Element ? point.node : point.node.parentElement)?.closest<HTMLElement>('[contenteditable]:not([contenteditable="false"])');

  if (point === null || host == null) {
    return;
  }

  host.focus({ preventScroll: true });
  window.getSelection()?.collapse(point.node, point.offset);
};

/**
 * Running animations that move the text of `range`: those on its ancestors.
 * @param range - a match
 */
const animationsAround = (range: Range): Animation[] => {
  const node = range.startContainer;

  if (typeof document.getAnimations !== 'function') {
    return [];
  }

  return document.getAnimations().filter((animation) => {
    const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;

    // A looping animation never finishes; waiting on it would keep the strokes hidden.
    const ends = animation.effect?.getComputedTiming().endTime !== Infinity;

    return animation.playState === 'running' && ends && target !== null && target.contains(node);
  });
};

/**
 * Scroll every sideways scroller around a match (a wide table, a board) so the
 * match shows, innermost first. Each step moves the match for the next one.
 * @param element - the match's element
 * @param rect - the match's first line box
 * @param behavior - smooth, or instant under reduced motion
 */
const revealSideways = (element: Element | null, rect: DOMRect, behavior: ScrollBehavior): void => {
  const scrollers = (node: Element | null): HTMLElement[] => {
    if (node === null || node === document.body) {
      return [];
    }

    const overflow = getComputedStyle(node).overflowX;
    const scrolls = node instanceof HTMLElement && /auto|scroll|overlay/.test(overflow) && node.scrollWidth > node.clientWidth + 1;

    return scrolls ? [node, ...scrollers(node.parentElement)] : scrollers(node.parentElement);
  };

  scrollers(element?.parentElement ?? null).reduce((moved, scroller) => {
    const box = scroller.getBoundingClientRect();
    const left = box.left + scroller.clientLeft + REVEAL_MARGIN;
    const right = box.left + scroller.clientLeft + scroller.clientWidth - REVEAL_MARGIN;
    const matchLeft = rect.left - moved;
    const matchRight = rect.right - moved;
    const tooFar = matchRight > right ? Math.min(matchRight - right, matchLeft - left) : 0;
    const delta = matchLeft < left ? matchLeft - left : tooFar;

    if (delta !== 0) {
      scroller.scrollBy({ left: delta, behavior });
    }

    return moved + delta;
  }, 0);
};

/**
 * Whether a range's box is inside the window.
 * @param range - a caret or a match
 */
const isOnScreen = (range: Range): boolean => {
  const element = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const [rect] = rectsOf(range);
  // A caret in an empty field has no box of its own.
  const box = rect ?? element?.getBoundingClientRect();

  return box !== undefined && box.bottom > 0 && box.top < window.innerHeight;
};

const QUERY_DEBOUNCE_MS = 40;
const DOM_DEBOUNCE_MS = 120;
/** Space kept between a revealed match and the viewport edge (or the find bar). */
const REVEAL_MARGIN = 24;
const PREFILL_MAX_LENGTH = 120;

interface RenderOptions {
  /** Scroll the current match into view. */
  reveal: boolean;
  /** Pass the stroke to the current match, as a step to it does. */
  pulse?: boolean;
  /** The match the reader stepped from, and which way. */
  from?: Range;
  step?: 1 | -1;
  /** Open collapsed toggles hiding the current match. Only for explicit moves: an open is a document edit. */
  expand?: boolean;
}

/** What an open reads from the page, taken at the keystroke: the bar code may load after it. */
interface OpenStart {
  prefill: string | null;
  /** The selection the prefill came from, for the hop. Null for a host input. */
  prefillRange: Range | null;
  /** Where the next search starts; null keeps the current one. */
  position: { anchor: TextPoint | null; fromView: boolean } | null;
  returnFocus: Find['returnFocus'];
}

interface PendingOpen {
  replace: boolean;
  start: OpenStart;
  /**
   * Holds focus while the bar code loads. Being a real field, it takes typing,
   * paste, IME and dead keys natively, and keeps them out of the document.
   */
  field: HTMLInputElement;
  /** The bar waits for an IME composition to end: moving focus would cut it short. */
  composing: boolean;
  loaded: typeof Kit | null;
}

/** What was typed into the stand-in field. It becomes the query. */
interface Typed {
  value: string;
  selection: [number, number];
}

/** Matches further than this from the window get no round ends yet; a scroll draws them. */
const MARK_MARGIN = 400;
/** Round ends drawn at once. Past it, the rest of the screen's matches stay square. */
const MARK_BUDGET = 600;

const toRect = ({ top, left, width, height }: DOMRect): MarkRect => ({ top, left, width, height });

const intersect = (a: MarkRect | null, b: MarkRect): MarkRect => {
  if (a === null) {
    return b;
  }

  const top = Math.max(a.top, b.top);
  const left = Math.max(a.left, b.left);

  return {
    top,
    left,
    width: Math.max(0, Math.min(a.left + a.width, b.left + b.width) - left),
    height: Math.max(0, Math.min(a.top + a.height, b.top + b.height) - top),
  };
};

/** What one block shows of its matches. */
interface MarkHost {
  rtl: boolean;
  clip: MarkRect | null;
}

const rectsOf = (range: Range): DOMRect[] =>
  typeof range.getClientRects === 'function' ? [...range.getClientRects()].filter((rect) => rect.width > 0 || rect.height > 0) : [];

const scrollParentOf = (element: Element): HTMLElement | null => {
  const parent = element.parentElement;

  if (parent === null) {
    return null;
  }

  const isScroller = /(auto|scroll|overlay)/.test(getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight;

  return isScroller ? parent : scrollParentOf(parent);
};

/**
 * @class Find
 * @classdesc The find bar, match painting and replace.
 */
export class Find extends Module {
  /** Every editor listens on `document`; these pick the one a key on <body> belongs to. */
  private static readonly instances = new Set<Find>();
  /** Disabled Find editors still own matches in collapsed toggles. */
  private static readonly allInstances = new Set<Find>();
  private static lastActive: Find | null = null;

  private bar: FindBar | null = null;
  private marks: FindMarks | null = null;
  private pass: FindPass | null = null;
  private layout: typeof Kit.layoutMarks | null = null;
  /** The matches a running pass is crossing. Their resting ends stay soft until it lands. */
  private passing: Range[] = [];
  /** The match a running pass is heading for. */
  private passTo: Range | null = null;
  /** The round ends last drawn, by the match they belong to. */
  private drawn = new Map<Range, MatchMarks>();
  private preview: ReplacePreview | null = null;
  private ranges: Range[] = [];
  private active = -1;
  /** Where the next search starts from: the caret at open, the current match, or the text just replaced. */
  private anchor: TextPoint | null = null;
  /** No anchor yet: start at the first match the reader has not scrolled past. */
  private fromView = false;
  private observer: MutationObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  /** Focus and selection from before the bar opened, given back when it closes on no match. */
  private returnFocus: { element: HTMLElement; range: Range | null } | null = null;
  /** A Cmd+F waiting for the bar code to load. */
  private pending: PendingOpen | null = null;

  /**
   * Whether the find bar is open.
   */
  public get isOpen(): boolean {
    return this.bar?.isOpen === true;
  }

  /**
   * Bind the keyboard shortcuts. Read-only editors get find too, so these are
   * not read-only-mutable listeners.
   */
  public prepare(): void {
    Find.allInstances.add(this);

    if (this.config.find === false) {
      return;
    }

    const { wrapper } = this.Blok.UI.nodes;

    Find.instances.add(this);
    this.listeners.on(document, 'keydown', this.onDocumentKeydown, true);
    this.listeners.on(document, 'keydown', this.onHostFieldKeydown);
    this.listeners.on(wrapper, 'pointerdown', this.markActive, true);
    this.listeners.on(this.Blok.UI.nodes.redactor, 'pointerdown', this.onContentPointerDown, true);
    this.listeners.on(wrapper, 'focusin', this.markActive, true);
    // Scroll does not bubble; capture sees scrollers outside this editor too.
    this.listeners.on(document, 'scroll', this.onPageScroll, { capture: true, passive: true });
    this.listeners.on(window, 'scroll', this.onPageScroll, { passive: true });
    this.listeners.on(window, 'blur', this.onWindowBlur);
  }

  /**
   * Hide the replace controls in read-only mode.
   * @param readOnly - new read-only state
   */
  public toggleReadOnly(readOnly: boolean): void {
    this.bar?.setReadOnly(readOnly);
  }

  /**
   * Open the find bar. The first open loads the bar code; later ones open at once.
   * @param withReplace - also open the replace row
   */
  public open(withReplace = false): Promise<void> {
    if (kit.loaded !== null) {
      this.openWith(kit.loaded, withReplace, this.openStart(), null);

      return Promise.resolve();
    }

    if (this.pending !== null) {
      this.pending.replace ||= withReplace;

      return loadKit().then(() => undefined, () => undefined);
    }

    // Read before the stand-in field takes focus and the selection.
    const start = this.openStart();
    const pending: PendingOpen = { replace: withReplace, start, field: this.standInField(), composing: false, loaded: null };

    this.pending = pending;
    document.body.appendChild(pending.field);
    pending.field.focus({ preventScroll: true });

    return loadKit().then((loaded) => {
      pending.loaded = loaded;
      this.adopt(pending);
    }, (error: unknown) => {
      if (this.pending === pending) {
        this.endPending();
        this.giveFocusBack(pending.start.returnFocus);
      }
      console.error('[Blok] Failed to open find. Reason:', error);
    });
  }

  /**
   * Close the find bar and select a match in this editor, so typing replaces it.
   * When the reader already went back to the text, their caret stays put.
   */
  public close(options: { restoreFocus?: boolean } = {}): void {
    if (this.bar === null || !this.bar.isOpen) {
      return;
    }

    const current = this.ranges[this.active];
    const isInText = options.restoreFocus === false || this.Blok.UI.nodes.redactor.contains(document.activeElement);

    this.bar.close();
    this.stopObserving();
    this.clearPaint();

    const back = this.returnFocus;

    this.returnFocus = null;

    if (isInText) {
      return;
    }

    if (current !== undefined && !current.collapsed && this.ownsRange(current)) {
      editableHostOf(current)?.focus({ preventScroll: true });
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(current);

      return;
    }

    this.giveFocusBack(back);
  }

  private giveFocusBack(back: Find['returnFocus']): void {
    if (back !== null && back.element.isConnected) {
      back.element.focus({ preventScroll: true });

      if (back.range !== null) {
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(back.range);
      }
    }
  }

  /**
   * Move to the next (1) or previous (-1) match.
   * @param step - direction
   */
  public move(step: 1 | -1): void {
    if (this.ranges.length === 0) {
      return;
    }

    const from = this.ranges[this.active];

    this.active = (this.active + step + this.ranges.length) % this.ranges.length;
    this.render({ reveal: true, pulse: true, expand: true, from, step });
  }

  /**
   * Replace the current match, then move on to the next one.
   * @param replacement - the new text
   */
  public replace(replacement: string): void {
    const current = this.ranges[this.active];

    if (this.Blok.ReadOnly.isEnabled || current === undefined) {
      return;
    }

    const host = this.canReplace(current) && this.changes(current, replacement) ? editableHostOf(current) : null;

    if (host === null) {
      this.move(1);

      return;
    }

    this.anchor = pointOf(replaceRangeText(current, replacement), document.body);
    this.notifyInput([host]);
    this.search({ reveal: true, pulse: true, expand: true });
  }

  /**
   * Replace every match, as a single undo step.
   * @param replacement - the new text
   */
  public replaceAll(replacement: string): void {
    const editable = this.ranges.filter((range) => this.canReplace(range) && this.changes(range, replacement));

    if (this.Blok.ReadOnly.isEnabled || editable.length === 0) {
      return;
    }

    const hosts = new Set<HTMLElement>();
    const { BlockManager } = this.Blok;

    BlockManager.beginToolTransaction();
    try {
      // Last to first: an edit never moves a match that is still to come.
      editable.reverse().forEach((range) => {
        const host = editableHostOf(range);

        if (host !== null) {
          hosts.add(host);
          replaceRangeText(range, replacement);
        }
      });
      this.notifyInput([...hosts]);
    } finally {
      BlockManager.endToolTransaction();
    }

    this.search({ reveal: false });
  }

  /**
   * Tear down the bar, the paint and the shortcuts.
   */
  public destroy(): void {
    this.endPending();
    this.stopObserving();
    this.clearPaint();
    this.bar?.destroy();
    this.marks?.destroy();
    this.bar = null;
    this.marks = null;
    this.pass = null;
    this.listeners.removeAll();
    Find.instances.delete(this);
    Find.allInstances.delete(this);

    if (Find.lastActive === this) {
      Find.lastActive = null;
    }
  }

  private readonly onPageScroll = (event: Event): void => {
    if (!this.isOpen || this.ranges.length === 0) {
      return;
    }

    // The page scroll carries the strokes. A scroller inside the page moves the text under them.
    if (event.target !== document && event.target !== window) {
      this.endPass();
    }
    this.drawMarks();
  };

  private standInField(): HTMLInputElement {
    const field = document.createElement('input');

    field.type = 'text';
    field.setAttribute('aria-label', this.Blok.I18n.t('find.placeholder'));
    // Find's own surface: other editors and the key routing treat it as the bar.
    field.setAttribute('data-blok-interface', 'find');
    // Invisible, and pinned in the window so focus never scrolls and IME candidates sit on screen.
    // 16px: iPadOS zooms the page on focus into smaller text.
    Object.assign(field.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '1px',
      height: '1px',
      fontSize: '16px',
      opacity: '0',
      pointerEvents: 'none',
    });

    field.addEventListener('keydown', (event) => {
      // This Escape or Enter ends an IME composition; it is not meant for find.
      if (event.isComposing) {
        return;
      }
      if (event.key === 'Escape' || event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
      }
      if (event.key === 'Escape' && this.pending?.field === field) {
        const back = this.pending.start.returnFocus;

        this.endPending();
        this.giveFocusBack(back);
      }
    });
    field.addEventListener('compositionstart', () => {
      if (this.pending?.field === field) {
        this.pending.composing = true;
      }
    });
    field.addEventListener('compositionend', () => {
      if (this.pending?.field === field) {
        this.pending.composing = false;
        this.adopt(this.pending);
      }
    });
    // Focus went elsewhere: the reader moved on. A blur from switching apps
    // is not that: the open completes and the bar takes the text.
    field.addEventListener('blur', () => {
      if (this.pending?.field === field && document.hasFocus()) {
        this.endPending();
      }
    });

    return field;
  }

  /** Open the bar with what the stand-in field holds, once the code is here and no composition runs. */
  private adopt(pending: PendingOpen): void {
    if (this.pending !== pending || pending.loaded === null || pending.composing) {
      return;
    }

    const { field } = pending;
    const typed: Typed | null = field.value === ''
      ? null
      : { value: field.value, selection: [field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length] };

    this.endPending();
    this.openWith(pending.loaded, pending.replace, pending.start, typed);
  }

  /** Drop a pending open and its stand-in field. Focus is left where it is. */
  private endPending(): void {
    const pending = this.pending;

    this.pending = null;
    pending?.field.remove();
  }

  private readonly markActive = (): void => {
    Find.lastActive = this;
  };

  /**
   * A click back in the text ends the search. On the replace preview (an inert
   * copy over a matched block) the browser has already hit the copy, which
   * closing removes, so the caret is put at the click point in the real text.
   */
  private readonly onContentPointerDown = (event: Event): void => {
    if (!this.isOpen || !(event instanceof PointerEvent)) {
      return;
    }

    const onPreview = event.target instanceof Element && kit.loaded?.isInPreviewedBlock(event.target) === true;

    this.close({ restoreFocus: false });

    if (!onPreview) {
      return;
    }

    // Also stops the mousedown, whose caret would go to the removed copy.
    event.preventDefault();
    placeCaretAt(event.clientX, event.clientY);
  };

  /**
   * Keys typed in an iframe never reach the page, so Cmd/Ctrl+F there opens
   * the browser's find. Once a click inside an embed has landed, give focus back.
   * The frame's own keyboard controls are the cost.
   */
  private readonly onWindowBlur = (): void => {
    // Wait for the pointer to come back to the page. A blur while a button in the
    // frame is still pressed cancels its click (Google Drive's "Open in new tab").
    this.listeners.on(document, 'pointermove', this.onPointerBackOnPage, true);
  };

  private readonly onPointerBackOnPage = (): void => {
    this.listeners.off(document, 'pointermove', this.onPointerBackOnPage, true);

    const active = document.activeElement;

    if (this.isDestroyed || !(active instanceof HTMLIFrameElement) || !this.Blok.UI.nodes.wrapper.contains(active)) {
      return;
    }

    Find.lastActive = this;
    active.blur();
  };

  private readonly onDocumentKeydown = (event: Event): void => {
    if (!(event instanceof KeyboardEvent) || this.isDestroyed || !this.ownsKeyTarget(event.target, false)) {
      return;
    }

    this.handleShortcut(event);
  };

  /** Bubble phase, so a host field that handles the shortcut itself keeps it. */
  private readonly onHostFieldKeydown = (event: Event): void => {
    if (!(event instanceof KeyboardEvent) || this.isDestroyed || event.defaultPrevented || !this.ownsKeyTarget(event.target, true)) {
      return;
    }

    this.handleShortcut(event);
  };

  private handleShortcut(event: KeyboardEvent): void {
    const isMac = getUserOS().mac;
    const isFind = isModKey(event) && !event.altKey && !event.shiftKey && event.code === 'KeyF';
    const isReplace = isMac
      ? event.metaKey && event.altKey && event.code === 'KeyF'
      : event.ctrlKey && !event.altKey && !event.shiftKey && event.code === 'KeyH';

    if (isFind || isReplace) {
      event.preventDefault();
      event.stopPropagation();
      void this.open(isReplace);

      return;
    }

    if (!this.isOpen) {
      return;
    }

    const isNext = (isModKey(event) && !event.altKey && event.code === 'KeyG') || event.key === 'F3';

    if (isNext) {
      event.preventDefault();
      this.move(event.shiftKey ? -1 : 1);
    }
  }

  /**
   * Whether a shortcut aimed at `target` is this editor's. A key inside another
   * editor is never ours; a key on <body> or in a host page's own field goes to
   * the editor used last.
   * @param target - the keydown target
   * @param inHostField - true for the bubble-phase pass, which only takes host fields
   */
  private ownsKeyTarget(target: EventTarget | null, inHostField: boolean): boolean {
    const { wrapper } = this.Blok.UI.nodes;

    // A modal over the editor inerts it; its keys belong to the modal.
    if (wrapper.closest('[inert]') !== null) {
      return false;
    }

    const isInBar =target instanceof Node && (this.bar?.element.contains(target) === true || this.pending?.field === target);

    if (isInBar) {
      return !inHostField;
    }

    if (target instanceof Node) {
      const editor = editorOf(target);

      if (editor !== null) {
        return !inHostField && editor === wrapper;
      }

      if (wrapper.contains(target)) {
        return !inHostField;
      }
    }

    const isHostField = target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null;

    if (isHostField !== inHostField) {
      return false;
    }

    return Find.instances.size < 2 || Find.keyOwner() === this;
  }

  /**
   * The editor that takes a shortcut pressed outside every editor: the one
   * used last while it is on screen, else the first on screen. Every
   * instance asks this, so exactly one claims the key.
   */
  private static keyOwner(): Find | null {
    const onScreen = (find: Find): boolean => find.Blok.UI.nodes.wrapper.getClientRects().length > 0;
    const last = Find.lastActive;

    if (last !== null && onScreen(last)) {
      return last;
    }

    const shown = [...Find.instances]
      .filter(onScreen)
      .sort((a, b) => a.Blok.UI.nodes.wrapper.compareDocumentPosition(b.Blok.UI.nodes.wrapper) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);

    return shown[0] ?? last;
  }

  /** Read everything an open needs from the page now, before any await. */
  private openStart(): OpenStart {
    const wasOpen = this.bar?.isOpen === true;
    const prefill = this.selectedTextForPrefill();
    const start: OpenStart = {
      prefill,
      // Before bar.open() takes focus and the search reveal scrolls.
      prefillRange: prefill === null ? null : this.prefillRange(),
      position: null,
      returnFocus: wasOpen ? null : this.focusToReturn(),
    };

    if (!wasOpen || prefill !== null) {
      const caret = this.caretRange();
      // A caret the reader scrolled away from is not where they are reading.
      const shown = caret !== null && isOnScreen(caret);

      start.position = { anchor: shown ? pointOf(caret, document.body) : null, fromView: !shown };
    }

    return start;
  }

  /**
   * @param loaded - the bar code
   * @param withReplace - also open the replace row
   * @param start - what the page held at the keystroke
   * @param typed - text typed while the bar code loaded; it wins over the prefill
   */
  private openWith(loaded: typeof Kit, withReplace: boolean, start: OpenStart, typed: Typed | null): void {
    const bar = this.ensureBar(loaded);
    const wasOpen = bar.isOpen;
    const query = typed?.value ?? start.prefill;
    const hop = typed === null && start.prefill !== null && start.prefillRange !== null
      ? loaded.hopSourceFromRange(start.prefillRange, start.prefill)
      : null;

    if (start.position !== null) {
      this.anchor = start.position.anchor;
      this.fromView = start.position.fromView;
    }

    if (!wasOpen) {
      this.returnFocus = start.returnFocus;
      this.startObserving(loaded);
    }

    syncPortalDirection(bar.element, { source: this.Blok.UI.nodes.wrapper });
    bar.open({
      query: query ?? undefined,
      replace: withReplace,
      readOnly: this.Blok.ReadOnly.isEnabled,
      hop,
      selection: typed?.selection,
    });

    // Search now, not after the typing debounce: until then the bar would show "No results".
    if (bar.query !== '' && (!wasOpen || query !== null)) {
      this.cancelSearch();
      this.search({ reveal: true });
    }
  }

  private ensureBar(loaded: typeof Kit): FindBar {
    if (this.bar !== null) {
      return this.bar;
    }

    const { wrapper } = this.Blok.UI.nodes;
    const { I18n } = this.Blok;

    const hostConfig = typeof this.config.find === 'object' ? this.config.find : {};

    this.bar = new loaded.FindBar({
      t: (key, vars) => I18n.t(key, vars),
      locale: () => I18n.getLocale(),
      isMac: getUserOS().mac,
      placement: hostConfig.placement,
      offset: hostConfig.offset,
      callbacks: {
        onQueryChange: () => this.scheduleSearch(QUERY_DEBOUNCE_MS, { reveal: true }, true),
        onOptionsChange: () => this.search({ reveal: true }),
        onNext: () => this.move(1),
        onPrevious: () => this.move(-1),
        onClose: () => this.close(),
        onReplace: (replacement) => this.replace(replacement),
        onReplaceAll: (replacement) => this.replaceAll(replacement),
        onReplaceChange: () => {
          if (this.bar?.isOpen === true) {
            this.showPreview();
            this.render({ reveal: false });
          }
        },
      },
    });
    this.bar.setReadOnly(this.Blok.ReadOnly.isEnabled);
    // On <body>, like the browser's own find bar: fixed to the window, not the editor.
    // The scope attribute brings Blok's preflight reset and tokens along.
    this.bar.element.setAttribute('data-blok-interface', 'find');
    document.body.appendChild(this.bar.element);
    this.marks = new loaded.FindMarks(document.documentElement, wrapper);
    this.layout = loaded.layoutMarks;
    this.pass = new loaded.FindPass((sweep, caps) => {
      sweepFindHighlights(this, sweep);
      this.marks?.drawSweep(caps);
    }, () => {
      this.passing = [];
      this.passTo = null;
      this.drawMarks();
    });
    this.preview = new loaded.ReplacePreview(this.Blok.UI.nodes.redactor);

    return this.bar;
  }

  private ownsRange(range: Range): boolean {
    const { wrapper, redactor } = this.Blok.UI.nodes;

    return redactor.contains(range.commonAncestorContainer) &&
      editorOf(range.startContainer) === wrapper &&
      editorOf(range.endContainer) === wrapper;
  }

  /** In this editor's editable text. Host text, read-only content and other editors are not. */
  private canReplace(range: Range): boolean {
    return this.ownsRange(range) && editableHostOf(range) !== null;
  }

  /**
   * Whether replacing `range` would change its text. Case counts: "cat" to
   * "Cat" is an edit.
   * @param range - a match
   * @param replacement - the new text; defaults to what the replace field holds
   */
  private changes(range: Range, replacement = this.bar?.replacement ?? null): boolean {
    return replacement === null || range.toString() !== replacement;
  }

  /** Host page text: outside every editor and outside the bar. */
  private isHostNode(node: Node): boolean {
    return editorOf(node) === null && this.bar?.element.contains(node) !== true;
  }

  /** A selection Find may start from: in this editor or in the host page, never in another editor. */
  private takesRange(range: Range): boolean {
    return this.ownsRange(range) || (this.isHostNode(range.startContainer) && this.isHostNode(range.endContainer));
  }

  /**
   * The selected text, when it is a short single-line selection in this editor or the host page.
   */
  private selectedTextForPrefill(): string | null {
    const field = document.activeElement;
    const selection = window.getSelection();
    // An input's selected text is not part of the document selection.
    const isHostTextField = (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && this.isHostNode(field);

    if (!isHostTextField && (selection === null || selection.rangeCount === 0 || selection.isCollapsed || !this.takesRange(selection.getRangeAt(0)))) {
      return null;
    }

    const text = (isHostTextField
      ? field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)
      : selection?.toString() ?? '').trim();

    if (text === '' || text.length > PREFILL_MAX_LENGTH || /[\n\r]/.test(text)) {
      return null;
    }

    return text;
  }

  /** The selection the prefilled word came from. A host input's selection has no range to measure. */
  private prefillRange(): Range | null {
    const field = document.activeElement;
    const selection = window.getSelection();

    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || selection === null || selection.rangeCount === 0) {
      return null;
    }

    return selection.getRangeAt(0).cloneRange();
  }

  private caretRange(): Range | null {
    const selection = window.getSelection();

    if (selection === null || selection.rangeCount === 0) {
      return null;
    }

    const range = selection.getRangeAt(0).cloneRange();

    range.collapse(true);

    return this.takesRange(range) ? range : null;
  }

  private focusToReturn(): Find['returnFocus'] {
    const element = document.activeElement;
    const selection = window.getSelection();

    if (!(element instanceof HTMLElement) || element === document.body || this.bar?.element.contains(element) === true) {
      return null;
    }

    return {
      element,
      range: selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null,
    };
  }

  private startObserving(loaded: typeof Kit): void {
    this.observer = new MutationObserver((records) => {
      const isOwnMutation = (record: MutationRecord): boolean => {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;

        return loaded.isPreviewMutation(record) || (target?.closest('[data-blok-interface="find"]') ?? null) !== null;
      };

      if (!records.every(isOwnMutation)) {
        this.scheduleSearch(DOM_DEBOUNCE_MS, { reveal: false }, false);
      }
    });
    this.observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(() => this.render({ reveal: false }));
      this.resizeObserver.observe(document.body);
    }
  }

  private stopObserving(): void {
    this.observer?.disconnect();
    this.resizeObserver?.disconnect();
    this.observer = null;
    this.resizeObserver = null;
    this.cancelSearch();
  }

  private cancelSearch(): void {
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
  }

  /**
   * Search after `delay`.
   * @param delay - wait in ms
   * @param options - render options
   * @param restart - push a pending search back. Query typing does; document
   * changes do not, or a peer typing without pause would stall the search.
   */
  private scheduleSearch(delay: number, options: RenderOptions, restart: boolean): void {
    if (this.searchTimer !== null && !restart) {
      return;
    }

    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer);
    }

    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      this.search(options);
    }, delay);
  }

  /**
   * Run the query again and keep the current match where the reader is.
   * @param options - render options
   * @param options.reveal - scroll to the current match
   * @param options.pulse - play the arrival animation
   */
  private search(options: RenderOptions): void {
    if (this.bar === null || !this.bar.isOpen) {
      return;
    }

    const anchor = this.anchor;
    const findOptions: FindOptions = this.bar.options;

    // A search hands back new ranges. The ones under a running pass keep their old selves, so the pass can go on.
    const same = (a: Range, b: Range): boolean =>
      a.compareBoundaryPoints(Range.START_TO_START, b) === 0 && a.compareBoundaryPoints(Range.END_TO_END, b) === 0;
    const crossed = [...this.passing, ...(this.passTo === null ? [] : [this.passTo])];

    this.ranges = findRanges(document.body, this.bar.query, findOptions)
      .map((range) => crossed.find((old) => old.startContainer.isConnected && same(old, range)) ?? range);

    // Before any match is asked where it is: the preview hides the real text, and stands in for it.
    this.showPreview();

    const unread = this.fromView ? this.ranges.filter((range) => rectsOf(this.onScreen(range)).some((rect) => rect.bottom > 0)) : [];
    // Nothing left below the reader: wrap to the top, as Enter on the last match does.
    const fromView = unread.length > 0 ? unread : this.ranges;
    const after = anchor === null ? fromView : this.ranges.filter((range) => startsAtOrAfter(range, anchor, document.body));
    // While typing, prefer a match the reader can see; hidden ones are one Enter away.
    const next = (options.expand === true ? undefined : after.find((range) => !this.isHidden(range))) ?? after[0] ?? this.ranges[0];

    this.active = next === undefined ? -1 : this.ranges.indexOf(next);
    this.render(options);
  }

  /**
   * Show the replacement in the text while one is typed. Not in render(): the
   * preview resizes the redactor, and a resize renders again.
   */
  private showPreview(): void {
    const bar = this.bar;
    const replacement = bar?.replacement ?? null;

    if (bar === null || this.Blok.ReadOnly.isEnabled || replacement === null) {
      this.preview?.clear();

      return;
    }

    this.preview?.show(this.ranges.filter((range) => this.ownsRange(range)), bar.query, bar.options, replacement);
  }

  /**
   * Where a match is on screen: in the preview while one is shown.
   * @param range - a real match
   */
  private onScreen(range: Range): Range {
    return this.preview?.rangeFor(range) ?? range;
  }

  private render(options: RenderOptions): void {
    const current = this.ranges[this.active] ?? null;

    // A page that changes while the stroke passes (a header reacting to the scroll) renders again. That must not cut the pass short.
    const keepsPass = options.pulse !== true && this.passing.length > 0 && current === this.passTo
      && this.passing.every((range) => this.ranges.includes(range));

    if (!keepsPass) {
      this.endPass();
    }

    if (current !== null) {
      this.anchor = pointOf(current, document.body);
      this.fromView = false;
    }

    if (current !== null && options.expand === true) {
      this.reveal(current);
    }

    // A previewed match is drawn by its preview: the stroke is on the new word there.
    const isPreviewed = (range: Range): boolean => this.preview?.shows(range) === true;

    paintFindHighlights(this, this.ranges.filter((range) => !isPreviewed(range)), current === null || isPreviewed(current) ? null : current, keepsPass);
    this.preview?.setCurrent(current, options.pulse === true ? { from: options.from, step: options.step ?? 1 } : undefined);
    const editable = this.ranges.filter((range) => this.canReplace(range));

    this.bar?.setResults({
      current: this.active,
      total: this.ranges.length,
      replaceable: editable.filter((range) => this.changes(range)).length,
      currentReplaceable: current !== null && this.canReplace(current) && this.changes(current),
      unchanged: editable.length > 0 && editable.every((range) => !this.changes(range)),
      currentUnchanged: current !== null && this.canReplace(current) && !this.changes(current),
    });

    if (current === null) {
      this.drawMarks();

      return;
    }

    if (options.reveal) {
      this.scrollIntoView(this.onScreen(current));
    }
    const moving = animationsAround(this.onScreen(current));

    if (moving.length === 0) {
      this.drawMarks();
      this.startPass(options);

      return;
    }

    // A tab just opened animates its rows in: measured now, the strokes would stay where the rows started.
    this.marks?.hide();
    void Promise.all(moving.map((animation) => animation.finished.catch(() => undefined))).then(() => {
      if (this.isOpen && this.ranges[this.active] === current) {
        this.drawMarks();
      }
    });
  }

  /**
   * Draw the round ends and seams of the matches in and near the window.
   */
  private drawMarks(): void {
    const { marks, layout } = this;

    if (marks === null || layout === null) {
      return;
    }

    const current = this.ranges[this.active];
    const hosts = new Map<Element, MarkHost | null>();
    const clips = new Map<Element, MarkRect | null>();
    const view = { top: -MARK_MARGIN, bottom: window.innerHeight + MARK_MARGIN };
    const isNear = (rect: { top: number; height: number }): boolean => rect.top + rect.height >= view.top && rect.top <= view.bottom;
    const clipOf = (element: Element | null): MarkRect | null => {
      if (element === null || element === document.documentElement || element === document.body) {
        return null;
      }

      const known = clips.get(element);

      if (known !== undefined) {
        return known;
      }

      const outer = clipOf(element.parentElement);
      const style = getComputedStyle(element);
      const isScroller = [style.overflowX, style.overflowY].some((value) => value !== '' && value !== 'visible');
      const clip = isScroller ? intersect(outer, toRect(element.getBoundingClientRect())) : outer;

      clips.set(element, clip);

      return clip;
    };
    const { blocks } = this.Blok.BlockManager;
    const near = blocksBetween(blocks, view.top, view.bottom);
    const hostOf = (range: Range): MarkHost | null => {
      const node = range.startContainer;
      const element = node instanceof Element ? node : node.parentElement;
      const host = element?.closest('[data-blok-element]') ?? element;

      if (host == null) {
        return { rtl: false, clip: null };
      }

      const known = hosts.get(host);

      if (known !== undefined) {
        return known;
      }

      const block = blockOfHolder(host);
      const index = block === undefined ? -1 : indexIn(blocks, block);

      // A match outside this editor's blocks says where it is by itself.
      if (index !== -1 && (index < near.from || index >= near.to)) {
        hosts.set(host, null);

        return null;
      }

      const box = host.getBoundingClientRect();
      // A block with no box of its own (display: contents) says nothing about where its text is.
      const isOff = (box.width > 0 || box.height > 0) && !isNear(box);
      const measured = isOff ? null : { rtl: getComputedStyle(host).direction === 'rtl', clip: clipOf(element ?? null) };

      hosts.set(host, measured);

      return measured;
    };
    const boxes: MatchBox[] = [];
    const shown: Range[] = [];

    this.ranges.filter((range) => this.preview?.shows(range) !== true).every((range) => {
      const host = hostOf(range);
      const rects = host === null ? [] : rectsOf(range).map(toRect);

      if (host !== null && rects.some(isNear)) {
        boxes.push({ rects, rtl: host.rtl, clip: host.clip, current: range === current && !this.passing.includes(range) });
        shown.push(range);
      }

      return boxes.length < MARK_BUDGET;
    });

    const laid = layout(boxes);

    this.drawn = new Map(shown.map((range, index) => [range, laid[index]]));
    marks.draw(laid);
  }

  private endPass(): void {
    this.pass?.stop();
    this.passing = [];
    this.passTo = null;
  }

  /**
   * Pass the solid stroke from the match the reader left to the one they reached.
   * @param options - the render that moved
   */
  private startPass(options: RenderOptions): void {
    const current = this.ranges[this.active];

    if (this.pass === null || options.pulse !== true || current === undefined || prefersReducedMotion()) {
      return;
    }

    // Only a match with drawn ends: a previewed one passes its stroke in its preview.
    const sideOf = (range: Range | undefined): PassSide | null => {
      const ends = range === undefined ? undefined : this.drawn.get(range);

      return range === undefined || ends === undefined ? null : { range, start: ends.start, end: ends.end };
    };
    const soft = (cap: Cap | null): Cap | null => cap === null ? null : { ...cap, solid: false };
    const to = sideOf(current);

    this.passing = this.pass.run(options.from === current ? null : sideOf(options.from), to, options.step ?? 1);

    if (this.passing.length === 0) {
      return;
    }

    this.passTo = current;

    // The crossed matches rest soft under the moving stroke. Their places have not changed, so no measuring.
    this.marks?.draw([...this.drawn].map(([range, ends]) => this.passing.includes(range)
      ? { ...ends, start: soft(ends.start), end: soft(ends.end) }
      : ends));
  }

  /**
   * The ancestors hiding the block that holds `range`. See {@link hiddenAncestors}.
   * @param range - a match
   */
  private collapsedAncestors(range: Range): Block[] {
    const editor = editorOf(range.startContainer);
    const owner = Array.from(Find.allInstances).find((instance) => instance.Blok.UI.nodes.wrapper === editor);
    const BlockManager = owner?.Blok.BlockManager;
    const block = BlockManager?.getBlockByChildNode(range.startContainer);

    if (BlockManager === undefined || block === undefined) {
      return [];
    }

    return hiddenAncestors(block, (id) => BlockManager.getBlockById(id));
  }

  private blockOf(range: Range): Block | undefined {
    const editor = editorOf(range.startContainer);
    const owner = Array.from(Find.allInstances).find((instance) => instance.Blok.UI.nodes.wrapper === editor);

    return owner?.Blok.BlockManager.getBlockByChildNode(range.startContainer);
  }

  private isHidden(range: Range): boolean {
    return this.collapsedAncestors(range).length > 0 || !this.isShown(range);
  }

  /**
   * Whether the match's text is rendered. Read on the preview copy while one is
   * shown: the preview hides the real text it stands in for.
   * @param range - a match
   */
  private isShown(range: Range): boolean {
    const node = this.onScreen(range).startContainer;
    const element = node instanceof Element ? node : node.parentElement;

    return element === null || typeof element.checkVisibility !== 'function' || element.checkVisibility({ visibilityProperty: true });
  }

  /**
   * Show a match the reader stepped to: switch the host tabs around it, open
   * the blocks hiding it, then ask its own block (a code block behind its
   * preview) to show it. Outermost first, so each step sees a laid-out parent.
   * @param range - the current match
   */
  private reveal(range: Range): void {
    const node = range.startContainer;
    const panelsAround = (element: Element | null | undefined): Element[] => {
      const panel = element?.closest('[role="tabpanel"]');

      return panel == null ? [] : [...panelsAround(panel.parentElement), panel];
    };

    panelsAround(node instanceof Element ? node : node.parentElement)
      .filter((panel) => panel.id !== '' && typeof panel.checkVisibility === 'function' && !panel.checkVisibility())
      .forEach((panel) => {
        const tab = [...document.querySelectorAll('[role="tab"][aria-controls]')].find((candidate) => candidate.getAttribute('aria-controls') === panel.id);

        if (tab instanceof HTMLElement) {
          tab.click();
        }
      });

    this.collapsedAncestors(range).reverse().forEach((parent) => parent.call('expand'));

    if (!this.isShown(range)) {
      this.blockOf(range)?.call('expand');
    }
  }

  private scrollIntoView(range: Range): void {
    const [rect] = rectsOf(range);

    if (rect === undefined) {
      return;
    }

    const element = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const scrollStart = element?.closest(EDITOR_SELECTOR) ?? element ?? this.Blok.UI.nodes.wrapper;
    const parent = scrollParentOf(scrollStart);
    const view = parent?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    const behavior: ScrollBehavior = prefersReducedMotion() ? 'instant' : 'smooth';

    revealSideways(element, rect, behavior);

    const bar = this.barOver(rect);
    const isCovered = bar !== null && rect.bottom > bar.top && rect.top < bar.bottom;
    const isVisible = !isCovered &&
      rect.top >= Math.max(view.top, 0) + REVEAL_MARGIN &&
      rect.bottom <= Math.min(view.bottom, window.innerHeight) - REVEAL_MARGIN;

    if (isVisible) {
      return;
    }

    if (parent !== null && element !== null && (view.top < 0 || view.bottom > window.innerHeight)) {
      element.scrollIntoView({ block: 'center', behavior });

      return;
    }

    const preferred = view.top + (view.bottom - view.top) * 0.4;
    const collides = bar !== null && preferred + rect.height > bar.top - REVEAL_MARGIN && preferred < bar.bottom + REVEAL_MARGIN;
    const belowBar = bar === null ? preferred : bar.bottom + REVEAL_MARGIN;
    const fitsBelow = belowBar + rect.height <= view.bottom - REVEAL_MARGIN;
    const aboveBar = bar === null ? preferred : bar.top - REVEAL_MARGIN - rect.height;
    const clearOfBar = fitsBelow ? belowBar : aboveBar;
    const target = collides ? clearOfBar : preferred;

    (parent ?? window).scrollBy({ top: rect.top - target, behavior });
  }

  /**
   * The find bar's box when it shares columns with `rect`, else null. The bar
   * is fixed to the window, so it stays put while the page scrolls under it.
   * @param rect - the match's box
   */
  private barOver(rect: DOMRect): DOMRect | null {
    const box = this.bar?.element.getBoundingClientRect();

    if (box === undefined || box.height === 0 || rect.right < box.left || rect.left > box.right) {
      return null;
    }

    return box;
  }

  /**
   * Tell the edited hosts their text changed, as typing would: tools that
   * derive state from `input` (code highlighting, empty markers) catch up.
   * @param hosts - editable hosts that were edited
   */
  private notifyInput(hosts: HTMLElement[]): void {
    hosts.forEach((host) => {
      // Not bubbling: the editor's own input handlers read the caret, which is in the find field.
      host.dispatchEvent(new InputEvent('input', { bubbles: false, inputType: 'insertReplacementText' }));
    });
  }

  private clearPaint(): void {
    this.preview?.clear();
    this.endPass();
    clearFindHighlights(this);
    this.marks?.hide();
    this.drawn.clear();
    this.ranges = [];
    this.active = -1;
  }
}
