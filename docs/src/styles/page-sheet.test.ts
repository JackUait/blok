import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STYLES = path.dirname(fileURLToPath(import.meta.url));
const SHELL = fs.readFileSync(path.join(STYLES, 'blocks-shell.css'), 'utf8');
const INDEX = fs.readFileSync(path.join(STYLES, '..', 'index.css'), 'utf8');

const rule = (css: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
};

describe('the page sheet', () => {
  it('is a rounded canvas-colored sheet inset from the window', () => {
    const sheet = rule(SHELL, '.s-sheet');
    expect(sheet).toMatch(/background:\s*var\(--canvas\)/);
    expect(sheet).toMatch(/border-radius:\s*var\(--sheet-radius\)/);
    expect(sheet).toMatch(/margin:\s*var\(--sheet-inset\)/);
  });

  // The frame stays put while the page scrolls under it: a window onto the site.
  it('is seen through a fixed rounded window that never moves', () => {
    const frame = rule(SHELL, '.s-frame');
    expect(frame).toMatch(/position:\s*fixed/);
    expect(frame).toMatch(/inset:\s*var\(--sheet-inset\)/);
    expect(frame).toMatch(/border-radius:\s*var\(--sheet-radius\)/);
    expect(frame).toMatch(/box-shadow:\s*0 0 0 100vmax var\(--frame\)/);
    expect(frame).toMatch(/pointer-events:\s*none/);
  });

  // Above the scrolling bar, below the demo's settings tab and every dialog.
  it('paints the frame over the page bar and under the overlays', () => {
    const z = (selector: string) => Number(/z-index:\s*(\d+)/.exec(rule(SHELL, selector))?.[1]);
    expect(z('.s-frame')).toBeGreaterThan(z('.s-top'));
    expect(z('.s-frame')).toBeLessThan(40);
  });

  it('sits on a frame color of its own in both themes', () => {
    expect(rule(SHELL, 'body')).toMatch(/background:\s*var\(--frame\)/);
    expect(rule(INDEX, '  :root') + rule(INDEX, ':root')).toMatch(/--frame:\s*#/);
    expect(rule(INDEX, '.dark')).toMatch(/--frame:\s*#/);
  });
});
