import { DATA_ATTR } from '../../constants/data-attributes';
import { Dom } from '../../dom';
import { lastPointerPress, type PointerPress } from '../last-pointer-press';
import { showWithSheets } from '../lazy-styles';
import { openLayer, type OpenLayer } from '../open-layers';
import { SheetDrag } from '../sheet-drag';
import { twMerge } from '../tw';
import { visibleArea, watchVisibleArea } from '../visible-area';

import { css } from './popover.const';

export interface SheetFormOptions {
  /** The root of the menu. */
  popover: HTMLElement;
  /** Its card, which becomes the sheet. */
  container: HTMLElement;
  /** There is more to see than a half sheet shows. */
  canGrow: () => boolean;
  /** A tap beside the sheet, or a pull down. */
  onClose: () => void;
  /** Where the sheet was opened from: it leads to the editor. */
  from: () => Array<Element | null | undefined>;
}

/** Longer than the slide out, which popover-sheet.css times. */
export const SHEET_EXIT_TIMEOUT = 700;

/** What makes a menu a sheet on a phone: the dark layer, the handle, the pull and the fit over a keyboard. */
export class SheetForm {
  public readonly overlay: HTMLElement;

  /** The handle and what a menu adds under it: the grip of the sheet. */
  public readonly head: HTMLElement;

  private readonly options: SheetFormOptions;
  private readonly drag: SheetDrag;
  private stopFitting: (() => void) | null = null;
  private stopSettling: (() => void) | null = null;

  /** The open sheet, and the pages inside it, for a host that closes them with Back. */
  private layer: OpenLayer | null = null;
  private pageLayers: OpenLayer[] = [];
  private pages: { count: number; goBack: () => void } = { count: 0, goBack: () => undefined };

  /** The press that opened the sheet, when its click was still to come. */
  private openingPress: PointerPress | null = null;

  /** Puts a sheet that still moves back at the end of its way. */
  private endSettling: (() => void) | null = null;

  constructor(options: SheetFormOptions) {
    const { popover, container } = options;

    this.options = options;
    this.overlay = Dom.make('div', [css.popoverOverlay], {
      [DATA_ATTR.popoverOverlay]: '',
      [DATA_ATTR.overlayHidden]: '',
      'data-blok-testid': 'popover-overlay',
    });
    this.overlay.addEventListener('click', options.onClose);
    popover.insertBefore(this.overlay, popover.firstChild);
    popover.addEventListener('click', this.onClick, true);
    popover.setAttribute(DATA_ATTR.popoverSheet, '');
    showWithSheets(popover, ['phone-sheet']);

    this.head = Dom.make('div', [], { [DATA_ATTR.popoverSheetHead]: '' });
    this.head.append(Dom.make('div', [], {
      'aria-hidden': 'true',
      'data-blok-testid': 'popover-sheet-handle',
      [DATA_ATTR.popoverSheetHandle]: '',
    }));
    container.prepend(this.head);

    this.drag = new SheetDrag({
      sheet: container,
      head: this.head,
      onGrab: () => this.endSettling?.(),
      isFull: () => popover.getAttribute(DATA_ATTR.popoverSheet) === 'full',
      canGrow: options.canGrow,
      setFull: (full) => this.setFull(full),
      onMove: this.follow,
      onClose: () => {
        // Without the mark the sheet slides on from the finger.
        popover.removeAttribute(DATA_ATTR.popoverSheetPulled);
        options.onClose();
      },
      onSettle: this.settle,
    });
  }

  /** Call before the menu shows. */
  public showOverlay(): void {
    const { target, press } = lastPointerPress;

    this.openingPress = press?.click === null && !this.options.popover.contains(target) ? press : null;
    this.overlay.removeAttribute(DATA_ATTR.overlayHidden);
    this.overlay.className = twMerge(css.popoverOverlay, 'fixed inset-0 block visible z-3');
  }

  /**
   * Call after the menu shows: its own open styles come first.
   * @param on - for a sheet that is a page of another one: that sheet, and the way back to it
   */
  public open(on?: { sheet: SheetForm; goBack: () => void }): void {
    this.fit();
    this.stopFitting?.();
    this.stopFitting = watchVisibleArea(this.fit);
    this.options.container.className = twMerge(
      css.popoverContainer,
      css.popoverContainerMobile,
      css.popoverContainerOpened,
      // Above the overlay.
      'z-4'
    );
    this.layer ??= openLayer({
      kind: 'sheet',
      coversWindow: false,
      element: this.options.popover,
      from: [...this.options.from(), document.activeElement, lastPointerPress.target],
      under: on?.sheet.layer ?? undefined,
      close: on?.goBack ?? this.options.onClose,
    });
    this.tellPages();
  }

  /**
   * @param count - how many pages lie under the one that shows
   * @param goBack - leaves the page that shows
   */
  public setPages(count: number, goBack: () => void): void {
    this.pages = { count, goBack };
    this.tellPages();
  }

  private tellPages(): void {
    const { layer, pageLayers } = this;

    if (layer === null) {
      return;
    }
    pageLayers.splice(this.pages.count).reverse().forEach((page) => page.end());
    while (pageLayers.length < this.pages.count) {
      pageLayers.push(openLayer({
        kind: 'sheet',
        coversWindow: false,
        element: this.options.popover,
        from: [],
        under: pageLayers[pageLayers.length - 1] ?? layer,
        close: () => this.pages.goBack(),
      }));
    }
  }

  public close(): void {
    this.layer?.end();
    this.layer = null;
    this.pageLayers = [];
    this.stopFitting?.();
    this.stopFitting = null;
  }

  /** The sheet has left the window: it is a closed card again. */
  public reset(): void {
    this.overlay.setAttribute(DATA_ATTR.overlayHidden, '');
    this.overlay.className = css.popoverOverlay;
    this.options.container.className = twMerge(css.popoverContainer, css.popoverContainerMobile);
    this.setFull(false);
    this.letGo();
  }

  public setFull(full: boolean): void {
    this.options.popover.setAttribute(DATA_ATTR.popoverSheet, full ? 'full' : '');
  }

  public destroy(): void {
    this.stopSettling?.();
    this.drag.destroy();
    this.close();
    this.overlay.removeEventListener('click', this.options.onClose);
    this.options.popover.removeEventListener('click', this.onClick, true);
  }

  /**
   * A control that opens the sheet before its click, such as the grip of a table row, has that click land here.
   * Any other click goes through, also one with no press before it: a screen reader or a switch may send only that.
   */
  private readonly onClick = (event: MouseEvent): void => {
    if (this.openingPress?.click === event) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  /** Hands the visible part of the window to the stylesheet. */
  private readonly fit = (): void => {
    const { height, covered } = visibleArea();
    const { style } = this.options.container;

    style.setProperty('--_blok-sheet-space', `${height}px`);
    style.setProperty('--_blok-sheet-covered', `${covered}px`);
  };

  /** Puts the sheet under the finger. */
  private readonly follow = (offset: number): void => {
    this.stopSettling?.();
    this.options.popover.setAttribute(DATA_ATTR.popoverSheetPulled, '');
    this.options.container.style.setProperty('--_blok-sheet-pull', `translateY(${offset}px)`);
  };

  private readonly settle = (offset: number, full: boolean): void => {
    const { popover, container } = this.options;
    const done = (event?: TransitionEvent): void => {
      if (event !== undefined && event.target !== container) {
        return;
      }
      this.stopSettling?.();
      // The height and the transform go together: the sheet stays where it is, so nothing may slide.
      popover.setAttribute(DATA_ATTR.popoverSheetPulled, '');
      this.setFull(full);
      container.style.removeProperty('--_blok-sheet-pull');
      // The browser must see the new place before the mark goes, or it slides there.
      container.getBoundingClientRect();
      popover.removeAttribute(DATA_ATTR.popoverSheetPulled);
    };

    popover.removeAttribute(DATA_ATTR.popoverSheetPulled);
    container.style.setProperty('--_blok-sheet-pull', `translateY(${offset}px)`);

    if ((container.getAnimations?.() ?? []).length === 0) {
      done();

      return;
    }
    container.addEventListener('transitionend', done);
    this.endSettling = done;
    this.stopSettling = (): void => {
      this.endSettling = null;
      this.stopSettling = null;
      container.removeEventListener('transitionend', done);
    };
  };

  /** Back to the place the stylesheet gives. */
  private letGo(): void {
    this.options.popover.removeAttribute(DATA_ATTR.popoverSheetPulled);
    this.options.container.style.removeProperty('--_blok-sheet-pull');
  }
}

/** Marks where each run of rows starts and ends: a run is one card. A `+` rule restyles the whole list on each insert. */
export const markSheetCards = (parts: Iterable<Element>, isRow: (part: Element) => boolean): void => {
  const runs: Element[][] = [ [] ];

  for (const part of parts) {
    if (part.hasAttribute(DATA_ATTR.hidden)) {
      part.removeAttribute(DATA_ATTR.popoverSheetRow);
    } else if (isRow(part)) {
      runs[runs.length - 1].push(part);
    } else {
      runs.push([]);
    }
  }
  for (const run of runs) {
    run.forEach((row, index) => {
      const end = index === run.length - 1 ? 'last' : 'middle';
      const start = run.length === 1 ? 'only' : 'first';

      row.setAttribute(DATA_ATTR.popoverSheetRow, index === 0 ? start : end);
    });
  }
};

/** Marks the cards of a menu drawn as a sheet. An item of the host's own HTML is no row. */
export const markMenuCards = (items: HTMLElement): void => {
  markSheetCards(items.children, (part) => part.hasAttribute(DATA_ATTR.popoverItem) && !part.hasAttribute(DATA_ATTR.popoverItemHtml));
};
