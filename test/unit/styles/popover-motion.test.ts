/** Opening and closing motion of the menu cards. jsdom runs no transitions, so this reads the source. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../src/styles/popover-animation.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  // Reduced motion stills every card, so its rules prove nothing here.
  .replace(/@media \(prefers-reduced-motion: reduce\) \{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');

/** Selector lists of the plain rules that hold exactly this declaration. */
const selectorsWith = (declaration: string): string[] => Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
  .filter(([, , body]) => body.split(';').some((line) => line.trim() === declaration))
  .map(([, selector]) => selector.trim());

const card = (attributes: Record<string, string>): HTMLElement => {
  const root = document.createElement('div');
  const container = document.createElement('div');

  root.setAttribute('data-blok-popover', '');
  container.setAttribute('data-blok-popover-container', '');
  Object.entries(attributes).forEach(([name, value]) => root.setAttribute(name, value));
  root.append(container);

  return container;
};

describe('menu card motion (popover-animation.css)', () => {
  it.each<{ state: string; attributes: Record<string, string>; still: boolean }>([
    { state: 'closed with no motion of its own', attributes: { 'data-state': 'closed' }, still: true },
    { state: 'open', attributes: { 'data-state': 'open', 'data-blok-popover-opened': 'true', popover: 'manual' }, still: false },
    { state: 'open where the page has no top layer', attributes: { 'data-state': 'open', 'data-blok-popover-opened': 'true' }, still: false },
    { state: 'playing its close motion', attributes: { 'data-state': 'closed', popover: 'manual' }, still: false },
    { state: 'a closed submenu', attributes: { 'data-state': 'closed', 'data-blok-nested': '' }, still: false },
  ])('a card that is $state skips its transition: $still', ({ attributes, still }) => {
    const element = card(attributes);

    expect(selectorsWith('transition: none').some((selector) => element.matches(selector))).toBe(still);
  });

  it('fades the selection toolbar in over 83 ms, evenly from its first value', () => {
    const element = card({ 'data-blok-popover-inline': '', 'data-blok-popover-opened': 'true' });

    expect(selectorsWith('animation: blok-inline-toolbar-in 83ms linear backwards').some((selector) => element.matches(selector))).toBe(true);
  });
});
