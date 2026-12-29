import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

import { blocksForPage, copiesForPage, pageDropHost, pageMoveEffects } from '../../../../../../src/components/modules/drag/utils/pageDrop';

describe('pageDrop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('pageDropHost', () => {
    it('needs both loadDocument and saveDocument', () => {
      const loadDocument = vi.fn();
      const saveDocument = vi.fn();

      expect(pageDropHost(undefined)).toBeNull();
      expect(pageDropHost({})).toBeNull();
      expect(pageDropHost({ loadDocument })).toBeNull();
      expect(pageDropHost({ saveDocument })).toBeNull();
      expect(pageDropHost({ loadDocument, saveDocument })).toEqual({ loadDocument, saveDocument });
    });

    it('keeps canMoveInto when the host gives it', () => {
      const hooks = { loadDocument: vi.fn(), saveDocument: vi.fn(), canMoveInto: vi.fn() };

      expect(pageDropHost(hooks)).toEqual(hooks);
    });
  });

  describe('blocksForPage', () => {
    const saved = [
      { id: 'a', type: 'paragraph', data: { text: 'A' } },
      { id: 't', type: 'toggle', data: { text: 'T' }, parent: 'a', content: ['c1'] },
      { id: 'c1', type: 'paragraph', data: { text: 'C1' }, parent: 't', content: ['c2'] },
      { id: 'c2', type: 'paragraph', data: { text: 'C2' }, parent: 'c1' },
      { id: 'z', type: 'paragraph', data: { text: 'Z' } },
    ];

    it('takes the dragged blocks with every saved descendant, in saved order', () => {
      expect(blocksForPage(saved, new Set(['t'])).map((block) => block.id)).toEqual(['t', 'c1', 'c2']);
    });

    it('drops the parent of a top block: it lands at the top level of the page', () => {
      const [top, child] = blocksForPage(saved, new Set(['t']));

      expect(top).not.toHaveProperty('parent');
      expect(top.content).toEqual(['c1']);
      expect(child.parent).toBe('t');
    });

    it('keeps several dragged roots in saved order', () => {
      expect(blocksForPage(saved, new Set(['z', 'a'])).map((block) => block.id)).toEqual(['a', 't', 'c1', 'c2', 'z']);
    });
  });

  describe('copiesForPage', () => {
    const asIs = (): null => null;

    it('gives every copied block a new id and points parent, content and table cells at the new ids', () => {
      const saved = [
        { id: 'tb', type: 'table', data: { content: [[{ blocks: ['x'] }]] }, content: ['x'], parent: 'root' },
        { id: 'x', type: 'paragraph', data: { text: 'X' }, parent: 'tb' },
        { id: 'z', type: 'paragraph', data: { text: 'Z' } },
      ];
      const [table, cell, ...rest] = copiesForPage(saved, new Set(['tb']), asIs);

      expect(rest).toEqual([]);
      expect([table.id, cell.id]).not.toContain('tb');
      expect([table.id, cell.id]).not.toContain('x');
      expect(table).not.toHaveProperty('parent');
      expect(table.content).toEqual([cell.id]);
      expect(table.data.content).toEqual([[{ blocks: [cell.id] }]]);
      expect(cell.parent).toBe(table.id);
      expect(saved[0].data.content).toEqual([[{ blocks: ['x'] }]]);
    });

    it('leaves comment threads behind, and numbers a copied database', () => {
      const saved = [
        { id: 'db', type: 'database', data: { title: 'Tasks', views: [] }, content: ['r'] },
        { id: 'r', type: 'database-row', data: { properties: {} }, parent: 'db', content: ['cm'] },
        { id: 'cm', type: 'database-comment', data: {}, parent: 'r', content: ['cr'] },
        { id: 'cr', type: 'paragraph', data: { text: 'reply' }, parent: 'cm' },
      ];
      const copies = copiesForPage(saved, new Set(['db']), asIs);

      expect(copies.map((block) => block.type)).toEqual(['database', 'database-row']);
      expect(copies[0].data.title).toBe('Tasks (1)');
      expect(copies[1].content).toEqual([]);
    });

    it('writes the form a tool gives its copy, and skips a block that must not be copied', () => {
      const saved = [
        { id: 'pg', type: 'page', data: { pageId: 'p' }, tunes: { align: { to: 'left' } } },
        { id: 'no', type: 'secret', data: {} },
      ];
      const copies = copiesForPage(saved, new Set(['pg', 'no']), (type) => (type === 'page' ? { tool: 'paragraph', data: { text: 'link' } } : false));

      expect(copies).toEqual([{ id: expect.any(String), type: 'paragraph', data: { text: 'link' } }]);
    });
  });

  describe('pageMoveEffects', () => {
    it('does not redo into a page that took one of the blocks meanwhile', async () => {
      const saveDocument = vi.fn();
      const effects = pageMoveEffects({ loadDocument: () => ({ blocks: [{ id: 'a', type: 'paragraph', data: {} }] }), saveDocument }, 'p', [{ id: 'a', type: 'paragraph', data: {} }]);

      await expect(effects.redo()).resolves.toBe('failed');
      expect(saveDocument).not.toHaveBeenCalled();
    });

    it('reports a missing page as gone', async () => {
      const effects = pageMoveEffects({ loadDocument: () => null, saveDocument: vi.fn() }, 'p', [{ id: 'a', type: 'paragraph', data: {} }]);

      await expect(effects.undo()).resolves.toBe('gone');
    });
  });
});
