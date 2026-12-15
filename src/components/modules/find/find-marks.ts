/**
 * The round ends of find matches, and the line where two matches touch.
 *
 * A ::highlight() fill is a square box under the text and cannot be shaped.
 * So each match gets its ends drawn here, in the 2px beside its fill, above
 * the page. Wrapping matches in markup would round them too, but that is a
 * document edit: synced, saved and undone.
 */

export interface MarkRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** One match as it is on screen, in client coordinates. */
export interface MatchBox {
  /** Its line boxes, in text order. */
  rects: MarkRect[];
  rtl: boolean;
  current: boolean;
  /** What its scrollers leave visible. A mark outside it is not drawn. */
  clip?: MarkRect | null;
}

/** A round end. Page coordinates. */
export interface Cap {
  /** The fill's edge the end sits against. */
  x: number;
  top: number;
  height: number;
  /** Which side of the fill it is on. */
  side: 'left' | 'right';
  solid: boolean;
  /** The part to show, in px out from the fill: [0, 2] is all of it. */
  show?: [number, number];
}

/** The line between two touching matches. Page coordinates; `x` is where they meet. */
export interface Seam {
  x: number;
  top: number;
  height: number;
}

export interface MatchMarks {
  start: Cap | null;
  end: Cap | null;
  seam: Seam | null;
}

/** How far an end reaches past its fill. Must match the clip-path in find.css. */
export const CAP = 2;
const SEAM = 2;
/** Sub-pixel text boxes of neighbours can sit a hair apart. */
const TOUCH_TOLERANCE = 1;

interface Edge {
  x: number;
  rect: MarkRect;
  side: 'left' | 'right';
}

const edgesOf = (box: MatchBox): { start: Edge; end: Edge } | null => {
  const first = box.rects[0];
  const last = box.rects[box.rects.length - 1];

  if (first === undefined || last === undefined) {
    return null;
  }

  return box.rtl
    ? { start: { x: first.left + first.width, rect: first, side: 'right' }, end: { x: last.left, rect: last, side: 'left' } }
    : { start: { x: first.left, rect: first, side: 'left' }, end: { x: last.left + last.width, rect: last, side: 'right' } };
};

const touches = (before: MatchBox | undefined, after: MatchBox): boolean => {
  const a = before === undefined ? null : edgesOf(before);
  const b = edgesOf(after);

  return a !== null && b !== null && before?.rtl === after.rtl
    && Math.abs(a.end.rect.top - b.start.rect.top) < TOUCH_TOLERANCE
    && Math.abs(a.end.rect.height - b.start.rect.height) < TOUCH_TOLERANCE
    && Math.abs(a.end.x - b.start.x) < TOUCH_TOLERANCE;
};

const isShown = (edge: Edge, clip: MarkRect | null | undefined): boolean => {
  const y = edge.rect.top + edge.rect.height / 2;

  return clip == null || (edge.x >= clip.left && edge.x <= clip.left + clip.width && y >= clip.top && y <= clip.top + clip.height);
};

/**
 * Work out every match's ends and seams.
 * @param boxes - the matches on screen, in text order
 * @param scroll - the page scroll, added so the marks scroll with the page
 * @param ratio - device pixels per CSS pixel
 */
export const layoutMarks = (
  boxes: MatchBox[],
  scroll: { x: number; y: number } = { x: window.scrollX, y: window.scrollY },
  ratio: number = window.devicePixelRatio || 1
): MatchMarks[] => {
  // The browser paints the fill on whole device pixels. An end that is not, leaves a hairline beside it.
  const snap = (value: number): number => Math.round(value * ratio) / ratio;
  const place = (edge: Edge): Seam => {
    const top = snap(edge.rect.top);

    return { x: snap(edge.x) + scroll.x, top: top + scroll.y, height: snap(edge.rect.top + edge.rect.height) - top };
  };
  const joined = boxes.map((box, index) => touches(boxes[index - 1], box));

  return boxes.map((box, index) => {
    const edges = edgesOf(box);

    if (edges === null) {
      return { start: null, end: null, seam: null };
    }

    const startsJoined = joined[index];
    const endsJoined = index + 1 < boxes.length && joined[index + 1];
    const cap = (edge: Edge): Cap | null => isShown(edge, box.clip) ? { ...place(edge), side: edge.side, solid: box.current } : null;

    return {
      start: startsJoined ? null : cap(edges.start),
      end: endsJoined ? null : cap(edges.end),
      seam: startsJoined && isShown(edges.start, box.clip) ? place(edges.start) : null,
    };
  });
};

const MARKS = 'data-blok-find-marks';
const CAP_ATTR = 'data-blok-find-cap';
const SOLID = 'data-blok-find-cap-solid';
const SWEEP = 'data-blok-find-cap-sweep';
const SEAM_ATTR = 'data-blok-find-seam';
const TOKENS = ['--blok-find-highlight-match-unselected-fill', '--blok-find-highlight-match-selected-fill', '--blok-yellow-line-accent', '--blok-radius-control-sm', '--blok-z-find'];

/** Trim float noise, so a style reads `0.5px` and not `0.5000000001px`. */
const px = (value: number): string => `${Math.round(value * 1000) / 1000}px`;

export class FindMarks {
  private readonly container: HTMLElement;
  private readonly themeSource: HTMLElement;
  private root: HTMLElement | null = null;
  private caps: HTMLElement[] = [];
  private seams: HTMLElement[] = [];
  private sweeping: HTMLElement[] = [];

  constructor(container: HTMLElement, themeSource: HTMLElement = container) {
    this.container = container;
    this.themeSource = themeSource;
  }

  /**
   * Draw the ends and seams of the matches on screen.
   * @param marks - from layoutMarks
   */
  public draw(marks: MatchMarks[]): void {
    const root = this.ensureRoot();
    const caps = marks.flatMap((mark) => [mark.start, mark.end]).filter((cap): cap is Cap => cap !== null);
    const seams = marks.flatMap((mark) => mark.seam === null ? [] : [mark.seam]);

    this.readTheme(root);
    root.hidden = false;
    this.caps = this.fit(this.caps, caps.length, root, () => this.makeCap(false));
    this.seams = this.fit(this.seams, seams.length, root, () => this.makeSeam());
    caps.forEach((cap, index) => this.placeCap(this.caps[index], cap));
    seams.forEach((seam, index) => {
      const element = this.seams[index];

      element.style.transform = `translate(${px(seam.x - SEAM / 2)}, ${px(seam.top)})`;
      element.style.height = px(seam.height);
    });
  }

  /**
   * Draw the solid ends of a stroke on its way from one match to the next, over the resting ends.
   * @param caps - the parts to show; none ends the sweep
   */
  public drawSweep(caps: Cap[]): void {
    if (caps.length === 0 && this.sweeping.length === 0) {
      return;
    }

    const root = this.ensureRoot();

    this.sweeping = this.fit(this.sweeping, caps.length, root, () => this.makeCap(true));
    caps.forEach((cap, index) => this.placeCap(this.sweeping[index], cap));
  }

  public hide(): void {
    if (this.root !== null) {
      this.root.hidden = true;
    }
  }

  public destroy(): void {
    this.root?.remove();
    this.root = null;
    this.caps = [];
    this.seams = [];
    this.sweeping = [];
  }

  private placeCap(element: HTMLElement, cap: Cap): void {
    const isLeft = cap.side === 'left';
    const { style } = element;

    element.setAttribute(CAP_ATTR, cap.side);
    element.toggleAttribute(SOLID, cap.solid);
    // A right end is as wide as the stylesheet makes it, so it is hung from its right edge.
    style.setProperty('transform', isLeft
      ? `translate(${px(cap.x - CAP)}, ${px(cap.top)})`
      : `translate(${px(cap.x + CAP)}, ${px(cap.top)}) translateX(-100%)`);
    style.setProperty('height', px(cap.height));

    if (cap.show === undefined) {
      style.removeProperty('clip-path');

      return;
    }

    const [near, far] = cap.show;
    const kept = `calc(100% - ${px(CAP - near)})`;

    style.setProperty('clip-path', isLeft ? `inset(0 ${kept} 0 ${px(CAP - far)})` : `inset(0 ${px(CAP - far)} 0 ${kept})`);
  }

  private fit(pool: HTMLElement[], count: number, root: HTMLElement, make: () => HTMLElement): HTMLElement[] {
    pool.slice(count).forEach((element) => element.remove());

    const kept = pool.slice(0, count);

    while (kept.length < count) {
      kept.push(root.appendChild(make()));
    }

    return kept;
  }

  /** The layer is outside the editor, so the editor's tokens do not reach it. */
  private readTheme(root: HTMLElement): void {
    const theme = getComputedStyle(this.themeSource);

    TOKENS.forEach((token) => {
      const value = theme.getPropertyValue(token).trim();

      if (value !== '') {
        root.style.setProperty(token, value);
      }
    });
  }

  private ensureRoot(): HTMLElement {
    if (this.root !== null) {
      return this.root;
    }

    const root = document.createElement('div');

    root.setAttribute(MARKS, '');
    root.setAttribute('data-blok-interface', 'find-marks');
    root.setAttribute('data-blok-testid', 'find-marks');
    root.setAttribute('aria-hidden', 'true');
    root.style.pointerEvents = 'none';
    this.container.appendChild(root);
    this.root = root;

    return root;
  }

  private makeCap(sweep: boolean): HTMLElement {
    const cap = document.createElement('div');

    cap.setAttribute('data-blok-testid', sweep ? 'find-cap-sweep' : 'find-cap');
    cap.toggleAttribute(SWEEP, sweep);

    return cap;
  }

  private makeSeam(): HTMLElement {
    const seam = document.createElement('div');

    seam.setAttribute(SEAM_ATTR, '');
    seam.setAttribute('data-blok-testid', 'find-seam');

    return seam;
  }
}
