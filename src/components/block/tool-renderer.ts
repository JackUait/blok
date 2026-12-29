import type { BlockTool as IBlockTool , ToolConfig } from '../../../types';
import { DATA_ATTR, TEST_ID } from '../constants';
import { Dom as $ } from '../dom';
import { atBatchEnd } from '../events/ChangeBatch';
import { log } from '../utils';

import { StyleManager } from './style-manager';
import type { TunesManager } from './tunes-manager';

/**
 * Type for tool config that may contain a placeholder property
 */
interface ToolConfigWithPlaceholder {
  placeholder?: string | false;
}

/** Wrapper and content element every block copies. Built once: parsing their classes per block is slow. */
const scaffold: { wrapper?: HTMLDivElement; content?: HTMLElement } = {};

const getScaffold = (): { wrapper: HTMLDivElement; content: HTMLElement } => {
  if (scaffold.wrapper === undefined || scaffold.content === undefined) {
    scaffold.wrapper = $.make('div', StyleManager.wrapperStyles) as HTMLDivElement;
    scaffold.wrapper.setAttribute(DATA_ATTR.element, '');
    scaffold.wrapper.setAttribute(DATA_ATTR.testid, TEST_ID.blockWrapper);

    scaffold.content = $.make('div', StyleManager.contentStyles);
    scaffold.content.setAttribute(DATA_ATTR.elementContent, '');
    scaffold.content.setAttribute('data-blok-testid', 'block-content');
  }

  return { wrapper: scaffold.wrapper, content: scaffold.content };
};

/** The rendered() calls of the blocks made in this task or batch, for one shared frame callback. */
const drawn: { calls: Array<() => void> | null } = { calls: null };

/**
 * Run `call` in the next frame, after those of the blocks made before it. One
 * callback for all: Chrome ends a task's work after each, so a list drawn over
 * hundreds of callbacks was counted hundreds of times.
 */
const inNextFrame = (call: () => void): void => {
  if (drawn.calls !== null) {
    drawn.calls.push(call);

    return;
  }

  const calls = [ call ];
  const close = (): void => {
    if (drawn.calls === calls) {
      drawn.calls = null;
    }
  };

  drawn.calls = calls;
  // Blocks changed one after another are made in one task each, but drawn in one frame.
  if (!atBatchEnd(close)) {
    queueMicrotask(close);
  }
  requestAnimationFrame(() => {
    close();
    calls.forEach(run => run());
  });
};

/**
 * Handles tool element composition, rendering, and DOM lifecycle.
 * Manages the wrapper, content element, and tool rendered element.
 */
export class ToolRenderer {
  /**
   * Reference to the tool's rendered element (what the tool's render() returns)
   */
  private toolRenderedElementInternal: HTMLElement | null = null;

  /**
   * Reference to the content wrapper element (contains the tool element)
   */
  private contentElementInternal: HTMLElement | null = null;

  /**
   * Promise that resolves when the block is ready (rendered)
   */
  public readonly ready: Promise<void>;

  /**
   * Resolver for ready promise
   */
  private readyResolver: (() => void) | null = null;

  /**
   * Set once the block is destroyed (removed or replaced)
   */
  private destroyed = false;

  /**
   * @param toolInstance - The tool class instance
   * @param name - Block tool name
   * @param id - Block id
   * @param tunesManager - Tunes manager for wrapping content
   * @param config - Tool configuration
   */
  constructor(
    private readonly toolInstance: IBlockTool,
    private readonly name: string,
    private readonly id: string,
    private readonly tunesManager: TunesManager,
    private readonly config: ToolConfig<ToolConfigWithPlaceholder>
  ) {
    this.ready = new Promise((resolve) => {
      this.readyResolver = resolve;
    });
  }

  /**
   * Get the tool's rendered element
   */
  public get toolRenderedElement(): HTMLElement | null {
    return this.toolRenderedElementInternal;
  }

  /**
   * Update the tool's rendered element reference.
   * Called when the tool replaces its root element (e.g., list type conversion UL → OL).
   * @param element - The new tool root element
   */
  public set toolRenderedElement(element: HTMLElement | null) {
    this.toolRenderedElementInternal = element;
  }

  /**
   * Get the content wrapper element
   */
  public get contentElement(): HTMLElement | null {
    return this.contentElementInternal;
  }

  /**
   * Get the plugins content (tool rendered element)
   * Throws if not yet initialized
   */
  public get pluginsContent(): HTMLElement {
    if (this.toolRenderedElementInternal === null) {
      throw new Error('Block pluginsContent is not yet initialized');
    }

    return this.toolRenderedElementInternal;
  }

  /**
   * Create the block wrapper and content elements, render the tool, and assemble the DOM.
   * @returns The wrapper div element
   */
  public compose(): HTMLDivElement {
    const template = getScaffold();
    const wrapper = template.wrapper.cloneNode(false) as HTMLDivElement;
    const contentNode = template.content.cloneNode(false) as HTMLElement;

    this.contentElementInternal = contentNode;

    if (this.name && !wrapper.hasAttribute('data-blok-component')) {
      wrapper.setAttribute('data-blok-component', this.name);
    }

    // Export id to the DOM tree for standalone modules development
    wrapper.setAttribute('data-blok-id', this.id);

    // Render the tool (handles both sync and async)
    const pluginsContent = this.toolInstance.render();

    if (pluginsContent instanceof Promise) {
      this.handleAsyncRender(pluginsContent, contentNode, wrapper);
    } else {
      this.handleSyncRender(pluginsContent, contentNode, wrapper);
    }

    // Wrap content with tunes
    const wrappedContentNode = this.tunesManager.wrapContent(contentNode);
    wrapper.appendChild(wrappedContentNode);

    return wrapper;
  }

  /**
   * Stop a queued rendered() from running. A replacement keeps the block id,
   * so a dead container's rendered() would pull the new block's children
   * into its own detached slot.
   */
  public destroy(): void {
    this.destroyed = true;
  }

  /**
   * Refreshes the reference to the tool's root element by inspecting the block content.
   * Call this after operations (like onPaste) that might cause the tool to replace its element.
   * @param holder - The block holder element
   */
  public refreshToolRootElement(holder: HTMLDivElement): void {
    const contentNode = holder.querySelector(`[${DATA_ATTR.elementContent}]`);

    if (!contentNode) {
      return;
    }

    const firstChild = contentNode.firstElementChild as HTMLElement | null;

    if (firstChild && firstChild !== this.toolRenderedElementInternal) {
      this.toolRenderedElementInternal = firstChild;
    }
  }

  /**
   * Handle synchronous tool render
   */
  private handleSyncRender(
    pluginsContent: HTMLElement,
    contentNode: HTMLElement,
    wrapper: HTMLDivElement
  ): void {
    this.toolRenderedElementInternal = pluginsContent;
    this.addToolDataAttributes(pluginsContent, wrapper);
    contentNode.appendChild(pluginsContent);

    this.invokeRenderedLifecycle();
  }

  /**
   * Handle asynchronous tool render
   */
  private handleAsyncRender(
    pluginsContent: Promise<HTMLElement>,
    contentNode: HTMLElement,
    wrapper: HTMLDivElement
  ): void {
    pluginsContent
      .then((resolvedElement) => {
        /** Awaiters of `ready` must still be released. */
        if (this.destroyed) {
          this.readyResolver?.();

          return;
        }

        this.toolRenderedElementInternal = resolvedElement;
        this.addToolDataAttributes(resolvedElement, wrapper);
        contentNode.appendChild(resolvedElement);

        this.invokeRenderedLifecycle();
      })
      .catch((error) => {
        log(`Tool render promise rejected: %o`, 'error', error);
        this.readyResolver?.();
      });
  }

  /**
   * Call the tool's rendered lifecycle method if it exists.
   * Defers to next frame to ensure all blocks are registered.
   * Always resolves readyResolver, even if rendered() throws.
   */
  private invokeRenderedLifecycle(): void {
    const rendered = this.toolInstance.rendered;

    if (typeof rendered === 'function') {
      const resolver = this.readyResolver;
      const toolInstance = this.toolInstance;
      const name = this.name;

      inNextFrame(() => {
        try {
          if (this.destroyed) {
            return;
          }
          rendered.call(toolInstance);
        } catch (e) {
          log(`${name}: rendered() threw: ${e instanceof Error ? e.message : String(e)}`, 'warn');
        } finally {
          resolver?.();
        }
      });
    } else {
      this.readyResolver?.();
    }
  }

  /**
   * Add data attributes to tool-rendered element based on tool name
   */
  private addToolDataAttributes(element: HTMLElement, blockWrapper: HTMLDivElement): void {
    // Add data-blok-component attribute to identify the tool type
    if (this.name && !blockWrapper.hasAttribute('data-blok-component')) {
      blockWrapper.setAttribute('data-blok-component', this.name);
    }

    const placeholderAttribute = 'data-blok-placeholder';
    const placeholder = this.config.placeholder;
    const placeholderText = typeof placeholder === 'string' ? placeholder.trim() : '';

    // Paragraph tool handles its own placeholder via data-blok-placeholder-active attribute
    // so we skip the block-level placeholder for it.
    if (this.name === 'paragraph') {
      return;
    }

    // Placeholder styling classes using Tailwind arbitrary variants.
    // The inline-block/w-0/whitespace-nowrap trio keeps the pseudo out of the
    // inline advance so it cannot push the caret — see the Placeholder
    // Layout-Inert Law in components/utils/placeholder.ts.
    const placeholderClasses = [
      'empty:before:pointer-events-none',
      'empty:before:text-text-off-overlay',
      'empty:before:cursor-text',
      'empty:before:content-[attr(data-blok-placeholder)]',
      'empty:before:inline-block',
      'empty:before:w-0',
      'empty:before:whitespace-nowrap',
      'data-[blok-empty=true]:before:pointer-events-none',
      'data-[blok-empty=true]:before:text-text-off-overlay',
      'data-[blok-empty=true]:before:cursor-text',
      'data-[blok-empty=true]:before:content-[attr(data-blok-placeholder)]',
      'data-[blok-empty=true]:before:inline-block',
      'data-[blok-empty=true]:before:w-0',
      'data-[blok-empty=true]:before:whitespace-nowrap',
    ];

    if (placeholderText.length > 0) {
      element.setAttribute(placeholderAttribute, placeholderText);
      element.classList.add(...placeholderClasses);
      return;
    }

    if (placeholder === false && element.hasAttribute(placeholderAttribute)) {
      element.removeAttribute(placeholderAttribute);
    }
  }
}
