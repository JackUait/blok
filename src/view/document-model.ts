/**
 * Normalizes a saved document (`OutputData` or the loose wire shape) into the
 * lookup structures the view renderer walks: defensive per-block
 * normalization plus the flat-with-references hierarchy (`parent`/`content`
 * fields, mirroring what the Saver emits — see `makeOutput` in
 * `src/components/modules/saver.ts`).
 *
 * PURITY CONTRACT: no DOM access, no editor-module imports. The legacy grammar
 * is the one exception: it is zero-dependency and DOM-free.
 */
import type { LooseOutputData, OutputBlockData, OutputData } from '../../types';
import { orderByContent } from '../shared/content-order';
import { ownEntry } from '../shared/own-entry';
import { isAnnotationType } from '../shared/annotation-blocks';
import { viewBlocksToHtml } from './rich-text-input';
import {
  CALLOUT_DEFAULT_EMOJI,
  VARIANT_TO_BG_PRESET,
  WARNING_EMOJI,
  LEGACY_GRAMMAR,
  expandLegacyBlocks,
  matchLegacyRule,
} from '../components/migration/legacy-grammar.mjs';
import { insertAll, replaceAll } from '../shared/large-arrays';

/**
 * A block after defensive normalization: guaranteed string `type` and object
 * `data`; `id` present only when it is a non-empty string.
 */
export interface ViewBlock {
  id?: string;
  type: string;
  data: Record<string, unknown>;
}

/**
 * Lookup structures for one render run.
 */
export interface DocumentModel {
  /** Blocks with no (or unresolvable/dangling) parent, in document order. */
  topLevel: ViewBlock[];
  /** Every identified block, keyed by id (first occurrence wins). */
  byId: Map<string, ViewBlock>;
  /** Ids generated only to connect id-less legacy children. */
  syntheticIds: ReadonlySet<string>;
  /**
   * Structural children of a block, in document order.
   * @param id - parent block id (undefined → no children)
   */
  childrenOf(id: string | undefined): ViewBlock[];
  /**
   * Ids a block names in its `content[]` that no block in the document
   * carries. That child is gone, and only the container knows it was ever
   * named — nothing downstream can tell the difference from an empty list.
   * @param id - container block id (undefined → none)
   */
  unresolvedContentOf(id: string | undefined): string[];
}

/**
 * Narrow an unknown value to a plain record.
 * @param value - value to check
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Normalize one raw block entry from the wire. Returns null for malformed
 * entries (non-objects, missing/empty `type`), which the renderer skips.
 * @param entry - raw entry from a blocks array
 */
export const normalizeViewBlock = (entry: unknown): ViewBlock | null => {
  if (!isRecord(entry) || typeof entry.type !== 'string' || entry.type === '') {
    return null;
  }
  const data = isRecord(entry.data) ? entry.data : {};

  return typeof entry.id === 'string' && entry.id !== ''
    ? { id: entry.id, type: entry.type, data }
    : { type: entry.type, data };
};

/**
 * Read the structural parent reference from a raw block entry. The saved
 * output shape uses `parent`; `parentId` is accepted defensively (it is the
 * field name used by internal serializers).
 * @param entry - raw entry from a blocks array
 */
export const parentIdOf = (entry: Record<string, unknown>): string | null => {
  const raw = entry.parent ?? entry.parentId;

  return typeof raw === 'string' && raw !== '' ? raw : null;
};

/**
 * The child ids a container names on its own entry. The Saver writes
 * containment on BOTH sides (`content` here, `parent` on the child); documents
 * exist that carry only this one, and their children used to escape.
 * @param entry - raw entry from a blocks array
 */
export const contentIdsOf = (entry: Record<string, unknown>): string[] => {
  if (entry.content === undefined || !Array.isArray(entry.content)) {
    return [];
  }

  return entry.content.filter((id): id is string => typeof id === 'string' && id !== '');
};

/**
 * Move an Editor.js-era embed URL to where every reader looks. It was stored at
 * `data.data`; the markdown and plain-text readers only ever read `url`/
 * `source`, so the block served as an empty link everywhere. Returns a new
 * `data` object — the original belongs to the caller's document.
 * @param block - the normalized block to read
 */
const withLegacyEmbedSource = (block: ViewBlock): ViewBlock => {
  const { data } = block;
  const legacy = data.data;

  const isBlank = (value: unknown): boolean => typeof value !== 'string' || value === '';

  if (block.type !== 'embed' || typeof legacy !== 'string' || legacy === '') {
    return block;
  }

  if (!isBlank(data.url) || !isBlank(data.source)) {
    return block;
  }

  return { ...block, data: { ...data, source: legacy } };
};

/**
 * A legacy block's data rewritten to the shape the editor migrates it to on
 * load (`src/components/migration/legacy-grammar.mjs`). Only the block itself
 * changes here; its nested children come from `legacyChildren`, which must
 * read the ORIGINAL data. Returns a new object — the original belongs to the
 * caller's document.
 * @param block - the normalized block to read
 */
const withCurrentShape = (block: ViewBlock): ViewBlock => {
  const { data, type } = block;

  if (type === 'warning') {
    return { ...block, type: 'callout', data: { emoji: WARNING_EMOJI, textColor: null, backgroundColor: 'orange' } };
  }

  if (type === 'toggleList' && 'title' in data) {
    return typeof data.titleVariant === 'number'
      ? { ...block, type: 'header', data: { text: data.title, level: data.titleVariant, isToggleable: true } }
      : { ...block, type: 'toggle', data: { text: data.title } };
  }

  if (type === 'callout' && 'body' in data) {
    const variant = typeof data.variant === 'string' ? data.variant : 'general';
    const emoji = data.isEmojiVisible === false ? '' : (data.emoji ?? CALLOUT_DEFAULT_EMOJI);

    return {
      ...block,
      data: { emoji, textColor: null, backgroundColor: VARIANT_TO_BG_PRESET[variant] ?? null },
    };
  }

  const rule = matchLegacyRule(block);

  /** One-to-one rules (linkTool, attaches, raw, image) run the editor's own expander. */
  if (rule === null || rule.cardinality !== '1:1') {
    return block;
  }

  /** An empty id is dropped by normalizeViewBlock, so no id is invented here. */
  const [expanded] = expandLegacyBlocks([block], { generateId: () => '' });

  return normalizeViewBlock(expanded) ?? block;
};

/**
 * Types whose LEGACY data nests its child blocks in `data.body.blocks[]`. A
 * current `toggle` keeps its children by reference like every other container.
 */
const LEGACY_BODY_TYPES = new Set(['callout', 'toggleList']);

/**
 * Types whose LEGACY data nests item text in `data.items[]`. A current `list`
 * block is flat — one block per item, nested by reference.
 */
const LEGACY_ITEM_TYPES = new Set(['list', 'checklist']);

/**
 * Turn one legacy list item into a `list` block, so every reader treats it the
 * way it treats a current one. An item is `{ content, items[] }`; the oldest
 * checklists name the field `text`, and a very old list stores a bare string.
 * Its own `items` ride along and are expanded by the same rule, one level down.
 * @param item - raw entry from a `data.items` array
 */
const legacyItemBlock = (item: unknown, style: unknown): unknown => {
  const listData = (text: unknown, source?: Record<string, unknown>): Record<string, unknown> => ({
    text,
    ...(typeof style === 'string' ? { style } : {}),
    ...(source !== undefined && Array.isArray(source.items) ? { items: source.items } : {}),
    /** A legacy checklist item carries its own tick; the current list block still reads `checked`. */
    ...(source !== undefined && typeof source.checked === 'boolean' ? { checked: source.checked } : {}),
  });

  if (typeof item === 'string') {
    return { type: 'list', data: listData(item) };
  }

  if (!isRecord(item)) {
    return null;
  }

  const text = [item.content, item.text].find((value) => typeof value === 'string') ?? '';

  return { type: 'list', data: listData(text, item) };
};

/**
 * The list style a legacy block's items inherit. A legacy `checklist` block is a
 * separate type; the current list expresses the same thing as a style, so the
 * type is what names it.
 * @param block - the normalized block to read
 */
const legacyStyle = (block: ViewBlock): unknown =>
  (block.type === 'checklist' ? 'checklist' : block.data.style);

/**
 * A legacy list block's items, or null when this is not one. A block that holds
 * items but no text of its own is nothing BUT its items: emitting it would add
 * an empty bullet and push every item a level too deep. An item block — which
 * this function also produces — does have text, so its own sub-items nest under
 * it as children instead.
 * @param block - the normalized block to read
 */
const legacyItemGroup = (block: ViewBlock): unknown[] | null => {
  const { data, type } = block;

  if (!LEGACY_ITEM_TYPES.has(type) || !Array.isArray(data.items)) {
    return null;
  }

  if (typeof data.text === 'string' && data.text !== '') {
    return null;
  }

  return data.items.map((item) => legacyItemBlock(item, legacyStyle(block))).filter((item) => item !== null);
};

/**
 * The child blocks a legacy block nests inside its own `data`, in reading
 * order. Empty for every current block — those keep their children by
 * reference, which the `parent`/`content` walk below already resolves.
 *
 * A legacy title becomes a leading paragraph rather than a field on the
 * container: `callout` has no text field of its own at all, so inventing one
 * would put content somewhere no renderer looks.
 * @param block - the normalized block to read
 */
const legacyChildren = (block: ViewBlock): unknown[] => {
  const { data, type } = block;

  const children: unknown[] = [];

  /** A warning has no text field either: title and message become paragraphs. */
  if (type === 'warning') {
    return [data.title, data.message]
      .filter((text) => typeof text === 'string' && text !== '')
      .map((text) => ({ type: 'paragraph', data: { text } }));
  }

  if (LEGACY_BODY_TYPES.has(type)) {
    /** A toggleList title becomes the toggle's own text, not a child. */
    if (type !== 'toggleList' && typeof data.title === 'string' && data.title !== '') {
      children.push({ type: 'paragraph', data: { text: data.title } });
    }

    if (isRecord(data.body) && Array.isArray(data.body.blocks)) {
      data.body.blocks.forEach((child: unknown) => children.push(child));
    }

    return children;
  }

  /** `type: 'columns'` is legacy-only — the columns tool writes `column_list`/`column`. */
  if (type === 'columns' && Array.isArray(data.cols)) {
    data.cols.forEach((column: unknown) => {
      if (isRecord(column) && Array.isArray(column.blocks)) {
        column.blocks.forEach((child: unknown) => children.push(child));
      }
    });

    return children;
  }

  if (LEGACY_ITEM_TYPES.has(type) && Array.isArray(data.items)) {
    return data.items.map((item) => legacyItemBlock(item, legacyStyle(block))).filter((item) => item !== null);
  }

  return [];
};

/**
 * A table renders only the ids its cells list, so strays of a tabs block in a
 * cell join that cell right after the tabs id, as the editor's table adopts
 * them. Returns a copy: `data` still points into the caller's document.
 * @param content - the table's raw `data.content`
 * @param tabsId - the tabs block's id
 * @param strays - the blocks leaving the tabs block, in order
 */
const withStraysInCell = (content: unknown, tabsId: string, strays: ViewBlock[]): unknown => {
  if (!Array.isArray(content)) {
    return content;
  }

  const ids = strays.flatMap((stray) => (stray.id === undefined ? [] : [stray.id]));
  const placed = { done: false };

  return content.map((row: unknown) => (!Array.isArray(row) ? row : row.map((cell: unknown) => {
    const blocks: unknown[] = !placed.done && isRecord(cell) && Array.isArray(cell.blocks) ? cell.blocks : [];
    const at = blocks.indexOf(tabsId);

    if (at === -1 || !isRecord(cell)) {
      return cell;
    }

    placed.done = true;

    return { ...cell, blocks: [...blocks.slice(0, at + 1), ...ids, ...blocks.slice(at + 1)] };
  })));
};

/**
 * Move every non-`tab` child of a `tabs` block out, the way the tabs tool
 * evicts them on load (`scheduleRogueEviction`): each lands in the tabs
 * block's own parent, right after the tabs block, order and subtree kept.
 * Tabs are handled in document order, so a stray `tabs` moved out by an outer
 * one hands its own strays to its new parent, as in the editor.
 * @param topLevel - root blocks, mutated in place
 * @param children - children by parent id, mutated in place
 */
const hoistTabsStrays = (topLevel: ViewBlock[], children: Map<string, ViewBlock[]>): void => {
  const parentOf = new Map<ViewBlock, ViewBlock | null>();
  const tabsBlocks: ViewBlock[] = [];
  const seen = new Set<ViewBlock>();

  /** A loop, not a call per level: a deep outline overflows the stack of a server engine. */
  const waiting: Array<{ block: ViewBlock; parent: ViewBlock | null }> = topLevel.map((block) => ({ block, parent: null })).reverse();

  while (waiting.length > 0) {
    const next = waiting.pop();

    if (next === undefined || seen.has(next.block)) {
      continue;
    }

    const { block, parent } = next;

    seen.add(block);
    parentOf.set(block, parent);

    if (block.type === 'tabs') {
      tabsBlocks.push(block);
    }

    const below = block.id === undefined ? [] : children.get(block.id) ?? [];

    [...below].reverse().forEach((child) => waiting.push({ block: child, parent: block }));
  }

  for (const tabs of tabsBlocks) {
    const own = tabs.id === undefined ? [] : children.get(tabs.id) ?? [];
    const strays = own.filter((child) => child.type !== 'tab');
    const parent = parentOf.get(tabs) ?? null;
    const siblings = parent === null ? topLevel : children.get(parent.id ?? '');
    const at = siblings?.indexOf(tabs) ?? -1;

    if (tabs.id === undefined || strays.length === 0 || siblings === undefined || at === -1) {
      continue;
    }

    children.set(tabs.id, own.filter((child) => child.type === 'tab'));

    strays.forEach((stray) => parentOf.set(stray, parent));
    insertAll(siblings, at + 1, strays);

    if (parent?.type === 'table') {
      parent.data = { ...parent.data, content: withStraysInCell(parent.data.content, tabs.id, strays) };
    }
  }
};

/**
 * Removes comment threads and everything under them. Runs after parents are
 * resolved, so a reply leaves with its thread instead of being promoted.
 * @param topLevel - root blocks
 * @param children - children by parent id
 * @param byId - blocks by id
 */
const dropAnnotations = (topLevel: ViewBlock[], children: Map<string, ViewBlock[]>, byId: Map<string, ViewBlock>): void => {
  const drop = (root: ViewBlock): void => {
    const pending = [root];

    // for...of also visits blocks pushed during the loop.
    for (const block of pending) {
      if (block.id === undefined) continue;
      const below = children.get(block.id) ?? [];

      children.delete(block.id);
      byId.delete(block.id);
      below.forEach((child) => pending.push(child));
    }
  };
  const keep = (list: ViewBlock[]): ViewBlock[] => list.filter((block) => {
    if (!isAnnotationType(block.type)) return true;
    drop(block);

    return false;
  });

  replaceAll(topLevel, keep(topLevel));
  for (const [parentId, list] of [...children]) {
    if (children.has(parentId)) children.set(parentId, keep(list));
  }
};

/** The types {@link buildDocumentModel} may read as another block, as more blocks, or in another place. */
const RESHAPED_TYPES: ReadonlySet<string> = new Set([...LEGACY_GRAMMAR.map(({ legacyType }) => legacyType), ...LEGACY_BODY_TYPES, ...LEGACY_ITEM_TYPES, 'columns', 'embed', 'warning']);

/** Whether the model holds this block as it is saved, where it is saved. */
export const keepsShape = (block: ViewBlock): boolean => {
  if (block.type === 'tabs' || isAnnotationType(block.type)) {
    return false;
  }

  return !RESHAPED_TYPES.has(block.type)
    || (withCurrentShape(withLegacyEmbedSource(block)) === block && legacyItemGroup(block) === null && legacyChildren(block).length === 0);
};

/** Legacy types the view reads as another type. The rest keep their name and get their current shape. */
export const isRenamedType = (block: ViewBlock): boolean =>
  block.type === 'checklist' || withCurrentShape(block).type !== block.type;

/**
 * Build the document model for one render run.
 * @param input - saved document, tolerant of the loose wire shape and nullish input
 * @param options - `renderers`: the host's own block renderers. A legacy block
 * whose saved type has one keeps its type and data, or that renderer is never found.
 * `unmarkedTypes`: see `viewBlocksToHtml`.
 */
export const buildDocumentModel = (
  input: OutputData | LooseOutputData | null | undefined,
  options: { content?: boolean; renderers?: Record<string, unknown>; unmarkedTypes?: ReadonlySet<string> } = {}
): DocumentModel => {
  const rawBlocks: unknown[] = Array.isArray(input?.blocks) ? viewBlocksToHtml(input.blocks as OutputBlockData[], options.unmarkedTypes) : [];

  const entries: Array<{ block: ViewBlock; parentId: string | null }> = [];
  const byId = new Map<string, ViewBlock>();
  /** Most documents hold neither tabs nor annotations, and the passes for them walk every block. */
  const types = new Set<string>();

  /** Containers naming their children by id, in document order. */
  const contentClaims: Array<{ parentId: string; childIds: string[] }> = [];

  /**
   * Every id the document itself uses, so a synthetic one given to a legacy
   * container can never collide with a real block and steal its children.
   */
  const takenIds = new Set<string>();
  const synthetic = { count: 0 };
  const syntheticIds = new Set<string>();

  const takeUsedIds = (): void => {
    for (const raw of rawBlocks) {
      if (isRecord(raw) && typeof raw.id === 'string' && raw.id !== '') {
        takenIds.add(raw.id);
      }
    }
  };

  /** An id for a legacy container that has none — children hang off an id. */
  const nextSyntheticId = (): string => {
    // Only a legacy container without an id asks, so most documents never fill the set.
    if (synthetic.count === 0) {
      takeUsedIds();
    }
    for (;;) {
      synthetic.count += 1;

      const id = `blok-legacy-${synthetic.count}`;

      if (!takenIds.has(id)) {
        takenIds.add(id);

        return id;
      }
    }
  };

  /**
   * Read one raw entry and whatever it nests inside its own `data`.
   * @param raw - raw entry from a blocks array, or from a legacy container
   * @param nestedParentId - the legacy container this came out of, if any
   */
  const visit = (raw: unknown, nestedParentId: string | null): void => {
    const normalized = normalizeViewBlock(raw);

    if (normalized === null || !isRecord(raw)) {
      return;
    }

    const parentId = nestedParentId ?? parentIdOf(raw);
    const keepsSavedShape = options.renderers !== undefined && ownEntry(options.renderers, normalized.type) !== undefined && isRenamedType(normalized);
    const group = keepsSavedShape ? null : legacyItemGroup(normalized);

    /** A list block that is only a wrapper for its items IS those items. */
    if (group !== null) {
      if (normalized.id !== undefined && !byId.has(normalized.id)) {
        byId.set(normalized.id, normalized);
      }

      for (const item of group) {
        visit(item, parentId);
      }

      return;
    }

    // A kept block still holds its title and items as data. Only a body is made of blocks.
    const children = keepsSavedShape && !LEGACY_BODY_TYPES.has(normalized.type) ? [] : legacyChildren(normalized);
    const block = keepsSavedShape ? normalized : withCurrentShape(withLegacyEmbedSource(normalized));

    /**
     * Anything that came out of a legacy container needs an id even when it has
     * no children: the Markdown serializer treats an id-less block as top level,
     * so a claimed child without one is emitted twice — once inside its
     * container and once after it.
     */
    if (block.id === undefined && (children.length > 0 || nestedParentId !== null)) {
      block.id = nextSyntheticId();
      syntheticIds.add(block.id);
    }

    entries.push({ block, parentId });
    types.add(block.type);

    if (block.id !== undefined) {
      const contentIds = contentIdsOf(raw);

      if (contentIds.length > 0) {
        contentClaims.push({ parentId: block.id, childIds: contentIds });
      }
    }

    if (block.id !== undefined && !byId.has(block.id)) {
      byId.set(block.id, block);
    }

    for (const child of children) {
      visit(child, block.id ?? null);
    }
  };

  for (const raw of rawBlocks) {
    visit(raw, null);
  }

  const topLevel: ViewBlock[] = [];
  const children = new Map<string, ViewBlock[]>();

  /** A child's own `parent` is authoritative; `content[]` only fills the gaps. */
  const explicitParent = new Map<string, string>();

  for (const { block, parentId } of entries) {
    if (block.id !== undefined && parentId !== null && !explicitParent.has(block.id)) {
      explicitParent.set(block.id, parentId);
    }
  }

  const claimedParent = new Map<string, string>();

  /** A block above each id already walked, so a long chain is not walked again. */
  const shortcuts = new Map<string, string>();

  /**
   * The last block up the parent chain of `id`. A loop of explicit parents
   * has no top; any block of the loop is returned.
   * @param id - block to start from
   */
  const topOf = (id: string): string => {
    const path = new Set([id]);

    // for...of also visits ids added during the loop, and a Set adds each once.
    for (const at of path) {
      const next = shortcuts.get(at) ?? explicitParent.get(at) ?? claimedParent.get(at);

      if (next !== undefined) {
        path.add(next);
      }
    }

    const top = [...path][path.size - 1];

    path.forEach((at) => {
      if (at !== top) {
        shortcuts.set(at, top);
      }
    });

    return top;
  };

  /**
   * Give `childId` to the container that names it, unless something better
   * already owns it or the edge would close a loop: two containers naming each
   * other in `content[]` would hang the renderer's descent. A claimable child
   * has no parent yet, so it is above `parentId` only as its top.
   * @param parentId - the container naming the child in its `content[]`
   * @param childId - the named child
   */
  const claimChild = (parentId: string, childId: string): void => {
    const claimable = byId.has(childId)
      && !explicitParent.has(childId)
      && !claimedParent.has(childId)
      && topOf(parentId) !== childId;

    if (claimable) {
      claimedParent.set(childId, parentId);
    }
  };

  const unresolvedContent = new Map<string, string[]>();

  for (const { parentId, childIds } of contentClaims) {
    childIds.forEach((childId) => claimChild(parentId, childId));

    const missing = childIds.filter((childId) => !byId.has(childId));

    if (missing.length > 0) {
      unresolvedContent.set(parentId, [...unresolvedContent.get(parentId) ?? [], ...missing]);
    }
  }

  for (const { block, parentId } of entries) {
    const resolvedParentId = parentId ?? (block.id === undefined ? null : claimedParent.get(block.id) ?? null);

    /** Dangling/self parents promote the block to root — never drop content. */
    if (resolvedParentId === null || resolvedParentId === block.id || !byId.has(resolvedParentId)) {
      topLevel.push(block);
      continue;
    }

    const siblings = children.get(resolvedParentId) ?? [];

    siblings.push(block);
    children.set(resolvedParentId, siblings);
  }

  const contentOf = new Map<string, string[]>();

  for (const { parentId, childIds } of contentClaims) {
    if (!contentOf.has(parentId)) {
      contentOf.set(parentId, childIds);
    }
  }

  for (const [parentId, siblings] of children) {
    const content = contentOf.get(parentId);

    if (content !== undefined) {
      children.set(parentId, orderByContent(siblings, content));
    }
  }

  if (types.has('tabs')) {
    hoistTabsStrays(topLevel, children);
  }

  if (options.content === true && [...types].some(isAnnotationType)) {
    dropAnnotations(topLevel, children, byId);
  }

  return {
    topLevel,
    byId,
    syntheticIds,
    childrenOf: (id: string | undefined): ViewBlock[] => (id === undefined ? [] : children.get(id) ?? []),
    unresolvedContentOf: (id: string | undefined): string[] =>
      (id === undefined ? [] : unresolvedContent.get(id) ?? []),
  };
};
