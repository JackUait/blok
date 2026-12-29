import { RowKeys, type RowKey } from '../database/row-keys';
import { isHeld } from '../held-values';
import { appendAll, largest } from '../large-arrays';
import { BlockOrder } from './block-order';
import { BlockStore } from './block-store';
import { failure } from './errors';
import { canonicalJson, hashText, hostNesting, hostSorted } from './revision';

import type { OutputBlockData, OutputData } from '../../../types/data-formats/output-data';
import type { PageCover, PageIcon } from '../../../types/tools/page';
import type { Place } from './block-order';
import type { MarkdownInParts, MarkdownPart } from './markdown-parts';

export interface SnapBlock {
  id: string;
  type: string;
  data: Record<string, unknown>;
  tunes?: Record<string, unknown>;
  parent: string | null;
  content: string[];
  rest: Record<string, unknown>;
}

const BLOCK_KEYS = ['id', 'type', 'data', 'tunes', 'parent', 'content'];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isArray = (value: unknown): value is unknown[] => Array.isArray(value);

// Snapshot payloads are JSON values, not host objects.
export const copyValue = (value: unknown): unknown => {
  if (isArray(value)) {
    return value.map(copyValue);
  }
  if (isRecord(value)) {
    return copyRecord(value);
  }

  return value;
};

export const copyRecord = (value: Record<string, unknown>, copyItem: (item: unknown) => unknown = copyValue): Record<string, unknown> => {
  const copy: Record<string, unknown> = {};

  for (const key of Object.keys(value)) {
    const given = value[key];
    // Most values are text or numbers: no call for those.
    const item = typeof given === 'object' && given !== null ? copyItem(given) : given;

    // Assigning this one would set the prototype.
    if (key === '__proto__') {
      Object.defineProperty(copy, key, { value: item, enumerable: true, writable: true, configurable: true });
    } else {
      copy[key] = item;
    }
  }

  return copy;
};

/** A copy that shares the held values in it: nothing writes into those. */
export const copyUnheld = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null || isHeld(value)) {
    return value;
  }
  if (isArray(value)) {
    return value.map(copyUnheld);
  }

  return isRecord(value) ? copyRecord(value, copyUnheld) : value;
};

export const cloneRecord = (value: Record<string, unknown>): Record<string, unknown> => {
  const clone = globalThis.structuredClone;

  return typeof clone === 'function' ? clone(value) : copyRecord(value);
};

const copyIcon = (icon: PageIcon): PageIcon => {
  const fields = copyRecord({ ...icon });

  return icon.type === 'emoji'
    ? { ...fields, type: icon.type, value: icon.value }
    : { ...fields, type: icon.type, url: icon.url };
};

const copyCover = (cover: PageCover): PageCover => {
  const fields = copyRecord({ ...cover });

  return cover.type === 'gallery'
    ? { ...fields, type: cover.type, id: cover.id }
    : { ...fields, type: cover.type, url: cover.url };
};

const COLUMNS = Symbol('columns by block');

interface HeldRow extends Array<unknown> { [COLUMNS]?: ReadonlyMap<unknown, number> }

const blocksIn = (cell: unknown): unknown[] => isRecord(cell) && isArray(cell.blocks) ? cell.blocks : [];

/** The first column of each block in a row the document holds, kept on the row. */
const heldColumns = (row: HeldRow): ReadonlyMap<unknown, number> => {
  const known = row[COLUMNS];

  if (known !== undefined) {
    return known;
  }
  const columns = new Map<unknown, number>();

  for (const [col, cell] of row.entries()) {
    for (const id of isRecord(cell) && isArray(cell.blocks) ? cell.blocks : []) {
      columns.set(id, columns.get(id) ?? col);
    }
  }

  Object.defineProperty(row, COLUMNS, { value: columns });

  return columns;
};

const cellPosition = (rows: unknown, member: string): { row: number; col: number } | null => {
  const grid = isArray(rows) ? rows : [];

  for (const [rowIndex, row] of grid.entries()) {
    if (!isArray(row)) {
      continue;
    }
    const col = isHeld(row)
      ? heldColumns(row).get(member) ?? -1
      : row.findIndex(cell => blocksIn(cell).includes(member));

    if (col >= 0) {
      return { row: rowIndex, col };
    }
  }

  return null;
};

/** The texts of a block, kept for as long as nothing writes to it. */
interface BlockTexts { output?: string; canonical?: string; depth?: number }

const TEXTS = Symbol('texts');

/**
 * Kept on the block, not enumerable, so that no copy of the block has them. A WeakMap would do the
 * same, but Go's engine cleans up each entry of one by scanning all the others.
 */
interface TextedBlock extends SnapBlock { [TEXTS]?: BlockTexts }

const textsOf = (block: TextedBlock): BlockTexts => {
  const known = block[TEXTS];

  if (known !== undefined) {
    return known;
  }
  const texts: BlockTexts = {};

  Object.defineProperty(block, TEXTS, { value: texts, configurable: true });

  return texts;
};

const forgetTexts = (block: TextedBlock): void => {
  if (block[TEXTS] !== undefined) {
    Reflect.deleteProperty(block, TEXTS);
  }
};

/** With no `copy` the block's own values are in there: only for writing text from it. */
const outputOf = (block: SnapBlock, copy?: (value: Record<string, unknown>) => Record<string, unknown>): OutputBlockData => ({
  ...(copy === undefined ? block.rest : copy(block.rest)),
  id: block.id,
  type: block.type,
  data: copy === undefined ? block.data : copy(block.data),
  ...(block.tunes !== undefined && { tunes: copy === undefined ? block.tunes : copy(block.tunes) }),
  ...(block.parent !== null && { parent: block.parent }),
  ...(block.content.length > 0 && { content: [...block.content] }),
});

// An empty run writes nothing between two commas.
const isWritten = (text: string): boolean => text !== '';

const outputTextOf = (block: SnapBlock): string => {
  const texts = textsOf(block);

  texts.output ??= JSON.stringify(outputOf(block));

  return texts.output;
};

const outputsOf = (blocks: readonly SnapBlock[]): OutputBlockData[] => {
  const outputs: OutputBlockData[] = [];

  for (const block of blocks) {
    outputs.push(outputOf(block));
  }

  return outputs;
};

/** One text for all takes the least time. A text for each is kept, so that the next one after a write to a few is a join. */
const runText = (blocks: readonly SnapBlock[], isNew: boolean): string =>
  isNew ? JSON.stringify(outputsOf(blocks)).slice(1, -1) : blocks.map(outputTextOf).join(',');

/** runText of a run, kept with it. */
const keptText = (kept: { output?: string }, blocks: readonly SnapBlock[], isNew: boolean): string => {
  const output = kept.output ?? runText(blocks, isNew);

  Object.assign(kept, { output });

  return output;
};

const typesIn = (blocks: readonly SnapBlock[]): string[] => {
  const types = new Set<string>();

  for (const block of blocks) {
    types.add(block.type);
  }

  return [...types];
};

/** Levels of objects and arrays in a JSON value. */
export const depthOf = (value: unknown): number => {
  if (typeof value !== 'object' || value === null) {
    return 0;
  }

  return 1 + (isArray(value) ? value : Object.values(value)).reduce((deepest: number, item) => Math.max(deepest, depthOf(item)), 0);
};

/** Whether the canonical texts of both are the same. The host sorts the keys where it can: a table is one long block. */
const sameOutput = (left: SnapBlock, right: SnapBlock): boolean => {
  const [here, there] = [outputOf(left), outputOf(right)];
  const [text, other] = [JSON.stringify(here), JSON.stringify(there)];

  return text === other
    || (hostSorted(() => text) ?? canonicalJson(here)) === (hostSorted(() => other) ?? canonicalJson(there));
};

const sameList = (left: readonly string[], right: readonly string[]): boolean =>
  left === right || (left.length === right.length && left.every((id, index) => id === right[index]));

export class DocSnapshot {
  /** Blocks no other snapshot holds. Any other block is shared: `edit` copies it before a write. */
  private readonly own = new Set<string>();
  /** The blocks whose fields are this snapshot's own, but not the values in them. */
  private readonly ownFields = new Set<string>();
  /** readingOrder(null), until a block is added, removed or moved. */
  private order: BlockOrder | null = null;
  /** Another snapshot holds the same `root` array: it is copied before a write. */
  private rootShared = false;

  public title?: string;
  public icon?: PageIcon;
  public cover?: PageCover;

  /** Made when first asked for. */
  private readonly rows = new Map<string, RowKeys>();

  private constructor(
    private readonly blocks: BlockStore,
    private root: string[],
    private readonly head: Record<string, unknown>
  ) {}

  /** `isOwn`: nothing else holds the document, as when a server just parsed it, so its values need no copy. */
  public static fromOutput(doc: OutputData, isOwn = false): DocSnapshot {
    const take = isOwn ? (record: Record<string, unknown>): Record<string, unknown> => record : (record: Record<string, unknown>) => copyRecord(record);
    const blocks = new Map<string, SnapBlock>();
    const records: Array<{ block: SnapBlock; order: readonly string[] }> = [];

    for (const raw of doc.blocks) {
      const id = raw.id;

      if (typeof id !== 'string' || id === '') {
        throw failure('INVALID_ARGS', 'Every snapshot block needs a non-empty ID.', { path: `/blocks/${doc.blocks.indexOf(raw)}/id` });
      }
      if (blocks.has(id)) {
        throw failure('INVALID_ARGS', `Block ID "${id}" is repeated.`, { path: `/blocks/${records.length}/id` });
      }

      const fields: Record<string, unknown> = { ...raw };

      for (const key of BLOCK_KEYS) {
        Reflect.deleteProperty(fields, key);
      }
      const block: SnapBlock = {
        id,
        type: raw.type,
        data: take(raw.data),
        ...(raw.tunes !== undefined && { tunes: take(raw.tunes) }),
        parent: typeof raw.parent === 'string' && raw.parent !== id ? raw.parent : null,
        content: [],
        rest: take(fields),
      };

      blocks.set(id, block);
      records.push({ block, order: raw.content ?? [] });
    }

    for (const { block } of records) {
      if (block.parent !== null && !blocks.has(block.parent)) {
        block.parent = null;
      }
    }

    const checked = new Set<string>();

    records.forEach(({ block }) => {
      const chain = new Set<string>();
      const cursor: { id: string | null } = { id: block.id };

      while (cursor.id !== null && !checked.has(cursor.id)) {
        if (chain.has(cursor.id)) {
          const index = doc.blocks.findIndex(raw => raw.id === cursor.id);

          throw failure('INVALID_ARGS', `Parent cycle includes block "${cursor.id}".`, { path: `/blocks/${index}/parent` });
        }
        chain.add(cursor.id);
        cursor.id = blocks.get(cursor.id)?.parent ?? null;
      }
      chain.forEach(id => checked.add(id));
    });

    // A block has one parent, so one set is enough to know it is already placed.
    const placed = new Set<string>();

    records.forEach(({ block, order }) => {
      for (const childId of order) {
        if (blocks.get(childId)?.parent === block.id && !placed.has(childId)) {
          block.content.push(childId);
          placed.add(childId);
        }
      }
    });

    const root: string[] = [];

    for (const { block } of records) {
      if (block.parent === null) {
        root.push(block.id);
        continue;
      }
      const parent = blocks.get(block.parent);

      if (parent !== undefined && !placed.has(block.id)) {
        parent.content.push(block.id);
        placed.add(block.id);
      }
    }

    const head: Record<string, unknown> = { ...doc };

    delete head.blocks;
    delete head.title;
    delete head.icon;
    delete head.cover;

    const snapshot = new DocSnapshot(new BlockStore(blocks), root, copyRecord(head));

    if (doc.title !== undefined && doc.title !== '') {
      snapshot.title = doc.title;
    }
    if (doc.icon !== undefined) {
      snapshot.icon = copyIcon(doc.icon);
    }
    if (doc.cover !== undefined) {
      snapshot.cover = copyCover(doc.cover);
    }

    return snapshot;
  }

  public toOutput(): OutputData {
    return { ...this.fields(), blocks: this.placed().map(block => outputOf(block, copyRecord)) };
  }

  /** `toOutput()` that shares its values with the document: only for a reader that writes to none of them (see markdown-parts). */
  public sharedOutput(): OutputData {
    return { ...this.fields(), blocks: outputsOf(this.placed()) };
  }

  /** What `by` writes for some whole trees at a time, as `sharedOutput` gives them. Trees nobody wrote to are not written again. */
  public treeParts(by: MarkdownInParts): MarkdownPart[] {
    return this.ordered().eachTrees(by, ids => by.write(outputsOf(ids.map(id => this.placedBlock(id)))));
  }

  /** `JSON.stringify(this.toOutput())`. A block nobody wrote to since the last time is not written again. */
  public outputText(): string {
    const fields = JSON.stringify(this.fields());
    const blocks = this.ordered().each('output', (ids, _kept, isNew) => runText(this.blocks.many(ids), isNew)).filter(isWritten);

    return `${fields === '{}' ? '{' : `${fields.slice(0, -1)},`}"blocks":[${blocks.join(',')}]}`;
  }

  /** `contentRevision(this.toOutput())`, kept per block as outputText. */
  public revision(): string {
    const fields = this.fields();
    const blocks = this.ordered().each('canonical', (ids, kept, isNew) => {
      const run = this.blocks.many(ids);

      return hostSorted(() => `[${keptText(kept, run, isNew)}]`)?.slice(1, -1) ?? run.map((block) => {
        const texts = textsOf(block);

        texts.canonical ??= canonicalJson(outputOf(block));

        return texts.canonical;
      }).join(',');
    }).filter(isWritten);
    const parts = [...Object.keys(fields), 'blocks'].sort().filter(key => key === 'blocks' || fields[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${key === 'blocks' ? `[${blocks.join(',')}]` : canonicalJson(fields[key])}`);

    return hashText(`{${parts.join(',')}}`);
  }

  /** Levels of objects and arrays in `toOutput()`. */
  public nesting(): number {
    const blocks = this.ordered().each('depth', (ids, kept, isNew) => {
      const run = this.blocks.many(ids);
      const levels = hostNesting(() => `[${keptText(kept, run, isNew)}]`);

      // Without the list around the run.
      return levels !== undefined ? levels - 1 : run.reduce((deepest, block) => {
        const texts = textsOf(block);

        texts.depth ??= depthOf(outputOf(block));

        return Math.max(deepest, texts.depth);
      }, 0);
    });

    return Math.max(depthOf(this.fields()), 2 + Math.max(0, largest(blocks)));
  }

  /** The types of the blocks in reading order. */
  public types(): ReadonlySet<string> {
    return new Set(this.ordered().each('types', ids => typesIn(this.blocks.many(ids))).flat());
  }

  /**
   * The ids, in `ids()` order, of the blocks here that are not the same object in `other`: all of them, or
   * those of one type or with one field. Between a snapshot and its clone it looks only at what was written.
   */
  public idsUnlike(other: DocSnapshot, only: { type?: string; field?: string } = {}): string[] {
    const unlike = this.blocks.unlike(other.blocks);
    const found: string[] = [];

    for (const block of unlike ?? this.blocksUnlike(other)) {
      if ((only.type === undefined || block.type === only.type) && (only.field === undefined || block.data[only.field] !== undefined)) {
        found.push(block.id);
      }
    }
    if (unlike === null || found.length < 2) {
      return found;
    }
    const among = new Set(found);

    return this.ids().filter(id => among.has(id));
  }

  /** Whether both give the same `revision()`. Between a snapshot and what was made from it, only the written blocks are read. */
  public hasContentOf(other: DocSnapshot): boolean {
    if (other === this) {
      return true;
    }
    const unlike = this.blocks.unlike(other.blocks);

    if (unlike === null) {
      return this.revision() === other.revision();
    }
    const isSame = (block: SnapBlock): boolean => {
      const theirs = other.blocks.get(block.id);

      return theirs !== undefined && sameOutput(block, theirs);
    };

    // A block only `other` has is missing in a list of children here.
    return sameList(this.root, other.root) && unlike.every(isSame)
      && canonicalJson(this.fields()) === canonicalJson(other.fields());
  }

  /** Characters of the blocks and page fields here that `other` does not share: what this snapshot costs beside it. */
  public sizeBeside(other: DocSnapshot): number {
    const alone = this.blocks.unlike(other.blocks) ?? this.blocksUnlike(other);
    const [fields, theirs] = [this, other].map(each => JSON.stringify(each.fields()));

    // The text of all has a comma between two blocks.
    return runText(alone, true).length - Math.max(0, alone.length - 1) + (fields === theirs ? 0 : fields.length);
  }

  /** Characters of the Markdown that this snapshot keeps from an export, and `beside` does not. */
  public markdownSize(beside?: DocSnapshot): number {
    return this.order?.treesSize(beside?.order ?? null) ?? 0;
  }

  private blocksUnlike(other: DocSnapshot): SnapBlock[] {
    return this.blocks.many(this.ids()).filter(block => block !== other.blocks.get(block.id));
  }

  private fields(): Record<string, unknown> {
    return {
      ...copyRecord(this.head),
      ...(this.title !== undefined && { title: this.title }),
      ...(this.icon !== undefined && { icon: copyIcon(this.icon) }),
      ...(this.cover !== undefined && { cover: copyCover(this.cover) }),
    };
  }

  private placed(): SnapBlock[] {
    return this.readingOrder(null).map(({ id }) => this.placedBlock(id));
  }

  private placedBlock(id: string): SnapBlock {
    const block = this.blocks.get(id);

    if (block === undefined) {
      throw failure('INVALID_ARGS', `Block "${id}" disappeared from the snapshot.`, { path: '/blocks' });
    }

    return block;
  }

  /** Reads the order now, for the copies made after it: what one of them writes per run, the others and this one keep too. */
  public readOrder(): void {
    this.ordered().places();
  }

  /** A second snapshot of the same blocks. Neither sees what is later written through the other's `edit`. */
  public clone(): DocSnapshot {
    const snapshot = new DocSnapshot(this.blocks.fork(), this.root, copyRecord(this.head));

    // Shared from here on, so this snapshot copies before it writes too.
    this.own.clear();
    this.ownFields.clear();
    this.rootShared = true;
    snapshot.rootShared = true;
    snapshot.order = this.order?.copy() ?? null;
    this.rows.forEach((rows, id) => {
      snapshot.rows.set(id, rows.copy(each => snapshot.blocks.get(each), () => snapshot.childrenOf(id)));
    });
    snapshot.title = this.title;
    snapshot.icon = this.icon === undefined ? undefined : copyIcon(this.icon);
    snapshot.cover = this.cover === undefined ? undefined : copyCover(this.cover);

    return snapshot;
  }

  public has(id: string): boolean {
    return this.blocks.has(id);
  }

  /** The rows of a database, or its templates, in key order. */
  public rowKeys(databaseId: string, templates: boolean): readonly RowKey[] {
    const known = this.rows.get(databaseId) ?? new RowKeys(databaseId, id => this.blocks.get(id), () => this.childrenOf(databaseId));

    this.rows.set(databaseId, known);

    return known.sorted(templates);
  }

  private touch(id: string): void {
    this.rows.forEach(rows => rows.touch(id));
  }

  /**
   * This document with some blocks written, some taken out and the root in this order, or in the order it has. `page`
   * gives the title, icon and cover. `fits`: every parent names its children once, they name it, and each block is
   * under the root. Only right when this document fits too.
   */
  public rewritten(
    written: readonly SnapBlock[], removed: readonly string[], root: readonly string[] | undefined, page: DocSnapshot
  ): { document: DocSnapshot; fits: boolean } {
    const next = this.clone();

    // A new list of children can order two rows with one key without a write to either.
    next.rows.clear();
    const sameOrder = (block: SnapBlock): boolean => {
      const before = this.get(block.id);

      return before !== undefined && before.parent === block.parent && sameList(before.content, block.content);
    };
    const newRoot = root === undefined || sameList(this.root, root) ? undefined : root;

    if (removed.length > 0 || newRoot !== undefined || !written.every(sameOrder)) {
      next.order = null;
    }
    for (const block of written) {
      const existing = next.editFields(block.id);

      if (existing === undefined) {
        next.put(block);
      } else {
        Object.assign(existing, { tunes: undefined }, block);
      }
    }
    for (const id of removed) {
      next.blocks.delete(id);
      next.own.delete(id);
      next.ownFields.delete(id);
    }
    if (newRoot !== undefined) {
      next.root = [...newRoot];
      next.rootShared = false;
    }
    Object.assign(next, { head: copyRecord(page.head), title: page.title, icon: page.icon, cover: page.cover });

    return { document: next, fits: next.fitsAfter(this, written, removed) };
  }

  /** Whether this document fits, when it is `before` with these blocks written and taken out, and `before` fits. */
  private fitsAfter(before: DocSnapshot, written: readonly SnapBlock[], removed: readonly string[]): boolean {
    const wrote = written.map(block => block.id);
    const moved = [...removed, ...wrote].filter(id => before.get(id)?.parent !== this.get(id)?.parent);
    // The parents that lost a block or got one.
    const ends = new Set(moved.flatMap(id => [before.get(id)?.parent, this.get(id)?.parent]));
    const parents = [...new Set([null, ...ends, ...wrote])]
      .filter((id): id is string | null => id === null || (id !== undefined && this.has(id)));
    // A list that stays needs no look at its blocks: it can be thousands, and only a moved one can be wrong in it.
    const [stay, change] = [true, false].map(stays => parents.filter(id => sameList(before.childrenOf(id), this.childrenOf(id)) === stays));
    const lists = new Map(change.map(id => [id, new Set(this.childrenOf(id))]));

    return stay.every(id => !ends.has(id))
      && [...lists].every(([parent, ids]) => ids.size === this.childrenOf(parent).length && [...ids].every(id => this.get(id)?.parent === parent))
      && written.every(({ id, parent }) => parent === null || this.has(parent) ? lists.get(parent)?.has(id) ?? true : false)
      && [...removed, ...change].every(id => before.childrenOf(id).every(child => this.get(child)?.parent !== id || lists.get(id)?.has(child) === true))
      && this.areUnderRoot(written);
  }

  private areUnderRoot(blocks: readonly SnapBlock[]): boolean {
    const known = new Set<string>();

    return blocks.every((block) => {
      const chain = new Set<string>();
      const cursor: { id: string | null } = { id: block.id };

      while (cursor.id !== null && !known.has(cursor.id)) {
        if (chain.has(cursor.id)) {
          return false;
        }
        chain.add(cursor.id);
        cursor.id = this.get(cursor.id)?.parent ?? null;
      }
      chain.forEach(id => known.add(id));

      return true;
    });
  }

  /** Whether these blocks, as a host sent them, have the ids, parents and children that this document has. */
  public hasLinksOf(blocks: readonly OutputBlockData[]): boolean {
    return blocks.every(({ id, parent = null, content = [] }) => {
      const block = id === undefined ? undefined : this.get(id);

      return block !== undefined && block.parent === parent && sameList(block.content, content);
    });
  }

  /** For reading only: other snapshots may hold the same block. */
  public get(id: string): SnapBlock | undefined {
    return this.blocks.get(id);
  }

  /** The block, for writing to it now. Ask again after a clone. */
  public edit(id: string): SnapBlock | undefined {
    return this.writable(id, record => copyRecord(record), this.own);
  }

  /** The block, for replacing its fields now. Other snapshots share the values in them, so never write into one. */
  public editFields(id: string): SnapBlock | undefined {
    return this.writable(id, record => ({ ...record }), this.ownFields);
  }

  private writable(
    id: string,
    copyFields: (record: Record<string, unknown>) => Record<string, unknown>,
    copied: Set<string>
  ): SnapBlock | undefined {
    const block = this.blocks.get(id);

    this.touch(id);
    this.order?.touch(id);
    if (block === undefined || this.own.has(id) || copied.has(id)) {
      if (block !== undefined) {
        forgetTexts(block);
      }

      return block;
    }
    const copy: SnapBlock = {
      ...block,
      data: copyFields(block.data),
      ...(block.tunes !== undefined && { tunes: copyFields(block.tunes) }),
      content: [...block.content],
      rest: copyFields(block.rest),
    };

    this.blocks.set(id, copy);
    copied.add(id);

    return copy;
  }

  public ids(): string[] {
    return this.blocks.ids();
  }

  public childrenOf(parentId: string | null): readonly string[] {
    return parentId === null ? this.root : this.blocks.get(parentId)?.content ?? [];
  }

  public parentOf(id: string): string | null {
    return this.blocks.get(id)?.parent ?? null;
  }

  public isUnder(id: string, ancestorId: string): boolean {
    const seen = new Set<string>([id]);
    const cursor: { id: string | null } = { id: this.parentOf(id) };

    while (cursor.id !== null && !seen.has(cursor.id)) {
      if (cursor.id === ancestorId) {
        return true;
      }
      seen.add(cursor.id);
      cursor.id = this.parentOf(cursor.id);
    }

    return false;
  }

  public subtree(id: string): string[] {
    return [id, ...this.readingOrder(id).map(block => block.id)];
  }

  public readingOrder(rootId: string | null): readonly Place[] {
    return rootId === null ? this.ordered().places() : this.walk(rootId);
  }

  private ordered(): BlockOrder {
    this.order ??= BlockOrder.of(this.walk(null));

    return this.order;
  }

  private walk(rootId: string | null): Place[] {
    const result: Place[] = [];
    const stack = this.childrenOf(rootId).map(id => ({ id, depth: 0 })).reverse();
    const seen = new Set<string>();

    while (stack.length > 0) {
      const block = stack.pop();

      if (block === undefined || seen.has(block.id) || !this.blocks.has(block.id)) {
        continue;
      }
      seen.add(block.id);
      result.push(block);
      appendAll(stack, this.childrenOf(block.id).map(id => ({ id, depth: block.depth + 1 })).reverse());
    }

    return result;
  }

  public cellOf(id: string): { tableId: string; row: number; col: number } | null {
    const seen = new Set<string>();
    const cursor: { id: string | null } = { id };

    while (cursor.id !== null && !seen.has(cursor.id)) {
      const member = cursor.id;

      seen.add(member);
      const parentId = this.parentOf(member);
      const parent = parentId === null ? undefined : this.blocks.get(parentId);
      const cell = cellPosition(parent?.data.content, member);

      if (parent !== undefined && cell !== null) {
        return { tableId: parent.id, ...cell };
      }
      cursor.id = parentId;
    }

    return null;
  }

  public put(block: SnapBlock): void {
    if (this.blocks.has(block.id)) {
      this.order = null;
    }
    this.touch(block.id);
    this.blocks.set(block.id, block);
    this.own.add(block.id);
    forgetTexts(block);
  }

  public drop(id: string): void {
    this.unlink(id);
    if (this.childrenOf(id).length > 0) {
      this.order = null;
    }
    this.blocks.delete(id);
    this.own.delete(id);
    this.ownFields.delete(id);
  }

  public link(id: string, parentId: string | null, afterId: string | null): void {
    if (!this.blocks.has(id) || (parentId !== null && !this.blocks.has(parentId))) {
      return;
    }
    const block = this.editFields(id);
    const order = parentId === null ? this.ownRoot() : this.editFields(parentId)?.content;

    if (block === undefined || order === undefined) {
      return;
    }
    const at = afterId === null ? 0 : order.indexOf(afterId) + 1;

    if (!this.keepsOrder(block, parentId, at === 0 ? null : afterId)) {
      this.order = null;
    }
    order.splice(at, 0, id);
    block.parent = parentId;
  }

  private ownRoot(): string[] {
    if (this.rootShared) {
      this.root = [...this.root];
      this.rootShared = false;
    }

    return this.root;
  }

  /** Puts a block that is about to be linked in the kept order. False: the order must be read again. */
  private keepsOrder(block: SnapBlock, parentId: string | null, afterId: string | null): boolean {
    const depth = parentId === null ? -1 : this.order?.depthOf(parentId) ?? null;

    if (this.order === null || depth === null || block.content.length > 0) {
      return false;
    }
    const before = afterId === null ? parentId : this.lastUnder(afterId);

    return (before !== null || parentId === null) && this.order.insert({ id: block.id, depth: depth + 1 }, before);
  }

  /** The block read last in a subtree. */
  private lastUnder(id: string): string {
    const seen = new Set<string>();
    const cursor = { id };

    while (!seen.has(cursor.id)) {
      seen.add(cursor.id);
      cursor.id = this.childrenOf(cursor.id).at(-1) ?? cursor.id;
    }

    return cursor.id;
  }

  public unlink(id: string): void {
    const block = this.editFields(id);

    if (block === undefined) {
      return;
    }
    const order = block.parent === null ? this.ownRoot() : this.editFields(block.parent)?.content;
    const index = order?.indexOf(id) ?? -1;

    if (block.content.length > 0) {
      this.order = null;
    }
    this.order?.remove(id);

    if (order !== undefined && index >= 0) {
      order.splice(index, 1);
    }
    block.parent = null;
  }
}
