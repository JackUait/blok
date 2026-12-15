import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import postcss from 'postcss';

import { IconCheck16 } from '../../../src/components/icons';

const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8');
const css = postcss.parse(read('checklist.css'));
const box = '[data-blok-interface] [data-list-style="checklist"] input[type="checkbox"]';
const checkedSelector = `${box}:checked`;

const valueOf = (selector: string, property: string): string | undefined => {
  let value: string | undefined;

  css.walkRules(rule => {
    if (rule.selector !== selector) {
      return;
    }
    rule.walkDecls(property, declaration => {
      value = declaration.value;
    });
  });

  return value;
};

const checkedValue = (property: string): string => {
  const value = valueOf(checkedSelector, property);

  if (value === undefined) {
    throw new Error(`Missing checked ${property}`);
  }

  return value;
};

const svgOf = (source: string): SVGSVGElement => {
  const svg = new DOMParser().parseFromString(source, 'image/svg+xml').querySelector('svg');

  if (svg === null) {
    throw new Error('Missing SVG');
  }

  return svg;
};

const pathOf = (svg: SVGSVGElement): SVGPathElement => {
  const path = svg.querySelector('path');

  if (path === null) {
    throw new Error('Missing check path');
  }

  return path;
};

describe('checklist box, measured from Notion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws the tick with IconCheck16 at full size and the family 1.25 line', () => {
    const dataUrl = checkedValue('background-image').match(/data:image\/svg\+xml,([^"]+)/)?.[1];

    if (dataUrl === undefined) {
      throw new Error('Missing checklist SVG data URL');
    }

    const tickSvg = svgOf(decodeURIComponent(dataUrl));
    const tickPath = pathOf(tickSvg);
    const familyPath = pathOf(svgOf(IconCheck16));

    expect(tickSvg.getAttribute('viewBox')).toBe('0 0 16 16');
    expect(tickPath.getAttribute('d')).toBe(familyPath.getAttribute('d'));
    expect(tickPath.getAttribute('stroke-width')).toBe(familyPath.getAttribute('stroke-width'));
    expect(tickPath.getAttribute('stroke')).toBe('white');
    expect(tickPath.getAttribute('fill')).toBe('none');
    expect(checkedValue('background-size')).toBe('16px 16px');
    expect(checkedValue('background-origin')).toBe('border-box');
  });

  it('fills a checked box with the item ink, blue by default, and drops its line', () => {
    expect(checkedValue('background-color')).toBe('var(--_blok-checklist-ink, var(--blok-blue-icon-accent))');
    expect(checkedValue('border-color')).toBe('transparent');
  });

  it('draws an unchecked box as a 1.5px line in the item ink, with no shadow', () => {
    expect(valueOf(box, 'border')).toBe('1.5px solid var(--_blok-checklist-ink, var(--blok-checklist-border))');
    expect(valueOf(box, 'box-shadow')).toBeUndefined();
  });

  it('presses an unchecked box a step darker than its hover, as Notion does (x2 vs x1.5)', () => {
    const hover = `${box}:not(:disabled):not(:checked):hover`;
    const press = `${box}:not(:disabled):not(:checked):active`;

    expect(valueOf(hover, 'background-color')).toBe('var(--blok-item-hover-bg)');
    expect(valueOf(press, 'background-color'))
      .toBe('rgb(from var(--blok-item-hover-bg) r g b / calc(alpha * (1 + var(--blok-hover-mult, 1) / 3)))');
  });

  it('only fades its fill, over 200ms ease-out, as Notion does', () => {
    expect(valueOf(box, 'transition')).toBe('background-color 200ms ease-out');
  });

  it('never pops, scales or runs a keyframe animation', () => {
    const moving: string[] = [];

    css.walkDecls(declaration => {
      if (['animation', 'animation-name', 'transform'].includes(declaration.prop)) {
        moving.push(`${(declaration.parent as postcss.Rule).selector} { ${declaration.prop} }`);
      }
    });

    expect(moving).toEqual([]);
  });

  it('looks the same in read-only mode: no fade and no gray fill', () => {
    const disabledRules: string[] = [];

    css.walkRules(rule => {
      if (rule.selector.includes(':disabled') && !rule.selector.includes(':not(:disabled)')) {
        rule.walkDecls((declaration) => {
          if (declaration.prop !== 'cursor') {
            disabledRules.push(`${rule.selector} { ${declaration.prop} }`);
          }
        });
      }
    });

    expect(disabledRules).toEqual([]);
  });

  it('fades checked text to 0.7 in dark mode too, with no theme override', () => {
    const opacities: string[] = [];

    css.walkDecls('opacity', declaration => {
      opacities.push((declaration.parent as postcss.Rule).selector);
    });

    expect(opacities).toEqual([]);
  });

  it('draws the strike line in the text ink at half strength', () => {
    expect(valueOf('[data-list-style="checklist"] [data-checked="true"]', 'text-decoration-color'))
      .toBe('color-mix(in srgb, currentColor 50%, transparent)');
  });

  it('points the box line at the main icon ink in every theme', () => {
    const colors = read('colors.css');
    const values = [...colors.matchAll(/--blok-checklist-border:\s*([^;]+);/g)].map(match => match[1]);

    expect(values.length).toBeGreaterThan(0);
    values.forEach(value => expect(value).toBe('var(--blok-icon)'));
  });
});
