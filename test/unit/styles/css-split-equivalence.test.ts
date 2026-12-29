/**
 * Golden-snapshot equivalence test for the main.css split refactor.
 *
 * Produces a normalized, cascade-order-preserving dump of every rule reachable
 * from src/styles/main.css via local @import. Each split step must keep this
 * snapshot byte-identical — otherwise the visual cascade has shifted even if
 * the files compile.
 *
 * Covers:
 *   1. Rule set equivalence (selectors + declarations + at-rule wrappers).
 *   2. Source-order preservation (declarations remain in emission order;
 *      rules are listed in resolved-@import order).
 *   3. @keyframes name uniqueness (silent shadow = silent breakage).
 *   4. Total authored CSS byte budget.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Declaration } from 'postcss';
import postcss from 'postcss';

import { lazyEntries, withLazySheets } from './helpers/read-main-css';

const STYLES_ROOT = resolve(__dirname, '../../../src/styles');
const ENTRY = resolve(STYLES_ROOT, 'main.css');

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

/**
 * Recursively inline local @import statements (./ or ../) starting from the
 * entry file. Package imports (e.g. 'tailwindcss/utilities.css') are skipped
 * because their output is part of the framework, not the blok surface under
 * refactor.
 */
function inlineLocalImports(filePath: string, seen = new Set<string>()): string {
  if (seen.has(filePath)) return '';
  seen.add(filePath);
  const source = readFileSync(filePath, 'utf-8');
  const baseDir = dirname(filePath);

  return source.replace(
    /@import\s+['"]([^'"]+)['"]\s*;?/g,
    (match, spec: string) => {
      if (!spec.startsWith('.')) return match;
      const resolved = resolve(baseDir, spec);

      return `\n/* <<< inlined ${spec} */\n${inlineLocalImports(resolved, seen)}\n/* >>> end ${spec} */\n`;
    }
  );
}

function normalizeValue(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

type RuleRecord = {
  path: string;
  selector: string;
  declarations: Array<{ prop: string; value: string; important: boolean }>;
};

/**
 * Walk every Rule node, capturing the chain of enclosing at-rules (media,
 * supports, layer) so the snapshot distinguishes `.x{color:red}` inside and
 * outside `@media (prefers-color-scheme: dark)`.
 */
function buildRuleIndex(css: string): RuleRecord[] {
  const root = postcss.parse(css);
  const records: RuleRecord[] = [];

  function visit(node: postcss.Container, pathParts: string[]): void {
    node.each((child) => {
      if (child.type === 'rule') {
        const rule = child;
        const declarations: RuleRecord['declarations'] = [];

        rule.walkDecls((decl: Declaration) => {
          declarations.push({
            prop: decl.prop,
            value: normalizeValue(decl.value),
            important: decl.important === true,
          });
        });
        records.push({
          path: pathParts.join(' > '),
          selector: normalizeValue(rule.selector),
          declarations,
        });
      } else if (child.type === 'atrule') {
        const atrule = child;
        // @keyframes live in the global animation-name namespace and do not
        // participate in the cascade. They are snapshotted separately so
        // extraction can regroup them into a dedicated file.
        if (atrule.name === 'keyframes' || atrule.name === '-webkit-keyframes') return;
        const header = `@${atrule.name} ${normalizeValue(atrule.params)}`.trim();

        if (atrule.nodes) {
          visit(atrule, [...pathParts, header]);
        } else {
          // Leaf at-rule (e.g. @import unresolved, @charset) — record as pseudo-rule.
          records.push({
            path: pathParts.join(' > '),
            selector: header,
            declarations: [],
          });
        }
      }
    });
  }
  visit(root, []);

  return records;
}

type KeyframeRecord = {
  name: string;
  body: string;
};

function buildKeyframeIndex(css: string): KeyframeRecord[] {
  const root = postcss.parse(css);
  const records: KeyframeRecord[] = [];

  root.walkAtRules((atrule) => {
    if (atrule.name !== 'keyframes' && atrule.name !== '-webkit-keyframes') return;
    const steps: string[] = [];

    atrule.walkRules((stepRule) => {
      const decls: string[] = [];

      stepRule.walkDecls((decl) => {
        decls.push(`${decl.prop}: ${normalizeValue(decl.value)}${decl.important ? ' !important' : ''}`);
      });
      steps.push(`${normalizeValue(stepRule.selector)} { ${decls.join('; ')} }`);
    });
    records.push({
      name: normalizeValue(atrule.params),
      body: steps.join('\n  '),
    });
  });
  records.sort((a, b) => a.name.localeCompare(b.name));

  return records;
}

function collectKeyframeNames(css: string): string[] {
  const root = postcss.parse(css);
  const names: string[] = [];

  root.walkAtRules((atrule) => {
    if (atrule.name === 'keyframes' || atrule.name === '-webkit-keyframes') {
      names.push(normalizeValue(atrule.params));
    }
  });

  return names;
}

function serializeSnapshot(records: RuleRecord[]): string {
  return records
    .map((rec) => {
      const header = rec.path ? `[${rec.path}] ${rec.selector}` : rec.selector;
      const body = rec.declarations
        .map((d) => `  ${d.prop}: ${d.value}${d.important ? ' !important' : ''};`)
        .join('\n');

      return `${header} {\n${body}\n}`;
    })
    .join('\n\n');
}

function localImportedByteBudget(filePath: string, seen = new Set<string>()): number {
  if (seen.has(filePath)) return 0;
  seen.add(filePath);
  const source = readFileSync(filePath, 'utf-8');
  const baseDir = dirname(filePath);
  let total = statSync(filePath).size;

  for (const match of source.matchAll(/@import\s+['"]([^'"]+)['"]/g)) {
    const spec = match[1];

    if (!spec.startsWith('.')) continue;
    total += localImportedByteBudget(resolve(baseDir, spec), seen);
  }

  return total;
}

describe('main.css split — cascade-preserving equivalence', () => {
  const seen = new Set<string>();
  const inlined = withLazySheets(inlineLocalImports(ENTRY, seen), (filePath) => inlineLocalImports(filePath, seen));

  it('rule set + source order matches the golden snapshot', async () => {
    const records = buildRuleIndex(inlined);
    const serialized = serializeSnapshot(records);

    await expect(serialized).toMatchFileSnapshot(
      resolve(__dirname, '__snapshots__/main-css-rules.snap.txt')
    );
  });

  it('every @keyframes name is defined exactly once', () => {
    const names = collectKeyframeNames(inlined);
    const duplicates = names.filter((n, idx) => names.indexOf(n) !== idx);

    expect(duplicates).toEqual([]);
  });

  it('@keyframes bodies match the golden snapshot (name-sorted, order-independent)', async () => {
    const records = buildKeyframeIndex(inlined);
    const serialized = records
      .map((r) => `@keyframes ${r.name} {\n  ${r.body}\n}`)
      .join('\n\n');

    await expect(serialized).toMatchFileSnapshot(
      resolve(__dirname, '__snapshots__/main-css-keyframes.snap.txt')
    );
  });

  it('total local CSS byte size stays within the measured budget', () => {
    // Pre-split baseline captured 2026-04-22 immediately before the split refactor
    // started. Overhead budget covers per-file headers/comments added during
    // extraction plus later feature additions (crop-modal close animation,
    // image caption readOnly carve-out, [data-blok-top-layer] scope selectors,
    // image loading shimmer placeholder + keyframes (#41), columns tool:
    // columns.css + vertical drop-indicator rules + column-enter keyframes +
    // inline-popover instant-open rule, embed tool: embed.css full-width figure
    // + edge resize-handle rules + hover toolbar (alignment/caption/open-original/
    // more popover) + caption field rules, bookmark tool: bookmark.css Notion-style
    // link preview card + placeholder states, file tool: file.css Airbnb-style
    // attachment card + coral icon tile + dropzone empty state + segmented
    // upload/link tabs + uploading/error states + card hover/press animations +
    // text/code/markdown preview modal styles (loading, pre, md, raw/render
    // toggle, error+download, task-list items) + editorial markdown document
    // typography (heading scale, reading column, styled tables/code/quotes,
    // segmented Rendered/Raw control) + advanced markdown preview features
    // (GitHub alert callouts in 5 semantic palette colours + footnotes trailer
    // styling)), embed tool empty state: hero card (glyph + label + URL pill
    // with inline submit + ↵ reveal + read-only chip), media empty state:
    // tab-swap height/cross-fade animation clip rule, video tool: video.css
    // (Airbnb-style media frame + caption + alignment + resize handles + error
    // state + custom Airbnb-inspired player controls: click-to-toggle media,
    // bottom scrim, coral scrubber, time, volume cluster, fullscreen) +
    // always-on video-player palette tokens in colors.css + YouTube-parity
    // player upgrades (buffered/loaded bar + hover time tooltip + bottom mini
    // progress, gear settings popover for speed/loop/sleep/stable-volume, view
    // modes: picture-in-picture + theater cinema-width breakout + ambient glow
    // canvas, polish: idle auto-hide + centre play disc + buffering spinner +
    // elapsed/remaining time toggle + focus-visible rings + right-click context
    // menu + stats-for-nerds overlay) + --blok-video-buffered token + ambient
    // glow play/pause fade (data-active opacity transition so the bloom fades in
    // on play and out on pause instead of freezing the last frame).
    // Video settings-menu visual upgrade: frosted-glass edge + leading icon glyphs
    // per row (speed/loop) + sculpted selected-speed wash + spring check +
    // reduced-motion-gated entrance + brighter hover values.
    // Video settings-menu fixes: figure-mounted menu (escapes the media overflow clip
    // so it spills out of a short player) + --blok-video-control-bg-active token for the
    // selected gear/theater/PiP toggle fill.
    // Video speed-submenu entry cascade: blok-video-menu-rise keyframe + reduced-motion
    // -gated per-row staggered animation (--row index) so the rate list lifts into place
    // instead of snapping in as a rigid block.
    // Video "Minimal" glow level: new default ambient-glow intensity (data-glow="minimal"
    // opacity rule) — a barely-there bloom, sits below "Less".
    // Video speed-submenu morph redesign: layered depth-swap (parked pane recedes —
    // fades + scale(0.92) — while the entering pane pushes forward, so the view-switch
    // reads as depth rather than a flat sideways slide) + spring track-slide with mild
    // overshoot + longer 320ms height/slide so the motion is actually legible at real
    // speed + transform-only rise keyframe (rows lift instead of fade-stacking).
    // Video YouTube-style speed control: replaced the discrete radio list with a live
    // readout + round −/＋ steppers + a continuous 0.05-step slider (JS-driven fill via
    // --blok-speed-pct) + a row of preset chips (0.5×/1×/1.5×/2×, "Normal" caption under
    // 1×); section-staggered settle on submenu entry.
    // Video custom fullscreen surface: caption surfaced as a top title bar (YouTube-style
    // scrim + typography, fading with the control bar) + inline-width override so a
    // resized player fills the whole screen in fullscreen.
    // Audio tool: audio.css — Airbnb-neutral "now playing" card (cover art + title +
    // artist + waveform + slim control bar: play/pause, time, volume cluster, gear
    // speed menu, loop toggle; waveform seek vars; empty/loading/error state styles).
    // Audio full-width redesign: card is now a CSS grid (cover + body row, full-width
    // caption footer with hairline), always 100% wide (resizer removed), tall stretched
    // cover panel + music-note placeholder, hero 56px waveform, larger filled play puck,
    // gear-anchored speed menu, loop active = solid black. +~3KB intentional growth.
    // Audio "alive" motion pass: staggered mount entrance (blok-audio-rise), reduced-motion
    // gated. +~2.5KB intentional growth. (The cover equalizer badge and the play-puck
    // heartbeat ring that shipped with this pass were later removed — both read as noise.)
    // Audio caption add/remove animation: caption row is a collapsing grid wrapper
    // (grid-template-rows 1fr↔0fr + opacity) with an inner padding/border element,
    // a .is-collapsed state, and a reduced-motion transition:none — so toggling the
    // Caption setting glides the row in/out instead of snapping. +~0.8KB intentional growth.
    // Audio no-cover placeholder redesign: the flat grey "missing image" music-note
    // glyph is replaced by a glossy black vinyl record drawn in pure CSS — a near-black
    // overlay-dark face + fine repeating-radial-gradient grooves + a small cream label
    // + a crisp spindle hole, with a FIXED specular glint (placeholder::after) the
    // grooves shimmer under as the disc spins. The disc always owns the spin animation
    // but holds animation-play-state:paused until data-playing, so play/pause freezes
    // and resumes the angle instead of snapping. A CSS tonearm (brushed-metal arm +
    // pivot bearing + dark headshell/needle) is mounted top-right: parked off the disc
    // at rest, it swings the needle down onto the record while data-playing, and a soft
    // conic shine wedge sweeps round with the grooves so the spin reads. Reduced-motion
    // gated (arm snaps, disc holds). +~3KB intentional growth.
    // Audio vinyl realism pass: the disc gains a centre→edge vignette + glossy outer
    // bevel, finer grooves, a fixed two-band specular "bow-tie" reflection (masked off
    // the label) and a matte off-white label with a printed ring. The tonearm is rebuilt
    // from real parts (extra DOM nodes in ui.ts): a FIXED pivot base/deck mount anchors a
    // rotating brushed-aluminium tube (specular glint); the tube carries a cylindrical
    // counterweight on a rear stub behind the pivot (adjustment dial + end-cap) and an
    // angled headshell with a cartridge body and a stylus tip at the playing end. The
    // headshell itself rotates on touchdown (a delayed spring on [data-playing]) so the
    // cartridge seats down into the groove as the stylus lands, like a real arm.
    // +~6KB intentional growth.
    // Audio tonearm rebuilt as ONE cohesive SVG object (drawn in ui.ts, not stacked
    // CSS boxes): tube, gimbal pivot, counterweight, headshell, cartridge and a diamond
    // stylus, all under a single light source + shared drop shadow so it reads as a real
    // arm instead of layered sprites. This MOVED the bulk of the arm out of CSS into the
    // SVG markup, so audio.css actually SHRANK (~7KB) versus the prior CSS-parts arm —
    // only the svg's layout/swing/contact rules and the metal/cart tokens remain in CSS.
    // Shrinking below the baseline is always acceptable.
    // Audio no-cover redesign: the tonearm is removed entirely (SVG + all arm tokens/
    // rules deleted) and the disc becomes the hero — enlarged to fill the freed panel,
    // with its spin now driven by disc.ts (inertial transform: spins up on play, coasts
    // down on pause) instead of a CSS keyframe. Net SHRINK in audio.css.
    // Drag drop-indicator: list-item drop lines gained a grayish lead-in
    // (::after rule + lead-bg tokens) drawn from the editor's left edge to the
    // coloured line. ~1KB intentional growth.
    // H11 shared invalid-field convention: a global `[aria-invalid="true"]`
    // destructive-ring rule (border-color + focus box-shadow) in media-empty.css
    // so link/equation/embed inputs share one look. ~0.3KB intentional growth.
    // Scrollbar gutter + system-like auto-hide: every vertical scroll container
    // (popover items, emoji picker, database drawer, file previews) reserves
    // scrollbar space (scrollbar-gutter: stable + classic ::-webkit-scrollbar)
    // with the thumb transparent at rest and revealed on hover/scroll; standard
    // scrollbar-width/color moved into Firefox-only @supports blocks because
    // they disable webkit scrollbar styling in Chromium. ~2KB intentional growth.
    // Table-cell font scale: a `font-size: inherit !important` rule in tables.css
    // forces cell blocks (any [data-blok-tool] root) and list items to honour the
    // cell's text-sm scale instead of a tool's inline font-size (paragraph
    // styles.size, list itemSize), so no block outsizes its neighbors inside a
    // cell. Guarded by table-cell-font-scale-law.test.ts. ~0.4KB intentional growth.
    // Fluid image chrome: caption font, Alt/"..." toolbar buttons+svg, and resize
    // handles scale with the figure's width via container queries (cqw clamps) so
    // small images don't get oversized chrome. See image.css. ~0.6KB intentional growth.
    // master merge: the docs/airbnb-redesign preflight rework (all resets moved
    // into @layer base) landed alongside master's own CSS additions (inline-code
    // surface, <mark> UA-highlight reset, table-cell font scale, fluid image
    // chrome, etc.); combining both branches' growth pushes the imported bytes
    // past the 1.365 ceiling, so the headroom multiplier is nudged to 1.372.
    // ~2KB combined growth.
    // Columns stranded-separator fix: a `display: none` rule hiding the
    // leading/trailing/adjacent [data-blok-column-resizer] separators so a
    // removed column no longer leaves a phantom resize bar; this nudges the
    // imported bytes past the 1.372 ceiling, so the multiplier is bumped to
    // 1.376. ~0.8KB intentional growth.
    // Audio error-state callout: the audio tool's ERROR state (surfaced by the
    // Google Drive link feature) previously rendered unstyled — audio.css only
    // themed a `.blok-audio-inner` that renderError never creates. Added the
    // flat soft-danger callout + retry button mirroring video.css, bumping the
    // multiplier to 1.379. ~1.1KB intentional growth.
    // Replaced-element width cap: preflight gains a `max-width: 100%` rule for
    // iframe/embed/object (img/video were already capped) so a fixed
    // width="…" attribute — e.g. a Google Drive <iframe width="640"> snippet
    // stored in block data — can never overflow its column and overlap
    // siblings. Bumps the multiplier to 1.381. ~0.4KB intentional growth.
    // Host customization tokens: public --blok-* hooks (search-input
    // placeholder color, content max-width override, list start padding,
    // redactor gutters) replacing hosts' internal-selector hacks; see
    // host-customization-tokens.test.ts. Bumps the multiplier to 1.383.
    // ~0.5KB intentional growth.
    // 2026-07-18: read-only gutter auto-collapse rule (:where([data-blok-readonly]) [data-blok-redactor]) in main.css adds 353 bytes of intentional growth (407500 → 407853).
    // 2026-07-18: heading/embed host-customization tokens (heading.css) add ~1.9KB intentional growth. Bumps the multiplier to 1.388.
    // 2026-07-18: code-review fix — revived the dead --blok-heading-line-height token
    // (removed the layered `leading-[1.3]!` from header BASE_STYLES so the unlayered
    // heading.css line-height rule can actually win the cascade) and expanded the
    // heading.css doc comment explaining the cascade-layer mechanics; ~0.6KB
    // intentional growth. Bumps the multiplier to 1.39.
    // 2026-07-18: final-review round 2 — re-keyed the six per-level heading.css rules
    // from `hN[data-blok-tool="header"]` to `[data-blok-tool="header"][data-blok-heading-level="N"]`
    // (so a level remapped to a custom tag via levelOverrides[n].tag still matches its
    // level's rule) and moved the shared line-height into the single `[data-blok-tool="header"]`
    // rule; the longer attribute selectors and expanded doc comment add ~0.4KB. Bumps the
    // multiplier to 1.392.
    // 2026-07-18: final-review round 3 — wrapped all seven heading.css selectors in
    // :where(...) so the unlayered per-level rules drop to (0,0,0) specificity; without
    // this, headings nested under [data-blok-toggle-children] (callouts/toggles) lost the
    // main.css `mt-px` override and regained root-level margin-top. ~0.1KB from the
    // `:where(...)` wrapper text plus expanded doc comment. Bumps the multiplier to 1.393.
    // 2026-07-18: production-cascade fix (round 4) — live CSSOM inspection of the built
    // bundle found the heading tokens and the read-only gutter collapse were both dead in
    // production (Tailwind utilities compile unlayered/scoped at (0,1,0) in prod; `@layer
    // utilities` only exists in dev). Re-keyed heading.css to (0,1,0) (plain shared
    // selector; :where() wraps only the tool-attr on per-level selectors) so it ties prod
    // utilities and wins by source order, and replaced the gutter-collapse padding override
    // with a `:where([data-blok-readonly])` token redeclaration (custom properties are
    // immune to logical-property lowering). Expanded doc comments in both files account for
    // most of the ~1.8KB growth. Bumps the multiplier to 1.397.
    // 2026-07-18: table text density — tables.css gained the
    // [data-blok-table-text-size="comfortable"] cell rule plus its doc comment
    // (~0.6KB) for the new compact/comfortable switch in the table settings
    // menu. Bumps the multiplier to 1.399.
    // 2026-07-19: editor gutter default — main.css gained the
    // :where([data-blok-interface]) { --blok-editor-gutter-start: 56px }
    // rule plus its doc comment so Blok owns the 56px floating-controls
    // gutter instead of hosts hardcoding it. Bumps the multiplier to 1.4.
    // 2026-07-19: checklist padding token — main.css gained the
    // [data-list-style] / [data-list-style="checklist"] --_blok-list-pad
    // indirection rules plus their doc comment so hosts can indent
    // checklists independently of bulleted/ordered lists. Bumps the
    // multiplier to 1.402.
    // 2026-07-19: image control size tiers — replaced the fluid cqw clamps
    // with fixed control sizes plus a data-tier="medium" rule (hides
    // caption/replace/download on mid-width figures) and an @container
    // display-text step; the three medium-tier selectors outweigh the removed
    // clamps by ~0.3KB. Bumps the multiplier to 1.403.
    // 2026-07-20: hideToolbar gutter collapse + block placeholder token —
    // main.css gained the :where([data-blok-toolbar-hidden]) token
    // redeclaration (config.hideToolbar was dead config; hosts hacked the
    // gutter away with !important) and colors.css gained
    // --blok-placeholder-color / --color-block-placeholder so hosts recolor
    // empty-block placeholders without targeting internals. Bumps the
    // multiplier to 1.405.
    // 2026-07-20: native selection opt-out — preflight.css gained the
    // :where(:not([data-blok-native-selection])) gate on the editor
    // ::selection rule and colors.css gained the source-order-sensitive
    // :where([data-blok-native-selection]) { --blok-selection-inline:
    // Highlight } block (plus doc comments) so hosts can fall back to
    // native/UA selection colors instead of fighting Blok's repaint with
    // `revert !important`. Bumps the multiplier to 1.408.
    // 2026-07-20: block padding tokens — the blok-block utility in main.css
    // routes its padding through --blok-block-padding-top/-bottom/-inline
    // (plus a doc comment) so read-only hosts get tight inline rendering
    // without blanket-overriding [data-blok-tool]. Bumps the multiplier
    // to 1.409.
    // 2026-07-21: embed adjustable height — embed.css gained the
    // [data-edge="bottom"] resize-handle rules (rotated pill + ns-resize
    // cursor + hover/active scale) for height-resizable document embeds
    // (~0.5KB, landed in feat(embed) 0447dd89 without its ledger entry).
    // Bumps the multiplier to 1.411.
    // 2026-07-22: gutter collapse retargeted from plain read-only to
    // chromeless read-only — the [data-blok-readonly] token collapse became
    // [data-blok-controls-hidden] with an expanded doc comment explaining
    // why plain read-only keeps its gutter (in-place readOnly.set() flips
    // must not shift layout; the copy-link hover control lives there).
    // Bumps the multiplier to 1.412.
    // 2026-07-27: slash-search caret sizing — slash-search.css re-keyed the
    // pill to the input's own metrics (inline-block + explicit caret rules,
    // ~0.7KB, landed in fix(toolbox) b2748749 without its ledger entry).
    // Bumps the multiplier to 1.414.
    // 2026-07-27: callout emoji swap animation — keyframes.css gained
    // blok-callout-emoji-jump-in (spring landing with squash) and
    // blok-callout-emoji-knock-out (old emoji tips over and falls) plus their
    // doc comment (~0.9KB) for the picker swap choreography. Bumps the
    // multiplier to 1.417.
    // 2026-08-01: font-scale alignment — the callout emoji's heading offsets in
    // main.css became `calc()` derivations of the heading size/line-height tokens
    // instead of the literals 8.5px / 4.6px / 2px, which only centered the emoji at
    // the default heading sizes (~0.5KB of formula text, the private
    // --_blok-callout-heading-size / --_blok-callout-emoji-line tokens the R2
    // literal-repeat law requires, and the doc comment). Bumps the multiplier
    // to 1.419.
    // 2026-08-01: bookmark card font-scale — bookmark.css moved its padding,
    // line boxes, gaps and favicon off absolute px onto the title token and em
    // (~0.9KB of calc()/token text plus the doc comment explaining which of the
    // two bases each metric resolves against). Bumps the multiplier to 1.421.
    // 2026-08-04: embed link-card fallback — embed.css gained the
    // .blok-embed-linkcard rules (card container, anchor, glyph/host/url/open
    // segments and the hover-revealed actions cluster) for the safe link-card
    // rendered when an embed origin isn't trusted (~2.3KB, landed in
    // feat(embed) 217a3234 without its ledger entry). Bumps the multiplier
    // to 1.428.
    // 2026-08-05: link field reveal — the [data-link-suggestion] /
    // [data-blok-link-tool-error] reveal animation and its blok-link-reveal
    // keyframes (~0.4KB) landed without their ledger entry, which is why this
    // budget and both golden snapshots were already red before the entry below.
    // 2026-08-05: column shrink floor — columns.css declares
    // `min-width: var(--blok-column-min-width, 0)` on the column holders (plus
    // the comment explaining why the floor moved off the inline style and why
    // no default is declared on the row container), ~0.6KB. Together these bump
    // the multiplier to 1.430.
    // 2026-08-05: block nesting indent moved off the inline style — main.css
    // gained the `:where([data-blok-element])` margin rule (multiplier x step)
    // and the `:where([data-blok-nested-blocks])` step reset, plus the comment
    // explaining why the step has to inherit rather than be decided in JS
    // (~1.2KB). Bumps the multiplier to 1.434.
    // 2026-08-13: WCAG AA contrast pass — the grey text token darkened to
    // #646a79 (it measured 4.55:1 on white, so it failed on every TINTED
    // surface: 4.28:1 on bg-secondary, 3.95:1 under the 8% hover tint), a
    // dedicated `--blok-inline-code-text` declared across all three theme
    // blocks so inline code stops borrowing the Marker red that is persisted
    // into saved documents, `--blok-link` darkened to #1b6fc2, and embed.css
    // moved its two TEXT consumers off the decorative `--blok-text-tertiary`
    // tier (~1.3KB), and the database column pill + add affordance opt out of the
    // Marker palette onto a dedicated on-pill colour (every light
    // --blok-color-*-text fails AA on its own --blok-color-*-bg, from yellow at
    // 2.30:1 to purple at 4.09:1, and that palette is persisted into saved
    // documents so it cannot be retuned). Bumps the multiplier to 1.439.
    // 2026-08-20: cross-block text selection — main.css gained the
    // `[data-blok-cross-selection] ::selection` suppression and the
    // `::highlight(blok-cross-block-selection)` colour, plus the comment
    // recording why they are unlayered and why the native paint has to be
    // switched off at all (~0.7KB). Bumps the multiplier to 1.441.
    // 2026-08-21: block-controls side (config.toolbarPosition) — main.css
    // gained the `:where([data-blok-toolbar-position="right"])` gutter swap and
    // the LTR/not-mobile rule that docks the actions bar to the content
    // column's far edge, plus the comments recording why the swap must sit
    // between the gutter default and the two collapse rules and why the second
    // rule is physical rather than logical (~1.1KB). Bumps the multiplier
    // to 1.445.
    // 2026-08-31: multiplayer presence — presence.css holds the whole surface
    // (holder outline keyed off --blok-presence-color, the peer name label, the
    // avatar stack and its overflow chip), all of it attribute-selected so no
    // rule reaches into a tool root, plus its own token block (~2KB). Bumps the
    // multiplier to 1.452.
    // 2026-09-01: presence carets — presence.css traded the block outline and
    // its holder label for the Notion shape: an absolutely-positioned caret line
    // parked on the holder, a name flag that fades on idle, a pulse keyframe
    // that runs only while the peer is active, and a reduced-motion block that
    // stands both animations down, and the line is a painted rounded box rather
    // than the two-border trick (absolutely positioned, so it never cost layout
    // and the borders bought nothing). Net a little larger than the outline it
    // replaced (~1.6KB). The pulse then moved to the RESTING state (idle is when
    // a peer needs announcing; while they type the text itself is the signal),
    // which is a comment rather than a rule bigger. The name flag was then
    // REPLACED by the Notion gutter face: presence.css lost the flag rules and
    // gained a per-block avatar strip that hangs in the editor's own control
    // gutter, plus face/ring/gap tokens. The strip then moved onto the block's
    // CONTENT wrapper (the holder spans the whole editor, so the content edge
    // is the only thing worth measuring from) and learned to SLIDE aside by the
    // gutter token on hover rather than vanish, so the +/⠿ controls get that
    // space and the order across the margin reads face, +, ⠿, text — Notion's.
    // That is a transition, an LTR rule and its RTL mirror. The fixed line-box
    // height then became a min-height floor, because presence-avatars.ts now
    // writes the real one per block from the MEASURED first line (a heading's
    // line is 39px against a paragraph's 24px, so no constant centres both).
    // Bumps the multiplier to 1.4631.
    // 2026-09-02: presence monograms moved off text nodes — the gutter face
    // and its `+N` now carry the monogram in an attribute that presence.css
    // paints through `content: attr()` (block copy sanitizes `holder.innerHTML`
    // and kept the text), plus the rule that hides the strip inside the drag
    // ghost, which clones the wrapper the strip is mounted on, and the
    // `pointer-events: auto` opt-in on the face and avatar discs (the strip
    // and the stack are transparent, `pointer-events` inherits, and a `title`
    // tooltip needs a hover target). The hover slide then narrowed to the
    // INNERMOST hovered block (`:hover` is true for every ancestor, and the
    // +/⠿ controls attach to the innermost block, so a container's face must
    // stay put while a child is hovered) — a `:not(:has())` clause and a
    // direct-child chain on the LTR rule and its RTL mirror — while the dead
    // radius/fade tokens and the name-flag reduced-motion rule went (~1KB
    // net). Bumps the multiplier to 1.4656.
    // 2026-09-03: anonymous presence silhouettes — a peer who published no name
    // is drawn as one of twelve space shapes instead of a bare disc, and the
    // shapes are inline SVG data URIs in presence.css (a mask on the face's
    // `::after`, never a child node: the strip sits inside a block holder and
    // block copy keeps whatever the holder held). Thirteen URIs plus the shared
    // mask rule is ~5.3KB, and there is no cheaper home for them — stamping
    // them from JS would put the same bytes in the bundle instead. Bumps the
    // multiplier to 1.4805.
    const PRE_SPLIT_BYTES = 407853;
    // Keep 56 bytes of headroom after the measured 1,162-byte net CSS growth.
    // Scoped block-menu layout, group separators and mobile hit areas add
    // 2,854 bytes in popover-animation.css.
    // Picker layout, search states and reduced motion add 9,383 bytes.
    // Picker skin controls, reel labels and empty-state motion add 3,437 bytes.
    // Richer anonymous presence silhouettes add 952 bytes in presence.css.
    // Picker rules add 2,380 bytes to the prior 2,772-byte allowance; retain 150 bytes of headroom.
    const CONVERSION_TYPOGRAPHY_PICKER_BYTES = 5_152;
    // Remote selection shading adds 607 measured bytes in presence.css. Only 174
    // of them are the rule that fills the boxes drawn over text a peer has
    // selected; the rest is the source comment above it, which records the two
    // things that break silently: spans around the text would ride into saves,
    // and the wash paints over the glyphs, so its 22% is a contrast budget.
    // This budget counts AUTHORED bytes, so a comment costs against it even
    // though no bundle carries one.
    const REMOTE_SELECTION_SHADE_BYTES = 607;
    // The highlight on the equation chip being edited adds 444 bytes in preflight.css.
    const EQUATION_EDITING_CHIP_BYTES = 444;
    // Inline tool menu entrance, the toolbar hand-off fade and the chip's
    // highlight fade add 1,844 bytes across popover-animation.css,
    // keyframes.css and preflight.css.
    const INLINE_MENU_MOTION_BYTES = 1_844;
    // The inline "/query" pill in a block with text adds 273 bytes in slash-search.css.
    const SLASH_PILL_SPAN_BYTES = 273;
    // The convert menu's one-row heading ramp, sliding tab thumb, search pill
    // and tile entrance add 2,975 bytes across popover-animation.css and keyframes.css.
    const CONVERT_MENU_RAMP_BYTES = 2_975;
    // The slot indent term for blocks nested under a slotless block inside a
    // toggle/callout slot adds 325 bytes in main.css.
    const SLOT_INDENT_BYTES = 325;
    // Find in page: find.css (window-fixed top-layer bar with host-set
    // placement, row grid, match map, rolling counter, replace row, in-text
    // replace preview, lens, reduced motion) plus its palette tokens in colors.css
    // add 17,626 bytes; retain 200 bytes of headroom. The replace panel
    // (line, bare fields, Replace all, blue Replace) and the bar's own sizes
    // and icon gray used that headroom and 274 bytes more.
    const FIND_IN_PAGE_BYTES = 18_100;
    // assistant.css: the docked "Ask AI" prompt bar (reply, status, field, send, Keep/Discard) and its import line.
    const ASSISTANT_BAR_BYTES = 4_888;
    // assistant.css: the bar's thinking level button and its menu's checkmark-only selected row.
    const ASSISTANT_THINKING_PICKER_BYTES = 1_175;
    // assistant.css: the reply's markdown look (paragraphs, headings, lists, code, tables).
    const ASSISTANT_REPLY_MARKDOWN_BYTES = 2_105;
    // Emoji sections past the first skip rendering, sized from their row count
    // and the measured cell: 592 bytes in emoji-picker.css.
    const EMOJI_DEFERRED_SECTIONS_BYTES = 592;
    // The anonymous presence silhouettes redrawn with a see-through tonal
    // layer (evenodd clip paths and a shade copy of each form) the faceted star, the cratered moon, the
    // lit asteroid with its companion rock, the beaming satellite, the cow-lifting saucer, the
    // two-tailed comet, the crescent-armed galaxy, the launching rocket and the observatory add
    // 12,103 bytes in presence.css.
    const PRESENCE_TONAL_GLYPHS_BYTES = 12_103;
    // Trash lids drawn closed and lifted on hover: 677 bytes in main.css.
    const TRASH_LID_HOVER_BYTES = 677;
    // The random-emoji die rolls on hover: roll, pip-face and impact keyframes
    // plus their hover wiring add 2,485 bytes across keyframes.css and emoji-picker.css.
    const DICE_ROLL_HOVER_BYTES = 2_485;
    // Notion-style inline toolbar card: --blok-inline-toolbar-shadow in the
    // light palette and both dark palettes of colors.css.
    const INLINE_TOOLBAR_CARD_BYTES = 402;
    // Its entrance: blok-inline-toolbar-in keyframes, the opened-card rule and
    // its reduced-motion opt-out.
    const INLINE_TOOLBAR_ENTRANCE_BYTES = 853;
    // Media previews: the per-tool drawings in media-empty.css (hover demo,
    // spring-home exit, drag-over, upload progress, Link-tab stage, large field,
    // read-back, address-bar field and the ink-sweep Add button, reduced-motion opt-out)
    // plus the centered uploading layout in image.css and file.css, and the
    // --blok-media-preview-shadow token in the colors.css palettes.
    const MEDIA_EMPTY_PREVIEW_BYTES = 22_434;
    // Popover "Nothing found" search drawing: its part fills, dashed slot and
    // the loupe's idle hover keyframes in media-empty.css.
    const NOTHING_FOUND_SEARCH_PREVIEW_BYTES = 549;
    // The slash pill's `width: auto !important`, so the + button's search shows it.
    const PLUS_BUTTON_SEARCH_PILL_BYTES = 62;
    // Image chrome (frame and islands): island cards and their split motion,
    // selection ring, dot handles, width readout, snap guides, hover bridge,
    // table-cell insets and the on-image alt pill in
    // image.css, minus the old toolbar base in main.css and the caption-row Alt
    // chip; the quiet alt note in alt-popover.css; five --blok-image-* tokens in
    // the colors.css palettes. Measured net growth against 523c1716.
    const IMAGE_CHROME_ISLANDS_BYTES = 8_510;
    // Failed-image media card toast: notifier-card.css (grid areas with a
    // narrow-screen row, tile fan, count badge, pill actions, busy spinner,
    // resolved check with ring pulse, reduced-motion opt-out) and its @import.
    // The staged resolve (ghosts, green flood, drawn check, sweep, height
    // glide) adds 2_535, measured against 652e0f36.
    const NOTIFIER_MEDIA_CARD_BYTES = 10_796 + 2_535;
    // Toolbox hover previews: the card in block-preview.css and one drawing per
    // built-in toolbox entry (35) in block-preview/*.css, plus the @import.
    // About 11.5KB gzipped; the repeated scope prefix is most of the bytes.
    // The detailed, animated Lake Bled image scene adds 14_740, measured
    // against 944b5b9f. The playing video scene (pan, clock, meteor) adds
    // 3_616, measured against de4b6d9d; its night caravan and oasis camp add
    // 13_685, measured against b971b4f2; the detailed camp, palms, pond and
    // the one-way camera move add 7_245, measured against f951b47f; the
    // moonlit dune crest, ripples, scrub and spindrift add 1_346, measured
    // against 9cf72649; the buttes with cap rock, scree, lit faces and a hazy
    // distant range add 1_698, measured against 7cfab619.
    const TOOLBOX_HOVER_PREVIEWS_BYTES = 94_491 + 14_740 + 3_616 + 13_685 + 7_245 + 1_346 + 1_698;
    // Show's spotlight: spotlight.css (a Notion-style warm background flash on
    // the failed block's card, reduced-motion steady tint) and its @import.
    const SPOTLIGHT_BYTES = 1_245;
    // Retrying a broken image: image.css mend state (hidden figure, edge light,
    // icon halves closing into the whole picture, seam flash, title sweep),
    // develop, and the crack back to broken; reduced-motion opt-out. Measured
    // net growth against 19ecc9ca.
    const IMAGE_MEND_BYTES = 10_825;
    // Image errors told apart: the broken card as a frame in the picture's shape,
    // the failed upload as a file row (thumbnail, name, size, dismiss cross).
    // Measured net growth against cc45ec8f.
    const IMAGE_ERROR_SHAPES_BYTES = 2_440;
    // Media radius roles: containers publish --blok-radius-inner for their
    // children, crop wrappers get the frame radius in CSS instead of inline,
    // and the image selection ring grows with its gap. Net growth after
    // deleting the dead image popover and toolbar pill rules.
    const MEDIA_RADIUS_ROLES_BYTES = 2_479;
    // Radius design system: the scale and role tokens, --blok-radius-inner on
    // every rounded container, and the selection fill's frame channel.
    const RADIUS_SYSTEM_BYTES = 838;
    // Darkroom projects 2-3: mode tabs, straighten/adjust dial with a typed-value
    // field, adjust and filter panels, local resets. darkroom.css 10_212 -> 19_716.
    const DARKROOM_EDIT_PANELS_BYTES = 9_504;
    // Darkroom Markup tab: markup-panel.css (tool rail, sliding puck, swatches,
    // sizes, text styles, the shape picker grid and its hairline) and markup-editor.css (cursors,
    // selection handles, text editor), plus their two imports in main.css.
    const DARKROOM_MARKUP_BYTES = 17_400;
    // Filter strip: the strength slider column, family tabs, fixed-width chips,
    // the Original divider and the phone sizes.
    const DARKROOM_FILTER_STRIP_BYTES = 1_712;
    // Loading skeleton: loading.css, its three keyframes, the bar and sheen tokens in
    // the three theme blocks, and its import in main.css.
    const LOADING_SKELETON_BYTES = 4_837;
    // Table frame: heading ink + divider, the 2px frame radius on the
    // grid and its corner cells, the radius role and the matching toolbox
    // preview. Measured net growth against 7d2de4e2.
    const TABLE_FRAME_BYTES = 2_390;
    // Table cells: no placeholder ::before paints inside a cell, whatever path
    // left the placeholder attributes on a block.
    const CELL_PLACEHOLDER_BYTES = 497;
    // Speed ruler spacing and its preset puck.
    const VIDEO_SPEED_PRESET_BYTES = 33 + 1_972;
    // Darkroom keys, view-only zoom, and the shortcuts sheet.
    const DARKROOM_NAVIGATION_BYTES = 264 + 320 + 1_957;
    // Table corner arcs and pill room, net of the simpler heading row.
    const TABLE_CORNER_AND_PILL_BYTES = 1_025 - 427 + 470;
    // Keyboard-only focus modality rules.
    const FOCUS_MODALITY_BYTES = 1_286 + 4;
    // The find options CSS shrank by 238 authored bytes.
    const FIND_OPTIONS_SAVINGS_BYTES = -238;
    // Three themeable 2px spacing literals became token references.
    const SPACING_TOKEN_REFERENCES_BYTES = 54;
    // Live ink shape tiles in markup-panel.css: ink/width/fill glyphs, the photo
    // spotlight and lens tiles, the trace-on keyframes and their reduced motion.
    const SHAPE_PICKER_LIVE_INK_BYTES = 5_732;
    // Shape picker timing tokens (lead, step, trace) shared by every open animation.
    const SHAPE_PICKER_TIMING_TOKENS_BYTES = 268;
    // Image chrome paper and graphite: one bar, bar handles and an ALT tag replace the
    // islands' split motion; class-keyed tone rules. Net, measured against 80722a4e.
    const IMAGE_CHROME_PAPER_GRAPHITE_BYTES = -5_778;
    // Audio error card: the cracked, skipping record and the flat waveform.
    const AUDIO_ERROR_PLAYER_BYTES = 5_014;
    // Audio beat motion: the turning label print, beat ring, halo and art punch.
    const AUDIO_BEAT_MOTION_BYTES = 2_576;
    // Audio ridgeline: the seek slider, the ridge fill token and the compact row. Measured audio.css growth.
    const AUDIO_RIDGELINE_BYTES = 1_842;
    // Embed empty state: the window above the URL bar that draws the typed link's kind.
    const EMBED_LIVING_WINDOW_BYTES = 10_195;
    // Video error screen: static, the colour-bar tear, the glass card and its tokens.
    const VIDEO_NO_SIGNAL_BYTES = 8_421;
    // Video island controls: the floating glass bar, the light play disc, the glass centre disc and their tokens.
    const VIDEO_ISLAND_BYTES = 2_067;
    // Image upload resend: the card's lift, progress hairline, attempt pill and the failed send's fall back.
    const IMAGE_RESEND_BYTES = 5_150;
    // Notifier card stack: the peeking edges of waiting cards, their tokens, the unfold and the dust mask.
    const NOTIFIER_CARD_STACK_BYTES = 5_687;
    // Notifier card launch: the spring curve, the launch and its light, the staggered insides, the peek entrance and their reduced motion.
    const NOTIFIER_CARD_LAUNCH_BYTES = 5_099;
    // Notifier deck "close all": the hover strip over the edges, the pill, its tokens and the edges sinking on close.
    const NOTIFIER_CARD_CLEAR_ALL_BYTES = 4_648;
    // Table of contents block: its stylesheet and import, then the toolbox preview drawing.
    const TABLE_OF_CONTENTS_BYTES = 6_071 + 35 + 2_544;
    // Tabs toolbox preview: the tab strip, the open tab's panel and its line motion.
    const TABS_TOOLBOX_PREVIEW_BYTES = 2_439;
    // Tabs block: tabs.css (strip, sliding pill, panels, empty tab, dwell motion) and its @import.
    const TABS_BLOCK_BYTES = 7_064;
    // Tabs folder look: the band, the sheet and the two concave corners on the open tab.
    const TABS_FOLDER_LOOK_BYTES = 2_897;
    // Tabs focus ring drawn inside the pill, clear of the scroller's clip.
    const TABS_FOCUS_RING_BYTES = 208;
    // Tabs empty hint takes the empty paragraph's box, so the first block never resizes the tab.
    const TABS_EMPTY_HINT_BYTES = 519;
    // Page title header: page-title.css (gutter, content column and its align rules, icon, Add icon,
    // title, size tiers), its @import, and the main.css rule that lets an in-editor header inherit the gutter.
    const PAGE_TITLE_HEADER_BYTES = 5_347 + 28 + 524;
    // Page cover (TitleConfig.cover) in page-title.css: the strip, the gallery fills, the
    // Change / Reposition group, the drag hint, the picker, Add cover and a first block's
    // header buttons beside Add icon, and the gallery, shadow and hint tokens on the strip
    // and picker (kept out of colors.css, which view.css copies under its own budget);
    // and a full-page database's description line in database.css.
    const PAGE_COVER_BYTES = 9_181;
    // page-title.css: the icon on its own line and over a cover, room for a finger, the phone title (measured growth).
    const PAGE_HEADER_ORDER_BYTES = 1_179;
    const AGENT_MARKER_BYTES = 633;
    // find.css: the field's grid-column pin and its comment (read-only find field gap).
    const FIND_FIELD_COLUMN_BYTES = 140;
    // database.css: the prefers-reduced-motion block and its drawer-fallback comment.
    const DATABASE_REDUCED_MOTION_BYTES = 536;
    // database.css + colors.css: cell pills, checkbox, select and date editors,
    // the drawer value button, and the option/checkbox/today tokens in all three themes.
    const DATABASE_CELL_EDITORS_BYTES = 19_619;
    // database.css + colors.css: the table view grid, gutter, footer, groups,
    // drag visuals, selection bar, and its tokens in all three themes.
    const DATABASE_TABLE_VIEW_BYTES = 21_243;
    // database.css: status pill dot, number bar and ring, ID ink, person and
    // file chips, the person/files editors, the property menu and status group
    // headings, and their tokens in all three themes.
    const DATABASE_PROPERTY_TYPES_BYTES = 8_045;
    // database.css + keyframes.css: Notion board parity (research/08): the drop
    // line, confirm dialog, group header actions, board look, menu, caret and
    // tab motion, the side peek slide, and their tokens.
    const DATABASE_BOARD_PARITY_BYTES = 8_933;
    // popover-animation.css: the animateClose closing look and its comment.
    const POPOVER_CLOSE_MOTION_BYTES = 197;
    // database.css: the view toolbar, filter bar, filter pills, the paged
    // settings panel, conditional color fills and the switch knob motion.
    const DATABASE_VIEW_SETTINGS_BYTES = 11_292;
    // database.css: the gallery and calendar views, and their tokens in all three themes.
    const DATABASE_GALLERY_CALENDAR_BYTES = 18_209;
    // database.css: the timeline view, and its tokens in all three themes.
    const DATABASE_TIMELINE_BYTES = 12_069;
    // database.css: board card previews, properties and sub-group lanes, and the calendar "No date" list.
    const DATABASE_BOARD_CARD_BYTES = 5_546;
    // database.css: relation chips and picker, and the formula editor.
    const DATABASE_COMPUTED_PROPERTIES_BYTES = 3_040;
    // database.css: Phase 4 row page: the empty body hint, center and full
    // page modes, the peek header controls, the page icon and the properties
    // panel, the selection bar property buttons, the fill handle, page icons in
    // views, board and list selection, the page cover, and their tokens.
    const DATABASE_ROW_PAGE_BYTES = 8_972;
    // database.css: the chart, drilldown and feed views, and their tokens in all three themes.
    const DATABASE_CHART_FEED_BYTES = 10_935;
    // database.css: Phase 6 structure: the button cell, the "New" split button,
    // the template banner, sub-item nesting, dependency arrows and the link
    // handle, the linked-view states, and their tokens.
    const DATABASE_STRUCTURE_BYTES = 10_030;
    // database.css: backlog fixes: the lane column body radius, the timeline table footer, the empty gallery group drop ring, the AA yellow and brown accents, the board column "Load more".
    const DATABASE_BACKLOG_BYTES = 825;
    // database.css: the row page layout (pins, sections, modules, details panel, tabs, builder bar), plus 543 for the panel beside the page,
    // plus 2_017 for the property label icon, the pin scroll arrows and the pinned "+ Add a property",
    // plus 2_658 for research/09: the measured pin arrows and edge fades, and the docked details panels.
    const DATABASE_ROW_PAGE_LAYOUT_BYTES = 5_720 + 543 + 2_017 + 2_658;
    // database.css: Tier 3 (D6) form, map and dashboard views.
    const DATABASE_TIER3_VIEWS_BYTES = 2_255;
    // database.css: the side peek narrowing past the isolation reset, its 34px property rows, the selection bar in the toolbar row, the gray fill handle ring.
    const DATABASE_PEEK_SELECTION_BYTES = 975;
    // database.css: Notion look parity (research/07, 08): tabs and "Display as", toolbar icon buttons,
    // card action pill, cell links, 37px file/button rows, peek labels, select head, dark pills, their tokens.
    const DATABASE_LOOK_PARITY_BYTES = 4_097;
    // database.css: Edit property's options list, its "all views" note and the status editor footer.
    const DATABASE_OPTIONS_EDITOR_BYTES = 1_899;
    // database.css: list view parity (research/07): 30px rows, property slots, list pills, keyboard focus rings, "Load more";
    // conditional color reaches calendar events, timeline bars and feed cards (research/05 §6.2); the flat rows list is not indented.
    const DATABASE_LIST_VIEW_BYTES = 2_254;
    // Measured database.css additions, not the total budget overage.
    const DATABASE_TITLE_ICON_MENU_BYTES = 696;
    const DATABASE_FORM_PROVIDER_BUILDER_BYTES = 749;
    // database.css: the AI Autofill setup dialog and its ••• button, plus the cell button, Thinking… and header sparkle,
    // plus 185 for the button on the keyboard-selected cell and the sparkle beside the header button,
    // plus 2_235 for the New database AI prompt box and its placeholder token (research/26 §2).
    const DATABASE_AI_AUTOFILL_BYTES = 2_772 + 1_486 + 201 + 185 + 2_235;
    // database.css: drag ghosts repeat the fitted-image and vertical-line rules of the view they leave.
    // 174 for card and table row ghosts, 152 for board and table column ghosts.
    const DATABASE_GHOST_CONTEXT_BYTES = 174 + 152;
    // database.css: the full-window layout builder (top bar, Apply split, canvas card, its tokens), less the old builder bar.
    // +1_760: the Preview switch, its menu and the New page placeholder (Phase 3).
    // +26: the Preview padding names its spacing tokens (css-vars-extraction R2) instead of 3px/6px.
    // +2_774: the Page settings column, its Structure cards, Options switches and (i) hints (Phase 4, measured database.css growth).
    // +3_990: the module cards, the Heading menu with its pin buttons and Property labels switch (Phase 5a).
    // +3_833: the Add page module "+", the side panel column, module cards with drag handles and their menus (Phase 5c).
    // +3_165: sections in the Property group menu, their rename field, row-page adds and the Empty line (Phase 6).
    // +1_034: pins with Property labels off, and the 1.2x property icon boxes (Phase 7).
    // +200: the Reset confirm's description line (Phase 8).
    // +1_655: the empty row page's template picker and the Full width row page (Phases 9 and 10).
    // +1_687: the details panel header, its Close panel button and the Page info button (Phase 11).
    // +185: Page info's sidebar glyph mirrors in RTL.
    // +2_327: the Tabbed tab bar's container, Add tab reveal, and its menus (Phase 12).
    // +247: the locked Two-way relation row and the row-page tab menu (tab extras).
    const DATABASE_LAYOUT_BUILDER_BYTES = 5_143 + 1_760 + 26 + 2_774 + 3_990 + 3_833 + 3_165 + 1_034 + 200 + 1_655 + 1_687 + 185 + 2_327 + 247;
    // database.css: the title cell Open button shows on the keyboard-selected cell (Cmd/Ctrl+Enter presses it).
    const DATABASE_CELL_BUTTON_KEYBOARD_BYTES = 92;
    // database.css: the comment count badge after a row title (research/12 §3).
    const DATABASE_COMMENT_BADGE_BYTES = 1_131;
    // database.css: the CSV import dialog, its Setup CSV columns step and type picker heading (research/27 §2).
    // +3_925: the right-hand preview and the "Use first row as headers" switch (research/27 §2, research/30 §9).
    // +780: Merge with CSV's "Import Location" field (research/30 §9f).
    const DATABASE_CSV_IMPORT_BYTES = 4_875 + 3_925 + 780;
    // block-preview/database.css: the Map view toolbox preview (map, land, Add pin, the real pin masks).
    const DATABASE_MAP_VIEW_PREVIEW_BYTES = 3_828;
    // block-preview/database.css: the Gallery, List, Feed, Calendar, Timeline and Form "/" entry previews (research/28 §3).
    // +103: the Feed fold and the List, Calendar and Form sizes that keep each drawing inside its paper.
    const DATABASE_SLASH_VIEW_PREVIEWS_BYTES = 10_765 + 103;
    // database.css: Edit cadence's "Label  value ›" rows, their submenu fields and zone rows (research/21 §3).
    const DATABASE_CADENCE_SETTINGS_BYTES = 606;
    // database.css: the property menu (i) "Add property description" button (research/26 §3c).
    const DATABASE_PROPERTY_DESCRIPTION_BUTTON_BYTES = 555;
    // database.css: a calendar event title gives way to its comment badge (research/22 §11).
    const DATABASE_CALENDAR_EVENT_BADGE_BYTES = 218;
    // database.css: the view overflow list's search, row handle and "•••", and New view (research/13 §3a).
    // +292: its keyboard highlight (moved off the current row) and the "No results" line (research/21 §2).
    // +210: its width and padding again once it opens in the top layer, above Customize layout.
    const DATABASE_VIEW_OVERFLOW_LIST_BYTES = 1_352 + 292 + 210;
    // database.css: the property menu's taken-name error line (research/14 §3).
    const DATABASE_PROPERTY_NAME_CLASH_BYTES = 233;
    // database.css: the form question's taken-name error line (research/14 §3).
    const DATABASE_FORM_QUESTION_NAME_CLASH_BYTES = 267;
    // database.css: page icon boxes in calendar events, timeline bars and feed cards (research/16 §2).
    const DATABASE_VIEW_PAGE_ICON_BYTES = 1_462;
    // database.css: no ring on the gallery while its arrows select cards (research/16 §3a).
    const DATABASE_GALLERY_KEYBOARD_BYTES = 169;
    // database.css: the url, email and phone cell hover pill (research/16 §4).
    const DATABASE_TABLE_LINK_CELL_PILL_BYTES = 1_126;
    // database.css: the board count as a calculation menu button (research/16 §1).
    const DATABASE_BOARD_CALCULATION_BYTES = 222;
    // database.css: the row page's "•••" Actions button at the end of the peek header (research/09 §1b).
    const DATABASE_ROW_PAGE_ACTIONS_BYTES = 414;
    // database.css: the row page's "N backlinks" item and its "Linked to this page" list (research/17 §2).
    const DATABASE_ROW_PAGE_BACKLINKS_BYTES = 2_375;
    // database.css: the date picker's Remind row and menu, and the alarm of a date with a reminder (research/17 §1).
    const DATABASE_DATE_REMINDERS_BYTES = 2_654;
    // database.css: the feed card's reactions, Add reaction and hover React / More actions (research/19 §2).
    const DATABASE_FEED_REACTIONS_BYTES = 3_681;
    // database.css: the form's auto-create prompt, page picker header, file limit, "Share form" button, access line and Share panel (research/19 §3).
    const DATABASE_FORM_SHARE_BYTES = 4_606;
    // database.css: the respondent's "Submitting response anonymously" pill and the thank-you screen's two buttons (research/23 §6).
    const DATABASE_FORM_RESPONSE_BYTES = 1_333;
    // database.css: the form's Preview dialog and the "Submitting response as" chip (research/36 §13).
    const DATABASE_FORM_PREVIEW_BYTES = 1_418;
    // database.css: an empty row page still shows its placeholder when the row holds only comment threads.
    const DATABASE_ROW_COMMENTS_EMPTY_BYTES = 54;
    // database.css: the built-in comments thread, composer and row page section (research/12 §3, research/19 §2d).
    const DATABASE_BUILT_IN_COMMENTS_BYTES = 3_906;
    // database.css: the feed card's comment composer and "N replies" row (research/19 §2d).
    const DATABASE_FEED_COMMENTS_BYTES = 1_164;
    // database.css: the map's Add pin button, "No place" chip and list, and the Place hover card (research/20 §1).
    const DATABASE_MAP_PLACE_BYTES = 3_031;
    // database.css: the Place editor's name chip and its × (research/20 §1d).
    const DATABASE_PLACE_CHIP_BYTES = 138;
    // database.css: Blok's map pin, its colors and shadow token, the pin hover card and the Place search rows (research/20 §1d, §1e).
    const DATABASE_MAPLIBRE_BYTES = 5_187;
    // database.css: the linked view's deleted-source banner, "Link a data source" button and "↗ <source>" title (research 20 §2).
    const DATABASE_LINKED_VIEW_BYTES = 904;
    // database.css: the gallery card shows the board's Edit and "•••" on hover (research/12 §3).
    const DATABASE_GALLERY_CARD_ACTIONS_BYTES = 163;
    // database.css: the list row's ⋮⋮ gutter and its gray fill while the row menu is up (research/12 §3).
    const DATABASE_LIST_ROW_HANDLE_BYTES = 1_050;
    // database.css: a filled autofill cell's Autofill joins the Comment/Copy pill (research/12 §2).
    const DATABASE_AUTOFILL_CELL_PILL_BYTES = 567;
    // database.css: the row page tab bar's hidden tabs and its "N more…" button (research/13 §3a).
    const DATABASE_ROW_PAGE_TAB_OVERFLOW_BYTES = 628;
    // database.css: dark peek panel, backdrop, builder surfaces and comment badge ink, as measured (research/21 §1m-§1o).
    const DATABASE_DARK_PEEK_BUILDER_BYTES = 1_688;
    // database.css: dark board, list, gallery, calendar, timeline, feed and form tokens (research/21 §1f-§1k).
    const DATABASE_DARK_VIEWS_BYTES = 2_137;
    // database.css: the row page's Favorite star in the header button lists and end-of-bar margins (research/21 §5).
    const DATABASE_ROW_PAGE_FAVORITE_BYTES = 451;
    // database.css: dark table chrome measured in research/21 §1 (tab hover, New hover and divider, button border, selection bar shadow, database menu fill and shadow).
    const DATABASE_DARK_TABLE_CHROME_BYTES = 1_021;
    // database.css: a reminder date stays inline with its alarm in cards and timeline columns (research/21 §6).
    const DATABASE_DATE_REMINDER_INLINE_BYTES = 140;
    // database.css: peek title ink, value hover, 160x34 label cell, side peek shadow, Structure tile labels (research/21 §1m-§1n, research/10 §2).
    const DATABASE_PEEK_POLISH_BYTES = 2_372;
    // database.css: feed hover ring + pill, card pill divider, timeline bar overlay + chip border, form question card (research/21 §1f-§1k).
    const DATABASE_VIEW_HOVER_CHROME_BYTES = 2_943;
    // database.css: board and gallery card pill radius control -> control-sm, 4px (research/21 §1f).
    const DATABASE_CARD_PILL_RADIUS_BYTES = 6;
    // database.css: the template banner's "Duplicate every…" button and the templates list's ↻ (research/21 §3).
    const DATABASE_TEMPLATE_REPEAT_BYTES = 902;
    // database.css: calendar cards give each shown property its own 24px line; timeline bars run title and properties past a short bar (research/21 §6, 78/80 shots).
    const DATABASE_TIMELINE_CALENDAR_LAYOUT_BYTES = 1_128;
    // research/22 §10: side peek resize handle, docked side details panel, drag transition off.
    const DATABASE_SIDE_PEEK_WIDTH_BYTES = 1973;
    // database.css: the number range's [start] – [end] row and the 99+ switch's hint (research/22 §5, §7).
    const DATABASE_GROUP_RANGE_TEXT_BYTES = 903;
    // database.css: the table cell editor box, 6px with the menu shadow, its 8px 9px inputs and token (research/22 §4).
    const DATABASE_CELL_EDITOR_LOOK_BYTES = 1_164;
    // database.css: url, email and phone underline line + its token, and the row page link value's Comment and Copy (research/22 §3).
    const DATABASE_LINK_CELL_UNDERLINE_BYTES = 1_055;
    // database.css: Edit cadence, its day chips and the banner button's chevron (research/21 §3).
    const DATABASE_TEMPLATE_CADENCE_BYTES = 2_807;
    // database.css: the row page's 34px property value row (research/22 §3).
    const DATABASE_PEEK_VALUE_ROW_BYTES = 253;
    // database.css: the date picker's Date format, Time format and Time zone rows and their menus (notion-measure12/17-date-edit).
    const DATABASE_DATE_PICKER_ROWS_BYTES = 777;
    // database.css: "+ New page" button hover and the favorited star (research/22 §12, §14).
    const DATABASE_DARK_GAPS_STAR_BYTES = 612;
    // database.css: the calendar drag box from empty grid space (research/23 §2c).
    const DATABASE_CALENDAR_BOX_BYTES = 289;
    // database.css: the time zone menu's search, headings and two-line rows (research/23 §1).
    const DATABASE_TIME_ZONE_MENU_BYTES = 1_231;
    // database.css: timeline resize handles 6px outside the bar, and the measured green map pin (research/23 §3b, §5b).
    const DATABASE_TIMELINE_HANDLE_MAP_PIN_BYTES = 218;
    // database.css: backlink paths shortened to "first / ... / parent", each part cut by width (research/23 §4).
    const DATABASE_BACKLINK_CRUMBS_BYTES = 331;
    // database.css: dark panel, date picker, "+ Filter", "Empty" and form field inks (research/21 §1c, §1k, §1l, §1m).
    const DATABASE_DARK_LEFTOVERS_BYTES = 2_429;
    // database.css: research/26 light values and dark leftovers: root title label, today circle and button, 180 submenus,
    // center peek title, side peek hovers, reminder blue, dark brown and blue board tokens, card hover channel.
    const DATABASE_LIGHT_VALUES_BYTES = 2_421;
    // database.css: the backlink title fills its row so the path sits at the right end (research/23 §4).
    const DATABASE_BACKLINK_RIGHT_PATH_BYTES = 192;
    // database.css: bordered sort buttons, selection bar dividers, the property menu icon button, the panel × (research/26 §3, §1b).
    const DATABASE_NOTION_ELEMENTS_BYTES = 3_845;
    // database.css: the property menu's inline description field under the name row (research/30 X2).
    // [data-blok-field] in its selector: field.css loads later and would win a tie.
    const DATABASE_PROPERTY_DESCRIPTION_FIELD_BYTES = 271;
    // assistant.css + colors.css: the Ask AI live preview's holder gap, overlay box, heading parity rules,
    // shimmer slots, word blur-in and violet tail, plus their light and dark tokens (2026-10-20).
    const ASSISTANT_LIVE_PREVIEW_BYTES = 3_831;
    // assistant.css: a block being rewritten by Ask AI hides its text fields; nested child blocks stay visible (2026-10-20).
    const ASSISTANT_REWRITE_PREVIEW_BYTES = 594;
    // assistant.css: the fallback reveal for an Ask AI batch that never streamed, and its reduced-motion reset (2026-10-20).
    const ASSISTANT_FALLBACK_REVEAL_BYTES = 1_140;
    // assistant.css: the bar moves into the page at the caret (one-row field with
    // status shine, summary and Undo/Keep icons, the "Show more" panel, shimmer
    // slots, wobble, reduced motion incl. the chevron and press), minus the bottom dock: the measured overage.
    const ASSISTANT_IN_PAGE_BAR_BYTES = 4_610;
    // assistant.css: the preview heading rules drop to heading.css's (0,1,0) via :where(), so a host's
    // unscoped .m-0 hits both alike, plus the comment saying why (2026-10-20).
    const ASSISTANT_PREVIEW_HEADING_SPECIFICITY_BYTES = 250;
    // colors.css: the "· Database" search suffix ink, light and both darks (research/30 B4).
    const POPOVER_SEARCH_SUFFIX_INK_BYTES = 257;
    // popover-animation.css + colors.css: the dark menu row label ink, both darks (research/30 B4),
    // and the selected heading tile reading the same ink (+37).
    const POPOVER_ITEM_LABEL_INK_BYTES = 748;
    // database.css: the delete-last-view dialog's round × and its fill tokens (research/30 B3).
    const DATABASE_CONFIRM_CLOSE_BYTES = 1_038;
    // database.css: the radio cards of "Delete the last view for this data source?" (research/26 §5a).
    const DATABASE_LAST_VIEW_CHOICE_BYTES = 1_844;
    // database.css: the bordered timeline "Manage in Calendar" button and the panel's "leaves this app" arrow (research/26 §3d, §4d).
    // +378: the same button on the calendar toolbar, and only the calendar arrows flip in RTL (research/28:129).
    const DATABASE_MANAGE_CALENDAR_BYTES = 510 + 378;
    // database.css: the timeline off-screen chip hover fill, light and dark (research/26 §4d).
    const DATABASE_TIMELINE_CHIP_HOVER_BYTES = 331;
    // database.css: the Suggested template tiles and the Customize modal (research/27 §1).
    const DATABASE_STARTER_TEMPLATES_BYTES = 6_886;
    // database.css: pressed View settings row and ×, Today/Now hover, light and dark (research/27 §6).
    const DATABASE_PRESSED_FILLS_BYTES = 1_106;
    // database.css: a template's database icon and the template menu's "Default" (research/27:42, :44).
    const DATABASE_STARTER_ICON_BYTES = 993;
    // database.css: "Learn about reminders" and "Learn about imports" (research/23 §1, research/26 §2).
    const DATABASE_HELP_LINKS_BYTES = 1_177;
    // database.css: the time zone rows' 1px gap and the menu comment (research/30 B25).
    const DATABASE_TIME_ZONE_ROWS_BYTES = 87;
    // database.css: "More templates" gallery, red/orange/yellow template tints, hidden-properties line, icon offset (research/26 §2, research/27 §1e, research/30 B8).
    const DATABASE_MORE_TEMPLATES_BYTES = 10_204;
    // assistant.css: Space hides the empty block under the Ask AI bar (bd2501b4, +179), the Stop/Continue comment (be6c08ed, +37)
    // and the prompt field's square corners (e14c7b26, +96), and the action buttons row under the field (be2e7de0, +369).
    const ASSISTANT_REPLACED_BLOCK_BYTES = 179 + 37 + 96 + 369;
    // assistant.css: the Ask AI "Halo" buttons: send halo, round Stop with its arc, pill actions with icons and rise-in.
    // +1801: Discard and Keep as labelled pills, Send and Keep halos on hover only, Stop's arc always (2026-10-22).
    const ASSISTANT_HALO_BUTTONS_BYTES = 4757 + 1801;
    // assistant.css: while working the rose dims and a coloured light runs round it, no glow, plus the raw hue tokens (2026-10-22).
    const ASSISTANT_ROSE_LIGHT_BYTES = 1689;
    // database.css: the board sub-group band toggle joins the table group toggle rules, and a folded band hides its cards (research/31 §3).
    const DATABASE_BAND_TOGGLE_BYTES = 482;
    // database.css: the purple template tile (Campaign Management, research/31 shot 51).
    const DATABASE_PURPLE_TEMPLATE_TILE_BYTES = 632;
    // database.css: the pink template tile (Product Roadmap, research/33 §3.13).
    const DATABASE_PINK_TEMPLATE_TILE_BYTES = 396;
    // Selected-state rules reach only the selected block's own tool (holder > content > tool root), so a selected toggle or callout keeps its fill: +319 across main, image, video, audio and tables.css.
    const SELECTED_OWN_BLOCK_BYTES = 319;
    // database.css: the up/down chevron in the CSV Import Location field and a form Dropdown question (research/31 §5a, research/12 §4).
    const DATABASE_SELECT_CHEVRON_BYTES = 460;
    // database.css: Notion's inks, hover fill and AA steps as database tokens, board blue/green/default, checkbox and switch blue;
    // colors.css + tokens.css: Notion's tooltip bg, inks and shadow (plans 34 colour audit); +8 for the form dropdown chevron moving to the database tertiary ink.
    const DATABASE_NOTION_COLOURS_BYTES = 7_135 + 50 + 6 + 8;
    // database.css: a status option's "Set as default" row and its "Default" mark (research/30 §10f).
    const DATABASE_STATUS_DEFAULT_BYTES = 169;
    // database.css: the Customize preview's group headings (research/30 B8).
    const DATABASE_PREVIEW_GROUPS_BYTES = 221;
    // database.css: a board's Card layout box, its two drawn tiles, and Compact card properties (research/30 §10f).
    const DATABASE_CARD_LAYOUT_BYTES = 2_580;
    // database.css: research/33 §4 colours — board orange/purple/pink/red/brown tints, rings and dark counts, status dots,
    // pressed fills, the dark calendar today digit, the row page divider, the picked Card layout tile label.
    const DATABASE_NOTION_COLOURS_PASS2_BYTES = 4_692;
    // database.css: confirm dialogs' filled red button and picked-card ring tokens (research/26 §5a, 33 §3.10).
    const DATABASE_CONFIRM_LOOK_BYTES = 1_016;
    // database.css: the 17px title on Reset and "Delete the last view…" (research/10 §5, 26 §5a).
    const DATABASE_CONFIRM_LARGE_TITLE_BYTES = 204;
    // database.css: picked calendar events and timeline bars draw a gray halo inside the card (research/35 §1.4, §1.5).
    const DATABASE_CAL_TIMELINE_HALO_BYTES = 1_218;
    // database.css: research/35 §1.1-§1.3, §1.8 — gray column count and dark cards, yellow card hover, "New" pressed, template "…" inks.
    const DATABASE_ROUND13_BOARD_TOOLBAR_BYTES = 1_910;
    // database.css: dark confirm values, the last-view dialog's hairlines, 32px trash, 10px ×, radios and card sizes (research/35 §1.7, §10).
    const DATABASE_CONFIRM_ROUND13_BYTES = 2_131;
    // database.css: the property description field stops at three lines and scrolls (research/35 §5).
    const DATABASE_DESCRIPTION_FIELD_CAP_BYTES = 100;
    // database.css: the place editor after a pick, with its map, × and Google Maps button (research/35 §9).
    const DATABASE_PLACE_VIEW_BYTES = 1_890;
    // database.css: the place hover card's map box holds MapLibre's canvas (position: relative).
    const DATABASE_PLACE_CARD_MAP_BYTES = 111;
    // database.css: research/36 §1, §7, §8: board hovers, the place map button, the Reset dialog.
    const DATABASE_ROUND14_COLOURS_BYTES = 5_170;
    // colors.css + main.css: the gray tint on the text Ask AI works on (--blok-selection-inactive).
    const ASSISTANT_SELECTION_TINT_BYTES = 418;
    // database.css: research/36 §8.1: the plain confirm box's gaps (324x193 with two lines of text).
    const DATABASE_PLAIN_CONFIRM_BYTES = 688;
    // assistant.css: the Ask AI actions row clips while it folds, and its chips dissolve.
    const ASSISTANT_ACTIONS_FOLD_BYTES = 667;
    // ask-ai-menu.css + its import: the Ask AI menu's rose light, unfold, icon acts, hue ink, shine and seam.
    const ASK_AI_MENU_MOTION_BYTES = 10_499;
    // ask-ai-icons.css + its import: the Ask AI skill icons' acts, shared by the bar's chips and the menu, less the menu acts it replaces.
    const ASK_AI_SKILL_ICONS_BYTES = 5_887;
    // bookmark.css: a cover that fails to load is drawn as a page sketch whose corner peels back on hover.
    const BOOKMARK_PEEL_COVER_BYTES = 5_955;
    // isolation.css: --blok-font-sans is Notion's longer font stack.
    const NOTION_FONT_STACK_BYTES = 111;
    // database.css: research/37 §4.1-4.2 and 35 §8: dark Reset, map button and help link inks, the confirm keyboard ring, the pin fill.
    const DATABASE_DARK_RESET_MAP_BYTES = 644;
    // database.css: research/35 §1.8: the templates menu's 28px rows.
    const DATABASE_TEMPLATE_MENU_ROWS_BYTES = 307;
    // database.css: the "New database" placeholder's warm gray ink, light and dark.
    const DATABASE_TITLE_PLACEHOLDER_BYTES = 580;
    // database.css: a disabled toolbar button (⚡ / ✦ while locked) keeps no fill.
    const DATABASE_TOOLBAR_DISABLED_BYTES = 183;
    // database.css: list and gallery parity (findings-listgallery L01-L22).
    // +86: the growth measured once the list, creation and peek lanes landed together on main.
    const DATABASE_LIST_GALLERY_BYTES = 851 + 86;
    // database.css: table grid feel (title page glyph, header line, dark header, empty-table lines and Add property, title editor weight, file chip glyph); measured growth.
    // +174: the floated sub-item toggle.
    const DATABASE_TABLE_GRID_FEEL_BYTES = 1_982 + 174;
    // database.css: feel/findings-table T11: the column header menu's 28px rows and no 400px cap.
    const DATABASE_HEADER_MENU_BYTES = 473;
    // database.css: feel/findings-table T12: the add property menu's 400-wide type grid and height cap.
    // database.css: feel/findings-table T15: the row menu's 29px rows and 12px gray footer (+ the add property menu's border-box).
    const DATABASE_ROW_MENU_BYTES = 437;
    // database.css: feel/findings-table T17: the status popover's group dividers and shrinkable search.
    const DATABASE_STATUS_POPOVER_BYTES = 480;
    // database.css: feel/findings-table T18: the multi-select popover's handles show at rest.
    const DATABASE_MULTI_HANDLES_BYTES = 219;
    // database.css: feel/findings-table T13: the selection bar's glyph gap; only the tabs hide under it.
    const DATABASE_SELECTION_BAR_BYTES = 154;
    // database.css: feel/findings-table T27: the filter list's highlighted option.
    const DATABASE_FILTER_LIST_ACTIVE_BYTES = 45;
    // database.css: feel/findings-toolbar V16–V29: the chip bar, chip and date popovers, sort panel, search box and match tint, the New ▾ head, Clear search.
    const DATABASE_FILTER_SORT_FEEL_BYTES = 5_634;
    // database.css: feel/findings-caltimeline: calendar live resize and move ghost,
    // +468: the toolbar "No date (N)" and its popover rows, less the old inline list.
    // +1_694: the timeline's month, ‹ ›, one-row header, "+ New" lane and the new bar's title field.
    // +3_583: the timeline drag range pill, edge marker and readout, and the dependency connector.
    // +1_050: calendar sizes (week row, inline/full-width cells, lane pitch, "+", arrows, event inset).
    // +3_787: the timeline frame (cut-bar chip, canvas fill, today dot, zoom rows) and the table panel parts.
    // +94: the connector's stub lets a press through to the end resize handle.
    // +115: the cut-bar chip and the connector chevron mirror in RTL.
    // +52: the growth measured once the lane landed on main's database.css.
    const DATABASE_CAL_TIMELINE_FEEL_BYTES = 700 + 468 + 1_694 + 3_583 + 1_050 + 3_787 + 94 + 115 + 52;
    // database.css: feel/findings-table T13: the uncapped board and list bar still hides the whole toolbar.
    const DATABASE_SELECTION_BAR_BOARD_BYTES = 233;
    // database.css: feel/findings-toolbar V09: view settings docks at the window's end edge with radius 10.
    const DATABASE_VIEW_SETTINGS_DOCK_BYTES = 228;
    // database.css: feel/findings-toolbar V11: 20px glyphs on the view settings rows.
    const DATABASE_VIEW_SETTINGS_GLYPH_BYTES = 328;
    // database.css: feel/findings-toolbar V10: the view settings glyph tile and "View name" field.
    const DATABASE_VIEW_SETTINGS_NAME_BYTES = 753;
    // database.css: feel/findings-toolbar V13: the Layout page's tile grid, its gray chosen tile and ✓.
    const DATABASE_VIEW_SETTINGS_LAYOUT_TILES_BYTES = 1_805;
    // database.css: feel/findings-toolbar V14: the Property visibility header, rows and eye switches.
    const DATABASE_VIEW_SETTINGS_PROPERTY_EYES_BYTES = 1_522;
    // database.css: feel/findings-toolbar V25: the docked panel's 24x22 Back.
    const DATABASE_VIEW_SETTINGS_BACK_BYTES = 375;
    // database.css: feel/findings-rowpage R09-R16, R26, R29: the row page's property handle, Add a property,
    // header hover row, comment avatar, value pill, body start and file chip.
    const DATABASE_ROW_PAGE_PROPS_BYTES = 3278;
    // database.css: the row page property menu: 14px regular titles, 8px separators, no gap under the last row.
    const DATABASE_ROW_PAGE_MENU_BYTES = 574;
    const DATABASE_ADD_PROPERTY_GRID_BYTES = 514;
    // database.css: board columns (findings-board): the status header pill, the AA count inks, "+ New page" type.
    const DATABASE_BOARD_COLUMNS_BYTES = 540;
    // database.css: a board card title edits in place at 15px with the blank page glyph.
    const DATABASE_CARD_TITLE_EDIT_BYTES = 653;
    // database.css: board card action glyphs are 16px.
    const DATABASE_CARD_GLYPH_SIZE_BYTES = 173;
    // database.css: the row menu grows to the window instead of the 400px cap.
    const DATABASE_ROW_MENU_HEIGHT_BYTES = 264;
    // database.css: a board card's select pill is 18px at 12px.
    const DATABASE_CARD_SELECT_PILL_BYTES = 229;
    // database.css: the "Add …" rows of a card whose title is being edited.
    const DATABASE_CARD_GHOST_ROWS_BYTES = 410;
    // database.css: the board card title placeholders take an AA ink.
    const DATABASE_CARD_PLACEHOLDER_AA_BYTES = 74;
    // database.css: feel/findings-rowpage: the peeks' box in the top layer (R02),
    // +1_847: Notion's 44px top bar, its rules, hover reveal, glyph sizes and inks (R03-R05, R28, R30),
    // +1_741: the full page's "database / page" path and 40px title (R17), the center peek's 708px column (R20).
    // +313: the bar stays revealed while the mode menu is open, and palette tokens skip top-layer elements inside an editor
    // (colors.css, database.css, popover-animation.css) so a peek inherits the host's tokens.
    // +297: the side peek's page starts 4px under its bar (R11), measured after the rebase onto rowpage-props.
    const DATABASE_PEEK_SHELL_BYTES = 709 + 1_847 + 1_741 + 313 + 297;
    // database.css: keys and dark views (findings-darkkeys): no ring on a selected timeline bar (K10).
    // +1_730: the property menu name field (K04), dark OPEN pill (K06), switches (K11) and date picker dividers (K12).
    const DATABASE_KEYS_VIEWS_BYTES = 233 + 1_730;
    // database.css: creation panels (findings-creation N03, N19): 44px tile rows, 30px tiles, 20px glyphs, the 10px box.
    // +1_449: the unlinked linked view's pill, folder glyph, "New table" and its dark border token (N18, N22).
    // +884: the empty feed's ringed "+ New page" tile (N20).
    // +2_393: tinted template cards, the status pill dot and the Customize preview's tab and header glyphs (N06, N07).
    const DATABASE_CREATION_FEEL_BYTES = 1_434 + 1_449 + 884 + 2_393;
    // assistant.css: the Ask AI answer lands in bloom (the rose draws in colour, the text reveals soft to sharp), head aligned to its first line.
    const ASSISTANT_BLOOM_BYTES = 2_752;
    // database.css: feel/findings-toolbar V01-V04, V26, V27, V32, V33: the one-view title row, its "…",
    // the Add view tile grid and the tab row sizes (measured as the file's growth).
    const DATABASE_VIEW_TABS_BYTES = 3_418;
    // database.css: the row page label cell, icon and handle crossfade, 4px value, status dot gap, add-property plus.
    const DATABASE_ROW_PAGE_PARITY_BYTES = 2_308;
    // database.css: editors over a row page value (notion-spec §7): the 38px text box,
    // plus 1_232 for the select and status pickers' 12px insets, handles and check marks.
    const DATABASE_VALUE_EDITOR_BYTES = 202 + 1_232;
    // database.css: the add-property menu as Notion's (290px, one column, type glyph, AI Autofill rows),
    // plus 775 for the "Type" search line.
    const DATABASE_ADD_PROPERTY_MENU_BYTES = 1_351 + 775;
    // database.css: the date picker laid out as Notion's (field look, 20px header, 28px days, row insets and dividers).
    const DATABASE_DATE_PICKER_BYTES = 773;
    // database.css: the row page's full-size type glyph, plus 172 for Notion's side peek insets,
    // plus 999 for the status picker's group rhythm.
    const DATABASE_ROW_PAGE_FINISH_BYTES = 18 + 172 + 999;
    // database.css: the Edit property panel's Show as tiles (Number, Bar, Ring).
    const DATABASE_SHOW_AS_TILES_BYTES = 1_515;
    // database.css: a Number's Bar or Ring keeps its size in a block-level table cell.
    const DATABASE_NUMBER_GAUGE_BYTES = 470;
    // database.css: Bar and Ring at Notion's size and colours, the ring as an svg (notion-spec-2 §7).
    const DATABASE_NUMBER_GAUGE_SPEC_BYTES = 1_334;
    // database.css: the row page panel's plain-text values, plus Notion-sized tiles and gauges.
    const DATABASE_PANEL_VALUES_TILES_BYTES = 1_069;
    // database.css: the row page title text starts over the label icons (side peek and full page).
    const DATABASE_ROW_PAGE_TITLE_INSET_BYTES = 316;
    // database.css: the row page panel's Color / Divide by box and its inset all-views note.
    const DATABASE_PANEL_GAUGE_BOX_BYTES = 2_664;
    // database.css: the Edit property panel's 8px inset, and the gauge box, tiles and down chevron in the header submenu too.
    const DATABASE_PANEL_INSET_HEADER_BOX_BYTES = 4_624;
    // database.css: the Edit formula row's chevron ends 8px from the row end.
    const DATABASE_EDIT_FORMULA_CHEVRON_BYTES = 144;
    // database.css: the yellow gauge's own 3:1 token, light and dark.
    const DATABASE_GAUGE_YELLOW_BYTES = 273;
    // database.css: the gauge box's Show number row and the property menu switch row.
    const DATABASE_SHOW_NUMBER_BYTES = 1_744;
    // assistant.css: the Ask AI question before an unlock (Keep locked / Unlock) and its comment.
    const ASSISTANT_UNLOCK_QUESTION_BYTES = 359;
    // database.css: database submenus keep the database inks; header submenus read 14px regular.
    const DATABASE_SUBMENU_TEXT_BYTES = 886;
    // database.css: the layout reset row, Notion's 56px menu with the u-turn glyph.
    const DATABASE_LAYOUT_RESET_ROW_BYTES = 1_006;
    // database.css: each colour swatch's ring in its own colour, and the ten dark ring tokens in both dark blocks.
    const DATABASE_SWATCH_RING_BYTES = 3_163;
    // database.css: the database switch's own 3:1 off track, light.
    const DATABASE_SWITCH_OFF_TRACK_BYTES = 176;
    // database.css: one 14px rule for every header-look menu, Notion's 296px Color list, the reset glyph's ink.
    const DATABASE_MENU_FOLLOWUPS_BYTES = 500;
    // database.css: Show original of a Number as one gauge per value, and the Color button's fill while its list is open.
    const DATABASE_ROLLUP_LIST_COLOR_BUTTON_BYTES = 3_239;
    // database.css: a card's lone gauge (full bar, 18px ring), the gallery's 11px inset, the peek's Comments heading.
    const DATABASE_CARD_GAUGE_COMMENTS_HEADING_BYTES = 1_818;
    // database.css: a numeric rollup at the table cell's end in tabular figures.
    const DATABASE_ROLLUP_NUMERIC_CELL_BYTES = 355;
    // database.css: the side peek's wrapped rollup list (6px lines, 21px items), a card Number's bar across the line.
    const DATABASE_PEEK_LIST_CARD_BAR_BYTES = 490;
    // database.css: a card's rollup list items never grow, even when the list wraps.
    const DATABASE_CARD_LIST_ITEM_BYTES = 181;
    // database.css: lists off the Edit property panel pad 4px, open on the current row in the hover tint, keep a checked row unfilled; the type list's "Type" line.
    const DATABASE_PANEL_LIST_BYTES = 2_428;
    // database.css: the Related property name field of Add related property (notion-spec-2 §17.1).
    const DATABASE_MIRROR_NAME_FIELD_BYTES = 863;
    // database.css: panel lists cap at 70vh; Target property's search field takes Notion's size.
    const DATABASE_PANEL_LIST_CAP_SEARCH_BYTES = 666;
    // database.css: tabular figures in table Number and Formula cells (research/35 §17).
    const DATABASE_TABLE_TABULAR_FIGURES_BYTES = 240;
    // database.css: table cell editors open with no fade or scale (research/08 Motion).
    const DATABASE_TABLE_EDITOR_NO_MOTION_BYTES = 406;
    // database.css: a number formula sits at the end of its table cell (notion-spec-2 §19.13).
    const DATABASE_FORMULA_NUMBER_END_BYTES = 129;
    // database.css: a Number or number formula cell's Comment + Copy box hugs the start edge (notion-spec-2 §19.20).
    const DATABASE_CELL_PILL_START_BYTES = 460;
    // database.css: a number rollup's box (a Show original list of numbers too) hugs the start edge; Configure rollup is 20 wide (notion-spec-2 §18.2, §20.11).
    const DATABASE_ROLLUP_CELL_ACTIONS_BYTES = 382;
    // database.css: an open cell editor hides its cell's hover box (side-by-side-2 Top 20).
    const DATABASE_EDITOR_OPEN_HIDES_ACTIONS_BYTES = 297;
    // main.css: Tailwind skips the pptx engine folder (cafd284d).
    const MAIN_PPTX_SOURCE_SKIP_BYTES = 119;
    // main.css: Tailwind makes no container class from the variable name.
    const MAIN_CONTAINER_SKIP_BYTES = 156;
    // database.css: an unchecked table checkbox fills on hover (notion-spec-2 §18.2).
    const DATABASE_CHECKBOX_HOVER_BYTES = 750;
    // database.css: peek value editors open with no fade or scale too (notion-spec-2 §19.22).
    const DATABASE_VALUE_EDITOR_NO_MOTION_BYTES = 306;
    // database.css: the Place search's one highlighted row (research/36 §7); no ring on the focused place view.
    const DATABASE_PLACE_ROW_HIGHLIGHT_BYTES = 257;
    // database.css: Add a property's "Search types…" field opens under the Type label (notion-spec-2 §18.5).
    const DATABASE_ADD_PROPERTY_SEARCH_BYTES = 308;
    // database.css: the table header "+" picker's 400-wide two-column grid (research/08).
    const DATABASE_HEADER_PICKER_GRID_BYTES = 418;
    // database.css: the table status picker takes Notion's 240x289 layout (notion-spec-2 §18.3).
    const DATABASE_STATUS_PICKER_TABLE_BYTES = 1_620;
    // database.css: the person picker takes Notion's 240-wide layout (notion-spec-2 §18.3).
    const DATABASE_PERSON_PICKER_BYTES = 759;
    // database.css: the table relation picker takes Notion's head, label and 32px page rows (notion-spec-2 §18.3).
    const DATABASE_RELATION_PICKER_BYTES = 1_019;
    // database.css: the table relation picker's "Select more" label (notion-spec-2 §19.2).
    const DATABASE_RELATION_GROUPS_BYTES = 92;
    // database.css: the table relation picker's 4px rows and "+" / "−" button (notion-spec-2 §19.15).
    const DATABASE_RELATION_TOGGLE_BYTES = 1_408;
    // database.css: Select and Multi-select picker rows place the handle and "⋯" as measured (notion-spec-2 §19.14).
    const DATABASE_SELECT_ROW_INSET_BYTES = 568;
    // database.css: a lone file chip fills its table cell (notion-spec-2 §18.1).
    const DATABASE_FILE_CHIP_FILL_BYTES = 423;
    // database.css: the picker head's 9.25px as one token, and the 1px row gaps as the space token.
    const DATABASE_PICKER_LENGTH_TOKENS_BYTES = 275;
    // database.css: the select head, hint and option "⋯" take Notion's sizes (research/08).
    const DATABASE_SELECT_PICKER_BYTES = 287;
    // database.css: the table picker rules are scoped off the row page, which keeps its own measurements.
    const DATABASE_TABLE_PICKER_SCOPE_BYTES = 1_796;
    // file.css: the Word preview's paper, page and note rules; its renderer writes inline styles only.
    const DOCX_PAPER_BYTES = 1_224;
    // database.css + keyframes.css: Add a property closes as its open in reverse (notion-spec-2 §19.22).
    const DATABASE_ADD_PROPERTY_CLOSE_BYTES = 432;
    // database.css: the table header "+" name box in the header cell, its grid at half the window (notion-spec-2 §19.11).
    const DATABASE_HEADER_PLUS_NAME_BOX_BYTES = 907;
    // fonts.css: the inlined woff2 from the 04519541 dependency refresh is 148 bytes larger.
    const FONT_REFRESH_BYTES = 148;
    // database.css: the formula warning mark, inline in the secondary ink at 16px (db0d20e6, 2deaa2a2).
    const DATABASE_FORMULA_ERROR_MARK_BYTES = 212;
    // database.css: the confirm dialog scrolls, so a button's long agent message can be read to its end.
    const DATABASE_CONFIRM_SCROLL_BYTES = 219;
    // database.css: the bar over a filled place, its address chip and its token (notion-spec-2 §19.18).
    const DATABASE_PLACE_VIEW_BAR_BYTES = 1_090;
    // database.css: the gallery card file chip (notion-spec-2 §19.17).
    const DATABASE_GALLERY_FILE_CHIP_BYTES = 577;
    // database.css: the Button's press fill, its fade and its card row (notion-spec-2 §19.19).
    const DATABASE_BUTTON_PRESS_BYTES = 664;
    // database.css: the Place hover card paints its own white surface (notion-spec-2 §19.18).
    const DATABASE_PLACE_CARD_SURFACE_BYTES = 408;
    // database.css: the table files box and its Upload / Link panel (notion-spec-2 §18.3, §19.17, §19.22).
    const DATABASE_FILES_PICKER_BYTES = 5_422;
    // database.css: the URL cell's grey path and the header menu's Show full URL switch row (notion-spec-2 §18.1, §19.21).
    const DATABASE_URL_PATH_AND_SWITCH_ROW_BYTES = 955;
    // database.css: the relation chip's page icon and underlined 500 title (notion-spec-2 §18.1, §19.17).
    const DATABASE_RELATION_CHIP_BYTES = 1_107;
    // database.css: the option search takes no natural width, so the picker stays 300 (notion-spec-2 §19.1).
    const DATABASE_SELECT_SEARCH_WIDTH_BYTES = 154;
    // database.css: the database icon in the table relation picker's head (notion-live-3/relation-editor.png).
    const DATABASE_RELATION_SCOPE_ICON_BYTES = 456;
    // database.css: a table file name stays on one line in a wrapping cell (notion-spec-2 §18.1).
    const DATABASE_TABLE_FILE_NAME_LINE_BYTES = 99;
    // isolation.css: the body-mounted link hover card gets Blok's font, not the host page's.
    const LINK_HOVER_CARD_FONT_BYTES = 205;
    // database.css: a person cell's 20px line keeps the 37px row (notion-spec-2 §18.1).
    const DATABASE_TABLE_PILL_LINE_BYTES = 364;
    // database.css: Status, Created by and Last edited by cells pad 8px (notion-spec-2 §18.1, §20.1).
    const DATABASE_TABLE_PILL_CELL_PADDING_BYTES = 327;
    // database.css: a checked table checkbox has no border (notion-spec-2 §18.1).
    const DATABASE_TABLE_CHECKBOX_NO_BORDER_BYTES = 229;
    // database.css: time cells never wrap, "by" names end in "…", 18px gallery avatars (notion-spec-2 §20.1).
    const DATABASE_STAMP_CELLS_BYTES = 1_878;
    // database.css: the rollup setup menu's floor width, labels and rules (notion-spec-2 §20.11).
    const DATABASE_ROLLUP_SETUP_BYTES = 1_071;
    // database.css: a gallery card's checkbox name beside the box (notion-spec-2 §19.17).
    const DATABASE_GALLERY_CHECKBOX_NAME_BYTES = 273;
    // database.css: gallery card pills 18 tall, 12/18 (notion-spec-2 §19.17).
    const DATABASE_GALLERY_PILL_BYTES = 249;
    // database.css: Relation cells pad 8px on a 20px line (notion-spec-2 §21.5).
    const DATABASE_TABLE_RELATION_CELL_PADDING_BYTES = 80;
    // database.css: the Edit formula box's 12px radius and its title row with a close × (notion-spec-2 §18.3).
    const DATABASE_FORMULA_BOX_BYTES = 970;
    // database.css: the side peek's first property sits 17px under the title (notion-live-3/raw/peek-1.png).
    const DATABASE_PEEK_FIRST_ROW_BYTES = 220;
    // database.css: the Edit formula box stays inside a narrow window.
    const DATABASE_FORMULA_BOX_CAP_BYTES = 169;
    // database.css: Text, Number, Date and URL cells are cut with no ellipsis (notion-spec-2 §21.1, §22.4).
    const DATABASE_TABLE_TEXT_CLIP_BYTES = 326;
    // database.css: an unwrapped gallery card URL stays on one line (notion-spec-2 §22.1).
    const DATABASE_GALLERY_URL_NOWRAP_BYTES = 397;
    // database.css: a board card's Button row pads 4px, as the gallery's (notion-spec-2 §21.7).
    const DATABASE_BOARD_BUTTON_ROW_BYTES = 103;
    // database.css: a board card's checkbox, 14x14 with its name beside it (notion-spec-2 §21.7).
    const DATABASE_BOARD_CHECKBOX_BYTES = 310;
    // database.css: 18px avatars on a board card (notion-spec-2 §21.7).
    const DATABASE_BOARD_AVATAR_BYTES = 201;
    // database.css: a board card's file chip, 20 tall, at most 200 wide (notion-spec-2 §21.7).
    const DATABASE_BOARD_FILE_CHIP_BYTES = 280;
    // database.css: a board card's relation chip, 14.4px glyph and 12/18 title (notion-spec-2 §21.7).
    const DATABASE_BOARD_RELATION_CHIP_BYTES = 454;
    // database.css: a board card's status pill takes the 12/18 card pill (notion-spec-2 §21.7).
    const DATABASE_BOARD_STATUS_PILL_BYTES = 37;
    // database.css: checked peek and card checkboxes have no border, card boxes 14x14 (notion-spec-2 §21.4).
    const DATABASE_PEEK_CARD_CHECKBOX_BYTES = 362;
    // database.css: a related page's own emoji in its chip, 18px, 14.4px on a card (notion-spec-2 §21.6).
    const DATABASE_RELATION_CHIP_EMOJI_BYTES = 412;
    // database.css: a table file's "⋯", its View original / Rename / Delete menu and Rename field (notion-spec-2 §21.3).
    const DATABASE_FILE_MENU_BYTES = 2_258;
    // database.css: the table relation picker's divider and "+ New <query> in <database>" row (notion-spec-2 §21.2).
    const DATABASE_RELATION_CREATE_ROW_BYTES = 1_751;
    // database.css: the table relation picker's page-row highlight fill (notion-spec-2 §22.2).
    const DATABASE_RELATION_HIGHLIGHT_BYTES = 369;
    // database.css: the table file "⋯" radius, menu row gap and 364px Rename field (notion-spec-2 §22.3).
    const DATABASE_FILE_MENU_MEASURED_BYTES = 587;
    // database.css: list values keep their size and the row clips the run (notion-spec-2 §21.8).
    const DATABASE_LIST_RUN_BYTES = 58;
    // database.css: list created/edited times cap at 150px with an ellipsis (notion-spec-2 §21.8).
    const DATABASE_LIST_TIME_BYTES = 497;
    // database.css: a list file chip, 13/20 with an ellipsis (notion-spec-2 §21.8).
    const DATABASE_LIST_FILE_CHIP_BYTES = 607;
    // database.css: a list checkbox is 14x14 (notion-spec-2 §21.8).
    const DATABASE_LIST_CHECKBOX_BYTES = 156;
    // database.css: list values are 14/21 (notion-spec-2 §21.8).
    const DATABASE_LIST_VALUE_LINE_BYTES = 21;
    // database.css: a calendar card value row is one 24px line cut at the card edge (notion-spec-2 §21.9).
    const DATABASE_CALENDAR_ROW_BYTES = 422;
    // database.css: the Button pill is 20 tall on calendar cards and timeline bars (notion-spec-2 §21.9).
    const DATABASE_CALENDAR_TIMELINE_BUTTON_BYTES = 142;
    // database.css: a calendar file chip keeps its 200 width (notion-spec-2 §21.9).
    const DATABASE_CALENDAR_FILE_CHIP_BYTES = 231;
    // database.css: a list person slot is capped at max(350px, 4%) (notion-spec-2 §21.8).
    const DATABASE_LIST_PERSON_CAP_BYTES = 200;
    // database.css: the 4px glyph-to-name gap in a board card's file chip (notion-spec-2 §22.6).
    const DATABASE_BOARD_FILE_CHIP_GAP_BYTES = 180;
    // database.css: a file chip's name has no link underline (side-by-side-2 #14).
    const DATABASE_FILE_CHIP_NO_UNDERLINE_BYTES = 180;
    // database.css: a board card relation emoji is 14.4px (notion-spec-2 §21.7).
    const DATABASE_BOARD_RELATION_EMOJI_BYTES = 100;
    // database.css: the file chip glyph is 17px in a 20px box (side-by-side-2 #13).
    const DATABASE_FILE_CHIP_GLYPH_BYTES = 140;
    // database.css: the table files box's ⋮⋮ grip, 4px padding and line (notion-spec-2 §19.17, §20.13).
    const DATABASE_FILES_BOX_GRIP_BYTES = 1_150;
    // database.css: a calendar card relation draws at the board card's 14.4px (notion-spec-2 §21.9).
    const DATABASE_CALENDAR_RELATION_BYTES = 577;
    // database.css: a calendar card avatar is 18px, as on the board card (notion-spec-2 §21.9).
    const DATABASE_CALENDAR_AVATAR_BYTES = 225;
    // database.css: dark title icon, glyph and letter avatar tokens (notion-spec-2 §23.1).
    const DATABASE_DARK_CELLS_BYTES = 1_292;
    // database.css: the dark OPEN button's inner box (notion-spec-2 §23.2).
    const DATABASE_DARK_OPEN_BYTES = 802;
    // database.css: a select chip's gray × in dark (notion-spec-2 §23.3).
    const DATABASE_DARK_CHIP_REMOVE_BYTES = 347;
    // database.css: dark date picker other-month days, arrows and value chevrons (notion-spec-2 §23.3).
    const DATABASE_DARK_DATE_PICKER_BYTES = 854;
    // database.css: the relation picker's lifted +/− button in dark (notion-spec-2 §23.3).
    const DATABASE_DARK_RELATION_TOGGLE_BYTES = 327;
    // database.css: header menu values and their chevrons in dark (notion-spec-2 §23.4).
    const DATABASE_DARK_MENU_VALUE_BYTES = 689;
    // database.css: the Place hover card hugs its text, 216 at least, with a 14/20 name and a 168px map (r12 #12).
    const DATABASE_PLACE_CARD_FIT_BYTES = 500;
    // database.css: the 280x84 person profile card with a 56px avatar (notion-spec-2 §18.2).
    const DATABASE_PERSON_CARD_BYTES = 1_300;
    // database.css: the Edit formula box's preview with its type chip, the list with section labels, the help pane.
    const DATABASE_FORMULA_EDITOR_PANES_BYTES = 3_125;
    // database.css: the table relation picker's clear × (notion-spec-2 §21.2).
    const DATABASE_RELATION_CLEAR_BYTES = 601;
    // database.css + field.css: the formula box's property tokens, its placeholder and its contenteditable focus.
    const DATABASE_FORMULA_TOKENS_BYTES = 1_472;
    // database.css: the Edit property "Options" heading's measured line and weight (notion-spec-2 §24.8).
    const DATABASE_OPTIONS_HEADING_BYTES = 113;
    // database.css: the row checkbox fades on its own at 0.7/1 and + ⋮⋮ hide on a selected row (notion-spec-2 §24.3).
    const DATABASE_ROW_CHECKBOX_GUTTER_BYTES = 835;
    // database.css: the OPEN button's 6px gap, 0.5px tracking and 15.25px icon slot (notion-spec-2 §24.7).
    const DATABASE_OPEN_BUTTON_SPACING_BYTES = 256;
    // database.css: the Place chip's address at 14px (side-by-side-3 #11).
    const DATABASE_PLACE_CHIP_NAME_SIZE_BYTES = 128;
    // database.css: the header menu's name input takes no width of its own, so the menu stays 220 (notion-spec-2 §24.10).
    const DATABASE_HEADER_MENU_NAME_FIT_BYTES = 233;
    // database.css: the chip × drawn at Notion's ink size, 20px on Select and Multi-select, 16px on a person (notion-live-3).
    const DATABASE_CHIP_REMOVE_SIZE_BYTES = 242;
    // database.css: Edit property option rows with ⋮⋮ and "›" at rest, 4px in from the submenu (notion-spec-2 §25.6).
    const DATABASE_OPTIONS_ROW_REST_BYTES = 918;
    // database.css: the linked relation picker's 40 / 34 / 12 spacing (notion-live-3/relation-editor.png).
    const DATABASE_RELATION_LINKED_PITCH_BYTES = 621;
    // database.css: Edit formula's "Preview with" row picker, Debug mode and "Discard all changes", less Done (notion-spec-2 §25.1).
    const DATABASE_FORMULA_PREVIEW_PICKER_BYTES = 3_213;
    // database.css: gallery, calendar and timeline start at the text column like the table (side-by-side-4 #2).
    const DATABASE_VIEW_CONTENT_INSET_BYTES = 842;
    // A lazy sheet's marker rule in main.css is longer than the @import it replaces.
    const LAZY_SHEET_MARKER_BYTES = ['fonts', 'database', 'block-preview', 'preview-motion', 'presence']
      .reduce((sum, name) => sum + `[data-blok-sheet='${name}'] { --blok-sheet: ${name}; }`.length - `@import './${name}.css';`.length, 0);
    // database.css: Edit formula help examples with "= result" and a copy button (notion-spec-2 §25.1).
    const DATABASE_FORMULA_HELP_EXAMPLES_BYTES = 851;
    // database.css: round 15: the header "+" grid row gap (§19.11), the light chip × grey, the relation picker title line.
    const DATABASE_ROUND15_MENUS_BYTES = 30 + 117 + 240;
    // database.css: round 16: the column header menu's divider inset and height, and the gap under its name field.
    const DATABASE_ROUND16_HEADER_MENU_BYTES = 721;
    // database.css: round 16: Edit formula example boxes (47 / 30.5 tall, 4 apart) and the sans placeholder.
    const DATABASE_ROUND16_FORMULA_BOXES_BYTES = 741;
    // database.css: round 16: formula syntax colours (tokens, highlights in the box, spans in the examples).
    const DATABASE_ROUND16_FORMULA_SYNTAX_BYTES = 1_535;
    // database.css: round 16: the ↩ at the end of the highlighted Edit formula row.
    const DATABASE_ROUND16_FORMULA_RETURN_BYTES = 1_048;
    // database.css: round 17: Edit formula string colour, Notion's dark syntax colours, example border and ↩ ink.
    const DATABASE_ROUND17_FORMULA_COLOURS_BYTES = 680;
    // database.css: round 17: a narrow view bar folds "+", the icon group and New, and draws "Table ⌄" (notion-spec-2 §26.1).
    const DATABASE_ROUND17_TOOLBAR_FOLD_BYTES = 1_430;
    // database.css: round 18: Edit formula keyword colour and Notion's Type tag fill, light and dark.
    const DATABASE_ROUND18_FORMULA_BYTES = 927;
    // database.css: round 18: the OPEN / CLOSE glyph drawn at Notion's 15x12 ink.
    const DATABASE_ROUND18_OPEN_ICON_BYTES = 193;
    // database.css: round 18: "N more…" as tall as a tab, toolbar icons back to back, "Table ⌄" at 101.4 (notion-spec-2 §26.1).
    const DATABASE_ROUND18_TOOLBAR_FOLD_BYTES = 896;
    // slash-search.css: the "@query" pill painted by ::highlight(blok-page-mention-query).
    const PAGE_MENTION_QUERY_PILL_BYTES = 242;
    // file.css: the code preview's line-number gutter and wrapped lines.
    const FILE_PREVIEW_GUTTER_BYTES = 725;
    // tables.css + colors.css: the full-screen table modal, backdrop, toggle and space-14 token,
    // then its header, shadow token, grow motion, the transition reset that keeps it smooth,
    // the clickable size with its two fields, the button following the table's corner,
    // the page width a closing table takes back, the note on the tighter padding,
    // the size card with its steppers, note and Done button (replacing the two fields),
    // and its "Pick on grid" mode: the text button, readout and cell grid.
    const TABLE_FULLSCREEN_BYTES = 9_318;
    // preflight.css + tables.css: the pointer focus reset lists focusable kinds under
    // [data-blok-top-layer], and the full-screen box inherits its colour, so neither
    // opening nor closing restyles every cell (net of the dropped closing-width rule).
    const TOP_LAYER_RESTYLE_BYTES = 407;
    // tables.css: the full-screen table runs to every edge; the start gap scrolls away; its add bars keep their room.
    const TABLE_FULLSCREEN_EDGES_BYTES = 1_104;
    // The modality gate leads each focus-visible selector, so a keyboard/mouse switch
    // restyles only the rings' targets, not the whole page.
    const MODALITY_GATE_LEADS_BYTES = 121;
    // embed.css: the click-to-load gate a generic embed shows before the reader loads it.
    const EMBED_GENERIC_GATE_BYTES = 1_636;
    // embed.css: the host line above a loaded generic frame, and the toolbar moved below it.
    const EMBED_GENERIC_HOST_BYTES = 911;
    // find, slash-search, database, main: ::highlight() rules moved to their roots, so a
    // big table does not resolve every highlight per element.
    const HIGHLIGHT_ROOT_FORM_BYTES = 1_181;
    // tables.css: off-screen cell containers skip style and layout.
    const TABLE_OFFSCREEN_CELLS_BYTES = 346;
    // tables.css: the table scroller does not rubber-band, so its add bars and grips stay with it.
    const TABLE_SCROLL_NO_BOUNCE_BYTES = 196;
    // tables.css: the full-screen header and close button stay put while the sheet fades out with a shrink.
    const TABLE_FULLSCREEN_LEAVE_BYTES = 642;
    // database.css: blue cards hover blue, a dragged card takes Notion's drag fill, the list gutter fades in.
    const DATABASE_CARD_MOTION_BYTES = 725;
    // database.css: a dragged board group moves only its header strip; the other headers slide.
    const DATABASE_GROUP_DRAG_BYTES = 932;
    // database.css: the gallery preview and the "+ New page" tile follow Notion's sizes.
    const DATABASE_GALLERY_PREVIEW_BYTES = 662;
    // database.css: a list title gives way to the properties.
    const DATABASE_LIST_TITLE_BYTES = 116;
    // database.css: the title row keeps 40px with tabs, the tab bar, list and board match Notion's offsets.
    const DATABASE_VIEW_OFFSETS_BYTES = 502;
    // database.css: the calendar day "+" is Notion's white disc with its shadow; days shared with the last month fade their ink;
    // the timeline bar tint is a layer that fades in, and the hover pill runs past the bar's days;
    // the table chevrons crossfade with a scale; the table panel cites its 280px measurement.
    const DATABASE_VIEWS_TIME_BYTES = 2_690;
    // database.css: the side peek's open-row ring sits on every row at 0, so it fades in and out.
    const DATABASE_PEEK_HALO_FADE_BYTES = 296;
    // database.css: the side peek's row steps show while the pointer is anywhere over the peek.
    const DATABASE_PEEK_BAR_HOVER_BYTES = 37;
    // database.css: the table row drag ghost has no background, and the dragged row hides its selection fill.
    const DATABASE_ROW_DRAG_GHOST_BYTES = 355;
    // database.css: a table column drag slides the other headers aside under a pressed-fill ghost.
    const DATABASE_COLUMN_DRAG_SLIDE_BYTES = 746;
    // database.css: the table and list row gutter glyphs draw at 24px, Notion's 14px "+".
    const DATABASE_GUTTER_GLYPH_BYTES = 268;
    // database.css: Filter, Sort and the other database panels open and close like the database menus; view settings opens at once.
    const DATABASE_PANEL_MOTION_BYTES = 1_147;
    // database.css: database menu rows and the table column header fade their hover fill over 20ms.
    const DATABASE_HOVER_FILL_FADE_BYTES = 603;
    // database.css: the toolbar search field fades in while it grows.
    const DATABASE_SEARCH_FADE_BYTES = 75;
    // database.css: the toolbar icons draw at their own 20px, as wide as Notion's glyphs.
    const DATABASE_TOOLBAR_GLYPH_BYTES = 190;
    // database.css: the row grip draws at 20px, and the title column's "Aa" at 20px over its 16px slot.
    const DATABASE_GRIP_AND_TITLE_GLYPH_BYTES = 452;
    // database.css: a timeline bar cut by the screen's end shows a "→" chip there.
    const DATABASE_TIMELINE_END_CHIP_BYTES = 531;
    // database.css: the toolbar search fades in, and shrinks and fades out on » or Escape.
    const DATABASE_SEARCH_CLOSE_BYTES = 218;
    // database.css: » minimizes the toolbar to « and settings; « fades the controls back.
    const DATABASE_TOOLBAR_MINIMIZE_BYTES = 1071;
    // database.css: with the timeline table shown, « and the month are placed from the panel's width at the view's edge.
    const DATABASE_TIMELINE_TOOLBAR_PLACE_BYTES = 486;
    // database.css: a hovered timeline bar shows Notion's "–o" connector: a 2px line into an 8px ring.
    const DATABASE_TIMELINE_CONNECTOR_BYTES = 539;
    // database.css: the Filter / Sort picker keeps its 28px field, scrolls only its list and borders the search on focus.
    const DATABASE_PROPERTY_PICKER_BYTES = 891;
    // database.css: a one-view title row keeps the peek gap, as the view bar does.
    const DATABASE_PEEK_TITLE_ROW_BYTES = 291;
    // database.css: a full row page widens its column by the title inset.
    const DATABASE_FULL_PAGE_INSET_BYTES = 156;
    // database.css: a one-view title row folds its toolbar as the view bar does.
    const DATABASE_TITLE_ROW_FOLD_BYTES = 189;
    // database.css: row + and grip fade ease-out and sit 8px clear of the checkbox.
    const DATABASE_ROW_GUTTER_EASE_BYTES = 251;
    // database.css: the title row fold probes on the toolbar, so a refold saves nothing.
    const DATABASE_TITLE_ROW_FOLD_PROBE_BYTES = 271;
    // database.css: the title row's fold marks sit on its toolbar, so a real fold saves nothing.
    const DATABASE_TITLE_ROW_TOOLBAR_MARKS_BYTES = 283;
    // database.css: the table bleeds left so a side peek or a narrow host does not clip the row gutter.
    const DATABASE_TABLE_ROW_GUTTER_BLEED_BYTES = 1173;
    // database.css: the list's row gutter bleeds the same way.
    const DATABASE_LIST_ROW_GUTTER_BLEED_BYTES = 80;
    // database.css: board card hover and dark card tints for every hue, and the measured gallery sizes.
    const DATABASE_CARD_HUE_TINTS_BYTES = 1728;
    // database.css: a one-view title stays one line, "+" and "…" keep 24px, and » folds with New.
    const DATABASE_TITLE_ONE_LINE_BYTES = 679;
    // database.css: every database panel, not only View settings, takes the 10px menu corner.
    const DATABASE_PANEL_MENU_RADIUS_BYTES = 125;
    // database.css: every database title clamps, spans its row beside tabs, and scrolls sideways while edited.
    const DATABASE_TITLE_EDIT_ONE_LINE_BYTES = 478;
    // database.css: the board group menu's icon and text offsets and its 4px bottom.
    const DATABASE_GROUP_MENU_ROWS_BYTES = 507;
    // database.css: the board card ghost keeps the drag fill and its ✎⋯ pill at the card's own height.
    const DATABASE_CARD_GHOST_FILL_BYTES = 438;
    // database.css: the toolbar » and « fade in over 200ms as they appear.
    const DATABASE_TOOLBAR_CHEVRON_FADE_BYTES = 902;
    // database.css: view settings root and Property visibility at Notion's header, field and row offsets.
    const DATABASE_VIEW_SETTINGS_OFFSETS_BYTES = 2473;
    // database.css: the timeline table panel is a white card from above « to the chart's bottom, and the "←" chip sits 8px in.
    const DATABASE_TIMELINE_PANEL_CARD_BYTES = 1350;
    // database.css: the column drag ghost lets the next header show through, and the selection bar keeps its centring offset with tabs.
    const DATABASE_DRAG_GHOST_SEE_THROUGH_BYTES = 156;
    // database.css: a grouped table's filled caret and the per-group header row.
    const DATABASE_GROUPED_TABLE_HEADERS_BYTES = 248;
    // database.css: the calc row's top line and 21px hover box, the select hint and pill offsets, the list glyph and 30x24 pencil.
    const DATABASE_CALC_FOOTER_AND_OFFSETS_BYTES = 958;
    // database.css: the list pencil sits 16px after the title ink.
    const DATABASE_LIST_PENCIL_GAP_BYTES = 47;
    // database.css: a hidden group's pill is faded on the Group page.
    const DATABASE_HIDDEN_GROUP_FADE_BYTES = 200;
    // database.css: "+ New page" plus slot, the new card's glyph offsets and the card ⋯ menu rows.
    const DATABASE_BOARD_NEW_PAGE_AND_CARD_MENU_BYTES = 1168;
    // database.css: a hidden group's eye is gray on the Group page.
    const DATABASE_BOARD5_BYTES = 92;
    // Round 9 lane mselect: multi-select editor radii and Create row, group header, row drag, view settings.
    const DATABASE_MSELECT_BYTES = 1658;
    // block-preview/structure.css: the code preview draws the block's folder tab on the card, not a header bar.
    // Its 1px overlap onto the card reads the hairline token (css-vars R2).
    const CODE_PREVIEW_TAB_BYTES = 375;
    // slash-search.css: a scrolling popover list gains a right gutter so rows end before the custom thumb.
    const POPOVER_THUMB_GUTTER_BYTES = 180;
    // preflight.css: an annotated phrase ("Hint") gets a dotted underline, a hover wash and a help cursor in read-only mode.
    const ANNOTATION_UNDERLINE_BYTES = 752;
    // popover-animation.css + main.css: the Hint editor hangs from its phrase on a stem (stem, spring, content
    // focus-in keyframes), the open phrase gets a highlight fill with a solid underline, and the reader card gets the Blok font.
    const ANNOTATION_TETHER_BYTES = 1_640;
    // audio.css: the compact player is one row with the wire as its seek line (grid areas, the slider laid
    // over the wire, its keyboard ring, and the narrow-card layout).
    const AUDIO_COMPACT_WIRE_BYTES = 4_397;
    // audio.css: the cover picker's ink well surface (the well, heading, button, link field, error line,
    // keyboard rings, the narrow layout) and the pop of a cover just picked.
    const AUDIO_INK_WELL_BYTES = 4_780;
    // file.css: the finished file preview: header badge and facts, status bar, floating pill, spreadsheet grid,
    // code guides, hover band and minimap, log lines, the Markdown outline rail and the slide stage.
    const FILE_PREVIEW_FINISHED_BYTES = 9_000;
    // audio.css + video.css: the field that stands in for the big speed number (the Well: one box for
    // the number and the open field, the hidden-copy sizer, the help line that swaps in for the presets),
    // measured 798 + 804, then the Well 1_958 + 1_976.
    const MEDIA_SPEED_ENTRY_BYTES = 5_536;
    // database.css: the tab bar "+" is round, header-icon ink, a 200ms fade, and shows on keyboard focus,
    // plus 124 for the 19.2px header glyphs in an 18px slot and the dark timeline panel shadow and header ink,
    // plus 233 for the right-aligned calculations and the 26px "Calculate" box that fades in on its own cell.
    // plus 294 to keep the (i) and button warning after the name at 16px.
    const DATABASE_TABCALC_BYTES = 371 + 124 + 233 + 294;
    // Round 9 lane vsub: empty Filter/Sort pages, Group page rows, Select "Options" heading and option text.
    const DATABASE_VSUB_BYTES = 1705;
    // Round 10 lane grpmenu: the Group page's Groups line and header (828), the table group header ⋯ and +
    // and the group menu's Colors label, line and check (2350).
    const DATABASE_GRPMENU_BYTES = 828 + 2350;
    // Round 10 lane pickers: Multi-select and Status Edit property geometry, the DEFAULT tag, the Sort/Filter
    // picker layout, the Group by "None" row, the row handle menu's centre origin, the unscaled Edit property flyout and the 200ms submenu fade.
    const DATABASE_PICKERS_BYTES = 2995;
    // Round 10 lane calcfoot: the calc fill only under the pointer, per-cell "Calculate" in the timeline, its full-width footer cell.
    const DATABASE_CALCFOOT_BYTES = 373;
    // Round 11 lane footlbl: the footer's real 36px border-top row, tabular numbers, pointer and fill on the editable button only, 12px under the table.
    const DATABASE_FOOTLBL_BYTES = 358;
    // Calculation menus: the last row's gap dropped, the 99+ hint row unclipped; the New page row 37 tall, the blank line and empty state unchanged.
    const DATABASE_CALCMENU_BYTES = 800;
    // Round 12 lane calcsub: the table's 99+ row 72.4 tall like the board's, and an 8px divider under it.
    const DATABASE_CALCSUB_BYTES = 644;
    // Round V1 lane fills: the group caret and peek label hover fills fade in over 20ms ease-in; the filtered-empty pair stays in the visible column; the table bar hides Filter, Sort and Automations; a full-page toolbar shows its icons on hover.
    const DATABASE_FILLS_BYTES = 271 + 541 + 265 + 489 + 16;
    // Lane sortfilt: sort rules 40 apart, Layout rows 274 at x+8, Card layout tiles 109x82 r10 with a 2px picked outline.
    const DATABASE_SORTFILT_BYTES = 849;
    // Round V1 lane menus2: Add view's 92px tiles at Notion's 94 x 63 pitch and its 279px height.
    const DATABASE_MENUS2_BYTES = 486;
    // notifier-card.css: the compact "Moved to Trash" toast, 198x43, 28px up (research/36 §6).
    const DATABASE_TMPLTOAST_BYTES = 1_424;
    // Round V1 lane fullpage: a full-page database's View settings docks as a full-height side panel (research/35 §2.3).
    const DATABASE_FULLPAGE_BYTES = 629;
    // Round 14 lane r14rows: the table selection bar fades in (notion-motion.md Round 14).
    const DATABASE_R14ROWS_BYTES = 541;
    // Round 14 lane r14tabs: the side peek takes at most two thirds of the window; the view name field 8px after its glyph; the confirm dialog's reverse close and 406px Delete property box; view tabs that slide aside while one is dragged.
    const DATABASE_R14TABS_BYTES = 901;
    // Round 16 lane r16: calculation submenus fade with no scale; the table selection bar and row halo fade out; the 300x36 New group popover; the 99+ row's switch layout.
    const DATABASE_R16_BYTES = 423 + 978 + 941 + 1445;
    // Round 18 lane r18b: the advanced filter's inline rule row (Where, property, operator, value, ⋯), its fitted popover box, the And/Or column.
    const DATABASE_R18B_BYTES = 2_493 + 245;
    // Dashboard widgets: the grid gaps, the widget card, its fixed header and ⋯ over a scrolling view, Add widget, the empty state, the drop line; and the hidden New button.
    const DATABASE_DASHBOARD_BYTES = 3_548;
    // Round 20 lane r20b: a conditional color card's label / value-button lines; the rule handle on the card's edge; the colour swatches;
    // the filled rule cards, their header trash and value field, and the intro's blue button.
    const DATABASE_R20B_BYTES = 1_316 + 739 + 3_258 + 3_032;
    // Round 20 lane r20a: the Status filter's group rows and options, and the advanced value placeholder.
    const DATABASE_R20A_BYTES = 1_878;
    // Round 21 lane r21: the And/Or button's 61px Notion width, so "And" reads in full; the rule buttons' weight 500.
    // ... and the colour card's 100px height, its value button holding the 232px field.
    const DATABASE_R21_BYTES = 542 + 20 + 853;
    // Round 22 lane r22: the simple Date filter's day field, its ⊗ and presets ⌄, and the calendar's 32px columns.
    // ... and Round 21's calendar 20 under the field, 24px ‹ › and ⊗, and the note with no rule.
    const DATABASE_R22_BYTES = 1_979;
    // Round 21 lane r23: the colour rule head (name outside the operator), the Text/Number value box and its "=";
    // ... and the opaque rule fill on board cards and list rows; the rule name's lighter ink.
    const DATABASE_R23_BYTES = 3_971;
    // Lane r24: the Add view tile's 20ms fill and its pressed fill; the OPEN button's pressed fill; the Property visibility row offsets; the plain "+ New group" button; the Add view tile label ink.
    const DATABASE_R24_BYTES = 1444;
    // Round 22 lane r25: the Date filter's dark "Invalid date" message (the red typed ink goes); a rule flyout's field 12 down.
    const DATABASE_R25_BYTES = 634;
    // Round 23 lane r27: the board card's gray pick under its ⋯ menu; title row, card button and feed pill timings; the "+ New group" plus icon.
    const DATABASE_R27_BYTES = 1366;
    // Round 23 lane r26: the advanced Date rule's gaps (4 after the property, 16 before ⋯), its 165-wide day button and the room under its calendar.
    const DATABASE_R26_BYTES = 820;
    // Round 24 lane r29: the calendar day "+" chip (radius 8, inner 20px button, 200ms fade); the timeline's plain "+ New" label and its ghost bar.
    const DATABASE_R29_BYTES = 1062;
    // Round 24 lane r28: list and gallery "+ New page" timings, the gallery's 40-tall tile with no cards; the board's Hidden groups button is gone; the chip and rule chevron's 8.6×14 box; the board's Pinned groups strip and the Settings pin button.
    const DATABASE_R28_BYTES = 3384;
    // Round 25 lane r30: sort, And/Or and Add filter rule chevrons; And/Or ends where "Where" ends; the one-sort arrow's 8×14 box; the Settings pin's 16px glyph and hover swap; the Pinned groups header at the top of a strip with no "+ New group"; the pinned group modal.
    const DATABASE_R30_BYTES = 6649;
    // Round 25 lane r31: the calendar's "Wrap page titles" (40-tall cards, two-line titles) and the list's direct-edit "Open in side peek".
    const DATABASE_R31_BYTES = 1192;
    // Round 26 lane r33: the list's "Add Date" ghost and the type menu's "?"; Add a property and the handle swap lose their extra margin and fades.
    const DATABASE_R33_BYTES = 752;
    // Round 26 lane r32: the pinned group modal's chip row and ⋯ menu; a locked Unpin keeps its pointer and hover.
    const DATABASE_R32_BYTES = 1132;
    // Round 27 lane r35: the icon-only OPEN, the selection bar's sizes and the pinned group modal's chip divider.
    // Net database.css growth against origin/main.
    const DATABASE_R35_BYTES = 1670;
    // Lane r37: the frozen columns' darker edge line and their scroll shadow (measured database.css growth).
    const DATABASE_R37_BYTES = 1_788;
    // Round 28 lane r38: the narrow OPEN's 26x20 inner button takes the hover and the press, not its 2px frame.
    // Net database.css growth against origin/main.
    const DATABASE_R38_BYTES = 824;
    // Lane r39: fixes on surfaces no round had compared. Net database.css growth against origin/main.
    const DATABASE_R39_BYTES = 1040;
    // Lane r40: the table's Load more row with its ⋯ and a hover token. Net database.css growth against origin/main.
    const DATABASE_R40_BYTES = 2155;
    // Lane r41: the view search inset, the freeze shadow fade and the board's sub-group band. Net database.css growth against origin/main.
    const DATABASE_R41_BYTES = 2221;
    // Lane r42: the view tab menu's pressed tab, the type grid's "?" and rules, the template menu's row. Net database.css growth against origin/main.
    const DATABASE_R42_BYTES = 1265;
    // Lane r43: Round 30 gaps; the band body drops its square top corners and the band count shares the column count rule. Net database.css change against origin/main (a shrink).
    const DATABASE_R43_BYTES = -226;
    // Lane r45: Round 31 map and band count; the band count button, the Add pin pill and the stacked pin card.
    // Net database.css growth against origin/main.
    const DATABASE_R45_BYTES = 432;
    // Lane r44: Round 31 form builder: header, in-card question name, card hover ring, gap "+", slot, Select type rows. Net database.css growth against origin/main.
    const DATABASE_R44_BYTES = 4148;
    // Lane r46: Round 32 toolbar end at the text column and the feed byline avatar. Net database.css growth against origin/main.
    const DATABASE_R46_BYTES = 1233;
    // Lane r48: Round 32 offsets (list plus, board pill, calendar digits and weekday row) and the filter value checkboxes. Net database.css growth against origin/main.
    const DATABASE_R48_BYTES = 1537;
    // Lane r47: Round 32 form builder: the gap "+" scale-in and direction, the 38px answer box, no in-card Required, the centered column and its icon/cover row. Net database.css growth against origin/main.
    const DATABASE_R47_BYTES = 3257;
    // Lane r50: Round 32 form leftovers: the answer 18 under the question name, and "Edit question" on hover only. Net database.css growth against origin/main.
    const DATABASE_R50_BYTES = 445;
    // Lane r51: Round 33 feed "(edited)" and byline-less title, form icon and full-width cover, side peek spacing, gap "+" exit. Net database.css growth against origin/main.
    const DATABASE_R51_BYTES = 2796;
    // Lane r53: Round 34 Hours zoom now label, form cover-only row and preview cover, question ⋯ fade. Net database.css growth against origin/main.
    const DATABASE_R53_BYTES = 3221;
    // Lane r54: Round 35 Hours zoom 15-minute lines and the day period's ink token. Net database.css growth against origin/main.
    const DATABASE_R54_BYTES = 458;
    // Lane r57: Round 35 chip bar at the text column and 4px lower, sort popover insets. Net database.css growth against origin/main.
    const DATABASE_R57_BYTES = 1205;
    // Lane r56: Round 35 Property visibility, the "Hidden in <layout>" header 6px under the shown list. Net database.css growth against origin/main.
    const DATABASE_R56_BYTES = 285;
    // Lane r55: Round 35 row, card and page ⋯ menus: search inset, 8px lines, "Page" label, footer layout. Net database.css growth against origin/main.
    const DATABASE_R55_BYTES = 2159;
    // Lane r60: Round 36 card ⋯ menu fades with no scale, peek ⋯ icon at +12. Net database.css growth against origin/main.
    const DATABASE_R60_BYTES = 421;
    // Lane r61: Round 36 filter popovers: the chip head and ⋯, value field 170, property up to 120, group box and its Add filter rule. Net database.css growth against origin/main.
    const DATABASE_R61_BYTES = 1400;
    // Lane r58: Round 35 column menu name field, templates description, select chip ×, group ⋯, tab menu Source row. Net database.css growth against origin/main.
    const DATABASE_R58_BYTES = 2311;
    // Lane r63: Round 33 select filter field and option offset, Round 28 status board ⋯ and + gray, Round 35 group menu first-row fill. Net database.css growth against origin/main.
    const DATABASE_R63_BYTES = 666;
    // Lane r67: Round 35 view tab menu Display as chevron, a 16 glyph 8px from the row end. Net database.css growth against origin/main.
    const DATABASE_R67_BYTES = 601;
    // Lane r69: Round 38 "N more…" menu capped at 50vh, its list scrolls. Net database.css growth against origin/main.
    const DATABASE_R69_BYTES = 257;
    // Lane r71: Round 38 Manage data sources page offsets, the source row's ⋯ and view count. Net database.css growth against origin/main.
    const DATABASE_R71_BYTES = 2831;
    // Lane r72: Round 38 Status filter rows 29 apart, sort rows 29 apart, the pinned modal's sort editor without a handle. Net database.css growth against origin/main.
    const DATABASE_R72_BYTES = 943;
    // Lane r74: Round 39 linked source row's ↗ badge and × "Delete linked views", the "↗ <name>" source title, the New view page offsets. Net database.css growth against origin/main.
    const DATABASE_R74_BYTES = 1908;
    // Lane r76: Round 39 sort-count and rule-count chip glyphs in Notion's narrow boxes. Net database.css growth against origin/main.
    const DATABASE_R76_BYTES = 569;
    // Lane r77: Round 20/39 option tokens on a filter rule's value button, 6px after each. Net database.css growth against origin/main.
    const DATABASE_R77_BYTES = 336;
    // Lane r78: Round 40 row drop: the bar keeps still and the dropped row's tint fades in. Net database.css growth against origin/main.
    const DATABASE_R78_BYTES = 484;
    // Lane r79: Round 40 dropped card and event selected with a fading halo, the drop day's tint fading out, drag cursors. Net database.css growth against origin/main.
    const DATABASE_R79_BYTES = 1456;
    // Lane r80: Round 41 gallery, calendar, list and closed-panel timeline end at the text column. Net database.css growth against origin/main.
    const DATABASE_R80_BYTES = 915;
    // Lane r81: Round 41 form toolbar (blue Share form, bordered Preview) and the bordered no-results buttons. Net database.css growth against origin/main.
    const DATABASE_R81_BYTES = 1996;
    // Lane r82: Round 41 header ⋯, picker inks, the Formula glyph, bigger small chevrons, the AI line and the first Add view tile. Net database.css growth against origin/main.
    const DATABASE_R82_BYTES = 2200;
    // Lane r84: Round 42 board ⋯ and + in the group colour (gray with Color columns off) and the sort picker ink. Net database.css growth against origin/main.
    const DATABASE_R84_BYTES = 423;
    // Lane r86: Round 41 side peek » at Notion's size. Net database.css growth against origin/main.
    const DATABASE_R86_BYTES = 232;
    // Lane r89: Round 44 form column min(600, database − 80). Net database.css growth against origin/main.
    const DATABASE_R89_BYTES = 96;
    // Lane r90: Round 44 center peek header (steps on header hover, ⤢ at Notion's size). Net database.css growth against origin/main.
    const DATABASE_R90_BYTES = 341;
    // Lane r91: Round 44 type pickers (labels, search, Change type ink, Select icon, the open "+" slot). Net database.css growth against origin/main.
    const DATABASE_R91_BYTES = 2205;
    // Lane r96: Round 45 gallery content preview inset and ink, calendar grown-day tail and card width, 80% panel cap, layout labels. Net database.css growth against origin/main.
    const DATABASE_R96_BYTES = 412;
    // Lane r95: Round 45 grouped list (first group offset, 31 step, filled caret, add-row plus), list Edit frame, board card property gap. Net database.css growth against origin/main.
    const DATABASE_R95_BYTES = 625;
    // Lane r93: Round 45 feed card footer (title-column indent, Notion's rhythm, 13px chips, send shown on focus). Net database.css growth against origin/main.
    const DATABASE_R93_BYTES = 2093;
    // Lane r94: Round 45 content page glyph on board, gallery and calendar. Net database.css growth against origin/main.
    const DATABASE_R94_BYTES = 1862;
    // Lane r98: Round 46 table frozen column 30px in from the edge with the strip clipped, sticky "+ New page". Net database.css growth against origin/main.
    const DATABASE_R98_BYTES = 527;
    // Lane r100: Round 46 table smalls (feed body inset and size, tabular figures, OPEN and list Edit inner hover, OPEN inset, name glyph). Net database.css growth against origin/main.
    const DATABASE_R100_BYTES = 1261;
    // Lane r99: Round 46 timeline smalls (panel and No date glyph 18, Month day row 32, « and Month widths, zoom items 14/400, handle hidden on move). Net database.css growth against origin/main.
    const DATABASE_R99_BYTES = 2095;
    // Lane r103: Round 47 feed card (preview headings at page sizes with top padding, preview spacing, 8 inset with no byline). Net database.css growth against origin/main.
    const DATABASE_R103_BYTES = 1330;
    // Lane r104: Round 47 table and toolbar smalls (emoji icon 18, compact OPEN inset 4, frozen shadow after the stick, chip divider 12). Net database.css growth against origin/main.
    const DATABASE_R104_BYTES = 252;
    // Lane r102: Round 47 timeline header (day row 32 in every zoom, group labels in the toolbar row under page-coloured controls, toolbar 40). Net database.css growth against origin/main.
    const DATABASE_R102_BYTES = 1166;
    // Lane r108: Round 48 feed preview (500 cap with a See more chip, padded image, body under a property line). Net database.css growth against origin/main.
    const DATABASE_R108_BYTES = 1647;
    // Lane r106: Round 48 timeline header (labels on start lines, month lines in the body only, white tick row). Net database.css growth against origin/main.
    const DATABASE_R106_BYTES = 57;
    // Lane r109: Round 48 timeline smalls (flush toolbar boxes, chips, panel edge, far-zoom bars, weekday letters). Net database.css growth against origin/main.
    const DATABASE_R109_BYTES = 3137;
    // Lane r111: Round 49 feed preview (See more fade, 600 column, chip ring). Net database.css growth against origin/main.
    const DATABASE_R111_BYTES = 1308;
    // Lane r113: Round 50 feed preview with no byline and the card ⋯ menu's 70vh cap. Net database.css growth against origin/main.
    const DATABASE_R113_BYTES = 381;
    // Lane r115: Round 50 timeline edge readout box, open « 28x24, panel header icon box. Net database.css growth against origin/main.
    const DATABASE_R115_BYTES = 221;
    // Lane r118: Round 51 timeline panel columns (Name 279, others 200, the row grows; clipped panel). Net database.css growth against origin/main.
    const DATABASE_R118_BYTES = 220;
    // Lane r120: Round 52 map in the text column, "No place" rows stacked with a page icon. Net database.css growth against origin/main.
    const DATABASE_R120_BYTES = 873;
    // Lane r121: Round 52 form round "+" Add question, card drag gap lines, ⋯ place. Net database.css growth against origin/main.
    const DATABASE_R121_BYTES = 937;
    // Lane r124: Round 53 "No place" search as a 296x28 field. Net database.css growth against origin/main.
    const DATABASE_R124_BYTES = 184;
    // Lane r123: Round 53 timeline panel widens 200 per shown column. Net database.css growth against origin/main.
    const DATABASE_R123_BYTES = 174;
    // Lane r126: Round 54 gallery ghost hover state, form drag copy ring, line fade and "+" gap. Net database.css growth against origin/main.
    const DATABASE_R126_BYTES = 948;
    // Lane r125: Round 54 timeline « and month follow the panel's end. Net database.css growth against origin/main.
    const DATABASE_R125_BYTES = 381;
    // Lane r127: Round 55 select option ⋯ menu as its own 220 popover. Net database.css growth against origin/main.
    const DATABASE_R127_BYTES = 909;
    // Lane r128: Round 55 peek mode menu origin, form drop lines fade in, Remind rows 29 apart. Net database.css growth against origin/main.
    const DATABASE_R128_BYTES = 565;
    // Lane r131: Round 56 peek controls show only near the top (bar or page head). Net database.css growth against origin/main.
    const DATABASE_R131_BYTES = 1640;
    // Lane r129: Round 56 option rows slide aside while one is dragged; status option menu with Group ›. Net database.css growth against origin/main.
    const DATABASE_R129_BYTES = 1125;
    // Lane r134: Round 57 side peek cover spans the peek, 143.4 tall, square; 36 icon. Net database.css growth against origin/main.
    const DATABASE_R134_BYTES = 1193;
    // Lane r135: Round 58 row page covers 20vh / 30vh across the page, square; 78 icon over the cover in centre and full page. Net database.css growth against origin/main.
    const DATABASE_R135_BYTES = 2370;
    // Lane r133: Round 57 OPEN pill on a timeline panel row. Net database.css growth against origin/main.
    const DATABASE_R133_BYTES = 804;
    // Lane r132: Round 57 "Colors" weight 500, Group › menu padding; the option row menu class is shared by select and status. Net database.css growth against origin/main.
    const DATABASE_R132_BYTES = 209;
    // Lane r136: Round 58 option › turns, "+ Add an option" in an empty status group, the Set as default body. Net database.css growth against origin/main.
    const DATABASE_R136_BYTES = 2328;
    // Lane r141: Round 59 peek head with no icon or cover, Edit property's add field, the table row page glyph. Net database.css growth against origin/main.
    const DATABASE_R141_BYTES = 1598;
    // Lane r140: Round 59 row page cover group (Change, Download, fade) and the cover stopping at the details panel. Net database.css growth against origin/main.
    const DATABASE_R140_BYTES = 2159;
    // Lane r144: Round 60 gallery card glyphs, calendar nav spacing, the cover divider ink. Net database.css growth against origin/main.
    const DATABASE_R144_BYTES = 394;
    // Lane r143: Round 60 row comment box (470x44, avatar 12 from the left). Net database.css growth against origin/main.
    const DATABASE_R143_BYTES = 299;
    // Lane r145: Round 61 comment box grows from its top or bottom centre. Net database.css growth against origin/main.
    const DATABASE_R145_BYTES = 551;
    // Lane r142: Round 60 cover Reposition (Save position · Cancel, the drag pill, ns-resize). Net database.css growth against origin/main.
    const DATABASE_R142_BYTES = 1180;
    // Lane r146: Round 61 feed card top, form access "Change", Preview spacing, form header glyphs. Net database.css growth against origin/main.
    const DATABASE_R146_BYTES = 973;
    // Lane r149: Round 62 comment composer, its "@" mention menu, mention chips, attached files and the composer buttons. Net database.css growth against origin/main.
    const DATABASE_R149_BYTES = 6337;
    // Lane r148: Round 62 Move to picker (centre origin, search inset, 322x28 result rows). Net database.css growth against origin/main.
    const DATABASE_R148_BYTES = 1240;
    // Lane r152: Round 62 feed composer buttons at card + 562 / 592 / 622. Net database.css growth against origin/main.
    const DATABASE_R152_BYTES = 790;
    // Lane r150: Round 62 Move to picker at rest (453 tall, full-bleed rows), its 453 cap and 14px field. Net database.css growth against origin/main.
    const DATABASE_R150_BYTES = 1307;
    // Lane r153: Round 62 Move to Workspace tree rows (chevron 20 at +14, icon 16 at +37, +14 a level) and the chevron turn. Net database.css growth against origin/main.
    const DATABASE_R153_BYTES = 2792;
    // Lane r156: Round 64 §4 selected database block tint fades in over 200ms. Net database.css growth against origin/main.
    const DATABASE_R156_BYTES = 378;
    // Lane r155: Round 64 a List row or Gallery card an undo brings back fades its pick in (registered tint + keyframes). Net database.css growth against origin/main.
    const DATABASE_R155_BYTES = 822;
    // Lane r158: Round 65 §1 database block menu (28px rows, 29 apart) and the "Move database to Trash?" prompt. Net database.css growth against origin/main.
    const DATABASE_R158_BYTES = 1943;
    // Lane r157: Round 65 §2 the pick an undo replaces fades out (leaving rule + keyframes). Net database.css growth against origin/main.
    const DATABASE_R157_BYTES = 599;
    // Lane r159: Round 65 Move to chevron, form card, today dot, board count and side peek radius. Net database.css growth against origin/main.
    const DATABASE_R159_BYTES = 973;
    // Lane r162: Round 66 §4 side and center peek header buttons at radius 6, §3 calendar leaving halo. Net database.css growth against origin/main.
    const DATABASE_R162_BYTES = 887;
    // Lane r164: Round 67 §3 calendar card Edit property editor (38px, no motion), §1 22px emoji icon button. Net database.css growth against origin/main.
    const DATABASE_R164_BYTES = 699;
    // Lane r165: Round 67 §1 Duplicate submenu (275x65, 28px rows, opacity fade) and the Move to Trash row (no Del, neutral hover). Net database.css growth against origin/main.
    const DATABASE_R165_BYTES = 1904;
    // Lane r167: Round 68 §1 the "Locked" text button (24px, r4, 20px glyph, 0.02s hover fill) and the blue Re-lock. Net database.css growth against origin/main.
    const DATABASE_R167_BYTES = 934;
    // Lane r172: Round 69 §4 the row checkbox's r3 and the gutter "+" at 20. Net database.css growth against origin/main.
    const DATABASE_R172_BYTES = 258;
    // Lane r171: Round 69 §1 the Unlock menu (rows padded 0 8, 20px icons, no gap under the last row). Net database.css growth against origin/main.
    const DATABASE_R171_BYTES = 512;
    // Lane r173: Round 70 §3 gallery "New page" glyph 15 and gap 6, the timeline draft row's hidden edge, 4px under the last row. Net database.css growth against origin/main.
    const DATABASE_R173_BYTES = 653;
    // Lane r174: Round 70 §2 the Unlock menu's lighter keyboard fill (light, and dark kept) and the header checkbox at r3. Net database.css growth against origin/main.
    const DATABASE_R174_BYTES = 633;
    // Lane r176: Round 71 §2 and §5 the side peek starts its own width away and slides out empty on the way to a full page. Net database.css growth against origin/main.
    const DATABASE_R176_BYTES = 195;
    // Lane r177: Round 71 §3 the timeline draft's hidden "←" chip, the dependency dot's 200ms fade and pointer, primary-ink "New page". Net database.css growth against origin/main.
    const DATABASE_R177_BYTES = 527;
    // Lane r181: Round 72 §2 the dependency dot shows at once; §5 the feed byline 2px lower and a 16px "More actions" glyph. Net database.css growth against origin/main.
    const DATABASE_R181_BYTES = 468;
    // Lane r182: Round 73 §2 the peek mode menu's 8px separator and no gap under its last row (160 tall). Net database.css growth against origin/main.
    const DATABASE_R182_BYTES = 352;
    // Lane r183: Round 74 §4 the colour rule card 11px lower and a rollup's "any" at 400, §5 a text form answer's text 9px 10px in. Net database.css growth against origin/main.
    const DATABASE_R183_BYTES = 726;
    // Lane r184: Round 74 §3 the "N more…" menu's entrance, spacing, row offsets and checkmark; §2 the full-page icon row zone. Net database.css growth against origin/main.
    const DATABASE_R184_BYTES = 1812;
    // Lane r186: Round 75 §2 the "N more…" menu closes with its open in reverse, §3 the dark "+ New page" tile ring; Round 72 §2 B the timeline with no lanes ends 108 under "+ New". Net database.css growth against origin/main.
    const DATABASE_R186_BYTES = 875;
    // Lane r187: Round 75 §2 the form builder's date picker field, editable option rows with "Add option", and the checkbox row. Net database.css growth against origin/main.
    const DATABASE_R187_BYTES = 2433;
    // Lane r191: Round 76 §6 a grouped timeline's 32px group header and the view 12 under the last group's "+ New". Net database.css growth against origin/main.
    const DATABASE_R191_BYTES = 498;
    // Lane r189: Round 76 §7 the dark calendar day "+" fill, §6 the timeline panel's 32px room with no dated row, §5 the timeline header fades. Net database.css growth against origin/main.
    const DATABASE_R189_BYTES = 1922;
    // Lane r190: Round 76 §3 the form builder's 15px option marks, option row hover with drag handle and Delete option, checkbox label field and dropdown hint field. Net database.css growth against origin/main.
    const DATABASE_R190_BYTES = 3398;
    // Lane r192: Round 77 §4 the form option glyph sizes and inks, the option drag slide, the dark mark fill and a respondent's checkbox label. Net database.css growth against origin/main.
    const DATABASE_R192_BYTES = 1256;
    // Lane r194: Round 78 §1 the undated timeline panel keeps its Calculate row, so r189's 32px room goes. Net database.css change against origin/main (a shrink).
    const DATABASE_R194_BYTES = -227;
    // Lane r195: Round 78 §3 a respondent's checkbox takes the builder's 18px box and 15px mark with a darker ring; §2 the Delete option confirm's 600 title. Net database.css growth against origin/main.
    const DATABASE_R195_BYTES = 821;
    // Lane r197: Round 79 §3 a respondent's checkbox keeps its mark with no label and when checked; §5 the timeline's 28px nav glyphs, the calendar's left line under the weekday row and the form header's 2 and 4px insets. Net database.css growth against origin/main.
    const DATABASE_R197_BYTES = 1973;
    // Lane r198: Round 80 the respondent's filled check, the database ink on panel checkmarks, the Month chevron's icon ink and the No date panel's insets. Net database.css growth against origin/main.
    const DATABASE_R198_BYTES = 1064;
    // Lane r199: backlog items Notion measured earlier (R64, R66, R73, R75): the header menu name field at rest, the peek header rules 8 from each button, the colour rule trash 4px further in. Net database.css growth against origin/main.
    const DATABASE_R199_BYTES = 927;
    // Lane r202: Round 81 small look items (grouped list header, card menu search, No date pitch, gallery tools, Calculate chevrons, Month chevron, menu icon ink). Net database.css growth against origin/main.
    const DATABASE_R202_BYTES = 4524;
    // Lane r205: Round 82 small look items (card menu chevrons, board card tools, header menu outline, grouped list header). Net database.css growth against origin/main.
    const DATABASE_R205_BYTES = 1620;
    // Lane r204: Round 82 Group page, every group eye in the strong grey and group names at 500 (Status at 400). Net database.css growth against origin/main.
    const DATABASE_R204_BYTES = 135;
    // Lane r208: the row page comment composer (Round 83 §7): input 560, tools shown with focus. Net database.css growth against origin/main.
    const DATABASE_R208_BYTES = 1824;
    // Lane r206: Round 83 date fields 36 apart, the time zone search 12 in, the advanced filter's "Where" in 14px dark ink. Net database.css growth against origin/main.
    const DATABASE_R206_BYTES = 381;
    // Lane r207: Round 83 Number format's "Filter formats…" field at 14px. Net database.css growth against origin/main.
    const DATABASE_R207_BYTES = 240;
    // Lane r210: Round 84b time zone list 48 down, headings spaced like Notion's sections. Net database.css growth against origin/main.
    const DATABASE_R210_BYTES = 741;
    // Lane r211: Round 84b grouped list Status pill at 400, its header spacing, full page title gap, timeline link dot. Net database.css growth against origin/main.
    const DATABASE_R211_BYTES = 442;
    // Lane r209: Round 84b §3 a 14x14 checkbox before each checkbox group name on the Group page. Net database.css growth against origin/main.
    const DATABASE_R209_BYTES = 321;
    // Lane r214: Round 66 §4 Favorite and full page top bar buttons at radius 6, Round 81 §1 rule ink. Net database.css growth against origin/main.
    const DATABASE_R214_BYTES = 281;
    // Lane r213: Round 83 §5 advanced filter group ring and the 20px Add filter rule plus. Net database.css growth against origin/main.
    const DATABASE_R213_BYTES = 388;
    // Lane r215: Round 85c §2 checkbox group headers on the board and list (no pill, the box 3px in). Net database.css growth against origin/main.
    const DATABASE_R215_BYTES = 510;
    // Lane r218: Round 53 §8a "No place" 70vh cap and Round 72 §5 feed byline/title boxes. Net database.css growth against origin/main.
    const DATABASE_R218_BYTES = 621;
    // Lane r217: Round 64 §6 1px more between list groups, Round 52 §1 default cursor while a list row drags. Net database.css growth against origin/main.
    const DATABASE_R217_BYTES = 408;
    // Lane r212: Round 84b §1 a long value in the fixed 300 Edit property flyout is cut with an ellipsis. Net database.css growth against origin/main.
    const DATABASE_R212_BYTES = 712;
    // Lane r220: Round 86 §1 the row menu's submenu fades out with no scale, Date format fades and scales in. Net database.css growth against origin/main.
    const DATABASE_R220_BYTES = 833;
    // Lane r224: Round 47 A3 the mid-drag timeline pill runs 4px past each end; Round 52 / 65 §4 Select type rows at + 12, no scale. Net database.css growth against origin/main.
    const DATABASE_R224_BYTES = 746;
    // Lane r223: Round 83 §7 pointer over a row page property's name cell, Round 72 §4 empty panel sliding out over a full page. Net database.css growth against origin/main.
    const DATABASE_R223_BYTES = 705;
    // Lane r226: Round 87 §1 #3, #4 Time format and Timezone open motion, #5 Edit property value rows, #10 today circle. Net database.css growth against origin/main.
    const DATABASE_R226_BYTES = 2477;
    // Lane r229: R59 §8 toolbar Search and Settings glyphs at 18px, R83 §5 filter ⋯ note. Net database.css growth against origin/main.
    const DATABASE_R229_BYTES = 408;
    // Lane r228: Round 47 §B7 wrapped table rows at 21 per line + 15. Net database.css growth against origin/main.
    const DATABASE_R228_BYTES = 130;
    // Lane r231: Round 88 §1 #7 Select type opens at once and its slot fades, #8 Select type row boxes and steps, #5 Quarter date pill. Net database.css growth against origin/main.
    const DATABASE_R231_BYTES = 1412;
    // Lane r232: Round 88 §1 #1 Date format open motion, #3 Number rule value row, #4 Filters page header. Net database.css growth against origin/main.
    const DATABASE_R232_BYTES = 1207;
    // Lane r235: Round 89 §1 #3 Quarter "+ New" ghost crosshair. Net database.css growth against origin/main.
    const DATABASE_R235_BYTES = 206;
    // Lane r236: Round 89 §1 #5 Select type existing-property tiles, R88 §1 #8 new-question glyph 20, #8 Layout tiles. Net database.css growth against origin/main.
    const DATABASE_R236_BYTES = 767;
    // Lane r239: Round 90 §1 #8 Layout tile ring, #9 #13 Select type row insets, #10 dark tiles, §3 Layout tile hover. Net database.css growth against origin/main.
    const DATABASE_R239_BYTES = 886;
    // Lane r238: Round 90 §1 #3 ghost crosshair at every zoom (a shrink), #4/#6 split date pill. Net database.css growth against origin/main.
    const DATABASE_R238_BYTES = 191;
    // Lane r241: Round 52 §4 active chip hover/open fill, "+ Filter" offset, sort rule slide. Net database.css growth against origin/main.
    const DATABASE_R241_BYTES = 1285;
    // Lane r250: Round 92 §1 #7 Show as divider inset, Bar tile track, dark tile labels. Net database.css growth against origin/main.
    const DATABASE_R250_BYTES = 819;
    // Lane r248: Round 92 §1 #3 #4 property and group list slide, group drag handles. Net database.css growth against origin/main.
    const DATABASE_R248_BYTES = 1445;
    // Lane r253: Round 93 §1 #5 Change type list height and fade. Net database.css growth against origin/main.
    const DATABASE_R253_BYTES = 496;
    // Lane r256: Round 94 §1 #6 no ring round the Edit property list after a submenu Escape. Net database.css growth against origin/main.
    const DATABASE_R256_BYTES = 408;
    // Lane r260: Round 95 §1 #8 the list row's keyboard ring sits outside the row. Net database.css growth against origin/main.
    const DATABASE_R260_BYTES = 1098;
    // Lane r262: Round 96 §1 #4 #5 the list row's focus fill and dark ring blue. Net database.css growth against origin/main.
    const DATABASE_R262_BYTES = 219;
    // Lane r257: Round 94 §1 #7 a hidden title row, §2 the selection bar at the database top. Net database.css growth against origin/main.
    const DATABASE_R257_BYTES = 660;
    // Lane r264: Round 97 §1 #4 the one-view selection bar at the database top, 8px left of the title. Net database.css growth against origin/main.
    const DATABASE_R264_BYTES = 161;
    // Lane r265: Round 98 §1 #1 the column pill rename popup shares the "+ New group" field rules. Net database.css growth against origin/main.
    const DATABASE_R265_BYTES = 82;
    // Lane r266: Round 98 §1 #5 the page title over a full-page database (page-title.css, +434), less §1 #3's
    // several-view selection bar folded into the shared title-row rule (database.css, -206). Net growth against origin/main.
    const DATABASE_R266_BYTES = 228;
    // Lane r269: Round 99 §1 #6 the full-page description right under the title, tabs 16 under it (database.css),
    // and #9 the title text in line with the tabs (page-title.css). Net growth against origin/main.
    const DATABASE_R269_BYTES = 687;
    // Lane r268: Round 99 §1 #5 the tab-row selection bar starts 8px (10px on a full page) left of the tabs,
    // less §1 #1's dropped in-pill rename field rules. Net database.css growth against origin/main.
    const DATABASE_R268_BYTES = 363;
    // Lane r270: every database gutter takes a lead or trail share of the room beside the column,
    // and a full-page database sets them from contentAlign, like its page title.
    const DATABASE_R270_BYTES = 2068;
    // Lane r273: » for the search alone shows only on hover over the view bar's controls.
    // +283: the search × lies over the field's end, so a query adds no width.
    // +259: the ×'s 28px as a token (css-vars-extraction R2).
    const DATABASE_R273_BYTES = 545 + 283 + 259;
    // Lane r274: » for the pointer on a view with no rule, out of the layout and off tabs that reach the toolbar.
    // +503: the search × is 24 and round with a 20px icon, and the field sits flush on its neighbors.
    // +190: the database name in Delete property's title is 700.
    const DATABASE_R274_BYTES = 1321 + 503 + 190;
    // Lane r275: » shows only on hover with any rule and in a title row, with no fade; « stays in a view bar;
    // the toolbar fills its 40px row. +435: a hidden » stays focusable, so Shift+Tab reaches it.
    // +279: with a chip bar » keeps its room, so the tab fold leaves space for it.
    const DATABASE_R275_BYTES = 388 + 435 + 279;
    // Lane r276: "No date (N)" sits flush on its neighbors.
    // +459: the filtered-empty "New page" takes Notion's 8 inset, 6 gap and a box round the plus ink.
    // +382: the AI Autofill rows sit 30 apart, and the "Basic" tag is 11/500.
    const DATABASE_R276_BYTES = 83 + 459 + 382;
    // Lane r279: the empty Conditional color page's intro text is 258 wide, in line with its button.
    // +556: a colour rule's "Select..." field ends in a 16px chevron.
    const DATABASE_R279_BYTES = 248 + 556;
    // Lane r280: the date picker's month arrows and row-end chevrons and Edit property's › draw Notion's ink sizes.
    const DATABASE_R280_BYTES = 1479;
    // Lane r278: Add option's plus fills a 12.8 slot with its label 10 after; the reposition pill is at least 180;
    // the backlinks glyph takes 8.7 of its button.
    const DATABASE_R278_BYTES = 366 + 257 + 250;
    // Lane r281: the row menu's "Page" label takes Notion's dark ink; +31: » with the search open is hover-only in a title row.
    const DATABASE_R281_BYTES = 524 + 31;
    // Lane r282: the Show calendar as row's › turns while its menu is open (Round 87 §2),
    // and a one-day timeline bar's hover fill is never under 12 (Round 92 §4). Net database.css growth against origin/main.
    const DATABASE_R282_BYTES = 983;
    // Lane r283: a colour rule's ⌄ level with "Select..." and 8 in; 16 under the Conditional color intro text;
    // +334: « is hover-only in a view bar once the pointer has left it.
    const DATABASE_R283_BYTES = 283 + 334;
    // Lane r284: the dark OPEN pill hover token, the timeline toolbar rising 4 with no title row, the Layout page's 12 and 8 (Round 105).
    // Net database.css growth against origin/main.
    const DATABASE_R284_BYTES = 569;
    // Lane r287: « shows over the title row's controls strip only; no note padding under the Conditional color intro;
    // the filter picker's list ends 4 under its last row over a divider 12 in (Round 107). Net database.css growth.
    const DATABASE_R287_BYTES = 803;
    // Lane r290: a minimized view bar's « zone starts 16 left of the toolbar (Round 108). Net database.css growth.
    // +419: the sort picker's last row ends 4 over the surface's bottom.
    const DATABASE_R290_BYTES = 258 + 419;
    // Lane r291: the dark « ink, rgb(125, 122, 117) (Round 109). Net database.css growth.
    const DATABASE_R291_BYTES = 267;
    // Lane r292: "Edit filters" hover fill, the title row ⋯ 4 after the title with several views, the sort picker
    // scrolls as one surface; "Calculate" lost its fade (Round 110). Net database.css growth.
    const DATABASE_R292_BYTES = 1123;
    // colors.css: --blok-block-control, the neutral grey of "+" and the drag handle, in three themes.
    const BLOCK_CONTROL_GREY_BYTES = 186;
    // tables.css: the open size card covers a column grip held on the full-screen header line.
    const TABLE_HELD_GRIP_UNDER_SIZE_CARD_BYTES = 441;
    // Round 11 lane aggr: the table group header's "Show aggregation" count.
    const DATABASE_AGGR_BYTES = 941;
    // database.css: a peek shows Add icon / Add cover / Customize layout while hovered.
    const DATABASE_PEEK_PAGE_HEAD_HOVER_BYTES = 433;
    // Lane fullopen: ⤢ "Open as full page" looks like the toolbar icons and folds with New; the database opened full hides the blocks around it and shows a 32px bold title.
    const DATABASE_FULLOPEN_BYTES = 1_471;
    // emoji-picker.css: the Spotlight + Showcase picker's named chips, 9-column grid, bottom stage and skin-tone dial.
    const EMOJI_PICKER_SPOTLIGHT_SHOWCASE_BYTES = 4_813;
    // emoji-picker.css: skin-tone segments get a popover-coloured rim, a pointer cursor and a hover that keeps their colours.
    const EMOJI_SKIN_TONE_RIM_BYTES = 785;
    // emoji-picker.css: the stage stands its glyph on a coloured shadow and shows a line smiley while there is no icon.
    const EMOJI_STAGE_FLOOR_BYTES = 484;
    // emoji-picker.css: the compact grid, ten across in 34px rows with no gaps and closer section names.
    const EMOJI_COMPACT_GRID_BYTES = 886;
    // main.css: a nested block's centered or right-aligned column moves one full indent step.
    const NESTED_INDENT_COLUMN_BYTES = 1_892;
    // file.css: PDF pages on the desk, white paper in both themes, and the pdf.js text layer.
    const PDF_PAGE_VIEW_BYTES = 2_945;
    // file.css: the PDF password prompt.
    const PDF_PASSWORD_FORM_BYTES = 410;
    // file.css: the find field in the PDF page pill.
    const PDF_FIND_FIELD_BYTES = 329;
    // file.css: two-finger pinch zooms the PDF pages, not the page.
    const PDF_PINCH_BYTES = 128;
    // file.css: the PDF thumbnail rail, its current page ring and the pressed toggle.
    const PDF_THUMBNAILS_BYTES = 1_793;
    // embed.css: the provider logo as an app icon tile in its brand colour (measured embed.css growth).
    const EMBED_BRAND_APP_ICON_BYTES = 1_141;
    // embed.css: the idle deck (card slots, shuffle and tone keyframes, hover fan), less the old idle drawing's parts (measured embed.css growth).
    const EMBED_IDLE_DECK_BYTES = 4_153;
    // video.css: the capsule a player below 400px swaps the bar for, with its three size tiers (measured video.css growth).
    const VIDEO_CAPSULE_BYTES = 10_820;
    // video.css: the settings sheet inside a capsule (bottom card, frame card, tiles) and the play button pop (measured video.css growth).
    const VIDEO_CAPSULE_SHEET_BYTES = 9_321;
    // video.css: the fade and size glides that hide the seams between player size tiers (measured video.css growth).
    const VIDEO_TIER_GLIDE_BYTES = 1_253;
    // video.css: the resize handles keep to the strip of the frame the controls leave free (measured video.css growth).
    const VIDEO_HANDLE_CLEARANCE_BYTES = 1_364;
    // presence.css: anonymous faces redrawn as ink drawings, each stored twice — at rest and in hover motion (measured presence.css growth).
    const PRESENCE_INK_FACES_BYTES = 4_973;
    // table-of-contents.css: the block is never the browser's scroll anchor (measured table-of-contents.css growth).
    const TOC_NO_SCROLL_ANCHOR_BYTES = 459;
    // popover-animation.css + colors.css: the block menu's quiet look and its four tokens (measured growth of both files).
    const BLOCK_MENU_QUIET_BYTES = 4_325;
    // link-picker.css + colors.css + slash-search.css: the link field's shelf, heading outline, three tokens, and the declared-scroller rules (measured growth).
    const LINK_PICKER_SHELF_BYTES = 5_841;
    // field.css + database.css + tables.css + embed.css: Notion's 2px blue focus ring on every boxed field (measured net growth).
    const FIELD_FOCUS_RING_BYTES = 1_297;
    // preflight.css: a mark's rounded fill that reaches past the letters and rounds each wrapped line (measured preflight.css growth).
    const MARK_ROUNDED_FILL_BYTES = 376;
    // preflight.css: the square shared edge of two mark fills that touch (measured preflight.css growth).
    const MARK_JOINED_EDGE_BYTES = 548;
    // Lane r303: the Divide by field box in the Bar options (R112 §1 #3). Measured growth.
    const DATABASE_R303_BYTES = 297;
    // Lane r306: Round 113 §1 #1 the keyboard ring on the Decimal places, Date format and Color rows after Escape. Net database.css growth against origin/main.
    const DATABASE_R306_BYTES = 630;
    // Lane r310: Round 113 §1 #8 the select token × hover fill, §1 #9 the space under the Bar options footer. Net database.css growth against origin/main.
    const DATABASE_R310_BYTES = 551;
    // Lane r307: "Clear search" hover fill (R113 §1 #4). Measured growth.
    const DATABASE_R307_BYTES = 201;
    // Lane r308: the End date range fields side by side (R113 §1 #7). Measured growth.
    const DATABASE_R308_BYTES = 360;
    // Lane r318: the + and ⋮⋮ left of a timeline panel row (R114 §1 #7). Measured growth.
    const DATABASE_R318_BYTES = 942;
    // Lane r319: the sort rule handle's light ink (R114 §1 #8). Measured growth.
    const DATABASE_R319_HANDLE_BYTES = 111;
    // Lane r319: the closed timeline »'s icon ink (R114 §1 #9). Measured growth.
    const DATABASE_R319_TOGGLE_BYTES = 505;
    // Lane r319: the Layout page's card-row line, 8px each side (R114 §1 #10). Measured growth.
    const DATABASE_R319_LAYOUT_LINE_BYTES = 220;
    // Lane r320: Notion's separator line in database menus (R113 light audit #1). Measured growth.
    const DATABASE_R320_SEPARATOR_BYTES = 719;
    // Lane r320: the keyboard row's hover-like fill in database menus (R113 light audit #2). Measured growth.
    const DATABASE_R320_KEYBOARD_ROW_BYTES = 233;
    // Lane r321: light glyph inks on database surfaces (audit-light items 3_ 4_ 6_ 8_ 11_ 12_ map add-pin). Measured growth.
    const DATABASE_R321_BYTES = 1_487;
    // Lane r322: measured light hovers (green New page, gallery tile, card ⋯ press, side peek details border). Measured growth.
    const DATABASE_R322_BYTES = 1728;
    // Lane r325: Number format's .96 top-right scale, and the Number format and Date format › turn. Measured growth.
    const DATABASE_R325_BYTES = 2147;
    // Lane r329: the filter token × at 18px with a hover fill (R115 §1 #6). Measured growth.
    const DATABASE_R329_BYTES = 401;
    // Lane r330: Round 115 the ring 2px outside a focused database menu row, and its list room. Net database.css growth against origin/main.
    const DATABASE_R330_BYTES = 1285;
    // video.css: the frame clips instead of hiding overflow, so nothing can scroll the picture. Measured growth.
    const VIDEO_FRAME_CLIP_BYTES = 103;
    // tables.css + database.css: wide tables and databases scroll across the whole editor (measured growth).
    const WIDE_BLOCK_BLEED_BYTES = 2_612;
    // tables.css + colors.css + block-preview + main.css: tables take the reference look — cell box, grips, add bars, table menus, emoji lines, Chromium half-pixel rows (measured growth since 5cab89f5).
    const TABLE_REFERENCE_LOOK_BYTES = 4_414;
    // database.css + popover-animation.css + link-picker.css + video.css: menus line up on glyph ink (measured growth).
    const MENU_INK_ALIGNMENT_BYTES = 7_658;
    // tabs.css + colors.css: the open top look, the side view, the lifted card and its landing tray.
    // Measured growth 7,178 (tabs.css 11,722 -> 18,681, colors.css +219).
    const TABS_OPEN_TOP_AND_SIDE_BYTES = 7_178;
    // Menu gap rules (CLAUDE.md): gap tokens, the shared label and line rules, database label gaps. Measured growth.
    const MENU_GAP_RULES_BYTES = 8_883;
    // file.css: the object on a file card — pages, editor tab, filmstrip, record, folder, punch card (measured file.css growth).
    const FILE_CARD_OBJECT_BYTES = 27_626;
    // emoji-picker.css: the database icon pickers' keyboard highlight (measured emoji-picker.css growth).
    const EMOJI_FILTER_KEYS_HIGHLIGHT_BYTES = 190;
    // emoji-picker.css: no hover fill on a filterKeys picker's cells, whose one highlight follows the pointer (measured growth).
    const EMOJI_FILTER_KEYS_HOVER_BYTES = 39;
    // Every stylesheet that sizes icons: icons sit on 16, 20 or 24px, and a 24px icon keeps a 1.25px line (measured growth).
    const ICON_SIZE_TRUE_BYTES = 4_169;
    // assistant.css + ask-ai-menu.css: Blok on the bar's edge, filled in dark, icon-only Keep and Discard (measured growth).
    const BLOK_ON_THE_EDGE_BYTES = 818;
    // popover-animation.css: a submenu lays its rows out in children.columns columns (measured growth).
    const POPOVER_COLUMNS_BYTES = 536;
    // tabs.css: the first tab sits on the card's edge; the corner under it squares while it is open (measured growth).
    const TABS_FLUSH_FIRST_TAB_BYTES = 1_222;
    // popover-animation.css: the card that holds a color picker grows to the window instead of scrolling (measured growth).
    const COLOR_PICKER_GROWS_BYTES = 255;
    // main.css + colors.css: Notion's drop line (square, 8px overhang, 14px side bar, centered in the gap) and the drop-parent tint with its fade (measured growth).
    const NOTION_DROP_LINE_BYTES = 2_065;
    // colors.css: Notion's callout fills and outline, in light, dark and the dark theme class (owner's decision 2026-12-10, measured growth).
    const CALLOUT_NOTION_FILLS_BYTES = 1_702;
    // colors.css: deeper text inks for text on a callout fill or table cell color, light and both dark blocks (owner's decision 2026-12-10, measured growth).
    const TEXT_ON_FILL_BYTES = 1_226;
    // block-gaps.css: Notion's block gap rules, their tokens and container edges; the image caption and slot rules (2026-12-12, pending the owner's sign-off; measured growth).
    const BLOCK_GAPS_BYTES = 15_145;
    // database.css: the timeline fade and dashboard rules name their subject, so an insert does not restyle the editor (measured growth).
    const SIBLING_SUBJECT_BYTES = 614;
    // Modality-gated focus rules move their class/attribute into :not(:not(...)) so a keyboard/mouse switch restyles only the focused element (2026-12-12, measured growth).
    const MODALITY_FOCUS_ONLY_BYTES = 1_265;
    // database.css, notifier-card.css, popover-animation.css: named subjects after :has() so a hover does not restyle a whole menu (measured growth).
    const HAS_SUBJECT_FEATURE_BYTES = 1_096;
    // Modality-gated focus rules name :where([data-blok-focus-mark]) so Chrome 157 restyles one element per switch, not the page (measured growth).
    const MODALITY_FOCUS_MARK_BYTES = 2_485;
    // popover-animation.css: regular-weight labels in the "/" menu and the tab menu (measured growth).
    const MENU_REGULAR_LABEL_BYTES = 300;
    // assistant, audio, database, popover-animation, table-of-contents, markup-panel: no tag or `*` subject after :hover, so a hover does not restyle a whole menu (measured growth).
    const HOVER_SUBJECT_FEATURE_BYTES = 812;
    // block-gaps.css: a first child sits 6px closer, each closed nesting level adds 6px after (2026-12-14, measured growth).
    const NESTED_GAPS_BYTES = 1_005;
    // block-gaps.css: the closed-level count is an attribute with a rule per level, not an inherited custom property (2026-12-14, measured growth).
    const NEST_OUT_ATTRIBUTE_BYTES = 827;
    // video/audio/embed/file captions: Notion's space around the caption, empty video caption closed (2026-12-14, measured growth).
    const MEDIA_CAPTION_GAPS_BYTES = 1_477;
    // block-gaps.css: an inline equation never makes its line taller (2026-12-14, measured growth).
    const INLINE_EQUATION_LINE_BYTES = 613;
    // main.css: a block fill hugs its text line, 2px each side, with a 3px corner (2026-12-14, measured growth).
    const BLOCK_FILL_TIGHT_BYTES = 1_793;
    // main.css: the 30px indent default is a private token, written once (2026-12-14, measured growth).
    const INDENT_STEP_DEFAULT_BYTES = 189;
    // main.css: the drag drop line indents by the dragged block's own step (2026-12-14, measured growth).
    const DROP_LINE_STEP_BYTES = 104;
    // block-gaps.css: a quote's first child sits right under the quote's line (2026-12-14, measured growth).
    const QUOTE_KIDS_EDGE_BYTES = 408;
    // block-gaps.css + database.css: database spaces as Notion, by view (2026-12-14, measured growth).
    const DATABASE_GAPS_BYTES = 832;
    // block-gaps.css + database.css: database list, calendar and table rows text to text as Notion (2026-12-14, measured growth).
    const DATABASE_TEXT_GAPS_BYTES = 228;
    // block-gaps.css: an open, empty toggle heading's hint sits where a lone child would (2026-12-14, measured growth).
    const EMPTY_TOGGLE_HEADING_HINT_BYTES = 563;
    // preflight.css: inline code never makes its line taller (2026-12-14, measured growth).
    const INLINE_CODE_LINE_BYTES = 194;
    // block-gaps.css: a first page link child takes a first toggle child's room, as in Notion (2026-12-14, measured growth).
    const PAGE_LINK_FIRST_CHILD_BYTES = 780;
    // Notion color tokens: notion-colors.css, all 755 tokens in 3 theme blocks plus 8 high-contrast
    // blocks and the hover helpers (~216 KB raw, ~23 KB gzip).
    // Blok tokens that follow a Notion token by var() (colors.css, database.css), measured +293.
    const NOTION_COLOR_TOKENS_BYTES = 73_000 + 144_000 + 400;
    // notion-colors.css: derived high-contrast values for the 371 tokens Notion gives none, measured +110,566.
    const NOTION_DERIVED_CONTRAST_BYTES = 110_566;
    // Find bar primary button hovers and presses by Notion's hover function (find.css), measured +353.
    const HOVER_FUNCTION_BYTES = 353;
    // Place marks instead of position selectors in containers (block-gaps.css, main.css), measured +592.
    const PLACE_MARK_BYTES = 592;
    // breadcrumb.css + its gap, separator token and tab corner: the Breadcrumb block and its page menus (2026-12-14, measured growth).
    const BREADCRUMB_BYTES = 8_977;
    // main.css + colors.css: the selection plate's Notion box, joins and fade, less the database's own fade (2026-12-15, measured growth).
    const SELECTION_PLATE_BYTES = 9_711;
    // main.css + colors.css: drop-line notch, drop-into fill and the drag rule that hides the dragged blocks' plates (highlight rules, measured growth).
    const DRAG_HIGHLIGHT_BYTES = 1_086;
    // main.css + keyframes.css: a flash is the selection plate for a moment, replacing the old pulses (2026-12-15, measured growth).
    const BLOCK_FLASH_BYTES = 252;
    const CEILING = Math.floor(PRE_SPLIT_BYTES * 1.4805) + 1_162 + 2_854 + 9_383 + 3_437 + 952
      + CONVERSION_TYPOGRAPHY_PICKER_BYTES + REMOTE_SELECTION_SHADE_BYTES + EQUATION_EDITING_CHIP_BYTES + INLINE_MENU_MOTION_BYTES
      + SLASH_PILL_SPAN_BYTES
      + CONVERT_MENU_RAMP_BYTES
      + SLOT_INDENT_BYTES
      + FIND_IN_PAGE_BYTES
      + ASSISTANT_BAR_BYTES
      + ASSISTANT_THINKING_PICKER_BYTES
      + ASSISTANT_REPLY_MARKDOWN_BYTES
      + EMOJI_DEFERRED_SECTIONS_BYTES
      + PRESENCE_TONAL_GLYPHS_BYTES
      + TRASH_LID_HOVER_BYTES
      + DICE_ROLL_HOVER_BYTES
      + INLINE_TOOLBAR_CARD_BYTES
      + INLINE_TOOLBAR_ENTRANCE_BYTES
      + MEDIA_EMPTY_PREVIEW_BYTES
      + NOTHING_FOUND_SEARCH_PREVIEW_BYTES
      + PLUS_BUTTON_SEARCH_PILL_BYTES
      + IMAGE_CHROME_ISLANDS_BYTES
      + IMAGE_MEND_BYTES
      + IMAGE_ERROR_SHAPES_BYTES
      + NOTIFIER_MEDIA_CARD_BYTES
      + SPOTLIGHT_BYTES
      + NOTIFIER_CARD_STACK_BYTES
      + NOTIFIER_CARD_LAUNCH_BYTES
      + NOTIFIER_CARD_CLEAR_ALL_BYTES
      + TABLE_OF_CONTENTS_BYTES
      + MEDIA_RADIUS_ROLES_BYTES
      + RADIUS_SYSTEM_BYTES
      + DARKROOM_EDIT_PANELS_BYTES
      + DARKROOM_MARKUP_BYTES
      + DARKROOM_FILTER_STRIP_BYTES
      + LOADING_SKELETON_BYTES
      + TOOLBOX_HOVER_PREVIEWS_BYTES
      + TABLE_FRAME_BYTES
      + CELL_PLACEHOLDER_BYTES
      + VIDEO_SPEED_PRESET_BYTES
      + DARKROOM_NAVIGATION_BYTES
      + TABLE_CORNER_AND_PILL_BYTES
      + FOCUS_MODALITY_BYTES
      + FIND_OPTIONS_SAVINGS_BYTES
      + SPACING_TOKEN_REFERENCES_BYTES
      + SHAPE_PICKER_LIVE_INK_BYTES
      + SHAPE_PICKER_TIMING_TOKENS_BYTES
      + IMAGE_CHROME_PAPER_GRAPHITE_BYTES
      + AUDIO_ERROR_PLAYER_BYTES
      + AUDIO_BEAT_MOTION_BYTES
      + AUDIO_RIDGELINE_BYTES
      + EMBED_LIVING_WINDOW_BYTES
      + VIDEO_NO_SIGNAL_BYTES
      + VIDEO_ISLAND_BYTES
      + IMAGE_RESEND_BYTES
      + TABS_TOOLBOX_PREVIEW_BYTES
      + TABS_BLOCK_BYTES
      + TABS_FOLDER_LOOK_BYTES
      + TABS_FOCUS_RING_BYTES
      + TABS_EMPTY_HINT_BYTES
      + PAGE_TITLE_HEADER_BYTES
      + PAGE_COVER_BYTES
      + PAGE_HEADER_ORDER_BYTES
      + AGENT_MARKER_BYTES
      + FIND_FIELD_COLUMN_BYTES
      + DATABASE_REDUCED_MOTION_BYTES
      + DATABASE_CELL_EDITORS_BYTES
      + DATABASE_TABLE_VIEW_BYTES
      + DATABASE_PROPERTY_TYPES_BYTES
      + DATABASE_BOARD_PARITY_BYTES
      + POPOVER_CLOSE_MOTION_BYTES
      + DATABASE_VIEW_SETTINGS_BYTES
      + DATABASE_GALLERY_CALENDAR_BYTES
      + DATABASE_TIMELINE_BYTES
      + DATABASE_BOARD_CARD_BYTES
      + DATABASE_COMPUTED_PROPERTIES_BYTES
      + DATABASE_ROW_PAGE_BYTES
      + DATABASE_CHART_FEED_BYTES
      + DATABASE_STRUCTURE_BYTES
      + DATABASE_BACKLOG_BYTES
      + DATABASE_ROW_PAGE_LAYOUT_BYTES
      + DATABASE_TIER3_VIEWS_BYTES
      + DATABASE_PEEK_SELECTION_BYTES
      + DATABASE_LOOK_PARITY_BYTES
      + DATABASE_OPTIONS_EDITOR_BYTES
      + DATABASE_LIST_VIEW_BYTES
      + DATABASE_TITLE_ICON_MENU_BYTES
      + DATABASE_FORM_PROVIDER_BUILDER_BYTES
      + DATABASE_AI_AUTOFILL_BYTES
      + DATABASE_GHOST_CONTEXT_BYTES
      + DATABASE_LAYOUT_BUILDER_BYTES
      + DATABASE_CELL_BUTTON_KEYBOARD_BYTES
      + DATABASE_COMMENT_BADGE_BYTES
      + DATABASE_CALENDAR_EVENT_BADGE_BYTES
      + DATABASE_VIEW_OVERFLOW_LIST_BYTES
      + DATABASE_PROPERTY_NAME_CLASH_BYTES
      + DATABASE_VIEW_PAGE_ICON_BYTES
      + DATABASE_GALLERY_KEYBOARD_BYTES
      + DATABASE_TABLE_LINK_CELL_PILL_BYTES
      + DATABASE_BOARD_CALCULATION_BYTES
      + DATABASE_ROW_PAGE_ACTIONS_BYTES
      + DATABASE_DATE_REMINDERS_BYTES
      + DATABASE_FEED_REACTIONS_BYTES
      + DATABASE_FORM_SHARE_BYTES
      + DATABASE_FORM_RESPONSE_BYTES
      + DATABASE_FORM_PREVIEW_BYTES
      + DATABASE_ROW_PAGE_BACKLINKS_BYTES
      + DATABASE_ROW_COMMENTS_EMPTY_BYTES
      + DATABASE_BUILT_IN_COMMENTS_BYTES
      + DATABASE_FEED_COMMENTS_BYTES
      + DATABASE_MAP_PLACE_BYTES
      + DATABASE_PLACE_CHIP_BYTES
      + DATABASE_MAPLIBRE_BYTES
      + DATABASE_LINKED_VIEW_BYTES
      + DATABASE_GALLERY_CARD_ACTIONS_BYTES
      + DATABASE_LIST_ROW_HANDLE_BYTES
      + DATABASE_FORM_QUESTION_NAME_CLASH_BYTES
      + DATABASE_AUTOFILL_CELL_PILL_BYTES
      + DATABASE_ROW_PAGE_TAB_OVERFLOW_BYTES
      + DATABASE_DARK_PEEK_BUILDER_BYTES
      + DATABASE_DARK_VIEWS_BYTES
      + DATABASE_ROW_PAGE_FAVORITE_BYTES
      + DATABASE_DARK_TABLE_CHROME_BYTES
      + DATABASE_DATE_REMINDER_INLINE_BYTES
      + DATABASE_PEEK_POLISH_BYTES
      + DATABASE_VIEW_HOVER_CHROME_BYTES
      + DATABASE_CARD_PILL_RADIUS_BYTES
      + DATABASE_TEMPLATE_REPEAT_BYTES
      + DATABASE_TIMELINE_CALENDAR_LAYOUT_BYTES
      + DATABASE_SIDE_PEEK_WIDTH_BYTES
      + DATABASE_GROUP_RANGE_TEXT_BYTES
      + DATABASE_CELL_EDITOR_LOOK_BYTES
      + DATABASE_LINK_CELL_UNDERLINE_BYTES
      + DATABASE_TEMPLATE_CADENCE_BYTES
      + DATABASE_PEEK_VALUE_ROW_BYTES
      + DATABASE_DATE_PICKER_ROWS_BYTES
      + DATABASE_DARK_GAPS_STAR_BYTES
      + DATABASE_CALENDAR_BOX_BYTES
      + DATABASE_TIME_ZONE_MENU_BYTES
      + DATABASE_TIMELINE_HANDLE_MAP_PIN_BYTES
      + DATABASE_BACKLINK_CRUMBS_BYTES
      + DATABASE_DARK_LEFTOVERS_BYTES + DATABASE_BACKLINK_RIGHT_PATH_BYTES
      + DATABASE_NOTION_ELEMENTS_BYTES
      + DATABASE_PROPERTY_DESCRIPTION_FIELD_BYTES
      + DATABASE_LIGHT_VALUES_BYTES
      + ASSISTANT_LIVE_PREVIEW_BYTES
      + ASSISTANT_REWRITE_PREVIEW_BYTES
      + ASSISTANT_FALLBACK_REVEAL_BYTES
      + ASSISTANT_IN_PAGE_BAR_BYTES
      + ASSISTANT_PREVIEW_HEADING_SPECIFICITY_BYTES
      + DATABASE_LAST_VIEW_CHOICE_BYTES
      + DATABASE_MANAGE_CALENDAR_BYTES
      + DATABASE_TIMELINE_CHIP_HOVER_BYTES
      + DATABASE_STARTER_TEMPLATES_BYTES
      + DATABASE_PRESSED_FILLS_BYTES
      + DATABASE_CSV_IMPORT_BYTES
      + DATABASE_MAP_VIEW_PREVIEW_BYTES
      + DATABASE_SLASH_VIEW_PREVIEWS_BYTES
      + DATABASE_CADENCE_SETTINGS_BYTES
      + DATABASE_STARTER_ICON_BYTES
      + DATABASE_HELP_LINKS_BYTES
      + DATABASE_PROPERTY_DESCRIPTION_BUTTON_BYTES
      + DATABASE_TIME_ZONE_ROWS_BYTES
      + POPOVER_SEARCH_SUFFIX_INK_BYTES
      + POPOVER_ITEM_LABEL_INK_BYTES
      + DATABASE_CONFIRM_CLOSE_BYTES
      + DATABASE_MORE_TEMPLATES_BYTES
      + ASSISTANT_REPLACED_BLOCK_BYTES
      + ASSISTANT_HALO_BUTTONS_BYTES
      + ASSISTANT_ROSE_LIGHT_BYTES
      + DATABASE_BAND_TOGGLE_BYTES
      + DATABASE_PURPLE_TEMPLATE_TILE_BYTES
      + SELECTED_OWN_BLOCK_BYTES
      + DATABASE_SELECT_CHEVRON_BYTES
      + DATABASE_NOTION_COLOURS_BYTES
      + DATABASE_STATUS_DEFAULT_BYTES
      + DATABASE_PREVIEW_GROUPS_BYTES
      + DATABASE_CARD_LAYOUT_BYTES
      + DATABASE_NOTION_COLOURS_PASS2_BYTES
      + DATABASE_CONFIRM_LOOK_BYTES
      + DATABASE_PINK_TEMPLATE_TILE_BYTES
      + DATABASE_CONFIRM_LARGE_TITLE_BYTES
      + DATABASE_CAL_TIMELINE_HALO_BYTES
      + DATABASE_ROUND13_BOARD_TOOLBAR_BYTES
      + DATABASE_CONFIRM_ROUND13_BYTES
      + DATABASE_DESCRIPTION_FIELD_CAP_BYTES
      + DATABASE_PLACE_VIEW_BYTES
      + DATABASE_PLACE_CARD_MAP_BYTES
      + DATABASE_ROUND14_COLOURS_BYTES
      + ASSISTANT_SELECTION_TINT_BYTES + DATABASE_PLAIN_CONFIRM_BYTES + ASSISTANT_ACTIONS_FOLD_BYTES
      + ASK_AI_MENU_MOTION_BYTES + ASK_AI_SKILL_ICONS_BYTES + BOOKMARK_PEEL_COVER_BYTES
      + NOTION_FONT_STACK_BYTES
      + DATABASE_DARK_RESET_MAP_BYTES
      + DATABASE_TEMPLATE_MENU_ROWS_BYTES
      + DATABASE_TITLE_PLACEHOLDER_BYTES
      + DATABASE_TOOLBAR_DISABLED_BYTES
      + DATABASE_LIST_GALLERY_BYTES
      + DATABASE_TABLE_GRID_FEEL_BYTES
      + DATABASE_HEADER_MENU_BYTES
      + DATABASE_ADD_PROPERTY_GRID_BYTES
      + DATABASE_ROW_MENU_BYTES
      + DATABASE_STATUS_POPOVER_BYTES
      + DATABASE_MULTI_HANDLES_BYTES
      + DATABASE_SELECTION_BAR_BYTES
      + DATABASE_FILTER_LIST_ACTIVE_BYTES
      + DATABASE_SELECTION_BAR_BOARD_BYTES
      + DATABASE_BOARD_COLUMNS_BYTES
      + DATABASE_CARD_TITLE_EDIT_BYTES
      + DATABASE_CARD_GLYPH_SIZE_BYTES
      + DATABASE_ROW_MENU_HEIGHT_BYTES
      + DATABASE_CARD_SELECT_PILL_BYTES
      + DATABASE_CARD_GHOST_ROWS_BYTES
      + DATABASE_CARD_PLACEHOLDER_AA_BYTES
      + DATABASE_FILTER_SORT_FEEL_BYTES
      + DATABASE_VIEW_SETTINGS_DOCK_BYTES
      + DATABASE_VIEW_SETTINGS_DOCK_BYTES
      + DATABASE_VIEW_SETTINGS_GLYPH_BYTES
      + DATABASE_VIEW_SETTINGS_NAME_BYTES
      + DATABASE_VIEW_SETTINGS_LAYOUT_TILES_BYTES
      + DATABASE_VIEW_SETTINGS_PROPERTY_EYES_BYTES
      + DATABASE_VIEW_SETTINGS_BACK_BYTES
      + DATABASE_ROW_PAGE_PROPS_BYTES
      + DATABASE_ROW_PAGE_MENU_BYTES
      + DATABASE_CAL_TIMELINE_FEEL_BYTES
      + DATABASE_PEEK_SHELL_BYTES
      + DATABASE_CREATION_FEEL_BYTES
      + ASSISTANT_BLOOM_BYTES
      + DATABASE_KEYS_VIEWS_BYTES
      + DATABASE_VIEW_TABS_BYTES
      + DATABASE_ROW_PAGE_PARITY_BYTES
      + DATABASE_VALUE_EDITOR_BYTES
      + DATABASE_ADD_PROPERTY_MENU_BYTES
      + DATABASE_DATE_PICKER_BYTES
      + DATABASE_ROW_PAGE_FINISH_BYTES
      + DATABASE_SHOW_AS_TILES_BYTES
      + DATABASE_NUMBER_GAUGE_BYTES
      + DATABASE_NUMBER_GAUGE_SPEC_BYTES
      + DATABASE_PANEL_VALUES_TILES_BYTES
      + DATABASE_ROW_PAGE_TITLE_INSET_BYTES
      + DATABASE_PANEL_GAUGE_BOX_BYTES
      + DATABASE_PANEL_INSET_HEADER_BOX_BYTES
      + DATABASE_EDIT_FORMULA_CHEVRON_BYTES
      + DATABASE_GAUGE_YELLOW_BYTES
      + DATABASE_SHOW_NUMBER_BYTES
      + ASSISTANT_UNLOCK_QUESTION_BYTES
      + DATABASE_SUBMENU_TEXT_BYTES
      + DATABASE_SUBMENU_TEXT_BYTES
      + DATABASE_LAYOUT_RESET_ROW_BYTES
      + DATABASE_SWATCH_RING_BYTES
      + DATABASE_SWITCH_OFF_TRACK_BYTES
      + DATABASE_MENU_FOLLOWUPS_BYTES
      + DATABASE_ROLLUP_LIST_COLOR_BUTTON_BYTES
      + DATABASE_CARD_GAUGE_COMMENTS_HEADING_BYTES
      + DATABASE_ROLLUP_NUMERIC_CELL_BYTES
      + DATABASE_PEEK_LIST_CARD_BAR_BYTES
      + DATABASE_CARD_LIST_ITEM_BYTES
      + DATABASE_PANEL_LIST_BYTES
      + FONT_REFRESH_BYTES
      + DATABASE_FORMULA_ERROR_MARK_BYTES
      + DATABASE_MIRROR_NAME_FIELD_BYTES
      + DATABASE_PANEL_LIST_CAP_SEARCH_BYTES
      + DATABASE_CONFIRM_SCROLL_BYTES
      + DATABASE_TABLE_TABULAR_FIGURES_BYTES
      + DATABASE_TABLE_EDITOR_NO_MOTION_BYTES
      + DATABASE_PLACE_ROW_HIGHLIGHT_BYTES
      + DATABASE_ADD_PROPERTY_SEARCH_BYTES
      + DATABASE_HEADER_PICKER_GRID_BYTES
      + DATABASE_STATUS_PICKER_TABLE_BYTES
      + DATABASE_PERSON_PICKER_BYTES
      + DATABASE_RELATION_PICKER_BYTES
      + DATABASE_RELATION_GROUPS_BYTES
      + DATABASE_RELATION_TOGGLE_BYTES
      + DATABASE_SELECT_ROW_INSET_BYTES
      + DATABASE_FILE_CHIP_FILL_BYTES
      + DATABASE_PICKER_LENGTH_TOKENS_BYTES
      + DATABASE_SELECT_PICKER_BYTES
      + DATABASE_TABLE_PICKER_SCOPE_BYTES
      + DOCX_PAPER_BYTES
      + DATABASE_ADD_PROPERTY_CLOSE_BYTES
      + DATABASE_HEADER_PLUS_NAME_BOX_BYTES
      + DATABASE_FORMULA_NUMBER_END_BYTES
      + DATABASE_CELL_PILL_START_BYTES
      + DATABASE_ROLLUP_CELL_ACTIONS_BYTES
      + DATABASE_EDITOR_OPEN_HIDES_ACTIONS_BYTES
      + MAIN_PPTX_SOURCE_SKIP_BYTES
      + MAIN_CONTAINER_SKIP_BYTES
      + DATABASE_CHECKBOX_HOVER_BYTES
      + DATABASE_VALUE_EDITOR_NO_MOTION_BYTES
      + DATABASE_PLACE_VIEW_BAR_BYTES
      + DATABASE_GALLERY_FILE_CHIP_BYTES
      + DATABASE_BUTTON_PRESS_BYTES
      + DATABASE_PLACE_CARD_SURFACE_BYTES
      + DATABASE_FILES_PICKER_BYTES
      + DATABASE_URL_PATH_AND_SWITCH_ROW_BYTES
      + DATABASE_RELATION_CHIP_BYTES
      + DATABASE_SELECT_SEARCH_WIDTH_BYTES
      + DATABASE_RELATION_SCOPE_ICON_BYTES
      + DATABASE_TABLE_FILE_NAME_LINE_BYTES
      + LINK_HOVER_CARD_FONT_BYTES
      + DATABASE_TABLE_PILL_LINE_BYTES
      + DATABASE_TABLE_PILL_CELL_PADDING_BYTES
      + DATABASE_TABLE_CHECKBOX_NO_BORDER_BYTES
      + DATABASE_STAMP_CELLS_BYTES
      + DATABASE_ROLLUP_SETUP_BYTES
      + DATABASE_GALLERY_CHECKBOX_NAME_BYTES
      + DATABASE_GALLERY_PILL_BYTES
      + DATABASE_TABLE_RELATION_CELL_PADDING_BYTES
      + DATABASE_FORMULA_BOX_BYTES
      + DATABASE_PEEK_FIRST_ROW_BYTES
      + DATABASE_FORMULA_BOX_CAP_BYTES
      + DATABASE_TABLE_TEXT_CLIP_BYTES
      + DATABASE_GALLERY_URL_NOWRAP_BYTES
      + DATABASE_BOARD_BUTTON_ROW_BYTES
      + DATABASE_BOARD_CHECKBOX_BYTES
      + DATABASE_BOARD_AVATAR_BYTES
      + DATABASE_BOARD_FILE_CHIP_BYTES
      + DATABASE_BOARD_RELATION_CHIP_BYTES
      + DATABASE_BOARD_STATUS_PILL_BYTES
      + DATABASE_PEEK_CARD_CHECKBOX_BYTES
      + DATABASE_RELATION_CHIP_EMOJI_BYTES
      + DATABASE_FILE_MENU_BYTES
      + DATABASE_RELATION_CREATE_ROW_BYTES
      + DATABASE_RELATION_HIGHLIGHT_BYTES
      + DATABASE_FILE_MENU_MEASURED_BYTES
      + DATABASE_LIST_RUN_BYTES
      + DATABASE_LIST_TIME_BYTES
      + DATABASE_LIST_FILE_CHIP_BYTES
      + DATABASE_LIST_CHECKBOX_BYTES
      + DATABASE_LIST_VALUE_LINE_BYTES
      + DATABASE_CALENDAR_ROW_BYTES
      + DATABASE_CALENDAR_TIMELINE_BUTTON_BYTES
      + DATABASE_CALENDAR_FILE_CHIP_BYTES
      + DATABASE_LIST_PERSON_CAP_BYTES
      + DATABASE_BOARD_FILE_CHIP_GAP_BYTES
      + DATABASE_FILE_CHIP_NO_UNDERLINE_BYTES
      + DATABASE_BOARD_RELATION_EMOJI_BYTES
      + DATABASE_FILE_CHIP_GLYPH_BYTES
      + DATABASE_FILES_BOX_GRIP_BYTES
      + DATABASE_CALENDAR_RELATION_BYTES
      + DATABASE_CALENDAR_AVATAR_BYTES
      + DATABASE_DARK_CELLS_BYTES
      + DATABASE_DARK_OPEN_BYTES
      + DATABASE_DARK_CHIP_REMOVE_BYTES
      + DATABASE_DARK_DATE_PICKER_BYTES
      + DATABASE_DARK_RELATION_TOGGLE_BYTES
      + DATABASE_DARK_MENU_VALUE_BYTES
      + DATABASE_PLACE_CARD_FIT_BYTES
      + DATABASE_PERSON_CARD_BYTES
      + DATABASE_FORMULA_EDITOR_PANES_BYTES
      + DATABASE_RELATION_CLEAR_BYTES
      + DATABASE_FORMULA_TOKENS_BYTES
      + DATABASE_OPTIONS_HEADING_BYTES
      + DATABASE_ROW_CHECKBOX_GUTTER_BYTES
      + DATABASE_OPEN_BUTTON_SPACING_BYTES
      + DATABASE_PLACE_CHIP_NAME_SIZE_BYTES
      + DATABASE_HEADER_MENU_NAME_FIT_BYTES
      + DATABASE_CHIP_REMOVE_SIZE_BYTES
      + DATABASE_OPTIONS_ROW_REST_BYTES
      + DATABASE_RELATION_LINKED_PITCH_BYTES
      + DATABASE_FORMULA_PREVIEW_PICKER_BYTES
      + DATABASE_VIEW_CONTENT_INSET_BYTES
      + LAZY_SHEET_MARKER_BYTES
      + DATABASE_FORMULA_HELP_EXAMPLES_BYTES
      + DATABASE_ROUND15_MENUS_BYTES
      + DATABASE_ROUND16_HEADER_MENU_BYTES
      + DATABASE_ROUND16_FORMULA_BOXES_BYTES
      + DATABASE_ROUND16_FORMULA_SYNTAX_BYTES
      + DATABASE_ROUND16_FORMULA_RETURN_BYTES
      + DATABASE_ROUND17_FORMULA_COLOURS_BYTES
      + DATABASE_ROUND17_TOOLBAR_FOLD_BYTES
      + DATABASE_ROUND18_FORMULA_BYTES
      + DATABASE_ROUND18_OPEN_ICON_BYTES
      + DATABASE_ROUND18_TOOLBAR_FOLD_BYTES
      + PAGE_MENTION_QUERY_PILL_BYTES
      + FILE_PREVIEW_GUTTER_BYTES
      + TABLE_FULLSCREEN_BYTES
      + TOP_LAYER_RESTYLE_BYTES
      + TABLE_FULLSCREEN_EDGES_BYTES
      + MODALITY_GATE_LEADS_BYTES
      + EMBED_GENERIC_GATE_BYTES
      + EMBED_GENERIC_HOST_BYTES
      + HIGHLIGHT_ROOT_FORM_BYTES
      + TABLE_OFFSCREEN_CELLS_BYTES
      + TABLE_SCROLL_NO_BOUNCE_BYTES
      + TABLE_FULLSCREEN_LEAVE_BYTES
      + DATABASE_CARD_MOTION_BYTES
      + DATABASE_GROUP_DRAG_BYTES
      + DATABASE_GALLERY_PREVIEW_BYTES
      + DATABASE_LIST_TITLE_BYTES
      + DATABASE_VIEW_OFFSETS_BYTES
      + DATABASE_VIEWS_TIME_BYTES
      + DATABASE_PEEK_HALO_FADE_BYTES
      + DATABASE_PEEK_BAR_HOVER_BYTES
      + DATABASE_ROW_DRAG_GHOST_BYTES
      + DATABASE_COLUMN_DRAG_SLIDE_BYTES
      + DATABASE_GUTTER_GLYPH_BYTES
      + DATABASE_PANEL_MOTION_BYTES
      + DATABASE_HOVER_FILL_FADE_BYTES
      + DATABASE_SEARCH_FADE_BYTES
      + DATABASE_TOOLBAR_GLYPH_BYTES
      + DATABASE_GRIP_AND_TITLE_GLYPH_BYTES
      + DATABASE_TIMELINE_END_CHIP_BYTES
      + DATABASE_SEARCH_CLOSE_BYTES
      + DATABASE_TOOLBAR_MINIMIZE_BYTES
      + DATABASE_TIMELINE_TOOLBAR_PLACE_BYTES
      + DATABASE_TIMELINE_CONNECTOR_BYTES
      + DATABASE_PROPERTY_PICKER_BYTES
      + DATABASE_PEEK_TITLE_ROW_BYTES
      + DATABASE_FULL_PAGE_INSET_BYTES
      + DATABASE_TITLE_ROW_FOLD_BYTES
      + DATABASE_PEEK_PAGE_HEAD_HOVER_BYTES
      + DATABASE_FULLOPEN_BYTES
      + EMOJI_PICKER_SPOTLIGHT_SHOWCASE_BYTES
      + EMOJI_SKIN_TONE_RIM_BYTES
      + EMOJI_STAGE_FLOOR_BYTES
      + EMOJI_COMPACT_GRID_BYTES
      + NESTED_INDENT_COLUMN_BYTES
      + PDF_PAGE_VIEW_BYTES
      + PDF_PASSWORD_FORM_BYTES
      + PDF_FIND_FIELD_BYTES
      + PDF_PINCH_BYTES
      + PDF_THUMBNAILS_BYTES
      + DATABASE_ROW_GUTTER_EASE_BYTES
      + DATABASE_TITLE_ROW_FOLD_PROBE_BYTES
      + DATABASE_TITLE_ROW_TOOLBAR_MARKS_BYTES
      + DATABASE_TABLE_ROW_GUTTER_BLEED_BYTES
      + DATABASE_LIST_ROW_GUTTER_BLEED_BYTES
      + DATABASE_CARD_HUE_TINTS_BYTES
      + DATABASE_TITLE_ONE_LINE_BYTES
      + DATABASE_PANEL_MENU_RADIUS_BYTES
      + DATABASE_TITLE_EDIT_ONE_LINE_BYTES
      + DATABASE_GROUP_MENU_ROWS_BYTES
      + DATABASE_CARD_GHOST_FILL_BYTES
      + DATABASE_TOOLBAR_CHEVRON_FADE_BYTES
      + DATABASE_VIEW_SETTINGS_OFFSETS_BYTES
      + DATABASE_TIMELINE_PANEL_CARD_BYTES
      + DATABASE_DRAG_GHOST_SEE_THROUGH_BYTES
      + DATABASE_GROUPED_TABLE_HEADERS_BYTES
      + DATABASE_CALC_FOOTER_AND_OFFSETS_BYTES
      + DATABASE_LIST_PENCIL_GAP_BYTES
      + DATABASE_HIDDEN_GROUP_FADE_BYTES
      + DATABASE_BOARD_NEW_PAGE_AND_CARD_MENU_BYTES
      + DATABASE_BOARD5_BYTES
      + DATABASE_MSELECT_BYTES
      + DATABASE_TABCALC_BYTES
      + DATABASE_VSUB_BYTES
      + DATABASE_GRPMENU_BYTES
      + DATABASE_PICKERS_BYTES
      + DATABASE_CALCFOOT_BYTES
      + DATABASE_FOOTLBL_BYTES
      + BLOCK_CONTROL_GREY_BYTES
      + TABLE_HELD_GRIP_UNDER_SIZE_CARD_BYTES
      + DATABASE_AGGR_BYTES
      + DATABASE_CALCMENU_BYTES
      + DATABASE_CALCSUB_BYTES
      + DATABASE_FILLS_BYTES
      + DATABASE_SORTFILT_BYTES
      + DATABASE_MENUS2_BYTES
      + DATABASE_TMPLTOAST_BYTES
      + DATABASE_FULLPAGE_BYTES
      + DATABASE_R14ROWS_BYTES
      + DATABASE_R14TABS_BYTES
      + DATABASE_R16_BYTES
      + DATABASE_R18B_BYTES
      + DATABASE_DASHBOARD_BYTES
      + DATABASE_R20B_BYTES
      + DATABASE_R20A_BYTES
      + DATABASE_R21_BYTES
      + DATABASE_R22_BYTES
      + DATABASE_R23_BYTES
      + DATABASE_R24_BYTES
      + DATABASE_R25_BYTES
      + DATABASE_R27_BYTES
      + DATABASE_R26_BYTES
      + DATABASE_R29_BYTES
      + DATABASE_R28_BYTES
      + DATABASE_R30_BYTES
      + DATABASE_R31_BYTES
      + DATABASE_R33_BYTES
      + DATABASE_R32_BYTES
      + DATABASE_R35_BYTES
      + DATABASE_R37_BYTES
      + DATABASE_R38_BYTES
      + DATABASE_R39_BYTES
      + DATABASE_R40_BYTES
      + DATABASE_R41_BYTES
      + DATABASE_R42_BYTES
      + DATABASE_R43_BYTES
      + DATABASE_R45_BYTES
      + DATABASE_R44_BYTES
      + DATABASE_R46_BYTES
      + DATABASE_R48_BYTES
      + DATABASE_R47_BYTES
      + DATABASE_R50_BYTES
      + DATABASE_R51_BYTES
      + DATABASE_R53_BYTES
      + DATABASE_R54_BYTES
      + DATABASE_R57_BYTES
      + DATABASE_R56_BYTES
      + DATABASE_R55_BYTES
      + DATABASE_R60_BYTES
      + DATABASE_R61_BYTES
      + DATABASE_R58_BYTES
      + DATABASE_R63_BYTES
      + DATABASE_R67_BYTES
      + DATABASE_R69_BYTES
      + DATABASE_R71_BYTES
      + DATABASE_R72_BYTES
      + DATABASE_R74_BYTES
      + DATABASE_R76_BYTES
      + DATABASE_R77_BYTES
      + DATABASE_R78_BYTES
      + DATABASE_R79_BYTES
      + DATABASE_R80_BYTES
      + DATABASE_R81_BYTES
      + DATABASE_R82_BYTES
      + DATABASE_R84_BYTES
      + DATABASE_R86_BYTES
      + DATABASE_R89_BYTES
      + DATABASE_R90_BYTES
      + DATABASE_R91_BYTES
      + DATABASE_R96_BYTES
      + DATABASE_R95_BYTES
      + DATABASE_R93_BYTES
      + DATABASE_R94_BYTES
      + DATABASE_R98_BYTES
      + DATABASE_R100_BYTES
      + DATABASE_R99_BYTES
      + DATABASE_R103_BYTES
      + DATABASE_R104_BYTES
      + DATABASE_R102_BYTES
      + DATABASE_R108_BYTES
      + DATABASE_R106_BYTES
      + DATABASE_R109_BYTES
      + DATABASE_R111_BYTES
      + DATABASE_R113_BYTES
      + DATABASE_R115_BYTES
      + DATABASE_R118_BYTES
      + DATABASE_R120_BYTES
      + DATABASE_R121_BYTES
      + DATABASE_R124_BYTES
      + DATABASE_R123_BYTES
      + DATABASE_R126_BYTES
      + DATABASE_R125_BYTES
      + DATABASE_R127_BYTES
      + DATABASE_R128_BYTES
      + DATABASE_R131_BYTES
      + DATABASE_R129_BYTES
      + DATABASE_R134_BYTES
      + DATABASE_R135_BYTES
      + DATABASE_R133_BYTES
      + DATABASE_R132_BYTES
      + DATABASE_R136_BYTES
      + DATABASE_R141_BYTES
      + DATABASE_R140_BYTES
      + DATABASE_R144_BYTES
      + DATABASE_R143_BYTES
      + DATABASE_R145_BYTES
      + DATABASE_R142_BYTES
      + DATABASE_R146_BYTES
      + DATABASE_R149_BYTES
      + DATABASE_R148_BYTES
      + DATABASE_R152_BYTES
      + DATABASE_R150_BYTES
      + DATABASE_R153_BYTES
      + DATABASE_R156_BYTES
      + DATABASE_R155_BYTES
      + DATABASE_R158_BYTES
      + DATABASE_R157_BYTES
      + DATABASE_R159_BYTES
      + DATABASE_R162_BYTES
      + DATABASE_R164_BYTES
      + DATABASE_R165_BYTES
      + DATABASE_R167_BYTES
      + DATABASE_R172_BYTES
      + DATABASE_R171_BYTES
      + DATABASE_R173_BYTES
      + DATABASE_R174_BYTES
      + DATABASE_R176_BYTES
      + DATABASE_R177_BYTES
      + DATABASE_R181_BYTES
      + DATABASE_R182_BYTES
      + DATABASE_R183_BYTES
      + DATABASE_R184_BYTES
      + DATABASE_R186_BYTES
      + DATABASE_R187_BYTES
      + DATABASE_R191_BYTES
      + DATABASE_R189_BYTES
      + DATABASE_R190_BYTES
      + DATABASE_R192_BYTES
      + DATABASE_R194_BYTES
      + DATABASE_R195_BYTES
      + DATABASE_R197_BYTES
      + DATABASE_R198_BYTES
      + DATABASE_R199_BYTES
      + DATABASE_R202_BYTES
      + DATABASE_R205_BYTES
      + DATABASE_R204_BYTES
      + DATABASE_R208_BYTES
      + DATABASE_R206_BYTES
      + DATABASE_R207_BYTES
      + DATABASE_R210_BYTES
      + DATABASE_R211_BYTES
      + DATABASE_R209_BYTES
      + DATABASE_R214_BYTES
      + DATABASE_R213_BYTES
      + DATABASE_R215_BYTES
      + DATABASE_R218_BYTES
      + DATABASE_R217_BYTES
      + DATABASE_R212_BYTES
      + DATABASE_R220_BYTES
      + DATABASE_R224_BYTES
      + DATABASE_R223_BYTES
      + DATABASE_R226_BYTES
      + DATABASE_R229_BYTES
      + DATABASE_R228_BYTES
      + DATABASE_R231_BYTES
      + DATABASE_R232_BYTES
      + DATABASE_R235_BYTES
      + DATABASE_R236_BYTES
      + DATABASE_R239_BYTES
      + DATABASE_R238_BYTES
      + DATABASE_R241_BYTES
      + DATABASE_R250_BYTES
      + DATABASE_R248_BYTES
      + DATABASE_R253_BYTES
      + DATABASE_R256_BYTES
      + DATABASE_R260_BYTES
      + DATABASE_R262_BYTES
      + DATABASE_R257_BYTES
      + DATABASE_R264_BYTES
      + DATABASE_R265_BYTES
      + DATABASE_R266_BYTES
      + DATABASE_R269_BYTES
      + DATABASE_R268_BYTES
      + DATABASE_R270_BYTES
      + DATABASE_R273_BYTES
      + DATABASE_R274_BYTES
      + DATABASE_R274_BYTES
      + DATABASE_R275_BYTES
      + DATABASE_R276_BYTES
      + DATABASE_R279_BYTES
      + DATABASE_R280_BYTES
      + DATABASE_R278_BYTES
      + DATABASE_R281_BYTES
      + DATABASE_R282_BYTES
      + DATABASE_R283_BYTES
      + DATABASE_R284_BYTES
      + DATABASE_R287_BYTES
      + DATABASE_R290_BYTES
      + DATABASE_R291_BYTES
      + DATABASE_R292_BYTES
      + CODE_PREVIEW_TAB_BYTES
      + POPOVER_THUMB_GUTTER_BYTES
      + ANNOTATION_UNDERLINE_BYTES
      + ANNOTATION_TETHER_BYTES
      + AUDIO_COMPACT_WIRE_BYTES
      + AUDIO_INK_WELL_BYTES
      + FILE_PREVIEW_FINISHED_BYTES
      + FILE_CARD_OBJECT_BYTES
      + MEDIA_SPEED_ENTRY_BYTES
      + EMBED_BRAND_APP_ICON_BYTES
      + EMBED_IDLE_DECK_BYTES
      + VIDEO_CAPSULE_BYTES
      + VIDEO_CAPSULE_SHEET_BYTES
      + VIDEO_TIER_GLIDE_BYTES
      + VIDEO_HANDLE_CLEARANCE_BYTES
      + PRESENCE_INK_FACES_BYTES
      + TOC_NO_SCROLL_ANCHOR_BYTES
      + EMOJI_FILTER_KEYS_HIGHLIGHT_BYTES
      + EMOJI_FILTER_KEYS_HOVER_BYTES
      + ICON_SIZE_TRUE_BYTES
      + BLOK_ON_THE_EDGE_BYTES
      + BLOCK_MENU_QUIET_BYTES
      + LINK_PICKER_SHELF_BYTES
      + FIELD_FOCUS_RING_BYTES
      + MARK_ROUNDED_FILL_BYTES
      + MARK_JOINED_EDGE_BYTES
      + DATABASE_R303_BYTES
      + DATABASE_R306_BYTES
      + DATABASE_R310_BYTES
      + DATABASE_R307_BYTES
      + DATABASE_R308_BYTES
      + DATABASE_R318_BYTES
      + DATABASE_R319_HANDLE_BYTES
      + DATABASE_R319_TOGGLE_BYTES
      + DATABASE_R319_LAYOUT_LINE_BYTES
      + DATABASE_R320_SEPARATOR_BYTES
      + DATABASE_R320_KEYBOARD_ROW_BYTES
      + DATABASE_R321_BYTES
      + DATABASE_R322_BYTES
      + DATABASE_R325_BYTES
      + DATABASE_R329_BYTES
      + DATABASE_R330_BYTES
      + VIDEO_FRAME_CLIP_BYTES
      + WIDE_BLOCK_BLEED_BYTES
      + TABLE_REFERENCE_LOOK_BYTES
      + MENU_INK_ALIGNMENT_BYTES
      + TABS_OPEN_TOP_AND_SIDE_BYTES
      + MENU_GAP_RULES_BYTES
      + POPOVER_COLUMNS_BYTES
      + TABS_FLUSH_FIRST_TAB_BYTES
      + COLOR_PICKER_GROWS_BYTES
      + NOTION_DROP_LINE_BYTES
      + CALLOUT_NOTION_FILLS_BYTES
      + TEXT_ON_FILL_BYTES
      + BLOCK_GAPS_BYTES
      + SIBLING_SUBJECT_BYTES
      + MODALITY_FOCUS_ONLY_BYTES
      + HAS_SUBJECT_FEATURE_BYTES
      + MODALITY_FOCUS_MARK_BYTES
      + MENU_REGULAR_LABEL_BYTES
      + HOVER_SUBJECT_FEATURE_BYTES
      + NESTED_GAPS_BYTES
      + NEST_OUT_ATTRIBUTE_BYTES
      + MEDIA_CAPTION_GAPS_BYTES
      + INLINE_EQUATION_LINE_BYTES
      + BLOCK_FILL_TIGHT_BYTES
      + INDENT_STEP_DEFAULT_BYTES
      + DROP_LINE_STEP_BYTES
      + QUOTE_KIDS_EDGE_BYTES
      + DATABASE_GAPS_BYTES
      + DATABASE_TEXT_GAPS_BYTES
      + EMPTY_TOGGLE_HEADING_HINT_BYTES
      + INLINE_CODE_LINE_BYTES
      + PAGE_LINK_FIRST_CHILD_BYTES
      + BREADCRUMB_BYTES
      + SELECTION_PLATE_BYTES
      + DRAG_HIGHLIGHT_BYTES
      + BLOCK_FLASH_BYTES
      + NOTION_COLOR_TOKENS_BYTES
      + NOTION_DERIVED_CONTRAST_BYTES
      + HOVER_FUNCTION_BYTES
      + PLACE_MARK_BYTES;
    const counted = new Set<string>();
    // A lazy entry holds no rules of its own, only the import of the sheet it loads.
    const actual = lazyEntries().reduce(
      (sum, entry) => sum + localImportedByteBudget(entry, counted) - statSync(entry).size,
      localImportedByteBudget(ENTRY, counted),
    );


    expect(actual).toBeLessThanOrEqual(CEILING);
  });
});
