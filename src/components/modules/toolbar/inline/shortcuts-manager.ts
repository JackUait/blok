import type { InlineTool as IInlineTool } from '../../../../../types';
import type { BlokModules } from '../../../../types-internal/blok-modules';
import { CommonInternalSettings } from '../../../tools/base';
import { DATA_ATTR, createSelector } from '../../../constants';
import { Dom } from '../../../dom';
import { Shortcuts } from '../../../utils/shortcuts';
import { isInsidePlainTextField } from '../../../inline-tools/services/inline-tool-event-manager';
import { isInsideKeyboardOwner } from '../../blockEvents/utils/keyboard';

/**
 * InlineShortcutManager manages keyboard shortcuts for inline tools.
 *
 * Responsibilities:
 * - Register shortcuts for inline tools
 * - Track registered shortcuts to prevent conflicts
 * - Retry registration when tools are not yet loaded
 * - Clean up shortcuts on destroy
 */
export class InlineShortcutManager {
  /**
   * Getter function to access Blok modules dynamically
   */
  private getBlok: () => BlokModules;

  /**
   * Callback invoked when a shortcut is pressed
   */
  private onShortcutPressed: (toolName: string) => Promise<void>;

  /**
   * Tells whether the inline toolbar is open. The toolbar owns this manager,
   * and its modules do not include the toolbar itself.
   */
  private isToolbarOpened: () => boolean;

  /**
   * Tells whether a tool can do nothing at a plain caret
   */
  private needsSelection: (toolName: string) => boolean;

  /**
   * Map of tool name to shortcut string for registered shortcuts
   */
  private registeredShortcuts: Map<string, string> = new Map();

  /**
   * Tracks whether shortcuts have been successfully registered
   */
  private shortcutsRegistered = false;

  /**
   * Prevents duplicate shortcut registration retries
   */
  private shortcutRegistrationScheduled = false;

  /** The pending retry, so destroy() can stop it */
  private retryTimer: number | null = null;

  /** Set when the start failed: the tools never load after that, so waiting is over. */
  private retriesStopped = false;

  constructor(
    getBlok: () => BlokModules,
    onShortcutPressed: (toolName: string) => Promise<void>,
    isToolbarOpened: () => boolean,
    needsSelection: (toolName: string) => boolean
  ) {
    this.getBlok = getBlok;
    this.isToolbarOpened = isToolbarOpened;
    this.needsSelection = needsSelection;
    this.onShortcutPressed = onShortcutPressed;
  }

  /**
   * Try to register shortcuts (with retry scheduling)
   */
  public tryRegisterShortcuts(): void {
    if (this.shortcutsRegistered) {
      return;
    }

    const { Tools } = this.getBlok();

    if (Tools === undefined) {
      this.scheduleShortcutRegistration();

      return;
    }

    const shortcutsWereRegistered = this.registerInitialShortcuts();

    if (shortcutsWereRegistered) {
      this.shortcutsRegistered = true;
    }
  }

  /**
   * Get shortcut for a specific tool
   */
  public getShortcut(toolName: string): string | undefined {
    const { Tools } = this.getBlok();

    const tool = Tools.inlineTools.get(toolName);
    const internalTools = Tools.internal.inlineTools;

    if (Array.from(internalTools.keys()).includes(toolName)) {
      return this.inlineTools[toolName]?.[CommonInternalSettings.Shortcut];
    }

    return tool?.shortcut;
  }

  /**
   * Check if a specific shortcut is registered for a tool
   */
  public hasShortcut(toolName: string): boolean {
    return this.registeredShortcuts.has(toolName);
  }

  /**
   * Let a try that is already queued run, and queue no more
   */
  public stopRetries(): void {
    this.retriesStopped = true;
  }

  /**
   * Clean up shortcuts
   */
  public destroy(): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
      this.shortcutRegistrationScheduled = false;
    }

    for (const [, shortcut] of this.registeredShortcuts.entries()) {
      Shortcuts.remove(document, shortcut);
    }

    this.registeredShortcuts.clear();
    this.shortcutsRegistered = false;
  }

  /**
   * Register shortcuts for inline tools ahead of time
   */
  private registerInitialShortcuts(): boolean {
    const { Tools } = this.getBlok();
    const inlineTools = Tools?.inlineTools;

    if (!inlineTools) {
      this.scheduleShortcutRegistration();

      return false;
    }

    const toolNames = Array.from(inlineTools.keys());

    if (toolNames.length === 0) {
      this.scheduleShortcutRegistration();

      return false;
    }

    toolNames.forEach((toolName) => {
      const shortcut = this.getShortcut(toolName);

      this.tryEnableShortcut(toolName, shortcut);
    });

    return true;
  }

  /**
   * Try to enable shortcut for a tool, catching any errors silently
   */
  private tryEnableShortcut(toolName: string, shortcut: string | undefined): void {
    if (shortcut === undefined) {
      return;
    }

    try {
      this.enableShortcuts(toolName, shortcut);
    } catch (_e) {
      // Ignore errors when enabling shortcuts
    }
  }

  /**
   * Enable Tool shortcut with Blok Shortcuts Module
   */
  private enableShortcuts(toolName: string, shortcut: string): void {
    const registeredShortcut = this.registeredShortcuts.get(toolName);

    if (registeredShortcut === shortcut) {
      return;
    }

    if (this.isShortcutTakenByAnotherTool(toolName, shortcut)) {
      return;
    }

    if (registeredShortcut !== undefined) {
      Shortcuts.remove(document, registeredShortcut);
      this.registeredShortcuts.delete(toolName);
    }

    Shortcuts.add({
      name: shortcut,
      handler: (event) => {
        // A keyboard-owner subtree (the page title, a tool's own field) keeps its keys.
        const anchor = window.getSelection()?.anchorNode ?? null;
        const anchorElement = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

        if (isInsideKeyboardOwner(event.target) || isInsideKeyboardOwner(anchorElement)) {
          return;
        }
        const { BlockManager, BlockSelection, Tools } = this.getBlok();

        // Whole blocks have no text range to format: selection-format handles their mark keys.
        if (BlockSelection.anyBlockSelected) {
          return;
        }
        // Block the browser's own bold/italic too: the field would drop it on save.
        if (isInsidePlainTextField(anchorElement)) {
          event.preventDefault();

          return;
        }
        // The current block outlives the caret, so it does not prove there is text to act on.
        // An open menu holds the caret in its own field. Firefox keeps the old
        // selection when a field outside takes the focus, so the field comes first.
        const textPlace = Dom.isNativeInput(event.target) ? event.target : anchorElement;

        if (!this.isToolbarOpened() && !textPlace?.closest(createSelector(DATA_ATTR.editor))) {
          return;
        }
        const block = BlockManager.currentBlock
          ?? BlockManager.getBlockByChildNode(window.getSelection()?.anchorNode as Node);

        if (!block) {
          return;
        }

        if (block.tool.enabledInlineTools === false) {
          return;
        }

        // At a collapsed caret, format tools with a native browser equivalent
        // (Bold, Italic) defer to the browser's own pending inline-format
        // handling: do NOT preventDefault (so the keystroke reaches the
        // contenteditable) and do NOT invoke the tool. This is the only
        // race-free, cross-engine way to get "toggle bold/italic then type"
        // (WebKit ignores scripted execCommand). With a selection the tool
        // still wraps/unwraps as usual.
        const selection = window.getSelection();
        const isCollapsedCaret = !selection || selection.rangeCount === 0 || selection.getRangeAt(0).collapsed;

        if (isCollapsedCaret && (Tools.inlineTools.get(toolName)?.nativeCaretShortcut ?? false)) {
          return;
        }

        // A key that would do nothing here belongs to the page around the editor.
        if (isCollapsedCaret && !this.isToolbarOpened() && this.needsSelection(toolName)) {
          return;
        }

        event.preventDefault();

        void this.onShortcutPressed(toolName);
      },
      on: document,
    });

    this.registeredShortcuts.set(toolName, shortcut);
  }

  /**
   * Check if shortcut is already registered by another inline tool
   */
  private isShortcutTakenByAnotherTool(toolName: string, shortcut: string): boolean {
    return Array.from(this.registeredShortcuts.entries()).some(([name, registeredShortcut]) => {
      return name !== toolName && registeredShortcut === shortcut;
    });
  }

  /**
   * Schedules a retry for shortcut registration
   */
  private scheduleShortcutRegistration(): void {
    if (this.retriesStopped || this.shortcutsRegistered || this.shortcutRegistrationScheduled) {
      return;
    }

    this.shortcutRegistrationScheduled = true;

    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      this.retryTimer = window.setTimeout(() => {
        this.retryTimer = null;
        this.shortcutRegistrationScheduled = false;
        this.tryRegisterShortcuts();
      }, 0);
    } else {
      // The flag stays set during this one try, so it cannot call itself forever.
      this.tryRegisterShortcuts();
      this.shortcutRegistrationScheduled = false;
    }
  }

  /**
   * Get inline tools
   */
  private get inlineTools(): Record<string, IInlineTool> {
    const { Tools } = this.getBlok();
    const result = {} as Record<string, IInlineTool>;

    Array.from(Tools.inlineTools.entries())
      .forEach(([name, tool]) => {
        result[name] = tool.create();
      });

    return result;
  }
}
