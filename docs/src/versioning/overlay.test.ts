// The module lives in docs/scripts/ (a build step), but vitest only collects src/**.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyOverlay, blocksDocsCommit } from '../../scripts/apply-versioning-overlay.mjs';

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

// The archived 3.0 docs ask for these at the site root, which the newest docs own.
describe('files archived docs load from the root', () => {
  it.each(['plus-jakarta-sans-latin.woff2', 'comfortaa-latin.woff2', 'jetbrains-mono-latin.woff2', 'hello/alegreya.woff2', 'hello/amiri.woff2'])(
    'keeps /fonts/%s',
    (file) => {
      expect(existsSync(join(repoRoot, 'docs/public/fonts', file))).toBe(true);
    },
  );
});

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

  // Every 3.0 release shows the blocks design, also one cut after main moved to a newer look.
  describe('the blocks design, in 3.0 only', () => {
    const DESIGN_MARKER = 'src/components/home/blocks';
    let blocksDocsDir: string;

    beforeEach(() => {
      blocksDocsDir = mkdtempSync(join(tmpdir(), 'docs-frozen-'));
      for (const file of ['package.json', 'src/root.tsx', `${DESIGN_MARKER}/Frozen.tsx`]) {
        mkdirSync(join(blocksDocsDir, file, '..'), { recursive: true });
        writeFileSync(join(blocksDocsDir, file), `frozen ${file}`);
      }
    });

    afterEach(() => {
      rmSync(blocksDocsDir, { recursive: true, force: true });
    });

    const checkoutPreDesignTag = (): void => {
      checkoutTag('v3.0.0', dir, BRAND_FILES);
      mkdirSync(join(dir, 'src/components/home'), { recursive: true });
      writeFileSync(join(dir, 'src/components/home/OldHero.tsx'), 'export const OldHero = null;\n');
      for (const local of ['node_modules', 'dist']) {
        mkdirSync(join(dir, local), { recursive: true });
        writeFileSync(join(dir, local, 'keep.txt'), 'installed');
      }
    };

    it.each(['3.0.0', '3.0.2', '3.0.3', '3.0.12'])('gives a %s tag the frozen docs app, never the current one', (tagVersion) => {
      checkoutPreDesignTag();
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, blocksDocsDir, tagVersion });

      expect(read(dir, 'src/root.tsx')).toBe('frozen src/root.tsx');
      expect(read(dir, `${DESIGN_MARKER}/Frozen.tsx`)).toContain('frozen');
      expect(existsSync(join(dir, 'src/index.css'))).toBe(false);
      // Files of the old design must go, or the tag's tsc still compiles them.
      expect(existsSync(join(dir, 'src/components/home/OldHero.tsx'))).toBe(false);
      // The tag's installed packages and build output are its own.
      expect(read(dir, 'node_modules/keep.txt')).toBe('installed');
      expect(read(dir, 'dist/keep.txt')).toBe('installed');
    });

    it('refuses to rebuild a 3.0 tag without the frozen docs app', () => {
      checkoutPreDesignTag();
      expect(() => applyOverlay({ tagDocsDir: dir, sourceDocsDir, tagVersion: '3.0.2' })).toThrow(/blocks docs/);
      expect(existsSync(join(dir, 'src/components/home/OldHero.tsx'))).toBe(true);
    });

    it('replaces a newer look in a 3.0 patch cut from main', () => {
      checkoutPreDesignTag();
      mkdirSync(join(dir, DESIGN_MARKER), { recursive: true });
      writeFileSync(join(dir, DESIGN_MARKER, 'Newer.tsx'), 'export const Newer = null;\n');
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, blocksDocsDir, tagVersion: '3.0.3' });

      expect(existsSync(join(dir, DESIGN_MARKER, 'Newer.tsx'))).toBe(false);
      expect(read(dir, 'src/root.tsx')).toBe('frozen src/root.tsx');
    });

    it('rebuilds a published 3.0 release from the commit its live pages came from', () => {
      const published = blocksDocsCommit('3.0.2');
      expect(published).toMatch(/^[0-9a-f]{40}$/);
      expect(blocksDocsCommit('3.0.0')).toBe(published);
      expect(blocksDocsCommit('v3.0.1')).toBe(published);
    });

    it('builds a later 3.0 patch from the last blocks docs, which cover newer features', () => {
      expect(blocksDocsCommit('3.0.3')).toMatch(/^[0-9a-f]{40}$/);
      expect(blocksDocsCommit('3.0.3')).not.toBe(blocksDocsCommit('3.0.2'));
      expect(blocksDocsCommit('3.0.12')).toBe(blocksDocsCommit('3.0.3'));
    });

    it.each(['1.16.1', '2.1.0', '3.1.0', '3.10.0', '4.0.0', undefined])('has no blocks docs for %s', (version) => {
      expect(blocksDocsCommit(version)).toBeNull();
    });

    it('is a no-op on a second run', () => {
      checkoutPreDesignTag();
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, blocksDocsDir, tagVersion: '3.0.2' });
      const before = read(dir, 'src/root.tsx');
      applyOverlay({ tagDocsDir: dir, sourceDocsDir, blocksDocsDir, tagVersion: '3.0.2' });
      expect(read(dir, 'src/root.tsx')).toBe(before);
    });

    it('leaves 3.1 and later with the design they ship with', () => {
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
