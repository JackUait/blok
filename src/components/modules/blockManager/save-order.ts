/** How long a finished save waits for one that started before it. A tool's save() may never end. */
export const LONGEST_WAIT_MS = 100;

/** Where a save stands among the saves of its block. */
export class SavePlace {
  /** A newer save landed first, so what this one read is out of date. */
  public isOvertaken = false;

  /** Others waited long enough: nobody waits for it again. */
  public isLate = false;

  private hasLeft = false;
  private wait: { over: Promise<void>; end: () => void } | null = null;

  /**
   * @param places - the places of the block's saves, in order
   * @param onOvertaken - called when this save will write nothing any more
   */
  constructor(private readonly places: Set<SavePlace>, private readonly onOvertaken?: () => void) {
    places.add(this);
  }

  /** The save landed, or never will. */
  public leave(): void {
    this.hasLeft = true;
    this.places.delete(this);
    this.wait?.end();
  }

  /**
   * Wait for the saves before this one.
   * @returns undefined when there are none, so that typing waits for nothing
   */
  public waitForTurn(): Promise<unknown> | undefined {
    const before = this.placesBefore().filter((place) => !place.isLate);

    return before.length === 0 ? undefined : Promise.all(before.map((place) => place.whenLeftOrLate()));
  }

  /** This save lands now: those still running before it must not write any more. */
  public overtake(): void {
    for (const place of this.placesBefore()) {
      place.isOvertaken = true;
      place.onOvertaken?.();
    }
  }

  private placesBefore(): SavePlace[] {
    if (this.hasLeft) {
      return [];
    }
    const places = [...this.places];

    return places.slice(0, places.indexOf(this));
  }

  /** The timer starts with the first save that waits, so a save nobody waits for has none. */
  private whenLeftOrLate(): Promise<void> {
    if (this.wait !== null) {
      return this.wait.over;
    }
    const wait = { over: Promise.resolve(), end: (): void => undefined };

    wait.over = new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.isLate = true;
        resolve();
      }, LONGEST_WAIT_MS);

      wait.end = (): void => {
        clearTimeout(timer);
        resolve();
      };
    });
    this.wait = wait;

    return wait.over;
  }
}

/** Makes the writes of one block land in the order its saves started. */
export class SaveOrder {
  private readonly placesByBlock = new Map<string, Set<SavePlace>>();

  /**
   * Take the last place among the block's saves.
   * @param blockId - the block
   * @param onOvertaken - called when the save will write nothing any more
   */
  public take(blockId: string, onOvertaken?: () => void): SavePlace {
    const places = this.placesByBlock.get(blockId) ?? new Set<SavePlace>();

    this.placesByBlock.set(blockId, places);

    return new SavePlace(places, onOvertaken);
  }

  /**
   * Give a place up.
   * @param blockId - the block
   * @param place - its place
   */
  public leave(blockId: string, place: SavePlace): void {
    place.leave();
    if (this.placesByBlock.get(blockId)?.size === 0) {
      this.placesByBlock.delete(blockId);
    }
  }
}
