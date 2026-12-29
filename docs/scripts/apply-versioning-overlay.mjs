// Grafts the version picker onto a checkout of an old release tag, so its docs
// can be built as an archived snapshot.
// A 3.0 tag cut before the blocks design gets the docs app frozen at
// BLOCKS_DOCS_COMMIT instead; older docs keep the design, logo and Russian docs
// they shipped with.
// Usage: node apply-versioning-overlay.mjs --tag-docs <dir> --source-docs <dir> [--blocks-docs <dir>]
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// Must stay in step with the same lines in the current docs (overlay.test.ts checks).
const PATCHES = [
  {
    file: 'react-router.config.ts',
    anchor: '  ssr: false,',
    after: [
      '  // `/v/1.14/` for an archived minor, `/next/` for main. Assets and links follow it.',
      "  basename: process.env.DOCS_BASE || '/',",
    ],
  },
  {
    file: 'vite.config.ts',
    anchor: 'export default defineConfig({',
    after: [
      '  // Must match react-router.config.ts `basename`, or assets 404 under a subpath.',
      "  base: process.env.DOCS_BASE || '/',",
    ],
  },
  {
    file: 'src/components/layout/Nav.tsx',
    anchor: 'import { LanguageSelector } from "../common/LanguageSelector";',
    after: [
      'import { VersionPicker } from "../../versioning/VersionPicker";',
      'import { VersionBanner } from "../../versioning/VersionBanner";',
    ],
  },
  {
    file: 'src/components/layout/Nav.tsx',
    anchor: '        data-blok-testid="nav"\n      >',
    after: ['        <VersionBanner />'],
  },
  {
    file: 'src/components/layout/Nav.tsx',
    anchor: '            <LanguageSelector />',
    before: ['            <VersionPicker />'],
  },
  {
    file: 'src/vite-env.d.ts',
    anchor: '  readonly VITE_APP_TITLE: string;',
    after: ['  readonly VITE_DOCS_VERSION?: string;'],
  },
];

// The first release whose docs show the blocks design (and the Blok logo, without the Russian docs).
const DESIGN_SINCE = [3, 0, 0];

// The commit the live 3.0 docs were built from. Newer docs apps have a newer look and
// newer copy, and 3.0 must keep its own. docs-backfill.yml checks out this same commit.
export const BLOCKS_DOCS_COMMIT = '9caaf4457a0dd0f8d4d5fd82fe0c6aeabba99588';

// Present only in docs built with the blocks design.
const DESIGN_MARKER = join('src', 'components', 'home', 'blocks');

// The tag's own install and build output, kept when its docs app is swapped.
const LOCAL_ENTRIES = new Set(['node_modules', 'dist', '.react-router', 'coverage', 'test-results']);

const SCRIPTS = ['docs-versions.mjs', 'build-snapshot.mjs', 'audit-build-output.mjs', 'build-audit.mjs'];

const applyPatch = (tagDocsDir, { file, anchor, before = [], after = [], replace }) => {
  const path = join(tagDocsDir, file);
  const text = readFileSync(path, 'utf8');
  const patched = (replace ?? [...before, anchor, ...after]).join('\n');
  // Already grafted: a second run must be a no-op.
  if (text.split(patched).length === 2 && (!replace || !text.includes(anchor))) {
    return;
  }
  if (text.split(anchor).length !== 2) {
    throw new Error(`Overlay anchor not found in ${path}: ${anchor}`);
  }
  writeFileSync(path, text.replace(anchor, () => patched));
};

// Tests and their fixtures stay behind: the tag's tsc and vitest would pick them up.
const sourceOnly = (source) => !/\.test\.[^/]+$/.test(source) && !/[\\/]__fixtures__([\\/]|$)/.test(source);

/** True for 3.0.0 and later. No version means an older caller: old design. */
export const hasBlocksDesign = (tagVersion) => {
  const parts = /^v?(\d+)\.(\d+)\.(\d+)/.exec(tagVersion ?? '');
  if (!parts) return false;
  const step = DESIGN_SINCE.map((since, index) => Number(parts[index + 1]) - since).find((diff) => diff !== 0);
  return step === undefined || step > 0;
};

// The whole app, not a patch: the design touches hundreds of files and deletes some.
const swapInBlocksDocs = (tagDocsDir, blocksDocsDir) => {
  for (const entry of readdirSync(tagDocsDir)) {
    if (!LOCAL_ENTRIES.has(entry)) rmSync(join(tagDocsDir, entry), { recursive: true, force: true });
  }
  for (const entry of readdirSync(blocksDocsDir)) {
    if (!LOCAL_ENTRIES.has(entry)) cpSync(join(blocksDocsDir, entry), join(tagDocsDir, entry), { recursive: true });
  }
};

export const applyOverlay = ({ tagDocsDir, sourceDocsDir, blocksDocsDir, tagVersion }) => {
  if (hasBlocksDesign(tagVersion)) {
    // A tag with the design already ships the version picker and the scripts.
    if (existsSync(join(tagDocsDir, DESIGN_MARKER))) return;
    if (!blocksDocsDir) {
      throw new Error(`${tagVersion} needs --blocks-docs: the docs app at commit ${BLOCKS_DOCS_COMMIT}.`);
    }
    swapInBlocksDocs(tagDocsDir, blocksDocsDir);
    return;
  }
  cpSync(join(sourceDocsDir, 'src', 'versioning'), join(tagDocsDir, 'src', 'versioning'), {
    recursive: true,
    filter: sourceOnly,
  });
  mkdirSync(join(tagDocsDir, 'scripts'), { recursive: true });
  for (const script of SCRIPTS) {
    cpSync(join(sourceDocsDir, 'scripts', script), join(tagDocsDir, 'scripts', script));
  }
  for (const patch of PATCHES) {
    applyPatch(tagDocsDir, patch);
  }
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      'tag-docs': { type: 'string' },
      'source-docs': { type: 'string' },
      'blocks-docs': { type: 'string' },
    },
  });
  if (!values['tag-docs'] || !values['source-docs']) {
    console.error('Usage: apply-versioning-overlay.mjs --tag-docs <dir> --source-docs <dir> [--blocks-docs <dir>]');
    process.exit(1);
  }
  const tagDocsDir = resolve(values['tag-docs']);
  // The tag's own package.json says which release it is.
  const tagVersion = JSON.parse(readFileSync(join(tagDocsDir, '..', 'package.json'), 'utf8')).version;
  applyOverlay({
    tagDocsDir,
    sourceDocsDir: resolve(values['source-docs']),
    blocksDocsDir: values['blocks-docs'] && resolve(values['blocks-docs']),
    tagVersion,
  });
  console.log(`versioning overlay applied to ${resolve(values['tag-docs'])}`);
}
