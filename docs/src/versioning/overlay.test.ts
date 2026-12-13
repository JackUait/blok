// The module lives in docs/scripts/ (a build step), but vitest only collects src/**.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

  // A 3.0 tag cut before the blocks design gets today's whole docs app.
  describe('the blocks design, from 3.0.0 on', () => {
    const DESIGN_MARKER = 'src/components/home/blocks';
    // Some tag files (the old home page's Features.tsx) are gone from today's docs.
    const KEPT_FILES = BRAND_FILES.filter((file) => existsSync(join(sourceDocsDir, file)));

    const checkoutPreDesignTag = (): void => {
      checkoutTag('v3.0.0', dir, BRAND_FILES);
      mkdirSync(join(dir, 'src/components/home'), { recursive: true });
      writeFileSync(join(dir, 'src/components/home/OldHero.tsx'), 'export const OldHero = null;\n');
      for (const local of ['node_modules', 'dist']) {
        mkdirSync(join(dir, local), { recursive: true });
        writeFileSync(join(dir, local, 'keep.txt'), 'installed');
      }
    };

    it.each(['3.0.0', '3.0.2', '3.1.0'])('gives a %s tag without it the current docs app', (tagVersion) => {
      checkoutPreDesignTag();
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion });

      expect(existsSync(join(dir, DESIGN_MARKER))).toBe(true);
      for (const file of [...KEPT_FILES, 'package.json', 'yarn.lock', 'src/components/home/blocks/LiveEditorSection.tsx', 'public/favicon.ico']) {
        expect(readFileSync(join(dir, file))).toEqual(readFileSync(join(sourceDocsDir, file)));
      }
      // Files of the old design must go, or the tag's tsc still compiles them.
      expect(existsSync(join(dir, 'src/components/home/OldHero.tsx'))).toBe(false);
      expect(existsSync(join(dir, 'src/components/home/Features.tsx'))).toBe(false);
      // The tag's installed packages and build output are its own.
      expect(read(dir, 'node_modules/keep.txt')).toBe('installed');
      expect(read(dir, 'dist/keep.txt')).toBe('installed');
    });

    it('is a no-op on a second run', () => {
      checkoutPreDesignTag();
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.2' });
      const before = KEPT_FILES.map((file) => read(dir, file));
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.2' });
      expect(KEPT_FILES.map((file) => read(dir, file))).toEqual(before);
    });

    it('leaves a tag that already has it as it is', () => {
      checkoutTag('v1.7.0', dir);
      mkdirSync(join(dir, DESIGN_MARKER), { recursive: true });
      const before = FILES.map((file) => read(dir, file));
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.1.0' });

      expect(FILES.map((file) => read(dir, file))).toEqual(before);
      expect(existsSync(join(dir, 'src/root.tsx'))).toBe(false);
    });

    it.each(['1.7.0', '2.1.0', '2.99.9'])('leaves %s with the design, logo and icons it shipped with', (tagVersion) => {
      checkoutTag('v1.7.0', dir);
      mkdirSync(join(dir, 'public'), { recursive: true });
      writeFileSync(join(dir, 'public/favicon.ico'), 'the old mascot');
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion });

      const nav = read(dir, 'src/components/layout/Nav.tsx');
      expect(nav).toContain('<Logo size={42} className="nav-brand-mascot" />');
      expect(nav).not.toContain('BlokLogo');
      expect(existsSync(join(dir, 'src/brand'))).toBe(false);
      expect(existsSync(join(dir, DESIGN_MARKER))).toBe(false);
      expect(existsSync(join(dir, 'src/root.tsx'))).toBe(false);
      expect(read(dir, 'public/favicon.ico')).toBe('the old mascot');
    });

    it('leaves the Russian docs in versions before 3.0.0', () => {
      checkoutTag('v3.0.0', dir, BRAND_FILES);
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '2.1.0' });

      expect(read(dir, 'src/seo/locales.ts')).toContain("export const LOCALES: readonly Locale[] = ['en', 'ru'];");
      expect(read(dir, 'src/routes.ts')).toContain("route('ru/docs/*'");
      expect(read(dir, 'src/components/layout/Footer.tsx')).toContain('CrossLocaleLink');
    });
  });
});
