/**
 * Tooltip API
 */

/**
 * Tooltip supported content
 */
export type TooltipContent = HTMLElement | DocumentFragment | Node | string;

/**
 * Base options interface for tooltips
 */
export interface TooltipOptions {
  /**
   * Tooltip placement: top|bottom|left|right
   */
  placement?: string;

  /**
   * Tooltip top margin
   */
  marginTop?: number;

  /**
   * Tooltip left margin
   */
  marginLeft?: number;

  /**
   * Tooltip right margin
   */
  marginRight?: number;

  /**
   * Tooltip bottom margin
   */
  marginBottom?: number;

  /**
   * Milliseconds to wait before the hint shows. Defaults to 180.
   * Values below 180 are raised to 180: a pointer never gets a hint instantly.
   */
  delay?: number;

  /**
   * Milliseconds the hint stays after the pointer leaves its trigger. Defaults to 60.
   */
  hideDelay?: number;
}

export interface Tooltip {
  /**
   * Show tooltip after `delay`
   *
   * @param {HTMLElement} element
   * @param {TooltipContent} content
   * @param {TooltipOptions} options
   */
  show: (element: HTMLElement, content: TooltipContent, options?: TooltipOptions) => void;

  /**
   * Hides tooltip
   */
  hide: () => void;

  /**
   * Show the tooltip when the pointer hovers `element`, after `delay`, and at once
   * when the keyboard moves the focus to it. A focus that a press caused does not
   * show it. Pressing the element, leaving it and Escape hide it.
   *
   * @param {HTMLElement} element
   * @param {TooltipContent} content
   * @param {TooltipOptions} options
   */
  onHover: (element: HTMLElement, content: TooltipContent, options?: TooltipOptions) => void;

}
