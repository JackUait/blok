import { describeMath } from '../../shared/tool-descriptions/math';
import { mathSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
import type {
  API,
  BlockAPI,
  BlockTool,
  BlockToolConstructorOptions,
  ConversionConfig,
  ToolboxConfig,
  ToolSanitizerConfig,
} from '../../../types';
import type { BlockOrigin } from '../../../types/tools/block-tool';
import type { MathData } from './types';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { IconSigma20 } from '../../components/icons';
import { checkLatex } from '../../shared/katex';
import { overrideStatic } from '../../components/utils/override-static';
import { ScrollThumb } from '../../components/utils/scroll-thumb';
import { openMathEditor, type MathEditorHandle } from './editor';
import { renderMathPreview } from './preview';

export type { MathData } from './types';

/**
 * Escape a source for HTML text.
 * @param text - the TeX source
 */
const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Plain text of a text block's HTML: tags gone, entities decoded, a line break
 * kept as a newline.
 * @param html - the text block's HTML
 */
const htmlToSource = (html: string): string => {
  const template = document.createElement('template');

  template.innerHTML = html.replace(/<br\s*\/?>/gi, '\n');

  return template.content.textContent ?? '';
};

/**
 * Block equation, as in Notion: a TeX source drawn with KaTeX in display mode.
 * A click on it (or Enter while it is selected) opens a LaTeX field under it;
 * the block redraws on every key.
 */
export class MathTool implements BlockTool {
  public static get describe(): typeof describeMath {
    return describeMath;
  }

  public static set describe(value: typeof describeMath) {
    overrideStatic(this, 'describe', value);
  }

  private readonly api: API;
  private readonly block: BlockAPI | undefined;
  private readonly origin: BlockOrigin | undefined;
  private readOnly: boolean;
  private latex: string;
  private root: HTMLElement | null = null;
  private card: HTMLElement | null = null;
  private editor: MathEditorHandle | null = null;
  /** The drawn equation's sideways thumb: a native bar would run into the card's corners. */
  private thumb: ScrollThumb | null = null;
  /** Bumps on every draw, so a late KaTeX result never paints over a newer one. */
  private drawn = 0;

  constructor({ api, data, readOnly, block, origin }: BlockToolConstructorOptions<MathData>) {
    this.api = api;
    this.block = block;
    this.origin = origin;
    this.readOnly = readOnly;
    this.latex = typeof data?.latex === 'string' ? data.latex : '';
  }

  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconSigma20,
      titleKey: 'math',
      // Notion's own search words for "Block equation".
      searchTerms: ['latex', 'math', 'block', 'equation', '$$', 'formula', 'tex', 'katex'],
      searchTermKeys: ['math', 'equation', 'formula'],
      section: 'advanced',
      preview: { render: renderMathPreview, descriptionKey: 'toolbox.preview.math' },
    };
  }

  public static get conversionConfig(): ConversionConfig<MathData> {
    return {
      export: (data: MathData): string => escapeHtml(data.latex),
      import: (html: string): MathData => ({ latex: htmlToSource(html) }),
    };
  }

  public static get sanitize(): ToolSanitizerConfig {
    return mathSanitize();
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  /** Notion heads the block menu with "Block equation". */
  public static get blockMenu(): { titled: boolean } {
    return { titled: true };
  }

  public static get acceptsChildren(): boolean {
    return false;
  }

  /** Notion copies a block equation as `$$` lines. */
  public static clipboardHtml(data: Partial<MathData>): string {
    const latex = typeof data.latex === 'string' ? data.latex : '';

    return latex === '' ? '' : `<p>$$<br>${escapeHtml(latex).replace(/\n/g, '<br>')}<br>$$</p>`;
  }

  public render(): HTMLElement {
    const root = document.createElement('div');

    root.setAttribute(DATA_ATTR.tool, 'math');
    root.setAttribute(DATA_ATTR.mutationFree, 'true');
    root.setAttribute('data-blok-math', '');

    const card = document.createElement('div');

    card.setAttribute('data-blok-math-card', '');
    card.setAttribute('role', 'button');
    card.setAttribute('aria-haspopup', 'dialog');
    card.setAttribute('aria-expanded', 'false');
    card.addEventListener('click', () => this.openEditor());
    root.append(card);
    this.root = root;
    this.card = card;
    this.syncReadOnly();
    this.draw();

    return root;
  }

  public rendered(): void {
    if (this.origin === 'user' && this.latex === '' && !this.readOnly) {
      // The toolbox places the caret and closes itself after the insert; open once it is done.
      requestAnimationFrame(() => {
        if (this.root?.isConnected === true) {
          this.openEditor();
        }
      });
    }
  }

  public save(): MathData {
    return { latex: this.latex };
  }

  public validate(): boolean {
    return true;
  }

  public setData(data: Partial<MathData>): boolean {
    this.latex = typeof data.latex === 'string' ? data.latex : '';
    this.draw();

    return true;
  }

  public setReadOnly(state: boolean): void {
    this.readOnly = state;
    this.syncReadOnly();

    if (state) {
      this.editor?.close();
    }
  }

  /** Enter on the selected block opens the editor (RULES K7). */
  public onNavigationEnter(): boolean {
    if (this.readOnly) {
      return false;
    }
    this.openEditor();

    return true;
  }

  /** Cmd+Enter on the selected block opens the editor too (RULES K9). */
  public onNavigationActivate(): boolean {
    return this.onNavigationEnter();
  }

  public removed(): void {
    this.editor?.close();
  }

  public destroy(): void {
    this.editor?.close();
    this.dropThumb();
  }

  private dropThumb(): void {
    this.thumb?.destroy();
    this.thumb = null;
  }

  private syncReadOnly(): void {
    this.card?.toggleAttribute('data-read-only', this.readOnly);
  }

  private openEditor(): void {
    const card = this.card;

    if (this.readOnly || this.editor !== null || card === null) {
      return;
    }
    card.setAttribute('aria-expanded', 'true');
    this.editor = openMathEditor({
      anchor: card,
      value: this.latex,
      i18n: this.api.i18n,
      onInput: (latex) => {
        this.latex = latex;
        this.block?.dispatchChange({ typing: true });
        this.draw();
      },
      onClose: (reason) => {
        this.editor = null;
        card.setAttribute('aria-expanded', 'false');

        // Notion leaves the block selected after Done or Escape; an outside click goes where it was aimed.
        if (reason !== 'outside') {
          this.block?.select?.();
        }
      },
    });
    void this.check();
  }

  /** Tell the open editor whether the source parses. */
  private async check(): Promise<void> {
    const source = this.latex;
    const { error } = await checkLatex(source);

    if (source === this.latex) {
      this.editor?.setError(error);
    }
  }

  private draw(): void {
    const card = this.card;
    const run = ++this.drawn;

    if (card === null) {
      return;
    }

    if (this.latex === '') {
      this.dropThumb();
      card.replaceChildren(this.emptyRow());
      this.editor?.setError(null);

      return;
    }

    void checkLatex(this.latex).then(({ html, error }) => {
      if (run !== this.drawn) {
        return;
      }
      this.paint(card, html, error);
      this.editor?.setError(error);
    });
  }

  /**
   * Show the drawn formula or the parse error. A redraw while typing swaps only
   * the markup: the body, its rail and its thumb stay.
   * @param card - the equation's card
   * @param html - KaTeX's markup
   * @param error - the parse error, or null
   */
  private paint(card: HTMLElement, html: string, error: string | null): void {
    const body = card.querySelector<HTMLElement>(':scope > [data-blok-math-body]') ?? this.freshBody(card);

    if (error === null) {
      body.removeAttribute('data-blok-math-error');
      // KaTeX output, rendered with trust off (src/shared/katex.ts).
      body.innerHTML = html;
    } else {
      body.setAttribute('data-blok-math-error', '');
      body.textContent = `KaTeX parse error: ${error}`;
    }
    this.thumb?.update();
  }

  private freshBody(card: HTMLElement): HTMLElement {
    const body = document.createElement('div');
    const rail = document.createElement('div');

    body.setAttribute('data-blok-math-body', '');
    rail.setAttribute('data-blok-math-rail', '');
    rail.setAttribute('aria-hidden', 'true');
    this.dropThumb();
    card.replaceChildren(body, rail);
    this.thumb = new ScrollThumb({ host: rail, scroller: body, axis: 'x' });

    return body;
  }

  private emptyRow(): HTMLElement {
    const row = document.createElement('div');

    row.setAttribute('data-blok-math-empty-state', '');

    // Notion shows the TeX logo here; KaTeX draws it in its own fonts.
    const logo = document.createElement('span');

    logo.setAttribute('data-blok-math-logo', '');
    logo.setAttribute('aria-hidden', 'true');
    row.append(logo);
    void checkLatex('\\TeX', { displayMode: false }).then(({ html }) => {
      // KaTeX output of a fixed source, rendered with trust off.
      logo.innerHTML = html;
    });

    const label = document.createElement('span');

    label.setAttribute('data-blok-math-empty', '');
    label.textContent = this.api.i18n.t('tools.math.placeholder');
    row.append(label);

    return row;
  }
}
