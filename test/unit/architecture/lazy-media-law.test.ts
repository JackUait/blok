/**
 * Lazy media law: a picture below the screen must not slow down the first load.
 *
 * An <img> starts its download the moment it gets an address, attached or not,
 * unless `loading="lazy"` is already there. So every picture a document can hold
 * is made by createLazyImage (src/components/utils/near-viewport.ts), or sets
 * `loading` itself, before the address. A picture that shows only after a click,
 * or always sits at the top, may start at once: give the file a reason below.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_DIR = resolve(__dirname, '../../../src');

/** Files that make a picture which starts at once, by path. Every entry MUST carry a reason. */
const EAGER: Record<string, string> = {
  'components/ui/person-avatar.ts': 'menus and cards open on screen; a to-do asks for the lazy one',
  'tools/page/icon-node.ts': 'menus open on screen; blocks, mentions and breadcrumbs ask for the lazy one',
  'components/modules/assistant/live-preview.ts': 'draws only data: pictures, which reach no server',
  'components/modules/pageTitle/cover-control.ts': 'the page cover is the top of the page',
  'components/utils/notifier/draw.ts': 'a notice is always on screen',
  'shared/clipboard-html.ts': 'made in an inert document, for its HTML text',
  'tools/database/cells/files-editor.ts': 'the open file editor',
  'tools/database/cells/person-editor.ts': 'the open person picker',
  'tools/database/database-card-drawer.ts': 'the cover of the opened page',
  'tools/database/database-table-menus.ts': 'the open row menu',
  'tools/file/card/card-objects.ts': 'drawn after whenNearViewport let the card read its file',
  'tools/file/docx/drawing.ts': 'the opened file preview',
  'tools/file/pptx/renderer/ImageRenderer.ts': 'the opened file preview',
  'tools/file/pptx/renderer/Shape3DRenderer.ts': 'the opened file preview',
  'tools/image/darkroom/compare.ts': 'the opened picture editor',
  'tools/image/darkroom/filter-strip.ts': 'the opened picture editor',
  'tools/image/darkroom/index.ts': 'the opened picture editor',
  'tools/image/darkroom/markup-panel.ts': 'the opened picture editor',
  'tools/image/darkroom/motion.ts': 'the opened picture editor',
  'tools/image/error-state.ts': 'the preview of a file the user just picked',
  'tools/image/ui.ts': 'the opened full-screen picture; the block itself is lazy',
};

const MADE = /createElement\([^)]*'img'\)/g;
const MARKED = /\.setAttribute\('loading', 'lazy'\)|\bloading = 'lazy'/g;

const files = readdirSync(SRC_DIR, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts') && !/^(playground|stories)[\\/]/.test(file))
  .map((file) => ({ file, code: readFileSync(join(SRC_DIR, file), 'utf8') }));

/** Files where a picture is made more often than it is marked lazy. */
const eagerFiles = files
  .filter(({ code }) => (code.match(MADE)?.length ?? 0) > (code.match(MARKED)?.length ?? 0))
  .map(({ file }) => file)
  .sort();

describe('lazy media law', () => {
  it('every picture a document can hold waits for the screen', () => {
    expect(eagerFiles).toEqual(Object.keys(EAGER).sort());
  });

  it('every exemption has a reason', () => {
    expect(Object.values(EAGER).filter((reason) => reason.trim() === '')).toEqual([]);
  });

  // One shared observer decides what is near; a second one would ignore the hold of the first screen.
  it('only the shared part and the listed files watch the screen themselves', () => {
    const watchers = files.filter(({ code }) => code.includes('new IntersectionObserver(')).map(({ file }) => file).sort();

    expect(watchers).toEqual([
      // Start or stop motion that is already drawn.
      'components/modules/assistant/character/index.ts',
      // Asks whether a failure notice may show.
      'components/modules/mediaFailures.ts',
      'components/utils/near-viewport.ts',
      'tools/audio/error-scenes/stage.ts',
      // Pages inside an opened preview.
      'tools/file/pdf/pdf-thumbs.ts',
      'tools/file/pdf/pdf-view.ts',
      'tools/video/error-screen.ts',
    ]);
  });
});
