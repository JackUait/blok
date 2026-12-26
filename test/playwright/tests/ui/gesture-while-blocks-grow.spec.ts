import type { Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const ROWS = 14;
const GRABBED = 'p1';

/** Chromium keeps a picture it already loaded at a URL, so each test gets its own. */
const pictures = { count: 0 };

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const rectOf = async (page: Page, id: string): Promise<Rect> => {
  const rect = await page.locator(`[data-blok-id="${id}"]`).boundingBox();

  if (rect === null) {
    throw new Error(`no box for ${id}`);
  }

  return rect;
};

const middleOf = async (page: Page, id: string): Promise<number> => {
  const { y, height } = await rectOf(page, id);

  return y + height / 2;
};

const settle = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
}));

/** Rows p0 to p13 with a picture of unknown size after p2. `load` lets its bytes through. */
const mount = async (page: Page): Promise<{ load: () => Promise<void> }> => {
  pictures.count += 1;

  const url = `http://localhost:4444/growing/${pictures.count}/picture.png`;
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');

    canvas.width = 500;
    canvas.height = 150;
    canvas.getContext('2d')?.fillRect(0, 0, 500, 150);

    return canvas.toDataURL('image/png').split(',')[1];
  });
  const gate: { open: () => void } = { open: () => undefined };
  const opened = new Promise<void>((resolve) => {
    gate.open = resolve;
  });

  await page.route(url, async (route) => {
    await opened;
    await route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(png, 'base64') });
  });

  await page.evaluate(async ({ rows, src }) => {
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.maxWidth = '560px';
    holder.style.margin = '0 auto';
    document.body.appendChild(holder);

    const paragraphs = Array.from({ length: rows }, (_, i) => ({ id: `p${i}`, type: 'paragraph', data: { text: `Row ${i}` } }));
    const blok = new window.Blok({
      holder: 'blok',
      data: { blocks: [...paragraphs.slice(0, 3), { id: 'picture', type: 'image', data: { url: src } }, ...paragraphs.slice(3)] },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { rows: ROWS, src: url });
  await expect(page.locator('[data-blok-id="picture"] img')).toHaveCount(1);
  await settle(page);

  return {
    load: async () => {
      gate.open();
      await page.waitForFunction(() => {
        const img = document.querySelector<HTMLImageElement>('[data-blok-id="picture"] img');

        return img !== null && img.complete && img.naturalWidth === 500;
      });
    },
  };
};

/** Another client writes a block at the top and more lines into p2. */
const editRemotely = (page: Page): Promise<void> => page.evaluate(() => {
  interface Store {
    serializer: Record<string, unknown>;
    applyRemoteUpdate: (update: Uint8Array) => void;
    addBlock: (block: OutputBlockData, index: number) => void;
    updateBlockData: (id: string, key: string, value: unknown) => void;
    encodeStateAsUpdate: (since?: Uint8Array) => Uint8Array;
    destroy: () => void;
  }
  const { yjsManager, collaboration } = (window.blokInstance as unknown as {
    module: {
      collaboration: Record<string, unknown>;
      yjsManager: {
        documentStore: Store;
        encodeStateAsUpdate: () => Uint8Array;
        getStateVector: () => Uint8Array;
        applyRemoteUpdate: (update: Uint8Array, origin: unknown) => void;
      };
    };
  }).module;
  const own = yjsManager.documentStore;
  const PeerStore = own.constructor as new (serializer: Record<string, unknown>) => Store;
  const Serializer = own.serializer.constructor as new () => Record<string, unknown>;
  const peer = new PeerStore(new Serializer());

  peer.applyRemoteUpdate(yjsManager.encodeStateAsUpdate());
  peer.addBlock({ id: 'remote', type: 'paragraph', data: { text: 'Added by someone else' } }, 0);
  peer.updateBlockData('p2', 'text', 'More words from someone else. '.repeat(12));

  const update = peer.encodeStateAsUpdate(yjsManager.getStateVector());

  peer.destroy();
  Object.defineProperty(collaboration, 'isEnabled', { get: () => true, configurable: true });
  yjsManager.applyRemoteUpdate(update, 'peer');
});

type Change = (page: Page, load: () => Promise<void>) => Promise<void>;

const CHANGES: Array<{ name: string; change: Change }> = [
  { name: 'a picture of unknown size loads', change: (_page, load) => load() },
  { name: 'another client adds lines above', change: page => editRemotely(page) },
];

/** Runs the change and checks that it moved the rows under it. */
const changeAndSettle = async (page: Page, change: Change, load: () => Promise<void>): Promise<void> => {
  const before = await rectOf(page, 'p8');

  await change(page, load);
  await expect.poll(async () => Math.abs((await rectOf(page, 'p8')).y - before.y)).toBeGreaterThan(30);
  await settle(page);
};

/** The ids of the blocks between two heights, as the page shows them now. */
const idsBetween = (page: Page, top: number, bottom: number): Promise<Array<string | null>> => page.evaluate(([from, to]) => (
  Array.from(document.querySelectorAll('[data-blok-testid="block-wrapper"]'))
    .filter((holder) => {
      const rect = holder.getBoundingClientRect();

      return rect.bottom > from && rect.top < to;
    })
    .map(holder => holder.getAttribute('data-blok-id'))
), [top, bottom]);

const selectedIds = (page: Page): Promise<Array<string | null>> => page.evaluate(() => (
  Array.from(document.querySelectorAll('[data-blok-testid="block-wrapper"][data-blok-selected="true"]'))
    .map(holder => holder.getAttribute('data-blok-id'))
));

/** The drop line: the block it is on, and its height on the screen. */
const dropLine = (page: Page): Promise<{ id: string | null; edge: string | null; y: number } | null> => page.evaluate(() => {
  const holder = document.querySelector('[data-drop-indicator]');

  if (holder === null) {
    return null;
  }
  const rect = holder.getBoundingClientRect();
  const edge = holder.getAttribute('data-drop-indicator');

  return { id: holder.getAttribute('data-blok-id'), edge, y: edge === 'top' ? rect.top : rect.bottom };
});

test.describe('a gesture while blocks above the pointer grow', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test.afterEach(async ({ page }) => {
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  for (const { name, change } of CHANGES) {
    test(`a selection box holds the blocks where they are now: ${name}`, async ({ page }) => {
      const { load } = await mount(page);
      const left = (await rectOf(page, 'p1')).x;
      const top = await middleOf(page, 'p1');
      const bottom = await middleOf(page, 'p10');

      await page.mouse.move(12, top);
      await page.mouse.down();
      await page.mouse.move(left + 40, bottom, { steps: 8 });
      await expect.poll(() => selectedIds(page)).toEqual(await idsBetween(page, top, bottom));

      const before = await selectedIds(page);

      await changeAndSettle(page, change, load);
      await page.mouse.move(left + 41, bottom);

      const now = await idsBetween(page, top, bottom);

      expect(now).not.toEqual(before);
      await expect.poll(() => selectedIds(page)).toEqual(now);
      await page.mouse.up();
      expect(await selectedIds(page)).toEqual(now);
    });

    for (const place of ['over the text', 'in the margin'] as const) {
      test(`a drag ${place} drops where the line is now: ${name}`, async ({ page }) => {
        const { load } = await mount(page);
        const row = await rectOf(page, 'p8');
        // Further out than 33px a drop makes a column beside the row.
        const x = place === 'over the text' ? row.x + 60 : row.x - 20;
        const y = row.y + row.height * 0.75;

        await page.mouse.move(row.x + 60, await middleOf(page, GRABBED));

        const grip = page.getByTestId('settings-toggler');

        await expect(grip).toBeVisible();
        const handle = await grip.boundingBox();

        if (handle === null) {
          throw new Error('no drag handle');
        }
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 10 });
        await expect.poll(async () => (await dropLine(page))?.id).toBe('p8');

        await changeAndSettle(page, change, load);
        await page.mouse.move(x + 1, y);
        await settle(page);

        const line = await dropLine(page);
        const [under] = await idsBetween(page, y, y + 1);

        expect(line).not.toBeNull();
        expect(line?.id).not.toBe('p8');
        expect(Math.abs((line?.y ?? Infinity) - y)).toBeLessThanOrEqual((await rectOf(page, under ?? '')).height);

        await page.mouse.up();
        await expect(page.locator('[data-drop-indicator]')).toHaveCount(0);

        const order = await page.evaluate(() => Array.from(document.querySelectorAll('[data-blok-testid="block-wrapper"]'), holder => holder.getAttribute('data-blok-id')));
        const next = line?.edge === 'top' ? order.indexOf(line.id) - 1 : order.indexOf(line?.id ?? null) + 1;

        expect(order[next]).toBe(GRABBED);
      });
    }
  }
});
