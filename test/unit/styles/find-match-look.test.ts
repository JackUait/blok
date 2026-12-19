import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';
import { resolveThemed } from './helpers/notion-color';

// jsdom has no CSS, so these read the authored source.
const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8');
const find = read('find.css');
const colors = read('colors.css');

/** A token's light, system dark and forced dark colours. */
const themed = (token: string): string[] => resolveThemed(Array<string>(3).fill(`var(${token})`));

/** The body of the first rule in `css` whose selector list is exactly `selector`. */
const rule = (css: string, selector: string): string => {
  const start = css.indexOf(`\n${selector} {`);

  return start === -1 ? '' : css.slice(start, css.indexOf('}', start));
};

const ROOTS = ':where(:root, [data-blok-interface], [data-blok-popover], [data-blok-top-layer]:not([data-blok-interface] *))';

/** Every value a token is given, in source order: light, dark by system, dark by attribute. */
const values = (token: string): string[] => [...colors.matchAll(new RegExp(`${token}: ([^;]+);`, 'g'))].map((match) => match[1]);

describe('find match look', () => {
  it('fills every match with the soft marker yellow', () => {
    expect(rule(find, `${ROOTS}::highlight(blok-find-match)`)).toContain('background-color: var(--blok-find-highlight-match-unselected-fill, rgba(255, 212, 0, 0.42));');
    expect(themed('--blok-find-highlight-match-unselected-fill')).toEqual(['rgba(255, 205, 56, 0.4)', 'rgb(68, 65, 55)', 'rgb(68, 65, 55)']);
  });

  it('fills the current match solid and turns its text to dark ink', () => {
    const active = rule(find, `${ROOTS}::highlight(blok-find-match-active)`);

    expect(active).toContain('background-color: var(--blok-find-highlight-match-selected-fill, #ffd84d);');
    expect(active).toContain('color: var(--blok-text-find-match, #1f1a00);');
    expect(themed('--blok-find-highlight-match-selected-fill')).toEqual(Array<string>(3).fill('rgba(255, 205, 56, 0.902)'));
    // One ink for both themes: the fill under it is yellow either way.
    expect(themed('--blok-text-find-match')).toEqual(Array<string>(3).fill('rgb(31, 26, 0)'));
  });

  it('has a colour of its own for the line between touching matches', () => {
    expect(rule(find, '[data-blok-find-seam]')).toContain('background: var(--blok-yellow-line-accent);');
    expect(themed('--blok-yellow-line-accent')).toEqual(Array<string>(3).fill('rgb(216, 163, 47)'));
  });

  it('no longer rings the current match', () => {
    expect(find).not.toContain('lens');
    expect(colors).not.toContain('--blok-find-lens-ring');
  });

  it('draws a round end in the 2px beside the fill, in the fill\'s colour', () => {
    const cap = rule(find, '[data-blok-find-cap]');

    expect(cap).toContain('background: var(--blok-find-highlight-match-unselected-fill);');
    expect(cap).toContain('border-radius: var(--blok-radius-control-sm);');
    // Twice the corner wide, or the browser shrinks the corner to fit the box.
    expect(cap).toContain('width: calc(2 * var(--blok-radius-control-sm));');
    expect(rule(find, '[data-blok-find-cap="left"]')).toContain('clip-path: inset(0 calc(100% - 2px) 0 0);');
    expect(rule(find, '[data-blok-find-cap="right"]')).toContain('clip-path: inset(0 0 0 calc(100% - 2px));');
    expect(rule(find, '[data-blok-find-cap][data-blok-find-cap-solid]')).toContain('background: var(--blok-find-highlight-match-selected-fill);');
  });

  it('makes the seam line 2px wide', () => {
    expect(rule(find, '[data-blok-find-seam]')).toContain('width: 2px;');
  });

  it('keeps a PDF page\'s own text showing through the current match', () => {
    const pdf = rule(read('file.css'), '.blok-file-preview-pdf-text::highlight(blok-find-match-active)');

    // The page is a picture under clear text: a solid fill would cover the word, and ink would draw it twice.
    expect(pdf).toContain('color: transparent;');
    expect(pdf).toContain('background-color: var(--blok-orange-fill-strong-overlay);');
    // See-through, so the page's own text shows.
    themed('--blok-orange-fill-strong-overlay').forEach((color) => expect(color).toMatch(/^rgba\(/));
  });
});

describe('replace preview look: new first', () => {
  const mark = '[data-blok-find-preview-mark]';

  it('greys and strikes the old word, with no fill', () => {
    const old = rule(find, '[data-blok-find-preview-old]');

    expect(old).toContain('color: var(--blok-text-soft);');
    expect(old).toContain('text-decoration: line-through;');
    expect(old).not.toContain('background');
  });

  it('gives the new word the soft stroke, 2px past the text on each side', () => {
    const stroke = rule(find, mark);

    // --blok-space-0-5 is 2px: as far as a drawn round end reaches past a fill.
    expect(stroke).toContain('padding: 0 var(--blok-space-0-5);');
    expect(stroke).toContain('margin: 0 calc(-1 * var(--blok-space-0-5));');
    expect(stroke).toContain('border-radius: var(--blok-radius-control-sm);');
    expect(stroke).toContain('background-color: var(--blok-find-highlight-match-unselected-fill);');
    expect(values('--blok-space-0-5')).toEqual(['2px']);
  });

  it('sets the new word 3px off the struck one', () => {
    expect(rule(find, '[data-blok-find-preview-new]')).toContain('margin-inline-start: var(--blok-space-0-75);');
    expect(values('--blok-space-0-75')).toEqual(['3px']);
  });

  it('fills the current new word solid, with dark ink', () => {
    const current = rule(find, `${mark}[data-blok-find-preview-current]`);

    expect(current).toContain('background-size: 100% 100%;');
    expect(current).toContain('color: var(--blok-text-find-match);');
    // The solid colour is a layer over the soft one, so it can be drawn across.
    expect(rule(find, mark)).toContain('background-image: linear-gradient(var(--blok-find-highlight-match-selected-fill), var(--blok-find-highlight-match-selected-fill));');
    expect(rule(find, mark)).toContain('background-size: 0 0;');
  });

  it('passes the stroke in 220ms with no overshoot, from the side the reader came from', () => {
    const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';

    expect(rule(find, `${mark}[data-blok-find-preview-arrive]`)).toContain(`animation: blok-find-pass-in 220ms ${ease};`);
    expect(rule(find, `${mark}[data-blok-find-preview-leave]`)).toContain(`animation: blok-find-pass-out 220ms ${ease};`);
    expect(rule(find, `${mark}[data-blok-find-preview-anchor="right"]`)).toContain('background-position: right;');
    expect(find).toMatch(/@keyframes blok-find-pass-in \{\s*from \{[^}]*background-size: 0% 100%;/);
    expect(find).toMatch(/@keyframes blok-find-pass-out \{\s*from \{[^}]*background-size: 100% 100%;[^}]*\}\s*to \{[^}]*background-size: 0% 100%;/);
  });

  it('keeps the struck word readable when it carries the stroke itself', () => {
    expect(rule(find, `[data-blok-find-preview-old]${mark}`)).toContain('color: inherit;');
  });

  it('stands still under reduced motion', () => {
    const reduced = find.slice(find.indexOf('@media (prefers-reduced-motion: reduce)'));

    expect(reduced).toContain('[data-blok-find-preview-mark]');
  });
});
