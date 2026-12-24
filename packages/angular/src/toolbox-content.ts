import { TemplateRef } from '@angular/core';

import type { ToolboxConfig, ToolboxConfigEntry } from '@/types/tools';

import type { BlockPortalRegistry, PortalContent } from './block-portal-registry';

/** A toolbox entry. `icon` and `title` may be components or templates. */
export type AngularToolboxConfigEntry = Omit<ToolboxConfigEntry, 'icon' | 'title'> & {
  /** Markup, or a component or template without inputs. It is drawn once, as markup. */
  icon?: string | PortalContent;
  /**
   * Text that core translates, or a component or template that stays live, so it
   * can follow your own i18n. Set `titleKey` with it, for search. Needs
   * `<blok-editor>` or `[blokContent]`.
   */
  title?: string | PortalContent;
};

export type AngularToolboxConfig = AngularToolboxConfigEntry | AngularToolboxConfigEntry[];

const isPortalContent = (value: unknown): value is PortalContent =>
  typeof value === 'function' || value instanceof TemplateRef;

/** The toolbox of one `createAngularBlock` class. */
export class ToolboxContent {
  /** Component icons as markup, by entry index. Drawn once for the class. */
  private readonly icons = new Map<number, string>();

  /** @param source - the toolbox as authored */
  public constructor(private readonly source: AngularToolboxConfig | undefined) {}

  /** What core can read off the class. A component title is left out: core would print it. */
  public read(): ToolboxConfig | undefined {
    return this.convert((entry, index) => this.toCoreEntry(entry, index));
  }

  /**
   * Draws the icons, and mounts the titles into elements of one editor.
   * @param registry - the registry of that editor
   * @param toolName - the name the tool is registered under
   * @returns undefined when no title is a component or a template
   */
  public prepare(registry: BlockPortalRegistry, toolName: string): ToolboxConfig | undefined {
    const entries = this.entries();

    entries.forEach(({ icon }, index) => {
      const markup = isPortalContent(icon) && !this.icons.has(index) ? registry.renderMarkup(icon) : null;

      if (markup !== null) {
        this.icons.set(index, markup);
      }
    });

    if (!entries.some(({ title }) => isPortalContent(title))) {
      return undefined;
    }

    return this.convert((entry, index) => {
      const coreEntry = this.toCoreEntry(entry, index);

      if (!isPortalContent(entry.title)) {
        return coreEntry;
      }

      const titleEl = document.createElement('span');

      titleEl.setAttribute('data-blok-mutation-free', 'true');
      registry.register(`toolbox-title:${toolName}:${index}`, { hostEl: titleEl, component: entry.title });

      return { ...coreEntry, titleEl };
    });
  }

  private entries(): AngularToolboxConfigEntry[] {
    if (this.source === undefined) {
      return [];
    }

    return Array.isArray(this.source) ? this.source : [this.source];
  }

  /** Keeps the authored shape: core merges a single entry over the tool's own, and a list replaces it. */
  private convert(
    toEntry: (entry: AngularToolboxConfigEntry, index: number) => ToolboxConfigEntry
  ): ToolboxConfig | undefined {
    const entries = this.entries().map(toEntry);

    return Array.isArray(this.source) ? entries : entries[0];
  }

  private toCoreEntry({ icon, title, ...rest }: AngularToolboxConfigEntry, index: number): ToolboxConfigEntry {
    const markup = typeof icon === 'string' ? icon : this.icons.get(index);

    return {
      ...rest,
      ...(typeof title === 'string' ? { title } : {}),
      ...(markup === undefined ? {} : { icon: markup }),
    };
  }
}
