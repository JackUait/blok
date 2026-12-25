/**
 * The playground header has one Design System tab; the galleries sit under it as sections.
 * Reads index.html, since jsdom does not run the playground script.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DESIGN_SECTIONS } from '../../../src/playground/route';

const html = readFileSync(resolve(__dirname, '../../..', 'index.html'), 'utf-8');
const doc = new DOMParser().parseFromString(html, 'text/html');

describe('playground Design System tab', () => {
  it('the header shows Editor, Block States and Design System only', () => {
    const tabs = [...doc.querySelectorAll('.playground-nav [role="tab"]')];

    expect(tabs.map((tab) => tab.textContent)).toEqual(['Editor', 'Block States', 'Design System']);
    expect(tabs[2].getAttribute('href')).toBe('/design-system');
    expect(tabs[2].getAttribute('aria-controls')).toBe('tab-design-system');
  });

  it('lists every section in its own tab row, each with its panel inside the page', () => {
    const page = doc.getElementById('tab-design-system');
    const sections = [...(page?.querySelectorAll('.pg-ds-nav [role="tab"]') ?? [])];

    expect(page?.getAttribute('role')).toBe('tabpanel');
    expect(page?.classList.contains('hidden')).toBe(true);
    expect(sections.map((tab) => tab.getAttribute('data-section'))).toEqual([...DESIGN_SECTIONS]);
    expect(sections.map((tab) => tab.textContent)).toEqual(['Icons', 'Colors', 'Rounding', 'Spacing', 'Highlights', 'Selection', 'Mobile', 'Previews', 'Menus', 'Mascots', 'Hints']);
    for (const tab of sections) {
      const section = tab.getAttribute('data-section');
      const panel = page?.querySelector(`#tab-${section}`);

      expect(tab.getAttribute('href')).toBe(`/design-system/${section}`);
      expect(tab.getAttribute('aria-controls')).toBe(`tab-${section}`);
      expect(panel?.getAttribute('role')).toBe('tabpanel');
    }
  });
});
