/**
 * The Pass move: stepping to the next match, the solid stroke leaves the old
 * match toward the new one and is drawn across the new one from the side it
 * came from.
 *
 * The solid fill is a ::highlight(), which paints whole characters. So the
 * stroke crosses a match letter by letter, and only its round ends, which are
 * drawn boxes, move by the pixel.
 */
import type { FindSweep } from './find-highlight';
import type { Cap } from './find-marks';
import { CAP } from './find-marks';

export const PASS_MS = 220;
/** Longer matches switch at once: measuring every letter of a paragraph-long match costs more than the move shows. */
const MAX_LETTERS = 64;

/**
 * cubic-bezier(0.22, 1, 0.36, 1): fast out, soft landing, never past 1.
 * @param time - 0 to 1
 */
export const passEase = (time: number): number => {
  if (time <= 0 || time >= 1) {
    return Math.min(1, Math.max(0, time));
  }

  const [x1, y1, x2, y2] = [0.22, 1, 0.36, 1];
  const at = (a: number, b: number, t: number): number => 3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
  // x(t) rises all the way, so halving finds its t.
  const solve = (low: number, high: number, steps: number): number => {
    const mid = (low + high) / 2;

    if (steps === 0) {
      return mid;
    }

    return at(x1, x2, mid) < time ? solve(mid, high, steps - 1) : solve(low, mid, steps - 1);
  };

  return at(y1, y2, solve(0, 1, 24));
};

/** One match the stroke crosses. */
export interface PassSide {
  /** The match where it is on screen. */
  range: Range;
  /** Its resting ends, or null where it has none (a seam, or cut off by a scroller). */
  start: Cap | null;
  end: Cap | null;
}

interface Letter {
  node: Text;
  from: number;
  to: number;
}

interface Track {
  side: PassSide;
  letters: Letter[];
  /** Each letter's edges along the text, in px from the match's start. One more than letters. */
  edges: number[];
  arriving: boolean;
}

const textNodesIn = (range: Range): Text[] => {
  const root = range.commonAncestorContainer;

  if (root instanceof Text) {
    return [root];
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];

  while (walker.nextNode() !== null) {
    if (walker.currentNode instanceof Text && range.intersectsNode(walker.currentNode)) {
      nodes.push(walker.currentNode);
    }
  }

  return nodes;
};

const lettersOf = (range: Range): Letter[] => textNodesIn(range).flatMap((node) => {
  const from = node === range.startContainer ? range.startOffset : 0;
  const to = node === range.endContainer ? range.endOffset : node.length;
  const letters: Letter[] = [];

  // By code point: half of a surrogate pair has no box of its own.
  Array.from(node.data.slice(from, to)).reduce((offset, letter) => {
    letters.push({ node, from: offset, to: offset + letter.length });

    return offset + letter.length;
  }, from);

  return letters;
});

const rangeOver = (letters: Letter[]): Range | null => {
  const first = letters[0];
  const last = letters[letters.length - 1];

  if (first === undefined || last === undefined) {
    return null;
  }

  const range = document.createRange();

  range.setStart(first.node, first.from);
  range.setEnd(last.node, last.to);

  return range;
};

/**
 * Measure a match letter by letter. Null when the stroke cannot cross it: it
 * wraps, mixes text directions, is too long, or has no boxes.
 * @param side - the match
 * @param arriving - whether the stroke is coming or leaving
 */
const trackOf = (side: PassSide, arriving: boolean): Track | null => {
  const letters = lettersOf(side.range);

  if (letters.length === 0 || letters.length > MAX_LETTERS || typeof side.range.getBoundingClientRect !== 'function') {
    return null;
  }

  const boxes = letters.map((letter) => rangeOver([letter])?.getBoundingClientRect());
  const first = boxes[0];
  const last = boxes[boxes.length - 1];

  if (first === undefined || last === undefined || boxes.some((box) => box === undefined || box.height === 0)) {
    return null;
  }

  const middle = first.top + first.height / 2;
  const isOneLine = boxes.every((box) => box !== undefined && box.top <= middle && box.bottom >= middle);
  const rtl = last.left < first.left;
  const edges = rtl
    ? [...boxes.map((box) => first.right - (box?.right ?? 0)), first.right - last.left]
    : [...boxes.map((box) => (box?.left ?? 0) - first.left), last.right - first.left];
  const runsOneWay = edges.every((edge, index) => index === 0 || edge >= edges[index - 1] - 0.5);

  return isOneLine && runsOneWay ? { side, letters, edges, arriving } : null;
};

interface Stroke {
  soft: Range[];
  solid: Range[];
  caps: Cap[];
}

/**
 * Where the stroke is on one match.
 * @param track - the match
 * @param progress - 0 to 1, eased
 * @param step - 1 stepping forward, -1 stepping back
 */
const strokeAt = (track: Track, progress: number, step: 1 | -1): Stroke => {
  const { side, letters, edges } = track;
  const length = edges[edges.length - 1];
  const low = side.start === null ? 0 : -CAP;
  const high = length + (side.end === null ? 0 : CAP);
  const travelled = progress * (high - low);
  // Forward, the stroke comes in at the match's start and goes out through its end. Back, the other way round.
  const growsFromStart = track.arriving ? [low, low + travelled] : [low, high - travelled];
  const growsFromEnd = track.arriving ? [high - travelled, high] : [low + travelled, high];
  const [a, c] = track.arriving === (step === 1) ? growsFromStart : growsFromEnd;
  const covered = letters.map((_, index) => {
    const middle = (edges[index] + edges[index + 1]) / 2;

    return c > a && middle >= a && middle <= c;
  });
  const firstCovered = covered.indexOf(true);
  const lastCovered = covered.lastIndexOf(true);
  const parts = firstCovered === -1
    ? { soft: [letters], solid: [] }
    : { soft: [letters.slice(0, firstCovered), letters.slice(lastCovered + 1)], solid: [letters.slice(firstCovered, lastCovered + 1)] };
  const ranges = (groups: Letter[][]): Range[] => groups.flatMap((group) => rangeOver(group) ?? []);
  const caps: Cap[] = [];

  if (side.start !== null && Math.min(c, 0) > a) {
    caps.push({ ...side.start, solid: true, show: [Math.max(0, -c), -a] });
  }
  if (side.end !== null && c > Math.max(a, length)) {
    caps.push({ ...side.end, solid: true, show: [Math.max(a, length) - length, c - length] });
  }

  return { soft: ranges(parts.soft), solid: ranges(parts.solid), caps };
};

export class FindPass {
  private readonly draw: (sweep: FindSweep | null, caps: Cap[]) => void;
  private readonly done: () => void;
  private frame: number | null = null;

  /**
   * @param draw - paint one frame; a null sweep ends the move
   * @param done - the stroke landed on its own (not stopped)
   */
  constructor(draw: (sweep: FindSweep | null, caps: Cap[]) => void, done: () => void) {
    this.draw = draw;
    this.done = done;
  }

  public get isRunning(): boolean {
    return this.frame !== null;
  }

  /**
   * Start the move and paint its first frame.
   * @param from - the match being left, if it is on screen
   * @param to - the match being reached, if it is on screen
   * @param step - 1 stepping forward, -1 stepping back
   * @returns the matches the stroke crosses; the others switch at once
   */
  public run(from: PassSide | null, to: PassSide | null, step: 1 | -1): Range[] {
    this.stop();

    const tracks = [from === null ? null : trackOf(from, false), to === null ? null : trackOf(to, true)]
      .filter((track): track is Track => track !== null);

    if (tracks.length === 0) {
      return [];
    }

    const whole = tracks.map((track) => track.side.range);
    const started = performance.now();
    const paint = (progress: number): void => {
      const strokes = tracks.map((track) => strokeAt(track, progress, step));

      this.draw({
        whole,
        soft: strokes.flatMap((stroke) => stroke.soft),
        solid: strokes.flatMap((stroke) => stroke.solid),
      }, strokes.flatMap((stroke) => stroke.caps));
    };
    const tick = (): void => {
      const time = (performance.now() - started) / PASS_MS;

      if (time >= 1) {
        this.frame = null;
        this.draw(null, []);
        this.done();

        return;
      }

      paint(passEase(time));
      this.frame = requestAnimationFrame(tick);
    };

    paint(0);
    this.frame = requestAnimationFrame(tick);

    return whole;
  }

  /** End the move now, with every match whole again. */
  public stop(): void {
    if (this.frame === null) {
      return;
    }

    cancelAnimationFrame(this.frame);
    this.frame = null;
    this.draw(null, []);
  }
}
