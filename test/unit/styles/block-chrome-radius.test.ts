/**
 * Block chrome radii follow the role tokens of the radius design system
 * (docs/plans/2026-09-30-radius-design-system.md): toolbar buttons, the
 * published `@utility` classes, block frames and their corner controls,
 * block highlights, and the small marks inside blocks.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  HEADER_BUTTON_MATCHED_STYLES,
  HEADER_BUTTON_STYLES,
  TAB_STYLES,
  LANGUAGE_BUTTON_STYLES,
  VIEW_MODE_BUTTON_ACTIVE_STYLES,
  VIEW_MODE_BUTTON_STYLES,
  VIEW_MODE_CONTAINER_STYLES,
} from '../../../src/tools/code/constants';
import { ARROW_STYLES } from '../../../src/tools/toggle/constants';

const read = (file: string): string => readFileSync(resolve(__dirname, '../../..', file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const main = read('src/styles/main.css');

/** Body of the first rule whose selector is exactly `selector`. */
const ruleBody = (source: string, selector: string): string => {
  const start = source.indexOf(`\n${selector} {`);

  expect(start, `rule "${selector}" not found`).toBeGreaterThan(-1);

  return source.slice(source.indexOf('{', start) + 1, source.indexOf('}', start));
};

const radiusOf = (source: string, selector: string): string | null => {
  const match = ruleBody(source, selector).match(/border-radius:\s*([^;]+);/);

  return match === null ? null : match[1].trim();
};

const tokens = (classes: string): string[] => classes.split(/\s+/).filter(Boolean);
const roundedTokens = (classes: string): string[] => tokens(classes).filter((token) => /(^|:)rounded(-|$)/.test(token));

const INNER_OR_CONTROL = 'rounded-(--blok-radius-inner,var(--blok-radius-control))';

describe('published @utility classes', () => {
  it.each([
    ['@utility blok-inline-tool-button', 'var(--blok-radius-inner, var(--blok-radius-control))'],
    ['@utility blok-input', 'var(--blok-radius-field)'],
    ['@utility blok-button', 'var(--blok-radius-control-lg)'],
    ['@utility blok-settings-button', 'var(--blok-radius-control)'],
  ])('%s takes its radius from a role token', (selector, radius) => {
    expect(radiusOf(main, selector)).toBe(radius);
    expect(ruleBody(main, selector)).not.toMatch(/(^|[\s:])rounded(-|\s|;)/);
  });
});

describe('block highlights', () => {
  it('the keyboard-focused block uses the selection role', () => {
    expect(radiusOf(main, '[data-blok-navigation-focused="true"]')).toBe('var(--blok-radius-selection)');
  });

  it('a content wrapper does not inherit its parent block frame', () => {
    expect(ruleBody(main, '[data-blok-element-content]')).toMatch(/--blok-radius-frame:\s*initial;/);
  });

  // Its own corner, not the content wrapper's: the wrapper's class goes on deselect, the plate fades out after.
  it('the selection plate takes the selection role, squared only where a joined plate meets the next piece', () => {
    const radius = radiusOf(main, '[data-blok-element-content]:is([data-blok-plate], [data-blok-plate-cover])::after,\n[data-blok-element-content][data-blok-flash]::after') ?? '';

    expect(radius.match(/var\(--blok-radius-selection\)/g)).toHaveLength(4);
    expect(radius).not.toContain('inherit');
  });

  it('drop indicator bars have square ends, as in Notion', () => {
    expect(radiusOf(main, '[data-drop-indicator]::before')).toBeNull();
    expect(radiusOf(main, '[data-drop-indicator-lead]::after')).toBeNull();
  });

  it('the drop-parent tint takes the selection corner', () => {
    expect(radiusOf(main, '[data-blok-drop-parent]::after')).toBe('var(--blok-radius-selection)');
  });
});

describe('marks and handles inside blocks', () => {
  it('inline code and the equation being edited take their corner from their height', () => {
    const preflight = read('src/styles/preflight.css');

    expect(preflight).toMatch(/code:not\(pre code\)\s*\{\s*border-radius:\s*var\(--blok-radius-control\);/);
    expect(preflight).toMatch(/span\[data-latex\]\[data-blok-equation-editing\]\s*\{\s*border-radius:\s*var\(--blok-radius-control-sm\);/);
  });

  it('the checklist checkbox uses the checkbox role', () => {
    expect(radiusOf(read('src/styles/checklist.css'), '[data-blok-interface] [data-list-style="checklist"] input[type="checkbox"]'))
      .toBe('var(--blok-radius-checkbox)');
  });

  it('the column resizer line is square, a 4px full-height line in Notion\'s gray', () => {
    const css = read('src/styles/columns.css');
    const line = ruleBody(css, '[data-blok-column-resizer]::before');

    expect(radiusOf(css, '[data-blok-column-resizer]::before')).toBeNull();
    expect(line).toMatch(/width:\s*4px;/);
    expect(line).toMatch(/inset-block:\s*calc\(-1 \* var\(--blok-gap-columns-padding\)\);/);
    expect(line).toMatch(/inset-inline-start:\s*21px;/);
    expect(line).toMatch(/background-color:\s*var\(--blok-gray-line-overlay\);/);
    expect(css).not.toMatch(/\[data-dragging\]::before\s*\{[^}]*background/);
  });

  // Inside a tab it takes the frame's nested corner (rule 2), set by tabs.css.
  it('the 24px toggle arrow uses the control role, or the tab\'s nested corner inside a tab', () => {
    expect(roundedTokens(ARROW_STYLES)).toEqual(['rounded-(--blok-radius-in-tab-text,var(--blok-radius-control))']);
  });
});

describe('code block header', () => {
  it('the tab publishes the inner radius for the controls at its corner', () => {
    expect(tokens(TAB_STYLES)).toContain(
      '[--blok-radius-inner:max(var(--blok-radius-floor),calc(var(--blok-radius-block)-var(--blok-space-1)))]'
    );
  });

  it('the tab rounds its top corners with the block radius', () => {
    expect(roundedTokens(TAB_STYLES)).toEqual(['rounded-t-(--blok-radius-block)']);
  });

  it('the language button follows the card corner', () => {
    expect(roundedTokens(LANGUAGE_BUTTON_STYLES)).toEqual([INNER_OR_CONTROL]);
  });

  it.each([
    ['copy button', HEADER_BUTTON_STYLES],
    ['copy button beside the view-mode track', HEADER_BUTTON_MATCHED_STYLES],
  ])('the %s follows the card corner, or the tab\'s nested corner inside a tab', (_name, classes) => {
    expect(roundedTokens(classes)).toEqual(['rounded-(--blok-radius-in-tab-framed,var(--blok-radius-inner,var(--blok-radius-control)))']);
  });

  it('the view-mode track is a 34px control that publishes its own inner radius', () => {
    expect(roundedTokens(VIEW_MODE_CONTAINER_STYLES)).toEqual(['rounded-(--blok-radius-control)']);
    expect(tokens(VIEW_MODE_CONTAINER_STYLES)).toContain(
      '[--blok-radius-inner:max(var(--blok-radius-floor),calc(var(--blok-radius-control)-var(--blok-border-width-hairline)-var(--blok-space-0-5)))]'
    );
    expect(roundedTokens(VIEW_MODE_BUTTON_STYLES)).toEqual([INNER_OR_CONTROL]);
    expect(roundedTokens(VIEW_MODE_BUTTON_ACTIVE_STYLES)).toEqual([INNER_OR_CONTROL]);
  });
});

describe('no old radius sources in block chrome files', () => {
  it.each([
    'src/components/modules/toolbar/plus-button.ts',
    'src/components/modules/toolbar/settings-toggler.ts',
    'src/components/modules/toolbar/styles.ts',
    'src/components/block/style-manager.ts',
    'src/tools/stub/index.ts',
    'src/tools/code/constants.ts',
    'src/tools/toggle/constants.ts',
    'src/shared/tool-classes/callout.ts',
    'src/shared/tool-classes/code.ts',
    'src/shared/tool-classes/spacer.ts',
    'src/styles/preflight.css',
    'src/styles/checklist.css',
    'src/styles/columns.css',
  ])('%s', (file) => {
    const source = read(file);

    expect(source).not.toMatch(/rounded-\[/);
    expect(source).not.toMatch(/(^|[\s'":])rounded(-(xs|sm|md|lg|xl|2xl))?(?=[\s'"`,])/m);
    expect(source).not.toMatch(/--blok-radius-(xs|sm|md|lg|xl|md-plus|hairline|none)\b/);
    expect(source).not.toMatch(/border-radius:[^;]*--blok-(space|border-width)-/);
    expect(source).not.toMatch(/border-radius:\s*[\d.]+(px|em|rem)/);
  });
});
