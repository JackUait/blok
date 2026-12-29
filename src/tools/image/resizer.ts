import type { ImageAlignment } from '../../../types/tools/image';
import { DATA_ATTR } from '../../components/constants/data-attributes';

export type ResizeEdge = 'left' | 'right';

/**
 * Notion rounds the dragged media width to a step, takes that as its block box
 * (the media plus 8px each side), so the media lands 16px under each step.
 */
const BLOCK_PAD_PX = 16;
const SNAP_STEP_PX = 48;
const SMALL_SNAP_STEP_PX = 12;
const SMALL_SNAP_BELOW_PX = 144;
/**
 * Notion: a picture, video or embed leaves full width once it is this far under
 * the column, the edge not counted (16px of travel on a centred 704px media).
 * Measured with 48px steps only; under 144px the band stays one 12px step.
 */
const FULL_BAND_PX = 32;

/** Notion's image floor: a 36px block box, so a 20px picture. */
export const DEFAULT_MIN_WIDTH_PX = 20;

export function alignmentFraction(alignment: ImageAlignment): number {
  if (alignment === 'left') return 0;
  if (alignment === 'right') return 1;
  return 0.5;
}

export interface ComputeWidthInput {
  edge: ResizeEdge;
  /** Width of the layout container (figure's parent) in pixels */
  containerWidth: number;
  /** Figure width in pixels at the moment the drag began */
  startWidth: number;
  /** Pointer X relative to viewport at the moment the drag began */
  startX: number;
  /** Current pointer X relative to viewport */
  currentX: number;
  /** Alignment anchor as a fraction [0..1] of the container. Centered → symmetric resize. */
  alignFrac?: number;
  /** Smallest media width in pixels, before snapping. Defaults to DEFAULT_MIN_WIDTH_PX. */
  minWidthPx?: number;
  /** Smallest width as a percent of the container, after snapping: a step never lands under it. */
  minPercent?: number;
  /** False: follow the pointer, only clamped. Defaults to true. */
  snap?: boolean;
  /** The page width a full-width media takes. Omit where the media cannot leave its column. */
  bleedWidth?: number;
}

export interface WidthResult {
  /** The width as a percent of the container, two decimals. */
  percent: number;
  /**
   * True when the drag wanted to shrink past the lower floor and was pinned
   * there — used to surface a "can't go smaller" cue to the user.
   */
  clampedToMin: boolean;
  /** True when the media takes the page width, past its column. */
  bleed: boolean;
  /** Px a drag reaches past the column toward the page, short of full width. Live only: a release there lands in the column. */
  over: number;
}

const stepFor = (width: number): number => width < SMALL_SNAP_BELOW_PX ? SMALL_SNAP_STEP_PX : SNAP_STEP_PX;

/** Notion: round the width to its step, which gives the block box; the media is 16px less. */
const snapWidth = (width: number): number => {
  const step = stepFor(width);

  return Math.round(width / step) * step - BLOCK_PAD_PX;
};

/**
 * Pointer follows the dragged edge; width grows around the alignment anchor.
 * Center (frac 0.5) → both edges move → width delta = 2× pointer delta.
 * Edge-anchored (frac 0 or 1) → single side grows → width delta = 1× pointer delta.
 *
 * As in Notion, the block box snaps to 48px steps (12px under 144px), and
 * within FULL_BAND_PX of the container the media takes the full width.
 */
export function computeWidthResult(input: ComputeWidthInput): WidthResult {
  if (input.containerWidth <= 0) return { percent: 100, clampedToMin: true, bleed: false, over: 0 };
  const frac = input.alignFrac ?? 0;
  const denom = input.edge === 'right' ? 1 - frac : frac;
  const multiplier = denom === 0 ? 1 : 1 / denom;
  const deltaX = input.currentX - input.startX;
  const signedDelta = multiplier * (input.edge === 'right' ? deltaX : -deltaX);
  // Notion's widths are whole px. A saved percent draws a hair off its pixel (52.27% of 704 is
  // 367.97), and without the rounding every step of a grow lands 1px late. The rounding never
  // carries a start across the container: a fractional box (321.5) would start past full width.
  // A full-width picture starts wider than its column on purpose, and keeps that.
  const whole = Math.round(input.startWidth);
  const raw = (input.startWidth <= input.containerWidth ? Math.min(whole, input.containerWidth) : whole) + signedDelta;
  // Notion's floors are block boxes, so the media floor gets the padding back first.
  const floor = (input.minWidthPx ?? DEFAULT_MIN_WIDTH_PX) + BLOCK_PAD_PX;
  const held = Math.max(raw, floor);
  const full = stepFor(held) === SNAP_STEP_PX
    ? raw > input.containerWidth - FULL_BAND_PX
    : raw >= input.containerWidth - SMALL_SNAP_STEP_PX;
  const free = input.snap === false ? Math.max(raw, snapWidth(floor)) : snapWidth(held);
  const least = ((input.minPercent ?? 0) * input.containerWidth) / 100;
  const width = full ? input.containerWidth : Math.max(Math.min(free, input.containerWidth), least);

  // Notion: within one step of the page width, the media takes all of it.
  // Notion: when the rounded block box comes within one step of the page's (the page plus
  // the 8px insets), the media takes the page. Its 887 frame on a 914 page stays short of it.
  const bleed = input.bleedWidth !== undefined && input.bleedWidth > input.containerWidth
    && Math.round(raw / stepFor(raw)) * stepFor(raw) >= input.bleedWidth + BLOCK_PAD_PX - stepFor(raw);
  // Notion lets the picture grow past the column, unsnapped, before it takes the page.
  const over = !bleed && input.bleedWidth !== undefined && input.bleedWidth > input.containerWidth && raw > input.containerWidth
    ? Math.round((Math.min(raw, input.bleedWidth) - input.containerWidth) * 100) / 100
    : 0;

  return {
    percent: bleed ? 100 : Math.max(Math.round((width / input.containerWidth) * 10000) / 100, input.minPercent ?? 0),
    // The cue starts where the width stops: under the pixel floor, or where a step lands at minPercent.
    clampedToMin: raw < floor - BLOCK_PAD_PX || (!full && least > 0 && free <= least),
    bleed,
    over,
  };
}

/**
 * Marker set on the figure while a drag is pinned at the lower floor. Shared
 * resize-cue CSS keys off it to recoil the player/image/embed and neutralise
 * the dragged handle, so every resizable tool gets the "can't shrink further"
 * feedback for free.
 */
export const RESIZE_BLOCKED_ATTR = 'data-resize-blocked';
/** On the figure while a drag moves it; the embed hides its toolbar on it. */
const RESIZING_ATTR = 'data-resizing';
/** On the figure while a `fadeHandles` drag moves it; video and embed hide their handles on it. */
const FADE_ATTR = 'data-resize-fade';
/** On the figure while its width steps ease (resize-cue.css). */
const EASE_ATTR = 'data-resize-ease';

/**
 * Escape while a drag is held cancels it, as Notion's grips do: the marks go,
 * `onCancel` puts the saved size back, and later moves and the release do
 * nothing. On the window in capture, so it runs before Blok's own Escape handling.
 */
const escapeCanceller = (
  clearMarks: () => void,
  onCancel: (() => void) | undefined
): { arm(): void; disarm(): void; isCancelled(): boolean } => {
  const listener = { stop: (): void => undefined };
  const flag = { cancelled: false };
  const disarm = (): void => listener.stop();
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    disarm();
    flag.cancelled = true;
    clearMarks();
    onCancel?.();
  };

  return {
    arm: (): void => {
      disarm();
      flag.cancelled = false;
      window.addEventListener('keydown', onKeyDown, true);
      listener.stop = () => window.removeEventListener('keydown', onKeyDown, true);
    },
    disarm,
    isCancelled: () => flag.cancelled,
  };
};

const setMark = (figure: HTMLElement, attr: string, on: boolean): void => {
  if (figure.hasAttribute(attr) !== on) {
    figure.toggleAttribute(attr, on);
  }
};

/** Marks the block's own holder, so CSS needs no :has() over every holder (resize-cue.css). */
const setHolderMark = (figure: HTMLElement, on: boolean): void => {
  const holder = figure.closest<HTMLElement>(`[${DATA_ATTR.element}]`);

  if (holder !== null) setMark(holder, DATA_ATTR.sideResizing, on);
};

export interface AttachResizeHandleOptions {
  handle: HTMLElement;
  figure: HTMLElement;
  container: HTMLElement;
  edge: ResizeEdge;
  /** The anchor the width grows around. A thunk is read at drag start. */
  alignment?: ImageAlignment | (() => ImageAlignment);
  /**
   * Smallest media width in pixels. May be a thunk resolved at drag start for
   * context-dependent floors (e.g. an image inside a table cell) that are only
   * known once the element is mounted.
   */
  minWidthPx?: number | (() => number | undefined);
  /** Smallest width as a percent of the container (see ComputeWidthInput). */
  minPercent?: number;
  /** The page width at drag start, for media that may go full width. */
  bleedWidthPx?: () => number | undefined;
  /** 'release': follow the pointer freely and snap once on release, as Notion's embeds do. Defaults to 'live'. */
  snap?: 'live' | 'release';
  /** Hide the handles while the drag moves, as Notion does for a side drag of a video or an embed. */
  fadeHandles?: boolean;
  /**
   * Ease each width step over 0.2s while the drag moves, as Notion does. 'after-first-move': a change
   * made by the first move jumps, as Notion's picture and video. Omit for no easing.
   */
  ease?: 'every-move' | 'after-first-move';
  /** Runs on pointerdown, before any preview. */
  onStart?(): void;
  /** `over`: px past the column while dragged toward the page (see WidthResult). */
  onPreview(percent: number, bleed: boolean, over: number): void;
  onCommit(percent: number, bleed: boolean): void;
  /** Escape mid-drag: put the saved size back. Later moves and the release then do nothing. */
  onCancel?(): void;
}

interface DragState {
  active: boolean;
  startX: number;
  startWidth: number;
  containerWidth: number;
  lastPercent: number | undefined;
  lastBleed: boolean;
  lastX: number;
  moves: number;
  minWidthPx: number | undefined;
  bleedWidth: number | undefined;
  alignFrac: number;
}

/** Vertical clamp for embeds. 96 is Notion's embed floor. */
export const MIN_HEIGHT_PX = 96;
export const MAX_HEIGHT_PX = 2000;

export interface ComputeHeightInput {
  /** Figure height in pixels at the moment the drag began. */
  startHeight: number;
  /** Pointer Y relative to viewport at the moment the drag began. */
  startY: number;
  /** Current pointer Y relative to viewport. */
  currentY: number;
  /** Per-source minimum in pixels, in place of MIN_HEIGHT_PX (a full-width picture goes to 36). */
  minHeightPx?: number;
  maxHeightPx?: number;
}

export interface HeightResult {
  /** The clamped height in pixels. */
  heightPx: number;
  /** True when the drag wanted to shrink past the floor and was pinned there. */
  clampedToMin: boolean;
}

/**
 * Bottom-edge drag: height follows the pointer 1:1. Pixel-based (not percent)
 * because a document embed's usable height is independent of container width.
 */
export function computeHeightResult(input: ComputeHeightInput): HeightResult {
  const floor = input.minHeightPx ?? MIN_HEIGHT_PX;
  const ceiling = Math.min(input.maxHeightPx ?? MAX_HEIGHT_PX, MAX_HEIGHT_PX);
  const raw = Math.round(input.startHeight + (input.currentY - input.startY));
  const heightPx = Math.min(Math.max(raw, floor), ceiling);
  return { heightPx, clampedToMin: raw < floor };
}

export interface AttachHeightResizeHandleOptions {
  handle: HTMLElement;
  /** Carries the `data-resize-blocked` cue while pinned at the floor. */
  figure: HTMLElement;
  /** Resolved at drag start so the live rendered height is the baseline. */
  startHeight: () => number;
  minHeightPx?: number;
  maxHeightPx?: number;
  /** Runs on pointerdown, before any preview. */
  onStart?(): void;
  onPreview(heightPx: number): void;
  onCommit(heightPx: number): void;
  /** Escape mid-drag: put the saved height back. Later moves and the release then do nothing. */
  onCancel?(): void;
}

export function attachHeightResizeHandle(opts: AttachHeightResizeHandleOptions): () => void {
  const state = { active: false, startY: 0, startHeight: 0, lastHeight: undefined as number | undefined };
  const clearMarks = (): void => {
    opts.figure.removeAttribute(RESIZE_BLOCKED_ATTR);
    setMark(opts.figure, RESIZING_ATTR, false);
  };
  const escape = escapeCanceller(clearMarks, opts.onCancel);

  const onDown = (event: PointerEvent): void => {
    state.active = true;
    state.startY = event.clientY;
    state.startHeight = opts.startHeight();
    state.lastHeight = undefined;
    opts.handle.setPointerCapture(event.pointerId);
    event.preventDefault();
    escape.arm();
    opts.onStart?.();
  };

  const onMove = (event: PointerEvent): void => {
    if (!state.active || escape.isCancelled()) return;
    const result = computeHeightResult({
      startHeight: state.startHeight,
      startY: state.startY,
      currentY: event.clientY,
      minHeightPx: opts.minHeightPx,
      maxHeightPx: opts.maxHeightPx,
    });
    state.lastHeight = result.heightPx;
    setMark(opts.figure, RESIZING_ATTR, true);
    if (result.clampedToMin) {
      opts.figure.setAttribute(RESIZE_BLOCKED_ATTR, 'true');
    } else {
      opts.figure.removeAttribute(RESIZE_BLOCKED_ATTR);
    }
    opts.onPreview(result.heightPx);
  };

  const onUp = (event: PointerEvent): void => {
    if (!state.active) return;
    state.active = false;
    escape.disarm();
    clearMarks();
    opts.handle.releasePointerCapture(event.pointerId);
    if (!escape.isCancelled() && state.lastHeight !== undefined) opts.onCommit(state.lastHeight);
  };

  opts.handle.addEventListener('pointerdown', onDown);
  opts.handle.addEventListener('pointermove', onMove);
  opts.handle.addEventListener('pointerup', onUp);
  opts.handle.addEventListener('pointercancel', onUp);

  return () => {
    escape.disarm();
    opts.handle.removeEventListener('pointerdown', onDown);
    opts.handle.removeEventListener('pointermove', onMove);
    opts.handle.removeEventListener('pointerup', onUp);
    opts.handle.removeEventListener('pointercancel', onUp);
  };
}

export function attachResizeHandle(opts: AttachResizeHandleOptions): () => void {
  const state: DragState = {
    active: false,
    startX: 0,
    startWidth: 0,
    containerWidth: 0,
    lastPercent: undefined,
    lastBleed: false,
    lastX: 0,
    moves: 0,
    minWidthPx: undefined,
    bleedWidth: undefined,
    alignFrac: 0.5,
  };

  const clearMarks = (): void => {
    opts.figure.removeAttribute(RESIZE_BLOCKED_ATTR);
    setMark(opts.figure, RESIZING_ATTR, false);
    setMark(opts.figure, FADE_ATTR, false);
    setMark(opts.figure, EASE_ATTR, false);
    setHolderMark(opts.figure, false);
  };
  const escape = escapeCanceller(clearMarks, opts.onCancel);

  const onDown = (event: PointerEvent): void => {
    state.active = true;
    state.startX = event.clientX;
    state.startWidth = opts.figure.getBoundingClientRect().width;
    // The figure's percent width is of the container's content box, so its inline padding is not room.
    const pad = getComputedStyle(opts.container);
    state.containerWidth = opts.container.getBoundingClientRect().width
      - (parseFloat(pad.paddingLeft) || 0) - (parseFloat(pad.paddingRight) || 0);
    state.lastPercent = undefined;
    state.moves = 0;
    state.minWidthPx = typeof opts.minWidthPx === 'function' ? opts.minWidthPx() : opts.minWidthPx;
    state.bleedWidth = opts.bleedWidthPx?.();
    state.alignFrac = alignmentFraction((typeof opts.alignment === 'function' ? opts.alignment() : opts.alignment) ?? 'center');
    opts.handle.setPointerCapture(event.pointerId);
    event.preventDefault();
    escape.arm();
    opts.onStart?.();
  };

  const widthAt = (currentX: number, snap: boolean): WidthResult => computeWidthResult({
    edge: opts.edge,
    containerWidth: state.containerWidth,
    startWidth: state.startWidth,
    startX: state.startX,
    currentX,
    alignFrac: state.alignFrac,
    minWidthPx: state.minWidthPx,
    minPercent: opts.minPercent,
    snap,
    bleedWidth: state.bleedWidth,
  });

  const onMove = (event: PointerEvent): void => {
    if (!state.active || escape.isCancelled()) return;
    const result = widthAt(event.clientX, opts.snap !== 'release');
    state.lastPercent = result.percent;
    state.lastBleed = result.bleed;
    state.lastX = event.clientX;
    setMark(opts.figure, RESIZING_ATTR, true);
    setMark(opts.figure, FADE_ATTR, opts.fadeHandles === true);
    setHolderMark(opts.figure, opts.fadeHandles === true);
    // Set before the width is written: a mark that lands with the width in one style pass still eases it.
    setMark(opts.figure, EASE_ATTR, opts.ease === 'every-move' || (opts.ease === 'after-first-move' && state.moves > 0));
    state.moves += 1;
    if (result.clampedToMin) {
      opts.figure.setAttribute(RESIZE_BLOCKED_ATTR, 'true');
    } else {
      opts.figure.removeAttribute(RESIZE_BLOCKED_ATTR);
    }
    opts.onPreview(result.percent, result.bleed, result.over);
  };

  const onUp = (event: PointerEvent): void => {
    if (!state.active) return;
    state.active = false;
    escape.disarm();
    clearMarks();
    opts.handle.releasePointerCapture(event.pointerId);
    if (escape.isCancelled() || state.lastPercent === undefined) return;
    if (opts.snap === 'release') {
      const snapped = widthAt(state.lastX, true);

      state.lastPercent = snapped.percent;
      state.lastBleed = snapped.bleed;
      opts.onPreview(state.lastPercent, state.lastBleed, 0);
    }
    opts.onCommit(state.lastPercent, state.lastBleed);
  };

  opts.handle.addEventListener('pointerdown', onDown);
  opts.handle.addEventListener('pointermove', onMove);
  opts.handle.addEventListener('pointerup', onUp);
  opts.handle.addEventListener('pointercancel', onUp);

  return () => {
    escape.disarm();
    setHolderMark(opts.figure, false);
    setMark(opts.figure, EASE_ATTR, false);
    opts.handle.removeEventListener('pointerdown', onDown);
    opts.handle.removeEventListener('pointermove', onMove);
    opts.handle.removeEventListener('pointerup', onUp);
    opts.handle.removeEventListener('pointercancel', onUp);
  };
}
