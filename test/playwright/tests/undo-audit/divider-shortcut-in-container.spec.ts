import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact } from '../helpers/undo-exactness';

/**
 * Typing "---" in a toggle or callout makes a divider and an empty paragraph
 * after it, both children of that container, and undoes exactly. Measured in
 * Chromium, four steps: "--", the em dash it becomes, the third "-", the divider.
 */

type Saved = { id: string; type: string; parent?: string; data?: Record<string, unknown>; content?: string[] };

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const CONTAINERS: Array<{ name: string; box: Saved }> = [
  { name: 'toggle', box: { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2'] } },
  { name: 'callout', box: { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'c2'] } },
];

test.describe('divider shortcut inside a container', () => {
  for (const ctx of CONTAINERS) {
    test(`"---" keeps the divider and its new paragraph in the ${ctx.name}`, async ({ page }) => {
      await mountExact(page, [ctx.box, P('c1', '', 'box'), P('c2', 'two', 'box'), P('out', 'outside')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-id="c1"] [contenteditable="true"]').first().click();
        await page.keyboard.type('---');
      }, { steps: 4 });
      const saved = after.saved as Saved[];
      const order = saved.map(block => block.id);
      const added = saved[order.indexOf('c1') + 1];

      expect(saved.find(block => block.id === 'c1')?.type).toBe('divider');
      expect(added?.type).toBe('paragraph');
      expect(added?.parent).toBe('box');
      expect(saved.find(block => block.id === 'box')?.content).toEqual(['c1', added?.id, 'c2']);
    });
  }
});
