import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const read = (file: string): postcss.Root => postcss.parse(readFileSync(resolve(__dirname, '../../..', file), 'utf8'));

const main = read('src/styles/main.css');
const keyframes = read('src/styles/keyframes.css');

const CONTENT = '[data-blok-element-content]';
const FLASH = '[data-blok-flash]';

const normalize = (selector: string): string => selector.replace(/\s+/g, ' ').trim();

/** Every top-level and @media rule that lists `selector` among its selectors. */
const rulesWith = (root: postcss.Root, selector: string): postcss.Rule[] => {
  const found: postcss.Rule[] = [];

  root.walkRules((rule) => {
    if (postcss.list.comma(rule.selector).map(normalize).includes(selector)) {
      found.push(rule);
    }
  });

  return found;
};

const decl = (rule: postcss.Rule | undefined, prop: string): string | undefined => {
  let value: string | undefined;

  rule?.walkDecls(prop, (d) => {
    value = d.value;
  });

  return value;
};

const inReducedMotion = (rule: postcss.Rule): boolean => rule.parent?.type === 'atrule'
  && (rule.parent as postcss.AtRule).params.includes('prefers-reduced-motion: reduce');

describe('a flash is the selection plate shown for a moment', () => {
  const PLATE = `${CONTENT}:is([data-blok-plate], [data-blok-plate-cover])`;
  const FLASHING = `${CONTENT}${FLASH}`;

  it('draws with the plate\'s own ::after rule, so it shares its box, corner and colour', () => {
    const [ plate ] = rulesWith(main, `${PLATE}::after`);
    const selectors = postcss.list.comma(plate.selector).map(normalize);

    expect(selectors).toContain(`${FLASHING}::after`);
    expect(decl(plate, 'background-color')).toBe('var(--blok-blue-fill-selection-overlay)');
  });

  it('isolates the flashing block like a selected one, so the plate sits over the tool', () => {
    const [ rule ] = rulesWith(main, PLATE);

    expect(postcss.list.comma(rule.selector).map(normalize)).toContain(FLASHING);
    expect(decl(rule, 'isolation')).toBe('isolate');
  });

  it('draws one tint: no plate for a block inside a flashing or selected block', () => {
    [
      `${FLASH} :is([data-blok-plate], [data-blok-plate-cover], ${FLASH})::after`,
      `${PLATE} ${FLASH}::after`,
    ].forEach((selector) => {
      expect(decl(rulesWith(main, selector)[0], 'display'), selector).toBe('none');
    });
  });

  it('fades only when the block is not selected, so a flash never fades a real plate away', () => {
    const [ rule ] = rulesWith(main, `${FLASHING}:not([data-blok-plate])::after`).filter((r) => !inReducedMotion(r));

    expect(decl(rule, 'animation')).toBe('blok-flash 950ms ease both');
  });

  it('with reduced motion shows the plate still, with no fade', () => {
    const [ rule ] = rulesWith(main, `${FLASHING}:not([data-blok-plate])::after`).filter(inReducedMotion);

    expect(decl(rule, 'animation')).toBe('none');
  });

  it('fades in over 200ms, holds to 750ms, fades out over 200ms', () => {
    const steps: Record<string, string> = {};

    keyframes.walkAtRules('keyframes', (at) => {
      if (at.params === 'blok-flash') {
        at.walkRules((rule) => {
          steps[rule.selector] = decl(rule, 'opacity') ?? '';
        });
      }
    });

    expect(steps).toEqual({ '0%': '0', '21.05%': '1', '78.95%': '1', '100%': '0' });
  });

  it('leaves no older pulse behind', () => {
    const css = `${main.toString()}\n${keyframes.toString()}`;

    expect(css).not.toMatch(/blok-block--target|blok-block-target-pulse|spring-loaded-flash|data-blok-spring-loaded/);
  });
});
