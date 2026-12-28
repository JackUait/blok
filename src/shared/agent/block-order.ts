import type { MarkdownInParts, MarkdownPart } from './markdown-parts';

/** One block's place in reading order. */
export interface Place { id: string; depth: number }

/** What a run keeps of its blocks until one is written to. */
interface Kept {
  output?: string;
  canonical?: string;
  depth?: number;
  types?: readonly string[];
  /** The Markdown of the trees that start here, and the runs they go on into. */
  trees?: { made: MarkdownPart; by: MarkdownInParts; through: readonly Run[] };
}

/** A run of places. Only `kept` is filled in later: a write makes another run. */
interface Run {
  places: readonly Place[];
  ids: readonly string[];
  kept: Kept;
  /** How often a block here was written since the run last had a text. */
  writes: number;
}

const RUN = 64;
const MAX_RUN = 256;
/** Past this many moved blocks, a copy writes one list of them all, so the next copies stay cheap. */
const MAX_MOVED = 512;

const runOf = (places: readonly Place[], ids: readonly string[], writes: number): Run => ({ places, ids, kept: {}, writes });

const writesAfter = ({ kept, writes }: Run): number => (kept.output === undefined ? writes : 0) + 1;

/** The reading order of a document, in runs, so a write to one block redoes the work of one run. */
export class BlockOrder {
  private flat: readonly Place[] | null = null;

  /** `runAt` is shared by the copies, so nothing writes to it: `moved` has what this copy put in or took out (null) since. */
  private constructor(
    private runs: Run[],
    private readonly runAt: ReadonlyMap<string, number | null>,
    private readonly moved: Map<string, number | null> = new Map()
  ) {}

  public static of(places: readonly Place[]): BlockOrder {
    const runs = Array.from({ length: Math.ceil(places.length / RUN) }, (_, index) => {
      const run: Place[] = [];

      // No slice: Jint gives one room for the whole list, and it is kept as long as the run.
      for (const at of Array(Math.min(RUN, places.length - index * RUN)).keys()) {
        run.push(places[index * RUN + at]);
      }

      return runOf(run, run.map(place => place.id), run.length);
    });
    const runAt = new Map<string, number>();

    runs.forEach((run, index) => run.ids.forEach(id => runAt.set(id, index)));

    return new BlockOrder(runs, runAt);
  }

  public copy(): BlockOrder {
    const copy = this.moved.size > MAX_MOVED
      ? new BlockOrder([...this.runs], new Map([...this.runAt, ...this.moved]))
      : new BlockOrder([...this.runs], this.runAt, new Map(this.moved));

    copy.flat = this.flat;

    return copy;
  }

  public places(): readonly Place[] {
    this.flat ??= this.runs.flatMap(run => run.places);

    return this.flat;
  }

  /**
   * `make` for each run in order, which may fill in the run's other values, asked again only for a run with a written
   * block. `isNew`: most of the run was written since it last had a text, or it never had one.
   */
  public each<Name extends keyof Kept>(
    name: Name,
    make: (ids: readonly string[], kept: Kept, isNew: boolean) => NonNullable<Kept[Name]>
  ): Array<NonNullable<Kept[Name]>> {
    return this.runs.map(({ ids, kept, writes }) => {
      const known = kept[name];

      if (known !== undefined && known !== null) {
        return known;
      }
      const made = make(ids, kept, writes * 2 >= ids.length);

      Object.assign(kept, { [name]: made });

      return made;
    });
  }

  /**
   * `make` for each group of runs that holds whole trees, in order, asked again only when a run of the group was
   * written, or for another writer: `by` knows the tools, and an engine can serve one document with two sets of them.
   */
  public eachTrees(by: MarkdownInParts, make: (ids: readonly string[]) => MarkdownPart): MarkdownPart[] {
    const groups: Run[][] = [];

    for (const run of this.runs) {
      if (run.ids.length === 0) {
        continue;
      }
      if (groups.length === 0 || run.places[0].depth === 0) {
        groups.push([]);
      }
      groups[groups.length - 1].push(run);
    }

    return groups.map((runs) => {
      const [{ kept }] = runs;
      const { trees } = kept;

      if (trees !== undefined && trees.by === by && trees.through.length === runs.length - 1 && trees.through.every((run, index) => run === runs[index + 1])) {
        return trees.made;
      }
      const made = make(runs.flatMap(run => run.ids));

      kept.trees = { made, by, through: runs.slice(1) };

      return made;
    });
  }

  /** Characters of the Markdown kept here and not in `beside`. Most of a write's copy is the runs of what it was made from. */
  public treesSize(beside: BlockOrder | null): number {
    const shared = new Set(beside?.runs);

    return this.runs.reduce((sum, run) => shared.has(run) ? sum : sum + (run.kept.trees?.made.text.length ?? 0), 0);
  }

  /** The block's own values changed. */
  public touch(id: string): void {
    const found = this.find(id);

    if (found !== null) {
      this.runs[found.run] = runOf(found.at.places, found.at.ids, writesAfter(found.at));
    }
  }

  public depthOf(id: string): number | null {
    const found = this.find(id);

    return found === null ? null : found.at.places[found.index]?.depth ?? null;
  }

  /** Puts a block with no children right after another, or first. False: the order must be read again. */
  public insert(place: Place, afterId: string | null): boolean {
    const [first] = this.runs;
    const found = afterId === null ? null : this.find(afterId);

    if (first === undefined || this.find(place.id) !== null || (afterId !== null && found === null)) {
      return false;
    }
    const { at, run, index } = found ?? { at: first, run: 0, index: -1 };

    if (at.ids.length >= MAX_RUN) {
      return false;
    }
    this.runs[run] = runOf(
      [...at.places.slice(0, index + 1), place, ...at.places.slice(index + 1)],
      [...at.ids.slice(0, index + 1), place.id, ...at.ids.slice(index + 1)],
      writesAfter(at)
    );
    this.moved.set(place.id, run);
    this.flat = null;

    return true;
  }

  /** Takes out a block with no children. */
  public remove(id: string): void {
    const found = this.find(id);

    if (found !== null) {
      const { at, index, run } = found;

      this.runs[run] = runOf(
        [...at.places.slice(0, index), ...at.places.slice(index + 1)],
        [...at.ids.slice(0, index), ...at.ids.slice(index + 1)],
        writesAfter(at)
      );
      this.moved.set(id, null);
      this.flat = null;
    }
  }

  private find(id: string): { at: Run; run: number; index: number } | null {
    const moved = this.moved.get(id);
    const run = moved === undefined ? this.runAt.get(id) : moved;

    if (run === undefined || run === null) {
      return null;
    }
    const at = this.runs[run];

    return { at, run, index: at.ids.indexOf(id) };
  }
}
