import type { ToolboxConfig, ToolboxConfigEntry } from '@/types';
import { BlockEntry, type BlockRegistry } from './block-registry';
import type { SolidToolboxConfig, SolidToolboxConfigEntry } from './block-types';
import type { Component } from './runtime-contract';
import { solid } from './solid-runtime';

const isComponent = (value: unknown): value is Component => typeof value === 'function';

/** Solid marks the places of changing parts with comments. */
const markupOf = (element: Element): string => {
  const copy = document.importNode(element, true);
  const comments = document.createTreeWalker(copy, NodeFilter.SHOW_COMMENT);
  const found: Node[] = [];

  while (comments.nextNode()) {
    found.push(comments.currentNode);
  }
  found.forEach((comment) => comment.parentNode?.removeChild(comment));

  return copy.innerHTML;
};

/**
 * Core puts an icon in as markup.
 * @returns null when nothing can be drawn now: on a server, or while the page hydrates
 */
const renderToMarkup = (component: Component): string | null => {
  if (typeof document === 'undefined') {
    return null;
  }
  const target = document.createElement('div');
  const state = { drawn: false };
  const view = (): unknown => {
    state.drawn = true;

    return solid.component(component, {});
  };
  // Untracked: core reads the toolbox from inside a host's effect too.
  const root = solid.untrack(() =>
    solid.mountRoot(null, target, view, (error) => {
      console.error('[Blok] A toolbox icon threw.', error);
    })
  );
  const markup = markupOf(target);

  root.dispose();

  return state.drawn ? markup : null;
};

/** The entry core can use, without a component title. `complete` is false when the icon is missing. */
const toCoreEntry = (entry: SolidToolboxConfigEntry): { entry: ToolboxConfigEntry; complete: boolean } => {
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

const entriesOf = (toolbox: SolidToolboxConfig): SolidToolboxConfigEntry[] =>
  Array.isArray(toolbox) ? toolbox : [toolbox];

/** Reads a tool's toolbox. Each component icon is drawn once. */
export const createToolboxReader = (toolbox: SolidToolboxConfig | undefined): (() => ToolboxConfig | undefined) => {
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
  toolbox: SolidToolboxConfig | undefined,
  registry: BlockRegistry,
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
