import { useEffect, useLayoutEffect, useRef, forwardRef } from 'react';
import { Breadcrumbs as BreadcrumbsRuntime } from '@bloklabs/core';
import { useMergedRef } from './use-merged-ref';
import type { BreadcrumbTrail, BreadcrumbsOptions } from '@/types';
import type { BreadcrumbsProps } from './types';

type PageHooks = NonNullable<BreadcrumbsOptions['pages']>;
type TrailSource = BreadcrumbsOptions['trail'];

// React 18 warns on a server useLayoutEffect. Neither effect runs on the server.
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Hooks that call the latest render's `pages`, so an inline object does not
 * recreate the bar. The bar checks which hooks exist only when built, so the
 * component recreates it when that set changes.
 */
const livePages = (read: () => PageHooks | undefined): PageHooks | undefined => {
  const pages = read();

  if (pages === undefined) {
    return undefined;
  }

  return {
    ...(pages.children === undefined ? {} : { children: async (id) => (await read()?.children?.(id)) ?? [] }),
    ...(pages.href === undefined ? {} : { href: (id) => read()?.href?.(id) ?? '' }),
    ...(pages.open === undefined ? {} : { open: (id, ctx) => read()?.open?.(id, ctx) }),
    ...(pages.subscribe === undefined ? {} : { subscribe: (id, onChange) => read()?.subscribe?.(id, onChange) }),
  };
};

const readTrail = (source: TrailSource): BreadcrumbTrail | Promise<BreadcrumbTrail> =>
  typeof source === 'function' ? source() : source;

/**
 * What the pages of a trail say now, so one edited in place differs. Only the
 * fields of a page: a host may hang its whole page tree on it.
 */
const trailContent = (source: TrailSource): string =>
  typeof source === 'function'
    ? ''
    : JSON.stringify(source.map(({ pageId, title, icon, access, path, status, hasChildren, views }) =>
      [pageId, title, icon, access, path, status, hasChildren, views]));

const hookNames = (pages: PageHooks | undefined): string =>
  (['children', 'href', 'open', 'subscribe'] as const).filter((name) => pages?.[name] !== undefined).join(',');

/**
 * Notion's breadcrumb bar in a div of your own: the vanilla `Breadcrumbs`
 * from `@bloklabs/core`, kept in step with the props.
 * A changed `trail` array is drawn in place, also one edited in place. A new
 * `trail` function is read again, so keep its identity stable (`useCallback`)
 * unless the trail really changed.
 * A change to `look`, `navigator`, `label`, `messages` or `nonce` rebuilds the bar.
 */
export const Breadcrumbs = forwardRef<HTMLDivElement, BreadcrumbsProps>(
  function Breadcrumbs({ trail, pages, navigator, label, look, messages, nonce, ...divProps }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const instanceRef = useRef<BreadcrumbsRuntime | null>(null);
    const latest = useRef<{ trail: TrailSource; pages: PageHooks | undefined }>({ trail, pages });
    // The trail on screen: an unchanged one is not drawn again.
    const drawnTrail = useRef<{ source: TrailSource; content: string } | null>(null);
    const trailIsFunction = typeof trail === 'function';
    const pageHooks = hookNames(pages);

    const setRefs = useMergedRef(containerRef, ref);

    // Declared first: the effects below read it.
    useIsomorphicLayoutEffect(() => {
      latest.current = { trail, pages };
    });

    useIsomorphicLayoutEffect(() => {
      const holder = containerRef.current;

      if (holder === null) {
        return;
      }
      const source = latest.current.trail;
      const instance = new BreadcrumbsRuntime({
        holder,
        // The bar keeps the function it was built with; this one reads the latest.
        trail: typeof source === 'function' ? () => readTrail(latest.current.trail) : source,
        pages: livePages(() => latest.current.pages),
        navigator,
        label,
        look,
        messages,
        nonce,
      });

      instanceRef.current = instance;
      drawnTrail.current = { source, content: trailContent(source) };

      return (): void => {
        instance.destroy();
        instanceRef.current = null;
      };
    }, [trailIsFunction, pageHooks, navigator, label, look, messages, nonce]);

    useIsomorphicLayoutEffect(() => {
      const instance = instanceRef.current;

      if (instance === null) {
        return;
      }
      const content = trailContent(trail);

      if (drawnTrail.current?.source === trail && drawnTrail.current.content === content) {
        return;
      }
      drawnTrail.current = { source: trail, content };
      if (typeof trail === 'function') {
        void instance.refresh();
      } else {
        instance.setTrail(trail);
      }
    });

    // Children are dropped: the div belongs to Blok.
    const { children: _children, ...rest } = divProps as typeof divProps & { children?: unknown };

    return <div ref={setRefs} {...rest} />;
  }
);
