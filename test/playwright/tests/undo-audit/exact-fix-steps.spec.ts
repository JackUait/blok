import { test as isolatedTest, type Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import {
  expectExactUndoE2E, mountExact, pause, snapshotExact, type ExactSnapshot,
} from '../helpers/undo-exactness';
import { SOLID_COMMIT_APPS } from '../helpers/solid-undo-app';
import { SVELTE_COMMIT_APP } from '../helpers/svelte-undo-app';

/**
 * Step boundaries in Chromium for host writes that skipped the gesture start:
 * clear, marks, a block's own change from a timer (core and framework
 * adapters), an async update inside an untracked scope, and an agent batch
 * that was rolled back. Unit twin: test/unit/undo-audit/exact-fix-steps.test.ts.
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
const canRedo = (page: Page): Promise<boolean | undefined> => page.evaluate(() => window.blokInstance?.history.canRedo());

const savedTextOf = (page: Page, id: string): Promise<string> => page.evaluate(async (blockId) => {
  const saved = await window.blokInstance?.save();
  const text: unknown = saved?.blocks.find(block => block.id === blockId)?.data.text;

  return Array.isArray(text) ? text.map(seg => String((seg as { text?: string }).text ?? '')).join('') : String(text);
}, id);

test.describe('undo step boundaries for host writes (Chromium)', () => {
  test('CORE-36 clear right after an update is its own undo step (browser)', async ({ page }) => {
    await mountExact(page, [P('a', 'a'), P('out', 'out')] as never);
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.update('a', { text: 'edited' });
    });
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.clear();
    });
    await pause(page);
    await apiUndo(page);

    expect(await page.evaluate(async () => JSON.stringify((await window.blokInstance?.save())?.blocks))).toContain('edited');
  });

  test('API-37 clear right after an update undoes only the clear (Chromium)', async ({ page }) => {
    await mountExact(page, TOP as never);
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.update('c1', { text: 'edited' });
      // A new task: writes in one task are one step by design.
      await new Promise(r => setTimeout(r, 0));
      await window.blokInstance?.blocks.clear();
    });
    await pause(page);
    await apiUndo(page);

    expect(await savedTextOf(page, 'c1'), 'one undo also reverted the update before the clear').toBe('edited');
  });

  test('API-57 marks.apply right after an update undoes only the mark (Chromium)', async ({ page }) => {
    await mountExact(page, TOP as never);
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.update('c2', { text: 'changed' });
      await new Promise(r => setTimeout(r, 0));
      const editable = document.querySelector('[data-blok-id="c1"] [contenteditable="true"]');
      const range = document.createRange();

      range.setStart(editable?.firstChild ?? document.body, 0);
      range.setEnd(editable?.firstChild ?? document.body, 3);
      (window.blokInstance as unknown as { marks: { apply: (s: { tag: string }, st: undefined, r: Range) => void } }).marks.apply({ tag: 'b' }, undefined, range);
    });
    await pause(page);
    await apiUndo(page);

    expect(await savedTextOf(page, 'c2'), 'one undo also reverted the update before the mark').toBe('changed');
  });

  test('CORE-71 transactWithoutCapture around update is not an undo step, in Chromium (top)', async ({ page }) => {
    await mountExact(page, [P('a', 'Alpha'), P('b', 'Beta'), P('out', 'outside')] as never);

    await page.evaluate(() => {
      const blocks = window.blokInstance?.blocks as unknown as {
        transactWithoutCapture: (fn: () => void) => void;
        update: (id: string, data: unknown) => Promise<unknown>;
      };

      blocks.transactWithoutCapture(() => {
        void blocks.update('a', { text: 'fix' });
      });
    });
    await pause(page);

    expect(await savedTextOf(page, 'a')).toBe('fix');
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'an untracked repair became an undo step').toBe(false);
  });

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
});
