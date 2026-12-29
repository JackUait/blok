import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STYLES = path.dirname(fileURLToPath(import.meta.url));
const SHELL = fs.readFileSync(path.join(STYLES, 'blocks-shell.css'), 'utf8');
const ALL = fs.readdirSync(STYLES).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(STYLES, f), 'utf8')).join('\n');

const rule = (css: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
};

describe('the page', () => {
  it('is one flat sheet from edge to edge, with no frame around it', () => {
    const sheet = rule(SHELL, '.s-sheet');
    expect(sheet).toMatch(/background:\s*var\(--sheet\)/);
    expect(sheet).not.toMatch(/border-radius|margin/);
    expect(ALL).not.toMatch(/s-frame|--sheet-inset|--sheet-radius/);
  });

  it('keeps a 60px bar at the top, on the sheet color', () => {
    const bar = rule(SHELL, '.s-nav');
    expect(bar).toMatch(/position:\s*sticky/);
    expect(bar).toMatch(/top:\s*0/);
    expect(bar).toMatch(/height:\s*var\(--bar\)/);
    expect(bar).toMatch(/background:\s*var\(--sheet\)/);
    expect(rule(SHELL, ':root')).toMatch(/--bar:\s*60px/);
  });

  // The bar can only stick inside its parent, and that parent is no taller than the bar.
  it('gives the bar the whole page to stick in', () => {
    expect(rule(SHELL, '.s-top')).toMatch(/display:\s*contents/);
  });
});
