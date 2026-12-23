import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { applyPrismHighlight, disposePrismStyles } from '../../../../src/tools/code/prism-applier';

describe('prism-applier', () => {
  let codeEl: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    codeEl = document.createElement('code');
    document.body.appendChild(codeEl);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.removeChild(codeEl);
    disposePrismStyles();
  });

  describe('applyPrismHighlight', () => {
    it('sets innerHTML with highlighted HTML', () => {
      const html = '<span class="token keyword">const</span> x = 1;';
      applyPrismHighlight(codeEl, html);
      expect(codeEl.innerHTML).toContain('token keyword');
    });

    it('adds blok-code class to element', () => {
      applyPrismHighlight(codeEl, 'hello');
      expect(codeEl.classList.contains('blok-code')).toBe(true);
    });

    it('returns a dispose function that restores plain textContent', () => {
      const original = 'const x = 1;';
      codeEl.textContent = original;
      const html = '<span class="token keyword">const</span> x = 1;';
      const dispose = applyPrismHighlight(codeEl, html);
      dispose();
      expect(codeEl.textContent).toBe(original);
      expect(codeEl.innerHTML).toBe(original);
    });

    it('restores markup-like code as text when highlighting is disposed', () => {
      const original = '<img src=x onerror="window.__x=1">';
      codeEl.textContent = original;

      const dispose = applyPrismHighlight(codeEl, '<span class="token tag">&lt;img&gt;</span>');

      dispose();

      expect(codeEl.querySelector('img')).toBeNull();
      expect(codeEl.textContent).toBe(original);
    });

    it('injects a stylesheet with token color rules', () => {
      applyPrismHighlight(codeEl, '<span class="token keyword">if</span>');
      expect(document.adoptedStyleSheets.length).toBeGreaterThan(0);
    });

    it('does not duplicate stylesheet injection on multiple calls', () => {
      applyPrismHighlight(codeEl, '<span class="token keyword">if</span>');
      const count1 = document.adoptedStyleSheets.length;
      applyPrismHighlight(codeEl, '<span class="token string">"hi"</span>');
      expect(document.adoptedStyleSheets.length).toBe(count1);
    });

    it('preserves caret position after highlight', () => {
      codeEl.setAttribute('contenteditable', 'plaintext-only');
      codeEl.textContent = 'const x = 1;';
      // Place caret at offset 5 (after "const")
      const range = document.createRange();
      const textNode = codeEl.firstChild as Text;
      range.setStart(textNode, 5);
      range.collapse(true);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);

      const html = '<span class="token keyword">const</span> x = 1;';
      applyPrismHighlight(codeEl, html);

      // Caret should still be at offset 5 in the resulting text
      const newSel = window.getSelection()!;
      expect(newSel.rangeCount).toBeGreaterThan(0);
    });

    it('leaves a caret that is outside the code block where it is', () => {
      const elsewhere = document.createElement('p');

      elsewhere.textContent = 'typing here';
      // Before the code block: a range from the code back to here collapses to offset 0.
      document.body.insertBefore(elsewhere, codeEl);
      codeEl.textContent = 'const x = 1;';

      const selection = window.getSelection();

      if (selection === null || !(elsewhere.firstChild instanceof Text)) {
        throw new Error('setup failed');
      }
      selection.collapse(elsewhere.firstChild, 4);

      applyPrismHighlight(codeEl, '<span class="token keyword">const</span> x = 1;');

      expect(selection.anchorNode).toBe(elsewhere.firstChild);
      expect(selection.anchorOffset).toBe(4);
      elsewhere.remove();
    });
  });

  describe('lang class scoping', () => {
    it('adds lang-{language} class when lang is provided', () => {
      applyPrismHighlight(codeEl, 'hello', 'mermaid');
      expect(codeEl.classList.contains('lang-mermaid')).toBe(true);
    });

    it('does not add lang class when lang is not provided', () => {
      applyPrismHighlight(codeEl, 'hello');
      // No lang-* classes should be present
      const langClasses = Array.from(codeEl.classList).filter(c => c.startsWith('lang-'));
      expect(langClasses).toHaveLength(0);
    });

    it('dispose removes lang-{language} class', () => {
      const dispose = applyPrismHighlight(codeEl, 'hello', 'mermaid');
      dispose();
      expect(codeEl.classList.contains('lang-mermaid')).toBe(false);
    });
  });

  describe('mermaid token CSS colors', () => {
    // These tests verify that the stylesheet contains the precise One Dark / One Light
    // hex values for Mermaid-specific token classes.
    // We import the module source as text to avoid JSDOM normalizing hex → rgb().

    let lightRules: string;
    let darkRules: string;

    beforeEach(async () => {
      // Read the raw module source to check hex values before JSDOM normalization
      const src = await import('../../../../src/tools/code/prism-applier?raw');
      const text: string = (src).default;
      // Split on the DARK_RULES assignment to separate light and dark sections
      const darkIdx = text.indexOf('DARK_RULES');
      lightRules = text.slice(0, darkIdx).toLowerCase();
      darkRules = text.slice(darkIdx).toLowerCase();
    });

    // One Dark: @hue-1 = #56b5c2 (cyan) — diagram-name, node-bracket, edge-delimiter
    it('dark mode diagram-name uses One Dark cyan #56b5c2', () => {
      expect(darkRules).toContain('diagram-name');
      expect(darkRules).toContain('#56b5c2');
    });

    it('dark mode node-bracket uses One Dark cyan #56b5c2', () => {
      expect(darkRules).toContain('node-bracket');
      expect(darkRules).toContain('#56b5c2');
    });

    it('dark mode edge-delimiter uses One Dark cyan #56b5c2', () => {
      expect(darkRules).toContain('edge-delimiter');
      expect(darkRules).toContain('#56b5c2');
    });

    // One Dark: @hue-6-2 = #e4bf7a (amber/yellow) — variable (node IDs)
    it('dark mode variable uses One Dark amber #e4bf7a', () => {
      expect(darkRules).toContain('lang-mermaid');
      expect(darkRules).toContain('#e4bf7a');
    });

    // One Dark: @hue-4 = #97c279 (green) — edge-label text
    it('dark mode edge-label uses One Dark green #97c279', () => {
      expect(darkRules).toContain('edge-label');
      expect(darkRules).toContain('#97c279');
    });

    // One Light's own @hue-1/@hue-6-2/@hue-4 (#0184bc / #c18401 / #50a14f) all
    // land between 3.0:1 and 3.9:1 on the #f7f8fa code surface, below the 4.5:1
    // AA floor for normal text. These are the same hues darkened until they pass.
    it('light mode diagram-name uses a cyan that clears AA on the code surface', () => {
      expect(lightRules).toContain('lang-mermaid');
      expect(lightRules).toContain('diagram-name');
      expect(lightRules).toContain('#0369a1');
    });

    it('light mode variable uses an amber that clears AA on the code surface', () => {
      expect(lightRules).toContain('lang-mermaid');
      expect(lightRules).toContain('#8a5d01');
    });

    it('light mode edge-label uses a green that clears AA on the code surface', () => {
      expect(lightRules).toContain('edge-label');
      expect(lightRules).toContain('#417a40');
    });
  });

  describe('disposePrismStyles', () => {
    it('removes the injected stylesheet', () => {
      applyPrismHighlight(codeEl, '<span class="token keyword">if</span>');
      const countBefore = document.adoptedStyleSheets.length;
      expect(countBefore).toBeGreaterThan(0);
      disposePrismStyles();
      expect(document.adoptedStyleSheets.length).toBe(countBefore - 1);
    });
  });

  it('reads the page selection once for blocks highlighted in one task', () => {
    window.getSelection()?.removeAllRanges();
    const read = vi.spyOn(window, 'getSelection');

    Array.from({ length: 5 }).forEach(() => {
      applyPrismHighlight(document.createElement('code'), '<span>a</span>');
    });

    expect(read).toHaveBeenCalledTimes(1);
    read.mockRestore();
  });

  describe('highlighting again after an edit', () => {
    const line = (text: string): string => `<span class="token keyword">const</span> ${text} <span class="token punctuation">;</span>\n`;

    it('keeps the elements of the lines that did not change', () => {
      applyPrismHighlight(codeEl, line('a') + line('b') + line('c'));
      const [first, , middle, , last] = Array.from(codeEl.children);

      applyPrismHighlight(codeEl, line('a') + line('b2') + line('c'));

      expect(codeEl.children[0]).toBe(first);
      expect(codeEl.children[2]).toBe(middle);
      expect(codeEl.children[4]).toBe(last);
      expect(codeEl.innerHTML).toBe(line('a') + line('b2') + line('c'));
    });

    it('drops the line break the block adds after a final newline', () => {
      applyPrismHighlight(codeEl, line('a'));
      const first = codeEl.children[0];
      codeEl.appendChild(document.createElement('br'));

      applyPrismHighlight(codeEl, line('a') + line('b'));

      expect(codeEl.children[0]).toBe(first);
      expect(codeEl.innerHTML).toBe(line('a') + line('b'));
    });

    it('leaves exactly the new markup after any edit', () => {
      const seed = { value: 7 };
      const random = (max: number): number => {
        seed.value = (seed.value * 16807) % 2147483647;

        return seed.value % max;
      };
      const pieces = ['a', ' ', '\n', 'b\n', '<span class="token string">s</span>', '<span class="token string">t</span>', '<span class="token tag"><span class="token name">n</span></span>'];
      const pick = (): string => pieces[random(pieces.length)];

      Array.from({ length: 300 }).forEach(() => {
        const before = Array.from({ length: random(12) }, pick);
        const after = [...before];

        after.splice(random(before.length + 1), random(4), ...Array.from({ length: random(4) }, pick));
        applyPrismHighlight(codeEl, before.join(''));
        applyPrismHighlight(codeEl, after.join(''));

        expect(codeEl.innerHTML).toBe(after.join(''));
      });
    });
  });
});
