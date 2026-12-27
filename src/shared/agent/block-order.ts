/** One block's place in reading order. */
export interface Place { id: string; depth: number }

/** What a run keeps of its blocks until one is written to. */
interface Kept {
  output?: string;
  canonical?: string;
  depth?: number;
  types?: readonly string[];
}

/** A run of places. Only `kept` is filled in later: a write makes another run. */
interface Run { places: readonly Place[]; ids: readonly string[]; kept: Kept }

const RUN = 64;
const MAX_RUN = 256;

const runOf = (places: readonly Place[], ids: readonly string[] = places.map(place => place.id)): Run => ({ places, ids, kept: {} });

/** The reading order of a document, in runs, so a write to one block redoes the work of one run. */
export class BlockOrder {
  private flat: readonly Place[] | null = null;
  /** Ids `find` looked for in every run in vain: another copy has them. */
  private readonly missing = new Set<string>();

  /** `runAt` is a hint shared by copies that may differ, so `find` checks what it says. */
  private constructor(private runs: Run[], private readonly runAt: Map<string, number>) {}

  public static of(places: readonly Place[]): BlockOrder {
    const runs = Array.from({ length: Math.ceil(places.length / RUN) }, (_, index) => runOf(places.slice(index * RUN, (index + 1) * RUN)));
    const runAt = new Map<string, number>();

    runs.forEach((run, index) => run.ids.forEach(id => runAt.set(id, index)));

    return new BlockOrder(runs, runAt);
  }

  public copy(): BlockOrder {
    const copy = new BlockOrder([...this.runs], this.runAt);

    copy.flat = this.flat;

    return copy;
  }

  public places(): readonly Place[] {
    this.flat ??= this.runs.flatMap(run => run.places);

    return this.flat;
  }

  /** `make` for each run in order, which may fill in the run's other values, asked again only for a run with a written block. */
  public each<Name extends keyof Kept>(name: Name, make: (ids: readonly string[], kept: Kept) => NonNullable<Kept[Name]>): Array<NonNullable<Kept[Name]>> {
    return this.runs.map(({ ids, kept }) => {
      const known = kept[name];

      if (known !== undefined && known !== null) {
        return known;
      }
      const made = make(ids, kept);

      Object.assign(kept, { [name]: made });

      return made;
    });
  }

  /** The block's own values changed. */
  public touch(id: string): void {
    const found = this.find(id);

    if (found !== null) {
      this.runs[found.run] = { ...found.at, kept: {} };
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
      [...at.ids.slice(0, index + 1), place.id, ...at.ids.slice(index + 1)]
    );
    this.runAt.set(place.id, run);
    this.missing.delete(place.id);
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
        [...at.ids.slice(0, index), ...at.ids.slice(index + 1)]
      );
      this.flat = null;
    }
  }

  private find(id: string): { at: Run; run: number; index: number } | null {
    const hint = this.runAt.get(id);

    // Every copy writes the ids it adds, so an id with no hint is in none.
    if (hint === undefined) {
      return null;
    }
    const inRun = (run: number): { at: Run; run: number; index: number } | null => {
      const at = this.runs[run];
      const index = at?.ids.indexOf(id) ?? -1;

      return at === undefined || index < 0 ? null : { at, run, index };
    };
    const hinted = inRun(hint);

    if (hinted !== null) {
      return hinted;
    }
    if (this.missing.has(id)) {
      return null;
    }
    for (const [run, { ids }] of this.runs.entries()) {
      if (ids.includes(id)) {
        return inRun(run);
      }
    }
    this.missing.add(id);

    return null;
  }
}
