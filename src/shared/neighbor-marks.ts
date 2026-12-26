/**
 * The marks a block holder gets from the blocks around it, from plain facts and
 * without the DOM, so a block off the page is spaced like one on it. The rules
 * that read them are in block-gaps.css (gaps) and main.css (selection plate):
 * - follows `list`: a list item or toggle under another one, or right under one as its first child, closes up to 11px;
 * - `list-tail`: the same under a toggle whose last child is a list item;
 * - `page`: a page link under another one closes up to 5px;
 * - `parent`: a first child sits 6px closer to its parent;
 * - `parent-list`: a page link first under a list item sits 10px closer.
 * A last child also carries nest-out: how many levels it closes that add 6px after it.
 */

const LIST_LIKE = new Set(['list', 'toggle']);
// A link to page draws the sub-page's row (Notion: one row, its arrow aside), so it spaces the same.
const PAGE_ROWS = new Set(['page', 'page-link']);
/** block-gaps.css and main.css have a rule per level up to this. */
const MAX_LEVELS = 8;

export const FOLLOWS = 'data-blok-follows';
export const NEST_OUT = 'data-blok-nest-out';
export const PLATE_COVER = 'data-blok-plate-cover';
/** `first`, `second` and `last` in a container, as words. A position selector would count a spacer. */
export const PLACE = 'data-blok-place';

/** The container lists whose blocks get no marks: a table's cells keep their own look, and a database draws its rows itself. */
const UNMARKED_LISTS = ['data-blok-table-cell-blocks', 'data-blok-database-row-pool'];

/** Every list whose blocks get marks. */
export const BLOCK_LIST = `[data-blok-redactor], [data-blok-nested-blocks]${UNMARKED_LISTS.map((name) => `:not([${name}])`).join('')}`;

/** Whether a selection plate is on a block, or fading out. */
export type PlateState = 'in' | 'out' | null;

/** What the marks need to know about one block of a list. */
export interface MarkRow {
  readonly tool: string | null;
  /** The value of `data-blok-depth`. */
  readonly depth: number;
  readonly plate: PlateState;
  /** The tool of the last block in its own child slot. */
  lastChildTool: () => string | null;
  /** How far a list item indents its own row. */
  listIndent: () => number;
}

/** Start and end index, end not included. */
export type Range = [number, number];

/** Attribute name to value; null means the holder has no such mark. */
export type RowMarks = Readonly<Record<string, string | null>>;

const isListLike = (tool: string | null | undefined): boolean => LIST_LIKE.has(tool ?? '');
const isPageRow = (tool: string | null | undefined): boolean => PAGE_ROWS.has(tool ?? '');
const upTo = (levels: number): string | null => (levels > 0 ? String(Math.min(levels, MAX_LEVELS)) : null);

/** A list item ends its children with no extra space when the last one closes up to it. */
const addsSpaceAfter = (parent: MarkRow, last: MarkRow): boolean =>
  !(isListLike(parent.tool) && (isListLike(last.tool) || isPageRow(last.tool)));

const siblingMark = ({ tool }: MarkRow, above: MarkRow): string | null => {
  if (isListLike(tool) && isListLike(above.tool)) {
    return above.tool === 'toggle' && above.lastChildTool() === 'list' ? 'list-tail' : 'list';
  }

  return isPageRow(tool) && isPageRow(above.tool) ? 'page' : null;
};

const childMark = ({ tool }: MarkRow, parent: MarkRow): string => {
  if (!isListLike(parent.tool)) {
    return 'parent';
  }
  if (isListLike(tool)) {
    return 'list';
  }

  return isPageRow(tool) ? 'parent-list' : 'parent';
};

const followsMark = (row: MarkRow, sibling: MarkRow | undefined, parent: MarkRow | undefined): string | null => {
  if (row.tool === null) {
    return null;
  }
  if (sibling !== undefined) {
    return siblingMark(row, sibling);
  }

  return parent === undefined ? null : childMark(row, parent);
};

/**
 * Whether a row can stand at `level` in a tree: a list starts at 0 and never goes below it or
 * down by more than one level at a time. It depends on nothing but the row right above.
 * @param level - the row's level
 * @param above - the level of the row right above, if there is one
 */
export const fitsTree = (level: number, above: number | undefined): boolean =>
  level >= 0 && level <= (above === undefined ? 0 : above + 1);

/**
 * Each row's level in its list, from 0. Under a layout block (columns, tabs) a list item keeps
 * its depth in the whole document while every other block is 0, so the marks cannot be a tree:
 * then the list is read as flat, the way Blok draws it there. `misfits` are the rows that make it so.
 */
export const levelsOf = (rows: readonly MarkRow[]): { levels: number[]; misfits: number[]; base: number } => {
  const base = rows.length === 0 ? 0 : rows[0].depth;
  const levels = rows.map(({ depth }) => depth - base);
  const misfits = [...levels.keys()].filter((index) => !fitsTree(levels[index], levels[index - 1]));

  return { levels: misfits.length === 0 ? levels : levels.map(() => 0), misfits, base };
};

/** A list item or toggle edge: 1px by a list sibling, else 0px under a list parent, else the default 2px. */
const listInset = (row: MarkRow, sibling: MarkRow | undefined, parentTool: string | null | undefined): string | null => {
  if (!isListLike(row.tool)) {
    return null;
  }
  if (isListLike(sibling?.tool)) {
    return '1';
  }

  return isListLike(parentTool) ? '0' : null;
};

/** Each row's next tree sibling: the next row at its level before the list climbs above it. */
const nextSiblingsOf = (rows: readonly MarkRow[], levels: readonly number[]): Array<MarkRow | undefined> => {
  const next: Array<MarkRow | undefined> = [];
  const seen: MarkRow[] = [];

  rows.map((_, step) => rows.length - 1 - step).forEach((index) => {
    const level = levels[index];

    next[index] = seen[level];
    seen[level] = rows[index];
    seen.length = level + 1;
  });

  return next;
};

const joinOf = (top: boolean, bottom: boolean): string | null => {
  if (top) {
    return bottom ? 'middle' : 'end';
  }

  return bottom ? 'start' : null;
};

/** The place mark of a block in a container's list. */
export const placeMark = (isFirst: boolean, isSecond: boolean, isLast: boolean): string | null => {
  const words = [isFirst ? 'first' : '', isSecond ? 'second' : '', isLast ? 'last' : ''].filter((word) => word !== '');

  return words.length === 0 ? null : words.join(' ');
};

/**
 * The marks of `rows[from..to)`. The other rows are only read: they are the
 * neighbors those marks depend on.
 *
 * Marks for the selection plate (main.css):
 * - plate-top / plate-bottom: a list item's edge inset (1 or 0; no mark is 2);
 * - precedes: the follows mark of the row right below, whose margin overlaps this one;
 * - plate-join, plate-cover, plate-reach: a selected parent and its flat children read as one plate.
 *   Delete and copy take a parent's flat children with it, so they are under its plate too.
 * @param rows - the blocks of one list, in order; flat children among them
 * @param levels - each row's level, from {@link levelsOf}
 * @param owner - the tool of the block whose list it is, or null for the page
 * @param range - the rows to mark
 */
export const neighborMarks = (rows: readonly MarkRow[], levels: readonly number[], owner: string | null, [from, to]: Range): RowMarks[] => {
  const nextSiblings = nextSiblingsOf(rows, levels);
  // The latest row seen at each level: its ancestors and its tree siblings.
  const open: MarkRow[] = [];
  // Per level: the plate's root row, and whether that plate is on or fading out.
  const roots: number[] = [];
  const states: PlateState[] = [];

  const facts = rows.map((row, index) => {
    const level = levels[index];
    const nextLevel = levels[index + 1] ?? 0;
    const sibling = open[level];
    const parent = level > 0 ? open[level - 1] : undefined;
    const parentTool = level > 0 ? parent?.tool : owner;
    const above = level > 0 ? states[level - 1] : null;
    const joined = above !== null && above !== undefined;
    const isMarked = index >= from && index < to;

    open[level] = row;
    open.length = level + 1;
    roots[level] = joined ? roots[level - 1] : index;
    roots.length = level + 1;
    states[level] = joined ? (row.plate ?? above) : row.plate;
    states.length = level + 1;

    return {
      follows: followsMark(row, sibling, parent),
      nestOut: isMarked
        ? open.slice(nextLevel, level).filter((ancestor, step) => addsSpaceAfter(ancestor, open[nextLevel + step + 1])).length
        : 0,
      top: listInset(row, sibling, parentTool),
      bottom: listInset(row, nextSiblings[index], parentTool),
      joined,
      root: roots[level],
      state: states[level],
    };
  });

  return facts.slice(from, to).map((fact, step) => {
    const index = from + step;
    const row = rows[index];
    const next = facts.at(index + 1);
    const join = joinOf(fact.joined, next?.joined === true);
    const root = rows[fact.root];
    const flush = ({ tool }: MarkRow): boolean => tool === 'list';
    const reach = fact.joined ? (flush(row) ? 0 : levels[index]) - (flush(root) ? 0 : levels[fact.root]) : 0;
    const isPainted = fact.joined || row.plate !== null;

    return {
      [FOLLOWS]: fact.follows,
      [NEST_OUT]: upTo(fact.nestOut),
      'data-blok-plate-top': fact.top,
      'data-blok-plate-bottom': join === 'end' ? facts[fact.root].bottom : fact.bottom,
      'data-blok-precedes': next?.follows === 'parent' && isPageRow(rows[index + 1].tool) ? 'parent-page' : next?.follows ?? null,
      'data-blok-plate-join': join,
      [PLATE_COVER]: fact.joined && row.plate === null ? fact.state : null,
      'data-blok-plate-reach': upTo(reach),
      'data-blok-plate-indent': isPainted && root.tool === 'list' ? upTo(root.listIndent()) : null,
    };
  });
};

const LONE_ROW: MarkRow = { tool: null, depth: 0, plate: null, lastChildTool: () => null, listIndent: () => 0 };

/** No marks at all, for a holder outside every {@link BLOCK_LIST}. */
export const NO_MARKS: RowMarks = Object.fromEntries(
  [PLACE, ...Object.keys(neighborMarks([LONE_ROW], [0], null, [0, 1])[0])].map((name) => [name, null])
);

/** What one block's tool does with its children, for {@link rowsOfList}. */
export interface MarkBlock {
  readonly id: string;
  readonly tool: string;
  readonly parent: string | null;
  /** `body`: a toggle's or callout's slot; `slot`: any other slot; `cells`: a table or a database, whose children get no marks; `none`: its children follow it in its own list. */
  readonly children: 'body' | 'slot' | 'cells' | 'none';
  /** A block that places its content itself: a column, a tab. */
  readonly isLayout?: boolean;
  readonly plate?: PlateState;
}

/**
 * The rows a list shows, from block data: the children of `owner`, each followed
 * by its own children when its tool draws no slot for them. Their depths are the
 * ones `BlockHierarchy.updateBlockIndentation` writes: keep the two in step.
 * @param blocks - every block, children in order
 * @param owner - the block whose list it is, or null for the page
 */
export const rowsOfList = (blocks: readonly MarkBlock[], owner: string | null): Array<MarkRow & { id: string }> => {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const byParent = new Map<string | null, MarkBlock[]>();

  blocks.forEach((block) => {
    const siblings = byParent.get(block.parent);

    if (siblings === undefined) {
      byParent.set(block.parent, [ block ]);
    } else {
      siblings.push(block);
    }
  });

  const ancestorsOf = (block: MarkBlock): MarkBlock[] => {
    const parent = block.parent === null ? undefined : byId.get(block.parent);

    return parent === undefined ? [] : [parent, ...ancestorsOf(parent)];
  };
  const depthOf = (block: MarkBlock): number => {
    const ancestors = ancestorsOf(block);

    if (ancestors.some(({ children }) => children === 'cells')) {
      return 0;
    }

    const isFlush = [block, ...ancestors].some(({ isLayout, tool }, step) => isLayout === true && (step > 0 || tool !== 'column_list'));

    return isFlush && block.tool !== 'list' && !ancestors.some(({ children }) => children === 'body') ? 0 : ancestors.length;
  };
  const shownIn = (parent: string | null): MarkBlock[] =>
    (byParent.get(parent) ?? []).flatMap((block) => [block, ...(block.children === 'none' ? shownIn(block.id) : [])]);

  return shownIn(owner).map((block) => ({
    id: block.id,
    tool: block.tool,
    depth: depthOf(block),
    plate: block.plate ?? null,
    lastChildTool: () => (block.children === 'none' ? null : shownIn(block.id).at(-1)?.tool ?? null),
    listIndent: () => (block.tool === 'list' ? ancestorsOf(block).length : 0),
  }));
};
