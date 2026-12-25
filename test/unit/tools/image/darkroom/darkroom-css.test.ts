import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../../../src/tools/image/darkroom/darkroom.css'), 'utf8');
const rule = (selector: string): string => {
  const at = css.indexOf(`${selector} {`);

  if (at === -1) {
    throw new Error(`missing ${selector}`);
  }

  return css.slice(at, css.indexOf('}', at));
};
const markupPanelCss = readFileSync(resolve(__dirname, '../../../../../src/tools/image/darkroom/markup-panel.css'), 'utf8');
const noComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '');
const selectorsOf = (list: string): string[] => list.split(/,(?![^(]*\))/).map((x) => x.trim().replace(/\s+/g, ' '));

/** selector → joined declarations of every rule in `source` naming exactly that selector, grouped or not. */
const bodyOf = (selector: string, source: string = css): string => {
  const bodies = [...noComments(source).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, list]) => selectorsOf(list).includes(selector))
    .map(([, , declarations]) => declarations);

  if (bodies.length === 0) throw new Error(`missing ${selector}`);

  return bodies.join(';');
};

const PHONE = /@media \(max-width: 760px\)\s*\{([\s\S]*?)\n\}/;
const phone = PHONE.exec(css)?.[1] ?? '';
/** The sheet without its phone block, so a base rule is read on its own. */
const desktop = css.replace(PHONE, '');
const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'), css.indexOf('/* Panels:'));
const BLUE = /#(?:3b82f6|2563eb|1d4ed8|0a84ff|007aff|4a90e2)|\bblue\b|--blok-(?:link|focus)/i;
const notionColors = readFileSync(resolve(__dirname, '../../../../../src/styles/notion-colors.css'), 'utf8');
/** A token's value in the dark theme scope the darkroom wears. */
const darkValue = (name: string): string => {
  const start = notionColors.indexOf(':where([data-blok-theme-scope="dark"]) {');
  const block = notionColors.slice(start, notionColors.indexOf('}', start));

  return new RegExp(`${name}:\\s*([^;]+);`).exec(block)?.[1].trim() ?? '';
};
const darkroomTs = readFileSync(resolve(__dirname, '../../../../../src/tools/image/darkroom/index.ts'), 'utf8');
const motionTs = readFileSync(resolve(__dirname, '../../../../../src/tools/image/darkroom/motion.ts'), 'utf8');

describe('darkroom.css', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('the selected shape tile is neutral: a lighter row and full ink, never blue', () => {
    const selected = rule('.blok-darkroom__shape[data-active="true"]');

    expect(selected).toMatch(/background:\s*var\(--blok-line-overlay\);/);
    expect(selected).toMatch(/color:\s*var\(--blok-text\);/);
    expect(selected).not.toMatch(BLUE);
  });

  it('the darkroom and its veil wear the dark theme scope, whatever the host theme', () => {
    expect(darkroomTs).toMatch(/backdrop\.setAttribute\(DATA_ATTR\.themeScope, 'dark'\)/);
    expect(motionTs).toMatch(/veil\.setAttribute\(DATA_ATTR\.themeScope, 'dark'\)/);
    // The scope repaints the tokens; the studio must not pin its own copies.
    expect(rule('.blok-darkroom__studio')).not.toMatch(/--blok-[a-z-]+:/);
    expect(rule('.blok-darkroom__studio')).not.toMatch(BLUE);
  });

  it('the panel is cut from dark paper in every host theme', () => {
    expect(bodyOf('.blok-darkroom__studio', desktop)).toMatch(/background:\s*var\(--blok-popover-fill\);/);
    expect(darkValue('--blok-popover-fill')).toBe('#252525');
  });

  it('the studio panel is a fixed-width card on the end side, so it flips in a right-to-left page', () => {
    const studio = bodyOf('.blok-darkroom__studio', desktop);

    expect(studio).toMatch(/position:\s*absolute;/);
    expect(studio).toMatch(/(?:^|[\s;])width:\s*var\(--blok-darkroom-studio-width\);/);
    expect(studio).toMatch(/inset-inline-end:\s*var\(--blok-darkroom-studio-gap\);/);
    expect(studio).not.toMatch(/(?:^|[\s;])(?:left|right|inset-inline-start):/);
    expect(rule('.blok-darkroom')).toMatch(/--blok-darkroom-studio-width:\s*320px;/);
  });

  it('a phone lays the panel under the picture', () => {
    const studio = bodyOf('.blok-darkroom__studio', phone);

    expect(css).toContain('@media (max-width: 760px)');
    expect(studio).toMatch(/top:\s*auto;/);
    expect(studio).toMatch(/(?:^|[\s;])width:\s*auto;/);
    expect(studio).toMatch(/(?:^|[\s;])height:\s*46%;/);
  });

  it('a section heading is one menu row tall and starts on the menu edge', () => {
    const head = bodyOf('.blok-darkroom__section-head');

    expect(head).toMatch(/(?:^|[\s;])height:\s*var\(--blok-menu-row\);/);
    expect(head).toMatch(/padding-inline:\s*var\(--blok-menu-edge\) /);
  });

  it('a line runs between sections, edge to edge of the content and clear of the heading under it', () => {
    const line = bodyOf('.blok-darkroom__section + .blok-darkroom__section::before');

    expect(line).toMatch(/(?:^|[\s;])height:\s*1px;/);
    expect(line).toMatch(/margin:\s*0 var\(--blok-menu-edge\) var\(--blok-menu-line-clear\);/);
    expect(line).toMatch(/background:\s*var\(--blok-line-soft\);/);
  });

  it('an icon button is drawn in full ink', () => {
    expect(bodyOf('.blok-darkroom__btn--icon')).toMatch(/(?:^|[\s;])color:\s*var\(--blok-icon\);/);
  });

  it.each([
    ['darkroom.css', css],
    ['markup-panel.css', markupPanelCss],
  ])('%s never dims an icon: no opacity below 1 on an icon button, a shape drawing or a markup tool', (_name, source) => {
    const ICONS = ['btn--icon', 'shape-glyph', 'markup-tool', 'markup-btn'];
    const dimmed = [...noComments(source).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, list]) => ICONS.some((part) => list.includes(part)))
      .filter(([, , declarations]) => [...declarations.matchAll(/(?<![\w-])opacity:\s*([\d.]+)/g)].some((m) => Number(m[1]) < 1))
      .map(([, list]) => list.trim());

    expect(dimmed).toEqual([]);
  });

  it('the compare line, grip and tags are gone in Crop: they belong to the finished picture', () => {
    ['.blok-darkroom__compare', '.blok-darkroom__compare-grip', '.blok-darkroom__compare-tags'].forEach((part) => {
      expect(bodyOf(`.blok-darkroom__surface[data-mode="crop"] ${part}`)).toMatch(/display:\s*none;/);
    });
  });

  it('a compare tag that is switched off fades out', () => {
    expect(bodyOf('.blok-darkroom__compare-tag[data-off]')).toMatch(/(?:^|[\s;])opacity:\s*0;/);
    expect(bodyOf('.blok-darkroom__compare-tag')).toMatch(/transition:\s*opacity /);
  });

  it('Done is light ink on the dark page, not blue', () => {
    const done = rule('.blok-darkroom__btn--primary');

    expect(done).not.toMatch(BLUE);
    expect(done).toMatch(/background:\s*var\(--blok-icon\)/);
    expect(done).toMatch(/color:\s*var\(--blok-fill-page\)/);
    expect(darkValue('--blok-icon')).toBe('#e6e5e3');
    expect(darkValue('--blok-fill-page')).toBe('#191919');
  });

  it('the frame radius comes from the morph channel', () => {
    expect(rule('.blok-darkroom__frame')).toMatch(/border-radius:\s*var\(--blok-radius-darkroom-frame\)/);
  });

  it('a hidden control stays hidden even where the rule sets display', () => {
    expect(rule('.blok-darkroom [hidden]')).toMatch(/display:\s*none/);
  });

  it('never uses the font shorthand with inherit, which drops the whole declaration', () => {
    expect(css).not.toMatch(/font:[^;]*\binherit\b/);
  });

  it('the fly-out clone is fixed, radius-morphed, and scales its img from the corner', () => {
    const flight = rule('.blok-darkroom-flight');

    expect(flight).toMatch(/position:\s*fixed/);
    expect(flight).toMatch(/border-radius:\s*var\(--blok-radius-darkroom-frame\)/);
    expect(rule('.blok-darkroom-flight [data-role="image-plane"]')).toMatch(/transform-origin:\s*0 0/);
  });

  it('the turned img keeps its centre origin: only the camera plane scales from the corner', () => {
    // planeImageStyle turns the img about its centre; a corner origin would swing it out of the plane.
    expect(css).not.toMatch(/\.blok-darkroom-flight img\s*\{/);
    expect(css).not.toMatch(/\.blok-darkroom__photo img[^{]*\{[^}]*transform-origin/);
    expect(rule('.blok-darkroom__photo')).toMatch(/transform-origin:\s*0 0/);
  });

  it('the veil paints the same dark surround, square, and never takes a press', () => {
    const veil = rule('.blok-darkroom-veil');
    const background = (r: string): string => /background:\s*([^;]+);/.exec(r)?.[1] ?? 'none';

    expect(background(veil)).toBe(background(rule('.blok-darkroom[data-blok-top-layer][popover]')));
    expect(veil).toMatch(/position:\s*fixed/);
    expect(veil).toMatch(/inset:\s*0/);
    expect(veil).toMatch(/pointer-events:\s*none/);
    expect(veil).not.toMatch(/border-radius/);
    expect(veil).not.toMatch(BLUE);
    // The tokens the gradient reads must resolve dark on the veil too.
    expect(motionTs).toMatch(/veil\.setAttribute\(DATA_ATTR\.themeScope, 'dark'\)/);
  });

  it('the promoted veil and clone outrank the top-layer reset that would shrink them', () => {
    expect(css).toMatch(/\.blok-darkroom-veil\[data-blok-top-layer\]\[popover\],\s*\.blok-darkroom-veil \{/);
    expect(css).toMatch(/\.blok-darkroom-flight\[data-blok-top-layer\]\[popover\],\s*\.blok-darkroom-flight \{/);
  });

  it('the studio panel fades by opacity, and stops for reduced motion', () => {
    expect(bodyOf('.blok-darkroom__studio', desktop)).toMatch(/transition:\s*opacity 120ms ease/);
    expect(reduced).toMatch(/\.blok-darkroom__studio[,\s]/);
  });

  it('the typed-value field lies over the number in the same type, and the number hides under it', () => {
    const field = rule('.blok-darkroom__dial-input');
    const box = rule('.blok-darkroom__dial-box');

    expect(box).toMatch(/position:\s*relative/);
    expect(field).toMatch(/position:\s*absolute/);
    // The field's offsets are the box's own padding, so it lands on the number.
    expect(box).toMatch(/padding:\s*var\(--blok-space-1-5\) var\(--blok-menu-edge\) /);
    expect(field).toMatch(/top:\s*var\(--blok-space-1-5\);/);
    expect(field).toMatch(/inset-inline-end:\s*var\(--blok-menu-edge\);/);
    expect(field).toMatch(/font:\s*500 max\(13px, var\(--blok-touch-text\)\)\//);
    expect(field).toMatch(/font-variant-numeric:\s*tabular-nums/);
    expect(rule('.blok-darkroom__dial-head')).toMatch(/font-size:\s*13px/);
    expect(rule('.blok-darkroom__dial-value')).toMatch(/font-weight:\s*500/);
    expect(rule('.blok-darkroom__dial-value')).toMatch(/font-variant-numeric:\s*tabular-nums/);
    expect(field).not.toMatch(BLUE);
    expect(rule('.blok-darkroom__dial-value')).toMatch(/cursor:\s*text/);
    expect(rule('.blok-darkroom__dial-value[data-editing]')).toMatch(/visibility:\s*hidden/);
  });

  describe('outside Crop mode the photo shows as the cropped result', () => {
    // The body of the rule whose selector list names this selector, grouped or not.
    const offCrop = (target: string): string => {
      const selector = `.blok-darkroom__surface:not([data-mode="crop"]) ${target}`;
      const hit = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
        .find(([, list]) => list.replace(/\/\*[\s\S]*?\*\//g, '').split(',').map((x) => x.trim()).includes(selector));

      if (!hit) throw new Error(`missing ${selector}`);

      return hit[2];
    };

    // Split a box-shadow value on its top-level commas only.
    const layers = (body: string): string[] => {
      const value = /box-shadow:\s*([^;]+);/.exec(body)?.[1] ?? '';

      return value.split(/,(?![^(]*\))/).map((x) => x.trim());
    };

    it('handles fade out instead of vanishing, and take no press while gone', () => {
      const handle = offCrop('.blok-darkroom__handle');

      expect(handle).not.toMatch(/display:\s*none/);
      expect(handle).toMatch(/opacity:\s*0/);
      expect(handle).toMatch(/visibility:\s*hidden/);
      expect(handle).toMatch(/pointer-events:\s*none/);
      expect(rule('.blok-darkroom__handle')).toMatch(/transition:[^;]*opacity[^;]*visibility/);
      expect(offCrop('.blok-darkroom__grid')).toMatch(/display:\s*none/);
    });

    it('every frame state has the same two shadow layers, so a tab switch never pairs the outline with the 9999px mask', () => {
      const states = [rule('.blok-darkroom__frame'), rule('.blok-darkroom__surface[data-peek] .blok-darkroom__frame'), offCrop('.blok-darkroom__frame')];

      states.forEach((body) => {
        const [outline, mask] = layers(body);

        expect(layers(body)).toHaveLength(2);
        expect(outline).not.toMatch(/9999px/);
        expect(mask).toMatch(/^0 0 0 9999px /);
      });
    });

    it('the frame drops its outline and the mask goes opaque', () => {
      const [outline, mask] = layers(offCrop('.blok-darkroom__frame'));

      expect(outline).toBe('0 0 0 0 transparent');
      expect(mask).toBe('0 0 0 9999px var(--blok-fill-stage)');
      expect(darkValue('--blok-fill-stage')).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('the stage stops offering a grab cursor', () => {
      expect(offCrop('.blok-darkroom__stage')).toMatch(/cursor:\s*default/);
    });
  });

  it('a section reset hides by visibility so the heading keeps its box', () => {
    const off = bodyOf('.blok-darkroom__section-reset[data-shown="false"]');

    expect(off).toMatch(/visibility:\s*hidden/);
    expect(off).not.toMatch(/display:\s*none/);
  });

  it('keyboard focus shows a ring on the buttons, the shape tiles, the stage and the compare grip', () => {
    ['.blok-darkroom__btn:focus-visible', '.blok-darkroom__shape:focus-visible', '.blok-darkroom__stage:focus-visible', '.blok-darkroom__compare-grip:focus-visible']
      .forEach((selector) => expect(bodyOf(selector)).toMatch(/outline:\s*2px solid var\(--blok-blue-line-focus\)/));
  });

  it('every rule that moves is stilled for reduced motion', () => {
    const still = [...noComments(reduced).matchAll(/([^{}]+)\{\s*(?:transition|animation):\s*none;\s*\}/g)]
      .flatMap(([, list]) => selectorsOf(list.replace(/^[^{]*\{/, '')));
    const moving = [...noComments(css.replace(reduced, '')).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , declarations]) => /(?:^|[\s;])(?:transition|animation):/.test(declarations))
      .flatMap(([, list]) => selectorsOf(list));

    expect(moving).toContain('.blok-darkroom__dial-thumb');
    expect(moving.filter((selector) => !still.includes(selector))).toEqual([]);
  });

  it('is imported by the lazy media sheet instead of the old crop styles', () => {
    const main = readFileSync(resolve(__dirname, '../../../../../src/styles/main.css'), 'utf8');
    const media = readFileSync(resolve(__dirname, '../../../../../src/styles/lazy/media.css'), 'utf8');

    expect(media).toContain("@import '../../tools/image/darkroom/darkroom.css';");
    expect(main + media).not.toContain('crop-editor.css');
    expect(main + media).not.toContain('crop-modal.css');
  });
  it('holding M for the original hides the marks and the drawing layer', () => {
    const original = rule('.blok-darkroom__surface[data-original] [data-role="markup-layer"]');

    expect(css).toContain('.blok-darkroom__surface[data-original] [data-role="image-markup"],');
    expect(original).toMatch(/visibility:\s*hidden;/);
  });
  it('zoomed, the crop handles are hidden: the crop is not editable then', () => {
    expect(rule('.blok-darkroom__surface[data-zoomed] [data-handle]')).toMatch(/display:\s*none;/);
  });

  it('the viewport fills the stage and scales from its corner', () => {
    const viewport = rule('.blok-darkroom__viewport');

    expect(viewport).toMatch(/position:\s*absolute;/);
    expect(viewport).toMatch(/inset:\s*0;/);
    expect(viewport).toMatch(/transform-origin:\s*0 0;/);
  });

});
