/**
 * Every rounded surface the rounding law opens: all menus in the menu geometry registry,
 * plus the cards, panels, toolbars and dialogs that registry does not hold (one file per area in `rounding/`).
 * `test/playwright/tests/ui/rounding-law.spec.ts` checks each one against the corner rules.
 * `test/unit/architecture/rounding-coverage-law.test.ts` fails when a file that builds one is missing here.
 */
import type { Locator, Page } from '@playwright/test';

import { MENU_SURFACES } from './menu-geometry-surfaces';
import { selectWord } from './menu-geometry/helpers';
import { surfaces as DATABASE_MENUS } from './rounding/database-menus';
import { surfaces as DATABASE_PANELS } from './rounding/database-panels';
import { surfaces as EDITOR } from './rounding/editor';
import { surfaces as MEDIA_AND_PAGES } from './rounding/media-and-pages';
import { surfaces as PHONE_SHEETS } from './rounding/phone-sheets';
import { surfaces as STATES_MEDIA } from './rounding/states-media';
import { surfaces as STATES_EDITOR } from './rounding/states-editor';
import { surfaces as STATES_DATABASE } from './rounding/states-database';
import { surfaces as STATES_LAST } from './rounding/states-last';

export interface RoundSurface {
  id: string;
  /** The files that build this surface, from the repo root. */
  source: string[];
  /** Opens the surface on a fresh test page and returns its card. */
  open: (page: Page) => Promise<Locator>;
  /** A modal dialog: its card takes the dialog corner. */
  dialog?: boolean;
  /** An in-flow block in some state: `open` returns its content wrapper, whose own box is not judged. */
  block?: boolean;
  /** A floating toolbar or bar: its root takes its height like any control, not the card corner. */
  toolbar?: boolean;
}

const INLINE_TOOLBAR: RoundSurface = {
  id: 'inline-toolbar',
  source: ['src/components/modules/toolbar/inline/index.ts'],
  open: async (page) => {
    await page.evaluate(async () => {
      const win = window as unknown as { Blok: new (config: unknown) => { isReady: Promise<void> }; blokInstance?: { isReady: Promise<void> } };
      const holder = document.createElement('div');

      holder.id = 'blok';
      holder.style.cssText = 'max-width:650px;margin:200px auto 0';
      document.body.appendChild(holder);
      win.blokInstance = new win.Blok({ holder, data: { blocks: [{ type: 'paragraph', data: { text: 'Format this word' } }] } });
      await win.blokInstance.isReady;
    });
    await selectWord(page, 'Format this word', 7, 11);
    const toolbar = page.getByTestId('inline-toolbar');

    await toolbar.waitFor();

    return toolbar.locator('[data-blok-popover-container]').first();
  },
};

/** Floating toolbars and bars (and the form's lone drop line). Notion's 28px code-block toolbar is 6, so these follow the height ladder. */
const TOOLBARS = new Set(['image-corner-toolbar', 'embed-hover-toolbar', 'block-toolbar-actions', 'file-preview-pill', 'db-selection-bar', 'video-small-sheet', 'page-cover-controls', 'page-header-actions', 'last-form-drop-zone', 'phone-tool-bar', 'phone-selection-bar']);

const fromExtra = (list: { id: string; group: string; source: string[]; open: (page: Page) => Promise<Locator> }[]): RoundSurface[] => list
  .map((s) => ({ id: s.id, source: s.source, open: s.open, dialog: s.group === 'Dialogs', block: s.group === 'Block states', toolbar: TOOLBARS.has(s.id) }));

const phoneSheet = (id: string, trigger: string, popover: string): RoundSurface => ({
  id,
  source: ['src/components/utils/popover/popover-mobile.ts'],
  dialog: true,
  open: async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(async () => {
      const win = window as unknown as { Blok: new (config: unknown) => { isReady: Promise<void> }; blokInstance?: { isReady: Promise<void> } };
      const holder = document.createElement('div');

      holder.id = 'blok';
      document.body.appendChild(holder);
      win.blokInstance = new win.Blok({ holder, data: { blocks: [{ type: 'paragraph', data: { text: 'A line' } }] } });
      await win.blokInstance.isReady;
    });
    await page.locator('[contenteditable="true"]').first().click();
    await page.getByTestId(trigger).click();
    const card = page.getByTestId(popover).locator('[data-blok-popover-container]').first();

    await card.waitFor();
    await card.evaluate((node) => Promise.allSettled(node.getAnimations().map((animation) => animation.finished)));

    return card;
  },
});

export const ROUND_SURFACES: RoundSurface[] = [
  INLINE_TOOLBAR,
  phoneSheet('phone-block-menu', 'settings-toggler', 'block-tunes-popover'),
  phoneSheet('phone-insert-menu', 'plus-button', 'toolbox-popover'),
  ...MENU_SURFACES.map((s) => ({ id: s.id, source: s.source, open: s.open })),
  ...fromExtra(EDITOR),
  ...fromExtra(DATABASE_PANELS),
  ...fromExtra(DATABASE_MENUS),
  ...fromExtra(MEDIA_AND_PAGES),
  ...fromExtra(PHONE_SHEETS),
  ...fromExtra(STATES_MEDIA),
  ...fromExtra(STATES_EDITOR),
  ...fromExtra(STATES_DATABASE),
  ...fromExtra(STATES_LAST),
];
