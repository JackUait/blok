/**
 * Architectural enforcement: root floating surfaces have one explicit
 * coordinate-space and movement-lifecycle contract.
 *
 * Discovery is syntax-aware. The analyzer follows ordinary root/style aliases,
 * computed properties, local mount helpers, constructor aliases, dynamic style
 * APIs, and TSX. Exact bidirectional registries turn every newly discovered
 * path into a mandatory review point instead of a silently growing allowlist.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  analyzeFloatingSource,
  type FloatingEvidence,
  type FloatingEvidenceKind,
} from './floating-positioning-analyzer';

const SRC_DIR = resolve(__dirname, '../../../src');

const collectSourceFiles = (dir: string): string[] => readdirSync(dir).flatMap((entry) => {
  const fullPath = join(dir, entry);

  if (statSync(fullPath).isDirectory()) {
    return collectSourceFiles(fullPath);
  }

  const isTypeScript = fullPath.endsWith('.ts') || fullPath.endsWith('.tsx');
  const isStory = fullPath.endsWith('.stories.ts') || fullPath.endsWith('.stories.tsx');

  return isTypeScript && !isStory ? [fullPath] : [];
});

interface SourceAnalysis {
  source: string;
  evidence: FloatingEvidence[];
}

const analyses = new Map<string, SourceAnalysis>(
  collectSourceFiles(SRC_DIR)
    .map((file): [string, SourceAnalysis] => {
      const relPath = relative(SRC_DIR, file);
      const source = readFileSync(file, 'utf8');

      return [relPath, {
        source,
        evidence: analyzeFloatingSource(source, relPath),
      }];
    })
    .filter(([relPath]) =>
      !relPath.startsWith('playground/')
      && !relPath.startsWith('stories/'))
);

const hasEvidence = (
  analysis: SourceAnalysis,
  kind: FloatingEvidenceKind
): boolean => analysis.evidence.some((item) => item.kind === kind);

const filesWith = (kind: FloatingEvidenceKind): string[] => [...analyses]
  .filter(([, analysis]) => hasEvidence(analysis, kind))
  .map(([relPath]) => relPath)
  .sort();

const filesWithAll = (...kinds: FloatingEvidenceKind[]): string[] => [...analyses]
  .filter(([, analysis]) => kinds.every((kind) => hasEvidence(analysis, kind)))
  .map(([relPath]) => relPath)
  .sort();

const expectExactReasonedClassification = (
  discovered: string[],
  classifications: Record<string, string>
): void => {
  expect(discovered).toEqual(Object.keys(classifications).sort());

  Object.entries(classifications).forEach(([relPath, reason]) => {
    expect(reason.length, `${relPath} needs a meaningful classification`)
      .toBeGreaterThan(40);
  });
};

/** Every physical document-root mount and its non-positioning or safe contract. */
const ROOT_MOUNT_CLASSIFICATIONS: Record<string, string> = {
  'tools/file/pptx/renderer/SlideRenderer.ts': 'Parks a pptx slide off-screen on body while it is drawn so its text can be measured; not a floating surface.',
  'tools/file/pptx/renderer/TextRenderer.ts': 'Parks a pptx paragraph root off-screen on body for one text measurement; not a floating surface.',
  'components/modules/blockEvents/composers/emojiTrigger.ts': 'Mount owner for the inline ":" menu, which is the tracked emoji-picker root surface.',
  'components/utils/highlight-inheritance.ts': 'Mounts an unstyled probe on html for one synchronous getComputedStyle read, then removes it; not a floating surface.',
  'components/modules/drag/DragController.ts':'Pointer-following drag preview; coordinates refresh on every pointer move.',
  'components/ui/toolbox-preview.ts': 'Top-layer toolbox hover card placed beside the menu on each row change; it follows its row when the menu list scrolls and closes on any other scroll.',
  'components/modules/pageTitle/icon-control.ts': 'Mount owner for the tracked emoji-picker root surface (page title icon).',
  'components/modules/assistant/assistant-bar.ts': 'Assistant prompt bar, fixed in the top layer over a gap it holds under its anchor block holder (gap.ts). The assistant module re-places it from the holder and content-column rects on scroll, resize, ResizeObserver, block removal and gap changes; no collision calculation.',
  'components/modules/find/index.ts': 'Find bar is fixed to the window at the host-configured placement and promoted to the top layer while open; find.css places it, no JS coordinates.',
  'components/utils/announcer.ts': 'Visually hidden ARIA live region with no element anchor or collision boundary.',
  'components/utils/caret/boundaries.ts': 'Synchronous hidden text-measurement node removed before control returns.',
  'components/modules/paste/html-import.ts': 'Hidden scratch editor holder for html.insert, placed off-screen by inline styles and removed when the paste is saved; no anchor or coordinates.',
  'components/utils/leave-banner.ts': 'Modal banner pinned to the top centre of the viewport by fixed CSS classes; no live element anchor, JS coordinates or collision calculation.',
  'components/utils/annotation-card.ts': 'Tracked fixed root surface registered in ROOT_SURFACE_CONTRACTS.',
  'components/utils/link-hover-card.ts': 'Tracked fixed root surface registered in ROOT_SURFACE_CONTRACTS.',
  'components/breadcrumbs/page-menu.ts': 'Breadcrumb page menus: shared root surface registered in ROOT_SURFACE_CONTRACTS.',
  'components/utils/notifier/index.ts': 'Viewport toast region with no live element anchor or collision calculation.',
  'components/utils/overflow-list.ts': 'Shared anchored "N more…" list registered in ROOT_SURFACE_CONTRACTS.',
  'components/utils/popover/popover-abstract.ts': 'Root mount primitive whose desktop subclass owns positioning and tracking.',
  'components/utils/popover/popover-desktop.ts': 'Shared root implementation registered in ROOT_SURFACE_CONTRACTS.',
  'components/utils/tooltip.ts': 'Dismiss-on-scroll fixed surface registered in ROOT_SURFACE_CONTRACTS.',
  'tools/page/hover-preview.ts': 'Shared-placement page preview card registered in ROOT_SURFACE_CONTRACTS.',
  'components/ui/date-mention-card.ts': 'Shared-placement date chip hover card registered in ROOT_SURFACE_CONTRACTS.',
  'components/ui/person-mention-card.ts': 'Tracked fixed root surface registered in ROOT_SURFACE_CONTRACTS: above the chip, which the shared placement cannot do.',
  'tools/page/index.ts': 'Mount owner for the tracked emoji-picker root surface (Edit icon).',
  'tools/audio/cover-picker.ts': 'Shared anchored root surface registered in ROOT_SURFACE_CONTRACTS.',
  'components/modules/pageTitle/cover-control.ts': 'Shared anchored root surface (the page cover picker) registered in ROOT_SURFACE_CONTRACTS.',
  'tools/audio/index.ts': 'Transient styleless download anchor clicked and removed synchronously.',
  'tools/callout/emoji-landing.ts': 'Viewport-sized fixed overlay (inset: 0, pointer-events: none) for one icon landing; removed when the last animation ends or the landing is cancelled. Not a surface positioned against a live anchor.',
  'tools/callout/index.ts': 'Mount owner for the tracked emoji-picker root surface.',
  'tools/database/database-calendar-view.ts': 'Fixed copy of the drop day\'s tint, placed once from the day cell and faded out after a "No date" row lands; removed when the fade ends.',
  'tools/database/database-drop-line.ts': 'Fixed database drop line the drag code places on every pointer move.',
  'tools/database/database-form-question-drag.ts': 'Fixed form drop lines the question drag places in each gap on every pointer move.',
  'tools/database/database-property-type-popover.ts': 'Shared anchored root surface registered in ROOT_SURFACE_CONTRACTS.',
  'tools/database/database-filter-chip.ts': 'The Date filter\'s "Invalid date" message: a fixed top-layer box beside the day field, dismissed on scroll (ROOT_SURFACE_CONTRACTS).',
  'tools/database/database-property-menu.ts': 'Mount owner for the tracked emoji-picker root surface (property icon).',
  'tools/database/database-card-drawer.ts': 'Mount owner for the tracked emoji-picker root surface (row page icon).',
  'tools/database/index.ts': 'Mount owner for the tracked emoji-picker root surface (feed reactions).',
  'tools/image/darkroom/motion.ts': 'Fixed fly-out clone springs once from the frame to the measured block box, then is removed.',
  'tools/image/download.ts': 'Transient styleless download anchor clicked and removed synchronously.',
  'tools/image/tone-sampler.ts': 'Synchronous zero-size probe that reads the root Canvas colour, removed before control returns.',
  'tools/image/ui.ts': 'Viewport modal lightbox, not a surface positioned against a live anchor.',
  'tools/spacer/alignment-guide.ts': 'Pointer-driven fixed guide whose coordinates refresh throughout the drag.',
  'tools/table/table-fullscreen.ts': 'Viewport backdrop behind the full-screen table, not a surface positioned against a live anchor.',
  'tools/table/table-row-col-drag.ts': 'Pointer-following table ghost and indicator refreshed on every pointer move.',
  'tools/tabs/index.ts': 'Mount owner for the tracked emoji-picker root surface (tab Edit icon).',
  'tools/database/database-download.ts': 'Transient styleless download anchor clicked and removed synchronously.',
  'tools/video/index.ts': 'Transient styleless download anchor clicked and removed synchronously.',
};

/**
 * Every file that both reads live geometry and writes top/left is reviewed,
 * even when it is locally contained rather than root mounted.
 */
const MANUAL_POSITION_CLASSIFICATIONS: Record<string, string> = {
  'tools/file/code-view.ts': 'The hover band and minimap window are positioned inside their own scroll box, from that box\'s own lines and scroll offset; nothing floats over other content.',
  'tools/file/pptx/renderer/TextRenderer.ts': 'Measures pptx text and bullet boxes to fit text to its shape; the rects size slide content, they never place a floating element.',
  'tools/image/darkroom/dial.ts': 'Reads its own track rect to turn a pointer into a value; the thumb and fill are placed inside that track in percent. Nothing floats.',
  'tools/image/darkroom/markup-editor.ts': 'Markup selection box and text editor convert the camera plane rect into offsets local to the stage overlay they live in; refresh() re-places them on every camera paint and stage resize.',
  'tools/image/alt-popover.ts': 'The alt field takes the place of its tag: same inline-start and bottom edge, sized from the picture. The shared engine only places beside an anchor, never over it. A position tracker re-places it on scroll and resize.',
  'tools/math/editor.ts': 'The equation editor hangs from the card with no gap: its top on the card bottom, its inline-start on the card edge, as in Notion. A position tracker re-places it on scroll and resize.',
  'tools/image/tone-sampler.ts': 'Reads control and picture rects only to find which pixels sit under each control; it positions nothing.',
  'tools/database/database-card-drawer.ts': 'The side peek handle\'s hint anchor converts the pointer y into an offset local to the handle it lives in; it is placed again on every pointer move and never mounts on body.',
  'tools/database/database-board-view.ts': 'The drag box is a fixed, pointer-events-none rectangle in client coordinates; it is re-placed from the pointer on every move and removed on pointerup. Card rects are read only to pick cards under it.',
  'tools/database/database-chart-view.ts': 'The hint anchor converts the hovered mark rect into offsets local to the chart root it lives in; it is placed again on every hover and never mounts on body.',
  'components/modules/collaboration/presence-carets.ts': 'Remote carets convert a measured Range rect into offsets local to the block holder they are appended to; nothing is written against the root.',
  'components/modules/drag/preview/DragPreview.ts': 'Fixed pointer-following preview; root coordinates refresh on every drag pointer update.',
  'components/modules/assistant/assistant-bar.ts': 'Writes top from the anchor holder\'s bottom plus its gap offset, and left and width from the content column (12px past it on each side); copies the anchor\'s font-size onto the shimmer slots.',
  'components/modules/find/index.ts': 'Stand-in field while the find bar code loads: an invisible 1px input pinned at the window origin (constant 0, not measured geometry), so focus never scrolls and IME candidates stay on screen. It is removed when the bar opens.',
  'components/modules/find/find-motion.ts': 'Hop chip: a transient aria-hidden copy of the selected word. It turns the selection rect into dock-local px once, at open, and is removed when it lands or is interrupted; the bar itself is still placed by find.css.',
  'components/ui/toolbox-preview.ts': 'Fixed hover card reads the menu and row rects on every row change and on menu-list scroll; any other scroll closes it.',
  'components/modules/rectangleSelection.ts': 'Selection rectangle converts pointer coordinates into its measured local overlay container.',
  'components/modules/drag/utils/frozenPaint.ts': 'Fading copy of the drop paint, placed once at the pseudo-elements\' measured spot when the drag ends and removed after 200ms; it never tracks movement.',
  'components/modules/toolbar/inline/toolbar-ghost.ts': 'Fading copy of the inline toolbar, placed once at the toolbar\'s measured spot beside its wrapper and removed within 400ms; it never tracks movement.',
  'components/modules/toolbar/index.ts': 'Editor-owned toolbar wrapper uses locally resolved offsets supplied by the toolbar positioner.',
  'components/modules/toolbar/positioning.ts': 'Toolbar geometry is converted into offsets local to the editor-owned wrapper.',
  'components/utils/link-hover-card.ts': 'Fixed top-layer hover card continuously tracks its live anchor and viewport bounds.',
  'components/ui/person-mention-card.ts': 'Fixed top-layer hover card above its chip, end edges lined up, kept inside the window and tracked.',
  'components/utils/notifier/draw.ts': 'Toast exit ghosts subtract the card rect from each part rect and write offsets inside the card; they fade out and are removed.',
  'components/utils/notifier/dust.ts': 'Each frame the dust canvas subtracts the moving notifier wrapper rect from the closing card rect taken at close, so it stays where the card was; it is removed when the dust settles.',
  'components/utils/popover/anchored-position.ts': 'Shared coordinate-space engine and the only approved root anchored style writer.',
  'components/utils/popover/popover-desktop.ts': 'Shared root popover delegates boundary resolution and continuously tracks movement.',
  'components/utils/overflow-list.ts': 'With placeTop, the fixed "N more…" list writes the top its caller computes from the live anchor rect and its own height, in viewport coordinates; the shared tracker re-runs it on scroll and resize.',
  'components/utils/tooltip.ts': 'Fixed tooltip uses viewport coordinates and intentionally dismisses on capture-phase scroll.',
  'tools/callout/emoji-landing.ts': 'Landing ghosts and dots read the picked glyph, icon and callout rects once at the start and fly in viewport coordinates inside a fixed inset-0 overlay; each is removed within about two seconds and never tracks movement.',
  'tools/callout/emoji-picker/index.ts': 'Fixed-backdrop picker continuously repositions from its live callout anchor.',
  'tools/database/cells/date-editor.ts': 'The Remind menu is placed once beside the date picker when it opens, clamped to the viewport; it lives inside the picker and closes with it.',
  'tools/database/cells/files-editor.ts': 'The table Upload / Link panel is placed once under the files box when it opens, clamped to the viewport; it lives inside the box and closes with it.',
  'tools/database/database-calendar-view.ts': 'The calendar drag box sits in the grid and is re-placed from the grid rect on every pointer move.',
  'tools/database/database-card-drag.ts': 'Fixed pointer-following card ghost refreshes coordinates on every drag pointer move.',
  'tools/database/database-column-drag.ts': 'Fixed pointer-following column ghost refreshes coordinates on every drag pointer move.',
  'tools/database/database-gallery-view.ts': 'Fixed pointer-following gallery card ghost refreshes coordinates on every drag pointer move.',
  'tools/database/database-list-row-drag.ts': 'Fixed pointer-following row ghost refreshes coordinates on every drag pointer move.',
  'tools/database/database-form-question-drag.ts': 'Fixed form drop lines in each card gap, re-placed on every drag pointer move.',
  'tools/database/database-list-view.ts': 'The right-click menu point is placed once at the pointer inside the row, corrected for a transformed ancestor, and removed when the menu closes.',
  'tools/database/database-table-column-drag.ts': 'Fixed pointer-following table header ghost refreshes coordinates on every drag pointer move.',
  'tools/database/database-filter-chip.ts': 'The "Invalid date" message is placed once, left of the day field\'s rect, in viewport coordinates; any scroll, an edit, a redraw or the popover closing removes it.',
  'tools/database/database-comment-mention-menu.ts': 'The "@" menu is placed from the comment box rect and the "@" x on open and on each redraw, in viewport coordinates; any scroll outside it, a blur, Escape or the box closing removes it.',
  'tools/database/database-table-row-drag.ts': 'Fixed pointer-following table row ghost refreshes coordinates on every drag pointer move.',
  'tools/database/database-table-freeze-drag.ts': 'Fixed freeze divider handle, the line and snap line that follow the pointer, placed from the grid and header boxes.',
  'tools/database/database-timeline-view.ts': 'Timeline view bar resize and drag place the bar and indicator inside the timeline track on pointer move.',
  'tools/database/page-layout-builder.ts': 'Layout builder section drag places the dragged preview and drop line from local section rects on pointer move.',
  'tools/database/database-dashboard-editor.ts': 'Dashboard drop line, absolute inside the dashboard root, placed from row and widget rects on every drag pointer move and removed on drop or Escape.',
  'tools/database/database-property-type-popover.ts': 'Add a property re-places itself above or over its button (notion-spec-2 §18.5) after the shared placement; the tracker re-runs it.',
  'tools/spacer/alignment-guide.ts': 'Fixed alignment guide receives fresh viewport coordinates throughout pointer dragging.',
  'tools/table/table-add-controls.ts': 'Add controls convert measured table geometry into offsets local to the table wrapper.',
  'tools/table/table-cell-selection.ts': 'Selection overlay and pill convert cell rects into the table grid local coordinate space.',
  'tools/table/table-corner-drag.ts': 'Corner resize handle converts the grid rect into offsets local to the table wrapper so it tracks the grid as columns are added.',
  'tools/table/table-resize.ts': 'Column-resize handles are placed from stored column widths; measured row rects only build a clip-path in the handle\'s own box so it ignores the pointer where a merged cell covers its border.',
  'tools/table/table-row-col-controls.ts': 'Row and column grips convert cell rects into offsets local to their table overlay; in full screen a column grip whose border scrolled under the header is held fixed at the header\'s measured bottom line.',
  'tools/table/table-row-col-drag.ts': 'Fixed ghost follows pointer coordinates while the local drop indicator uses table offsets.',
  'tools/tabs/strip-dock.ts': 'The landing tray is absolute inside the tab strip it is appended to: its top, inline start and size come from the strip and block rects once, when the tabs lift. The lifted card follows the pointer by a transform. Nothing mounts on body.',
  'tools/video/controls.ts': 'Settings menu converts the gear rect into an offset local to the video figure, re-run on open and resize.',
  'components/modules/assistant/live-preview.ts': 'Ask AI preview boxes sit in the editor wrapper (position: relative) at the anchor holder\'s rect minus the wrapper rect; the assistant module calls relayout() on capture scroll, resize and each committed batch.',
};

/** Dynamic property setters remain exact review points, never silent escapes. */
const DYNAMIC_STYLE_ACCESS_CLASSIFICATIONS: Record<string, string> = {
  'tools/database/database-comment-mention-menu.ts': 'A hidden copy of the comment textarea takes its text styles by name, to find where the "@" sits; it is removed at once.',
  'tools/file/pptx/renderer/TableRenderer.ts': 'Writes a pptx table cell border side picked by name (borderTop…borderLeft); never a coordinate.',
  'tools/image/full-width.ts': 'Writes --_blok-image-bleed-left/right and --blok-image-crop-height custom properties on the image figure; image.css computes layout, never viewport coordinates.',
  'components/modules/collaboration/agent-marker-layer.ts': 'Writes --blok-presence-color on the holder-local agent outline and name flag; presence.css supplies their placement without root mounts or JS coordinates.',
  'components/marks/mark-engine.ts': 'Writes/strips the style properties a MarkSpec declares while applying, splitting and sanitizing marks.',
  'components/modules/find/find-bar.ts': 'Writes the host-configured --blok-find-offset-x/y custom properties, finite numbers only; which window edge they measure from is decided by find.css.',
  'components/modules/find/find-marks.ts': 'Copies five named theme custom properties from the editor onto the page-mounted stroke layer; none set coordinates.',
  'components/modules/paste/excel-class-styles-preprocessor.ts': 'Copies whitelisted class styles onto detached pasted HTML before sanitizing; it never positions live editor DOM.',
  'components/modules/paste/preset-mark-colors-preprocessor.ts': 'Swaps preset mark colours for their tokens on detached pasted HTML; it never positions live editor DOM.',
  'components/modules/collaboration/presence-avatars.ts': 'Writes one presence colour custom property per gutter face, validated hex-only; where the strip sits is decided entirely by presence.css.',
  'components/modules/collaboration/presence-carets.ts': 'Writes one presence colour custom property per caret, validated hex-only; the caret line is shaped entirely by presence.css.',
  'components/modules/drag/DragController.ts': 'Writes drag preview and drop-indicator custom properties on the editor overlay; coordinates are tracked per pointer move.',
  'components/utils/color-migration.ts': 'Writes a validated CSS custom-property name during legacy color migration.',
  'components/utils/notifier/draw.ts': 'Writes notifier CSS custom properties selected by the notifier layout implementation.',
  'components/utils/popover/popover-desktop.ts': 'Writes named popover CSS variables; physical top/left placement stays inventoried separately.',
  'components/utils/popover/popover-inline.ts': 'Writes named inline-popover CSS variables inside its local positioned wrapper.',
  'components/utils/tooltip.ts': 'Writes named tooltip CSS custom properties and dismisses on capture-phase scrolling.',
  'components/modules/assistant/gap.ts': 'Writes the --blok-ai-gap / --blok-ai-gap-start custom properties on a block holder; assistant.css turns them into a holder margin, never a coordinate.',
  'components/modules/assistant/live-preview.ts': 'Copies the anchor holder\'s font-size, font-family and color, and the rewritten field\'s type and padding properties, onto its wrapper-local preview box.',
  'tools/file/docx/props.ts': 'Applies the Word preview\'s run and paragraph CSS maps; keys come from fixed property tables, never from the document, and no key is a position or offset.',
  'tools/file/docx/table.ts': 'Writes per-edge border and padding properties on Word preview table cells from a fixed side list; values are validated lengths and hex colours.',
  'tools/table/table-bleed.ts': 'Writes two named custom properties, how far the editor runs past the table on each side; tables.css turns them into the scroller\'s margins and padding, never a coordinate.',
  'tools/tabs/motion.ts': 'Writes the open tab backdrop\'s start and size inside its strip, as inset-inline-start and width or inset-block-start and height, picked by the way the strip runs; values are the pill\'s own offsets, never viewport coordinates.',
  'tools/table/table-selection-tint.ts': 'Writes four named custom properties, the selection tint\'s insets inside its own block\'s content box; main.css reads them on the selection layer, which is not a floating element.',
  'tools/list/dom-builder.ts': 'Writes the item\'s text colour into --_blok-checklist-ink on the to-do box; checklist.css paints the box line and checked fill with it, never a coordinate.',
  'shared/sanitize-composition.ts': 'Copies the styles a custom inline tool keeps from the detached copy of a text mark to the mark; nothing floats.',
  'tools/database/copy-ghost-radius.ts': 'Copies the board and column custom properties a drag ghost names (preview height, group tint/ring/accent) from its source onto the ghost; none set coordinates.',
  'components/utils/write-if-changed.ts': 'Skips a style write whose value is already there; its one user writes the block-depth custom properties, never a coordinate.',
};

const SHARED_POSITION_CALL_CLASSIFICATIONS: Record<string, string> = {
  'components/utils/popover/anchored-position.ts': 'Defines the shared document and fixed coordinate-space placement adapters.',
  'components/utils/overflow-list.ts': 'Uses shared fixed anchored placement and continuous position tracking.',
  'components/utils/popover/popover-desktop.ts': 'Uses shared boundary resolution and position tracking for root popovers.',
  'tools/audio/cover-picker.ts': 'Uses shared absolute anchored placement and continuous position tracking.',
  'components/modules/pageTitle/cover-control.ts': 'Uses shared absolute anchored placement and continuous position tracking.',
  'tools/database/database-property-type-popover.ts': 'Uses shared fixed anchored placement and continuous position tracking.',
  'tools/image/darkroom/markup-panel.ts': 'Shape picker uses shared fixed placement above its rail button and a position tracker while open.',
  'tools/page/hover-preview.ts': 'Uses shared fixed anchored placement and continuous position tracking.',
  'components/breadcrumbs/page-menu.ts': 'Uses shared fixed anchored placement and continuous position tracking.',
  'components/ui/date-mention-card.ts': 'Uses shared fixed anchored placement and continuous position tracking.',
  'tools/table/table-operations.ts': 'Uses the shared pure resolver for a locally-contained table operation surface.',
};

const CAPTURE_SCROLL_CLASSIFICATIONS: Record<string, string> = {
  'tools/database/database-table-freeze-drag.ts': 'Capture-phase scroll listener finds the row that scrolled under a still pointer and moves its Open pill mark; it places no floating surface.',
  'tools/database/peek-page-pan.ts': 'Capture-phase listener reads only its own pan bar scroll and moves the page by a relative offset; it places no floating surface.',
  'components/utils/touch-hold.ts': 'Capture-phase scroll listener cancels a pending touch long-press drag when any scroller moves; it places no floating surface.',
  'components/modules/collaboration/far-holders.ts': 'Capture-phase scroll listener draws other people\'s marks once their block comes near the window; they are placed inside the block, never at viewport coordinates.',
  'components/modules/drag/DragController.ts': 'Capture-phase scroll listener drops the remembered pointer spot of a file drag, so the next dragover finds its slot again; it places no floating surface.',
  'components/modules/drag/utils/dragCursor.ts': 'Capture-phase scroll listener moves the grabbing cursor to the block that scrolled under a still pointer; it places no floating surface.',
  'components/utils/blocks-span.ts': 'Capture-phase scroll listener, on only during a drag or a selection box, drops the kept reach of the blocks when something inside a block scrolls; it places no floating surface.',
  'components/ui/toolbox-preview.ts': 'Capture-phase scroll listener re-places the toolbox hover card when the menu list scrolls and closes it on any other scroll.',
  'components/utils/tooltip.ts': 'Capture-phase scroll listener intentionally dismisses the snapshot tooltip.',
  'components/utils/scroll-thumb.ts': 'Capture-phase listener catches its own scroll area (scroll does not bubble, and a part inside it may be the one scrolling) and moves the thumb inside its host card; it places no floating surface.',
  'tools/file/preview-scroll-haze.ts': 'Capture-phase listener refreshes local file-preview scroll haze state.',
  'tools/table-of-contents/index.ts': 'Capture-phase listener marks which heading is being read as any scroller moves; the thumb sits at the row offset inside the nav, never at viewport coordinates.',
  'tools/database/database-filter-chip.ts': 'Capture-phase scroll listener dismisses the once-placed "Invalid date" message.',
  'tools/database/database-comment-mention-menu.ts': 'Capture-phase scroll listener closes the "@" menu unless the scroll is its own list.',
  'tools/database/database-timeline-view.ts': 'Capture-phase scroll listener redraws the arrow of a link that is being asked about while the page scrolls behind the "Dependencies" dialog.',
  'tools/table/table-row-col-controls.ts': 'Capture-phase listener catches the full-screen table modal\'s own scroll (scroll does not bubble) and re-places the grips in its overlay, including a column grip held fixed at the header line.',
  'tools/table/table-add-controls.ts': 'Capture-phase listener catches any scroll that moves the table under a still pointer (page, full-screen modal) and, once it stops, shows or hides the + bars; it places no floating surface.',
};

type SurfaceContract = 'shared' | 'popover-core' | 'tracked-manual' | 'dismiss-on-scroll';

const ROOT_SURFACE_CONTRACTS: Record<string, SurfaceContract> = {
  'components/utils/annotation-card.ts': 'tracked-manual',
  'components/utils/link-hover-card.ts': 'tracked-manual',
  'components/utils/overflow-list.ts': 'shared',
  'components/utils/popover/popover-desktop.ts': 'popover-core',
  'components/utils/tooltip.ts': 'dismiss-on-scroll',
  'tools/audio/cover-picker.ts': 'shared',
  'components/modules/pageTitle/cover-control.ts': 'shared',
  'tools/callout/emoji-picker/index.ts': 'tracked-manual',
  'tools/database/database-property-type-popover.ts': 'shared',
  'tools/database/database-filter-chip.ts': 'dismiss-on-scroll',
  'tools/database/database-comment-mention-menu.ts': 'dismiss-on-scroll',
  'tools/image/alt-popover.ts': 'tracked-manual',
  'tools/math/editor.ts': 'tracked-manual',
  'tools/page/hover-preview.ts': 'shared',
  'components/ui/date-mention-card.ts': 'shared',
  'components/ui/person-mention-card.ts': 'tracked-manual',
  'components/breadcrumbs/page-menu.ts': 'shared',
};

const POPOVER_DESKTOP_CONSUMERS = [
  'components/modules/assistant/assistant-bar.ts',
  'components/modules/find/find-bar.ts',
  'components/modules/toolbar/blockSettings.ts',
  'components/ui/toolbox.ts',
  'tools/code/index.ts',
  'tools/database/cells/cell-popover.ts',
  'tools/database/database-card-drawer.ts',
  'tools/database/database-comments.ts',
  'tools/database/database-dashboard-editor.ts',
  'tools/database/database-menu-sheet.ts',
  'tools/database/database-pinned-group-modal.ts',
  'tools/database/database-property-menu.ts',
  'tools/database/database-rollup-setup.ts',
  'tools/database/database-tab-bar.ts',
  'tools/database/database-table-menus.ts',
  'tools/database/database-view-popover.ts',
  'tools/database/index.ts',
  'tools/database/page-layout-builder.ts',
  'tools/link/paste-menu/controller.ts',
  'tools/page/page-picker.ts',
  'tools/table/table-cell-selection.ts',
  'tools/table/table-row-col-popover.ts',
  'tools/tabs/index.ts',
].sort();

const TRACKED_VIRTUAL_POSITION_CLASSIFICATIONS: Record<string, string> = {
  'components/modules/blockEvents/composers/pageReferenceTrigger.ts': 'Caret rectangle for the inline "@" / "[[" page reference picker tracks the active block holder while open.',
  'components/modules/toolbar/blockSettings.ts': 'Context-menu and keyboard rectangles track the active block holder.',
  'components/ui/toolbox.ts': 'Caret and slash-search rectangles track the current block holder.',
  'components/utils/popover/popover-sheet.ts': 'A sheet stands at the foot of the window: the rect only names its opener, and the context ties the sheet to that element.',
  'tools/database/cells/cell-popover.ts': 'A table cell editor covers its cell: the 1px-grown cell rect tracks the cell element.',
  'tools/database/cells/options-editor.ts': 'An option row\'s menu tracks the options list, which outlives the row it opened from when an edit redraws the list.',
  'tools/database/database-card-drawer.ts': 'The page ⋯ menu takes its button\'s rect, moved in to stay 12px from the window: the rect tracks the button.',
  'tools/database/database-comments.ts': 'A calendar event\'s comment box hangs off its week row\'s right edge: the zero-width edge rect tracks the week element.',
  'tools/database/database-move-picker.ts': 'The Move to picker\'s corner (a right-click point, the row menu\'s corner or under an element) is read relative to the row it opened from and tracks it.',
  'tools/database/database-panel.ts': 'A docked settings panel keeps its place beside the database and tracks the settings button when it has a box, else the tab it opened from, which a new layout may draw again.',
  'tools/database/database-pinned-group-modal.ts': 'The pinned group modal\'s ⋯ menu is centred under its button: the centred rect tracks the button.',
  'tools/database/database-property-menu.ts': 'The type list takes the closed panel\'s corner rect, which then moves with the property anchor that opened the panel.',
  'tools/database/database-rollup-setup.ts': 'The rollup setup menu covers its cell 2px above the row: the corner rect tracks the cell element.',
  'tools/database/database-table-menus.ts': 'openMenu passes the caller\'s point and its live element through to the popover.',
  'tools/database/index.ts': 'A board or gallery card\'s ⋯ menu opens at the click point: the point tracks the card.',
  'tools/link/paste-menu/controller.ts': 'Link-end rectangles track the inserted link block holder while open.',
  'tools/table/table-cell-selection.ts': 'The cell menu opens with its corner on the pill centre: the point tracks the grid.',
  'tools/table/table-row-col-popover.ts': 'The row menu sits beside the grip\'s open box, which the grip grows into with a transition: the box tracks the grip\'s parent.',
  'tools/page/page-picker.ts': 'The `at` option passes the caller\'s corner and its live element through: the database Move to picker tracks the row it opened from.',
};

const DISMISSIBLE_VIRTUAL_POSITION_CLASSIFICATIONS: Record<string, string> = {
  'components/ui/toolbox.ts': 'Missing-block fallback explicitly dismisses if nested scrolling invalidates the snapshot.',
  'tools/link/paste-menu/controller.ts': 'Missing-trigger fallback explicitly dismisses if nested scrolling invalidates the snapshot.',
};

describe('Floating Positioning Law', () => {
  it('routes an adversarial aliased root surface into every required review path', () => {
    const evidence = analyzeFloatingSource(`
      const root = document.body;
      const menu = document.createElement('div');
      root['appendChild'](menu);
      const rect = anchor.getBoundingClientRect();
      const style = menu.style;
      style['top'] = rect.bottom + 'px';
      style['left'] = rect.left + 'px';
    `);
    const kinds = new Set(evidence.map(({ kind }) => kind));

    expect(kinds).toContain('root-mount');
    expect(kinds).toContain('geometry-read');
    expect(kinds).toContain('coordinate-write');
  });

  it('classifies every physical body/html mount exactly', () => {
    expectExactReasonedClassification(
      filesWith('root-mount'),
      ROOT_MOUNT_CLASSIFICATIONS
    );
  });

  it('classifies every manual geometry-to-coordinate path exactly', () => {
    expectExactReasonedClassification(
      filesWithAll('geometry-read', 'coordinate-write'),
      MANUAL_POSITION_CLASSIFICATIONS
    );
  });

  it('classifies every dynamic root/style access exactly', () => {
    expectExactReasonedClassification(
      filesWith('dynamic-root-style-access'),
      DYNAMIC_STYLE_ACCESS_CLASSIFICATIONS
    );
  });

  it('never reads body/html CSS geometry as a collision viewport', () => {
    expect(filesWith('root-geometry-read')).toEqual([]);
  });

  it('classifies every shared placement-engine caller exactly', () => {
    expectExactReasonedClassification(
      filesWith('shared-position-call'),
      SHARED_POSITION_CALL_CLASSIFICATIONS
    );
  });

  it('classifies every capture-phase scroll listener exactly', () => {
    expectExactReasonedClassification(
      filesWith('capture-scroll-listener'),
      CAPTURE_SCROLL_CLASSIFICATIONS
    );
  });

  it('requires every root surface to retain tracking or dismissal evidence', () => {
    Object.entries(ROOT_SURFACE_CONTRACTS).forEach(([relPath, contract]) => {
      const analysis = analyses.get(relPath);

      expect(analysis, `${relPath} disappeared; update its contract`).toBeDefined();

      if (analysis === undefined) {
        return;
      }

      if (contract === 'shared' || contract === 'popover-core') {
        expect(hasEvidence(analysis, 'shared-position-call'), relPath).toBe(true);
        expect(hasEvidence(analysis, 'position-tracker-call'), relPath).toBe(true);

        return;
      }

      if (contract === 'tracked-manual') {
        expect(hasEvidence(analysis, 'position-tracker-call'), relPath).toBe(true);

        return;
      }

      expect(hasEvidence(analysis, 'capture-scroll-listener'), relPath).toBe(true);
    });
  });

  it('fingerprints every external PopoverDesktop construction path exactly', () => {
    const discovered = filesWith('popover-desktop-construction')
      .filter((relPath) => !relPath.startsWith('components/utils/popover/'));

    expect(discovered).toEqual(POPOVER_DESKTOP_CONSUMERS);
  });

  it('requires every production virtual anchor to declare its lifecycle', () => {
    expect(filesWith('unclassified-virtual-position')).toEqual([]);
    expectExactReasonedClassification(
      filesWith('tracked-virtual-position'),
      TRACKED_VIRTUAL_POSITION_CLASSIFICATIONS
    );
    expectExactReasonedClassification(
      filesWith('dismissible-virtual-position'),
      DISMISSIBLE_VIRTUAL_POSITION_CLASSIFICATIONS
    );
  });
});
