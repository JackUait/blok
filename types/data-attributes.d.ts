/**
 * Centralized data attributes used across the Blok editor.
 * This is the single source of truth for all data-blok-* attributes.
 *
 * Access via Blok.DATA_ATTR
 *
 * AUTO-GENERATED from `src/components/constants/data-attributes.ts` by
 * `scripts/generate-data-attributes-dts.mjs`. Do NOT edit by hand — re-run the
 * script. Kept self-contained (no `../src` re-export) so consumers' `tsc` never
 * pulls raw implementation source into their program. Enforced by
 * `test/unit/architecture/published-types-no-src-refs.test.ts`.
 */
export const DATA_ATTR: {
  // Core Element Identifiers

  /** Interface type identifier (blok, inline-toolbar, tooltip) */
  readonly interface: 'data-blok-interface';
  /** Keeps a subtree in one theme on any page: `light` or `dark` (the generated color sheet re-declares every token). */
  readonly themeScope: 'data-blok-theme-scope';
  /** Block element wrapper */
  readonly element: 'data-blok-element';
  /** Block element content wrapper */
  readonly elementContent: 'data-blok-element-content';
  /** Editor wrapper container */
  readonly editor: 'data-blok-editor';
  /** Per-instance discriminator on the editor wrapper (a monotonic counter, as a
   *  string). Two editors on one page share every other scope attribute, so this
   *  is what lets a page-level stylesheet — Blok's own injected `style.fontSize`
   *  sheet, or a host rule — address ONE editor. Public styling hook. */
  readonly instance: 'data-blok-instance';
  /** Redactor zone */
  readonly redactor: 'data-blok-redactor';
  /** Present on the editor wrapper once a `blocks.render()` batch has finished
   *  inserting blocks into the DOM; removed while a re-render is in flight.
   *  Acts as a stable render-readiness gate for consumers (e.g. E2E waits). */
  readonly rendered: 'data-blok-rendered';
  /** Present on the editor wrapper while the loading skeleton owns it.
   *  Public styling hook. */
  readonly loading: 'data-blok-loading';
  /** The loading skeleton overlay (a wrapper child, never inside the redactor). */
  readonly loadingSkeleton: 'data-blok-loading-skeleton';
  /** One skeleton row; the value is its kind: heading | paragraph | list. */
  readonly skeletonBar: 'data-blok-skeleton-bar';
  /** On a block holder while Ask AI holds space next to it. The value lists the
   *  sides: `end`, `start`, or both. Sizes come from `--blok-ai-gap` / `--blok-ai-gap-start`. */
  readonly aiGap: 'data-blok-ai-gap';
  /** On a block holder the Ask AI bar sits in place of. Its content is hidden meanwhile. */
  readonly aiReplaced: 'data-blok-ai-replaced';
  /** On the empty block Ask AI's new content replaces: it takes no room until the run deletes it. */
  readonly aiConsumed: 'data-blok-ai-consumed';
  /** On the holder of a block whose stylesheet is still loading. It takes no room until the sheet is in. */
  readonly awaitsStyles: 'data-blok-awaits-styles';
  /** On a block holder whose content an Ask AI rewrite preview covers. */
  readonly aiRewriting: 'data-blok-ai-rewriting';
  /** One Ask AI live preview box (a wrapper child, never inside the redactor). */
  readonly aiPreview: 'data-blok-ai-preview';
  /** One shimmer slot in an Ask AI preview; the value is its kind: heading | line | short. */
  readonly aiSlot: 'data-blok-ai-slot';
  /** Blok version number stamped on the editor wrapper (e.g. '1.10.0', 'dev').
   *  Consumed by browser extensions to identify the running version. */
  readonly version: 'data-blok-version';

  // Block Identifiers

  /** Block unique identifier */
  readonly id: 'data-blok-id';
  readonly pageId: 'data-blok-page-id';
  /** Block component/tool type */
  readonly component: 'data-blok-component';
  /** Tool type attribute */
  readonly tool: 'data-blok-tool';
  readonly blockContextMenu: 'data-blok-block-context-menu';
  /** Block nesting depth (derived from the parentId chain) */
  readonly depth: 'data-blok-depth';
  /** Flat list-nesting indentation level (0 = root); tool-agnostic, mirrors list depth */
  readonly indent: 'data-blok-indent';
  /** Header tool's heading level (1-6). Public styling hook — keyed by level rather
   *  than by tag name, so a level remapped to a custom tag via `levelOverrides[n].tag`
   *  (types/tools/header.d.ts) still matches its level's typography rules. */
  readonly headingLevel: 'data-blok-heading-level';

  // Global States

  /** Element is hidden from view */
  readonly hidden: 'data-blok-hidden';
  /** Element is disabled and non-interactive */
  readonly disabled: 'data-blok-disabled';
  /** Element is focused via keyboard navigation */
  readonly focused: 'data-blok-focused';
  /**
   * On document.activeElement, kept there by input-modality.ts. Every
   * modality-gated focus rule names it, so a modality switch restyles one
   * element. Never saved.
   */
  readonly focusMark: 'data-blok-focus-mark';
  /** On a popover once a navigation key moved its cursor; gates the focus ring */
  readonly keyboardNavigated: 'data-blok-keyboard-navigated';
  /** Block is selected */
  readonly selected: 'data-blok-selected';
  /** On a part of a block that acts on its own press (a picture, a card), so a press on it never selects the block */
  readonly ownClick: 'data-blok-own-click';
  /** On the element painting a block's background color: "block" (a padded text tool) or "line" (the element is its text line). Shapes the fill. */
  readonly blockFill: 'data-blok-block-fill';
  /** On a block's spotlight target while it is being pointed out (Show in the failed-image notice) */
  readonly spotlight: 'data-blok-spotlight';
  /** Marks the element inside a block that Show points at, e.g. the image's error card */
  readonly spotlightTarget: 'data-blok-spotlight-target';
  /** Marks the control inside a spotlight target that receives focus, e.g. Retry */
  readonly spotlightFocus: 'data-blok-spotlight-focus';
  /** Block is stretched */
  readonly stretched: 'data-blok-stretched';
  /**
   * On a tool's root: its rounded frame spans the column, so the selection plate
   * shares a centre with it (main.css). The tool also declares `frameRadius`.
   */
  readonly frameSpans: 'data-blok-frame-spans';
  /** Editor or element is empty */
  readonly empty: 'data-blok-empty';
  /** Sides ("start", "end" or both) where a mark's background fill touches another fill. Never saved. */
  readonly markJoined: 'data-blok-mark-joined';
  /** Present on the editor wrapper while read-only mode is active.
   *  Public styling hook — lets hosts key rules off the editing state
   *  without JS. Deliberately does NOT collapse the gutter: plain
   *  read-only still shows the block-hover copy-link control there, and
   *  in-place readOnly.set() flips must not shift the layout. */
  readonly readonly: 'data-blok-readonly';
  /** Present on the editor wrapper while read-only mode hides ALL editor
   *  controls (readOnly: { hideControls: true }). Public styling hook —
   *  drives the gutter auto-collapse for genuinely chromeless read-only. */
  readonly controlsHidden: 'data-blok-controls-hidden';
  /** Present on the editor wrapper when config.hideToolbar is true.
   *  Public styling hook — drives the gutter auto-collapse (the gutter
   *  exists solely to house the toolbar's +/⠿ controls). */
  readonly toolbarHidden: 'data-blok-toolbar-hidden';
  /**
   * On a block holder: that block gets no block controls (+ and drag handle).
   * A full database row page sets it on its database's holder.
   */
  readonly noControls: 'data-blok-no-controls';
  /** Which gutter the floating block controls occupy: 'left' (default,
   *  inline-start) or 'right' (inline-end). Written on the editor wrapper from
   *  config.toolbarPosition and kept in sync by `toolbar.setPosition()`.
   *  Public styling hook — drives the gutter swap and the actions-bar side. */
  readonly toolbarPosition: 'data-blok-toolbar-position';

  // Editor Modes

  /** Content alignment mode (left, center, right) */
  readonly contentAlign: 'data-blok-content-align';
  /** Right-to-left mode */
  readonly rtl: 'data-blok-rtl';
  /** Editor content width mode (present with value "full" for wide mode; absent = narrow) */
  readonly width: 'data-blok-width';
  /** Present on the editor wrapper when config.style.nativeSelection is true.
   *  Public styling hook — disables Blok's ::selection repaint (preflight.css)
   *  and re-points the fake-background highlight at the UA Highlight color
   *  (colors.css), so selection falls back to native/host-defined colors. */
  readonly nativeSelection: 'data-blok-native-selection';
  /** Present on the editor wrapper while a cross-block TEXT selection is painted.
   *  Suppresses the engine's own ::selection paint (main.css) so the
   *  ::highlight() sub-ranges are the only thing drawn — Chromium and Firefox
   *  paint such a range natively too and would otherwise double it up. */
  readonly crossSelection: 'data-blok-cross-selection';

  // Page title

  /** Page title header root (icon row + title) */
  readonly pageHeader: 'data-blok-page-header';
  /** Editable page title */
  readonly pageTitle: 'data-blok-page-title';
  /** Row above the title holding the icon or "Add icon" */
  readonly pageIconRow: 'data-blok-page-icon-row';
  /** Page icon button */
  readonly pageIcon: 'data-blok-page-icon';
  /** "Add icon" button */
  readonly pageAddIcon: 'data-blok-page-add-icon';
  /** "Add cover" button, in the row over the title */
  readonly pageAddCover: 'data-blok-page-add-cover';
  /** Page cover strip above the title (`TitleConfig.cover`) */
  readonly pageCover: 'data-blok-page-cover';
  /** A gallery cover's fill inside the strip */
  readonly pageCoverFill: 'data-blok-page-cover-fill';
  /** Gallery id on a cover fill or a gallery tile; page-title.css paints each id */
  readonly pageCoverId: 'data-blok-page-cover-id';
  /** The Change / Reposition button group on the cover */
  readonly pageCoverControls: 'data-blok-page-cover-controls';
  /** "Drag image to reposition" pill */
  readonly pageCoverHint: 'data-blok-page-cover-hint';
  /** On the strip while the cover image is being repositioned */
  readonly pageCoverRepositioning: 'data-blok-page-cover-repositioning';
  /** On the strip while its picker is open */
  readonly pageCoverOpen: 'data-blok-page-cover-open';
  /** Cover picker card (Gallery, Upload, Link) */
  readonly pageCoverPicker: 'data-blok-page-cover-picker';
  /** Gallery grid inside the cover picker */
  readonly pageCoverGallery: 'data-blok-page-cover-gallery';
  /** Remove button in the cover picker */
  readonly pageCoverRemove: 'data-blok-page-cover-remove';
  /** A button the page's first block puts in the row over the title; the value is its name */
  readonly pageHeaderAction: 'data-blok-page-header-action';
  /** On the page header while the page's first block is a full-page database */
  readonly pageFullDatabase: 'data-blok-page-full-database';

  // Drag and Drop

  /** Block is being dragged */
  readonly dragging: 'data-blok-dragging';
  /** Multiple blocks being dragged */
  readonly draggingMulti: 'data-blok-dragging-multi';
  /** On each dragged block's holder while a drag runs */
  readonly dragSource: 'data-blok-drag-source';
  /** On the parts of the editor near the pointer while a drag runs: they show `grabbing` */
  readonly dragCursor: 'data-blok-drag-cursor';
  /** Block is being duplicated (Alt+drag) */
  readonly duplicating: 'data-blok-duplicating';
  /** Drag handle element */
  readonly dragHandle: 'data-blok-drag-handle';
  /** A part of a block that drags the block like its handle (a page block's title) */
  readonly dragSurface: 'data-blok-drag-surface';

  // Toolbar

  /** Toolbar element */
  readonly toolbar: 'data-blok-toolbar';
  /** The floating block-controls bar (plus button + drag/settings handle)
   *  inside the toolbar. Public styling hook — the side it docks to is driven
   *  from the wrapper's `data-blok-toolbar-position`. */
  readonly toolbarActions: 'data-blok-toolbar-actions';
  /** On the toolbar content: flips between "a" and "b" to fade the gutter in again on each new block. */
  readonly gutterFade: 'data-blok-gutter-fade';
  /** On a copy of the gutter that fades out where the gutter just was. */
  readonly toolbarGhost: 'data-blok-toolbar-ghost';
  /** On a tool's sideways scroller, a direct child of its tool root: the + and
   *  drag handles ride its scroll while the toolbar is open on the block. */
  readonly toolbarScroller: 'data-blok-toolbar-scroller';
  /** On the holder of the block the toolbar is open on. */
  readonly toolbarTarget: 'data-blok-toolbar-target';
  /** On the actions bar while it rides a toolbar scroller. */
  readonly toolbarRiding: 'data-blok-toolbar-riding';
  /** Settings toggler button */
  readonly settingsToggler: 'data-blok-settings-toggler';
  /** Toolbox is open */
  readonly toolboxOpened: 'data-blok-toolbox-opened';
  /** Block settings is open */
  readonly blockSettingsOpened: 'data-blok-block-settings-opened';
  /** Element is opened (generic) */
  readonly opened: 'data-blok-opened';

  // Popover Container

  /** Root popover element */
  readonly popover: 'data-blok-popover';
  /** Popover container wrapper */
  readonly popoverContainer: 'data-blok-popover-container';
  /** Popover items list */
  readonly popoverItems: 'data-blok-popover-items';
  /** Popover items list laid out as a grid: the value is the column count */
  readonly popoverColumns: 'data-blok-popover-columns';
  /** An item's own scroll area inside the popover items: the popover scrollbar tracks it, and what sits above it stays put */
  readonly popoverScroller: 'data-blok-popover-scroller';
  /** Custom, engine-independent scrollbar thumb overlaid on the popover items */
  readonly popoverScrollbar: 'data-blok-popover-scrollbar';
  /** Stamped on the custom scrollbar thumb while it is being dragged (keeps it revealed) */
  readonly popoverScrollbarDragging: 'data-blok-dragging';
  /** Blok's own scrollbar thumb, drawn over a card's edge (utils/scroll-thumb.ts) */
  readonly scrollThumb: 'data-blok-scroll-thumb';
  /** A scroll area whose native scrollbar is hidden because a scroll thumb stands in for it */
  readonly thumbScroller: 'data-blok-thumb-scroller';
  /** The card a scroll thumb is drawn in: positioned for the thumb unless it is a top-layer popover */
  readonly thumbHost: 'data-blok-thumb-host';
  /** Stamped on a scroll container while it is actively scrolling (reveals the auto-hidden scrollbar thumb) */
  readonly scrolling: 'data-blok-scrolling';
  /** Popover overlay element */
  readonly popoverOverlay: 'data-blok-popover-overlay';
  /** A popover drawn as a sheet from the bottom of the window. `full`: over its whole height */
  readonly popoverSheet: 'data-blok-popover-sheet';
  /** The handle and the header of a sheet */
  readonly popoverSheetHead: 'data-blok-popover-sheet-head';
  /** A finger moves the sheet now */
  readonly popoverSheetPulled: 'data-blok-popover-sheet-pulled';
  /** The bar of tools over the keyboard of a phone */
  readonly mobileBar: 'data-blok-mobile-bar';
  readonly mobileBarTools: 'data-blok-mobile-bar-tools';
  readonly phoneBlockMenu: 'data-blok-phone-block-menu';
  readonly inlineToolbarBar: 'data-blok-inline-toolbar-bar';
  /** The bar at the top of a sheet */
  readonly popoverSheetHandle: 'data-blok-popover-sheet-handle';
  /** The place of a row in its card on a sheet: first, middle, last or only */
  readonly popoverSheetRow: 'data-blok-popover-sheet-row';
  readonly popoverSheetList: 'data-blok-popover-sheet-list';
  /** A row on a sheet with no icon before its name */
  readonly popoverSheetRowPlain: 'data-blok-popover-sheet-row-plain';

  /** Shows the rows of a sheet as tiles in two columns */
  readonly popoverSheetTiles: 'data-blok-popover-sheet-tiles';
  /** Popover custom content area */
  readonly popoverCustomContent: 'data-blok-popover-custom-content';
  /** Popover custom class */
  readonly popoverCustomClass: 'data-blok-popover-custom-class';
  /** Inline popover variant */
  readonly popoverInline: 'data-blok-popover-inline';
  /** Popover is open */
  readonly popoverOpened: 'data-blok-popover-opened';
  /** Popover opens upward */
  readonly popoverOpenTop: 'data-blok-popover-open-top';
  /** Popover opens leftward */
  readonly popoverOpenLeft: 'data-blok-popover-open-left';

  // Popover Nesting

  /** Nested popover indicator */
  readonly nested: 'data-blok-nested';
  /** Nesting level value */
  readonly nestedLevel: 'data-blok-nested-level';
  /** Group label for promoted search results from nested children */
  readonly promotedGroupLabel: 'data-blok-promoted-group-label';
  /** A nested child shown in the host menu's search results. The convert-menu styles skip it, so the host keeps its own layout. */
  readonly promotedItem: 'data-blok-promoted-item';
  /** Group label for top-level matches in search results */
  readonly topLevelGroupLabel: 'data-blok-top-level-group-label';
  /** A menu's section label. The menu stylesheet sets its gaps. Value "after-line": it sits right under a line. */
  readonly menuLabel: 'data-blok-menu-label';
  /** A group's line drawn inside the section label it opens. */
  readonly menuLine: 'data-blok-menu-line';
  /** On an Html item's element: it opens a labeled group, so the popover line before it sits 9 under the last row. */
  readonly menuGroupStart: 'data-blok-menu-group-start';

  // Popover Header

  /** Header container */
  readonly popoverHeader: 'data-blok-popover-header';
  /** Header text element */
  readonly popoverHeaderText: 'data-blok-popover-header-text';
  /** Back button in nested popover */
  readonly popoverHeaderBackButton: 'data-blok-popover-header-back-button';
  /** Popover header close button */
  readonly popoverHeaderClose: 'data-blok-popover-header-close';

  // Popover Items

  /** Item container */
  readonly popoverItem: 'data-blok-popover-item';
  /** Item icon wrapper */
  readonly popoverItemIcon: 'data-blok-popover-item-icon';
  /** Chevron icon for nested items */
  readonly popoverItemIconChevronRight: 'data-blok-popover-item-icon-chevron-right';
  /** The "…" that opens a row's submenu on click (children.moreButton). */
  readonly popoverItemMore: 'data-blok-popover-item-more';
  /** Item title text */
  readonly popoverItemTitle: 'data-blok-popover-item-title';
  /** Item secondary title */
  readonly popoverItemSecondaryTitle: 'data-blok-popover-item-secondary-title';
  /** Item's current value, before the chevron (valueLabel) */
  readonly popoverItemValue: 'data-blok-popover-item-value';
  /** A dropdown item's value and chevron, drawn as one button */
  readonly popoverItemDropdownButton: 'data-blok-popover-item-dropdown-button';
  /** Lies over a popover while a click-only list of one of its items is open */
  readonly popoverCover: 'data-blok-popover-cover';
  /** A grey line under the item's title (description) */
  readonly popoverItemDescription: 'data-blok-popover-item-description';
  readonly popoverItemSearchSuffix: 'data-blok-popover-item-search-suffix';
  /** On every direct child of a destructive item: the red-row rule keys on it, as `:hover > *` restyles all below a hovered element */
  readonly popoverItemDestructivePart: 'data-blok-popover-item-destructive-part';
  /** Item is active/selected */
  readonly popoverItemActive: 'data-blok-popover-item-active';
  /** A sortable row's group; rows that share it drag among each other. */
  readonly popoverItemSortable: 'data-blok-popover-item-sortable';
  /** A sortable row's ⋮⋮, before its icon */
  readonly popoverItemHandle: 'data-blok-popover-item-handle';
  /** A fixed row's room for a handle, so its icon lines up with the sortable rows' */
  readonly popoverItemHandleSpace: 'data-blok-popover-item-handle-space';
  /** Item's child menu is currently open — keeps the trigger looking selected */
  readonly popoverItemChildrenOpen: 'data-blok-popover-item-children-open';
  /** Confirmation state */
  readonly popoverItemConfirmation: 'data-blok-popover-item-confirmation';
  /** Disable hover styling */
  readonly popoverItemNoHover: 'data-blok-popover-item-no-hover';
  /** Disable focus handling */
  readonly popoverItemNoFocus: 'data-blok-popover-item-no-focus';
  /** Destructive action item (e.g. delete) */
  readonly popoverItemDestructive: 'data-blok-popover-item-destructive';
  /** Separator item */
  readonly popoverItemSeparator: 'data-blok-popover-item-separator';
  /** Separator line element */
  readonly popoverItemSeparatorLine: 'data-blok-popover-item-separator-line';
  /** An HTML item that sits right after a separator item */
  readonly popoverItemAfterSeparator: 'data-blok-popover-item-after-separator';
  /** HTML-based item */
  readonly popoverItemHtml: 'data-blok-popover-item-html';
  /** The shared color picker; the card that holds it grows to fit it */
  readonly colorPicker: 'data-blok-color-picker';
  /** The rows or tiles of one group of a color picker */
  readonly colorRows: 'data-blok-color-rows';
  /** Item has child menu */
  readonly hasChildren: 'data-blok-has-children';
  /** Item name identifier */
  readonly itemName: 'data-blok-item-name';
  /** No search results shown */
  readonly nothingFoundDisplayed: 'data-blok-nothing-found-displayed';

  // Overlay / Selection

  /** Selection overlay */
  readonly overlay: 'data-blok-overlay';
  /** Overlay container */
  readonly overlayContainer: 'data-blok-overlay-container';
  /** Selection rectangle */
  readonly overlayRectangle: 'data-blok-overlay-rectangle';
  /** Overlay is hidden */
  readonly overlayHidden: 'data-blok-overlay-hidden';
  /** Fake cursor indicator */
  readonly fakeCursor: 'data-blok-fake-cursor';
  /** Fake background for selection */
  readonly fakeBackground: 'data-blok-fake-background';

  // Scroll

  /** Auto-scroll zone (top/bottom) */
  readonly scrollZone: 'data-blok-scroll-zone';
  /** Scroll is locked */
  readonly scrollLocked: 'data-blok-scroll-locked';
  /** Hard scroll lock */
  readonly scrollLockedHard: 'data-blok-scroll-locked-hard';

  // Caret

  /** Shadow caret element */
  readonly shadowCaret: 'data-blok-shadow-caret';

  // Placeholders

  /** Placeholder text */
  readonly placeholder: 'data-blok-placeholder';
  /** Active placeholder text */
  readonly placeholderActive: 'data-blok-placeholder-active';

  // Columns Layout

  /** The columns row rendered by the column_list tool (the flex container).
   *  Public styling hook — its direct `[data-blok-element]` children are the
   *  column holders, whose shrink floor reads `--blok-column-min-width` and
   *  whose gutter reads `--blok-column-gutter`. */
  readonly columns: 'data-blok-columns';
  /** A single column inside a columns row. */
  readonly column: 'data-blok-column';
  /** Drag-to-resize separator between two adjacent columns. Present only in
   *  edit mode — the separators ARE the gutter there. */
  readonly columnResizer: 'data-blok-column-resizer';
  /** On a block holder while a side handle of its video or embed is held. Notion reads the text cursor beside the frame. */
  readonly sideResizing: 'data-blok-side-resizing';
  /** Present on a columns row whose gutter comes from the container's own
   *  column-gap instead of from resizer elements. Set in read-only mode, where
   *  no resizers are built — the discriminator between an editable row and a
   *  published one. */
  readonly columnsStaticGutter: 'data-blok-columns-static-gutter';

  // Nested Blocks

  /** Container that hosts nested block holders (table cells, toggle/callout/header children).
   *  Used as a universal guard: before moving a block holder via appendChild,
   *  check `holder.closest([nestedBlocks])` — if truthy, the holder is already
   *  claimed by another container and must not be stolen. */
  readonly nestedBlocks: 'data-blok-nested-blocks';

  /** A drop zone. Empty value: an empty container's placeholder (an empty
   *  tab); while the block's own holder shows one without the `hidden` class,
   *  a drop on the block nests the dragged blocks as its first children.
   *  A block id (a tab pill): a drop on the zone appends the dragged blocks
   *  as the LAST children of that block. */
  readonly dropInto: 'data-blok-drop-into';

  /** Set by core on a named drop zone while it is the drop target. */
  readonly dropIntoActive: 'data-blok-drop-into-active';

  /** A page id, on a part a dragged block can move into: a page block's tool
   *  root, or a breadcrumb crumb. The page's body lives in another document,
   *  so the drop moves the blocks there through the page tool's hooks. */
  readonly dropPage: 'data-blok-drop-page';

  /** Set by core on the holder of the container a drag would drop into.
   *  Empty while shown, `leaving` while it fades out. */
  readonly dropParent: 'data-blok-drop-parent';

  /** A container's empty-state hint that stands in for its first child block
   *  (empty tab, empty toggle body). It is not a block, so hovering or pressing
   *  it shows no block toolbar; the block a click creates gets its own. */
  readonly childStandIn: 'data-blok-child-stand-in';

  // Mutation Tracking

  /** Element excluded from mutation tracking */
  readonly mutationFree: 'data-blok-mutation-free';

  // Tool Chrome

  /** Tool UI inside a block that is not the user's content (a list marker, a
   *  checkbox, a code block's language button and line numbers). `Block.isEmpty`
   *  and the block's copied HTML skip it. Never put it on an element that holds
   *  child blocks or the user's text: that content would be skipped too. */
  readonly chrome: 'data-blok-chrome';

  /** A block holder whose tool declares `isAnnotation` (a comment thread), or
   *  a tool's own UI that shows one. Hidden, and find never searches it. */
  readonly annotation: 'data-blok-annotation';

  // Keyboard Ownership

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
  readonly keyboardOwner: 'data-blok-keyboard-owner';
  /** Marks an editable field that saves plain text, like an audio title.
   *  The inline toolbar never opens inside it and format shortcuts do
   *  nothing there. Public authoring hook. */
  readonly plainText: 'data-blok-plain-text';
  /** Marks a field that saves on blur, like a caption. An undo or redo key
   *  pressed in it blurs it first, so its typing lands as its own step and
   *  that step is the one undone. Public authoring hook. */
  readonly draftField: 'data-blok-draft-field';
  /** Marks a subtree whose right-click belongs to the tool: Blok's block
   *  menu stands down inside it, so a tool's own context menu (a database
   *  view tab's menu) is not replaced by the block menu. Public authoring hook. */
  readonly contextMenuOwner: 'data-blok-context-menu-owner';
  /** Marks a subtree whose links belong to the tool: Blok's link hover card
   *  and link-click navigation stand down inside it. For a link the tool opens
   *  and previews itself (the page block). Public authoring hook. */
  readonly linkOwner: 'data-blok-link-owner';
  /** On a tool root: a selected or flashed block draws no plate over its whole
   *  box. Instead each direct child marked `platePart` gets its own plate, 2px
   *  inside the part (a database's title row and its view). A direct child may
   *  carry this mark too, so its own children can be parts: one level only.
   *  Public authoring hook. */
  readonly plateParts: 'data-blok-plate-parts';
  /** A part inside a block that shows its own + and ⋮⋮ (a database row). While
   *  the pointer is on it, the block toolbar hides, so only the innermost set of
   *  controls shows, as in Notion. Public authoring hook. */
  readonly ownControls: 'data-blok-own-controls';
  /** A direct child of a `plateParts` element that gets its own plate. */
  readonly platePart: 'data-blok-plate-part';
  /** On a `platePart`: the part is a framed picture or player (with its caption).
   *  Its plate hugs it, 6px out, with the corner of its frame (`frameRadius`) plus 6. */
  readonly plateHug: 'data-blok-plate-hug';
  /** On a part inside a block: a drag of the block shows only this part in its
   *  ghost (a database's view, as Notion's ghost is the table alone).
   *  Public authoring hook. */
  readonly dragGhost: 'data-blok-drag-ghost';
  /** On a tool root: keep the flat 4 plate corner over the tool's rounded frame,
   *  as Notion does for a bookmark and an audio player (USER, 2026-12-15). */
  readonly plateFlat: 'data-blok-plate-flat';
  /** Marks a subtree whose items the tool selects itself (cards, events).
   *  A Shift-click inside it is not a block range. A lasso from the page
   *  margin that crosses only this block and reaches the subtree fires a
   *  cancelable `blok-lasso` CustomEvent on it, with `detail.rect` the band
   *  in client coordinates `{ left, top, right, bottom }`. If the tool calls
   *  preventDefault, the block is not selected; otherwise it is, as before.
   *  `detail.rect` is null once the band grows past the block again.
   *  Public authoring hook. */
  readonly selectionOwner: 'data-blok-selection-owner';
  /** On a tool's subtree while it runs a pointer drag of its own that began
   *  inside it (a table cell range). Blok's cross-block text and block
   *  selection stand down for the rest of that drag. */
  readonly gestureOwner: 'data-blok-gesture-owner';
  /** On a tool's own element while it holds a selection of its own with no
   *  caret (a table cell range). The value is that selection as JSON; undo
   *  and redo hand it back to the tool's `restoreHistorySelection`. */
  readonly toolSelection: 'data-blok-tool-selection';

  // Navigation

  /** Block has navigation focus */
  readonly navigationFocused: 'data-blok-navigation-focused';
  /** Flipper navigation target */
  readonly flipperNavigationTarget: 'data-blok-flipper-navigation-target';

  // Inline Toolbar

  /** Inline toolbar enabled on external element */
  readonly inlineToolbar: 'data-blok-inline-toolbar';

  // Link Tool

  /** Link tool is active */
  readonly linkToolActive: 'data-blok-link-tool-active';
  /** Link tool unlink mode */
  readonly linkToolUnlink: 'data-blok-link-tool-unlink';
  /** Link tool input is opened */
  readonly linkToolInputOpened: 'data-blok-link-tool-input-opened';

  // Bold Tool

  /** Bold collapsed length tracking */
  readonly boldCollapsedLength: 'data-blok-bold-collapsed-length';
  /** Bold collapsed active state */
  readonly boldCollapsedActive: 'data-blok-bold-collapsed-active';
  /** Bold previous length tracking */
  readonly boldPrevLength: 'data-blok-bold-prev-length';
  /** Bold leading whitespace */
  readonly boldLeadingWs: 'data-blok-bold-leading-ws';
  /** Bold marker */
  readonly boldMarker: 'data-blok-bold-marker';

  // Tooltip

  /** Tooltip is shown */
  readonly shown: 'data-blok-shown';
  /** Tooltip placement */
  readonly placement: 'data-blok-placement';

  // Notifier

  /** Bounce in animation */
  readonly bounceIn: 'data-blok-bounce-in';

  // Announcer (Accessibility)

  /** Live region announcer */
  readonly announcer: 'data-blok-announcer';

  // Stub Block

  /** Stub block element */
  readonly stub: 'data-blok-stub';
  /** Stub info section */
  readonly stubInfo: 'data-blok-stub-info';
  /** Stub title */
  readonly stubTitle: 'data-blok-stub-title';
  /** Stub subtitle */
  readonly stubSubtitle: 'data-blok-stub-subtitle';

  // Slash Search

  /** Slash search active on content editable */
  readonly slashSearch: 'data-blok-slash-search';

  // Testing

  /** Test identifier (for E2E tests) */
  readonly testid: 'data-blok-testid';
  /** Force hover state (for tests/storybook) */
  readonly forceHover: 'data-blok-force-hover';
};

/**
 * Type for DATA_ATTR keys
 */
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
export const createSelector: (attr: DataAttrValue, value?: string | boolean) => string;
