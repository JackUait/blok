import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ARCHITECTURE LAW — on a Mac, Control belongs to the text.
 *
 * Control+D deletes a letter there, Control+E goes to the end of the line. A key
 * handler that reads "Cmd or Ctrl" by hand takes those keys. Ask `isModKey`
 * (src/components/utils/mod-key.ts), or register a named `Shortcut`.
 *
 * Asking whether NO modifier is held (`!event.metaKey && !event.ctrlKey`) is fine.
 */

const SRC_ROOT = join(__dirname, '../../../src');

/** The pair on its own. In a longer list (`|| event.altKey`) it asks for any modifier, not for Cmd. */
const HAND_WRITTEN = /(?<!\|\|\s*)\b\w+\.(?:metaKey \|\| \w+\.ctrlKey|ctrlKey \|\| \w+\.metaKey)\b(?!\s*\|\|)/g;

/** File → how many hand-written reads it may have, and why. */
const ALLOWED: Record<string, { count: number; why: string }> = {
  'components/utils/mod-key.ts': { count: 1, why: 'The rule itself, for systems other than the Mac.' },
  'components/utils/history-keys.ts': { count: 1, why: 'Undo keys of systems other than the Mac.' },
  'components/utils/shortcut.ts': { count: 1, why: 'A tool that names CTRL takes Control on a Mac on purpose.' },
  'components/modules/ui.ts': { count: 1, why: 'A click on a link, not a key.' },
  'components/modules/blockEvents/composers/blockSelectionKeys.ts': { count: 1, why: 'Skips SelectionFormat when no chord is held; it checks the keys itself.' },
  'components/modules/blockEvents/composers/keyboardNavigation.ts': { count: 1, why: 'Only stands down: the arrow handlers leave the chord alone.' },
  'components/modules/editing/early-input.ts': { count: 1, why: 'Only stands down: a letter is typing when no chord is held.' },
  'components/modules/uiControllers/controllers/gesture.ts': { count: 1, why: 'Any held key ends a typing step.' },
  'tools/database/database-calendar-view.ts': { count: 1, why: 'A click on an event, not a key.' },
  'tools/database/database-timeline-view.ts': { count: 1, why: 'A click on a row title, not a key.' },
  'tools/database/database-formula-field.ts': { count: 1, why: 'Only stands down: Tab types a tab when nothing is held.' },
  'tools/file/pdf/pdf-view.ts': { count: 1, why: 'Browsers send a trackpad pinch as a wheel with Control.' },
  'tools/image/darkroom/index.ts': { count: 1, why: 'Only stands down: ? and Space act when nothing is held.' },
  'tools/image/darkroom/markup-editor.ts': { count: 1, why: 'Only stands down: a letter picks a tool when nothing is held.' },
};

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = join(dir, entry.name);

  if (entry.isDirectory()) {
    return entry.name === 'playground' || entry.name === 'stories' ? [] : sources(full);
  }

  return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [ full ] : [];
});

describe('Control on a Mac', () => {
  it('no key handler reads Cmd or Ctrl by hand', () => {
    const found = Object.fromEntries(sources(SRC_ROOT)
      .map((file) => [ relative(SRC_ROOT, file), (readFileSync(file, 'utf8').match(HAND_WRITTEN) ?? []).length ] as const)
      .filter(([, count]) => count > 0));

    expect(found).toEqual(Object.fromEntries(Object.entries(ALLOWED).map(([ file, { count } ]) => [ file, count ])));
  });
});
