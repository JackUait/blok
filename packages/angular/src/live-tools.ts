import { untracked } from '@angular/core';
import type { Blok } from '@bloklabs/core';

import type { ToolboxConfig, ToolboxConfigEntry } from '@/types/tools';

import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY,
  BLOK_TOOL_NAME_CONFIG_KEY,
  type BlockPortalRegistry,
} from './block-portal-registry';
import { bindLiveCallbacks, isPlainObject, sameToolConfig, toolConfigOf } from './live-tool-config';
import type { BlokAngularConfig } from './types';

type Tools = BlokAngularConfig['tools'];

/** The marks the tool factories put on their classes. */
interface AngularToolClass {
  __isBlokAngularBlock?: boolean;
  __isBlokAngularInlineTool?: boolean;
  /** Draws component icons. Returns a toolbox with live titles, or undefined when no title is a component. */
  __prepareToolbox?: (registry: BlockPortalRegistry, toolName: string) => ToolboxConfig | undefined;
}

const toolClassOf = (entry: unknown): AngularToolClass | undefined => {
  const toolClass: unknown = isPlainObject(entry) ? entry.class : entry;

  return typeof toolClass === 'function' ? (toolClass as AngularToolClass) : undefined;
};

const toolboxOf = (entry: unknown): ToolboxConfig | false | undefined =>
  isPlainObject(entry) ? (entry.toolbox as ToolboxConfig | false | undefined) : undefined;

const keepTitle = (own: ToolboxConfigEntry, portal: ToolboxConfigEntry | undefined): ToolboxConfigEntry =>
  // Core draws titleEl over titleKey, so a host's titleKey would be lost.
  own.title !== undefined || own.titleKey !== undefined || own.titleEl !== undefined || portal?.titleEl === undefined
    ? own
    : { ...own, titleEl: portal.titleEl };

/**
 * The toolbox setting for core. Core adds what the host left out from the class,
 * which has no component title, so that one is added here. Entries are matched as in core.
 * @param own - the host's setting
 * @param portal - the toolbox with component titles, if the tool has one
 */
const withPortalTitle = (
  own: ToolboxConfig | false | undefined,
  portal: ToolboxConfig | undefined
): ToolboxConfig | false | undefined => {
  const setting = own ?? portal;

  if (setting === undefined || setting === false || portal === undefined) {
    return setting;
  }

  if (Array.isArray(setting)) {
    return Array.isArray(portal) ? setting.map((entry, index) => keepTitle(entry, portal[index])) : setting;
  }

  return Array.isArray(portal) ? setting : keepTitle(setting, portal);
};

/** The `tools` of one editor: what it is built from, and what changed since. */
export class LiveTools {
  /** The map to build the editor from. The host's own map is never changed. */
  public readonly constructed: Tools;

  private readonly applied = new Map<string, { config: Record<string, unknown>; toolbox: ToolboxConfig | false | undefined }>();
  /** Toolboxes with component titles, mounted in the registry of this editor. */
  private readonly portalToolboxes = new Map<string, ToolboxConfig>();

  /**
   * @param tools - the host's `tools` when the editor is built
   * @param registry - the registry of that editor
   * @param readLatest - reads the host's current `tools`
   */
  public constructor(
    tools: Tools,
    private readonly registry: BlockPortalRegistry,
    private readonly readLatest: () => Tools
  ) {
    this.constructed = tools === undefined
      ? undefined
      : Object.fromEntries(Object.entries(tools).map(([name, entry]) => [name, this.build(name, entry)])) as Tools;
  }

  /**
   * Sends what changed to mounted blocks and to the toolbox. A tool the editor
   * was built without stays unknown to it.
   * @param editor - the live editor, or null while it starts
   * @param tools - the host's current `tools`
   */
  public sync(editor: Blok | null, tools: Tools): void {
    for (const [name, applied] of this.applied) {
      const entry: unknown = tools?.[name];

      if (entry === undefined) {
        continue;
      }

      const config = this.configOf(name, entry);

      if (!sameToolConfig(config, applied.config)) {
        applied.config = config;
        untracked(() => this.registry.setToolConfig(name, config));
      }

      const toolbox = toolboxOf(entry);

      // The entry of a tool group is not a tool of its own.
      if (editor === null || sameToolConfig(toolbox, applied.toolbox) || !editor.tools.isInstalled(name)) {
        continue;
      }
      applied.toolbox = toolbox;
      editor.tools.update(name, { toolbox: withPortalTitle(toolbox, this.portalToolboxes.get(name)) });
    }
  }

  private configOf(name: string, entry: unknown): Record<string, unknown> {
    return toolConfigOf(bindLiveCallbacks(entry, () => this.readLatest()?.[name]));
  }

  private build(name: string, entry: unknown): unknown {
    const bound = bindLiveCallbacks(entry, () => this.readLatest()?.[name]);
    const toolClass = toolClassOf(entry);
    const toolbox = toolboxOf(entry);

    this.applied.set(name, { config: toolConfigOf(bound), toolbox });

    if (toolClass?.__isBlokAngularBlock !== true && toolClass?.__isBlokAngularInlineTool !== true) {
      return bound;
    }

    const portalToolbox = toolClass.__prepareToolbox?.(this.registry, name);
    const settings = isPlainObject(bound) ? bound : { class: entry };
    const shownToolbox = withPortalTitle(toolbox, portalToolbox);

    if (portalToolbox !== undefined) {
      this.portalToolboxes.set(name, portalToolbox);
    }

    return {
      ...settings,
      ...(shownToolbox === undefined ? {} : { toolbox: shownToolbox }),
      config: {
        ...(isPlainObject(settings.config) ? settings.config : {}),
        [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: this.registry,
        [BLOK_TOOL_NAME_CONFIG_KEY]: name,
      },
    };
  }
}
