// The Blok logo: "Bl", Blok himself as the o, "k". Pure numbers and markup, no DOM,
// so the docs header, the prerendered page and the README picture share one drawing.
// The explicit `.ts` endings let scripts/generate-readme-logo.mjs import this file with plain node.
import { EYE_HEIGHT, EYE_WIDTH, EYE_X, EYE_Y, LOOPS } from './character/drawing.ts';
import { LETTERS } from './letters.ts';

/** Letter spacing, in font units. Applied after every letter, as CSS does. */
const TRACK = -20;
/** Air between him and the letters beside him. */
const GAP = 50;
/** His body in his own 20-unit box: `drawing.ts` draws it from 3.6 to 16.4 across and 5.9 to 18.7 down. */
const BODY = { x: 3.6, y: 5.9, size: 12.8, rx: 3.6 };
/** His loops are 1.5 units wide: a wider pen fills them in. */
const DOODLE_PEN_MAX = 0.8;

const bodyHeight = 0.8 * LETTERS.capHeight;
// A line past 22% of his height would close his face up.
const line = Math.min(LETTERS.stem, bodyHeight * 0.22);
const unit = (bodyHeight - line) / BODY.size;
const wordEnd = LETTERS.B.advance + LETTERS.l.advance + 2 * TRACK;
const bodyLeft = wordEnd + GAP;

/** Everything is in font units: 1000 to the em, the baseline at y = 0, y growing downward. */
export const LOGO = {
  /** The outer height of his body. */
  bodyHeight,
  line,
  /** One unit of his 20-unit box. */
  unit,
  /** His line in his own units. */
  lineUnits: line / unit,
  lStart: LETTERS.B.advance + TRACK,
  wordEnd,
  kStart: bodyLeft + bodyHeight + GAP,
  /** Where his 20-unit box starts. */
  characterLeft: bodyLeft - (BODY.x * unit - line / 2),
  characterTop: -((BODY.y + BODY.size) * unit + line / 2),
  characterSize: 20 * unit,
  /** The picture's frame. The capitals sit in its middle, so a row centres on the letters. */
  box: { x: 80, y: -850, width: 2130, height: 919 },
} as const;

const round = (value: number): string => String(Number(value.toFixed(3)));

const letter = (name: 'B' | 'l' | 'k', x: number): string =>
  `<path data-letter="${name}" transform="translate(${round(x)} 0) scale(1 -1)" d="${LETTERS[name].d}"/>`;

/** B, l and k, filled with the current colour. */
export const lettersMarkup = (): string => letter('B', 0) + letter('l', LOGO.lStart) + letter('k', LOGO.kStart);

const characterInner = (maskId: string): string => {
  const pen = round(LOGO.lineUnits);
  const eyes = EYE_X.map(
    (x) =>
      `<rect class="eye" data-blok-character-cut="eye" x="${x - EYE_WIDTH / 2}" y="${round(EYE_Y - EYE_HEIGHT / 2)}" width="${EYE_WIDTH}" height="${round(EYE_HEIGHT)}" rx="${round(EYE_WIDTH / 2)}" fill="#000"/>`,
  ).join('');
  return (
    `<path data-blok-character-part="doodle" d="${LOOPS}" fill="none" stroke="currentColor" stroke-width="${round(Math.min(LOGO.lineUnits * 0.65, DOODLE_PEN_MAX))}" stroke-linecap="round" stroke-linejoin="round"/>` +
    // Black in a mask is a hole: his eyes are cut out of his filled body.
    `<mask id="${maskId}" maskUnits="userSpaceOnUse" x="-10" y="-10" width="40" height="40"><rect x="-10" y="-10" width="40" height="40" fill="#fff"/><g class="face" data-blok-character-cut="face">${eyes}</g></mask>` +
    `<g data-blok-character-part="body"><rect x="${BODY.x}" y="${BODY.y}" width="${BODY.size}" height="${BODY.size}" rx="${BODY.rx}" mask="url(#${maskId})" fill="currentColor" stroke="currentColor" stroke-width="${pen}" stroke-linejoin="round"/></g>`
  );
};

/** Blok at rest, as a still picture. The page shows it until his rig takes over. */
export const characterMarkup = (): string =>
  `<svg data-blok-character="rest" viewBox="0 0 20 20" overflow="visible" aria-hidden="true" focusable="false">${characterInner('blok-logo-cut')}</svg>`;

const README_INK = { light: '#1f2328', dark: '#f0f6fc' } as const;

// A picture cannot see the pointer, so he only loops: a blink, and a look around.
const README_STYLE =
  '.eye{transform-box:fill-box;transform-origin:center;animation:blink 5.2s infinite}' +
  '.face{animation:look 11s cubic-bezier(.3,0,.2,1) infinite}' +
  '@keyframes blink{0%,93%,100%{transform:scaleY(1)}96.5%{transform:scaleY(.08)}}' +
  '@keyframes look{0%,16%{transform:translate(0,0)}20%,38%{transform:translate(1.5px,-.3px)}42%,58%{transform:translate(-1.5px,.2px)}62%,78%{transform:translate(.4px,-1px)}84%,100%{transform:translate(0,0)}}' +
  '@media (prefers-reduced-motion: reduce){.eye,.face{animation:none}}';

// His body with its line and a hair of air: at 16px his doodle is a grey smear, so the tiniest icon shows his body only.
const BODY_ONLY_BOX = (() => {
  const edge = BODY.x - LOGO.lineUnits / 2 - 0.1;
  const top = BODY.y - LOGO.lineUnits / 2 - 0.1;
  return `${round(edge)} ${round(top)} ${round(20 - 2 * edge)} ${round(20 - 2 * edge)}`;
})();

/**
 * Blok alone, for square spots: favicons and app icons. `ink` is a fixed colour; without it he follows the browser's theme.
 * `doodle: false` crops to his body for the smallest icons.
 */
export const markSvg = (ink?: string, { doodle = true } = {}): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${doodle ? '0 0 20 20' : BODY_ONLY_BOX}" role="img" aria-label="Blok" fill="currentColor"${ink === undefined ? '' : ` color="${ink}"`}>` +
  (ink === undefined
    ? `<style>svg{color:${README_INK.light}}@media (prefers-color-scheme: dark){svg{color:${README_INK.dark}}}</style>`
    : '') +
  characterInner('cut') +
  '</svg>\n';

/** The browser tab icon. */
export const faviconSvg = (): string => markSvg();

/** The whole logo as one file, for the README. `theme` picks the ink for GitHub's light or dark page. */
export const readmeLogoSvg = (theme: keyof typeof README_INK): string => {
  const { x, y, width, height } = LOGO.box;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${width} ${height}" width="${width / 10}" height="${round(height / 10)}" role="img" aria-label="Blok" color="${README_INK[theme]}" fill="currentColor">` +
    `<title>Blok</title><style>${README_STYLE}</style>` +
    lettersMarkup() +
    `<g transform="translate(${round(LOGO.characterLeft)} ${round(LOGO.characterTop)}) scale(${round(LOGO.unit)})">${characterInner('cut')}</g>` +
    '</svg>\n'
  );
};
