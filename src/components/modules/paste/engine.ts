import type { SanitizerConfig } from '../../../../types/configs/sanitizer-config';
import type { BlokConfig } from '../../../../types';
import type { OutputBlockData } from '../../../../types/data-formats/output-data';
import type { BlocksCutPastedPayload } from '../../../../types/events/editor-events';
import type { BlokModules } from '../../../types-internal/blok-modules';
import { Dom as dom$ } from '../../dom';
import { composeSanitizerConfig, clean } from '../../utils/sanitizer';
import { normalizeInlineMarkupHtml } from '../../utils/inline-normalization';
import { mayHoldPageReference, preservePageReferenceAnchor } from '../../../shared/page-reference';
import { protectAnnotationSpan } from '../../../shared/inline-text-sanitize';
import { preserveDateMention } from '../../../shared/date-mention';

import { BLOK_MIME_TYPE, NEXT_SPACE_MIMES, NOTION_BLOCKS_V3_MIME, SAFE_STRUCTURAL_TAGS, STRUCTURAL_TAG_ATTRIBUTES } from './constants';
import { preprocessPastedHtml } from './preprocess-pasted-html';
import { parseNotionBlocksV3 } from './notion-blocks-v3';
import { parseNextSpaceBlocks } from './next-space-blocks';
import type { PasteHandler } from './handlers/base';
import { BlokDataHandler } from './handlers/blok-data-handler';
import { FilesHandler } from './handlers/files-handler';
import { HtmlHandler } from './handlers/html-handler';
import { hasMarkdownSignals, MarkdownHandler } from '../../../markdown/markdown-handler';
import { importMarkdown, isMarkdownLoaded } from './paste-code';
import { PatternHandler } from './handlers/pattern-handler';
import { PlainGridHandler } from './handlers/plain-grid-handler';
import { TableCellsHandler } from './handlers/table-cells-handler';
import { TextHandler } from './handlers/text-handler';
import { SanitizerConfigBuilder } from './sanitizer-config';
import type { ToolRegistry } from './tool-registry';
import type { HandlerContext } from './types';
import type { PageConfig } from '../../../tools/page/types';
import type { TreePlacement } from '../../utils/tree-order';
import { pasteHtmlAsBlocks } from './html-import';
import { HostAnswers } from './host-answers';
import { htmlWithConfirmedPageReferences, livePageIds, pageReferenceIds } from './pasted-page-gate';
import { parseUntrustedDocument, parseUntrustedHtml } from '../../utils/inert-html';

/**
 * The paste pipeline: handlers, preprocessors and importers. The Paste module
 * loads it on the first paste, so an editor that never pastes never downloads it.
 */
export class PasteEngine {
  private readonly sanitizerBuilder: SanitizerConfigBuilder;
  private readonly handlers: PasteHandler[];
  private readonly blokData: BlokDataHandler;
  private readonly tableCells: TableCellsHandler;
  private readonly html: HtmlHandler;
  private readonly markdown: MarkdownHandler;
  /** What is known of each paste before it lands, by its clipboard. */
  private readonly pastes = new WeakMap<DataTransfer, PreparedPaste>();

  constructor(
    private readonly Blok: BlokModules,
    private readonly config: BlokConfig,
    private readonly toolRegistry: ToolRegistry,
    tellCutPasted?: (payload: BlocksCutPastedPayload) => void
  ) {
    this.sanitizerBuilder = new SanitizerConfigBuilder(Blok.Tools.blockTools, config);

    // Initialize handlers in priority order (higher priority first).
    // HtmlHandler (40) must precede MarkdownHandler (30): rich clipboards such
    // as Notion ship both a faithful text/html payload and a lossy markdown
    // text/plain twin, and routing picks the first eligible handler in this
    // list. Trying HTML first keeps images, links and other structure that the
    // markdown twin drops; markdown still wins when no usable HTML is present.
    this.blokData = new BlokDataHandler(Blok, toolRegistry, this.sanitizerBuilder, config, tellCutPasted);
    this.tableCells = new TableCellsHandler(Blok, toolRegistry, this.sanitizerBuilder);
    this.html = new HtmlHandler(Blok, toolRegistry, this.sanitizerBuilder, config);
    this.markdown = new MarkdownHandler(Blok, toolRegistry, this.sanitizerBuilder);
    this.handlers = [
      this.blokData,
      this.tableCells,
      new FilesHandler(Blok, toolRegistry, this.sanitizerBuilder),
      new PatternHandler(Blok, toolRegistry, this.sanitizerBuilder, config),
      this.html,
      new PlainGridHandler(Blok, toolRegistry, this.sanitizerBuilder),
      this.markdown,
      new TextHandler(Blok, toolRegistry, this.sanitizerBuilder, config),
    ];
  }

  /** Set when the editor goes; a paste still waiting on the host then drops. */
  private destroyed = false;

  /**
   * Closes the link paste menu if it is still open.
   */
  public destroy(): void {
    this.destroyed = true;
    this.handlers.forEach(handler => handler.destroy?.());
  }

  /**
   * Whether a paste of `clipboard` can land now: all its code is loaded and it
   * asks the host nothing. When not, {@link prepareFor} comes first, so the
   * paste never waits once it has changed the document.
   * @param clipboard - what is pasted
   * @param trustPageIds - see {@link processDataTransfer}
   */
  public isReadyFor(clipboard: DataTransfer, trustPageIds = false): boolean {
    if (this.pastes.get(clipboard)?.isPrepared === true) {
      return true;
    }
    if (this.waitsForMarkdown(clipboard)) {
      return false;
    }
    // Runs the host's onBeforePaste, so it always sees the page before the paste changes it.
    const paste = this.pasteOf(clipboard);

    if (this.pageConfig?.resolve === undefined) {
      return true;
    }

    // Only the converter finds the links in Markdown, and it is async.
    if (paste.markdown === undefined && /https?:/i.test(clipboard.getData('text/plain')) && this.takerOf(clipboard, paste, paste.html) === this.markdown) {
      return false;
    }

    return this.questionsOf(clipboard, paste, paste.html, trustPageIds).every(pageId => paste.answers.has(pageId));
  }

  /**
   * Does all the waiting a paste of `clipboard` may need, and changes nothing in the document.
   * @param clipboard - what is pasted
   * @param trustPageIds - see {@link processDataTransfer}
   */
  public async prepareFor(clipboard: DataTransfer, trustPageIds = false): Promise<void> {
    const paste = this.pasteOf(clipboard);

    if (this.waitsForMarkdown(clipboard)) {
      // Without it the pipeline pastes the text as it is.
      await importMarkdown().catch(() => undefined);
    }

    const ask = async (html: string): Promise<void> => {
      await Promise.all(this.questionsOf(clipboard, paste, html, trustPageIds).map(pageId => paste.answers.ask(pageId)));
    };

    await ask(paste.html);
    const html = await this.confirmedHtml(paste, trustPageIds);

    // A mention the host refused can leave a plain link, which has its own question.
    await ask(html);

    if (this.takerOf(clipboard, paste, html) === this.markdown) {
      paste.markdown = isMarkdownLoaded() ? await this.markdown.convert(clipboard.getData('text/plain'), paste.answers) : null;
    }
    paste.isPrepared = true;
  }

  private waitsForMarkdown(clipboard: DataTransfer): boolean {
    return !isMarkdownLoaded() && hasMarkdownSignals(clipboard.getData('text/plain'));
  }

  private get pageConfig(): PageConfig | undefined {
    return this.Blok.Tools.blockTools.get('page')?.settings;
  }

  private pasteOf(clipboard: DataTransfer): PreparedPaste {
    const before = this.pastes.get(clipboard);

    if (before !== undefined) {
      return before;
    }

    // Give consumers a chance to transform or drop the raw clipboard HTML
    // before any Blok preprocessing/sanitization runs. Returning a string
    // replaces the HTML for the rest of the pipeline; returning null aborts the
    // HTML paste path entirely (an empty string makes HtmlHandler bail, so the
    // paste falls through to the plain-text handler).
    const clipboardHtml = clipboard.getData('text/html');
    const html = clipboardHtml && this.config.onBeforePaste
      ? this.config.onBeforePaste(clipboardHtml) ?? ''
      : clipboardHtml;
    // Native Blok clipboard data always wins. When absent, fall back to the
    // lossless proprietary flavours of other editors (web→web paste): they
    // carry full block state (checked, language, nesting, colour…) that the
    // HTML flavour cannot. We translate them into the Blok clipboard shape so
    // they flow through the existing BlokDataHandler two-pass hierarchy builder.
    const nativeBlokData = clipboard.getData(BLOK_MIME_TYPE);
    const paste: PreparedPaste = {
      answers: new HostAnswers(this.pageConfig),
      html,
      blokData: nativeBlokData || this.readNotionBlocksV3(clipboard) || this.readNextSpaceBlocks(clipboard),
      fromBlokClipboard: nativeBlokData !== '',
      cleaned: new Map(),
      isPrepared: false,
      takers: new Map(),
    };

    this.pastes.set(clipboard, paste);

    return paste;
  }

  /** The html with every page the host did not confirm as text. */
  private async confirmedHtml(paste: PreparedPaste, trustPageIds: boolean): Promise<string> {
    // Awaited only for a mention the paste will use: block data wins over the
    // html, and BlokDataHandler checks its own pages.
    return namesPagesToConfirm(paste, trustPageIds)
      ? htmlWithConfirmedPageReferences(this.Blok, paste.html, paste.answers)
      : paste.html;
  }

  /** The handler that will take the paste, in the order of {@link routeToHandlers}. */
  private takerOf(clipboard: DataTransfer, paste: PreparedPaste, html: string): PasteHandler | undefined {
    if (paste.takers.has(html)) {
      return paste.takers.get(html);
    }

    const flavours = this.flavoursOf(clipboard, paste, html);
    const context: HandlerContext = {
      canReplaceCurrentBlock: false,
      currentBlock: this.Blok.BlockManager.currentBlock ?? undefined,
    };

    const taker = this.handlers.find((handler) => {
      const data = this.getDataForHandler(handler, flavours);

      return data !== undefined && handler.canHandle(data) > 0 && handler.claims?.(data, context) !== false;
    });

    paste.takers.set(html, taker);

    return taker;
  }

  /** The pages a paste asks the host about. */
  private questionsOf(clipboard: DataTransfer, paste: PreparedPaste, html: string, trustPageIds: boolean): string[] {
    if (this.pageConfig?.resolve === undefined) {
      return [];
    }
    const taker = this.takerOf(clipboard, paste, html);
    const toConfirm = new Set(namesPagesToConfirm(paste, trustPageIds) ? pageReferenceIds(parseUntrustedDocument(paste.html)) : []);

    if (taker === this.blokData) {
      this.blokData.pagesToConfirm(paste.blokData).forEach(pageId => toConfirm.add(pageId));
    }
    if (taker === this.tableCells && !trustPageIds) {
      this.tableCells.pagesToConfirm(html).forEach(pageId => toConfirm.add(pageId));
    }
    if (toConfirm.size > 0) {
      const live = livePageIds(this.Blok);

      [...toConfirm].filter(pageId => live.has(pageId)).forEach(pageId => paste.answers.live.add(pageId));
    }

    return [
      ...[...toConfirm].filter(pageId => !paste.answers.live.has(pageId)),
      ...(taker === this.html ? this.html.pagesToAskAbout(this.cleanedHtml(paste, html)) : []),
    ];
  }

  private cleanedHtml(paste: PreparedPaste, html: string): string {
    const before = paste.cleaned.get(html);
    const cleaned = before ?? this.cleanPastedHtml(html);

    paste.cleaned.set(html, cleaned);

    return cleaned;
  }

  private flavoursOf(dataTransfer: DataTransfer, paste: PreparedPaste, rawHtmlData: string): ClipboardFlavours {
    return {
      dataTransfer,
      plainData: dataTransfer.getData('text/plain'),
      rawHtmlData,
      blokData: paste.blokData,
      cleanHtml: () => this.cleanedHtml(paste, rawHtmlData),
    };
  }

  /**
   * Process text data. Used by API.renderFromHTML().
   * @param data - Text or HTML string to process
   * @param isHTML - If true, process as HTML, otherwise as plain text
   */
  public async processText(data: string, isHTML = false): Promise<void> {
    const { BlockManager } = this.Blok;
    const currentBlock = BlockManager.currentBlock;

    const canReplaceCurrentBlock = Boolean(
      currentBlock &&
      currentBlock.tool.isDefault &&
      currentBlock.isEmpty
    );

    const handler = isHTML
      ? this.handlers.find((h): h is HtmlHandler => h instanceof HtmlHandler)
      : this.handlers.find((h): h is TextHandler => h instanceof TextHandler);

    if (!handler) {
      return;
    }

    const context: HandlerContext = {
      canReplaceCurrentBlock,
      currentBlock: currentBlock ?? undefined,
    };

    // The same pre-pass as the clipboard: without it a cell's <p> lines run together.
    await handler.handle(isHTML ? preprocessPastedHtml(data) : data, context);
  }

  /**
   * The blocks a paste of `html` gives, without touching this editor.
   * @param html - the HTML to paste
   */
  public blocksFromHtml(html: string): Promise<OutputBlockData[]> {
    return pasteHtmlAsBlocks(this.config, html);
  }

  /**
   * Handle pasted data transfer object.
   * @param trustPageIds - skip the page id check: the agent's import runs its own
   *   checks on the result, and in its hidden editor every live page looks unknown
   */
  public async processDataTransfer(dataTransfer: DataTransfer, pasteTarget?: Element, trustPageIds = false, dropPlacement?: TreePlacement): Promise<void> {
    const paste = this.pasteOf(dataTransfer);
    const flavours = this.flavoursOf(dataTransfer, paste, await this.confirmedHtml(paste, trustPageIds));

    // The host's resolve may be slow: the editor can be gone by now.
    if (this.destroyed) {
      return;
    }

    // Route to handlers based on data type
    const handled = await this.routeToHandlers(flavours, paste, pasteTarget, trustPageIds, dropPlacement);

    if (handled) {
      return;
    }

    // Fallback: process as plain text
    await this.processAsText(flavours.plainData);
  }

  /**
   * Process plain text as fallback.
   */
  public async processAsText(plainData: string): Promise<void> {
    const { BlockManager } = this.Blok;

    if (!plainData) {
      return;
    }

    const currentBlock = BlockManager.currentBlock;
    const canReplaceCurrentBlock = Boolean(
      currentBlock &&
      currentBlock.tool.isDefault &&
      currentBlock.isEmpty
    );

    const textHandler = this.handlers.find((h): h is TextHandler => h instanceof TextHandler);

    if (textHandler) {
      await textHandler.handle(plainData, {
        canReplaceCurrentBlock,
        currentBlock: currentBlock ?? undefined,
      });
    }
  }

  /**
   * Read Notion's `text/_notion-blocks-v3-production` clipboard flavour and
   * translate it into the Blok clipboard JSON shape, or return '' when it is
   * absent / unparseable (so the caller falls back to the HTML path).
   */
  private readNotionBlocksV3(dataTransfer: DataTransfer): string {
    const raw = dataTransfer.getData(NOTION_BLOCKS_V3_MIME);

    if (!raw) {
      return '';
    }

    const parsed = parseNotionBlocksV3(raw, tool => this.Blok.Tools.blockTools.has(tool));

    if (parsed === null || parsed.length === 0) {
      return '';
    }

    return JSON.stringify(parsed);
  }

  /**
   * Read buildin.ai's `text/next-space-blocks` / `text/next-space-content`
   * clipboard flavours and translate them into the Blok clipboard JSON shape,
   * or return '' when absent / unparseable (so the caller falls back to HTML).
   */
  private readNextSpaceBlocks(dataTransfer: DataTransfer): string {
    for (const mime of NEXT_SPACE_MIMES) {
      const raw = dataTransfer.getData(mime);

      if (!raw) {
        continue;
      }

      const parsed = parseNextSpaceBlocks(raw, tool => this.Blok.Tools.blockTools.has(tool));

      if (parsed !== null && parsed.length > 0) {
        return JSON.stringify(parsed);
      }
    }

    return '';
  }

  /**
   * Route paste data to handlers in priority order.
   */
  private async routeToHandlers(
    flavours: ClipboardFlavours,
    paste: PreparedPaste,
    pasteTarget?: Element,
    trustPageIds = false,
    dropPlacement?: TreePlacement
  ): Promise<boolean> {
    const { BlockManager } = this.Blok;
    const currentBlock = BlockManager.currentBlock;

    const canReplaceCurrentBlock = Boolean(
      currentBlock &&
      currentBlock.tool.isDefault &&
      currentBlock.isEmpty &&
      !currentBlock.holder?.closest('[data-blok-table-cell-blocks]')
    );

    const context: HandlerContext = {
      canReplaceCurrentBlock,
      currentBlock: currentBlock ?? undefined,
      plainData: flavours.plainData,
      pasteTarget,
      fromBlokClipboard: paste.fromBlokClipboard,
      trustPageIds,
      answers: paste.answers,
      // A prepared paste holds an undo step open by now, so it must not start a load.
      markdown: paste.markdown === undefined && paste.isPrepared && !isMarkdownLoaded() ? null : paste.markdown,
      dropPlacement,
    };

    // Try handlers in priority order
    for (const handler of this.handlers) {
      const dataToCheck = this.getDataForHandler(handler, flavours);

      if (dataToCheck === undefined) {
        continue;
      }

      const priority = handler.canHandle(dataToCheck);

      if (priority === 0) {
        continue;
      }

      const literalText = handler instanceof TextHandler ? this.htmlAsLiteralText(flavours) : null;
      const handled = handler instanceof TextHandler && literalText !== null
        ? await handler.handleLiteralText(literalText, context)
        : await handler.handle(dataToCheck, context);

      if (handled) {
        return true;
      }
    }

    return false;
  }

  /**
   * Get the appropriate data for each handler type.
   */
  private getDataForHandler(handler: PasteHandler, flavours: ClipboardFlavours): unknown {
    const { dataTransfer, plainData, rawHtmlData, blokData, cleanHtml } = flavours;

    if (handler instanceof BlokDataHandler) {
      return blokData;
    }

    if (handler instanceof TableCellsHandler) {
      return rawHtmlData;
    }

    if (handler instanceof FilesHandler) {
      return dataTransfer;
    }

    if (handler instanceof PatternHandler) {
      return plainData;
    }

    // Matches the paste inside a table: a grid only when the clipboard has no HTML.
    if (handler instanceof PlainGridHandler) {
      return rawHtmlData === '' ? plainData : undefined;
    }

    if (handler instanceof MarkdownHandler) {
      return this.htmlAsLiteralText(flavours) === null ? plainData : undefined;
    }

    // Literal html text reaches TextHandler through handleLiteralText, not here.
    if (handler instanceof TextHandler) {
      return plainData;
    }

    if (!(handler instanceof HtmlHandler)) {
      return undefined;
    }

    const cleanData = cleanHtml();
    const cleanDataIsHtml = dom$.isHTMLString(cleanData);
    const shouldProcessAsPlain = !cleanData.trim() || (cleanData.trim() === plainData || !cleanDataIsHtml);

    return shouldProcessAsPlain ? undefined : cleanData;
  }

  /**
   * The text of an html flavour that has no markup left after cleaning and
   * says the same as text/plain. Such html states the text is literal, so
   * `#` or `**` in it is not markdown. Its text also keeps the U+00A0 that
   * Chrome turns into spaces in text/plain.
   * @returns the text, or null when the html is absent, has markup, or differs
   */
  private htmlAsLiteralText({ plainData, rawHtmlData, cleanHtml }: ClipboardFlavours): string | null {
    if (!rawHtmlData) {
      return null;
    }

    const cleanData = cleanHtml();

    if (!cleanData.trim() || dom$.isHTMLString(cleanData)) {
      return null;
    }

    const text = parseUntrustedHtml(cleanData).textContent ?? '';
    const spaced = (value: string): string => value.replace(/\u00A0/g, ' ');

    return spaced(text) === spaced(plainData) ? text : null;
  }

  /**
   * The clipboard html after the first, whole-document sanitize pass.
   * @param rawHtmlData - the text/html flavour
   */
  private cleanPastedHtml(rawHtmlData: string): string {
    // Build sanitize config first
    const toolsTags = this.sanitizerBuilder.buildToolsTagsConfig(this.toolRegistry.toolsTags);
    const inlineSanitizeConfig = this.Blok.Tools.getAllInlineToolsSanitizeConfig();
    const structuralTagsConfig = Object.fromEntries(
      [...SAFE_STRUCTURAL_TAGS].map((tag) => [tag, STRUCTURAL_TAG_ATTRIBUTES[tag] ?? {}])
    );
    /**
     * The whole-document first pass must always keep structural tags and tool
     * substitution tags — they exist so tools can receive their elements later
     * in the pipeline. Passing the user's global sanitizer as the compose base
     * would drop every tag it doesn't mention (tables, headers, lists), so we
     * compose from an empty base and append the user's config last: its rules
     * still win for the tags it does specify.
     */
    const customConfig = composeSanitizerConfig(
      {},
      structuralTagsConfig,
      toolsTags,
      inlineSanitizeConfig,
      // The tools' span rule is the equation's alone, which would strip a pasted hint or person chip.
      // No inline tool names <time>, so a pasted date chip needs its own rule here.
      { a: preservePageReferenceAnchor, br: {}, span: protectAnnotationSpan(inlineSanitizeConfig.span), time: preserveDateMention },
      this.config.sanitizer as SanitizerConfig
    );

    const preprocessed = preprocessPastedHtml(rawHtmlData);
    /**
     * Clipboard sources describe formatting run by run, so pasted markup
     * arrives fragmented no matter which app it came from. Collapse it here,
     * after sanitization has settled which tags and attributes survive —
     * two wrappers only become interchangeable once that is decided.
     */
    /**
     * `clean()` allowlists the href/src ATTRIBUTE but never inspects its scheme,
     * so a pasted `javascript:` link would otherwise arrive as a live anchor.
     */
    return normalizeInlineMarkupHtml(clean(preprocessed, customConfig));
  }
}

/**
 * Whether block data parses to a block list, so BlokDataHandler takes the paste.
 * @param data - the block data flavour
 */
const isBlockList = (data: string): boolean => {
  if (data === '') {
    return false;
  }
  try {
    return Array.isArray(JSON.parse(data));
  } catch {
    return false;
  }
};

/** What is known of a paste before it lands. */
interface PreparedPaste {
  answers: HostAnswers;
  /** text/html after the host's `onBeforePaste`, which runs once a paste. */
  html: string;
  blokData: string;
  fromBlokClipboard: boolean;
  /** The cleaned html by its raw form. */
  cleaned: Map<string, string>;
  /** Set by prepareFor when the paste is Markdown; null when it cannot be converted. */
  markdown?: OutputBlockData[] | null;
  isPrepared: boolean;
  /** The handler that takes the paste, by its html. Read when the paste is made: the caret may move later. */
  takers: Map<string, PasteHandler | undefined>;
}

const namesPagesToConfirm = (paste: PreparedPaste, trustPageIds: boolean): boolean =>
  !trustPageIds && mayHoldPageReference(paste.html) && !isBlockList(paste.blokData);

/** Every clipboard flavour of one paste. */
interface ClipboardFlavours {
  dataTransfer: DataTransfer;
  plainData: string;
  rawHtmlData: string;
  blokData: string;
  /** The cleaned text/html, computed once on first use. */
  cleanHtml: () => string;
}
