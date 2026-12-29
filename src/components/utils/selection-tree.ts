import type { Block } from '../block';

/**
 * The block tree as a block selection sees it (RULES K18-K26, C9).
 *
 * Its nodes are the selection units plus the column list. A column or a tab is
 * a layout piece with no node of its own: its blocks are children of the node
 * above it. So the blocks of all columns read as one run, left column first,
 * and a tab's blocks are children of the tabs block. A column list is a node
 * and a selection unit (C5): Shift+Up from a column's first block selects it (K21).
 */
export interface SelectionTreeSource {
  blocks: readonly Block[];
  getBlockById(id: string): Block | undefined;
  isSelectionUnit(block: Block): boolean;
}

/** One level of the tree: its nodes in order. */
type Level = Block[];

const isLayout = (block: Block): boolean => block.tool.isLayout;

/** A layout piece with a node of its own: the column list. */
const isGroup = (block: Block): boolean => isLayout(block) && block.tool.ownsChildren;

/** A layout piece the tree sees through: a column, a tab, a database row. */
const isTransparent = (block: Block): boolean => isLayout(block) && !isGroup(block);

/**
 * Whether the block's own holder is hidden: a collapsed toggle's child and an
 * inactive tab carry the `hidden` class; a database keeps its rows in a
 * `[hidden]` slot.
 * @param block - the block to test
 */
const holderHidden = (block: Block): boolean =>
  block.holder.classList.contains('hidden') || block.holder.parentElement?.closest('[hidden]') != null;

/**
 * Built for one key press and dropped after it: its caches assume the blocks
 * do not change while it lives.
 */
export class SelectionTree {
  /** Direct children by parent id, in flat order. Read once, on first use. */
  private byParent: Map<string | null, Block[]> | null = null;

  /** Flat index by block, for sorting. */
  private order: Map<Block, number> | null = null;

  private readonly levels = new Map<string | null, Level>();

  /** Place of each node in its level. Read once per level: a long range asks for every node of it. */
  private readonly places = new Map<Level, Map<Block, number>>();

  constructor(private readonly source: SelectionTreeSource) {}

  /**
   * The node a block sits under, or null at the page level.
   * @param block - a node
   */
  public parentOf(block: Block): Block | null {
    const parent = block.parentId === null ? undefined : this.source.getBlockById(block.parentId);

    if (parent === undefined) {
      return null;
    }

    return isTransparent(parent) ? this.parentOf(parent) : parent;
  }

  /**
   * The shown nodes under `parent` (null = the page), in reading order.
   * @param parent - a node, or null
   */
  public childrenOf(parent: Block | null): Level {
    const parentId = parent?.id ?? null;
    const known = this.levels.get(parentId);

    if (known !== undefined) {
      return known;
    }

    const level = this.directChildren(parentId)
      .filter((block) => !holderHidden(block))
      .flatMap((block) => this.nodesAt(block));

    this.levels.set(parentId, level);

    return level;
  }

  /**
   * Whether `ancestor` is above `block` in the tree.
   * @param ancestor - the possible ancestor
   * @param block - the block to test
   */
  public isAncestor(ancestor: Block, block: Block): boolean {
    const parent = this.parentOf(block);

    return parent !== null && (parent === ancestor || this.isAncestor(ancestor, parent));
  }

  /**
   * The nodes above `block`, the nearest first.
   * @param block - a node
   */
  public ancestorsOf(block: Block): Block[] {
    const parent = this.parentOf(block);

    return parent === null ? [] : [parent, ...this.ancestorsOf(parent)];
  }

  /**
   * The next node at the same level, or an ancestor's next sibling. Never a
   * child (RULES K19).
   * @param block - a node
   */
  public nextOut(block: Block): Block | null {
    const parent = this.parentOf(block);
    const level = this.childrenOf(parent);
    const next = level[this.placeIn(level, block) + 1];

    if (next !== undefined) {
      return next;
    }

    return parent === null ? null : this.nextOut(parent);
  }

  /**
   * The previous node at the same level, else the parent (`parent: true`).
   * Null at the page top. A container above stays one node: Notion's code
   * steps into its last child here, but that was never measured live.
   * @param block - a node
   */
  public previousOrParent(block: Block): { block: Block; parent: boolean } | null {
    const parent = this.parentOf(block);
    const level = this.childrenOf(parent);
    const previous = level[this.placeIn(level, block) - 1];

    if (previous !== undefined) {
      return { block: previous, parent: false };
    }

    return parent === null ? null : { block: parent, parent: true };
  }

  /**
   * The selected nodes with no selected ancestor, in document order. A column
   * list whose blocks are all selected stands for them.
   * @param selected - the selected blocks
   */
  public roots(selected: readonly Block[]): Block[] {
    const set = new Set(selected);
    const coveredGroups = new Map<Block, boolean>();
    const covered = (group: Block): boolean => {
      const known = coveredGroups.get(group);

      if (known !== undefined) {
        return known;
      }

      const units = this.unitsOf(group);
      const result = units.length > 0 && units.every((unit) => set.has(unit));

      coveredGroups.set(group, result);

      return result;
    };
    const nodes = new Set(selected.map((block) => this.coveringGroup(block, covered) ?? block));
    const hasSelectedAncestor = (node: Block): boolean => {
      const parent = this.parentOf(node);

      return parent !== null && (nodes.has(parent) || hasSelectedAncestor(parent));
    };
    const index = this.flatIndex();

    return [...nodes]
      .filter((node) => !hasSelectedAncestor(node))
      .sort((a, b) => (index.get(a) ?? 0) - (index.get(b) ?? 0));
  }

  /**
   * The blocks a selection of `nodes` marks: a column list that is not a unit marks its blocks.
   * @param nodes - tree nodes
   */
  public toSelection(nodes: readonly Block[]): Block[] {
    return nodes.flatMap((node) => isGroup(node) && !this.source.isSelectionUnit(node) ? this.unitsOf(node) : [node]);
  }

  /**
   * @param parentId - a block id, or null for the page
   */
  private directChildren(parentId: string | null): Block[] {
    if (this.byParent === null) {
      const byParent = new Map<string | null, Block[]>();

      for (const block of this.source.blocks) {
        const list = byParent.get(block.parentId) ?? [];

        list.push(block);
        byParent.set(block.parentId, list);
      }

      this.byParent = byParent;
    }

    return this.byParent.get(parentId) ?? [];
  }

  /** As `indexOf`: -1 when the block is not in the level. */
  private placeIn(level: Level, block: Block): number {
    const known = this.places.get(level) ?? new Map(level.map((node, index) => [node, index]));

    this.places.set(level, known);

    return known.get(block) ?? -1;
  }

  private flatIndex(): Map<Block, number> {
    this.order ??= new Map(this.source.blocks.map((block, index) => [block, index]));

    return this.order;
  }

  /**
   * The selection units inside a column list, in reading order.
   * @param group - a column list
   */
  private unitsOf(group: Block): Block[] {
    return this.childrenOf(group).flatMap((node) => isGroup(node) ? this.unitsOf(node) : [node]);
  }

  /**
   * The outermost column list above `block` that is wholly selected.
   * @param block - a selected block
   * @param covered - whether a column list is wholly selected
   */
  private coveringGroup(block: Block, covered: (group: Block) => boolean): Block | undefined {
    const parent = this.parentOf(block);

    if (parent === null) {
      return undefined;
    }

    const outer = this.coveringGroup(parent, covered);

    if (outer !== undefined) {
      return outer;
    }

    return isGroup(parent) && covered(parent) ? parent : undefined;
  }

  /**
   * The nodes a direct child stands for: itself, the blocks of a column or
   * a tab, or nothing for a part a tool owns (a table's cell lines).
   * @param block - a direct child
   */
  private nodesAt(block: Block): Level {
    if (isTransparent(block)) {
      return this.childrenOf(block);
    }

    return isGroup(block) || this.source.isSelectionUnit(block) ? [block] : [];
  }
}
