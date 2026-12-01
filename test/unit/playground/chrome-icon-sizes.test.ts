/**
 * The playground's own chrome follows the icon size rules: 16, 20 or 24 px,
 * and the 16-unit drawing at 16 px. Reads index.html, since jsdom has no CSS.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf-8');

describe('playground chrome — icon sizes', () => {
  it.each([
    ['.playground-tab__icon svg', 16],
    ['.tool-chip__check svg', 16],
    ['.mode-tile__icon svg,\n    .tool-chip__icon svg', 20],
    ['#settings-close svg', 16],
    ['.lang-option__check svg', 16],
    ['#reset-content svg', 16],
  ])('%s is %d px', (selector, size) => {
    const at = html.indexOf(`${selector} {`);

    expect(at).toBeGreaterThan(-1);

    const body = html.slice(at, html.indexOf('}', at));

    expect(body).toContain(`width: ${size}px`);
    expect(body).toContain(`height: ${size}px`);
  });

  it('draws the 16-unit drawing in every 16 px slot', () => {
    expect(html).toContain("document.getElementById('settings-close').innerHTML = Icons.IconCross16;");
    expect(html).toContain("document.getElementById('pg-history-icon').innerHTML = Icons.IconRotateLeft16;");
    expect(html).toContain('<span class="tool-chip__check" aria-hidden="true">${Icons.IconCheck16}</span>');
    expect(html).toMatch(/<span class="lang-option__check" aria-hidden="true">\s*\$\{Icons\.IconCheck16\}/);
    // Nav tabs are 16 px; the settings tiles and chips are 20 px.
    expect(html).toMatch(/playgroundNav\.querySelectorAll\('\[data-icon\]'\)\.forEach\(\(slot\) => \{\s*slot\.innerHTML = Icons\[`\$\{slot\.dataset\.icon\}16`\];/);
    expect(html).toMatch(/settingsPanel\.querySelectorAll\('\[data-icon\]'\)\.forEach\(\(slot\) => \{\s*slot\.innerHTML = Icons\[slot\.dataset\.icon\];/);
  });

  it('does not scale the checked mode tile icon', () => {
    expect(html).not.toContain('.mode-tile:has(input:checked) .mode-tile__icon { transform: scale(1.1); }');
  });
});
