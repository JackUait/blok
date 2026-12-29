import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { TEST_PAGE_URL } from '../helpers/ensure-build';

/**
 * Several real tabs of ONE browser context: they share BroadcastChannel, Web
 * Locks and localStorage, exactly like tabs of one browser profile. No server.
 * The "server" is a document kept in that context's localStorage.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
    /** Saves THIS tab ran. Per tab: a shared counter would lose concurrent increments. */
    tabSaves?: number;
    /** While true, this tab's BroadcastChannel listeners hear nothing. */
    dropTabMessages?: boolean;
    /** How many blocks left this page since it opened. */
    removedBlocks?: number;
    /** Focuses or blurs this tab as far as Blok can tell. */
    setTabFocus?: (focused: boolean) => void;
    /** Lets a tab opened with `untilDrawn` get ready. */
    letReady?: () => Promise<void>;
  }
}

const HOLDER_ID = 'blok';
const STORE_KEY = 'e2e-store';

const SOURCE: OutputData = {
  blocks: [
    { id: 'p1', type: 'paragraph', data: { text: 'first' } },
    { id: 't1', type: 'toggle', data: { text: 'section' }, content: ['p2'] },
    { id: 'p2', type: 'paragraph', parent: 't1', data: { text: 'inside' } },
  ],
};

/**
 * Lets a test make a tab miss messages, the way a page in the back/forward
 * cache misses them. Installed before any page script, so Blok's channel gets it.
 */
const installDroppableChannel = (): void => {
  const wrapped = new WeakMap<EventListenerOrEventListenerObject, EventListener>();
  const add = BroadcastChannel.prototype.addEventListener;
  const remove = BroadcastChannel.prototype.removeEventListener;

  BroadcastChannel.prototype.addEventListener = function (this: BroadcastChannel, type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void {
    if (type !== 'message') {
      add.call(this, type, listener, options);

      return;
    }
    const gate: EventListener = (event) => {
      if (window.dropTabMessages === true) {
        return;
      }
      if (typeof listener === 'function') {
        listener.call(this, event);
      } else {
        listener.handleEvent(event);
      }
    };

    wrapped.set(listener, gate);
    add.call(this, type, gate, options);
  };
  BroadcastChannel.prototype.removeEventListener = function (this: BroadcastChannel, type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void {
    remove.call(this, type, wrapped.get(listener) ?? listener, options);
  };
};

const countRemovedBlocks = (): void => {
  window.removedBlocks = 0;
  new MutationObserver((records) => records.forEach(({ removedNodes }) => removedNodes.forEach((node) => {
    if (node instanceof Element && node.hasAttribute('data-blok-id') && !node.isConnected) {
      window.removedBlocks = (window.removedBlocks ?? 0) + 1;
    }
  }))).observe(document, { childList: true, subtree: true });
};

/**
 * Headless Chromium under Playwright reports EVERY page as visible and
 * focused at all times, and bringToFront() fires no focus, blur or
 * visibilitychange (probed: hasFocus() true in both pages before and after
 * bringToFront, no events). So each tab gets a focus switch instead: Blok
 * reads document.hasFocus() and listens for window focus/blur. Every tab
 * starts unfocused, so no tab claims unless a test says so. Visibility is left
 * real ('visible'): the bfcache test needs it.
 */
const installFocusSwitch = (): void => {
  const state = { focused: false };

  Object.defineProperty(document, 'hasFocus', { value: () => state.focused, configurable: true });
  window.setTabFocus = (focused: boolean): void => {
    state.focused = focused;
    // eslint-disable-next-line internal-playwright/no-direct-event-dispatch -- no real focus change exists here, see above
    window.dispatchEvent(new FocusEvent(focused ? 'focus' : 'blur'));
  };
};

const openTab = async (context: BrowserContext, options: { droppableChannel?: boolean; source?: OutputData; autoId?: boolean; untilDrawn?: boolean } = {}): Promise<Page> => {
  const page = await context.newPage();

  await page.addInitScript(installFocusSwitch);

  if (options.droppableChannel === true) {
    await page.addInitScript(installDroppableChannel);
  }
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ source, holderId, storeKey, autoId, untilDrawn }) => {
    const holder = document.createElement('div');

    holder.id = holderId;
    holder.setAttribute('data-blok-testid', holderId);
    document.body.appendChild(holder);

    if (localStorage.getItem(storeKey) === null) {
      localStorage.setItem(storeKey, JSON.stringify({ data: source, version: 'v0' }));
    }
    window.tabSaves = 0;

    const idle = window.requestIdleCallback.bind(window);
    const held: IdleRequestCallback[] = [];

    if (untilDrawn) {
      window.requestIdleCallback = (callback) => held.push(callback);
    }

    const editor = new window.Blok({
      holder: holderId,
      ...(autoId ? {} : { documentId: 'e2e-doc' }),
      // A page that loads by itself is inert until ready, so only given data can be edited early.
      ...(untilDrawn ? {
        data: (JSON.parse(localStorage.getItem(storeKey) ?? 'null') as { data: unknown }).data,
        onSave: (data: unknown) => localStorage.setItem(storeKey, JSON.stringify({ data, version: `v-${Date.now()}` })),
      } : {
        persistence: {
          load: async () => JSON.parse(localStorage.getItem(storeKey) ?? 'null') as unknown,
          save: async (data: unknown) => {
            window.tabSaves = (window.tabSaves ?? 0) + 1;
            const version = `v-${Date.now()}-${Math.random().toString(36).slice(2)}`;

            localStorage.setItem(storeKey, JSON.stringify({ data, version }));

            return { version };
          },
        },
      }),
    });

    window.blokInstance = editor;
    window.letReady = async () => {
      window.requestIdleCallback = idle;
      held.splice(0).forEach((callback) => idle(callback));
      await editor.isReady;
    };
    if (!untilDrawn) {
      await editor.isReady;
    }
  }, { source: options.source ?? SOURCE, holderId: HOLDER_ID, storeKey: STORE_KEY, autoId: options.autoId === true, untilDrawn: options.untilDrawn === true });

  return page;
};

const editorIn = (page: Page): Locator => page.getByTestId(HOLDER_ID);

/** The user switches to `page`: it comes to the front with focus, the others lose it. */
const switchTo = async (page: Page, others: Page[]): Promise<void> => {
  for (const other of others) {
    await other.evaluate(() => window.setTabFocus?.(false));
  }
  await page.bringToFront();
  await page.evaluate(() => window.setTabFocus?.(true));
};

const savesIn = (page: Page): Promise<number> => page.evaluate(() => window.tabSaves ?? 0);

const totalSaves = async (pages: Page[]): Promise<number> => {
  const counts = await Promise.all(pages.map(savesIn));

  return counts.reduce((sum, count) => sum + count, 0);
};

/** Waits until no tab has saved for `quietMs`: boot and hand-off saves are over. */
const settleSaves = async (pages: Page[], quietMs = 1200): Promise<number> => {
  let previous = await totalSaves(pages);

  for (;;) {
    await pages[0].waitForTimeout(quietMs);
    const current = await totalSaves(pages);

    if (current === previous) {
      return current;
    }
    previous = current;
  }
};

const storedDocument = (page: Page): Promise<string> =>
  page.evaluate((storeKey) => localStorage.getItem(storeKey) ?? '', STORE_KEY);

const storedBlockCount = (page: Page): Promise<number> => page.evaluate((storeKey) => {
  const stored = JSON.parse(localStorage.getItem(storeKey) ?? 'null') as { data?: { blocks?: unknown[] } } | null;

  return stored?.data?.blocks?.length ?? -1;
}, STORE_KEY);

/** Clicks the first paragraph, puts the caret at its end and types. */
const appendToFirst = async (page: Page, text: string): Promise<void> => {
  await editorIn(page).getByText('first', { exact: false }).first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(text);
};

/** The ids and parents of the tab's saved blocks, in order. */
const savedOrder = (page: Page): Promise<string[]> => page.evaluate(async () => {
  const saved = await window.blokInstance?.save();

  return (saved?.blocks ?? []).map((block) => `${block.id ?? ''}<${block.parent ?? ''}`);
});

/** The saved column widths of the tab's first table. */
const savedColWidths = (page: Page): Promise<unknown> => page.evaluate(async () => {
  const saved = await window.blokInstance?.save();

  return saved?.blocks.find((block) => block.type === 'table')?.data.colWidths;
});

const arrowIn = (page: Page): Locator =>
  editorIn(page).getByRole('button', { name: /^(Expand|Collapse)$/ });

test.describe('tab sync', () => {
  test.describe.configure({ timeout: 45_000 });

  test('a second tab that loaded the same document does not draw its blocks again', async ({ browser }) => {
    const context = await browser.newContext();

    await context.addInitScript(countRemovedBlocks);
    const a = await openTab(context);
    const b = await openTab(context);

    await appendToFirst(a, ' typed in A');
    await expect(editorIn(b).getByText('first typed in A')).toBeVisible();
    expect(await b.evaluate(() => window.removedBlocks)).toBe(0);

    await appendToFirst(b, ' and in B');
    await expect(editorIn(a).getByText('first typed in A and in B')).toBeVisible();
    expect(await savedOrder(b)).toEqual(await savedOrder(a));
  });

  test('an edit in one tab appears in the others', async ({ browser }) => {
    const context = await browser.newContext();
    const a = await openTab(context);
    const b = await openTab(context);
    const c = await openTab(context);

    await appendToFirst(a, ' typed in A');

    await expect(editorIn(b).getByText('first typed in A')).toBeVisible();
    await expect(editorIn(c).getByText('first typed in A')).toBeVisible();

    // A tab opened after the edit can show it straight from the store even if
    // it never joined. Its OWN edit reaching A proves it joined: a tab that
    // counted its boot render as a local edit stays solo and never broadcasts.
    const d = await openTab(context);

    await expect(editorIn(d).getByText('first typed in A')).toBeVisible();
    await appendToFirst(d, ' and D');
    await expect(editorIn(a).getByText('first typed in A and D')).toBeVisible();
    await context.close();
  });

  test('a page that was stored empty syncs under its own id after the first save', async ({ browser }) => {
    const context = await browser.newContext();
    const page = { autoId: true, source: { id: 'empty-doc', title: 'Plan', blocks: [] } };
    const a = await openTab(context, page);

    await editorIn(a).locator('[data-blok-component="paragraph"] [contenteditable="true"]').click();
    await a.keyboard.type('first');
    await expect.poll(() => storedDocument(a)).toContain('first');
    expect(JSON.parse(await storedDocument(a))).toMatchObject({ data: { id: 'empty-doc', title: 'Plan' } });

    const b = await openTab(context, page);

    await appendToFirst(b, ' from B');
    await expect(editorIn(a).getByText('first from B')).toBeVisible();
    await context.close();
  });

  test('an edit made in a second tab before it is ready keeps the text of both tabs', async ({ browser }) => {
    const context = await browser.newContext();

    try {
      const first = await openTab(context);

      await appendToFirst(first, ' one');
      await expect.poll(() => storedDocument(first)).toContain('first one');

      const second = await openTab(context, { untilDrawn: true });

      await expect(editorIn(second).getByText('first one')).toBeVisible();
      await appendToFirst(second, ' two');
      await second.evaluate(() => window.letReady?.());

      await expect.poll(() => storedDocument(second)).toContain('first one two');
      await expect(editorIn(second).getByText('first one two')).toBeVisible();
      await expect(editorIn(first).getByText('first one')).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('three tabs opened together produce no duplicate blocks', async ({ browser }) => {
    const context = await browser.newContext();
    const tabs = await Promise.all([openTab(context), openTab(context), openTab(context)]);

    // Past the join timeout and every boot save: a late duplicate would show by now.
    await tabs[0].waitForTimeout(3500);
    await settleSaves(tabs);

    for (const page of tabs) {
      await expect(editorIn(page).getByText('first', { exact: true })).toHaveCount(1);
      await expect(editorIn(page).getByText('section', { exact: true })).toHaveCount(1);
    }

    // The tabs are linked, not three separate copies: an edit still crosses.
    await appendToFirst(tabs[2], '!');
    for (const page of tabs) {
      await expect(editorIn(page).getByText('first!', { exact: true })).toHaveCount(1);
    }
    await settleSaves(tabs);
    expect(await storedBlockCount(tabs[0])).toBe(SOURCE.blocks.length);
    await context.close();
  });

  test('only one tab saves an edit', async ({ browser }) => {
    const context = await browser.newContext();
    const a = await openTab(context);
    const b = await openTab(context);
    const tabs = [a, b];
    const before = await settleSaves(tabs);

    await appendToFirst(b, '!');

    await expect.poll(() => totalSaves(tabs)).toBe(before + 1);
    // Several batch windows (400 ms each) later there is still exactly one save.
    await a.waitForTimeout(1500);
    expect(await totalSaves(tabs)).toBe(before + 1);
    expect(await storedDocument(a)).toContain('first!');
    await context.close();
  });

  test('closing the leader keeps saving from another tab', async ({ browser }) => {
    const context = await browser.newContext();
    const a = await openTab(context);
    const b = await openTab(context);

    await a.close();
    // B saves once on promotion; wait that out so it cannot pass for the edit's save.
    const before = await settleSaves([b]);

    await appendToFirst(b, '?');

    await expect.poll(() => savesIn(b)).toBe(before + 1);
    expect(await storedDocument(b)).toContain('first?');
    await context.close();
  });

  test('a follower closed right after typing loses nothing', async ({ browser }) => {
    const context = await browser.newContext();
    const a = await openTab(context);
    const b = await openTab(context);

    await appendToFirst(b, ' last words');
    // A real tab close: pagehide must flush what B still buffered.
    await b.close({ runBeforeUnload: true });

    await expect(editorIn(a).getByText('first last words')).toBeVisible();
    await expect.poll(() => storedDocument(a)).toContain('last words');
    await context.close();
  });

  // Headless Chromium never restores from the back/forward cache here, even a
  // plain fixture page with Playwright's --disable-back-forward-cache removed
  // (probed: marker gone after goBack). So this drives what the restore
  // triggers instead: B misses every message, then its page turns visible.
  test('a tab back from the back/forward cache catches up', async ({ browser }) => {
    const context = await browser.newContext();
    const a = await openTab(context);
    const b = await openTab(context, { droppableChannel: true });

    // B has joined: a live edit reaches it.
    await appendToFirst(a, ' and');
    await expect(editorIn(b).getByText('first and')).toBeVisible();

    await b.evaluate(() => {
      window.dropTabMessages = true;
    });
    await appendToFirst(a, ' while away');
    await expect(editorIn(a).getByText('first and while away')).toBeVisible();
    // B really missed it: nothing reached it while away.
    await b.waitForTimeout(1000);
    await expect(editorIn(b).getByText('first and while away')).toHaveCount(0);

    await b.evaluate(() => {
      window.dropTabMessages = false;
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await expect(editorIn(b).getByText('first and while away')).toBeVisible();
    await context.close();
  });

  test('collapsing a toggle in one tab collapses it in the others', async ({ browser }) => {
    const context = await browser.newContext();
    const a = await openTab(context);
    const b = await openTab(context);

    // Collapsed by default in every tab, followers included.
    await expect(arrowIn(a)).toHaveAttribute('aria-expanded', 'false');
    await expect(arrowIn(b)).toHaveAttribute('aria-expanded', 'false');

    await arrowIn(a).click();
    await expect(arrowIn(b)).toHaveAttribute('aria-expanded', 'true');
    await expect(editorIn(b).getByText('inside')).toBeVisible();

    await arrowIn(b).click();
    await expect(arrowIn(a)).toHaveAttribute('aria-expanded', 'false');
    await expect(editorIn(a).getByText('inside')).toBeHidden();
    await context.close();
  });

  test('a table column resized in one tab has the same width in the other', async ({ browser }) => {
    const context = await browser.newContext();
    const source: OutputData = {
      blocks: [{ id: 'tb', type: 'table', data: { withHeadings: false, content: [['A', 'B'], ['C', 'D']] } }],
    };
    const a = await openTab(context, { source });
    const b = await openTab(context, { source });
    const before = await savedColWidths(a);

    // Pointer drag of the first column's resize handle; it has no test id.
    const handle = editorIn(a).locator('[data-blok-table-resize]').first();
    const box = await handle.boundingBox();

    if (box === null) {
      throw new Error('no resize handle');
    }
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    await a.mouse.move(x, y);
    await a.mouse.down();
    await a.mouse.move(x + 100, y, { steps: 5 });
    await a.mouse.up();

    // The resize really happened in A, so equal widths below are not two untouched tables.
    await expect.poll(() => savedColWidths(a)).not.toEqual(before);
    const resized = await savedColWidths(a);

    expect(Array.isArray(resized)).toBe(true);
    await expect.poll(() => savedColWidths(b)).toEqual(resized);
    await context.close();
  });

  test('a block dragged in one tab lands at the same place in the other', async ({ browser }) => {
    const context = await browser.newContext();
    const source: OutputData = {
      blocks: [
        { id: 'b1', type: 'paragraph', data: { text: 'one' } },
        { id: 'b2', type: 'paragraph', data: { text: 'two' } },
        { id: 'b3', type: 'paragraph', data: { text: 'three' } },
      ],
    };
    const a = await openTab(context, { source });
    const b = await openTab(context, { source });
    const blockIn = (page: Page, text: string): Locator =>
      editorIn(page).getByTestId('block-wrapper').filter({ hasText: text });

    await blockIn(a, 'one').hover();
    const handle = a.getByTestId('settings-toggler');

    await expect(handle).toBeVisible();
    const from = await handle.boundingBox();
    const to = await blockIn(a, 'three').boundingBox();

    if (from === null || to === null) {
      throw new Error('no drag handle or target');
    }
    await a.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await a.mouse.down();
    await a.mouse.move(to.x + to.width / 2, to.y + to.height - 1, { steps: 15 });
    await a.mouse.up();

    // The drop really moved the block in A, so a match below is not two untouched documents.
    await expect(editorIn(a).getByTestId('block-wrapper')).toHaveText(['two', 'three', 'one']);
    await expect.poll(() => savedOrder(b)).toEqual(await savedOrder(a));
    await expect(editorIn(b).getByTestId('block-wrapper')).toHaveText(['two', 'three', 'one']);
    await context.close();
  });
  test('the tab the user switches to saves its own edits', async ({ browser }) => {
    const context = await browser.newContext();
    const a = await openTab(context);
    const b = await openTab(context);
    const tabs = [a, b];

    await settleSaves(tabs);
    await switchTo(b, [a]);
    // Settle delay plus the hand-over; nothing is unsaved, so no save runs.
    await b.waitForTimeout(1000);
    const aBefore = await savesIn(a);
    const bBefore = await savesIn(b);

    await appendToFirst(b, ' in B');

    await expect.poll(() => savesIn(b)).toBe(bBefore + 1);
    await b.waitForTimeout(1500);
    expect(await savesIn(a)).toBe(aBefore);
    expect(await savesIn(b)).toBe(bBefore + 1);
    expect(await storedDocument(b)).toContain('first in B');

    await switchTo(a, [b]);
    await a.waitForTimeout(1000);
    await appendToFirst(a, ' then A');

    await expect.poll(() => savesIn(a)).toBe(aBefore + 1);
    await a.waitForTimeout(1500);
    expect(await savesIn(b)).toBe(bBefore + 1);
    expect(await storedDocument(a)).toContain('first in B then A');
    await context.close();
  });

  test('a focused tab takes over from a saving tab that hears nothing', async ({ browser }) => {
    const context = await browser.newContext();
    const a = await openTab(context, { droppableChannel: true });
    const b = await openTab(context);
    const tabs = [a, b];

    await settleSaves(tabs);
    // A is frozen as far as messages go: it never answers the claim.
    await a.evaluate(() => {
      window.dropTabMessages = true;
    });
    await switchTo(b, [a]);
    // Settle delay plus the 4 s claim timeout, then the steal.
    await b.waitForTimeout(5000);
    const aBefore = await savesIn(a);
    const bBefore = await savesIn(b);

    // A lost its lock, so its edit goes to B, which saves it; A does not.
    await appendToFirst(a, ' from A');
    await expect(editorIn(b).getByText('first from A')).toBeVisible();
    await expect.poll(() => savesIn(b)).toBeGreaterThan(bBefore);
    await a.waitForTimeout(1500);
    expect(await savesIn(a)).toBe(aBefore);
    expect(await storedDocument(b)).toContain('first from A');
    await context.close();
  });
});
