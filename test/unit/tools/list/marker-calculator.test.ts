/**
 * Unit tests for ListMarkerCalculator
 */

import { describe, it, expect } from 'vitest';
import { noteStructureChange } from '../../../../src/components/utils/block-structure';
import { ListMarkerCalculator } from '../../../../src/tools/list/marker-calculator';
import type { ListItemStyle } from '../../../../src/tools/list/types';

describe('ListMarkerCalculator', () => {
  // Mock block factory
  const createMockBlock = (options: {
    name?: string;
    depth?: number;
    style?: ListItemStyle;
    start?: number;
  } = {}) => {
    const { name = 'list', depth = 0, style = 'unordered', start = 1 } = options;

    const listItemEl = document.createElement('div');
    listItemEl.setAttribute('data-list-style', style);
    listItemEl.setAttribute('data-list-depth', String(depth));
    if (start !== 1) {
      listItemEl.setAttribute('data-list-start', String(start));
    }

    const roleItem = document.createElement('div');
    roleItem.setAttribute('role', 'listitem');
    if (depth > 0) {
      roleItem.style.marginInlineStart = `${depth * 27}px`;
    }
    listItemEl.appendChild(roleItem);

    return {
      id: `block-${Math.random()}`,
      name,
      holder: {
        querySelector: (selector: string) => {
          if (selector === '[data-list-style]' || selector === '[data-list-depth]') return listItemEl;
          if (selector === '[role="listitem"]') return roleItem;
          return null;
        },
      },
    };
  };

  const createMockBlocksAPI = (blocks: ReturnType<typeof createMockBlock>[]) => {
    return {
      getBlockByIndex: (index: number) => blocks[index] ?? null,
      getBlockIndex: () => 0,
      getBlocksCount: () => blocks.length,
      getCurrentBlockIndex: () => 0,
    };
  };

  it('numbers a list with more items than nested calls fit', () => {
    const item = createMockBlock({ style: 'ordered', start: 3 });
    const calc = new ListMarkerCalculator(createMockBlocksAPI(Array.from({ length: 30_000 }, () => item)));

    expect(calc.getSiblingIndex(29_999, 0, 'ordered')).toBe(29_999);
    expect(calc.findGroupStart(29_999, 0, 'ordered')).toBe(0);
    expect(calc.getGroupStartValue(29_999, 0, 29_999, 'ordered')).toBe(3);
  });

  describe('getBulletCharacter', () => {
    it('returns different bullets at different depths', () => {
      const blocksAPI = createMockBlocksAPI([]);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getBulletCharacter(0)).toBe('•');
      expect(calc.getBulletCharacter(1)).toBe('◦');
      expect(calc.getBulletCharacter(2)).toBe('▪');
      expect(calc.getBulletCharacter(3)).toBe('•'); // Cycles
      expect(calc.getBulletCharacter(4)).toBe('◦');
      expect(calc.getBulletCharacter(5)).toBe('▪');
    });
  });

  describe('formatNumber', () => {
    it('formats numbers at different depths', () => {
      const blocksAPI = createMockBlocksAPI([]);
      const calc = new ListMarkerCalculator(blocksAPI);

      // Depth 0, 3, 6... → decimal
      expect(calc.formatNumber(1, 0)).toBe('1.');
      expect(calc.formatNumber(5, 0)).toBe('5.');
      expect(calc.formatNumber(10, 3)).toBe('10.');

      // Depth 1, 4, 7... → alpha
      expect(calc.formatNumber(1, 1)).toBe('a.');
      expect(calc.formatNumber(26, 1)).toBe('z.');
      expect(calc.formatNumber(27, 1)).toBe('aa.');

      // Depth 2, 5, 8... → roman
      expect(calc.formatNumber(1, 2)).toBe('i.');
      expect(calc.formatNumber(5, 2)).toBe('v.');
      expect(calc.formatNumber(10, 2)).toBe('x.');
    });
  });

  describe('getSiblingIndex', () => {
    it('returns 0 for the first item', () => {
      const blocks = [createMockBlock()];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getSiblingIndex(0, 0, 'ordered')).toBe(0);
    });

    it('counts consecutive items at same depth and style', () => {
      const blocks = [
        createMockBlock({ depth: 0, style: 'ordered' }),
        createMockBlock({ depth: 0, style: 'ordered' }),
        createMockBlock({ depth: 0, style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getSiblingIndex(0, 0, 'ordered')).toBe(0);
      expect(calc.getSiblingIndex(1, 0, 'ordered')).toBe(1);
      expect(calc.getSiblingIndex(2, 0, 'ordered')).toBe(2);
    });

    it('stops counting at different style boundary', () => {
      const blocks = [
        createMockBlock({ depth: 0, style: 'ordered' }),
        createMockBlock({ depth: 0, style: 'unordered' }), // Different style
        createMockBlock({ depth: 0, style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getSiblingIndex(0, 0, 'ordered')).toBe(0);
      expect(calc.getSiblingIndex(2, 0, 'ordered')).toBe(0); // Reset after style break
    });

    it('skips items at deeper depths', () => {
      const blocks = [
        createMockBlock({ depth: 0, style: 'ordered' }),
        createMockBlock({ depth: 1, style: 'ordered' }), // Nested
        createMockBlock({ depth: 1, style: 'ordered' }), // Nested
        createMockBlock({ depth: 0, style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getSiblingIndex(0, 0, 'ordered')).toBe(0);
      expect(calc.getSiblingIndex(3, 0, 'ordered')).toBe(1);
    });

    it('stops at parent (shallower depth)', () => {
      const blocks = [
        createMockBlock({ depth: 0, style: 'ordered' }),
        createMockBlock({ depth: 1, style: 'ordered' }),
        createMockBlock({ depth: 1, style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      // For depth 1 item, the depth 0 item is a parent, not a sibling
      expect(calc.getSiblingIndex(2, 1, 'ordered')).toBe(1);
    });

    it('returns 0 for first block index', () => {
      const blocks = [createMockBlock()];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getSiblingIndex(0, 0, 'ordered')).toBe(0);
    });
  });

  describe('findGroupStart', () => {
    it('returns the same index when no preceding siblings exist', () => {
      const blocks = [createMockBlock({ style: 'ordered' })];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.findGroupStart(0, 0, 'ordered')).toBe(0);
    });

    it('finds the start of a consecutive group', () => {
      const blocks = [
        createMockBlock({ style: 'ordered' }),
        createMockBlock({ style: 'ordered' }),
        createMockBlock({ style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.findGroupStart(2, 0, 'ordered')).toBe(0);
      expect(calc.findGroupStart(1, 0, 'ordered')).toBe(0);
    });

    it('respects style boundaries', () => {
      const blocks = [
        createMockBlock({ style: 'ordered' }),
        createMockBlock({ style: 'unordered' }),
        createMockBlock({ style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.findGroupStart(2, 0, 'ordered')).toBe(2);
    });

    it('skips deeper items when finding group start', () => {
      const blocks = [
        createMockBlock({ depth: 0, style: 'ordered' }),
        createMockBlock({ depth: 1, style: 'ordered' }),
        createMockBlock({ depth: 0, style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.findGroupStart(2, 0, 'ordered')).toBe(0);
    });
  });

  describe('getBlockDepth', () => {
    it('returns 0 for a root-level item', () => {
      const block = createMockBlock({ depth: 0 });
      const blocksAPI = createMockBlocksAPI([]);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getBlockDepth(block)).toBe(0);
    });

    it('reads the depth the list tool stamped on its wrapper', () => {
      const block = createMockBlock({ depth: 2 });
      const blocksAPI = createMockBlocksAPI([]);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getBlockDepth(block)).toBe(2);
    });

    it('returns 0 for undefined block', () => {
      const blocksAPI = createMockBlocksAPI([]);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getBlockDepth(undefined)).toBe(0);
    });
  });

  describe('getBlockStyle', () => {
    it('returns the style from data-list-style attribute', () => {
      const block = createMockBlock({ style: 'ordered' });
      const blocksAPI = createMockBlocksAPI([]);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getBlockStyle(block)).toBe('ordered');
    });

    it('returns null for undefined block', () => {
      const blocksAPI = createMockBlocksAPI([]);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getBlockStyle(undefined)).toBeNull();
    });
  });

  describe('getBlockStartValue', () => {
    it('returns 1 for blocks without data-list-start', () => {
      const block = createMockBlock({ start: 1 });
      const blocksAPI = createMockBlocksAPI([block]);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getBlockStartValue(0)).toBe(1);
    });

    it('returns the custom start value', () => {
      const block = createMockBlock({ start: 5 });
      const blocksAPI = createMockBlocksAPI([block]);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getBlockStartValue(0)).toBe(5);
    });

    it('returns 1 for non-existent block', () => {
      const blocksAPI = createMockBlocksAPI([]);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getBlockStartValue(99)).toBe(1);
    });
  });

  describe('getGroupStartValue', () => {
    it('reads start value from DOM for first item (siblingIndex 0)', () => {
      const blocks = [createMockBlock({ start: 5 })];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getGroupStartValue(0, 0, 0, 'ordered')).toBe(5);
    });

    it('returns 1 when start value is 1 (not stored in DOM)', () => {
      const blocks = [createMockBlock({ start: 1 })];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getGroupStartValue(0, 0, 0, 'ordered')).toBe(1);
    });

    it('finds start value from first item in group', () => {
      const blocks = [
        createMockBlock({ start: 5, style: 'ordered' }),
        createMockBlock({ start: 1, style: 'ordered' }),
        createMockBlock({ start: 1, style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getGroupStartValue(2, 0, 2, 'ordered')).toBe(5);
    });
  });

  describe('getMarkerText', () => {
    it('returns bullet for unordered lists', () => {
      const blocksAPI = createMockBlocksAPI([]);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getMarkerText({ blockIndex: 0, depth: 0, style: 'unordered' })).toBe('•');
      expect(calc.getMarkerText({ blockIndex: 0, depth: 1, style: 'unordered' })).toBe('◦');
    });

    it('returns numbered markers for ordered lists', () => {
      const blocks = [
        createMockBlock({ style: 'ordered', start: 1 }),
        createMockBlock({ style: 'ordered', start: 1 }),
        createMockBlock({ style: 'ordered', start: 1 }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getMarkerText({ blockIndex: 0, depth: 0, style: 'ordered' })).toBe('1.');
      expect(calc.getMarkerText({ blockIndex: 1, depth: 0, style: 'ordered' })).toBe('2.');
      expect(calc.getMarkerText({ blockIndex: 2, depth: 0, style: 'ordered' })).toBe('3.');
    });

    it('uses custom start value', () => {
      const blocks = [
        createMockBlock({ style: 'ordered', start: 5 }),
        createMockBlock({ style: 'ordered', start: 1 }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getMarkerText({ blockIndex: 0, depth: 0, style: 'ordered', start: 5 })).toBe('5.');
      expect(calc.getMarkerText({ blockIndex: 1, depth: 0, style: 'ordered' })).toBe('6.');
    });

    it('formats as alpha at depth 1', () => {
      const blocks = [
        createMockBlock({ depth: 1, style: 'ordered' }),
        createMockBlock({ depth: 1, style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getMarkerText({ blockIndex: 0, depth: 1, style: 'ordered' })).toBe('a.');
      expect(calc.getMarkerText({ blockIndex: 1, depth: 1, style: 'ordered' })).toBe('b.');
    });

    it('formats as roman at depth 2', () => {
      const blocks = [
        createMockBlock({ depth: 2, style: 'ordered' }),
        createMockBlock({ depth: 2, style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getMarkerText({ blockIndex: 0, depth: 2, style: 'ordered' })).toBe('i.');
      expect(calc.getMarkerText({ blockIndex: 1, depth: 2, style: 'ordered' })).toBe('ii.');
    });

    it('respects style boundaries', () => {
      const blocks = [
        createMockBlock({ style: 'ordered' }),
        createMockBlock({ style: 'unordered' }),
        createMockBlock({ style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getMarkerText({ blockIndex: 0, depth: 0, style: 'ordered' })).toBe('1.');
      expect(calc.getMarkerText({ blockIndex: 2, depth: 0, style: 'ordered' })).toBe('1.'); // Reset
    });
  });

  describe('getGroupBaseDepth', () => {
    it('returns own depth when block is at index 0', () => {
      const blocks = [createMockBlock({ depth: 2 })];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getGroupBaseDepth(0)).toBe(2);
    });

    it('returns own depth when preceded by a non-list block', () => {
      const blocks = [
        createMockBlock({ name: 'paragraph' }),
        createMockBlock({ depth: 1 }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getGroupBaseDepth(1)).toBe(1);
    });

    it('returns first list item depth in a contiguous run', () => {
      const blocks = [
        createMockBlock({ depth: 1 }),
        createMockBlock({ depth: 1 }),
        createMockBlock({ depth: 2 }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      // All three are in a contiguous list run starting at depth 1
      expect(calc.getGroupBaseDepth(0)).toBe(1);
      expect(calc.getGroupBaseDepth(1)).toBe(1);
      expect(calc.getGroupBaseDepth(2)).toBe(1);
    });

    it('walks a long list once when each of its items asks', () => {
      const blocks = Array.from({ length: 500 }, (_, index) => createMockBlock({ depth: index === 0 ? 1 : 2 }));
      const read = { count: 0 };
      const mock = createMockBlocksAPI(blocks);
      const blocksAPI = { ...mock, getBlockByIndex: (index: number) => {
        read.count++;

        return mock.getBlockByIndex(index);
      } };

      const depths = blocks.map((_, index) => new ListMarkerCalculator(blocksAPI).getGroupBaseDepth(index));

      expect(new Set(depths)).toEqual(new Set([1]));
      expect(read.count).toBeLessThan(2500);
    });

    it('looks again after a block was added, and reads the first depth fresh', () => {
      const blocks = [createMockBlock({ depth: 1 }), createMockBlock({ depth: 2 }), createMockBlock({ depth: 2 })];
      const calc = new ListMarkerCalculator(createMockBlocksAPI(blocks));

      expect(calc.getGroupBaseDepth(2)).toBe(1);

      blocks.splice(1, 0, createMockBlock({ name: 'paragraph' }));
      noteStructureChange();
      expect(calc.getGroupBaseDepth(3)).toBe(2);

      blocks[2].holder.querySelector('[data-list-depth]')?.setAttribute('data-list-depth', '0');
      expect(calc.getGroupBaseDepth(3)).toBe(0);
    });

    it('returns 0 for a normal list starting at depth 0', () => {
      const blocks = [
        createMockBlock({ depth: 0 }),
        createMockBlock({ depth: 1 }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getGroupBaseDepth(0)).toBe(0);
      expect(calc.getGroupBaseDepth(1)).toBe(0);
    });

    it('resets at non-list boundaries', () => {
      const blocks = [
        createMockBlock({ depth: 0 }),
        createMockBlock({ name: 'paragraph' }),
        createMockBlock({ depth: 2 }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getGroupBaseDepth(0)).toBe(0);
      expect(calc.getGroupBaseDepth(2)).toBe(2);
    });
  });

  describe('getVisualDepth', () => {
    it('returns 0 for first-in-group at any depth', () => {
      const blocks = [createMockBlock({ depth: 3 })];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getVisualDepth(0, 3)).toBe(0);
    });

    it('returns relative depth for items in a group with base > 0', () => {
      const blocks = [
        createMockBlock({ depth: 1 }),
        createMockBlock({ depth: 2 }),
        createMockBlock({ depth: 3 }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getVisualDepth(0, 1)).toBe(0);
      expect(calc.getVisualDepth(1, 2)).toBe(1);
      expect(calc.getVisualDepth(2, 3)).toBe(2);
    });

    it('returns actual depth when group base is 0 (no change)', () => {
      const blocks = [
        createMockBlock({ depth: 0 }),
        createMockBlock({ depth: 1 }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.getVisualDepth(0, 0)).toBe(0);
      expect(calc.getVisualDepth(1, 1)).toBe(1);
    });

    it('clamps to 0 when actual depth < base depth', () => {
      const blocks = [
        createMockBlock({ depth: 2 }),
        createMockBlock({ depth: 1 }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      // Base is 2 (first item), item at depth 1 → visual = max(0, 1-2) = 0
      expect(calc.getVisualDepth(1, 1)).toBe(0);
    });
  });

  describe('findFirstItemIndex', () => {
    it('returns index + 1 when count is 0', () => {
      const blocks = [createMockBlock()];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.findFirstItemIndex(0, 0, 0, 'ordered')).toBe(1);
    });

    it('finds the first item in a consecutive group', () => {
      const blocks = [
        createMockBlock({ style: 'ordered' }),
        createMockBlock({ style: 'ordered' }),
        createMockBlock({ style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      // Find 2 items back from index 2 - should return index 1 (the second item)
      // because remainingCount goes 2 -> 1 -> 0, and we return index + 1 = 0 + 1 = 1
      expect(calc.findFirstItemIndex(2, 0, 2, 'ordered')).toBe(1);
    });

    it('respects style boundaries', () => {
      const blocks = [
        createMockBlock({ style: 'ordered' }),
        createMockBlock({ style: 'unordered' }),
        createMockBlock({ style: 'ordered' }),
      ];
      const blocksAPI = createMockBlocksAPI(blocks);
      const calc = new ListMarkerCalculator(blocksAPI);

      expect(calc.findFirstItemIndex(2, 0, 1, 'ordered')).toBe(2);
    });
  });
});
