import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { basename, resolve, join, dirname, relative } from 'node:path'
import { gzipSync } from 'node:zlib'
import { init as initLexer, parse as parseModule } from 'es-module-lexer/minimal'
import postcss from 'postcss'
import ts from 'typescript'
import { describe, it, expect } from 'vitest'

import { ENTRIES as OVERRIDE_ENTRIES } from '../../../scripts/override/generate-override-entries.mjs'

const repoRoot = resolve(__dirname, '../../../')
const dist = resolve(repoRoot, 'dist')
const typesDir = resolve(repoRoot, 'types')
const srcDir = resolve(repoRoot, 'src')

const READER_START_BUDGET = 1_717_000
const START_FILES_BUDGET = 264

/**
 * Walk every emitted JS file in dist and collect the set of *external* packages
 * it imports (bare specifiers that are not relative paths or node builtins).
 *
 * The build inlines every runtime dependency into the dist chunks, so a healthy
 * dist references nothing except the externalised peer deps. Anything that ends
 * up here MUST be declared as a runtime/peer dependency, and — conversely —
 * every runtime dependency MUST show up here. A dependency that is bundled but
 * still listed in `dependencies` forces consumers (and tools like bundlephobia)
 * to install hundreds of MB of packages that are never imported.
 */
/** Recursively list every emitted JS file under a directory. */
function listJsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      return listJsFiles(full)
    }
    return /\.(mjs|cjs|js)$/.test(entry.name) ? [full] : []
  })
}

// vite.config.mjs splits chunks between `chunks/` (global effects, declared in
// sideEffects) and `pure-chunks/`; which one a chunk lands in is not a contract.
function chunkFiles(): string[] {
  return ['chunks', 'pure-chunks']
    .flatMap((dir) => (existsSync(join(dist, dir)) ? listJsFiles(join(dist, dir)) : []))
    .filter((file) => file.endsWith('.mjs'))
}

/** Reduce a bare specifier to its package name, or null if it is not an external package. */
function externalPackageName(spec: string): string | null {
  // Relative/absolute paths are internal chunk references, not packages.
  if (spec.startsWith('.') || spec.startsWith('/') || isBuiltin(spec)) {
    return null
  }
  const parts = spec.split('/')
  const pkg = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
  // Ignore computed/dynamic specifiers (template literals, string fragments) that
  // the regex may scrape out of minified code — keep only valid npm package names.
  const isValidPackageName = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(pkg)
  return isValidPackageName && !isBuiltin(pkg) ? pkg : null
}

// Matches `from "spec"`, `require("spec")` and `import("spec")` (single or double quotes).
const SPECIFIER_RE = /(?:from|import|require)\s*\(?\s*["']([^"']+)["']/g

/** Extract the external package names referenced by a single source file. */
function externalsInSource(source: string): string[] {
  return [...source.matchAll(SPECIFIER_RE)]
    .map((match) => externalPackageName(match[1]))
    .filter((pkg): pkg is string => pkg !== null)
}

// The Angular adapter (`dist/angular`) is a self-contained APF sub-package with
// its OWN package.json declaring `@angular/*` + `@bloklabs/core` as peers. The
// root-package externals guards reason about the root manifest, so they must not
// scan into it (otherwise the Angular peers read as undeclared root externals).
const angularDist = resolve(dist, '..', 'packages', 'angular', 'dist')

function collectDistExternals(): Set<string> {
  const externals = new Set<string>()
  for (const file of listJsFiles(dist)) {
    if (file.startsWith(angularDist)) {
      continue
    }
    for (const pkg of externalsInSource(readFileSync(file, 'utf-8'))) {
      externals.add(pkg)
    }
  }
  return externals
}

/** Recursively list every emitted declaration (.d.ts) file under a directory. */
function listDtsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      return listDtsFiles(full)
    }
    return entry.name.endsWith('.d.ts') ? [full] : []
  })
}

/** Every module specifier (relative or bare) referenced by a source/declaration file. */
function specifiersInSource(source: string): string[] {
  return [...source.matchAll(SPECIFIER_RE)].map((match) => match[1])
}

/** Resolve a relative specifier from a file to an on-disk module path, or null. */
function resolveRelativeModule(fromFile: string, spec: string): string | null {
  const base = resolve(dirname(fromFile), spec)
  for (const candidate of [`${base}.ts`, join(base, 'index.ts'), `${base}.d.ts`, join(base, 'index.d.ts'), base]) {
    if (existsSync(candidate)) {
      return candidate
    }
  }
  return null
}

/**
 * The published `types/*.d.ts` re-export symbols straight from `src/*.ts`, so a
 * consumer that imports those entry points pulls the referenced src modules into
 * its own type program — and therefore must be able to resolve every external
 * package those src modules import. Walk the src graph reachable from the
 * published declarations and collect those externals: each one legitimately
 * belongs in `dependencies` even though the bundle inlines it.
 */
/** Resolve a file's relative imports to the src modules they reference. */
function resolvedSrcImports(file: string): string[] {
  return specifiersInSource(readFileSync(file, 'utf-8'))
    .filter((spec) => spec.startsWith('.'))
    .map((spec) => resolveRelativeModule(file, spec))
    .filter((module): module is string => module !== null && module.startsWith(srcDir))
}

/** External package names a file imports via bare specifiers. */
function externalImports(file: string): string[] {
  return specifiersInSource(readFileSync(file, 'utf-8'))
    .filter((spec) => !spec.startsWith('.'))
    .map((spec) => externalPackageName(spec))
    .filter((pkg): pkg is string => pkg !== null)
}

function srcModulesReferencedByPublishedTypes(): string[] {
  return listDtsFiles(typesDir).flatMap((dts) => resolvedSrcImports(dts))
}

/**
 * Relative references in a published declaration file that resolve to a module
 * outside the published `files` set (or not at all). These break a consumer's
 * type resolution — e.g. a `../src/...` re-export once `src` is dropped from
 * the published tarball.
 */
function danglingRefsInDeclaration(dts: string, publishedRoots: Set<string>): string[] {
  return specifiersInSource(readFileSync(dts, 'utf-8'))
    .filter((spec) => spec.startsWith('.'))
    .map((spec) => {
      const resolved = resolveRelativeModule(dts, spec)
      if (resolved === null) {
        return `${dts} -> ${spec} (unresolved)`
      }
      const topLevel = resolved.slice(repoRoot.length + 1).split('/')[0]
      return publishedRoots.has(topLevel)
        ? null
        : `${dts} -> ${spec} (resolves into unpublished "${topLevel}/")`
    })
    .filter((entry): entry is string => entry !== null)
}

/**
 * Walk the declaration graph reachable from a published entry's `.d.ts`,
 * following only relative `.d.ts` imports, and collect every relative
 * specifier that resolves into `src/`.
 *
 * A consumer that does a bare `import ... from '@bloklabs/core'` resolves to
 * `types/index.d.ts`. TypeScript follows that file's imports; `skipLibCheck`
 * skips other `.d.ts` files, but any reference that resolves to a raw `src/*.ts`
 * module pulls that source into the consumer's program and type-checks it under
 * the consumer's compiler flags (e.g. `noUncheckedIndexedAccess`). The bare
 * entry's declaration closure must therefore be self-contained — no `src/` leak.
 */
/** Relative imports of a declaration file, resolved to on-disk module paths. */
function relativeTargets(file: string): { spec: string; resolved: string }[] {
  return specifiersInSource(readFileSync(file, 'utf-8'))
    .filter((spec) => spec.startsWith('.'))
    .map((spec) => ({ spec, resolved: resolveRelativeModule(file, spec) }))
    .filter((target): target is { spec: string; resolved: string } => target.resolved !== null)
}

function srcLeaksReachableFrom(entry: string): string[] {
  const leaks: string[] = []
  const visited = new Set<string>()
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.pop()
    if (file === undefined || visited.has(file)) {
      continue
    }
    visited.add(file)
    const targets = relativeTargets(file)
    leaks.push(
      ...targets
        .filter((target) => target.resolved.startsWith(srcDir))
        .map((target) => `${file.slice(repoRoot.length + 1)} -> ${target.spec}`),
    )
    queue.push(
      ...targets
        .filter((target) => !target.resolved.startsWith(srcDir) && target.resolved.endsWith('.d.ts'))
        .map((target) => target.resolved),
    )
  }
  return leaks
}

function collectTypeSurfaceExternals(): Set<string> {
  const externals = new Set<string>()
  const visited = new Set<string>()
  const queue = srcModulesReferencedByPublishedTypes()
  while (queue.length > 0) {
    const file = queue.pop()
    if (file === undefined || visited.has(file) || !file.endsWith('.ts')) {
      continue
    }
    visited.add(file)
    for (const pkg of externalImports(file)) {
      externals.add(pkg)
    }
    queue.push(...resolvedSrcImports(file).filter((next) => !visited.has(next)))
  }
  return externals
}

describe('CJS bundle outputs', () => {
  it('produces blok.cjs', () => {
    expect(existsSync(resolve(dist, 'blok.cjs'))).toBe(true)
  })

  it('produces tools.cjs', () => {
    expect(existsSync(resolve(dist, 'tools.cjs'))).toBe(true)
  })

  it('produces full.cjs', () => {
    expect(existsSync(resolve(dist, 'full.cjs'))).toBe(true)
  })

  it('produces the @bloklabs/react workspace bundle (index.cjs)', () => {
    expect(existsSync(resolve(dist, '../packages/react/dist/index.cjs'))).toBe(true)
  })

  it('produces markdown.cjs', () => {
    expect(existsSync(resolve(dist, 'markdown.cjs'))).toBe(true)
  })

  it('produces view.cjs', () => {
    expect(existsSync(resolve(dist, 'view.cjs'))).toBe(true)
  })

  it('produces icons.cjs', () => {
    expect(existsSync(resolve(dist, 'icons.cjs'))).toBe(true)
  })
})

describe('@bloklabs/svelte package output', () => {
  const svelteDist = resolve(repoRoot, 'packages/svelte/dist')
  const files = (): string[] => readdirSync(svelteDist, { recursive: true, encoding: 'utf-8' })
    .filter((file) => /\.(js|svelte)$/.test(file))
    .map((file) => join(svelteDist, file))

  it('ships its components uncompiled, so the app\'s own Svelte compiles them', () => {
    expect(files().map((file) => basename(file))).toEqual(
      expect.arrayContaining(['index.js', 'useBlok.svelte.js', 'BlokEditor.svelte'])
    )
    expect(files().filter((file) => readFileSync(file, 'utf-8').includes('svelte/internal'))).toEqual([])
  })

  it('every relative import in the package names a file that ships', () => {
    const missing = files().flatMap((file) =>
      Array.from(readFileSync(file, 'utf-8').matchAll(/from\s*['"](\.[^'"]+)['"]/g), (match) => resolve(dirname(file), match[1]))
        .filter((target) => !existsSync(target))
        .map((target) => `${relative(svelteDist, file)} -> ${relative(svelteDist, target)}`)
    )

    expect(missing).toEqual([])
  })
})

describe('@bloklabs/solid package output', () => {
  // One source, built once per major. Each file must load only what an app on its major has installed.
  const entry = (file: string): { externals: string[]; names: string[] } => {
    const [imports, exports] = parseModule(readFileSync(resolve(repoRoot, 'packages/solid/dist', file), 'utf-8'))
    return {
      externals: imports.flatMap(({ n }) => n ?? []).sort(),
      names: exports.map(({ n }) => n).sort(),
    }
  }
  const core = ['@bloklabs/core', '@bloklabs/core/adapters', '@bloklabs/core/locales', '@bloklabs/core/view']

  it.each([
    ['index.mjs', ['@solidjs/web', 'solid-js']],
    ['solid1.mjs', ['solid-js', 'solid-js/store', 'solid-js/web']],
  ])('%s imports the core and its own Solid, and nothing else', async (file, solid) => {
    await initLexer()

    expect(entry(file).externals).toEqual([...core, ...solid].sort())
  })

  it('has the same names in both files', async () => {
    await initLexer()

    expect(entry('index.mjs').names).toContain('BlokEditor')
    expect(entry('solid1.mjs').names).toEqual(entry('index.mjs').names)
  })
})

describe('IIFE bundle output', () => {
  it('produces blok.iife.js', () => {
    expect(existsSync(resolve(dist, 'blok.iife.js'))).toBe(true)
  })
})

describe('UMD drop-in global output (Editor.js compatibility)', () => {
  it('produces blok.umd.js', () => {
    expect(existsSync(resolve(dist, 'blok.umd.js'))).toBe(true)
  })

  it('exposes the EditorJS global as the constructor itself (not a namespace)', () => {
    const umd = readFileSync(resolve(dist, 'blok.umd.js'), 'utf-8')
    // Vite/Rollup UMD wrapper references the global name in its factory boilerplate.
    expect(umd).toMatch(/EditorJS/)
    // With `output.exports: 'default'` the global is assigned the default export
    // directly: `global.EditorJS = factory()`. A namespace build would instead
    // produce `global.EditorJS = {}` then attach members (`.default`, `.Blok`),
    // which would force `new EditorJS.default(...)`. Guard against that regression.
    expect(umd).not.toMatch(/EditorJS\s*=\s*\{\s*\}/)
    expect(umd).not.toMatch(/EditorJS\.default\s*=/)
  })
})

describe('CDN bundles ship compiled Tailwind CSS', () => {
  // CSS reaches every bundle as a JS string: src/components/modules/ui.ts does
  // `import styles from '../../styles/main.css?inline'` and injects it as a
  // single <style>. Only @tailwindcss/vite compiles that source. It lives in
  // vite.config.mjs; for 3 months (iife) and 1 month (umd) it was missing from
  // vite.config.iife.mjs / vite.config.umd.mjs, so those two CDN bundles shipped
  // Tailwind v4 SOURCE SYNTAX verbatim to the browser — zero generated
  // utilities, zero design tokens, a completely unstyled editor for every
  // unpkg/jsDelivr consumer. Source-level laws cannot catch this (the source is
  // fine); only a dist-level assertion can.
  for (const bundle of ['blok.iife.js', 'blok.umd.js']) {
    it(`${bundle} contains generated, scoped Tailwind utilities`, () => {
      const code = readFileSync(resolve(dist, bundle), 'utf-8')

      // `px-3` and `leading-snug` are used by the editor's own components;
      // scopeUtilitiesPlugin rewrites every generated utility to the
      // `:where([data-blok-interface], ...)` scoped form.
      // Boolean assertions, not toContain: a failing toContain would print the
      // entire multi-megabyte bundle as a diff.
      expect(code.includes('.px-3:where(')).toBe(true)
      // Theme tokens must be materialised too, not left as an @theme block.
      expect(code.includes('--tw-leading')).toBe(true)
    })

    it(`${bundle} ships no uncompiled Tailwind source syntax`, () => {
      const code = readFileSync(resolve(dist, bundle), 'utf-8')

      // `@tailwind utilities;` is a dead v3 directive and `@theme {...}` is an
      // unknown at-rule browsers discard whole — both mean the CSS was inlined
      // but never compiled.
      expect(code.includes('@tailwind utilities')).toBe(false)
      expect(code.includes('@theme')).toBe(false)
    })

    it(`${bundle} keeps logical properties, like the ESM bundle`, () => {
      const code = readFileSync(resolve(dist, bundle), 'utf-8')

      // An old cssTarget lowers logical properties into `:lang()` rules keyed
      // on the host page's language, which breaks RTL. Blok's CSS has none.
      expect(code.includes(':lang(')).toBe(false)
      expect(code.includes('padding-inline-start')).toBe(true)
    })
  }
})

describe('view bundle isolation (the HTML parser stays out of editor bundles)', () => {
  // The DOM-free HTML parser (src/html) is bundled ONLY into the ./view entry
  // (see the source-level law in test/unit/architecture/view-entry-law.test.ts).
  // This is the dist-level half of that contract: a vite entry/chunk change
  // that splices the view graph into an editor bundle would ship the parser to
  // every editor consumer. Fingerprints are string literals that survive
  // minification: the tokenizer's state guard, and a parse5 error code.
  const PARSER_FINGERPRINT = 'Unknown tokenizer state'
  const PARSE5_FINGERPRINT = 'control-character-in-input-stream'

  // Published entries are now thin override wrappers (scripts/override/generate-override-entries.mjs)
  // that re-export from a `*-impl` sibling — the real bundled code, and thus
  // this fingerprint, lives there. Fall back to the bundle itself for outputs
  // the wrapper never touches (blok.iife.js, blok.umd.js read src directly).
  const contentBearingPath = (bundle: string): string => {
    const implPath = resolve(dist, bundle.replace(/(\.[a-z]+)$/, '-impl$1'))
    return existsSync(implPath) ? implPath : resolve(dist, bundle)
  }

  // The parser sits in a shared chunk when ./view and ./migrate both use it, so
  // read every relative file the bundle loads, lazy import() and require included.
  const RELATIVE_IMPORT_RE = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*["'`](\.{1,2}\/[^"'`]+)["'`]/g
  const shippedCode = (bundle: string): string => {
    const seen = new Set<string>()
    const visit = (file: string): void => {
      if (seen.has(file)) {
        return
      }
      seen.add(file)
      for (const [, spec] of readFileSync(file, 'utf-8').matchAll(RELATIVE_IMPORT_RE)) {
        // MapLibre's worker source ships as a string; maplibre-runtime.ts rewrites this specifier to a blob URL.
        if (spec === './maplibre-gl-shared.mjs') {
          continue
        }
        visit(join(dirname(file), spec))
      }
    }
    visit(contentBearingPath(bundle))
    return [...seen].map((file) => readFileSync(file, 'utf-8')).join('\n')
  }

  it('view.mjs actually contains the HTML parser (fingerprint non-vacuity)', () => {
    expect(shippedCode('view.mjs').includes(PARSER_FINGERPRINT)).toBe(true)
  })

  it('view.mjs ships no parse5', () => {
    expect(shippedCode('view.mjs').includes(PARSE5_FINGERPRINT)).toBe(false)
  })

  for (const bundle of ['blok.mjs', 'full.mjs', 'tools.mjs', 'adapters.mjs', 'blok.cjs', 'blok.iife.js', 'blok.umd.js']) {
    it(`${bundle} ships neither the HTML parser nor parse5`, () => {
      const code = shippedCode(bundle)

      expect(code.includes(PARSER_FINGERPRINT)).toBe(false)
      expect(code.includes(PARSE5_FINGERPRINT)).toBe(false)
    })
  }
})

describe('eager ESM path ships no ES2023+ runtime APIs', () => {
  // The es2017 build target lowers syntax only. APIs pass through untouched and
  // are not polyfilled, so an API on the eager path breaks every older browser.
  // Mermaid 12 calls Object.groupBy; that is fine only while it stays behind the
  // lazy `import()` of mermaid.core. Object.hasOwn, .at() and structuredClone
  // are already eager, so they are not listed.
  const NEWER_APIS: Record<string, RegExp> = {
    'Object.groupBy / Map.groupBy': /\b(?:Object|Map)\.groupBy\b/,
    'Promise.withResolvers': /\bPromise\.withResolvers\b/,
    'Array findLast / findLastIndex': /\.findLast(?:Index)?\(/,
    'Array toSorted / toReversed / toSpliced': /\.to(?:Sorted|Reversed|Spliced)\(/,
    'Array.fromAsync': /\bArray\.fromAsync\b/,
    'String isWellFormed / toWellFormed': /\.(?:is|to)WellFormed\(/,
    'Set union / intersection / ...': /\.(?:union|intersection|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/,
  }

  /** Every file an entry loads at import time: static imports only, `import()` excluded. */
  const staticClosure = (files: string[] = OVERRIDE_ENTRIES.map((entry) => entry.file)): Set<string> => {
    const seen = new Set<string>()
    const visit = (file: string): void => {
      if (seen.has(file)) {
        return
      }
      seen.add(file)
      const [imports] = parseModule(readFileSync(file, 'utf-8'))
      for (const { n: spec, d } of imports) {
        // d === -1 marks a static import; dynamic import() has d >= 0.
        if (d === -1 && spec?.startsWith('.')) {
          visit(join(dirname(file), spec))
        }
      }
    }
    for (const file of files) {
      visit(join(dist, `${file}.mjs`))
    }
    return seen
  }

  const closureCode = (file: string): string =>
    [...staticClosure([file])].map((path) => readFileSync(path, 'utf-8')).join('\n')

  // Each string lives only in its tool's src/tools/<name>/index.ts.
  const BLOCK_TOOL_FINGERPRINTS: Record<string, string> = {
    DatabaseTool: 'data-blok-database-layout-pool',
    ImageTool: 'image-fullscreen',
    VideoTool: 'video-copy-url-at-time',
    AudioTool: 'audio-cover-remove',
    Bookmark: 'bookmark-copy-url',
  }

  it('tools.mjs loads the block tools at import time (fingerprint non-vacuity)', async () => {
    await initLexer()
    const code = closureCode('tools')
    const missing = Object.entries(BLOCK_TOOL_FINGERPRINTS).filter(([, print]) => !code.includes(print))
    expect(missing).toEqual([])
  })

  it('blok.mjs does not load the built-in block tools at import time', async () => {
    await initLexer()
    const code = closureCode('blok')
    const found = Object.entries(BLOCK_TOOL_FINGERPRINTS).filter(([, print]) => code.includes(print))
    expect(found).toEqual([])
  })

  it('keeps the blok.mjs import-time code under its byte budget', async () => {
    await initLexer()
    const bytes = [...staticClosure(['blok'])].reduce((sum, file) => sum + readFileSync(file).byteLength, 0)
    // 3,721,557 bytes measured under `yarn build`, plus ~5% headroom.
    expect(bytes).toBeLessThan(3.72 * 1024 * 1024)
  })

  // What a page of text that is only read downloads: the core, the tools and the font sheet.
  // The budget only goes down. Move code to src/components/modules/editing/kit.ts instead of raising it.
  // A raise names its reason. From 1,710,000: 7 KB of undo and merged text in core (move-replay, moved-text, undo-history, yjs-sync).
  it('keeps the start of a page that is only read under its gzip budget', async () => {
    await initLexer()
    const fonts = listJsFiles(dist).filter((file) => /fonts-[^/]*\.mjs$/.test(file))
    expect(fonts).toHaveLength(1)
    const bytes = [...new Set([...staticClosure(['blok', 'tools']), ...fonts])].reduce((sum, file) => sum + gzipSync(readFileSync(file)).byteLength, 0)
    expect(bytes).toBeLessThan(READER_START_BUDGET)
  })

  // Without a bundler each file is a request, and HTTP/1.1 sends six at a time.
  // The budget only goes down. An icon file of its own is allowed only where code loaded on demand draws the icon too.
  it('keeps the start in few files', async () => {
    await initLexer()
    expect(staticClosure(['blok', 'tools']).size).toBeLessThan(START_FILES_BUDGET)
  })

  // The autolink scheme regex in src/markdown/engine/inline-scan.ts. The entity table is no
  // fingerprint: src/html/entities.ts holds the same table.
  const MARKDOWN_PARSER_FINGERPRINT = String.raw`[A-Za-z][+\-.\dA-Za-z]{1,31}:`

  it('markdown.mjs loads the markdown parser at import time (fingerprint non-vacuity)', async () => {
    await initLexer()
    expect(closureCode('markdown').includes(MARKDOWN_PARSER_FINGERPRINT)).toBe(true)
  })

  for (const file of ['blok', 'tools', 'full']) {
    it(`${file}.mjs loads the markdown parser only on demand`, async () => {
      await initLexer()
      expect(closureCode(file).includes(MARKDOWN_PARSER_FINGERPRINT)).toBe(false)
    })
  }

  // The importer may sit in pure-chunks/ and the target in chunks/ (vite.config.mjs chunkFileNames).
  it('keeps mermaid behind a dynamic import (non-vacuity)', async () => {
    await initLexer()
    const closure = [...staticClosure()]
    expect(closure.some((file) => /mermaid\.core-[^/]*\.mjs$/.test(file))).toBe(false)
    expect(
      closure.some((file) => /import\(\s*[`'"]\.{1,2}\/(?:[\w-]+\/)?mermaid\.core-[^`'"]+\.mjs[`'"]\s*\)/.test(readFileSync(file, 'utf-8')))
    ).toBe(true)
  })

  // Mermaid loads each diagram and each layout (grid, elk, swimlanes...) through its own
  // import(). If a bump or a bundler change pulls one in statically, every diagram fetches it.
  it("keeps mermaid's lazy diagrams and layouts out of what every diagram loads", async () => {
    await initLexer()
    const core = listJsFiles(dist).find((file) => /mermaid\.core-[^/]*\.mjs$/.test(file))
    expect(core).toBeDefined()
    const coreFile = core ?? ''
    const lazy = parseModule(readFileSync(coreFile, 'utf-8'))[0]
      .filter(({ n: spec, d }) => d >= 0 && spec?.startsWith('.'))
      .map(({ n: spec }) => join(dirname(coreFile), spec ?? ''))
    expect(lazy.some((file) => basename(file).startsWith('grid-'))).toBe(true)
    expect(lazy.some((file) => basename(file).startsWith('elk-'))).toBe(true)
    const eager = new Set([...staticClosure(), ...staticClosure([relative(dist, coreFile).replace(/\.mjs$/, '')])])
    expect(lazy.filter((file) => eager.has(file)).map((file) => basename(file))).toEqual([])
  })

  it('keeps MapLibre behind a dynamic import (non-vacuity)', async () => {
    await initLexer()
    const closure = [...staticClosure()]
    expect(closure.some((file) => /maplibre-runtime-[^/]*\.mjs$/.test(file))).toBe(false)
    expect(
      closure.some((file) => /import\(\s*[`'"]\.{1,2}\/(?:[\w-]+\/)?maplibre-runtime-[^`'"]+\.mjs[`'"]\s*\)/.test(readFileSync(file, 'utf-8')))
    ).toBe(true)
  })

  it('keeps pdf.js behind a dynamic import (non-vacuity)', async () => {
    await initLexer()
    const closure = [...staticClosure()]
    expect(closure.some((file) => /pdf-runtime-[^/]*\.mjs$/.test(file))).toBe(false)
    expect(
      closure.some((file) => /import\(\s*[`'"]\.{1,2}\/(?:[\w-]+\/)?pdf-runtime-[^`'"]+\.mjs[`'"]\s*\)/.test(readFileSync(file, 'utf-8')))
    ).toBe(true)
    // The lazy chunk really is pdf.js.
    const runtime = listJsFiles(dist).find((file) => /pdf-runtime-[^/]*\.mjs$/.test(file))
    expect(runtime !== undefined && readFileSync(runtime, 'utf-8').includes('GlobalWorkerOptions')).toBe(true)
  })

  it('no eager file calls an API newer than the eager path already uses', async () => {
    await initLexer()
    const hits = [...staticClosure()].flatMap((file) => {
      const code = readFileSync(file, 'utf-8')
      return Object.entries(NEWER_APIS)
        .filter(([, re]) => re.test(code))
        .map(([api]) => `${file.slice(dist.length + 1)}: ${api}`)
    })
    expect(hits).toEqual([])
  })
})

describe('opt-in subsystems load behind import()', () => {
  // Each string lives only in that subsystem's lazy body. Strings that the CSS also uses do not work: the CSS ships inside the eager JS.
  const SUBSYSTEMS: Record<string, { fingerprints: string[]; entries: string[] }> = {
    'Ask AI': { fingerprints: ['Continue where you stopped.', 'data-blok-assistant-continue'], entries: ['blok.mjs', 'full.mjs'] },
    'the agent API': {
      fingerprints: ['html.insert runs only in the editor.', 'The insert plan has no created block.'],
      entries: ['blok.mjs', 'full.mjs'],
    },
    // src/components/modules/editing/kit.ts: a page that is only read never loads it.
    'the editing kit': { fingerprints: ['deleteByDrag', 'Drop into a page: the page already holds a dragged block'], entries: ['blok.mjs', 'full.mjs'] },
    // full.mjs ships the Callout tool, which imports the picker itself.
    'the emoji picker': { fingerprints: ['EmojiPicker: failed to build required elements'], entries: ['blok.mjs'] },
  }

  /** Files an entry loads at import time, and the ones its first-level import() calls load. */
  const closures = (entry: string): { eager: Set<string>; lazy: Set<string> } => {
    const walk = (start: string[], seen: Set<string>, dynamic: Set<string>): void => {
      const stack = [...start]
      while (stack.length > 0) {
        const file = stack.pop() as string
        if (seen.has(file)) {
          continue
        }
        seen.add(file)
        const [imports] = parseModule(readFileSync(file, 'utf-8'))
        const relative = imports.filter(({ n: spec }) => spec?.startsWith('.') === true)
        // d === -1 marks a static import; import() has d >= 0.
        relative.filter(({ d }) => d === -1).forEach(({ n: spec }) => stack.push(join(dirname(file), spec as string)))
        relative.filter(({ d }) => d !== -1).forEach(({ n: spec }) => dynamic.add(join(dirname(file), spec as string)))
      }
    }
    const eager = new Set<string>()
    const dynamic = new Set<string>()
    walk([join(dist, entry)], eager, dynamic)
    const lazy = new Set<string>()
    walk([...dynamic].filter((file) => !eager.has(file)), lazy, new Set())
    for (const file of eager) {
      lazy.delete(file)
    }
    return { eager, lazy }
  }

  for (const [name, { fingerprints, entries }] of Object.entries(SUBSYSTEMS)) {
    for (const entry of entries) {
      it(`${entry} loads ${name} only through import()`, async () => {
        await initLexer()
        const { eager, lazy } = closures(entry)
        const eagerHits = [...eager].flatMap((file) =>
          fingerprints.filter((print) => readFileSync(file, 'utf-8').includes(print)).map((print) => `${file.slice(dist.length + 1)}: ${print}`))
        expect(eagerHits).toEqual([])
        for (const print of fingerprints) {
          expect([...lazy].some((file) => readFileSync(file, 'utf-8').includes(print)), print).toBe(true)
        }
      })
    }
  }
})

describe('unbundled entries load only the icons they use', () => {
  // A page that imports dist/blok.mjs without a bundler downloads every file in
  // its static closure, so an icon only a tool draws must not ride along.
  // An icon's longest run of path text as the source writes it. Text that a builder such as chevron() makes exists
  // only at run time, so a search for the icon's full path would never find it, in or out of the bundle.
  const iconsSource = readFileSync(resolve(__dirname, '../../../src/components/icons/index.ts'), 'utf-8')
  const pathOf = (name: string): string => {
    const body = new RegExp(`export const ${name} = \`([\\s\\S]*?)\`;`).exec(iconsSource)?.[1] ?? ''
    const pieces = [...body.matchAll(/\bd="([^"]+)"/g)].flatMap((m) => m[1].split(/\$\{[^}]*\}/))
    const longest = pieces.sort((a, b) => b.length - a.length)[0] ?? ''
    if (longest.length < 8) throw new Error(`${name} has no path text of its own to look for`)
    return longest
  }

  const parsed = new Map<string, ReturnType<typeof parseModule>[0]>()
  const importsOf = (file: string, dynamic: boolean): string[] => {
    if (!parsed.has(file)) parsed.set(file, parseModule(readFileSync(file, 'utf-8'))[0])
    return (parsed.get(file) ?? [])
      // d === -1 marks a static import; import() has d >= 0.
      .filter(({ d, n }) => (d === -1) !== dynamic && n?.startsWith('.') === true)
      .map(({ n }) => resolve(dirname(file), n as string))
  }

  // Files a static import of `start` downloads, skipping those already in `loaded`.
  const closureFiles = (start: string, loaded = new Set<string>()): Set<string> => {
    const seen = new Set<string>()
    const stack = [start]
    while (stack.length > 0) {
      const file = stack.pop() as string
      if (seen.has(file) || loaded.has(file)) continue
      seen.add(file)
      stack.push(...importsOf(file, false))
    }
    return seen
  }

  const codeOf = (files: Set<string>): string => [...files].map((file) => readFileSync(file, 'utf-8')).join('\n')

  const closureCode = (entry: string): string => codeOf(closureFiles(resolve(dist, entry)))

  it('blok.mjs leaves out an icon only the video player draws', async () => {
    await initLexer()
    const code = closureCode('blok.mjs')
    expect(code.includes(pathOf('IconPlayerTheater20'))).toBe(false)
    // IconCheck20 is drawn at boot; its path is written out in full, so the search can see it.
    expect(code.includes(pathOf('IconCheck20'))).toBe(true)
  })

  it('a lazy load from blok.mjs leaves out icons it never draws', async () => {
    await initLexer()
    const eager = closureFiles(resolve(dist, 'blok.mjs'))
    const reached = new Set<string>()
    const stack = [...eager]
    const targets = new Set<string>()
    while (stack.length > 0) {
      const file = stack.pop() as string
      if (reached.has(file)) continue
      reached.add(file)
      stack.push(...importsOf(file, false))
      importsOf(file, true).forEach((target) => {
        targets.add(target)
        stack.push(target)
      })
    }
    const holders = (name: string): Set<string> =>
      new Set([...reached].filter((file) => readFileSync(file, 'utf-8').includes(pathOf(name))))
    const loading = (name: string): string[] => {
      const files = holders(name)
      return [...targets].filter((target) => !eager.has(target) && [...closureFiles(target, eager)].some((file) => files.has(file)))
    }
    const pulling = loading('IconPlayerTheater20')
    const drawing = loading('IconEmojiDice20')
    expect(pulling.map((target) => target.slice(dist.length + 1))).toEqual([])
    // The emoji picker loads lazily and draws the dice, so the check above saw lazy icons.
    expect(drawing.length).toBeGreaterThan(0)
  })

  it('icons.mjs exports the same names and values as the source', async () => {
    const source = await import('../../../src/components/icons')
    const built = (await import(resolve(dist, 'icons.mjs'))) as Record<string, unknown>
    const strings = (module: Record<string, unknown>): Record<string, unknown> =>
      Object.fromEntries(Object.entries(module).filter(([, value]) => typeof value !== 'function'))
    expect(Object.keys(built).sort()).toEqual(Object.keys(source).sort())
    expect(strings(built)).toEqual(strings(source))
    expect((built.buildIconColumnsCount as (count: number) => string)(3)).toBe(source.buildIconColumnsCount(3))
  })
})

describe('ESM outputs still present', () => {
  it('still produces blok.mjs', () => {
    expect(existsSync(resolve(dist, 'blok.mjs'))).toBe(true)
  })

  it('produces view.mjs', () => {
    expect(existsSync(resolve(dist, 'view.mjs'))).toBe(true)
  })

  it('still produces full.mjs', () => {
    expect(existsSync(resolve(dist, 'full.mjs'))).toBe(true)
  })
})

describe('IIFE bundle content', () => {
  it('blok.iife.js contains a var/window assignment for BlokEditor global', () => {
    const iife = readFileSync(resolve(dist, 'blok.iife.js'), 'utf-8')
    // IIFE bundles expose the library as a named global variable
    // Vite generates: var BlokEditor = (function() { ... })()
    expect(iife).toMatch(/var\s+BlokEditor\s*=/)
  })
})

import packageJson from '../../../package.json'

describe('package.json exports include require conditions', () => {
  it('"." export has "require" condition pointing to blok.cjs', () => {
    expect((packageJson.exports['.'] as Record<string, string>)['require']).toBe('./dist/blok.cjs')
  })

  it('"./tools" export has "require" condition', () => {
    expect((packageJson.exports['./tools'] as Record<string, string>)['require']).toBe('./dist/tools.cjs')
  })

  it('"./full" export has "require" condition', () => {
    expect((packageJson.exports['./full'] as Record<string, string>)['require']).toBe('./dist/full.cjs')
  })

  it('core no longer exports "./react" (moved to the @bloklabs/react package)', () => {
    expect(packageJson.exports['./react' as keyof typeof packageJson.exports]).toBeUndefined()
  })

  it('"./markdown" export has "require" condition', () => {
    expect((packageJson.exports['./markdown'] as Record<string, string>)['require']).toBe('./dist/markdown.cjs')
  })

  it('"./view" export has "import", "require", and "types" conditions', () => {
    const viewExport = packageJson.exports['./view'] as Record<string, string>
    expect(viewExport['import']).toBe('./dist/view.mjs')
    expect(viewExport['require']).toBe('./dist/view.cjs')
    expect(viewExport['types']).toBe('./types/view.d.ts')
  })

  it('"./icons" export has "import", "require", and "types" conditions', () => {
    const iconsExport = packageJson.exports['./icons'] as Record<string, string>
    expect(iconsExport['import']).toBe('./dist/icons.mjs')
    expect(iconsExport['require']).toBe('./dist/icons.cjs')
    expect(iconsExport['types']).toBe('./types/icons.d.ts')
  })

  it('"./preprocess" export is wired to built files that really carry the entry point', () => {
    const preprocessExport = packageJson.exports['./preprocess'] as Record<string, string>
    expect(preprocessExport['import']).toBe('./dist/preprocess.mjs')
    expect(preprocessExport['require']).toBe('./dist/preprocess.cjs')
    expect(preprocessExport['types']).toBe('./types/preprocess.d.ts')

    for (const file of ['dist/preprocess.mjs', 'dist/preprocess.cjs', 'types/preprocess.d.ts']) {
      const built = readFileSync(resolve(repoRoot, file), 'utf-8')
      expect(built).toContain('preprocessLegacyCmsHtml')
      expect(built).toContain('preprocessLegacyCmsHtmlIn')
    }
  })

  it('"./agent-models" export is wired to built files that really carry the entry point', () => {
    const agentModelsExport = packageJson.exports['./agent-models'] as Record<string, string>
    expect(agentModelsExport['import']).toBe('./dist/agent-models.mjs')
    expect(agentModelsExport['require']).toBe('./dist/agent-models.cjs')
    expect(agentModelsExport['types']).toBe('./types/agent-models.d.ts')

    for (const file of ['dist/agent-models.mjs', 'dist/agent-models.cjs', 'types/agent-models.d.ts']) {
      const built = readFileSync(resolve(repoRoot, file), 'utf-8')
      expect(built).toContain('agentModel')
    }
  })

  it('"./umd" export points at the drop-in global bundle', () => {
    expect((packageJson.exports['./umd'] as Record<string, string>)['default']).toBe('./dist/blok.umd.js')
  })
})

describe('package.json top-level fields for CJS + IIFE', () => {
  it('has "main" field pointing to blok.cjs', () => {
    expect((packageJson as unknown as Record<string, string>)['main']).toBe('./dist/blok.cjs')
  })

  it('has "browser" field pointing to blok.iife.js', () => {
    expect((packageJson as unknown as Record<string, string>)['browser']).toBe('./dist/blok.iife.js')
  })

  it('has "unpkg" field pointing to blok.iife.js', () => {
    expect((packageJson as unknown as Record<string, string>)['unpkg']).toBe('./dist/blok.iife.js')
  })

  it('has "jsdelivr" field pointing to blok.iife.js', () => {
    expect((packageJson as unknown as Record<string, string>)['jsdelivr']).toBe('./dist/blok.iife.js')
  })
})

describe('published package is self-contained (install footprint)', () => {
  const manifest = packageJson as {
    files?: string[]
    dependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
  }
  const runtimeDeps = Object.keys(manifest.dependencies ?? {})
  const peerDeps = Object.keys(manifest.peerDependencies ?? {})
  const publishedRoots = new Set(manifest.files ?? [])

  it('every runtime dependency is needed by the published output (no redundant bundled deps)', () => {
    // A runtime dependency is justified only if a consumer actually needs it
    // installed: either dist imports it as a real external (not inlined), or the
    // published type declarations re-export src modules that import it. Heavy
    // build-only libs that are fully inlined into dist (e.g. mermaid, katex,
    // prismjs) belong in devDependencies — listing them here forces consumers
    // (and tools like bundlephobia) to install hundreds of MB never imported.
    const justified = new Set([...collectDistExternals(), ...collectTypeSurfaceExternals()])
    const redundant = runtimeDeps.filter((dep) => !justified.has(dep))
    expect(redundant).toEqual([])
  })

  it('every external import in dist is declared as a runtime or peer dependency', () => {
    const externals = [...collectDistExternals()]
    const declared = new Set([...runtimeDeps, ...peerDeps])
    const undeclared = externals.filter((pkg) => !declared.has(pkg))
    expect(undeclared).toEqual([])
  })

  it('every external imported via the published type surface is a declared dependency', () => {
    // types/*.d.ts re-export from src/*.ts; consumers type-checking those entries
    // must resolve the external packages those src modules import. Transitive type
    // providers arrive through the declared ones, so only require that the direct
    // type-surface externals which are also npm package roots are declared.
    const declared = new Set([...runtimeDeps, ...peerDeps])
    const undeclared = [...collectTypeSurfaceExternals()].filter(
      (pkg) => !declared.has(pkg) && existsSync(resolve(repoRoot, 'node_modules', pkg, 'package.json')),
    )
    expect(undeclared).toEqual([])
  })

  it('the bare-import type entry is self-contained (drags no raw src into consumers)', () => {
    // The default `import { Blok } from '@bloklabs/core'` resolves to
    // types/index.d.ts. Its declaration closure must not re-export from `src/*.ts`,
    // or consumers with stricter flags (noUncheckedIndexedAccess) inherit type
    // errors from Blok's raw source they never wrote.
    const leaks = srcLeaksReachableFrom(resolve(typesDir, 'index.d.ts'))
    expect(leaks).toEqual([])
  })

  it('no published type declaration references a path outside the published files', () => {
    // Removing `src` from `files` while types/*.d.ts still re-export from `../src`
    // leaves dangling module references that break consumers' type resolution.
    const dangling = listDtsFiles(typesDir).flatMap((dts) =>
      danglingRefsInDeclaration(dts, publishedRoots),
    )
    expect(dangling).toEqual([])
  })
})

describe('dist weight (consumer parse cost)', () => {
  // Consumers that bundle this package (Vite/Rollup) parse EVERY reachable dist
  // module — dynamic imports included. Two things blew that cost up to the point
  // of OOMing consumer CI builds at Node's default heap:
  //   1. JSON locale data (emoji CLDR annotations, UI messages, emoji dataset)
  //      compiled into giant JS object literals — thousands of AST nodes each
  //      instead of one string literal.
  //   2. Fully unminified chunk output (~28 MB of ES modules).
  // These guards keep both root causes fixed.

  const esFiles = listJsFiles(dist).filter(
    (file) => file.endsWith('.mjs') && !file.startsWith(angularDist),
  )

  it('emits UI message locales as JSON.parse strings, not object literals', () => {
    // Each lazy locale ships as `chunks/<locale>-<hash>.mjs`. The emoji data
    // for the same locale shares that name. UI files hold values only, against
    // one shared key list, so importing that list picks the UI file.
    const codes = readdirSync(resolve(srcDir, 'components/i18n/locales'))
      .filter((name) => name.endsWith('.json') && name !== 'en.json')
      .map((name) => name.replace(/\.json$/, ''))
    const localeChunkRe = new RegExp(`^(?:${codes.join('|')})-[A-Za-z0-9_-]{8}\\.mjs$`)
    const messageFiles = esFiles.filter((file) => {
      const name = file.slice(file.lastIndexOf('/') + 1)
      return localeChunkRe.test(name) && readFileSync(file, 'utf-8').includes('./message-keys-')
    })
    expect(messageFiles.length).toBe(codes.length)
    const objectLiteralLocales = messageFiles.filter(
      (file) => !readFileSync(file, 'utf-8').includes('JSON.parse('),
    )
    expect(objectLiteralLocales).toEqual([])
  })

  it('emits the emoji grid and keyword data chunks as JSON.parse strings', () => {
    for (const prefix of ['emoji-grid-', 'emoji-keywords-']) {
      const dataChunks = chunkFiles().filter((file) => basename(file).startsWith(prefix))
      expect(dataChunks, prefix).toHaveLength(1)
      for (const file of dataChunks) {
        expect(readFileSync(file, 'utf-8')).toContain('JSON.parse(')
      }
    }
  })

  it('does not ship the raw emoji-mart set, which the two emoji data chunks replace', () => {
    expect(chunkFiles().length).toBeGreaterThan(0)
    expect(chunkFiles().filter((file) => basename(file).startsWith('native-'))).toEqual([])
  })

  it('parses markdown math without shipping a KaTeX renderer', () => {
    // Markdown import only parses math; KaTeX renders it in its own lazy chunk.
    // The parser's entity table marks the chunk it lives in.
    const parserChunks = esFiles.filter((file) => readFileSync(file, 'utf-8').includes('AElig Æ~'))
    expect(parserChunks.length).toBeGreaterThan(0)
    const withKatex = parserChunks.filter((file) =>
      readFileSync(file, 'utf-8').includes('KaTeX parse error'),
    )
    expect(withKatex).toEqual([])
  })

  // One base64 string and nothing else, like the pdf.js asset chunks: one cheap string node.
  const BASE64_DATA_CHUNK = /^var (\w+)=`[A-Za-z0-9+/\n]*={0,2}\n?`;export\{\1 as default\};?\s*$/
  // Any one template string with no `${`: CSS chunks and pdf.js decoder source are one string node too.
  const STRING_DATA_CHUNK = /^var (\w+)=`(?:[^`\\$]|\\[\s\S]|\$(?!\{))*`;export\{\1 as default\};?\s*$/

  it('tells a base64 data chunk from code', () => {
    expect(BASE64_DATA_CHUNK.test('var e=`AAEC/+Q=`;export{e as default};')).toBe(true)
    expect(BASE64_DATA_CHUNK.test('var e=`\nAAEC\n/+Q=\n`;export{e as default};')).toBe(true)
    expect(BASE64_DATA_CHUNK.test('var e=`a${b}`;export{e as default};')).toBe(false)
    expect(BASE64_DATA_CHUNK.test('var e=`AAEC`;export{e as default};function f(){}')).toBe(false)
  })

  it('tells a string-only chunk (CSS, worker source) from code', () => {
    expect(STRING_DATA_CHUNK.test('var e=`a{color:red}`;export{e as default};')).toBe(true)
    expect(STRING_DATA_CHUNK.test('var e=`a:before{content:"\\\\2022"} \\` $x`;export{e as default};')).toBe(true)
    expect(STRING_DATA_CHUNK.test('var e=`a${b}`;export{e as default};')).toBe(false)
    expect(STRING_DATA_CHUNK.test('var e=`a`;export{e as default};function f(){}')).toBe(false)
    expect(STRING_DATA_CHUNK.test('var e=`a`+f();export{e as default};')).toBe(false)
  })

  it('keeps the non-data ES code surface under the parse-cost budget', () => {
    // JSON.parse data chunks are one cheap string node each; the expensive part
    // for a consumer's bundler is real code. Unminified output put code at
    // ~12 MB; minified it lands around 7 MB. Raising the budget needs a reason.
    // 11.5 MiB: mermaid 12 adds ~1.7 MB of lazy diagram chunks (elkjs is 1.46 MB).
    // 12 MiB: database Notion parity adds ~215 KB of tool code; the budget counts lazy chunks, so splitting does not help.
    // 12.1 MiB (USER, 2026-10-18): built-in database comments add ~16 KB of code and CSS with no duplication.
    // 13.8 MiB (USER, 2026-10-19: bundle MapLibre): its lazy chunk is 1,705,067 bytes (library, worker and shared
    // module as blob sources, CSS); code went 12,633,521 -> 14,350,582 bytes.
    // 14.3 MiB (USER, 2026-10-21): Ask AI and database parity rounds; code measured 14,687,410 bytes.
    // 14.4 MiB (USER, 2026-10-27): database and Ask AI growth, no duplication; code measured 15,042,671 bytes.
    // 16 MiB (USER, 2026-11-13: bundle pdf.js): its lazy chunk is 1,884,822 bytes (library and worker source);
    // code went 14,779,303 -> 16,673,517 bytes.
    // 16.5 MiB (USER, 2026-11-14: pdf.js assets in Blok): the JS image decoders for a CSP without wasm are
    // 470,957 bytes; code measured 17,261,125. pdf.js's cmaps, fonts and wasm are base64 data chunks.
    // 15.25 MiB (USER, 2026-11-26): string-only chunks count as data. Code measured 17,549,726 before,
    // 1,793,846 of it in 8 string-only chunks (database CSS 583 KB, pdf.js decoder source 471 KB).
    // 15.75 MiB (mermaid 12.4, maplibre 6.20): code went 15,895,733 -> 16,231,736 bytes, all of it in lazy
    // chunks (grid 134 KB, layered 62 KB, elkjs +40 KB, MapLibre +50 KB); the entries' static closure shrank 544 bytes.
    const codeBytes = esFiles
      .filter((file) => {
        const code = readFileSync(file, 'utf-8')

        return !code.slice(0, 200).includes('JSON.parse(') && !STRING_DATA_CHUNK.test(code)
      })
      .reduce((sum, file) => sum + readFileSync(file).byteLength, 0)
    expect(esFiles.filter((file) => BASE64_DATA_CHUNK.test(readFileSync(file, 'utf-8'))).length).toBeGreaterThan(100)
    expect(codeBytes).toBeLessThan(16.5 * 1024 * 1024)
  })

  it('writes a long block of style rules once per file', () => {
    // The color tokens repeat under every theme and contrast query. share-repeated-rules.mjs keeps one copy.
    const repeats = esFiles.flatMap((file) => {
      const blocks = [...readFileSync(file, 'utf-8').matchAll(/\{(--blok-[^{}`]{1000,})\}/g)].map(([, block]) => block)

      return blocks.filter((block, index) => blocks.indexOf(block) !== index).map((block) => `${relative(dist, file)}: ${block.slice(0, 60)}`)
    })

    expect(repeats).toEqual([])
  })

  // Minifiers keep the newlines inside string and template literals (the SVG
  // icon strings are multi-line), so only newlines in the code itself count.
  const codeLineCount = (code: string): number => {
    const source = ts.createSourceFile('chunk.mjs', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
    let literalNewlines = 0
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
        literalNewlines += node.getText(source).split('\n').length - 1
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    return code.split('\n').length - literalNewlines
  }

  it('counts code lines without the newlines inside literals', () => {
    expect(codeLineCount('var a=`\n<svg>\n</svg>\n`,b=`x\n${a}\ny`;export{a,b};')).toBe(1)
    expect(codeLineCount('function f() {\n  return "a"\n}\n')).toBe(4)
  })

  it('emits minified chunks (no indented multi-line output)', () => {
    // Unminified lib output averages ~40-70 chars per line; minified output is a
    // handful of very long lines. Guard every substantial code chunk.
    const bloated = esFiles.filter((file) => {
      const code = readFileSync(file, 'utf-8')
      if (code.length < 100 * 1024 || code.slice(0, 200).includes('JSON.parse(')) {
        return false
      }
      // Parsing is slow, so only chunks the plain count flags get parsed.
      return code.length / code.split('\n').length < 200 && code.length / codeLineCount(code) < 200
    })
    expect(bloated).toEqual([])
  })
})

describe('Angular adapter package.json wiring', () => {
  const exportsMap = packageJson.exports as Record<string, Record<string, string> | string>
  const typesVersions = (packageJson as unknown as {
    typesVersions?: Record<string, Record<string, string[]>>
  }).typesVersions

  it('core no longer exports "./angular" (moved to the @bloklabs/angular package)', () => {
    expect(exportsMap['./angular']).toBeUndefined()
    expect(typesVersions?.['*']?.['angular']).toBeUndefined()
  })
})

describe('Angular adapter APF output', () => {
  const angularPkgPath = resolve(angularDist, 'package.json')
  const fesm = resolve(angularDist, 'fesm2022/bloklabs-angular.mjs')

  it('emits the FESM2022 bundle and flattened declarations', () => {
    expect(existsSync(fesm)).toBe(true)
    expect(existsSync(resolve(angularDist, 'index.d.ts'))).toBe(true)
  })

  it('compiles to partial-Ivy (AOT-linkable, not raw decorators)', () => {
    const code = readFileSync(fesm, 'utf-8')
    // Partial compilation emits ɵɵngDeclare* calls the consumer's linker resolves.
    expect(code).toMatch(/ɵɵngDeclareComponent/)
    expect(code).toMatch(/ɵɵngDeclareDirective/)
  })

  it('externalizes the Blok core instead of bundling it', () => {
    const code = readFileSync(fesm, 'utf-8')
    expect(code).toMatch(/from ['"]@bloklabs\/core['"]/)
    // The core editor must never be inlined into the adapter bundle.
    expect(code).not.toMatch(/class BlockManager\b/)
  })

  it('keeps the view and the locale helpers in the ./view entry', () => {
    const manifest = JSON.parse(readFileSync(angularPkgPath, 'utf-8')) as {
      exports: Record<string, { types: string; default: string }>
    }
    const view = manifest.exports['./view']

    expect(existsSync(resolve(angularDist, view.types))).toBe(true)

    const code = readFileSync(resolve(angularDist, view.default), 'utf-8')

    expect(code).toMatch(/from ['"]@bloklabs\/core\/view['"]/)
    expect(code).toMatch(/from ['"]@bloklabs\/core\/locales['"]/)
    expect(readFileSync(fesm, 'utf-8')).not.toMatch(/from ['"]@bloklabs\/core\//)
  })

  it('declares @bloklabs/core as an exact-version peer in its own manifest', () => {
    const manifest = JSON.parse(readFileSync(angularPkgPath, 'utf-8')) as {
      version: string
      peerDependencies?: Record<string, string>
    }
    expect(manifest.peerDependencies?.['@bloklabs/core']).toBe(packageJson.version)
    expect(manifest.peerDependencies?.['@angular/core']).toBeDefined()
  })
})

describe('runtime reachability of hand-copied public surfaces', () => {
  // Each of these is declared in `types/` (or `packages/react/types/`), so a
  // consumer's `tsc` accepts the import. The bundles enumerate their named
  // exports explicitly, so a missing runtime re-export is invisible until the
  // import blows up in production. Source-level tests cannot catch that gap —
  // only reading the emitted bundle can.
  // Export lists sit at the end, but CJS output may also assign `exports.X=`
  // mid-file (rolldown 1.3 inlines it next to the value).
  const exportsName = (file: string, name: string): boolean => {
    const code = readFileSync(file, 'utf-8')

    return new RegExp(`\\b(?:as\\s+)?${name}\\b`).test(code.slice(-8192)) ||
      (file.endsWith('.cjs') && new RegExp(`\\bexports\\.${name}\\s*=`).test(code))
  }

  const reactDist = resolve(dist, '../packages/react/dist')

  it.each(['tools.mjs', 'tools.cjs'])('%s exports the embed-registry helpers', (bundle) => {
    const file = resolve(dist, bundle)
    expect(exportsName(file, 'matchEmbedService')).toBe(true)
    expect(exportsName(file, 'buildEmbedUrl')).toBe(true)
  })

  it.each(['blok.mjs', 'blok.cjs', 'full.mjs', 'full.cjs'])(
    '%s exports the four block mutation-type constants',
    (bundle) => {
      const file = resolve(dist, bundle)
      for (const name of [
        'BlockAddedMutationType',
        'BlockRemovedMutationType',
        'BlockMovedMutationType',
        'BlockChangedMutationType',
      ]) {
        expect(exportsName(file, name)).toBe(true)
      }
    },
  )

  it.each(['index.mjs', 'index.cjs'])('@bloklabs/react %s exports USE_BLOK_CONFIG_KEYS', (bundle) => {
    expect(exportsName(resolve(reactDist, bundle), 'USE_BLOK_CONFIG_KEYS')).toBe(true)
  })
})

describe('lazy stylesheets stay out of the startup closure', () => {
  // src/components/utils/lazy-styles.ts loads these sheets with import(). A static
  // import would put them back into every consumer's startup bundle.
  const staticClosure = (entry: string): string[] => {
    const seen = new Set<string>()
    const queue = [entry]

    while (queue.length > 0) {
      const file = queue.pop()
      if (file === undefined || seen.has(file)) continue
      seen.add(file)
      const [imports] = parseModule(readFileSync(file, 'utf-8'))
      // d === -1 marks a static import; dynamic import() has d >= 0.
      const statics = imports.filter((record) => record.d === -1 && record.n?.startsWith('.') === true)
      queue.push(...statics.map((record) => resolve(dirname(file), record.n ?? '')))
    }

    return [...seen]
  }

  const LAZY_FINGERPRINTS = {
    fonts: '@font-face{font-family:JetBrains Mono',
    database: '[data-blok-database-wrapper]{color:',
    'block-preview': '.blok-toolbox-preview{',
    'preview-motion': '@keyframes blok-preview-text-caret{',
    editing: '[data-emoji-picker-body]::-webkit-scrollbar{',
    'phone-sheet': '[data-blok-popover-sheet][data-blok-popover-sheet-pulled]>[data-blok-popover-container]{',
    presence: '[data-blok-presence-caret]{',
    media: '.blok-darkroom{--blok-darkroom-stroke:',
    askai: '[data-blok-assistant],[data-blok-assistant][data-blok-top-layer][popover]{',
  }
  // The later parts of the media and editing sheets each replace their own marker (see lazy-styles.ts).
  const SHEET_PARTS = ['editing-2', 'editing-3', 'media-2', 'media-3', 'media-4', 'media-5']

  for (const entry of ['blok.mjs', 'full.mjs']) {
    it(`${entry} reaches no lazy sheet through static imports`, async () => {
      await initLexer()
      const closure = staticClosure(resolve(dist, entry))
      for (const [name, fingerprint] of Object.entries(LAZY_FINGERPRINTS)) {
        const holders = closure.filter((file) => readFileSync(file, 'utf-8').includes(fingerprint))
        expect(holders, name).toEqual([])
      }
    })
  }

  // The main sheet is cut into <style> elements at its marker rules. A marker
  // inside @media or @layer would cut that block in two.
  // A late sheet is cut at its own part markers in the same way.
  const cssIn = (code: string): string => {
    // share-repeated-rules.mjs joins the sheet from strings and the blocks they share.
    const [joined] = /^[^`]*(?:`\+[\w$]+\+`[^`]*)*/.exec(code.slice(code.indexOf('/*! tailwindcss'))) ?? ['']
    const blocks = new Map([...code.matchAll(/([\w$]+)=`(--blok-[^`]{1000,})`/g)].map(([, name, block]) => [name, block]))

    return joined.replace(/`\+([\w$]+)\+`/g, (_, name: string) => blocks.get(name) ?? '')
  }
  const sheetWith = (text: string): string => {
    const code = chunkFiles().map((file) => readFileSync(file, 'utf-8')).find((one) => one.includes('/*! tailwindcss') && one.includes(text))

    expect(code, `no chunk holds ${text}`).toBeDefined()

    return cssIn(code ?? '')
  }
  const markersOf = (css: string): Array<{ name: string; topLevel: boolean }> => {
    const markers: Array<{ name: string; topLevel: boolean }> = []

    postcss.parse(css).walkRules((rule) => {
      const match = /^\[data-blok-sheet=([a-z0-9-]+)\]$/.exec(rule.selector)
      if (match !== null) markers.push({ name: match[1], topLevel: rule.parent?.type === 'root' })
    })

    return markers
  }

  it('keeps every lazy sheet marker a top-level rule of the built main sheet', () => {
    const markers = markersOf(sheetWith('[data-blok-sheet=fonts]'))
    expect(markers.map((marker) => marker.name).sort()).toEqual([...Object.keys(LAZY_FINGERPRINTS), ...SHEET_PARTS].sort())
    expect(markers.filter((marker) => !marker.topLevel)).toEqual([])
  })

  // Tailwind reads more than src, so a class the code has dropped can come back from another file.
  it('holds no has-* class that watches aria-expanded: WebKit walks the whole page for one', () => {
    const classes: string[] = []
    postcss.parse(sheetWith('[data-blok-sheet=fonts]')).walkRules(/:has\([^{]*has-/, (rule) => {
      classes.push(...rule.selectors)
    })
    expect(classes.length).toBeGreaterThan(0)
    expect(classes.filter((selector) => selector.includes('aria-expanded'))).toEqual([])
  })

  // These come in after the blocks (AFTER_BLOCKS in lazy-styles.ts).
  // The compiler can add each of these at-rules by itself, and the browser then restyles every block.
  it('builds the preview sheets without what restyles every block', () => {
    const card = postcss.parse(sheetWith(LAZY_FINGERPRINTS['block-preview']))
    const atRules = new Set<string>()
    const selectors: string[] = []
    const unreadable: string[] = []
    card.walkAtRules((rule) => {
      atRules.add(rule.name)
      // lazy-styles.ts takes the rules out of an @supports only when it holds nothing but plain rules.
      if (rule.name === 'supports' && rule.nodes?.some((node) => node.type !== 'rule' || node.nodes.some((child) => child.type !== 'decl')) !== false) unreadable.push(rule.params)
    })
    card.walkRules((rule) => {
      selectors.push(...rule.selectors)
    })
    expect(selectors.length).toBeGreaterThan(500)
    expect(selectors.filter((selector) => !selector.startsWith('.blok-toolbox-preview'))).toEqual([])
    expect([...atRules].filter((name) => name !== 'media' && name !== 'supports')).toEqual([])
    expect(unreadable).toEqual([])
    const motion = postcss.parse(sheetWith(LAZY_FINGERPRINTS['preview-motion'])).nodes.filter((node) => node.type !== 'comment')
    expect(motion.filter((node) => node.type !== 'atrule' || node.name !== 'keyframes')).toEqual([])
  })

  it.each(['media', 'editing'] as const)('keeps every part marker a top-level rule of the built %s sheet', (sheet) => {
    const parts = SHEET_PARTS.filter((name) => name.startsWith(`${sheet}-`))

    expect(parts.length).toBeGreaterThan(0)
    expect(markersOf(sheetWith(LAZY_FINGERPRINTS[sheet]))).toEqual(parts.map((name) => ({ name, topLevel: true })))
  })

  // A sheet with an @layer that lands between two others makes Chrome lay out the whole page.
  it.each(Object.entries(LAZY_FINGERPRINTS))('the built %s sheet names no layer', (_name, fingerprint) => {
    expect(sheetWith(fingerprint).match(/@layer[^{;]*/g) ?? []).toEqual([])
  })

  it('the built main sheet names the properties layer first, with the values of the late sheets in it', () => {
    const root = postcss.parse(sheetWith('[data-blok-sheet=fonts]'))
    const layers: string[] = []
    const fallbacks = new Set<string>()

    root.walkAtRules('layer', (rule) => {
      layers.push(rule.params)
      if (rule.params === 'properties') rule.walkDecls((declaration) => void fallbacks.add(declaration.prop))
    })

    expect(layers[0]).toBe('properties')
    expect([
      '--blok-image-mend-angle', '--_blok-image-mend-surface', '--_blok-embed-window-tone', '--_blok-database-header-tint',
      '--blok-database-frozen-shadow-on', '--_blok-database-landed-tint', '--blok-preview-video-second', '--blok-assistant-aura-angle',
      '--emoji-stage-wash', '--_blok-link-fade-top', '--_blok-link-fade-bottom',
    ].filter((name) => !fallbacks.has(name))).toEqual([])
  })

  it('ships each lazy sheet in a chunk that Tailwind compiled', () => {
    const chunks = chunkFiles()
    for (const [name, fingerprint] of Object.entries(LAZY_FINGERPRINTS)) {
      const holders = chunks.filter((file) => readFileSync(file, 'utf-8').includes(fingerprint))
      expect(holders, name).toHaveLength(1)
      expect(readFileSync(holders[0], 'utf-8').includes('/*! tailwindcss'), name).toBe(true)
    }
  })
})

describe('dev-only NODE_ENV gates', () => {
  // The define makes NODE_ENV "production", so a gate that throws only in
  // test or development is dead code; a `typeof process` guard kept it alive.
  it('leave no `typeof process` NODE_ENV check in the production chunks', () => {
    const gate = /typeof process\s*(?:<|!==?)\s*[`'"]u(?:ndefined)?[`'"]\s*\?\s*[`'"]production[`'"]/
    const hits = chunkFiles().filter((file) => gate.test(readFileSync(file, 'utf-8'))).map((file) => basename(file))
    expect(chunkFiles().length).toBeGreaterThan(100)
    expect(hits).toEqual([])
  })
})

describe('the database template builder loads when a template is picked', () => {
  const staticClosure = (entry: string): string[] => {
    const seen = new Set<string>()
    const queue = [entry]

    while (queue.length > 0) {
      const file = queue.pop()
      if (file === undefined || seen.has(file)) continue
      seen.add(file)
      const [imports] = parseModule(readFileSync(file, 'utf-8'))
      // d === -1 marks a static import; dynamic import() has d >= 0.
      const statics = imports.filter((record) => record.d === -1 && record.n?.startsWith('.') === true)
      queue.push(...statics.map((record) => resolve(dirname(file), record.n ?? '')))
    }

    return [...seen]
  }
  // A sample row title only buildStarter reads, as code (a quoted key not followed by `:`).
  const BUILDER_FINGERPRINT = /[`'"]tools\.database\.starterTaskRow1Description[`'"](?!\s*:)/

  it.each(['tools.mjs', 'tool-entries/tool-database.mjs'])('%s reaches no template builder through static imports', async (entry) => {
    await initLexer()
    const closure = staticClosure(resolve(dist, entry))
    expect(closure.length).toBeGreaterThan(1)
    expect(closure.filter((file) => BUILDER_FINGERPRINT.test(readFileSync(file, 'utf-8'))).map((file) => basename(file))).toEqual([])
    // The lazy message key list names the key too; it is data, not the builder.
    const holders = chunkFiles().filter((file) => !basename(file).startsWith('message-keys-') && BUILDER_FINGERPRINT.test(readFileSync(file, 'utf-8')))
    expect(holders).toHaveLength(1)
  })

  it('the builder imports nothing from the Database tool chunk', async () => {
    // esbuild treats an import() target as an entry. A builder that uses the
    // Database chunk makes that chunk live, and a Paragraph-only consumer then
    // loads it at startup.
    await initLexer()
    const builder = chunkFiles().find((file) => basename(file).startsWith('database-starter-build-'))
    expect(builder).toBeDefined()
    const [imports] = parseModule(readFileSync(builder ?? '', 'utf-8'))
    const databaseTool = imports
      .filter((record) => record.n?.startsWith('.') === true)
      .map((record) => resolve(dirname(builder ?? ''), record.n ?? ''))
      .filter((file) => readFileSync(file, 'utf-8').includes('data-blok-database-layout-pool'))
    expect(databaseTool.map((file) => basename(file))).toEqual([])
  })
})

describe('a consumer that imports one tool gets only that tool (tree shaking)', () => {
  // A static class field compiles (es2017) to `Tool.x = …` after the class.
  // Consumer bundlers keep that assignment as a side effect, and with it every
  // tool class in the chunk. Tools declare such statics as accessors instead.
  // An app entry: Vite drops an entry's own exports, so the import must be used.
  const ENTRY = `import { Paragraph } from ${JSON.stringify(resolve(dist, 'tools.mjs'))}; console.log(Paragraph)`

  const UNUSED_TOOL_FINGERPRINTS: Record<string, string> = {
    DatabaseTool: 'data-blok-database-layout-pool',
    ImageTool: 'image-fullscreen',
    VideoTool: 'video-copy-url-at-time',
    AudioTool: 'audio-cover-remove',
    // The toggle heading toolbox entries' name prefix.
    Header: 'toggle-header-',
  }

  // Paragraph's own placeholder attribute; proves the bundle is not empty.
  const PARAGRAPH_FINGERPRINT = 'data-blok-placeholder-active'

  /** Static import closure of a rolldown output: every chunk the entry loads at once. */
  // Vite 8 bundles with rolldown; rolldown itself is not a declared dependency.
  const bundleWithVite = async (): Promise<string> => {
    const { build } = await import('vite')
    const result = await build({
      configFile: false,
      root: repoRoot,
      logLevel: 'silent',
      plugins: [{
        name: 'consumer-entry',
        resolveId: (id: string) => (id === 'consumer-entry' ? id : null),
        load: (id: string) => (id === 'consumer-entry' ? ENTRY : null),
      }],
      build: { write: false, minify: true, copyPublicDir: false, rollupOptions: { input: 'consumer-entry' } },
    })
    const output = (Array.isArray(result) ? result : [result]).flatMap((item) => ('output' in item ? item.output : []))
    const chunks = new Map(output.flatMap((item) => (item.type === 'chunk' ? [[item.fileName, item] as const] : [])))
    const seen = new Set<string>()
    const visit = (fileName: string): void => {
      const chunk = chunks.get(fileName)
      if (chunk === undefined || seen.has(fileName)) {
        return
      }
      seen.add(fileName)
      chunk.imports.forEach(visit)
    }
    output.forEach((item) => item.type === 'chunk' && item.isEntry && visit(item.fileName))
    return [...seen].map((fileName) => chunks.get(fileName)?.code ?? '').join('\n')
  }

  // esbuild runs in its own process: under jsdom its TextEncoder check fails.
  // Without splitting, esbuild would inline every `import()` target too.
  const ESBUILD_SCRIPT = `
    import { build } from 'esbuild'
    import { resolve } from 'node:path'
    const root = process.cwd()
    const result = await build({
      stdin: { contents: ${JSON.stringify(ENTRY)}, resolveDir: root, loader: 'js' },
      absWorkingDir: root,
      bundle: true,
      splitting: true,
      outdir: resolve(root, 'esbuild-consumer'),
      metafile: true,
      format: 'esm',
      minify: true,
      write: false,
      logLevel: 'silent',
      platform: 'browser',
    })
    const files = new Map(result.outputFiles.map((file) => [file.path, file.text]))
    const outputs = result.metafile.outputs
    const seen = new Set()
    const visit = (file) => {
      if (seen.has(file)) return
      seen.add(file)
      outputs[file].imports.filter((item) => item.kind === 'import-statement' && !item.external).forEach((item) => visit(item.path))
    }
    Object.entries(outputs).filter(([, output]) => output.entryPoint === '<stdin>').forEach(([file]) => visit(file))
    process.stdout.write([...seen].map((file) => files.get(resolve(root, file))).join('\\n'))
  `

  const bundleWithEsbuild = async (): Promise<string> =>
    execFileSync(process.execPath, ['--input-type=module', '-e', ESBUILD_SCRIPT], {
      cwd: repoRoot,
      encoding: 'utf-8',
      maxBuffer: 256 * 1024 * 1024,
    })

  // Measured 45,149 (rolldown) and 37,561 (esbuild) bytes with one lib entry
  // per tool (vite.config.mjs toolEntries). esbuild also keeps ~2.3 KB of the icons-shared file.
  // esbuild adds every chunk that tools.mjs imports and that an import() chunk
  // imports too. So code loaded on demand must not import from a tool's chunk.
  // A tool that imports src/blok (even with import()) keeps the whole core here: ~2.5 MB more.
  it.each([
    ['vite (rolldown)', bundleWithVite, 55_000],
    ['esbuild', bundleWithEsbuild, 36_000],
  ])('%s drops the tools a Paragraph-only import never uses', async (_name, bundleConsumer, ceiling) => {
    const code = await bundleConsumer()
    const kept = Object.entries(UNUSED_TOOL_FINGERPRINTS).filter(([, print]) => code.includes(print)).map(([tool]) => tool)
    expect(kept).toEqual([])
    expect(code.includes(PARAGRAPH_FINGERPRINT)).toBe(true)
    expect(Buffer.byteLength(code)).toBeLessThan(ceiling)
  }, 60_000)
})
