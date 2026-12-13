import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'blocks-pages.css'), 'utf8');
const rules = (needle: string): string =>
  [...CSS.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, sel]) => sel.includes(needle)).map(([, sel, body]) => `${sel}{${body}}`).join('\n');

// The Demo Next Lab's "Flood": hover pours the toy color out of the arrow's corner.
describe('the flood blocks under "Where to go next"', () => {
  it('pour the toy color from the arrow on hover and on keyboard focus alike', () => {
    expect(CSS).toMatch(/\.fl::before \{[^}]*clip-path: circle\(0 at calc\(100% - 46px\) 44px\)/);
    expect(CSS).toMatch(/\.fl:is\(:hover, :focus-visible\)::before \{[^}]*clip-path: circle\(150% at calc\(100% - 46px\) 44px\)/);
  });

  it('turn the arrow from up-right to straight ahead', () => {
    expect(CSS).toMatch(/\.fl-ar svg \{[^}]*transform: rotate\(-45deg\)/);
    expect(CSS).toMatch(/\.fl:is\(:hover, :focus-visible\) \.fl-ar svg \{[^}]*transform: none/);
  });

  // The user's rule for cards: no lift, no shadow on hover.
  it('never lift or cast a shadow', () => {
    expect(rules('.fl')).not.toMatch(/translateY|box-shadow/);
  });

  it('stand still for readers who ask for less motion', () => {
    expect(CSS).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\.fl[^{]*\{[^}]*transition: none/);
  });
});
