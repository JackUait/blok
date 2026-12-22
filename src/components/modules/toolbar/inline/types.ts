/**
 * Result of selection validation
 */
export interface SelectionValidationResult {
  /** Whether the inline toolbar can be shown */
  allowed: boolean;
  /** Optional reason for disallowing (useful for debugging) */
  reason?: string;
}

/**
 * Options for positioning the inline toolbar
 */
export interface InlinePositioningOptions {
  /** Wrapper element to position */
  wrapper: HTMLElement;
  /** Selection rectangle */
  selectionRect: DOMRect;
  /** The selection's last line box: the card opens 16px past its end. Defaults to `selectionRect`. */
  endRect?: DOMRect;
  /** The page column (Notion's 720px block box) when the range spans blocks; the card then sits beside it. */
  column?: { left: number; right: number } | null;
  /** Wrapper offset rectangle */
  wrapperOffset: DOMRect;
  /** Content area bounds */
  contentRect: DOMRect;
  /** Popover width */
  popoverWidth: number;
  /** Measured height, including wrapped rows */
  popoverHeight?: number;
  /** Editor direction. In RTL the toolbar ends at the selection's right edge. */
  direction?: 'ltr' | 'rtl';
  /** A tool's own menu (Link, Equation) opens right under the selection, not at the text card's place. */
  underSelection?: boolean;
  /** A viewport point the card's top start corner sits on, instead of under the selection. */
  at?: { x: number; y: number };
}

/**
 * Inline toolbar nodes
 */
export interface InlineToolbarNodes {
  wrapper: HTMLElement | undefined;
  /**
   * Index signature to satisfy ModuleNodes constraint
   */
  [key: string]: unknown;
}
