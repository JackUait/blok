// Draws the README's package cards and writes the README block that shows them.
// Usage: node scripts/generate-readme-packages.mjs
// The core card carries the version, so `yarn release` runs this after the bump.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BRAND_MARKS } from './readme-package-marks.mjs';

const NPM = 'https://www.npmjs.com/package/';
const NUGET = 'https://www.nuget.org/packages/';
const GO = 'https://pkg.go.dev/github.com/JackUait/blok/packages/server/go/v3';

/** One group per README row label; `rows` are the lines of cards under it. */
export const GROUPS = [
  { label: null, rows: [[
    { id: 'core', name: '@bloklabs/core', icon: 'blok', url: `${NPM}@bloklabs/core`, line: 'The editor. Works with any framework, or without one.' },
  ]] },
  { label: 'Frontend framework', rows: [[
    { id: 'react', name: '@bloklabs/react', icon: 'react', url: `${NPM}@bloklabs/react`, line: 'React components and hooks' },
    { id: 'vue', name: '@bloklabs/vue', icon: 'vue', url: `${NPM}@bloklabs/vue`, line: 'Vue 3 components, composables' },
    { id: 'angular', name: '@bloklabs/angular', icon: 'angular', url: `${NPM}@bloklabs/angular`, line: 'Standalone Angular components' },
  ]] },
  { label: 'Server', rows: [[
    { id: 'server', name: '@bloklabs/server', icon: 'server', url: `${NPM}@bloklabs/server`, line: 'For any backend. Run with npx' },
    { id: 'docker', name: 'blok-server', icon: 'docker', url: 'https://github.com/JackUait/blok/pkgs/container/blok-server', line: 'For any backend, in Docker' },
  ], [
    { id: 'go-server', name: 'blokserver', icon: 'go', url: `${GO}/blokserver`, line: 'For Go: a module or a binary' },
    { id: 'rust-server', name: 'blok-server', icon: 'rust', url: 'https://crates.io/crates/blok-server', line: 'For Rust: a crate or a binary' },
  ], [
    { id: 'aspnetcore', name: 'Blok.Server.AspNetCore', icon: 'dotnet', url: `${NUGET}Blok.Server.AspNetCore`, line: 'The server\'s routes, mounted in your ASP.NET Core app' },
    { id: 'dotnet-server', name: 'Blok.Server', icon: 'nuget', url: `${NUGET}Blok.Server`, line: 'Converts documents in any .NET app. No web server' },
  ]] },
  { label: 'MCP server', rows: [[
    { id: 'mcp', name: '@bloklabs/mcp', icon: 'mcp', url: `${NPM}@bloklabs/mcp`, line: 'For Node. Run it with npx' },
    { id: 'rust-mcp', name: 'blok-mcp', icon: 'rust', url: 'https://crates.io/crates/blok-mcp', line: 'Rust crate: install or embed' },
    { id: 'go-mcp', name: 'blokmcp', icon: 'go', url: `${GO}/blokmcp`, line: 'Go: install or embed' },
  ], [
    { id: 'dotnet-mcp', name: 'Blok.Mcp', icon: 'dotnet', url: `${NUGET}Blok.Mcp`, line: 'A ready program. Install it as a .NET tool and run it' },
    { id: 'aspnetcore-mcp', name: 'Blok.Server.Mcp', icon: 'nuget', url: `${NUGET}Blok.Server.Mcp`, line: 'An MCP endpoint, mounted in your ASP.NET Core app' },
  ]] },
  { label: 'Helpers', rows: [[
    { id: 'presets', name: '@bloklabs/presets', icon: 'upload', url: `${NPM}@bloklabs/presets`, line: 'File uploads to S3, Supabase, Cloudinary or IndexedDB' },
    { id: 'cli', name: '@bloklabs/cli', icon: 'cli', url: `${NPM}@bloklabs/cli`, line: 'Turns old HTML and Google Docs into Blok blocks' },
  ]] },
];

export const README_START = '<!-- packages:start (drawn by scripts/generate-readme-packages.mjs) -->';
export const README_END = '<!-- packages:end -->';

// A row is 832 wide: three cards of 272 or two of 412, 8 apart.
const ROW = 832;
const GAP = 8;

const THEMES = {
  light: {
    fill: '#f7f6f4', rule: '#e6e4e0', ink: '#1f2328', muted: '#6b6a65', pink: '#d83a61', pinkPlate: '#fdeef2',
    brand: { react: '#149eca', vue: '#41b883', docker: '#2496ed', go: '#00add8', dotnet: '#512bd4', nuget: '#004880' },
  },
  dark: {
    fill: '#161b22', rule: '#30363d', ink: '#f0f6fc', muted: '#9198a1', pink: '#f2698a', pinkPlate: '#2b1d22',
    brand: { react: '#61dafb', vue: '#41b883', docker: '#2496ed', go: '#00add8', dotnet: '#9c86f0', nuget: '#5aa9e6' },
  },
};

// An image cannot load a web font, so the text uses the reader's own.
const SANS = '-apple-system, BlinkMacSystemFont, \'Segoe UI\', \'Noto Sans\', Helvetica, Arial, sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, \'SF Mono\', Menlo, Consolas, \'Liberation Mono\', monospace';

const LINE = 'fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"';

/** Blok Line drawings on a 20 unit canvas. */
const LINE_ICONS = {
  upload: `<path d="M10 11.75V3.5M6.5 7 10 3.5l3.5 3.5M3.5 13v1a2.5 2.5 0 0 0 2.5 2.5h8a2.5 2.5 0 0 0 2.5-2.5v-1" ${LINE}/>`,
  server: `<g ${LINE}><rect x="3.5" y="4" width="13" height="5" rx="1.5"/><rect x="3.5" y="11" width="13" height="5" rx="1.5"/><path d="M6.5 6.5h.01M6.5 13.5h.01"/></g>`,
  cli: `<path d="M4.5 6.5 8 10l-3.5 3.5M10.5 14h5" ${LINE}/>`,
};

const DOODLE = 'M5.9 3.3c2 .5 2.9-2.8 1.4-2.6s-1 3.1 1.2 2.8c1.6-.2 2.2-2.2 1-2.2s-.7 2.5 1.3 2.3c1.6-.2 2.2-2.8 1-2.7s-.6 2.6 1 2.8c.6.1 1-.1 1.3-.5';

const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const round = (value) => Number(value.toFixed(3));

/** `share` of `over` painted on `under`, as one solid colour. */
function mix(over, under, share) {
  const channel = (hex, at) => parseInt(hex.slice(at, at + 2), 16);
  const blend = (at) => Math.round(channel(over, at) * share + channel(under, at) * (1 - share)).toString(16).padStart(2, '0');

  return `#${blend(1)}${blend(3)}${blend(5)}`;
}

/** The plate under an icon, and the icon fitted to `size` at its centre. */
function plate(icon, x, y, side, size, radius, theme) {
  const colors = THEMES[theme];
  const color = colors.brand[icon] ?? colors.ink;
  const centre = [x + side / 2, y + side / 2];
  const back = `<rect x="${x}" y="${y}" width="${side}" height="${side}" rx="${radius}" fill="${color}" fill-opacity=".14"/>`;

  if (icon === 'blok') {
    const k = round(size / 17.5);
    // The eyes are holes: they take the colour of the plate behind him.
    const hole = mix(colors.ink, colors.fill, 0.14);

    return `${back}<g transform="translate(${round(centre[0] - 10 * k)} ${round(centre[1] - 10 * k)}) scale(${k})">`
      + `<path data-part="doodle" d="${DOODLE}" fill="none" stroke="currentColor" stroke-width=".8" stroke-linecap="round" stroke-linejoin="round"/>`
      + '<rect x="3.6" y="5.9" width="12.8" height="12.8" rx="3.6" fill="currentColor" stroke="currentColor" stroke-width="2.11" stroke-linejoin="round"/>'
      + `<rect class="eye" x="7" y="9.9" width="1.8" height="3.4" rx=".9" fill="${hole}"/>`
      + `<rect class="eye" x="11.2" y="9.9" width="1.8" height="3.4" rx=".9" fill="${hole}"/></g>`;
  }

  if (LINE_ICONS[icon] !== undefined) {
    const k = round(size / 16);

    return `${back}<g transform="translate(${round(centre[0] - 10 * k)} ${round(centre[1] - 10 * k)}) scale(${k})">${LINE_ICONS[icon]}</g>`;
  }

  const mark = BRAND_MARKS[icon];
  const [bx, by, bw, bh] = mark.box;
  // A wide mark (Go, .NET) may run 30% past the box so it does not shrink to a sliver.
  const k = round(Math.min(size * 1.3 / bw, size / bh));

  return `${back}<path transform="translate(${round(centre[0] - (bx + bw / 2) * k)} ${round(centre[1] - (by + bh / 2) * k)}) scale(${k})" d="${mark.d}" fill="${color}"/>`;
}

/** The package name; an npm scope is printed quiet so the name stands out. */
function nameText(name, x, y, size, theme) {
  const scope = name.match(/^(@bloklabs\/)(.+)$/);
  const open = `<text x="${x}" y="${y}" font-size="${size}" font-weight="600">`;

  return scope === null
    ? `${open}${esc(name)}</text>`
    : `${open}<tspan font-weight="400" fill="${THEMES[theme].muted}">${scope[1]}</tspan>${scope[2]}</text>`;
}

function frame(width, height, label, body, theme, extra = '') {
  const colors = THEMES[theme];

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}" color="${colors.ink}" fill="${colors.ink}" font-family="${SANS}">`
    + `<title>${esc(label)}</title>${extra}${body}</svg>\n`;
}

function coreSvg(card, theme, version) {
  const colors = THEMES[theme];
  const height = 92;
  const commandWidth = 232;
  const commandX = ROW - 20 - commandWidth;
  const style = '<style>.eye{transform-box:fill-box;transform-origin:center;animation:blink 5.2s infinite}'
    + '@keyframes blink{0%,93%,100%{transform:scaleY(1)}96.5%{transform:scaleY(.08)}}'
    + '@media (prefers-reduced-motion: reduce){.eye{animation:none}}</style>';
  const body = `<rect width="${ROW}" height="${height}" rx="12" fill="${colors.fill}"/>`
    + plate('blok', 18, 18, 56, 40, 12, theme)
    + nameText(card.name, 90, 41, 18, theme)
    + `<rect x="240" y="26" width="52" height="20" rx="10" fill="${colors.pinkPlate}"/>`
    + `<text x="266" y="40" font-size="11.5" font-weight="600" text-anchor="middle" fill="${colors.pink}">v${esc(version)}</text>`
    + `<text x="90" y="63" font-size="13.5" fill="${colors.muted}">${esc(card.line)}</text>`
    + `<rect x="${commandX}" y="29" width="${commandWidth}" height="34" rx="8" fill="${mix(colors.ink, colors.fill, 0.14)}"/>`
    + `<text x="${commandX + 14}" y="51" font-size="12.5" font-weight="600" font-family="${MONO}" fill="${colors.muted}">$</text>`
    + `<text x="${commandX + 30}" y="51" font-size="12.5" font-weight="600" font-family="${MONO}">npm install ${esc(card.name)}</text>`;

  return frame(ROW, height, `${card.name} ${version}: ${card.line}`, body, theme, style);
}

/**
 * A card's own width and the clear space baked into its image: `gap` on the right
 * (none on a row's last card) and `top` above. GitHub's line gap gives 3 under a row
 * label and 6 between rows, so 5 and 2 make both 8.
 */
function cardBox(card) {
  for (const group of GROUPS) {
    for (const row of group.rows) {
      const at = row.indexOf(card);

      if (at !== -1) {
        const width = (ROW - GAP * (row.length - 1)) / row.length;

        return { width, gap: at === row.length - 1 ? 0 : GAP, top: group.rows.indexOf(row) === 0 ? 5 : 2 };
      }
    }
  }

  throw new Error(`card ${card.id} is in no row`);
}

export function cardSvg(card, theme, version) {
  if (card.id === 'core') {
    return coreSvg(card, theme, version);
  }

  const colors = THEMES[theme];
  const { width, gap, top } = cardBox(card);
  const height = 68;
  const body = `<g transform="translate(0 ${top})"><rect width="${width}" height="${height}" rx="10" fill="${colors.fill}"/>`
    + plate(card.icon, 12, 14, 40, 22, 9, theme)
    + nameText(card.name, 64, 31, 14, theme)
    + `<text x="64" y="49" font-size="12" fill="${colors.muted}">${esc(card.line)}</text></g>`;

  return frame(width + gap, height + top, `${card.name}: ${card.line}`, body, theme);
}

/** Every file under static/packages, by name. */
export function packageFiles(version) {
  const files = {};

  for (const card of GROUPS.flatMap((group) => group.rows.flat())) {
    for (const theme of Object.keys(THEMES)) {
      files[`${card.id}-${theme}.svg`] = cardSvg(card, theme, version);
    }
  }

  // 9 clear under the line. The image hangs from its bottom edge, so each clear unit
  // moves the line up: GitHub's 39 above and 22 below become 30 and 31.
  for (const [theme, colors] of Object.entries(THEMES)) {
    files[`rule-${theme}.svg`] = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ROW} 10" width="${ROW}" height="10" aria-hidden="true"><rect width="${ROW}" height="1" fill="${colors.rule}"/></svg>\n`;
  }

  return files;
}

function picture(card, version) {
  const { width, gap } = cardBox(card);
  // Rounded down, so a row's shares never add up past 100% and wrap.
  const share = Math.floor((width + gap) / ROW * 10000) / 100;
  const alt = card.id === 'core' ? `${card.name} ${version}: ${card.line}` : `${card.name}: ${card.line}`;

  return `<a href="${card.url}"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/${card.id}-dark.svg">`
    + `<img width="${share}%" alt="${esc(alt)}" src="./static/packages/${card.id}-light.svg"></picture></a>`;
}

/** The README block. Cards in a row touch: the gap is inside the images. */
export function readmeBlock(version) {
  const groups = GROUPS.map((group) => {
    const rows = group.rows.map((row) => row.map((card) => picture(card, version)).join('')).join('<br>\n');

    return group.label === null ? `<p>\n${rows}\n</p>` : `<p>\n<b>${group.label}</b><br>\n${rows}\n</p>`;
  });

  // The line under the logo. A markdown `---` is 4px thick on GitHub.
  const rule = '<p>\n<picture><source media="(prefers-color-scheme: dark)" srcset="./static/packages/rule-dark.svg">'
    + '<img width="100%" alt="" src="./static/packages/rule-light.svg"></picture>\n</p>';

  return `${README_START}\n${[rule, ...groups].join('\n\n')}\n${README_END}`;
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'));
  const directory = join(root, 'static/packages');
  const files = packageFiles(version);

  mkdirSync(directory, { recursive: true });

  for (const name of readdirSync(directory)) {
    if (!(name in files)) {
      rmSync(join(directory, name));
    }
  }

  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(directory, name), content);
  }

  const readmePath = join(root, 'README.md');
  const readme = readFileSync(readmePath, 'utf-8');
  const start = readme.indexOf(README_START);
  const end = readme.indexOf(README_END);

  if (start === -1 || end < start) {
    throw new Error('README.md has no packages block to fill');
  }

  writeFileSync(readmePath, readme.slice(0, start) + readmeBlock(version) + readme.slice(end + README_END.length));
  console.log(`wrote ${Object.keys(files).length} cards for ${version}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
