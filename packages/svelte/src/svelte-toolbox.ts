import { mount, unmount, untrack, type Component } from 'svelte';
import type { ToolboxConfig, ToolboxConfigEntry } from '@/types';
import { BlockEntry, type BlockPortalRegistry } from './block-portal-registry.svelte.js';
import type { SvelteToolboxConfig, SvelteToolboxConfigEntry } from './block-types.js';

const isComponent = (value: unknown): value is Component => typeof value === 'function';

/** Core puts an icon in as markup. Null on the server, where nothing can be mounted. */
const renderToMarkup = (component: Component): string | null => {
  if (typeof document === 'undefined') {
    return null;
  }

  const target = document.createElement('div');
  // Untracked: core reads the toolbox from inside a host's effect too.
  const app = untrack(() => mount(component, { target }));
  const markup = target.innerHTML.replaceAll('<!---->', '');

  void unmount(app);

  return markup;
};

/** The entry core can use, without a component title. `complete` is false when the icon is missing. */
const toCoreEntry = (entry: SvelteToolboxConfigEntry): { entry: ToolboxConfigEntry; complete: boolean } => {
  const { icon, title, ...rest } = entry;
  const markup = isComponent(icon) ? renderToMarkup(icon) : icon;

  return {
    entry: {
      ...rest,
      ...(typeof title === 'string' ? { title } : {}),
      ...(typeof markup === 'string' ? { icon: markup } : {}),
    },
    complete: markup !== null,
  };
};

const entriesOf = (toolbox: SvelteToolboxConfig): SvelteToolboxConfigEntry[] =>
  Array.isArray(toolbox) ? toolbox : [toolbox];

/** Reads a tool's toolbox. Each component icon is drawn once. */
export const createToolboxReader = (toolbox: SvelteToolboxConfig | undefined): (() => ToolboxConfig | undefined) => {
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
 * A toolbox for one editor, where each component title is live in an element of its own.
 * @returns undefined when no title is a component
 */
export const buildPortalToolbox = (
  toolbox: SvelteToolboxConfig | undefined,
  registry: BlockPortalRegistry,
  toolName: string
): ToolboxConfig | undefined => {
  if (toolbox === undefined || !entriesOf(toolbox).some(({ title }) => isComponent(title))) {
    return undefined;
  }

  const entries = entriesOf(toolbox).map((source, index): ToolboxConfigEntry => {
    const { entry } = toCoreEntry(source);
    const { title } = source;

    if (!isComponent(title)) {
      return entry;
    }
    const hostEl = document.createElement('span');

    hostEl.setAttribute('data-blok-mutation-free', 'true');
    registry.register(`toolbox-title:${toolName}:${index}`, new BlockEntry({ hostEl, component: title, props: {} }));

    return { ...entry, titleEl: hostEl };
  });

  // Core merges a single entry over the tool's own one, and an array replaces it.
  return Array.isArray(toolbox) ? entries : entries[0];
};
