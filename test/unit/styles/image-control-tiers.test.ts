/**
 * Static analysis of src/styles/image.css guaranteeing the image block's
 * controls use discrete size tiers instead of fluid cqw scaling.
 *
 * Interactive controls (toolbar buttons, align pill, resize handles) must
 * render at a fixed comfortable size in every tier — what adapts per tier is
 * how many controls show inline (data-tier="full" | "medium" | "compact" set
 * by updateOverlayTier in src/tools/image/ui.ts). Only display text (caption,
 * Alt badge) may step down once, via an @container query at the same medium
 * breakpoint.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../src/styles/image.css'), 'utf-8');

const findRuleBody = (selector: string): string | null => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?:^|,\\s*|\\s)${escaped}\\s*\\{([^}]*)\\}`, 'm');
  const match = css.match(pattern);

  return match === null ? null : match[1];
};

describe('Image control size tiers (src/styles/image.css)', () => {
  it('never sizes interactive controls with fluid cqw units', () => {
    expect(css).not.toContain('cqw');
  });

  it('toolbar buttons are fixed at 28px squares', () => {
    const body = findRuleBody('[data-blok-tool="image"] .blok-image-toolbar button');

    expect(body).not.toBeNull();
    expect(body).toContain('width: 28px');
    expect(body).toContain('height: 28px');
  });

  it('toolbar icons are fixed at 16px', () => {
    const body = findRuleBody('[data-blok-tool="image"] .blok-image-toolbar button svg');

    expect(body).not.toBeNull();
    expect(body).toContain('width: 16px');
    expect(body).toContain('height: 16px');
  });

  it('handles are 15px strips over the picture, as in Notion', () => {
    const shared = readFileSync(resolve(__dirname, '../../../src/styles/resize-cue.css'), 'utf8');
    const strip = /\[data-role="resize-handle"\] \{([^}]*)\}/.exec(shared)?.[1] ?? '';
    const pill = /\[data-role="resize-handle"\]::after \{([^}]*)\}/.exec(shared)?.[1] ?? '';

    expect(strip).toContain('width: 15px;');
    expect(strip).toContain('cursor: col-resize;');
    expect(strip).toContain('transition: opacity 200ms ease-in-out;');
    expect(pill).toContain('width: 6px;');
    expect(pill).toContain('height: 48px;');
    expect(pill).toContain('max-height: 50%;');
    expect(pill).toContain('background: var(--blok-embed-block-resizer-inner-bg);');
    expect(pill).toContain('border: var(--blok-border-width-hairline) solid var(--blok-icon-on-accent);');
    expect(findRuleBody('[data-blok-tool="image"] [data-role="resize-handle"]')).toContain('height: var(--blok-image-media-height, 100%)');
  });

  it('a hidden handle keeps its box, so tone-sampler can read what is under it', () => {
    expect(css).not.toMatch(/\[data-role="resize-handle"\][^{]*\{[^}]*(display: none|scale\()/);
  });

  it('a table cell needs no handle override: the handles are already inside', () => {
    expect(css).not.toMatch(/\[data-blok-table-cell\][^{]*\[data-role="resize-handle"\]/);
  });

  it('caption steps between exactly two fixed sizes at the medium breakpoint', () => {
    const body = findRuleBody('[data-blok-tool="image"] .blok-image-caption');

    expect(body).not.toBeNull();
    /**
     * The two steps are the FALLBACKS of the host font-size hook
     * (`config.style.fontSize.image.caption`): configuring it pins one size at
     * every width, leaving it unset keeps the historical 12px/13.5px step.
     */
    expect(body).toContain('font-size: var(--blok-image-caption-font-size, 12px)');
    expect(css).toMatch(/@container\s*\(min-width:\s*360px\)/);
  });
});

const mainCss = readFileSync(resolve(__dirname, '../../../src/styles/main.css'), 'utf-8');

describe('image toolbar (one bar)', () => {
  it('the toolbar itself is the card; groups have none', () => {
    expect(mainCss).toMatch(/\.blok-image-toolbar \{[^}]*background: var\(--blok-popover-fill\)/);
    expect(findRuleBody('[data-blok-tool="image"] .blok-image-toolbar__island')).not.toContain('background');
    expect(css).not.toContain('.blok-image-toolbar::after');
    expect(css).not.toContain('.blok-image-toolbar__island::after');
    expect(css).not.toContain('blok-image-islands');
  });

  it('sits in the top corner, 8px from both edges, not centred', () => {
    const body = mainCss.match(/\[data-blok-tool="image"\] \.blok-image-toolbar \{([^}]*)\}/)?.[1] ?? '';

    expect(body).toContain('top: 8px');
    expect(body).toContain('inset-inline-end: 8px');
    expect(body).not.toMatch(/bottom:|left:|translateX/);
  });

  it('fades in by opacity only, so a placed tooltip never ends up off its button', () => {
    expect(mainCss).toMatch(/\.blok-image-toolbar \{[^}]*transition: opacity 120ms ease/);
    const animated = (css.match(/\.blok-image-toolbar[^{]*\{[^}]*animation:[^;]*/g) ?? [])
      .filter((rule) => !rule.includes('animation: none'));

    expect(animated).toHaveLength(0);
  });

  it('a divider opens a group only after the first visible one', () => {
    expect(css).toContain('.blok-image-toolbar[data-tier="full"] [data-island="edit"]::before');
    expect(css).toContain('.blok-image-toolbar:not([data-compact="true"]) [data-island="view"]::before');
    expect(css).not.toMatch(/\[data-island\] \+ \[data-island\]/);
  });

  it('medium tier shows only the edit group and more', () => {
    expect(css).toMatch(/\.blok-image-toolbar\[data-tier="medium"\] \[data-island="layout"\],/);
    expect(css).toMatch(/\.blok-image-toolbar\[data-tier="medium"\] \[data-island="view"\] > :not\(\[data-action="more"\]\)/);
  });

  it('large tier adds full screen and download, and still leaves align and caption in the menu', () => {
    expect(css).toMatch(/\.blok-image-toolbar\[data-tier="medium"\] \[data-island="layout"\],\s*\[data-blok-tool="image"\] \.blok-image-toolbar\[data-tier="large"\] \[data-island="layout"\] \{\s*display: none/);
    expect(css).not.toMatch(/\[data-tier="large"\] \[data-island="view"\]/);
  });

  it('compact tier keeps only the more button', () => {
    expect(css).toMatch(/\.blok-image-toolbar\[data-compact="true"\] \[data-island="layout"\],\s*\[data-blok-tool="image"\] \.blok-image-toolbar\[data-compact="true"\] \[data-island="edit"\]/);
  });

  it('selection is read from the block holder, not the dead data-selected', () => {
    expect(css).toContain('[data-blok-selected="true"] > [data-blok-element-content] > [data-blok-tool="image"] [data-role="resize-handle"]');
  });
});

describe('image chrome anchors to the picture, not the whole figure', () => {
  it.each([
    '[data-blok-tool="image"] [data-role="resize-handle"]',
    '[data-blok-tool="image"] .blok-image-alt-pill',
  ])('%s is placed from --blok-image-media-height', (selector) => {
    expect(findRuleBody(selector)).toContain('var(--blok-image-media-height');
  });
});

describe('alt hint and pill width', () => {
  it('wraps the hint to a readable width', () => {
    const body = findRuleBody('.blok-image-alt-hint');

    expect(body).toContain('max-width: 260px');
    expect(body).toContain('white-space: normal');
  });

  it('caps the alt tag so a long description does not cover the picture', () => {
    expect(findRuleBody('[data-blok-tool="image"] .blok-image-alt-pill')).toContain('max-width: min(calc(100% - 16px), 240px)');
  });

  it('the alt tag is painted from the overlay tokens, so data-tone repaints it', () => {
    const body = findRuleBody('[data-blok-tool="image"] .blok-image-alt-pill');

    expect(body).toContain('background: var(--blok-popover-fill)');
    expect(body).toContain('color: var(--blok-text)');
    expect(findRuleBody('[data-blok-tool="image"] .blok-image-alt-pill__text')).toContain('color: var(--blok-text-soft)');
    expect(findRuleBody('[data-blok-tool="image"] .blok-image-alt-pill__text')).not.toContain('text-overflow');
    expect(findRuleBody('[data-blok-tool="image"] .blok-image-alt-pill__label')).not.toMatch(/text-transform|letter-spacing/);
    expect(css).not.toContain('blok-image-alt-pill__mark');
    expect(css).not.toContain('blok-image-alt-pill__help');
  });
});

describe('alt stays reachable on small images', () => {
  it('does not hide the alt pill in the compact tier (the settings menu has no alt entry)', () => {
    expect(css).not.toContain('[data-compact="true"] ~ .blok-image-alt-pill');
  });
});

describe('resizing shows the two grips and nothing else', () => {
  it('has no size label and no snap lines', () => {
    expect(css).not.toContain('image-resize-readout');
    expect(css).not.toContain('image-snap-guides');
  });

  it('draws no ring around the picture, selected or not', () => {
    expect(css).not.toContain('image-selection-ring');
    expect(css).not.toContain('image-ring-gap');
  });

  it('hides the alt tag while a grip is dragged, even under the pointer', () => {
    const hide = '[data-blok-tool="image"][data-resizing="true"] .blok-image-inner .blok-image-alt-pill';

    expect(findRuleBody(hide)).toContain('opacity: 0');
    // Same weight as the hover rule that shows the tag, so it must come later.
    expect(css.indexOf(hide)).toBeGreaterThan(css.indexOf('.blok-image-inner:hover .blok-image-alt-pill'));
  });
});

describe('alt field takes the place of its tag', () => {
  const altCss = readFileSync(resolve(__dirname, '../../../src/tools/image/alt-popover.css'), 'utf-8');

  it('hides the tag while the field is open', () => {
    const hide = '[data-blok-tool="image"][data-alt-open="true"] .blok-image-inner .blok-image-alt-pill';

    expect(css).toContain(hide);
    expect(css.indexOf(hide)).toBeGreaterThan(css.indexOf('.blok-image-inner:hover .blok-image-alt-pill'));
  });

  it('is a small card: 6px padding, no visible note', () => {
    expect(altCss).toMatch(/\.blok-image-alt-popover\[data-blok-top-layer\]\[popover\] \{[^}]*box-sizing: border-box/);
    expect(altCss).toMatch(/\.blok-image-alt-popover\[data-blok-top-layer\]\[popover\] \{[^}]*padding: var\(--blok-space-1-5\)/);
    expect(altCss).toMatch(/\.blok-image-alt-popover__description \{[^}]*clip-path: inset\(50%\)/);
    expect(altCss).toMatch(/\.blok-image-alt-popover textarea\.blok-image-alt-popover__input \{\s*resize: none/);
  });

  it('hides the toolbar, and with it the "..." button, on a tiny picture, as Notion', () => {
    const tiny = css.match(/@container \(width < 96px\) \{([\s\S]*?)\n\}/);

    expect(tiny).not.toBeNull();
    expect(tiny?.[1]).toMatch(/\.blok-image-inner > \.blok-image-toolbar[^{]*\{[^}]*visibility: hidden/);
  });
});
