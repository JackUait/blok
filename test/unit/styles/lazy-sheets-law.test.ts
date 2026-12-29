/**
 * Lazy sheets (src/components/utils/lazy-styles.ts) must compile exactly like
 * main.css. A plain `.css?inline` file skips the Tailwind optimize step, so it
 * loses the browser fallbacks (color-mix and friends) main.css gets. The
 * `@tailwind utilities source(none)` line is what makes @tailwindcss/vite take
 * the file: it emits no utilities, but runs the same optimizer.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

import { DATABASE_DRAWINGS } from '../../../src/components/ui/toolbox-preview';

import { lazyEntries } from './helpers/read-main-css';

const MAIN_CSS = resolve(__dirname, '../../../src/styles/main.css');
const LOADER = resolve(__dirname, '../../../src/components/utils/lazy-styles.ts');

const localImports = (file: string): string[] =>
  [...readFileSync(file, 'utf-8').matchAll(/@import\s+['"](\.[^'"]+)['"]/g)].map(([, spec]) => resolve(dirname(file), spec));

describe('lazy sheets law', () => {
  it.each(lazyEntries().map((entry) => [basename(entry), entry]))('%s goes through the Tailwind optimizer', (_name, entry) => {
    expect(readFileSync(entry, 'utf-8')).toMatch(/^@tailwind utilities source\(none\);$/m);
  });

  it.each(lazyEntries().map((entry) => [basename(entry), entry]))('%s is loaded by lazy-styles.ts', (name) => {
    expect(readFileSync(LOADER, 'utf-8')).toContain(`import('../../styles/lazy/${name}?inline')`);
  });

  it('every marker rule in main.css names a lazy sheet, or a part its entry starts', () => {
    const markersIn = (file: string): RegExpMatchArray[] =>
      [...readFileSync(file, 'utf-8').matchAll(/\[data-blok-sheet='([^']+)'\] \{ --blok-sheet: ([^;]+); \}/g)];
    const names = lazyEntries().flatMap((entry) => [basename(entry, '.css'), ...markersIn(entry).map(([, part]) => part)]);
    const markers = markersIn(MAIN_CSS);

    expect(markers.filter(([, name, value]) => name !== value || !names.includes(name))).toEqual([]);
    expect(readFileSync(MAIN_CSS, 'utf-8').match(/data-blok-sheet/g)?.length ?? 0).toBe(markers.length);
    expect([...names].sort()).toEqual(markers.map(([, name]) => name).sort());
  });

  it.each(lazyEntries().map((entry) => [basename(entry), entry]))('%s numbers its parts in order', (file, entry) => {
    const name = basename(file, '.css');
    const parts = [...readFileSync(entry, 'utf-8').matchAll(/\[data-blok-sheet='([^']+)'\]/g)].map(([, part]) => part);

    expect(parts).toEqual(parts.map((_part, index) => `${name}-${index + 2}`));
  });

  it('the preview sheet, which comes in after the blocks, registers no property: Tailwind adds a rule for every element then', () => {
    const entry = lazyEntries().filter((file) => basename(file) === 'block-preview.css');

    expect(entry).toHaveLength(1);
    expect(eagerCss(entry[0])).toContain('blok-preview-video-second');
    expect(eagerCss(entry[0])).not.toContain('@property');
  });

  it('the preview sheets come in after the blocks, so their markers are the last rules of main.css', () => {
    expect(readFileSync(MAIN_CSS, 'utf-8').trimEnd().endsWith("[data-blok-sheet='preview-motion'] { --blok-sheet: preview-motion; }\n[data-blok-sheet='block-preview'] { --blok-sheet: block-preview; }")).toBe(true);
  });

  it('every rule of the preview sheet hangs on a class: Firefox restyles every block for one on attributes alone', () => {
    const entry = lazyEntries().filter((file) => basename(file) === 'block-preview.css');
    const selectors: string[] = [];

    postcss.parse(eagerCss(entry[0])).walkRules((rule) => {
      selectors.push(...rule.selectors);
    });

    expect(selectors.length).toBeGreaterThan(500);
    expect(selectors.filter((selector) => !selector.startsWith('.blok-toolbox-preview'))).toEqual([]);
  });

  it('the preview animations are in the sheet a page loads before editing: WebKit restyles every block for a late one', () => {
    const [sheet, motion] = ['block-preview.css', 'preview-motion.css']
      .map((name) => eagerCss(resolve(dirname(MAIN_CSS), 'lazy', name)));
    const defined = [...motion.matchAll(/@keyframes ([\w-]+)/g)].map(([, name]) => name);
    const used = [...sheet.matchAll(/(blok-preview-(?:text|lists|structure|media|database)-[\w-]+)/g)].map(([, name]) => name);

    expect(sheet).not.toContain('@keyframes');
    expect(postcss.parse(motion).nodes.filter((node) => node.type === 'rule')).toEqual([]);
    expect(defined.length).toBeGreaterThan(50);
    expect(defined.filter((name) => !used.includes(name))).toEqual([]);
  });

  it('the toolbox preview knows every drawing that reads the database sheet', () => {
    const previewDir = resolve(__dirname, '../../../src/styles/block-preview');
    const databaseDrawings = readFileSync(resolve(previewDir, 'database.css'), 'utf-8');
    const named = new Set([...databaseDrawings.matchAll(/data-blok-preview='([a-z-]+)'/g)].map(([, name]) => name));
    const others = [...readdirSync(previewDir).filter((file) => file !== 'database.css'), '../block-preview.css']
      .filter((file) => readFileSync(resolve(previewDir, file), 'utf-8').includes('--blok-database-'));

    expect([...named].sort()).toEqual([...DATABASE_DRAWINGS].sort());
    expect(others).toEqual([]);
  });

  // Tailwind gives a sheet with a @property an `@layer properties` block, with values for
  // browsers that do not know the rule. A sheet with an @layer that lands between two others
  // makes Chrome lay out the whole page. main.css holds these rules.
  it.each(lazyEntries().map((entry) => [basename(entry), entry]))('%s registers no property and names no layer', (_name, entry) => {
    expect(eagerCss(entry).match(/^\s*@(?:property|layer)\b.*$/gm) ?? []).toEqual([]);
  });

  it('main.css does not also import a lazy sheet', () => {
    const lazySheets = lazyEntries().flatMap(localImports);
    const eager = localImports(MAIN_CSS);

    expect(eager.filter((file) => lazySheets.includes(file))).toEqual([]);
  });
});

/** main.css with its local imports inlined, without any lazy sheet: what every page pays for at load. */
const eagerCss = (file: string, seen = new Set<string>()): string => {
  if (seen.has(file)) return '';
  seen.add(file);

  return readFileSync(file, 'utf-8').replace(/@import\s+['"](\.[^'"]+)['"]\s*;?/g, (_match, spec: string) => eagerCss(resolve(dirname(file), spec), seen));
};

describe('media and Ask AI CSS load lazily', () => {
  const eager = eagerCss(MAIN_CSS);

  it.each([
    ['darkroom.css', '.blok-darkroom__stage'],
    ['markup-panel.css', '.blok-darkroom__markup-rail'],
    ['markup-editor.css', '.blok-markup-selection'],
    ['alt-popover.css', '.blok-image-alt-popover'],
    ['media-empty.css', '.blok-media-empty__card'],
    ['image.css', '.blok-image-inner'],
    ['video.css', '.blok-video-controls'],
    ['audio.css', '.blok-audio-cover'],
    ['embed.css', '.blok-embed-window'],
    ['bookmark.css', '.blok-bookmark__wash'],
    ['file.css', '.blok-file-card'],
    ['assistant.css', '[data-blok-assistant-reply]'],
    ['ask-ai-menu.css', '[data-blok-ask-ai-toggle]'],
    ['ask-ai-icons.css', '[data-blok-ask-ai-draw]'],
  ])('%s is not in the eager sheet', (_file, selector) => {
    expect(eager).not.toContain(selector);
  });

  it('keeps the shared invalid-field rule eager: the link tool, find bar and database fields use it', () => {
    expect(eager).toContain(':where([data-blok-interface], [data-blok-popover], [data-blok-top-layer]) [aria-invalid="true"] {');
  });
});
