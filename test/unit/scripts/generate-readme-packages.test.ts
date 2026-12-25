import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  GROUPS,
  README_END,
  README_START,
  cardSvg,
  packageFiles,
  readmeBlock,
} from '../../../scripts/generate-readme-packages.mjs';

const ROOT = join(__dirname, '../../..');
const VERSION = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8')) as { version: string }).version;
const README = readFileSync(join(ROOT, 'README.md'), 'utf-8');

const cards = GROUPS.flatMap((group) => group.rows.flat());

describe('README package cards', () => {
  it('lists every published package once, core first', () => {
    const ids = cards.map((card) => card.id);

    expect(ids[0]).toBe('core');
    expect(new Set(ids).size).toBe(ids.length);
    expect(cards.map((card) => card.name)).toEqual([
      '@bloklabs/core',
      '@bloklabs/react', '@bloklabs/vue', '@bloklabs/svelte', '@bloklabs/solid', '@bloklabs/angular',
      '@bloklabs/server', 'blok-server',
      'blokserver', 'blok-server',
      'Blok.Server.AspNetCore', 'Blok.Server',
      '@bloklabs/mcp', 'blokmcp', 'blok-mcp',
      'Blok.Server.Mcp', 'Blok.Mcp', 'Glama',
      '@bloklabs/presets', '@bloklabs/cli',
    ]);
  });

  // awesome-mcp-servers merges a server only when its README links its Glama listing.
  it('links the MCP server\'s Glama listing on a row of its own, last in the MCP group', () => {
    const mcp = GROUPS.find((group) => group.label === 'MCP server');
    const last = mcp?.rows.at(-1);

    expect(last).toHaveLength(1);
    expect(last?.[0]).toMatchObject({ id: 'glama', name: 'Glama', icon: 'glama', url: 'https://glama.ai/mcp/servers/JackUait/blok' });
    expect(README).toContain('href="https://glama.ai/mcp/servers/JackUait/blok"');
  });

  it('lists the Rust server beside the Go one, linked to its crate', () => {
    const server = GROUPS.find((group) => group.label === 'Server');
    const row = server?.rows.find((cardsInRow) => cardsInRow.some((card) => card.id === 'rust-server'));

    expect(row?.map((card) => card.id)).toEqual(['go-server', 'rust-server']);
    expect(row?.[1]).toMatchObject({ name: 'blok-server', icon: 'rust', url: 'https://crates.io/crates/blok-server' });
  });

  it('sets the framework cards in a row of two and a row of three', () => {
    const framework = GROUPS.find((group) => group.label === 'Frontend framework');

    expect(framework?.rows.map((row) => row.map((card) => card.id))).toEqual([['react', 'vue'], ['svelte', 'solid', 'angular']]);
  });

  it('draws the Svelte card in its brand color, linked to npm', () => {
    const svelte = cards.find((card) => card.id === 'svelte');

    if (svelte === undefined) {
      throw new Error('no svelte card');
    }

    expect(svelte.url).toBe('https://www.npmjs.com/package/@bloklabs/svelte');
    expect(cardSvg(svelte, 'light', VERSION)).toContain('fill="#ff3e00"');
    expect(cardSvg(svelte, 'dark', VERSION)).toContain('fill="#ff3e00"');
  });

  it('draws the Solid card in its brand color, linked to npm', () => {
    const solid = cards.find((card) => card.id === 'solid');

    if (solid === undefined) {
      throw new Error('no solid card');
    }

    expect(solid.url).toBe('https://www.npmjs.com/package/@bloklabs/solid');
    expect(cardSvg(solid, 'light', VERSION)).toContain('fill="#2c4f7c"');
    expect(cardSvg(solid, 'dark', VERSION)).toContain('fill="#76b3e1"');
  });

  it('orders the MCP server row like the Server row: Node, Go, Rust, ASP.NET, plain .NET', () => {
    const idsOf = (label: string): string[] => (GROUPS.find((group) => group.label === label)?.rows.flat() ?? []).map((card) => card.id);

    expect(idsOf('Server')).toEqual(['server', 'docker', 'go-server', 'rust-server', 'aspnetcore', 'dotnet-server']);
    expect(idsOf('MCP server')).toEqual(['mcp', 'go-mcp', 'rust-mcp', 'aspnetcore-mcp', 'dotnet-mcp', 'glama']);
  });

  it('gives the two ASP.NET cards one mark and the two plain .NET cards another', () => {
    const iconOf = (id: string): string | undefined => cards.find((card) => card.id === id)?.icon;

    expect(iconOf('aspnetcore-mcp')).toBe(iconOf('aspnetcore'));
    expect(iconOf('dotnet-mcp')).toBe(iconOf('dotnet-server'));
    expect(iconOf('aspnetcore')).not.toBe(iconOf('dotnet-server'));
  });

  it('labels the rows the way the README shows them', () => {
    expect(GROUPS.map((group) => group.label)).toEqual([
      null, 'Frontend framework', 'Server', 'MCP server', 'Helpers',
    ]);
  });

  it('keeps each line short enough for its card', () => {
    for (const row of GROUPS.flatMap((group) => group.rows)) {
      // A card's text box is its width minus the plate and the padding.
      const budget = row.length === 3 ? 30 : 56;

      for (const card of row) {
        expect(card.line.length, card.name).toBeLessThanOrEqual(budget);
      }
    }
  });

  it('draws the name, the line and both themes for a card', () => {
    const react = cards.find((card) => card.id === 'react');

    if (react === undefined) {
      throw new Error('no react card');
    }

    const light = cardSvg(react, 'light', VERSION);
    const dark = cardSvg(react, 'dark', VERSION);

    expect(light).toContain('>@bloklabs/</tspan>react</text>');
    expect(light).toContain('React components and hooks');
    expect(light).toContain('#f7f6f4');
    expect(dark).toContain('#161b22');
    expect(light).not.toContain('var(');
    expect(dark).not.toContain('var(');
  });

  it('bakes the gaps into the images, because a README cannot space them', () => {
    const box = (id: string): string => {
      const card = cards.find((candidate) => candidate.id === id);

      if (card === undefined) {
        throw new Error(`no ${id} card`);
      }

      return cardSvg(card, 'light', VERSION).match(/viewBox="([^"]+)"/)?.[1] ?? '';
    };

    // 8 clear on the right of every card but a row's last.
    // On top: 5 under a row label, 2 under another row (GitHub's own line gap adds the rest).
    expect(box('mcp')).toBe('0 0 280 73');
    expect(box('rust-mcp')).toBe('0 0 272 73');
    expect(box('react')).toBe('0 0 420 73');
    expect(box('solid')).toBe('0 0 280 70');
    expect(box('angular')).toBe('0 0 272 70');
    expect(box('aspnetcore')).toBe('0 0 420 70');
    expect(box('dotnet-server')).toBe('0 0 412 70');
    expect(box('core')).toBe('0 0 832 92');
  });

  it('shows no version on any card or in the README block', () => {
    for (const card of cards) {
      expect(cardSvg(card, 'light', '9.8.7'), card.name).not.toContain('9.8.7');
    }

    expect(readmeBlock('9.8.7')).not.toContain('9.8.7');
  });

  it('gives Blok his doodle and blinking eyes in the core card', () => {
    const svg = cardSvg(cards[0], 'dark', VERSION);

    expect(svg).toContain('data-part="doodle"');
    expect(svg.match(/class="eye"/g)).toHaveLength(2);
    expect(svg).toContain('@keyframes blink');
    expect(svg).toContain('prefers-reduced-motion');
  });

  it('makes a row fill the line without wrapping', () => {
    for (const group of GROUPS) {
      for (const row of group.rows) {
        const widths = [...readmeBlock(VERSION).matchAll(/width="([\d.]+)%"/g)].map((m) => Number(m[1]));

        expect(Math.max(...widths)).toBeLessThanOrEqual(100);

        const total = row.reduce((sum, card) => {
          const match = readmeBlock(VERSION).match(new RegExp(`width="([\\d.]+)%"[^>]*src="\\./static/packages/${card.id}-light\\.svg"`));

          if (match === null) {
            throw new Error(`no image for ${card.id}`);
          }

          return sum + Number(match[1]);
        }, 0);

        expect(total).toBeLessThanOrEqual(100);
        expect(total).toBeGreaterThan(99.5);
      }
    }
  });

  it('draws no line above the cards: they sit under their own heading now', () => {
    expect(readmeBlock(VERSION)).not.toContain('rule-');
    expect(Object.keys(packageFiles(VERSION)).filter((name) => name.startsWith('rule-'))).toEqual([]);
  });

  it('links every card and gives its image a text alternative', () => {
    const block = readmeBlock(VERSION);

    for (const card of cards) {
      expect(block).toContain(`<a href="${card.url}">`);
      expect(block).toContain(`alt="${card.name}: ${card.line}"`);
      expect(block).toContain(`srcset="./static/packages/${card.id}-dark.svg"`);
    }
  });
});

describe('generated files are in step with the generator', () => {
  it('static/packages holds exactly what the generator writes', () => {
    const files = packageFiles(VERSION);
    const onDisk = readdirSync(join(ROOT, 'static/packages')).sort();

    expect(onDisk).toEqual(Object.keys(files).sort());

    for (const [name, content] of Object.entries(files)) {
      expect(readFileSync(join(ROOT, 'static/packages', name), 'utf-8'), name).toBe(content);
    }
  });

  it('the README block is the generated one', () => {
    const start = README.indexOf(README_START);
    const end = README.indexOf(README_END);

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(README.slice(start, end + README_END.length)).toBe(readmeBlock(VERSION));
  });

  it('the README has no shields badges and no second title left', () => {
    expect(README).not.toContain('img.shields.io');
    expect(README).not.toMatch(/^# Blok$/m);
    expect(existsSync(join(ROOT, 'static/blok-logo-light.svg'))).toBe(true);
  });
});

describe('release.mjs and the package cards', () => {
  const source = readFileSync(join(ROOT, 'scripts/release.mjs'), 'utf-8');

  it('redraws the cards after the version bump', () => {
    const bump = source.indexOf('bumpCargoWorkspaceVersion(');
    const draw = source.indexOf("run('node scripts/generate-readme-packages.mjs')");

    expect(draw).toBeGreaterThan(bump);
    expect(draw).toBeLessThan(source.indexOf("run('yarn release:preflight')"));
  });

  it('commits and restores the cards with the rest', () => {
    expect(source).toMatch(/git add [^\n]*README_PACKAGE_FILES/);
    expect(source).toMatch(/git checkout -- [^\n]*README_PACKAGE_FILES/);
  });
});
