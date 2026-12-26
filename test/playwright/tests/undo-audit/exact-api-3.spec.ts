import { test as isolatedTest, type Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import {
  expectExactUndoE2E, mountExact, pause, snapshotExact, UNDO, REDO, type ExactSnapshot,
} from '../helpers/undo-exactness';
import { gotoCollabPage, mountCollabEditor, seedDocument, savedBlocks } from '../helpers/collab';
import { SOLID_COMMIT_APPS } from '../helpers/solid-undo-app';
import { SVELTE_COMMIT_APP } from '../helpers/svelte-undo-app';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * API part 3 in Chromium: repros of the jsdom reds in
 * test/unit/undo-audit/exact-api-3.test.ts, plus the scenarios that need a
 * real browser (typing, tab sync, collaboration, framework adapters).
 */

type Block = Record<string, unknown>;
type Api = Record<string, (...args: unknown[]) => unknown>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');
const TOP = [P('c1', 'first'), P('c2', 'second'), OUT];

const expectSame = (actual: ExactSnapshot, expected: ExactSnapshot, when: string): void => {
  expect(actual.saved, `${when}: saved`).toEqual(expected.saved);
  expect(actual.model, `${when}: model`).toEqual(expected.model);
  expect(actual.dom, `${when}: dom`).toEqual(expected.dom);
};

const apiUndo = async (page: Page): Promise<void> => {
  await page.evaluate(() => window.blokInstance?.history.undo());
  await pause(page, 300);
};
const canUndo = (page: Page): Promise<boolean | undefined> => page.evaluate(() => window.blokInstance?.history.canUndo());
const canRedo = (page: Page): Promise<boolean | undefined> => page.evaluate(() => window.blokInstance?.history.canRedo());

test.describe('API part 3: undo restores the exact document (Chromium)', () => {
  test('API-71 a batch that fails midway is rolled back and leaves no redo', async ({ page }) => {
    await mountExact(page, TOP as never);
    await page.evaluate(async () => {
      await (window.blokInstance?.blocks as unknown as Api).update('c2', { text: 'human' });
    });
    await pause(page);
    const edited = await snapshotExact(page);
    const result = await page.evaluate(async () => {
      const blok = window.blokInstance as unknown as {
        module: { blockManager: { update: (...a: unknown[]) => Promise<unknown> }; yjsManager: { toJSON: () => Array<{ id?: string }> } };
        agent: { begin: (o: unknown) => { execute: (b: unknown) => Promise<{ ok: boolean }>; end: () => void } };
      };
      const manager = blok.module.blockManager;
      const original = manager.update;
      const seen = { inserted: false };

      // Fault injection: the second command fails after the first one really wrote.
      manager.update = async () => {
        seen.inserted = blok.module.yjsManager.toJSON().some(block => block.id === 'n1');
        throw new Error('The fixture refuses this write.');
      };
      const turn = blok.agent.begin({ agent: { id: 'bot', name: 'Bot' } });
      const out = await turn.execute({ commands: [
        { name: 'block.insert', args: { id: 'n1', type: 'paragraph', position: 'end', data: { text: 'agent n1' } } },
        { name: 'block.update', args: { id: 'c1', data: { text: 'Refused' } } },
      ] });

      turn.end();
      manager.update = original;

      return { ok: out.ok, inserted: seen.inserted };
    });

    await pause(page);
    expect(result).toEqual({ ok: false, inserted: true });
    expectSame(await snapshotExact(page), edited, 'after the failed batch');
    expect(await canRedo(page), 'the rolled-back batch is left as a redo step').toBe(false);
  });

  test('API-90 useBlocks.remove of a tab, then undo, shows the same tab again (tab)', async ({ page }) => {
    await mountExact(page, [
      { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
      { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['c1', 'c2'] },
      P('c1', 'first', 'box'),
      P('c2', 'second', 'box'),
      { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
      P('y', 'beta body', 'tab2'),
      OUT,
    ] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      // What useBlocks.remove does (blocks-api.ts remove): deepest-first deletes in one transact.
      await page.evaluate(() => {
        const blocks = window.blokInstance?.blocks as unknown as Api;
        const ids = ['c2', 'c1', 'box'];

        (blocks.transact as (fn: () => void) => void)(() => {
          for (const id of ids) {
            const index = blocks.getBlockIndex(id) as number | undefined;

            if (index !== undefined) {
              void blocks.delete(index, false);
            }
          }
        });
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).not.toContain('"box"');
  });

  const LIST = (withDepth: boolean): Block[] => [
    { id: 'box', type: 'list', data: { text: 'item', style: 'unordered' }, content: ['c1', 'c2'] },
    { id: 'c1', type: 'list', parent: 'box', data: { text: 'first', style: 'unordered', ...(withDepth ? { depth: 1 } : {}) } },
    { id: 'c2', type: 'list', parent: 'box', data: { text: 'second', style: 'unordered', ...(withDepth ? { depth: 1 } : {}) } },
    OUT,
  ];

  for (const withDepth of [true, false]) {
    test(`API-91 useBlocks.unnest of a nested list item (list-nested${withDepth ? '' : ', loaded without depth'})`, async ({ page }) => {
      await mountExact(page, LIST(withDepth) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        // What useBlocks.unnest does (blocks-api.ts unnest).
        await page.evaluate(() => {
          (window.blokInstance?.blocks as unknown as Api).moveTo('c1', { parentId: null, position: { after: 'box' } });
        });
      }, { via: 'api' });

      expect(JSON.stringify(after.saved)).toContain('first');
    });
  }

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

  test('API-87 core path: a block dispatchChange from a timer right after an API update undoes alone', async ({ page }) => {
    await mountExact(page, TOP as never);
    await page.evaluate(() => {
      const tool = class Card {
        public static get toolbox(): { title: string; icon: string } {
          return { title: 'Card', icon: '' };
        }

        private data: { count: number };
        private readonly block: { dispatchChange: () => void };

        public constructor({ data, block }: { data: { count?: number }; block: { id: string; dispatchChange: () => void } }) {
          this.data = { count: data.count ?? 0 };
          this.block = block;
          (window as unknown as { __cards: Record<string, Card> }).__cards ??= {};
          (window as unknown as { __cards: Record<string, Card> }).__cards[block.id] = this;
        }

        public render(): HTMLElement {
          const el = document.createElement('div');

          el.textContent = `count ${this.data.count}`;

          return el;
        }

        /** What an adapter's commit() does: new data, then dispatchChange once. */
        public bump(): void {
          this.data = { count: this.data.count + 1 };
          this.block.dispatchChange();
        }

        public save(): { count: number } {
          return this.data;
        }
      };

      (window as unknown as { __cardTool: unknown }).__cardTool = tool;
    });
    // Remount with the card tool registered.
    await page.evaluate(async () => {
      await window.blokInstance?.destroy?.();
      const holder = document.getElementById('blok');

      holder?.replaceChildren();
      const blok = new window.Blok({
        holder: 'blok',
        tools: { card: (window as unknown as { __cardTool: never }).__cardTool },
        data: { blocks: [
          { id: 'c1', type: 'paragraph', data: { text: 'first' } },
          { id: 'k1', type: 'card', data: { count: 0 } },
          { id: 'out', type: 'paragraph', data: { text: 'outside' } },
        ] },
      });

      window.blokInstance = blok;
      await blok.isReady;
    });
    await pause(page);
    await page.evaluate(async () => {
      await (window.blokInstance?.blocks as unknown as Api).update('c1', { text: 'api edit' });
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))));
    const updated = await snapshotExact(page);

    await page.evaluate(() => new Promise<void>((resolve) => {
      window.setTimeout(() => {
        (window as unknown as { __cards: Record<string, { bump: () => void }> }).__cards.k1.bump();
        resolve();
      }, 50);
    }));
    await pause(page);
    const committed = await snapshotExact(page);

    expect(JSON.stringify(committed.saved)).toContain('"count":1');
    await apiUndo(page);
    expectSame(await snapshotExact(page), updated, 'one undo takes back only the change');
  });

  test('API-98 Cmd+Z with focus on the body goes to the editor used last, and leaves the other alone', async ({ page }) => {
    await mountExact(page, TOP as never);
    const texts = await page.evaluate(async () => {
      const second = document.createElement('div');

      second.id = 'blok-b';
      second.setAttribute('data-blok-testid', 'blok-b');
      document.body.appendChild(second);
      const b = new window.Blok({ holder: 'blok-b', data: { blocks: [{ id: 'c1', type: 'paragraph', data: { text: 'first' } }] } });

      await b.isReady;
      (window as unknown as { __b: unknown }).__b = b;
      await (window.blokInstance?.blocks as unknown as Api).update('c1', { text: 'A edit' });
      await (b.blocks as unknown as Api).update('c1', { text: 'B edit' });

      return null;
    });

    expect(texts).toBeNull();
    await pause(page);
    await page.getByTestId('blok-b').getByText('B edit', { exact: true }).click();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press(UNDO);
    await pause(page, 300);
    const result = await page.evaluate(async () => {
      const a = await window.blokInstance?.save();
      const b = await (window as unknown as { __b: { save: () => Promise<{ blocks: Array<{ data: { text: unknown } }> }> } }).__b.save();

      return { a: JSON.stringify(a?.blocks[0].data.text), b: JSON.stringify(b.blocks[0].data.text) };
    });

    expect(result).toEqual({ a: JSON.stringify([{ text: 'A edit' }]), b: JSON.stringify([{ text: 'first' }]) });
  });

  test('API-99 a new editor on the holder of one destroyed mid-typing: typing saved, history fenced', async ({ page }) => {
    await mountExact(page, TOP as never);
    await page.evaluate(async () => {
      await window.blokInstance?.destroy?.();
      document.getElementById('blok')?.replaceChildren();
      (window as unknown as { __saves: unknown[] }).__saves = [];
      const blok = new window.Blok({
        holder: 'blok',
        data: { blocks: [{ id: 'c1', type: 'paragraph', data: { text: 'first' } }, { id: 'out', type: 'paragraph', data: { text: 'outside' } }] },
        onSave: (data: unknown) => {
          (window as unknown as { __saves: unknown[] }).__saves.push(data);
        },
      });

      window.blokInstance = blok;
      await blok.isReady;
    });
    await pause(page);
    await page.getByText('first', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' typed');
    // No pause: destroy inside the write-buffer window.
    const last = await page.evaluate(async () => {
      await window.blokInstance?.destroy?.();
      const saves = (window as unknown as { __saves: Array<{ blocks: unknown[] }> }).__saves;

      return saves.at(-1) ?? null;
    });

    expect(JSON.stringify(last)).toContain('first typed');
    await page.evaluate(async (data) => {
      document.getElementById('blok')?.replaceChildren();
      const blok = new window.Blok({ holder: 'blok', data: data as never });

      window.blokInstance = blok;
      await blok.isReady;
    }, last);
    await pause(page);
    expect(await canUndo(page)).toBe(false);
    const before = await snapshotExact(page);

    await page.keyboard.press(UNDO);
    await pause(page, 300);
    expectSame(await snapshotExact(page), before, 'undo in the new editor');
    expect(JSON.stringify(before.saved)).toContain('first typed');
  });
});

/* ---------------- framework adapters (real React / Vue / Svelte / Solid / Angular in Chromium) ---------------- */

const IMPORT_MAP = JSON.stringify({
  imports: {
    react: '/test/playwright/fixtures/vendor/react.mjs',
    vue: '/test/playwright/fixtures/vendor/vue.mjs',
    '@bloklabs/core': '/dist/blok.mjs?_v=1',
    '@bloklabs/core/adapters': '/dist/adapters.mjs?_v=1',
    '@bloklabs/core/view': '/dist/view.mjs?_v=1',
    '@bloklabs/core/locales': '/dist/locales.mjs?_v=1',
    'react-dom': '/test/playwright/fixtures/vendor/react-dom.mjs',
    'react-dom/client': '/test/playwright/fixtures/vendor/react-dom-client.mjs',
    'react/jsx-runtime': '/test/playwright/fixtures/vendor/react-jsx-runtime.mjs',
  },
});

const REACT_APP = `
import { createRoot } from 'react-dom/client';
import { jsx, jsxs } from 'react/jsx-runtime';
import { useEffect } from 'react';
import { useBlok, BlokContent, createReactBlock } from '/packages/react/dist/index.mjs?_v=1';
const { Paragraph } = await import('/dist/tools.mjs?_v=1');
window.__ready = false;
function Counter({ data, commit }) {
  return jsxs('div', { children: [
    jsx('span', { children: 'count ' + String(data.count) }),
    jsx('button', { 'data-blok-testid': 'inc', onClick: () => commit({ count: data.count + 1 }), children: '+1' }),
  ] });
}
const Card = createReactBlock({ type: 'card', propSchema: { count: { default: 0 } }, component: Counter });
const DATA = { blocks: [
  { id: 'c1', type: 'paragraph', data: { text: 'first' } },
  { id: 'k1', type: 'card', data: { count: 0 } },
  { id: 'out', type: 'paragraph', data: { text: 'outside' } },
] };
function App() {
  const editor = useBlok({ tools: { paragraph: { class: Paragraph }, card: Card }, data: DATA });
  useEffect(() => {
    if (!editor) return;
    window.blokInstance = editor;
    editor.isReady.then(() => { window.__ready = true; });
  }, [editor]);
  return jsx(BlokContent, { editor, id: 'blok' });
}
createRoot(document.getElementById('root')).render(jsx(App, {}));
`;

const VUE_APP = `
import { createApp, h } from 'vue';
import { BlokEditor, createVueBlock } from '/packages/vue/dist/index.mjs?_v=1';
const { Paragraph } = await import('/dist/tools.mjs?_v=1');
window.__ready = false;
const Card = createVueBlock({
  type: 'card',
  propSchema: { count: { default: 0 } },
  setup: (ctx) => () => h('div', [
    h('span', 'count ' + String(ctx.data.value.count)),
    h('button', { 'data-blok-testid': 'inc', onClick: () => ctx.commit({ count: ctx.data.value.count + 1 }) }, '+1'),
  ]),
});
const DATA = { blocks: [
  { id: 'c1', type: 'paragraph', data: { text: 'first' } },
  { id: 'k1', type: 'card', data: { count: 0 } },
  { id: 'out', type: 'paragraph', data: { text: 'outside' } },
] };
createApp({
  setup() {
    return () => h(BlokEditor, {
      id: 'blok',
      tools: { paragraph: { class: Paragraph }, card: { class: Card } },
      data: DATA,
      onReady: (ed) => { window.blokInstance = ed; window.__ready = true; },
    });
  },
}).mount('#root');
`;

const adapterPage = (app: string): string => `<!DOCTYPE html><html><head><meta charset="utf-8"><script type="importmap">${IMPORT_MAP}</script></head>
<body><div id="root"></div><script type="module">${app}</script></body></html>`;

const APPS = { react: REACT_APP, vue: VUE_APP, svelte: SVELTE_COMMIT_APP, ...SOLID_COMMIT_APPS };

const openAdapter = async (page: Page, kind: keyof typeof APPS): Promise<void> => {
  const url = `http://localhost:4444/test/playwright/fixtures/__api3-${kind}.html`;

  await page.route(`${url}*`, route => route.fulfill({ contentType: 'text/html', body: adapterPage(APPS[kind]) }));
  await page.goto(url);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await pause(page);
};

const ANGULAR_URL = 'http://localhost:4444/test/playwright/fixtures/angular-test.html';

const openAngular = async (page: Page): Promise<void> => {
  await page.goto(ANGULAR_URL);
  await expect(page.getByTestId('status')).toHaveText('ready');
  await page.evaluate(() => {
    const host = document.getElementById('editor-host');

    // snapshotExact reads holders under #blok.
    if (host !== null) {
      host.id = 'blok';
    }
    window.blokInstance = (globalThis as unknown as { __blokEditor: typeof window.blokInstance }).__blokEditor;
  });
  await pause(page);
};

isolatedTest.describe('API part 3: framework adapter commits (Chromium)', () => {
  isolatedTest.describe.configure({ timeout: 45_000 });

  isolatedTest.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const [id, kind] of [['API-87', 'react'], ['API-88', 'vue'], ['API-88b', 'svelte'], ['API-88c', 'solid'], ['API-88d', 'solid1']] as const) {
    isolatedTest(`${id} a ${kind} block's commit from a click is one exact step`, async ({ page }) => {
      await openAdapter(page, kind);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.getByTestId('inc').click();
      }, { via: 'api' });

      expect(JSON.stringify(after.saved)).toContain('"count":1');
    });

    isolatedTest(`${id} a ${kind} commit from a timer right after an API update undoes alone`, async ({ page }) => {
      await openAdapter(page, kind);
      await page.evaluate(async () => {
        await (window.blokInstance?.blocks as unknown as Api).update('c1', { text: 'api edit' });
      });
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))));
      const updated = await snapshotExact(page);

      await page.evaluate(() => new Promise<void>((resolve) => {
        window.setTimeout(() => {
          document.querySelector<HTMLElement>('[data-blok-testid="inc"]')?.click();
          resolve();
        }, 50);
      }));
      await pause(page);
      const committed = await snapshotExact(page);

      expect(JSON.stringify(committed.saved)).toContain('"count":1');
      await apiUndo(page);
      expectSame(await snapshotExact(page), updated, 'one undo takes back only the commit');
    });
  }

  isolatedTest('API-89 an Angular block\'s commit from a click is one exact step', async ({ page }) => {
    await openAngular(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.getByTestId('counter-inc').click();
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).toContain('"count":1');
  });

  isolatedTest('API-89 an Angular commit from a timer right after an API update undoes alone', async ({ page }) => {
    await openAngular(page);
    const before = await snapshotExact(page);

    await page.evaluate(async () => {
      await (window.blokInstance?.blocks as unknown as Api).update('block1', { text: 'api edit' });
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))));
    const updated = await snapshotExact(page);

    expect(updated).not.toEqual(before);
    await page.evaluate(() => new Promise<void>((resolve) => {
      window.setTimeout(() => {
        document.querySelector<HTMLElement>('[data-blok-testid="counter-inc"]')?.click();
        resolve();
      }, 50);
    }));
    await pause(page);
    const committed = await snapshotExact(page);

    expect(JSON.stringify(committed.saved)).toContain('"count":1');
    await apiUndo(page);
    expectSame(await snapshotExact(page), updated, 'one undo takes back only the commit');
  });

  /* ---------------- tab sync ---------------- */

  const docId = (): string => `api3-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  isolatedTest('API-85 another tab\'s edit arrives; Cmd+Z in this tab undoes only its own edit', async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    const documentId = docId();

    await mountExact(a, TOP as never, { documentId });
    await mountExact(b, TOP as never, { documentId });
    await pause(a);
    const a0 = await snapshotExact(a);

    await a.bringToFront();
    await a.getByText('first', { exact: true }).click();
    await a.keyboard.press('End');
    await a.keyboard.type(' A');
    await pause(a);
    await b.bringToFront();
    await b.getByText('second', { exact: true }).click();
    await b.keyboard.press('End');
    await b.keyboard.type(' B');
    await pause(b);
    await pause(a);
    const merged = await snapshotExact(a);

    expect(JSON.stringify(merged.saved)).toContain('second B');
    expect(JSON.stringify(merged.saved)).toContain('first A');
    await a.bringToFront();
    await a.getByText('outside', { exact: true }).click();
    await a.keyboard.press(UNDO);
    await pause(a);
    const undone = await snapshotExact(a);
    // Expected: the merged document with c1 as it was before A's edit, in every layer.
    const swapC1 = (list: unknown, from: unknown): unknown => (list as Array<{ id?: string }>)
      .map(entry => (entry.id === 'c1' ? (from as Array<{ id?: string }>).find(x => x.id === 'c1') : entry));
    const merged0 = merged as { saved: unknown; model: { blocks: unknown; page: unknown }; dom: unknown };
    const base = a0 as { saved: unknown; model: { blocks: unknown; page: unknown }; dom: unknown };
    const expected: ExactSnapshot = {
      saved: swapC1(merged0.saved, base.saved),
      model: { blocks: swapC1(merged0.model.blocks, base.model.blocks), page: merged0.model.page },
      dom: swapC1(merged0.dom, base.dom),
    };

    expectSame(undone, expected, 'A after undo');
    await pause(b);
    const bView = await snapshotExact(b);

    expect(bView.saved, 'B mirrors A after the undo').toEqual(undone.saved);
    expect(bView.model, 'B mirrors A after the undo (model)').toEqual(undone.model);
    await a.keyboard.press(REDO);
    await pause(a);
    expectSame(await snapshotExact(a), merged, 'redo in A');
  });

  isolatedTest('API-86 a tab that adopts the leader\'s state starts with empty history', async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    const documentId = docId();

    await mountExact(a, TOP as never, { documentId });
    await a.evaluate(async () => {
      await (window.blokInstance?.blocks as unknown as Api).update('c1', { text: 'leader edit' });
    });
    await pause(a);
    await mountExact(b, TOP as never, { documentId });
    await pause(b);
    const adopted = await snapshotExact(b);

    expect(JSON.stringify(adopted.saved)).toContain('leader edit');
    expect(await canUndo(b)).toBe(false);
    await apiUndo(b);
    expectSame(await snapshotExact(b), adopted, 'undo in the follower');
  });

  /* ---------------- collaboration (BroadcastChannel relay) ---------------- */

  const room = (): string => `api3-room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  const useAsBlok = async (page: Page, name: string): Promise<void> => {
    await page.evaluate((n) => {
      window.blokInstance = (window as unknown as { __collabEditors: Record<string, typeof window.blokInstance> }).__collabEditors[n];
    }, name);
  };

  isolatedTest('API-83 an editor that seeds an empty room, and one that joins it, start with nothing to undo', async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    const doc = room();

    await gotoCollabPage(a);
    await mountCollabEditor(a, { doc, name: 'blok', seedsEmptyRoom: true });
    await useAsBlok(a, 'blok');
    await pause(a);
    const seeded = await snapshotExact(a);

    expect(await canUndo(a)).toBe(false);
    await apiUndo(a);
    expectSame(await snapshotExact(a), seeded, 'undo after the seed');
    await gotoCollabPage(b);
    await mountCollabEditor(b, { doc, name: 'beta', seedsEmptyRoom: false });
    await pause(b);
    expect(await b.evaluate(() => (window as unknown as { __collabEditors: Record<string, { history: { canUndo: () => boolean } }> }).__collabEditors.beta.history.canUndo())).toBe(false);
  });

  isolatedTest('API-79 a peer edit inside the local capture window: one undo removes both local parts, keeps the peer\'s', async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    const doc = room();

    await gotoCollabPage(a);
    await mountCollabEditor(a, { doc, name: 'blok', seedsEmptyRoom: true });
    await seedDocument(a, 'blok', [{ id: 'p', data: { text: 'hello' } }]);
    await a.evaluate(async () => {
      const editor = (window as unknown as { __collabEditors: Record<string, NonNullable<typeof window.blokInstance>> }).__collabEditors.blok;
      const all = (await editor.save()).blocks;
      const stray = all.find(block => block.id !== 'p');

      if (stray?.id !== undefined) {
        await editor.blocks.delete(editor.blocks.getBlockIndex(stray.id));
      }
    });
    await gotoCollabPage(b);
    await mountCollabEditor(b, { doc, name: 'beta', seedsEmptyRoom: false });
    await expect.poll(async () => (await savedBlocks(b, 'beta')).map(x => x.text).join('|')).toBe('hello');
    await a.evaluate(() => (window as unknown as { __collabEditors: Record<string, { history: { clear: () => void } }> }).__collabEditors.blok.history.clear());
    await b.evaluate(() => (window as unknown as { __collabEditors: Record<string, { history: { clear: () => void } }> }).__collabEditors.beta.history.clear());
    await useAsBlok(a, 'blok');
    await pause(a);
    const before = await snapshotExact(a);

    await b.getByTestId('beta').locator('[data-blok-id="p"] [contenteditable="true"]').first().click();
    await b.keyboard.press('Home');
    await a.bringToFront();
    await a.getByTestId('blok').locator('[data-blok-id="p"] [contenteditable="true"]').first().click();
    await a.keyboard.press('End');
    await a.keyboard.type('aa');
    await b.keyboard.type('X');
    await expect(a.getByTestId('blok').locator('[data-blok-id="p"] [contenteditable="true"]').first()).toHaveText('Xhelloaa');
    await a.keyboard.type('bb');
    await pause(a);
    const merged = await snapshotExact(a);

    expect(JSON.stringify(merged.saved)).toContain('Xhelloaabb');
    await a.keyboard.press(UNDO);
    await pause(a);
    // Expected: the document before, plus the peer's "X" in front.
    const expected = JSON.parse(JSON.stringify(before).replaceAll('"hello"', '"Xhello"')) as ExactSnapshot;

    expectSame(await snapshotExact(a), expected, 'undo');
    expect(await canUndo(a)).toBe(false);
    await a.keyboard.press(REDO);
    await pause(a);
    expectSame(await snapshotExact(a), merged, 'redo');
  });
});
