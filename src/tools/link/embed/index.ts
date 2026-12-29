import { describeEmbed } from '../../../shared/tool-descriptions/embed';
import { linkClipboardHtml } from '../../../shared/clipboard-html';
import { LINK_ACTION_HANDLERS } from '../../../shared/tool-actions/link';
import { embedSanitize } from '../../../shared/tool-descriptions/sanitize/blocks';
import type {
  API,
  BlockAPI,
  BlockTool,
  BlockToolConstructorOptions,
  BlockToolData,
  PasteConfig,
  PasteEvent,
  PatternPasteEvent,
  ToolboxConfig,
  SanitizerConfig,
} from '../../../../types';
import type { MenuConfig } from '../../../../types/tools/menu-config';
import {
  IconCopy20,
  IconCopy16,
  IconGlobe20,
  IconGlobe16,
  IconLink16,
  IconLinkExternal20,
  IconReplace20,
  IconReplace16,
  IconTrash16,
} from '../../../components/icons';
import { DATA_ATTR } from '../../../components/constants/data-attributes';
import { setFieldValidity } from '../../../components/utils/field-validity';
import { attachResizeHandle, attachHeightResizeHandle, type ResizeEdge } from '../../image/resizer';
import { figureInsets } from '../../image/figure-insets';
import { renderEmbedOverlay, type EmbedAlignment } from './overlay';
import { GENERIC_IFRAME_SANDBOX, registryIframeSandbox } from '../../../shared/embed-frame';
import {
  EMBED_SERVICES,
  matchEmbedService,
  isHttpUrl,
  isHttpsUrl,
  toCanonicalHttpUrl,
  toCanonicalHttpsUrl,
  resolveEmbedServiceTitle,
  setSafeLinkHref,
  type EmbedKind,
  type EmbedMatch,
  type EmbedService,
} from '../registry';
import { isObject } from '../../../shared/type-guards';
import { brandMarkElement } from '../../../components/utils/brand-mark-services';
import { embedTypeIcon } from '../paste-menu/items';
import { createUrlMirror } from '../../../components/utils/url-mirror';
import { createEmbedWindow } from './empty-window';
import { canFrameGeneric, genericEmbedPolicy, type GenericEmbedPolicy } from '../generic-embed-policy';
import { embedCheckRefuses, type CheckEmbed } from '../check-embed';
import { renderEmbedPreview } from './preview';
import { DEFAULT_HEIGHT, DEFAULT_WIDTH, clampRatioHeight, embedFrameSize, embedMinHeightPx, embedMinWidthPx } from './frame-size';
import { overrideStatic } from '../../../components/utils/override-static';
import type { LazySheet } from '../../../components/utils/lazy-styles';
import { whenNearViewport } from '../../../components/utils/near-viewport';
import { hugPlate } from '../../../components/utils/plate-hug';

export interface EmbedData extends BlockToolData {
  service: string;
  source: string;
  embed: string;
  kind?: EmbedKind;
  width?: number;
  height?: number;
  /** Rendered width as a percent of the editor container. Defaults to full (100). */
  widthPercent?: number;
  /** Horizontal placement within the content column. Defaults to center. */
  alignment?: EmbedAlignment;
  caption?: string;
  /** Whether the caption field is shown. */
  captionVisible?: boolean;
}

const TELEGRAM_WIDGET_SRC = 'https://telegram.org/js/telegram-widget.js?22';
const TWITTER_WIDGET_SRC = 'https://platform.twitter.com/widgets.js';
const THREADS_WIDGET_SRC = 'https://www.threads.com/embed.js';

/** `window.instgrm.Embeds.process`, which the Threads script shares with Instagram's. */
const drawThreadsPosts = (): void => {
  const sdk: unknown = Reflect.get(window, 'instgrm');
  const embeds = isObject(sdk) ? sdk.Embeds : undefined;

  if (isObject(embeds) && typeof embeds.process === 'function') {
    Reflect.apply(embeds.process, embeds, []);
  }
};

/**
 * Gate every URL that reaches a live sink (iframe `src`, widget anchor
 * `href`) through the https-only check. Saved documents are attacker-
 * controllable in host apps, so `this.data` must NEVER flow into a sink
 * unwrapped — a `javascript:` src would execute in the host page's origin
 * despite the sandbox (sandboxed frames with `allow-scripts
 * allow-same-origin` inherit the embedder origin for javascript: URLs).
 */
function toSafeEmbedSrc(value: string | undefined): string {
  return value === undefined ? '' : toCanonicalHttpsUrl(value);
}

function hasHttpsScheme(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Host of a stored URL, or '' when it cannot be parsed. */
function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** The registry entry for a stored service name. Own keys only: `__proto__` is not a service. */
function registryEntry(service: string | undefined): EmbedService | undefined {
  return service !== undefined && Object.hasOwn(EMBED_SERVICES, service) ? EMBED_SERVICES[service] : undefined;
}

/** Saved JSON may hold any value; a non-string URL field reads as ''. */
function stringField(value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  return typeof value === 'string' ? value : '';
}

type EmbedRenderMode = 'iframe' | 'script' | 'link' | 'empty';

interface EmbedRenderDecision {
  mode: EmbedRenderMode;
  src: string;
  /** The registry service the source matched; '' for a generic embed. */
  service: string;
  /** Where the link card points in 'link' mode; '' otherwise. */
  href: string;
}

/**
 * Resolves the URL a STORED block may put into a live sink, re-establishing the
 * tool's invariant ("only registry-matched URLs are ever embedded") at render
 * time. The scheme check alone is not enough: stored JSON is attacker-
 * controllable in host apps, so a crafted block with an https URL on any origin
 * would otherwise frame arbitrary content for every reader (phishing/spoofing
 * inside the trusted page), and a generic embed would render even for hosts
 * that never opted into `linkPaste.allowGenericEmbed`.
 *
 * The src is always DERIVED from the stored `source` — the stored `embed`
 * field is never trusted — so tampering with it cannot move the frame off the
 * provider or away from the URL the block shows. Anything outside the registry
 * is a generic embed and needs the host opt-in. Unresolvable data yields '' and
 * renders the inert empty state.
 */
function resolveEmbedRender(
  data: Partial<EmbedData>,
  opts: GenericEmbedPolicy
): EmbedRenderDecision {
  const service = data.service ?? '';

  if (registryEntry(service) !== undefined) {
    const match = data.source !== undefined ? matchEmbedService(data.source) : null;
    const src = match?.service === service ? toSafeEmbedSrc(match.embedUrl) : '';

    // A registry block whose source no longer matches its claimed service is
    // tampered data — it stays fully inert (no link card either): a clickable
    // card would lend the trusted service's framing to an arbitrary URL.
    // The kind comes from the match: a saved `kind` must never pick the script path.
    if (match === null || src === '') {
      return { mode: 'empty', src: '', service: '', href: '' };
    }

    // widgets.js reads the post from the anchor, which carries `source`. A
    // source with no scheme or http would give it an empty anchor, so it gets
    // a card for the registry's https post URL instead.
    if (service === 'twitter' && !isHttpsUrl(data.source ?? '')) {
      return { mode: 'link', src: '', service: '', href: src };
    }

    return { mode: match.kind === 'script' ? 'script' : 'iframe', src, service, href: '' };
  }

  // One field for a generic embed: the frame, the origin checks, the title and
  // the link card all read `source`, so a block can't frame one host while
  // labelled as another. The stored `embed` is never framed.
  const src = toSafeEmbedSrc(data.source);

  if (src !== '' && canFrameGeneric(src, opts)) {
    return { mode: 'iframe', src, service: '', href: '' };
  }

  // Not allowed to frame — degrade to a safe link card so the stored URL
  // stays visible instead of vanishing into the empty state.
  const href = toCanonicalHttpUrl(data.source ?? '');

  if (href !== '') {
    return { mode: 'link', src: '', service: '', href };
  }

  return { mode: 'empty', src: '', service: '', href: '' };
}

const FULL_WIDTH_PERCENT = 100;
const IFRAME_ALLOW = 'encrypted-media; fullscreen; picture-in-picture';

/**
 * Embed tool.
 *
 * Live interactive iframe for a pasted provider URL, like Notion's "Create embed".
 * Pure client-side: a URL is matched against the embed registry and resolved into
 * a provider-sanctioned iframe URL. Only registry-matched URLs are ever embedded.
 */
export class Embed implements BlockTool {
  public static get 'blok.runtimePartsOwner'(): string {
    return 'embed';
  }

  /** Core loads these before the first render. Subclasses inherit it. */
  public static get 'blok.toolSheets'(): LazySheet[] {
    return ['media'];
  }

  public static get describe(): typeof describeEmbed {
    return describeEmbed;
  }

  public static set describe(value: typeof describeEmbed) {
    overrideStatic(this, 'describe', value);
  }

  public static get actionHandlers(): typeof LINK_ACTION_HANDLERS.embed {
    return LINK_ACTION_HANDLERS.embed;
  }

  public static set actionHandlers(value: typeof LINK_ACTION_HANDLERS.embed) {
    overrideStatic(this, 'actionHandlers', value);
  }

  private readonly api: API;
  private readonly block: BlockAPI;
  private readOnly: boolean;
  private data: Partial<EmbedData>;
  private root: HTMLElement | null = null;
  private resizeDetach: (() => void)[] = [];
  private stopNearWatch: () => void = () => undefined;
  /** Whether the reader clicked to load this generic embed. Lives only here, never in saved data. */
  private genericLoaded = false;
  /** Stable id linking the URL input to its inline error via aria-describedby. */
  private readonly urlErrorId = `blok-embed-url-error-${Math.random().toString(36).slice(2, 9)}`;

  constructor(options: BlockToolConstructorOptions<EmbedData>) {
    this.api = options.api;
    this.block = options.block;
    this.readOnly = options.readOnly;
    const saved: Partial<EmbedData> = { ...options.data };

    this.data = {
      ...saved,
      source: stringField(saved.source),
      embed: stringField(saved.embed),
      service: stringField(saved.service),
    };
  }

  /** A link to the source, since the clipboard keeps no iframe. */
  public static clipboardHtml(data: Partial<EmbedData>): string | null {
    return linkClipboardHtml(data.source ?? data.embed, [], data);
  }

  /** The menu's first group, in Notion's order; Blok's other rows go under More options (RULES M7). */
  public static get blockMenu(): { rows: string[] } {
    return { rows: ['embed-replace', 'embed-open-original'] };
  }

  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconGlobe20,
      titleKey: 'embed',
      searchTerms: ['embed', 'iframe', 'video', 'youtube', 'media'],
      section: 'media',
      preview: { render: renderEmbedPreview, descriptionKey: 'toolbox.preview.embed' },
    };
  }

  /**
   * Plain text and bare URLs: an HTML parse would cut text at `<` and turn `&` into `&amp;`.
   */
  public static get sanitize(): SanitizerConfig {
    return embedSanitize();
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  public static get frameRadius(): string {
    return 'var(--blok-radius-block)';
  }

  public static get pasteConfig(): PasteConfig {
    const patterns = Object.fromEntries(
      Object.entries(EMBED_SERVICES).map(([service, config]) => [service, config.regex])
    );

    return { patterns };
  }

  public onPaste(event: PasteEvent): void {
    if (event.type !== 'pattern') {
      return;
    }

    this.resolveAndSet((event as PatternPasteEvent).detail.data);
  }

  /**
   * Resolves a URL into embed data and re-renders. A registry match always wins;
   * an unmatched safe http(s) URL becomes a generic sandboxed iframe only when the
   * host opted in via `linkPaste.allowGenericEmbed`. Returns whether the URL
   * resolved to an embeddable source.
   */
  private resolveAndSet(url: string): boolean {
    const target = this.resolveTarget(url);

    if (target?.match) {
      const match = target.match;
      const config = EMBED_SERVICES[match.service];

      this.data = {
        service: match.service,
        source: url,
        embed: match.embedUrl,
        kind: match.kind,
        width: config.width ?? DEFAULT_WIDTH,
        height: config.height ?? DEFAULT_HEIGHT,
      };
      this.renderState();

      return true;
    }

    if (target) {
      const href = toSafeEmbedSrc(url);

      this.data = {
        service: '',
        source: href,
        embed: href,
        kind: 'iframe',
        width: DEFAULT_WIDTH,
        height: DEFAULT_HEIGHT,
      };
      this.renderState();

      return true;
    }

    return false;
  }

  /**
   * What a URL would become on submit, without touching data. The empty
   * state's window previews exactly this, so it never promises an embed
   * that submit then rejects.
   */
  private resolveTarget(url: string): { match: EmbedMatch | null } | null {
    const match = matchEmbedService(url);

    if (match) {
      return { match };
    }

    // Same rule as render, so the input never accepts a URL that then
    // renders as a link card or an empty block.
    if (canFrameGeneric(url, this.genericPolicy())) {
      return { match: null };
    }

    return null;
  }

  private embedRender(): EmbedRenderDecision {
    return resolveEmbedRender(this.data, this.genericPolicy());
  }

  private genericPolicy(): GenericEmbedPolicy {
    return genericEmbedPolicy(this.api.config?.linkPaste);
  }

  /** The only URL this block is allowed to hand to a live frame/widget sink. */
  private embedSrc(): string {
    const render = this.embedRender();

    return render.mode === 'iframe' || render.mode === 'script' ? render.src : '';
  }

  public render(): HTMLElement {
    const root = document.createElement('div');

    root.className = '';
    root.setAttribute('data-blok-tool', 'embed');
    this.root = root;
    this.renderState();

    return root;
  }

  public save(): EmbedData {
    const service = this.data.service ?? '';
    const generic = registryEntry(service) === undefined;
    const genericSrc = generic ? toSafeEmbedSrc(this.data.source) : '';
    const genericHref = generic ? toCanonicalHttpUrl(this.data.source ?? '') : '';

    return {
      service,
      // A generic source is stored in canonical form. A value that is not an
      // absolute http(s):// URL is kept as it was; it renders inert.
      source: genericHref !== '' ? genericHref : this.data.source ?? '',
      // A generic embed frames `source`; keeping `embed` equal stops saved data
      // from splitting the two, and lets validate() keep the block.
      embed: genericSrc !== '' ? genericSrc : this.data.embed ?? '',
      kind: this.embedRender().mode === 'script' ? 'script' : 'iframe',
      width: this.data.width ?? DEFAULT_WIDTH,
      height: this.data.height ?? DEFAULT_HEIGHT,
      ...(this.data.widthPercent !== undefined ? { widthPercent: this.data.widthPercent } : {}),
      ...(this.data.alignment !== undefined ? { alignment: this.data.alignment } : {}),
      // Collab keeps `caption` as a Y.Text; a non-string would replace it for good.
      ...(typeof this.data.caption === 'string' ? { caption: this.data.caption } : {}),
      ...(this.data.captionVisible !== undefined ? { captionVisible: this.data.captionVisible } : {}),
    };
  }

  public validate(data: EmbedData): boolean {
    // An unsafe embed URL is rejected outright so save() drops the block
    // instead of persisting a payload that every future render must dodge.
    // Only the scheme is checked here, not the `//`: a block saved before
    // sinks required `https://` stays in the document instead of being lost.
    return Boolean(data.source) && hasHttpsScheme(data.embed);
  }

  /**
   * Toggle read-only mode in place (no save/clear/render of the whole editor).
   * Swaps the caption node and the editing chrome so resize handles, the overlay
   * toolbar and caption editability follow the new state — without recreating the
   * iframe, which would detach & reload the embed (a visible "blink").
   */
  public setReadOnly(state: boolean): void {
    this.readOnly = state;

    const figure = this.root?.querySelector<HTMLElement>('[data-role="embed-figure"]');

    // No live figure (empty / script embed) — fall back to a full rebuild.
    if (!figure) {
      this.renderState();

      return;
    }

    // Rebuilding the caption replaces its node, which would drop a live edit that
    // has not been committed via blur yet — commit it to data first.
    const existingCaption = figure.querySelector<HTMLElement>('[data-role="embed-caption"]');

    if (existingCaption) {
      const next = existingCaption.textContent ?? '';

      if (next !== (this.data.caption ?? '')) {
        this.data.caption = next;
      }
    }

    // Rebuild the caption so its contenteditable & blur wiring follow the new mode.
    existingCaption?.remove();

    const caption = this.buildCaption();

    if (caption) {
      figure.querySelector('[data-role="embed-aspect"]')?.after(caption);
    }

    // Read-only strips the editing chrome; editable restores it. Mirrors
    // refreshChrome() but also handles the removal-only (read-only) direction.
    this.detachResizers();
    figure.querySelectorAll('[data-role="resize-handle"]').forEach((el) => el.remove());
    figure.querySelector('[data-role="embed-overlay"]')?.remove();

    if (!state) {
      this.attachResizeHandles(figure);
      figure.appendChild(this.buildOverlay());
    }
  }

  /**
   * Anchors the block toolbar (+ / ⋮⋮) to the embed figure so it centers at
   * the embed's top edge rather than on the caption's contenteditable line.
   */
  public getToolbarAnchorElement(): HTMLElement | undefined {
    return this.root?.querySelector<HTMLElement>('[data-role="embed-figure"]') ?? undefined;
  }

  /**
   * Shifts the block toolbar to the figure's edge when the embed is
   * narrower than the content column (centered / right-aligned / fixed-width).
   */
  public getContentOffset(_hoveredElement: Element): { left: number; right: number } | undefined {
    const root = this.root;
    const figure = root?.querySelector<HTMLElement>('[data-role="embed-figure"]');

    if (!root || !figure) {
      return undefined;
    }

    return figureInsets(root, figure);
  }

  private renderState(): void {
    if (!this.root) {
      return;
    }

    this.stopNearWatch();
    this.detachResizers();
    hugPlate(this.root, null);

    const { mode, service } = this.embedRender();

    // A generic embed the host hasn't allowed degrades to a safe link card —
    // the URL stays visible but is never framed.
    if (mode === 'link') {
      this.root.replaceChildren(this.buildLinkCard());

      return;
    }

    // Unsafe or non-registry stored URLs render the inert empty state — never
    // a frame/widget.
    if (mode === 'empty') {
      this.root.replaceChildren(this.buildEmpty());

      return;
    }

    if (mode === 'script') {
      this.root.replaceChildren(this.buildScript(service));

      return;
    }

    const figure = this.buildIframeFigure();

    this.root.replaceChildren(figure);
    hugPlate(this.root, figure);

    const caption = this.buildCaption();

    if (caption) {
      figure.appendChild(caption);
    }

    if (!this.readOnly) {
      this.attachResizeHandles(figure);
      figure.appendChild(this.buildOverlay());
    }
  }

  private detachResizers(): void {
    while (this.resizeDetach.length > 0) {
      this.resizeDetach.pop()?.();
    }
  }

  public destroy(): void {
    this.stopNearWatch();
  }

  /**
   * Adds a provider's script when the post nears the screen. The script turns
   * every marked quote on the page into a frame, so a quote gets its mark only then.
   */
  private startNearViewport(container: HTMLElement, script: HTMLScriptElement, quote?: { element: HTMLElement; mark: string }): void {
    this.stopNearWatch = whenNearViewport(container, () => {
      quote?.element.classList.add(quote.mark);
      container.appendChild(script);
    }, { print: true });
  }

  /** Only reached for a registry match whose kind is 'script'. */
  private buildScript(service: string): HTMLElement {
    const container = document.createElement('div');

    container.setAttribute('data-blok-testid', 'embed-script');
    // The script and what it draws come while the reader scrolls; they are not edits.
    container.setAttribute(DATA_ATTR.mutationFree, 'true');

    const remoteId = this.data.source ? matchEmbedService(this.data.source)?.remoteId ?? '' : '';

    if (service === 'telegram') {
      const script = document.createElement('script');

      script.async = true;
      script.src = TELEGRAM_WIDGET_SRC;
      script.setAttribute('data-telegram-post', remoteId);
      script.setAttribute('data-width', '100%');
      this.startNearViewport(container, script);

      return container;
    }

    if (service === 'threads') {
      // Threads: text-post-media blockquote scanned and replaced by embed.js.
      // The permalink uses the canonical .com embed URL so pasted .net links
      // still produce the official markup.
      const threadsQuote = document.createElement('blockquote');

      threadsQuote.setAttribute('data-text-post-permalink', this.embedSrc());
      threadsQuote.setAttribute('data-text-post-version', '0');

      const threadsAnchor = document.createElement('a');

      threadsAnchor.href = this.embedSrc();
      threadsAnchor.setAttribute('aria-label', this.embedSrc());
      threadsQuote.appendChild(threadsAnchor);
      container.appendChild(threadsQuote);

      const threadsScript = document.createElement('script');

      threadsScript.async = true;
      threadsScript.src = THREADS_WIDGET_SRC;
      // The script draws the marked posts only on its first run. Later ones have to ask.
      threadsScript.addEventListener('load', drawThreadsPosts);
      this.startNearViewport(container, threadsScript, { element: threadsQuote, mark: 'text-post-media' });

      return container;
    }

    if (service !== 'twitter') {
      return container;
    }

    // Twitter / X: blockquote scanned and replaced by widgets.js. The source
    // matched the X registry pattern, which pins the host to x.com/twitter.com.
    const blockquote = document.createElement('blockquote');

    const anchor = document.createElement('a');

    anchor.href = toSafeEmbedSrc(this.data.source);
    anchor.setAttribute('aria-label', toSafeEmbedSrc(this.data.source));
    blockquote.appendChild(anchor);
    container.appendChild(blockquote);

    const script = document.createElement('script');

    script.async = true;
    script.src = TWITTER_WIDGET_SRC;
    this.startNearViewport(container, script, { element: blockquote, mark: 'twitter-tweet' });

    return container;
  }

  /**
   * Safe fallback for a stored generic embed the host hasn't allowed to be
   * framed: the URL renders as a plain link card (anchor via the guarded
   * `setSafeLinkHref` sink) instead of an iframe or an empty state, so the
   * link is always visible and can never be silently lost or overwritten.
   */
  private buildLinkCard(): HTMLElement {
    const source = this.embedRender().href;
    const el = document.createElement('div');

    el.setAttribute('data-blok-testid', 'embed-link-card');
    el.className = 'blok-embed-linkcard';

    const anchor = document.createElement('a');

    anchor.setAttribute('data-role', 'embed-link-card-anchor');
    anchor.setAttribute(DATA_ATTR.blockContextMenu, '');
    anchor.className = 'blok-embed-linkcard__anchor';
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    setSafeLinkHref(anchor, source);

    const glyph = document.createElement('span');

    glyph.className = 'blok-embed-linkcard__glyph';
    glyph.setAttribute('aria-hidden', 'true');
    glyph.innerHTML = IconGlobe16;
    anchor.appendChild(glyph);

    const host = document.createElement('span');

    host.className = 'blok-embed-linkcard__host';
    // Unparsable sources never reach the link mode, but keep the card
    // resilient: the full URL below still identifies the target.
    host.textContent = hostnameOf(source);
    anchor.appendChild(host);

    const url = document.createElement('span');

    url.className = 'blok-embed-linkcard__url';
    url.textContent = source;
    anchor.appendChild(url);

    const open = document.createElement('span');

    open.className = 'blok-embed-linkcard__open';
    open.textContent = this.api.i18n.t('tools.embed.openOriginal');
    anchor.appendChild(open);

    el.appendChild(anchor);

    if (!this.readOnly) {
      el.appendChild(this.buildLinkCardActions(source));
    }

    return el;
  }

  private buildLinkCardActions(source: string): HTMLElement {
    const actions = document.createElement('div');

    actions.setAttribute('data-role', 'embed-link-card-actions');
    actions.className = 'blok-embed-linkcard__actions';

    const makeAction = (role: string, icon: string, label: string, onClick: () => void): HTMLButtonElement => {
      const button = document.createElement('button');

      button.type = 'button';
      button.setAttribute('data-role', role);
      button.className = 'blok-embed-linkcard__action';
      button.setAttribute('aria-label', label);
      button.title = label;
      button.innerHTML = icon;
      button.addEventListener('click', onClick);

      return button;
    };

    actions.appendChild(
      makeAction('embed-link-card-copy', IconCopy16, this.api.i18n.t('tools.link.copyUrl'), () => {
        void navigator.clipboard?.writeText(source);
      })
    );

    actions.appendChild(
      makeAction('embed-link-card-replace', IconReplace16, this.api.i18n.t('tools.embed.replace'), () => {
        // Show the URL form in place; stored data stays intact until a new
        // link actually resolves, so aborting the replace loses nothing.
        this.root?.replaceChildren(this.buildEmpty());
      })
    );

    actions.appendChild(
      makeAction('embed-link-card-delete', IconTrash16, this.api.i18n.t('blockSettings.delete'), () => {
        // `api.blocks.delete` is index-based; re-resolve the id at click time
        // so an earlier deletion can't shift an innocent sibling into our slot.
        const index = this.api.blocks.getBlockIndex(this.block.id);

        if (index !== undefined) {
          void this.api.blocks.delete(index);
        }
      })
    );

    return actions;
  }

  private buildEmpty(): HTMLElement {
    const el = document.createElement('div');

    el.setAttribute('data-blok-testid', 'embed-empty');
    el.className = 'blok-embed-empty';

    if (this.readOnly) {
      el.classList.add('blok-embed-empty--readonly');

      const note = document.createElement('span');

      note.className = 'blok-embed-empty__readonly';
      note.innerHTML = `<span class="blok-embed-empty__readonly-glyph" aria-hidden="true">${IconGlobe16}</span>`;

      const text = document.createElement('span');

      text.textContent = this.api.i18n.t('tools.embed.empty');
      note.appendChild(text);
      el.appendChild(note);

      return el;
    }

    const form = document.createElement('form');

    form.setAttribute('data-role', 'embed-url-form');
    form.className = 'blok-embed-empty__form';

    const bar = document.createElement('div');

    bar.setAttribute('data-role', 'embed-url-bar');
    bar.setAttribute('data-valid', 'false');
    bar.setAttribute('data-blok-field', 'text');
    bar.className = 'blok-embed-empty__bar';

    const fieldIcon = document.createElement('span');

    fieldIcon.className = 'blok-embed-empty__bar-icon';
    fieldIcon.setAttribute('aria-hidden', 'true');
    fieldIcon.innerHTML = IconLink16;

    const input = document.createElement('input');

    input.type = 'url';
    input.setAttribute('data-role', 'embed-url-input');
    input.className = 'blok-embed-empty__input';
    input.setAttribute('placeholder', this.api.i18n.t('tools.embed.urlPlaceholder'));
    input.setAttribute('aria-label', this.api.i18n.t('tools.embed.urlPlaceholder'));
    input.autocomplete = 'off';
    input.spellcheck = false;

    const mirror = createUrlMirror(input);

    const submit = document.createElement('button');

    submit.type = 'submit';
    submit.setAttribute('data-role', 'embed-url-submit');
    submit.className = 'blok-embed-empty__submit';

    const submitLabel = document.createElement('span');

    submitLabel.className = 'blok-embed-empty__submit-label';
    submitLabel.textContent = this.api.i18n.t('tools.embed.urlSubmit');

    const kbd = document.createElement('kbd');

    kbd.className = 'blok-embed-empty__kbd';
    kbd.setAttribute('aria-hidden', 'true');
    kbd.textContent = '↵';
    submit.append(submitLabel, kbd);

    const embedWindow = createEmbedWindow();
    const readback = document.createElement('div');
    const readbackIcon = document.createElement('span');
    const readbackName = document.createElement('span');

    readback.setAttribute('data-role', 'embed-readback');
    readback.className = 'blok-embed-empty__readback';
    readback.hidden = true;
    readbackIcon.className = 'blok-embed-empty__readback-icon';
    readbackIcon.setAttribute('aria-hidden', 'true');
    readbackName.className = 'blok-embed-empty__readback-name';
    readbackName.setAttribute('data-role', 'embed-readback-name');
    readback.append(readbackIcon, readbackName);

    const shown: { key: string | null } = { key: null };

    /**
     * Shows what the typed URL will become: the window's drawing, the bar icon
     * and the read-back. Skips the DOM work while the target is unchanged.
     */
    const preview = (url: string): void => {
      const target = url === '' ? null : this.resolveTarget(url);
      const match = target?.match ?? null;
      const host = target !== null && match === null ? hostnameOf(url) : '';
      const key = target === null ? null : match?.service ?? `host:${host}`;

      if (shown.key === key) {
        return;
      }

      shown.key = key;

      if (key === null) {
        readback.hidden = true;
        embedWindow.show('idle');
        embedWindow.brand(null);
        fieldIcon.innerHTML = IconLink16;

        return;
      }

      readback.hidden = false;

      if (match === null) {
        embedWindow.show('generic');
        embedWindow.brand(null);
        fieldIcon.innerHTML = IconGlobe16;
        readbackIcon.innerHTML = IconGlobe20;
        readbackName.textContent = host;

        return;
      }

      const typeIcon = embedTypeIcon(match.type);
      const mark = brandMarkElement(match.service, typeIcon);

      embedWindow.show(match.type);
      embedWindow.brand(brandMarkElement(match.service, typeIcon));
      readbackIcon.innerHTML = typeIcon;
      readbackName.textContent = resolveEmbedServiceTitle(
        EMBED_SERVICES[match.service],
        this.api.i18n.getLocale()
      );

      if (mark) {
        fieldIcon.replaceChildren(mark);
      } else {
        fieldIcon.innerHTML = typeIcon;
      }
    };

    input.addEventListener('input', (event) => {
      bar.setAttribute('data-valid', this.looksLikeUrl(input.value) ? 'true' : 'false');
      preview(input.value.trim());

      if (
        event instanceof InputEvent
        && event.inputType === 'insertFromPaste'
        && shown.key !== null
      ) {
        embedWindow.play('caught');
      }

      // Editing after a rejected submit clears the shared invalid state —
      // both the a11y attributes and the visible alert, so they never diverge.
      setFieldValidity(input, true, this.urlErrorId);
      el.querySelector('[data-role="embed-url-error"]')?.remove();
    });

    bar.append(fieldIcon, mirror.element, input, submit);
    form.append(embedWindow.element, readback, bar);
    form.addEventListener('submit', (event) => {
      event.preventDefault();

      const url = input.value.trim();
      const check = this.api.config?.linkPaste?.checkEmbed;

      // Only a URL the rules already accept as generic is checked; the
      // answer can turn it into a bookmark, never let more through.
      if (check !== undefined && url !== '' && this.resolveTarget(url)?.match === null) {
        void this.submitAfterCheck(url, check, input, el);

        return;
      }

      if (!this.submitUrl(url, el)) {
        embedWindow.play('rejected');
      }
    });

    el.appendChild(form);

    return el;
  }

  /**
   * Lenient "is this URL-ish" check that only drives the input's affordance
   * (accent ring + ↵ hint). Accepts bare hosts like `vimeo.com/123` so the
   * cue lights up before the user types a scheme; real validation still runs
   * through `resolveAndSet` on submit.
   */
  private looksLikeUrl(raw: string): boolean {
    const value = raw.trim();

    if (value === '') {
      return false;
    }

    return isHttpUrl(value) || /^[\w-]+(\.[\w-]+)+([/?#].*)?$/i.test(value);
  }

  /** Submits a generic URL once the host's frame check answers. */
  private async submitAfterCheck(url: string, check: CheckEmbed, input: HTMLInputElement, container: HTMLElement): Promise<void> {
    const refused = await embedCheckRefuses(check, url);

    // The answer is stale once the form is gone or holds another URL.
    if (!container.isConnected || input.value.trim() !== url) {
      return;
    }

    if (!refused) {
      this.submitUrl(url, container);

      return;
    }

    // Checked first: insert would stop this block's mutation watch before
    // it finds out the tool is missing.
    if (!this.api.tools.getBlockTools().some((tool) => tool.name === 'bookmark')) {
      this.submitUrl('', container);

      return;
    }

    // A replace keeps the block's parent, so a bookmark in a toggle stays there.
    this.api.blocks.insert('bookmark', { url }, undefined, this.api.blocks.getBlockIndex(this.block.id), true, true);
    this.api.notifier.show({ message: this.api.i18n.t('tools.embed.checkBlocked') });
  }

  /** Returns whether the URL was accepted. */
  private submitUrl(url: string, container: HTMLElement): boolean {
    container.querySelector('[data-role="embed-url-error"]')?.remove();

    if (url !== '' && this.resolveAndSet(url)) {
      return true;
    }

    const error = document.createElement('div');

    error.id = this.urlErrorId;
    error.setAttribute('data-role', 'embed-url-error');
    error.setAttribute('role', 'alert');
    error.textContent = this.api.i18n.t('tools.embed.invalidUrl');
    container.appendChild(error);

    // Surface the rejection through the shared invalid-field convention.
    const input = container.querySelector<HTMLInputElement>('[data-role="embed-url-input"]');

    if (input) {
      setFieldValidity(input, false, this.urlErrorId);
    }

    return false;
  }

  /**
   * Wraps the iframe in a percent-width figure (full container width by default)
   * around an aspect-ratio box, so the embed scales fluidly when resized while
   * keeping the provider's native proportions.
   */
  private buildIframeFigure(): HTMLElement {
    const figure = document.createElement('figure');

    const { width: w, height: h } = embedFrameSize(this.data.width, this.data.height, this.isHeightResizable());
    const fixedWidth = registryEntry(this.data.service)?.fixedWidth === true;

    figure.setAttribute('data-role', 'embed-figure');
    figure.style.position = 'relative';
    // Fixed-content providers (e.g. TikTok) don't scale with the iframe, so the
    // figure is capped at the natural width to keep handles on the visible card.
    // The percent-based width never exceeds the container, so a px cap is safe.
    figure.style.maxWidth = fixedWidth ? `${w}px` : '100%';
    figure.style.width = `${this.data.widthPercent ?? FULL_WIDTH_PERCENT}%`;

    const alignment = this.data.alignment ?? 'center';

    figure.style.marginLeft = alignment === 'left' ? '0' : 'auto';
    figure.style.marginRight = alignment === 'right' ? '0' : 'auto';

    const aspect = document.createElement('div');

    aspect.setAttribute('data-role', 'embed-aspect');
    aspect.style.position = 'relative';
    aspect.style.width = '100%';

    // Document-style providers (Google Docs/Sheets/Drive…) frame scrollable
    // content, so their height is a user-adjustable pixel value rather than a
    // proportion of the width.
    if (this.isHeightResizable()) {
      aspect.style.height = `${h}px`;
    } else {
      aspect.style.aspectRatio = `${w} / ${h}`;
    }

    if (this.waitsForClick()) {
      aspect.appendChild(this.buildLoadGate());
    } else {
      aspect.appendChild(this.buildIframe());
    }
    figure.appendChild(aspect);

    return figure;
  }

  /**
   * Accessible name for the sandboxed frame — without one a screen reader
   * announces a bare "frame". The provider's registry `title` is its official
   * consumer-facing brand name (not translatable copy); a generic embed falls
   * back to the host it frames.
   */
  private frameTitle(): string {
    const label = this.api.i18n.t('toolNames.embed');
    const service = this.data.service ?? '';
    const registered = registryEntry(service);
    const provider = registered !== undefined ? registered.title : hostnameOf(this.embedSrc());

    return provider === '' ? label : `${label}: ${provider}`;
  }

  /**
   * A generic embed loads only after the reader clicks, so no request (and no
   * reader IP) reaches the site before that. Registry embeds load at once.
   */
  private waitsForClick(): boolean {
    return this.embedRender().service === ''
      && this.api.config?.linkPaste?.genericEmbedClickToLoad !== false
      && !this.genericLoaded;
  }

  /** The framed URL's host as `new URL` gives it: punycode for IDN, port kept. */
  private framedHost(): string {
    try {
      return new URL(this.embedSrc()).host;
    } catch {
      return '';
    }
  }

  /** Stands in for a generic frame until the reader clicks. Holds no URL of the site. */
  private buildLoadGate(): HTMLElement {
    // Punycode for IDN, so a lookalike name shows as what it is.
    const host = this.framedHost();
    const gate = document.createElement('div');

    gate.setAttribute('data-role', 'embed-load-gate');
    gate.className = 'blok-embed-gate';

    const glyph = document.createElement('span');

    glyph.className = 'blok-embed-gate__glyph';
    glyph.setAttribute('aria-hidden', 'true');
    glyph.innerHTML = IconGlobe20;

    const hostLabel = document.createElement('span');

    hostLabel.setAttribute('data-role', 'embed-load-host');
    hostLabel.className = 'blok-embed-gate__host';
    hostLabel.textContent = host;

    const button = document.createElement('button');

    button.type = 'button';
    button.setAttribute('data-role', 'embed-load');
    button.className = 'blok-embed-gate__button';
    button.textContent = this.api.i18n.t('tools.embed.loadFrom', { host });
    button.addEventListener('click', () => {
      this.genericLoaded = true;
      gate.replaceWith(this.buildIframe());
    });

    gate.append(glyph, hostLabel, button);

    return gate;
  }

  private buildIframe(): HTMLIFrameElement {
    const iframe = document.createElement('iframe');

    iframe.setAttribute('data-blok-testid', 'embed-frame');
    iframe.setAttribute('title', this.frameTitle());
    // Before the address, or the frame starts at once.
    iframe.setAttribute('loading', 'lazy');
    iframe.src = this.embedSrc();
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = '0';

    // The profile follows the registry decision, never saved data.
    const { service } = this.embedRender();

    if (service !== '') {
      iframe.setAttribute('sandbox', registryIframeSandbox(registryEntry(service)));
      iframe.setAttribute('allow', IFRAME_ALLOW);
      iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    } else {
      // No `allow`: camera, mic, payment and the rest stay off. `credentialless`
      // (Chrome only) loads the page without the reader's cookies.
      iframe.setAttribute('sandbox', GENERIC_IFRAME_SANDBOX);
      iframe.setAttribute('referrerpolicy', 'no-referrer');
      iframe.setAttribute('credentialless', '');
    }
    iframe.setAttribute('frameborder', '0');

    return iframe;
  }

  private attachResizeHandles(figure: HTMLElement): void {
    const edges: ResizeEdge[] = ['left', 'right'];
    const bottom = this.isHeightResizable() || this.embedRender().service === '';

    for (const edge of edges) {
      this.attachWidthResize(figure, this.createResizeHandle(figure, edge), edge);
    }

    if (!bottom) {
      return;
    }
    this.attachHeightResize(figure, this.createResizeHandle(figure, 'bottom'));
    // Notion's corners move the width and the height at once.
    for (const edge of edges) {
      const corner = this.createResizeHandle(figure, 'corner');

      corner.setAttribute('data-corner', edge);
      this.attachWidthResize(figure, corner, edge);
      this.attachHeightResize(figure, corner);
    }
  }

  private createResizeHandle(figure: HTMLElement, edge: string): HTMLElement {
    const handle = document.createElement('div');

    handle.setAttribute('data-role', 'resize-handle');
    handle.setAttribute('data-edge', edge);
    figure.appendChild(handle);

    return handle;
  }

  private attachWidthResize(figure: HTMLElement, handle: HTMLElement, edge: ResizeEdge): void {
    const aspect = figure.querySelector<HTMLElement>('[data-role="embed-aspect"]');
    const side = handle.getAttribute('data-edge') !== 'corner';
    // Notion keeps a generic embed's height while a side handle moves its width.
    const keepsHeight = side && !this.isHeightResizable() && this.embedRender().service === '';
    const held = { height: 0, width: '' };

    const detach = attachResizeHandle({
      handle,
      figure,
      container: figure.parentElement ?? figure,
      edge,
      alignment: this.data.alignment ?? 'center',
      minWidthPx: embedMinWidthPx(this.data.service, registryEntry(this.data.service)?.type),
      // A side drag hides the handles; a corner drag keeps them.
      fadeHandles: side,
      // Notion eases a side drag's width steps (r9-notion item 6). Its first move is not measured, so it eases too.
      ease: side ? 'every-move' : undefined,
      // Notion hides the + and drag handle while an embed is resized.
      onStart: () => {
        held.height = 0;
        held.width = figure.style.width;
        this.api.toolbar.close();
      },
      onPreview: (percent) => {
        if (keepsHeight && aspect !== null && held.height === 0) {
          held.height = aspect.getBoundingClientRect().height;
          aspect.style.setProperty('height', `${held.height}px`);
          aspect.style.removeProperty('aspect-ratio');
        }
        figure.style.setProperty('width', `${percent}%`);
      },
      onCommit: (percent) => {
        this.data.widthPercent = percent;
        if (keepsHeight && aspect !== null && held.height > 0) {
          this.keepShownHeight(aspect, held.height);
        }
        this.block.dispatchChange();
      },
      onCancel: () => {
        figure.style.setProperty('width', held.width);
        if (keepsHeight && aspect !== null && held.height > 0) {
          this.restoreSavedShape(aspect);
        }
      },
    });

    this.resizeDetach.push(detach);
  }

  /**
   * Saved embeds stay ratio boxes, so the held height becomes the ratio
   * height at the saved width for the new shown width.
   */
  private keepShownHeight(aspect: HTMLElement, shownHeight: number): void {
    const { width } = embedFrameSize(this.data.width, this.data.height, false);
    const shownWidth = aspect.getBoundingClientRect().width;
    const height = shownWidth > 0 ? shownHeight * width / shownWidth : shownHeight;

    this.data.height = Math.round(clampRatioHeight(width, height) * 100) / 100;
    aspect.style.removeProperty('height');
    aspect.style.setProperty('aspect-ratio', `${width} / ${this.data.height}`);
  }

  /** The aspect box drawn from saved data, as before a drag. */
  private restoreSavedShape(aspect: HTMLElement): void {
    const fixedHeight = this.isHeightResizable();
    const { width, height } = embedFrameSize(this.data.width, this.data.height, fixedHeight);

    if (fixedHeight) {
      aspect.style.setProperty('height', `${height}px`);
    } else {
      aspect.style.removeProperty('height');
      aspect.style.setProperty('aspect-ratio', `${width} / ${height}`);
    }
  }

  private isHeightResizable(): boolean {
    return registryEntry(this.data.service)?.resizableHeight === true;
  }

  private attachHeightResize(figure: HTMLElement, handle: HTMLElement): void {
    const aspect = figure.querySelector<HTMLElement>('[data-role="embed-aspect"]');
    const fixedHeight = this.isHeightResizable();
    const { width } = embedFrameSize(this.data.width, this.data.height, fixedHeight);
    // A generic embed keeps its width/height ratio box, so saved embeds look
    // as before. The drag sets the shown height; this turns it into the
    // height at the saved width.
    const ratioHeight = (heightPx: number): number => {
      const shownWidth = aspect?.getBoundingClientRect().width ?? 0;

      return Math.round(clampRatioHeight(width, shownWidth > 0 ? heightPx * width / shownWidth : heightPx));
    };

    const detach = attachHeightResizeHandle({
      handle,
      figure,
      minHeightPx: embedMinHeightPx(this.data.service),
      onStart: () => this.api.toolbar.close(),
      startHeight: () =>
        aspect?.getBoundingClientRect().height || this.data.height || DEFAULT_HEIGHT,
      onPreview: (heightPx) => {
        if (fixedHeight) {
          aspect?.style.setProperty('height', `${heightPx}px`);
        } else {
          aspect?.style.setProperty('aspect-ratio', `${width} / ${ratioHeight(heightPx)}`);
        }
      },
      onCommit: (heightPx) => {
        this.data.height = fixedHeight ? heightPx : ratioHeight(heightPx);
        this.block.dispatchChange();
      },
      onCancel: () => {
        if (aspect !== null) {
          this.restoreSavedShape(aspect);
        }
      },
    });

    this.resizeDetach.push(detach);
  }

  /**
   * Caption visibility is driven by `captionVisible`: explicit `false` hides it
   * even when it still holds text (the toggle would otherwise look dead), and
   * explicit `true` shows it even while empty (so the user can start typing).
   * When the flag is unset (legacy data), fall back to "show if it has text".
   */
  private isCaptionVisible(): boolean {
    return this.data.captionVisible ?? (this.data.caption ?? '') !== '';
  }

  private buildCaption(): HTMLElement | null {
    if (!this.isCaptionVisible()) {
      return null;
    }

    const value = this.data.caption ?? '';
    const placeholder = this.api.i18n.t('tools.embed.captionPlaceholder');
    const caption = document.createElement('div');

    caption.setAttribute('data-role', 'embed-caption');
    caption.setAttribute('contenteditable', this.readOnly ? 'false' : 'true');
    caption.setAttribute('data-placeholder', placeholder);
    caption.textContent = value;

    // The textbox contract is only declared while the field is editable: in
    // read-only the caption is static text, and `aria-multiline` is invalid
    // without the role. `data-placeholder` is not an accessible name, so the
    // (already localized) placeholder copy doubles as the aria-label.
    if (!this.readOnly) {
      caption.setAttribute('role', 'textbox');
      caption.setAttribute('aria-multiline', 'true');
      caption.setAttribute('aria-label', placeholder);
      caption.setAttribute(DATA_ATTR.draftField, '');

      caption.addEventListener('blur', () => {
        const next = caption.textContent ?? '';

        // A caption never set reads '' here; that is not a change.
        if (next !== (this.data.caption ?? '')) {
          this.data.caption = next;
          this.block.dispatchChange();
        }
      });
    }

    return caption;
  }

  private buildOverlay(): HTMLElement {
    const overlay = renderEmbedOverlay({
      alignment: this.data.alignment ?? 'center',
      captionVisible: this.isCaptionVisible(),
      source: this.data.source ?? '',
      i18n: this.api.i18n,
      onAlign: (next) => this.setAlignment(next),
      onToggleCaption: () => this.toggleCaption(),
    });

    // The "more" button opens the shared block-tunes popover (same as the image
    // block); embed-specific actions are contributed via renderSettings().
    const moreBtn = overlay.querySelector<HTMLButtonElement>('[data-action="more"]');

    moreBtn?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.openBlockSettings(moreBtn);
    });

    return overlay;
  }

  public renderSettings(): MenuConfig {
    const i18n = this.api.i18n;
    const render = this.embedRender();
    const source = render.href;

    return [
      ...(render.mode === 'link' ? [{
        icon: IconLinkExternal20,
        title: i18n.t('tools.embed.openOriginal'),
        name: 'embed-open-original',
        closeOnActivate: true,
        onActivate: (): void => {
          window.open(source, '_blank', 'noopener,noreferrer');
        },
      }] : []),
      {
        icon: IconReplace20,
        title: i18n.t('tools.embed.replace'),
        name: 'embed-replace',
        closeOnActivate: true,
        onActivate: (): void => this.replaceSource(),
      },
      {
        icon: IconCopy20,
        title: i18n.t('tools.image.copyUrl'),
        name: 'embed-copy-url',
        closeOnActivate: true,
        onActivate: (): void => this.copyLink(),
      },
    ];
  }

  private openBlockSettings(trigger?: HTMLElement): void {
    const toolbar = (this.api as unknown as {
      toolbar?: {
        toggleBlockSettings?: (
          state: boolean,
          trigger?: HTMLElement,
          options?: { placeLeftOfAnchor?: boolean }
        ) => void;
      };
    }).toolbar;

    if (!toolbar?.toggleBlockSettings) {
      return;
    }
    this.root?.setAttribute('data-settings-open', 'true');
    trigger?.setAttribute('aria-expanded', 'true');
    const onClosed = (): void => {
      this.root?.removeAttribute('data-settings-open');
      trigger?.setAttribute('aria-expanded', 'false');
      this.api.events.off('block-settings-closed', onClosed);
    };

    this.api.events.on('block-settings-closed', onClosed);
    toolbar.toggleBlockSettings(true, trigger, { placeLeftOfAnchor: false });
  }

  private replaceSource(): void {
    this.data = { ...this.data, embed: '', source: '' };
    this.block.dispatchChange();
    this.renderState();
  }

  private setAlignment(next: EmbedAlignment): void {
    if ((this.data.alignment ?? 'center') === next) {
      return;
    }

    const figure = this.root?.querySelector<HTMLElement>('[data-role="embed-figure"]');

    // No live figure (empty / script embed) — fall back to a full rebuild.
    if (!figure) {
      this.data.alignment = next;
      this.renderState();
      this.block.dispatchChange();

      return;
    }

    // FLIP origin: where the figure sits before the layout shift.
    const prevRect = figure.getBoundingClientRect();

    this.data.alignment = next;
    this.block.dispatchChange();

    // Re-place in place rather than via renderState(): rebuilding the figure
    // recreates the iframe, which detaches & reloads the embed (a visible
    // "blink"). Mutating the margins keeps the live frame mounted.
    figure.style.marginLeft = next === 'left' ? '0' : 'auto';
    figure.style.marginRight = next === 'right' ? '0' : 'auto';

    // The overlay's active state and the resize handles both capture alignment
    // at build time, so refresh that chrome — without touching the iframe.
    this.refreshChrome(figure);

    // FLIP: slide from the old position to the new one (mirrors the image tool).
    const nextRect = figure.getBoundingClientRect();
    const dx = prevRect.left - nextRect.left;

    if (Math.abs(dx) < 0.5) {
      return;
    }

    figure.style.transition = 'none';
    figure.style.transform = `translateX(${dx}px)`;
    figure.offsetWidth;
    figure.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
    figure.style.transform = 'translateX(0)';

    const cleanup = (): void => {
      figure.style.transition = '';
      figure.style.transform = '';
      figure.removeEventListener('transitionend', cleanup);
    };

    figure.addEventListener('transitionend', cleanup);
  }

  /**
   * Rebuilds the resize handles and hover overlay for the current alignment
   * without recreating the iframe. detachResizers() only strips listeners, so
   * the old handle/overlay nodes are removed explicitly to avoid duplicates.
   */
  private refreshChrome(figure: HTMLElement): void {
    if (this.readOnly) {
      return;
    }

    this.detachResizers();
    figure.querySelectorAll('[data-role="resize-handle"]').forEach((el) => el.remove());
    figure.querySelector('[data-role="embed-overlay"]')?.remove();

    this.attachResizeHandles(figure);
    figure.appendChild(this.buildOverlay());
  }

  private toggleCaption(): void {
    this.data.captionVisible = !this.isCaptionVisible();
    this.block.dispatchChange();

    const figure = this.root?.querySelector<HTMLElement>('[data-role="embed-figure"]');

    // No live figure (empty / script embed) — fall back to a full rebuild.
    if (!figure) {
      this.renderState();

      return;
    }

    // Add/remove the caption in place rather than via renderState(): rebuilding
    // the figure recreates the iframe, which detaches & reloads the embed (a
    // visible "blink"). Swap only the caption node and keep the live frame mounted.
    figure.querySelector('[data-role="embed-caption"]')?.remove();

    const caption = this.buildCaption();

    if (caption) {
      // Sit the caption directly under the aspect box, ahead of the chrome.
      figure.querySelector('[data-role="embed-aspect"]')?.after(caption);
    }

    // The overlay caption button's pressed state is captured at build time, so
    // refresh that chrome — without touching the iframe.
    this.refreshChrome(figure);
  }

  private copyLink(): void {
    const clip = (navigator as Navigator & { clipboard?: { writeText(text: string): Promise<void> } }).clipboard;

    void clip?.writeText(this.data.source ?? '');
  }
}
