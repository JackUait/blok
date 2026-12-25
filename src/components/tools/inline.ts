import { BaseToolAdapter } from './base';

import type { InlineTool as IInlineTool, InlineToolConstructable } from '@/types';
import type { InlineToolAdapter as InlineToolAdapterInterface } from '@/types/tools/adapters/inline-tool-adapter';
import { ToolType } from '@/types/tools/adapters/tool-type';

/**
 * InlineTool object to work with Inline Tools constructables
 */
export class InlineToolAdapter extends BaseToolAdapter<ToolType.Inline, IInlineTool, InlineToolConstructable> implements InlineToolAdapterInterface {
  /**
   * Tool type — Inline
   */
  public type: ToolType.Inline = ToolType.Inline;

  /**
   * Returns list of required methods that are missing on the inline tool prototype
   * @param requiredMethods - method names that must be implemented
   */
  public getMissingMethods(requiredMethods: string[]): string[] {
    const constructable = this.constructable as InlineToolConstructable | undefined;
    const prototype = constructable?.prototype as Record<string, unknown> | undefined;

    if (!prototype) {
      return [ ...requiredMethods ];
    }

    return requiredMethods.filter((methodName) => typeof prototype[methodName] !== 'function');
  }

  /**
   * Constructs new InlineTool instance from constructable
   */
  public create(): IInlineTool {
    return new this.constructable({
      api: this.api,
      config: this.settings,
    });
  }

  /**
   * Allows inline tool to be available in read-only mode
   * Can be used, for example, by comments tool
   */
  public get isReadOnlySupported(): boolean {
    const constructable = this.constructable as InlineToolConstructable | undefined;

    return constructable?.isReadOnlySupported ?? false;
  }

  /**
   * Returns title of the tool
   */
  public get title(): string {
    const constructable = this.constructable;

    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Backward compatibility: title is deprecated but still needs to be supported
    return constructable['title'] || '';
  }

  /**
   * Returns the translation key for the tool title
   */
  public get titleKey(): string | undefined {
    const constructable = this.constructable;

    return constructable['titleKey'];
  }

  /**
   * Whether the tool's keyboard shortcut may open its menu at a collapsed caret
   * (nothing selected). True for caret-insert tools like Equation; false for
   * selection-wrapping tools like Link and Marker.
   */
  public get allowCaretShortcut(): boolean {
    const constructable = this.constructable as InlineToolConstructable | undefined;

    return constructable?.allowCaretShortcut ?? false;
  }

  /**
   * Whether the tool does nothing without selected text (Marker, Clear
   * formatting), so its shortcut is left to the page at a plain caret.
   */
  public get needsSelection(): boolean {
    const constructable = this.constructable as (InlineToolConstructable & { needsSelection?: boolean }) | undefined;

    return constructable?.needsSelection ?? false;
  }

  /**
   * Whether the tool's toolbar button closes the toolbar and opens only the
   * tool's menu, as its shortcut does.
   */
  public get replacesToolbar(): boolean {
    const constructable = this.constructable as InlineToolConstructable | undefined;

    return constructable?.replacesToolbar ?? false;
  }

  /**
   * Whether the tool's own menu hangs from the selected text on a stem.
   */
  public get tetheredMenu(): boolean {
    const constructable = this.constructable as InlineToolConstructable | undefined;

    return constructable?.tetheredMenu ?? false;
  }

  /**
   * Whether, at a collapsed caret, the tool's keyboard shortcut should defer to
   * the browser's own native handling instead of being intercepted. True for
   * format tools with a native browser equivalent (Bold, Italic): the browser
   * applies its pending inline-format to the next typed characters, which is the
   * only race-free, cross-engine way to get "toggle then type" behaviour (WebKit
   * ignores scripted execCommand). When true the shortcut manager does NOT
   * preventDefault and does NOT invoke the tool at a collapsed caret.
   */
  public get nativeCaretShortcut(): boolean {
    const constructable = this.constructable as InlineToolConstructable | undefined;

    return constructable?.nativeCaretShortcut ?? false;
  }

  /**
   * The tool's DOM hydration hook, when it declares one — see
   * `InlineToolConstructable.hydrate`. Bound to the constructable so callers
   * can invoke it without re-deriving the class.
   */
  public get hydrate(): ((root: HTMLElement) => void | Promise<void>) | undefined {
    const constructable = this.constructable as InlineToolConstructable | undefined;

    return typeof constructable?.hydrate === 'function'
      ? constructable.hydrate.bind(constructable)
      : undefined;
  }
}
