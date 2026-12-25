import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  PLATFORM_ID,
  inject,
  type DoCheck,
  type OnChanges,
  type OnDestroy,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Breadcrumbs } from '@bloklabs/core';
import type { BreadcrumbTrail, BreadcrumbsOptions } from '@bloklabs/core';
import { deepEqual } from '@bloklabs/core/adapters';

type PageHooks = NonNullable<BreadcrumbsOptions['pages']>;
type TrailSource = BreadcrumbsOptions['trail'];

const readTrail = (source: TrailSource): BreadcrumbTrail | Promise<BreadcrumbTrail> =>
  typeof source === 'function' ? source() : source;

/** What the bar draws of each page. Only these fields: a host's page can point back at its parent. */
const shownOf = (trail: BreadcrumbTrail): unknown[] =>
  trail.map(({ pageId, title, icon }) => [pageId, title, icon?.type, icon?.type === 'image' ? icon.url : icon?.value]);

const hookNames = (pages: PageHooks | undefined): string =>
  (['children', 'href', 'open', 'subscribe'] as const).filter((name) => pages?.[name] !== undefined).join(',');

/**
 * Notion's breadcrumb bar in this element: the core `Breadcrumbs`, kept in
 * step with the inputs. A new `trail` array is drawn in place, and so is an
 * edit of the id, title or icon of a page in the same array. A new `trail`
 * function is read again. `pages` hooks are read live. A change to `look`,
 * `navigator`, `label`, `messages` or `nonce` rebuilds the bar.
 * Projected content is not rendered. Nothing is drawn on the server.
 *
 * ```html
 * <blok-breadcrumbs [trail]="trail" [pages]="pages" label="Workspace"></blok-breadcrumbs>
 * ```
 */
@Component({
  selector: 'blok-breadcrumbs',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
})
export class BreadcrumbsComponent implements OnChanges, DoCheck, OnDestroy {
  private readonly host: HTMLElement = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private instance: Breadcrumbs | null = null;
  // The trail the bar shows now, and a copy of what it drew, so an array edited in place still differs.
  private drawn: { trail: TrailSource; shown: unknown[] } = { trail: [], shown: [] };
  // The inputs the bar was built with; a change to any of them rebuilds it.
  private builtWith: readonly unknown[] = [];

  @Input({ required: true }) trail: TrailSource = [];
  @Input() pages: PageHooks | undefined;
  @Input() navigator: boolean | undefined;
  @Input() label: string | undefined;
  @Input() look: BreadcrumbsOptions['look'];
  @Input() messages: BreadcrumbsOptions['messages'];
  @Input() nonce: string | undefined;

  ngOnChanges(): void {
    if (!this.isBrowser) {
      return;
    }
    const buildKey = this.buildKey();

    if (this.instance === null || buildKey.some((value, index) => value !== this.builtWith[index])) {
      this.build(buildKey);
    }
  }

  // Angular calls ngOnChanges only for a new array, and this on every check.
  ngDoCheck(): void {
    const { instance, trail } = this;

    if (instance === null) {
      return;
    }
    const isNew = trail !== this.drawn.trail;

    if (typeof trail === 'function') {
      if (isNew) {
        this.drawn = { trail, shown: [] };
        void instance.refresh();
      }

      return;
    }
    const shown = shownOf(trail);

    // A new array with the same pages is drawn too: the links of `pages.href` can differ.
    if (isNew || !deepEqual(shown, this.drawn.shown)) {
      this.drawn = { trail, shown };
      instance.setTrail(trail);
    }
  }

  ngOnDestroy(): void {
    this.instance?.destroy();
    this.instance = null;
  }

  private buildKey(): unknown[] {
    return [typeof this.trail === 'function', hookNames(this.pages), this.navigator, this.label, this.look, this.messages, this.nonce];
  }

  private build(buildKey: unknown[]): void {
    this.instance?.destroy();
    const source = this.trail;

    this.instance = new Breadcrumbs({
      holder: this.host,
      // The bar keeps the function it was built with; this one reads the latest.
      trail: typeof source === 'function' ? () => readTrail(this.trail) : source,
      pages: this.livePages(),
      navigator: this.navigator,
      label: this.label,
      look: this.look,
      messages: this.messages,
      nonce: this.nonce,
    });
    this.drawn = { trail: source, shown: typeof source === 'function' ? [] : shownOf(source) };
    this.builtWith = buildKey;
  }

  /**
   * Hooks that call the latest `pages` input, so a new object does not
   * rebuild the bar. The bar checks which hooks exist only when built, so a
   * change to that set rebuilds it.
   */
  private livePages(): PageHooks | undefined {
    const pages = this.pages;

    if (pages === undefined) {
      return undefined;
    }

    return {
      ...(pages.children === undefined ? {} : { children: async (id) => (await this.pages?.children?.(id)) ?? [] }),
      ...(pages.href === undefined ? {} : { href: (id) => this.pages?.href?.(id) ?? '' }),
      ...(pages.open === undefined ? {} : { open: (id, ctx) => this.pages?.open?.(id, ctx) }),
      ...(pages.subscribe === undefined ? {} : { subscribe: (id, onChange) => this.pages?.subscribe?.(id, onChange) }),
    };
  }
}
