// Draws the buttons, cards, step headings and footer strip of README.md, CONTRIBUTING.md and SECURITY.md, and fills the blocks that show them.
// Usage: node scripts/generate-readme-art.mjs
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { stripTypeScriptTypes } from 'node:module';

import { BRAND_MARKS } from './readme-package-marks.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIRECTORY = 'static/readme';

const THEMES = {
  light: { page: '#ffffff', fill: '#f7f6f4', ink: '#1f2328', muted: '#6b6a65' },
  dark: { page: '#0d1117', fill: '#161b22', ink: '#f0f6fc', muted: '#9198a1' },
};

// An image cannot load a web font, so the text uses the reader's own.
const SANS = '-apple-system, BlinkMacSystemFont, \'Segoe UI\', \'Noto Sans\', Helvetica, Arial, sans-serif';
const LINE = 'fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"';

// The icon module, run. Its source builds icons from shared parts and builders, so only the finished strings are drawings.
const EDITOR_ICONS = (() => {
  const source = readFileSync(join(ROOT, 'src/components/icons/index.ts'), 'utf-8');
  const names = [...source.matchAll(/^export const (\w+)/gm)].map((match) => match[1]);
  const code = stripTypeScriptTypes(source).replace(/^export const /gm, 'const ');

  return new Function(`${code}\nreturn { ${names.join(', ')} };`)();
})();

/** The inside of a 20px icon from the editor's own set. */
function editorIcon(name) {
  const match = typeof EDITOR_ICONS[name] === 'string' ? /<svg[^>]*>([\s\S]*?)<\/svg>/.exec(EDITOR_ICONS[name]) : null;

  if (match === null) {
    throw new Error(`no icon ${name}`);
  }

  return match[1].replace(/\s+/g, ' ').trim();
}

const ICONS = {
  play: () => editorIcon('IconPlayerPlay20'),
  page: () => editorIcon('IconPage20'),
  code: () => editorIcon('IconCode20'),
  arrow: () => editorIcon('IconArrowRightSmall20'),
  fork: () => `<g ${LINE}><circle cx="6" cy="4.9" r="1.75"/><circle cx="14" cy="4.9" r="1.75"/><circle cx="10" cy="15.1" r="1.75"/><path d="M6 6.65V8a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V6.65M10 10v3.35"/></g>`,
  heart: () => `<path ${LINE} d="M10 16.5S3.5 12.8 3.5 8.3A3.3 3.3 0 0 1 10 6.9a3.3 3.3 0 0 1 6.5 1.4c0 4.5-6.5 8.2-6.5 8.2Z"/>`,
  bug: () => `<g ${LINE}><rect x="6.5" y="6.5" width="7" height="9.5" rx="3.5"/><path d="M7.75 6.5a2.25 2.25 0 0 1 4.5 0M3.5 9h3M13.5 9h3M3.5 13.5h3M13.5 13.5h3M10 9.5v6.5"/></g>`,
  idea: () => `<path ${LINE} d="M7.5 13.5a4.75 4.75 0 1 1 5 0V15h-5v-1.5ZM8 17.25h4"/>`,
  lock: () => `<g ${LINE}><rect x="4.5" y="9" width="11" height="7.5" rx="2"/><path d="M7 9V6.75a3 3 0 0 1 6 0V9"/></g>`,
  clock: () => `<g ${LINE}><circle cx="10" cy="10" r="6.75"/><path d="M10 6.25V10l2.5 1.75"/></g>`,
  shield: () => `<path ${LINE} d="M10 3 4.5 5.25v4.5c0 3.4 2.3 6 5.5 7.25 3.2-1.25 5.5-3.85 5.5-7.25v-4.5L10 3ZM7.75 10l1.6 1.6 3-3.2"/>`,
  scales: () => `<path ${LINE} d="M10 3.5v13M6.5 16.5h7M4.75 6h10.5M4.75 6 2.9 11a2 2 0 0 0 3.7 0L4.75 6ZM15.25 6 13.4 11a2 2 0 0 0 3.7 0L15.25 6Z"/>`,
};

// `text` is the label's width in the widest common system font, plus slack: the reader's font decides the real one.
export const BUTTONS = [
  { id: 'demo', label: 'Live demo', icon: 'play', url: 'https://blokeditor.com/demo', text: 74, primary: true },
  { id: 'docs', label: 'Docs', icon: 'page', url: 'https://blokeditor.com', text: 38 },
  { id: 'api', label: 'API reference', icon: 'code', url: 'https://blokeditor.com/docs', text: 98 },
  { id: 'migrate', label: 'Coming from Editor.js', icon: 'fork', url: 'https://blokeditor.com/migration', text: 156 },
];

export const FOOT_LINKS = [
  { id: 'docs', label: 'Docs', icon: 'page', url: 'https://blokeditor.com', text: 37 },
  { id: 'telegram', label: 'Telegram channel', mark: 'telegram', url: 'https://t.me/that_ai_guy', text: 124 },
  { id: 'contributing', label: 'Contributing', icon: 'heart', url: './CONTRIBUTING.md', text: 88 },
  { id: 'license', label: 'Apache-2.0', icon: 'scales', url: './LICENSE', text: 83 },
];

// `width` leaves room for the words in the reader's own font.
export const STEPS = [
  { label: 'Install', width: 100 },
  { label: 'Create the editor', width: 190 },
  { label: 'Save', quiet: 'what was written', width: 230 },
  { label: 'Load it back', width: 150 },
];

// The three reasons people open CONTRIBUTING.md.
export const DOORS = [
  { id: 'bug', label: 'Report a bug', line: 'Open an issue', icon: 'bug', url: 'https://github.com/JackUait/blok/issues' },
  { id: 'ask', label: 'Ask or suggest', line: 'Start a discussion', icon: 'idea', url: 'https://github.com/JackUait/blok/discussions' },
  { id: 'security', label: 'Report a security problem', line: 'See SECURITY.md', icon: 'lock', url: './SECURITY.md' },
];

export const CONTRIBUTING_STEPS = [
  { label: 'Ask first', quiet: 'for anything big', width: 240 },
  { label: 'Set up', width: 100 },
  { label: 'Make the change', width: 180 },
  { label: 'Add tests', quiet: 'and run them', width: 230 },
  { label: 'Commit', width: 110 },
  { label: 'Open a pull request', width: 200 },
];

// SECURITY.md's one action. `text` leaves room for the words in the reader's own font.
export const REPORT = { label: 'Report a vulnerability privately', url: 'https://github.com/JackUait/blok/security/advisories/new', text: 262 };

// The policy's two promises. The same words stand in SECURITY.md's text: a picture alone is not a promise.
export const SECURITY_FACTS = [
  { id: 'ack', label: 'Within 5 business days', line: 'You get an acknowledgment', icon: 'clock' },
  { id: 'fix', label: 'Within 90 days of that', line: 'A fix is released, or a public advisory is published', icon: 'shield' },
];

export const README_BLOCKS = ['buttons', 'try', 'foot'];
/** Which generated blocks each file holds. */
export const FILE_BLOCKS = { 'README.md': README_BLOCKS, 'CONTRIBUTING.md': ['doors', 'foot'], 'SECURITY.md': ['report', 'facts', 'foot'] };

const TRY = { label: 'Try it yourself', url: 'https://blokeditor.com/demo', text: 112 };
const GAP = 8;
// The footer is as wide as a row of package cards.
const ROW = 832;
const FOOT_HEIGHT = 60;

const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const round = (value) => Math.round(value * 1000) / 1000;
const BLINK = '<style>.eye{transform-box:fill-box;transform-origin:center;animation:blink 5.2s infinite}'
  + '@keyframes blink{0%,93%,100%{transform:scaleY(1)}96.5%{transform:scaleY(.08)}}'
  + '@media (prefers-reduced-motion: reduce){.eye{animation:none}}</style>';

function frame(width, height, label, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}" font-family="${SANS}">`
    + `<title>${esc(label)}</title>${body}</svg>\n`;
}

/** Blok, drawn in `body` with eyes cut in `hole`, fitted to `size` at x, y. */
function blok(x, y, size, body, hole) {
  return `<g transform="translate(${x} ${y}) scale(${round(size / 20)})" color="${body}">`
    + '<path d="M5.9 3.3c2 .5 2.9-2.8 1.4-2.6s-1 3.1 1.2 2.8c1.6-.2 2.2-2.2 1-2.2s-.7 2.5 1.3 2.3c1.6-.2 2.2-2.8 1-2.7s-.6 2.6 1 2.8c.6.1 1-.1 1.3-.5" fill="none" stroke="currentColor" stroke-width=".8" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<rect x="3.6" y="5.9" width="12.8" height="12.8" rx="3.6" fill="currentColor" stroke="currentColor" stroke-width="2.11" stroke-linejoin="round"/>'
    + `<rect class="eye" x="7" y="9.9" width="1.8" height="3.4" rx=".9" fill="${hole}"/>`
    + `<rect class="eye" x="11.2" y="9.9" width="1.8" height="3.4" rx=".9" fill="${hole}"/></g>`;
}

// The editor's icons keep fill="none" on their <svg>, which editorIcon() drops. Without it here they paint solid.
/** A brand mark from its 24 unit canvas, 16 across: the line icons' ink is about that wide in their 20 box. */
const mark = (name, x, y, color) => `<g transform="translate(${x + 2} ${y + 2}) scale(${round(16 / 24)})"><path fill="${color}" d="${BRAND_MARKS[name].d}"/></g>`;

const icon = (name, x, y, color) => `<g transform="translate(${x} ${y})" color="${color}" fill="none">${ICONS[name]()}</g>`;

function buttonSvg(button, theme, last) {
  const colors = THEMES[theme];
  const width = 10 + 20 + 6 + button.text + 14;
  const ink = button.primary ? colors.page : colors.ink;
  const body = `<rect width="${width}" height="36" rx="8" fill="${button.primary ? colors.ink : colors.fill}"/>`
    + icon(button.icon, 10, 8, ink)
    + `<text x="36" y="23" font-size="14" font-weight="600" fill="${ink}">${esc(button.label)}</text>`;

  return frame(width + (last ? 0 : GAP), 36, button.label, body);
}

function trySvg(theme) {
  const colors = THEMES[theme];
  const width = 16 + 26 + 8 + TRY.text + 8 + 20 + 18;
  const body = `${BLINK}<rect width="${width}" height="46" rx="10" fill="${colors.ink}"/>`
    + blok(16, 10, 26, colors.page, colors.ink)
    + `<text x="50" y="29" font-size="16" font-weight="600" fill="${colors.page}">${esc(TRY.label)}</text>`
    + icon('arrow', width - 18 - 20, 13, colors.page);

  return frame(width, 46, TRY.label, body);
}

/** A numbered step: the number on a plate, its name, and quiet words after it. */
function stepSvg(step, n, theme) {
  const colors = THEMES[theme];
  const quiet = step.quiet === undefined ? '' : `<tspan dx="5" font-weight="400" fill="${colors.muted}">${esc(step.quiet)}</tspan>`;
  const body = `<rect width="24" height="24" rx="6" fill="${colors.ink}"/>`
    + `<text x="12" y="16.6" font-size="13" font-weight="600" text-anchor="middle" fill="${colors.page}">${n}</text>`
    + `<text x="34" y="17.6" font-size="16" font-weight="600" fill="${colors.ink}">${esc(step.label)}${quiet}</text>`;

  return frame(step.width, 24, `${n}. ${[step.label, step.quiet].filter(Boolean).join(' ')}`, body);
}

/** A card in the look of the README's package cards: three to a row are 272 wide, two are 412. */
function doorSvg(door, theme, last, width = 272) {
  const colors = THEMES[theme];
  const body = `<rect width="${width}" height="68" rx="10" fill="${colors.fill}"/>`
    + `<rect x="12" y="14" width="40" height="40" rx="9" fill="${colors.ink}" fill-opacity=".14"/>`
    + icon(door.icon, 22, 24, colors.ink)
    + `<text x="64" y="31" font-size="14" font-weight="600" fill="${colors.ink}">${esc(door.label)}</text>`
    + `<text x="64" y="49" font-size="12" fill="${colors.muted}">${esc(door.line)}</text>`;

  return frame(width + (last ? 0 : GAP), 68, `${door.label}: ${door.line}`, body);
}

function reportSvg(theme) {
  const colors = THEMES[theme];
  const width = 16 + 20 + 8 + REPORT.text + 8 + 20 + 18;
  const body = `<rect width="${width}" height="46" rx="10" fill="${colors.ink}"/>`
    + icon('lock', 16, 13, colors.page)
    + `<text x="44" y="29" font-size="16" font-weight="600" fill="${colors.page}">${esc(REPORT.label)}</text>`
    + icon('arrow', width - 18 - 20, 13, colors.page);

  return frame(width, 46, REPORT.label, body);
}

const footLinkWidth = (link, last) => 14 + 20 + 6 + link.text + (last ? 14 : 0);
const footBlokWidth = () => ROW - FOOT_LINKS.reduce((sum, link, at) => sum + footLinkWidth(link, at === FOOT_LINKS.length - 1), 0);

/** A piece of the strip. Only the strip's two outer ends are round. */
function footPlate(width, end, fill) {
  const r = 12;
  const h = FOOT_HEIGHT;

  if (end === 'left') {
    return `<path data-end="left" fill="${fill}" d="M${r} 0H${width}V${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z"/>`;
  }

  if (end === 'right') {
    return `<path data-end="right" fill="${fill}" d="M0 0H${width - r}A${r} ${r} 0 0 1 ${width} ${r}V${h - r}A${r} ${r} 0 0 1 ${width - r} ${h}H0Z"/>`;
  }

  return `<rect width="${width}" height="${h}" fill="${fill}"/>`;
}

/** The README's own logo, fitted to `height`. Its drawing and motion come from the file, so the two never differ. */
function logo(theme, x, y, height) {
  const source = readFileSync(join(ROOT, `static/blok-logo-${theme}.svg`), 'utf-8');
  const open = /^<svg[^>]*>/.exec(source)[0];
  const [, , boxWidth, boxHeight] = /viewBox="([^"]+)"/.exec(open)[1].split(' ').map(Number);
  const inside = source.slice(open.length, source.lastIndexOf('</svg>')).replace(/<title>[^<]*<\/title>/, '');

  return `<svg x="${x}" y="${y}" width="${round(height * boxWidth / boxHeight)}" height="${height}" viewBox="${/viewBox="([^"]+)"/.exec(open)[1]}" color="${THEMES[theme].ink}" fill="currentColor">${inside}</svg>`;
}

function footBlokSvg(theme) {
  const width = footBlokWidth();

  return frame(width, FOOT_HEIGHT, 'Blok', footPlate(width, 'left', THEMES[theme].fill) + logo(theme, 18, 15, 30));
}

function footLinkSvg(link, theme, last) {
  const colors = THEMES[theme];
  const width = footLinkWidth(link, last);
  const body = footPlate(width, last ? 'right' : null, colors.fill)
    + (link.mark === undefined ? icon(link.icon, 14, 20, colors.ink) : mark(link.mark, 14, 20, colors.ink))
    + `<text x="40" y="35" font-size="14" font-weight="500" fill="${colors.ink}">${esc(link.label)}</text>`;

  return frame(width, FOOT_HEIGHT, link.label, body);
}

/**
 * Every drawing, by file name.
 * @returns {Record<string, string>}
 */
export function artFiles() {
  /** @type {Record<string, string>} */
  const files = {};

  for (const theme of Object.keys(THEMES)) {
    BUTTONS.forEach((button, at) => {
      files[`btn-${button.id}-${theme}.svg`] = buttonSvg(button, theme, at === BUTTONS.length - 1);
    });
    files[`try-${theme}.svg`] = trySvg(theme);

    STEPS.forEach((step, at) => {
      files[`step-${at + 1}-${theme}.svg`] = stepSvg(step, at + 1, theme);
    });
    CONTRIBUTING_STEPS.forEach((step, at) => {
      files[`cstep-${at + 1}-${theme}.svg`] = stepSvg(step, at + 1, theme);
    });
    DOORS.forEach((door, at) => {
      files[`door-${door.id}-${theme}.svg`] = doorSvg(door, theme, at === DOORS.length - 1);
    });
    files[`report-${theme}.svg`] = reportSvg(theme);
    SECURITY_FACTS.forEach((fact, at) => {
      files[`fact-${fact.id}-${theme}.svg`] = doorSvg(fact, theme, at === SECURITY_FACTS.length - 1, 412);
    });

    files[`foot-blok-${theme}.svg`] = footBlokSvg(theme);
    FOOT_LINKS.forEach((link, at) => {
      files[`foot-${link.id}-${theme}.svg`] = footLinkSvg(link, theme, at === FOOT_LINKS.length - 1);
    });
  }

  return files;
}

function picture(name, size, alt) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="./${DIRECTORY}/${name}-dark.svg">`
    + `<img ${size} alt="${esc(alt)}" src="./${DIRECTORY}/${name}-light.svg"></picture>`;
}

/**
 * The README's generated blocks, by name. Pictures in a row touch: a space between them would show.
 * @returns {Record<string, string>}
 */
export function readmeBlocks() {
  const files = artFiles();
  const widthOf = (name) => Number(/ width="([\d.]+)"/.exec(files[`${name}-light.svg`])[1]);
  const share = (name) => `width="${Math.floor(widthOf(name) / ROW * 10000) / 100}%"`;

  const buttons = BUTTONS
    .map((button) => `<a href="${button.url}">${picture(`btn-${button.id}`, `width="${widthOf(`btn-${button.id}`)}" height="36"`, button.label)}</a>`)
    .join('');
  const foot = `<a href="https://blokeditor.com">${picture('foot-blok', share('foot-blok'), 'Blok')}</a>`
    + FOOT_LINKS.map((link) => `<a href="${link.url}">${picture(`foot-${link.id}`, share(`foot-${link.id}`), link.label)}</a>`).join('');

  const doors = DOORS.map((door) => `<a href="${door.url}">${picture(`door-${door.id}`, share(`door-${door.id}`), `${door.label}: ${door.line}`)}</a>`).join('');

  const facts = SECURITY_FACTS.map((fact) => picture(`fact-${fact.id}`, share(`fact-${fact.id}`), `${fact.label}: ${fact.line}`)).join('');

  return {
    report: `<p align="center">\n<a href="${REPORT.url}">${picture('report', `width="${widthOf('report')}" height="46"`, REPORT.label)}</a>\n</p>`,
    facts: `<p>\n${facts}\n</p>`,
    doors: `<p>\n${doors}\n</p>`,
    buttons: `<p align="center">\n${buttons}\n</p>`,
    try: `<p align="center">\n<a href="${TRY.url}">${picture('try', `width="${widthOf('try')}" height="46"`, TRY.label)}</a>\n</p>`,
    foot: `<p>\n${foot}\n</p>`,
  };
}

const startOf = (name) => `<!-- art:${name}:start (drawn by scripts/generate-readme-art.mjs) -->`;
const endOf = (name) => `<!-- art:${name}:end -->`;

function main() {
  const directory = join(ROOT, DIRECTORY);
  const files = artFiles();

  mkdirSync(directory, { recursive: true });

  // Only the drawings are ours: the folder also holds screenshots.
  for (const name of readdirSync(directory)) {
    if (name.endsWith('.svg') && !(name in files)) {
      rmSync(join(directory, name));
    }
  }

  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(directory, name), content);
  }

  const blocks = readmeBlocks();

  for (const [file, names] of Object.entries(FILE_BLOCKS)) {
    const path = join(ROOT, file);
    const filled = names.reduce((text, name) => {
      const start = text.indexOf(startOf(name));
      const end = text.indexOf(endOf(name));

      if (start === -1 || end < start) {
        throw new Error(`${file} has no ${name} block to fill`);
      }

      return `${text.slice(0, start)}${startOf(name)}\n${blocks[name]}\n${text.slice(end)}`;
    }, readFileSync(path, 'utf-8'));

    writeFileSync(path, filled);
  }

  console.log(`wrote ${Object.keys(files).length} drawings`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
