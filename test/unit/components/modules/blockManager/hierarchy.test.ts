import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { BlockHierarchy } from '../../../../../src/components/modules/blockManager/hierarchy';
import { BlockRepository } from '../../../../../src/components/modules/blockManager/repository';
import type { BlocksStore } from '../../../../../src/components/modules/blockManager/types';
import { Blocks } from '../../../../../src/components/blocks';
import type { Block } from '../../../../../src/components/block';

/**
 * Create a mock Block with hierarchy properties
 */
const createMockBlock = (options: {
  id?: string;
  parentId?: string | null;
  contentIds?: string[];
  name?: string;
} = {}): Block => {
  const holder = document.createElement('div');
  holder.setAttribute('data-blok-element', '');

  const block = {
    id: options.id ?? `block-${Math.random().toString(16).slice(2)}`,
    name: options.name ?? 'paragraph',
    holder,
    parentId: options.parentId ?? null,
    contentIds: options.contentIds ?? [],
    call: vi.fn(),
    tool: {
      // Mirrors the real column / column_list declarations.
      get isLayout(): boolean {
        return block.name === 'column' || block.name === 'column_list';
      },
    },
  } as unknown as Block;

  return block;
};

/**
 * Create a BlocksStore with mock blocks and initialize repository
 */
const storeOf = new WeakMap<BlockRepository, Blocks>();

const createRepositoryWithBlocks = (
  blockConfigs: Array<{ id: string; parentId?: string | null; contentIds?: string[]; name?: string }>
): BlockRepository => {
  const workingArea = document.createElement('div');
  const blocksStore = new Blocks(workingArea);

  for (const config of blockConfigs) {
    const block = createMockBlock(config);
    blocksStore.push(block);
  }

  const repository = new BlockRepository();
  // Cast to BlocksStore since Blocks has array-like access but missing the index signature in type definition
  repository.initialize(blocksStore as BlocksStore);
  storeOf.set(repository, blocksStore);

  return repository;
};

/**
 * A hierarchy that mounts holders through the repository's store.
 * @param repository - a repository from createRepositoryWithBlocks
 * @param onParentChanged - optional parent-change callback
 * @param getIsSyncingFromYjs - optional Yjs replay flag
 * @param workingArea - the root the store mounts into, when the test builds its own
 */
const hierarchyOf = (
  repository: BlockRepository,
  onParentChanged?: (parentId: string) => void,
  getIsSyncingFromYjs?: () => boolean,
  workingArea?: HTMLElement
): BlockHierarchy => {
  const store = storeOf.get(repository);

  if (store !== undefined && workingArea !== undefined) {
    store.workingArea = workingArea;
  }

  return new BlockHierarchy(repository, onParentChanged, getIsSyncingFromYjs, store);
};

/**
 * Assert the flat block array is still a valid DFS pre-order of the parentId
 * tree: every block's parent sits earlier in the array, and everything between
 * a block and its parent descends from that parent — i.e. every subtree is one
 * contiguous run. `resolveInsertIndex(parent, 'end')` depends on that property
 * (it walks forward while blocks stay descendants), so a DOM fix that reordered
 * the flat array to make placement work would silently break every later
 * `{ after: sibling }`, move and relocate.
 * @param blocks - the flat block array to validate
 */
const expectDfsContiguous = (blocks: Block[]): void => {
  const indexById = new Map(blocks.map((block, index) => [block.id, index]));

  const descendsFrom = (id: string, ancestorId: string): boolean => {
    const index = indexById.get(id);
    const parentId = index === undefined ? null : blocks[index].parentId;

    if (parentId === null) {
      return false;
    }

    return parentId === ancestorId || descendsFrom(parentId, ancestorId);
  };

  blocks.forEach((block, index) => {
    const { parentId } = block;

    if (parentId === null) {
      return;
    }

    const parentIndex = indexById.get(parentId);

    if (parentIndex === undefined) {
      throw new Error(`Flat array is missing parent "${parentId}" of block "${block.id}"`);
    }

    expect(parentIndex).toBeLessThan(index);

    const between = blocks.slice(parentIndex + 1, index);

    expect(between.every((sibling) => descendsFrom(sibling.id, parentId))).toBe(true);
  });
};

describe('BlockHierarchy', () => {
  let repository: BlockRepository;
  let hierarchy: BlockHierarchy;
  let workingArea: HTMLElement;

  /**
   * Helper to get a block from repository or throw if it doesn't exist
   * This replaces non-null assertions (!) with proper error handling
   */
  const requireBlock = (blockId: string): Block => {
    const block = repository.getBlockById(blockId);
    if (!block) {
      throw new Error(`Block ${blockId} should exist in repository`);
    }
    return block;
  };

  beforeEach(() => {
    workingArea = document.createElement('div');
    document.body.appendChild(workingArea);
  });

  afterEach(() => {
    workingArea.remove();
  });

  describe('getBlockDepth', () => {
    beforeEach(() => {
      repository = createRepositoryWithBlocks([
        { id: 'root-1', parentId: null },
        { id: 'child-1', parentId: 'root-1' },
        { id: 'child-2', parentId: 'root-1' },
        { id: 'grandchild-1', parentId: 'child-1' },
        { id: 'root-2', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository);
    });

    it('returns 0 for root-level blocks', () => {
      const rootBlock = requireBlock('root-1');

      expect(hierarchy.getBlockDepth(rootBlock)).toBe(0);
    });

    it('returns 1 for first-level children', () => {
      const childBlock = requireBlock('child-1');

      expect(hierarchy.getBlockDepth(childBlock)).toBe(1);
    });

    it('returns 2 for second-level children (grandchildren)', () => {
      const grandchildBlock = requireBlock('grandchild-1');

      expect(hierarchy.getBlockDepth(grandchildBlock)).toBe(2);
    });

    it('returns 0 for another root-level block', () => {
      const rootBlock = requireBlock('root-2');

      expect(hierarchy.getBlockDepth(rootBlock)).toBe(0);
    });

    it('returns 0 for block with null parentId', () => {
      const block = createMockBlock({ id: 'no-parent', parentId: null });

      expect(hierarchy.getBlockDepth(block)).toBe(0);
    });

    it('handles circular reference gracefully by returning current depth', () => {
      // Create a block that references itself as parent
      // Use a mock block and override parentId to simulate circular reference
      const circularBlock = createMockBlock({ id: 'circular' }) as Block & { parentId: string };
      circularBlock.parentId = 'circular';

      // Should not enter infinite loop
      expect(hierarchy.getBlockDepth(circularBlock)).toBe(0);
    });

    it('returns current depth when parent is not found in repository', () => {
      const orphanBlock = createMockBlock({ id: 'orphan', parentId: 'non-existent-parent' });

      expect(hierarchy.getBlockDepth(orphanBlock)).toBe(0);
    });

    /**
     * Fix 4: getBlockDepth cycle guard.
     *
     * Before: walking an A→B→A cycle stack-overflows. A remote peer could
     * construct this via concurrent reparents, and we'd take down the tab.
     */
    it('Fix 4: terminates on a two-block cycle without stack overflow', () => {
      repository = createRepositoryWithBlocks([
        { id: 'A', parentId: 'B', contentIds: [] },
        { id: 'B', parentId: 'A', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const a = requireBlock('A');
      const depth = hierarchy.getBlockDepth(a);

      expect(Number.isFinite(depth)).toBe(true);
    });

    it('correctly calculates depth for deeply nested hierarchy', () => {
      repository = createRepositoryWithBlocks([
        { id: 'level-0', parentId: null },
        { id: 'level-1', parentId: 'level-0' },
        { id: 'level-2', parentId: 'level-1' },
        { id: 'level-3', parentId: 'level-2' },
        { id: 'level-4', parentId: 'level-3' },
        { id: 'level-5', parentId: 'level-4' },
      ]);
      hierarchy = hierarchyOf(repository);

      const level5Block = requireBlock('level-5');

      expect(hierarchy.getBlockDepth(level5Block)).toBe(5);
    });
  });

  describe('setBlockParent', () => {
    beforeEach(() => {
      repository = createRepositoryWithBlocks([
        { id: 'parent-1', parentId: null, contentIds: [] },
        { id: 'parent-2', parentId: null, contentIds: [] },
        { id: 'child', parentId: 'parent-1', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);
    });

    it('updates block parentId', () => {
      const block = requireBlock('child');
      requireBlock('parent-2');

      hierarchy.setBlockParent(block, 'parent-2');

      expect(block.parentId).toBe('parent-2');
    });

    it('removes block from old parent contentIds', () => {
      const block = requireBlock('child');
      const oldParent = requireBlock('parent-1');

      // Setup: add child to parent-1's contentIds
      oldParent.contentIds = ['child'];

      hierarchy.setBlockParent(block, 'parent-2');

      expect(oldParent.contentIds).not.toContain('child');
    });

    it('adds block to new parent contentIds', () => {
      const block = requireBlock('child');
      const newParent = requireBlock('parent-2');

      hierarchy.setBlockParent(block, 'parent-2');

      expect(newParent.contentIds).toContain('child');
    });

    it('does not duplicate block in new parent contentIds if already present', () => {
      const block = requireBlock('child');
      const newParent = requireBlock('parent-2');

      // Pre-add child to new parent
      newParent.contentIds = ['child'];

      hierarchy.setBlockParent(block, 'parent-2');

      // Should only appear once
      const count = newParent.contentIds.filter(id => id === 'child').length;
      expect(count).toBe(1);
    });

    it('sets parentId to null when newParentId is null', () => {
      const block = requireBlock('child');
      const oldParent = requireBlock('parent-1');

      oldParent.contentIds = ['child'];

      hierarchy.setBlockParent(block, null);

      expect(block.parentId).toBeNull();
      expect(oldParent.contentIds).not.toContain('child');
    });

    it('handles old parent that does not exist', () => {
      const block = requireBlock('child');
      const newParent = requireBlock('parent-2');

      // Block has a parentId that doesn't correspond to any block
      block.parentId = 'non-existent-parent';

      hierarchy.setBlockParent(block, 'parent-2');

      expect(block.parentId).toBe('parent-2');
      expect(newParent.contentIds).toContain('child');
    });

    /**
     * Layer 7: universal chokepoint guard against dangling parentId.
     * Every reparent in the editor flows through setBlockParent. If a caller
     * passes a parent id that is not present in the repository, the write
     * used to silently mutate block.parentId to garbage and let drift
     * accumulate until save. This is the upstream-most defense against the
     * callout paste ejection bug family and any future regression that
     * introduces a dangling parent id.
     */
    it('rejects a non-null parent id that is not in the repository (test/dev)', () => {
      const block = requireBlock('child');
      const oldParent = requireBlock('parent-1');

      oldParent.contentIds = ['child'];

      expect(() => hierarchy.setBlockParent(block, 'non-existent-parent')).toThrow(
        /dangling parent id/i
      );

      expect(block.parentId).toBe('parent-1');
      expect(oldParent.contentIds).toContain('child');
    });

    /**
     * Layer 7a: Yjs remote-sync exemption.
     * Remote peers can legally deliver a block whose parentId points at a
     * parent that is not yet present locally (conflict resolution, batched
     * undo replay, initial sync ordering). Throwing in test/dev during that
     * window would tear down the editor. Hierarchy must coerce and log
     * silently while `isSyncingFromYjs` is true, same as prod semantics.
     */
    it('coerces dangling parent id silently while syncing from Yjs', async () => {
      const loggerModule = await import('../../../../../src/components/utils');
      const warnSpy = vi.spyOn(loggerModule, 'logLabeled').mockImplementation(() => undefined);
      const syncingHierarchy = hierarchyOf(repository, undefined, () => true);
      const block = requireBlock('child');
      const oldParent = requireBlock('parent-1');

      oldParent.contentIds = ['child'];

      expect(() =>
        syncingHierarchy.setBlockParent(block, 'non-existent-parent')
      ).not.toThrow();

      expect(block.parentId).toBeNull();
      expect(oldParent.contentIds).not.toContain('child');
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringMatching(/dangling parent id/i),
        'error'
      );

      warnSpy.mockRestore();
    });

    it('coerces a dangling parent id to null and logs in production', async () => {
      const prevEnv = process.env.NODE_ENV;

      process.env.NODE_ENV = 'production';

      try {
        const loggerModule = await import('../../../../../src/components/utils');
        const warnSpy = vi.spyOn(loggerModule, 'logLabeled').mockImplementation(() => undefined);
        const block = requireBlock('child');
        const oldParent = requireBlock('parent-1');

        oldParent.contentIds = ['child'];

        hierarchy.setBlockParent(block, 'non-existent-parent');

        expect(block.parentId).toBeNull();
        expect(oldParent.contentIds).not.toContain('child');
        expect(warnSpy).toHaveBeenCalledWith(
          expect.stringMatching(/dangling parent id/i),
          'error'
        );

        warnSpy.mockRestore();
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });

    it('updates visual indentation after reparenting', () => {
      const block = requireBlock('child');
      const oldParent = requireBlock('parent-1');

      oldParent.contentIds = ['child'];

      hierarchy.setBlockParent(block, null);

      // Should have called updateBlockIndentation
      expect(block.holder.style.marginLeft).toBe('');
      expect(block.holder).toHaveAttribute('data-blok-depth', '0');
    });

    it('calls onParentChanged callback when parent is set', () => {
      const onParentChanged = vi.fn();

      hierarchy = hierarchyOf(repository, onParentChanged);

      const block = requireBlock('child');

      hierarchy.setBlockParent(block, 'parent-2');

      expect(onParentChanged).toHaveBeenCalledWith('parent-2');
      expect(onParentChanged).toHaveBeenCalledTimes(1);
    });

    it('does not call onParentChanged when parent is null', () => {
      const onParentChanged = vi.fn();

      hierarchy = hierarchyOf(repository, onParentChanged);

      const block = requireBlock('child');

      hierarchy.setBlockParent(block, null);

      expect(onParentChanged).not.toHaveBeenCalled();
    });

    it('hides new child block when parent toggle is collapsed (existing children have hidden class)', () => {
      // Simulate a collapsed toggle: parent-1 has an existing child with 'hidden' class
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: ['existing-child'] },
        { id: 'existing-child', parentId: 'toggle', contentIds: [] },
        { id: 'new-child', parentId: null, contentIds: [] },
        { id: 'after-toggle', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      // Mark the existing child as hidden (toggle is collapsed)
      const existingChild = requireBlock('existing-child');
      existingChild.holder.classList.add('hidden');

      const newChild = requireBlock('new-child');

      // Assign new-child to the collapsed toggle
      hierarchy.setBlockParent(newChild, 'toggle');

      // new-child should be hidden because the toggle is collapsed
      expect(newChild.holder.classList.contains('hidden')).toBe(true);
    });

    it('does not hide new child block when parent toggle is expanded (existing children are visible)', () => {
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: ['existing-child'] },
        { id: 'existing-child', parentId: 'toggle', contentIds: [] },
        { id: 'new-child', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      // Existing child is visible (toggle is expanded)
      // new-child's holder has no 'hidden' class to start with

      const newChild = requireBlock('new-child');

      hierarchy.setBlockParent(newChild, 'toggle');

      // new-child should remain visible because the toggle is expanded
      expect(newChild.holder.classList.contains('hidden')).toBe(false);
    });

    it('does not hide new child block when parent has no existing children AND no collapsed attribute', () => {
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: [] },
        { id: 'new-child', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const newChild = requireBlock('new-child');

      hierarchy.setBlockParent(newChild, 'toggle');

      // No existing children and no `data-blok-toggle-open="false"` anywhere
      // on the parent holder, so leave the child visible.
      expect(newChild.holder.classList.contains('hidden')).toBe(false);
    });

    /**
     * Fix 5: collapsed-state detection for empty container.
     *
     * Previously, the collapsed-state check required at least one EXISTING
     * hidden child under the parent, so a block moved into a previously-empty
     * collapsed toggle was not hidden. Toggle and toggleable-header both
     * expose their open state via `data-blok-toggle-open="true|false"` on a
     * descendant of the block holder — read that as a fallback.
     */
    it('Fix 5: hides new child when parent has zero children but is collapsed (data-blok-toggle-open="false")', () => {
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: [] },
        { id: 'new-child', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const toggle = requireBlock('toggle');
      const inner = document.createElement('div');
      inner.setAttribute('data-blok-toggle-open', 'false');
      toggle.holder.appendChild(inner);

      const newChild = requireBlock('new-child');

      hierarchy.setBlockParent(newChild, 'toggle');

      expect(newChild.holder.classList.contains('hidden')).toBe(true);
    });

    it('does not hide a new child of an OPEN toggle that holds a COLLAPSED nested toggle', () => {
      repository = createRepositoryWithBlocks([
        { id: 'outer', parentId: null, contentIds: ['inner'] },
        { id: 'inner', parentId: 'outer', contentIds: [] },
        { id: 'new-child', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const outer = requireBlock('outer');
      const inner = requireBlock('inner');
      const outerRoot = document.createElement('div');
      const outerSlot = document.createElement('div');
      const innerRoot = document.createElement('div');

      outerRoot.setAttribute('data-blok-toggle-open', 'true');
      outerSlot.setAttribute('data-blok-toggle-children', '');
      innerRoot.setAttribute('data-blok-toggle-open', 'false');
      inner.holder.appendChild(innerRoot);
      outerSlot.appendChild(inner.holder);
      outerRoot.appendChild(outerSlot);
      outer.holder.appendChild(outerRoot);
      workingArea.appendChild(outer.holder);

      const newChild = requireBlock('new-child');

      hierarchy.setBlockParent(newChild, 'outer');

      expect(newChild.holder.classList.contains('hidden')).toBe(false);
    });

    it('does not hide a new child of a callout that holds a COLLAPSED toggle', () => {
      repository = createRepositoryWithBlocks([
        { id: 'callout', parentId: null, contentIds: ['inner'], name: 'callout' },
        { id: 'inner', parentId: 'callout', contentIds: [] },
        { id: 'new-child', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const callout = requireBlock('callout');
      const inner = requireBlock('inner');
      const calloutSlot = document.createElement('div');
      const innerRoot = document.createElement('div');

      calloutSlot.setAttribute('data-blok-toggle-children', '');
      innerRoot.setAttribute('data-blok-toggle-open', 'false');
      inner.holder.appendChild(innerRoot);
      calloutSlot.appendChild(inner.holder);
      callout.holder.appendChild(calloutSlot);
      workingArea.appendChild(callout.holder);

      const newChild = requireBlock('new-child');

      hierarchy.setBlockParent(newChild, 'callout');

      expect(newChild.holder.classList.contains('hidden')).toBe(false);
    });

    it('Fix 5: does not hide new child when parent has zero children AND is expanded (data-blok-toggle-open="true")', () => {
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: [] },
        { id: 'new-child', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const toggle = requireBlock('toggle');
      const inner = document.createElement('div');
      inner.setAttribute('data-blok-toggle-open', 'true');
      toggle.holder.appendChild(inner);

      const newChild = requireBlock('new-child');

      hierarchy.setBlockParent(newChild, 'toggle');

      expect(newChild.holder.classList.contains('hidden')).toBe(false);
    });

    it('shows a block again when it leaves a collapsed toggle for the root', () => {
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: ['child'] },
        { id: 'child', parentId: 'toggle', contentIds: [] },
      ]);
      hierarchy = new BlockHierarchy(repository);

      const toggle = requireBlock('toggle');
      const marker = document.createElement('div');

      marker.setAttribute('data-blok-toggle-open', 'false');
      toggle.holder.appendChild(marker);

      const child = requireBlock('child');

      child.holder.classList.add('hidden');

      hierarchy.setBlockParent(child, null);

      expect(child.holder.classList.contains('hidden')).toBe(false);
    });

    it('does not hide a block moved into an open toggle that holds a collapsed toggle', () => {
      repository = createRepositoryWithBlocks([
        { id: 'outer', parentId: null, contentIds: ['inner'] },
        { id: 'inner', parentId: 'outer', contentIds: [] },
        { id: 'x', parentId: null, contentIds: [] },
      ]);
      hierarchy = new BlockHierarchy(repository);

      const outer = requireBlock('outer');
      const inner = requireBlock('inner');
      const outerMarker = document.createElement('div');
      const innerMarker = document.createElement('div');

      outerMarker.setAttribute('data-blok-toggle-open', 'true');
      innerMarker.setAttribute('data-blok-toggle-open', 'false');
      outer.holder.appendChild(outerMarker);
      inner.holder.appendChild(innerMarker);
      outer.holder.appendChild(inner.holder);

      const x = requireBlock('x');

      hierarchy.setBlockParent(x, 'outer');

      expect(x.holder.classList.contains('hidden')).toBe(false);
    });

    it('keeps the active tab visible when it is re-placed among hidden layout siblings', () => {
      repository = createRepositoryWithBlocks([
        { id: 'tabs', parentId: null, contentIds: ['t1', 't2', 't3'] },
        { id: 't1', parentId: 'tabs', contentIds: [] },
        { id: 't2', parentId: 'tabs', contentIds: [] },
        { id: 't3', parentId: 'tabs', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      for (const id of ['t1', 't2', 't3']) {
        Object.assign(requireBlock(id), { name: 'tab', tool: { isLayout: true } });
      }
      requireBlock('t2').holder.classList.add('hidden');
      requireBlock('t3').holder.classList.add('hidden');

      hierarchy.setBlockParent(requireBlock('t1'), 'tabs');
      hierarchy.setBlockParent(requireBlock('t2'), 'tabs');

      expect(requireBlock('t1').holder.classList.contains('hidden')).toBe(false);
      expect(requireBlock('t2').holder.classList.contains('hidden')).toBe(true);
    });

    it('a block leaving a collapsed toggle for a hidden layout slot sheds its own hidden flag', () => {
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: ['p'] },
        { id: 'p', parentId: 'toggle', contentIds: [] },
        { id: 'tab', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const marker = document.createElement('div');

      marker.setAttribute('data-blok-toggle-open', 'false');
      requireBlock('toggle').holder.appendChild(marker);

      const tab = requireBlock('tab');
      const slot = document.createElement('div');

      slot.setAttribute('data-blok-nested-blocks', '');
      tab.holder.appendChild(slot);
      tab.holder.classList.add('hidden');
      Object.assign(tab, { name: 'tab', tool: { isLayout: true } });

      const p = requireBlock('p');

      p.holder.classList.add('hidden');

      hierarchy.setBlockParent(p, 'tab');

      // The tab's own hidden holder conceals it; a flag of its own would
      // outlive the tab being shown.
      expect(tab.holder.contains(p.holder)).toBe(true);
      expect(p.holder.classList.contains('hidden')).toBe(false);
    });

    it('a block leaving a collapsed toggle keeps its hidden flag under a hidden parent whose holder does not hold it', () => {
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: ['p', 'slotless'] },
        { id: 'p', parentId: 'toggle', contentIds: [] },
        { id: 'slotless', parentId: 'toggle', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const marker = document.createElement('div');

      marker.setAttribute('data-blok-toggle-open', 'false');
      requireBlock('toggle').holder.appendChild(marker);

      const p = requireBlock('p');
      const slotless = requireBlock('slotless');

      p.holder.classList.add('hidden');
      slotless.holder.classList.add('hidden');

      hierarchy.setBlockParent(p, 'slotless');

      expect(slotless.holder.contains(p.holder)).toBe(false);
      expect(p.holder.classList.contains('hidden')).toBe(true);
    });

    /**
     * Fix 4: cycle guard.
     *
     * Before: setBlockParent had no cycle guard, so it would happily assign
     * A.parent = B while B.parent = A was already in place. The next call
     * into getBlockDepth would recurse forever on the A↔B cycle.
     */
    it('Fix 4: throws when the new parent chain already contains the block (direct cycle)', () => {
      repository = createRepositoryWithBlocks([
        { id: 'A', parentId: null, contentIds: ['B'] },
        { id: 'B', parentId: 'A', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const a = requireBlock('A');

      expect(() => hierarchy.setBlockParent(a, 'B')).toThrow(/cycle/i);
    });

    it('Fix 4: throws when the new parent chain already contains the block (transitive cycle)', () => {
      repository = createRepositoryWithBlocks([
        { id: 'A', parentId: null, contentIds: ['B'] },
        { id: 'B', parentId: 'A', contentIds: ['C'] },
        { id: 'C', parentId: 'B', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const a = requireBlock('A');

      expect(() => hierarchy.setBlockParent(a, 'C')).toThrow(/cycle/i);
    });

    it('Fix 4: allows reparent when the new parent chain does not contain the block', () => {
      repository = createRepositoryWithBlocks([
        { id: 'A', parentId: null, contentIds: [] },
        { id: 'B', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const a = requireBlock('A');

      expect(() => hierarchy.setBlockParent(a, 'B')).not.toThrow();
      expect(a.parentId).toBe('B');
    });

    it('calls onParentChanged for each setBlockParent call', () => {
      const onParentChanged = vi.fn();

      hierarchy = hierarchyOf(repository, onParentChanged);

      const block = requireBlock('child');

      hierarchy.setBlockParent(block, 'parent-2');
      hierarchy.setBlockParent(block, 'parent-1');

      expect(onParentChanged).toHaveBeenCalledTimes(2);
      expect(onParentChanged).toHaveBeenNthCalledWith(1, 'parent-2');
      expect(onParentChanged).toHaveBeenNthCalledWith(2, 'parent-1');
    });

    /**
     * Layer 19 regression: wrong-block-dropped family.
     *
     * hierarchy.ts:75 and :123 do `allBlocks.indexOf(block)`. If `block` has
     * been destroyed and is no longer in the repository, indexOf returns -1,
     * and subsequent `allBlocks.slice(0, -1)` / `allBlocks.slice(0)` logic
     * computes a wrong anchor — then `insertAdjacentElement('afterend', …)`
     * or `newContainer.insertBefore(block.holder, nextSibling)` mounts the
     * STALE block's DOM holder at a position that corresponds to some other
     * block, silently diverging the DOM from the flat array. Worse, the
     * stale block's parentId is mutated and onParentChanged fires for a
     * ghost, polluting Yjs with writes against a dead id.
     *
     * Guard must bail out at entry when `getBlockIndex(block) === -1`.
     */
    it('aborts cleanly when called on a block that is not in the repository (stale ref)', () => {
      const onParentChanged = vi.fn();

      hierarchy = hierarchyOf(repository, onParentChanged);

      // Build a stale block that was never added to the repository, giving
      // it a parentId so the would-be mutation path is observable.
      const staleBlock = createMockBlock({ id: 'stale', parentId: 'parent-1' });

      // Seed parent-1 so the "should remove from old parent's contentIds"
      // branch would fire if the guard were missing.
      const parent1 = requireBlock('parent-1');

      parent1.contentIds = ['stale'];

      hierarchy.setBlockParent(staleBlock, 'parent-2');

      // Guard must: leave the stale block's parentId untouched, leave
      // parent-1.contentIds untouched, and never call onParentChanged.
      expect(staleBlock.parentId).toBe('parent-1');
      expect(parent1.contentIds).toContain('stale');

      const parent2 = requireBlock('parent-2');

      expect(parent2.contentIds).not.toContain('stale');
      expect(onParentChanged).not.toHaveBeenCalled();
    });

    it('aborts cleanly when called on a stale block with a toggle-children DOM context', () => {
      // Reproduce the exact splice(-1)-equivalent DOM vector: a stale block
      // whose holder is still inside a live toggle-children container. Without
      // the guard, indexOf returns -1, slice(0, -1) walks every block except
      // the last, and insertAdjacentElement('afterend', staleHolder) lands the
      // ghost holder at a completely unrelated DOM position.
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: [] },
        { id: 'live-1', parentId: null },
        { id: 'live-2', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository);

      const toggle = requireBlock('toggle');
      const toggleChildren = document.createElement('div');

      toggleChildren.setAttribute('data-blok-toggle-children', '');
      toggle.holder.appendChild(toggleChildren);

      const staleBlock = createMockBlock({ id: 'ghost', parentId: 'toggle' });

      toggleChildren.appendChild(staleBlock.holder);

      const live1 = requireBlock('live-1');
      const live2 = requireBlock('live-2');

      workingArea.appendChild(toggle.holder);
      workingArea.appendChild(live1.holder);
      workingArea.appendChild(live2.holder);

      hierarchy.setBlockParent(staleBlock, null);

      // The stale holder must NOT have been moved out of the toggle
      // container — the guard must refuse to touch the DOM.
      expect(staleBlock.holder.parentElement).toBe(toggleChildren);
      // The stale block's parentId must remain 'toggle' (unchanged).
      expect(staleBlock.parentId).toBe('toggle');
    });
  });

  describe('reindentSubtree — descendant list glyph/indent refresh (BUG 1)', () => {
    /**
     * BUG 1: keyboard indent/outdent of a list item with nested descendants.
     * setBlockParent reindents the WHOLE subtree structurally, but only the moved
     * block's tool MOVED hook fires (blockManager fires it for the root). The
     * descendants keep a STALE visual indent + bullet/number glyph. reindentSubtree
     * must fire each descendant LIST tool's `moved` hook so it re-renders its
     * depth-derived indent and marker.
     */
    it('fires the MOVED hook on descendant list items when the subtree is reindented', () => {
      repository = createRepositoryWithBlocks([
        { id: 'anchor', parentId: null, name: 'list', contentIds: [] },
        { id: 'A', parentId: null, name: 'list', contentIds: ['B'] },
        { id: 'B', parentId: 'A', name: 'list', contentIds: ['C'] },
        { id: 'C', parentId: 'B', name: 'list', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const a = requireBlock('A');
      const b = requireBlock('B');
      const c = requireBlock('C');

      hierarchy.setBlockParent(a, 'anchor');

      // Descendants re-render via their MOVED hook.
      expect(b.call).toHaveBeenCalledWith('moved', expect.anything());
      expect(c.call).toHaveBeenCalledWith('moved', expect.anything());

      // The subtree ROOT is NOT refreshed here — blockManager fires its MOVED hook
      // (keyboard) / the drag pipeline does (drag). Firing it here too would double.
      expect(a.call).not.toHaveBeenCalledWith('moved', expect.anything());
    });

    it('does NOT fire MOVED on non-list descendants (e.g. toggle child paragraphs)', () => {
      repository = createRepositoryWithBlocks([
        { id: 'anchor', parentId: null, name: 'list', contentIds: [] },
        { id: 'toggle', parentId: null, name: 'list', contentIds: ['para'] },
        { id: 'para', parentId: 'toggle', name: 'paragraph', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const toggle = requireBlock('toggle');
      const para = requireBlock('para');

      hierarchy.setBlockParent(toggle, 'anchor');

      expect(para.call).not.toHaveBeenCalledWith('moved', expect.anything());
    });
  });

  describe('updateBlockIndentation', () => {
    beforeEach(() => {
      repository = createRepositoryWithBlocks([
        { id: 'root', parentId: null },
        { id: 'child', parentId: 'root' },
        { id: 'grandchild', parentId: 'child' },
      ]);
      hierarchy = hierarchyOf(repository);
    });

    // The margin itself is `calc(--_blok-block-depth * --blok-block-indent-step)`
    // in main.css (pinned by test/unit/styles/host-customization-tokens.test.ts);
    // core's half of the contract is the multiplier asserted here.
    it('sets a zero multiplier for root-level blocks (depth 0)', () => {
      const block = requireBlock('root');

      hierarchy.updateBlockIndentation(block);

      expect(block.holder.style.getPropertyValue('--_blok-block-depth')).toBe('0');
      expect(block.holder).toHaveAttribute('data-blok-depth', '0');
    });

    it('sets a multiplier of 1 for depth 1', () => {
      const block = requireBlock('child');

      hierarchy.updateBlockIndentation(block);

      expect(block.holder.style.getPropertyValue('--_blok-block-depth')).toBe('1');
      expect(block.holder).toHaveAttribute('data-blok-depth', '1');
    });

    it('sets a multiplier of 2 for depth 2', () => {
      const block = requireBlock('grandchild');

      hierarchy.updateBlockIndentation(block);

      expect(block.holder.style.getPropertyValue('--_blok-block-depth')).toBe('2');
      expect(block.holder).toHaveAttribute('data-blok-depth', '2');
    });

    it('tracks one multiplier step per level of depth', () => {
      // Create a deeply nested structure
      repository = createRepositoryWithBlocks([
        { id: 'l0', parentId: null },
        { id: 'l1', parentId: 'l0' },
        { id: 'l2', parentId: 'l1' },
        { id: 'l3', parentId: 'l2' },
        { id: 'l4', parentId: 'l3' },
      ]);
      hierarchy = hierarchyOf(repository);

      const l4Block = requireBlock('l4');
      hierarchy.updateBlockIndentation(l4Block);

      expect(blockAtDepth(4)).toBe('4');
    });

    const blockAtDepth = (depth: number): string => {
      const block = repository.blocks[depth];
      hierarchy.updateBlockIndentation(block);
      return block.holder.style.getPropertyValue('--_blok-block-depth');
    }

    it('skips visual indentation for blocks inside table cells', () => {
      const cellBlocksContainer = document.createElement('div');
      cellBlocksContainer.setAttribute('data-blok-table-cell-blocks', '');

      const cellBlock = requireBlock('child'); // parentId = 'root' → depth 1

      cellBlocksContainer.appendChild(cellBlock.holder);

      hierarchy.updateBlockIndentation(cellBlock);

      expect(cellBlock.holder.style.getPropertyValue('--_blok-block-depth')).toBe('0');
      expect(cellBlock.holder.style.marginLeft).toBe('');
      expect(cellBlock.holder).toHaveAttribute('data-blok-depth', '0');
    });

    it('does NOT indent when block.holder is inside [data-blok-toggle-children]', () => {
      // child has parentId = 'root', so depth = 1, which would normally yield a
      // multiplier of 1. But because its holder is physically inside a
      // toggle-children container the multiplier must be 0.
      const toggleContainer = document.createElement('div');
      toggleContainer.setAttribute('data-blok-toggle-children', '');

      const block = requireBlock('child'); // depth 1 normally → multiplier 1
      toggleContainer.appendChild(block.holder);

      hierarchy.updateBlockIndentation(block);

      expect(block.holder.style.getPropertyValue('--_blok-block-depth')).toBe('0');
      expect(block.holder.style.marginLeft).toBe('');
    });

    it('skips visual indentation for blocks inside a column ([data-blok-columns])', () => {
      // A block inside a column is positioned by the flex layout; depth-based
      // margin would push it (and the column holder) off the column's left edge.
      const columnsContainer = document.createElement('div');
      columnsContainer.setAttribute('data-blok-columns', '');

      const block = requireBlock('grandchild'); // depth 2 normally → multiplier 2
      columnsContainer.appendChild(block.holder);

      hierarchy.updateBlockIndentation(block);

      expect(block.holder.style.getPropertyValue('--_blok-block-depth')).toBe('0');
      expect(block.holder.style.marginLeft).toBe('');
      expect(block.holder).toHaveAttribute('data-blok-depth', '0');
    });

    it('nests a column_list under a paragraph like any other child, and keeps its columns flush', () => {
      repository = createRepositoryWithBlocks([
        { id: 'p', parentId: null, contentIds: ['list'] },
        { id: 'list', parentId: 'p', contentIds: ['col'], name: 'column_list' },
        { id: 'col', parentId: 'list', contentIds: ['para'], name: 'column' },
        { id: 'para', parentId: 'col' },
      ]);
      hierarchy = hierarchyOf(repository);

      for (const id of ['list', 'col', 'para']) {
        hierarchy.updateBlockIndentation(requireBlock(id));
      }

      expect(requireBlock('list').holder.style.getPropertyValue('--_blok-block-depth')).toBe('1');
      expect(requireBlock('list').holder).toHaveAttribute('data-blok-depth', '1');
      for (const id of ['col', 'para']) {
        expect(requireBlock(id).holder.style.getPropertyValue('--_blok-block-depth')).toBe('0');
        expect(requireBlock(id).holder).toHaveAttribute('data-blok-depth', '0');
      }
    });

    it('skips visual indentation for a block inside a column even when its holder is not yet mounted in the columns DOM', () => {
      // Regression: toolbox-created columns seed their first paragraph via
      // insertInsideParent, which runs updateBlockIndentation BEFORE the
      // paragraph holder is appended into the column container. The DOM-only
      // `closest('[data-blok-columns]')` guard misses it, so the block wrongly
      // gets depth-based margin (the visible inner indent). The column ancestry
      // lives in the block tree, so the guard must consult it, not just the DOM.
      repository = createRepositoryWithBlocks([
        { id: 'list', parentId: null, contentIds: ['col'] },
        { id: 'col', parentId: 'list', contentIds: ['para'] },
        { id: 'para', parentId: 'col' },
      ]);
      hierarchy = hierarchyOf(repository);

      (requireBlock('list') as unknown as { name: string }).name = 'column_list';
      (requireBlock('col') as unknown as { name: string }).name = 'column';

      const para = requireBlock('para'); // depth 2 normally → multiplier 2

      // Holder deliberately NOT appended into any [data-blok-columns] container.
      hierarchy.updateBlockIndentation(para);

      expect(para.holder.style.getPropertyValue('--_blok-block-depth')).toBe('0');
      expect(para.holder.style.marginLeft).toBe('');
      expect(para.holder).toHaveAttribute('data-blok-depth', '0');
    });

    it('skips visual indentation for an isLayout block and every block below it', () => {
      repository = createRepositoryWithBlocks([
        { id: 'tabs', parentId: null, contentIds: ['tab'] },
        { id: 'tab', parentId: 'tabs', contentIds: ['para'] },
        { id: 'para', parentId: 'tab', contentIds: ['nested'] },
        { id: 'nested', parentId: 'para' },
      ]);
      hierarchy = hierarchyOf(repository);

      Object.assign(requireBlock('tab'), { name: 'tab', tool: { isLayout: true } });

      for (const id of ['tab', 'para', 'nested']) {
        const block = requireBlock(id);

        hierarchy.updateBlockIndentation(block);

        expect(block.holder.style.getPropertyValue('--_blok-block-depth')).toBe('0');
        expect(block.holder).toHaveAttribute('data-blok-depth', '0');
      }
    });
  });

  describe('updateBlockIndentation — the indent is a cascade token, not a frozen inline margin', () => {
    /**
     * A container tool that is not one of the four hardcoded exemptions
     * (table cell / list / toggle-children / columns) used to get an inline
     * `margin-left: depth * 24px` stamped on every child holder, INSIDE a slot
     * the container already positions. An inline declaration can only be
     * beaten with `!important`, so hosts shipped `!important` overrides.
     *
     * Core now writes only the DEPTH (`--_blok-block-depth`) and main.css
     * multiplies it by the inherited `--blok-block-indent-step`, which every
     * `[data-blok-nested-blocks]` slot zeroes. Two properties follow, and both
     * are asserted here: nothing is frozen into `style.marginLeft`, and the
     * exempt cases still resolve to zero indent because their multiplier is 0.
     */
    const nestedSlot = (): HTMLElement => {
      const slot = document.createElement('div');

      slot.setAttribute('data-blok-nested-blocks', '');
      workingArea.appendChild(slot);

      return slot;
    };

    beforeEach(() => {
      repository = createRepositoryWithBlocks([
        { id: 'root', parentId: null },
        { id: 'child', parentId: 'root' },
        { id: 'grandchild', parentId: 'child' },
      ]);
      hierarchy = hierarchyOf(repository);
    });

    it('never writes an inline margin, so a host container tool can decline the indent from plain CSS', () => {
      const block = requireBlock('grandchild'); // depth 2 → used to be inline 48px

      nestedSlot().appendChild(block.holder);

      hierarchy.updateBlockIndentation(block);

      expect(block.holder.style.marginLeft).toBe('');
      expect(block.holder.style.getPropertyValue('--_blok-block-depth')).toBe('2');
    });

    it('defers the decision to the cascade, so a slot that commits AFTER the indent still wins', () => {
      // The load path (blockManager.insertMany) indents every parented block
      // immediately, but a React/Vue/Angular container's child slot only exists
      // one commit later — nothing re-indents after the holder is mounted into
      // it. A DOM `closest()` exemption cannot see the slot at this point; an
      // inherited token does not have to.
      const block = requireBlock('grandchild');

      hierarchy.updateBlockIndentation(block);

      nestedSlot().appendChild(block.holder);

      expect(block.holder.style.marginLeft).toBe('');
    });

    it('keeps the multiplier at 0 for list blocks (they indent their own [role="listitem"])', () => {
      const block = requireBlock('grandchild');

      (block as unknown as { name: string }).name = 'list';

      hierarchy.updateBlockIndentation(block);

      expect(block.holder.style.getPropertyValue('--_blok-block-depth')).toBe('0');
      // The STRUCTURAL depth still ships on the attribute — the list tool and
      // the drag depth heuristics read it.
      expect(block.holder).toHaveAttribute('data-blok-depth', '2');
    });

    it('keeps the multiplier at 0 for callout children', () => {
      // The callout's body slot carries BOTH markers (dom-builder.ts) — the
      // toggle-children one it shares with toggle/header, and the generic
      // nested-blocks one every container renders.
      const calloutBody = document.createElement('div');

      calloutBody.setAttribute('data-blok-toggle-children', '');
      calloutBody.setAttribute('data-blok-nested-blocks', '');
      workingArea.appendChild(calloutBody);

      const block = requireBlock('grandchild');

      calloutBody.appendChild(block.holder);

      hierarchy.updateBlockIndentation(block);

      expect(block.holder.style.getPropertyValue('--_blok-block-depth')).toBe('0');
    });

    it('still indents a plain nested block that lives in no container at all (Tab-nesting at root)', () => {
      const block = requireBlock('grandchild');

      workingArea.appendChild(block.holder);

      hierarchy.updateBlockIndentation(block);

      expect(block.holder.style.getPropertyValue('--_blok-block-depth')).toBe('2');
    });
  });

  describe('setBlockParent() DOM placement', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('moves block.holder into the [data-blok-toggle-children] container when the parent has one', () => {
      repository = createRepositoryWithBlocks([
        { id: 'toggle-parent', parentId: null, contentIds: [] },
        { id: 'new-child', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const toggleParent = requireBlock('toggle-parent');
      const newChild = requireBlock('new-child');

      // Attach a toggle-children container to the parent holder
      const toggleContainer = document.createElement('div');
      toggleContainer.setAttribute('data-blok-toggle-children', '');
      toggleParent.holder.appendChild(toggleContainer);

      // Place the child somewhere outside the parent
      const externalWrapper = document.createElement('div');
      externalWrapper.appendChild(newChild.holder);

      hierarchy.setBlockParent(newChild, 'toggle-parent');

      expect(toggleContainer.contains(newChild.holder)).toBe(true);
      expect(externalWrapper.contains(newChild.holder)).toBe(false);
    });

    it('moves block.holder back after old parent holder when clearing parent and block was inside [data-blok-toggle-children]', () => {
      repository = createRepositoryWithBlocks([
        { id: 'old-toggle', parentId: null, contentIds: ['child-in-toggle'] },
        { id: 'child-in-toggle', parentId: 'old-toggle', contentIds: [] },
      ]);

      const oldToggle = requireBlock('old-toggle');
      const child = requireBlock('child-in-toggle');

      // Set up DOM: old toggle holder and the child sit in an editor wrapper;
      // the child's holder is inside the toggle-children container
      const editorWrapper = document.createElement('div');
      const toggleContainer = document.createElement('div');
      toggleContainer.setAttribute('data-blok-toggle-children', '');
      oldToggle.holder.appendChild(toggleContainer);
      toggleContainer.appendChild(child.holder);

      editorWrapper.appendChild(oldToggle.holder);
      hierarchy = hierarchyOf(repository, undefined, undefined, editorWrapper);

      hierarchy.setBlockParent(child, null);

      // child.holder should be immediately after oldToggle.holder, not inside it
      expect(oldToggle.holder.nextSibling).toBe(child.holder);
      expect(toggleContainer.contains(child.holder)).toBe(false);
    });

    it('places extracted block at flat-array position when other blocks come between the toggle and the drop target', () => {
      // Mimics what happens during drag: moveBlocks() has already updated the flat array
      // so child is at index 3 (after G), but child.holder is still physically inside the
      // toggle's [data-blok-toggle-children] container.
      // setBlockParent must honour the flat-array order, not always place right after the toggle.
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: ['childD'] },
        { id: 'childD', parentId: 'toggle', contentIds: [] },
        { id: 'G', parentId: null, contentIds: [] },
        { id: 'child', parentId: 'toggle', contentIds: [] },
      ]);

      const toggle = requireBlock('toggle');
      const childD = requireBlock('childD');
      const G = requireBlock('G');
      const child = requireBlock('child');

      // DOM: toggle and G in editorWrapper; childD and child inside toggle's container
      const editorWrapper = document.createElement('div');
      const toggleContainer = document.createElement('div');
      toggleContainer.setAttribute('data-blok-toggle-children', '');
      toggle.holder.appendChild(toggleContainer);
      toggleContainer.appendChild(childD.holder);
      toggleContainer.appendChild(child.holder);
      editorWrapper.appendChild(toggle.holder);
      editorWrapper.appendChild(G.holder);
      hierarchy = hierarchyOf(repository, undefined, undefined, editorWrapper);

      hierarchy.setBlockParent(child, null);

      // child.holder must land AFTER G.holder (flat-array index 3, G is at 2)
      expect(G.holder.nextSibling).toBe(child.holder);
      expect(toggleContainer.contains(child.holder)).toBe(false);
    });

    it('inserts block at correct DOM position (between existing siblings) based on flat array order', () => {
      // Scenario: toggle has C1 and C2 as children. A is being dropped between C1 and C2.
      // The flat array (repository.blocks) is already [toggle, C1, A, C2] (moveBlocks ran first).
      // setBlockParent(A, toggle.id) must produce DOM order [C1, A, C2], NOT [C1, C2, A].
      repository = createRepositoryWithBlocks([
        { id: 'toggle', parentId: null, contentIds: ['c1', 'c2'] },
        { id: 'c1', parentId: 'toggle', contentIds: [] },
        { id: 'a', parentId: null, contentIds: [] },
        { id: 'c2', parentId: 'toggle', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const toggle = requireBlock('toggle');
      const c1 = requireBlock('c1');
      const a = requireBlock('a');
      const c2 = requireBlock('c2');

      // Build DOM: toggle holds a toggle-children container with C1 and C2 already in it.
      // A's holder is outside (it will be moved in by setBlockParent).
      const editorWrapper = document.createElement('div');
      const toggleContainer = document.createElement('div');
      toggleContainer.setAttribute('data-blok-toggle-children', '');
      toggleContainer.appendChild(c1.holder);
      toggleContainer.appendChild(c2.holder);
      toggle.holder.appendChild(toggleContainer);
      editorWrapper.appendChild(toggle.holder);
      editorWrapper.appendChild(a.holder);

      hierarchy.setBlockParent(a, 'toggle');

      // DOM order inside toggleContainer should be [C1, A, C2]
      const children = Array.from(toggleContainer.children);
      expect(children[0]).toBe(c1.holder);
      expect(children[1]).toBe(a.holder);
      expect(children[2]).toBe(c2.holder);
    });

    it('should not steal a block holder that is already inside a [data-blok-nested-blocks] container', () => {
      repository = createRepositoryWithBlocks([
        { id: 'table-parent', parentId: null, contentIds: ['claimed-block'] },
        { id: 'claimed-block', parentId: 'table-parent', contentIds: [] },
        { id: 'toggle-parent', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const claimedBlock = requireBlock('claimed-block');
      const toggleParent = requireBlock('toggle-parent');

      // Simulate claimed-block sitting inside a table cell's nested-blocks container.
      // The container must be IN the document: only a live container legitimately
      // claims a holder (a detached one is a dead subtree — see the test below).
      const tableCellContainer = document.createElement('div');
      tableCellContainer.setAttribute('data-blok-nested-blocks', '');
      tableCellContainer.appendChild(claimedBlock.holder);
      document.body.appendChild(tableCellContainer);

      // Give toggle-parent a toggle-children container
      const toggleContainer = document.createElement('div');
      toggleContainer.setAttribute('data-blok-toggle-children', '');
      toggleContainer.setAttribute('data-blok-nested-blocks', '');
      toggleParent.holder.appendChild(toggleContainer);

      try {
        hierarchy.setBlockParent(claimedBlock, 'toggle-parent');

        // The holder must remain in the table cell container — NOT stolen by the toggle
        expect(tableCellContainer.contains(claimedBlock.holder)).toBe(true);
        expect(toggleContainer.contains(claimedBlock.holder)).toBe(false);
      } finally {
        tableCellContainer.remove();
      }
    });

    it('mounts the holder when its current container is DETACHED from the document', () => {
      // Regression: converting a toggle heading to a toggle heading of another
      // level replaces the block holder; the children ride along inside the
      // REMOVED subtree, so their nearest nested container resolves to a dead,
      // disconnected node. That dead container must NOT veto the mount — the
      // children were invisibly stranded in detached DOM (data loss for the user).
      repository = createRepositoryWithBlocks([
        { id: 'old-parent', parentId: null, contentIds: ['child'] },
        { id: 'child', parentId: 'old-parent', contentIds: [] },
        { id: 'new-parent', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const child = requireBlock('child');
      const newParent = requireBlock('new-parent');

      // Child sits inside a DETACHED old toggle container (replaced block's subtree).
      const detachedOldContainer = document.createElement('div');
      detachedOldContainer.setAttribute('data-blok-toggle-children', '');
      detachedOldContainer.setAttribute('data-blok-nested-blocks', '');
      detachedOldContainer.appendChild(child.holder);

      // The new parent is live in the document with its own children container.
      const newContainer = document.createElement('div');
      newContainer.setAttribute('data-blok-toggle-children', '');
      newContainer.setAttribute('data-blok-nested-blocks', '');
      newParent.holder.appendChild(newContainer);
      document.body.appendChild(newParent.holder);

      try {
        hierarchy.setBlockParent(child, 'new-parent');

        expect(newContainer.contains(child.holder)).toBe(true);
        expect(child.parentId).toBe('new-parent');
      } finally {
        newParent.holder.remove();
      }
    });

    it('leaves a holder in its own cell when the parent is a MULTI-SLOT container still detached from the document', () => {
      // Regression: a table holder carries one [data-blok-nested-blocks] container
      // PER CELL, so the `newContainer` lookup — a querySelector, i.e. the FIRST
      // match — always resolves to cell (0,0). The anti-stealing veto is what
      // normally stops the move, but it only counted a container as claiming the
      // holder while that container was `isConnected`. Every React host boots the
      // editor on a DETACHED holder (blok-react creates the holder div and attaches
      // it after render), so during that boot Table.rendered() placed each cell
      // block correctly and the very next setBlockParent — a no-op parent-wise,
      // old === new — yanked it back out into cell (0,0). Ten cells, one visible
      // cell holding everything, nine empty.
      repository = createRepositoryWithBlocks([
        { id: 'table', parentId: null, contentIds: ['cell-a', 'cell-b'] },
        { id: 'cell-a', parentId: 'table', contentIds: [] },
        { id: 'cell-b', parentId: 'table', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const cellA = requireBlock('cell-a');
      const cellB = requireBlock('cell-b');
      const table = requireBlock('table');

      const firstCell = document.createElement('div');

      firstCell.setAttribute('data-blok-nested-blocks', '');
      firstCell.appendChild(cellA.holder);

      const secondCell = document.createElement('div');

      secondCell.setAttribute('data-blok-nested-blocks', '');
      secondCell.appendChild(cellB.holder);

      table.holder.append(firstCell, secondCell);

      // The whole table subtree stays OUT of the document — the boot window.
      expect(table.holder.isConnected).toBe(false);

      // The table re-asserts a parent link it already holds, exactly as
      // mountBlocksInCell does right after appending the holder into its cell.
      hierarchy.setBlockParent(cellB, 'table');

      expect(secondCell.contains(cellB.holder)).toBe(true);
      expect(firstCell.contains(cellB.holder)).toBe(false);
      expect(firstCell.children).toHaveLength(1);
    });

    it('mounts a reparented block\'s holder into a column\'s [data-blok-nested-blocks] container', () => {
      // Columns render their child container with [data-blok-nested-blocks] only
      // (no [data-blok-toggle-children]). Reparenting a block INTO a column must
      // mount its holder into that container, symmetric with how toggles work.
      repository = createRepositoryWithBlocks([
        { id: 'column', parentId: null, contentIds: [] },
        { id: 'new-child', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const column = requireBlock('column');
      const newChild = requireBlock('new-child');

      // Mimic a column: wrapper holder with a [data-blok-nested-blocks] child container
      const nestedContainer = document.createElement('div');
      nestedContainer.setAttribute('data-blok-nested-blocks', '');
      column.holder.appendChild(nestedContainer);

      // Place the child somewhere outside the column
      const externalWrapper = document.createElement('div');
      externalWrapper.appendChild(newChild.holder);

      hierarchy.setBlockParent(newChild, 'column');

      expect(newChild.holder.parentElement).toBe(nestedContainer);
      expect(externalWrapper.contains(newChild.holder)).toBe(false);
    });

    it('preserves flat-array order when mounting into a [data-blok-nested-blocks] container', () => {
      // Two children already in the column container; A is dropped between them.
      // Flat array (moveBlocks ran first) is [column, c1, a, c2]. Mounting must
      // honour flat order: DOM should be [c1, a, c2], NOT [c1, c2, a].
      repository = createRepositoryWithBlocks([
        { id: 'column', parentId: null, contentIds: ['c1', 'c2'] },
        { id: 'c1', parentId: 'column', contentIds: [] },
        { id: 'a', parentId: null, contentIds: [] },
        { id: 'c2', parentId: 'column', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const column = requireBlock('column');
      const c1 = requireBlock('c1');
      const a = requireBlock('a');
      const c2 = requireBlock('c2');

      const editorWrapper = document.createElement('div');
      const nestedContainer = document.createElement('div');
      nestedContainer.setAttribute('data-blok-nested-blocks', '');
      nestedContainer.appendChild(c1.holder);
      nestedContainer.appendChild(c2.holder);
      column.holder.appendChild(nestedContainer);
      editorWrapper.appendChild(column.holder);
      editorWrapper.appendChild(a.holder);

      hierarchy.setBlockParent(a, 'column');

      const children = Array.from(nestedContainer.children);
      expect(children[0]).toBe(c1.holder);
      expect(children[1]).toBe(a.holder);
      expect(children[2]).toBe(c2.holder);
    });

    it('moves a block holder from one column container into another (column to column)', () => {
      // A block living inside column A's child container is reparented to column
      // B. Both child containers carry [data-blok-nested-blocks] (the universal
      // anti-stealing marker), so the broad "claimed by another container" guard
      // used to refuse the move — leaving the holder stranded in A's DOM while
      // the model said B. A column child container is identifiable because its
      // PARENT is the [data-blok-column] wrapper; that distinguishes a legitimate
      // column→column drag from cross-tool corrupted-data stealing.
      repository = createRepositoryWithBlocks([
        { id: 'col-a', parentId: null, contentIds: ['moving'] },
        { id: 'moving', parentId: 'col-a', contentIds: [] },
        { id: 'col-b', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const colA = requireBlock('col-a');
      const colB = requireBlock('col-b');
      const moving = requireBlock('moving');

      const buildColumn = (column: typeof colA): HTMLElement => {
        const wrapper = document.createElement('div');
        wrapper.setAttribute('data-blok-column', '');
        const container = document.createElement('div');
        container.setAttribute('data-blok-nested-blocks', '');
        wrapper.appendChild(container);
        column.holder.appendChild(wrapper);

        return container;
      };

      const containerA = buildColumn(colA);
      const containerB = buildColumn(colB);
      containerA.appendChild(moving.holder);

      hierarchy.setBlockParent(moving, 'col-b');

      expect(containerB.contains(moving.holder)).toBe(true);
      expect(containerA.contains(moving.holder)).toBe(false);
    });

    it('moves a block holder out of a column container to the workingArea root (out of a column)', () => {
      // A column child dragged to a root position: moveBlocks has already
      // reordered the flat array so the block sits at root (before its old
      // column), and setBlockParent(block, null) syncs the model. But the
      // positional blocksStore.move() skips the DOM move while the holder is
      // nested, and the mount-into-container branch only runs for a non-null
      // parent — so without a root-escape branch the holder stays stranded in
      // the column's [data-blok-nested-blocks] container.
      repository = createRepositoryWithBlocks([
        { id: 'before', parentId: null, contentIds: [] },
        { id: 'moving', parentId: 'col', contentIds: [] },
        { id: 'col', parentId: null, contentIds: [] },
        { id: 'after', parentId: null, contentIds: [] },
      ]);

      const before = requireBlock('before');
      const col = requireBlock('col');
      const moving = requireBlock('moving');
      const after = requireBlock('after');

      const workingArea = document.createElement('div');
      // Column DOM: holder > [data-blok-column] wrapper > [data-blok-nested-blocks] container
      const wrapper = document.createElement('div');
      wrapper.setAttribute('data-blok-column', '');
      const columnContainer = document.createElement('div');
      columnContainer.setAttribute('data-blok-nested-blocks', '');
      wrapper.appendChild(columnContainer);
      col.holder.appendChild(wrapper);
      columnContainer.appendChild(moving.holder);

      workingArea.appendChild(before.holder);
      workingArea.appendChild(col.holder);
      workingArea.appendChild(after.holder);

      hierarchy = hierarchyOf(repository, undefined, undefined, workingArea);
      hierarchy.setBlockParent(moving, null);

      // The holder left the column and now sits at workingArea root, right after
      // its preceding root block (matching the flat-array order).
      expect(columnContainer.contains(moving.holder)).toBe(false);
      expect(moving.holder.parentElement).toBe(workingArea);
      expect(before.holder.nextElementSibling).toBe(moving.holder);
    });

    it('moves a root-escaping holder OUT of the columns row itself (not just a column wrapper)', () => {
      // "Drop below the columns" targets the column_list with a bottom edge, so
      // moveBlocks lands the block at the flat slot right after the list — a slot
      // whose holder mounts directly in the [data-blok-columns] ROW (a sibling of
      // the columns), NOT inside any [data-blok-column] wrapper. If the root-escape
      // relocation only matched [data-blok-column], this holder would strand in the
      // row as a phantom extra column that shoves the real columns sideways. It
      // must be relocated to workingArea root after the column_list holder.
      repository = createRepositoryWithBlocks([
        { id: 'cl', parentId: null, contentIds: ['col'], name: 'column_list' },
        { id: 'mover', parentId: null, contentIds: [] },
        { id: 'col', parentId: 'cl', contentIds: ['cp'], name: 'column' },
        { id: 'cp', parentId: 'col', contentIds: [] },
      ]);

      const cl = requireBlock('cl');
      const col = requireBlock('col');
      const cp = requireBlock('cp');
      const mover = requireBlock('mover');

      const workingArea = document.createElement('div');

      // column_list DOM: holder > [data-blok-columns][data-blok-nested-blocks] row
      // > [data-blok-column] wrapper > [data-blok-nested-blocks] container > cp.
      const row = document.createElement('div');
      row.setAttribute('data-blok-columns', '');
      row.setAttribute('data-blok-nested-blocks', '');
      const wrapper = document.createElement('div');
      wrapper.setAttribute('data-blok-column', '');
      const columnContainer = document.createElement('div');
      columnContainer.setAttribute('data-blok-nested-blocks', '');
      wrapper.appendChild(columnContainer);
      columnContainer.appendChild(cp.holder);
      // The column's holder wraps its wrapper, as in the real columns DOM.
      col.holder.appendChild(wrapper);
      row.appendChild(col.holder);
      cl.holder.appendChild(row);

      workingArea.appendChild(cl.holder);
      // STRAND: mover's holder mounted directly in the columns row (the bug state).
      row.appendChild(mover.holder);

      hierarchy = hierarchyOf(repository, undefined, undefined, workingArea);
      hierarchy.setBlockParent(mover, null);

      // Relocated OUT of the row entirely, to workingArea root after the list.
      expect(row.contains(mover.holder)).toBe(false);
      expect(mover.holder.closest('[data-blok-columns]')).toBeNull();
      expect(mover.holder.parentElement).toBe(workingArea);
      expect(cl.holder.nextElementSibling).toBe(mover.holder);
    });

    it('puts the holder right after a new parent that has no child slot', () => {
      repository = createRepositoryWithBlocks([
        { id: 'plain-parent', parentId: null, contentIds: [] },
        { id: 'child', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const plainParent = requireBlock('plain-parent');
      const child = requireBlock('child');

      // No child slot: a slotless parent's children sit flat right after it.
      const externalWrapper = document.createElement('div');
      externalWrapper.appendChild(child.holder);

      hierarchy.setBlockParent(child, 'plain-parent');

      expect(plainParent.holder.contains(child.holder)).toBe(false);
      expect(plainParent.holder.nextElementSibling).toBe(child.holder);
    });

    /**
     * Enter/split-in-column strand regression.
     *
     * Pressing Enter inside a column inserts the new block via the split path,
     * which anchors its holder 'beforebegin' the SIBLING column in the
     * column_list's flex row (the [data-blok-columns] container). The new
     * block's model parent is the column, but its holder is stranded directly
     * in the columns row — it renders as a rogue extra column.
     *
     * setBlockParent(newBlock, column) must pull the stranded holder DOWN into
     * the target column's [data-blok-nested-blocks] container. The columns row
     * is itself a nested-blocks container, so the anti-stealing guard must not
     * mistake it for a legitimate claim: a holder sitting in the row whose
     * destination is a real column child container was never claimed.
     */
    it('relocates a holder stranded in the [data-blok-columns] row into the target column container', () => {
      repository = createRepositoryWithBlocks([
        { id: 'cl', parentId: null, contentIds: ['c1', 'c2'] },
        { id: 'c1', parentId: 'cl', contentIds: ['p1'] },
        { id: 'p1', parentId: 'c1', contentIds: [] },
        { id: 'new', parentId: null, contentIds: [] },
        { id: 'c2', parentId: 'cl', contentIds: ['c2p1'] },
      ]);
      hierarchy = hierarchyOf(repository);

      const cl = requireBlock('cl');
      const c1 = requireBlock('c1');
      const p1 = requireBlock('p1');
      const newBlock = requireBlock('new');
      const c2 = requireBlock('c2');

      const workingArea = document.createElement('div');
      // column_list holder > [data-blok-columns][data-blok-nested-blocks] row
      const columnsRow = document.createElement('div');
      columnsRow.setAttribute('data-blok-columns', '');
      columnsRow.setAttribute('data-blok-nested-blocks', '');
      cl.holder.appendChild(columnsRow);

      const buildColumn = (col: Block): HTMLElement => {
        const wrapper = document.createElement('div');
        wrapper.setAttribute('data-blok-column', '');
        const container = document.createElement('div');
        container.setAttribute('data-blok-nested-blocks', '');
        wrapper.appendChild(container);
        col.holder.appendChild(wrapper);
        columnsRow.appendChild(col.holder);

        return container;
      };

      const c1Container = buildColumn(c1);
      buildColumn(c2);

      c1Container.appendChild(p1.holder);

      // The Enter strand: the new holder lands in the columns row, before c2.
      columnsRow.insertBefore(newBlock.holder, c2.holder);
      workingArea.appendChild(cl.holder);

      // Model says the new block belongs to the first column.
      newBlock.parentId = null;
      hierarchy.setBlockParent(newBlock, 'c1');

      // Holder is pulled into c1's container, no longer stranded in the row.
      expect(c1Container.contains(newBlock.holder)).toBe(true);
      expect(newBlock.holder.parentElement).not.toBe(columnsRow);
    });

    /**
     * Toggle-child-rides-along regression (toggle dragged between columns).
     *
     * When a toggle is moved (e.g. dragged from one column to another), its
     * child is moved as part of the same subtree and DragController re-asserts
     * the child's parent via setBlockParent(child, sameToggle) purely to fix
     * DOM placement. Because the parent is UNCHANGED, the child is merely
     * following its relocated parent — it must stay nested inside the toggle's
     * [data-blok-toggle-children] container.
     *
     * Before the fix, the oldContainer reorder branch fired whenever the holder
     * sat in a toggle-children container, yanking the child OUT to root even
     * though it still belongs to the toggle. Guard: only relocate out when the
     * block is actually LEAVING its toggle parent.
     */
    it('keeps a toggle child nested in its toggle when the toggle is moved between columns (child rides along)', () => {
      // Mirrors DragController dragging a toggle (with a child) from the left
      // column to the right one: moveBlocks reorders the flat array, then the
      // controller reparents the dragged toggle (toggle -> c2) and re-asserts
      // the child's SAME parent (tc -> toggle) purely to fix DOM placement.
      repository = createRepositoryWithBlocks([
        { id: 'cl', parentId: null, contentIds: ['c1', 'c2'] },
        { id: 'c1', parentId: 'cl', contentIds: [] },
        { id: 'c2', parentId: 'cl', contentIds: ['anchor'] },
        { id: 'anchor', parentId: 'c2', contentIds: [] },
        { id: 'toggle', parentId: 'c1', contentIds: ['tc'] },
        { id: 'tc', parentId: 'toggle', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const cl = requireBlock('cl');
      const c1 = requireBlock('c1');
      const c2 = requireBlock('c2');
      const anchor = requireBlock('anchor');
      const toggle = requireBlock('toggle');
      const tc = requireBlock('tc');

      const workingArea = document.createElement('div');
      const columnsRow = document.createElement('div');
      columnsRow.setAttribute('data-blok-columns', '');
      columnsRow.setAttribute('data-blok-nested-blocks', '');
      cl.holder.appendChild(columnsRow);

      const buildColumn = (col: Block): HTMLElement => {
        const wrapper = document.createElement('div');
        wrapper.setAttribute('data-blok-column', '');
        const container = document.createElement('div');
        container.setAttribute('data-blok-nested-blocks', '');
        wrapper.appendChild(container);
        col.holder.appendChild(wrapper);
        columnsRow.appendChild(col.holder);

        return container;
      };

      const c1Container = buildColumn(c1);
      const c2Container = buildColumn(c2);

      c2Container.appendChild(anchor.holder);

      // toggle (with its toggle-children container) starts in the left column;
      // its child holder lives inside the toggle-children container.
      const toggleContainer = document.createElement('div');
      toggleContainer.setAttribute('data-blok-toggle-children', '');
      toggleContainer.setAttribute('data-blok-nested-blocks', '');
      toggle.holder.appendChild(toggleContainer);
      toggleContainer.appendChild(tc.holder);
      c1Container.appendChild(toggle.holder);

      workingArea.appendChild(cl.holder);

      // DragController order: reparent the dragged toggle to the right column,
      // then re-assert the child's unchanged parent to fix its DOM placement.
      hierarchy.setBlockParent(toggle, 'c2');
      hierarchy.setBlockParent(tc, 'toggle');

      // The child must NOT be yanked out into the column container — it stays
      // nested inside the toggle, which now lives in the right column.
      expect(toggleContainer.contains(tc.holder)).toBe(true);
      expect(tc.holder.parentElement).toBe(toggleContainer);
      expect(c2Container.contains(toggle.holder)).toBe(true);
      expect(tc.parentId).toBe('toggle');
    });

    /**
     * Ancestor-strand regression (Enter at the end of a nested container's child).
     *
     * Blocks.insert anchors a new holder 'beforebegin' its flat successor when
     * that successor's container ENCLOSES the predecessor's. So pressing Enter
     * at the end of a callout child, when the callout has a following sibling
     * in the same outer container, drops the new holder into the OUTER
     * container. Every insert path then repairs the link with
     * setBlockParent(newBlock, callout) — and the anti-stealing guard used to
     * veto that repair, because the outer container is "another" connected
     * nested container. A container that ENCLOSES the destination can never be
     * a legitimate claim: that is model/DOM divergence by definition, and the
     * block stayed permanently outside its parent while the model (and the
     * save output) said it was inside.
     */
    it('relocates a holder stranded in an ANCESTOR nested container into the target container', () => {
      repository = createRepositoryWithBlocks([
        { id: 'outer', parentId: null, contentIds: ['callout'] },
        { id: 'callout', parentId: 'outer', contentIds: [] },
        { id: 'stranded', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const outer = requireBlock('outer');
      const callout = requireBlock('callout');
      const stranded = requireBlock('stranded');

      // outer holder > [data-blok-nested-blocks] slot > callout holder > callout container
      const outerSlot = document.createElement('div');
      outerSlot.setAttribute('data-blok-nested-blocks', '');
      outer.holder.appendChild(outerSlot);

      const calloutContainer = document.createElement('div');
      calloutContainer.setAttribute('data-blok-toggle-children', '');
      calloutContainer.setAttribute('data-blok-nested-blocks', '');
      callout.holder.appendChild(calloutContainer);
      outerSlot.appendChild(callout.holder);

      // The strand: the new holder landed in the OUTER slot, beside the callout.
      outerSlot.appendChild(stranded.holder);
      workingArea.appendChild(outer.holder);

      hierarchy.setBlockParent(stranded, 'callout');

      expect(stranded.holder.parentElement).toBe(calloutContainer);
      expect(outerSlot.contains(stranded.holder)).toBe(true);
      expect(stranded.parentId).toBe('callout');
    });

    /**
     * Companion negative test for the ancestor clause above: the loosening must
     * stay scoped to a container that ENCLOSES the destination. Two SIBLING
     * nested containers are the corrupted-multi-reference case the guard exists
     * for (a table cell vs a toggle), and the holder must stay put.
     */
    it('still refuses to steal a holder claimed by a SIBLING nested container', () => {
      repository = createRepositoryWithBlocks([
        // The model does not give 'claimed' to 'owner': its holder sitting in
        // owner's slot is the corrupted claim. A holder leaving its own model
        // parent's slot is a real move and is not vetoed.
        { id: 'owner', parentId: null, contentIds: [] },
        { id: 'claimed', parentId: null, contentIds: [] },
        { id: 'target', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const owner = requireBlock('owner');
      const claimed = requireBlock('claimed');
      const target = requireBlock('target');

      const ownerContainer = document.createElement('div');
      ownerContainer.setAttribute('data-blok-nested-blocks', '');
      owner.holder.appendChild(ownerContainer);
      ownerContainer.appendChild(claimed.holder);

      const targetContainer = document.createElement('div');
      targetContainer.setAttribute('data-blok-nested-blocks', '');
      target.holder.appendChild(targetContainer);

      // Both containers are live siblings under the working area — neither
      // encloses the other.
      workingArea.appendChild(owner.holder);
      workingArea.appendChild(target.holder);

      hierarchy.setBlockParent(claimed, 'target');

      expect(claimed.holder.parentElement).toBe(ownerContainer);
      expect(targetContainer.contains(claimed.holder)).toBe(false);
    });

    /**
     * DOM-safety guard for the ancestor clause. When corrupted DOM puts the
     * declared parent's holder INSIDE the moving block's own holder, mounting
     * would insert an ancestor into its own descendant — a DOMException that
     * takes down the whole insert/drag pipeline. Skip the move instead.
     */
    it('does not throw when the destination container lives inside the moving holder', () => {
      repository = createRepositoryWithBlocks([
        { id: 'mover', parentId: null, contentIds: [] },
        { id: 'inner', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const mover = requireBlock('mover');
      const inner = requireBlock('inner');

      const outerSlot = document.createElement('div');
      outerSlot.setAttribute('data-blok-nested-blocks', '');
      workingArea.appendChild(outerSlot);
      outerSlot.appendChild(mover.holder);

      // Corrupted DOM: `inner` (the declared new parent) sits inside `mover`.
      const moverContainer = document.createElement('div');
      moverContainer.setAttribute('data-blok-nested-blocks', '');
      mover.holder.appendChild(moverContainer);
      moverContainer.appendChild(inner.holder);

      const innerContainer = document.createElement('div');
      innerContainer.setAttribute('data-blok-nested-blocks', '');
      inner.holder.appendChild(innerContainer);

      expect(() => hierarchy.setBlockParent(mover, 'inner')).not.toThrow();
      expect(innerContainer.contains(mover.holder)).toBe(false);
    });

    /**
     * Descendant-strand regression — the mirror of the ancestor case above.
     *
     * `insertChild(data, 'end')` resolves to the flat index PAST the parent's
     * last DESCENDANT, so when the parent's last child has children of its own
     * the new block's flat predecessor is that grandchild. Blocks.insert anchors
     * the holder 'afterend' the predecessor, dropping it inside the FIRST
     * child's own slot — one level too deep. setBlockParent is the chokepoint
     * that must repair it, but the anti-stealing guard treated a slot that is a
     * DESCENDANT of the destination as a rightful claim, so the appended
     * sibling stayed nested inside its predecessor for good.
     */
    it('relocates a holder stranded in a DESCENDANT nested container into the target container', () => {
      repository = createRepositoryWithBlocks([
        { id: 'container', parentId: null, contentIds: ['first-child'] },
        { id: 'first-child', parentId: 'container', contentIds: ['grandchild'] },
        { id: 'grandchild', parentId: 'first-child', contentIds: [] },
        { id: 'appended', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const container = requireBlock('container');
      const firstChild = requireBlock('first-child');
      const grandchild = requireBlock('grandchild');
      const appended = requireBlock('appended');

      const containerSlot = document.createElement('div');
      containerSlot.setAttribute('data-blok-nested-blocks', '');
      container.holder.appendChild(containerSlot);
      containerSlot.appendChild(firstChild.holder);

      const firstChildSlot = document.createElement('div');
      firstChildSlot.setAttribute('data-blok-nested-blocks', '');
      firstChild.holder.appendChild(firstChildSlot);
      firstChildSlot.appendChild(grandchild.holder);

      // The strand: the appended holder landed beside the grandchild, inside
      // the first child's own slot.
      firstChildSlot.appendChild(appended.holder);
      workingArea.appendChild(container.holder);

      hierarchy.setBlockParent(appended, 'container');

      expect(appended.holder.parentElement).toBe(containerSlot);
      expect(firstChildSlot.contains(appended.holder)).toBe(false);
      expect(Array.from(containerSlot.children)).toEqual([firstChild.holder, appended.holder]);
      expect(appended.parentId).toBe('container');
    });

    /**
     * The same defect through the real chain the public `insertChild(data,
     * 'end')` walks: Blocks.insert places the holder from the flat predecessor,
     * then setBlockParent asserts the declared parent. Both halves must agree —
     * the holder ends up in the container's OWN slot, and the flat array stays
     * a contiguous DFS pre-order (the property `resolveInsertIndex` relies on).
     */
    it('appends a second child beside its sibling when Blocks.insert anchored it inside the sibling subtree', () => {
      const blocksStore = new Blocks(workingArea);
      const chainRepository = new BlockRepository();

      chainRepository.initialize(blocksStore as BlocksStore);

      const container = createMockBlock({ id: 'container', parentId: null, contentIds: ['first-child'] });
      const firstChild = createMockBlock({ id: 'first-child',
        parentId: 'container',
        contentIds: ['grandchild'] });
      const grandchild = createMockBlock({ id: 'grandchild', parentId: 'first-child' });

      blocksStore.push(container);
      blocksStore.push(firstChild);
      blocksStore.push(grandchild);

      const containerSlot = document.createElement('div');
      containerSlot.setAttribute('data-blok-nested-blocks', '');
      container.holder.appendChild(containerSlot);
      containerSlot.appendChild(firstChild.holder);

      const firstChildSlot = document.createElement('div');
      firstChildSlot.setAttribute('data-blok-nested-blocks', '');
      firstChild.holder.appendChild(firstChildSlot);
      firstChildSlot.appendChild(grandchild.holder);

      const chainHierarchy = new BlockHierarchy(chainRepository, undefined, undefined, blocksStore);
      const appended = createMockBlock({ id: 'appended', parentId: null });

      // Index 3 is what resolveInsertIndex(container, 'end') yields: past the
      // parent's last DESCENDANT, not after its last direct child.
      blocksStore.insert(3, appended);
      chainHierarchy.setBlockParent(appended, 'container');

      expect(appended.holder.parentElement).toBe(containerSlot);
      expect(firstChildSlot.contains(appended.holder)).toBe(false);
      expect(appended.parentId).toBe('container');
      expectDfsContiguous(chainRepository.blocks);
    });

    /**
     * `contentIds` order must follow the FLAT array, which is the order the
     * user sees (the saver derives every parent's content[] from it and
     * cross-checks it against the DOM). An APPEND here is invisible in save
     * output but reaches the doc: BlockManager.setBlockParent derives the
     * placement's `afterId` from this list, so a mid-container insert would be
     * recorded as "last child" and resurface at the bottom the moment memory
     * is rebuilt from the doc (undo/redo, a remote peer, a reload).
     */
    it('inserts into the new parent contentIds at the block FLAT position, not at the end', () => {
      const blocksStore = new Blocks(workingArea);
      const midRepository = new BlockRepository();

      midRepository.initialize(blocksStore as BlocksStore);

      const column = createMockBlock({
        id: 'column',
        parentId: null,
        contentIds: ['heading', 'body', 'author'],
      });
      const heading = createMockBlock({ id: 'heading', parentId: 'column' });
      const body = createMockBlock({ id: 'body', parentId: 'column' });
      const author = createMockBlock({ id: 'author', parentId: 'column' });

      blocksStore.push(column);
      blocksStore.push(heading);
      blocksStore.push(body);
      blocksStore.push(author);

      const columnSlot = document.createElement('div');

      columnSlot.setAttribute('data-blok-nested-blocks', '');
      column.holder.appendChild(columnSlot);
      columnSlot.append(heading.holder, body.holder, author.holder);
      workingArea.appendChild(column.holder);

      // The toolbox's replace path: the new block is placed in the flat array
      // right after the heading, parent-less, and only then re-attached.
      const inserted = createMockBlock({ id: 'inserted', parentId: null });

      blocksStore.insert(2, inserted);
      columnSlot.insertBefore(inserted.holder, body.holder);

      new BlockHierarchy(midRepository).setBlockParent(inserted, 'column');

      expect(column.contentIds).toEqual(['heading', 'inserted', 'body', 'author']);
    });
  });

  describe('setBlockParent() — a slotless parent inside a container', () => {
    /**
     * Builds `holder > [data-blok-toggle-children]` and returns the container.
     */
    const addSlot = (owner: Block): HTMLElement => {
      const slot = document.createElement('div');

      slot.setAttribute('data-blok-toggle-children', '');
      slot.setAttribute('data-blok-nested-blocks', '');
      owner.holder.appendChild(slot);

      return slot;
    };

    it('keeps a block tabbed under a toggle child inside the toggle container, right after its new parent', () => {
      repository = createRepositoryWithBlocks([
        { id: 't1', parentId: null, contentIds: ['c1', 'c2'] },
        { id: 'c1', parentId: 't1', contentIds: [] },
        { id: 'c2', parentId: 't1', contentIds: [] },
        { id: 'after', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const t1 = requireBlock('t1');
      const c1 = requireBlock('c1');
      const c2 = requireBlock('c2');
      const after = requireBlock('after');
      const slot = addSlot(t1);

      slot.append(c1.holder, c2.holder);
      workingArea.append(t1.holder, after.holder);

      hierarchy.setBlockParent(c2, 'c1');

      expect(c2.holder.parentElement).toBe(slot);
      expect(c1.holder.nextElementSibling).toBe(c2.holder);
      expect(c1.contentIds).toEqual(['c2']);
    });

    it('places the grandchild before the next toggle child, by flat order', () => {
      repository = createRepositoryWithBlocks([
        { id: 't1', parentId: null, contentIds: ['c1', 'c2', 'c3'] },
        { id: 'c1', parentId: 't1', contentIds: [] },
        { id: 'c2', parentId: 't1', contentIds: [] },
        { id: 'c3', parentId: 't1', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const t1 = requireBlock('t1');
      const [c1, c2, c3] = ['c1', 'c2', 'c3'].map(requireBlock);
      const slot = addSlot(t1);

      slot.append(c1.holder, c2.holder, c3.holder);
      workingArea.append(t1.holder);

      hierarchy.setBlockParent(c2, 'c1');

      expect(Array.from(slot.children)).toEqual([c1.holder, c2.holder, c3.holder]);
    });

    it('moves a slotless block\'s stranded children along with it (Shift+Tab adoption inside a callout)', () => {
      // co (callout) > t1 (toggle) > [c1, c2, c3]. Shift+Tab on c2 first adopts
      // c3 under c2, then outdents c2 into the callout.
      repository = createRepositoryWithBlocks([
        { id: 'co', parentId: null, contentIds: ['t1'] },
        { id: 't1', parentId: 'co', contentIds: ['c1', 'c2', 'c3'] },
        { id: 'c1', parentId: 't1', contentIds: [] },
        { id: 'c2', parentId: 't1', contentIds: [] },
        { id: 'c3', parentId: 't1', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const [co, t1, c1, c2, c3] = ['co', 't1', 'c1', 'c2', 'c3'].map(requireBlock);
      const calloutSlot = addSlot(co);
      const toggleSlot = addSlot(t1);

      toggleSlot.append(c1.holder, c2.holder, c3.holder);
      calloutSlot.append(t1.holder);
      workingArea.append(co.holder);

      hierarchy.setBlockParent(c3, 'c2');
      hierarchy.setBlockParent(c2, 'co');

      expect(c3.holder.parentElement).toBe(calloutSlot);
      expect(Array.from(calloutSlot.children)).toEqual([t1.holder, c2.holder, c3.holder]);
      expect(Array.from(toggleSlot.children)).toEqual([c1.holder]);
    });

    it('carries an adopted sibling to root with its new parent (Shift+Tab in a root toggle)', () => {
      repository = createRepositoryWithBlocks([
        { id: 't1', parentId: null, contentIds: ['c1', 'c2', 'c3'] },
        { id: 'c1', parentId: 't1', contentIds: [] },
        { id: 'c2', parentId: 't1', contentIds: [] },
        { id: 'c3', parentId: 't1', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository, undefined, undefined, workingArea);

      const [t1, c1, c2, c3] = ['t1', 'c1', 'c2', 'c3'].map(requireBlock);
      const toggleSlot = addSlot(t1);

      toggleSlot.append(c1.holder, c2.holder, c3.holder);
      workingArea.append(t1.holder);

      hierarchy.setBlockParent(c3, 'c2');
      hierarchy.setBlockParent(c2, null);

      expect(c3.holder.parentElement).toBe(workingArea);
      expect(c2.holder.nextElementSibling).toBe(c3.holder);
      expect(c3.holder.style.getPropertyValue('--_blok-block-depth')).toBe('1');
      expect(c3.holder.style.getPropertyValue('--_blok-slot-depth')).toBe('0');
    });

    it('leaves a table cell\'s nested block alone (the table places its own children)', () => {
      repository = createRepositoryWithBlocks([
        { id: 'table', parentId: null, contentIds: ['p'], name: 'table' },
        { id: 'p', parentId: 'table', contentIds: [] },
        { id: 'g', parentId: null, contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const [table, p, g] = ['table', 'p', 'g'].map(requireBlock);
      const cellOne = document.createElement('div');
      const cellTwo = document.createElement('div');

      cellOne.setAttribute('data-blok-nested-blocks', '');
      cellTwo.setAttribute('data-blok-nested-blocks', '');
      table.holder.append(cellOne, cellTwo);
      cellTwo.append(p.holder, g.holder);
      workingArea.append(table.holder);

      hierarchy.setBlockParent(g, 'p');

      expect(g.holder.parentElement).toBe(cellTwo);
    });

    it('indents a toggle grandchild one slot step, and a direct toggle child none', () => {
      repository = createRepositoryWithBlocks([
        { id: 't1', parentId: null, contentIds: ['c1', 'c2'] },
        { id: 'c1', parentId: 't1', contentIds: [] },
        { id: 'c2', parentId: 't1', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const [t1, c1, c2] = ['t1', 'c1', 'c2'].map(requireBlock);
      const slot = addSlot(t1);

      slot.append(c1.holder, c2.holder);
      workingArea.append(t1.holder);

      hierarchy.setBlockParent(c2, 'c1');

      expect(c2.holder.style.getPropertyValue('--_blok-slot-depth')).toBe('1');
      expect(c2.holder.style.getPropertyValue('--_blok-block-depth')).toBe('0');

      hierarchy.updateBlockIndentation(c1);

      expect(c1.holder.style.getPropertyValue('--_blok-slot-depth')).toBe('0');
    });

    it('indents a carried descendant by its distance to the new slot owner', () => {
      repository = createRepositoryWithBlocks([
        { id: 'co', parentId: null, contentIds: ['t1'] },
        { id: 't1', parentId: 'co', contentIds: ['c1', 'c2', 'c3'] },
        { id: 'c1', parentId: 't1', contentIds: [] },
        { id: 'c2', parentId: 't1', contentIds: [] },
        { id: 'c3', parentId: 't1', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const [co, t1, c1, c2, c3] = ['co', 't1', 'c1', 'c2', 'c3'].map(requireBlock);
      const calloutSlot = addSlot(co);
      const toggleSlot = addSlot(t1);

      toggleSlot.append(c1.holder, c2.holder, c3.holder);
      calloutSlot.append(t1.holder);
      workingArea.append(co.holder);

      hierarchy.setBlockParent(c3, 'c2');
      hierarchy.setBlockParent(c2, 'co');

      expect(c3.holder.style.getPropertyValue('--_blok-slot-depth')).toBe('1');
      expect(c2.holder.style.getPropertyValue('--_blok-slot-depth')).toBe('0');
    });

    it('splits the indent between both terms in a plain slot, so a slot that opts the step back in is not indented twice', () => {
      repository = createRepositoryWithBlocks([
        { id: 'box', parentId: null, contentIds: ['c1'], name: 'custom-box' },
        { id: 'c1', parentId: 'box', contentIds: ['g'] },
        { id: 'g', parentId: 'c1', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const [box, c1, g] = ['box', 'c1', 'g'].map(requireBlock);
      const slot = document.createElement('div');

      slot.setAttribute('data-blok-nested-blocks', '');
      box.holder.appendChild(slot);
      slot.append(c1.holder, g.holder);
      workingArea.append(box.holder);

      hierarchy.updateBlockIndentation(g);

      expect(g.holder.style.getPropertyValue('--_blok-block-depth')).toBe('1');
      expect(g.holder.style.getPropertyValue('--_blok-slot-depth')).toBe('1');
      expect(g.holder).toHaveAttribute('data-blok-depth', '2');
    });

    it('keeps the slot step at zero for list items and column trees', () => {
      repository = createRepositoryWithBlocks([
        { id: 't1', parentId: null, contentIds: ['c1'] },
        { id: 'c1', parentId: 't1', contentIds: ['li'] },
        { id: 'li', parentId: 'c1', contentIds: [], name: 'list' },
        { id: 'col', parentId: null, contentIds: ['p'], name: 'column' },
        { id: 'p', parentId: 'col', contentIds: ['g'] },
        { id: 'g', parentId: 'p', contentIds: [] },
      ]);
      hierarchy = hierarchyOf(repository);

      const [t1, c1, li, col, p, g] = ['t1', 'c1', 'li', 'col', 'p', 'g'].map(requireBlock);
      const toggleSlot = addSlot(t1);
      // A column's slot carries only the nested-blocks marker.
      const columnSlot = document.createElement('div');

      columnSlot.setAttribute('data-blok-nested-blocks', '');
      col.holder.appendChild(columnSlot);

      toggleSlot.append(c1.holder, li.holder);
      columnSlot.append(p.holder, g.holder);
      workingArea.append(t1.holder, col.holder);

      hierarchy.updateBlockIndentation(li);
      hierarchy.updateBlockIndentation(g);

      expect(li.holder.style.getPropertyValue('--_blok-slot-depth')).toBe('0');
      expect(g.holder.style.getPropertyValue('--_blok-slot-depth')).toBe('0');
    });
  });

  describe('updateBlockIndentation() — where a nested list item ends', () => {
    const END = '--_blok-end-depth';
    const addSlot = (owner: Block): HTMLElement => {
      const slot = document.createElement('div');

      slot.setAttribute('data-blok-toggle-children', '');
      slot.setAttribute('data-blok-nested-blocks', '');
      owner.holder.appendChild(slot);

      return slot;
    };

    it('counts its flat levels up to the slot or column that holds it', () => {
      repository = createRepositoryWithBlocks([
        { id: 'a', parentId: null, contentIds: ['b'], name: 'list' },
        { id: 'b', parentId: 'a', contentIds: ['c'], name: 'list' },
        { id: 'c', parentId: 'b', contentIds: [], name: 'list' },
        { id: 't', parentId: null, contentIds: ['ta'] },
        { id: 'ta', parentId: 't', contentIds: ['tb'], name: 'list' },
        { id: 'tb', parentId: 'ta', contentIds: [], name: 'list' },
      ]);
      hierarchy = hierarchyOf(repository);

      const [a, b, c, t, ta, tb] = ['a', 'b', 'c', 't', 'ta', 'tb'].map(requireBlock);

      addSlot(t).append(ta.holder, tb.holder);
      workingArea.append(a.holder, b.holder, c.holder, t.holder);
      [a, b, c, ta, tb].forEach(block => hierarchy.updateBlockIndentation(block));

      expect([a, b, c, ta, tb].map(block => block.holder.style.getPropertyValue(END))).toEqual(['', '1', '2', '', '1']);
    });

    it('drops the count when the item moves to the top level', () => {
      repository = createRepositoryWithBlocks([
        { id: 'a', parentId: null, contentIds: ['b'], name: 'list' },
        { id: 'b', parentId: 'a', contentIds: [], name: 'list' },
      ]);
      hierarchy = hierarchyOf(repository);

      const [a, b] = ['a', 'b'].map(requireBlock);

      workingArea.append(a.holder, b.holder);
      hierarchy.updateBlockIndentation(b);
      expect(b.holder.style.getPropertyValue(END)).toBe('1');

      hierarchy.setBlockParent(b, null);
      expect(b.holder.style.getPropertyValue(END)).toBe('');
    });
  });

  describe('setBlockParent() — cost', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('places a block with no children without mapping every parented block in the document', () => {
      const mapReads = (before: number): number => {
        const repo = createRepositoryWithBlocks([
          { id: 'q', contentIds: Array.from({ length: before }, (_, i) => `p${i}`) },
          ...Array.from({ length: before }, (_, i) => ({ id: `p${i}`, parentId: 'q' })),
          { id: 'parent', contentIds: ['cell'] },
          { id: 'cell', parentId: 'parent' },
          { id: 'leaf' },
        ]);
        const leaf = repo.getBlockById('leaf');

        if (leaf === undefined) {
          throw new Error('no leaf');
        }
        const reads = vi.spyOn(Map.prototype, 'get');

        hierarchyOf(repo).setBlockParent(leaf, 'parent');
        const count = reads.mock.calls.length;

        reads.mockRestore();

        return count;
      };

      // A bound, not equality: the test runner's own module lookups also read maps.
      expect(mapReads(500) - mapReads(2)).toBeLessThan(50);
    });

    it('finds the moving block\'s subtree once per placement, not once per step', () => {
      const repo = createRepositoryWithBlocks([
        ...Array.from({ length: 50 }, (_, i) => ({ id: `p${i}` })),
        { id: 'parent', contentIds: ['cell'] },
        { id: 'cell', parentId: 'parent' },
        { id: 'leaf' },
      ]);
      const leaf = repo.getBlockById('leaf');
      const watched = repo.getBlockById('p0');

      if (leaf === undefined || watched === undefined) {
        throw new Error('missing block');
      }
      const reads = { count: 0 };
      const value = { parentId: watched.parentId };

      Object.defineProperty(watched, 'parentId', {
        get: () => {
          reads.count++;

          return value.parentId;
        },
        set: (next: string | null) => {
          value.parentId = next;
        },
      });

      hierarchyOf(repo).setBlockParent(leaf, 'parent');

      expect(reads.count).toBeLessThanOrEqual(1);
    });
  });

  describe('setBlockParent() — where the block lands in the model', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    const flatIds = (): string[] => repository.blocks.map(block => block.id);

    const addToggleSlot = (owner: Block): HTMLElement => {
      const slot = document.createElement('div');

      slot.setAttribute('data-blok-toggle-children', '');
      slot.setAttribute('data-blok-nested-blocks', '');
      owner.holder.appendChild(slot);

      return slot;
    };

    const addCell = (table: Block): HTMLElement => {
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-nested-blocks', '');
      table.holder.appendChild(cell);

      return cell;
    };

    it('Shift+Tab of the middle of three children: the last joins it, then it lands at root after the toggle', () => {
      repository = createRepositoryWithBlocks([
        { id: 't', parentId: null, contentIds: ['a', 'b', 'c'] },
        { id: 'a', parentId: 't' },
        { id: 'b', parentId: 't' },
        { id: 'c', parentId: 't' },
        { id: 'r', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository, undefined, undefined, workingArea);

      const [t, a, b, c, r] = ['t', 'a', 'b', 'c', 'r'].map(requireBlock);
      const slot = addToggleSlot(t);

      slot.append(a.holder, b.holder, c.holder);
      workingArea.append(t.holder, r.holder);

      hierarchy.setBlockParent(c, 'b');
      hierarchy.setBlockParent(b, null);

      expect(flatIds()).toStrictEqual(['t', 'a', 'b', 'c', 'r']);
      expect(t.contentIds).toStrictEqual(['a']);
      expect(b.contentIds).toStrictEqual(['c']);
      expect([b.parentId, c.parentId]).toStrictEqual([null, 'b']);
      expect([...workingArea.children]).toStrictEqual([t.holder, b.holder, c.holder, r.holder]);
      expect([...slot.children]).toStrictEqual([a.holder]);
    });

    it('leaving for root moves the block and its subtree past the siblings it leaves behind', () => {
      repository = createRepositoryWithBlocks([
        { id: 't', parentId: null, contentIds: ['a', 'b'] },
        { id: 'a', parentId: 't', contentIds: ['a1'] },
        { id: 'a1', parentId: 'a' },
        { id: 'b', parentId: 't' },
        { id: 'r', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository);

      hierarchy.setBlockParent(requireBlock('a'), null);

      expect(flatIds()).toStrictEqual(['t', 'b', 'a', 'a1', 'r']);
      expect(requireBlock('t').contentIds).toStrictEqual(['b']);
      expect(requireBlock('a').contentIds).toStrictEqual(['a1']);
    });

    it('leaving for a grandparent lands right after the parent\'s subtree', () => {
      repository = createRepositoryWithBlocks([
        { id: 'g', parentId: null, contentIds: ['p', 'q'] },
        { id: 'p', parentId: 'g', contentIds: ['x', 'y'] },
        { id: 'x', parentId: 'p' },
        { id: 'y', parentId: 'p' },
        { id: 'q', parentId: 'g' },
      ]);
      hierarchy = hierarchyOf(repository);

      hierarchy.setBlockParent(requireBlock('x'), 'g');

      expect(flatIds()).toStrictEqual(['g', 'p', 'y', 'x', 'q']);
      expect(requireBlock('g').contentIds).toStrictEqual(['p', 'x', 'q']);
      expect(requireBlock('p').contentIds).toStrictEqual(['y']);
    });

    it('joining a parent from before it moves the subtree to the end of that parent\'s subtree', () => {
      repository = createRepositoryWithBlocks([
        { id: 'x', parentId: null, contentIds: ['x1'] },
        { id: 'x1', parentId: 'x' },
        { id: 't', parentId: null, contentIds: ['c1'] },
        { id: 'c1', parentId: 't', contentIds: ['c1a'] },
        { id: 'c1a', parentId: 'c1' },
        { id: 'r', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository);

      hierarchy.setBlockParent(requireBlock('x'), 't');

      expect(flatIds()).toStrictEqual(['t', 'c1', 'c1a', 'x', 'x1', 'r']);
      expect(requireBlock('t').contentIds).toStrictEqual(['c1', 'x']);
      expect(requireBlock('x').parentId).toBe('t');
    });

    it('Tab nests a block as the last child of the sibling above without moving it', () => {
      repository = createRepositoryWithBlocks([
        { id: 'a', parentId: null, contentIds: ['a1'] },
        { id: 'a1', parentId: 'a' },
        { id: 'b', parentId: null },
        { id: 'r', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository);

      hierarchy.setBlockParent(requireBlock('b'), 'a');

      expect(flatIds()).toStrictEqual(['a', 'a1', 'b', 'r']);
      expect(requireBlock('a').contentIds).toStrictEqual(['a1', 'b']);
    });

    it('a block the caller already moved into a parent\'s subtree keeps that spot', () => {
      repository = createRepositoryWithBlocks([
        { id: 't', parentId: null, contentIds: ['c1', 'c2'] },
        { id: 'c1', parentId: 't' },
        { id: 'c2', parentId: 't' },
        { id: 'r', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository);

      const [t, c1, c2, r] = ['t', 'c1', 'c2', 'r'].map(requireBlock);

      repository.reorderBlocks([t, c1, r, c2]);
      hierarchy.setBlockParent(r, 't');

      expect(flatIds()).toStrictEqual(['t', 'c1', 'r', 'c2']);
      expect(t.contentIds).toStrictEqual(['c1', 'r', 'c2']);
    });

    it('a child the caller already moved past its parent\'s subtree keeps that spot when it leaves', () => {
      repository = createRepositoryWithBlocks([
        { id: 't', parentId: null, contentIds: ['c1', 'c2'] },
        { id: 'c1', parentId: 't' },
        { id: 'c2', parentId: 't' },
        { id: 'r', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository);

      const [t, c1, c2, r] = ['t', 'c1', 'c2', 'r'].map(requireBlock);

      repository.reorderBlocks([t, c2, r, c1]);
      hierarchy.setBlockParent(c1, null);

      expect(flatIds()).toStrictEqual(['t', 'c2', 'r', 'c1']);
      expect(t.contentIds).toStrictEqual(['c2']);
    });

    it('a toggle child moved to flat index 0 stays first when it leaves the toggle', () => {
      repository = createRepositoryWithBlocks([
        { id: 't', parentId: null, contentIds: ['c1', 'c2'] },
        { id: 'c1', parentId: 't' },
        { id: 'c2', parentId: 't' },
        { id: 'r', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository, undefined, undefined, workingArea);

      const [t, c1, c2, r] = ['t', 'c1', 'c2', 'r'].map(requireBlock);
      const slot = addToggleSlot(t);

      slot.append(c1.holder, c2.holder);
      workingArea.append(t.holder, r.holder);

      repository.reorderBlocks([c2, t, c1, r]);
      hierarchy.setBlockParent(c2, null);

      expect(flatIds()).toStrictEqual(['c2', 't', 'c1', 'r']);
      expect(t.contentIds).toStrictEqual(['c1']);
      expect([...workingArea.children]).toStrictEqual([c2.holder, t.holder, r.holder]);
    });

    it('a block joining a collapsed toggle lands last, in its slot, hidden', () => {
      repository = createRepositoryWithBlocks([
        { id: 't', parentId: null, contentIds: ['c1'] },
        { id: 'c1', parentId: 't' },
        { id: 'x', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository);

      const [t, c1, x] = ['t', 'c1', 'x'].map(requireBlock);
      const slot = addToggleSlot(t);

      c1.holder.classList.add('hidden');
      slot.append(c1.holder);
      workingArea.append(t.holder, x.holder);

      hierarchy.setBlockParent(x, 't');

      expect(flatIds()).toStrictEqual(['t', 'c1', 'x']);
      expect(t.contentIds).toStrictEqual(['c1', 'x']);
      expect([...slot.children]).toStrictEqual([c1.holder, x.holder]);
      expect(x.holder.classList.contains('hidden')).toBe(true);
    });

    it('a cell block created at the document end joins the table\'s subtree and stays in its cell', () => {
      repository = createRepositoryWithBlocks([
        { id: 'table', parentId: null, contentIds: ['c1'], name: 'table' },
        { id: 'c1', parentId: 'table' },
        { id: 'r', parentId: null },
        { id: 'p', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository);

      const [table, c1, r, p] = ['table', 'c1', 'r', 'p'].map(requireBlock);
      const cellOne = addCell(table);
      const cellTwo = addCell(table);

      cellOne.append(c1.holder);
      cellTwo.append(p.holder);
      workingArea.append(table.holder, r.holder);

      hierarchy.setBlockParent(p, 'table');

      expect(flatIds()).toStrictEqual(['table', 'c1', 'p', 'r']);
      expect(table.contentIds).toStrictEqual(['c1', 'p']);
      expect(p.holder.parentElement).toBe(cellTwo);
    });

    it('keeps a parent\'s listed order while replaying from Yjs, even when the flat order differs', () => {
      repository = createRepositoryWithBlocks([
        { id: 't', parentId: null, contentIds: ['c2', 'c1'] },
        { id: 'c1', parentId: 't' },
        { id: 'c2', parentId: 't' },
        { id: 'x', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository, undefined, () => true);

      const t = requireBlock('t');

      hierarchy.setBlockParent(requireBlock('x'), 't');

      expect(t.contentIds.filter(id => id !== 'x')).toStrictEqual(['c2', 'c1']);
      expect(t.contentIds).toContain('x');
    });

    it('lists a parent\'s unlisted earlier children before the block, in flat order', () => {
      repository = createRepositoryWithBlocks([
        { id: 't', parentId: null, contentIds: ['c1'] },
        { id: 'c1', parentId: 't' },
        { id: 'c2', parentId: 't' },
        { id: 'x', parentId: 't' },
      ]);
      hierarchy = hierarchyOf(repository);

      hierarchy.setBlockParent(requireBlock('x'), 't');

      expect(requireBlock('t').contentIds).toStrictEqual(['c1', 'c2', 'x']);
      expect(flatIds()).toStrictEqual(['t', 'c1', 'c2', 'x']);
    });

    it('re-asserting a table cell block\'s parent changes nothing', () => {
      repository = createRepositoryWithBlocks([
        { id: 'table', parentId: null, contentIds: ['c1', 'c2'], name: 'table' },
        { id: 'c1', parentId: 'table' },
        { id: 'c2', parentId: 'table' },
        { id: 'r', parentId: null },
      ]);
      hierarchy = hierarchyOf(repository);

      const [table, c1, c2, r] = ['table', 'c1', 'c2', 'r'].map(requireBlock);
      const cellOne = addCell(table);
      const cellTwo = addCell(table);

      cellOne.append(c1.holder);
      cellTwo.append(c2.holder);
      workingArea.append(table.holder, r.holder);

      hierarchy.setBlockParent(c2, 'table');

      expect(flatIds()).toStrictEqual(['table', 'c1', 'c2', 'r']);
      expect(table.contentIds).toStrictEqual(['c1', 'c2']);
      expect(c2.holder.parentElement).toBe(cellTwo);
    });
  });

  describe('syncVisibilityWithParent', () => {
    const familyOf = (children: number): { repository: BlockRepository; moved: Block } => {
      const childIds = Array.from({ length: children }, (_, i) => `c${i}`);
      const repository = createRepositoryWithBlocks([
        { id: 'parent', contentIds: [...childIds, 'moved'], name: 'table' },
        ...childIds.map(id => ({ id, parentId: 'parent' })),
        { id: 'moved', parentId: 'parent' },
      ]);
      const moved = repository.getBlockById('moved');

      if (moved === undefined) {
        throw new Error('no moved block');
      }

      return { repository, moved };
    };

    // A table row adds one child per cell: a walk over all siblings per child made the drag slow down as the table grew.
    it('looks up as many siblings for a visible block under a big parent as under a small one', () => {
      const lookups = (children: number): number => {
        const { repository, moved } = familyOf(children);
        const getById = vi.spyOn(repository, 'getBlockById');

        hierarchyOf(repository).syncVisibilityWithParent(moved, null);

        const calls = getById.mock.calls.length;

        getById.mockRestore();

        return calls;
      };

      expect(lookups(300)).toBe(lookups(5));
    });

    it('shows a hidden block that moves under a parent whose children are visible', () => {
      const { repository, moved } = familyOf(3);

      moved.holder.classList.add('hidden');
      hierarchyOf(repository).syncVisibilityWithParent(moved, 'old-toggle');

      expect(moved.holder.classList.contains('hidden')).toBe(false);
    });

    it('keeps a hidden block hidden when it moves among hidden siblings', () => {
      const { repository, moved } = familyOf(3);

      ['c0', 'c1', 'c2'].forEach(id => repository.getBlockById(id)?.holder.classList.add('hidden'));
      moved.holder.classList.add('hidden');
      hierarchyOf(repository).syncVisibilityWithParent(moved, 'old-toggle');

      expect(moved.holder.classList.contains('hidden')).toBe(true);
    });
  });
});

