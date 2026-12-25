/** Rows of one stretch. Without `heights` they all share its size evenly. */
interface Rows {
  count: number;
  size: number;
  heights: number[] | null;
}

const PIECE = 512;

/** For rows nobody measured: one line of text with its spaces. */
const LINE = 38;

const sum = (heights: readonly number[]): number => heights.reduce((total, height) => total + height, 0);

const measured = (heights: number[]): Rows => ({ count: heights.length, size: sum(heights), heights });

const even = (count: number, size: number): Rows => ({ count, size, heights: null });

/**
 * Stretches in order, found by row number or by height. A change marks the
 * places after it as unknown; the next question works them out again, once for
 * any number of changes. The cost follows the number of stretches, not of rows.
 */
class Stretches {
  private readonly chunks: Rows[] = [];
  private readonly rows: number[] = [ 0 ];
  private readonly tops: number[] = [ 0 ];
  /** Chunks before this one have a known end. */
  private settled = 0;

  /** The stretches. Change them only through {@link splice}. */
  public get list(): readonly Rows[] {
    return this.chunks;
  }

  /** All rows. */
  public get count(): number {
    this.settle();

    return this.rows[this.chunks.length];
  }

  /** The room all rows take. */
  public get size(): number {
    this.settle();

    return this.tops[this.chunks.length];
  }

  /** The first row of stretch `at`. */
  public rowOf(at: number): number {
    this.settle();

    return this.rows[at];
  }

  /** Where stretch `at` starts. */
  public topOf(at: number): number {
    this.settle();

    return this.tops[at];
  }

  /** The last stretch that starts at or before `row`. */
  public atRow(row: number): number {
    this.settle();

    return this.last(this.rows, row);
  }

  /** The last stretch that starts at or above `y`. */
  public atTop(y: number): number {
    this.settle();

    return this.last(this.tops, y);
  }

  /** Must be called after the count or the size of stretch `at` changed. */
  public changed(at: number): void {
    this.settled = Math.min(this.settled, at);
  }

  /** Array splice for the stretches. */
  public splice(at: number, remove: number, ...added: Rows[]): void {
    this.chunks.splice(at, remove, ...added);
    this.changed(at);
  }

  private last(starts: readonly number[], value: number): number {
    const range = { low: 0, high: this.chunks.length - 1 };

    while (range.low < range.high) {
      const middle = Math.ceil((range.low + range.high) / 2);

      if (starts[middle] <= value) {
        range.low = middle;
      } else {
        range.high = middle - 1;
      }
    }

    return Math.max(range.low, 0);
  }

  private settle(): void {
    while (this.settled < this.chunks.length) {
      const at = this.settled;
      const chunk = this.chunks[at];

      this.rows[at + 1] = this.rows[at] + chunk.count;
      this.tops[at + 1] = this.tops[at] + chunk.size;
      this.settled = at + 1;
    }
  }
}

/**
 * Heights and places of the rows of a list, by row number. A row's height runs
 * from its top to the next row's top, so a gap or an overlap counts once.
 *
 * Rows nobody measured are one stretch with a shared height, so a list of a
 * million rows starts as one record. Every answer is an estimate until its rows
 * are measured: check it on the page where a pixel matters.
 */
export class HeightList {
  private readonly index = new Stretches();

  constructor(count = 0, private readonly line = LINE) {
    this.insert(0, count);
  }

  /** How many rows. */
  public get count(): number {
    return this.index.count;
  }

  /** The height of all rows. */
  public get height(): number {
    return this.index.size;
  }

  /** Where a row starts. `count` gives the end of the list. */
  public topOf(row: number): number {
    if (row >= this.count) {
      return this.height;
    }

    const at = this.index.atRow(row);
    const { count, size, heights } = this.index.list[at];
    const inside = row - this.index.rowOf(at);

    return this.index.topOf(at) + (heights === null ? size * inside / count : sum(heights.slice(0, inside)));
  }

  /** A row's height. */
  public heightOf(row: number): number {
    const at = this.index.atRow(row);
    const { count, size, heights } = this.index.list[at];

    return heights === null ? size / count : heights[row - this.index.rowOf(at)];
  }

  /** The row drawn at height `y`; the first or the last row past the ends. A row without a height is passed over, except at the ends. */
  public rowAt(y: number): number {
    if (this.count === 0) {
      return -1;
    }

    const at = this.index.atTop(Math.min(Math.max(y, 0), this.height));
    const { count, size, heights } = this.index.list[at];
    const inside = y - this.index.topOf(at);
    const first = this.index.rowOf(at);

    if (heights === null) {
      return first + (size === 0 ? 0 : Math.min(Math.max(Math.floor(inside / size * count), 0), count - 1));
    }

    const walk = { row: 0, bottom: heights[0] };

    while (walk.bottom <= inside && walk.row < count - 1) {
      walk.row++;
      walk.bottom += heights[walk.row];
    }

    return first + walk.row;
  }

  /** Writes a measured height. */
  public setHeight(row: number, height: number): void {
    this.fit(row, row + 1, height);
  }

  /** Writes the height the rows `[from, to)` take together: they share it evenly. */
  public fit(from: number, to: number, height: number): void {
    if (to <= from || Math.abs(this.topOf(to) - this.topOf(from) - height) < 0.01) {
      return;
    }

    const share = Math.max(height, 0) / (to - from);
    const first = this.piece(from);
    const last = this.piece(to - 1);

    this.write(first, from, to, share);
    if (first < last) {
      this.write(last, from, to, share);
    }
    if (last - first > 1) {
      const count = this.index.rowOf(last) - this.index.rowOf(first + 1);

      this.index.splice(first + 1, last - first - 1, even(count, count * share));
    }
  }

  /** Adds `count` rows before row `row`. */
  public insert(row: number, count: number, height: number = this.line): void {
    if (count <= 0) {
      return;
    }
    if (count > PIECE || this.count === 0) {
      const at = this.index.atRow(row);
      const near = this.index.list.slice(at, at + 1);
      const inside = Math.min(row, this.count) - this.index.rowOf(at);

      this.index.splice(at, 1,
        ...near.flatMap((rows) => this.cut(rows, 0, inside)),
        even(count, count * height),
        ...near.flatMap((rows) => this.cut(rows, inside, rows.count)));

      return;
    }

    const at = this.piece(Math.min(row, this.count - 1));
    const heights = this.index.list[at].heights ?? [];

    heights.splice(row - this.index.rowOf(at), 0, ...Array.from({ length: count }, () => height));

    const middle = heights.length > 2 * PIECE ? PIECE : heights.length;

    this.index.splice(at, 1, ...[heights.slice(0, middle), heights.slice(middle)].filter((part) => part.length > 0).map(measured));
  }

  /** Removes `count` rows from row `row` on. */
  public remove(row: number, count: number): void {
    const end = Math.min(row + count, this.count);

    if (end <= row) {
      return;
    }

    const first = this.piece(row);
    const last = this.piece(end - 1);
    const before = this.index.list[first];
    const after = this.index.list[last];

    this.index.splice(first, last - first + 1,
      ...this.cut(before, 0, row - this.index.rowOf(first)),
      ...this.cut(after, end - this.index.rowOf(last), after.count));
    this.join(first);
  }

  /** The part `[from, to)` of a stretch. */
  private cut({ count, size, heights }: Rows, from: number, to: number): Rows[] {
    if (to <= from) {
      return [];
    }

    return [ heights === null ? even(to - from, size * (to - from) / count) : measured(heights.slice(from, to)) ];
  }

  /** Small neighbors become one stretch, or many edits would leave many crumbs. */
  private join(at: number): void {
    const from = Math.max(at - 1, 0);
    const near = this.index.list.slice(from, at + 2);
    const rows = near.reduce((total, { count }) => total + count, 0);

    if (near.length > 1 && rows <= PIECE) {
      this.index.splice(from, near.length, measured(near.flatMap((chunk) => this.heightsOf(chunk))));
    }
  }

  private heightsOf({ count, size, heights }: Rows): number[] {
    return heights ?? Array.from({ length: count }, () => size / count);
  }

  /** The stretch of at most {@link PIECE} rows around `row`, with a height for each. */
  private piece(row: number): number {
    const at = this.index.atRow(row);
    const rows = this.index.list[at];

    if (rows.heights !== null) {
      return at;
    }

    const from = Math.floor((row - this.index.rowOf(at)) / PIECE) * PIECE;
    const to = Math.min(from + PIECE, rows.count);
    const before = this.cut(rows, 0, from);

    this.index.splice(at, 1, ...before, ...this.cut(rows, from, to).map((part) => measured(this.heightsOf(part))), ...this.cut(rows, to, rows.count));

    return at + before.length;
  }

  private write(at: number, from: number, to: number, height: number): void {
    const rows = this.index.list[at];
    const start = this.index.rowOf(at);

    rows.heights?.fill(height, Math.max(from - start, 0), Math.max(to - start, 0));
    rows.size = sum(rows.heights ?? []);
    this.index.changed(at);
  }
}
