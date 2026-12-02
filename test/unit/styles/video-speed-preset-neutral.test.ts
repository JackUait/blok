/**
 * The speed presets are plain buttons: same size, no selected state, never blue
 * (CLAUDE.md "No blue selected states"). jsdom has no CSS, so this reads the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../src/styles/video.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');

const block = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));

  return match?.[1] ?? '';
};
const px = (selector: string, prop: string): number =>
  Number(block(selector).match(new RegExp(`(?:^|;|\\s)${prop}:\\s*(-?[\\d.]+)px`))?.[1] ?? NaN);

const T = '[data-blok-tool="video"]';
const PRESET = `${T} .blok-video-controls__speed-preset`;
// The card floating over the bar. A capsule shows no presets: its speed tile steps through them.
const CARD_PRESET = `${T} .blok-video-inner > .blok-video-controls__menu .blok-video-controls__speed-preset`;

/** Every rule whose selector names `part`, as "selector {declarations}". */
const rulesNaming = (part: string): string[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector]) => selector.includes(part))
    .map(([, selector, declarations]) => `${selector.trim()} {${declarations}}`);

describe('video speed presets', () => {
  it('gives every preset the same 42 × 24 button with a 24px control corner, whatever its label', () => {
    expect(px(PRESET, 'width')).toBe(42);
    expect(px(PRESET, 'height')).toBe(24);
    expect(block(PRESET)).toContain('padding: 0');
    expect(block(PRESET)).toContain('border-radius: var(--blok-radius-control)');
  });

  it('centres each preset under its peg with the wire\'s own formula', () => {
    // 14px is where peg-wire.ts puts the first and last pegs.
    expect(block(PRESET)).toContain('left: calc(7px + (100% - 14px) * var(--blok-speed-at, 0))');
    expect(block(PRESET)).toContain('transform: translateX(-50%)');
  });

  it('paints no selected state at all', () => {
    expect(css).not.toMatch(/speed-preset[^{]*\[aria-pressed/);
    expect(css).not.toMatch(/speed-preset[^{]*\[aria-checked/);
    expect(css).not.toMatch(/speed-preset[^{]*\[aria-current/);
    expect(css).not.toMatch(/speed-preset[^{]*\[data-(active|selected|snapped)/);
  });

  it('brightens on hover with the hover gray and primary ink', () => {
    expect(block(`${PRESET}:hover`)).toContain('background: var(--blok-video-control-bg-hover)');
    expect(block(`${PRESET}:hover`)).toContain('color: var(--blok-video-control-fg)');
  });

  it('paints no blue', () => {
    const rules = rulesNaming('speed-preset').filter((rule) => !rule.includes(':focus-visible'));

    expect(rules.length).toBeGreaterThan(4);
    rules.forEach((rule) => expect(rule, rule).not.toMatch(/blue|focus-ring|#[0-9a-f]{3,6}|rgb/i));
  });
});

describe('video speed presets in the floating card', () => {
  it('are plain 16px numbers in the hint ink', () => {
    const preset = block(CARD_PRESET);

    expect(px(CARD_PRESET, 'height')).toBe(16);
    expect(preset).toContain('width: auto');
    expect(preset).toContain('line-height: 16px');
    expect(preset).toContain('color: var(--blok-block-menu-hint)');
    expect(px(`${T} .blok-video-inner > .blok-video-controls__menu .blok-video-controls__speed-presets`, 'height')).toBe(16);
  });

  it('take no fill on hover, only the label ink', () => {
    const hover = block(`${CARD_PRESET}:hover`);

    expect(hover).toContain('background: transparent');
    expect(hover).toContain('color: var(--blok-block-menu-label)');
  });

  it('do not shrink when pressed', () => {
    expect(block(`${CARD_PRESET}:active`)).toContain('transform: translateX(-50%)');
    expect(block(`${CARD_PRESET}:active`)).not.toContain('scale');
  });
});

describe('video speed wire', () => {
  const WIRE = `${T} .blok-video-controls__peg-wire`;
  const RING = `:where(:root:not([data-blok-modality="pointer"])) ${T} .blok-video-controls__peg-slider:focus-visible ~ .blok-video-controls__peg-bead`;

  it('takes its ink from the menu label, not a colour of its own', () => {
    expect(block(WIRE)).toContain('color: var(--blok-block-menu-label)');

    const rules = rulesNaming('__peg');

    ['peg-wire', 'peg', 'peg-bead', 'peg-lit', 'peg-dim', 'peg-slider'].forEach((part) => {
      expect(rules.some((rule) => new RegExp(`__${part}(?![\\w-])`).test(rule)), part).toBe(true);
    });
    // `color-mix(in srgb, currentColor …)` is fine: it mixes the inherited ink.
    rules.forEach((rule) => expect(rule, rule).not.toMatch(/#[0-9a-f]{3,6}\b|\brgba?\(|\bhsla?\(/i));
  });

  it('rings the bead only for the keyboard', () => {
    expect(block(RING)).toContain('var(--blok-video-focus-ring)');

    const ringed = rulesNaming('__peg').filter((rule) => rule.includes('focus-ring'));

    expect(ringed).toHaveLength(1);
    expect(ringed[0].startsWith(`${RING} {`)).toBe(true);
    expect(block(`${T} .blok-video-controls__peg-slider:focus-visible`)).toContain('outline: none');
  });

  it('keeps the old spring wire out of the stylesheet', () => {
    expect(css).not.toMatch(/speed-wire|speed-slider|__wire-/);
  });
});

describe('video settings card width', () => {
  it('is at least 264px and grows to keep a long label on one line', () => {
    // The selector also ends a shared rule (the paper tokens), so match the rule by its body.
    expect(css).toMatch(/\[data-blok-tool="video"\] \.blok-video-controls__menu\s*\{[^}]*\swidth: max-content;[^}]*\smin-width: 264px;/);
    expect(block('[data-blok-tool="video"] .blok-video-controls__menu-label')).toContain('white-space: nowrap');
  });

  it('has no second screen to slide to or resize for', () => {
    expect(css).not.toMatch(/data-pane|data-role="menu-(main|speed)"/);
  });
});
