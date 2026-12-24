import { cloneVNode, defineComponent, h, isVNode, render, type Component, type VNode } from 'vue';
import type { ToolboxConfig, ToolboxConfigEntry } from '@/types/tools';
import type { BlockPortalRegistry } from './block-portal-registry';

/** Something Vue draws: `h(Icon, { size: 16 })`, or a component without props. */
export type VueToolboxContent = VNode | Component;

/** A toolbox entry whose `icon` and `title` may be drawn by Vue. */
export type VueToolboxConfigEntry = Omit<ToolboxConfigEntry, 'icon' | 'title'> & {
  /** Markup, or something Vue draws. Vue draws it once, as markup. */
  icon?: string | VueToolboxContent;
  /**
   * Text that core translates, or something Vue draws. A component stays live,
   * so it can follow your own i18n. Set `titleKey` with it, for search. Needs
   * `useBlok` or `<BlokEditor>`.
   */
  title?: string | VueToolboxContent;
};

export type VueToolboxConfig = VueToolboxConfigEntry | VueToolboxConfigEntry[];

const isVueContent = (value: unknown): value is VueToolboxContent =>
  typeof value === 'function' || (typeof value === 'object' && value !== null);

// A vnode can be mounted once, so each use gets a copy.
const draw = (content: VueToolboxContent): VNode => (isVNode(content) ? cloneVNode(content) : h(content));

/** Null on the server, where there is no element to draw in. */
const renderToMarkup = (content: VueToolboxContent): string | null => {
  if (typeof document === 'undefined') {
    return null;
  }

  const target = document.createElement('div');

  render(draw(content), target);

  const markup = target.innerHTML;

  render(null, target);

  return markup;
};

/** The entry core can use, without a Vue title. `complete` is false when the icon is missing. */
const toCoreEntry = (source: VueToolboxConfigEntry): { entry: ToolboxConfigEntry; complete: boolean } => {
  const { icon, title, ...rest } = source;
  const markup = isVueContent(icon) ? renderToMarkup(icon) : icon;

  return {
    entry: {
      ...rest,
      ...(typeof title === 'string' ? { title } : {}),
      ...(typeof markup === 'string' ? { icon: markup } : {}),
    },
    complete: markup !== null,
  };
};

const entriesOf = (toolbox: VueToolboxConfig): VueToolboxConfigEntry[] =>
  Array.isArray(toolbox) ? toolbox : [toolbox];

/** Reads a tool's toolbox. Each Vue icon is drawn once. */
export const createToolboxReader = (toolbox: VueToolboxConfig | undefined): (() => ToolboxConfig | undefined) => {
  const cache: { value: ToolboxConfig | undefined } = { value: undefined };

  return () => {
    if (toolbox === undefined || cache.value !== undefined) {
      return cache.value;
    }

    const converted = entriesOf(toolbox).map(toCoreEntry);
    const entries = converted.map(({ entry }) => entry);
    const value = Array.isArray(toolbox) ? entries : entries[0];

    if (converted.every(({ complete }) => complete)) {
      cache.value = value;
    }

    return value;
  };
};

/**
 * A toolbox for one editor, where each Vue title is live in an element of its own.
 * @returns undefined when no title needs Vue
 */
export const buildPortalToolbox = (
  toolbox: VueToolboxConfig | undefined,
  registry: BlockPortalRegistry,
  toolName: string
): ToolboxConfig | undefined => {
  if (toolbox === undefined || !entriesOf(toolbox).some(({ title }) => isVueContent(title))) {
    return undefined;
  }

  const entries = entriesOf(toolbox).map((source, index): ToolboxConfigEntry => {
    const { entry } = toCoreEntry(source);
    const { title } = source;

    if (!isVueContent(title)) {
      return entry;
    }

    const hostEl = document.createElement('span');

    hostEl.setAttribute('data-blok-mutation-free', 'true');
    registry.register(`toolbox-title:${toolName}:${index}`, {
      hostEl,
      component: defineComponent({
        name: `VueToolboxTitle(${toolName})`,
        setup: () => () => draw(title),
      }),
      props: {},
    });

    return { ...entry, titleEl: hostEl };
  });

  // Core merges one entry over the tool's own entry, but an array replaces it.
  return Array.isArray(toolbox) ? entries : entries[0];
};
