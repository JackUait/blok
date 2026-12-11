// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(ROOT, path), 'utf-8');

const SERVER_NAME = (JSON.parse(read('packages/server/dotnet/Blok.Mcp/.mcp/server.json')) as { name: string }).name;

// The MCP Registry proves ownership from these, per package type:
// https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/package-types.mdx
const NUGET_PACKAGES = ['Blok.Mcp', 'Blok.Server', 'Blok.Server.Mcp', 'Blok.Server.AspNetCore'];
const CRATES = ['mcp', 'blok-server'];

const tomlArray = (toml: string, key: string): string[] | undefined => {
  const match = new RegExp(`^${key}\\s*=\\s*\\[([^\\]]*)\\]`, 'm').exec(toml);

  return match === null ? undefined : [...match[1].matchAll(/"([^"]*)"/g)].map((entry) => entry[1]);
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MCP Registry ownership', () => {
  // GitHub login grants io.github.<owner>/* with the owner's exact case, and the
  // registry compares names case-sensitively.
  it('names the server under the repository owner, in its exact case', () => {
    const pkg = JSON.parse(read('packages/mcp/package.json')) as { repository: { url: string } };
    const owner = /github\.com\/([^/]+)\//.exec(pkg.repository.url)?.[1];

    expect(owner).toBe('JackUait');
    expect(SERVER_NAME.startsWith(`io.github.${owner}/`)).toBe(true);
  });

  it('names the server in @bloklabs/mcp package.json', () => {
    const pkg = JSON.parse(read('packages/mcp/package.json')) as { mcpName?: string };

    expect(pkg.mcpName).toBe(SERVER_NAME);
  });
});

describe('MCP Registry README token', () => {
  // The registry needs the token followed by a boundary: whitespace, a tag or `-->`.
  const token = new RegExp(`mcp-name: ${SERVER_NAME.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?=\\s|<|-->|$)`);

  it('is in the Blok.Mcp README, which NuGet shows', () => {
    expect(read('packages/server/dotnet/Blok.Mcp/README.md')).toMatch(token);
  });

  it('is visible text in the blok-mcp README, since crates.io strips comments', () => {
    const readme = read('packages/server/rust/crates/mcp/README.md').replace(/<!--[\s\S]*?-->/g, '');

    expect(readme).toMatch(token);
  });
});

describe('root README', () => {
  it('says that live collaboration runs on Yjs', () => {
    const readme = read('README.md');

    expect(readme).toMatch(/\[Yjs\]\(https:\/\/github\.com\/yjs\/yjs\)/);
    expect(readme).toMatch(/collaboration: \{/);
  });
});

describe('NuGet tags', () => {
  it.each(NUGET_PACKAGES)('%s has PackageTags', (name) => {
    const csproj = read(`packages/server/dotnet/${name}/${name}.csproj`);
    const tags = /<PackageTags>([^<]*)<\/PackageTags>/.exec(csproj)?.[1].split(/[;\s]+/).filter(Boolean) ?? [];

    expect(tags).toContain('blok');
  });
});

describe('crates.io metadata', () => {
  // crates.io refuses more than 5 of each, and keywords over 20 characters.
  it.each(CRATES)('%s has keywords and categories crates.io accepts', (dir) => {
    const toml = read(`packages/server/rust/crates/${dir}/Cargo.toml`);
    const keywords = tomlArray(toml, 'keywords') ?? [];
    const categories = tomlArray(toml, 'categories') ?? [];

    expect(keywords).toContain('blok');
    expect(keywords.length).toBeLessThanOrEqual(5);
    expect(keywords.every((word) => /^[a-z0-9][a-z0-9_-]{0,19}$/.test(word))).toBe(true);
    expect(categories.length).toBeGreaterThan(0);
    expect(categories.length).toBeLessThanOrEqual(5);
  });
});
