/** Unsent changes, and what the room refused before them. */
export interface ChangesToMove {
  /** The room's whole document, without the refused changes. */
  room: Uint8Array;
  refused: readonly Uint8Array[];
  /** In the order they were made. */
  changes: readonly Uint8Array[];
  /** Must be new: the room would take a used id's letters for ones it has. */
  clientID: number;
}

/** One answer for each change, in the same order. */
export interface MovedChanges {
  /** The change for a document without the refused ones; null when nothing of it is left. */
  moved: (Uint8Array | null)[];
  /** The part that hangs on a refused change, under its old ids. */
  aside: (Uint8Array | null)[];
}

/** Hands the changes back as they are. */
export const moveChanges = ({ changes }: ChangesToMove): MovedChanges => ({
  moved: [...changes],
  aside: changes.map(() => null),
});
