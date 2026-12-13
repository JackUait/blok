// The module lives in docs/scripts/ (a build step), but vitest only collects src/**.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyOverlay } from '../../scripts/apply-versioning-overlay.mjs';

const FILES = ['react-router.config.ts', 'vite.config.ts', 'src/components/layout/Nav.tsx', 'src/vite-env.d.ts'];
// jsdom swaps the global URL class, which node's fileURLToPath rejects.
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const sourceDocsDir = join(repoRoot, 'docs');

// Verbatim copies of the tags' files (`git show <tag>:docs/<path>`), so CI's tagless checkout works.
// The `.fixture` suffix keeps docs tsc and vitest from treating them as source.
const fixturesDir = join(sourceDocsDir, 'src', 'versioning', '__fixtures__');

const LOGO_FILES = [...FILES, 'src/components/layout/Footer.tsx'];
const RUSSIAN_FILES = ['src/routes.ts', 'src/seo/locales.ts', 'src/components/common/LanguageSelector.tsx', 'src/contexts/I18nContext.tsx'];
const BRAND_FILES = [
  ...LOGO_FILES,
  'src/root.tsx',
  'src/components/home/Features.tsx',
  'src/seo/route-metadata.ts',
  ...RUSSIAN_FILES,
];

const checkoutTag = (tag: string, into: string, files: string[] = FILES): void => {
  for (const file of files) {
    const name = file.split('/').pop() ?? file;
    mkdirSync(join(into, file, '..'), { recursive: true });
    copyFileSync(join(fixturesDir, tag, `${name}.fixture`), join(into, file));
  }
};

const read = (dir: string, file: string): string => readFileSync(join(dir, file), 'utf8');
const count = (text: string, needle: string): number => text.split(needle).length - 1;

describe('applyOverlay', () => {
  let dir: string;

  beforeEach(() => {
    vi.clearAllMocks();
    dir = mkdtempSync(join(tmpdir(), 'docs-overlay-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it('grafts the picker onto v1.7.0 once', () => {
    checkoutTag('v1.7.0', dir);
    applyOverlay({ tagDocsDir: dir, sourceDocsDir });

    const nav = read(dir, 'src/components/layout/Nav.tsx');
    expect(nav.match(/<VersionPicker \/>/g)).toHaveLength(1);
    expect(nav.match(/<VersionBanner \/>/g)).toHaveLength(1);
    expect(count(nav, 'import { VersionPicker } from "../../versioning/VersionPicker";')).toBe(1);
    expect(count(nav, 'import { VersionBanner } from "../../versioning/VersionBanner";')).toBe(1);
    expect(nav).toContain('            <VersionPicker />\n            <LanguageSelector />');
    expect(nav).toContain('        data-blok-testid="nav"\n      >\n        <VersionBanner />');

    const routerConfig = read(dir, 'react-router.config.ts');
    expect(count(routerConfig, "basename: process.env.DOCS_BASE || '/'")).toBe(1);
    expect(count(read(dir, 'vite.config.ts'), "base: process.env.DOCS_BASE || '/'")).toBe(1);
    expect(count(read(dir, 'src/vite-env.d.ts'), 'readonly VITE_DOCS_VERSION?: string;')).toBe(1);

    expect(existsSync(join(dir, 'src/versioning/VersionPicker.tsx'))).toBe(true);
    expect(existsSync(join(dir, 'src/versioning/VersionPicker.test.tsx'))).toBe(false);
    expect(existsSync(join(dir, 'scripts/docs-versions.mjs'))).toBe(true);
    expect(existsSync(join(dir, 'scripts/build-snapshot.mjs'))).toBe(true);
    // docs-backfill.yml audits the tag's root build with the tag's own manifest.
    expect(existsSync(join(dir, 'scripts/audit-build-output.mjs'))).toBe(true);
    expect(existsSync(join(dir, 'scripts/build-audit.mjs'))).toBe(true);
    expect(existsSync(join(dir, 'src/versioning/__fixtures__'))).toBe(false);

    const before = FILES.map((file) => read(dir, file));
    applyOverlay({ tagDocsDir: dir, sourceDocsDir });
    expect(FILES.map((file) => read(dir, file))).toEqual(before);
  });

  it('writes the same config lines as the current docs', () => {
    checkoutTag('v1.7.0', dir);
    applyOverlay({ tagDocsDir: dir, sourceDocsDir });

    for (const file of ['react-router.config.ts', 'vite.config.ts', 'src/vite-env.d.ts']) {
      const current = read(sourceDocsDir, file);
      const patched = read(dir, file);
      const grafted = patched.split('\n').filter((l) => /DOCS_BASE|DOCS_VERSION|assets 404|archived minor/.test(l));
      expect(grafted.length).toBeGreaterThan(0);
      for (const line of grafted) {
        expect(current).toContain(line);
      }
    }
  });

  it('inserts the same Nav lines as the current docs', () => {
    checkoutTag('v1.7.0', dir);
    applyOverlay({ tagDocsDir: dir, sourceDocsDir });

    const current = read(sourceDocsDir, 'src/components/layout/Nav.tsx');
    const grafted = read(dir, 'src/components/layout/Nav.tsx')
      .split('\n')
      .filter((l) => /VersionPicker|VersionBanner/.test(l));
    expect(grafted).toHaveLength(4);
    for (const line of grafted) {
      expect(current.split('\n')).toContain(line);
    }
  });

  it('throws with the file name when an anchor is missing', () => {
    checkoutTag('v1.7.0', dir);
    writeFileSync(join(dir, 'src/components/layout/Nav.tsx'), '');
    expect(() => applyOverlay({ tagDocsDir: dir, sourceDocsDir })).toThrow(/Overlay anchor not found in .*Nav\.tsx/);
  });

  describe('the Blok logo, from 3.0.0 on', () => {
    it('gives 3.0.0 the logo in the header and the footer, once', () => {
      checkoutTag('v3.0.0', dir, BRAND_FILES);
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.0' });

      const nav = read(dir, 'src/components/layout/Nav.tsx');
      expect(count(nav, '<BlokLogo />')).toBe(1);
      expect(count(nav, 'import { BlokLogo } from "../../brand/BlokLogo";')).toBe(1);
      expect(nav).not.toContain('logo-wordmark.png');
      expect(nav).not.toContain('<Logo ');
      expect(nav).not.toContain('"../common/Logo"');

      const footer = read(dir, 'src/components/layout/Footer.tsx');
      expect(count(footer, '<BlokLogo />')).toBe(1);
      expect(count(footer, 'import { BlokLogo } from "../../brand/BlokLogo";')).toBe(1);
      expect(footer).not.toContain('mascot.png');

      for (const file of ['BlokLogo.tsx', 'BlokLogo.css', 'stage.ts', 'logo-geometry.ts', 'letters.ts', 'character/rig.ts', 'character/drawing.ts']) {
        expect(existsSync(join(dir, 'src/brand', file))).toBe(true);
      }
      expect(existsSync(join(dir, 'src/brand/BlokLogo.test.tsx'))).toBe(false);
      expect(existsSync(join(dir, 'src/brand/character/character-copy.test.ts'))).toBe(false);

      const before = LOGO_FILES.map((file) => read(dir, file));
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.0' });
      expect(LOGO_FILES.map((file) => read(dir, file))).toEqual(before);
    });

    // Nothing but the logo changed in these two files since 3.0.0, so the graft
    // must land on exactly today's files. When they move on, compare logo lines only.
    it('writes the header and footer the current docs have', () => {
      checkoutTag('v3.0.0', dir, BRAND_FILES);
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.0' });

      for (const file of ['src/components/layout/Nav.tsx', 'src/components/layout/Footer.tsx']) {
        // Today's logo is 30px; the 3.0.0 graft keeps the size it shipped with.
        const current = read(sourceDocsDir, file).split('\n').map((l) => l.replace('<BlokLogo size={30} />', '<BlokLogo />'));
        const grafted = read(dir, file).split('\n').filter((l) => /BlokLogo|nav-brand/.test(l));
        expect(grafted.length).toBeGreaterThan(1);
        for (const line of grafted) {
          expect(current).toContain(line);
        }
      }
    });

    it.each(['1.7.0', '2.1.0', '2.99.9'])('leaves %s with the logo it shipped with', (tagVersion) => {
      checkoutTag('v1.7.0', dir);
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion });

      const nav = read(dir, 'src/components/layout/Nav.tsx');
      expect(nav).toContain('<Logo size={42} className="nav-brand-mascot" />');
      expect(nav).not.toContain('BlokLogo');
      expect(existsSync(join(dir, 'src/brand'))).toBe(false);
    });

    it.each(['3.0.0', '3.0.1', '3.1.0', '4.0.0'])('counts %s as having the logo', (tagVersion) => {
      checkoutTag('v3.0.0', dir, BRAND_FILES);
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion });

      expect(read(dir, 'src/components/layout/Nav.tsx')).toContain('<BlokLogo />');
    });

    // Old versions load their icons from the root, so 3.0.0 must not overwrite them there.
    it('gives 3.0.0 the new pictures under /brand/ and leaves the root ones alone', () => {
      checkoutTag('v3.0.0', dir, BRAND_FILES);
      mkdirSync(join(dir, 'public'), { recursive: true });
      writeFileSync(join(dir, 'public/favicon.ico'), 'the old mascot');
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.0' });

      expect(read(dir, 'public/favicon.ico')).toBe('the old mascot');
      for (const file of readdirSync(join(sourceDocsDir, 'public', 'brand'))) {
        expect(readFileSync(join(dir, 'public/brand', file))).toEqual(readFileSync(join(sourceDocsDir, 'public/brand', file)));
      }
      // The home page of 3.0.0 has no file on today's site to compare with.
      expect(read(dir, 'src/components/home/Features.tsx')).toContain('src="/brand/blok.png"');
      for (const file of ['src/root.tsx', 'src/seo/route-metadata.ts']) {
        // Today's logo is 30px; the 3.0.0 graft keeps the size it shipped with.
        const current = read(sourceDocsDir, file).split('\n').map((l) => l.replace('<BlokLogo size={30} />', '<BlokLogo />'));
        const grafted = read(dir, file).split('\n').filter((line) => line.includes('/brand/'));
        expect(grafted.length).toBeGreaterThan(0);
        for (const line of grafted) expect(current).toContain(line);
      }
      expect(read(dir, 'src/root.tsx')).not.toMatch(/href: '\/(favicon|android-chrome|site\.webmanifest)/);

      const before = BRAND_FILES.map((file) => read(dir, file));
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.0' });
      expect(BRAND_FILES.map((file) => read(dir, file))).toEqual(before);
    });

    it('leaves older tags with the icons they shipped with', () => {
      checkoutTag('v1.7.0', dir);
      mkdirSync(join(dir, 'public'), { recursive: true });
      writeFileSync(join(dir, 'public/favicon.ico'), 'the old mascot');
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '2.1.0' });

      expect(read(dir, 'public/favicon.ico')).toBe('the old mascot');
    });

    // The Russian docs stay only in versions before 3.0.0.
    it('takes the Russian docs out of 3.0.0', () => {
      checkoutTag('v3.0.0', dir, BRAND_FILES);
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.0' });

      expect(read(dir, 'src/seo/locales.ts')).toContain("export const LOCALES: readonly Locale[] = ['en'];");
      expect(read(dir, 'src/routes.ts')).not.toMatch(/route\('ru/);
      expect(read(dir, 'src/routes.ts')).toContain("route('*', './routes/not-found.tsx'),");
      expect(read(dir, 'src/components/common/LanguageSelector.tsx')).toContain('export const LanguageSelector = () => null;');
      const footer = read(dir, 'src/components/layout/Footer.tsx');
      for (const gone of ['CrossLocaleLink', 'otherLocale', 'Globe', 'useSelectLocale', 'useLocalePath', 'localeNames']) {
        expect(footer).not.toContain(gone);
      }
      expect(footer).toContain('const { t } = useI18n();');
      // A reader who once picked Russian must not be sent to a /ru page that is gone.
      expect(read(dir, 'src/contexts/I18nContext.tsx')).toContain("return stored === 'en' ? stored : null;");

      const before = BRAND_FILES.map((file) => read(dir, file));
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.0' });
      expect(BRAND_FILES.map((file) => read(dir, file))).toEqual(before);
    });

    it('leaves the Russian docs in versions before 3.0.0', () => {
      checkoutTag('v3.0.0', dir, BRAND_FILES);
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '2.1.0' });

      expect(read(dir, 'src/seo/locales.ts')).toContain("export const LOCALES: readonly Locale[] = ['en', 'ru'];");
      expect(read(dir, 'src/routes.ts')).toContain("route('ru/docs/*'");
      expect(read(dir, 'src/components/layout/Footer.tsx')).toContain('CrossLocaleLink');
    });

    it('throws with the file name when the old logo is not where it was', () => {
      checkoutTag('v3.0.0', dir, BRAND_FILES);
      writeFileSync(join(dir, 'src/components/layout/Footer.tsx'), 'export const Footer = null;\n');
      expect(() => applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.0' })).toThrow(/Overlay anchor not found in .*Footer\.tsx/);
    });
  });
});
