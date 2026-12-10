import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * Agent commands in Chromium: an insert keeps its tunes through redo, and a
 * key deleted with null comes back on undo.
 */

type Block = Record<string, unknown>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const mount = (page: Page, blocks: Block[]): Promise<void> => mountExact(page, blocks as never);

/** Mounts with a data-holding block tune `mark`; a class cannot cross page.evaluate. */
const mountWithTune = async (page: Page, blocks: Block[]): Promise<void> => {
  await mount(page, [P('tmp', 'tmp')]);
  await page.evaluate(async (list) => {
    await window.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);

    class MarkTune {
      public static isTune = true;
      private readonly data: { on: boolean };

      constructor({ data }: { data?: { on: boolean } }) {
        this.data = data ?? { on: false };
      }

      public render(): HTMLElement {
        return document.createElement('div');
      }

      public save(): { on: boolean } {
        return this.data;
      }
    }
    const blok = new window.Blok({ holder: 'blok', tools: { mark: { class: MarkTune } }, tunes: ['mark'], data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, blocks);
  await pause(page);
};

const agentRun = (page: Page, commands: unknown[]): Promise<boolean> => page.evaluate(async (list) => {
  const agent = (window.blokInstance as unknown as {
    agent: { begin: (o: unknown) => { execute: (b: unknown) => Promise<{ ok: boolean }>; end: () => void } };
  }).agent;
  const turn = agent.begin({ agent: { id: 'bot', name: 'Bot' } });
  const result = await turn.execute({ commands: list });

  turn.end();

  return result.ok;
}, commands);


test.describe('agent commands: undo exactness in Chromium', () => {
  test('API-59 agent block.insert with tunes into a column keeps the tunes through redo (Chromium)', async ({ page }) => {
    await mountWithTune(page, [
      { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
      { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1'] },
      P('c1', 'first', 'box'),
      { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
      P('x', 'right', 'col2'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      expect(await agentRun(page, [{
        name: 'block.insert',
        args: { id: 'n1', type: 'paragraph', parentId: 'box', position: 'end', data: { text: 'agent' }, tunes: { mark: { on: true } } },
      }])).toBe(true);
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).toContain('"on":true');
  });

  test('API-59 agent block.insert of a tree with tunes into a column keeps every tune through redo (Chromium)', async ({ page }) => {
    await mountWithTune(page, [
      { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
      { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1'] },
      P('c1', 'first', 'box'),
      { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
      P('x', 'right', 'col2'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      expect(await agentRun(page, [{
        name: 'block.insert',
        args: {
          id: 'n1',
          type: 'toggle',
          parentId: 'box',
          position: 'end',
          data: { text: 'agent toggle' },
          tunes: { mark: { on: true } },
          children: [{ id: 'n2', type: 'paragraph', data: { text: 'kid' }, tunes: { mark: { on: true } } }],
        },
      }])).toBe(true);
    }, { via: 'api' });

    expect(JSON.stringify(after.saved).match(/"on":true/g)).toHaveLength(2);
  });

  test('API-62 agent block.update with null keys: undo restores them (Chromium)', async ({ page }) => {
    await mount(page, [{ id: 'c1', type: 'callout', data: { emoji: '💡', textColor: 'red', backgroundColor: null } }, P('c2', 'x')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      expect(await agentRun(page, [{ name: 'block.update', args: { id: 'c1', data: { emoji: null, textColor: null } } }])).toBe(true);
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).not.toContain('red');
  });
});
