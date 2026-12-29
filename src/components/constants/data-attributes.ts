/**
 * Centralized data attributes used across the Blok editor.
 * This is the single source of truth for all data-blok-* attributes.
 *
 * Exported as Blok.DATA_ATTR for users.
 *
 * Naming convention:
 * - Remove 'data-blok-' prefix and convert to camelCase
 * - Global attributes: hidden, disabled, focused
 * - Component prefixed: popover, popoverItem, toolbar, etc.
 */
export const DATA_ATTR = {
  // ============================================
  // Core Element Identifiers
  // ============================================

  /** Interface type identifier (blok, inline-toolbar, tooltip) */
  interface: 'data-blok-interface',
  /** Keeps a subtree in one theme on any page: `light` or `dark` (the generated color sheet re-declares every token). */
  themeScope: 'data-blok-theme-scope',
  /** Block element wrapper */
  element: 'data-blok-element',
  /** Block element content wrapper */
  elementContent: 'data-blok-element-content',
  /** Editor wrapper container */
  editor: 'data-blok-editor',
  /** Per-instance discriminator on the editor wrapper (a monotonic counter, as a
   *  string). Two editors on one page share every other scope attribute, so this
   *  is what lets a page-level stylesheet — Blok's own injected `style.fontSize`
   *  sheet, or a host rule — address ONE editor. Public styling hook. */
  instance: 'data-blok-instance',
  /** Redactor zone */
  redactor: 'data-blok-redactor',
  /** Present on the editor wrapper once a `blocks.render()` batch has finished
   *  inserting blocks into the DOM; removed while a re-render is in flight.
   *  Acts as a stable render-readiness gate for consumers (e.g. E2E waits). */
  rendered: 'data-blok-rendered',
  /** Present on the editor wrapper while the loading skeleton owns it.
   *  Public styling hook. */
  loading: 'data-blok-loading',
  /** The loading skeleton overlay (a wrapper child, never inside the redactor). */
  loadingSkeleton: 'data-blok-loading-skeleton',
  /** One skeleton row; the value is its kind: heading | paragraph | list. */
  skeletonBar: 'data-blok-skeleton-bar',
  /** On a block holder while Ask AI holds space next to it. The value lists the
   *  sides: `end`, `start`, or both. Sizes come from `--blok-ai-gap` / `--blok-ai-gap-start`. */
  aiGap: 'data-blok-ai-gap',
  /** On a block holder the Ask AI bar sits in place of. Its content is hidden meanwhile. */
  aiReplaced: 'data-blok-ai-replaced',
  /** On the empty block Ask AI's new content replaces: it takes no room until the run deletes it. */
  aiConsumed: 'data-blok-ai-consumed',
  /** On the holder of a block whose stylesheet is still loading. It takes no room until the sheet is in. */
  awaitsStyles: 'data-blok-awaits-styles',
  /** On a block holder whose content an Ask AI rewrite preview covers. */
  aiRewriting: 'data-blok-ai-rewriting',
  /** One Ask AI live preview box (a wrapper child, never inside the redactor). */
  aiPreview: 'data-blok-ai-preview',
  /** One shimmer slot in an Ask AI preview; the value is its kind: heading | line | short. */
  aiSlot: 'data-blok-ai-slot',
  /** Blok version number stamped on the editor wrapper (e.g. '1.10.0', 'dev').
   *  Consumed by browser extensions to identify the running version. */
  version: 'data-blok-version',

  // ============================================
  // Block Identifiers
  // ============================================

  /** Block unique identifier */
  id: 'data-blok-id',
  pageId: 'data-blok-page-id',
  /** Block component/tool type */
  component: 'data-blok-component',
  /** Tool type attribute */
  tool: 'data-blok-tool',
  blockContextMenu: 'data-blok-block-context-menu',
  /** Block nesting depth (derived from the parentId chain) */
  depth: 'data-blok-depth',
  /** Flat list-nesting indentation level (0 = root); tool-agnostic, mirrors list depth */
  indent: 'data-blok-indent',
  /** Header tool's heading level (1-6). Public styling hook — keyed by level rather
   *  than by tag name, so a level remapped to a custom tag via `levelOverrides[n].tag`
   *  (types/tools/header.d.ts) still matches its level's typography rules. */
  headingLevel: 'data-blok-heading-level',

  // ============================================
  // Global States
  // ============================================

  /** Element is hidden from view */
  hidden: 'data-blok-hidden',
  /** Element is disabled and non-interactive */
  disabled: 'data-blok-disabled',
  /** Element is focused via keyboard navigation */
  focused: 'data-blok-focused',
  /**
   * On document.activeElement, kept there by input-modality.ts. Every
   * modality-gated focus rule names it, so a modality switch restyles one
   * element. Never saved.
   */
  focusMark: 'data-blok-focus-mark',
  /** On a popover once a navigation key moved its cursor; gates the focus ring */
  keyboardNavigated: 'data-blok-keyboard-navigated',
  /** Block is selected */
  selected: 'data-blok-selected',
  /** On a part of a block that acts on its own press (a picture, a card), so a press on it never selects the block */
  ownClick: 'data-blok-own-click',
  /** On the element painting a block's background color: "block" (a padded text tool) or "line" (the element is its text line). Shapes the fill. */
  blockFill: 'data-blok-block-fill',
  /** On a block's spotlight target while it is being pointed out (Show in the failed-image notice) */
  spotlight: 'data-blok-spotlight',
  /** Marks the element inside a block that Show points at, e.g. the image's error card */
  spotlightTarget: 'data-blok-spotlight-target',
  /** Marks the control inside a spotlight target that receives focus, e.g. Retry */
  spotlightFocus: 'data-blok-spotlight-focus',
  /** Block is stretched */
  stretched: 'data-blok-stretched',
  /**
   * On a tool's root: its rounded frame spans the column, so the selection plate
   * shares a centre with it (main.css). The tool also declares `frameRadius`.
   */
  frameSpans: 'data-blok-frame-spans',
  /** Editor or element is empty */
  empty: 'data-blok-empty',
  /** Sides ("start", "end" or both) where a mark's background fill touches another fill. Never saved. */
  markJoined: 'data-blok-mark-joined',
  /** Present on the editor wrapper while read-only mode is active.
   *  Public styling hook — lets hosts key rules off the editing state
   *  without JS. Deliberately does NOT collapse the gutter: plain
   *  read-only still shows the block-hover copy-link control there, and
   *  in-place readOnly.set() flips must not shift the layout. */
  readonly: 'data-blok-readonly',
  /** Present on the editor wrapper while read-only mode hides ALL editor
   *  controls (readOnly: { hideControls: true }). Public styling hook —
   *  drives the gutter auto-collapse for genuinely chromeless read-only. */
  controlsHidden: 'data-blok-controls-hidden',
  /** Present on the editor wrapper when config.hideToolbar is true.
   *  Public styling hook — drives the gutter auto-collapse (the gutter
   *  exists solely to house the toolbar's +/⠿ controls). */
  toolbarHidden: 'data-blok-toolbar-hidden',
  /**
   * On a block holder: that block gets no block controls (+ and drag handle).
   * A full database row page sets it on its database's holder.
   */
  noControls: 'data-blok-no-controls',
  /** Which gutter the floating block controls occupy: 'left' (default,
   *  inline-start) or 'right' (inline-end). Written on the editor wrapper from
   *  config.toolbarPosition and kept in sync by `toolbar.setPosition()`.
   *  Public styling hook — drives the gutter swap and the actions-bar side. */
  toolbarPosition: 'data-blok-toolbar-position',

  // ============================================
  // Editor Modes
  // ============================================

  /** Content alignment mode (left, center, right) */
  contentAlign: 'data-blok-content-align',
  /** Right-to-left mode */
  rtl: 'data-blok-rtl',
  /** Editor content width mode (present with value "full" for wide mode; absent = narrow) */
  width: 'data-blok-width',
  /** Present on the editor wrapper when config.style.nativeSelection is true.
   *  Public styling hook — disables Blok's ::selection repaint (preflight.css)
   *  and re-points the fake-background highlight at the UA Highlight color
   *  (colors.css), so selection falls back to native/host-defined colors. */
  nativeSelection: 'data-blok-native-selection',
  /** Present on the editor wrapper while a cross-block TEXT selection is painted.
   *  Suppresses the engine's own ::selection paint (main.css) so the
   *  ::highlight() sub-ranges are the only thing drawn — Chromium and Firefox
   *  paint such a range natively too and would otherwise double it up. */
  crossSelection: 'data-blok-cross-selection',

  // ============================================
  // Page title
  // ============================================

  /** Page title header root (icon row + title) */
  pageHeader: 'data-blok-page-header',
  /** Editable page title */
  pageTitle: 'data-blok-page-title',
  /** Row above the title holding the icon or "Add icon" */
  pageIconRow: 'data-blok-page-icon-row',
  /** Page icon button */
  pageIcon: 'data-blok-page-icon',
  /** "Add icon" button */
  pageAddIcon: 'data-blok-page-add-icon',
  /** "Add cover" button, in the row over the title */
  pageAddCover: 'data-blok-page-add-cover',
  /** Page cover strip above the title (`TitleConfig.cover`) */
  pageCover: 'data-blok-page-cover',
  /** A gallery cover's fill inside the strip */
  pageCoverFill: 'data-blok-page-cover-fill',
  /** Gallery id on a cover fill or a gallery tile; page-title.css paints each id */
  pageCoverId: 'data-blok-page-cover-id',
  /** The Change / Reposition button group on the cover */
  pageCoverControls: 'data-blok-page-cover-controls',
  /** "Drag image to reposition" pill */
  pageCoverHint: 'data-blok-page-cover-hint',
  /** On the strip while the cover image is being repositioned */
  pageCoverRepositioning: 'data-blok-page-cover-repositioning',
  /** On the strip while its picker is open */
  pageCoverOpen: 'data-blok-page-cover-open',
  /** Cover picker card (Gallery, Upload, Link) */
  pageCoverPicker: 'data-blok-page-cover-picker',
  /** Gallery grid inside the cover picker */
  pageCoverGallery: 'data-blok-page-cover-gallery',
  /** Remove button in the cover picker */
  pageCoverRemove: 'data-blok-page-cover-remove',
  /** A button the page's first block puts in the row over the title; the value is its name */
  pageHeaderAction: 'data-blok-page-header-action',
  /** On the page header while the page's first block is a full-page database */
  pageFullDatabase: 'data-blok-page-full-database',

  // ============================================
  // Drag and Drop
  // ============================================

  /** Block is being dragged */
  dragging: 'data-blok-dragging',
  /** Multiple blocks being dragged */
  draggingMulti: 'data-blok-dragging-multi',
  /** On each dragged block's holder while a drag runs */
  dragSource: 'data-blok-drag-source',
  /** On the parts of the editor near the pointer while a drag runs: they show `grabbing` */
  dragCursor: 'data-blok-drag-cursor',
  /** Block is being duplicated (Alt+drag) */
  duplicating: 'data-blok-duplicating',
  /** Drag handle element */
  dragHandle: 'data-blok-drag-handle',
  /** A part of a block that drags the block like its handle (a page block's title) */
  dragSurface: 'data-blok-drag-surface',

  // ============================================
  // Toolbar
  // ============================================

  /** Toolbar element */
  toolbar: 'data-blok-toolbar',
  /** The floating block-controls bar (plus button + drag/settings handle)
   *  inside the toolbar. Public styling hook — the side it docks to is driven
   *  from the wrapper's `data-blok-toolbar-position`. */
  toolbarActions: 'data-blok-toolbar-actions',
  /** On the toolbar content: flips between "a" and "b" to fade the gutter in again on each new block. */
  gutterFade: 'data-blok-gutter-fade',
  /** On a copy of the gutter that fades out where the gutter just was. */
  toolbarGhost: 'data-blok-toolbar-ghost',
  /** On a tool's sideways scroller, a direct child of its tool root: the + and
   *  drag handles ride its scroll while the toolbar is open on the block. */
  toolbarScroller: 'data-blok-toolbar-scroller',
  /** On the holder of the block the toolbar is open on. */
  toolbarTarget: 'data-blok-toolbar-target',
  /** On the actions bar while it rides a toolbar scroller. */
  toolbarRiding: 'data-blok-toolbar-riding',
  /** Settings toggler button */
  settingsToggler: 'data-blok-settings-toggler',
  /** Toolbox is open */
  toolboxOpened: 'data-blok-toolbox-opened',
  /** Block settings is open */
  blockSettingsOpened: 'data-blok-block-settings-opened',
  /** Element is opened (generic) */
  opened: 'data-blok-opened',

  // ============================================
  // Popover Container
  // ============================================

  /** Root popover element */
  popover: 'data-blok-popover',
  /** Popover container wrapper */
  popoverContainer: 'data-blok-popover-container',
  /** Popover items list */
  popoverItems: 'data-blok-popover-items',
  /** Popover items list laid out as a grid: the value is the column count */
  popoverColumns: 'data-blok-popover-columns',
  /** An item's own scroll area inside the popover items: the popover scrollbar tracks it, and what sits above it stays put */
  popoverScroller: 'data-blok-popover-scroller',
  /** Custom, engine-independent scrollbar thumb overlaid on the popover items */
  popoverScrollbar: 'data-blok-popover-scrollbar',
  /** Stamped on the custom scrollbar thumb while it is being dragged (keeps it revealed) */
  popoverScrollbarDragging: 'data-blok-dragging',
  /** Blok's own scrollbar thumb, drawn over a card's edge (utils/scroll-thumb.ts) */
  scrollThumb: 'data-blok-scroll-thumb',
  /** A scroll area whose native scrollbar is hidden because a scroll thumb stands in for it */
  thumbScroller: 'data-blok-thumb-scroller',
  /** The card a scroll thumb is drawn in: positioned for the thumb unless it is a top-layer popover */
  thumbHost: 'data-blok-thumb-host',
  /** Stamped on a scroll container while it is actively scrolling (reveals the auto-hidden scrollbar thumb) */
  scrolling: 'data-blok-scrolling',
  /** Popover overlay element */
  popoverOverlay: 'data-blok-popover-overlay',
  /** A popover drawn as a sheet from the bottom of the window. `full`: over its whole height */
  popoverSheet: 'data-blok-popover-sheet',
  /** The handle and the header of a sheet */
  popoverSheetHead: 'data-blok-popover-sheet-head',
  /** A finger moves the sheet now */
  popoverSheetPulled: 'data-blok-popover-sheet-pulled',
  /** The bar of tools over the keyboard of a phone */
  mobileBar: 'data-blok-mobile-bar',
  mobileBarTools: 'data-blok-mobile-bar-tools',
  phoneBlockMenu: 'data-blok-phone-block-menu',
  inlineToolbarBar: 'data-blok-inline-toolbar-bar',
  /** The bar at the top of a sheet */
  popoverSheetHandle: 'data-blok-popover-sheet-handle',
  /** The place of a row in its card on a sheet: first, middle, last or only */
  popoverSheetRow: 'data-blok-popover-sheet-row',
  popoverSheetList: 'data-blok-popover-sheet-list',
  /** A row on a sheet with no icon before its name */
  popoverSheetRowPlain: 'data-blok-popover-sheet-row-plain',

  /** Shows the rows of a sheet as tiles in two columns */
  popoverSheetTiles: 'data-blok-popover-sheet-tiles',
  /** Popover custom content area */
  popoverCustomContent: 'data-blok-popover-custom-content',
  /** Popover custom class */
  popoverCustomClass: 'data-blok-popover-custom-class',
  /** Inline popover variant */
  popoverInline: 'data-blok-popover-inline',
  /** Popover is open */
  popoverOpened: 'data-blok-popover-opened',
  /** Popover opens upward */
  popoverOpenTop: 'data-blok-popover-open-top',
  /** Popover opens leftward */
  popoverOpenLeft: 'data-blok-popover-open-left',

  // ============================================
  // Popover Nesting
  // ============================================

  /** Nested popover indicator */
  nested: 'data-blok-nested',
  /** Nesting level value */
  nestedLevel: 'data-blok-nested-level',
  /** Group label for promoted search results from nested children */
  promotedGroupLabel: 'data-blok-promoted-group-label',
  /** A nested child shown in the host menu's search results. The convert-menu styles skip it, so the host keeps its own layout. */
  promotedItem: 'data-blok-promoted-item',
  /** Group label for top-level matches in search results */
  topLevelGroupLabel: 'data-blok-top-level-group-label',
  /** A menu's section label. The menu stylesheet sets its gaps. Value "after-line": it sits right under a line. */
  menuLabel: 'data-blok-menu-label',
  /** A group's line drawn inside the section label it opens. */
  menuLine: 'data-blok-menu-line',
  /** On an Html item's element: it opens a labeled group, so the popover line before it sits 9 under the last row. */
  menuGroupStart: 'data-blok-menu-group-start',

  // ============================================
  // Popover Header
  // ============================================

  /** Header container */
  popoverHeader: 'data-blok-popover-header',
  /** Header text element */
  popoverHeaderText: 'data-blok-popover-header-text',
  /** Back button in nested popover */
  popoverHeaderBackButton: 'data-blok-popover-header-back-button',
  /** Popover header close button */
  popoverHeaderClose: 'data-blok-popover-header-close',

  // ============================================
  // Popover Items
  // ============================================

  /** Item container */
  popoverItem: 'data-blok-popover-item',
  /** Item icon wrapper */
  popoverItemIcon: 'data-blok-popover-item-icon',
  /** Chevron icon for nested items */
  popoverItemIconChevronRight: 'data-blok-popover-item-icon-chevron-right',
  /** The "…" that opens a row's submenu on click (children.moreButton). */
  popoverItemMore: 'data-blok-popover-item-more',
  /** Item title text */
  popoverItemTitle: 'data-blok-popover-item-title',
  /** Item secondary title */
  popoverItemSecondaryTitle: 'data-blok-popover-item-secondary-title',
  /** Item's current value, before the chevron (valueLabel) */
  popoverItemValue: 'data-blok-popover-item-value',
  /** A dropdown item's value and chevron, drawn as one button */
  popoverItemDropdownButton: 'data-blok-popover-item-dropdown-button',
  /** Lies over a popover while a click-only list of one of its items is open */
  popoverCover: 'data-blok-popover-cover',
  /** A grey line under the item's title (description) */
  popoverItemDescription: 'data-blok-popover-item-description',
  popoverItemSearchSuffix: 'data-blok-popover-item-search-suffix',
  /** On every direct child of a destructive item: the red-row rule keys on it, as `:hover > *` restyles all below a hovered element */
  popoverItemDestructivePart: 'data-blok-popover-item-destructive-part',
  /** Item is active/selected */
  popoverItemActive: 'data-blok-popover-item-active',
  /** A sortable row's group; rows that share it drag among each other. */
  popoverItemSortable: 'data-blok-popover-item-sortable',
  /** A sortable row's ⋮⋮, before its icon */
  popoverItemHandle: 'data-blok-popover-item-handle',
  /** A fixed row's room for a handle, so its icon lines up with the sortable rows' */
  popoverItemHandleSpace: 'data-blok-popover-item-handle-space',
  /** Item's child menu is currently open — keeps the trigger looking selected */
  popoverItemChildrenOpen: 'data-blok-popover-item-children-open',
  /** Confirmation state */
  popoverItemConfirmation: 'data-blok-popover-item-confirmation',
  /** Disable hover styling */
  popoverItemNoHover: 'data-blok-popover-item-no-hover',
  /** Disable focus handling */
  popoverItemNoFocus: 'data-blok-popover-item-no-focus',
  /** Destructive action item (e.g. delete) */
  popoverItemDestructive: 'data-blok-popover-item-destructive',
  /** Separator item */
  popoverItemSeparator: 'data-blok-popover-item-separator',
  /** Separator line element */
  popoverItemSeparatorLine: 'data-blok-popover-item-separator-line',
  /** An HTML item that sits right after a separator item */
  popoverItemAfterSeparator: 'data-blok-popover-item-after-separator',
  /** HTML-based item */
  popoverItemHtml: 'data-blok-popover-item-html',
  /** The shared color picker; the card that holds it grows to fit it */
  colorPicker: 'data-blok-color-picker',
  /** The rows or tiles of one group of a color picker */
  colorRows: 'data-blok-color-rows',
  /** Item has child menu */
  hasChildren: 'data-blok-has-children',
  /** Item name identifier */
  itemName: 'data-blok-item-name',
  /** No search results shown */
  nothingFoundDisplayed: 'data-blok-nothing-found-displayed',

  // ============================================
  // Overlay / Selection
  // ============================================

  /** Selection overlay */
  overlay: 'data-blok-overlay',
  /** Overlay container */
  overlayContainer: 'data-blok-overlay-container',
  /** Selection rectangle */
  overlayRectangle: 'data-blok-overlay-rectangle',
  /** Overlay is hidden */
  overlayHidden: 'data-blok-overlay-hidden',
  /** Fake cursor indicator */
  fakeCursor: 'data-blok-fake-cursor',
  /** Fake background for selection */
  fakeBackground: 'data-blok-fake-background',

  // ============================================
  // Scroll
  // ============================================

  /** Auto-scroll zone (top/bottom) */
  scrollZone: 'data-blok-scroll-zone',
  /** Scroll is locked */
  scrollLocked: 'data-blok-scroll-locked',
  /** Hard scroll lock */
  scrollLockedHard: 'data-blok-scroll-locked-hard',

  // ============================================
  // Caret
  // ============================================

  /** Shadow caret element */
  shadowCaret: 'data-blok-shadow-caret',

  // ============================================
  // Placeholders
  // ============================================

  /** Placeholder text */
  placeholder: 'data-blok-placeholder',
  /** Active placeholder text */
  placeholderActive: 'data-blok-placeholder-active',

  // ============================================
  // Columns Layout
  // ============================================

  /** The columns row rendered by the column_list tool (the flex container).
   *  Public styling hook — its direct `[data-blok-element]` children are the
   *  column holders, whose shrink floor reads `--blok-column-min-width` and
   *  whose gutter reads `--blok-column-gutter`. */
  columns: 'data-blok-columns',
  /** A single column inside a columns row. */
  column: 'data-blok-column',
  /** Drag-to-resize separator between two adjacent columns. Present only in
   *  edit mode — the separators ARE the gutter there. */
  columnResizer: 'data-blok-column-resizer',
  /** On a block holder while a side handle of its video or embed is held. Notion reads the text cursor beside the frame. */
  sideResizing: 'data-blok-side-resizing',
  /** Present on a columns row whose gutter comes from the container's own
   *  column-gap instead of from resizer elements. Set in read-only mode, where
   *  no resizers are built — the discriminator between an editable row and a
   *  published one. */
  columnsStaticGutter: 'data-blok-columns-static-gutter',

  // ============================================
  // Nested Blocks
  // ============================================

  /** Container that hosts nested block holders (table cells, toggle/callout/header children).
   *  Used as a universal guard: before moving a block holder via appendChild,
   *  check `holder.closest([nestedBlocks])` — if truthy, the holder is already
   *  claimed by another container and must not be stolen. */
  nestedBlocks: 'data-blok-nested-blocks',

  /** A drop zone. Empty value: an empty container's placeholder (an empty
   *  tab); while the block's own holder shows one without the `hidden` class,
   *  a drop on the block nests the dragged blocks as its first children.
   *  A block id (a tab pill): a drop on the zone appends the dragged blocks
   *  as the LAST children of that block. */
  dropInto: 'data-blok-drop-into',

  /** Set by core on a named drop zone while it is the drop target. */
  dropIntoActive: 'data-blok-drop-into-active',

  /** A page id, on a part a dragged block can move into: a page block's tool
   *  root, or a breadcrumb crumb. The page's body lives in another document,
   *  so the drop moves the blocks there through the page tool's hooks. */
  dropPage: 'data-blok-drop-page',

  /** Set by core on the holder of the container a drag would drop into.
   *  Empty while shown, `leaving` while it fades out. */
  dropParent: 'data-blok-drop-parent',

  /** A container's empty-state hint that stands in for its first child block
   *  (empty tab, empty toggle body). It is not a block, so hovering or pressing
   *  it shows no block toolbar; the block a click creates gets its own. */
  childStandIn: 'data-blok-child-stand-in',

  // ============================================
  // Mutation Tracking
  // ============================================

  /** Element excluded from mutation tracking */
  mutationFree: 'data-blok-mutation-free',

  // ============================================
  // Tool Chrome
  // ============================================

  /** Tool UI inside a block that is not the user's content (a list marker, a
   *  checkbox, a code block's language button and line numbers). `Block.isEmpty`
   *  and the block's copied HTML skip it. Never put it on an element that holds
   *  child blocks or the user's text: that content would be skipped too. */
  chrome: 'data-blok-chrome',

  /** A block holder whose tool declares `isAnnotation` (a comment thread), or
   *  a tool's own UI that shows one. Hidden, and find never searches it. */
  annotation: 'data-blok-annotation',

  // ============================================
  // Keyboard Ownership
  // ============================================

  /** Marks a subtree whose keyboard belongs to the Tool that rendered it, not to
   *  the editor. Blok's block-level keydown/keyup handling stands down entirely
   *  for events originating inside it — Escape, Tab, the arrows, "/" and the
   *  Enter/Backspace/Delete structural keys all reach the element untouched.
   *
   *  Blok already exempts native `<input>`/`<textarea>` from the STRUCTURAL keys
   *  (Enter/Backspace/Delete and "/") because those are contenteditable-shaped
   *  and would splice the document around a form field. Escape/Tab/arrows are
   *  deliberately NOT exempt — they are how a user leaves a field. That default
   *  is right for a one-line title input and wrong for a field with its own
   *  keyboard semantics (Tab between sub-fields, Escape to cancel an edit, arrows
   *  to walk a suggestion list), which is exactly what this attribute is for.
   *
   *  Undo and redo (Cmd+Z, Cmd+Shift+Z, Cmd+Y on macOS; Ctrl+Z, Ctrl+Shift+Z,
   *  Ctrl+Y elsewhere) still reach the
   *  editor's history after the event bubbles. Call preventDefault to keep
   *  them. Text inputs and contenteditables inside keep their native undo.
   *  With the value "select-all", Cmd/Ctrl+A on a target that is
   *  not a text field selects every block at once.
   *  At its edge, an owner can hand an arrow back: dispatch a cancelable,
   *  bubbling `blok-keyboard-owner-edge` CustomEvent with `detail.direction`
   *  "next" or "previous". Blok selects the adjacent block and cancels the
   *  event; it stays uncancelled when there is no block to move to.
   *  Public authoring hook. */
  keyboardOwner: 'data-blok-keyboard-owner',
  /** Marks an editable field that saves plain text, like an audio title.
   *  The inline toolbar never opens inside it and format shortcuts do
   *  nothing there. Public authoring hook. */
  plainText: 'data-blok-plain-text',
  /** Marks a field that saves on blur, like a caption. An undo or redo key
   *  pressed in it blurs it first, so its typing lands as its own step and
   *  that step is the one undone. Public authoring hook. */
  draftField: 'data-blok-draft-field',
  /** Marks a subtree whose right-click belongs to the tool: Blok's block
   *  menu stands down inside it, so a tool's own context menu (a database
   *  view tab's menu) is not replaced by the block menu. Public authoring hook. */
  contextMenuOwner: 'data-blok-context-menu-owner',
  /** Marks a subtree whose links belong to the tool: Blok's link hover card
   *  and link-click navigation stand down inside it. For a link the tool opens
   *  and previews itself (the page block). Public authoring hook. */
  linkOwner: 'data-blok-link-owner',
  /** On a tool root: a selected or flashed block draws no plate over its whole
   *  box. Instead each direct child marked `platePart` gets its own plate, 2px
   *  inside the part (a database's title row and its view). A direct child may
   *  carry this mark too, so its own children can be parts: one level only.
   *  Public authoring hook. */
  plateParts: 'data-blok-plate-parts',
  /** A part inside a block that shows its own + and ⋮⋮ (a database row). While
   *  the pointer is on it, the block toolbar hides, so only the innermost set of
   *  controls shows, as in Notion. Public authoring hook. */
  ownControls: 'data-blok-own-controls',
  /** A direct child of a `plateParts` element that gets its own plate. */
  platePart: 'data-blok-plate-part',
  /** On a `platePart`: the part is a framed picture or player (with its caption).
   *  Its plate hugs it, 6px out, with the corner of its frame (`frameRadius`) plus 6. */
  plateHug: 'data-blok-plate-hug',
  /** On a part inside a block: a drag of the block shows only this part in its
   *  ghost (a database's view, as Notion's ghost is the table alone).
   *  Public authoring hook. */
  dragGhost: 'data-blok-drag-ghost',
  /** On a tool root: keep the flat 4 plate corner over the tool's rounded frame,
   *  as Notion does for a bookmark and an audio player (USER, 2026-12-15). */
  plateFlat: 'data-blok-plate-flat',
  /** Marks a subtree whose items the tool selects itself (cards, events).
   *  A Shift-click inside it is not a block range. A lasso from the page
   *  margin that crosses only this block and reaches the subtree fires a
   *  cancelable `blok-lasso` CustomEvent on it, with `detail.rect` the band
   *  in client coordinates `{ left, top, right, bottom }`. If the tool calls
   *  preventDefault, the block is not selected; otherwise it is, as before.
   *  `detail.rect` is null once the band grows past the block again.
   *  Public authoring hook. */
  selectionOwner: 'data-blok-selection-owner',
  /** On a tool's subtree while it runs a pointer drag of its own that began
   *  inside it (a table cell range). Blok's cross-block text and block
   *  selection stand down for the rest of that drag. */
  gestureOwner: 'data-blok-gesture-owner',
  /** On a tool's own element while it holds a selection of its own with no
   *  caret (a table cell range). The value is that selection as JSON; undo
   *  and redo hand it back to the tool's `restoreHistorySelection`. */
  toolSelection: 'data-blok-tool-selection',

  // ============================================
  // Navigation
  // ============================================

  /** Block has navigation focus */
  navigationFocused: 'data-blok-navigation-focused',
  /** Flipper navigation target */
  flipperNavigationTarget: 'data-blok-flipper-navigation-target',

  // ============================================
  // Inline Toolbar
  // ============================================

  /** Inline toolbar enabled on external element */
  inlineToolbar: 'data-blok-inline-toolbar',

  // ============================================
  // Link Tool
  // ============================================

  /** Link tool is active */
  linkToolActive: 'data-blok-link-tool-active',
  /** Link tool unlink mode */
  linkToolUnlink: 'data-blok-link-tool-unlink',
  /** Link tool input is opened */
  linkToolInputOpened: 'data-blok-link-tool-input-opened',

  // ============================================
  // Bold Tool
  // ============================================

  /** Bold collapsed length tracking */
  boldCollapsedLength: 'data-blok-bold-collapsed-length',
  /** Bold collapsed active state */
  boldCollapsedActive: 'data-blok-bold-collapsed-active',
  /** Bold previous length tracking */
  boldPrevLength: 'data-blok-bold-prev-length',
  /** Bold leading whitespace */
  boldLeadingWs: 'data-blok-bold-leading-ws',
  /** Bold marker */
  boldMarker: 'data-blok-bold-marker',

  // ============================================
  // Tooltip
  // ============================================

  /** Tooltip is shown */
  shown: 'data-blok-shown',
  /** Tooltip placement */
  placement: 'data-blok-placement',

  // ============================================
  // Notifier
  // ============================================

  /** Bounce in animation */
  bounceIn: 'data-blok-bounce-in',

  // ============================================
  // Announcer (Accessibility)
  // ============================================

  /** Live region announcer */
  announcer: 'data-blok-announcer',

  // ============================================
  // Stub Block
  // ============================================

  /** Stub block element */
  stub: 'data-blok-stub',
  /** Stub info section */
  stubInfo: 'data-blok-stub-info',
  /** Stub title */
  stubTitle: 'data-blok-stub-title',
  /** Stub subtitle */
  stubSubtitle: 'data-blok-stub-subtitle',

  // ============================================
  // Slash Search
  // ============================================

  /** Slash search active on content editable */
  slashSearch: 'data-blok-slash-search',

  // ============================================
  // Testing
  // ============================================

  /** Test identifier (for E2E tests) */
  testid: 'data-blok-testid',
  /** Force hover state (for tests/storybook) */
  forceHover: 'data-blok-force-hover',
} as const;

/**
 * Type for DATA_ATTR keys
 */
/** `data-blok-keyboard-owner` value: Cmd/Ctrl+A there skips the text stage and selects every block. */
export const KEYBOARD_OWNER_SELECT_ALL = 'select-all';

/** `data-blok-keyboard-owner` value: a dialog that leaves the document in view. Undo and redo there reach the editor it makes inert. */
export const KEYBOARD_OWNER_QUESTION = 'question';

/** Event a keyboard owner dispatches to hand an arrow back to Blok at its edge. */
export const KEYBOARD_OWNER_EDGE_EVENT = 'blok-keyboard-owner-edge';

export type DataAttrKey = keyof typeof DATA_ATTR;

/**
 * Type for DATA_ATTR values
 */
export type DataAttrValue = (typeof DATA_ATTR)[DataAttrKey];

/**
 * Helper function to create a CSS selector from an attribute
 *
 * @param attr - The data attribute name from DATA_ATTR
 * @param value - Optional value for the attribute (defaults to presence selector)
 * @returns CSS selector string
 *
 * @example
 * createSelector(DATA_ATTR.element) // '[data-blok-element]'
 * createSelector(DATA_ATTR.selected, true) // '[data-blok-selected="true"]'
 * createSelector(DATA_ATTR.tool, 'paragraph') // '[data-blok-tool="paragraph"]'
 */
export const createSelector = (attr: DataAttrValue, value?: string | boolean): string => {
  if (value === undefined) {
    return `[${attr}]`;
  }

  return `[${attr}="${value}"]`;
};
