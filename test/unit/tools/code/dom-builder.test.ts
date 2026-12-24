// test/unit/tools/code/dom-builder.test.ts

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('buildCodeDOM', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('returns wrapper, languageButton, copyButton, preElement, and codeElement', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const result = buildCodeDOM({
      code: '',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(result.wrapper).toBeInstanceOf(HTMLElement);
    expect(result.languageButton).toBeInstanceOf(HTMLButtonElement);
    expect(result.copyButton).toBeInstanceOf(HTMLButtonElement);
    expect(result.preElement).toBeInstanceOf(HTMLPreElement);
    expect(result.codeElement).toBeInstanceOf(HTMLElement);
  });

  it.each([ false, true ])('the code body owns its clicks, so the gutter and the empty end of a line never select the block (read-only: %s)', async (readOnly) => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { codeElement, gutterElement, copyButton } = buildCodeDOM({ code: 'a', languageName: 'Plain text', readOnly, copyLabel: 'Copy code' });
    const body = codeElement.closest('[data-blok-own-click]');

    expect(body).not.toBeNull();
    expect(gutterElement.closest('[data-blok-own-click]')).toBe(body);
    expect(copyButton.closest('[data-blok-own-click]')).toBeNull();
  });

  it('wrapper holds the tab row above the card, and the card holds the code', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { wrapper, preElement, codeElement, gutterElement } = buildCodeDOM({
      code: '',
      languageName: 'Plain text',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(wrapper.children).toHaveLength(2);
    expect(wrapper.children[0].getAttribute('data-blok-testid')).toBe('code-tab-row');
    const card = wrapper.children[1];

    expect(card.getAttribute('data-blok-testid')).toBe('code-card');
    expect(card.contains(gutterElement)).toBe(true);
    expect(card.contains(preElement)).toBe(true);
    expect(preElement.contains(codeElement)).toBe(true);
  });

  it('puts the language and filename in the tab, and the controls beside it', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { wrapper, languageButton, filenameElement, copyButton } = buildCodeDOM({
      code: '',
      languageName: 'Python',
      filename: 'main.py',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    const tabRow = wrapper.children[0];
    const tab = tabRow.querySelector('[data-blok-testid="code-tab"]');
    const controls = tabRow.querySelector('[data-blok-testid="code-controls"]');

    expect(tab?.contains(languageButton)).toBe(true);
    expect(tab?.contains(filenameElement)).toBe(true);
    expect(tab?.contains(copyButton)).toBe(false);
    expect(controls?.contains(copyButton)).toBe(true);
    expect(controls?.parentElement).toBe(tabRow);
  });

  it('marks the filename slot empty so the tab can drop it at rest', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const empty = buildCodeDOM({ code: '', languageName: 'Python', readOnly: false, copyLabel: 'Copy code' });
    const named = buildCodeDOM({ code: '', languageName: 'Python', filename: 'a.py', readOnly: false, copyLabel: 'Copy code' });

    expect(empty.filenameSlot.getAttribute('data-empty')).toBe('true');
    expect(empty.filenameSlot.hidden).toBe(false);
    expect(named.filenameSlot.getAttribute('data-empty')).toBe('false');
  });

  it('hides an empty filename slot in read-only mode', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { filenameSlot } = buildCodeDOM({ code: '', languageName: 'Python', readOnly: true, copyLabel: 'Copy code' });

    expect(filenameSlot.hidden).toBe(true);
  });

  it('builds a hidden breadcrumb in the tab row that never counts as content or an edit', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { DATA_ATTR } = await import('../../../../src/components/constants/data-attributes');
    const { wrapper, breadcrumb } = buildCodeDOM({ code: 'a', languageName: 'Go', readOnly: false, copyLabel: 'Copy code' });

    expect(breadcrumb?.parentElement).toBe(wrapper.children[0]);
    expect(breadcrumb?.hidden).toBe(true);
    expect(breadcrumb?.getAttribute('aria-hidden')).toBe('true');
    expect(breadcrumb?.hasAttribute(DATA_ATTR.chrome)).toBe(true);
    expect(breadcrumb?.getAttribute(DATA_ATTR.mutationFree)).toBe('true');
  });

  it('builds no breadcrumb in read-only mode', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { breadcrumb } = buildCodeDOM({ code: 'a', languageName: 'Go', readOnly: true, copyLabel: 'Copy code' });

    expect(breadcrumb).toBeNull();
  });

  it('pins the code body to LTR so source code and its gutter do not mirror in an RTL editor', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { gutterElement, preElement } = buildCodeDOM({
      code: 'const a = 1;',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    const codeBody = gutterElement.parentElement;

    expect(codeBody?.getAttribute('dir')).toBe('ltr');
    expect(codeBody?.contains(preElement)).toBe(true);
  });

  it('the tab starts with the language button', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { wrapper, languageButton } = buildCodeDOM({
      code: '',
      languageName: 'Python',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    const tab = wrapper.querySelector('[data-blok-testid="code-tab"]');

    expect(tab?.children[0]).toBe(languageButton);
  });

  it('language button displays the language name in a text span', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { languageButton } = buildCodeDOM({
      code: '',
      languageName: 'TypeScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    // Language name is in the first span child
    expect(languageButton.querySelector('[data-blok-testid="code-language-name"]')!.textContent).toBe('TypeScript');
  });

  it('language button contains a chevron-down SVG icon', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { languageButton } = buildCodeDOM({
      code: '',
      languageName: 'TypeScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(languageButton.querySelector('svg')).toBeTruthy();
  });

  it('hides the language chevron in readOnly mode', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { languageButton, languageChevron } = buildCodeDOM({
      code: '',
      languageName: 'TypeScript',
      readOnly: true,
      copyLabel: 'Copy code',
    });

    expect(languageChevron.hidden).toBe(true);
    expect(languageButton.hasAttribute('aria-haspopup')).toBe(false);
  });

  it('renders the language label as plain text in readOnly mode', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { languageButton } = buildCodeDOM({
      code: '',
      languageName: 'LaTeX',
      readOnly: true,
      copyLabel: 'Copy code',
    });

    // No affordances of a button: no pointer cursor, no hover background,
    // no focus stop, and the text stays selectable like any other text.
    expect(languageButton.className).not.toContain('cursor-pointer');
    expect(languageButton.className).not.toContain('hover:bg-fill-row-hover-overlay');
    expect(languageButton.className).not.toContain('select-none');
    expect(languageButton.tabIndex).toBe(-1);
  });

  it('code element renders initial code text', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { codeElement } = buildCodeDOM({
      code: 'console.log("hello");',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(codeElement.textContent).toBe('console.log("hello");');
  });

  it('code element is empty when code is empty string', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { codeElement } = buildCodeDOM({
      code: '',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(codeElement.textContent).toBe('');
  });

  it('code element is contentEditable when not readOnly', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { codeElement } = buildCodeDOM({
      code: '',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(codeElement.getAttribute('contenteditable')).toBe('plaintext-only');
    expect(codeElement.getAttribute('spellcheck')).toBe('false');
  });

  it('code element is not contentEditable in readOnly mode', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { codeElement } = buildCodeDOM({
      code: 'const x = 1;',
      languageName: 'JavaScript',
      readOnly: true,
      copyLabel: 'Copy code',
    });

    expect(codeElement.getAttribute('contenteditable')).toBeNull();
    expect(codeElement.getAttribute('spellcheck')).toBeNull();
  });

  it('copy button has aria-label from copyLabel option', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { copyButton } = buildCodeDOM({
      code: '',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(copyButton.getAttribute('aria-label')).toBe('Copy code');
  });

  it('all interactive elements have data-blok-testid attributes', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { languageButton, copyButton, codeElement } = buildCodeDOM({
      code: '',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(languageButton.getAttribute('data-blok-testid')).toBe('code-language-btn');
    expect(copyButton.getAttribute('data-blok-testid')).toBe('code-copy-btn');
    expect(codeElement.getAttribute('data-blok-testid')).toBe('code-content');
  });

  it('code element is a <code> tag', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { codeElement } = buildCodeDOM({
      code: '',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(codeElement.tagName).toBe('CODE');
  });

  it('code element is wrapped in a <pre> tag', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { preElement, codeElement } = buildCodeDOM({
      code: '',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(preElement.tagName).toBe('PRE');
    expect(codeElement.parentElement).toBe(preElement);
  });

  it('copy button has type="button"', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { copyButton } = buildCodeDOM({
      code: '',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(copyButton.type).toBe('button');
  });

  it('language element is a button', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { languageButton } = buildCodeDOM({
      code: '',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(languageButton.tagName).toBe('BUTTON');
    expect(languageButton.type).toBe('button');
  });

  it('language button has aria-haspopup for accessibility', async () => {
    const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
    const { languageButton } = buildCodeDOM({
      code: '',
      languageName: 'JavaScript',
      readOnly: false,
      copyLabel: 'Copy code',
    });

    expect(languageButton.getAttribute('aria-haspopup')).toBe('listbox');
  });

  describe('preview support', () => {
    it('includes view mode container when previewable is true', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const result = buildCodeDOM({
        code: 'E = mc^2',
        languageName: 'LaTeX',
        readOnly: false,
        copyLabel: 'Copy code',
        previewable: true,
        viewModeLabels: { code: 'Code', preview: 'Preview', split: 'Side by side' },
      });

      expect(result.viewModeContainer).toBeInstanceOf(HTMLElement);
      expect(result.viewModeContainer!.getAttribute('data-blok-testid')).toBe('code-view-mode');
    });

    it('view mode container has three buttons (code, preview, split)', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const result = buildCodeDOM({
        code: 'E = mc^2',
        languageName: 'LaTeX',
        readOnly: false,
        copyLabel: 'Copy code',
        previewable: true,
        viewModeLabels: { code: 'Code', preview: 'Preview', split: 'Side by side' },
      });

      const container = result.viewModeContainer!;
      const buttons = container.querySelectorAll('button');

      expect(buttons).toHaveLength(3);
      expect(container.querySelector('[data-blok-testid="code-mode-code"]')).toBeTruthy();
      expect(container.querySelector('[data-blok-testid="code-mode-preview"]')).toBeTruthy();
      expect(container.querySelector('[data-blok-testid="code-mode-split"]')).toBeTruthy();
    });

    it('view mode buttons have aria-label attributes', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const result = buildCodeDOM({
        code: 'E = mc^2',
        languageName: 'LaTeX',
        readOnly: false,
        copyLabel: 'Copy code',
        previewable: true,
        viewModeLabels: { code: 'Code', preview: 'Preview', split: 'Side by side' },
      });

      const container = result.viewModeContainer!;

      expect(container.querySelector('[data-blok-testid="code-mode-code"]')!.getAttribute('aria-label')).toBe('Code');
      expect(container.querySelector('[data-blok-testid="code-mode-preview"]')!.getAttribute('aria-label')).toBe('Preview');
      expect(container.querySelector('[data-blok-testid="code-mode-split"]')!.getAttribute('aria-label')).toBe('Side by side');
    });

    it('includes preview container when previewable is true', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const result = buildCodeDOM({
        code: 'E = mc^2',
        languageName: 'LaTeX',
        readOnly: false,
        copyLabel: 'Copy code',
        previewable: true,
        viewModeLabels: { code: 'Code', preview: 'Preview', split: 'Side by side' },
      });

      expect(result.previewElement).toBeInstanceOf(HTMLDivElement);
      expect(result.previewElement!.getAttribute('data-blok-testid')).toBe('code-preview');
    });

    it('includes split container wrapping code body and preview', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const result = buildCodeDOM({
        code: 'E = mc^2',
        languageName: 'LaTeX',
        readOnly: false,
        copyLabel: 'Copy code',
        previewable: true,
        viewModeLabels: { code: 'Code', preview: 'Preview', split: 'Side by side' },
      });

      expect(result.splitContainer).toBeInstanceOf(HTMLElement);
      expect(result.splitContainer!.getAttribute('data-blok-testid')).toBe('code-split-container');
      // Both code body and preview are inside the split container
      expect(result.splitContainer!.contains(result.preElement)).toBe(true);
      expect(result.splitContainer!.contains(result.previewElement)).toBe(true);
    });

    it('does not include view mode container when previewable is false', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const result = buildCodeDOM({
        code: 'const x = 1;',
        languageName: 'JavaScript',
        readOnly: false,
        copyLabel: 'Copy code',
        previewable: false,
      });

      expect(result.viewModeContainer).toBeNull();
      expect(result.previewElement).toBeNull();
      expect(result.splitContainer).toBeNull();
    });

    it('does not include view mode container when previewable is omitted', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const result = buildCodeDOM({
        code: 'const x = 1;',
        languageName: 'JavaScript',
        readOnly: false,
        copyLabel: 'Copy code',
      });

      expect(result.viewModeContainer).toBeNull();
      expect(result.previewElement).toBeNull();
      expect(result.splitContainer).toBeNull();
    });

    it('copy button has larger padding to match segmented control height', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const { copyButton } = buildCodeDOM({
        code: '',
        languageName: 'LaTeX',
        readOnly: false,
        copyLabel: 'Copy code',
        previewable: true,
        viewModeLabels: { code: 'Code', preview: 'Preview', split: 'Side by side' },
      });

      // Taller copy button to visually match the segmented control
      expect(copyButton.className).toContain('h-8.5');
    });

    it('copy button keeps standard padding when not previewable', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const { copyButton } = buildCodeDOM({
        code: '',
        languageName: 'JavaScript',
        readOnly: false,
        copyLabel: 'Copy code',
      });

      expect(copyButton.className).not.toContain('h-8.5');
      expect(copyButton.className).toContain('h-7');
    });

    it('view mode container is in the controls before copy button', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const { wrapper, viewModeContainer, copyButton } = buildCodeDOM({
        code: '',
        languageName: 'LaTeX',
        readOnly: false,
        copyLabel: 'Copy code',
        previewable: true,
        viewModeLabels: { code: 'Code', preview: 'Preview', split: 'Side by side' },
      });

      const controls = wrapper.querySelector('[data-blok-testid="code-controls"]')!;
      const children = Array.from(controls.children);
      const viewModeIndex = children.indexOf(viewModeContainer!);
      const copyIndex = children.indexOf(copyButton);

      expect(viewModeIndex).toBeGreaterThanOrEqual(0);
      expect(viewModeIndex).toBeLessThan(copyIndex);
    });
  });

  describe('card styling', () => {
    it('the card carries the shared card classes, the wrapper only lays out', async () => {
      const { WRAPPER_STYLES, CARD_STYLES } = await import('../../../../src/tools/code/constants');

      expect(CARD_STYLES).toContain('border');
      expect(CARD_STYLES).toContain('border-line-code');
      expect(CARD_STYLES).toContain('bg-fill-code');
      expect(CARD_STYLES).toContain('rounded-(--blok-radius-block)');
      expect(CARD_STYLES).toContain('overflow-hidden');
      expect(WRAPPER_STYLES).not.toContain('border');
      expect(WRAPPER_STYLES).not.toContain('bg-fill-code');
    });

    it('squares the card corner under the tab', async () => {
      const { CARD_STYLES } = await import('../../../../src/tools/code/constants');

      expect(CARD_STYLES).toContain('rounded-ss-none');
    });
  });

  describe('line numbers gutter', () => {
    it('returns gutterElement in CodeDOMRefs', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const result = buildCodeDOM({
        code: 'line 1\nline 2\nline 3',
        languageName: 'JavaScript',
        readOnly: false,
        copyLabel: 'Copy code',
      });

      expect(result.gutterElement).toBeInstanceOf(HTMLElement);
    });

    it('gutter element has aria-hidden for accessibility', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const { gutterElement } = buildCodeDOM({
        code: 'line 1',
        languageName: 'JavaScript',
        readOnly: false,
        copyLabel: 'Copy code',
      });

      expect(gutterElement.getAttribute('aria-hidden')).toBe('true');
    });

    it('gutter element has data-blok-testid', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const { gutterElement } = buildCodeDOM({
        code: '',
        languageName: 'JavaScript',
        readOnly: false,
        copyLabel: 'Copy code',
      });

      expect(gutterElement.getAttribute('data-blok-testid')).toBe('code-gutter');
    });

    it('gutter and pre are wrapped in a flex container', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const { gutterElement, preElement } = buildCodeDOM({
        code: 'hello',
        languageName: 'JavaScript',
        readOnly: false,
        copyLabel: 'Copy code',
      });

      // Both share the same parent (the code body flex container)
      expect(gutterElement.parentElement).toBe(preElement.parentElement);
      expect(gutterElement.parentElement).not.toBeNull();
    });

    it('gutter and pre follow the active-line band in the code body', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const { gutterElement, preElement } = buildCodeDOM({
        code: 'hello',
        languageName: 'JavaScript',
        readOnly: false,
        copyLabel: 'Copy code',
      });

      const codeBody = gutterElement.parentElement!;
      expect(codeBody.children[0].getAttribute('data-blok-testid')).toBe('code-active-line');
      expect(codeBody.children[1]).toBe(gutterElement);
      expect(codeBody.children[2]).toBe(preElement);
    });

    it('gutter renders one child div per line of code', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const { gutterElement } = buildCodeDOM({
        code: 'a\nb\nc',
        languageName: 'JavaScript',
        readOnly: false,
        copyLabel: 'Copy code',
      });

      expect(gutterElement.children).toHaveLength(3);
      expect(gutterElement.children[0].textContent).toBe('1');
      expect(gutterElement.children[1].textContent).toBe('2');
      expect(gutterElement.children[2].textContent).toBe('3');
    });

    it('gutter renders one line for empty code', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const { gutterElement } = buildCodeDOM({
        code: '',
        languageName: 'JavaScript',
        readOnly: false,
        copyLabel: 'Copy code',
      });

      expect(gutterElement.children).toHaveLength(1);
      expect(gutterElement.children[0].textContent).toBe('1');
    });

    it('gutter renders 7 lines for the Maxwell equations LaTeX demo', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');

      // The LaTeX demo in index.html must have 7 logical lines so that
      // each visual row gets its own line number (no confusing wrapping).
      const latexCode = [
        '\\begin{aligned}',
        '  e^{i\\pi} + 1 &= 0 \\\\',
        '  x &= \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a} \\\\',
        '  \\nabla \\cdot \\mathbf{E} &= \\frac{\\rho}{\\varepsilon_0} \\\\',
        '  \\nabla \\times \\mathbf{B} &= \\mu_0 \\mathbf{J} + \\mu_0 \\varepsilon_0',
        '    \\frac{\\partial \\mathbf{E}}{\\partial t}',
        '\\end{aligned}',
      ].join('\n');

      const { gutterElement } = buildCodeDOM({
        code: latexCode,
        languageName: 'LaTeX',
        readOnly: false,
        copyLabel: 'Copy code',
      });

      expect(gutterElement.children).toHaveLength(7);
      expect(gutterElement.children[6].textContent).toBe('7');
    });

    it('the card holds the code body directly', async () => {
      const { buildCodeDOM } = await import('../../../../src/tools/code/dom-builder');
      const { wrapper, gutterElement } = buildCodeDOM({
        code: 'hello',
        languageName: 'JavaScript',
        readOnly: true,
        copyLabel: 'Copy code',
      });

      expect(wrapper.children[1].children[0]).toBe(gutterElement.parentElement);
    });
  });
});
