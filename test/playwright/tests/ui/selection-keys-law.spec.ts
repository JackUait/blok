import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { SELECTION_BEHAVIOUR_FIXTURES, SELECTION_PAGE_TITLES } from '../../fixtures/selection-behaviour-fixtures';
import type { ActivateAction, EnterAction, KeyCase, SelectionBehaviourFixture } from '../../fixtures/selection-behaviour-fixtures';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    __opened?: string[];
  }
}

/**
 * The keys on one selected block (RULES K2–K9): for every tool in the
 * selection-behaviour registry, Enter, Cmd+Enter, Space, a letter, "/" and
 * Shift+Enter leave the outcome its row declares. A case listed in the row's
 * `keysPending` is one Blok fails today; it runs as `test.fail()`.
 */

const HOLDER_ID = 'blok';
const EMBED_ROUTE = 'https://codepen.io/**';

type Blocks = OutputData['blocks'];

const mount = async (page: Page, blocks: Blocks): Promise<void> => {
  await page.evaluate(async ({ holder, data, titles }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '760px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);
    window.__opened = [];

    // The fixture's default tools leave page-link out. A variable keeps tsc from resolving the built bundle.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const { PageLink } = await import(toolsUrl) as { PageLink: unknown };
    const pageConfig = {
      resolve: (pageId: string) => ({ title: titles[pageId] ?? pageId }),
      open: (pageId: string) => {
        window.__opened?.push(pageId);
      },
    };
    const blok = new window.Blok({
      holder,
      data: { blocks: data },
      tools: {
        page: { class: window.defaultBlockTools.page.class, config: pageConfig },
        'page-link': { class: PageLink, config: pageConfig },
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks, titles: SELECTION_PAGE_TITLES });
};

const settle = async (page: Page, ms = 300): Promise<void> => {
  await page.evaluate((wait) => new Promise((done) => {
    setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), wait);
  }), ms);
};

interface State {
  doc: unknown[];
  selected: string[];
  /** The block whose editable holds the caret, and where in it. */
  /** `firstIn`: the blocks whose first editable holds the caret, innermost first. */
  caret: { block: string; offset: number; length: number; firstIn: string[] } | null;
  /** A text field outside the blocks' own text has focus (an editor's input). */
  fieldFocused: boolean;
  /** Visible modal dialogs (a viewer, a preview). */
  modals: number;
  /** Open popovers (a menu, an editor card). */
  popovers: number;
  opened: string[];
  checked: Record<string, boolean>;
  open: Record<string, string | null>;
}

const read = (page: Page): Promise<State> => page.evaluate(async () => {
  const saved = await window.blokInstance?.save();
  const doc = (saved?.blocks ?? []).map((block) => ({ id: block.id, type: block.type, data: block.data, parent: block.parent }));
  const active = document.activeElement;
  const selection = window.getSelection();
  const editable = active instanceof HTMLElement && active.isContentEditable ? active : null;
  const holder = editable?.closest('[data-blok-id]') ?? null;
  const caret = editable !== null && holder !== null && selection !== null && selection.rangeCount > 0 && editable.contains(selection.anchorNode)
    ? (() => {
      const before = document.createRange();

      before.selectNodeContents(editable);
      before.setEnd(selection.anchorNode ?? editable, selection.anchorOffset);
      const firstIn: string[] = [];

      for (let el = editable.closest('[data-blok-id]'); el !== null; el = el.parentElement?.closest('[data-blok-id]') ?? null) {
        if (el.querySelector('[contenteditable="true"], [contenteditable="plaintext-only"]') === editable) {
          firstIn.push(el.getAttribute('data-blok-id') ?? '');
        }
      }

      return {
        block: holder.getAttribute('data-blok-id') ?? '',
        offset: before.toString().length,
        length: editable.textContent?.length ?? 0,
        firstIn,
      };
    })()
    : null;
  const visible = (el: Element): boolean => {
    const box = el.getBoundingClientRect();

    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const fieldFocused = (active instanceof HTMLInputElement && active.type !== 'checkbox') || active instanceof HTMLTextAreaElement
    || (editable !== null && holder === null);
  const checked: Record<string, boolean> = {};
  const open: Record<string, string | null> = {};

  document.querySelectorAll('[data-blok-id]').forEach((el) => {
    const id = el.getAttribute('data-blok-id') ?? '';
    const box = el.querySelector('input[type="checkbox"]');

    if (box instanceof HTMLInputElement && box.closest('[data-blok-id]') === el) {
      checked[id] = box.checked;
    }
    const marker = el.querySelector('[data-blok-toggle-open]');

    if (marker !== null && marker.closest('[data-blok-id]') === el) {
      open[id] = marker.getAttribute('data-blok-toggle-open');
    }
  });

  return {
    doc,
    selected: Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''),
    caret,
    fieldFocused,
    modals: Array.from(document.querySelectorAll('[aria-modal="true"]')).filter(visible).length,
    popovers: Array.from(document.querySelectorAll('[data-blok-popover-opened="true"]')).filter(visible).length,
    opened: [ ...(window.__opened ?? []) ],
    checked,
    open,
  };
});

/** Selects one block alone, as Escape does from its text (the block API's `select`). */
const selectBlock = async (page: Page, id: string): Promise<void> => {
  await page.evaluate((blockId) => {
    window.blokInstance?.blocks.getById(blockId)?.select?.();
  }, id);
  await settle(page, 150);
};

type Judge = (before: State, after: State, target: string) => string[];

const nothing: Judge = (before, after) => [
  ...(JSON.stringify(after.doc) === JSON.stringify(before.doc) ? [] : [ 'the document changed' ]),
  ...(JSON.stringify(after.selected) === JSON.stringify(before.selected) ? [] : [ `selected [${after.selected.join(', ')}], was [${before.selected.join(', ')}]` ]),
  ...(after.caret === null ? [] : [ `a caret in ${after.caret.block}` ]),
  ...(after.modals === before.modals && after.popovers === before.popovers ? [] : [ 'something opened' ]),
  ...(after.opened.length === before.opened.length ? [] : [ 'a page opened' ]),
];

const caretIn = (where: 'end' | 'start'): Judge => (before, after, target) => {
  const { caret } = after;

  if (caret === null || !caret.firstIn.includes(target)) {
    return [ `want a caret in ${target}'s own text; caret ${JSON.stringify(caret)}` ];
  }
  const want = where === 'end' ? caret.length : 0;

  return [
    ...(caret.offset === want ? [] : [ `want the caret at ${where} (${want}), at ${caret.offset}` ]),
    ...(after.selected.length === 0 ? [] : [ `still selected [${after.selected.join(', ')}]` ]),
    ...(JSON.stringify(after.doc) === JSON.stringify(before.doc) ? [] : [ 'the document changed' ]),
  ];
};

const ENTER: Record<EnterAction, Judge> = {
  'caret-end': caretIn('end'),
  'caret-start': caretIn('start'),
  'own-line': caretIn('end'),
  'new-line': (before, after, target) => {
    const index = before.doc.findIndex((block) => (block as { id?: string }).id === target);
    const added = after.doc.filter((block) => !before.doc.some((old) => (old as { id?: string }).id === (block as { id?: string }).id));
    const line = added[0] as { id?: string; type?: string; data?: { text?: unknown } } | undefined;
    const subtreeEnd = before.doc.findIndex((block, i) => i > index && (block as { parent?: string }).parent === undefined);
    const wantAt = subtreeEnd === -1 ? before.doc.length : subtreeEnd;

    if (added.length !== 1 || line === undefined) {
      return [ `want one new line; ${added.length} added` ];
    }

    return [
      ...(line.type === 'paragraph' ? [] : [ `the new line is a ${String(line.type)}` ]),
      ...(after.doc.indexOf(line) === wantAt ? [] : [ `the new line is at ${after.doc.indexOf(line)}, want ${wantAt} (right after the block)` ]),
      ...(after.caret?.block === line.id ? [] : [ `the caret is in ${after.caret?.block ?? 'nothing'}, not the new line` ]),
      ...(after.selected.length === 0 ? [] : [ `still selected [${after.selected.join(', ')}]` ]),
    ];
  },
  edit: (before, after) => [
    ...(after.doc.length === before.doc.length ? [] : [ 'a block was added or removed' ]),
    ...(after.fieldFocused || after.modals > before.modals ? [] : [ 'no editor field has focus' ]),
  ],
  none: nothing,
};

const ACTIVATE: Record<ActivateAction, Judge> = {
  none: nothing,
  'toggle-checked': (before, after, target) => [
    ...(before.checked[target] !== undefined && after.checked[target] === !before.checked[target] ? [] : [ `checked ${String(before.checked[target])} -> ${String(after.checked[target])}` ]),
    ...(after.selected.includes(target) ? [] : [ 'the block is no longer selected' ]),
  ],
  'toggle-open': (before, after, target) => [
    ...(before.open[target] !== undefined && after.open[target] !== before.open[target] ? [] : [ `open ${String(before.open[target])} -> ${String(after.open[target])}` ]),
    ...(after.selected.includes(target) ? [] : [ 'the block is no longer selected' ]),
  ],
  open: (before, after) => (after.opened.length === before.opened.length + 1 ? [] : [ `opened ${after.opened.length - before.opened.length} pages` ]),
  'full-screen': (before, after) => (after.modals > before.modals ? [] : [ 'no viewer opened' ]),
  preview: (before, after) => (after.modals > before.modals ? [] : [ 'no preview opened' ]),
  edit: ENTER.edit,
};

interface Case {
  key: KeyCase;
  press: string;
  label: string;
  judge: (fixture: SelectionBehaviourFixture) => Judge;
  target: (fixture: SelectionBehaviourFixture, id: string) => string;
}

const own = (_fixture: SelectionBehaviourFixture, id: string): string => id;

const CASES: Case[] = [
  { key: 'enter', press: 'Enter', label: 'Enter', judge: (f) => ENTER[f.enter], target: own },
  {
    key: 'activate',
    press: 'ControlOrMeta+Enter',
    label: 'Cmd+Enter',
    judge: (f) => ACTIVATE[f.activate],
    target: (f, id) => `${id}${f.activateBlock ?? ''}`,
  },
  { key: 'space', press: 'Space', label: 'Space', judge: (f) => (f.fullScreen ? ACTIVATE['full-screen'] : nothing), target: own },
  { key: 'type', press: 'x', label: 'a letter', judge: () => nothing, target: own },
  { key: 'slash', press: '/', label: '"/"', judge: () => nothing, target: own },
  { key: 'shift-enter', press: 'Shift+Enter', label: 'Shift+Enter', judge: () => nothing, target: own },
];

const outcomeName = (fixture: SelectionBehaviourFixture, key: KeyCase): string => {
  const named: Partial<Record<KeyCase, string>> = {
    enter: fixture.enter,
    activate: fixture.activate,
    space: fixture.fullScreen ? 'full-screen' : 'nothing',
  };

  return named[key] ?? 'nothing';
};

test.describe('a key on one selected block does what its registry row declares (RULES K2-K9)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.route(EMBED_ROUTE, (route) => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1100, height: 900 });
  });

  test.afterEach(async ({ page }) => {
    await page.unroute(EMBED_ROUTE);
  });

  for (const fixture of SELECTION_BEHAVIOUR_FIXTURES) {
    for (const keyCase of CASES) {
      const pending = fixture.keysPending?.[keyCase.key];

      test(`${fixture.tool}: ${keyCase.label} -> ${outcomeName(fixture, keyCase.key)}${pending === undefined ? '' : ` (waits on ${pending})`}`, async ({ page }) => {
        test.fail(pending !== undefined, `RULES ${pending ?? ''}`);
        test.setTimeout(90_000);
        const id = `key-${fixture.tool}`;
        const blocks: Blocks = [
          { id: 'line-above', type: 'paragraph', data: { text: 'Line above' } },
          ...fixture.blocks(id),
          { id: 'line-below', type: 'paragraph', data: { text: 'Line below' } },
        ];

        await mount(page, blocks);
        const target = keyCase.target(fixture, id);

        await page.locator(`[data-blok-id="${target}"]`).scrollIntoViewIfNeeded();
        await page.mouse.move(1, 1);
        await settle(page, 400);
        await selectBlock(page, target);
        const before = await read(page);

        expect(before.selected, 'the block is selected').toContain(target);
        await page.keyboard.press(keyCase.press);
        await settle(page);

        expect(keyCase.judge(fixture)(before, await read(page), target)).toEqual([]);
      });
    }
  }
});
