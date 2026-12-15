import type {
  API,
  BlockTool,
  BlockToolConstructorOptions,
  SanitizerConfig,
  ToolboxConfig,
  ToolboxConfigEntry,
} from '../../../types';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { IconBreadcrumb20 } from '../../components/icons';
import { buildCrumbRow } from '../../components/breadcrumbs/crumb-row';
import { scrollPageToTop } from '../../components/breadcrumbs/scroll-to-top';
import { PageMenu } from '../../components/breadcrumbs/page-menu';
import { overrideStatic } from '../../components/utils/override-static';
import { describeBreadcrumb } from '../../shared/tool-descriptions/breadcrumb';
import type { PageConfig, PageSearchResult } from '../page/types';
import { renderBreadcrumbPreview } from './preview';

/** Notion's breadcrumb block saves nothing: the trail is the page's place, read each time. */
export type BreadcrumbData = Record<string, never>;

/**
 * Breadcrumb block — Notion's path from the top page down to this one.
 *
 * The trail comes from the host's `trail` hook (the page tool's config), never
 * from saved data, so a move or a rename shows up at once. Past 4 pages it
 * folds into "…", which lists the hidden pages.
 */
export class BreadcrumbTool implements BlockTool {
  public static get describe(): typeof describeBreadcrumb {
    return describeBreadcrumb;
  }

  public static set describe(value: typeof describeBreadcrumb) {
    overrideStatic(this, 'describe', value);
  }

  private readonly api: API;
  private readonly config: PageConfig;
  private readonly isProbe: boolean;
  private root: HTMLElement | null = null;
  private trail: readonly PageSearchResult[] = [];
  private version = 0;
  private started = false;
  private unsubscribers: Array<() => void> = [];
  private menu: PageMenu | null = null;

  constructor(options: BlockToolConstructorOptions<BreadcrumbData, PageConfig>) {
    this.api = options.api;
    this.config = options.config ?? {};
    this.isProbe = options.origin === 'probe';
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  /** Notion heads the block menu with "Breadcrumb". */
  public static get blockMenu(): { titled: boolean } {
    return { titled: true };
  }

  /** Notion: a click beside the crumbs selects the block. */
  public static get selectsOnClick(): boolean {
    return true;
  }

  /** Notion: Tab under a breadcrumb does not nest. */
  public static get acceptsChildren(): boolean {
    return false;
  }

  public static get sanitize(): SanitizerConfig {
    return {};
  }

  /** Notion copies a breadcrumb as nothing. */
  public static clipboardHtml(): string {
    return '';
  }

  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconBreadcrumb20,
      titleKey: 'breadcrumb',
      searchTerms: ['breadcrumb', 'breadcrumbs', 'path', 'location', 'navigation', 'trail'],
      section: 'advanced',
      preview: { render: renderBreadcrumbPreview, descriptionKey: 'toolbox.preview.breadcrumb' },
    };
  }

  /** Without `trail` there is nothing to draw, so the entry stays hidden. */
  public static filterToolbox(entries: ToolboxConfigEntry[], config: PageConfig): ToolboxConfigEntry[] {
    return config.trail === undefined ? [] : entries;
  }

  public render(): HTMLElement {
    const root = document.createElement('nav');

    root.setAttribute(DATA_ATTR.tool, 'breadcrumb');
    root.setAttribute(DATA_ATTR.mutationFree, 'true');
    root.setAttribute(DATA_ATTR.linkOwner, '');
    root.setAttribute(DATA_ATTR.keyboardOwner, '');
    root.setAttribute('aria-label', this.api.i18n.t('toolNames.breadcrumb'));
    root.setAttribute('data-blok-breadcrumb-block', '');
    this.root = root;
    this.paint();

    return root;
  }

  public rendered(): void {
    if (this.started || this.isProbe) {
      return;
    }
    this.started = true;
    void this.load();
  }

  public save(): BreadcrumbData {
    return {};
  }

  public validate(): boolean {
    return true;
  }

  public setReadOnly(_state: boolean): void {}

  /** Enter on the selected block (block navigation) moves focus to the first crumb. */
  public onNavigationEnter(): boolean {
    const first = this.root?.querySelector<HTMLElement>('[data-blok-crumb], [data-blok-crumb-more]');

    if (first === null || first === undefined) {
      return false;
    }
    first.tabIndex = first.tabIndex < 0 ? 0 : first.tabIndex;
    first.focus();

    return true;
  }

  public removed(): void {
    this.stop();
  }

  public destroy(): void {
    this.stop();
  }

  private stop(): void {
    this.started = false;
    this.version++;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    this.closeMenu();
  }

  private async load(): Promise<void> {
    const version = ++this.version;
    const trail = await Promise.resolve(this.config.trail?.() ?? []).catch((): readonly PageSearchResult[] => []);

    if (version !== this.version || !this.started) {
      return;
    }
    this.trail = trail;
    this.listen();
    this.paint();
  }

  /** A rename, an icon change or a move of any page on the trail redraws it. */
  private listen(): void {
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = this.trail.flatMap((page) => {
      const unsubscribe = this.config.subscribe?.(page.pageId, () => void this.load());

      return typeof unsubscribe === 'function' ? [unsubscribe] : [];
    });
  }

  private paint(): void {
    if (this.root === null) {
      return;
    }
    this.closeMenu();
    this.root.replaceChildren(buildCrumbRow(this.trail, {
      look: 'block',
      untitled: this.api.i18n.t('tools.page.untitled'),
      moreLabel: this.api.i18n.t('tools.breadcrumb.showHidden'),
      href: this.config.href,
      open: this.config.open === undefined ? undefined : (pageId, ctx) => this.config.open?.(pageId, ctx),
      onCurrent: (crumb) => scrollPageToTop(crumb),
      onMore: (button, hidden) => this.toggleMenu(button, hidden),
    }));
  }

  private toggleMenu(button: HTMLElement, hidden: PageSearchResult[]): void {
    if (this.menu !== null) {
      this.closeMenu();

      return;
    }
    const menu = new PageMenu({
      // Notion hangs the list straight under "…".
      anchor: button,
      side: 'bottom',
      offset: 0,
      rows: hidden.map((page, index) => ({ page, arrow: index > 0 })),
      untitled: this.api.i18n.t('tools.page.untitled'),
      more: (count) => this.api.i18n.t('tools.breadcrumb.more', { count }),
      loading: this.api.i18n.t('tools.breadcrumb.loading'),
      href: this.config.href,
      open: (pageId, ctx) => this.config.open?.(pageId, ctx),
      onClose: () => {
        button.setAttribute('aria-expanded', 'false');
        document.removeEventListener('pointerdown', this.onOutsidePointer, true);
        if (this.menu === menu) {
          this.menu = null;
        }
      },
    });

    this.menu = menu;
    button.setAttribute('aria-expanded', 'true');
    menu.show({ focus: true });
    document.addEventListener('pointerdown', this.onOutsidePointer, true);
  }

  private closeMenu(): void {
    this.menu?.close();
    this.menu = null;
  }

  private readonly onOutsidePointer = (event: Event): void => {
    const target = event.target instanceof Node ? event.target : null;
    const more = this.root?.querySelector('[data-blok-crumb-more]') ?? null;

    if (this.menu?.contains(target) === true || (target !== null && more?.contains(target) === true)) {
      return;
    }
    this.closeMenu();
  };
}
