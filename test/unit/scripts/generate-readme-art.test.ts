import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  BUTTONS,
  CONTRIBUTING_STEPS,
  DOORS,
  FILE_BLOCKS,
  FOOT_LINKS,
  README_BLOCKS,
  REPORT,
  SECURITY_FACTS,
  STEPS,
  artFiles,
  readmeBlocks,
} from '../../../scripts/generate-readme-art.mjs';

const ROOT = join(__dirname, '../../..');
const README = readFileSync(join(ROOT, 'README.md'), 'utf-8');
const CONTRIBUTING = readFileSync(join(ROOT, 'CONTRIBUTING.md'), 'utf-8');
const SECURITY = readFileSync(join(ROOT, 'SECURITY.md'), 'utf-8');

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

    expect(FILE_BLOCKS['README.md']).toEqual(README_BLOCKS);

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

  // Editor icons are built from shared parts in their source (`${LANDSCAPE_PANEL_20}`, `chevron()`), so a drawing must
  // take an icon's finished string, never its source text.
  it('draws editor icons from their finished strings, not their source', () => {
    const leaked = Object.entries(artFiles()).filter(([, content]) => content.includes('${')).map(([name]) => name);

    expect(leaked).toEqual([]);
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

describe('CONTRIBUTING doors', () => {
  it('draws three cards: a bug, a question, a security problem', () => {
    const files = artFiles();

    expect(DOORS.map((door) => door.label)).toEqual(['Report a bug', 'Ask or suggest', 'Report a security problem']);
    expect(DOORS.map((door) => door.url)).toEqual([
      'https://github.com/JackUait/blok/issues',
      'https://github.com/JackUait/blok/discussions',
      './SECURITY.md',
    ]);

    for (const door of DOORS) {
      for (const theme of ['light', 'dark']) {
        const svg = files[`door-${door.id}-${theme}.svg`];

        expect(svg, door.id).toContain(`>${door.label}<`);
        expect(svg, door.id).toContain(`>${door.line}<`);
        expect(svg, door.id).toMatch(/color="#[0-9a-f]{6}" fill="none">/);
      }
    }
  });

  it('fills the line with the three cards, 8 apart', () => {
    const block = readmeBlocks().doors;
    const widths = [...block.matchAll(/width="([\d.]+)%"/g)].map((match) => Number(match[1]));
    const total = widths.reduce((sum, width) => sum + width, 0);

    expect(widths).toHaveLength(3);
    expect(total).toBeLessThanOrEqual(100);
    expect(total).toBeGreaterThan(99.5);
    expect(widthOf(artFiles()['door-bug-light.svg'])).toBe(280);
    expect(widthOf(artFiles()['door-security-light.svg'])).toBe(272);
  });
});

describe('CONTRIBUTING step headings', () => {
  it('draws six, with their quiet words', () => {
    const files = artFiles();

    expect(CONTRIBUTING_STEPS.map((step) => step.label)).toEqual(['Ask first', 'Set up', 'Make the change', 'Add tests', 'Commit', 'Open a pull request']);

    CONTRIBUTING_STEPS.forEach((step, at) => {
      expect(files[`cstep-${at + 1}-dark.svg`], step.label).toContain(`>${at + 1}<`);
      expect(files[`cstep-${at + 1}-dark.svg`], step.label).toContain(`>${step.label}<`);
    });

    expect(files['cstep-1-light.svg']).toContain('>for anything big<');
    expect(files['cstep-4-light.svg']).toContain('>and run them<');
  });
});

describe('CONTRIBUTING.md', () => {
  it('holds its generated blocks', () => {
    const blocks = readmeBlocks();

    expect(FILE_BLOCKS['CONTRIBUTING.md']).toEqual(['doors', 'foot']);

    for (const name of FILE_BLOCKS['CONTRIBUTING.md']) {
      const start = `<!-- art:${name}:start (drawn by scripts/generate-readme-art.mjs) -->`;
      const end = `<!-- art:${name}:end -->`;
      const from = CONTRIBUTING.indexOf(start);
      const to = CONTRIBUTING.indexOf(end);

      expect(from, name).toBeGreaterThan(-1);
      expect(to, name).toBeGreaterThan(from);
      expect(CONTRIBUTING.slice(from + start.length, to).trim(), name).toBe(blocks[name].trim());
    }
  });

  it('shows every step heading, in order, with words for a screen reader', () => {
    const order = CONTRIBUTING_STEPS.map((step, at) => CONTRIBUTING.indexOf(`./static/readme/cstep-${at + 1}-light.svg`));

    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);

    CONTRIBUTING_STEPS.forEach((step, at) => {
      expect(CONTRIBUTING).toContain(`alt="${at + 1}. ${[step.label, step.quiet].filter(Boolean).join(' ')}"`);
    });
  });

  it('gives the commands a contributor runs, and the commit format the hook checks', () => {
    for (const command of ['yarn install', 'yarn serve', 'yarn test', 'yarn lint']) {
      expect(CONTRIBUTING, command).toContain(command);
    }

    const commitlint = readFileSync(join(ROOT, 'commitlint.config.js'), 'utf-8');
    const sample = /^(\w+)\(\w+\): .+$/m.exec(CONTRIBUTING.slice(CONTRIBUTING.indexOf('cstep-5')));

    expect(sample).not.toBeNull();
    expect(commitlint).toContain(`'${sample?.[1]}'`);
    expect(commitlint).toContain("'header-max-length': [2, 'always', 100]");
    expect(CONTRIBUTING).toContain('100 characters');
  });
});

describe('SECURITY report button', () => {
  it('is one ink button that opens a private report', () => {
    const files = artFiles();
    const block = readmeBlocks().report;

    expect(REPORT.url).toBe('https://github.com/JackUait/blok/security/advisories/new');
    expect(block).toContain(`<a href="${REPORT.url}">`);
    expect(block).toContain(`alt="${REPORT.label}"`);
    expect(files['report-light.svg']).toContain(`>${REPORT.label}<`);
    expect(/<rect[^>]*fill="(#[0-9a-f]{6})"/.exec(files['report-light.svg'])?.[1]).toBe('#1f2328');
    expect(/<rect[^>]*fill="(#[0-9a-f]{6})"/.exec(files['report-dark.svg'])?.[1]).toBe('#f0f6fc');
  });
});

describe('SECURITY fact cards', () => {
  it('state the two promises: 5 business days, then 90 days', () => {
    const files = artFiles();

    expect(SECURITY_FACTS.map((fact) => fact.label)).toEqual(['Within 5 business days', 'Within 90 days of that']);
    expect(SECURITY_FACTS.map((fact) => fact.line)).toEqual(['You get an acknowledgment', 'A fix is released, or a public advisory is published']);

    for (const fact of SECURITY_FACTS) {
      expect(files[`fact-${fact.id}-dark.svg`], fact.id).toContain(`>${fact.label}<`);
      expect(files[`fact-${fact.id}-dark.svg`], fact.id).toContain(`>${fact.line}<`);
      expect(readmeBlocks().facts).toContain(`alt="${fact.label}: ${fact.line}"`);
    }
  });

  it('fill the line as two cards, 8 apart', () => {
    const widths = [...readmeBlocks().facts.matchAll(/width="([\d.]+)%"/g)].map((match) => Number(match[1]));

    expect(widths).toHaveLength(2);
    expect(widths[0] + widths[1]).toBeLessThanOrEqual(100);
    expect(widths[0] + widths[1]).toBeGreaterThan(99.5);
    expect(widthOf(artFiles()['fact-ack-light.svg'])).toBe(420);
    expect(widthOf(artFiles()['fact-fix-light.svg'])).toBe(412);
  });
});

describe('SECURITY.md', () => {
  it('holds its generated blocks', () => {
    const blocks = readmeBlocks();

    expect(FILE_BLOCKS['SECURITY.md']).toEqual(['report', 'facts', 'foot']);

    for (const name of FILE_BLOCKS['SECURITY.md']) {
      const start = `<!-- art:${name}:start (drawn by scripts/generate-readme-art.mjs) -->`;
      const end = `<!-- art:${name}:end -->`;
      const from = SECURITY.indexOf(start);
      const to = SECURITY.indexOf(end);

      expect(from, name).toBeGreaterThan(-1);
      expect(to, name).toBeGreaterThan(from);
      expect(SECURITY.slice(from + start.length, to).trim(), name).toBe(blocks[name].trim());
    }
  });

  // A picture is not enough for a promise: each one is also in the page's own words.
  it('keeps every promise and instruction of the policy in real text', () => {
    const text = SECURITY.replace(/<!-- art:[\s\S]*?:end -->/g, '').replace(/\s+/g, ' ');

    for (const phrase of [
      'https://github.com/JackUait/blok/security/advisories/new',
      'Security → Advisories → Report a vulnerability',
      'do **not** open a public issue, a discussion, or a pull request',
      'within **5 business days**',
      'within **90 days**',
      'the advisory is published anyway',
      'credit you in the advisory',
      'do not test against anyone else\'s live deployment',
      '**Only the current version receives fixes.**',
      'blok-server --no-unfurl',
      '`@bloklabs/core` and the framework adapters',
      'Out of scope:',
    ]) {
      expect(text, phrase).toContain(phrase);
    }
  });
});

describe('release.mjs and the README drawings', () => {
  const source = readFileSync(join(ROOT, 'scripts/release.mjs'), 'utf-8');

  it('does not redraw them: no drawing prints the version any more', () => {
    expect(source).not.toContain('generate-readme-art');

  });
});
