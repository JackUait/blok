// Grafts the version picker onto a checkout of an old release tag, so its docs
// can be built as an archived snapshot.
// A 3.0 tag gets a pinned docs app with the blocks design instead, read from the
// tag checkout's git history, so that checkout needs full history. Docs before
// 3.0 keep the design, logo and Russian docs they shipped with.
// Usage: node apply-versioning-overlay.mjs --tag-docs <dir> --source-docs <dir>
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

// The commit the live 3.0 docs were built from.
const PUBLISHED_BLOCKS_DOCS = '9caaf4457a0dd0f8d4d5fd82fe0c6aeabba99588';
// The last commit on main with the blocks design. Its pages cover what was added after 3.0.2.
const LAST_BLOCKS_DOCS = '604a07e369f9fc77d82d21fa894adb7caeede447';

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

/** The commit whose docs app a 3.0 release shows; null for every other version. */
export const blocksDocsCommit = (tagVersion) => {
  const patch = /^v?3\.0\.(\d+)/.exec(tagVersion ?? '')?.[1];
  if (patch === undefined) return null;
  return Number(patch) <= 2 ? PUBLISHED_BLOCKS_DOCS : LAST_BLOCKS_DOCS;
};

/** 3.1 and later ship the version picker and their own design. */
const shipsOwnDocs = (tagVersion) => {
  const parts = /^v?(\d+)\.(\d+)\./.exec(tagVersion ?? '');
  if (!parts) return false;
  const [major, minor] = parts.slice(1).map(Number);
  return major > 3 || (major === 3 && minor > 0);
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
  if (shipsOwnDocs(tagVersion)) return;
  if (blocksDocsCommit(tagVersion)) {
    if (!blocksDocsDir) throw new Error(`${tagVersion} needs the blocks docs.`);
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

const extractDocs = (repoDir, commit, into) => {
  const archive = join(into, 'docs.tar');
  execFileSync('git', ['-C', repoDir, 'archive', '--output', archive, commit, 'docs'], { stdio: 'inherit' });
  execFileSync('tar', ['-xf', archive, '-C', into], { stdio: 'inherit' });
  return join(into, 'docs');
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      'tag-docs': { type: 'string' },
      'source-docs': { type: 'string' },
    },
  });
  if (!values['tag-docs'] || !values['source-docs']) {
    console.error('Usage: apply-versioning-overlay.mjs --tag-docs <dir> --source-docs <dir>');
    process.exit(1);
  }
  const tagDocsDir = resolve(values['tag-docs']);
  // The tag's own package.json says which release it is.
  const tagVersion = JSON.parse(readFileSync(join(tagDocsDir, '..', 'package.json'), 'utf8')).version;
  const commit = blocksDocsCommit(tagVersion);
  const tempDir = mkdtempSync(join(tmpdir(), 'blocks-docs-'));
  try {
    applyOverlay({
      tagDocsDir,
      sourceDocsDir: resolve(values['source-docs']),
      blocksDocsDir: commit ? extractDocs(join(tagDocsDir, '..'), commit, tempDir) : undefined,
      tagVersion,
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
  console.log(`versioning overlay applied to ${resolve(values['tag-docs'])}`);
}
