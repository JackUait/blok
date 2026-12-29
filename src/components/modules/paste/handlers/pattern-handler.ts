import type { BlokConfig } from '../../../../../types/configs/blok-config';
import { isHttpUrl, isSamePageLink, matchEmbedService } from '../../../../tools/link/registry';
import { embedCheckRefuses } from '../../../../tools/link/check-embed';
import {
  PasteMenuController,
  buildLivePasteMenuOptions,
  type LinkPasteMenu,
} from '../../../../tools/link/paste-menu/controller';
import { isOwnHostLink, type PasteMenuActionType, type PasteMenuMedia } from '../../../../tools/link/paste-menu/options';
import { genericEmbedPolicy } from '../../../../tools/link/generic-embed-policy';
import { PAGE_REFERENCE_ATTR, PAGE_REFERENCE_FALLBACK } from '../../../../shared/page-reference';
import type { BlokModules } from '../../../../types-internal/blok-modules';
import type { PasteOptions } from '../../blockManager/block-insertion';
import { pastedPageId } from '../pasted-page-id';
import { applyResolvedLinkAttributes, resolveLinkAttributes } from '../../../utils/resolve-link-attributes';
import { ownClone } from '../../../utils/own-element';
import { safeHref } from '../../../../shared/sanitize-url';
import type { SanitizerConfigBuilder } from '../sanitizer-config';
import type { ToolRegistry } from '../tool-registry';
import type { HandlerContext, PatternMatch } from '../types';

import type { PasteHandler } from './base';
import { BasePasteHandler } from './base';

/** The block a URL paste landed on, captured before the menu steals focus. */
type TargetBlock = BlokModules['BlockManager']['currentBlock'] | null;

/** A media tool whose paste pattern matches the URL: its registered name and pattern key. */
interface MediaTarget {
  tool: string;
  key: PasteMenuMedia;
}

const MEDIA_KEYS: ReadonlySet<string> = new Set<PasteMenuMedia>(['image', 'video', 'audio']);

/**
 * Pattern Handler Priority.
 * Checks if data matches tool patterns.
 */
export class PatternHandler extends BasePasteHandler implements PasteHandler {
  public static readonly PATTERN_PROCESSING_MAX_LENGTH = 450;

  private readonly config?: BlokConfig;
  private readonly menu: LinkPasteMenu;

  constructor(
    Blok: BlokModules,
    toolRegistry: ToolRegistry,
    sanitizerBuilder: SanitizerConfigBuilder,
    config?: BlokConfig,
    menu?: LinkPasteMenu
  ) {
    super(Blok, toolRegistry, sanitizerBuilder);
    this.config = config;
    this.menu = menu ?? new PasteMenuController({
      t: (key: string): string => Blok.I18n.t(key),
      getLocale: () => Blok.I18n.getLocale(),
    });
  }

  destroy(): void {
    this.menu.destroy?.();
  }

  canHandle(data: unknown): number {
    if (typeof data !== 'string') {
      return 0;
    }

    const text = data;

    if (!text || text.length > PatternHandler.PATTERN_PROCESSING_MAX_LENGTH) {
      return 0;
    }

    const pattern = this.toolRegistry.findToolForPattern(text);

    return pattern || this.pageIdFor(text) !== undefined ? 60 : 0;
  }

  /**
   * Whether {@link handle} takes `data` with the selection as it is now, so no
   * later handler gets it.
   */
  claims(data: unknown): boolean {
    if (typeof data !== 'string' || this.canHandle(data) === 0) {
      return false;
    }
    const pattern = this.toolRegistry.findToolForPattern(data);

    return isHttpUrl(data) ? !this.hasSelection() || this.selectedEditable() !== null || this.takesUrl(pattern, data) : pattern !== undefined;
  }

  /** Bookmark's catch-all pattern would claim a link to this host; the text handler takes it. */
  private takesUrl(pattern: ReturnType<ToolRegistry['findToolForPattern']>, url: string): boolean {
    return pattern !== undefined && !(pattern.tool.name === 'bookmark' && isOwnHostLink(url, genericEmbedPolicy(this.config?.linkPaste).ownHosts));
  }

  async handle(data: unknown, context: HandlerContext): Promise<boolean> {
    if (typeof data !== 'string') {
      return false;
    }

    const pattern = this.toolRegistry.findToolForPattern(data);

    if (!pattern && this.pageIdFor(data) === undefined) {
      return false;
    }

    // A URL pasted over selected text links that text. With a collapsed caret,
    // the Notion-style menu offers the view choice (Plain / Bookmark / Embed).
    if (isHttpUrl(data)) {
      if (!this.hasSelection()) {
        this.openLinkPasteMenu(data, context.canReplaceCurrentBlock);

        return true;
      }

      if (this.linkSelection(data.trim())) {
        return true;
      }

      if (!this.takesUrl(pattern, data)) {
        return false;
      }
    }

    if (!pattern) {
      return false;
    }

    const event = this.composePasteEvent('pattern', {
      key: pattern.key,
      data: data,
    });

    const match: PatternMatch = {
      key: pattern.key,
      data: data,
      tool: pattern.tool.name,
      event,
    };

    await this.insertPatternBlock(match, context.canReplaceCurrentBlock);

    return true;
  }

  /**
   * Insert pattern block.
   * Public method for other handlers to call.
   */
  async insertPatternBlock(match: PatternMatch, canReplace: boolean, options?: PasteOptions): Promise<void> {
    const { BlockManager, Caret } = this.Blok;

    const insertedBlock = await BlockManager.paste(match.tool, match.event, canReplace, undefined, options);

    Caret.setToBlock(insertedBlock, Caret.positions.END);
  }

  /**
   * Wrap the selected text in a link to `url`. If the selection sits inside a
   * link, that link is re-pointed instead, so links never nest.
   * Returns false when the selection is not inside one editable field.
   */
  private linkSelection(url: string): boolean {
    const selected = this.selectedEditable();

    if (selected === null) {
      return false;
    }

    const { range, element, editable } = selected;

    const linkConfig = this.config?.link ?? {};
    const parentAnchor = element.closest('a');

    if (parentAnchor && editable.contains(parentAnchor)) {
      applyResolvedLinkAttributes(parentAnchor, resolveLinkAttributes(url, parentAnchor, linkConfig));

      return true;
    }

    const anchor = document.createElement('a');

    anchor.appendChild(range.extractContents());
    anchor.querySelectorAll('a').forEach((inner) => inner.replaceWith(...Array.from(inner.childNodes)));
    // Text goes in before resolving so the `link.transform` config sees it.
    applyResolvedLinkAttributes(anchor, resolveLinkAttributes(url, anchor, linkConfig));
    range.insertNode(anchor);
    range.selectNode(anchor);

    return true;
  }

  /** The selection, when one text field holds all of it. */
  private selectedEditable(): { range: Range; element: Element; editable: Element } | null {
    const selection = window.getSelection();
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const container = range?.commonAncestorContainer;
    const element = container instanceof Element ? container : container?.parentElement;
    const editable = element?.closest('[contenteditable="true"]');

    return range && element && editable ? { range, element, editable } : null;
  }

  private hasSelection(): boolean {
    const selection = window.getSelection();

    return selection !== null && !selection.isCollapsed && selection.toString().length > 0;
  }

  private pageIdFor(text: string): string | undefined {
    return pastedPageId(this.Blok.Tools, text);
  }

  private getCaretRect(): DOMRect | null {
    const selection = window.getSelection();

    if (selection && selection.rangeCount > 0) {
      const rect = selection.getRangeAt(0).getBoundingClientRect();

      if (rect.width > 0 || rect.height > 0) {
        return rect;
      }
    }

    const holder = this.Blok.BlockManager.currentBlock?.holder;

    return holder ? holder.getBoundingClientRect() : null;
  }

  private openLinkPasteMenu(url: string, canReplace: boolean): void {
    // Capture the paste target now: opening the popover moves focus out of the
    // block, so currentBlock may drift before the user picks (notably in WebKit).
    const targetBlock = this.Blok.BlockManager.currentBlock ?? null;

    // Show the link straight away and anchor the menu at its end, like Notion:
    // the pasted link stays visible while the user chooses bookmark/embed/plain.
    // An empty, replaceable block BECOMES the link; a block with content instead
    // gets the link inserted inline at the caret so its other content survives.
    const linkBlock = canReplace ? this.insertPlainLink(url, targetBlock) : targetBlock;

    if (!canReplace) {
      this.insertInlineLink(url);
    }

    const hasSelection = this.hasSelection();
    const policy = genericEmbedPolicy(this.config?.linkPaste);
    const allowGenericEmbed = policy.allowGeneric;
    const allowedEmbedOrigins = policy.allowedOrigins;
    const blockedEmbedOrigins = policy.blockedOrigins;
    const ownHosts = policy.ownHosts;
    const pageId = this.pageIdFor(url);
    const page = pageId === undefined ? {} : { pageId };
    const mediaTarget = this.mediaTargetFor(url);
    const media = mediaTarget === undefined ? {} : { media: mediaTarget.key };
    const gate = { hasSelection, allowGenericEmbed, allowedEmbedOrigins, blockedEmbedOrigins, ownHosts, ...page, ...media };

    // The link is already in; a menu offering only "keep it" is noise.
    if (buildLivePasteMenuOptions(url, gate).every((o) => o.type === 'plain')) {
      return;
    }

    this.menu.open({
      url,
      ...gate,
      position: this.getLinkEndRect(linkBlock, url) ?? this.getCaretRect(),
      ...(linkBlock?.holder ? { trigger: linkBlock.holder } : {}),
      ...(this.config?.i18n?.direction ? { direction: this.config.i18n.direction } : {}),
      onSelect: (type: PasteMenuActionType): void => {
        void this.applyMenuAction(type, url, linkBlock, canReplace, pageId, mediaTarget);
      },
      onDismiss: (): void => {
        // The link is already inserted; dismissing simply keeps it as-is.
      },
    });
  }

  /**
   * The media tool that can take `url`, unless that tool takes uploads only:
   * it would drop the URL and leave an empty block. A provider URL (a Giphy
   * .gif) keeps its provider embed.
   */
  private mediaTargetFor(url: string): MediaTarget | undefined {
    const pattern = this.toolRegistry.findToolForPattern(url);

    if (pattern === undefined || !MEDIA_KEYS.has(pattern.key) || matchEmbedService(url) !== null) {
      return undefined;
    }

    const settings = pattern.tool.settings as { sources?: unknown } | undefined;

    if (settings?.sources === 'upload') {
      return undefined;
    }

    return { tool: pattern.tool.name, key: pattern.key as PasteMenuMedia };
  }

  /**
   * The end of the just-inserted link, used to anchor the menu right after it.
   * Prefers the last client rect so a wrapped link anchors at its visual end.
   */
  private getLinkEndRect(block: TargetBlock, url: string): DOMRect | null {
    const anchor = this.findInsertedAnchor(block, url);

    if (!anchor) {
      return null;
    }

    const rects = anchor.getClientRects();
    const rect = rects.length > 0 ? rects[rects.length - 1] : anchor.getBoundingClientRect();

    if (rect.width === 0 && rect.height === 0) {
      return null;
    }

    return new DOMRect(rect.right, rect.top, 0, rect.height);
  }

  /**
   * The anchor just inserted for `url` (matched by exact href), or the first
   * anchor as a fallback. Lets us anchor the menu at — and later remove — the
   * pasted link even when the block already held other links.
   */
  private findInsertedAnchor(block: TargetBlock, url: string): HTMLAnchorElement | null {
    const holder: HTMLElement | undefined = block?.holder;

    if (!holder) {
      return null;
    }

    const anchors = holder.querySelectorAll<HTMLAnchorElement>('a');

    if (anchors.length === 0) {
      return null;
    }

    for (const anchor of Array.from(anchors)) {
      if (anchor.getAttribute('href') === url) {
        return anchor;
      }
    }

    return anchors[0];
  }

  private restoreTarget(targetBlock: TargetBlock): void {
    if (targetBlock?.holder) {
      this.Blok.BlockManager.setCurrentBlockByChildNode(targetBlock.holder);
    }
  }

  private async applyMenuAction(
    type: PasteMenuActionType,
    url: string,
    linkBlock: TargetBlock,
    canReplace: boolean,
    pageId?: string,
    media?: MediaTarget
  ): Promise<void> {
    // A media block is no frame, so the frame check does not apply to it.
    if (type === 'embed' && media === undefined && matchEmbedService(url) === null && this.config?.linkPaste?.checkEmbed !== undefined) {
      const refused = await embedCheckRefuses(this.config.linkPaste.checkEmbed, url);

      // The wait can outlast the link: the user may have undone, deleted or
      // edited it. Acting then would replace their text or drop another link.
      if (!this.linkStillPasted(linkBlock, url, canReplace)) {
        return;
      }

      if (refused) {
        this.Blok.NotifierAPI.show({ message: this.Blok.I18n.t('tools.embed.checkBlocked') });
        await this.applyMenuAction('bookmark', url, linkBlock, canReplace, pageId);

        return;
      }
    }

    // The embed pick inserts the media tool when the URL is a media file.
    const target = type === 'embed' && media !== undefined ? media : { tool: type, key: type };

    switch (type) {
      case 'bookmark':
      case 'embed':
        this.restoreTarget(linkBlock);

        if (canReplace) {
          // Empty block: the link IS the block — swap it for the rich view.
          await this.insertForcedPatternBlock(target, url, true);
        } else {
          // Block has other content: drop the inline link and append the rich
          // view as a NEW block, leaving the surrounding text untouched. One
          // undo group, so one Cmd+Z brings the link back and drops the block.
          await this.inOneUndoGroup(async () => {
            this.removeInlineLink(linkBlock, url);
            // Reported now: its DOM record would land inside the insert's
            // structural window and be written as an untracked echo.
            linkBlock?.dispatchChange();
            await this.insertForcedPatternBlock(target, url, false);
          });
        }
        break;
      case 'plain':
        // The link is already shown; nothing more to do.
        break;
      case 'mention':
        // Only a page link is offered a mention (see PasteMenuController).
        if (pageId !== undefined) {
          this.mentionPage(linkBlock, url, pageId);
        }
        break;
    }
  }

  /**
   * Whether the pasted link is still in its block as pasted: an anchor with
   * exactly this href and, when the block is to be replaced, nothing else.
   */
  private linkStillPasted(block: TargetBlock, url: string, canReplace: boolean): boolean {
    const holder = block?.holder;

    if (holder === undefined) {
      return true;
    }

    // Nested blocks and chrome are not the block's own content.
    const own = ownClone(holder);
    const anchor = Array.from(own.querySelectorAll('a')).find((link) => link.getAttribute('href') === url);

    if (!holder.isConnected || anchor === undefined) {
      return false;
    }

    return !canReplace || (own.textContent ?? '').trim() === (anchor.textContent ?? '').trim();
  }

  /**
   * Swap the pasted link for an inline reference to the page. The
   * PageReferences module paints it.
   */
  private mentionPage(block: TargetBlock, url: string, pageId: string): void {
    const link = this.findInsertedAnchor(block, url);

    if (!block || link === null) {
      return;
    }

    const reference = document.createElement('a');

    reference.setAttribute(PAGE_REFERENCE_ATTR, pageId);
    reference.textContent = PAGE_REFERENCE_FALLBACK;

    link.replaceWith(reference);

    const selection = window.getSelection();
    const after = reference.ownerDocument.createRange();

    after.setStartAfter(reference);
    after.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(after);
    block.dispatchChange();
    // Flushes the write now, so the swap is its own undo step and one Cmd+Z
    // brings the link back.
    this.Blok.YjsManager.stopCapturing();
  }

  /**
   * Remove the inline link inserted for the menu so a chosen bookmark/embed does
   * not leave a duplicate of the URL behind in the block's text.
   */
  private removeInlineLink(block: TargetBlock, url: string): void {
    this.findInsertedAnchor(block, url)?.remove();
  }

  private async insertForcedPatternBlock({ tool, key }: { tool: string; key: string }, url: string, canReplace: boolean): Promise<void> {
    const event = this.composePasteEvent('pattern', { key, data: url });

    // The pick is its own undo step, apart from the paste that made the link.
    await this.insertPatternBlock({ key, data: url, tool, event }, canReplace, { ownStep: true });
  }

  private insertPlainLink(url: string, targetBlock: TargetBlock): TargetBlock {
    this.restoreTarget(targetBlock);

    // Replace the empty paste target with a default block holding the link.
    // Caret-independent so it survives the popover's focus changes (Escape).
    return this.Blok.BlockManager.insert({
      data: { text: this.buildAnchor(url).outerHTML },
      replace: true,
      needToFocus: true,
      origin: 'paste',
    });
  }

  /**
   * Insert the URL as a link at the current caret position, keeping the rest of
   * the block's content intact. Used when the paste target is not an empty
   * replaceable block, so a whole-block replace would destroy existing content.
   */
  private insertInlineLink(url: string): void {
    this.Blok.Caret.insertContentAtCaretPosition(this.buildAnchor(url).outerHTML);
  }

  private buildAnchor(url: string): HTMLAnchorElement {
    const anchor = document.createElement('a');

    const href = safeHref(url);

    if (href !== null) {
      anchor.href = href;
    }
    // A pasted URL pointing at the current page opens in the same window.
    anchor.target = isSamePageLink(url) ? '_self' : '_blank';
    anchor.rel = 'nofollow';
    anchor.textContent = url;

    return anchor;
  }
}
