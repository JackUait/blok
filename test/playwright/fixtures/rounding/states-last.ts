import type { Locator, Page } from '@playwright/test';
import { installCollabRelay, mountCollabEditor } from '../../tests/helpers/collab';
import { mountBlocks, para } from '../menu-geometry/helpers';
import { database, mount, openPeek, settleMenu, view } from './database-menus';

type Blocks = Array<Record<string, unknown>>;
type Surface = { id: string; title: string; group: string; source: string[]; open: (page: Page) => Promise<Locator> };

const FORMS = "() => ({ forms: { onSubmit: () => undefined, workspaceName: 'Personal', link: () => 'https://forms.example.test/f/1', emailCopy: () => undefined } })";
const STAGE = [
  { id: 'o-todo', label: 'Not started', color: 'gray', position: 'a0' },
  { id: 'o-doing', label: 'In progress', color: 'blue', position: 'a1' },
  { id: 'o-done', label: 'Done', color: 'green', position: 'a2' },
];
const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a1' },
  { id: 'p-stage', name: 'Stage', type: 'select', position: 'a2', config: { options: STAGE } },
  { id: 'p-site', name: 'Site', type: 'url', position: 'a3' },
  { id: 'p-due', name: 'Due', type: 'date', position: 'a4' },
  { id: 'p-next', name: 'Next', type: 'relation', position: 'a5', relation: { targetDatabaseId: 'db-1', twoWay: true, syncedPropertyId: 'p-prev' } },
  { id: 'p-prev', name: 'Prev', type: 'relation', position: 'a6', relation: { targetDatabaseId: 'db-1', twoWay: true, syncedPropertyId: 'p-next' } },
  { id: 'p-total', name: 'Total', type: 'rollup', position: 'a7', rollup: { relationPropertyId: 'p-next', targetPropertyId: 'p-amount', function: 'sum' } },
  { id: 'p-priority', name: 'Priority', type: 'select', position: 'a8', config: { options: [{ id: 'o-high', label: 'High', color: 'red', position: 'a0' }, { id: 'o-low', label: 'Low', color: 'green', position: 'a1' }] } },
];
const ROWS = [
  { 'p-title': 'Alpha', 'p-amount': 3, 'p-stage': 'o-todo', 'p-due': '2026-12-09', 'p-site': 'https://example.com', 'p-next': ['r2'], 'p-priority': 'o-high' },
  { 'p-title': 'Beta', 'p-amount': 5, 'p-stage': 'o-doing', 'p-due': '2026-12-12', 'p-priority': 'o-low' },
  { 'p-title': 'Gamma', 'p-amount': 8, 'p-stage': 'o-todo', 'p-due': '2026-12-15' },
];
const db = (extra: Record<string, unknown>, schema: Blocks = SCHEMA, dataExtra: Record<string, unknown> = {}): Blocks =>
  database([view({ name: 'View', ...extra })], ROWS, schema, dataExtra);

/** The database block's content wrapper, once its views settle. */
const blockOf = async (page: Page): Promise<Locator> => {
  await settleMenu(page);

  return page.locator('[data-blok-element-content]:has([data-blok-database-wrapper])').first();
};
/** The popover card holding the element with this testid. */
const panelCard = async (page: Page, testId: string): Promise<Locator> => {
  await page.getByTestId(testId).first().waitFor();
  await settleMenu(page);

  return page.locator(`[data-blok-popover-container]:has([data-blok-testid="${testId}"]):visible, [data-blok-popover-container][data-blok-testid="${testId}"]:visible`).last();
};
const cardHolding = async (page: Page, inner: string): Promise<Locator> => {
  await page.locator(inner).first().waitFor();
  await settleMenu(page);

  return page.locator(`[data-blok-popover-container]:has(${inner}):visible`).last();
};

/** Mounts blocks with the database tool and extra top-level Blok config (an uploader, a user). */
const mountWith = async (page: Page, blocks: Blocks, top: { uploader?: boolean; user?: string } = {}, extra?: string): Promise<void> => {
  await page.evaluate(async ({ input, opts, extraSrc }) => {
    const win = window as unknown as {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      BlokDatabase: unknown;
      BlokDatabaseRow: unknown;
    };

    if (win.blokInstance) {
      await win.blokInstance.destroy?.();
      win.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:1000px;margin:160px auto 0';
    document.body.appendChild(holder);
    const people = { list: () => Promise.resolve([{ id: 'u-ada', name: 'Ada Lovelace' }, { id: 'u-bob', name: 'Bob Stone' }]), me: () => 'u-ada' };
    // `extraSrc` is a function's source; a data: module runs it without eval.
    const more = extraSrc === undefined
      ? {}
      : (await import(`data:text/javascript,export default ${encodeURIComponent(extraSrc)}`) as { default: () => Record<string, unknown> }).default();

    win.blokInstance = new win.Blok({
      holder,
      data: { blocks: input },
      ...(opts.user === undefined ? {} : { user: { id: opts.user } }),
      ...(opts.uploader === true ? { uploader: { uploadByFile: (file: File) => Promise.resolve({ url: `https://files.test/${file.name}` }) } } : {}),
      tools: {
        database: { class: win.BlokDatabase, config: { people, ...more } },
        'database-row': { class: win.BlokDatabaseRow },
      },
    });
    await win.blokInstance.isReady;
  }, { input: blocks, opts: top, extraSrc: extra });
  await page.locator('[data-blok-database-wrapper]').first().waitFor();
};

/** A page layout with one section, so the property group menu lists a section row. */
const SECTIONED = [
  { ...SCHEMA[0], pageLayoutSections: [{ id: 's1', name: 'Planning' }], pageLayoutPlacements: [{ id: 'p-due', place: 'section', sectionId: 's1' }] },
  ...SCHEMA.slice(1),
];
const openGroupMenu = async (page: Page): Promise<Locator> => {
  await mount(page, db({}, SECTIONED));
  const peek = await openPeek(page);

  await peek.hover();
  await peek.getByRole('button', { name: 'Customize layout' }).click();
  const dialog = page.getByRole('dialog', { name: 'Customize page layout' });

  await dialog.waitFor();
  await settleMenu(page);
  await dialog.locator('[data-blok-database-layout-module="group"]').getByRole('button', { name: 'Action menu for module' }).click();

  return panelCard(page, 'database-layout-group-menu');
};

const openFormPreview = async (page: Page, form: Record<string, unknown>): Promise<Locator> => {
  await mountWith(page, database([view({ type: 'form', name: 'Form', form })]), { user: 'u-ada' }, FORMS);
  await page.getByTestId('database-toolbar-preview-form').click();
  const surface = page.getByTestId('database-form-preview');

  await surface.waitFor();
  await settleMenu(page);

  return surface;
};

/** The editor's block list: holder-level marks (navigation focus, drop lines, carets) sit on holders, above any content wrapper. */
const redactorOf = (scope: Page | Locator): Locator => scope.locator('[data-blok-redactor]').first();

export const surfaces: Surface[] = [
  {
    id: 'last-board-lane-count', title: 'Board with sub-groups: each band\'s count button', group: 'Block states', source: ['src/tools/database/database-board-view.ts'],
    open: async (page) => {
      await mount(page, db({ type: 'board', name: 'Board', groupBy: 'p-stage', subGroupBy: 'p-priority', subGroupSettings: { showAggregation: true } }));
      await page.locator('[data-blok-database-board-lane-count]').first().waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'last-layout-section-row', title: 'Customize layout → Property group ⋯ with a section', group: 'Database panels', source: ['src/tools/database/page-layout-builder.ts'],
    open: openGroupMenu,
  },
  {
    id: 'last-layout-section-done', title: 'Customize layout → a section being renamed, with Done', group: 'Database panels', source: ['src/tools/database/page-layout-builder.ts'],
    open: async (page) => {
      const card = await openGroupMenu(page);

      await card.locator('[data-blok-database-layout-section-row]').first().click();
      await page.getByTestId('database-layout-section-rename').click();
      await page.locator('[data-blok-database-layout-section-done]').waitFor();

      return panelCard(page, 'database-layout-group-menu');
    },
  },
  {
    id: 'last-url-header-menu', title: 'URL column header menu: the Show full URL switch row', group: 'Database menus', source: ['src/tools/database/database-property-menu.ts'],
    open: async (page) => {
      await mount(page, db({}));
      await page.getByRole('columnheader', { name: 'Site' }).click();

      return cardHolding(page, '[data-blok-database-property-menu-switch-icon]');
    },
  },
  {
    id: 'last-relation-two-way', title: 'Relation → Edit property → Add related property', group: 'Database menus', source: ['src/tools/database/database-property-menu.ts'],
    open: async (page) => {
      await mount(page, db({}));
      await page.getByRole('columnheader', { name: 'Next' }).click();
      await page.locator('[data-blok-popover-opened="true"]').getByRole('menuitem', { name: 'Edit property' }).click();
      await page.getByRole('menuitem', { name: /Add related property/ }).click();

      return cardHolding(page, '[data-blok-database-property-menu-mirror-name]');
    },
  },
  {
    id: 'last-table-compact-open', title: 'Table with a narrow title column: the icon-only OPEN', group: 'Block states', source: ['src/tools/database/database-table-view.ts'],
    open: async (page) => {
      await mount(page, db({ properties: [{ id: 'p-title', width: 90 }] }));
      const row = page.locator('[data-blok-database-table-row][data-row-id="r1"]');

      await row.hover();
      await row.locator('[data-blok-database-table-open][data-compact]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'last-table-rollup-actions', title: 'Table: a filled rollup cell\'s hover actions', group: 'Block states', source: ['src/tools/database/database-table-view.ts'],
    open: async (page) => {
      await mount(page, db({}));
      const rollup = page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-total"]');

      await rollup.hover();
      await rollup.locator('[data-blok-database-table-cell-action="configure"]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'last-comment-draft-file', title: 'Comment box with a picked file', group: 'Database panels', source: ['src/tools/database/database-comments-panel.ts'],
    open: async (page) => {
      await mountWith(page, db({}), { uploader: true });
      await page.getByRole('gridcell').filter({ hasText: 'Alpha' }).first().click({ button: 'right' });
      await page.getByRole('menuitem', { name: /Comment/ }).click();
      const chooser = page.waitForEvent('filechooser');

      await page.getByRole('button', { name: 'Attach file' }).click();
      await (await chooser).setFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
      await page.locator('[data-blok-database-comment-draft-file]:not([aria-busy])').waitFor();

      return cardHolding(page, '[data-blok-database-comment-draft-file]');
    },
  },
  {
    id: 'last-starter-views', title: 'New database → Customize template, step two: the view cards', group: 'Dialogs', source: ['src/tools/database/database-starter-modal.ts'],
    open: async (page) => {
      await mount(page, [{ id: 'p0', type: 'paragraph', data: { text: '' } }]);
      await page.locator('[data-blok-id="p0"] [contenteditable]').focus();
      await page.keyboard.type('/database');
      await page.getByTestId('toolbox-popover').locator('[data-blok-item-name="database"]:visible').click();
      await page.getByTestId('database-new-database-panel').getByRole('button', { name: 'Tasks Tracker' }).click();
      await page.getByTestId('database-starter-next').click();
      await page.locator('[data-blok-database-starter-card]').first().waitFor();
      await settleMenu(page);

      return page.getByTestId('database-starter-modal');
    },
  },
  {
    id: 'last-gallery-drop-inside', title: 'Gallery grouped: a card dragged over an empty group', group: 'Block states', source: ['src/tools/database/database-gallery-view.ts'],
    open: async (page) => {
      await mount(page, db({ type: 'gallery', name: 'Gallery', groupBy: 'p-stage', groupSettings: { hideEmptyGroups: false } }));
      const card = page.locator('[data-blok-database-gallery-card][data-row-id="r1"]');
      const empty = page.locator('[data-blok-database-gallery-grid]:not(:has([data-blok-database-gallery-card]))').first();
      const from = await card.boundingBox();
      const to = await empty.boundingBox();

      if (from === null || to === null) throw new Error('no gallery layout');
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
      await page.locator('[data-blok-database-gallery-grid][data-drop="inside"]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'last-timeline-new-ghost', title: 'Timeline: the "+ New" lane\'s day ghost under the pointer', group: 'Block states', source: ['src/tools/database/database-timeline-view.ts'],
    open: async (page) => {
      await mount(page, db({ type: 'timeline', name: 'Timeline', timelineBy: 'p-due' }));
      const lane = page.locator('[data-blok-database-timeline-new-lane]');
      const box = await lane.boundingBox();

      if (box === null) throw new Error('no timeline lane');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.locator('[data-blok-database-timeline-new-ghost][data-day]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'last-relation-editor-query', title: 'Relation cell editor with a query: clear and "+ New"', group: 'Database panels', source: ['src/tools/database/cells/relation-editor.ts'],
    open: async (page) => {
      await mount(page, db({}));
      await page.locator('[data-blok-database-table-row][data-row-id="r3"] [role="gridcell"][data-property-id="p-next"]').click();
      await page.locator('[data-blok-database-relation-editor]').waitFor();
      await page.keyboard.type('Zeta');
      await page.locator('[data-blok-database-relation-create]').waitFor();

      return cardHolding(page, '[data-blok-database-relation-editor]');
    },
  },
  {
    id: 'last-form-drop-zone', title: 'Form builder: a question mid-drag, its drop lines', group: 'Floating cards and toolbars', source: ['src/tools/database/database-form-question-drag.ts'],
    open: async (page) => {
      await mount(page, database([view({ type: 'form', name: 'Form' })]), {}, FORMS);
      const question = page.locator('[data-blok-database-form-question]').nth(1);

      const from = await question.boundingBox();
      const to = await page.locator('[data-blok-database-form-question]').last().boundingBox();

      if (from === null || to === null) throw new Error('no form layout');
      await page.mouse.move(from.x + 3, from.y + 3);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height - 4, { steps: 10 });
      await page.locator('[data-blok-database-form-drop-zone][data-target]').waitFor();

      return page.locator('[data-blok-database-form-drop-zone][data-target]');
    },
  },
  {
    id: 'last-form-anonymous', title: 'Form → Preview of an anonymous form', group: 'Dialogs', source: ['src/tools/database/database-form-view.ts'],
    open: (page) => openFormPreview(page, { anonymous: true }),
  },
  {
    id: 'last-form-respondent', title: 'Form → Preview, signed in: "Submitting response as"', group: 'Dialogs', source: ['src/tools/database/database-form-view.ts'],
    open: async (page) => {
      const surface = await openFormPreview(page, {});

      await surface.locator('[data-blok-database-form-respondent]').waitFor();

      return surface;
    },
  },
  {
    id: 'last-form-submitted', title: 'Form → Preview → submitted: View my response, Email me a copy', group: 'Dialogs', source: ['src/tools/database/database-form-view.ts'],
    open: async (page) => {
      const surface = await openFormPreview(page, {});

      await surface.getByRole('textbox').first().fill('Delta');
      await surface.getByRole('button', { name: 'Submit' }).click();
      await surface.locator('[data-blok-database-form-response-action]').first().waitFor();
      await settleMenu(page);

      return surface;
    },
  },
  {
    id: 'last-form-share-who', title: 'Form → Share form → Who can fill out', group: 'Database panels', source: ['src/tools/database/database-form-share.ts'],
    open: async (page) => {
      await mount(page, database([view({ type: 'form', name: 'Form' })]), {}, FORMS);
      await page.getByRole('button', { name: 'Share form' }).click();
      // A press on the panel while it opens makes Playwright scroll the page, and the panel moves away under the press.
      await panelCard(page, 'database-form-share-who');
      await page.getByTestId('database-form-share-who').click();
      await page.locator('[data-blok-database-form-share-badge]').first().waitFor();

      return panelCard(page, 'database-form-share-who-public');
    },
  },
];

/** Two collaboration editors on this one page, relayed in-page: `last-a` watches, `last-b` types and runs an agent. */
const mountPeers = async (page: Page): Promise<string> => {
  // The relay's init script, run in the page already open: a reload would drop the law's own setup.
  await installCollabRelay({ addInitScript: (script: () => void) => page.evaluate(script) } as unknown as Page);
  const doc = `last-presence-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await mountCollabEditor(page, { doc, name: 'last-b', seedsEmptyRoom: true, user: 'Bea Lane' });
  await mountCollabEditor(page, { doc, name: 'last-a', seedsEmptyRoom: false, user: 'Ann Ray' });
  await page.evaluate(() => {
    for (const name of ['last-a', 'last-b']) {
      const holder = document.getElementById(name);

      if (holder !== null) holder.style.cssText = 'max-width:650px;margin:60px auto 0';
    }
  });

  return doc;
};

/**
 * An MCP agent joins a room as its own client with an `agent` awareness field (src/mcp/live/presence.ts).
 * This echoes each of Bea's awareness states as such a client, so the watcher draws an agent face beside her block.
 */
const forgeMcpAgent = (page: Page, doc: string): Promise<void> => page.evaluate((room) => {
  const listen = new BroadcastChannel(`blok-collab:${room}`);
  const send = new BroadcastChannel(`blok-collab:${room}`);
  const clock = { at: 0 };
  const reader = (bytes: Uint8Array): { next: () => number; skip: (n: number) => Uint8Array } => {
    let at = 1;

    return {
      next: () => {
        let value = 0;

        for (let scale = 1; ; scale *= 128) {
          const byte = bytes[at++];

          value += (byte & 0x7f) * scale;
          if (byte < 0x80) return value;
        }
      },
      skip: (n) => {
        at += n;

        return bytes.slice(at - n, at);
      },
    };
  };
  const writeVar = (value: number, out: number[]): void => {
    let rest = value;

    while (rest > 0x7f) {
      out.push(0x80 | (rest & 0x7f));
      rest = Math.floor(rest / 128);
    }
    out.push(rest);
  };

  // Frame: [1 awareness][len][count, then per client: id, clock, JSON state] (sync-wire.ts, lib0 varuints).
  listen.onmessage = (event: MessageEvent) => {
    const bytes = new Uint8Array(event.data as ArrayBuffer);

    if (bytes[0] !== 1) return;
    const read = reader(bytes);

    read.next();
    const count = read.next();

    for (let n = 0; n < count; n++) {
      read.next();
      read.next();
      const json = new TextDecoder().decode(read.skip(read.next()));
      const state = JSON.parse(json) as { user?: { name?: string }; caret?: unknown } | null;

      if (state?.user?.name !== 'Bea Lane' || state.caret === undefined || state.caret === null) continue;
      const forged = new TextEncoder().encode(JSON.stringify({ ...state, agentCursor: undefined, user: { ...state.user, name: 'Claude' }, agent: { via: 'mcp', onBehalfOf: 'u-bea', onBehalfOfName: 'Bea Lane' } }));
      const update: number[] = [];

      clock.at += 1;
      writeVar(1, update);
      writeVar(777001, update);
      writeVar(clock.at, update);
      writeVar(forged.length, update);
      update.push(...forged);
      const frame: number[] = [1];

      writeVar(update.length, frame);
      frame.push(...update);
      send.postMessage(new Uint8Array(frame));
    }
  };
}, doc);

surfaces.push(
  {
    id: 'last-navigation-focus', title: 'Escape into block navigation: the focused block', group: 'Block states', source: ['src/components/modules/blockSelection.ts'],
    open: async (page) => {
      await mountBlocks(page, [...para('First line'), ...para('Second line')]);
      await page.locator('[data-blok-element-content] [contenteditable="true"]').first().click();
      await page.keyboard.press('Escape');
      await page.locator('[data-blok-navigation-focused="true"]').waitFor();

      return redactorOf(page);
    },
  },
  {
    id: 'last-drop-lead', title: 'A block dragged over a list item: the drop line and its gray lead', group: 'Block states', source: ['src/components/modules/drag/DragController.ts'],
    open: async (page) => {
      await mountBlocks(page, [
        { id: 'h1', type: 'header', data: { text: 'Section', level: 2 } },
        { id: 'l1', type: 'list', data: { text: 'First step', style: 'ordered' } },
        { id: 'l2', type: 'list', data: { text: 'Second step', style: 'ordered', depth: 1 } },
        { id: 'l3', type: 'list', data: { text: 'Third step', style: 'ordered' } },
      ]);
      await page.locator('[data-blok-id="h1"]').hover();
      const grip = page.getByTestId('settings-toggler');

      await grip.waitFor();
      const from = await grip.boundingBox();
      const to = await page.locator('[data-blok-id="l3"]').boundingBox();

      if (from === null || to === null) throw new Error('no layout');
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + 3, { steps: 15 });
      await page.locator('[data-drop-indicator-lead]').waitFor({ state: 'attached' });

      return redactorOf(page);
    },
  },
  {
    id: 'last-find-marks', title: 'Find in page: the round ends of match strokes', group: 'Floating cards and toolbars', source: ['src/components/modules/find/find-marks.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Find a word here, and a word there'));
      await page.locator('[data-blok-element-content] [contenteditable="true"]').first().click();
      await page.keyboard.press('ControlOrMeta+f');
      await page.getByTestId('find-input').fill('word');
      const marks = page.getByTestId('find-marks');

      await marks.locator('[data-blok-find-cap]').first().waitFor();
      // The layer is a 0x0 anchor at the page origin; a 1px box lets the law take it as the root.
      await marks.evaluate((el) => {
        (el as HTMLElement).style.setProperty('width', '1px');
        (el as HTMLElement).style.setProperty('height', '1px');
      });

      return marks;
    },
  },
  {
    id: 'last-presence', title: 'A peer\'s caret, name and face, and their agent\'s outline, name and face', group: 'Block states', source: ['src/components/modules/collaboration/presence-renderer.ts'],
    open: async (page) => {
      // presence.css stops the resting caret's endless pulse under reduced motion; the law waits for every animation.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const doc = await mountPeers(page);

      await forgeMcpAgent(page, doc);
      await page.getByTestId('last-b').locator('[contenteditable="true"]').first().click();
      await page.keyboard.type('Hello from Bea');
      await page.evaluate(async () => {
        const editors = (window as unknown as { __collabEditors: Record<string, { agent: { begin(o: unknown): { call(n: string, i: unknown): Promise<unknown> } } }> }).__collabEditors;
        const turn = editors['last-b'].agent.begin({ agent: { id: 'assistant', name: 'Assistant' } });

        await turn.call('blok_execute', { commands: [{ name: 'block.insert', args: { type: 'paragraph', data: { text: 'From the agent' }, position: 'end' } }] });
      });
      const a = page.getByTestId('last-a');

      await a.locator('[data-blok-presence-caret]').first().waitFor();
      await a.locator('[data-blok-agent-marker]').first().waitFor();
      await a.locator('[data-blok-presence-face][data-blok-presence-agent]').first().waitFor();
      await a.locator('[data-blok-presence-face]:not([data-blok-presence-agent])').first().waitFor();
      // The caret's name shows while the pointer is near the line.
      const caret = await a.locator('[data-blok-presence-caret]').first().boundingBox();

      if (caret === null) throw new Error('no caret');
      await page.mouse.move(caret.x + 1, caret.y + caret.height / 2);
      await a.locator('[data-blok-presence-caret-shown]').first().waitFor();
      // The agent's name shows for its first 3 seconds only; pin it so a slow run still sees it.
      await a.locator('[data-blok-agent-marker-label]').first().evaluate((flag) => flag.setAttribute('data-blok-agent-marker-shown', ''));

      return redactorOf(a);
    },
  },
);
