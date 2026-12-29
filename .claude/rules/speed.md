---
paths:
  - 'src/**'
  - 'packages/server/**'
  - 'test/playwright/tests/speed/**'
---

### Speed rules
Every action must be fast in a heavy document, not only on a demo page (USER, 2026-12-24). Measure at 4,000 blocks.

**The limit (USER, 2026-12-26):** any action takes 80 ms or less. Only heavy work on 1,000 or more elements may take up to 200 ms: pasting, deleting, duplicating, moving or converting them, or loading the document. Selecting, navigating, coloring, formatting, applying a rule and opening a menu get 80 ms at any size. So does an action on one block in a long document.

**120 FPS (USER, 2026-12-26):** only where something on screen has to keep up with a moving hand or a held key. In a heavy document each frame has 8.3 ms for script, style and layout together. This covers:
- typing, held Backspace and held arrow keys in text;
- the slash menu: opening it, closing it, filtering, moving through it, and picking a color in it. No frame between the key and the finished menu goes over 8.3 ms;
- scrolling: the page, tables, boards, timelines;
- dragging: blocks, text, rows, cards, columns, bars, resize handles, sliders;
- selecting with the mouse: text, cells, the selection box.

One press with one result (Enter, other menus, clicks, hints, hovering, undo) keeps the 80 ms limit.

**Any size (USER, 2026-12-26):** scrolling runs at 120 FPS however many blocks the page has, even a million. A page of a million blocks opens as fast as a page of 100: nothing before the first screen may depend on the number of blocks. A picture that is not on the screen must not slow down the first load. Any technique is fine, but no libraries: it is built inside Blok.

**MCP (USER, 2026-12-25):** every MCP call answers in under 70 ms, whatever the call and the size of the document, in Go, C# and Rust.

**The law:** `test/playwright/tests/speed/heavy-document.ts` holds the rows and the laws; the `heavy-*.spec.ts` files beside it run them. It counts how often Blok's code runs, at 400 and at 1,200 blocks.

**The law for agent commands:** `test/unit/architecture/agent-batch-cost-law.test.ts`. It counts the blocks each command of a batch looks at. A command looks at what it changes: never list all ids, never walk all rows. A new command needs a case there. In a tool action that must walk many blocks, use `peek` (`src/shared/tool-actions/peek.ts`), not `ctx.read`, which copies the block. For the order of a database's rows use `rowKeysOf` (`src/shared/tool-actions/database.ts`), which does not read them again.

- An action on one block costs the same in a long document.
- An action on every block grows no faster than the document.
- A big table counts as a heavy document too: 2,000 cells are 2,000 blocks.
- A new action a user can do gets a row there. Never raise a budget to get green: find the walk first.

**Fix the cause everywhere, never in one place (USER, 2026-12-28).** A speed improvement is reused as code, or at least as an idea. It never stays inside the feature where the slowness was found. For every speed fix:

1. Name the cause in general words, not the feature: "reads the layout once per block", not "slow bold".
2. Search all of Blok for the same cause: every tool, menu, view and adapter, and the Go, C# and Rust servers.
3. Same code can serve them: make it one shared part and move those places to it. Code cannot be shared, for example between languages: use the same idea in each.
4. Fix what the search found in the same change. Too much for one change: name each place left in the commit body, and fix them next.
5. Write the idea here as a rule. Add a law or a speed test that fails when the pattern comes back anywhere.

**One solution, many users (USER, 2026-12-26).** A speed fix is a shared part, never a trick inside one feature. Look for an existing part first and extend it. A new part gets its second user in the same change, or a line here that names who must move to it. Shared parts today:

- `block-structure.ts`: order, children and parents of blocks, and the block of a holder (`blockAtHolder`), without a walk.
- To ask whether a block, or any block under it, is read-only: `carriesReadOnly` (`read-only-blocks.ts`). It looks only at blocks whose tool has `isReadOnly` (`readOnlyAskers`), which the store lists. An adapter always has the method, so it marks it when the spec gives no answer. Never walk the blocks under one to ask.
- To look back for a sibling that fits some rule, pass the rule to `nearestChildBefore`. For the end of a block and all under it, use `subtreeEnd` (`tree-order.ts`). Never step over the blocks one by one: before a first child, or over a long toggle, that is the whole document.
- `childrenIn` gives a live list: copy it before you move blocks. To keep something per child in step, ask `childListIn` for the changes since your last look. A new write to the block array must report it (`noteBlockAdded`, `noteBlockRemoved`, `noteBlocksMoved`), or the lists go stale with no error.
- To move blocks in the flat order, use `relocate` of the store: it touches only what moves. `reorder` rewrites the whole array. `blocksInside` gives the blocks in a holder.
- `blocks-between.ts`: blocks at a height. For anything that follows the pointer. `outsideCells` drops table cells from that stretch before you measure it. How far all blocks reach sideways, for a pointer beside them: `BlocksSpan` (`blocks-span.ts`), measured once until something changes.
- `window/height-list.ts`: heights and places of rows, a million at the cost of a few. `blocks-between.ts` guesses with it. The page window must use it next.
- `blocksOfRange` in `cross-block-range.ts`: the blocks between the ends of a selection, by their order. Never ask the browser's range which blocks it touches: it misses a block that is off the page, and a cut then loses it.
- `HostSubRange` in `cross-block-range.ts`: each block's share of a text selection. Work on its `input` and ask `shareHasText`; its `range` is made on first read. The browser updates every range on every DOM change, so a range per block makes each later edit slow. To edit a selection, use `applyMark`, `removeMark` or `editEachHost`: they make ranges only for the two ends and select once.
- `page-selection.ts`: read or hold the browser selection without a layout. Work that runs once per block reads it with `pageSelection()`, never `getSelection()`: with nothing selected, each raw read after a write lays the whole page out. That answer must not outlive one message from a peer: a caret put in a block in between, without its focus, would be lost. `localCaret` asks anew for each message. `setSelectionAside` drops it before work that ends with blocks selected. `forgetNoSelection` ends that before others may select something.
- `before-paint.ts`: work that needs the layout after a big change. The browser has just made it. `restoreScrollBeforePaint` (`reveal-block.ts`) puts the scroll place back there. The toolbar opens there after a drag, a duplicate and a paste: `moveAndOpen(block, target, { place: 'before-paint' })`.
- `selected-blocks.ts`: change which blocks are selected. `BlockSelection.selectBlocks` and `unselectBlocks` for a list of them, never `selectBlock` in a loop.
- `BlockManager.moveAllTo`: move many blocks to one place with one write of the page and one of the document. Never `moveTo` in a loop. `move-replay.ts` gives the events the single moves would send, `move-runs.ts` puts the moves of an undo or a redo together.
- `delay-together.ts`: a delay for each of many blocks that ends in one task.
- `slices.ts`: work that can wait. `whenIdle` runs it in parts of 5 ms while the page is idle. Give a longest wait only to short steps: they then run on a busy page too, in parts of 2 ms; `setupSlicesOf(editor)` holds what one editor must have done when its `isReady` resolves, and `finishInParts` waits for it without a long task. `requestIdleCallback` itself is banned by `idle-work-law.test.ts`. The sliced load, save and find must use it too.
- `drag/utils/AutoScroll.ts`: scroll while the pointer is held near an edge, one step a frame. For every drag and selection.
- `size-watch.ts`: learn that something you measured has a new size. For any kept measurement.
- `match-set.ts`: the elements that match a selector, kept from the reported changes. For an observer that would scan the page after every change.
- `hiddenAncestorsOnce` and `hiddenBlockCheck` in `new-block-placement.ts`: what hides each of many blocks. The search for a parent's toggle mark reads all its children, so each parent is asked once. Make a new one after something opens.
- `drawn-styles.ts` (`drawStyles`): a gesture that writes a `style` in a big block on every move and saves it at the release. Hosts still hear of each change; the block is not read whole for it.
- `stacked-items.ts` (`itemsTouching`, `firstPast`): which of many cards or rows lie under a box or a pointer. It halves the list, so a move measures about ten of thousands, and keeps nothing. For every drag and selection box over items that lie down the page.
- `write-if-changed.ts`: write an attribute or a style only when its value changes. The browser restyles for an equal write too. For anything that writes on every frame or every change.
- `near-viewport.ts`: media below the screen must not slow the first load. `whenNearViewport` starts a player, preview or script near the screen, `createLazyImage` makes every picture a document can hold, `fillWithLazyImages` is for pictures inside saved HTML. While a page opens, only what is on the screen starts (`holdEarlyMedia`). A picture itself starts as early as the browser's own lazy loading does. Law: `lazy-media-law.test.ts`.
- `BlockManager.setParentOfRun`: a new parent for siblings next to each other. For any loop that would call `setBlockParent` on each of them; it falls back to that loop by itself. A replay uses the same through `SyncHandlers.setParentOfRun`.
- `layout-steps.ts` (`watchLayout`, `runLayoutSteps`): follow an element's size. For a part many blocks have. All of them read, then all of them write, so 180 tables lay the page out as often as one.
- `once-per-frame.ts`: draw once for everything that arrived since the last paint. For what follows other people or the text, and must not measure inside an event. Several parts that draw in one frame all read first, then all write (`measure` in `presence-carets.ts`).
- `src/shared/large-arrays.ts`: append, insert, replace, smallest, largest. For any list that grows with the document: `push(...items)` throws past about 100,000 items.
- `on-demand.ts`: code or data downloaded when first needed. Load it with `import()` from everywhere, or from nowhere: a file that is also imported at the start becomes one more file of every start. Law: `on-demand-law.test.ts`.
- `openWhenLoaded` in `src/components/utils/open-when-loaded.ts`: open an editor whose code is still on its way, without losing the click or the keys. The next editor to load on demand uses it. `warmCellEditors` downloads ahead, for editing only.
- `LateEmojiPicker` in `src/components/shared/late-emoji-picker.ts`: the emoji picker, wherever it opens. Its code and its landings have this one loader. A tool that opens it lists `emojiPickerCode` in `blok.editingParts`.
- `editing-parts.ts`: a tool's code that only editing needs, downloaded while an editable page is idle. The first click waits for it if it comes sooner, and is not lost. Such code must not import from the tool's own chunk (bundle-outputs.test.ts): export what both use from an `editor-shared.ts`, like the image tool.
- `modules/editing/kit.ts`: code only editing needs. A page that is only read never downloads it. A module moves there as an `EditingModule`: the shell keeps its name, the kit holds its code.
- `yjs/kept-reads.ts` (`KeptReads`): what was read from a part of the document, kept until that part changes. For comparing with the document or reading all of it: `keptData` for one block, `keptBlocks` for all. Never write to what it gives.
- `events/ChangeBatch.ts`: redraw once for many changes. `asChangeBatch` around the writes, the event in what redraws. A tool that would count its neighbors after each write waits with `atBatchEnd`. What it writes waits with `atGoEnd` instead: `BlockManager.removeTogether` removes many blocks in one go, and a table then saves itself at the first line and at the end, not once per line. Never remove blocks one by one with an `await` between them. An agent's inserts, moves and removals run the same way (`EditorApplier.applyEdits`), and `withoutRepeatedWrites` drops a data write that a later one covers. `editor-table-cells.test.ts` counts the saves.
- `src/tools/database/place-children.ts`: put children in order and move as few as possible. For any list that updates in place. `popover-desktop.ts` still has its own copy of this and must move to it.
- `DatabaseModel.expireRows`: rows are read again only when something asks for them. Never read every row after each write of many.

**In the editor**

- Never write to the DOM of a block that does not change. Chrome reports an equal attribute or class write as a change, and Blok then routes it. Compare first. Select through `selectOnly`.
- Never read layout between writes. Read every size first, then write. In a loop, use `readThenWrite` from `src/components/utils/read-then-write.ts`. `getAnimations()` and `getComputedStyle()` count as reads: after a write each one styles the page again. The law is `read-write-loop-law.test.ts`; its list only shrinks. `getSelection()` also forces layout while nothing is selected: use `pageSelection()`.
- Never call `indexOf`, `filter` or `find` over all blocks once per block. Use `indexIn`, `childrenIn`, `knownChildren` and `nearestChildBefore` from `src/components/utils/block-structure.ts`, or build one `Map` before the loop.
- Never read a block's `contentIds` or the root order straight from the shared document on a write path. Use `OrderMirror`, and write order arrays only through it.
- Never start a timer per block. Each ends in a task of its own, and what watches the page then works once per block. Use `delayTogether` (`delay-together.ts`). Law: `block-timer-law.test.ts`.
- Never add a listener per block that does work for every change. Check cheaply, then do the work once per task (`oncePerTask`). A tool that waits for added or removed blocks uses `onBlockListChange` (`src/tools/block-list-changes.ts`): one listener for the whole editor.
- Code that runs on every key or caret move never reads `selectedBlocks` and never adds an element to the page to measure it. Ask `anyBlockSelected`; answer from the text first.
- Work done per mouse move must only look near the pointer or between the two ends of a selection. Remember what does not change during the gesture; `structureStamp` says when a block moved. To find blocks at a height, use `blocksBetween`: never measure every holder.
- In a move handler, ask the browser what is under the pointer and measure first, then write. A mark, line or ghost moved before that makes the next read lay the page out again.
- A stylesheet that loads late is written into a tag of its own (`src/components/utils/lazy-styles.ts`), so the browser parses it alone. One that comes in after the blocks (`AFTER_BLOCKS`) must also restyle none of them. Each of these restyles all: a selector of attributes only (Firefox), an `@supports` or a `@keyframes` (WebKit), an `@property` (Chromium). So begin every selector with a class, put `@property` in `main.css`, and load the animations before editing (`sheetsForEditing`).
- No `has-*` class watches `aria-expanded`: every menu button writes it, and WebKit then walks the whole page, 6 ms a write for each such class at 4,000 blocks. Set `data-popover-open` on the one button the class is about, and watch that. Guards: `test/unit/styles/group-has-aria-expanded-law.test.ts` and, for the built sheet, `bundle-outputs.test.ts`.
- No rule goes from a mark core sets on a block (`aria-current`, `data-blok-selected` and the like) to a bare tag such as `> div` or `svg`. Chrome then restyles every such tag in that block, 60,000 in a table of 100x100 cells. Give the subject an attribute of its own; `state-ancestor-named-subject-law.test.ts` checks it.
- A `position: fixed` element that opens often needs a `z-index` or the top layer. Without either, WebKit takes some 40 ms more to show it at 4,000 blocks.
- Never hang a `*` rule, or an inherited property such as `cursor`, off a mark on the editor root: setting the mark restyles every element. Mark the parts near the pointer, as `DragCursor` does.
- A `[mark] + [mark] > X` rule rechecks every `X` in later blocks when a marked block moves. Name something only marked blocks have.
- A rule never asks each element of a long list what follows it: `[row]:has(+ [x]) > [cell]` styled every cell of a table when one row was added. The code marks the element itself, like `data-blok-table-row-above-half`. Law: `sibling-subject-invalidation-law.test.ts`.
- One move of the pointer can add several rows and columns. What measures after a change (hints, scroll place) runs once, after all of them, never once for each. Guard: `table-corner-drag.spec.ts`.
- A control that is hidden until its row or card is hovered keeps its button, but its picture is drawn when it first shows: `pictureWhenShown` (`picture-when-shown.ts`). A long list otherwise pays for all of them at each change. In a database view, `pictureOnFirstShow` leaves the picture out and `watchPictures` on the view draws a row's or card's pictures when the pointer, a finger or focus first comes in. Call `drawPictures` where controls show without either: a selected cell, a row whose menu opens, and before a drag copy is made (`cloneNode` drops the wait). Used by the table grips and by the rows and cards of the database table, list, timeline, board and gallery.
- An undo asks once per deleted item. Never walk a list of the document in that question: walk it for the first item and keep the answer for this undo (`ColumnsLeft`), or collect the ids and walk once (`deleteStandIns`).
- The browser lays out a whole text again on every letter. Long code is drawn in groups of lines (`src/tools/code/line-groups.ts`). Change a group's content, never add or remove a group for one edit: every group after it is styled again.
- A second tab that loaded what the first one shows keeps its blocks (`holdsSameBlocks`). Never clear and draw a document again before asking whether it changed.
- Never write `dir` on the editor root when it did not change: Chrome styles every block again, also for the same value.
- One message that changes many blocks, as after a reconnect, lays the page out as often for 1,000 blocks as for 200: `test/playwright/tests/speed/remote-changes.spec.ts`.
- Other people cost the same in every document: `test/playwright/tests/speed/people.spec.ts`. A mark for somebody far from the screen is not drawn until its block comes near. `far-holders.ts` asks on each scroll, before the paint: an observer answers one frame late.
- One plain pass over the blocks per action is fine. A DOM read or a second loop inside that pass is not.

**On the server** (Go, C# and Rust alike)

- Work per request must not grow with the square of the input. Cap nesting and size before parsing.
- A speed fix ships in all three, with the same limits.
- An MCP call and a room's agent batch name an open document by its key (`src/view/kept-documents.ts`). It sends the whole document only when the engine does not hold it.
- A batch works on clones of a `DocSnapshot`, which share what nobody wrote to. Never walk every block to see what a batch changed: use `idsUnlike`. Keep text made from the blocks in `BlockOrder.each`, which makes it again only near a write.
- Never build a schema per command. Validators know a schema by its identity and check it once.

**How to measure**

- Count work, do not time it, on a shared machine: `countWork` in `test/playwright/tests/helpers/work-count.ts`. It does not see time inside the browser (layout, `indexOf`), so take a CPU profile too. `layoutsOf` and `rangesOf` in the same file count two of those.
- Measure before and after, with the same document. A speed change must not change the look, the saved data or the undo steps.
