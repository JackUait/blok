import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { API, BlockTool, BlockToolConstructorOptions } from '../../../../types';
import type { CodeData } from '../../../../types/tools/code';
import { simulateInput, simulateKeydown } from '../../../helpers/simulate';
import { leakedListeners } from '../../../helpers/listener-leaks';

vi.mock('../../../../src/shared/katex', () => ({
  renderLatex: vi.fn().mockResolvedValue('<span class="katex">rendered</span>'),
}));

vi.mock('../../../../src/tools/code/mermaid-loader', () => ({
  renderMermaid: vi.fn().mockResolvedValue('<svg>mermaid diagram</svg>'),
}));

vi.mock('../../../../src/tools/code/language-detector', () => ({
  detectLanguage: vi.fn(),
}));
import { detectLanguage } from '../../../../src/tools/code/language-detector';
import { hover, shownHint } from '../database/hint-harness';
const mockDetectLanguage = vi.mocked(detectLanguage);

const mockTokenizePrism = vi.fn().mockResolvedValue(null);
const mockIsHighlightable = vi.fn().mockReturnValue(false);

vi.mock('../../../../src/tools/code/prism-loader', () => ({
  tokenizePrism: (...args: unknown[]): unknown => mockTokenizePrism(...args),
  isHighlightable: (...args: unknown[]): unknown => mockIsHighlightable(...args),
}));

const mockApplyPrismHighlight = vi.fn().mockReturnValue(() => {});
const mockDisposePrismStyles = vi.fn();

vi.mock('../../../../src/tools/code/prism-applier', () => ({
  applyPrismHighlight: (...args: unknown[]): unknown => mockApplyPrismHighlight(...args),
  disposePrismStyles: mockDisposePrismStyles,
}));

const ENGLISH_CODE_TRANSLATIONS: Record<string, string> = {
  'tools.code.autoDetected': 'auto',
  'tools.code.plainText': 'Plain text',
};

const createMockAPI = (
  translations: Record<string, string> = ENGLISH_CODE_TRANSLATIONS
): API =>
  ({
    styles: {
      block: 'ce-block',
      inlineToolbar: '',
      inlineToolButton: '',
      inlineToolButtonActive: '',
      settingsButton: '',
      settingsButtonActive: '',
      selected: '',
    },
    i18n: { t: (k: string) => translations[k] ?? k, getLocale: () => 'en' },
    blocks: {
      getCurrentBlockIndex: vi.fn().mockReturnValue(0),
      insert: vi.fn(),
    },
  }) as unknown as API;

const createOptions = (
  data: Partial<CodeData> = {},
  overrides: { readOnly?: boolean; translations?: Record<string, string> } = {}
): BlockToolConstructorOptions<CodeData> => ({
  data: {
    code: data.code ?? '',
    language: data.language ?? 'plain text',
    ...(data.lineNumbers !== undefined ? { lineNumbers: data.lineNumbers } : {}),
  },
  config: {},
  api: createMockAPI(overrides.translations),
  readOnly: overrides.readOnly ?? false,
  block: { id: 'code-block-id' } as never,
});

// Explicit 120s ceiling (3rd describe argument): the dynamic
// `await import('../../../../src/tools/code')` pulls the highlighter import
// chain, which under heavy machine load can blow the preflight's global
// --testTimeout on whichever test pays the import first. An explicit timeout
// overrides the CLI flag (same fix as test/unit/cli/bin.test.ts in 1.6.0).
describe('CodeTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTokenizePrism.mockResolvedValue(null);
    mockIsHighlightable.mockReturnValue(false);
    mockApplyPrismHighlight.mockReturnValue(() => {});
    mockDetectLanguage.mockResolvedValue(null);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllTimers();

    // Clean up any popover elements left in document.body
    document.querySelectorAll('[data-blok-popover-opened]').forEach((el) => el.remove());
  });

  describe('editor teardown', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('leaves no listener, observer or timer behind when the editor is destroyed', async () => {
      const disconnect = vi.fn();

      vi.stubGlobal('ResizeObserver', class {
        public observe = vi.fn();
        public disconnect = disconnect;
      });
      const { CodeTool } = await import('../../../../src/tools/code');
      const added = vi.spyOn(document, 'addEventListener');
      const removed = vi.spyOn(document, 'removeEventListener');
      const tool: BlockTool = new CodeTool(createOptions({ code: 'let a = 1' }));
      const el = tool.render();
      if (!(el instanceof HTMLElement)) throw new Error('render() must return an element');
      document.body.appendChild(el);
      tool.rendered?.();
      const codeEl = el.querySelector<HTMLElement>('[data-blok-testid="code-content"]');
      if (!codeEl) throw new Error('code element missing');

      codeEl.dispatchEvent(new FocusEvent('focus'));
      codeEl.dispatchEvent(new Event('paste', { bubbles: true }));
      expect(added).toHaveBeenCalledWith('selectionchange', expect.any(Function));

      // editor.destroy() reaches the tool only through destroy(), never removed().
      tool.destroy?.();

      expect(leakedListeners(added, removed)).toEqual([]);
      expect(disconnect).toHaveBeenCalled();

      // The paste refresh must not wake up and start a language detection.
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
      await new Promise((resolve) => setTimeout(resolve, 650));
      expect(mockDetectLanguage).not.toHaveBeenCalled();

      el.remove();
    });
  });

  describe('render()', () => {
    it('localizes the plain-text language name', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions(
        { language: 'plain text' },
        { translations: { 'tools.code.plainText': 'Texte brut' } }
      ));
      const el = tool.render();
      const btn = el.querySelector('[data-blok-testid="code-language-btn"]');
      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ title: string }> };
      }>;

      expect(btn?.querySelector('[data-blok-testid="code-language-name"]')?.textContent).toBe('Texte brut');
      expect(settings[0].children.items[0].title).toBe('Texte brut');
    });

    it('returns a wrapper div with header and code element', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions());
      const el = tool.render();

      expect(el).toBeInstanceOf(HTMLDivElement);
      expect(el.querySelector('[data-blok-testid="code-content"]')).toBeTruthy();
      expect(el.querySelector('[data-blok-testid="code-language-btn"]')).toBeTruthy();
      expect(el.querySelector('[data-blok-testid="code-copy-btn"]')).toBeTruthy();
    });

    it('renders existing code content', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'console.log("hi")' }));
      const el = tool.render();
      const codeEl = el.querySelector('[data-blok-testid="code-content"]')!;

      expect(codeEl.textContent).toBe('console.log("hi")');
    });

    it('sets contentEditable on code element when not read-only', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions());
      const el = tool.render();
      const codeEl = el.querySelector('[data-blok-testid="code-content"]')!;

      expect(codeEl.getAttribute('contenteditable')).toBe('plaintext-only');
    });

    it('does not set contentEditable in read-only mode', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({}, { readOnly: true }));
      const el = tool.render();
      const codeEl = el.querySelector('[data-blok-testid="code-content"]')!;

      expect(codeEl.getAttribute('contenteditable')).toBeNull();
    });

    it('displays language name in header button', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ language: 'javascript' }));
      const el = tool.render();
      const btn = el.querySelector('[data-blok-testid="code-language-btn"]')!;

      // Language button now contains a text span + chevron SVG
      expect(btn.querySelector('[data-blok-testid="code-language-name"]')!.textContent).toBe('JavaScript');
    });

    it('language button creates a popover for language selection', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ language: 'javascript' }));
      tool.render();

      // After switching to PopoverDesktop, the old custom picker element should NOT exist
      expect(document.body.querySelector('[data-blok-testid="code-language-picker"]')).toBeNull();

      // Clean up
      tool.removed();
    });

    it('opens the language picker at its table width', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const { menuWidthPx } = await import('../../../../src/components/utils/popover/menu-width');
      const tool = new CodeTool(createOptions({ language: 'javascript' }));
      const el = tool.render();

      el.querySelector<HTMLButtonElement>('[data-blok-testid="code-language-btn"]')?.click();

      expect(document.querySelector<HTMLElement>('[data-blok-popover-opened]')?.style.getPropertyValue('--width')).toBe(menuWidthPx('code-lang-picker', 'en'));
      tool.removed();
    });

        it('clicking language button toggles the picker (closes if already open)', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ language: 'javascript' }));
      const el = tool.render();
      const langBtn = el.querySelector('[data-blok-testid="code-language-btn"]') as HTMLButtonElement;

      // First click opens the popover
      langBtn.click();
      const popover = document.querySelector('[data-blok-popover-opened]');

      expect(popover).not.toBeNull();

      // Second click on the same button should close the popover
      langBtn.click();
      const popoverAfterSecondClick = document.querySelector('[data-blok-popover-opened]');

      expect(popoverAfterSecondClick).toBeNull();

      // Clean up
      tool.removed();
    });

    it('a language pick puts the caret back in the code where it was', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'print(1)', language: 'javascript' }));
      const el = tool.render();

      document.body.appendChild(el);
      const codeEl = el.querySelector<HTMLElement>('[data-blok-testid="code-content"]');
      const langBtn = el.querySelector<HTMLButtonElement>('[data-blok-testid="code-language-btn"]');
      const text = codeEl?.firstChild;

      if (!codeEl || !langBtn || !text) {
        throw new Error('expected code element, language button and text');
      }

      codeEl.focus();
      const range = document.createRange();

      range.setStart(text, 5);
      range.collapse(true);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);

      langBtn.click();
      document.querySelector<HTMLElement>('[data-blok-item-name="python"]')?.click();

      const selection = window.getSelection();

      expect(tool.save(el).language).toBe('python');
      expect(codeEl).toHaveFocus();
      expect(selection?.anchorNode).toBe(text);
      expect(selection?.anchorOffset).toBe(5);

      tool.removed();
      el.remove();
    });

    it('a language pick leaves focus alone when the caret was not in the code', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'print(1)', language: 'javascript' }));
      const el = tool.render();

      document.body.appendChild(el);
      const codeEl = el.querySelector<HTMLElement>('[data-blok-testid="code-content"]');
      const langBtn = el.querySelector<HTMLButtonElement>('[data-blok-testid="code-language-btn"]');

      window.getSelection()?.removeAllRanges();
      langBtn?.click();
      document.querySelector<HTMLElement>('[data-blok-item-name="python"]')?.click();

      expect(tool.save(el).language).toBe('python');
      expect(codeEl).not.toHaveFocus();

      tool.removed();
      el.remove();
    });

    it('removed() cleans up popover from document.body', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions());

      tool.render();

      // After switching to PopoverDesktop, no old-style picker element should exist
      expect(document.body.querySelector('[data-blok-testid="code-language-picker"]')).toBeNull();

      tool.removed();

      // removed() should not throw when called again (idempotent cleanup)
      expect(() => tool.removed()).not.toThrow();
    });
  });

  describe('save()', () => {
    it('returns code as textContent and language', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'let x = 1;', language: 'javascript' }));
      const el = tool.render();
      const data = tool.save(el);

      expect(data.code).toBe('let x = 1;');
      expect(data.language).toBe('javascript');
    });

    it('returns raw text, not HTML', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: '<div>hello</div>' }));
      const el = tool.render();
      const data = tool.save(el);

      expect(data.code).toBe('<div>hello</div>');
      expect(data.code).not.toContain('&lt;');
    });
  });

  describe('validate()', () => {
    it('returns true for non-empty code', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions());

      expect(tool.validate({ code: 'x', language: 'plain text' })).toBe(true);
    });

    it('treats an intentionally-empty code block as valid', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions());

      expect(tool.validate({ code: '', language: 'plain text' })).toBe(true);
      expect(tool.validate({ code: '   ', language: 'plain text' })).toBe(true);
    });

    it('rejects non-string code', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions());

      expect(tool.validate({ language: 'plain text' } as CodeData)).toBe(false);
    });
  });

  describe('merge()', () => {
    it('appends code with newline separator', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'line 1' }));

      tool.render();
      tool.merge({ code: 'line 2', language: 'plain text' });

      const el = tool.render();
      const data = tool.save(el);

      expect(data.code).toBe('line 1\nline 2');
    });

    it('keeps what was typed since the block was rendered', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'line 1' }));
      const element = tool.render();
      const code = element.querySelector<HTMLElement>('[data-blok-testid="code-content"]');

      if (code === null) {
        throw new Error('no code element');
      }
      code.textContent = 'line 1 typed';
      code.dispatchEvent(new InputEvent('input', { bubbles: true }));
      tool.merge({ code: 'line 2', language: 'plain text' });

      expect(tool.save(element).code).toBe('line 1 typed\nline 2');
      // Its detection is still to come, and would count in a later test.
      tool.destroy();
    });

    it('appends trailing BR when merged code ends with newline', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'line 1' }));
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      // Merge code that ends with a newline
      tool.merge({ code: 'line 2\n', language: 'plain text' });

      // The resulting text is 'line 1\nline 2\n' — ends with newline
      // syncTrailingBr() must add a sentinel <br> so the last empty line is visible
      expect(codeEl.lastChild).toBeInstanceOf(HTMLBRElement);
      expect(codeEl.textContent).toBe('line 1\nline 2\n');

      el.remove();
    });
  });

  describe('static toolbox', () => {
    it('has icon and titleKey', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const toolbox = CodeTool.toolbox;

      expect(toolbox).toBeDefined();
      expect(!Array.isArray(toolbox) && toolbox.icon).toBeTruthy();
      expect(!Array.isArray(toolbox) && toolbox.titleKey).toBe('code');
    });

    it('has ``` shortcut for toolbox trigger', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const toolbox = CodeTool.toolbox;

      expect(!Array.isArray(toolbox) && toolbox.shortcut).toBe('```');
    });

    it('has search terms', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const toolbox = CodeTool.toolbox;

      expect(!Array.isArray(toolbox) && toolbox.searchTerms).toEqual(['code', 'pre', 'snippet', 'program']);
    });
  });

  describe('static properties', () => {
    it('isReadOnlySupported returns true', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');

      expect(CodeTool.isReadOnlySupported).toBe(true);
    });

    it('pasteConfig accepts PRE tags and triple-backtick pattern', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const config = CodeTool.pasteConfig;

      const tagNames = (config as { tags: (string | Record<string, unknown>)[] }).tags.flatMap(
        (tag) => (typeof tag === 'string' ? [tag] : Object.keys(tag))
      );

      expect(tagNames).toContain('PRE');
      expect((config as { patterns: Record<string, RegExp> }).patterns.code).toEqual(/^```/);
    });

    it('sanitize config allows code tag', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const sanitize = CodeTool.sanitize;

      expect(sanitize).toHaveProperty('code');
    });

    it('conversionConfig exports code field', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');

      expect(CodeTool.conversionConfig).toEqual({ export: 'code', import: 'code' });
    });

    /**
     * Regression: without this flag the global KeyboardNavigation.handleEnter
     * fires on top of CodeTool's own Enter handler, creating an extra block
     * and jumping the caret out of the code element.
     */
    it('enableLineBreaks is true so CodeTool owns Enter handling', async () => {
      const { CodeTool } = await import('../../../../src/tools/code') as unknown as {
        CodeTool: { enableLineBreaks?: boolean };
      };

      expect(CodeTool.enableLineBreaks).toBe(true);
    });
  });

  describe('copy button', () => {
    it('copies code to clipboard on click', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);

      Object.assign(navigator, {
        clipboard: { writeText },
      });

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'copied text' }));
      const el = tool.render();
      const copyBtn = el.querySelector('[data-blok-testid="code-copy-btn"]') as HTMLButtonElement;

      copyBtn.click();

      expect(writeText).toHaveBeenCalledWith('copied text');
    });

    it('says what it does above itself on hover', async () => {
      const { destroy, HINT_DELAY } = await import('../../../../src/components/utils/tooltip');
      const { CodeTool } = await import('../../../../src/tools/code');
      const el = new CodeTool(createOptions({ code: 'x' })).render();
      const copyBtn = el.querySelector<HTMLElement>('[data-blok-testid="code-copy-btn"]');

      document.body.append(el);
      vi.useFakeTimers();
      try {
        hover(copyBtn);
        vi.advanceTimersByTime(HINT_DELAY);
        expect(shownHint()).toEqual({ text: copyBtn?.getAttribute('aria-label'), placement: 'top' });
      } finally {
        destroy();
        vi.useRealTimers();
        el.remove();
      }
    });
  });

  describe('renderSettings()', () => {
    it('localizes the auto-detected language marker', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions(
        { language: 'plain text' },
        {
          translations: {
            'tools.code.autoDetected': 'automatique',
            'tools.code.plainText': 'Texte brut',
          },
        }
      ));

      (tool as unknown as { _detectedLanguage: string | null })._detectedLanguage = 'python';

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ title: string; secondaryLabel?: string }> };
      }>;

      expect(settings[0].children.items[0]).toMatchObject({
        title: 'Python',
        secondaryLabel: 'automatique',
      });
    });

    it('offers Copy code, and declares it before Language in the menu (RULES M7)', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'let a = 1;', language: 'javascript' }));
      const writeText = vi.fn(async () => undefined);

      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
      tool.render();
      const copy = (tool.renderSettings() as Array<{ name?: string; onActivate?: () => void }>).find((item) => item.name === 'code-copy');

      copy?.onActivate?.();

      expect(writeText).toHaveBeenCalledWith('let a = 1;');
      expect(CodeTool.blockMenu.rows).toEqual([ 'code-copy', 'code-language' ]);
      vi.unstubAllGlobals();
    });

    it('returns menu config with language submenu', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ language: 'javascript' }));

      tool.render();
      const settings = tool.renderSettings();

      expect(Array.isArray(settings)).toBe(true);
      expect((settings as Array<{ name: string }>)[0].name).toBe('code-language');
    });
  });

  describe('read-only mode', () => {
    it('renders code without contentEditable', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'read only code' }, { readOnly: true }));
      const el = tool.render();
      const codeEl = el.querySelector('[data-blok-testid="code-content"]')!;

      expect(codeEl.textContent).toBe('read only code');
      expect(codeEl.getAttribute('contenteditable')).toBeNull();
    });
  });

  describe('onPaste()', () => {
    it('has an onPaste method on the prototype', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');

      expect(typeof CodeTool.prototype.onPaste).toBe('function');
    });

    it('sets code content from pasted string', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions());
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      const pasteEvent = {
        detail: { data: 'hello world' },
      } as unknown as Parameters<typeof tool.onPaste>[0];
      tool.onPaste(pasteEvent);

      expect(codeEl.textContent).toBe('hello world');

      el.remove();
    });

    it('appends trailing BR when pasted code ends with newline', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions());
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      const pasteEvent = {
        detail: { data: 'function foo() {\n  return 1;\n}\n' },
      } as unknown as Parameters<typeof tool.onPaste>[0];
      tool.onPaste(pasteEvent);

      // Code ends with '\n' — syncTrailingBr() must add a sentinel <br>
      expect(codeEl.lastChild).toBeInstanceOf(HTMLBRElement);
      expect(codeEl.textContent).toBe('function foo() {\n  return 1;\n}\n');

      el.remove();
    });

    it('does not append trailing BR when pasted code does not end with newline', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions());
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      const pasteEvent = {
        detail: { data: 'const x = 1;' },
      } as unknown as Parameters<typeof tool.onPaste>[0];
      tool.onPaste(pasteEvent);

      expect(codeEl.lastChild).not.toBeInstanceOf(HTMLBRElement);

      el.remove();
    });

    it('gutter updates after onPaste()', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'line 1' }));
      const el = tool.render();
      document.body.appendChild(el);

      const gutter = el.querySelector('[data-blok-testid="code-gutter"]')!;
      expect(gutter.children).toHaveLength(1);

      const pasteEvent = {
        detail: { data: 'line 1\nline 2\nline 3' },
      } as unknown as Parameters<typeof tool.onPaste>[0];
      tool.onPaste(pasteEvent);

      // Gutter must reflect the new 3-line content without re-rendering
      expect(gutter.children).toHaveLength(3);

      el.remove();
    });

    it('gutter updates after native paste when input event does not fire', async () => {
      // Regression: Chrome skips the `input` event on native paste into a
      // plaintext-only contenteditable that contains syntax-highlight spans,
      // leaving the gutter desynced from the text content.  A `paste` listener
      // on the code element must refresh the gutter even when `input` is silent.
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'line 1' }));
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]')!;
      expect(gutter.children).toHaveLength(1);

      // Simulate native paste: mutate content synchronously, dispatch paste event,
      // suppress any subsequent input event the way Chrome does in the bug.
      codeEl.append(document.createTextNode('pasted 1\npasted 2\npasted 3'));
      codeEl.dispatchEvent(new Event('paste', { bubbles: true }));

      // Allow the paste listener's deferred refresh to run.
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });

      // "line 1" + "pasted 1" on line 1, then "pasted 2" and "pasted 3" on lines 2 and 3.
      expect(gutter.children).toHaveLength(3);

      el.remove();
      // The paste listener's deferred refresh scheduled a real 600ms detection
      // debounce; cancel it so it can't straggle into a later test.
      tool.removed();
    });
  });

  describe('view mode', () => {
    it('shows view mode segmented control for latex language', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      expect(el.querySelector('[data-blok-testid="code-view-mode"]')).toBeTruthy();
      expect(el.querySelector('[data-blok-testid="code-mode-code"]')).toBeTruthy();
      expect(el.querySelector('[data-blok-testid="code-mode-preview"]')).toBeTruthy();
      expect(el.querySelector('[data-blok-testid="code-mode-split"]')).toBeTruthy();
    });

    it('does not show view mode control for non-previewable language', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;', language: 'javascript' }));
      const el = tool.render();

      const viewMode = el.querySelector('[data-blok-testid="code-view-mode"]');
      expect(viewMode === null || (viewMode as HTMLElement).hidden).toBe(true);
    });

    it('shows view mode control when language changes from non-previewable to latex', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x = 1', language: 'javascript' }));
      const el = tool.render();

      const settings = tool.renderSettings() as Array<{ children: { items: Array<{ onActivate: () => void; title: string }> } }>;
      settings[0].children.items.find((i) => i.title === 'LaTeX')?.onActivate();

      const viewMode = el.querySelector('[data-blok-testid="code-view-mode"]');
      expect(viewMode).not.toBeNull();
      expect((viewMode as HTMLElement).hidden).toBe(false);
    });

    it('hides view mode control when language changes from latex to non-previewable', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      const settings = tool.renderSettings() as Array<{ children: { items: Array<{ onActivate: () => void; title: string }> } }>;
      settings[0].children.items.find((i) => i.title === 'JavaScript')?.onActivate();

      const viewMode = el.querySelector('[data-blok-testid="code-view-mode"]');
      expect(viewMode === null || (viewMode as HTMLElement).hidden).toBe(true);
    });

    it('keeps view mode control visible when switching between two previewable languages', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'graph TD; A-->B;', language: 'mermaid' }));
      const el = tool.render();

      const settings = tool.renderSettings() as Array<{ children: { items: Array<{ onActivate: () => void; title: string }> } }>;
      settings[0].children.items.find((i) => i.title === 'LaTeX')?.onActivate();

      const viewMode = el.querySelector('[data-blok-testid="code-view-mode"]');
      expect(viewMode).not.toBeNull();
      expect((viewMode as HTMLElement).hidden).toBe(false);
    });

    it('shows preview container for latex language', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      expect(el.querySelector('[data-blok-testid="code-preview"]')).toBeTruthy();
    });

    it('defaults to preview active for latex', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      const preElement = el.querySelector('pre')!;
      const previewEl = el.querySelector('[data-blok-testid="code-preview"]')!;

      // Preview is visible, code is hidden
      expect(preElement.hidden).toBe(true);
      expect((previewEl as HTMLElement).hidden).toBe(false);
    });

    // Find calls expand() to show a match in the source behind the preview.
    it('expand() switches from the preview to the code', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      tool.expand();

      expect(el.querySelector('pre')?.hidden).toBe(false);
      expect(el.querySelector<HTMLElement>('[data-blok-testid="code-preview"]')?.hidden).toBe(true);
    });

    it('expand() keeps split view, where the code already shows', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      el.querySelector<HTMLButtonElement>('[data-blok-testid="code-mode-split"]')?.click();
      tool.expand();

      expect(el.querySelector('pre')?.hidden).toBe(false);
      expect(el.querySelector<HTMLElement>('[data-blok-testid="code-preview"]')?.hidden).toBe(false);
    });

    it('clicking code mode button shows code and hides preview', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      const codeBtn = el.querySelector('[data-blok-testid="code-mode-code"]') as HTMLButtonElement;

      codeBtn.click();

      const preElement = el.querySelector('pre')!;
      const previewEl = el.querySelector('[data-blok-testid="code-preview"]')!;

      expect(preElement.hidden).toBe(false);
      expect((previewEl as HTMLElement).hidden).toBe(true);
    });

    it('clicking preview mode button from code shows only preview', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      // Switch to code first
      const codeBtn = el.querySelector('[data-blok-testid="code-mode-code"]') as HTMLButtonElement;
      codeBtn.click();

      // Switch back to preview
      const previewBtn = el.querySelector('[data-blok-testid="code-mode-preview"]') as HTMLButtonElement;
      previewBtn.click();

      const preElement = el.querySelector('pre')!;
      const previewEl = el.querySelector('[data-blok-testid="code-preview"]')!;

      expect(preElement.hidden).toBe(true);
      expect((previewEl as HTMLElement).hidden).toBe(false);
    });

    it('clicking split mode button shows both code and preview', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      const splitBtn = el.querySelector('[data-blok-testid="code-mode-split"]') as HTMLButtonElement;
      splitBtn.click();

      const preElement = el.querySelector('pre')!;
      const previewEl = el.querySelector('[data-blok-testid="code-preview"]')!;

      // Both visible in split mode
      expect(preElement.hidden).toBe(false);
      expect((previewEl as HTMLElement).hidden).toBe(false);
    });

    it('split container uses flex-row layout in split mode', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      const splitBtn = el.querySelector('[data-blok-testid="code-mode-split"]') as HTMLButtonElement;
      splitBtn.click();

      const splitContainer = el.querySelector('[data-blok-testid="code-split-container"]') as HTMLElement;

      expect(splitContainer.className).toContain('flex-row');
    });

    it('split container uses flex-col layout in non-split modes', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      const splitContainer = el.querySelector('[data-blok-testid="code-split-container"]') as HTMLElement;

      // Default mode is preview — split container should be flex-col
      expect(splitContainer.className).toContain('flex-col');
      expect(splitContainer.className).not.toContain('flex-row');
    });

    it('active mode button has aria-pressed true', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();

      // Default is preview
      const previewBtn = el.querySelector('[data-blok-testid="code-mode-preview"]') as HTMLButtonElement;
      expect(previewBtn.getAttribute('aria-pressed')).toBe('true');

      // Others are not pressed
      const codeBtn = el.querySelector('[data-blok-testid="code-mode-code"]') as HTMLButtonElement;
      const splitBtn = el.querySelector('[data-blok-testid="code-mode-split"]') as HTMLButtonElement;
      expect(codeBtn.getAttribute('aria-pressed')).toBe('false');
      expect(splitBtn.getAttribute('aria-pressed')).toBe('false');
    });

    it('read-only mode with latex shows preview only (no view mode control)', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }, { readOnly: true }));
      const el = tool.render();

      // Preview shown, code hidden
      expect(el.querySelector('[data-blok-testid="code-preview"]')).toBeTruthy();
      expect(el.querySelector('pre')!.hidden).toBe(true);
      // No view mode control in read-only
      expect(el.querySelector('[data-blok-testid="code-view-mode"]')).toBeNull();
    });

    it.each([false, true])('pins the rendered preview LTR so math and diagrams do not mirror in RTL (readOnly: %s)', async (readOnly) => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x = \\frac12', language: 'latex' }, { readOnly }));
      const el = tool.render();

      expect(el.querySelector('[data-blok-testid="code-preview"]')?.getAttribute('dir')).toBe('ltr');
    });

    it('shows view mode control for mermaid language', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'graph TD; A-->B;', language: 'mermaid' }));
      const el = tool.render();

      expect(el.querySelector('[data-blok-testid="code-view-mode"]')).toBeTruthy();
    });

    it('shows preview container for mermaid language', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'graph TD; A-->B;', language: 'mermaid' }));
      const el = tool.render();

      expect(el.querySelector('[data-blok-testid="code-preview"]')).toBeTruthy();
    });

    it('calls renderMermaid (not renderLatex) for mermaid language', async () => {
      const { renderMermaid } = await import('../../../../src/tools/code/mermaid-loader');
      const { renderLatex } = await import('../../../../src/shared/katex');
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'graph TD; A-->B;', language: 'mermaid' }));
      tool.render();

      // Wait for async renderPreview to complete
      await vi.waitFor(() => {
        expect(renderMermaid).toHaveBeenCalledWith('graph TD; A-->B;', expect.any(Function));
      });
      expect(renderLatex).not.toHaveBeenCalled();
    });

    it('calls renderLatex (not renderMermaid) for latex language', async () => {
      const { renderMermaid } = await import('../../../../src/tools/code/mermaid-loader');
      const { renderLatex } = await import('../../../../src/shared/katex');
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      tool.render();

      await vi.waitFor(() => {
        expect(renderLatex).toHaveBeenCalledWith('E = mc^2');
      });
      expect(renderMermaid).not.toHaveBeenCalled();
    });

    it('draws a mermaid diagram again when the theme changes, until the block is removed', async () => {
      const { renderMermaid } = await import('../../../../src/tools/code/mermaid-loader');
      const { CodeTool } = await import('../../../../src/tools/code');
      const code = 'graph TD; Theme-->Change;';
      const drawn = (): number => vi.mocked(renderMermaid).mock.calls.filter(([source]) => source === code).length;
      const tool = new CodeTool(createOptions({ code, language: 'mermaid' }));

      tool.render();
      await vi.waitFor(() => expect(drawn()).toBe(1));
      vi.mocked(renderMermaid).mockClear();
      document.documentElement.setAttribute('data-blok-theme', 'dark');
      await vi.waitFor(() => expect(drawn()).toBe(1));

      tool.removed();
      document.documentElement.removeAttribute('data-blok-theme');
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(drawn()).toBe(1);
    });

    it('does not draw a formula again when the theme changes', async () => {
      const { renderLatex } = await import('../../../../src/shared/katex');
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x^2', language: 'latex' }));

      tool.render();
      vi.mocked(renderLatex).mockClear();
      document.documentElement.setAttribute('data-blok-theme', 'dark');
      await new Promise((resolve) => setTimeout(resolve, 0));
      document.documentElement.removeAttribute('data-blok-theme');
      tool.removed();
      expect(renderLatex).not.toHaveBeenCalled();
    });

    it('read-only mode with mermaid shows preview only (no view mode control)', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'graph TD; A-->B;', language: 'mermaid' }, { readOnly: true }));
      const el = tool.render();

      expect(el.querySelector('[data-blok-testid="code-preview"]')).toBeTruthy();
      expect(el.querySelector('pre')!.hidden).toBe(true);
      expect(el.querySelector('[data-blok-testid="code-view-mode"]')).toBeNull();
    });

    it('does not throw when language switches away before renderPreview resolves', async () => {
      const { renderLatex } = await import('../../../../src/shared/katex');
      // Hold the render promise so we can switch language before it resolves
      let resolveRender!: (v: string) => void;
      vi.mocked(renderLatex).mockReturnValueOnce(new Promise<string>((res) => { resolveRender = res; }));

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      tool.render();

      // Switch away from latex — clears _previewContainer mid-flight
      const settings = tool.renderSettings() as Array<{ children: { items: Array<{ onActivate: () => void; title: string }> } }>;
      settings[0].children.items.find((i) => i.title === 'JavaScript')?.onActivate();

      // Resolve the deferred render — should NOT produce an unhandled error
      resolveRender('<span>ok</span>');
      await new Promise<void>((res) => setTimeout(res, 0));
    });
  });

  describe('syntax highlighting', () => {
    it('highlights code after rendered() for highlightable language', async () => {
      mockIsHighlightable.mockReturnValue(true);
      mockTokenizePrism.mockResolvedValue('<span class="token keyword">const</span>');

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1', language: 'javascript' }));
      tool.render();
      tool.rendered();

      await vi.waitFor(() => {
        expect(mockTokenizePrism).toHaveBeenCalledWith('const x = 1', 'javascript');
      });
      expect(mockApplyPrismHighlight).toHaveBeenCalled();
    });

    it('does not highlight unhighlightable languages', async () => {
      mockIsHighlightable.mockReturnValue(false);

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'plain text', language: 'plain text' }));
      tool.render();
      tool.rendered();

      await new Promise((r) => setTimeout(r, 10));
      expect(mockTokenizePrism).not.toHaveBeenCalled();
    });

    it('re-highlights when language changes', async () => {
      mockIsHighlightable.mockReturnValue(true);
      mockTokenizePrism.mockResolvedValue('<span class="token keyword">x</span>');

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x = 1', language: 'javascript' }));
      const el = tool.render();

      const settings = tool.renderSettings() as Array<{ children: { items: Array<{ onActivate: () => void; title: string }> } }>;
      const pythonItem = settings[0].children.items.find((i) => i.title === 'Python');
      pythonItem?.onActivate();

      await vi.waitFor(() => {
        expect(mockTokenizePrism).toHaveBeenCalledWith(expect.any(String), 'python');
      });

      // Verify observable behavior: language button text updates to the new language
      const langBtn = el.querySelector('[data-blok-testid="code-language-btn"]')!;
      expect(langBtn.querySelector('[data-blok-testid="code-language-name"]')!.textContent).toBe('Python');
    });

    it('disposes highlights in removed() and re-renders cleanly', async () => {
      const mockCleanup = vi.fn();
      mockIsHighlightable.mockReturnValue(true);
      mockTokenizePrism.mockResolvedValue('<span class="token keyword">x</span>');
      mockApplyPrismHighlight.mockReturnValue(mockCleanup);

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'test', language: 'javascript' }));
      tool.render();
      tool.rendered();

      await vi.waitFor(() => {
        expect(mockApplyPrismHighlight).toHaveBeenCalled();
      });

      tool.removed();
      expect(mockCleanup).toHaveBeenCalled();

      // Verify observable behavior: tool can re-render correctly and save data is intact
      const el2 = tool.render();
      const savedData = tool.save(el2);
      expect(savedData.code).toBe('test');
      expect(savedData.language).toBe('javascript');
    });

    it('does NOT invoke prior cleanup when re-highlighting with the same language', async () => {
      // Prior cleanup wipes innerHTML to plain text BEFORE applyPrismHighlight
      // can save caret offset. Invoking cleanup between same-lang re-highlights
      // destroys the caret position on every keystroke. Only lang-change and
      // removed() need to dispose.
      const mockCleanup1 = vi.fn();
      const mockCleanup2 = vi.fn();
      mockIsHighlightable.mockReturnValue(true);
      mockTokenizePrism.mockResolvedValue('<span class="token keyword">x</span>');
      mockApplyPrismHighlight
        .mockReturnValueOnce(mockCleanup1)
        .mockReturnValueOnce(mockCleanup2);

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x=1', language: 'javascript' }));
      const el = tool.render();
      tool.rendered();

      await vi.waitFor(() => {
        expect(mockApplyPrismHighlight).toHaveBeenCalledTimes(1);
      });

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;
      codeEl.textContent = 'x=2';
      simulateInput(codeEl);

      await vi.waitFor(() => {
        expect(mockApplyPrismHighlight).toHaveBeenCalledTimes(2);
      });

      expect(mockCleanup1).not.toHaveBeenCalled();
      // Observable outcome: the edited content survives the same-language re-highlight.
      expect(tool.save(el).code).toBe('x=2');

      // Cancel the pending 600ms language-detection debounce this real-timer
      // input scheduled, so it can't fire as a straggler during a later test
      // and inflate the shared detectLanguage mock.
      tool.removed();
    });

    it('invokes prior cleanup when re-highlighting with a different language', async () => {
      const mockCleanupJs = vi.fn();
      const mockCleanupPy = vi.fn();
      mockIsHighlightable.mockReturnValue(true);
      mockTokenizePrism.mockResolvedValue('<span class="token keyword">x</span>');
      mockApplyPrismHighlight
        .mockReturnValueOnce(mockCleanupJs)
        .mockReturnValueOnce(mockCleanupPy);

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x=1', language: 'javascript' }));
      const el = tool.render();
      tool.rendered();

      await vi.waitFor(() => {
        expect(mockApplyPrismHighlight).toHaveBeenCalledTimes(1);
      });

      const settings = tool.renderSettings() as Array<{ children: { items: Array<{ onActivate: () => void; title: string }> } }>;
      const pythonItem = settings[0].children.items.find((i) => i.title === 'Python');
      pythonItem?.onActivate();

      await vi.waitFor(() => {
        expect(mockApplyPrismHighlight).toHaveBeenCalledTimes(2);
      });

      expect(mockCleanupJs).toHaveBeenCalled();
      // Observable outcome: the language switch is reflected in save data and the language button label.
      expect(tool.save(el).language).toBe('python');
      expect(el.querySelector('[data-blok-testid="code-language-name"]')!.textContent).toBe('Python');
    });
  });

  describe('line numbers', () => {
    it('renders a gutter element with line numbers', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'line 1\nline 2\nline 3' }));
      const el = tool.render();
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]');

      expect(gutter).not.toBeNull();
      expect(gutter!.children).toHaveLength(3);
    });

    it('gutter shows correct line numbers', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'a\nb\nc\nd\ne' }));
      const el = tool.render();
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]')!;

      expect(gutter.children[0].textContent).toBe('1');
      expect(gutter.children[4].textContent).toBe('5');
    });

    it('updates gutter on input', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'line 1' }));
      const el = tool.render();
      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]')!;

      expect(gutter.children).toHaveLength(1);

      // Simulate typing a new line
      codeEl.textContent = 'line 1\nline 2\nline 3';
      simulateInput(codeEl);

      expect(gutter.children).toHaveLength(3);

      // Cancel the pending 600ms detection debounce scheduled by this
      // real-timer input so it can't straggle into a later test.
      tool.removed();
    });

    it('keeps the numbers already drawn when lines are added or removed', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const el = new CodeTool(createOptions({ code: 'a\nb\nc' })).render();
      const code = el.querySelector<HTMLElement>('[data-blok-testid="code-content"]')!;
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]')!;
      const first = gutter.children[0];
      const type = (text: string): void => {
        code.textContent = text;
        simulateInput(code);
      };

      type('a\nb\nc\nd\ne');
      expect(gutter.children[0]).toBe(first);
      expect(Array.from(gutter.children, (line) => line.textContent)).toEqual(['1', '2', '3', '4', '5']);
      expect(Array.from(gutter.children, (line) => line.getAttribute('data-line-index'))).toEqual(['0', '1', '2', '3', '4']);

      type('a\nb');
      expect(gutter.children[0]).toBe(first);
      expect(Array.from(gutter.children, (line) => line.textContent)).toEqual(['1', '2']);
    });

    it('updates gutter immediately when Enter creates a new line', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'line 1' }));
      const el = tool.render();

      // Element must be in the DOM for window.getSelection() to work
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]')!;

      expect(gutter.children).toHaveLength(1);

      // Place caret at end of the code element
      const range = document.createRange();
      const textNode = codeEl.firstChild!;
      range.setStart(textNode, textNode.textContent!.length);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);

      // Dispatch keydown Enter — handled by handleCodeKeydown which inserts
      // '\n' via Range API; preventDefault suppresses the native input event
      simulateKeydown(codeEl, 'Enter');

      // Gutter must update immediately — not wait for the next input event
      expect(gutter.children).toHaveLength(2);
      expect(gutter.children[0].textContent).toBe('1');
      expect(gutter.children[1].textContent).toBe('2');

      el.remove();
      // A handled Enter keydown also schedules the 600ms detection debounce.
      tool.removed();
    });

    it('appends trailing BR when Enter creates a trailing newline', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'hello' }));
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      // Place caret at end
      const range = document.createRange();
      range.setStart(codeEl.firstChild!, 5);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);

      // Press Enter at end of text
      simulateKeydown(codeEl, 'Enter');

      // A <br> sentinel should be appended so the browser renders the empty line
      expect(codeEl.lastChild).toBeInstanceOf(HTMLBRElement);
      // textContent must NOT include the BR (it's invisible to content)
      expect(codeEl.textContent).toBe('hello\n');

      el.remove();
      // A handled Enter keydown also schedules the 600ms detection debounce.
      tool.removed();
    });

    it('Shift+Enter moves the caret into the block it creates below', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const options = createOptions({ code: 'hello' });
      const setToBlock = vi.fn();
      const api = options.api as unknown as {
        blocks: { insert: ReturnType<typeof vi.fn> };
        caret: { setToBlock: ReturnType<typeof vi.fn> };
      };

      api.blocks.insert.mockReturnValue({ id: 'below' });
      api.caret = { setToBlock };

      const tool = new CodeTool(options);
      const el = tool.render();

      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      simulateKeydown(codeEl, 'Enter', { shiftKey: true });

      expect(setToBlock).toHaveBeenCalledWith('below', 'start');
      expect(api.blocks.insert).toHaveBeenCalledWith(undefined, undefined, undefined, 1, undefined, undefined, undefined, undefined, undefined, undefined);

      el.remove();
      tool.removed();
    });

    it('does not append BR when Enter is pressed in the middle of text', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'helloworld' }));
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      // Place caret in the middle (after "hello")
      const range = document.createRange();
      range.setStart(codeEl.firstChild!, 5);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);

      simulateKeydown(codeEl, 'Enter');

      // No BR needed — newline is followed by "world"
      expect(codeEl.lastChild).not.toBeInstanceOf(HTMLBRElement);
      expect(codeEl.textContent).toBe('hello\nworld');

      el.remove();
      // A handled Enter keydown also schedules the 600ms detection debounce.
      tool.removed();
    });

    it('removes trailing BR when input makes content no longer end with newline', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'hello' }));
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      // Place caret at end and press Enter to create trailing newline + BR
      const range = document.createRange();
      range.setStart(codeEl.firstChild!, 5);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);

      simulateKeydown(codeEl, 'Enter');
      expect(codeEl.lastChild).toBeInstanceOf(HTMLBRElement);

      // Simulate user typing on the new line (browser modifies text node)
      const textNode = codeEl.firstChild!;
      (textNode as Text).data = 'hello\nx';
      simulateInput(codeEl);

      // BR should be removed — content no longer ends with \n
      expect(codeEl.lastChild).not.toBeInstanceOf(HTMLBRElement);

      el.remove();
      // Cancel the pending 600ms detection debounce scheduled by this
      // real-timer input so it can't straggle into a later test.
      tool.removed();
    });

    it('save() excludes the trailing BR from saved data', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'hello' }));
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      // Press Enter at end to create trailing newline + BR
      const range = document.createRange();
      range.setStart(codeEl.firstChild!, 5);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);

      simulateKeydown(codeEl, 'Enter');

      // save() should return the text content without the BR
      const data = tool.save(el);
      expect(data.code).toBe('hello\n');

      el.remove();
      // A handled Enter keydown also schedules the 600ms detection debounce.
      tool.removed();
    });

    it('save() includes lineNumbers field', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'test' }));
      const el = tool.render();
      const data = tool.save(el);

      expect(data).toHaveProperty('lineNumbers');
      expect(data.lineNumbers).toBe(true);
    });

    it('restores lineNumbers false from saved data', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'hello', lineNumbers: false }));
      const el = tool.render();
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]') as HTMLElement;

      expect(gutter.hidden).toBe(true);
    });

    it('defaults lineNumbers to true when not provided', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'hello' }));
      const el = tool.render();
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]') as HTMLElement;

      expect(gutter.hidden).toBe(false);
    });

    it('gutter updates after merge()', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'line 1' }));
      tool.render();

      tool.merge({ code: 'line 2\nline 3', language: 'plain text' });

      const el = tool.render();
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]')!;

      // 'line 1\nline 2\nline 3' = 3 lines
      expect(gutter.children).toHaveLength(3);
    });

    it('gutter updates live (without re-render) after merge()', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'line 1' }));
      // Render once and keep the live DOM reference
      const el = tool.render();
      document.body.appendChild(el);

      const gutter = el.querySelector('[data-blok-testid="code-gutter"]')!;
      expect(gutter.children).toHaveLength(1);

      // Merge adds two more lines — gutter must update in-place, no re-render
      tool.merge({ code: 'line 2\nline 3', language: 'plain text' });

      expect(gutter.children).toHaveLength(3);

      el.remove();
    });

    it('gutter is hidden when preview is active for previewable language', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]') as HTMLElement;

      // Preview defaults to active for previewable languages
      expect(gutter.hidden).toBe(true);
    });

    it('gutter is restored when switching from preview to code via view mode', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }));
      const el = tool.render();
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]') as HTMLElement;
      const codeBtn = el.querySelector('[data-blok-testid="code-mode-code"]') as HTMLButtonElement;

      expect(gutter.hidden).toBe(true);

      codeBtn.click();

      expect(gutter.hidden).toBe(false);
    });

    it('gutter is hidden in read-only mode with previewable language', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'E = mc^2', language: 'latex' }, { readOnly: true }));
      const el = tool.render();
      const gutter = el.querySelector('[data-blok-testid="code-gutter"]') as HTMLElement;

      expect(gutter.hidden).toBe(true);
    });
  });

  describe('setReadOnly', () => {
    it('sets contentEditable to false when entering readonly', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;' }));
      const el = tool.render();
      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      expect(codeEl.getAttribute('contenteditable')).toBe('plaintext-only');

      tool.setReadOnly(true);

      expect(codeEl.getAttribute('contenteditable')).toBe('false');
    });

    it('sets contentEditable to plaintext-only when exiting readonly', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;' }, { readOnly: true }));
      const el = tool.render();
      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      expect(codeEl.getAttribute('contenteditable')).toBeNull();

      tool.setReadOnly(false);

      expect(el.querySelector('[data-blok-testid="code-content"]')?.getAttribute('contenteditable')).toBe('plaintext-only');
    });

    it('removes spellcheck when entering readonly', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;' }));
      const el = tool.render();
      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      expect(codeEl.getAttribute('spellcheck')).toBe('false');

      tool.setReadOnly(true);

      expect(codeEl.hasAttribute('spellcheck')).toBe(false);
    });

    it('restores spellcheck when exiting readonly', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;' }, { readOnly: true }));
      const el = tool.render();
      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      expect(codeEl.hasAttribute('spellcheck')).toBe(false);

      tool.setReadOnly(false);

      expect(el.querySelector('[data-blok-testid="code-content"]')?.getAttribute('spellcheck')).toBe('false');
    });

    it('mutates code element in-place across toggle', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'hello' }));
      const el = tool.render();
      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      tool.setReadOnly(true);

      // Same code element reference should be in the DOM
      expect(el.querySelector('[data-blok-testid="code-content"]')).toBe(codeEl);
      expect(codeEl.getAttribute('contenteditable')).toBe('false');

      tool.setReadOnly(false);

      expect(el.querySelector('[data-blok-testid="code-content"]')).toBe(codeEl);
      expect(codeEl.getAttribute('contenteditable')).toBe('plaintext-only');
    });

    it('hides the language chevron when entering readonly', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;' }));
      const el = tool.render();
      const chevron = el.querySelector('[data-blok-testid="code-language-chevron"]') as HTMLElement;

      expect(chevron.hidden).toBe(false);

      tool.setReadOnly(true);

      expect(chevron.hidden).toBe(true);
    });

    it('turns the language label into plain text when entering readonly and back', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;' }));
      const el = tool.render();
      const langBtn = el.querySelector('[data-blok-testid="code-language-btn"]') as HTMLElement;

      expect(langBtn.className).toContain('cursor-pointer');
      expect(langBtn.tabIndex).toBe(0);

      tool.setReadOnly(true);

      expect(langBtn.className).not.toContain('cursor-pointer');
      expect(langBtn.className).not.toContain('hover:bg-fill-row-hover-overlay');
      expect(langBtn.tabIndex).toBe(-1);

      tool.setReadOnly(false);

      expect(langBtn.className).toContain('cursor-pointer');
      expect(langBtn.className).toContain('hover:bg-fill-row-hover-overlay');
      expect(langBtn.tabIndex).toBe(0);
    });

    it('restores the language chevron and picker when exiting readonly', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;' }, { readOnly: true }));
      const el = tool.render();
      const chevron = el.querySelector('[data-blok-testid="code-language-chevron"]') as HTMLElement;

      expect(chevron.hidden).toBe(true);

      tool.setReadOnly(false);

      const restoredChevron = el.querySelector('[data-blok-testid="code-language-chevron"]') as HTMLElement;
      const langBtn = el.querySelector('[data-blok-testid="code-language-btn"]') as HTMLButtonElement;

      expect(restoredChevron.hidden).toBe(false);
      expect(langBtn.getAttribute('aria-haspopup')).toBe('listbox');
    });

    it('is a no-op when called before render', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'hello' }));

      // Should not throw
      expect(() => tool.setReadOnly(true)).not.toThrow();
    });
  });

  // Collaboration boots every block read-only and flips it editable in place.
  describe('read-only boot, then setReadOnly(false)', () => {
    const testIds = (root: HTMLElement): Array<string | null> =>
      Array.from(root.querySelectorAll('[data-blok-testid]')).map((node) => node.getAttribute('data-blok-testid'));

    const caretAtEnd = (codeEl: HTMLElement): void => {
      const range = document.createRange();

      range.selectNodeContents(codeEl);
      range.collapse(false);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    };

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('builds the view-mode group for a mermaid block and switches modes', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'graph TD; A-->B;', language: 'mermaid' }, { readOnly: true }));
      const el = tool.render();

      document.body.appendChild(el);
      tool.setReadOnly(false);

      const modeButtons = el.querySelectorAll<HTMLButtonElement>('[data-mode]');

      expect(modeButtons).toHaveLength(3);

      const codeBtn = el.querySelector<HTMLButtonElement>('[data-mode="code"]');
      const pre = el.querySelector('pre') as HTMLElement;

      expect(pre.hidden).toBe(true);

      codeBtn?.click();

      expect(pre.hidden).toBe(false);
      expect((el.querySelector('[data-blok-testid="code-preview"]') as HTMLElement).hidden).toBe(true);
    });

    it('indents on Tab like an editable-boot block', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x' }, { readOnly: true }));
      const el = tool.render();

      document.body.appendChild(el);
      tool.setReadOnly(false);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      caretAtEnd(codeEl);

      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });

      codeEl.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(codeEl.textContent).toBe('x\t');
      tool.removed();
    });

    it('does not stack listeners when made editable twice', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x' }, { readOnly: true }));
      const el = tool.render();

      document.body.appendChild(el);
      tool.setReadOnly(false);
      tool.setReadOnly(false);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      caretAtEnd(codeEl);
      simulateKeydown(codeEl, 'Tab', { cancelable: true });

      expect(codeEl.textContent).toBe('x\t');
      tool.removed();
    });

    it('ends with the same DOM and saved data as an editable-boot block', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const data = { code: 'E = mc^2', language: 'latex' };
      const flipped = new CodeTool(createOptions(data, { readOnly: true }));
      const flippedEl = flipped.render();
      const savedBefore = flipped.save(flippedEl);

      flipped.setReadOnly(false);

      const editable = new CodeTool(createOptions(data));
      const editableEl = editable.render();

      expect(testIds(flippedEl)).toEqual(testIds(editableEl));
      expect(flippedEl.innerHTML).toBe(editableEl.innerHTML);
      expect(flipped.save(flippedEl)).toEqual(savedBefore);
    });

    it('keeps the tool root element Blok holds', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x' }, { readOnly: true }));
      const el = tool.render();

      tool.setReadOnly(false);

      expect(tool.getToolbarAnchorElement()).toBe(el);
    });

    it('goes back to read-only after the flip', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x' }, { readOnly: true }));
      const el = tool.render();

      tool.setReadOnly(false);
      tool.setReadOnly(true);

      expect(el.querySelector('[data-blok-testid="code-content"]')?.getAttribute('contenteditable')).toBe('false');
    });
  });

  describe('language button chevron', () => {
    it('language button contains a chevron-down icon', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ language: 'javascript' }));
      const el = tool.render();
      const langBtn = el.querySelector('[data-blok-testid="code-language-btn"]') as HTMLButtonElement;

      // Button should contain both text and an SVG chevron
      expect(langBtn.querySelector('svg')).toBeTruthy();
      expect(langBtn.textContent).toContain('JavaScript');
    });
  });

  describe('language detection', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('schedules detection on input event', async () => {
      mockDetectLanguage.mockResolvedValue('python');

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: '', language: 'plain text' }));
      vi.useFakeTimers();
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      codeEl.textContent = 'import numpy as np';
      simulateInput(codeEl);

      // Advance past the 600ms debounce
      await vi.advanceTimersByTimeAsync(600);
      expect(mockDetectLanguage).toHaveBeenCalled();

      // Allow the detection promise to resolve and rebuild the picker
      await vi.advanceTimersByTimeAsync(0);

      // Verify observable behavior: renderSettings() now includes detected language
      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ title: string; secondaryLabel?: string; icon?: string; trailingIcon?: string }> };
      }>;
      const items = settings[0].children.items;
      // Detected language item appears first (with sparkle icon, no secondary label)
      const detectedItem = items.find((i) => i.title === 'Python' && i.icon);
      expect(detectedItem).toBeDefined();
      expect(detectedItem!.title).toBe('Python');

      el.remove();
    });

    it('includes detected language item in picker when detected differs from chosen', async () => {
      // Set up detection to return 'javascript' when called
      mockDetectLanguage.mockResolvedValue('javascript');

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;', language: 'typescript' }));
      vi.useFakeTimers();
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      simulateInput(codeEl);
      await vi.advanceTimersByTimeAsync(600);
      // Allow detection promise to resolve
      await vi.advanceTimersByTimeAsync(0);

      // Inspect via public renderSettings()
      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ title: string; secondaryLabel?: string; icon?: string; trailingIcon?: string }> };
      }>;
      const items = settings[0].children.items;

      // First item should be detected language (sparkle icon, no secondary label)
      expect(items[0].title).toBe('JavaScript');
      expect(items[0].icon).toBeDefined();

      // There should also be the chosen language (TypeScript) in the list
      const chosenItem = items.find((i) => i.title === 'TypeScript');
      expect(chosenItem).toBeDefined();
      expect(chosenItem!.trailingIcon).toBeDefined();

      el.remove();
      vi.useRealTimers();
    });

    it('does not show detected section when detected matches chosen language', async () => {
      // Detection returns same language as chosen
      mockDetectLanguage.mockResolvedValue('javascript');

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;', language: 'javascript' }));
      vi.useFakeTimers();
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      simulateInput(codeEl);
      await vi.advanceTimersByTimeAsync(600);
      await vi.advanceTimersByTimeAsync(0);

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ title: string; secondaryLabel?: string; icon?: string; trailingIcon?: string }> };
      }>;
      const items = settings[0].children.items;

      // Detection ran but result matches chosen, so no 'auto' label shown
      expect(mockDetectLanguage).toHaveBeenCalled();
      const detectedItem = items.find((i) => i.secondaryLabel === 'auto');
      expect(detectedItem).toBeUndefined();

      // First item should be JavaScript with trailing check icon
      const jsItem = items.find((i) => i.title === 'JavaScript');
      expect(jsItem).toBeDefined();
      expect(jsItem!.trailingIcon).toBeDefined();

      el.remove();
      vi.useRealTimers();
    });

    it('does not show detected section when detection returns null', async () => {
      mockDetectLanguage.mockResolvedValue(null);

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: '', language: 'plain text' }));
      vi.useFakeTimers();
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      simulateInput(codeEl);
      await vi.advanceTimersByTimeAsync(600);
      await vi.advanceTimersByTimeAsync(0);

      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ title: string; secondaryLabel?: string; icon?: string; trailingIcon?: string }> };
      }>;
      const items = settings[0].children.items;

      // Detection ran but returned null, so no 'auto' label shown
      expect(mockDetectLanguage).toHaveBeenCalled();
      const detectedItem = items.find((i) => i.secondaryLabel === 'auto');
      expect(detectedItem).toBeUndefined();

      // First item should be Plain text with trailing check icon
      expect(items[0].title).toBe('Plain text');
      expect(items[0].trailingIcon).toBeDefined();

      el.remove();
      vi.useRealTimers();
    });

    it('debounces: only calls detectLanguage once for rapid input events', async () => {
      mockDetectLanguage.mockResolvedValue('python');

      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'typed three times', language: 'plain text' }));
      vi.useFakeTimers();
      const el = tool.render();
      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      simulateInput(codeEl);
      simulateInput(codeEl);
      simulateInput(codeEl);
      await vi.advanceTimersByTimeAsync(600);
      // A block of an earlier test may still have a detection on the way: only the calls with this text count.
      const calls = mockDetectLanguage.mock.calls.filter(([code]) => code === 'typed three times');

      expect(calls).toEqual([['typed three times', expect.any(Function)]]);

      // Observable: after the single detection resolves, settings includes detected language
      await vi.advanceTimersByTimeAsync(0);
      const settings = tool.renderSettings() as Array<{
        children: { items: Array<{ title: string; secondaryLabel?: string; icon?: string }> };
      }>;
      const detectedItem = settings[0].children.items.find((i) => i.title === 'Python' && i.icon);
      expect(detectedItem?.title).toBe('Python');

      el.remove();
    });
  });

  describe('getToolbarAnchorElement', () => {
    it('returns the wrapper element so toolbar positions at block top, not inside the code area', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'console.log("hello")', language: 'javascript' }));
      const rendered = tool.render();

      document.body.appendChild(rendered);

      const anchor = tool.getToolbarAnchorElement();

      // The anchor should be the wrapper element (what render() returns),
      // not the deeply nested <code contenteditable> element
      expect(anchor).toBe(rendered);

      // Verify that the code element IS a descendant (proving the anchor is the outer wrapper)
      const codeElement = rendered.querySelector('[data-blok-testid="code-content"]');

      expect(codeElement).not.toBeNull();
      expect(anchor).not.toBe(codeElement);
      expect(anchor!.contains(codeElement)).toBe(true);

      rendered.remove();
    });
  });

  describe('setData()', () => {
    it('updates code content in-place without re-rendering', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'const x = 1;', language: 'javascript' }));
      const el = tool.render();

      document.body.appendChild(el);

      const codeEl = el.querySelector('[data-blok-testid="code-content"]') as HTMLElement;

      expect(codeEl.textContent).toBe('const x = 1;');

      // setData should update in-place, returning true
      const result = (tool as unknown as { setData(data: { code: string; language: string }): boolean }).setData({
        code: 'const y = 2;',
        language: 'javascript',
      });

      expect(result).toBe(true);
      expect(codeEl.textContent).toBe('const y = 2;');

      el.remove();
    });

    it('preserves view mode when setData is called (undo/redo scenario)', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: '\\\\frac{1}{2}', language: 'latex' }));
      const el = tool.render();

      document.body.appendChild(el);

      // The default view mode for previewable languages is 'preview'.
      // Switch to 'code' mode via the button.
      const codeButton = el.querySelector('[data-mode="code"]') as HTMLButtonElement;

      expect(codeButton).not.toBeNull();
      codeButton.click();

      // Verify code mode is active: the pre element should be visible
      const preEl = el.querySelector('pre') as HTMLElement;

      expect(preEl.hidden).toBe(false);

      // Now simulate undo/redo: setData is called with updated code
      const result = (tool as unknown as { setData(data: { code: string; language: string }): boolean }).setData({
        code: '\\\\frac{2}{3}',
        language: 'latex',
      });

      expect(result).toBe(true);

      // View mode MUST still be 'code', not reset to 'preview'
      expect(preEl.hidden).toBe(false);

      el.remove();
    });

    it('updates language and refreshes language button label', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'x = 1', language: 'javascript' }));
      const el = tool.render();

      document.body.appendChild(el);

      const langBtn = el.querySelector('[data-blok-testid="code-language-btn"]') as HTMLElement;

      expect(langBtn.textContent).toContain('JavaScript');

      (tool as unknown as { setData(data: { code: string; language: string }): boolean }).setData({
        code: 'x = 1',
        language: 'python',
      });

      expect(langBtn.textContent).toContain('Python');

      el.remove();
    });

    it('updates line numbers visibility', async () => {
      const { CodeTool } = await import('../../../../src/tools/code');
      const tool = new CodeTool(createOptions({ code: 'a\nb', language: 'javascript', lineNumbers: true }));
      const el = tool.render();

      document.body.appendChild(el);

      const gutter = el.querySelector('[data-blok-testid="code-gutter"]') as HTMLElement;

      expect(gutter.hidden).toBe(false);

      (tool as unknown as { setData(data: { code: string; language: string; lineNumbers: boolean }): boolean }).setData({
        code: 'a\nb',
        language: 'javascript',
        lineNumbers: false,
      });

      expect(gutter.hidden).toBe(true);

      el.remove();
    });
  });
}, 120_000);
