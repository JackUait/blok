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
      '@bloklabs/react', '@bloklabs/vue', '@bloklabs/angular',
      '@bloklabs/server', 'blok-server',
      'blokserver', 'blok-server',
      'Blok.Server.AspNetCore', 'Blok.Server',
      '@bloklabs/mcp', 'blokmcp', 'blok-mcp',
      'Blok.Server.Mcp', 'Blok.Mcp',
      '@bloklabs/presets', '@bloklabs/cli',
    ]);
  });

  it('lists the Rust server beside the Go one, linked to its crate', () => {
    const server = GROUPS.find((group) => group.label === 'Server');
    const row = server?.rows.find((cardsInRow) => cardsInRow.some((card) => card.id === 'rust-server'));

    expect(row?.map((card) => card.id)).toEqual(['go-server', 'rust-server']);
    expect(row?.[1]).toMatchObject({ name: 'blok-server', icon: 'rust', url: 'https://crates.io/crates/blok-server' });
  });

  it('orders the MCP server row like the Server row: Node, Go, Rust, ASP.NET, plain .NET', () => {
    const idsOf = (label: string): string[] => (GROUPS.find((group) => group.label === label)?.rows.flat() ?? []).map((card) => card.id);

    expect(idsOf('Server')).toEqual(['server', 'docker', 'go-server', 'rust-server', 'aspnetcore', 'dotnet-server']);
    expect(idsOf('MCP server')).toEqual(['mcp', 'go-mcp', 'rust-mcp', 'aspnetcore-mcp', 'dotnet-mcp']);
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
    for (const group of GROUPS) {
      for (const row of group.rows) {
        // A card's text box is its width minus the plate and the padding.
        const budget = row.length === 3 ? 30 : 56;

        for (const card of row) {
          expect(card.line.length, card.name).toBeLessThanOrEqual(budget);
        }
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
    expect(box('react')).toBe('0 0 280 73');
    expect(box('angular')).toBe('0 0 272 73');
    expect(box('aspnetcore')).toBe('0 0 420 70');
    expect(box('dotnet-server')).toBe('0 0 412 70');
    expect(box('core')).toBe('0 0 832 92');
  });

  it('writes the version into the core card only', () => {
    const [core, ...rest] = cards;

    expect(cardSvg(core, 'light', '9.8.7')).toContain('>v9.8.7<');

    for (const card of rest) {
      expect(cardSvg(card, 'light', '9.8.7')).not.toContain('9.8.7');
    }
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

  it('opens with a thin line that parts the logo from the cards', () => {
    const block = readmeBlock(VERSION);
    const files = packageFiles(VERSION);
    const rule = block.indexOf('src="./static/packages/rule-light.svg"');

    expect(rule).toBeGreaterThan(-1);
    expect(rule).toBeLessThan(block.indexOf('core-light.svg'));
    expect(block).toContain('srcset="./static/packages/rule-dark.svg"');
    // Decoration: no link, empty alt.
    expect(block).toMatch(/<img width="100%" alt="" src="\.\/static\/packages\/rule-light\.svg">/);
    // The line, then 9 clear. The image hangs from its bottom edge, so each clear unit
    // moves the line up: GitHub's 39 above and 22 below become 30 and 31.
    expect(files['rule-light.svg']).toContain('viewBox="0 0 832 10"');
    expect(files['rule-light.svg']).toContain('<rect width="832" height="1"');
    expect(files['rule-light.svg']).not.toBe(files['rule-dark.svg']);
  });

  it('links every card and gives its image a text alternative', () => {
    const block = readmeBlock(VERSION);

    for (const card of cards) {
      expect(block).toContain(`<a href="${card.url}">`);
      expect(block).toContain(card.id === 'core'
        ? `alt="${card.name} ${VERSION}: ${card.line}"`
        : `alt="${card.name}: ${card.line}"`);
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
