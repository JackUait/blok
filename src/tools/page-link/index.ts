import { describePageLink } from '../../shared/tool-descriptions/page-link';
import { pageLinkSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
import type {
  API,
  BlockTool,
  BlockToolConstructorOptions,
  BlockToolData,
  SanitizerConfig,
  ToolboxConfig,
  ToolboxConfigEntry,
  ToolboxPickContext,
} from '../../../types';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { IconLock20, IconPageLink20 } from '../../components/icons';
import { safeHref } from '../../components/utils/sanitize-url';
import {
  PAGE_ICON_CLASSES,
  PAGE_LINK_ARROW_CLASSES,
  PAGE_LINK_CLASSES,
  PAGE_LINK_DISABLED_CLASSES,
  PAGE_LINK_ENABLED_CLASSES,
  PAGE_LINK_GLYPH_CLASSES,
  PAGE_LINK_ICON_CLASSES,
  PAGE_TITLE_CLASSES,
  PAGE_TITLE_MUTED_CLASSES,
  PAGE_WRAPPER_CLASSES,
} from '../page/constants';
import { appendDraftBadge } from '../page/draft-badge';
import { pageIconNode } from '../page/hover-preview';
import { pageGlyph } from '../page/icon-node';
import { buildLinkArrow, linkArrowCut } from '../page/link-arrow';
import { PagePicker } from '../page/page-picker';
import { searchVisiblePages } from '../page/search-pages';
import type { PageConfig, PageInfo } from '../page/types';
import { overrideStatic } from '../../components/utils/override-static';
import { renderPageLinkPreview } from './preview';
import { menuWidthPx } from '../../components/utils/popover/menu-width';

export interface PageLinkData extends BlockToolData {
  pageId: string;
}

type PageLinkState = 'unresolved' | 'normal' | 'untitled' | 'missing' | 'no-access';

/** Notion's arrow box reaches 2px past the icon box on the right and at the bottom. */
const GLYPH_MASK = linkArrowCut(2, 2);

/** The glyph with the arrow's place cut out, and the arrow on it. */
const iconWithArrow = (glyph: Node): Node[] => {
  const holder = document.createElement('span');

  holder.className = PAGE_LINK_GLYPH_CLASSES;
  holder.style.setProperty('mask', GLYPH_MASK);
  holder.append(glyph);

  return [holder, buildLinkArrow(PAGE_LINK_ARROW_CLASSES, 'page-link-arrow')];
};

/** A non-owning reference to a host page. */
export class PageLink implements BlockTool {
  public static get describe(): typeof describePageLink {
    return describePageLink;
  }

  public static set describe(value: typeof describePageLink) {
    overrideStatic(this, 'describe', value);
  }

  private readonly api: API;
  private readonly config: PageConfig;
  private data: PageLinkData;
  private readonly isProbe: boolean;
  private root: HTMLElement | null = null;
  private info: PageInfo | null | undefined;
  private requestVersion = 0;
  private started = false;
  private detached = false;
  private unsubscribe: (() => void) | undefined;

  constructor(options: BlockToolConstructorOptions<PageLinkData, PageConfig>) {
    this.api = options.api;
    this.config = options.config ?? {};
    this.data = { pageId: typeof options.data?.pageId === 'string' ? options.data.pageId : '' };
    this.isProbe = options.origin === 'probe';
  }

  /** "Link to page" in the "/" menu. It reads this tool's own config; "@" reads the page tool's. */
  public static get toolbox(): ToolboxConfig {
    return [
      {
        icon: IconPageLink20,
        titleKey: 'pageLink',
        searchTerms: ['link to page', 'link', 'page', 'reference', 'mention'],
        section: 'basic',
        preview: { render: renderPageLinkPreview, descriptionKey: 'toolbox.preview.pageLink' },
      },
    ];
  }

  /** Without `search` there is nothing to pick from, so the entry stays hidden. */
  public static filterToolbox(entries: ToolboxConfigEntry[], config: PageConfig): ToolboxConfigEntry[] {
    return config.search === undefined ? [] : entries;
  }

  /**
   * Asks which page to link after "/" Link to page. The search is typed in the
   * block, as with "/"; a block with no text field gets a search field in the
   * picker. Resolves with the picked page; rejects on every other close, so
   * the toolbox inserts nothing.
   */
  public static pickInsert(config: PageConfig, { api, anchor, signal, search }: ToolboxPickContext): Promise<PageLinkData> {
    return new Promise<PageLinkData>((resolve, reject) => {
      if (config.search === undefined || signal.aborted) {
        reject(new Error('Link to page was cancelled'));

        return;
      }

      const t = (key: string, vars?: Record<string, string | number>): string => api.i18n.t(key, vars);
      const picker = new PagePicker(t('toolNames.pageLink'), t('tools.page.unresolved'), t('tools.page.draft'), t('popover.nothingFound'), t);
      const latest = { token: 0, query: '' };
      const show = async (query: string): Promise<void> => {
        const token = ++latest.token;
        const results = await searchVisiblePages(config, query).catch((): [] => []);

        if (token === latest.token && picker.opened) {
          picker.setResults(results);
        }
      };
      const onAbort = (): void => picker.close();
      const onKey = (event: KeyboardEvent): void => {
        if (!(event.target instanceof Node) || !anchor.contains(event.target)) {
          return;
        }
        // Backspace with nothing typed would delete the block under the open picker.
        const leaves = event.key === 'Backspace' && latest.query === '';

        if (leaves) {
          event.preventDefault();
          picker.close();
        }
        if (leaves || picker.handleKeydown(event)) {
          event.stopPropagation();
        }
      };
      const onPointer = (event: Event): void => {
        const root = picker.getElement();

        if (root !== null && event.target instanceof Node && !root.contains(event.target)) {
          picker.close();
        }
      };
      const stop = (): void => {
        signal.removeEventListener('abort', onAbort);
        window.removeEventListener('keydown', onKey, true);
        document.removeEventListener('pointerdown', onPointer, true);
      };

      signal.addEventListener('abort', onAbort, { once: true });
      const popover = { width: `min(${menuWidthPx('link-to-page', api.i18n.getLocale?.())}, calc(100vw - 32px))` };

      picker.open('', anchor, (pageId) => {
        stop();
        resolve({ pageId });
      }, {
        showAll: true,
        popover,
        ...(search === undefined
          ? { searchField: { placeholder: t('tools.page.search'), onQuery: (query: string) => void show(query) } }
          : { heading: t('tools.database.filterSelectPage') }),
        onClose: () => {
          stop();
          reject(new Error('Link to page was cancelled'));
        },
      });
      if (search !== undefined) {
        // The caret stays in the block, so its keys are taken before the editor sees them.
        window.addEventListener('keydown', onKey, true);
        document.addEventListener('pointerdown', onPointer, true);
        search(t('tools.database.relationSearchPlaceholder'), (query) => {
          latest.query = query;
          picker.startSearch(query);
          void show(query);
        });
      }
      picker.startSearch('');
      void show('');
    });
  }

  public static get sanitize(): SanitizerConfig {
    return pageLinkSanitize();
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  public static get acceptsChildren(): boolean {
    return false;
  }

  public render(): HTMLElement {
    const root = document.createElement('div');

    root.className = PAGE_WRAPPER_CLASSES;
    root.setAttribute(DATA_ATTR.tool, 'page-link');
    root.setAttribute(DATA_ATTR.mutationFree, 'true');
    root.setAttribute(DATA_ATTR.linkOwner, '');
    this.root = root;
    this.renderView();

    return root;
  }

  /** The row, as for the page block: the handle sits on its middle. */
  public getToolbarAnchorElement(): HTMLElement | undefined {
    return this.root?.querySelector('a') ?? undefined;
  }

  public rendered(): void {
    if (this.started || this.isProbe) {
      return;
    }
    this.started = true;
    this.listen();
    void this.refresh();
  }

  public save(): PageLinkData {
    return { pageId: this.data.pageId };
  }

  /** Agent reads: the title shown now for `pageId`, only when it shows one. Never resolves. */
  public readPageTitle(param: { pageId: string; receive: (title: string) => void }): void {
    if (param.pageId === this.data.pageId && this.state === 'normal' && typeof this.info?.title === 'string') param.receive(this.info.title);
  }

  public validate(data: PageLinkData): boolean {
    return typeof data.pageId === 'string' && data.pageId !== '';
  }

  public setData(data: PageLinkData): boolean {
    const pageId = typeof data.pageId === 'string' ? data.pageId : '';
    const moved = pageId !== this.data.pageId;

    if (moved) {
      ++this.requestVersion;
      this.info = undefined;
    }
    this.data = { pageId };
    if (moved && this.started) {
      this.listen();
      void this.refresh();
    } else {
      this.renderView();
    }

    return true;
  }

  public setReadOnly(_state: boolean): void {}

  public removed(): void {
    this.detached = true;
    ++this.requestVersion;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  public destroy(): void {
    this.removed();
  }

  /**
   * Enter adds a line after the selected link (RULES K6). Kept for the
   * published type: Cmd+Enter opens it, in onNavigationActivate.
   * @param _event - the Enter keydown
   */
  public onNavigationEnter(_event: KeyboardEvent): boolean {
    return false;
  }

  /**
   * Cmd+Enter on the selected link opens its page; Cmd+Shift+Enter opens it
   * in a new tab (RULES K9).
   * @param event - the keydown
   */
  public onNavigationActivate(event: KeyboardEvent): boolean {
    if (!this.isNavigable) {
      return false;
    }

    if (this.config.open !== undefined) {
      this.config.open(this.data.pageId, { event });

      return true;
    }

    const anchor = this.root?.querySelector('a[href]');

    if (!(anchor instanceof HTMLAnchorElement)) {
      return false;
    }
    if (event.shiftKey) {
      window.open(anchor.href, '_blank', 'noopener');

      return true;
    }
    anchor.click();

    return true;
  }

  private listen(): void {
    this.unsubscribe?.();
    const { pageId } = this.data;
    const stop = pageId === '' ? undefined : this.config.subscribe?.(pageId, () => {
      if (!this.detached && pageId === this.data.pageId) {
        void this.refresh();
      }
    });

    this.unsubscribe = typeof stop === 'function' ? stop : undefined;
  }

  private async refresh(): Promise<void> {
    const pageId = this.data.pageId;
    const version = ++this.requestVersion;

    this.info = undefined;
    this.renderView();
    if (pageId === '' || this.config.resolve === undefined) {
      return;
    }

    const info = await Promise.resolve()
      .then(() => this.config.resolve?.(pageId))
      .catch((): undefined => undefined);

    if (this.detached || version !== this.requestVersion || pageId !== this.data.pageId) {
      return;
    }

    this.info = info;
    this.renderView();
  }

  private get state(): PageLinkState {
    if (this.info === undefined) {
      return 'unresolved';
    }
    if (this.info === null) {
      return 'missing';
    }
    if (this.info.access === 'none') {
      return 'no-access';
    }

    return typeof this.info.title === 'string' && this.info.title.trim() !== '' ? 'normal' : 'untitled';
  }

  private get isNavigable(): boolean {
    return this.data.pageId !== '' && (this.state === 'normal' || this.state === 'untitled');
  }

  private renderView(): void {
    this.root?.replaceChildren(this.buildLink());
    // Core reads the page a drop moves into from the root, as for the page block.
    // A link may name the page shown here; only the host's trail can tell, so no trail, no drop.
    if (this.isNavigable && this.config.trail !== undefined) {
      this.root?.setAttribute(DATA_ATTR.dropPage, this.data.pageId);
    } else {
      this.root?.removeAttribute(DATA_ATTR.dropPage);
    }
  }

  private buildLink(): HTMLAnchorElement {
    const state = this.state;
    const link = document.createElement('a');

    link.className = `${PAGE_LINK_CLASSES} ${this.isNavigable ? PAGE_LINK_ENABLED_CLASSES : PAGE_LINK_DISABLED_CLASSES}`;
    link.setAttribute(DATA_ATTR.testid, 'page-link');
    link.setAttribute(DATA_ATTR.blockContextMenu, '');
    link.setAttribute('data-blok-page-state', state);
    link.tabIndex = -1;
    link.draggable = false;

    if (this.isNavigable) {
      const href = (() => {
        try {
          return this.config.href === undefined ? null : safeHref(this.config.href(this.data.pageId));
        } catch {
          return null;
        }
      })();

      if (href !== null) {
        link.href = href;
      }
    } else {
      link.setAttribute('aria-disabled', 'true');
    }

    const icon = document.createElement('span');

    icon.setAttribute('aria-hidden', 'true');
    // Notion's link arrow goes on any page icon, never on the lock of a page the reader cannot open.
    if (state === 'no-access') {
      icon.className = PAGE_ICON_CLASSES;
      icon.innerHTML = IconLock20;
    } else {
      icon.className = PAGE_LINK_ICON_CLASSES;
      icon.append(...iconWithArrow(pageIconNode(this.isNavigable ? this.info?.icon : undefined, pageGlyph(this.isNavigable ? this.info?.empty : undefined), { lazy: true })));
    }

    const title = document.createElement('span');

    title.className = state === 'normal' ? PAGE_TITLE_CLASSES : `${PAGE_TITLE_CLASSES} ${PAGE_TITLE_MUTED_CLASSES}`;
    title.setAttribute(DATA_ATTR.testid, 'page-title');
    title.textContent = this.titleText(state);
    link.append(icon, title);
    // A denied or missing page must not reveal its status.
    if (this.isNavigable && this.info?.status === 'draft') {
      appendDraftBadge(link, this.api.i18n.t('tools.page.draft'));
    }
    link.addEventListener('mousedown', this.handleMouseDown);
    link.addEventListener('click', this.handleClick);

    return link;
  }

  private titleText(state: PageLinkState): string {
    switch (state) {
      case 'unresolved':
        return this.api.i18n.t('tools.page.unresolved');
      case 'missing':
        return this.api.i18n.t('tools.page.missing');
      case 'no-access':
        return this.api.i18n.t('tools.page.noAccess');
      case 'untitled':
        return this.api.i18n.t('tools.page.untitled');
      case 'normal':
        return this.info?.title ?? '';
    }
  }

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (event.button === 0) {
      event.preventDefault();
    }
  };

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.isNavigable) {
      event.preventDefault();

      return;
    }
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    if (this.config.open !== undefined) {
      event.preventDefault();
      this.config.open(this.data.pageId, { event });
    }
  };
}
