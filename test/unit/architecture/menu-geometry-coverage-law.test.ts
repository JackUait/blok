/**
 * Menu geometry coverage law: every menu is checked by the menu geometry law.
 *
 * CLAUDE.md "Menu geometry mantra": every menu has the bones 4 · 12 · 40 · 28.
 * `test/playwright/tests/ui/menu-geometry-law.spec.ts` opens each menu in its registry and measures it.
 * This test finds every file in `src/` that builds a menu and fails until that file is named in a
 * registry entry's `source`, so a new menu cannot ship unchecked.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const SRC = join(ROOT, 'src');
/** The registry: one file, plus one file per area under `menu-geometry/`. */
const REGISTRY = join(ROOT, 'test/playwright/fixtures/menu-geometry-surfaces.ts');
const REGISTRY_DIR = join(ROOT, 'test/playwright/fixtures/menu-geometry');

/** A file builds a menu when it constructs a popover or marks a list as a menu or listbox. */
const MENU_FINGERPRINT = /new (?:PopoverDesktop|PopoverMobile|PopoverClass|CellPopover|DatabaseViewPopover|DatabasePropertyTypePopover)\(|'role', '(?:menu|listbox|menuitem|menuitemradio|menuitemcheckbox|option)'|role: '(?:menu|listbox|menuitem|menuitemradio|menuitemcheckbox|option)'|role="(?:menu|listbox|menuitem|option)"/;

/** Files that match but build no menu of their own. Each says why. */
const NOT_A_MENU: Record<string, string> = {
  'src/components/utils/popover/popover-abstract.ts': 'the popover itself; every menu built on it is listed',
  'src/components/utils/popover/popover-desktop.ts': 'the popover itself; nested submenus are listed with their parents',
  'src/tools/database/cells/cell-popover.ts': 'the cell editors\' shared card; each editor is listed',
  'src/components/utils/popover/components/popover-item/popover-item-default/popover-item-default.ts': 'the shared row; the menus it sits in are listed',
};

/**
 * Menus not yet in the registry, with the lane bringing them under the law.
 * Debt: remove an entry when its menu is registered and green. Never add one for a new menu.
 */
const PENDING: Record<string, string> = {
  'src/components/inline-tools/inline-tool-link.ts': 'core lane: link card, Ask AI, find, paste, tabs, code, audio menus',
  'src/components/inline-tools/inline-tool-ask-ai.ts': 'core lane: link card, Ask AI, find, paste, tabs, code, audio menus',
  'src/components/modules/assistant/assistant-bar.ts': 'core lane: link card, Ask AI, find, paste, tabs, code, audio menus',
  'src/components/modules/find/find-bar.ts': 'core lane: link card, Ask AI, find, paste, tabs, code, audio menus',
  'src/components/modules/toolbar/index.ts': 'core lane: link card, Ask AI, find, paste, tabs, code, audio menus',
  'src/components/utils/overflow-list.ts': 'core lane: link card, Ask AI, find, paste, tabs, code, audio menus',
  'src/tools/audio/controls.ts': 'core lane: link card, Ask AI, find, paste, tabs, code, audio menus',
  'src/tools/code/index.ts': 'core lane: link card, Ask AI, find, paste, tabs, code, audio menus',
  'src/tools/link/paste-menu/controller.ts': 'core lane: link card, Ask AI, find, paste, tabs, code, audio menus',
  'src/tools/tabs/index.ts': 'core lane: link card, Ask AI, find, paste, tabs, code, audio menus',
  'src/tools/database/database-property-menu.ts': 'database lane: shared-popover database menus',
  'src/tools/database/database-table-menus.ts': 'database lane: shared-popover database menus',
  'src/tools/database/database-tab-bar.ts': 'database lane: shared-popover database menus',
  'src/tools/database/database-view-controls.ts': 'database lane: shared-popover database menus',
  'src/tools/database/database-view-popover.ts': 'database lane: shared-popover database menus',
  'src/tools/database/index.ts': 'database lane: shared-popover database menus',
  'src/tools/database/database-card-drawer.ts': 'database lane: shared-popover database menus',
  'src/tools/database/database-rollup-setup.ts': 'database lane: shared-popover database menus',
  'src/tools/database/database-dashboard-editor.ts': 'database lane: shared-popover database menus',
  'src/tools/database/database-pinned-group-modal.ts': 'database lane: shared-popover database menus',
  'src/tools/database/page-layout-builder.ts': 'database lane: shared-popover database menus',
  'src/tools/database/database-map-view.ts': 'database lane: shared-popover database menus',
  'src/tools/database/database-comments.ts': 'database lane: shared-popover database menus',
  'src/tools/database/cells/date-editor.ts': 'database lane: cell editors and panels',
  'src/tools/database/cells/files-editor.ts': 'database lane: cell editors and panels',
  'src/tools/database/cells/option-editing.ts': 'database lane: cell editors and panels',
  'src/tools/database/cells/options-editor.ts': 'database lane: cell editors and panels',
  'src/tools/database/cells/person-editor.ts': 'database lane: cell editors and panels',
  'src/tools/database/cells/relation-editor.ts': 'database lane: cell editors and panels',
  'src/tools/database/cells/select-editor.ts': 'database lane: cell editors and panels',
  'src/tools/database/cells/text-editor.ts': 'database lane: cell editors and panels',
  'src/tools/database/database-panel.ts': 'database lane: cell editors and panels',
  'src/tools/database/database-view-settings-panel.ts': 'database lane: cell editors and panels',
  'src/tools/database/database-formula-editor.ts': 'database lane: cell editors and panels',
  'src/tools/database/database-comment-mention-menu.ts': 'database lane: cell editors and panels',
  'src/tools/database/database-comments-panel.ts': 'database lane: cell editors and panels',
  'src/tools/video/controls.ts': 'blok-9f: the video Paper settings card, rebuilt on the menu tokens',
};

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);

  if (entry.isDirectory()) {
    return entry.name === 'playground' || entry.name === 'stories' ? [] : walk(path);
  }

  return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [path] : [];
});

const menuFiles = (): string[] => walk(SRC)
  .filter((file) => MENU_FINGERPRINT.test(readFileSync(file, 'utf8')))
  .map((file) => relative(ROOT, file))
  .sort();

/** Every `source: [...]` path in the registry files. */
const registeredSources = (): Set<string> => {
  const parts = existsSync(REGISTRY_DIR) ? readdirSync(REGISTRY_DIR).filter((name) => name.endsWith('.ts')).map((name) => join(REGISTRY_DIR, name)) : [];
  const files = [REGISTRY, ...parts];
  const sources = new Set<string>();

  for (const file of files) {
    for (const list of readFileSync(file, 'utf8').matchAll(/source:\s*\[([^\]]*)\]/g)) {
      for (const path of list[1].matchAll(/'([^']+)'/g)) {
        sources.add(path[1]);
      }
    }
  }

  return sources;
};

describe('menu geometry coverage law', () => {
  it('every file that builds a menu is in the menu geometry registry', () => {
    const registered = registeredSources();
    const missing = menuFiles().filter((file) => !registered.has(file) && !(file in NOT_A_MENU) && !(file in PENDING));

    expect(missing, 'add each menu to test/playwright/fixtures/menu-geometry-surfaces.ts with its opening steps').toEqual([]);
  });

  it('every registry source exists, and every exemption still builds a menu', () => {
    const files = new Set(menuFiles());
    const gone = [...registeredSources()].filter((file) => !existsSync(join(ROOT, file)));
    const stale = [...Object.keys(NOT_A_MENU), ...Object.keys(PENDING)].filter((file) => !files.has(file));

    expect(gone, 'a registry source was renamed or deleted').toEqual([]);
    expect(stale, 'an exempt or pending file no longer builds a menu: drop it').toEqual([]);
  });

  it('a pending menu is not also registered', () => {
    const registered = registeredSources();

    expect(Object.keys(PENDING).filter((file) => registered.has(file))).toEqual([]);
  });
});
