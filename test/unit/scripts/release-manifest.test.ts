import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAMILY, prepareManifestForGpr, rewriteSpecifiersForGpr } from '../../../scripts/release-manifest.mjs';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const findEntry = (npmName: string): (typeof FAMILY)[number] => {
  const entry = FAMILY.find((p) => p.npmName === npmName);

  if (!entry) {
    throw new Error(`FAMILY entry missing: ${npmName}`);
  }

  return entry;
};

describe('release family manifest', () => {
  it('covers every published package with correct npm + mirror names in publish order', () => {
    expect(FAMILY.map((p) => [p.npmName, p.gprName])).toEqual([
      ['@bloklabs/core', '@dodopizza/blok'],
      ['@bloklabs/react', '@dodopizza/blok-react'],
      ['@bloklabs/vue', '@dodopizza/blok-vue'],
      ['@bloklabs/svelte', '@dodopizza/blok-svelte'],
      ['@bloklabs/solid', '@dodopizza/blok-solid'],
      ['@bloklabs/angular', '@dodopizza/blok-angular'],
      ['@bloklabs/cli', '@dodopizza/blok-cli'],
      ['@bloklabs/presets', '@dodopizza/blok-presets'],
      ['@bloklabs/server', '@dodopizza/blok-server'],
      ['@bloklabs/mcp', '@dodopizza/blok-mcp'],
    ]);
  });

  it('publishes MCP from its own package directory', () => {
    expect(FAMILY.find((entry) => entry.npmName === '@bloklabs/mcp')).toEqual({
      npmName: '@bloklabs/mcp',
      gprName: '@dodopizza/blok-mcp',
      manifestPath: 'packages/mcp/package.json',
      packDir: 'packages/mcp',
    });
  });

  // A package missing from this list ships the previous version number.
  it('release.mjs stamps the version into every package of the family', () => {
    const source = readFileSync(join(process.cwd(), 'scripts/release.mjs'), 'utf8');
    const list = /const WORKSPACE_MANIFESTS = \[([^\]]*)\]/.exec(source)?.[1] ?? '';
    const stamped = Array.from(list.matchAll(/'([^']+)'/g), (match) => match[1]);
    const expected = FAMILY
      .filter((entry) => entry.packDir !== '.')
      // Angular packs a generated manifest, made from the one in its source folder.
      .map((entry) => entry.manifestPath.replace('/dist/', '/'));

    expect(stamped).toEqual(expected);
  });

  it('every entry declares its manifest and pack directories', () => {
    for (const entry of FAMILY) {
      expect(entry.manifestPath, entry.npmName).toMatch(/package\.json$/);
      expect(typeof entry.packDir, entry.npmName).toBe('string');
    }
  });

  it('rewrites name AND the @bloklabs/core peer for GPR tarballs', () => {
    const entry = findEntry('@bloklabs/react');
    const out = prepareManifestForGpr(
      {
        name: '@bloklabs/react',
        version: '2.0.0',
        peerDependencies: { '@bloklabs/core': '^2.0.0', react: '^19.0.0' },
      },
      entry,
    ) as { name: string; peerDependencies: Record<string, string> };

    expect(out.name).toBe('@dodopizza/blok-react');
    expect(out.peerDependencies['@dodopizza/blok']).toBe('^2.0.0');
    expect(out.peerDependencies['@bloklabs/core']).toBeUndefined();
    expect(out.peerDependencies.react).toBe('^19.0.0');
  });

  it('rewrites core specifiers inside bundled code for GPR tarballs', () => {
    const code = [
      'import { Blok } from "@bloklabs/core";',
      'import { createBlocksApiForEditor } from "@bloklabs/core/adapters";',
      "const dyn = await import('@bloklabs/core/markdown');",
    ].join('\n');
    const out = rewriteSpecifiersForGpr(code);

    expect(out).toContain('from "@dodopizza/blok"');
    expect(out).toContain('from "@dodopizza/blok/adapters"');
    expect(out).toContain("import('@dodopizza/blok/markdown')");
    expect(out).not.toContain('@bloklabs');
  });

  it('derives rewrite coverage instead of keeping per-package directory lists', () => {
    for (const entry of FAMILY) {
      expect('distRewriteDirs' in entry, entry.npmName).toBe(false);
    }
  });

  it('leaves manifests without a core peer untouched apart from the name', () => {
    const entry = findEntry('@bloklabs/core');
    const input = { name: '@bloklabs/core', version: '2.0.0' };
    const out = prepareManifestForGpr(input, entry) as {
      name: string;
      peerDependencies?: Record<string, string>;
    };

    expect(out.name).toBe('@dodopizza/blok');
    expect(out.peerDependencies).toBeUndefined();
    // pure function: the input object is not mutated
    expect(input.name).toBe('@bloklabs/core');
  });
});
