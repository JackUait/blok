import { defineComponent, h, onBeforeUnmount, onMounted, ref, toRaw, watch, type PropType } from 'vue';
import { Breadcrumbs as BreadcrumbsRuntime } from '@bloklabs/core';
import { deepEqual } from '@bloklabs/core/adapters';
import { takeSnapshot } from './snapshot';
import type { BreadcrumbTrail, BreadcrumbsOptions } from '@/types';
import type { I18nDictionary } from '@/types/configs/i18n-dictionary';

type PageHooks = NonNullable<BreadcrumbsOptions['pages']>;
type TrailSource = BreadcrumbsOptions['trail'];

const readTrail = (source: TrailSource): BreadcrumbTrail | Promise<BreadcrumbTrail> =>
  typeof source === 'function' ? source() : source;

/**
 * Hooks that call the latest `pages` prop, so a new object does not rebuild
 * the bar. The bar checks which hooks exist only when built, so the
 * component rebuilds it when that set changes.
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

const hookNames = (pages: PageHooks | undefined): string =>
  (['children', 'href', 'open', 'subscribe'] as const).filter((name) => pages?.[name] !== undefined).join(',');

/**
 * Notion's breadcrumb bar in a `<div>` of your own: the core `Breadcrumbs`,
 * kept in step with the props. A new or edited `trail` array is drawn in place; a new
 * `trail` function is read again. `pages` hooks are read live. A change to
 * `look`, `navigator`, `label`, `messages` or `nonce` rebuilds the bar.
 * Slot content is not rendered.
 */
export const Breadcrumbs = defineComponent({
  name: 'Breadcrumbs',
  props: {
    trail: {
      type: [Array, Function] as PropType<TrailSource>,
      required: true,
    },
    pages: {
      type: Object as PropType<PageHooks>,
      default: undefined,
    },
    // `undefined` keeps the core default; without it Vue casts a missing Boolean to false.
    navigator: {
      type: Boolean,
      default: undefined,
    },
    label: {
      type: String,
      default: undefined,
    },
    look: {
      type: String as PropType<BreadcrumbsOptions['look']>,
      default: undefined,
    },
    messages: {
      type: Object as PropType<I18nDictionary>,
      default: undefined,
    },
    nonce: {
      type: String,
      default: undefined,
    },
  },
  setup(props) {
    const container = ref<HTMLDivElement | null>(null);
    const rawPages = (): PageHooks | undefined => (props.pages === undefined ? undefined : toRaw(props.pages));
    // `drawn` is a copy of the trail on screen, so an array edited in place still differs.
    const state: { instance: BreadcrumbsRuntime | null; drawn: TrailSource | null } = { instance: null, drawn: null };

    const destroy = (): void => {
      state.instance?.destroy();
      state.instance = null;
    };

    const build = (): void => {
      destroy();
      const holder = container.value;

      if (holder === null) {
        return;
      }
      const source = takeSnapshot(props.trail);

      state.instance = new BreadcrumbsRuntime({
        holder,
        // The bar keeps the function it was built with; this one reads the latest.
        trail: typeof source === 'function' ? () => readTrail(toRaw(props.trail)) : source,
        pages: livePages(rawPages),
        navigator: props.navigator,
        label: props.label,
        look: props.look,
        messages: props.messages === undefined ? undefined : toRaw(props.messages),
        nonce: props.nonce,
      });
      state.drawn = source;
    };

    onMounted(build);

    watch(
      [
        () => typeof props.trail === 'function',
        () => hookNames(props.pages),
        () => props.navigator,
        () => props.label,
        () => props.look,
        () => props.messages,
        () => props.nonce,
      ],
      build
    );

    watch(
      () => props.trail,
      (next) => {
        const trail = takeSnapshot(next);

        if (state.instance === null || deepEqual(trail, state.drawn)) {
          return;
        }
        state.drawn = trail;
        if (typeof trail === 'function') {
          void state.instance.refresh();
        } else {
          state.instance.setTrail(trail);
        }
      },
      { deep: true }
    );

    onBeforeUnmount(destroy);

    return () => h('div', { ref: container });
  },
});
