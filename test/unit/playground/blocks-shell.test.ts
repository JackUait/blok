/**
 * The playground's Blocks shell: a gray page, one row of block tiles on top,
 * and every tab's content on a white sheet. Reads index.html and the page tree
 * stylesheet, since jsdom has no CSS.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');
const html = readFileSync(resolve(root, 'index.html'), 'utf-8');
const treeCss = readFileSync(resolve(root, 'src/playground/page-tree.css'), 'utf-8');
const doc = new DOMParser().parseFromString(html, 'text/html');

/** The body of the first rule whose whole selector is `selector`; a rule that only lists it with others does not count. */
const rule = (css: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = css.match(new RegExp(`(?:^|[}{>])\\s*(?:/\\*[\\s\\S]*?\\*/\\s*)*${escaped}\\s*\\{([^}]*)\\}`))?.[1];

  if (body === undefined) {
    throw new Error(`no rule for ${selector}`);
  }

  return body;
};

describe('playground Blocks shell — page and sheets', () => {
  it('paints a gray page, near black in dark', () => {
    expect(rule(html, ':root')).toMatch(/--pg-page:\s*#ecebe8/);
    expect(rule(html, 'body.dark-mode')).toMatch(/--pg-page:\s*#0e0f10/);
    expect(rule(html, 'body')).toMatch(/background-color:\s*var\(--pg-page\)/);
  });

  it('puts every tab on a rounded sheet', () => {
    const sheet = rule(html, '#main-content > [role="tabpanel"]');

    expect(sheet).toMatch(/background:\s*var\(--pg-sheet\)/);
    expect(sheet).toMatch(/border-radius:\s*28px/);
    expect(rule(html, ':root')).toMatch(/--pg-sheet:\s*#ffffff/);
    expect(rule(html, 'body.dark-mode')).toMatch(/--pg-sheet:\s*#191919/);
  });

  // The sheet fills the window while the editor loads, so nothing under it shows and then jumps.
  it('keeps a loading sheet as tall as the window under the tile row', () => {
    expect(rule(html, '#main-content > [role="tabpanel"]')).toMatch(/min-height:\s*calc\(100dvh - 108px\)/);
  });

  // The page scrolls under a frame fixed to the window, so the sheet's corners show at any scroll position.
  it('frames the sheet in the window, round at the bottom too', () => {
    const frame = rule(html, '.pg-sheet-frame');

    expect(doc.querySelector('.pg-sheet-frame')?.getAttribute('aria-hidden')).toBe('true');
    expect(frame).toMatch(/position:\s*fixed/);
    expect(frame).toMatch(/inset:\s*calc\(var\(--pg-header-height, 80px\) \+ 12px\) 16px 16px/);
    expect(frame).toMatch(/border-radius:\s*28px/);
    expect(frame).toMatch(/box-shadow:\s*0 0 0 100vmax var\(--pg-page\)/);
    expect(frame).toMatch(/pointer-events:\s*none/);
  });

  // A header that slides away would leave the frame hanging under an empty band.
  it('keeps the tile row in place while the page scrolls', () => {
    expect(html).not.toContain('is-hidden');
  });

  it('tells the frame how tall the tile row is, since the row wraps on narrow windows', () => {
    expect(html).toMatch(/new ResizeObserver\([\s\S]{0,200}--pg-header-height/);
  });

  it('has no footer', () => {
    expect(doc.querySelector('footer')).toBeNull();
    expect(html).not.toContain('playground-footer');
  });
});

describe('playground Blocks shell — tile row', () => {
  const header = doc.querySelector('.playground-header');

  it('lays the tiles out in one row, 16px from the window', () => {
    const body = rule(html, '.playground-header');

    expect(body).toMatch(/display:\s*flex/);
    expect(body).toMatch(/gap:\s*12px/);
    expect(body).toMatch(/padding:\s*16px 16px 0/);
    expect(body).toMatch(/background:\s*var\(--pg-page\)/);
  });

  it('shows Blok himself on an ink tile, in yellow', () => {
    const brand = rule(html, '.playground-wordmark');

    expect(brand).toMatch(/background:\s*var\(--pg-brand\)/);
    expect(brand).toMatch(/border-radius:\s*20px/);
    expect(brand).toMatch(/height:\s*64px/);
    expect(rule(html, ':root')).toMatch(/--pg-brand:\s*#1f2328/);
    expect(header?.querySelector('.playground-wordmark [data-blok-character-part="body"]')?.getAttribute('fill')).toBe('#ffcf33');
    expect(header?.querySelectorAll('.playground-wordmark .playground-wordmark__eye')).toHaveLength(2);
  });

  it('lets Blok blink, unless motion is reduced', () => {
    expect(rule(html, '.playground-wordmark__eye')).toMatch(/animation:\s*pg-blink/);
    expect(html).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.playground-wordmark__eye\s*\{\s*animation:\s*none/);
  });

  it('turns his eyes toward the pointer, landing once', () => {
    const eye = rule(html, '.playground-wordmark__eye');

    expect(eye).toMatch(/translate:\s*calc\(var\(--pg-gaze-x, 0\) \* 1px\) calc\(var\(--pg-gaze-y, 0\) \* 1px\)/);
    expect(eye).toMatch(/transition:\s*translate 220ms cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
    expect(html).toMatch(/mountHeaderGaze\(document\.querySelector\('\.playground-wordmark__blok'\)\)/);
  });

  it('keeps the tabs in the row, on a tile of their own', () => {
    const nav = rule(html, '.playground-nav');

    expect(nav).not.toMatch(/position:\s*absolute/);
    expect(nav).toMatch(/border-radius:\s*20px/);
    expect(nav).toMatch(/background:\s*var\(--pg-sheet\)/);
  });

  // Two ink shapes side by side: the selected tab's pill is as tall and as round as the lockup tile.
  it('makes the selected tab the same size and shape as the lockup tile', () => {
    const pill = rule(html, '.playground-nav__pill');

    expect(rule(html, '.playground-nav')).toMatch(/padding:\s*0;/);
    expect(rule(html, '.playground-tab')).toMatch(/height:\s*64px/);
    expect(rule(html, '.playground-tab')).toMatch(/border-radius:\s*20px/);
    expect(pill).toMatch(/top:\s*0;/);
    expect(pill).toMatch(/bottom:\s*0;/);
    expect(pill).toMatch(/border-radius:\s*20px/);
  });

  it('draws tab icons in full ink', () => {
    expect(rule(html, '.playground-tab__icon')).not.toMatch(/opacity/);
  });

  it('never lets a nav pill fly past its tab', () => {
    const curves = [...html.matchAll(/\.playground-nav__pill[^{]*\{([^}]*)\}/g)]
      .flatMap(([, body]) => [...body.matchAll(/cubic-bezier\(([^)]*)\)/g)].map(([, points]) => points.split(',').map(Number)));

    expect(curves.length).toBeGreaterThan(0);
    for (const [, y1, , y2] of curves) {
      expect(y1).toBeLessThanOrEqual(1);
      expect(y2).toBeLessThanOrEqual(1);
    }
  });

  it('holds Pages, Settings and History as tiles in the row', () => {
    expect(header?.querySelector('#pg-pages-slot')).not.toBeNull();
    expect(header?.querySelector('#settings-tab')?.textContent?.trim()).toBe('Settings');
    expect(header?.querySelector('#pg-history-tile #pg-history-button')).not.toBeNull();
  });

  it('colors the three tiles yellow, blue and pink', () => {
    expect(rule(treeCss, '.pg-pages-tab')).toMatch(/background:\s*#ffcf33/);
    expect(rule(html, '#settings-tab')).toMatch(/background:\s*#6db3ff/);
    expect(rule(html, '.pg-history-tile')).toMatch(/background:\s*#ff86b0/);
  });

  it('rings an open tile in ink', () => {
    expect(rule(html, '#settings-tab[aria-expanded="true"]')).toMatch(/box-shadow:\s*inset 0 0 0 3px/);
    expect(rule(treeCss, '.pg-pages-tab[aria-expanded="true"]')).toMatch(/box-shadow:\s*inset 0 0 0 3px/);
  });

  // The spacer would push Pages and Settings to the far right and leave History alone on a row.
  it('packs the tiles to the left once the row wraps', () => {
    expect(html).toMatch(/@media \(max-width: 1199px\)\s*\{[^@]*\.playground-header__gap\s*\{\s*display:\s*none/);
  });

  it('stacks the release under the title, as History stacks its last edit', () => {
    expect(header?.querySelector('.playground-wordmark__text > .playground-wordmark__title + .playground-wordmark__meta')).not.toBeNull();
    expect(rule(html, '.playground-wordmark__text')).toMatch(/flex-direction:\s*column/);
  });

  it('sets Pages, Settings and History in the type of the tabs', () => {
    for (const body of [rule(treeCss, '.pg-pages-tab'), rule(html, '#settings-tab'), rule(html, '.pg-history-tile .pg-history-button')]) {
      expect(body).toMatch(/font-family:\s*var\(--pg-font\)/);
      expect(body).toMatch(/font-size:\s*15px/);
      expect(body).toMatch(/font-weight:\s*600/);
    }
  });

  it('gives Settings and History a 16px icon, as the tabs have', () => {
    expect(header?.querySelector('#settings-tab .pg-tile__icon[data-icon="IconSliders16"]')).not.toBeNull();
    expect(header?.querySelector('#pg-history-tile .pg-tile__icon[data-icon="IconClock16"]')).not.toBeNull();
    expect(html).toMatch(/header\.querySelectorAll\('\.pg-tile__icon\[data-icon\]'\)\.forEach\(\(slot\) => \{\s*slot\.innerHTML = Icons\[slot\.dataset\.icon\];/);
  });

  // Measured on the Editor tab with Pages and History showing: the row needs 1472px with icons, 1240 without, about 1160 tightened. The rest is room for presence faces.
  it('drops the icons before the row runs out of room', () => {
    expect(html).toMatch(/@media \(max-width: 1549px\)\s*\{\s*\.playground-tab__icon,\s*\.pg-tile__icon\s*\{\s*display:\s*none/);
  });

  it('tightens the tiles before the row wraps', () => {
    expect(html).toMatch(/@media \(max-width: 1319px\)\s*\{[^@]*\.playground-tab\s*\{\s*padding:\s*0 10px/);
  });

  it('hides the History tile with its button', () => {
    expect(html).toMatch(/\.pg-history-tile:has\(> \.pg-history-button\[hidden\]\)\s*\{\s*display:\s*none/);
  });
});

describe('playground Blocks shell — panels', () => {
  it('opens Settings as a blue block under the tile row', () => {
    const panel = rule(html, '#settings-panel');

    expect(panel).toMatch(/background:\s*#6db3ff/);
    expect(panel).toMatch(/border-radius:\s*28px/);
    expect(panel).toMatch(/top:\s*92px/);
    expect(panel).toMatch(/right:\s*16px/);
    expect(panel).toMatch(/width:\s*340px/);
  });

  it('keeps the Settings block blue in dark', () => {
    expect(html).not.toMatch(/\.dark-mode #settings-panel\s*\{/);
  });

  // A slide in from the window edge belongs to the old drawer.
  it('does not slide Settings in from the side', () => {
    expect(rule(html, '#settings-panel.is-closed')).not.toMatch(/translateX/);
    expect(doc.querySelector('#settings-panel')?.getAttribute('style')).toBeNull();
  });

  it('fills a switched-on mode with ink', () => {
    expect(rule(html, '.mode-tile:has(input:checked)')).toMatch(/background:\s*var\(--pg-block-ink\)/);
  });

  it('keeps the scroll area clear of the block corners', () => {
    expect(doc.querySelector('#settings-panel > .settings-scroll')).not.toBeNull();
    expect(rule(html, '.settings-scroll')).toMatch(/margin-bottom:\s*28px/);
    expect(rule(html, '#settings-panel')).not.toMatch(/overflow/);
  });

  it('links to GitHub from Settings', () => {
    expect(doc.querySelector('#settings-panel a[href="https://github.com/JackUait/blok"]')).not.toBeNull();
  });

  it('opens Pages as a yellow block in the same place', () => {
    const panel = rule(treeCss, '.pg-pages-panel');

    expect(panel).toMatch(/background:\s*#ffcf33/);
    expect(panel).toMatch(/border-radius:\s*28px/);
    expect(panel).toMatch(/top:\s*92px/);
    expect(panel).toMatch(/right:\s*16px/);
    expect(panel).toMatch(/width:\s*300px/);
  });

  it('fills the open page row with ink', () => {
    expect(rule(treeCss, '.pg-tree-link[aria-current="page"]')).toMatch(/background:\s*var\(--pg-tree-ink\)/);
  });

  it('draws panel icons in full ink', () => {
    expect(html).not.toMatch(/\.tool-chip[^{]*\{[^}]*opacity:\s*0\.\d/);
    expect(rule(treeCss, '.pg-tree-icon')).toMatch(/color:\s*inherit/);
  });
});
