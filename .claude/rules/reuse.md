---
paths:
  - 'src/**'
  - 'packages/**'
  - 'docs/**'
  - 'index.html'
  - 'test/**'
---

### Reuse first
Everything in Blok is built once and used everywhere (USER, 2026-12-26). The law is in `CLAUDE.md`. This is the map. Look here first, then search `src/components/utils`, `src/shared` and `src/tools/*.ts`. A new shared part gets a line here.

**Look**

| Job | Part |
|---|---|
| A color | the job table in `src/styles/COLOR-TOKENS.md`, then its token |
| Corners, sizes, spacing, motion tokens | `src/styles/tokens.css`, `phone-tokens.css`, `block-gaps.css`; rules in `ui-look.md`, `phone.md`, `block-gaps.md` |
| Icon | `src/components/icons`; rules in `icons.md` |
| Keyframes | `src/styles/keyframes.css` |
| Loading look | `src/components/utils/loading-skeleton.ts`, `src/styles/loading.css` |
| Scrollbar in a card | `src/components/utils/scroll-thumb.ts` |
| A control that moves with a sideways scroller | `src/components/utils/ride-scroll.ts` |
| Text field | `src/styles/field.css`, `src/styles/invalid-field.css` |

**Interface parts**

| Job | Part |
|---|---|
| Menu or submenu | `src/components/utils/popover` |
| Hint | `src/components/utils/tooltip.ts` |
| Dialog | `src/components/utils/modal-dialog.ts` |
| Closing on Escape or a click outside | `src/components/utils/dismissable-layer.ts` |
| Notice | `src/components/utils/notifier.ts` |
| Rename in place | `src/components/utils/inline-rename.ts` |
| Sort a list by drag | `src/components/utils/list-reorder.ts` |
| Arrow keys in a group | `src/components/utils/roving-tabindex.ts`, `roving-radio-group.ts` |
| Empty state of a media block | `src/components/utils/media-empty-state.ts` |
| Upload | `src/components/utils/asset-uploader.ts` |
| Picture in the document | `createLazyImage` in `src/components/utils/near-viewport.ts` |
| Date and person cards, avatar | `src/components/ui` |

**Behavior and data**

| Job | Part |
|---|---|
| Children of a container tool | `src/tools/nested-blocks.ts` |
| Find the text node a character offset falls in | `src/components/utils/caret/text-at-offset.ts` |
| Scroll to a block, a caret, or back after a redraw | `src/components/utils/reveal-block.ts` |
| The box that scrolls | `src/components/modules/drag/utils/findScrollableAncestor.ts` |
| Gap and plate marks of a block | `src/shared/neighbor-marks.ts`; `block-neighbors.ts` writes them on the page |
| Heights and places of rows | `src/components/utils/window/height-list.ts` |
| Order, parents, children | `src/components/utils/block-structure.ts`, `tree-order.ts` |
| A new parent for many siblings at once | `BlockManager.setParentOfRun`; the page half is in `blockManager/hierarchy.ts`, the document half is `applyRunPlacement` |
| What a text selection over blocks covers | `src/components/selection/cross-block-range.ts`: `planTextSelection` (what goes), `blocksOfRange` (blocks between the ends), `splitRangeByEditingHost` (each block's share); `rangeCutter` in `src/components/utils/range-cut.ts` (what a copy keeps) |
| Replace an element with its children | `src/components/utils/unwrap-element.ts` |
| Put an element's content into a new element inside it | `src/components/utils/wrap-contents.ts` |
| Edit the text of a selection over blocks | `applyMark`, `removeMark`, `editEachHost` in `src/components/marks/mark-engine.ts` |
| Know when a block is added or removed, in a tool | `src/tools/block-list-changes.ts` |
| Saved data of some blocks and all under them | `savePart` in `src/components/modules/saver.ts`; `save` reads the whole page |
| Type guards | `src/components/utils/type-guards.ts`, `src/shared/type-guards.ts` |
| Clean HTML or an address | `src/components/utils/sanitizer.ts`, `src/shared/sanitize-url.ts` |
| Clean the blocks of a whole page | one `createTextCleaner()` passed to every `sanitizeBlocks` call: it merges the rules of a field once |
| Code the editor, the servers and MCP all need | `src/shared` |
| Write an attribute or a style only when it changes | `src/components/utils/write-if-changed.ts` |
| Read layout and then write, for each of many elements | `readThenWrite` in `src/components/utils/read-then-write.ts`; the rule is in `speed.md` |
| Run once for many calls in one task | `src/components/utils/once-per-task.ts` |
| `closest()` for the many elements of one batch | `src/components/utils/closest-once.ts` |
| Move blocks to a parent, one or many | `BlockManager.moveTo`, `moveAllTo`; `moveAllChecker` in `api/block-placement.ts` says whether they may go there |
| A delay for each of many blocks that ends in one task | `src/components/utils/delay-together.ts` |
| A layout read or a scroll that waits until the page is laid out for the paint | `src/components/utils/before-paint.ts`, `restoreScrollBeforePaint` in `reveal-block.ts` |
| Work that can wait for an idle page, in small parts | `src/components/utils/slices.ts` |
| Run once for many calls in one frame | `src/components/utils/once-per-frame.ts` |
| Code or data downloaded when first needed | `src/components/utils/on-demand.ts` |
| Something that opens before its code is there | `openWhenLoaded` in `src/components/utils/open-when-loaded.ts` |
| The emoji picker | `LateEmojiPicker` in `src/components/shared/late-emoji-picker.ts` |
| A tool's code that only editing needs | list its loader under `blok.editingParts` (`src/components/utils/editing-parts.ts`), like `src/tools/image/editor-loader.ts`: an idle editable page downloads it |
| Visit every tool class of a `tools` config | `src/components/utils/tool-classes.ts` |
| Styles only one late surface uses, on a page of any length | `OWN_TAGS` in `src/components/utils/lazy-styles.ts`; what may be in such a sheet: `speed.md` |
| An element that must not show before its stylesheet is in | `showWithSheets` in `src/components/utils/lazy-styles.ts` |
| The picture of a row or card control that only shows on hover | `pictureWhenShown`, or for the rows of a view `pictureOnFirstShow` with `watchPictures`, in `src/components/utils/picture-when-shown.ts` |
| Measure and move things when an element changes size | `watchLayout` in `src/components/utils/layout-steps.ts` |
| Change a long list, or find its smallest or largest number | `src/shared/large-arrays.ts` |
| What lies under a pointer or a box: cards, rows | `itemsTouching`, `firstPast` in `src/components/utils/stacked-items.ts`; blocks: `blocksBetween` in `src/components/utils/blocks-between.ts`, which stands on the same search |
| Scroll while the pointer is held near an edge | `AutoScroll` in `src/components/modules/drag/utils/AutoScroll.ts`; where the band starts: `visibleBand` |
| Find an equal value among many | `equalityKey` in `src/components/utils/object.ts` |
| Reduced motion | `src/components/utils/reduced-motion.ts` |

**Speed:** the list in `speed.md`.

**Tests:** shared fixtures in `test/playwright/fixtures`, helpers in `test/playwright/tests/helpers`, `test/unit/helpers` and `test/helpers`. A new block, menu, surface or icon joins its law's registry instead of getting a test of its own kind.

**Servers:** the three servers keep the same behavior, limits and test cases. Shared cases live in the conformance suites, not in one language.

**Known copies**, to merge: `test/unit/architecture/copied-code-known.json`. When you work in one of these files, merge its copies and remove them from the list.
