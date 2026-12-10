import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * A document seeded by another client in Chromium: the first local edit
 * undoes exactly, and one block that fails to render keeps its siblings.
 */

type Block = Record<string, unknown>;
type Api = Record<string, (...args: unknown[]) => unknown>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');

const canUndo = (page: Page): Promise<boolean | undefined> => page.evaluate(() => window.blokInstance?.history.canUndo());

test.describe('peer-seeded documents: undo restores the exact document (Chromium)', () => {
  /**
   * Seeds the page's empty editor with `seed`, written by another client and applied as remote.
   * The peer is a second DocumentStore built in the page from the editor's own classes.
   */
  const seedFromPeer = async (page: Page, seed: Block[]): Promise<void> => {
    await page.evaluate((blocks) => {
      interface Store {
        serializer: Record<string, unknown>;
        applyRemoteUpdate: (u: Uint8Array) => void;
        fromJSON: (b: unknown) => void;
        encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
        destroy: () => void;
      }
      const blok = window.blokInstance as unknown as {
        module: {
          collaboration: Record<string, unknown>;
          yjsManager: {
            documentStore: Store;
            encodeStateAsUpdate: () => Uint8Array;
            getStateVector: () => Uint8Array;
            applyRemoteUpdate: (u: Uint8Array, o: unknown) => void;
          };
        };
      };
      const yjs = blok.module.yjsManager;
      const own = yjs.documentStore;
      const StoreClass = own.constructor as new (serializer: Record<string, unknown>) => Store;
      const SerializerClass = own.serializer.constructor as new () => Record<string, unknown>;
      const peer = new StoreClass(new SerializerClass());

      peer.applyRemoteUpdate(yjs.encodeStateAsUpdate());
      peer.fromJSON(blocks);
      const update = peer.encodeStateAsUpdate(yjs.getStateVector());

      peer.destroy();
      // Under collaboration a receiver only records the keys of peer-authored blocks.
      Object.defineProperty(blok.module.collaboration, 'isEnabled', { get: () => true, configurable: true });
      yjs.applyRemoteUpdate(update, 'peer');
    }, seed);
    await pause(page);
    await page.evaluate(() => {
      (window.blokInstance as unknown as { module: { yjsManager: { stopCapturing: () => void } } }).module.yjsManager.stopCapturing();
    });
  };

  test('API-82 a header seeded by another client without its level, then the first local edit (top)', async ({ page }) => {
    await mountExact(page, [] as never);
    await seedFromPeer(page, [{ id: 'c1', type: 'header', data: { text: 'first' } }, P('c2', 'second'), OUT]);
    expect(await canUndo(page)).toBe(false);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        await (window.blokInstance?.blocks as unknown as Api).update('c1', { text: 'local' });
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).toContain('local');
  });

  test('API-82 a database seeded by another client with a view lacking its arrays renders the rest of the page', async ({ page }) => {
    await mountExact(page, [] as never);
    await seedFromPeer(page, [
      P('top', 'above'),
      {
        id: 'db',
        type: 'database',
        content: ['r1'],
        data: {
          schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
          views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0' }],
          activeViewId: 'v1',
        },
      },
      { id: 'r1', type: 'database-row', parent: 'db', content: ['c1'], data: { properties: { t: 'First' }, position: 'a0' } },
      P('c1', 'first', 'r1'),
      OUT,
    ]);
    const rendered = await page.evaluate(() =>
      (window.blokInstance as unknown as { module: { blockManager: { blocks: Array<{ id: string }> } } }).module.blockManager.blocks.map(b => b.id));

    // Loaded locally, the same data renders the database as a stub and every other block.
    expect(rendered).toEqual(expect.arrayContaining(['top', 'db', 'r1', 'c1', 'out']));
  });
});
