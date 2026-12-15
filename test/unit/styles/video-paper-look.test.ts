/**
 * The Paper look: the bar and the settings card are cut from the same card as
 * Blok's menus, and the frame matches an image block. jsdom has no CSS, so this reads the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(readFileSync(resolve(__dirname, '../../../src/styles/video.css'), 'utf-8'));
const colors = strip(readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf-8'));

const block = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`));

  return match?.[1] ?? '';
};

const T = '[data-blok-tool="video"]';
const BAR = `${T} .blok-video-controls__bar`;
// The card floating over the bar. In a capsule the same element sits in the sheet and keeps its glass.
const CARD = `${T} .blok-video-inner > .blok-video-controls__menu`;

describe('video frame', () => {
  it('rounds the frame like an image block', () => {
    expect(colors).toMatch(/--blok-radius-player: var\(--blok-radius-10\);/);
  });

  it('casts no shadow at rest or on hover', () => {
    expect(block(`${T} .blok-video-media`)).not.toContain('box-shadow');
    expect(css).not.toContain('--blok-video-shadow-hover');
    expect(block(`${T} .blok-video-error-state`)).not.toContain('box-shadow');
  });
});

describe('video paper bar', () => {
  it('is a floating bar: page fill, hairline, soft shadow, no glass', () => {
    const bar = block(BAR);

    expect(bar).toContain('background: var(--blok-popover-fill)');
    expect(bar).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(bar).toContain('border-radius: var(--blok-radius-control-lg)');
    expect(bar).not.toContain('backdrop-filter');
  });

  it('sits 8px from the frame, with 4px of padding and 2px between parts', () => {
    const bar = block(BAR);

    expect(bar).toContain('left: var(--blok-space-2)');
    expect(bar).toContain('right: var(--blok-space-2)');
    expect(bar).toContain('bottom: var(--blok-space-2)');
    expect(bar).toContain('padding: var(--blok-space-1)');
    expect(bar).toContain('gap: var(--blok-space-0-5)');
  });

  it('draws its parts in the menu ink, on the bar and in the card', () => {
    expect(block(`${T} .blok-video-controls__btn`)).toContain('color: var(--blok-icon)');
    expect(block(`${T} .blok-video-controls__time`)).toContain('color: var(--blok-text-soft)');
    expect(block(`${T} .blok-video-controls__btn:hover`)).toContain('background: var(--blok-fill-row-hover-overlay)');
    expect(block(`${T} .blok-video-controls__seek`)).toContain('var(--blok-icon) var(--blok-seek-pct)');
    expect(block(`${T} .blok-video-controls__seek::-webkit-slider-thumb`)).toContain('background: var(--blok-icon)');
    expect(block(`${T} .blok-video-controls__seek-wrap::before`)).toContain('background: var(--blok-line-strong-overlay)');
  });

  it('has 28px buttons nested in the bar\'s corner', () => {
    const btn = block(`${T} .blok-video-controls__btn`);

    expect(btn).toContain('width: 28px; height: 28px');
    // The pill is only a fallback for a button outside any bar.
    expect(btn).toContain('border-radius: var(--blok-radius-inner, var(--blok-radius-pill))');
    expect(block(BAR)).toContain('--blok-radius-inner: max(var(--blok-radius-floor), calc(var(--blok-radius-control-lg) - var(--blok-space-1)))');
  });

  it('gives play no disc of its own', () => {
    expect(css).not.toMatch(/\.blok-video-controls__btn\[data-action="play-toggle"\]\s*\{[^}]*island-play-bg/);
    expect(css).not.toMatch(/\.blok-video-controls__btn\[data-action="play-toggle"\]\s*\{[^}]*width: 36px/);
  });

  it('ends the progress line 2px before the gear', () => {
    expect(block(`${BAR} .blok-video-controls__seek-wrap`)).toContain('margin-inline: 0 var(--blok-space-0-5)');
    expect(block(`${T} .blok-video-controls__time`)).toContain('padding-inline: var(--blok-space-0-5) var(--blok-space-1-5)');
  });

  it('casts the menu card shadow, on the bar and on the card', () => {
    expect(block(BAR)).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(colors).not.toMatch(/--blok-video-paper-(?:menu-)?shadow:/);
  });
});

describe('video settings card', () => {
  it('is a 264px menu card with 10px air and 10px corners', () => {
    const menu = block(CARD);

    expect(block(`${T} .blok-video-controls__menu`)).toContain('min-width: 264px');
    expect(menu).toContain('padding: var(--blok-space-2-5)');
    expect(menu).toContain('border-radius: var(--blok-radius-surface)');
    expect(menu).toContain('background: var(--blok-popover-fill)');
    expect(menu).toContain('font-size: 14px');
    expect(menu).toContain('font-weight: 400');
    expect(menu).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(block(`${CARD}::before,\n${CARD}::after`)).toContain('content: none');
  });

  it('has 28px rows with gray icons pulled onto the ink line', () => {
    const row = block(`${CARD} .blok-video-controls__menu-row`);
    const icon = block(`${CARD} .blok-video-controls__menu-icon,\n${CARD} .blok-video-controls__menu-row:hover .blok-video-controls__menu-icon`);

    expect(row).toContain('min-height: 28px');
    expect(row).toContain('padding: var(--blok-space-0-5) var(--blok-space-2)');
    expect(row).toContain('gap: var(--blok-space-2)');
    expect(icon).toContain('color: var(--blok-icon-soft)');
    // 3px: the drawing's inset.
    expect(icon).toContain('margin-inline-start: calc(-1 * var(--blok-space-0-75))');
  });

  it('reserves the widest speed in the heading, so the card never changes width with the speed', () => {
    const value = block(`${T} .blok-video-controls__menu-head .blok-video-controls__menu-value`);
    const sizer = block(`${T} .blok-video-controls__menu-head .blok-video-controls__menu-value::before`);

    expect(value).toContain('display: inline-flex');
    expect(value).toContain('flex-direction: column');
    expect(value).toContain('align-items: flex-end');
    expect(sizer).toContain('content: attr(data-widest)');
    expect(sizer).toContain('height: 0');
    expect(sizer).toContain('visibility: hidden');
  });

  it('runs the dividing line to the card edges', () => {
    expect(block(`${CARD} .blok-video-controls__menu-divider`)).toContain('margin: var(--blok-space-1-5) calc(-1 * var(--blok-space-2-5))');
  });

  it('tucks the wire and its scale under the label, past the icon', () => {
    const box = block(`${T} .blok-video-controls__speed-box`);

    expect(box).toContain('padding-inline: var(--blok-space-2)');
    // 20px + 3px = 23px: the 18px icon pulled 3px out, plus the 8px row gap.
    expect(box).toContain('margin-inline-start: calc(var(--blok-space-5) + var(--blok-space-0-75))');
  });

  it('paints the Loop switch with the shared switch colours', () => {
    expect(block(`${CARD} .blok-video-controls__switch`)).toContain('background: var(--blok-switcher-toggle-desktop-track-bg)');
    expect(block(`${CARD} .blok-video-controls__menu-row[aria-checked="true"] .blok-video-controls__switch`)).toContain('background: var(--blok-blue-fill-switch)');
  });

  it('does not slide the bead: it jumps from peg to peg', () => {
    const bead = block(`${T} .blok-video-controls__peg-bead`);

    expect(bead).not.toContain('transition');
    expect(block(`${T} .blok-video-controls__peg-lit`)).not.toContain('transition');
  });

  it('places pegs, bead and scale from one formula, a bead\'s half-width in from each end', () => {
    const at = 'left: calc(7px + (100% - 14px) * var(--blok-speed-at, 0))';

    expect(block(`${T} .blok-video-controls__peg`)).toContain(at);
    expect(block(`${T} .blok-video-controls__peg-bead`)).toContain(at);
    expect(block(`${T} .blok-video-controls__speed-preset`)).toContain(at);
  });

  it('ends the wire at its end pegs, with no fading tails', () => {
    expect(css).not.toContain('peg-tail');
    expect(block(`${T} .blok-video-controls__peg-dim`)).toContain('left: 7px');
    expect(block(`${T} .blok-video-controls__peg-dim`)).toContain('right: 7px');
  });
});

describe('video centre play on paper', () => {
  const FULL = `${T} .blok-video-inner:not([data-capsule])`;
  const CENTRE = `${FULL} .blok-video-controls__center`;

  it('is a 56px disc cut from the bar\'s card, with an ink glyph', () => {
    const centre = block(CENTRE);

    expect(centre).toContain('width: 56px; height: 56px');
    expect(centre).toContain('background: var(--blok-popover-fill)');
    expect(centre).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(centre).toContain('color: var(--blok-icon)');
    expect(centre).toContain('backdrop-filter: none');
  });

  it('grows a little under the pointer and gives under a press', () => {
    expect(block(`${CENTRE}:hover`)).toContain('transform: translate(-50%, -50%) scale(1.05)');
    expect(block(`${CENTRE}:active`)).toContain('transform: translate(-50%, -50%) scale(0.93)');
  });

  it('shrinks away in 200ms and grows back in 380ms, landing once', () => {
    expect(block(`${CENTRE}.is-leaving`)).toContain('animation: blok-video-center-out 200ms ease-in forwards');
    expect(block(`${CENTRE}.is-entering`)).toContain('animation: blok-video-center-in 380ms var(--blok-ease-popover) both');
    expect(css).toMatch(/@keyframes blok-video-center-out\s*\{\s*to\s*\{[^}]*opacity: 0;[^}]*scale\(0\.6\)/);
    expect(css).toMatch(/@keyframes blok-video-center-in\s*\{\s*from\s*\{[^}]*opacity: 0;[^}]*scale\(0\.6\)/);
  });

  it('keeps the bar down over a paused full-size video: hover brings it up only while it plays', () => {
    expect(css).toContain(`${FULL}[data-played="true"][data-playing="true"]:hover .blok-video-controls__bar`);
    expect(css).toContain(`${T} .blok-video-inner[data-capsule][data-played="true"]:hover .blok-video-controls__bar`);
    expect(css).not.toContain(`${T} .blok-video-inner[data-played="true"]:hover .blok-video-controls__bar`);
  });

  it('never hides the disc on hover: only a capsule\'s centre button steps aside', () => {
    expect(css).not.toContain(`${T} .blok-video-inner[data-played="true"]:hover .blok-video-controls__center`);
    expect(block(`${T} .blok-video-inner[data-capsule][data-played="true"]:hover .blok-video-controls__center:not(:focus-visible)`)).toContain('opacity: 0');
  });

  it('stills the disc for a reader who asked for less motion', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*\.blok-video-controls__center\.is-entering[^{]*\{[^}]*animation: none/);
  });
});

describe('video small player on paper (the quick row)', () => {
  const C = `${T} .blok-video-inner[data-capsule]`;
  const CAPSULE = `${C} .blok-video-controls__bar .blok-video-controls__seek-wrap`;
  const SHEET = `${T} .blok-video-controls__sheet`;

  it('draws every bar in the menu ink, capsule included', () => {
    expect(block(`${T} .blok-video-controls__btn`)).toContain('color: var(--blok-icon)');
    expect(block(`${C} .blok-video-controls__btn[data-action="play-toggle"]`)).toContain('color: var(--blok-icon)');
    expect(block(`${C} .blok-video-controls__time`)).toContain('color: var(--blok-text-soft)');
  });

  it('cuts the capsule from the card: 10px corners, page fill, no glass', () => {
    const capsule = block(CAPSULE);

    expect(capsule).toContain('border-radius: var(--blok-radius-surface)');
    expect(capsule).toContain('background: var(--blok-popover-fill)');
    expect(capsule).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(capsule).not.toContain('backdrop-filter');
    expect(block(`${CAPSULE}::before`)).toContain('background: color-mix(in srgb, var(--blok-line-strong-overlay) 10%, transparent)');
  });

  it('joins the corner buttons into one card of 28px buttons', () => {
    const buttons = block(`${C} .blok-video-controls__btn[data-action="fullscreen"],\n${C} .blok-video-controls__btn[data-action="mute-toggle"],\n${C} .blok-video-controls__btn[data-action="gear"]`);
    const card = block(`${C} .blok-video-controls__bar > .blok-video-controls__menu-wrap::before`);

    expect(buttons).toContain('width: 28px; height: 28px');
    expect(buttons).not.toContain('backdrop-filter');
    expect(card).toContain('background: var(--blok-popover-fill)');
    expect(card).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(card).toContain('border-radius: var(--blok-radius-surface)');
  });

  it('lays the tiles where the capsule is, with no layer over the picture', () => {
    const sheet = block(SHEET);

    expect(sheet).toContain('inset-inline: var(--blok-space-2-5)');
    expect(sheet).toContain('bottom: var(--blok-space-2-5)');
    expect(sheet).toContain('height: 36px');
    expect(sheet).not.toContain('inset: 0');
    expect(sheet).not.toContain('background');
  });

  it('makes the row a paper card of 28px tiles in one line', () => {
    const tiles = block(`${T} .blok-video-controls__tiles`);
    const tile = block(`${T} .blok-video-controls__tile`);

    expect(tiles).toContain('grid-auto-flow: column');
    expect(tiles).toContain('grid-auto-columns: 1fr');
    expect(tiles).toContain('gap: var(--blok-space-0-5)');
    expect(tile).toContain('height: 28px');
    expect(tile).toContain('background: transparent');
    expect(tile).toContain('font-size: 12px');
    expect(tile).toContain('font-weight: 600');
  });

  it('marks a tile that is on with the neutral fill, never a colour of its own', () => {
    const on = block(`${T} .blok-video-controls__tile[aria-checked="true"]`);

    expect(on).toContain('background: var(--blok-fill-hover-overlay)');
    expect(on).not.toMatch(/#[0-9a-f]{3,6}|rgb|toggle-on|accent|focus-ring/i);
    expect(on).not.toContain('color:');
  });

  it('takes the capsule away while the row is up, and keeps the corner card', () => {
    const gone = block(`${C} .blok-video-controls:has(.blok-video-controls__sheet:not([hidden])) .blok-video-controls__bar > :is(.blok-video-controls__seek-wrap, .blok-video-controls__time, [data-action="play-toggle"])`);

    expect(gone).toContain('opacity: 0');
    expect(gone).toContain('pointer-events: none');
    expect(css).not.toMatch(/has\(\.blok-video-controls__sheet:not\(\[hidden\]\)\) \.blok-video-controls__bar \{ --blok-video-bar-on: 0; \}/);
  });

  it('shows the sound tile only where the corner has no room for mute', () => {
    expect(block(`${T} .blok-video-controls__tile[data-action="tile-sound"]`)).toContain('display: none');
    expect(block(`${T} .blok-video-inner[data-tier="tiny"] .blok-video-controls__tile[data-action="tile-sound"]`)).toContain('display: grid');
  });

  it('has no sheet rows, frame layout or glass card left', () => {
    ['data-sheet=', 'data-sheet-content', 'data-sheet-rows', 'blok-video-controls__sheet-close', 'blok-video-controls__menu-chevron', 'blok-video-controls__menu-back'].forEach((gone) => expect(css).not.toContain(gone));
  });

  it('gives the small centre play the same paper disc', () => {
    expect(block(`${T} .blok-video-controls__center`)).toContain('background: var(--blok-popover-fill)');
    expect(block(`${T} .blok-video-controls__center`)).not.toContain('backdrop-filter: blur');
  });
});


describe('video flash on a small player', () => {
  const BURST = `${T} .blok-video-controls__burst`;

  it('is the paused disc: paper card, ink glyph, 48px', () => {
    const base = block(BURST);

    expect(base).toContain('width: 48px; height: 48px');
    expect(base).toContain('background: var(--blok-popover-fill)');
    expect(base).toContain('color: var(--blok-text)');
    expect(base).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(base).not.toContain('backdrop-filter');
    expect(base).not.toContain('--blok-video-burst-');
  });

  it('grows in to full size once, holds, and sinks away, with a still glyph', () => {
    expect(block(`${BURST}.is-active`)).toContain('animation: blok-video-burst 520ms ease forwards');
    expect(css).toMatch(/@keyframes blok-video-burst\s*\{\s*0%\s*\{\s*opacity: 0; transform: translate\(-50%, -50%\) scale\(0\.7\); \}\s*22%\s*\{\s*opacity: 1; transform: translate\(-50%, -50%\) scale\(1\); \}\s*70%\s*\{\s*opacity: 1; transform: translate\(-50%, -50%\) scale\(1\); \}\s*100%\s*\{\s*opacity: 0; transform: translate\(-50%, -50%\) scale\(0\.9\); \}\s*\}/);
    expect(css).not.toContain('blok-video-burst-glyph');
  });

  it('steps down with the disc on the small tier', () => {
    const small = `${T} .blok-video-inner[data-tier="small"] .blok-video-controls__burst`;

    expect(block(small)).toContain('width: 40px; height: 40px');
    expect(block(`${small} svg`)).toContain('width: 20px; height: 20px');
    expect(block(`${small} svg [stroke-width]`)).toContain('stroke-width: 1.25px');
  });
});
