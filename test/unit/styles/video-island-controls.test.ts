/**
 * Island controls: the bar floats over the picture instead of a full-width dark
 * scrim, and rises in. Its paper look is in video-paper-look.test.ts.
 * jsdom has no CSS, so this reads the source.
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

describe('video island controls', () => {
  it('floats the bar over the picture, with no scrim behind it', () => {
    const bar = block(BAR);

    expect(bar).toContain('position: absolute');
    expect(bar).not.toContain('linear-gradient');
  });

  it('rises the bar up from below when it appears, landing once', () => {
    expect(block(BAR)).toMatch(/transform: translateY\(\d+px\) scale\(0\.\d+\)/);
    expect(block(BAR)).toContain('transform 420ms var(--blok-ease-popover)');
    expect(colors).toContain('--blok-ease-popover: cubic-bezier(0.16, 1, 0.3, 1);');
    expect(block(`${T} .blok-video-inner[data-controls-hidden="true"] .blok-video-controls__bar`))
      .toMatch(/transform: translateY\(\d+px\) scale\(0\.\d+\)/);
  });

  it('makes the centre play a paper disc at every size', () => {
    const center = block(`${T} .blok-video-controls__center`);

    expect(center).toContain('background: var(--blok-popover-bg)');
    expect(center).toContain('color: var(--blok-block-menu-label)');
    expect(center).toContain('box-shadow: var(--blok-video-paper-shadow)');
    expect(center).not.toContain('backdrop-filter');
  });

  it('moves a capsule\'s centre play aside while a played video is hovered, since the capsule is showing', () => {
    const aside = block(`${T} .blok-video-inner[data-capsule][data-played="true"]:hover .blok-video-controls__center:not(:focus-visible)`);

    expect(aside).toContain('opacity: 0');
    expect(aside).toContain('pointer-events: none');
    // A never-played video keeps it on hover: there the bar stays hidden.
    expect(css).not.toMatch(/data-played="false"\][^{]*blok-video-controls__center[^{]*\{[^}]*opacity: 0/);
  });

  it('hides the scrubber knob until the scrubber is hovered or focused', () => {
    expect(block(`${T} .blok-video-controls__seek::-webkit-slider-thumb`)).toContain('transform: scale(0)');
    expect(css).toMatch(/\.blok-video-controls__seek-wrap:hover \.blok-video-controls__seek::-webkit-slider-thumb[^{]*\{[^}]*transform: scale\(1\)/);
  });

  it('defines every island token once in the palette', () => {
    ['--blok-video-island-bg', '--blok-video-island-play-bg', '--blok-video-island-play-fg', '--blok-video-island-shadow']
      .forEach((token) => expect(colors).toMatch(new RegExp(`${token}:`)));
  });

  it('keeps the island out of a resting player: only hover or keyboard focus shows it', () => {
    const shown = css.match(/([^{}]+)\{\s*opacity: 1;\s*--blok-video-bar-on: 1;\s*transform: none;\s*\}/g) ?? [];
    const barShowRules = shown.filter((rule) => rule.includes('.blok-video-controls__bar'));

    expect(barShowRules.length).toBeGreaterThan(0);

    const selectors = barShowRules.flatMap((rule) => rule.slice(0, rule.indexOf('{')).split(',').map((s) => s.trim()));

    // Playing alone never shows it: every way in needs hover, focus or an open menu.
    selectors.forEach((selector) => expect(selector).toMatch(/:hover|:has\(:focus-visible\)|:has\(\[aria-expanded="true"\]\)/));
    // A full-size bar stays down over a paused video, even under the pointer.
    selectors
      .filter((selector) => selector.includes(':hover'))
      .forEach((selector) => expect(selector).toMatch(/\.blok-video-inner\[data-capsule\]\[data-played="true"\]:hover|\[data-played="true"\]\[data-playing="true"\]:hover/));
  });

  it('plays the play/pause burst without a rippling ring', () => {
    expect(css).not.toContain('.blok-video-controls__burst::after');
    expect(css).not.toMatch(/@keyframes blok-video-burst-ring\b/);
  });

  it('hides the island while the theater card morphs, with no fade to catch it mid-shrink', () => {
    const rule = block(`${T} .blok-video-inner[data-theater-morphing="true"] .blok-video-controls__bar`);

    expect(rule).toContain('opacity: 0');
    expect(rule).toContain('transition: none');
  });

  it('shows the hand cursor over the whole picture while the video is not playing', () => {
    expect(block(`${T} .blok-video-inner:not([data-playing="true"]) .blok-video-media video`)).toContain('cursor: pointer');
  });

  it('keeps the plain cursor over the picture while it plays', () => {
    expect(block(`${T} .blok-video-media video`)).not.toContain('cursor');
    expect(css).not.toMatch(/data-playing="true"\]\s[^{]*\.blok-video-media video\s*\{[^}]*cursor: pointer/);
  });

  it('draws no ambient glow behind the player', () => {
    expect(css).not.toContain('blok-video-controls__ambient');
  });

  it('never shows the thin progress line when the island hides', () => {
    expect(block(`${T} .blok-video-controls__mini`)).toContain('display: none');
    expect(css).not.toMatch(/\.blok-video-controls__mini\s*\{\s*opacity: 1/);
  });

  // Chrome clips the video layer and the box behind it separately, so a dark
  // box behind the picture bleeds through as a dark rim on the rounded corners.
  it('rounds the picture itself, with no dark box behind it to bleed at the corners', () => {
    expect(block(`${T} .blok-video-media video`)).toContain('border-radius: inherit');
    expect(block(`${T} .blok-video-media`)).not.toContain('background:');
  });
});
