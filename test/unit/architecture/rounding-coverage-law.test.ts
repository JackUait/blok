/**
 * Rounding coverage law: every floating surface is checked by the rounding law.
 *
 * CLAUDE.md "Corner rules". `test/playwright/tests/ui/rounding-law.spec.ts` opens each surface in
 * `test/playwright/fixtures/rounding-surfaces.ts` and judges every rounded element in it.
 * This test finds every file in `src/` that builds a menu, panel, picker, card, toast, hint or dialog,
 * and fails until that file is a `source` of some registered surface.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const SRC = join(ROOT, 'src');
const FIXTURES = join(ROOT, 'test/playwright/fixtures');
const REGISTRY_FILES = [
  join(FIXTURES, 'rounding-surfaces.ts'),
  ...['rounding', 'menu-geometry'].flatMap((dir) => readdirSync(join(FIXTURES, dir)).filter((n) => n.endsWith('.ts')).map((n) => join(FIXTURES, dir, n))),
];

/**
 * A file builds a surface when it constructs one of Blok's floating parts, or marks an element as a
 * menu, listbox, dialog, tooltip or toolbar.
 */
const FINGERPRINT = new RegExp([
  String.raw`new (?:PopoverDesktop|PopoverMobile|PopoverInline|PopoverClass|CellPopover|DatabaseViewPopover|DatabasePropertyTypePopover|DatabasePanel|EmojiPicker|PagePicker)\(`,
  String.raw`\b(?:openModalDialog|promoteToTopLayer|databaseMenu|popoverOrSheet|sheetOver|sheetAround)\(`,
  String.raw`['"]role['"],\s*['"](?:menu|listbox|menuitem|menuitemradio|menuitemcheckbox|option|dialog|alertdialog|tooltip|toolbar)['"]`,
  String.raw`role:\s*['"](?:menu|listbox|menuitem|menuitemradio|menuitemcheckbox|option|dialog|alertdialog|tooltip|toolbar)['"]`,
  String.raw`role=["'](?:menu|listbox|menuitem|menuitemradio|menuitemcheckbox|option|dialog|alertdialog|tooltip|toolbar)["']`,
].join('|'));

/** Files that match but build no surface of their own. Each says why. */
const NOT_A_SURFACE: Record<string, string> = {
  'src/components/utils/popover/popover-abstract.ts': 'the popover itself; every surface built on it is listed',
  'src/components/utils/popover/popover-desktop.ts': 'the popover itself; nested submenus are listed with their parents',
  'src/components/utils/popover/popover-sheet.ts': 'the popover as a sheet; each menu that opens as one is listed',
  'src/components/utils/popover/components/popover-item/popover-item-default/popover-item-default.ts': 'the shared row; the menus it sits in are listed',
  'src/tools/database/cells/cell-popover.ts': 'the cell editors\' shared card; each editor is listed',
  'src/components/utils/modal-dialog.ts': 'the shared dialog shell; each dialog built on it is listed',
  'src/tools/database/database-calendar-view.ts': 'a dragged row\'s copy, over its own popover; it copies the row\'s shape',
  'src/tools/database/peek-page-pan.ts': 'the peek page\'s scroll bar; the scrollbar corner law owns it',
  'src/tools/image/darkroom/motion.ts': 'the veil and shell of the image editor\'s open animation; the editor itself is listed',
};

const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);

  if (entry.isDirectory()) {
    return entry.name === 'playground' || entry.name === 'stories' ? [] : walk(path);
  }

  return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [path] : [];
});

const surfaceFiles = (): string[] => walk(SRC)
  .filter((file) => FINGERPRINT.test(stripComments(readFileSync(file, 'utf8'))))
  .map((file) => relative(ROOT, file))
  .sort();

const registeredSources = (): Set<string> => new Set(REGISTRY_FILES
  .flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/source:\s*\[([^\]]*)\]/g)].map((list) => list[1]))
  .flatMap((list) => [...list.matchAll(/'([^']+)'/g)].map((path) => path[1])));

describe('rounding coverage law', () => {
  it('every file that builds a floating surface is in the rounding registry', () => {
    const registered = registeredSources();
    const missing = surfaceFiles().filter((file) => !registered.has(file) && !(file in NOT_A_SURFACE));

    expect(missing, 'add each surface to test/playwright/fixtures/rounding-surfaces.ts (or a file in rounding/) with its opening steps').toEqual([]);
  });

  it('every exemption still matches, so the list cannot rot', () => {
    const files = new Set(surfaceFiles());

    expect(Object.keys(NOT_A_SURFACE).filter((file) => !files.has(file))).toEqual([]);
  });
});
