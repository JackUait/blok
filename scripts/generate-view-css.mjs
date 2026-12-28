#!/usr/bin/env node
/**
 * Generates `view.css` — the opt-in stylesheet that makes `@bloklabs/core/view`
 * output look like the read-only editor.
 *
 * WHY GENERATED: the view's emitters stamp the very same class strings the
 * editor's tools do (`src/shared/tool-classes/*`, `src/shared/block-scaffolding`).
 * Hand-maintaining a stylesheet for those classes would drift the moment a tool
 * gained one. So the sheet is compiled from the SAME Tailwind entry the editor
 * bundle uses (`src/styles/main.css`), fed exactly the classes the shared
 * modules can emit.
 *
 * WHY PRUNED: that entry also carries the entire editor chrome — toolbars,
 * popovers, drag indicators, the emoji picker. A static view can render none of
 * it. So every compiled rule is match-tested against a real DOM built by running
 * the fixture corpus below through `blocksToHtml`, and dropped if nothing it
 * could ever style is present. Rules that declare only custom properties are
 * kept wholesale: they apply by inheritance, so no selector match can prove
 * them dead.
 *
 * WHAT IS DELIBERATELY EXCLUDED: `presence.css`, whose collaborator avatars,
 * carets and silhouettes have nothing to draw in a static view, and
 * `fonts.css`. Its four `@font-face` rules embed
 * ~226 KB of base64 webfont — larger than everything else combined — and a view
 * should inherit the host's typography. Hosts that want Blok's monospace face in
 * code blocks point `--blok-font-mono` at their own copy.
 *
 * Run: `node scripts/generate-view-css.mjs`
 * Guarded by: `test/unit/architecture/view-stylesheet-law.test.ts` (class
 * coverage, regeneration freshness, byte budget).
 */
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { compile } from '@tailwindcss/node';
import { JSDOM } from 'jsdom';
import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STYLES_ENTRY = join(REPO_ROOT, 'src/styles/main.css');
const OUTPUT = join(REPO_ROOT, 'view.css');
const CACHE_DIR = join(REPO_ROOT, 'node_modules/.cache');

mkdirSync(CACHE_DIR, { recursive: true });

/**
 * A document exercising every Phase A tool, in every variant whose classes
 * differ. The pruner keeps a rule only if it can style something here, so a
 * shape missing from this corpus is a shape the sheet will not style. Add to it
 * whenever a tool gains a variant.
 */
const FIXTURE_BLOCKS = [
  { id: 'p1', type: 'paragraph', data: { text: 'Text with <b>bold</b>, <i>italic</i>, <code>mono</code>, a <a href="https://example.com">link</a> and a <mark style="background-color: var(--blok-red-fill-soft-overlay);">mark</mark>.' } },
  ...[1, 2, 3, 4, 5, 6].map((level) => ({ id: `h${level}`, type: 'header', data: { text: `Heading ${level}`, level } })),
  { id: 'ht', type: 'header', data: { text: 'Toggleable heading', level: 2, isToggleable: true, isOpen: true } },
  { id: 'htc', type: 'paragraph', parent: 'ht', data: { text: 'Inside a toggleable heading' } },
  { id: 'q1', type: 'quote', data: { text: 'A quote' } },
  { id: 'q2', type: 'quote', data: { text: 'A large quote', size: 'large' } },
  { id: 'c1', type: 'code', data: { code: 'const answer = 42;', language: 'javascript', filename: 'answer.js' } },
  { id: 'd1', type: 'divider', data: {} },
  { id: 's1', type: 'spacer', data: {} },
  /** Lists the headings above, at several depths. */
  { id: 'toc1', type: 'table_of_contents', data: {} },
  { id: 'u1', type: 'list', data: { text: 'Unordered item', style: 'unordered' } },
  { id: 'u2', type: 'list', data: { text: 'Nested item', style: 'unordered', depth: 1 } },
  { id: 'o1', type: 'list', data: { text: 'Ordered item', style: 'ordered' } },
  { id: 'k1', type: 'list', data: { text: 'Done', style: 'checklist', checked: true } },
  { id: 'k2', type: 'list', data: { text: 'Not done', style: 'checklist', checked: false } },
  { id: 'ca1', type: 'callout', data: { emoji: '💡', color: 'blue' } },
  { id: 'ca1c', type: 'paragraph', parent: 'ca1', data: { text: 'Callout body' } },
  /** A nested heading: main.css resets its root-level top margin in here. */
  { id: 'ca1h', type: 'header', parent: 'ca1', data: { text: 'Nested heading', level: 1 } },
  { id: 'tg1', type: 'toggle', data: { text: 'Open toggle', isOpen: true } },
  { id: 'tg1c', type: 'paragraph', parent: 'tg1', data: { text: 'Toggle body' } },
  { id: 'tg2', type: 'toggle', data: { text: 'Closed toggle', isOpen: false } },
  { id: 'tg2c', type: 'paragraph', parent: 'tg2', data: { text: 'Hidden body' } },
  /** Every page icon shape: the fallback svg, an emoji, an image; and an untitled page. */
  { id: 'pg1', type: 'page', data: { pageId: 'p1', cache: { title: 'Sub-page' } } },
  { id: 'pg2', type: 'page', data: { pageId: 'p2', cache: { title: 'Emoji page', icon: { type: 'emoji', value: '🗺' } } } },
  { id: 'pg3', type: 'page', data: { pageId: 'p3', cache: { icon: { type: 'image', url: 'https://example.com/icon.png' } } } },
];

/**
 * Import first-party TypeScript from a plain `.mjs` script by bundling it to a
 * temporary ESM file. Node's built-in type stripping cannot do this: these
 * modules use extensionless relative specifiers, which its resolver rejects.
 * @param entry - repo-relative path to the TypeScript entry
 * @returns the entry's module namespace
 */
const importTs = async (entry) => {
  /**
   * Under `node_modules/.cache`, not the OS temp dir: the bundle keeps its
   * third-party imports bare (`packages: 'external'`), and Node resolves those relative to the
   * importing FILE. From /tmp there is no node_modules to walk up to.
   */
  const dir = mkdtempSync(join(CACHE_DIR, 'view-css-'));
  const file = join(dir, 'bundle.mjs');

  try {
    const result = await build({
      entryPoints: [join(REPO_ROOT, entry)],
      bundle: true,
      format: 'esm',
      platform: 'node',
      /** Keep node_modules external — only first-party code needs bundling. */
      packages: 'external',
      write: false,
    });

    writeFileSync(file, result.outputFiles[0].text);

    return await import(pathToFileURL(file).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * Pseudo-elements a static DOM cannot carry. Stripping them lets the pruner
 * ask whether the OWNING element exists; interaction pseudo-classes
 * (`:hover`, `:focus-visible`) are deliberately NOT stripped, because a rule
 * that can only fire on interaction is dead in a read-only view.
 */
const PSEUDO_ELEMENT = /::[a-z-]+(\([^)]*\))?/g;

/**
 * Split a selector list on its TOP-LEVEL commas only.
 *
 * Naive `selector.split(',')` shreds `:is()`/`:where()` argument lists — and
 * because the fragments are then invalid, every such rule took the
 * keep-on-error path and survived pruning. That silently kept the entire editor
 * chrome, since almost every scoped rule in this codebase is written
 * `:where([data-blok-interface], [data-blok-popover]) …`.
 * @param selector - a rule's full selector
 */
const splitSelectors = (selector) => {
  const parts = [];

  selectorParser((selectors) => {
    /**
     * Rewrite `.\[\&_a\]\:text-link` to `[class~="[&_a]:text-link"]` before
     * handing anything to the matcher. jsdom's engine does not understand
     * backslash-escaped class selectors — it reports NO MATCH rather than
     * throwing, so every Tailwind arbitrary-variant utility (the whole
     * `[&_a]:text-link` / `[&>p:first-of-type]:mt-0` family, which is what
     * styles links, bold and italic inside a block) read as dead and was
     * pruned out of the sheet. Silent, and invisible in the output.
     */
    selectors.walkClasses((node) => {
      node.replaceWith(selectorParser.attribute({
        attribute: 'class',
        operator: '~=',
        value: node.value,
        quoteMark: '"',
      }));
    });

    selectors.each((sel) => parts.push(String(sel).trim()));
  }).processSync(selector);

  return parts;
};

/**
 * Does any of a rule's selectors match something in the rendered view?
 * @param selector - the rule's full (possibly comma-separated) selector
 * @param root - the rendered view's document element
 */
const matchesView = (selector, root) => {
  let parts;

  try {
    parts = splitSelectors(selector);
  } catch {
    return true;
  }

  return parts.some((part) => {
    /** A ::highlight() paints only ranges the editor's scripts register; the view runs none. */
    if (part.includes('::highlight(')) {
      return false;
    }

    /**
     * `:is(::a, ::b)` strips to `:is( , )`. Fill each emptied slot with `*`
     * (the pseudo-element's owner), or jsdom 31 reads it as matching nothing
     * and prunes the rule.
     */
    const probe = part.replace(PSEUDO_ELEMENT, '').replace(/(?<=[(,])\s*(?=[,)])/g, '*').trim();

    if (probe === '') {
      return false;
    }

    try {
      return root.querySelector(probe) !== null;
    } catch {
      /** Unsupported by the matcher — keep the rule rather than guess it dead. */
      return true;
    }
  });
};

/**
 * A rule declaring only custom properties is a token carrier: it styles nothing
 * directly, so a selector match cannot prove it dead — a `--blok-*` value set on
 * `:root` or a theme wrapper reaches the view purely by inheritance, and the
 * fixture DOM carries neither `[data-blok-theme="dark"]` nor a host's own root.
 *
 * The class-selector exclusion keeps that exemption from becoming a hole. Blok's
 * theming surface is attribute-keyed throughout (`:root`, `[data-blok-theme]`,
 * `[data-blok-interface]`), so a token carrier hung off a CLASS is component
 * state — `.blok-image-crop-editor` and friends — and prunes like any other
 * rule.
 *
 * The radius nesting channels are the same kind of component state: a
 * container publishes `--blok-radius-inner` for its own children and core
 * writes `--blok-radius-frame` per block. `--_blok-inline-sign` follows each
 * [dir] element. `--_blok-toc-underline-ink` is a contents link's hover and
 * current-entry state. None is theme surface, so a rule carrying only those
 * prunes by its selector too.
 * @param rule - a postcss rule
 */
const COMPONENT_CHANNELS = new Set(['--blok-radius-inner', '--blok-radius-frame', '--_blok-inline-sign', '--_blok-toc-underline-ink']);

const isTokenCarrier = (rule) => {
  if (rule.selector.includes('.')) {
    return false;
  }

  const props = (rule.nodes ?? []).filter((node) => node.type === 'decl').map((node) => node.prop);

  if (props.length > 0 && props.every((prop) => COMPONENT_CHANNELS.has(prop))) {
    return false;
  }

  let sawDeclaration = false;

  for (const node of rule.nodes ?? []) {
    if (node.type !== 'decl') {
      return false;
    }

    sawDeclaration = true;

    if (!node.prop.startsWith('--')) {
      return false;
    }
  }

  return sawDeclaration;
};

/**
 * The selection plate (main.css) is drawn only in a live editor: a view selects nothing.
 * Its private --_blok-plate-* values would otherwise ride along as token carriers.
 * @param root - the compiled stylesheet
 */
const dropSelectionPlate = (root) => {
  root.walkAtRules('property', (rule) => {
    if (rule.params.trim().startsWith('--_blok-plate-')) {
      rule.remove();
    }
  });
  root.walkDecls(/^--_blok-plate-/, (decl) => {
    const parent = decl.parent;

    decl.remove();

    if (parent?.type === 'rule' && (parent.nodes?.length ?? 0) === 0) {
      parent.remove();
    }
  });
};

/** The editor marks a block's place in its container; the static view has no script and always draws every block. */
const PLACE_SELECTORS = { first: ':first-child', second: ':nth-child(2)', last: ':last-child' };

const usePositionSelectors = (root) => {
  root.walkRules((rule) => {
    rule.selector = rule.selector.replace(/\[data-blok-place~=["']?(first|second|last)["']?\]/g, (_, place) => PLACE_SELECTORS[place]);
  });
};

/** At-rules kept wholesale: they define reusable values, not element styling. */
const KEPT_AT_RULES = new Set(['keyframes', '-webkit-keyframes', 'property', 'layer', 'media', 'supports', 'charset']);

/**
 * Drop every rule that cannot style the rendered view, depth-first so an
 * at-rule left empty by pruning is dropped with its children.
 * @param container - a postcss root or at-rule
 * @param root - the rendered view's document element
 */
const prune = (container, root) => {
  for (const node of [...(container.nodes ?? [])]) {
    if (node.type === 'rule') {
      /**
       * An empty rule is emitted when Tailwind's scoped preflight declares only
       * properties this build resolves away. It matches, but styles nothing.
       */
      if ((node.nodes?.length ?? 0) === 0) {
        node.remove();

        continue;
      }

      if (!isTokenCarrier(node) && !matchesView(node.selector, root)) {
        node.remove();
      }

      continue;
    }

    if (node.type !== 'atrule') {
      continue;
    }

    if (node.name === 'keyframes' || node.name === '-webkit-keyframes' || node.name === 'property') {
      continue;
    }

    if (!KEPT_AT_RULES.has(node.name)) {
      node.remove();

      continue;
    }

    /** A bodiless at-rule (`@layer a, b;`) has no nodes and must survive. */
    if (node.nodes === undefined) {
      continue;
    }

    prune(node, root);

    if (node.nodes.length === 0) {
      node.remove();
    }
  }
};

/**
 * `@keyframes` that nothing left in the sheet animates. Compiled Tailwind ships
 * every theme keyframe; the view uses at most one.
 * @param root - the pruned postcss root
 */
const dropUnusedKeyframes = (root) => {
  const used = new Set();

  root.walkDecls((decl) => {
    if (/^(-webkit-)?animation(-name)?$/.test(decl.prop)) {
      for (const token of decl.value.split(/[\s,]+/)) {
        used.add(token);
      }
    }
  });

  root.walkAtRules(/^(-webkit-)?keyframes$/, (rule) => {
    if (!used.has(rule.params.trim())) {
      rule.remove();
    }
  });
};

/**
 * main.css's page header gutter rule sets only custom properties, so the
 * pruner keeps it as a token carrier. A view has no page header.
 * @param root - the pruned postcss root
 */
const dropPageTitleRules = (root) => {
  root.walkRules((rule) => {
    if (/\[data-blok-interface=["']?page-title["']?\]/.test(rule.selector)) {
      rule.remove();
    }
  });
};

/**
 * The theme root carries the video player's tokens, so the pruner keeps them
 * as carriers. A view emits a native `<video controls>`, never the player, so
 * nothing in the sheet reads them.
 * @param root - the pruned postcss root
 */
const dropVideoPlayerTokens = (root) => {
  root.walkDecls(/^--blok-video-/, (decl) => {
    let parent = decl.parent;

    decl.remove();

    /** A nested `@supports` left holding nothing goes too. */
    while (parent && parent.type !== 'root' && (parent.nodes?.length ?? 0) === 0) {
      const next = parent.parent;

      parent.remove();
      parent = next;
    }
  });
};

/**
 * notion-colors.css declares every color token, with high-contrast blocks.
 * A view reads only a few, so keep a token, or any high-contrast value,
 * only when something kept in the sheet reads it, directly or through another token.
 * @param root - the pruned postcss root
 */
const dropUnreadNotionTokens = (root) => {
  const notion = new Set(JSON.parse(readFileSync(resolve(REPO_ROOT, 'scripts/design-tokens.json'), 'utf-8')).map((token) => token.name));
  const droppable = (decl) => notion.has(decl.prop) || (decl.parent?.selector ?? '').includes('data-blok-contrast');
  const reads = (value) => [...value.matchAll(/var\((--blok-[\w-]+)/g)].map(([, name]) => name);
  const declared = new Map();
  const read = new Set();

  root.walkDecls((decl) => {
    if (droppable(decl)) {
      declared.set(decl.prop, [...(declared.get(decl.prop) ?? []), decl.value]);
    } else {
      reads(decl.value).forEach((name) => read.add(name));
    }
  });

  const queue = [...read];

  while (queue.length > 0) {
    for (const next of (declared.get(queue.pop()) ?? []).flatMap(reads)) {
      if (!read.has(next)) {
        read.add(next);
        queue.push(next);
      }
    }
  }

  root.walkDecls((decl) => {
    if (!droppable(decl) || read.has(decl.prop)) {
      return;
    }

    let parent = decl.parent;

    decl.remove();

    while (parent && parent.type !== 'root' && (parent.nodes?.length ?? 0) === 0) {
      const next = parent.parent;

      parent.remove();
      parent = next;
    }
  });
};

/**
 * Relocate the Tailwind-v4 border-colour compat rules into `@layer base`.
 *
 * main.css authors these UNLAYERED (`:where([data-blok-interface]) * {
 * border-color: var(--color-gray-200) }`), restoring v3's grey default now that
 * v4 defaults border-color to currentColor. Unlayered beats EVERY layered
 * utility regardless of specificity, so left as-is it overrides `.border-current`
 * and the view paints a grey quote bar where the read-only editor paints a black
 * one (the editor's build lands the same rule in a layer). These are semantic
 * base resets, so moving them into `@layer base` lets the per-tool border
 * utilities win — exactly the cascade the editor produces. Mirrors the
 * `:not([class])` guard the legacy baseline uses for the same unlayered-wins
 * hazard on `[data-blok-tool]`.
 * @param root - the pruned postcss root
 */
const layerizeBorderCompat = (root) => {
  const base = postcss.atRule({ name: 'layer', params: 'base' });
  const moved = [];

  root.each((node) => {
    if (node.type !== 'rule' || !node.nodes || node.nodes.length === 0) {
      return;
    }

    const everyDeclIsBorderCompat = node.nodes.every(
      (decl) => decl.type === 'decl' && decl.prop === 'border-color' && decl.value.includes('--color-gray-200')
    );

    if (everyDeclIsBorderCompat) {
      moved.push(node);
    }
  });

  for (const node of moved) {
    base.append(node.clone());
    node.remove();
  }

  if (base.nodes.length > 0) {
    root.append(base);
  }
};

/**
 * The legacy contract: `blocksToHtml(data, { toolAttributes: true })` with
 * classes OFF emits bare semantic tags whose only hook is `data-blok-tool`.
 * Those hand-written rules must survive verbatim — hr-platform ships against
 * them today, and the stylesheet law asserts them.
 *
 * `:not([class])` is load-bearing. With `classes: true` the same elements carry
 * per-tool Tailwind padding (quote's is `0.2em`, not `7px`), and an unlayered
 * `[data-blok-tool]` rule beats every layered utility regardless of specificity
 * — so without the guard this baseline would silently overwrite the parity
 * padding it exists to approximate.
 */
const LEGACY_BASELINE = `
/*
 * ── Legacy baseline: classless output ────────────────────────────────────────
 * For \`blocksToHtml(data, { toolAttributes: true })\` WITHOUT \`classes\`, whose
 * output carries no class attribute at all. Everything above already styles the
 * classed output; these rules only reach the bare semantic tags.
 */
[data-blok-tool]:not([class]) {
  margin: 0;
  padding-top: var(--blok-block-padding-top, 7px);
  padding-bottom: var(--blok-block-padding-bottom, 7px);
  padding-inline: var(--blok-block-padding-inline, 2px);
}

/*
 * List runs carry the tool hook on their \`<ul>\`/\`<ol>\`; keep the block padding
 * but restore the marker indentation a reset \`padding-inline\` would collapse.
 */
[data-blok-tool="list"]:not([class]) {
  padding-inline-start: calc(var(--blok-block-padding-inline, 2px) + 1.5em);
}
`;

/**
 * List markers for classed output. The editor draws each marker as its own
 * span (`createMarker` in src/tools/list/dom-builder.ts); the view's classed
 * item row has no marker element, and the preflight's `list-style: none`
 * reaches every view `<ul>`/`<ol>`. So the markers come from these unlayered
 * rules, which beat that `@layer base` reset.
 *
 * Depth is the count of list ancestors: each deeper rule is more specific and
 * later, so it wins. The cycles match the editor's: bullets by
 * `getBulletCharacter` (• ◦ ▪), numbers by `ListMarkerCalculator.formatNumber`
 * (1. a. i.). The indents are LIST_INDENT_PER_LEVEL and
 * ORDERED_LIST_INDENT_PER_LEVEL (src/shared/tool-classes/list.ts).
 */
const LIST_MARKER_DEPTHS = 6;
const BULLETS = ['disc', 'circle', 'square'];
const NUMBERS = ['decimal', 'lower-alpha', 'lower-roman'];

// One rule per marker type; its selector list names every depth that uses it.
// Only the view's <ul>/<ol> carry data-list-style, so it counts list ancestors.
const listMarkerRules = (tag, style, cycle) => cycle.map((type, index) => {
  const selectors = Array.from({ length: LIST_MARKER_DEPTHS }, (_, depth) => depth)
    .filter((depth) => depth % cycle.length === index)
    .map((depth) => `[data-blok-interface=view] ${'[data-list-style] '.repeat(depth)}${tag}[data-list-style="${style}"]`);

  return `${selectors.join(', ')} { list-style-type: ${type}; }`;
}).join('\n');

const LIST_MARKERS = `
/* List markers for classed output: its item rows carry no marker element. */
[data-blok-interface=view] ul[data-list-style="unordered"] { padding-inline-start: 32px; }
[data-blok-interface=view] ol[data-list-style="ordered"] { padding-inline-start: 32px; }
${listMarkerRules('ul', 'unordered', BULLETS)}
${listMarkerRules('ol', 'ordered', NUMBERS)}
`;

const HEADER = `/**
 * Blok view stylesheet — GENERATED by scripts/generate-view-css.mjs. Do not edit.
 *
 * Reproduces the read-only editor's appearance for \`@bloklabs/core/view\` output:
 *
 *   import '@bloklabs/core/view.css';
 *   blocksToHtml(data, { root: true, classes: true, toolAttributes: true })
 *
 * The React \`<BlokView>\` enables all three by default. The root wrapper carries
 * \`data-blok-interface="view"\`, which every scoped rule below keys on, so nothing
 * here can leak into the surrounding page.
 *
 * Ships no webfonts — the view inherits the host's typography. Point
 * \`--blok-font-mono\` at a monospace face to match the editor's code blocks.
 */
`;

/**
 * Canonical Tailwind cascade-layer order, byte-for-byte what UI.loadStyles
 * (src/components/modules/ui.ts) prepends before the editor's own sheet.
 *
 * The compiled output below registers `@layer utilities { }` BEFORE
 * `@layer base { }`, and CSS fixes layer precedence by first declaration — so
 * without this statement `base` outranks `utilities` and the scoped preflight
 * resets (`* { padding: 0; border: 0 solid }`) beat every padding/border
 * utility: block rhythm collapses, quote borders and list indents vanish. The
 * editor dodges this only because it prepends the same line at runtime; the
 * standalone sheet must carry it itself. Pins `base` before `utilities`.
 */
const LAYER_ORDER = '@layer properties;\n@layer theme, base, components, utilities;\n';

/** Lazy sheets whose files the view still needs, put back where main.css marks them. */
const KEPT_SHEETS = ['media', 'askai'];

/**
 * The `@import` lines of one part of a kept lazy sheet, relative to main.css.
 * A sheet's entry starts each later part with a `<name>-N` marker.
 */
const keptSheetPart = (marker) => {
  const name = KEPT_SHEETS.find((sheet) => marker === sheet || marker.startsWith(`${sheet}-`));

  if (name === undefined) {
    return '';
  }

  const entry = join(dirname(STYLES_ENTRY), 'lazy', `${name}.css`);
  const parts = readFileSync(entry, 'utf-8').split(new RegExp(`^\\[data-blok-sheet='${name}-\\d+'\\].*$`, 'm'));
  const index = marker === name ? 0 : Number(marker.slice(name.length + 1)) - 1;

  return [...(parts[index] ?? '').matchAll(/^@import '(\.[^']+)';$/gm)]
    .map(([, spec]) => `@import './${relative(dirname(STYLES_ENTRY), resolve(dirname(entry), spec))}';`)
    .join('\n');
};

/**
 * Compile, prune and write the stylesheet.
 */
const main = async () => {
  const [{ blocksToHtml }, tools, scaffolding] = await Promise.all([
    importTs('src/view/index.ts'),
    importTs('src/shared/tool-classes/index.ts'),
    importTs('src/shared/block-scaffolding.ts'),
  ]);

  const candidates = [
    ...new Set([
      ...tools.ALL_STATIC_CLASSES,
      ...scaffolding.BLOCK_WRAPPER_CLASSES,
      ...scaffolding.BLOCK_CONTENT_CLASSES,
    ]),
  ].sort();

  const html = blocksToHtml({ blocks: FIXTURE_BLOCKS }, {
    root: true,
    classes: true,
    toolAttributes: true,
    /** Without it a page card is a `<span>`, and `<a>`-only rules would be pruned. */
    pageHref: (pageId) => `/pages/${pageId}`,
    pageInfo: (pageId) => {
      if (pageId === 'p2') {
        return { title: 'Emoji page', icon: { type: 'emoji', value: '🗺' } };
      }
      if (pageId === 'p3') {
        return { icon: { type: 'image', url: 'https://example.com/icon.png' } };
      }

      return { title: 'Sub-page' };
    },
  });

  const { window } = new JSDOM(`<!doctype html><html><body>${html}</body></html>`);

  /**
   * The compiled sheet is scoped to `[data-blok-interface]`, and the outermost
   * wrapper IS that element — so match against `documentElement`, not the body,
   * or every scoped rule reads as unmatched.
   */
  const root = window.document.documentElement;

  /**
   * `fonts.css`, `presence.css`, `block-preview.css`, `editing.css`,
   * `phone-sheet.css` and `database.css` are not in main.css at all: they load lazily (src/components/utils/lazy-styles.ts),
   * and main.css holds only a marker rule for each. The markers are stripped:
   * they only set a custom property, so the pruner would keep them as carriers.
   * The media and Ask AI sheets load lazily too, but a view draws media blocks,
   * so their files go back in at their markers (see keptSheetPart).
   *
   * `loading.css` is stripped from the entry: its token block reads as a
   * carrier, and a view never shows the loading skeleton.
   *
   * `page-title.css` too: the page header is editor UI that blocksToHtml never
   * emits. Its gutter rule lives in main.css itself, so dropPageTitleRules
   * removes that one after the prune.
   *
   * `assistant.css` too: the Ask AI bar is editor UI, and its thinking menu
   * rules only set custom properties, so they read as carriers.
   *
   * `popover-animation.css` too: a view has no popovers, and its dark menu
   * label token reads as a carrier.
   */
  const entrySource = readFileSync(STYLES_ENTRY, 'utf-8')
    .replace(/^\[data-blok-sheet='([a-z0-9-]+)'\] \{ --blok-sheet: [a-z0-9-]+; \}$/gm, (_marker, name) => keptSheetPart(name))
    .replace(/^@import '\.\/loading\.css';$/m, '')
    .replace(/^@import '\.\/page-title\.css';$/m, '')
    .replace(/^@import '\.\/assistant\.css';$/m, '')
    .replace(/^@import '\.\/popover-animation\.css';$/m, '');

  const compiler = await compile(entrySource, {
    base: dirname(STYLES_ENTRY),
    onDependency() {},
  });

  const parsed = postcss.parse(compiler.build(candidates));

  usePositionSelectors(parsed);

  dropSelectionPlate(parsed);
  prune(parsed, root);
  dropUnusedKeyframes(parsed);
  dropPageTitleRules(parsed);
  dropVideoPlayerTokens(parsed);
  dropUnreadNotionTokens(parsed);
  layerizeBorderCompat(parsed);

  writeFileSync(OUTPUT, `${HEADER}${LAYER_ORDER}${parsed.toString().trim()}\n${LEGACY_BASELINE}${LIST_MARKERS}`);

  process.stdout.write(`view.css: ${candidates.length} candidates -> ${readFileSync(OUTPUT).byteLength} bytes\n`);
};

await main();
