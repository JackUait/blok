import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readMainCss } from './helpers/read-main-css';

/* jsdom loads no stylesheet, so these read the source. */
const CSS = readFileSync(resolve(__dirname, '../../../src/styles/ask-ai-menu.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of every rule whose selector list holds `selector` exactly. */
const bodyOf = (selector: string, source = CSS): string =>
  [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => selectors.split(',').map((part) => part.trim()).includes(selector))
    .map(([, , body]) => body)
    .join(';');

describe('Ask AI menu CSS', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ships in the main stylesheet', () => {
    expect(readMainCss()).toContain('[data-blok-ask-ai-toggle]');
  });

  it('leaves Blok alone: no rule fades, lights or recolours the Ask AI mark', () => {
    expect(CSS).not.toMatch(/data-blok-assistant-light|blok-ask-ai-light-in|blok-assistant-light\s/);
    expect(CSS.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/\[data-blok-ask-ai-open\][^{]*\{[^}]*(opacity|stop-color)/);
  });

  it('leaves the skill icons\' acts to ask-ai-icons.css, which the bar\'s chips share', () => {
    expect(CSS).not.toMatch(/data-blok-ask-ai-(act|hue|scribble|spark)\b/);
  });

  it('seats Blok on the label\'s line: his body, not his box, is centred on the text', () => {
    // His body's middle is 2.3 of 20 units under his box's middle: 2.76px at 24px.
    expect(bodyOf('[data-blok-ask-ai-blok] svg')).toMatch(/translate:\s*0 -2\.76px/);
  });

  it('shows the system grab hand over Blok, grabbing while the row is pressed', () => {
    expect(bodyOf('[data-blok-ask-ai-blok]')).toMatch(/cursor:\s*grab\s*;/);
    expect(bodyOf('[data-blok-ask-ai-blok]:active')).toMatch(/cursor:\s*grabbing/);
    expect(CSS).not.toMatch(/cursor:\s*url\(/);
  });

  it('stands Blok beside the row\'s plate: his body on the icons\' edge above, the plate 6px clear, the label where it was', () => {
    // 3.7: his body starts 4.3px into his 24px box, so it lands 8px in, on the icon boxes above.
    // -1.7 plus the row's 4px gap starts the plate 30px in; 10px of padding keeps the label on 40.
    expect(bodyOf('[data-blok-ask-ai-blok]')).toMatch(/margin-inline:\s*3\.7px -1\.7px/);
    expect(bodyOf('[data-blok-ask-ai-open]')).toMatch(/padding-inline-start:\s*var\(--blok-space-2-5\)/);
  });

  it('cascades the skills in by their place in the list', () => {
    expect(bodyOf('[data-blok-ask-ai-skill]')).toMatch(/animation-delay:\s*calc\(var\(--blok-ask-ai-index\)/);
  });

  it('keeps the AI colours where the menu can read them', () => {
    const notion = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8');
    const light = notion.match(/^([^{]+)\{([^}]*)\}/m);

    // The menu is a popover: the tokens must be declared on popovers, not only inside the editor.
    expect(light?.[1]).toContain(':where([data-blok-popover])');
    expect(light?.[2]).toMatch(/--blok-pink-text-accent:/);
  });

  it('opens with no light along the rule and no shine on the label', () => {
    expect(CSS).not.toMatch(/data-blok-ask-ai-seam|blok-ask-ai-sweep|blok-ask-ai-shine|text-fill-color/);
  });

  it('lays no colour wash under the open skills', () => {
    expect(CSS).not.toMatch(/\[data-blok-ask-ai-skills\]::before/);
  });

  it('keeps every animation and transition inside the motion block, so reduced motion is still', () => {
    const motion = CSS.match(/@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}\n/)?.[1] ?? '';
    const outside = CSS.replace(motion, '').replace(/@keyframes[\s\S]*$/, '');

    expect(motion).toMatch(/animation:/);
    expect(outside).not.toMatch(/animation|transition/);
  });
});
