import type { BreadcrumbsOptions } from '@/types';

type PageHooks = NonNullable<BreadcrumbsOptions['pages']>;

/** The names of the hooks that are set, as one string to compare. */
export const hookNames = (pages: PageHooks | undefined): string =>
  (['children', 'href', 'open', 'subscribe'] as const).filter((name) => pages?.[name] !== undefined).join(',');

/** Hooks that call the current `pages`, so a new object does not rebuild the bar. */
export const livePages = (read: () => PageHooks | undefined): PageHooks | undefined => {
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
