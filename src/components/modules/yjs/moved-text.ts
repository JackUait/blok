import * as Y from 'yjs';

import { GRID_ROWS_KEY } from './serializer';
import { diffText } from './text-diff';
import { canonicalMarks } from '../../../shared/rich-text/html-to-segments';
import { normalizeMarkValue } from '../../../shared/rich-text/delta';

/**
 * Text that a merge or a split carries to another block.
 *
 * Yjs cannot move characters: a merge copies the text and deletes the block,
 * a split deletes the tail and types it into a new block. So what a second
 * person typed into the old place stays behind, or goes with the deleted
 * block. The person who typed it is the only one who acts here: exactly one
 * peer carries each character over, so nothing is doubled.
 *
 * Nothing is stored for this. A move is read from the transaction itself.
 *
 * A peer can also delete a block without moving its text, and undo that later.
 * Undo brings back what that peer had seen. So the editor that wrote the rest
 * keeps it in memory, and puts it back once the block is there again.
 */

type Marks = Record<string, unknown>;
type DeleteSet = ReturnType<typeof Y.createDeleteSet>;

/** One character or one embed, with the identity Yjs gave it. */
interface Unit {
  client: number;
  clock: number;
  char: string;
  embed?: Marks;
  marks: Marks;
  /** Deleted by the time the transaction ended. */
  deleted: boolean;
}

interface Spot {
  blockId: string;
  field: string;
}

/** Text to put into another block. `after` is the unit it follows; null means before `before`. */
interface Carry {
  units: Unit[];
  after: Unit | null;
  before: Unit;
}

/** One move of text this editor made itself, kept to notice a peer moving the same text. */
interface OwnMove {
  kind: 'merge' | 'split' | 'carry';
  source: string;
  /** Each moved unit: what it was, and its copy as this editor's later moves left it. */
  units: Array<{ from: Unit; copy: Unit; spot: Spot }>;
  /** The block a split made for its tail. */
  made: string | null;
  /** What undoing the move brings back. */
  restores: DeleteSet;
  /** Something deleted before this move: an update that names it lists every deletion there is. */
  older: { client: number; clock: number } | null;
}

/** Work one remote update left for this editor. */
interface Relocation {
  from: Spot;
  to: Spot;
  carries: Carry[];
  /** Units to delete from `from`: a second copy, or text that moves on. */
  drop: Unit[];
  /** The block `from` is a second copy of a split's tail: remove it once empty. */
  removeWhenEmpty: boolean;
  /** `from`'s text before the update, and where each unit of it is in `to`. */
  shown: Unit[];
  twin: Map<string, Unit>;
  /** What `to` starts with, for a caret at the start of the moved text. */
  start: Unit;
  /** The units before this index stay in `from` (a split's head). */
  stays: number;
  /** What undoing this editor's own move must no longer bring back. */
  settled: DeleteSet | null;
}

/** A step into a block's nested values: a map key, or an element of an array that had `of` elements. */
type Step = string | { index: number; of: number };

/** What a peer had not seen of this editor's when it deleted a block. */
interface LeftBehind {
  blockId: string;
  texts: Array<{ field: string; shown: Unit[]; known: Unit[]; unseen: ReadonlySet<string> }>;
  values: Array<{ path: Step[]; id: { client: number; clock: number }; make: () => unknown }>;
}

/**
 * A place in a text, counted from both ends. An embed is one unit here and any
 * length on screen, so `after` is the exact one when an embed stands before.
 */
export interface TextPlace {
  before: number;
  after: number;
}

/** Where a caret of the moved text belongs now. */
export interface MovedCaret {
  blockId: string;
  place: TextPlace;
  /** Count from the end: an embed stands before the caret. */
  fromEnd: boolean;
}

export interface MovedTextResult {
  /** The blocks whose text this editor just carried on. */
  changed: boolean;
  /** Follows an offset into a block's old text. Null: it did not move. */
  follow: (blockId: string, place: TextPlace) => MovedCaret | null;
}

export interface MovedTextHost {
  blocks: () => Y.Map<Y.Map<unknown>>;
  /** Runs one write; `typedIn` is a unit whose undo step it belongs to. */
  write: (fn: () => void, typedIn: { client: number; clock: number } | null) => void;
  removeBlock: (id: string) => void;
  /** Whether nothing stands between the two blocks in the page. */
  areNeighbours: (id: string, otherId: string) => boolean;
  /** False when only a part of the page is here: a peer's state then lists a part of the deletions. */
  isWhole: () => boolean;
  /** This editor's undo must not bring these items back: a peer's copy stands for them. */
  forgetDeleted: (deleted: DeleteSet) => void;
}

/** One embed in a string that is compared character by character. */
const EMBED = '￼';
const NBSP = /\u00a0/g;
const OWN_MOVES_KEPT = 50;
const BLOCKS_KEPT = 50;

const keyOf = (unit: { client: number; clock: number }): string => `${unit.client}:${unit.clock}`;
const project = (units: readonly Unit[]): string => units.map((unit) => unit.char).join('').replace(NBSP, ' ');
/** The ids of `units` as Yjs writes a delete set. */
const setOf = (units: readonly Unit[]): DeleteSet => {
  const set = Y.createDeleteSet();

  units.forEach(({ client, clock }) => set.clients.set(client, [...set.clients.get(client) ?? [], { clock, len: 1 }]));

  return Y.mergeDeleteSets([set]);
};
const isIn = (set: DeleteSet, unit: { client: number; clock: number }): boolean =>
  Y.isDeleted(set, Y.createID(unit.client, unit.clock));

/** Whether `set` names every item of `wanted`. */
const holdsAll = (set: DeleteSet, wanted: DeleteSet): boolean =>
  [...wanted.clients].every(([client, ranges]) => ranges.every(({ clock, len }) =>
    Array.from({ length: len }, (_, i) => clock + i).every((at) => isIn(set, { client, clock: at }))));

const itemsOf = (text: Y.Text | Y.Array<unknown>): Y.Item[] => {
  const items: Y.Item[] = [];
  const cursor = { item: text._start };

  while (cursor.item !== null) {
    items.push(cursor.item);
    cursor.item = cursor.item.right;
  }

  return items;
};

/** Every unit of a text in order, the ones deleted in the running transaction included. */
const unitsOf = (text: Y.Text): Unit[] => {
  const units: Unit[] = [];
  const marks = new Map<string, unknown>();

  itemsOf(text).forEach(({ content, id, deleted }) => {
    if (content instanceof Y.ContentFormat) {
      // A deleted mark still counts when its text went with it in this transaction.
      if (content.value === null) {
        marks.delete(content.key);
      } else {
        marks.set(content.key, content.value);
      }
    } else if (content instanceof Y.ContentString) {
      const runMarks = Object.fromEntries(marks);

      content.str.split('').forEach((char, i) => units.push({ client: id.client, clock: id.clock + i, char, marks: runMarks, deleted }));
    } else if (content instanceof Y.ContentEmbed) {
      units.push({ client: id.client, clock: id.clock, char: EMBED, embed: content.embed as Marks, marks: Object.fromEntries(marks), deleted });
    }
  });

  return units;
};

const textFieldsOf = (yblock: unknown): Array<{ field: string; text: Y.Text }> => {
  const item = yblock instanceof Y.Map ? yblock._map.get('data') : undefined;
  const data = item?.content instanceof Y.ContentType ? item.content.type : null;

  if (!(data instanceof Y.Map)) {
    return [];
  }

  return [...data._map].flatMap(([field, entry]) => {
    const text = entry.content instanceof Y.ContentType ? entry.content.type : null;

    return text instanceof Y.Text ? [{ field, text }] : [];
  });
};

/**
 * The nested values of a block a peer deleted that `isUnseen` finds, each with
 * the way to it. A new row of a grid is left out: its place is in another value.
 */
const unseenValues = (item: Y.Item, path: Step[], isUnseen: (item: Y.Item) => boolean): LeftBehind['values'] => {
  const { content, id } = item;
  const unseen = isUnseen(item);

  if (!(content instanceof Y.ContentType)) {
    const value: unknown = content.getContent().at(-1);

    return unseen && !(content instanceof Y.ContentDeleted) ? [{ path, id, make: () => value }] : [];
  }

  const { type } = content;

  if (type instanceof Y.Text) {
    const make = (): unknown => (type instanceof Y.XmlText ? new Y.XmlText() : new Y.Text());

    return unseen ? [{ path, id, make }] : [];
  }
  if (type instanceof Y.Map) {
    const isRows = path.at(-1) === GRID_ROWS_KEY;

    return [...type._map].filter(([, entry]) => !isRows || !isUnseen(entry))
      .flatMap(([key, entry]) => unseenValues(entry, [...path, key], isUnseen));
  }

  // An array this editor made as a whole has no elements to find again.
  return type instanceof Y.Array && !unseen ? unseenElements(type, path, isUnseen) : [];
};

const unseenElements = (array: Y.Array<unknown>, path: Step[], isUnseen: (item: Y.Item) => boolean): LeftBehind['values'] => {
  const items = itemsOf(array).filter((item) => item.content instanceof Y.ContentType && !isUnseen(item));

  return items.flatMap((item, index) => unseenValues(item, [...path, { index, of: items.length }], isUnseen));
};

/** What one transaction did, read before Yjs frees the deleted text. */
class Change {
  public readonly removed = new Set<string>();
  /** The blocks shown before that are gone, also when the change put a new one in their place, as an undo does. */
  public readonly gone = new Map<string, unknown>();
  public readonly added = new Set<string>();
  /** Live texts this transaction wrote into. */
  public readonly written: Array<Spot & { text: Y.Text }> = [];
  private runs: Array<Spot & { units: Unit[] }> | null = null;

  constructor(public readonly transaction: Y.Transaction, private readonly blocks: Y.Map<Y.Map<unknown>>) {
    const keys = transaction.changed.get(blocks as unknown as Y.AbstractType<Y.YEvent<Y.AbstractType<unknown>>>) ?? new Set();

    keys.forEach((id) => {
      const item = id === null ? undefined : blocks._map.get(id);

      if (id === null || item === undefined) {
        return;
      }
      if (item.deleted && Y.isDeleted(transaction.deleteSet, item.id)) {
        this.removed.add(id);
      } else if (!item.deleted && this.isNew(item.id)) {
        this.added.add(id);
        textFieldsOf(blocks.get(id)).forEach(({ field, text }) => this.written.push({ blockId: id, field, text }));
      }

      const before = this.shownBefore(item);

      if (before !== null && Y.isDeleted(transaction.deleteSet, before.id)) {
        this.gone.set(id, before.content instanceof Y.ContentType ? before.content.type : undefined);
      }
    });

    transaction.changed.forEach((_keys, type) => {
      const spot = type instanceof Y.Text ? this.spotOf(type) : null;

      if (spot !== null && type instanceof Y.Text && !this.added.has(spot.blockId)) {
        this.written.push({ ...spot, text: type });
      }
    });
  }

  public isNew(id: { client: number; clock: number }): boolean {
    return id.clock >= (this.transaction.beforeState.get(id.client) ?? 0);
  }

  public get deletions(): DeleteSet {
    return this.transaction.deleteSet;
  }

  /** The value an entry had before the transaction: a new value links to the one it replaced. */
  private shownBefore(item: Y.Item | null): Y.Item | null {
    const at = { item };

    while (at.item !== null && this.isNew(at.item.id)) {
      at.item = at.item.left;
    }

    return at.item;
  }

  /** Shown before the transaction. */
  public wasShown(unit: Unit): boolean {
    return !this.isNew(unit) && (!unit.deleted || isIn(this.transaction.deleteSet, unit));
  }

  /** A value the page had before the transaction, not one that was removed earlier. */
  public hadValue({ id, deleted }: Y.Item): boolean {
    return !this.isNew(id) && (!deleted || isIn(this.transaction.deleteSet, id));
  }

  /** Runs of live text this transaction inserted, per written text. Read once: a big change asks per removed block. */
  public insertedRuns(): Array<Spot & { units: Unit[] }> {
    this.runs ??= this.readRuns();

    return this.runs;
  }

  private readRuns(): Array<Spot & { units: Unit[] }> {
    return this.written.flatMap(({ blockId, field, text }) => {
      const runs: Array<Spot & { units: Unit[] }> = [];
      const open: { run: Unit[] | null } = { run: null };

      unitsOf(text).filter((unit) => !unit.deleted).forEach((unit) => {
        if (!this.isNew(unit)) {
          open.run = null;

          return;
        }
        if (open.run === null || open.run[0].client !== unit.client) {
          open.run = [];
          runs.push({ blockId, field, units: open.run });
        }
        open.run.push(unit);
      });

      return runs;
    });
  }

  private spotOf(text: Y.Text): Spot | null {
    const data = text._item?.parent;
    const yblock = data instanceof Y.Map ? data._item?.parent : null;
    const field = text._item?.parentSub ?? null;
    const id = yblock instanceof Y.Map && yblock.parent === this.blocks ? yblock._item?.parentSub ?? null : null;
    const live = text._item !== null && !text._item.deleted && yblock instanceof Y.Map && yblock._item?.deleted === false;

    return live && id !== null && field !== null ? { blockId: id, field } : null;
  }
}

/** Letters in a row that do not match by chance. */
const CLOSE_PIECE = 3;

/**
 * Pairs each unit of `source` with its copy in `run`; null when `run` is not a
 * copy. A copy made elsewhere can hold more: what that person still saw in the
 * middle of the text. It can miss only units `mayMiss` allows; a 'close' copy
 * can miss any, but then most of the text must be there, in longer pieces or with little in between.
 */
const pairCopy = (source: readonly Unit[], run: readonly Unit[], mayMiss: ((unit: Unit) => boolean) | 'exact' | 'close'): Map<string, Unit> | null => {
  const from = project(source);
  const to = project(run);

  if (from === '') {
    return null;
  }

  const at = to.indexOf(from);

  if (at !== -1) {
    return new Map(source.map((unit, i) => [keyOf(unit), run[at + i]]));
  }

  if (mayMiss === 'exact') {
    return null;
  }

  const pairs = new Map<string, Unit>();
  const cursor = { from: 0, to: 0 };
  const missing: Unit[] = [];
  const pieces: number[] = [];
  const keep = (until: number): void => {
    pieces.push(until - cursor.from);
    for (; cursor.from < until; cursor.from += 1, cursor.to += 1) {
      pairs.set(keyOf(source[cursor.from]), run[cursor.to]);
    }
  };

  diffText(from, to, { markup: false }).forEach((edit) => {
    keep(edit.index);
    missing.push(...source.slice(cursor.from, cursor.from + edit.remove));
    cursor.from += edit.remove;
    cursor.to += edit.insert.length;
  });
  keep(source.length);

  if (mayMiss === 'close') {
    // Two unrelated lines share many single letters, but few longer pieces. They count when little else was written.
    const isMost = pairs.size >= 2 * (run.length - pairs.size);
    const told = pieces.filter((length) => isMost || length >= CLOSE_PIECE).reduce((sum, length) => sum + length, 0);

    return told > 0 && told >= source.length - told ? pairs : null;
  }

  return pairs.size > 0 && pairs.size >= missing.length && missing.every(mayMiss) ? pairs : null;
};

/** Groups the units with no copy by the copied unit they follow. */
const carriesFor = (shown: readonly Unit[], twin: ReadonlyMap<string, Unit>, isCarried: (unit: Unit) => boolean, start: Unit): Carry[] => {
  const carries: Carry[] = [];
  const at: { after: Unit | null; open: Carry | null } = { after: null, open: null };

  shown.forEach((unit) => {
    const copy = twin.get(keyOf(unit));

    if (copy !== undefined) {
      at.after = copy;
      at.open = null;
    } else if (isCarried(unit)) {
      if (at.open === null) {
        at.open = { units: [], after: at.after, before: start };
        carries.push(at.open);
      }
      at.open.units.push(unit);
    }
  });

  return carries;
};

/** How many of the sorted `values` are not above `limit`. */
const countUpTo = <T>(values: readonly T[], limit: number, of: (value: T) => number): number => {
  const range = { from: 0, to: values.length };

  while (range.from < range.to) {
    const middle = Math.floor((range.from + range.to) / 2);

    if (of(values[middle]) <= limit) {
      range.from = middle + 1;
    } else {
      range.to = middle;
    }
  }

  return range.from;
};

/**
 * What a peer knew of this editor's own writes when it wrote its text. Its
 * delete list alone does not say: a peer that merged a block away and then
 * received new text for it lists that text as deleted, unseen.
 */
class PeerSight {
  /** Own clock after each local transaction: a peer gets all of one or nothing. */
  private readonly ends: number[] = [];
  /** The first thing this editor deleted, and its own clock then. */
  private firstDeleted: { client: number; clock: number; at: number } | null = null;
  /**
   * By peer, oldest first: from its clock `from` on it knew the own units below
   * `seen`. Holds the steps of its last transaction and the one before them:
   * older ones answer nothing more.
   */
  private readonly known = new Map<number, Array<{ from: number; seen: number }>>();
  /** What the noted transaction wrote. Read once: every removed block asks. */
  private readonly texts = new Map<string, Unit[][] | 'unknown'>();

  public reset(): void {
    this.ends.length = 0;
    this.firstDeleted = null;
    this.known.clear();
    this.texts.clear();
  }

  /** Call for every transaction, before Yjs frees deleted text. */
  public note(transaction: Y.Transaction): void {
    this.texts.clear();
    if (transaction.local) {
      this.noteOwn(transaction);
    } else {
      transaction.afterState.forEach((end, client) => this.notePeer(transaction, client, end));
    }
  }

  /**
   * Whether an update that lists `unit` as deleted cannot be a whole state: one
   * from a peer that has the unit would list the older deletion too.
   */
  public namesOnlyItsOwn(deleted: DeleteSet, unit: Unit): boolean {
    return this.firstDeleted !== null && unit.clock >= this.firstDeleted.at && !isIn(deleted, this.firstDeleted);
  }

  /**
   * The texts the peers of this transaction wrote before they proved that they
   * had the own unit at `clock`. A copy made without that unit is one of them,
   * also when it moved on later. Null: some of it is gone, so nobody can tell.
   */
  public writtenBefore(transaction: Y.Transaction, clock: number): Unit[][] | null {
    const parts = [...transaction.afterState].flatMap(([client, end]) => {
      const start = transaction.beforeState.get(client) ?? 0;
      const steps = this.known.get(client) ?? [];
      const until = Math.min(end, steps[countUpTo(steps, clock, ({ seen }) => seen)]?.from ?? end);

      return client === transaction.doc.clientID || until <= start ? [] : [this.textsBetween(transaction, { client, start, until })];
    });

    return parts.some((part) => part === null) ? null : parts.flatMap((part) => part ?? []);
  }

  /** The own units below this clock were on the screen of every peer of this transaction before it. */
  public provenBefore(transaction: Y.Transaction): number {
    const proven = [...transaction.afterState].flatMap(([client, end]) => {
      const start = transaction.beforeState.get(client) ?? 0;
      const steps = this.known.get(client) ?? [];

      return client === transaction.doc.clientID || end === start ? [] : [steps[countUpTo(steps, start - 1, ({ from }) => from) - 1]?.seen ?? 0];
    });

    return proven.length === 0 ? 0 : Math.min(...proven);
  }

  /** What one peer wrote in a stretch of its clock, by text. */
  private textsBetween(transaction: Y.Transaction, { client, start, until }: { client: number; start: number; until: number }): Unit[][] | null {
    const key = `${client}:${until}`;

    const found = this.texts.get(key) ?? this.readTexts(transaction, { client, start, until });

    this.texts.set(key, found);

    return found === 'unknown' ? null : found;
  }

  private readTexts({ doc }: Y.Transaction, { client, start, until }: { client: number; start: number; until: number }): Unit[][] | 'unknown' {
    const structs = doc.store.clients.get(client) ?? [];
    const written = structs.slice(Y.findIndexSS(structs, start), Y.findIndexSS(structs, until - 1) + 1);
    const byText = new Map<unknown, Unit[]>();
    const isGone = (struct: Y.Item | Y.GC): boolean =>
      !(struct instanceof Y.Item) || struct.content instanceof Y.ContentDeleted && struct.parentSub === null;

    if (written.some(isGone)) {
      return 'unknown';
    }
    written.forEach((item) => {
      if (item instanceof Y.Item && (item.content instanceof Y.ContentString || item.content instanceof Y.ContentEmbed)) {
        const text = item.content instanceof Y.ContentString ? item.content.str : EMBED;

        const units = byText.get(item.parent) ?? [];

        text.split('').forEach((char, i) => units.push({ client, clock: item.id.clock + i, char, marks: {}, deleted: item.deleted }));
        byText.set(item.parent, units);
      }
    });

    return [...byText.values()];
  }

  private noteOwn(transaction: Y.Transaction): void {
    const { clientID } = transaction.doc;
    const at = transaction.beforeState.get(clientID) ?? 0;
    const end = transaction.afterState.get(clientID) ?? 0;

    if (end > at) {
      this.ends.push(end);
    }
    if (this.firstDeleted === null) {
      const [client, ranges] = transaction.deleteSet.clients.entries().next().value ?? [];

      this.firstDeleted = client === undefined || ranges === undefined || ranges.length === 0 ? null : { client, clock: ranges[0].clock, at };
    }
  }

  private notePeer({ beforeState, doc }: Y.Transaction, client: number, end: number): void {
    const start = beforeState.get(client) ?? 0;

    if (client === doc.clientID || end === start || !beforeState.has(doc.clientID)) {
      return;
    }

    const structs = doc.store.clients.get(client) ?? [];
    const steps = (this.known.get(client) ?? []).slice(-1);

    structs.slice(Y.findIndexSS(structs, start)).forEach((struct) => {
      // Text written beside a unit proves that its writer had the unit.
      const beside = struct instanceof Y.Item ? [struct.origin, struct.rightOrigin] : [];
      const own = beside.reduce((newest, id) => (id?.client === doc.clientID ? Math.max(newest, id.clock) : newest), -1);

      if (own >= (steps.at(-1)?.seen ?? 0)) {
        steps.push({ from: struct.id.clock, seen: this.ends[countUpTo(this.ends, own, (ended) => ended)] ?? own + 1 });
      }
    });
    if (steps.length > 0) {
      this.known.set(client, steps);
    }
  }
}

export class MovedText {
  private readonly sight = new PeerSight();
  private ownMoves: OwnMove[] = [];
  /** A peer's second copy of a block → the block that stays. */
  private readonly keptFor = new Map<string, Spot>();
  private planned: Relocation[] = [];
  /** Blocks a peer deleted without having seen all this editor wrote into them. */
  private leftBehind = new Map<string, LeftBehind>();
  private returned: LeftBehind[] = [];
  private lastDeleted: OwnMove['older'] = null;
  private incoming: Uint8Array | null = null;
  private caretIn: string | null = null;

  constructor(private readonly host: MovedTextHost) {}

  public reset(): void {
    this.ownMoves = [];
    this.keptFor.clear();
    this.planned = [];
    this.leftBehind.clear();
    this.returned = [];
    this.lastDeleted = null;
    this.sight.reset();
  }

  /**
   * Apply a remote update, then carry on the text of this editor that a
   * peer's merge or split left behind.
   * @param update - the update, as handed to Y.applyUpdate
   * @param apply - applies it
   * @param caretIn - the block the caret is in, the only one `follow` answers for when no text was carried
   */
  public applying(update: Uint8Array, apply: () => void, caretIn: string | null = null): MovedTextResult {
    this.planned = [];
    this.returned = [];
    this.incoming = update;
    this.caretIn = caretIn;

    try {
      apply();
    } finally {
      this.incoming = null;
    }

    const planned = this.planned;

    this.planned = [];

    return this.carryOut([...planned, ...this.returned.splice(0).flatMap((left) => this.putBack(left))]);
  }

  /** Reads one finished transaction. Call on `afterTransaction`, before Yjs frees deleted text. */
  public observe(transaction: Y.Transaction): void {
    this.sight.note(transaction);
    this.read(transaction);

    const [client, ranges] = transaction.deleteSet.clients.entries().next().value ?? [];

    if (client !== undefined && ranges !== undefined && ranges.length > 0) {
      this.lastDeleted = { client, clock: ranges[0].clock };
    }
  }

  private read(transaction: Y.Transaction): void {
    const remote = this.incoming !== null && !transaction.local;

    if (!remote && transaction.origin !== 'local') {
      return;
    }
    // A move writes one block's text and deletes another's: typing never gets past here.
    if (transaction.deleteSet.clients.size === 0 && (!remote || this.ownMoves.length === 0 && this.leftBehind.size === 0)) {
      return;
    }

    const change = new Change(transaction, this.host.blocks());

    if (change.written.length === 0 && (!remote || change.gone.size + change.added.size === 0)) {
      return;
    }
    if (!remote) {
      this.rememberOwnMove(change);

      return;
    }

    const doc = transaction.doc;
    const isOwn = (unit: Unit): boolean => unit.client === doc.clientID;
    const sent = { set: null as DeleteSet | null };
    const deletedByPeer = (): DeleteSet => {
      sent.set ??= Y.decodeUpdate(this.incoming ?? new Uint8Array()).ds;

      return sent.set;
    };

    const cut = this.ownMoves.filter(({ kind }) => kind === 'split');

    this.planTwins(change, deletedByPeer);
    change.gone.forEach((block, id) => this.planRemoved(change, { id, block }, isOwn, deletedByPeer, cut));
    if ((doc.store.clients.get(doc.clientID)?.length ?? 0) > 0) {
      change.gone.forEach((block, id) => this.keepUnseen(change, { id, block }, isOwn, deletedByPeer));
    }
    change.added.forEach((id) => this.returned.push(...[this.leftBehind.get(id) ?? []].flat()));
    if (change.added.size > 0) {
      this.planSplits(change, isOwn);
    }
  }

  private rememberOwnMove(change: Change): void {
    const runs = change.insertedRuns();

    if (runs.length === 0) {
      return;
    }
    const moves = [
      ...[...change.removed].flatMap((source) => textFieldsOf(this.lastValueOf(source)).map(({ text }) => ({
        kind: 'merge' as const, source, from: unitsOf(text).filter((unit) => change.wasShown(unit)),
      }))),
      ...change.written.filter(({ blockId }) => change.added.size > 0 && !change.added.has(blockId)).map(({ blockId, text }) => ({
        kind: 'split' as const, source: blockId, from: this.cutTail(change, text)?.tail ?? [],
      })),
    ];

    // A split's tail lands in a new block, a merge in an old one.
    const texts = runs.map((run) => ({ run, text: project(run.units) }));
    const candidates = {
      split: texts.filter(({ run }) => change.added.has(run.blockId)),
      merge: texts.filter(({ run }) => !change.added.has(run.blockId)),
    };

    moves.forEach(({ kind, source, from }) => {
      const wanted = project(from);
      const target = wanted === '' ? undefined : candidates[kind].find(({ run, text }) => run.blockId !== source && text.includes(wanted))?.run;
      const pairs = target === undefined ? null : pairCopy(from, target.units, 'exact');

      if (target !== undefined && pairs !== null) {
        this.keepMove({
          kind, source, made: kind === 'split' ? target.blockId : null,
          units: from.map((unit) => ({ from: unit, copy: pairs.get(keyOf(unit)) as Unit, spot: { blockId: target.blockId, field: target.field } })),
          restores: kind === 'merge' ? change.deletions : setOf(from),
          older: this.lastDeleted,
        });
      }
    });
  }

  private keepMove(move: OwnMove): void {
    const moved = new Map(move.units.map((unit) => [keyOf(unit.from), unit]));

    // Text moved twice: the first move's copy is now where the second one put it.
    this.ownMoves.forEach((earlier) => earlier.units.forEach((unit) => {
      const next = moved.get(keyOf(unit.copy));

      if (next !== undefined) {
        Object.assign(unit, { copy: next.copy, spot: next.spot });
      }
    }));
    this.ownMoves.push(move);
    this.ownMoves = this.ownMoves.slice(-OWN_MOVES_KEPT);
  }

  /** The block's map, also when the running transaction deleted it. */
  private lastValueOf(id: string): unknown {
    const content = this.host.blocks()._map.get(id)?.content;

    return content instanceof Y.ContentType ? content.type : undefined;
  }

  /**
   * The end of a text that this transaction deleted, when all of the text a
   * peer saw from there on went: that is what a split does.
   */
  private cutTail(change: Change, text: Y.Text): { shown: Unit[]; from: number; tail: Unit[] } | null {
    const shown = unitsOf(text).filter((unit) => change.wasShown(unit));
    const from = shown.findIndex((unit) => unit.deleted);

    return from === -1 ? null : { shown, from, tail: shown.slice(from).filter((unit) => unit.deleted) };
  }

  /** A peer removed a block that holds text of mine it had not seen. */
  private planRemoved(change: Change, { id, block }: { id: string; block: unknown }, isOwn: (unit: Unit) => boolean, deletedByPeer: () => DeleteSet, cut: readonly OwnMove[]): void {
    textFieldsOf(block).forEach(({ field, text }) => {
      const shown = unitsOf(text).filter((unit) => change.wasShown(unit));

      if (shown.length === 0) {
        return;
      }

      const unseen = new Set(shown.filter((unit) => isOwn(unit) && !isIn(deletedByPeer(), unit)).map(keyOf));

      const left = shown.filter((unit) => !unseen.has(keyOf(unit)));
      // Only new text is left: the tail this editor's own split cut off shows where the block went.
      const seen = left.length > 0 ? left : cut.filter(({ source }) => source === id).reverse().flatMap(({ units }) => units.map(({ from }) => from));
      // Listed as deleted, but maybe only because the block was gone when it arrived there: then it is kept too.
      const unsure = left.filter((unit) => isOwn(unit) && !(this.host.isWhole() && this.sight.namesOnlyItsOwn(deletedByPeer(), unit)));
      // Much new text in a short block hides the copy of the old text: also look for that alone.
      const proven = unsure.length === 0 ? 0 : this.sight.provenBefore(change.transaction);
      const older = unsure.length === 0 ? seen : seen.filter((unit) => !isOwn(unit) || unit.clock < proven);
      const guesses = older.length === seen.length ? [seen] : [seen, older];
      // A second copy goes away for one that was here all along, not for text of this change.
      const kept = this.keptFor.get(id);
      const mine = new Set([...unseen, ...kept !== undefined || this.mayBeUnseen(change, unsure, guesses) ? unsure.map(keyOf) : []]);

      // Nothing of mine to carry and no caret to follow: skip the search through all new text.
      if (mine.size === 0 && id !== this.caretIn) {
        return;
      }

      const runs = change.insertedRuns();
      const places = kept === undefined ? runs : [...runs, { ...kept, units: this.liveUnits(kept) }];
      const copyOf = (guess: readonly Unit[], mayMiss: ((unit: Unit) => boolean) | 'close'): { place: typeof places[number]; twin: Map<string, Unit> } | undefined => places.flatMap((place) => {
        const twin = pairCopy(guess, place.units, mayMiss);

        return twin === null ? [] : [{ place, twin, exact: twin.size === guess.length }];
      }).sort((a, b) => Number(b.exact) - Number(a.exact)).at(0);
      const close = guesses.map((guess) => copyOf(guess, isOwn)).find((copy) => copy !== undefined);

      if (close === undefined && this.planLostTarget({ blockId: id, field }, { shown, unseen, seen })) {
        return;
      }

      // The peer may have deleted text of others in the same step. A caret alone does not follow such a loose copy.
      const found = close ?? (mine.size > 0 ? copyOf(seen, 'close') : undefined);

      if (found === undefined) {
        return;
      }

      const { place, twin } = found;
      const start = twin.values().next().value as Unit;

      this.planned.push({
        from: { blockId: id, field }, to: { blockId: place.blockId, field: place.field },
        carries: carriesFor(shown, twin, (unit) => mine.has(keyOf(unit)), start), drop: [], removeWhenEmpty: false,
        shown, twin, start, stays: 0, settled: null,
      });
    });
  }

  /** Whether the peers of this change may have copied one of `guesses` before they had all of my `units` in it. */
  private mayBeUnseen(change: Change, units: readonly Unit[], guesses: ReadonlyArray<readonly Unit[]>): boolean {
    if (units.length === 0) {
      return false;
    }

    const texts = this.sight.writtenBefore(change.transaction, units.reduce((newest, { clock }) => Math.max(newest, clock), 0));

    return texts === null || texts.some((text) => guesses.some((guess) => pairCopy(guess, text, () => true) !== null));
  }

  /** Keeps what this editor wrote into a block that goes, as far as the peer who deleted it had not seen it. */
  private keepUnseen(change: Change, { id, block: yblock }: { id: string; block: unknown }, isOwn: (unit: Unit) => boolean, deletedByPeer: () => DeleteSet): void {
    if (!(yblock instanceof Y.Map)) {
      return;
    }

    const doc = yblock.doc;
    const isUnseen = (item: Y.Item): boolean => item.id.client === doc?.clientID && change.hadValue(item) && !isIn(deletedByPeer(), item.id);
    const data = yblock._map.get('data');

    // Turned into another type meanwhile: the old one comes back, and nothing in the new data fits it.
    if (data === undefined || isUnseen(data)) {
      return;
    }

    // Asked of whole runs first: a peer can delete thousands of blocks at once.
    const texts = textFieldsOf(yblock).filter(({ text }) => itemsOf(text).some(isUnseen))
      .filter(({ field }) => !this.planned.some(({ from }) => from.blockId === id && from.field === field))
      .map(({ field, text }) => {
        const shown = unitsOf(text).filter((unit) => change.wasShown(unit));

        return {
          field, shown,
          known: shown.filter((unit) => isIn(deletedByPeer(), unit)),
          unseen: new Set(shown.filter((unit) => isOwn(unit) && !isIn(deletedByPeer(), unit)).map(keyOf)),
        };
      }).filter(({ unseen }) => unseen.size > 0);
    const values = ['data', 'tunes'].flatMap((key) => {
      const item = yblock._map.get(key);

      return item === undefined ? [] : unseenValues(item, [key], isUnseen);
    });

    this.leftBehind.delete(id);
    if (texts.length + values.length === 0) {
      return;
    }
    this.leftBehind.set(id, { blockId: id, texts, values });
    [...this.leftBehind.keys()].slice(0, -BLOCKS_KEPT).forEach((oldest) => this.leftBehind.delete(oldest));
  }

  /** A block is there again: writes the values it lacks, and says where the text goes. */
  private putBack({ blockId, texts, values }: LeftBehind): Relocation[] {
    const twinOf = (field: string, known: readonly Unit[]): Map<string, Unit> | null =>
      (known.length === 0 ? new Map<string, Unit>() : pairCopy(known, this.liveUnits({ blockId, field }), () => false));

    // Another block under the same id: what is kept waits for its own.
    if (texts.some(({ field, known }) => twinOf(field, known) === null)) {
      return [];
    }
    this.leftBehind.delete(blockId);
    values.forEach(({ path, id, make }) => this.host.write(() => this.setValue(blockId, path, make()), id));

    return texts.map(({ field, shown, known, unseen }) => {
      const spot = { blockId, field };
      const twin = twinOf(field, known) ?? new Map<string, Unit>();
      const start = twin.values().next().value ?? shown[0];

      return {
        from: spot, to: spot, carries: carriesFor(shown, twin, (unit) => unseen.has(keyOf(unit)), start),
        drop: [], removeWhenEmpty: false, shown, twin, start, stays: 0, settled: null,
      };
    });
  }

  private setValue(blockId: string, path: readonly Step[], value: unknown): void {
    const holder = path.slice(0, -1).reduce<unknown>((within, step) => {
      if (typeof step !== 'string') {
        return within instanceof Y.Array && within.length === step.of ? within.get(step.index) : undefined;
      }
      if (within instanceof Y.Map && !within.has(step)) {
        within.set(step, new Y.Map());
      }

      return within instanceof Y.Map ? within.get(step) : undefined;
    }, this.host.blocks().get(blockId));
    const key = path.at(-1);

    if (holder instanceof Y.Map && typeof key === 'string') {
      holder.set(key, value);
    }
  }

  /**
   * The peer merged into a block that I had merged away: its copy went into a
   * text that is gone here. That peer carries its copy to where my merge put
   * the block, and what it had not seen goes there too.
   */
  private planLostTarget(from: Spot, { shown, unseen, seen }: { shown: Unit[]; unseen: ReadonlySet<string>; seen: readonly Unit[] }): boolean {
    const copy = project(seen);
    const wasCopied = copy !== '' && Y.decodeUpdate(this.incoming ?? new Uint8Array()).structs.some((struct) =>
      struct instanceof Y.Item && struct.content instanceof Y.ContentString && struct.content.str.replace(NBSP, ' ').includes(copy));

    if (unseen.size === 0 || !wasCopied) {
      return false;
    }

    const place = this.ownMoves.filter(({ kind }) => kind === 'merge').reverse().flatMap(({ units }) => {
      const last = units[units.length - 1];

      return this.liveUnits(last.spot).some((unit) => keyOf(unit) === keyOf(last.copy)) ? [last] : [];
    }).at(0);

    if (place === undefined) {
      return false;
    }

    this.planned.push({
      from, to: place.spot, carries: [{ units: shown.filter((unit) => unseen.has(keyOf(unit))), after: place.copy, before: place.copy }],
      drop: [], removeWhenEmpty: false, shown, twin: new Map(), start: place.copy, stays: 0, settled: null,
    });

    return true;
  }

  /** A peer split a block and my text stands after text that moved. */
  private planSplits(change: Change, isOwn: (unit: Unit) => boolean): void {
    const tails = change.insertedRuns().filter((run) => change.added.has(run.blockId));

    change.written.filter(({ blockId }) => !change.added.has(blockId)).forEach(({ blockId, field, text }) => {
      const cut = this.cutTail(change, text);

      if (cut === null || cut.shown.slice(cut.from).some((unit) => !unit.deleted && !isOwn(unit))) {
        return;
      }

      const found = tails.flatMap((run) => {
        const twin = pairCopy(cut.tail, run.units, () => false);

        return twin === null ? [] : [{ run, twin }];
      }).at(0);

      if (found === undefined) {
        return;
      }

      const { run, twin } = found;
      const start = twin.values().next().value as Unit;
      const carries = carriesFor(cut.shown.slice(cut.from), twin, (unit) => !unit.deleted, start);

      this.planned.push({
        from: { blockId, field }, to: { blockId: run.blockId, field: run.field },
        carries, drop: carries.flatMap((carry) => carry.units), removeWhenEmpty: false,
        shown: cut.shown, twin, start, stays: cut.from, settled: null,
      });
    });
  }

  /**
   * A peer moved text this editor moved too, so it is in the page twice. Both
   * editors see that; the one with the lower client id gives up its copy.
   * Two inserts at one point sort by client id, so what is left of the lower
   * one already stands in front of the copy that stays.
   */
  private planTwins(change: Change, deletedByPeer: () => DeleteSet): void {
    if (this.ownMoves.length === 0) {
      return;
    }

    const runs = change.insertedRuns();
    const settled = new Set<string>();

    this.ownMoves.forEach((move) => {
      const shared = move.units.filter(({ from }) => isIn(deletedByPeer(), from));
      const spots = new Map(shared.map(({ spot }) => [`${spot.blockId} ${spot.field}`, spot]));

      spots.forEach((spot) => {
        const mine = this.liveUnits(spot);
        const alive = new Set(mine.map(keyOf));
        const copies = shared.filter((unit) => unit.spot.blockId === spot.blockId && unit.spot.field === spot.field
          && alive.has(keyOf(unit.copy)) && !settled.has(keyOf(unit.copy)));

        if (copies.length === 0) {
          return;
        }

        const found = runs.flatMap((run) => {
          const proof = this.standsForMine(change, { move, copies, spot, mine, deletedByPeer }, run);
          const twin = proof === null ? null : pairCopy(copies.map(({ copy }) => copy), run.units, proof === 'deleted' ? () => false : 'exact');

          return twin === null ? [] : [{ run, twin }];
        }).at(0);

        if (found === undefined) {
          return;
        }

        const { run, twin } = found;

        copies.forEach(({ copy }) => settled.add(keyOf(copy)));
        if (run.units[0].client < copies[0].copy.client) {
          if (change.added.has(run.blockId)) {
            this.keptFor.set(run.blockId, spot);
          }

          return;
        }

        const first = mine.findIndex((unit) => twin.has(keyOf(unit)));
        const last = mine.reduce((at, unit, i) => (twin.has(keyOf(unit)) ? i : at), first);
        const start = twin.get(keyOf(mine[first])) as Unit;
        // A split's tail goes on as a whole. In a longer text only what was typed within the copy, or right after it, belongs to it.
        const wholeTail = move.made === spot.blockId;
        const after = mine.slice(last + 1);
        const typedOn = after.findIndex((unit) => unit.client !== copies[0].copy.client || run.units.includes(unit) || alive.has(keyOf(unit)) && move.units.some(({ copy }) => keyOf(copy) === keyOf(unit)));
        const end = wholeTail ? mine.length : last + 1 + (typedOn === -1 ? after.length : typedOn);
        const carries = carriesFor(mine.slice(first, end), twin, () => true, start);

        this.planned.push({
          from: spot, to: { blockId: run.blockId, field: run.field }, carries,
          drop: [...copies.map(({ copy }) => copy), ...carries.flatMap((carry) => carry.units)],
          removeWhenEmpty: wholeTail,
          shown: mine, twin, start, stays: first,
          settled: move.kind === 'merge' && copies.length === move.units.length ? move.restores : setOf(copies.map(({ from }) => from)),
        });
      });
    });
    this.ownMoves = this.ownMoves
      .map((move) => ({ ...move, units: move.units.filter(({ copy }) => !settled.has(keyOf(copy))) }))
      .filter(({ units }) => units.length > 0);
  }

  /**
   * Whether a peer's inserted run is a copy of the text I moved, not text that
   * only reads the same. A peer that did not name all my move deleted had not
   * seen the move, and an update that names just its own deletions proves it
   * too. One that lists every deletion (a reconnect) names mine as well, so
   * there the run must also stand where that peer's move would put it.
   */
  private standsForMine(
    change: Change,
    mine: { move: OwnMove; copies: OwnMove['units']; spot: Spot; mine: readonly Unit[]; deletedByPeer: () => DeleteSet },
    run: Spot & { units: Unit[] }
  ): 'deleted' | 'place' | null {
    const { move, deletedByPeer } = mine;

    if ((move.older !== null && !isIn(deletedByPeer(), move.older)) || !holdsAll(deletedByPeer(), move.restores)) {
      return 'deleted';
    }

    return this.standsInPlace(change, mine, run) ? 'place' : null;
  }

  private standsInPlace(
    change: Change,
    mine: { move: OwnMove; copies: OwnMove['units']; spot: Spot; mine: readonly Unit[] },
    run: Spot & { units: Unit[] }
  ): boolean {
    const { move, copies, spot } = mine;

    if (change.added.has(run.blockId)) {
      return this.host.areNeighbours(run.blockId, spot.blockId);
    }
    if (move.kind !== 'merge') {
      return change.removed.has(move.source);
    }
    if (run.blockId !== spot.blockId) {
      return false;
    }

    // Both merges added to the end of one text: side by side, but for what was typed after a copy.
    const at = new Map(mine.mine.map((unit, i) => [keyOf(unit), i]));
    const first = at.get(keyOf(copies[0].copy)) ?? 0;
    const last = at.get(keyOf(copies[copies.length - 1].copy)) ?? 0;
    const start = at.get(keyOf(run.units[0])) ?? 0;
    const between = start > last ? mine.mine.slice(last + 1, start) : mine.mine.slice(start + run.units.length, first);

    const movers = [copies[0].copy.client, run.units[0].client];

    return between.every((unit) => change.isNew(unit) || movers.includes(unit.client));
  }

  private textAt({ blockId, field }: Spot): Y.Text | null {
    const yblock: unknown = this.host.blocks().get(blockId);
    const data: unknown = yblock instanceof Y.Map ? yblock.get('data') : undefined;
    const text: unknown = data instanceof Y.Map ? data.get(field) : undefined;

    return text instanceof Y.Text ? text : null;
  }

  private liveUnits(spot: Spot): Unit[] {
    const text = this.textAt(spot);

    return text === null ? [] : unitsOf(text).filter((unit) => !unit.deleted);
  }

  private carryOut(planned: Relocation[]): MovedTextResult {
    const carried = new Map<string, { spot: Spot; unit: Unit }>();

    planned.forEach((plan) => {
      const target = this.textAt(plan.to);

      if (target === null) {
        return;
      }
      if (plan.settled !== null) {
        this.host.forgetDeleted(plan.settled);
      }
      if (plan.carries.length === 0 && plan.drop.length === 0) {
        return;
      }

      this.host.write(() => {
        plan.carries.forEach((carry) => {
          const live = this.liveUnits(plan.to);
          const anchor = keyOf(carry.after ?? carry.before);
          const found = live.findIndex((unit) => keyOf(unit) === anchor);
          const index = found === -1 ? live.length : found + (carry.after === null ? 0 : 1);

          this.insert(target, index, carry.units);
          this.liveUnits(plan.to).slice(index, index + carry.units.length)
            .forEach((unit, i) => carried.set(keyOf(carry.units[i]), { spot: plan.to, unit }));
        });
        this.drop(plan);
      }, plan.carries[0]?.units[0] ?? null);
      if (plan.carries.length === 0) {
        return;
      }
      this.keepMove({
        kind: 'carry', source: plan.from.blockId, made: null, restores: setOf([]), older: this.lastDeleted,
        units: plan.carries.flatMap(({ units }) => units).flatMap((from) => {
          const copy = carried.get(keyOf(from));

          return copy === undefined ? [] : [{ from, copy: copy.unit, spot: copy.spot }];
        }),
      });
    });

    return { changed: carried.size > 0 || planned.some((plan) => plan.drop.length > 0), follow: (blockId, place) => this.follow(planned, carried, blockId, place) };
  }

  private insert(target: Y.Text, index: number, units: readonly Unit[]): void {
    const rich = target instanceof Y.XmlText;
    const at = { index };

    units.forEach((unit, i) => {
      const attributes = normalizeMarkValue(canonicalMarks(unit.marks)) as Marks;

      if (unit.embed !== undefined) {
        if (rich) {
          target.insertEmbed(at.index, normalizeMarkValue(unit.embed) as Marks, attributes);
          at.index += 1;
        }

        return;
      }

      const before = units[i - 1] as Unit | undefined;

      // One insert per run of equal marks.
      if (before !== undefined && before.embed === undefined && JSON.stringify(before.marks) === JSON.stringify(unit.marks)) {
        return;
      }

      const end = units.findIndex((other, j) => j > i && (other.embed !== undefined || JSON.stringify(other.marks) !== JSON.stringify(unit.marks)));
      const text = units.slice(i, end === -1 ? undefined : end).map(({ char }) => char).join('');

      if (rich) {
        target.insert(at.index, text, attributes);
      } else {
        target.insert(at.index, text);
      }
      at.index += text.length;
    });
  }

  private drop(plan: Relocation): void {
    const source = this.textAt(plan.from);

    if (source === null || plan.drop.length === 0) {
      return;
    }

    const gone = new Set(plan.drop.map(keyOf));

    this.liveUnits(plan.from).map((unit, index) => ({ unit, index })).filter(({ unit }) => gone.has(keyOf(unit)))
      .reverse().forEach(({ index }) => source.delete(index, 1));

    if (!plan.removeWhenEmpty) {
      return;
    }
    if (this.liveUnits(plan.from).length === 0) {
      this.host.removeBlock(plan.from.blockId);
    }
  }

  private follow(planned: readonly Relocation[], carried: ReadonlyMap<string, { spot: Spot; unit: Unit }>, blockId: string, place: TextPlace): MovedCaret | null {
    const plan = planned.find((candidate) => candidate.from.blockId === blockId);

    if (plan === undefined) {
      return null;
    }

    const offset = plan.shown.some((unit) => unit.embed !== undefined) ? Math.max(0, plan.shown.length - place.after) : place.before;

    if (offset <= plan.stays && plan.stays > 0) {
      return null;
    }

    // The caret goes with the character before it.
    const before = plan.shown.slice(plan.stays, offset).reverse().find((unit) => plan.twin.has(keyOf(unit)) || carried.has(keyOf(unit)));
    const next = before === undefined ? undefined : carried.get(keyOf(before))?.unit ?? plan.twin.get(keyOf(before));
    const live = this.liveUnits(plan.to);
    const anchor = keyOf(next ?? plan.start);
    const found = live.findIndex((unit) => keyOf(unit) === anchor);
    const index = found === -1 ? live.length : found + (next === undefined ? 0 : 1);

    return {
      blockId: plan.to.blockId,
      place: { before: index, after: live.length - index },
      fromEnd: live.slice(0, index).some((unit) => unit.embed !== undefined),
    };
  }
}
