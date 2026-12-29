import { isSheetLoaded, loadSheet, type LazySheet } from '../utils/lazy-styles';
import { sceneOf } from '../utils/preview-scene';
import { syncPortalDirection } from '../utils/portal-direction';
import { promoteToTopLayer, removeFromTopLayer } from '../utils/top-layer';

import type { ToolboxPreviewConfig } from '@/types';

/** Must match the card width in block-preview.css; placement math uses it before layout. */
export const PREVIEW_CARD_WIDTH = 248;

/** How long the pointer rests on a row before the first card opens (see CLAUDE.md). */
export const PREVIEW_OPEN_DELAY = 320;

export const PREVIEW_SHEETS: LazySheet[] = ['block-preview', 'preview-motion'];

/** The card's rules hang on it: Firefox restyles every block when rules on attributes alone come in. */
export const PREVIEW_CLASS = 'blok-toolbox-preview';

/** Drawings that read the database sheet's tokens (block-preview/database.css). */
export const DATABASE_DRAWINGS = ['database', 'board'];

const sheetsFor = (drawing: HTMLElement): LazySheet[] =>
  DATABASE_DRAWINGS.includes(drawing.getAttribute('data-blok-preview') ?? '') ? [...PREVIEW_SHEETS, 'database'] : PREVIEW_SHEETS;

const GAP = 8;
const VIEWPORT_MARGIN = 8;

export interface ToolboxPreviewShowParams {
  /** The row the card describes; the card lines up with its top. */
  item: HTMLElement;
  /** The menu surface; the card sits beside it, never over it. */
  surface: HTMLElement;
  config: ToolboxPreviewConfig;
}

interface ToolboxPreviewOptions {
  translate: (key: string, params?: Record<string, string | number>) => string;
}

/**
 * The card's own DOM, shared with the playground gallery.
 */
export const createPreviewCard = (): { card: HTMLElement; paper: HTMLElement; caption: HTMLElement } => {
  const card = document.createElement('div');
  const paper = document.createElement('div');
  const caption = document.createElement('div');

  card.setAttribute('data-blok-preview-card', '');
  paper.setAttribute('data-blok-preview-paper', '');
  caption.setAttribute('data-blok-preview-caption', '');
  card.append(paper, caption);

  return { card, paper, caption };
};

/**
 * Notion-style card beside the toolbox: a small drawing of the hovered block
 * and a one-line caption. Purely visual — hidden from assistive tech and inert.
 */
export class ToolboxPreview {
  private root: HTMLElement | null = null;
  private paper: HTMLElement | null = null;
  private caption: HTMLElement | null = null;
  private openTimer: ReturnType<typeof setTimeout> | null = null;
  private waitingForSheets = false;
  private visible = false;
  private current: ToolboxPreviewShowParams | null = null;
  private pending: ToolboxPreviewShowParams | null = null;
  private scrolledAway: ToolboxPreviewShowParams | null = null;
  /** Where the pointer was when the card last lined up with its row. */
  private placedAt: { x: number; y: number } | null = null;
  private pointer: { x: number; y: number } | null = null;
  /** The card kept its top for a row that the list scrolled under the pointer. */
  private pinned = false;

  constructor(private readonly options: ToolboxPreviewOptions) {}

  public show(params: ToolboxPreviewShowParams): void {
    this.stopWaitingForPointer();

    // Only the first card waits: an open card moves to the new row and swaps its drawing.
    if (this.visible) {
      this.cancelOpen();
      this.open(params);

      return;
    }

    // The delay runs once per hover: moving to the next row swaps the card it will open.
    this.pending = params;

    if (this.openTimer !== null || this.waitingForSheets) {
      return;
    }

    PREVIEW_SHEETS.forEach((name) => void loadSheet(name));
    void sceneOf(params.config.render)?.load().catch(() => undefined);

    this.openTimer = setTimeout(() => {
      this.openTimer = null;
      this.openPending();
    }, PREVIEW_OPEN_DELAY);
  }

  /** Call when the menu opens: the drawings are then in before a pointer rests on a row. */
  public warm(configs: Iterable<ToolboxPreviewConfig>): void {
    for (const { render } of configs) {
      void sceneOf(render)?.load().catch(() => undefined);
    }
  }

  /** The first card opens only once its drawing and the sheets that one needs are in. */
  private openPending(): void {
    const pending = this.pending;

    if (pending === null) {
      return;
    }

    const drawing = pending.config.render();
    const sheets = sheetsFor(drawing);
    const scene = sceneOf(pending.config.render);

    if (scene === null && sheets.every(isSheetLoaded)) {
      this.pending = null;
      this.open(pending, drawing);

      return;
    }

    this.waitingForSheets = true;
    // One wait only: a failed load resolves too, and the card then opens unstyled.
    void Promise.all([...sheets.map(loadSheet), scene?.load().catch(() => undefined)]).then(() => {
      const latest = this.pending;

      if (!this.waitingForSheets || latest === null) {
        return;
      }
      this.waitingForSheets = false;
      this.pending = null;
      this.open(latest, latest === pending && scene === null ? drawing : undefined);
    });
  }

  public hide(): void {
    this.cancelOpen();
    this.stopWaitingForPointer();

    if (!this.visible || this.root === null) {
      return;
    }

    this.visible = false;
    this.current = null;
    this.pinned = false;
    this.pointer = null;
    this.placedAt = null;
    this.root.hidden = true;
    this.root.removeAttribute('data-state');
    removeFromTopLayer(this.root);
    document.removeEventListener('scroll', this.onScroll, { capture: true });
    document.removeEventListener('mousemove', this.onCardPointerMove, { capture: true });
  }

  public destroy(): void {
    this.hide();
    this.root?.remove();
    this.root = null;
    this.paper = null;
    this.caption = null;
  }

  private open(params: ToolboxPreviewShowParams, drawing = params.config.render()): void {
    const { root, paper, caption } = this.ensureRoot();

    // An open card swaps at once; a sheet still missing here paints when it lands.
    sheetsFor(drawing).forEach((name) => void loadSheet(name));

    paper.replaceChildren(drawing);
    caption.textContent = this.describe(params.config);

    const direction = syncPortalDirection(root, { source: params.surface }) ?? 'ltr';
    const left = this.resolveLeft(params.surface.getBoundingClientRect(), direction);

    if (left === null) {
      this.hide();

      return;
    }

    root.style.left = `${left}px`;

    const wasVisible = this.visible;

    root.hidden = false;

    if (!wasVisible) {
      // Promote after the menu so the card stacks above it in the top layer.
      promoteToTopLayer(root);
      document.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
      document.addEventListener('mousemove', this.onCardPointerMove, { capture: true, passive: true });
    }

    this.current = params;
    // A new row under a pointer that has not moved came there by scrolling the list.
    // Lining up with it would jump the card by part of a row on every row.
    this.pinned = wasVisible && this.pointer?.x === this.placedAt?.x && this.pointer?.y === this.placedAt?.y;

    if (this.pinned) {
      root.style.top = this.clampTop(root, parseFloat(root.style.top));
    } else {
      root.style.top = this.resolveTop(root, params.item);
      this.placedAt = this.pointer;
    }
    root.setAttribute('data-state', 'open');
    root.setAttribute('data-blok-preview-side', left < params.surface.getBoundingClientRect().left ? 'left' : 'right');
    this.visible = true;
  }

  private resolveTop(root: HTMLElement, item: HTMLElement): string {
    return this.clampTop(root, item.getBoundingClientRect().top);
  }

  private clampTop(root: HTMLElement, top: number): string {
    const maxTop = window.innerHeight - VIEWPORT_MARGIN - root.getBoundingClientRect().height;

    return `${Math.max(VIEWPORT_MARGIN, Math.min(top, maxTop))}px`;
  }

  /**
   * Beside the menu on its inline-end side (left in RTL), flipping when that side has no room.
   */
  private resolveLeft(surface: DOMRect, direction: 'ltr' | 'rtl'): number | null {
    const right = surface.right + GAP;
    const left = surface.left - GAP - PREVIEW_CARD_WIDTH;
    const fitsRight = right + PREVIEW_CARD_WIDTH <= window.innerWidth - VIEWPORT_MARGIN;
    const fitsLeft = left >= VIEWPORT_MARGIN;
    const [preferred, fitsPreferred, alternate, fitsAlternate] = direction === 'rtl'
      ? [left, fitsLeft, right, fitsRight]
      : [right, fitsRight, left, fitsLeft];

    if (fitsPreferred) {
      return preferred;
    }

    return fitsAlternate ? alternate : null;
  }

  private describe(config: ToolboxPreviewConfig): string {
    if (config.descriptionKey !== undefined) {
      return this.options.translate(config.descriptionKey, config.descriptionParams);
    }

    return config.description ?? '';
  }

  private ensureRoot(): { root: HTMLElement; paper: HTMLElement; caption: HTMLElement } {
    if (this.root !== null && this.paper !== null && this.caption !== null) {
      return { root: this.root, paper: this.paper, caption: this.caption };
    }

    const root = document.createElement('div');
    const { card, paper, caption } = createPreviewCard();

    // Body-mounted: the scope attribute carries utilities, preflight and theme tokens.
    root.className = PREVIEW_CLASS;
    root.setAttribute('data-blok-interface', 'block-preview');
    root.setAttribute('data-blok-testid', 'toolbox-preview');
    root.setAttribute('aria-hidden', 'true');
    root.inert = true;
    root.style.pointerEvents = 'none';
    root.hidden = true;
    root.appendChild(card);
    document.body.appendChild(root);

    this.root = root;
    this.paper = paper;
    this.caption = caption;

    return { root, paper, caption };
  }

  private cancelOpen(): void {
    this.pending = null;
    this.waitingForSheets = false;

    if (this.openTimer !== null) {
      clearTimeout(this.openTimer);
      this.openTimer = null;
    }
  }

  private stopWaitingForPointer(): void {
    this.scrolledAway = null;
    document.removeEventListener('mousemove', this.onPointerMove, { capture: true });
  }

  /**
   * The menu reports a row only when the pointer enters it, so a card a scroll
   * closed would stay closed while the pointer rests on the same row.
   */
  private onPointerMove = (event: MouseEvent): void => {
    const params = this.scrolledAway;

    this.stopWaitingForPointer();

    if (params !== null && event.target instanceof Node && params.item.contains(event.target)) {
      this.show(params);
    }
  };

  /**
   * A browser may send a mousemove at the same spot after a scroll, so only a
   * new position counts as the pointer moving.
   */
  private onCardPointerMove = (event: MouseEvent): void => {
    const last = this.pointer;
    const point = { x: event.clientX, y: event.clientY };

    this.pointer = point;

    if (this.current === null || this.root === null) {
      return;
    }

    if (this.pinned) {
      if (last?.x !== point.x || last.y !== point.y) {
        this.pinned = false;
        this.placedAt = point;
        this.root.style.top = this.resolveTop(this.root, this.current.item);
      }

      return;
    }

    // Only a spot inside the card's own row: mouseover for the next row may come
    // before or after this event, and a spot there must still count as a move.
    const row = this.current.item.getBoundingClientRect();

    if (point.x >= row.left && point.x <= row.right && point.y >= row.top && point.y <= row.bottom) {
      this.placedAt = point;
    }
  };

  private onScroll = (event: Event): void => {
    // The menu's own list scrolled: the card stays where it is, see open().
    if (this.current !== null && event.target instanceof Node && this.current.surface.contains(event.target)) {
      return;
    }

    const current = this.current;

    this.hide();

    if (current !== null) {
      this.scrolledAway = current;
      document.addEventListener('mousemove', this.onPointerMove, { capture: true });
    }
  };
}
