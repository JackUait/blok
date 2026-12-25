import { Breadcrumbs as BreadcrumbsRuntime } from '@bloklabs/core';
import type { PageSearchResult } from '@/types/tools/page';
import { hookNames, livePages } from './live-pages';
import { sameConfig } from './live-tool-config';
import { snapshot, toPlain } from './plain';
import type { Accessor } from './runtime-contract';
import { solid } from './solid-runtime';
import type { BreadcrumbsProps } from './types';

type Source = BreadcrumbsProps['trail'];

interface TrailRead {
  source: Source;
  /** What the bar gets: a copy, so a trail edited in place differs. Undefined for a function. */
  pages: PageSearchResult[] | undefined;
}

const OWN_KEYS = ['trail', 'pages', 'navigator', 'label', 'look', 'messages', 'nonce', 'children', 'ref'] as const;

/**
 * Only the fields of a page. A host may hang its whole page tree on it, and
 * pages that name each other never end. A page may also be a class with getters.
 */
const copyPage = ({
  pageId,
  title,
  icon,
  access,
  path,
  status,
  hasChildren,
  views,
}: PageSearchResult): PageSearchResult =>
  snapshot({ pageId, title, icon, access, path, status, hasChildren, views });

const isSameTrail = (a: TrailRead, b: TrailRead): boolean =>
  // By reference too: a new array may come with new links for the same pages.
  a.source === b.source && sameConfig(a.pages, b.pages);

/** The last value while a new one says the same. */
const stable = <T>(read: () => T): Accessor<T> => {
  const last: { value?: T } = {};

  return solid.memo(() => {
    const next = read();

    if (last.value === undefined || !sameConfig(last.value, next)) {
      last.value = next;
    }

    return last.value;
  });
};

/** A breadcrumb bar in a div of your own. */
export const Breadcrumbs = (props: BreadcrumbsProps): unknown => {
  const box: { element?: HTMLDivElement } = {};
  const state: { bar: BreadcrumbsRuntime | null; options: unknown; drawn: TrailRead | null } = {
    bar: null,
    options: null,
    drawn: null,
  };
  const messages = solid.memo(() => snapshot(toPlain(props.messages)));
  // The bar takes these only when it is built. By content: a parent that spreads
  // its props tells about every prop when one changes.
  const options = stable(() => ({
    readsTrail: typeof props.trail === 'function',
    // The bar checks which hooks exist only when it is built.
    hooks: hookNames(props.pages),
    navigator: props.navigator,
    label: props.label,
    look: props.look,
    nonce: props.nonce,
    messages: messages(),
  }));
  const trail = solid.memo((): TrailRead => {
    const source = props.trail;

    return { source, pages: typeof source === 'function' ? undefined : source.map(copyPage) };
  });

  const view = solid.div(solid.omit(props, OWN_KEYS), (element) => {
    box.element = element;
    solid.giveRef(
      solid.untrack(() => props.ref),
      element
    );
  });

  const destroy = (): void => {
    state.bar?.destroy();
    state.bar = null;
  };

  const build = (holder: HTMLDivElement, next: TrailRead): void => {
    const { readsTrail: _reads, hooks: _hooks, ...given } = solid.untrack(options);

    destroy();
    state.bar = new BreadcrumbsRuntime({
      ...given,
      holder,
      // The bar keeps this function, so it reads the latest prop.
      trail: next.pages ?? (() => solid.untrack(() => (typeof props.trail === 'function' ? props.trail() : props.trail))),
      pages: livePages(() => solid.untrack(() => props.pages)),
    });
  };

  const show = (next: { options: unknown; trail: TrailRead }): void => {
    const { bar, options: built, drawn } = state;

    if (box.element === undefined || (bar !== null && next.options === built && drawn !== null && isSameTrail(next.trail, drawn))) {
      return;
    }
    state.options = next.options;
    state.drawn = next.trail;

    if (bar === null || next.options !== built) {
      build(box.element, next.trail);
    } else if (next.trail.pages === undefined) {
      void bar.refresh();
    } else {
      bar.setTrail(next.trail.pages);
    }
  };

  // One effect: Solid does not promise the order of two.
  solid.effect(
    () => ({ options: options(), trail: trail() }),
    (next) => {
      // An error that leaves an effect stops every root of Solid 2 on the page.
      try {
        show(next);
      } catch (error) {
        reportError(error);
      }
    }
  );
  solid.effect(
    () => undefined,
    () => destroy
  );

  return view;
};
