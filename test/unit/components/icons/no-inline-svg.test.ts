import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Regression guard: every SVG icon used in production code must live in the
 * shared icons layer (`src/components/icons/index.ts`).
 *
 * Rationale: inline `<svg>` literals scattered across tools make icons
 * impossible to audit, theme, or localize. A central registry also powers the
 * playground `/icons` gallery.
 *
 * Whitelisted exceptions:
 * - src/components/icons/index.ts            → the registry itself
 * - src/components/utils/key-icon.ts         → SVGs composed dynamically
 *                                              per keyboard glyph at runtime
 * - src/components/utils/media-preview-art.ts → the media empty-state and
 *                                              popover "Nothing found"
 *                                              illustrations: 200x120, tone
 *                                              fills, per-instance clip ids and
 *                                              animation hooks break the Blok
 *                                              Line contract the registry enforces
 * - src/components/utils/brand-marks.ts   → third-party brand marks (Simple
 *                                              Icons geometry, brand colours);
 *                                              trademarks drawn as their owners
 *                                              ship them, never Blok Line icons
 * - src/shared/tool-classes/page.ts       → a byte copy of IconPage20 for the
 *                                              view, which must not import the
 *                                              icons module (it would pull the
 *                                              shared icons chunk into view.mjs);
 *                                              tool-classes.test.ts pins it equal
 * - src/playground/presence-glyph-icons.ts → holds no drawing: it adds a size
 *                                              to the `<svg ` root of artwork
 *                                              decoded from presence.css, which
 *                                              owns it; a registry copy would drift
 * - src/tools/image/darkroom/markup-tray-art.ts → the Markup tray's standing
 *                                              tools and width cells, drawn
 *                                              from the live tip width and
 *                                              size, with masks and gradients
 * - src/tools/image/darkroom/shape-glyph.ts → the crop shape tiles: the Free
 *                                              tile is redrawn from the live
 *                                              crop, so none is a fixed export
 * - src/components/modules/assistant/bar-glyphs.ts → Stop's filled 10px
 *                                              square and Keep's eyes, part
 *                                              of Blok's face on a 30-unit box;
 *                                              neither is a Blok Line icon
 * - src/stories/** (Storybook story files)   → fixtures demonstrating the
 *                                              external custom-icon API
 * - JSDoc comments mentioning `<svg>...</svg>` as documentation
 */

const SRC = join(__dirname, '..', '..', '..', '..', 'src');

const ALLOWED_FILES = new Set([
  'components/icons/index.ts',
  'components/utils/key-icon.ts',
  'components/utils/media-preview-art.ts',
  'components/utils/brand-marks.ts',
  'shared/tool-classes/page.ts',
  'playground/presence-glyph-icons.ts',
  'tools/image/darkroom/markup-tray-art.ts',
  'tools/image/darkroom/shape-glyph.ts',
  'components/modules/assistant/bar-glyphs.ts',
]);

const ALLOWED_DIR_PREFIXES = [
  'stories' + sep,
];

const SOURCE_FILE_RE = /\.(ts|tsx|mts|cts|js|jsx)$/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    const s = statSync(full);

    const collectDir = (): string[] => walk(full);
    const collectFile = (): string[] => SOURCE_FILE_RE.test(entry) ? [full] : [];

    return s.isDirectory() ? collectDir() : collectFile();
  });
}

function isAllowed(relPath: string): boolean {
  const norm = relPath.split(sep).join('/');

  if (ALLOWED_FILES.has(relPath) || ALLOWED_FILES.has(norm)) return true;

  return ALLOWED_DIR_PREFIXES.some((prefix) => relPath.startsWith(prefix) || norm.startsWith(prefix.split(sep).join('/')));
}

/**
 * Strips JSDoc blocks (`/** ... *\/`) and whole-line `//` comments so example
 * SVG snippets quoted in documentation do not trip the guard. The regex form
 * is deliberate: a full JS tokenizer would be needed to safely strip every
 * comment flavor, but for this guard we only need to mask the places where
 * `<svg>` regularly appears as prose — JSDoc examples.
 */
function stripComments(src: string): string {
  return src
    .replace(/\/\*\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

describe('no inline <svg> outside icons layer', () => {
  const files = walk(SRC);

  const offenders: { file: string; lines: number[] }[] = [];

  for (const abs of files) {
    const rel = relative(SRC, abs);

    if (isAllowed(rel)) continue;

    const stripped = stripComments(readFileSync(abs, 'utf8'));

    if (!stripped.includes('<svg')) continue;

    const lines: number[] = [];

    stripped.split('\n').forEach((line, idx) => {
      if (line.includes('<svg')) lines.push(idx + 1);
    });

    if (lines.length > 0) offenders.push({ file: rel, lines });
  }

  it('finds zero offenders', () => {
    const report = offenders
      .map((o) => `  ${o.file}: line(s) ${o.lines.join(', ')}`)
      .join('\n');

    expect(
      offenders,
      `Inline <svg> found outside src/components/icons/index.ts.\n` +
      `Move each icon into the shared icons layer and import it.\n` +
      `Offenders:\n${report}`
    ).toEqual([]);
  });
});
