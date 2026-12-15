/**
 * Capsule: below 400px the player trades the bar for one paper capsule that is
 * the scrubber, with the few other buttons in a small card in the top corner.
 * jsdom has no CSS, so this reads the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(readFileSync(resolve(__dirname, '../../../src/styles/video.css'), 'utf-8'));

const block = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|[},])\\s*${escaped}\\s*(?:,[^{]*)?\\{([^}]*)\\}`));

  return match?.[1] ?? '';
};

const T = '[data-blok-tool="video"]';
const C = `${T} .blok-video-inner[data-capsule]`;
const tier = (name: string): string => `${T} .blok-video-inner[data-tier="${name}"]`;
const WRAP = '.blok-video-controls__bar .blok-video-controls__seek-wrap';

describe('video capsule — narrow player', () => {
  it('never scales controls with the player width', () => {
    expect(css).not.toMatch(/\d(cqw|cqi|cqh|cqmin|cqmax)\b/);
  });

  it('dissolves the bar, so each part can sit where the capsule needs it', () => {
    expect(block(`${C} .blok-video-controls__bar`)).toContain('display: contents');
    expect(block(`${C} .blok-video-controls__bar > *`)).toContain('position: absolute');
  });

  it('brings every part up on the same signal as the bar', () => {
    const part = block(`${C} .blok-video-controls__bar > *`);

    expect(part).toContain('opacity: var(--blok-video-bar-on, 0)');
    expect(block(`${T} .blok-video-controls__bar`)).toContain('--blok-video-bar-on: 0');
    expect(block(`${C}[data-played="true"]:hover .blok-video-controls__bar`)).toContain('--blok-video-bar-on: 1');
    expect(block(`${T} .blok-video-inner[data-controls-hidden="true"] .blok-video-controls__bar`)).toContain('--blok-video-bar-on: 0');
    expect(block(`${T} .blok-video-inner[data-theater-morphing="true"] .blok-video-controls__bar`)).toContain('--blok-video-bar-on: 0');
  });

  it('fades the capsule and its parts in place, with no spring past the mark', () => {
    for (const rule of [block(`${C} .blok-video-controls__bar > *`), block(`${C} ${WRAP}`)]) {
      expect(rule).not.toMatch(/^\s*(translate|scale):/m);
      expect(rule).not.toMatch(/(translate|scale) \d+ms/);
    }
  });

  it('makes the scrubber the paper capsule', () => {
    const wrap = block(`${C} ${WRAP}`);

    expect(wrap).toContain('height: 36px');
    expect(wrap).toContain('inset-inline: var(--blok-space-2-5)');
    expect(wrap).toContain('bottom: var(--blok-space-2-5)');
    expect(wrap).toContain('border-radius: var(--blok-radius-surface)');
    expect(wrap).toContain('background: var(--blok-popover-fill)');
    expect(wrap).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(wrap).not.toContain('backdrop-filter');
  });

  it('fills the capsule up to the playhead, cut straight', () => {
    const fill = block(`${C} ${WRAP}::before`);

    expect(fill).toContain('inset: 0');
    expect(fill).toContain('border-radius: inherit');
    expect(fill).toContain('clip-path: inset(0 calc(100% - var(--blok-seek-pct, 0%)) 0 0)');
  });

  it('lets a drag anywhere on the capsule scrub: the range covers it, unseen', () => {
    const range = block(`${C} ${WRAP} .blok-video-controls__seek`);

    expect(range).toContain('inset: 0');
    expect(range).toContain('height: 100%');
    expect(range).toContain('opacity: 0');
  });

  it('swells the capsule while it is held', () => {
    const held = block(`${C} ${WRAP}:active`);

    expect(held).toContain('height: 44px');
    expect(held).toContain('inset-inline: var(--blok-space-1-5)');
    expect(held).toContain('bottom: var(--blok-space-1-5)');
  });

  it('keeps play and the time above the capsule, and lets a drag pass through the time', () => {
    const play = block(`${C} .blok-video-controls__btn[data-action="play-toggle"]`);
    const time = block(`${C} .blok-video-controls__time`);

    expect(play).toContain('z-index: 1');
    expect(play).toContain('background: transparent');
    // 28px in a 36px capsule: 4px clear above and below.
    expect(play).toContain('width: 28px; height: 28px');
    expect(play).toContain('bottom: calc(var(--blok-space-2-5) + var(--blok-space-1))');
    expect(time).toContain('z-index: 1');
    expect(time).toContain('pointer-events: none');
    expect(time).toContain('color: var(--blok-text-soft)');
    expect(time).not.toContain('font-weight');
    expect(block(`${C} [data-role="time-total"]`)).toContain('display: none');
  });

  it('moves mute, settings and full screen to the top corner, 30px apart, over one card', () => {
    const BAR = `${C} .blok-video-controls__bar >`;
    const dots = block(`${BAR} .blok-video-controls__menu-wrap`);

    expect(block(`${C} .blok-video-controls__menu-wrap`)).toContain('top: var(--blok-space-3)');
    expect(block(`${C} .blok-video-controls__menu-wrap`)).toContain('z-index: 1');
    expect(block(`${BAR} .blok-video-controls__btn[data-action="fullscreen"]`)).toContain('inset-inline-end: var(--blok-space-3)');
    expect(block(`${BAR} .blok-video-controls__volume-wrap`)).toContain('inset-inline-end: calc(var(--blok-space-3) + 30px)');
    expect(dots).toContain('inset-inline-end: calc(var(--blok-space-3) + 60px)');
    // Under its two neighbours, so the card it draws stays behind them.
    expect(dots).toContain('z-index: 0');
    expect(block(`${BAR} .blok-video-controls__menu-wrap::before`)).toContain('inset-inline-end: calc(-1 * (var(--blok-space-1) + 60px))');
  });

  it('gives the corner buttons no glass of their own: 28px, a fill only on hover', () => {
    const button = block(`${C} .blok-video-controls__btn[data-action="gear"]`);

    expect(button).toContain('width: 28px; height: 28px');
    expect(button).not.toContain('background');
    expect(button).not.toContain('backdrop-filter');
    expect(block(`${C} .blok-video-controls__btn[data-action="gear"]:hover`)).toContain('background: var(--blok-fill-row-hover-overlay)');
  });

  it('moves the hold-to-speed badge below the corner card', () => {
    expect(block(`${C} .blok-video-controls__speed`)).toContain('top: calc(2 * var(--blok-space-2) + 36px)');
  });

  it('keeps the three dots level while the card is open: only the gear turns', () => {
    expect(block(`${C} .blok-video-controls__btn[data-action="gear"][aria-expanded="true"] svg`)).toContain('transform: none');
  });

  it('drops what a capsule has no room for', () => {
    const gone = [
      '.blok-video-controls__buffered',
      '.blok-video-controls__seek-tooltip',
      '.blok-video-controls__volume',
      '.blok-video-controls__btn[data-action="theater"]',
      '.blok-video-controls__btn[data-action="picture-in-picture"]',
    ];

    for (const part of gone) {
      expect(block(`${C} ${part}`), part).toContain('display: none');
    }
  });

  it('keeps the three dots at every size', () => {
    expect(css).not.toMatch(/data-tier="(small|tiny)"\][^{]*__menu-wrap[^{]*\{[^}]*display: none/);
  });

  it('moves the three dots next to full screen below 180px, where mute is gone', () => {
    const DOTS = `${tier('tiny')} .blok-video-controls__bar > .blok-video-controls__menu-wrap`;

    expect(block(DOTS)).toContain('inset-inline-end: calc(var(--blok-space-3) + 30px)');
    expect(block(`${DOTS}::before`)).toContain('inset-inline-end: calc(-1 * (var(--blok-space-1) + 30px))');
  });

  it('fades the time and mute out below 180px, and takes them out of reach', () => {
    for (const part of ['.blok-video-controls__time', '.blok-video-controls__volume-wrap']) {
      const gone = block(`${tier('tiny')} ${part}`);

      expect(gone, part).toContain('opacity: 0');
      expect(gone, part).toContain('visibility: hidden');
      expect(gone, part).not.toContain('display: none');
    }
    expect(block(`${tier('tiny')} ${WRAP}`)).toContain('height: 32px');
    expect(block(`${tier('tiny')} ${WRAP}:active`)).toContain('height: 38px');
  });

  it('steps the centre play button down by tier', () => {
    expect(block(`${C} .blok-video-controls__center`)).toContain('width: 48px');
    expect(block(`${tier('small')} .blok-video-controls__center`)).toContain('width: 40px');
    expect(block(`${tier('tiny')} .blok-video-controls__center`)).toContain('width: 32px');
  });

  it('glides the centre play from one size to the next', () => {
    const disc = block(`${T} .blok-video-controls__center`);
    const glyph = block(`${T} .blok-video-controls__center svg`);

    expect(disc).toMatch(/transition:[^;]*\bwidth \d+ms[^;]*\bheight \d+ms/);
    expect(glyph).toMatch(/transition:[^;]*\bwidth \d+ms[^;]*\bheight \d+ms/);
  });

  it('glides the capsule parts between tiers: size and place', () => {
    const part = block(`${C} .blok-video-controls__bar > *`);

    expect(part).toMatch(/transition:[^;]*\binset \d+ms/);
    expect(part).toMatch(/transition:[^;]*\bwidth \d+ms[^;]*\bheight \d+ms/);
  });

  it('fades the new controls in when the player crosses 400px, so the old ones never flash', () => {
    expect(css).toMatch(/@keyframes blok-video-tier-in\s*\{\s*from\s*\{\s*opacity: 0;\s*\}\s*\}/);
    expect(block(`${C} .blok-video-controls__bar > *`)).toMatch(/animation: blok-video-tier-in \d+ms/);
    expect(block(`${tier('full')} .blok-video-controls__bar`)).toMatch(/animation: blok-video-tier-in \d+ms/);
  });

  it('does not fade the tier swap under reduced motion', () => {
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));

    expect(reduced).toMatch(/__bar > \*[^{]*\{[^}]*animation: none/);
    expect(reduced).toMatch(/data-tier="full"\] \.blok-video-controls__bar[^{]*\{[^}]*animation: none/);
    expect(reduced).toMatch(/__center[^{]*\{[^}]*transition: none/);
  });

  it('moves the centre play aside whenever the capsule is up', () => {
    const aside = block(`${C} .blok-video-controls:has(:focus-visible) .blok-video-controls__center:not(:focus-visible)`);

    expect(aside).toContain('opacity: 0');
    expect(aside).toContain('pointer-events: none');
  });
});

describe('video — resize handles keep clear of the controls', () => {
  const HANDLE = `${T} [data-role="resize-handle"]`;

  it('measures the handle against the frame, not the figure with its caption', () => {
    const handle = block(HANDLE);

    expect(handle).toContain('var(--blok-video-frame-h, 100%)');
    expect(handle).not.toMatch(/top: 50%/);
  });

  it('holds the pill between the space kept at the top and at the bottom', () => {
    const handle = block(HANDLE);
    const pill = block(`${HANDLE}::after`);

    expect(handle).toMatch(/--blok-video-handle-h: min\(48px/);
    expect(handle).toContain('var(--blok-video-keep-bottom)');
    expect(pill).toMatch(/top: clamp\(/);
    expect(pill).toContain('var(--blok-video-keep-top)');
    expect(pill).toContain('var(--blok-video-keep-bottom)');
    expect(pill).toContain('max-height: var(--blok-video-handle-h)');
  });

  it('keeps the bar clear on a wide player', () => {
    const inner = block(`${T} .blok-video-inner`);

    expect(inner).toContain('--blok-video-keep-top: 0px');
    expect(inner).toMatch(/--blok-video-keep-bottom: \d+px/);
  });

  it('keeps the corner buttons and the held capsule clear on a narrow player', () => {
    // The corner card: 8px inset, 36px tall, 4px clear.
    expect(block(C)).toContain('--blok-video-keep-top: 48px');
    expect(block(C)).toMatch(/--blok-video-keep-bottom: \d+px/);
    expect(block(tier('tiny'))).toMatch(/--blok-video-keep-bottom: \d+px/);
  });
});

const SHEET = '.blok-video-controls__sheet';
const MENU = `${SHEET} .blok-video-controls__menu`;
const at = (attr: string): string => `${T} .blok-video-inner[${attr}]`;

describe('video capsule — the flash on a small player', () => {
  it('leaves the centre flash alone outside a small player', () => {
    const base = block(`${T} .blok-video-controls__burst`);

    expect(base).toContain('width: 48px');
    expect(css).not.toMatch(/data-capsule\][^{]*__burst[^{]*\{/);
  });

  it('hides the flash and pops the play button where it is stamped', () => {
    expect(block(`${at('data-flash="pop"')} .blok-video-controls__burst`)).toContain('display: none');
    expect(block(`${at('data-flash="pop"')} .blok-video-controls__btn[data-action="play-toggle"].is-pop`)).toContain('animation: blok-video-pop-disc 420ms ease-out');
    expect(block(`${at('data-flash="pop"')} .blok-video-controls__btn[data-action="play-toggle"].is-pop svg`)).toContain('animation: blok-video-pop-glyph 420ms');
  });

  it('does not animate the pop under reduced motion', () => {
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));

    expect(reduced).toContain('.is-pop');
  });
});

describe('video capsule — the quick row', () => {
  it('holds the row in the capsule\'s place, and follows the capsule down to the tiny size', () => {
    const sheet = block(`${T} ${SHEET}`);
    const tiny = block(`${tier('tiny')} ${SHEET}`);

    expect(sheet).toContain('position: absolute');
    expect(sheet).toContain('pointer-events: auto');
    expect(block(`${T} ${SHEET}[hidden]`)).toContain('display: none');
    expect(tiny).toContain('inset-inline: var(--blok-space-2)');
    expect(tiny).toContain('bottom: var(--blok-space-2)');
    expect(tiny).toContain('height: 32px');
  });

  it('lets the layer size the row: no fixed width, a paper card as tall as the capsule', () => {
    const card = block(`${T} ${MENU}`);

    expect(card).toContain('position: static');
    expect(card).toContain('width: auto');
    expect(card).toContain('min-width: 0');
    expect(card).toContain('max-width: none');
    expect(card).toContain('height: 100%');
    expect(card).toContain('padding: var(--blok-space-1)');
    expect(card).toContain('border-radius: var(--blok-radius-surface)');
  });

  it('shows the tiles wherever the row is, and shrinks them to 24px at the tiny size', () => {
    const tiles = block(`${T} .blok-video-controls__tiles`);

    expect(tiles).toContain('display: grid');
    expect(tiles).toContain('height: 100%');
    expect(css).not.toMatch(/__tiles[^{}]*\{[^}]*display: none/);
    expect(block(`${tier('tiny')} .blok-video-controls__tile`)).toContain('height: 24px');
  });

  it('brings the row up with one keyframe, and not at all under reduced motion', () => {
    expect(css).toMatch(/@keyframes blok-video-row-in\s*\{\s*from\s*\{\s*opacity: 0;/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\[data-blok-tool="video"\] \.blok-video-controls__sheet \.blok-video-controls__menu\s*\{\s*animation: blok-video-row-in \d+ms/);
    expect(block(`${T} ${MENU}`)).not.toContain('animation');
    expect(css).not.toMatch(/blok-video-sheet-(fade|rise|grow)/);
  });

  it('has no wire, presets, rows or divider to style in the row', () => {
    expect(css).not.toMatch(/__sheet[^{}]*__(speed-stepper|speed-wire|peg-wire|menu-divider|speed-presets?|menu-row|menu-pane)/);
    expect(css).not.toMatch(/data-pane|data-role="menu-(main|speed)"|data-action="(open-speed|menu-theater|menu-pip)"/);
  });
});
