import * as Y from 'yjs';

/** How the update format marks a gap between two letters of one client. */
const SKIP_REF = 10;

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

interface Range { from: number; to: number }

/** Where the letters of one change went. `shift` is null while they wait or have no place. */
interface Fate extends Range { shift: number | null }

type Deleted = Map<number, Range[]>;

/** Ranges come in rising order: changes are in the order they were made. */
class Fates {
  private readonly byClient = new Map<number, Fate[]>();

  public add(client: number, fate: Fate): void {
    const known = this.byClient.get(client);

    if (known === undefined) {
      this.byClient.set(client, [fate]);
    } else {
      known.push(fate);
    }
  }

  /** The first range that ends after `clock`. */
  public next(client: number, clock: number): Fate | undefined {
    const fates = this.byClient.get(client) ?? [];
    const range = { low: 0, high: fates.length };

    while (range.low < range.high) {
      const middle = (range.low + range.high) >>> 1;

      if (fates[middle].to > clock) {
        range.high = middle;
      } else {
        range.low = middle + 1;
      }
    }

    return fates[range.low];
  }

  public at({ client, clock }: Y.ID): Fate | undefined {
    const fate = this.next(client, clock);

    return fate !== undefined && fate.from <= clock ? fate : undefined;
  }
}

const addRange = (deleted: Deleted, client: number, range: Range): void => {
  const known = deleted.get(client);

  if (known === undefined) {
    deleted.set(client, [range]);
  } else {
    known.push(range);
  }
};

const encodeChange = (structs: readonly Y.Item[], deleted: Deleted): Uint8Array | null => {
  if (structs.length === 0 && deleted.size === 0) {
    return null;
  }

  // `writeLen` writes the plain number that the update format has here.
  const encoder = new Y.UpdateEncoderV1();
  const byClient = new Map<number, Y.Item[]>();

  structs.forEach((struct) => {
    byClient.set(struct.id.client, byClient.get(struct.id.client) ?? []);
    byClient.get(struct.id.client)?.push(struct);
  });
  encoder.writeLen(byClient.size);
  byClient.forEach((own, client) => {
    // A number is a gap: the letters in between went with the other half.
    const parts = own.flatMap((struct, index) => {
      const before = index === 0 ? undefined : own[index - 1];
      const gap = before === undefined ? 0 : struct.id.clock - before.id.clock - before.length;

      return gap === 0 ? [struct] : [gap, struct];
    });

    encoder.writeLen(parts.length);
    encoder.writeClient(client);
    encoder.writeLen(own[0].id.clock);
    parts.forEach((part) => {
      if (typeof part === 'number') {
        encoder.writeInfo(SKIP_REF);
        encoder.writeLen(part);
      } else {
        part.write(encoder, 0);
      }
    });
  });

  encoder.writeLen(deleted.size);
  deleted.forEach((ranges, client) => {
    encoder.writeLen(client);
    encoder.writeLen(ranges.length);
    ranges.forEach(({ from, to }) => {
      encoder.writeLen(from);
      encoder.writeLen(to - from);
    });
  });

  return encoder.toUint8Array();
};

/** Writes each change anew, as if the refused ones had never been made. */
export const moveChanges = ({ room, refused, changes, clientID }: ChangesToMove): MovedChanges => {
  // Without gc the refused and the deleted letters keep their neighbours.
  const doc = new Y.Doc({ gc: false });

  Y.applyUpdate(doc, room);

  // A change whose acknowledgement was lost is in the room already.
  const inRoom = Y.decodeStateVector(Y.encodeStateVector(doc));
  const isInRoom = ({ client, clock }: Y.ID): boolean => clock < (inRoom.get(client) ?? 0);

  [...refused, ...changes].forEach((update) => Y.applyUpdate(doc, update));

  const fates = new Fates();
  const clock = { next: 0 };
  const note = (structs: readonly (Y.Item | Y.GC | Y.Skip)[]): void => structs.forEach(({ id, length }) => {
    if (!isInRoom(id)) {
      fates.add(id.client, { from: id.clock, to: id.clock + length, shift: null });
    }
  });
  const decoded = changes.map((update) => Y.decodeUpdate(update));

  refused.forEach((update) => note(Y.decodeUpdate(update).structs));
  decoded.forEach(({ structs }) => note(structs));

  const isThere = ({ client, clock: at }: Y.ID): boolean => at < Y.getState(doc.store, client);

  const placeOf = (id: Y.ID): Y.ID | null => {
    const fate = fates.at(id);

    if (fate === undefined) {
      return id;
    }

    return fate.shift === null ? null : Y.createID(clientID, id.clock + fate.shift);
  };

  /** The nearest letter on that side that the room has, or that was moved before. */
  const neighbour = (id: Y.ID | null, side: 'left' | 'right'): Y.ID | null => {
    if (id === null) {
      return null;
    }

    const found = isThere(id) ? Y.getItem(doc.store, id) : null;
    const walk: { item: Y.Item | null; clock: number } = {
      item: found instanceof Y.Item ? found : null,
      clock: id.clock,
    };

    while (walk.item !== null) {
      const { item } = walk;
      const here = Y.createID(item.id.client, walk.clock);
      const place = placeOf(here);
      const fate = fates.at(here);

      if (place !== null || fate === undefined) {
        return place;
      }
      walk.clock = side === 'left' ? fate.from - 1 : fate.to;

      if (walk.clock < item.id.clock || walk.clock >= item.id.clock + item.length) {
        walk.item = item[side];
        walk.clock = (side === 'left' ? walk.item?.lastId.clock : walk.item?.id.clock) ?? 0;
      }
    }

    // An id nobody here knows stays as it is.
    return found === null ? id : null;
  };

  /** Where a letter hangs: a root name, the id of its container, or null when that is refused. */
  const containerOf = (id: Y.ID): string | Y.ID | null => {
    const item = isThere(id) ? Y.getItem(doc.store, id) : null;
    const parent = item instanceof Y.Item ? item.parent : null;

    if (parent === null || typeof parent === 'string' || parent instanceof Y.ID) {
      return null;
    }

    return parent._item === null ? Y.findRootTypeKey(parent) : placeOf(parent._item.id);
  };

  const rewritten = decoded.map(({ structs, ds }) => {
    const moved: Y.Item[] = [];
    const left: Y.Item[] = [];

    structs.forEach((struct) => {
      if (!(struct instanceof Y.Item) || isInRoom(struct.id)) {
        return;
      }

      const container = containerOf(struct.id);
      const fate = fates.at(struct.id);

      if (container === null || fate === undefined) {
        left.push(struct);

        return;
      }

      const origin = neighbour(struct.origin, 'left');
      const rightOrigin = neighbour(struct.rightOrigin, 'right');
      const held = Y.getItem(doc.store, struct.id);
      const id = Y.createID(clientID, clock.next);

      moved.push(new Y.Item(id, null, origin, null, rightOrigin, container as unknown as Y.ID, held.parentSub, struct.content));
      fate.shift = clock.next - struct.id.clock;
      clock.next += struct.length;
    });

    return { moved, left, ds };
  });

  const split = rewritten.map(({ moved, left, ds }, index) => {
    const isKnown = decoded[index].structs.length > 0 && moved.length === 0 && left.length === 0
      && decoded[index].structs.every(({ id }) => isInRoom(id));

    if (isKnown) {
      return { moved: changes[index], aside: null };
    }

    const kept: Deleted = new Map();
    const gone: Deleted = new Map();

    ds.clients.forEach((ranges, client) => ranges.forEach(({ clock: from, len }) => {
      const at = { clock: from };

      while (at.clock < from + len) {
        const fate = fates.next(client, at.clock);
        const inside = fate !== undefined && fate.from <= at.clock;
        const to = Math.min(from + len, inside ? fate.to : fate?.from ?? Infinity);

        if (!inside) {
          addRange(kept, client, { from: at.clock, to });
        } else if (fate.shift === null) {
          addRange(gone, client, { from: at.clock, to });
        } else {
          addRange(kept, clientID, { from: at.clock + fate.shift, to: to + fate.shift });
        }
        at.clock = to;
      }
    }));

    return { moved: encodeChange(moved, kept), aside: encodeChange(left, gone) };
  });

  doc.destroy();

  return { moved: split.map((one) => one.moved), aside: split.map((one) => one.aside) };
};
