/**
 * A row or card can be redrawn under a pointer that rests. Its hover buttons show at once,
 * so their icons must be there too, without a move of the pointer.
 */
import { expect, test, type Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

type Kind = 'table' | 'board';

interface Peer {
  isReady: Promise<unknown>;
  blocks: Blok['blocks'];
  module: {
    yjsManager: {
      encodeStateAsUpdate: (since?: Uint8Array) => Uint8Array;
      getStateVector: () => Uint8Array;
      applyRemoteUpdate: (update: Uint8Array) => void;
    };
  };
}

const PARTS: Record<Kind, { holder: string; buttons: string[] }> = {
  table: { holder: '[data-blok-database-table-row]', buttons: ['[data-blok-database-table-row-add]', '[data-blok-database-table-row-handle]', '[data-blok-database-table-open]'] },
  board: { holder: '[data-blok-database-card]', buttons: ['[data-blok-database-edit-card]', '[data-blok-database-card-menu]'] },
};

const viewOf = (kind: Kind, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'view', name: 'View', type: kind, position: 'a0', sorts: [], filters: [], visibleProperties: ['title', 'note'],
  ...(kind === 'board' ? { groupBy: 'stage' } : {}), ...extra,
});

const documentOf = (kind: Kind): OutputBlockData[] => [
  {
    id: 'db', type: 'database', content: ['r0', 'r1', 'r2', 'r3', 'r4'],
    data: {
      title: 'Tasks', activeViewId: 'view', views: [viewOf(kind)],
      schema: [
        { id: 'title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'note', name: 'Note', type: 'text', position: 'a1' },
        { id: 'stage', name: 'Stage', type: 'select', position: 'a2', config: { options: [{ id: 'todo', label: 'To do', color: 'gray', position: 'a0' }] } },
      ],
    },
  },
  ...[0, 1, 2, 3, 4].map((at): OutputBlockData => ({
    id: `r${at}`, type: 'database-row', parent: 'db',
    data: { position: `a${at}`, properties: { title: `Row ${at}`, note: `Note ${at}`, stage: 'todo' } },
  })),
  { id: 'tail', type: 'paragraph', data: { text: 'Tail' } },
];

const open = async (page: Page, kind: Kind): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (blocks) => {
    const holder = document.createElement('div');

    holder.id = 'resting';
    document.body.append(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks } });
    await window.blokInstance.isReady;
  }, documentOf(kind));
};

const update = (page: Page, id: string, data: Record<string, unknown>): Promise<void> => page.evaluate(async ([block, change]) => {
  await window.blokInstance?.blocks.update(block, change);
}, [id, data] as const);

/** The row or card at a point, whether it is a new element, and what its hover buttons show. */
const under = (page: Page, kind: Kind, point: { x: number; y: number }): Promise<{ row: string | null; isNew: boolean; buttons: string[] }> =>
  page.evaluate(({ x, y, holder, buttons }) => {
    const row = document.elementFromPoint(x, y)?.closest(holder) ?? null;
    const shows = (element: Element | null): boolean => {
      const box = element?.getBoundingClientRect();

      return element !== null && box !== undefined && box.width > 0 && box.height > 0
        && element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    };

    return {
      row: row?.getAttribute('data-row-id') ?? null,
      isNew: row !== null && !row.hasAttribute('data-test-first'),
      buttons: buttons.map((selector) => {
        const button = row?.querySelector(selector) ?? null;

        if (!shows(button)) {
          return 'hidden';
        }

        return shows(button?.querySelector('svg') ?? null) ? 'drawn' : 'empty';
      }),
    };
  }, { ...point, ...PARTS[kind] });

/** Puts the pointer on the title of the first row, whose place no change of height moves. */
const restOnFirst = async (page: Page, kind: Kind): Promise<{ x: number; y: number }> => {
  const box = await page.locator(`${PARTS[kind].holder}[data-row-id]`).first().getByText(/^Row \d$/).boundingBox();

  if (box === null) {
    throw new Error('the view shows no row');
  }
  const point = { x: box.x + 6, y: box.y + box.height / 2 };

  await page.mouse.move(point.x - 3, point.y);
  await page.mouse.move(point.x, point.y);
  await expect.poll(async () => (await under(page, kind, point)).buttons).toEqual(PARTS[kind].buttons.map(() => 'drawn'));
  await page.evaluate(({ x, y, holder }) => {
    document.elementFromPoint(x, y)?.closest(holder)?.setAttribute('data-test-first', '');
  }, { ...point, holder: PARTS[kind].holder });

  return point;
};

/** A second editor with the same document, off the screen. Its changes come as a peer's. */
const joinPeer = (page: Page): Promise<void> => page.evaluate(async () => {
  const holder = document.createElement('div');

  holder.style.cssText = 'position:absolute;top:3000px;width:800px';
  document.body.append(holder);
  const peer = new window.Blok({ holder, data: { blocks: [] } }) as unknown as Peer;
  const own = window.blokInstance as unknown as Peer;

  await peer.isReady;
  peer.module.yjsManager.applyRemoteUpdate(own.module.yjsManager.encodeStateAsUpdate(peer.module.yjsManager.getStateVector()));
  // Its own empty block may land above the database, so it comes before the pointer rests.
  own.module.yjsManager.applyRemoteUpdate(peer.module.yjsManager.encodeStateAsUpdate(own.module.yjsManager.getStateVector()));
  Object.assign(window, { restingPeer: peer });
});

const peerWrites = (page: Page, id: string, data: Record<string, unknown>): Promise<void> => page.evaluate(async ([block, change]) => {
  const { restingPeer: peer, blokInstance } = window as unknown as { restingPeer: Peer; blokInstance: Peer };

  await peer.blocks.update(block, change);
  await new Promise((resolve) => setTimeout(resolve, 200));
  blokInstance.module.yjsManager.applyRemoteUpdate(peer.module.yjsManager.encodeStateAsUpdate(blokInstance.module.yjsManager.getStateVector()));
}, [id, data] as const);

/** Ends after a paint. */
const wait = (page: Page, ms: number): Promise<void> => page.evaluate((time) => new Promise((resolve) => {
  setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), time);
}), ms);

const undo = (page: Page): Promise<void> => page.evaluate(() => window.blokInstance?.history.undo());

const sortedBy = (direction: 'asc' | 'desc'): Record<string, unknown> => ({ sorts: [{ propertyId: 'title', direction }] });
const CHANGED = { properties: { title: 'Row 0', note: 'Changed', stage: 'todo' } };
const TO_THE_TOP = { position: 'Zz' };

interface Redraw {
  name: string;
  prepare?: (page: Page, kind: Kind) => Promise<void>;
  /** After the pointer was on the first row: takes the view away and moves the pointer where it was. */
  leave?: (page: Page) => Promise<void>;
  redraw: (page: Page, kind: Kind) => Promise<void>;
  /** The row that lies under the pointer afterward. Left out: any row. */
  row?: string;
}

const REDRAWS: Redraw[] = [
  { name: 'undo of a change in the row', row: 'r0', prepare: (page) => update(page, 'r0', CHANGED), redraw: undo },
  {
    name: 'undo of a change of the view', row: 'r0',
    prepare: (page, kind) => update(page, 'db', { views: [viewOf(kind, { visibleProperties: ['title'] })] }), redraw: undo,
  },
  { name: 'undo of a move', row: 'r0', prepare: (page) => update(page, 'r4', TO_THE_TOP), redraw: undo },
  { name: 'a peer\'s change in the row', row: 'r0', prepare: joinPeer, redraw: (page) => peerWrites(page, 'r0', CHANGED) },
  { name: 'a peer\'s move', row: 'r4', prepare: joinPeer, redraw: (page) => peerWrites(page, 'r4', TO_THE_TOP) },
  { name: 'a peer\'s change of the view', row: 'r0', prepare: joinPeer, redraw: (page, kind) => peerWrites(page, 'db', { views: [viewOf(kind, { visibleProperties: ['title'] })] }) },
  {
    // Sorted from the start: the bar of a first sort would push the rows down.
    name: 'a sort', row: 'r4', prepare: (page, kind) => update(page, 'db', { views: [viewOf(kind, sortedBy('asc'))] }),
    redraw: (page, kind) => update(page, 'db', { views: [viewOf(kind, sortedBy('desc'))] }),
  },
  {
    name: 'undo of deleting the database', row: 'r0',
    leave: (page) => page.evaluate(() => window.blokInstance?.blocks.delete(0)), redraw: undo,
  },
  {
    name: 'the editor opens under it', row: 'r0',
    leave: (page) => page.evaluate(() => {
      window.blokInstance?.destroy();
      document.querySelector('#resting')?.replaceChildren();
    }),
    redraw: (page, kind) => page.evaluate(async (blocks) => {
      window.blokInstance = new window.Blok({ holder: 'resting', data: { blocks } });
      await window.blokInstance.isReady;
    }, documentOf(kind)),
  },
  {
    name: 'a block above goes away',
    prepare: (page) => page.evaluate(() => {
      window.blokInstance?.blocks.insert('paragraph', { text: 'Above' }, {}, 0);
    }),
    redraw: (page) => page.evaluate(() => window.blokInstance?.blocks.delete(0)),
  },
];

test.beforeAll(ensureBlokBundleBuilt);

for (const kind of ['table', 'board'] as const) {
  for (const { name, prepare, leave, redraw, row } of REDRAWS) {
    test(`${kind}: the hover buttons keep their icons after ${name}, with the pointer at rest`, async ({ page }) => {
      await open(page, kind);
      await prepare?.(page, kind);
      await wait(page, 600);

      const point = await restOnFirst(page, kind);

      if (leave !== undefined) {
        await leave(page);
        await wait(page, 600);
        await page.mouse.move(point.x - 2, point.y);
        await page.mouse.move(point.x, point.y);
      }
      expect((await under(page, kind, point)).row === null).toBe(leave !== undefined);

      await redraw(page, kind);
      const looks = [];

      for (const ms of [0, 100, 1000]) {
        await wait(page, ms);
        looks.push(await under(page, kind, point));
      }
      const seen = JSON.stringify(looks);
      const last = looks[looks.length - 1];

      expect(last.row, seen).toEqual(row ?? expect.any(String));
      expect(looks.flatMap(({ buttons }) => buttons), seen).not.toContain('empty');
      expect(last.buttons, seen).toContain('drawn');
    });
  }
}
