import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact } from '../helpers/undo-exactness';

type Block = Record<string, unknown>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const toggle = (id: string, content: string[], parent?: string): Block =>
  ({ id, type: 'toggle', data: { text: `T ${id}`, isOpen: true }, content, ...(parent === undefined ? {} : { parent }) });
const callout = (id: string, content: string[], parent?: string): Block =>
  ({ id, type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content, ...(parent === undefined ? {} : { parent }) });

const mount = (page: Page, blocks: Block[]): Promise<void> => mountExact(page, blocks as never);

const agentRun = (page: Page, commands: unknown[]): Promise<boolean> => page.evaluate(async (list) => {
  const agent = (window.blokInstance as unknown as {
    agent: { begin: (o: unknown) => { execute: (b: unknown) => Promise<{ ok: boolean }>; end: () => void } };
  }).agent;
  const turn = agent.begin({ agent: { id: 'bot', name: 'Bot' } });
  const result = await turn.execute({ commands: list });

  turn.end();

  return result.ok;
}, commands);

test.describe('deleting a container undoes and redoes exactly', () => {
  const deletes: Array<[string, Block[]]> = [
    ['top toggle', [toggle('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
    ['top callout', [callout('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
    ['top paragraph with children', [{ ...P('box', 'parent'), content: ['c1', 'c2'] }, P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
    ['inside a toggle', [toggle('outer', ['box']), toggle('box', ['c1', 'c2'], 'outer'), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
    ['inside a callout', [callout('outer', ['box']), toggle('box', ['c1', 'c2'], 'outer'), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
  ];

  for (const [name, blocks] of deletes) {
    test(`blocks.delete: ${name}`, async ({ page }) => {
      await mount(page, blocks);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.evaluate(async () => {
          const blok = window.blokInstance;

          await blok?.blocks.delete(blok.blocks.getBlockIndex('box'));
        });
      }, { via: 'api' });

      const kept = (after.saved as Array<{ id: string }>).map(block => block.id);

      // A toggle or callout takes its children; a paragraph promotes them.
      expect(kept.includes('c1')).toBe(name === 'top paragraph with children');
      expect(kept).not.toContain('box');
    });
  }

  for (const [name, box] of [['toggle', toggle('box', ['c1', 'c2'])], ['callout', callout('box', ['c1', 'c2'])]] as const) {
    test(`agent block.delete: ${name}`, async ({ page }) => {
      await mount(page, [box, P('c1', 'first', 'box'), P('c2', 'second', 'box'), P('out', 'outside')]);
      const { after } = await expectExactUndoE2E(page, async () => {
        expect(await agentRun(page, [{ name: 'block.delete', args: { id: 'box' } }])).toBe(true);
      }, { via: 'api' });

      expect((after.saved as Array<{ id: string }>).map(block => block.id)).toEqual(['out']);
    });
  }
});
