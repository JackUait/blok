/**
 * iOS zooms the page into a focused field whose text is under 16px. So every field's own rule takes the larger of
 * its size and --blok-touch-text, which is 0 with a mouse and 16px for a finger. Zoom itself is never locked.
 *
 * A new field fails here until it is in FIELDS. Its size rule is then checked by that name.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import postcss, { type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '../../../src');
const TOKEN = 'var(--blok-touch-text)';

/** Nobody sees text in it: a file picker, a slider, a tick box, a hidden field of 16px. */
const UNTYPED = 'untyped';
/** No size of its own: it takes the one of `input` and `textarea` in preflight.css. */
const PLAIN = 'plain';
/** Its size is in its classes, in the same file or the constants.ts beside it. */
const CLASSES = 'classes';

/** Text drawn on a picture. Its size is part of the drawing. */
const ON_PICTURE = 'on a picture';

/** The fields each file makes, in order: the attribute or class that its size rules name. A shared field has one per place, split by "|". */
const FIELDS: Record<string, string[]> = {
  'components/inline-tools/inline-tool-annotation.ts': [CLASSES, CLASSES],
  'components/inline-tools/inline-tool-equation.ts': [CLASSES],
  'components/inline-tools/inline-tool-link.ts': ['data-blok-field', 'data-blok-field'],
  'components/modules/assistant/assistant-bar.ts': ['data-blok-field'],
  'components/modules/find/find-bar.ts': [PLAIN, PLAIN],
  'components/modules/find/index.ts': [UNTYPED],
  'components/modules/pageTitle/cover-control.ts': [UNTYPED, 'data-blok-field'],
  'components/modules/paste/google-docs-preprocessor.ts': [UNTYPED],
  'components/utils/inline-rename.ts': ['data-blok-database-card-title-input|data-blok-database-gallery-title-input|data-blok-database-list-title-input|data-blok-database-tab-rename-input|data-blok-database-timeline-title-input|data-blok-tabs-rename-input'],
  'components/utils/media-empty-state.ts': ['blok-media-empty__embed-input', UNTYPED],
  'components/utils/notifier/draw.ts': [CLASSES],
  'components/utils/open-when-loaded.ts': [UNTYPED],
  'components/utils/popover/components/search-input/search-input.ts': [PLAIN],
  'tools/audio/controls.ts': [UNTYPED, UNTYPED],
  'tools/audio/ui.ts': [UNTYPED],
  'tools/callout/emoji-picker/index.ts': [PLAIN],
  'tools/code/index.ts': [CLASSES],
  'tools/database/cells/date-editor.ts': ['data-blok-database-date-input', 'data-blok-database-date-time', 'data-blok-database-date-zone-search'],
  'tools/database/cells/files-editor.ts': [UNTYPED, 'data-blok-database-files-link-input', 'data-blok-database-file-rename'],
  'tools/database/cells/option-editing.ts': ['data-blok-database-option-name'],
  'tools/database/cells/options-editor.ts': ['data-blok-database-options-add-input'],
  'tools/database/cells/person-editor.ts': ['data-blok-database-person-search'],
  'tools/database/cells/relation-editor.ts': ['data-blok-database-relation-search'],
  'tools/database/cells/select-editor.ts': ['data-blok-database-select-search'],
  'tools/database/cells/text-editor.ts': ['data-blok-database-cell-input'],
  'tools/database/database-autofill-setup.ts': ['data-blok-database-autofill-instructions'],
  'tools/database/database-button-menu.ts': [PLAIN],
  'tools/database/database-card-drawer.ts': ['data-blok-database-drawer-title'],
  'tools/database/database-comments-panel.ts': ['data-blok-database-comment-input', UNTYPED],
  'tools/database/database-csv-import-dialog.ts': [UNTYPED],
  'tools/database/database-filter-chip.ts': ['data-blok-database-select-search', 'data-blok-database-chip-date-input'],
  'tools/database/database-form-share.ts': ['data-blok-database-panel-input'],
  'tools/database/database-form-view.ts': ['data-blok-database-form-header-title|data-blok-database-form-header-description', PLAIN, PLAIN, 'data-blok-database-form-option-name', UNTYPED, 'data-blok-database-form-checkbox-label', UNTYPED, 'data-blok-database-form-question-name'],
  'tools/database/database-formula-editor.ts': ['data-blok-field'],
  'tools/database/database-map-view.ts': ['data-blok-database-map-no-place-search'],
  'tools/database/database-new-source-panel.ts': [PLAIN],
  'tools/database/database-panel.ts': ['data-blok-database-panel-input'],
  'tools/database/database-pinned-group-modal.ts': ['data-blok-database-group-modal-search-input'],
  'tools/database/database-property-menu.ts': ['data-blok-database-property-menu-name-input', 'data-blok-database-property-description', 'data-blok-field', 'data-blok-field'],
  'tools/database/database-property-type-popover.ts': ['data-blok-database-property-name-input', 'data-blok-database-property-type-search-input'],
  'tools/database/database-template-gallery.ts': ['data-blok-database-tpl-gallery-search'],
  'tools/database/database-template-menu.ts': [PLAIN, PLAIN, PLAIN],
  'tools/database/database-view-controls.ts': ['data-blok-database-search-input'],
  'tools/database/index.ts': [PLAIN],
  'tools/database/page-layout-builder.ts': [PLAIN],
  'tools/file/pdf/pdf-find.ts': ['data-blok-field'],
  'tools/file/pdf/pdf-password.ts': ['data-blok-field'],
  'tools/image/alt-popover.ts': ['data-blok-field'],
  'tools/image/darkroom/dial.ts': ['blok-darkroom__dial-input'],
  'tools/image/darkroom/markup-editor.ts': [ON_PICTURE],
  'tools/link/embed/index.ts': ['blok-embed-empty__input'],
  'tools/list/dom-builder.ts': [UNTYPED, UNTYPED],
  'tools/table/table-fullscreen.ts': [PLAIN],
  'tools/video/controls.ts': [UNTYPED, UNTYPED],
  'tools/video/peg-wire.ts': [UNTYPED],
  'tools/video/speed-entry.ts': ['blok-audio-controls__speed-entry-input|blok-video-controls__speed-entry-input'],
  'tools/video/speed-wire.ts': [UNTYPED],
  'tools/video/ui.ts': [UNTYPED],
};

const paths = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((file) => !/^(playground|stories)\//.test(file));
const read = (file: string): string => readFileSync(join(SRC, file), 'utf8');

const MADE = /(?:createElement|\.make|\bel|\bbuild)(?:<[^>]*>)?\(\s*(?:\w+ \? '\w+' : |\w+ \? (?='(?:input|textarea)'))?'(?:input|textarea)'|'<input role="spinbutton"/g;

/** The last part of a selector, without what :not() rules out. */
const subject = (selector: string): string => {
  const plain = selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '');
  const depth = { now: 0, cut: 0 };

  [...plain].forEach((letter, at) => {
    depth.now += Number('(['.includes(letter)) - Number(')]'.includes(letter));
    if (depth.now === 0 && ' >+~'.includes(letter)) {
      depth.cut = at + 1;
    }
  });

  return plain.slice(depth.cut);
};

const isAboutField = (rule: Rule, names: readonly string[]): boolean => rule.selectors.map(subject).some((one) =>
  !/::[\w-]+$/.test(one) && (/(?:^|[(,\s&])(?:input|textarea)(?![\w-])/.test(one) || names.some((name) => one.includes(`[${name}]`) || one.includes(`[${name}=`) || one.endsWith(`.${name}`))));

/** Size rules of fields that a finger would zoom into. 16px and more is safe as it is. */
const small = (css: string, names: readonly string[]): string[] => {
  const found: string[] = [];

  postcss.parse(css).walkRules((rule) => {
    if (!isAboutField(rule, names)) {
      return;
    }
    const sizes = (rule.nodes ?? []).flatMap((node) => (node.type === 'decl' && /^font(?:-size)?$/.test(node.prop) ? [node.value] : []));
    const last = sizes.at(-1);

    if (last !== undefined && !last.includes(TOKEN) && !(parseFloat(last) >= 16 && last.endsWith('px'))) {
      found.push(`${rule.selector.replace(/\s+/g, ' ')} { ${last} }`);
    }
  });

  return found;
};

describe('touch field text law', () => {
  it('catches a small field and lets a safe one pass', () => {
    expect(small('[a] > input { font: inherit } [b] { font-size: 13px } button { font: inherit } [c] input::before { font-size: 9px } [d]:not(input) { font-size: 9px }', ['b']))
      .toEqual(['[a] > input { inherit }', '[b] { 13px }']);
    expect(small(`textarea { font: inherit; font-size: max(1em, ${TOKEN}) } [b] { font-size: 24px }`, ['b'])).toEqual([]);
  });

  it('knows every field in the code', () => {
    const made = Object.fromEntries(paths.filter((file) => file.endsWith('.ts'))
      .map((file) => [file, read(file).match(MADE)?.length ?? 0] as const).filter(([, count]) => count > 0));

    expect(Object.fromEntries(Object.entries(FIELDS).map(([file, names]) => [file, names.length]))).toEqual(made);
  });

  it('every size rule of a field reads the token', () => {
    const names = Object.values(FIELDS).flat().flatMap((name) => name.split('|')).filter((name) => ![UNTYPED, PLAIN, CLASSES, ON_PICTURE].includes(name));

    expect(paths.filter((file) => file.endsWith('.css')).flatMap((file) => small(read(file), names).map((one) => `${file} ${one}`))).toEqual([]);
  });

  it('no field gets a small size from its classes', () => {
    const classes = (file: string): string => {
      const beside = file.replace(/[^/]+$/, 'constants.ts');

      return read(file) + (paths.includes(beside) ? read(beside) : '');
    };
    const wrong = Object.entries(FIELDS)
      .filter(([file, names]) => classes(file).split(TOKEN).length - 1 < names.filter((name) => name === CLASSES).length)
      .map(([file]) => file);

    expect(wrong).toEqual([]);
  });

  it('the token is 0 with a mouse and 16px for a finger', () => {
    const values: string[] = [];

    postcss.parse(read('styles/phone-tokens.css')).walkDecls('--blok-touch-text', (decl) => {
      const query = decl.parent?.parent;

      values.push(`${query?.type === 'atrule' && 'params' in query ? String(query.params) : 'always'}: ${decl.value}`);
    });

    expect(values).toEqual(['always: 0px', '(hover: none) and (pointer: coarse): 16px']);
  });
});
