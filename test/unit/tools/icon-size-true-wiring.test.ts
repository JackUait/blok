/**
 * A 16 px icon uses its own 16-unit drawing; a 20 or 24 px icon uses the
 * 20-unit one (icons README, "Size-true rules"). The sizes live in CSS, which
 * jsdom does not apply, so this pins which export each place draws.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(resolve(__dirname, '../../../', path), 'utf-8');

/** [file, code that must be there, why] */
const WIRING: [string, string, string][] = [
  ['src/tools/tabs/index.ts', 'add.innerHTML = IconPlus16;', 'tabs add button, 16 px'],
  ['src/tools/table/table-fullscreen.ts', '${IconMinus16}</button>', 'size stepper minus, 16 px'],
  ['src/tools/table/table-fullscreen.ts', '${IconPlus16}</button>', 'size stepper plus, 16 px'],
  ['src/tools/table/table-fullscreen.ts', '`${IconHash16}${', 'size mode button, 16 px'],
  ['src/tools/table/table-fullscreen.ts', '`${IconTable16}${', 'size mode button, 16 px'],
  ['src/tools/table/table-fullscreen.ts', 'header.innerHTML = `${IconTable20}<span', 'full screen header, 20 px'],
  ['src/tools/table/table-fullscreen.ts', '`${IconCross20}<kbd>Esc</kbd>` : IconExpandDiagonal20', 'full screen toggle, 20 px'],
  ['src/tools/callout/emoji-picker/index.ts', 'clearSearch.innerHTML = IconCross16;', 'emoji search clear, 16 px'],
  ['src/tools/callout/emoji-picker/index.ts', 'glyphEl.innerHTML = IconEmojiNavSmile20;', 'empty emoji stage, 24 px'],
  ['src/playground/page-tree.ts', 'close.innerHTML = IconCross16;', 'pages panel close, 16 px'],
  ['src/playground/page-tree.ts', "node.kind === 'database' ? IconTable20 : IconPage20;", 'page tree icon, 20 px'],
  ['src/playground/page-tree.ts', 'toggle.innerHTML = IconChevronRight20;', 'page tree toggle, 20 px'],
  ['src/playground/history-drawer.ts', "icon(IconBookmark16, 'pg-history__mark-icon')", 'history bookmark, 16 px'],
  ['src/playground/history-drawer.ts', "icon(IconChevronRight16, 'pg-history__more-icon')", 'history more, 16 px'],
  ['src/playground/history-drawer.ts', "icon(IconChevronDown16, 'pg-history__group-chevron')", 'history grouping, 16 px'],
  ['src/playground/history-changes.ts', 'icon.innerHTML = IconChevronLeft16;', 'history back, 16 px'],
  ['src/playground/updates-feed.ts', 'open.innerHTML = IconRotateLeft16;', 'update open, 16 px'],
];

describe('size-true icon wiring', () => {
  it.each(WIRING)('%s draws %s (%s)', (file, code) => {
    expect(read(file)).toContain(code);
  });

  it('the page hover card keeps a 1.25 px line on its 24 px icon', () => {
    const source = read('src/tools/page/hover-preview.ts');

    expect(source).toContain('[&_svg]:size-6');
    expect(source).toContain('[&_svg_[stroke-width]]:[stroke-width:1.0417px]');
  });

  it('the history drawer draws no 20-unit check at 16 px', () => {
    const source = read('src/playground/history-drawer.ts');

    expect(source).not.toMatch(/icon\(IconCheck20, /);
    expect(source.match(/icon\(IconCheck16, 'pg-history__check'\)/g)).toHaveLength(2);
  });
});
