import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, mountExact, pause, snapshotExact, type ExactSnapshot } from '../helpers/undo-exactness';

/**
 * Undo exactness in Chromium, CORE part 3: real gestures (Enter split, list
 * Backspace merge, paste, typing) and the browser runs of the jsdom reds in
 * test/unit/undo-audit/exact-core-3.test.ts.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const withParent = (blocks: Saved[], parent: string): Saved[] =>
  blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));
const topIds = (blocks: Saved[]): string[] => blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');

const CONTAINERS: Record<string, (kids: Saved[]) => Saved[]> = {
  top: kids => [...kids, P('out', 'outside')],
  toggle: kids => [
    { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  callout: kids => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  'header-toggle': kids => [
    { id: 'box', type: 'header', data: { text: 'Section', level: 2, isToggleable: true, isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  column: kids => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    P('out', 'outside'),
  ],
  tab: kids => [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
    { id: 'box', type: 'tab', data: { title: 'Alpha tab' }, parent: 'tabs', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'tab2', type: 'tab', data: { title: 'Beta tab' }, parent: 'tabs', content: ['y'] },
    P('y', 'beta body', 'tab2'),
    P('out', 'outside'),
  ],
  'table-cell': kids => {
    const others = [P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl')];
    const content = [
      [{ blocks: topIds(kids), id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
      [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
    ];

    return [
      P('before', 'before'),
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, withHeadingColumn: false, content },
        content: [...topIds(kids), ...others.map(o => o.id ?? '')],
      },
      ...withParent(kids, 'tbl'),
      ...others,
      P('out', 'outside'),
    ];
  },
};

/** Toggle open state is personal (viewState): the fixture's isOpen alone leaves it closed. */
const mount = async (page: Page, blocks: Saved[]): Promise<void> => {
  await mountExact(page, blocks);
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

/** Clicks block `id`'s own editable, then puts the caret `offset` characters into its text. */
const caretAt = async (page: Page, id: string, offset: number): Promise<void> => {
  const editable = page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

  await editable.click();
  await page.evaluate(({ blockId, at }) => {
    const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
    const field = Array.from(holder?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
      .find(el => el.closest('[data-blok-id]') === holder);

    if (field === undefined) {
      throw new Error(`no editable in ${blockId}`);
    }
    const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
    let left = at;

    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const length = node.textContent?.length ?? 0;

      if (left <= length) {
        const range = document.createRange();

        range.setStart(node, left);
        range.collapse(true);
        const selection = window.getSelection();

        selection?.removeAllRanges();
        selection?.addRange(range);

        return;
      }
      left -= length;
    }
    throw new Error(`offset ${at} past the text of ${blockId}`);
  }, { blockId: id, at: offset });
};

const paste = (page: Page, payload: Record<string, string>): Promise<void> => page.evaluate((data) => {
  const transfer = new DataTransfer();

  for (const [format, value] of Object.entries(data)) {
    transfer.setData(format, value);
  }
  (document.activeElement ?? document.body).dispatchEvent(
    new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer })
  );
}, payload);

const savedOf = (snap: ExactSnapshot): Saved[] => snap.saved as Saved[];
const plain = (value: unknown): string => {
  if (Array.isArray(value)) {
    return value.map(run => plain((run as Record<string, unknown>).text)).join('');
  }

  return typeof value === 'string' ? value : '';
};
const texts = (snap: ExactSnapshot): string[] => savedOf(snap).map(x => plain(x.data.text));

test.describe('undo exactness, CORE part 3 (e2e)', () => {
  const L = (id: string, text: string, parent?: string): Saved =>
    ({ id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }) });

  // A list item never merges on Backspace (list-keyboard.ts handleBackspace): a root
  // item turns into a paragraph, and only that paragraph merges. Each press is a step.
  test('CORE-60 merge two list items with Backspace (top)', async ({ page }) => {
    await mount(page, [L('a', 'Alpha'), L('b', 'Beta'), P('out', 'outside')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretAt(page, 'b', 0);
      await page.keyboard.press('Backspace');
      await pause(page);
      await page.keyboard.press('Backspace');
    }, { steps: 2 });

    expect(texts(after)).toContain('AlphaBeta');
  });

  // A nested item outdents first, and the paragraph it becomes then sits outside the
  // parent, so the merge into its old sibling is refused (block-mutation.ts mergeBlocks
  // parentId guard). The keyboard cannot reach a nested list merge; the module merge
  // is CORE-59 (list-nested).
  test('CORE-60 Backspace at the start of a nested list item (list-nested)', async ({ page }) => {
    await mount(page, [{ ...L('p', 'Parent'), content: ['a', 'b'] }, L('a', 'Alpha', 'p'), L('b', 'Beta', 'p'), P('out', 'outside')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretAt(page, 'b', 0);
      await page.keyboard.press('Backspace');
      await pause(page);
      await page.keyboard.press('Backspace');
    }, { steps: 2 });

    expect(savedOf(after)).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'b', type: 'paragraph' })]));
    expect(savedOf(after).find(x => x.id === 'b')?.parent).toBeUndefined();
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab', 'table-cell']) {
    test(`CORE-61 Enter in the middle of a paragraph (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('a', 'Alpha'), P('b', 'Beta')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretAt(page, 'a', 2);
        await page.keyboard.press('Enter');
      });

      expect(texts(after)).toEqual(expect.arrayContaining(['Al', 'pha']));
    });
  }

  const headingCases: Record<string, Saved[]> = {
    top: CONTAINERS.top([{ id: 'h', type: 'header', data: { text: 'Title', level: 3 } }, P('b', 'Beta')]),
    callout: CONTAINERS.callout([{ id: 'h', type: 'header', data: { text: 'Title', level: 3 } }, P('b', 'Beta')]),
    'header-toggle': [
      { id: 'h', type: 'header', data: { text: 'Title', level: 3, isToggleable: true, isOpen: true }, content: ['k'] },
      P('k', 'kid', 'h'),
      P('out', 'outside'),
    ],
  };

  for (const ctx of Object.keys(headingCases)) {
    test(`CORE-62 Enter in the middle of a heading (${ctx})`, async ({ page }) => {
      await mount(page, headingCases[ctx]);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretAt(page, 'h', 2);
        await page.keyboard.press('Enter');
      });

      expect(texts(after)).toEqual(expect.arrayContaining(['Ti', 'tle']));
    });
  }

  for (const ctx of ['top', 'toggle']) {
    test(`CORE-63 Enter in the middle of a quote (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([{ id: 'q', type: 'quote', data: { text: 'Quoted' } }, P('b', 'Beta')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretAt(page, 'q', 3);
        await page.keyboard.press('Enter');
      });

      expect(texts(after)).toEqual(expect.arrayContaining(['Quo', 'ted']));
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'table-cell']) {
    test(`CORE-65 paste one block onto an empty block (${ctx})`, async ({ page }) => {
      // A table cell refuses headers (table-restrictions.ts DEFAULT_RESTRICTED_TOOLS): paste a quote there.
      const [html, type] = ctx === 'table-cell' ? ['<blockquote>Q</blockquote>', 'quote'] : ['<h2>Title</h2>', 'header'];

      await mount(page, CONTAINERS[ctx]([P('a', 'Alpha'), P('e', '')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-id="e"] [contenteditable="true"]').first().click();
        await paste(page, { 'text/html': html, 'text/plain': 'Title' });
      });

      expect(savedOf(after)).toEqual(expect.arrayContaining([expect.objectContaining({ type })]));
    });
  }

  for (const ctx of ['toggle', 'callout', 'column', 'table-cell']) {
    test(`CORE-66 paste a block after a child inside a container (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('a', 'Alpha'), P('b', 'Beta')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretAt(page, 'a', 5);
        await paste(page, { 'text/html': '<blockquote>Q</blockquote>', 'text/plain': 'Q' });
      });

      expect(savedOf(after)).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'quote' })]));
    });
  }

  const typingCases: Record<string, Saved[]> = {
    toggle: CONTAINERS.toggle([P('a', 'one'), P('b', 'two')]),
    callout: CONTAINERS.callout([P('a', 'one'), P('b', 'two')]),
    column: CONTAINERS.column([P('a', 'one'), P('b', 'two')]),
    tab: CONTAINERS.tab([P('a', 'one'), P('b', 'two')]),
    'table-cell': CONTAINERS['table-cell']([P('a', 'one'), P('b', 'two')]),
    'list-nested': [
      { id: 'p', type: 'list', data: { text: 'Parent', style: 'unordered' }, content: ['a'] },
      { id: 'a', type: 'list', data: { text: 'one', style: 'unordered' }, parent: 'p' },
      P('out', 'outside'),
    ],
  };

  for (const ctx of Object.keys(typingCases)) {
    test(`CORE-67 typing in a block (${ctx})`, async ({ page }) => {
      await mount(page, typingCases[ctx]);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretAt(page, 'a', 3);
        await page.keyboard.type(' more');
      });

      expect(texts(after)).toContain('one more');
    });
  }

  test('CORE-59 merge a list item with a nested child, in Chromium (list-nested)', async ({ page }) => {
    await mount(page, [
      { id: 'a', type: 'list', data: { text: 'Alpha', style: 'unordered' } },
      { id: 'b', type: 'list', data: { text: 'Beta', style: 'unordered' }, content: ['k'] },
      { id: 'k', type: 'list', data: { text: 'kid', style: 'unordered' }, parent: 'b' },
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        const m = (window.blokInstance as unknown as {
          module: {
            blockManager: { getBlockById: (id: string) => unknown; mergeBlocks: (a: unknown, b: unknown) => Promise<void> };
            yjsManager: { beginGesture: (k: string) => void };
          };
        }).module;

        m.yjsManager.beginGesture('discrete');
        await m.blockManager.mergeBlocks(m.blockManager.getBlockById('a'), m.blockManager.getBlockById('b'));
      });
    }, { via: 'api' });

    expect(savedOf(after)).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'k', parent: 'a' })]));
  });

  test('CORE-70 derived dispatchChange joins the step that wrote its source, in Chromium (top)', async ({ page }) => {
    await mountExact(page, []);
    await page.evaluate(async () => {
      await window.blokInstance?.destroy?.();
      document.getElementById('blok')?.remove();
      const holder = document.createElement('div');

      holder.id = 'blok';
      document.body.appendChild(holder);
      type CounterData = { n: number; text?: string; words?: number };
      const registry: Record<string, unknown> = {};

      (window as unknown as { __counters: Record<string, unknown> }).__counters = registry;
      /** A tool whose save() reads fields the test sets, then reports with dispatchChange. */
      class Counter {
        public data: CounterData;
        public block: { id: string };
        private el: HTMLElement | null = null;

        constructor({ data, block }: { data: CounterData; block: { id: string } }) {
          this.data = { ...data };
          this.block = block;
          registry[block.id] = this;
        }

        public render(): HTMLElement {
          this.el = document.createElement('div');
          this.paint();

          return this.el;
        }

        public save(): CounterData {
          return { ...this.data };
        }

        public setData(data: CounterData): void {
          this.data = { ...data };
          this.paint();
        }

        public paint(): void {
          if (this.el !== null) {
            this.el.textContent = `${this.data.text ?? ''}#${this.data.n}${this.data.words === undefined ? '' : `/${this.data.words}`}`;
          }
        }
      }
      const blok = new window.Blok({
        holder: 'blok',
        tools: { counter: Counter },
        data: { blocks: [{ id: 'x', type: 'counter', data: { n: 1, text: 'one', words: 1 } }, { id: 'z', type: 'paragraph', data: { text: 'zed' } }] },
      });

      window.blokInstance = blok;
      await blok.isReady;
    });
    await pause(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        await window.blokInstance?.blocks.update('x', { text: 'one two three' });
      });
      await pause(page, 100);
      await page.evaluate(() => {
        const c = (window as unknown as { __counters: Record<string, { data: { text: string; words: number }; paint: () => void; block: { dispatchChange: (o: unknown) => void } }> }).__counters.x;

        c.data.words = c.data.text.split(' ').length;
        c.paint();
        c.block.dispatchChange({ derived: true, from: ['text'] });
      });
    }, { via: 'api' });

    expect(savedOf(after)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'x', data: { n: 1, text: 'one two three', words: 3 } }),
    ]));
  });

  test('CORE-71 transactWithoutCapture around update is not an undo step, in Chromium (top)', async ({ page }) => {
    await mount(page, [P('a', 'Alpha'), P('b', 'Beta')]);
    const before = await snapshotExact(page);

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
    const after = await snapshotExact(page);

    expect(texts(after)).not.toEqual(texts(before));
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'an untracked repair became an undo step').toBe(false);
  });
});
