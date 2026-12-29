import { describeDivider } from '../../shared/tool-descriptions/divider';
import { dividerSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
import type {
  BlockTool,
  BlockToolConstructorOptions,
  PasteConfig,
  PasteEvent,
  SanitizerConfig,
  ToolboxConfig,
} from '../../../types';
import type { DividerData } from './types';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { IconMinus20 } from '../../components/icons';
import { renderDividerPreview } from './preview';
import { twMerge } from '../../components/utils/tw';
import { DIVIDER_RULE_CLASSES, DIVIDER_WRAPPER_CLASSES } from '../../shared/tool-classes/divider';
import { overrideStatic } from '../../components/utils/override-static';

/**
 * Divider block tool — renders a thin horizontal line separator.
 * Contentless void block with no editable content or settings.
 */
export class DividerTool implements BlockTool {
  public static get describe(): typeof describeDivider {
    return describeDivider;
  }

  public static set describe(value: typeof describeDivider) {
    overrideStatic(this, 'describe', value);
  }

  /**
   * Rendered wrapper element
   */
  private element: HTMLElement | null = null;

  /**
   * @param _options - block tool constructor options (unused for divider)
   */
  constructor(_options: BlockToolConstructorOptions<DividerData>) {}

  /** The rule: the handle sits on its middle, half a pixel low as in Notion, not half a pixel high. */
  public getToolbarAnchorElement(): HTMLElement | undefined {
    return this.element?.querySelector('hr') ?? undefined;
  }

  /**
   * Render a wrapper with a semantic <hr> element inside.
   * Wrapper uses padding for spacing and minimal line-height so the
   * toolbar positioning algorithm centers correctly on the divider line.
   */
  public render(): HTMLElement {
    const wrapper = document.createElement('div');

    wrapper.className = twMerge(DIVIDER_WRAPPER_CLASSES);
    wrapper.setAttribute(DATA_ATTR.tool, 'divider');
    // Notion drags the divider from a press anywhere on its row.
    wrapper.setAttribute(DATA_ATTR.dragSurface, '');

    const hr = document.createElement('hr');

    hr.setAttribute('data-blok-divider', '');
    hr.className = twMerge(DIVIDER_RULE_CLASSES);
    wrapper.appendChild(hr);
    this.element = wrapper;

    return wrapper;
  }

  /**
   * Return empty data — divider has no content
   */
  public save(): DividerData {
    return {};
  }

  /**
   * Always valid — nothing to validate
   */
  public validate(_data: DividerData): boolean {
    return true;
  }

  /**
   * Toolbox appearance
   */
  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconMinus20,
      titleKey: 'divider',
      shortcut: '---',
      searchTerms: ['hr', 'line', 'separator', 'rule', '---', 'divider', 'delimiter', 'splitter'],
      searchTermKeys: ['divider', 'separator', 'delimiter', 'splitter'],
      section: 'basic',
      preview: { render: renderDividerPreview, descriptionKey: 'toolbox.preview.divider' },
    };
  }

  /**
   * Divider works in read-only mode
   */
  public static get isReadOnlySupported(): boolean {
    return true;
  }

  /**
   * Paste three-or-more hyphens or an <hr> element to create a divider
   */
  public static get pasteConfig(): PasteConfig {
    return {
      tags: ['HR'],
      patterns: {
        divider: /^-{3,}$/,
      },
    };
  }

  /**
   * Handle paste events — divider is contentless so no data extraction needed.
   * Must exist for the tool registry to process pasteConfig (hasOnPasteHandler check).
   */
  public onPaste(_event: PasteEvent): void {}

  /**
   * Toggle read-only mode in place. Divider is purely presentational — no-op.
   */
  public setReadOnly(_state: boolean): void {}

  /**
   * Nothing to sanitize — no HTML content
   */
  public static get sanitize(): SanitizerConfig {
    return dividerSanitize();
  }
}
