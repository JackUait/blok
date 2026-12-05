import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  BUTTONS,
  FOOT_LINKS,
  README_BLOCKS,
  STEPS,
  artFiles,
  readmeBlocks,
} from '../../../scripts/generate-readme-art.mjs';

const ROOT = join(__dirname, '../../..');
const README = readFileSync(join(ROOT, 'README.md'), 'utf-8');

const widthOf = (svg: string): number => Number(/ width="([\d.]+)"/.exec(svg)?.[1]);

describe('README buttons', () => {
  it('draws the four links in order, each in both themes', () => {
    const files = artFiles();

    expect(BUTTONS.map((button) => button.label)).toEqual(['Live demo', 'Docs', 'API reference', 'Coming from Editor.js']);

    for (const button of BUTTONS) {
      expect(files[`btn-${button.id}-light.svg`], button.id).toContain(`>${button.label}<`);
      expect(files[`btn-${button.id}-dark.svg`], button.id).toContain(`>${button.label}<`);
    }
  });

  it('fills only the demo button with ink', () => {
    const files = artFiles();
    const fillOf = (id: string): string | undefined => /<rect[^>]*fill="(#[0-9a-f]{6})"/.exec(files[`btn-${id}-light.svg`])?.[1];

    expect(fillOf('demo')).toBe('#1f2328');
    expect(fillOf('docs')).toBe('#f7f6f4');
    expect(fillOf('api')).toBe(fillOf('docs'));
    expect(fillOf('migrate')).toBe(fillOf('docs'));
  });

  it('bakes an 8px gap after every button but the last, because a README cannot space them', () => {
    const files = artFiles();
    const plateOf = (id: string): number => Number(/<rect width="([\d.]+)"/.exec(files[`btn-${id}-light.svg`])?.[1]);

    expect(widthOf(files['btn-demo-light.svg']) - plateOf('demo')).toBe(8);
    expect(widthOf(files['btn-api-light.svg']) - plateOf('api')).toBe(8);
    expect(widthOf(files['btn-migrate-light.svg']) - plateOf('migrate')).toBe(0);
  });
});

describe('README icons', () => {
  // The editor's icons set fill="none" on their <svg>, which is left behind when only the inside is taken.
  it('draws line icons as lines, not as filled shapes', () => {
    const files = artFiles();

    for (const name of ['btn-docs-light.svg', 'btn-api-light.svg', 'btn-migrate-dark.svg', 'try-light.svg', 'foot-docs-dark.svg', 'foot-contributing-light.svg']) {
      expect(files[name], name).toContain('stroke="currentColor"');
      expect(files[name], name).toMatch(/<g transform="translate\([\d. ]+\)" color="#[0-9a-f]{6}" fill="none">/);
    }
  });

  it('marks the Telegram link with Telegram\'s own mark, in the strip\'s ink', () => {
    const files = artFiles();

    // The mark's first move, from Simple Icons.
    expect(files['foot-telegram-light.svg']).toContain('d="M11.944 0A12 12 0 0 0 0 12');
    expect(files['foot-telegram-light.svg']).toMatch(/<path fill="#1f2328" d="M11\.944/);
    expect(files['foot-telegram-dark.svg']).toMatch(/<path fill="#f0f6fc" d="M11\.944/);
    expect(files['foot-telegram-light.svg']).not.toContain('M17 3 8.75 11.25');
  });

  it('keeps the play triangle solid', () => {
    expect(artFiles()['btn-demo-light.svg']).toMatch(/<path d="M7 5\.75[^"]*" fill="currentColor"/);
  });
});

describe('README "Try it yourself" button', () => {
  it('shows Blok with blinking eyes and the words', () => {
    const svg = artFiles()['try-dark.svg'];

    expect(svg).toContain('>Try it yourself<');
    expect(svg).toContain('@keyframes blink');
    expect(svg.match(/class="eye"/g)).toHaveLength(2);
    expect(svg).toContain('prefers-reduced-motion');
  });
});

describe('README step headings', () => {
  it('draws the number, the name, and the quiet words of each step', () => {
    const files = artFiles();

    expect(STEPS.map((step) => step.label)).toEqual(['Install', 'Create the editor', 'Save', 'Load it back']);

    STEPS.forEach((step, at) => {
      for (const theme of ['light', 'dark']) {
        const svg = files[`step-${at + 1}-${theme}.svg`];

        expect(svg, step.label).toContain(`>${at + 1}<`);
        expect(svg, step.label).toContain(`>${step.label}<`);
      }
    });

    expect(files['step-3-light.svg']).toContain('fill="#6b6a65">what was written<');
  });
});

describe('README footer strip', () => {
  it('opens with the Blok logo, the same drawing as the top of the README', () => {
    const files = artFiles();

    for (const theme of ['light', 'dark']) {
      const logo = readFileSync(join(ROOT, `static/blok-logo-${theme}.svg`), 'utf-8');
      const letter = /<path data-letter="[^"]*"[^>]*>/.exec(logo)?.[0] ?? 'no letter in the logo';
      const piece = files[`foot-blok-${theme}.svg`];

      expect(piece, theme).toContain(letter);
      expect(piece, theme).toContain('viewBox="80 -850 2130 919"');
      expect(piece, theme).toContain('@keyframes blink');
    }
  });

  it('shows no plate, no name in text and no version', () => {
    const piece = artFiles()['foot-blok-light.svg'];
    const version = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8')) as { version: string }).version;

    expect(piece).not.toContain(version);
    expect(piece).not.toContain('>Blok</text>');
    expect(piece).not.toContain('fill-opacity');
    expect(readmeBlocks().foot).not.toContain(version);
  });

  it('lists the four links in order', () => {
    const files = artFiles();

    expect(FOOT_LINKS.map((link) => link.label)).toEqual(['Docs', 'Telegram channel', 'Contributing', 'Apache-2.0']);

    for (const link of FOOT_LINKS) {
      expect(files[`foot-${link.id}-dark.svg`], link.id).toContain(`>${link.label}<`);
    }
  });

  it('fills the line as one strip: the pieces touch and add up to the row', () => {
    const widths = [...readmeBlocks().foot.matchAll(/width="([\d.]+)%"/g)].map((match) => Number(match[1]));
    const total = widths.reduce((sum, width) => sum + width, 0);

    expect(widths).toHaveLength(5);
    expect(total).toBeLessThanOrEqual(100);
    expect(total).toBeGreaterThan(99.5);
    expect(readmeBlocks().foot).not.toMatch(/<\/a>\s+<a/);
  });

  it('rounds only the two outer ends', () => {
    const files = artFiles();

    expect(files['foot-blok-light.svg']).toContain('data-end="left"');
    expect(files['foot-license-light.svg']).toContain('data-end="right"');
    expect(files['foot-telegram-light.svg']).not.toContain('data-end');
  });
});

describe('README blocks', () => {
  it('links every picture and gives it a text alternative and a dark source', () => {
    const blocks = readmeBlocks();

    for (const button of BUTTONS) {
      expect(blocks.buttons).toContain(`<a href="${button.url}">`);
      expect(blocks.buttons).toContain(`alt="${button.label}"`);
      expect(blocks.buttons).toContain(`srcset="./static/readme/btn-${button.id}-dark.svg"`);
    }

    for (const link of FOOT_LINKS) {
      expect(blocks.foot).toContain(`<a href="${link.url}">`);
      expect(blocks.foot).toContain(`alt="${link.label}"`);
    }

    expect(blocks.try).toContain('<a href="https://blokeditor.com/demo">');
    expect(blocks.try).toContain('alt="Try it yourself"');
  });

  it('the README holds each generated block', () => {
    const blocks = readmeBlocks();

    for (const name of README_BLOCKS) {
      const start = `<!-- art:${name}:start (drawn by scripts/generate-readme-art.mjs) -->`;
      const end = `<!-- art:${name}:end -->`;
      const from = README.indexOf(start);
      const to = README.indexOf(end);

      expect(from, name).toBeGreaterThan(-1);
      expect(to, name).toBeGreaterThan(from);
      expect(README.slice(from + start.length, to).trim(), name).toBe(blocks[name].trim());
    }
  });

  it('static/readme holds exactly the drawings the generator writes', () => {
    const files = artFiles();
    const onDisk = readdirSync(join(ROOT, 'static/readme')).filter((name) => name.endsWith('.svg')).sort();

    expect(onDisk).toEqual(Object.keys(files).sort());

    for (const [name, content] of Object.entries(files)) {
      expect(readFileSync(join(ROOT, 'static/readme', name), 'utf-8'), name).toBe(content);
    }
  });
});

describe('release.mjs and the README drawings', () => {
  const source = readFileSync(join(ROOT, 'scripts/release.mjs'), 'utf-8');

  it('does not redraw them: no drawing prints the version any more', () => {
    expect(source).not.toContain('generate-readme-art');

  });
});
