import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

import { blocksForPage, pageDropHost, pageMoveEffects } from '../../../../../../src/components/modules/drag/utils/pageDrop';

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

  describe('pageMoveEffects', () => {
    it('does not redo into a page that took one of the blocks meanwhile', async () => {
      const saveDocument = vi.fn();
      const effects = pageMoveEffects({ loadDocument: () => ({ blocks: [{ id: 'a', type: 'paragraph', data: {} }] }), saveDocument }, 'p', [{ id: 'a', type: 'paragraph', data: {} }]);

      await expect(effects.redo()).resolves.toBe(false);
      expect(saveDocument).not.toHaveBeenCalled();
    });

    it('reports a missing page as a failed undo', async () => {
      const effects = pageMoveEffects({ loadDocument: () => null, saveDocument: vi.fn() }, 'p', [{ id: 'a', type: 'paragraph', data: {} }]);

      await expect(effects.undo()).resolves.toBe(false);
    });
  });
});
