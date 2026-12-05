// Grafts the version picker onto a checkout of an old release tag, so its docs
// can be built as an archived snapshot.
// From 3.0.0 on it also grafts the Blok logo; older docs keep the logo they shipped with.
// Usage: node apply-versioning-overlay.mjs --tag-docs <dir> --source-docs <dir>
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

// The first release whose docs show the Blok logo.
const LOGO_SINCE = [3, 0, 0];

// `replace` swaps the anchor out. Must stay in step with the current Nav and Footer (overlay.test.ts checks).
const LOGO_PATCHES = [
  {
    file: 'src/components/layout/Nav.tsx',
    anchor: 'import { Logo } from "../common/Logo";',
    replace: ['import { BlokLogo } from "../../brand/BlokLogo";'],
  },
  {
    file: 'src/components/layout/Nav.tsx',
    anchor: 'className="nav-brand flex shrink-0 items-center gap-1.5 font-display text-xl font-extrabold tracking-tight"',
    replace: ['className="nav-brand flex shrink-0 items-center"'],
  },
  {
    file: 'src/components/layout/Nav.tsx',
    anchor: [
      '            <Logo size={42} className="nav-brand-mascot" />',
      '            {/* `h-7 w-auto` alone leaves the width unknown until the PNG header',
      '                arrives; the intrinsic size lets the browser reserve it up front. */}',
      '            <img',
      '              src="/logo-wordmark.png"',
      '              alt=""',
      '              width={154}',
      '              height={72}',
      '              className="nav-brand-wordmark h-7 w-auto"',
      '              data-blok-testid="nav-wordmark"',
      '            />',
    ].join('\n'),
    replace: ['            <BlokLogo />'],
  },
  {
    file: 'src/components/layout/Footer.tsx',
    anchor: 'import { Typo } from "../common/Typo";',
    after: ['import { BlokLogo } from "../../brand/BlokLogo";'],
  },
  {
    file: 'src/components/layout/Footer.tsx',
    anchor: [
      '            <div className="flex items-center gap-2.5">',
      '              {/* loading="lazy" is what keeps this out of the head: React\'s server',
      '                  renderer preloads every eager <img> it renders, and this one is a',
      '                  36px badge below the fold on all 151 pages. */}',
      '              <img',
      '                src="/mascot.png"',
      '                alt={t("footer.mascotAlt")}',
      '                width={108}',
      '                height={103}',
      '                loading="lazy"',
      '                decoding="async"',
      '                className="size-9 object-contain"',
      '              />',
      '              <span className="font-display text-xl font-extrabold tracking-tight">Blok</span>',
      '            </div>',
    ].join('\n'),
    replace: ['            <BlokLogo />'],
  },
];

// The new pictures live in public/brand/. Old versions load the root's pictures under
// the old names, so a 3.0.0 build must point at /brand/ and never overwrite the root ones.
// Must stay in step with the current root.tsx, Features.tsx and route-metadata.ts (overlay.test.ts checks).
const ROOT_ICONS = [
  "favicon.ico",
  "favicon-16x16.png",
  "favicon-32x32.png",
  "favicon-48x48.png",
  "favicon-64x64.png",
  "favicon-128x128.png",
  "favicon-256x256.png",
  "favicon.svg",
  "android-chrome-192x192.png",
  "site.webmanifest",
];

const BRAND_PATCHES = [
  {
    file: 'src/root.tsx',
    anchor: "import siteManifest from '../public/site.webmanifest?raw';",
    replace: ["import siteManifest from '../public/brand/site.webmanifest?raw';"],
  },
  {
    file: 'src/root.tsx',
    anchor: "  { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' },",
    replace: [
      "  // Under /brand/: archived docs load the root's old icons under the old names.",
      "  { rel: 'icon', type: 'image/x-icon', href: '/brand/favicon.ico' },",
    ],
  },
  ...ROOT_ICONS.slice(1).map((name) => ({
    file: 'src/root.tsx',
    anchor: `href: '/${name}' }`,
    replace: [`href: '/brand/${name}' }`],
  })),
  {
    file: 'src/components/home/Features.tsx',
    anchor: 'src="/logo-no-sign.png"',
    replace: ['src="/brand/blok.png"'],
  },
  {
    file: 'src/seo/route-metadata.ts',
    anchor: 'export const OG_IMAGE = `${SITE_URL}/og-default.png`;',
    replace: ['export const OG_IMAGE = `${SITE_URL}/brand/og.png`;'],
  },
];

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

/** True for 3.0.0 and later. No version means an older caller: no logo. */
export const hasBlokLogo = (tagVersion) => {
  const parts = /^v?(\d+)\.(\d+)\.(\d+)/.exec(tagVersion ?? '');
  if (!parts) return false;
  const step = LOGO_SINCE.map((since, index) => Number(parts[index + 1]) - since).find((diff) => diff !== 0);
  return step === undefined || step > 0;
};

export const applyOverlay = ({ tagDocsDir, sourceDocsDir, tagVersion }) => {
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
  if (!hasBlokLogo(tagVersion)) {
    return;
  }
  cpSync(join(sourceDocsDir, 'src', 'brand'), join(tagDocsDir, 'src', 'brand'), { recursive: true, filter: sourceOnly });
  for (const patch of LOGO_PATCHES) {
    applyPatch(tagDocsDir, patch);
  }
  cpSync(join(sourceDocsDir, 'public', 'brand'), join(tagDocsDir, 'public', 'brand'), { recursive: true });
  for (const patch of BRAND_PATCHES) {
    applyPatch(tagDocsDir, patch);
  }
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
  applyOverlay({ tagDocsDir, sourceDocsDir: resolve(values['source-docs']), tagVersion });
  console.log(`versioning overlay applied to ${resolve(values['tag-docs'])}`);
}
