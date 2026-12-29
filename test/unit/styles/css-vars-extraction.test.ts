import { describe, it, expect } from 'vitest';
import { readMainCss } from './helpers/read-main-css';

/**
 * CSS custom property extraction audit.
 *
 * These tests are introduced RED as part of Phase 1 of the
 * CSS variables extraction spec (docs/superpowers/specs/2026-04-18-css-vars-extraction-design.md).
 *
 * Each rule flips GREEN as the matching extraction batch lands in Phase 2:
 *   R1 — batches B1 (colors) + B4 (shadows)
 *   R2 — batches B2, B3, B7 (lengths + typography lengths)
 *   R3 — enforced continuously from B1 onwards
 *   R4 — enforced continuously from B1 onwards
 *
 * Source used: src/styles/main.css (author CSS, pre-Tailwind-compile).
 * This avoids depending on a `yarn build` step inside the unit test runner
 * and matches the pattern used in test/unit/styles/preflight.test.ts.
 */

const css = readMainCss();

/**
 * Lines that belong to the palette / token-definition blocks and are therefore
 * allowed to contain raw literals. Extraction batches declare new `--blok-*`
 * vars here; direct-usage literals elsewhere are the violation.
 *
 * The inventory spec (§1, §6) identifies three blocks:
 *   A. `:root { ... }`               — light theme palette
 *   B. `@media (prefers-color-scheme: dark) :root { ... }` — dark media query
 *   C. `[data-blok-interface=blok][data-blok-theme=dark] { ... }` — dark attr
 *
 * Each block's literal-allowed range is detected by regex on the source.
 */
type Range = { start: number; end: number };

function findBlockRanges(source: string): Range[] {
  /**
   * A "palette block" is any CSS rule whose body contains at least one
   * `--blok-*:` declaration. That includes:
   *   - `:root { ... }`
   *   - `[data-blok-interface], [data-blok-popover] { ... }`
   *   - `:root:not([data-blok-theme="light"]) [data-blok-interface] { ... }`
   *   - `[data-blok-theme="dark"] [data-blok-interface] { ... }`
   *   - any future variant we introduce
   *
   * Detecting by content (not selector) keeps the audit resilient as the
   * selector strategy evolves.
   */
  const ranges: Range[] = [];
  for (let i = 0; i < source.length; i++) {
    if (source[i] !== '{') continue;
    const closeIdx = findMatchingBrace(source, i);
    if (closeIdx === -1) continue;
    const body = source.slice(i + 1, closeIdx);
    // Any custom-property declaration marks this as a token-definition block
    // (`:root`, scoped palette roots, `@theme`, dark-theme overrides, etc).
    // `--_blok-*` is a private per-element variable; its block defines values too.
    if (/--_?[a-z][\w-]*\s*:/.test(body)) {
      ranges.push({ start: i, end: closeIdx });
    }
    // Don't jump past this block — nested palette blocks (e.g. :root inside
    // @media) must also be detected.
  }
  return ranges;
}

function findMatchingBrace(source: string, openIdx: number): number {
  let depth = 0;

  for (let i = openIdx; i < source.length; i++) {
    if (source[i] === '{') {
      depth++;
      continue;
    }
    if (source[i] !== '}') continue;
    depth--;
    if (depth === 0) return i;
  }

  return -1;
}

function lineOf(source: string, idx: number): number {
  return source.slice(0, idx).split('\n').length;
}

function inAnyRange(idx: number, ranges: Range[]): boolean {
  return ranges.some((r) => idx >= r.start && idx <= r.end);
}

/**
 * Strip comment blocks so regex matches ignore commented-out example values.
 * Newlines inside comments are preserved so that source positions and line
 * numbers computed from the stripped buffer still match the original file.
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, (match) =>
    match.replace(/[^\n]/g, ' '),
  );
}

const sourceClean = stripComments(css);
const tokenRanges = findBlockRanges(sourceClean);
// Mask colors encode alpha; SVG cursors are not CSS theme colors.
const paintedColorSource = sourceClean
  .replace(/cursor:\s*url\((["'])data:[\s\S]*?\1\)/g, (match) => match.replace(/[^\n]/g, ' '))
  .replace(/(?:-webkit-)?mask-image\s*:[^;]*;/g, (match) => match.replace(/[^\n]/g, ' '));

/**
 * Keywords that look like colors but are not extractable literals.
 */
const COLOR_KEYWORD_ALLOWLIST = new Set([
  'transparent',
  'currentColor',
  'currentcolor',
  'inherit',
  'initial',
  'unset',
  'revert',
  'none',
]);

// ---------------------------------------------------------------------------
// R1 — No raw color literal appears outside a palette block.
// ---------------------------------------------------------------------------

describe('R1 — colors must live in palette blocks', () => {
  const colorPatterns = [
    { kind: 'hex', regex: /#[0-9a-fA-F]{3,8}\b/g },
    { kind: 'rgba', regex: /\brgba?\s*\([^)]*\)/g },
    { kind: 'hsla', regex: /\bhsla?\s*\([^)]*\)/g },
  ];

  for (const { kind, regex } of colorPatterns) {
    it(`no raw ${kind} literal outside palette / token blocks`, () => {
      const violations: Array<{ line: number; match: string }> = [];

      for (const m of paintedColorSource.matchAll(regex)) {
        const idx = m.index;
        if (inAnyRange(idx, tokenRanges)) continue;

        // A relative color (`hsl(from var(--x) …)`) is computed from a token, not a literal.
        if (/^(rgba?|hsla?)\s*\(\s*from\s/.test(m[0])) continue;

        // Allowlist: literal lives inside a `var(--x, <literal>)` fallback.
        // Fallbacks are acceptable short-term but flagged by R3/R4 later.
        // Long enough for Notion's longest token names.
        const pre = paintedColorSource.slice(Math.max(0, idx - 80), idx);
        if (/var\(\s*--[\w-]+\s*,\s*$/.test(pre)) continue;

        violations.push({ line: lineOf(sourceClean, idx), match: m[0] });
      }

      expect(
        violations,
        `Expected 0 ${kind} violations, found ${violations.length}:\n${violations
          .map((v) => `  line ${v.line}: ${v.match}`)
          .join('\n')}`,
      ).toEqual([]);
    });
  }

  it('no named color keyword (black/white/etc) used as value outside palette', () => {
    const namedRegex =
      /:\s*(black|white|red|blue|green|gray|grey|silver|purple|yellow|orange|pink|aqua|fuchsia|lime|maroon|navy|olive|teal)\b/g;
    const violations: Array<{ line: number; match: string }> = [];

    for (const m of paintedColorSource.matchAll(namedRegex)) {
      const idx = m.index;
      if (inAnyRange(idx, tokenRanges)) continue;
      if (COLOR_KEYWORD_ALLOWLIST.has(m[1])) continue;
      violations.push({ line: lineOf(sourceClean, idx), match: m[0].trim() });
    }

    expect(violations).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// R2 — No non-zero length literal appears >= 2 times outside var definitions.
// ---------------------------------------------------------------------------

function collectLength(
  literal: string,
  absIdx: number,
  buckets: Map<string, number[]>,
): void {
  if (/^-?0+(?:\.0+)?(?:px|rem|em|%|vh|vw|vmin|vmax|ch)$/.test(literal)) return;
  if (inAnyRange(absIdx, tokenRanges)) return;

  const existing = buckets.get(literal);

  if (existing) {
    existing.push(lineOf(sourceClean, absIdx));
  } else {
    buckets.set(literal, [lineOf(sourceClean, absIdx)]);
  }
}

describe('R2 — repeated length literals in themeable properties must be tokenised', () => {
  /**
   * Scope: enforces on `padding`, `margin`, `gap`, `border-radius`,
   * `border-width`, and the four `border-*-width` properties. These are the
   * properties a theme consumer typically wants to rescale.
   *
   * Out of scope (allowed to remain literal):
   *   - `box-shadow` offsets and blur radii (visual-effect composition, B4).
   *   - Pixel-exact layout primitives (widths, heights, positions).
   *   - Pseudo-element `top` / `left` / `margin-left` positioning.
   */
  const THEMEABLE_PROPERTIES = [
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'padding-inline', 'padding-inline-start', 'padding-inline-end',
    'padding-block', 'padding-block-start', 'padding-block-end',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'margin-inline', 'margin-inline-start', 'margin-inline-end',
    'margin-block', 'margin-block-start', 'margin-block-end',
    'gap', 'row-gap', 'column-gap',
    'border-radius',
    'border-top-left-radius', 'border-top-right-radius',
    'border-bottom-left-radius', 'border-bottom-right-radius',
    'border-width',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
  ];
  const themeablePattern = new RegExp(
    `(?<![-\\w])(${THEMEABLE_PROPERTIES.join('|')})\\s*:\\s*([^;]+)`,
    'g',
  );
  // These margins center fixed-size parts or match the heading's fixed mt-px.
  const FIXED_GEOMETRY = new Set([
    '[data-blok-component="callout"] button:has(+ [data-blok-toggle-children] > [data-blok-place~="first"] :is(h1, h2, h3))|margin-top',
    '[data-blok-tool="video"] .blok-video-controls__speed-needle|margin-left',
    '[data-blok-tool="video"] .blok-video-controls__speed-needle::before|margin-left',
    // Centres the 20px title "Aa" over the 16px column icon slot.
    '[data-blok-database-table-column-icon][data-type="title"] svg|margin',
    // Notion's 61px "And" starts 1px left of the 60px "Where" column, so both rows' buttons line up.
    '[data-blok-database-filter-conjunction]|margin-inline-start',
    // r20-cc-list-style.raw: the card's trash sits 6 down, 1 border plus 5, so the card is 100 tall.
    '[data-blok-database-color-rule]|padding',
    // notion-motion.md Round 51 §3: the Name cell reaches 1px into the next column, so its editor is 280.
    '[data-blok-database-timeline-table-title]|margin-inline-end',
    // notion-motion.md Round 76 §6: the grouped view ends 12 under its last "+ New"; the scroller's 1px makes up the rest.
    '[data-blok-database-timeline-canvas][data-grouped-lanes]|padding-block-end',
  ]);

  it('no non-zero length repeats across themeable-property declarations', () => {
    const lengthRegex = /\b-?\d*\.?\d+(?:px|rem|em|%|vh|vw|vmin|vmax|ch)\b/g;
    const buckets = new Map<string, number[]>();

    for (const m of sourceClean.matchAll(themeablePattern)) {
      // Skip declarations that are already a single var() call — the
      // end-state we're chasing.
      if (/^\s*var\(/.test(m[2])) continue;

      const ruleOpen = sourceClean.lastIndexOf('{', m.index);
      const selector = sourceClean.slice(sourceClean.lastIndexOf('}', ruleOpen) + 1, ruleOpen).trim();

      if (FIXED_GEOMETRY.has(`${selector}|${m[1]}`)) continue;

      const valueStart = m.index + m[0].indexOf(m[2]);

      for (const lm of m[2].matchAll(lengthRegex)) {
        collectLength(lm[0], valueStart + lm.index, buckets);
      }
    }

    const repeated = [...buckets.entries()]
      .filter(([, lines]) => lines.length >= 2)
      .map(([lit, lines]) => ({ literal: lit, count: lines.length, lines: lines.slice(0, 5) }))
      .sort((a, b) => b.count - a.count);

    expect(
      repeated,
      `Expected 0 repeated themeable length literals, found ${repeated.length}. Top 10:\n${repeated
        .slice(0, 10)
        .map((r) => `  ${r.literal} × ${r.count} (first lines: ${r.lines.join(', ')})`)
        .join('\n')}`,
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// R3 — Every `var(--blok-*)` reference must correspond to a declared var.
// ---------------------------------------------------------------------------
//
// The inverse of the original rule: catch typos and vars that were renamed
// without updating their callers. Declaration-only vars are intentional here
// — they expose the palette as a public API for consumer themes, even when
// main.css itself never references them.

/**
 * Vars supplied by consumers or set on an element at runtime are not
 * declared in the stylesheet.
 */
const DANGLING_VAR_ALLOWLIST = new Set([
  // Published by a rounded container for the child at its corner (radius
  // nesting rule); children fall back to their own role token.
  '--blok-radius-inner',
  // Consumer-supplied font-family; falls back to --blok-font-sans.
  '--blok-font-family',
  // Consumer-supplied content column cap; falls back to --max-width-content.
  '--blok-content-max-width',
  // Consumer-supplied end-side editor gutter; falls back to 0px. (The start
  // side is declared in main.css with a 56px default.)
  '--blok-editor-gutter-end',
  // Consumer-supplied column shrink floor; falls back to 0 (a column may be
  // dragged all the way to collapse). Deliberately NOT declared on the
  // [data-blok-columns] container the way --blok-column-gutter is — a
  // container declaration would shadow a host setting it on an outer wrapper.
  '--blok-column-min-width',
  // Ask AI gap sizes: gap.ts writes them inline on the holder, only while the matching side attribute is set.
  '--blok-ai-gap',
  '--blok-ai-gap-start',
  // Consumer-supplied title size of an open row; falls back to 40px/48px.
  '--blok-row-title-size',
  '--blok-row-title-line-height',
  // Consumer-supplied heading typography; fall back to the HEADER_LEVELS Tailwind defaults.
  '--blok-heading-1-font-size',
  '--blok-heading-2-font-size',
  '--blok-heading-3-font-size',
  '--blok-heading-4-font-size',
  '--blok-heading-5-font-size',
  '--blok-heading-6-font-size',
  '--blok-heading-line-height',
  '--blok-heading-font-weight',
  '--blok-heading-margin-top',
  '--blok-heading-margin-bottom',
  // Consumer-supplied spacing above embed blocks; falls back to 0px.
  '--blok-embed-margin-top',
  // Consumer-supplied list indents; fall back to 0px. Checklist token falls
  // back to the general list token so checklists follow it unless overridden.
  '--blok-list-padding-start',
  '--blok-checklist-padding-start',
  // Consumer-supplied block wrapper padding (read-only hosts tighten block
  // rhythm with these); fall back to the historical per-tool values
  // (blok-block/header: 7px/7px/2px, quote: 0.2em vertical, callout: 5px
  // vertical). Deliberately never declared in the palette — a wrapper
  // declaration would shadow ancestor-level host overrides via
  // nearest-ancestor custom-property inheritance (--blok-placeholder-color
  // precedent).
  '--blok-block-padding-top',
  '--blok-block-padding-bottom',
  '--blok-block-padding-inline',
  // Consumer-supplied empty-block placeholder color; falls back to
  // --blok-gray-text. Deliberately never declared in the palette — a wrapper
  // declaration would shadow ancestor-level host overrides via
  // nearest-ancestor custom-property inheritance.
  '--blok-placeholder-color',
  // Set at runtime on the find hop chip by hop() (modules/find/find-motion.ts):
  // the field's type, so the flying word lands already in it. The chip only exists in flight.
  '--blok-find-hop-land-family',
  '--blok-find-hop-land-weight',
  '--blok-find-hop-land-style',
  '--blok-find-hop-land-color',
  // Set at runtime on the image figure by syncMediaHeight (tools/image/media-height.ts):
  // the picture's own height, so the ring, dots, readout and alt pill skip the caption row.
  // Every read carries a fallback for the moment before the image has loaded.
  '--blok-image-media-height',
  // Set at runtime on the failed-upload card by renderErrorState (tools/image/error-state.ts):
  // how far the resend bar had filled, so it drains back from there. Reads fall back to 0%.
  '--blok-image-drain-from',
  // Set at runtime on the table's full-screen button by onRootPointerMove (tools/table/table-fullscreen.ts):
  // the table's top corner. Reads fall back to the old spot before the first pointer move.
  '--blok-table-toggle-end',
  '--blok-table-toggle-top',
  // Set at runtime on a brand mark by brandMarkElement (components/utils/brand-mark-services.ts):
  // the brand colour of its app icon tile. Reads fall back for ink marks, which have none.
  '--blok-brand-mark-color',
  // Consumer-supplied per-block font sizes (config.style.fontSize, or any
  // --blok-* channel: style.tokens / editor.tokens.set() / plain CSS). Each
  // falls back to that block's historical size, so an unconfigured editor is
  // byte-identical. Deliberately never declared in the palette, for the same
  // nearest-ancestor-shadowing reason as the block-padding tokens above.
  '--blok-checklist-font-size',
  '--blok-list-font-size',
  // Read by the callout-body precedence rule (callout → paragraph → inherit);
  // the other class-based scenarios live in Tailwind utilities, not main.css.
  '--blok-callout-font-size',
  '--blok-paragraph-font-size',
  '--blok-table-font-size',
  '--blok-table-comfortable-font-size',
  '--blok-image-caption-font-size',
  '--blok-video-caption-font-size',
  '--blok-audio-caption-font-size',
  '--blok-file-caption-font-size',
  '--blok-embed-caption-font-size',
  '--blok-bookmark-title-font-size',
  '--blok-bookmark-description-font-size',
  '--blok-bookmark-link-font-size',
  // The loading controller sets this on the skeleton before it animates.
  '--blok-skeleton-delay',
  // Video controls set these on the ruler, ticks and preset row.
  '--blok-speed-pos',
  '--blok-speed-puck',
  '--blok-speed-step-px',
  '--blok-speed-tick',
  // Set at runtime on the video figure by syncSize (tools/video/controls.ts): the frame's own
  // height, so the resize handles skip the caption row. The read falls back to 100% before it is measured.
  '--blok-video-frame-h',
  // Set at runtime on a Move to tree row by buildTreeOption (tools/page/page-picker.ts): its depth.
  '--blok-page-picker-depth',
]);

describe('R3 — every var() reference resolves to a declared token', () => {
  it('every var(--blok-*) call targets a var declared somewhere in main.css', () => {
    const declRegex = /^\s*(--blok-[\w-]+)\s*:/gm;
    const declared = new Set<string>();
    for (const m of sourceClean.matchAll(declRegex)) declared.add(m[1]);

    const usedRegex = /var\(\s*(--blok-[\w-]+)/g;
    const used = new Set<string>();
    for (const m of sourceClean.matchAll(usedRegex)) used.add(m[1]);

    const dangling = [...used]
      .filter((name) => !declared.has(name) && !DANGLING_VAR_ALLOWLIST.has(name))
      .sort();

    expect(
      dangling,
      `Expected every var(--blok-*) reference to hit a declared token. Dangling (${dangling.length}):\n${dangling
        .slice(0, 20)
        .map((n) => `  ${n}`)
        .join('\n')}`,
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// R4 — No --blok-* var is redefined outside the known palette blocks.
// ---------------------------------------------------------------------------

describe('editor gutter default', () => {
  it('declares --blok-editor-gutter-start: 56px on :where([data-blok-interface])', () => {
    expect(css).toMatch(
      /:where\(\[data-blok-interface\]\)\s*\{[^}]*--blok-editor-gutter-start:\s*56px/,
    );
  });

  it('declares the default before the controls-hidden collapse so the collapse still wins', () => {
    const defaultIdx = css.search(/:where\(\[data-blok-interface\]\)\s*\{[^}]*--blok-editor-gutter-start:\s*56px/);
    const controlsHiddenIdx = css.search(/:where\(\[data-blok-controls-hidden\]\)\s*\{[^}]*--blok-editor-gutter-start:\s*0px/);
    expect(defaultIdx).toBeGreaterThan(-1);
    expect(controlsHiddenIdx).toBeGreaterThan(-1);
    expect(defaultIdx).toBeLessThan(controlsHiddenIdx);
  });
});

describe('list padding indirection', () => {
  it('routes list padding through --_blok-list-pad with a checklist-specific override', () => {
    expect(css).toMatch(
      /\[data-list-style\]\s*\{[^}]*--_blok-list-pad:\s*var\(--blok-list-padding-start,\s*0px\)/,
    );
    expect(css).toMatch(
      /\[data-list-style=['"]checklist['"]\]\s*\{[^}]*--_blok-list-pad:\s*var\(--blok-checklist-padding-start,\s*var\(--blok-list-padding-start,\s*0px\)\)/,
    );
  });
});

describe('R4 — var redefinitions restricted to palette blocks', () => {
  it('no --blok-* declaration appears outside palette / token blocks', () => {
    const declRegex = /(^|\n|\{)\s*(--blok-[\w-]+)\s*:/g;
    const violations: Array<{ line: number; name: string }> = [];

    for (const m of sourceClean.matchAll(declRegex)) {
      // Locate the start of the declaration (the `--blok-*` identifier).
      const declStart = m.index + m[0].indexOf('--blok-');
      if (inAnyRange(declStart, tokenRanges)) continue;
      violations.push({ line: lineOf(sourceClean, declStart), name: m[2] });
    }

    expect(
      violations,
      `Expected no --blok-* declarations outside palette blocks. Violations (${violations.length}):\n${violations
        .slice(0, 20)
        .map((v) => `  line ${v.line}: ${v.name}`)
        .join('\n')}`,
    ).toEqual([]);
  });
});
