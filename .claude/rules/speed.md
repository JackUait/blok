---
paths:
  - 'src/**'
  - 'packages/server/**'
  - 'test/playwright/tests/speed/**'
---

### Speed rules
Every action must be fast in a heavy document, not only on a demo page (USER, 2026-12-24). Measure at 4,000 blocks.

**The law:** `test/playwright/tests/speed/heavy-document.spec.ts`. It counts how often Blok's code runs, at 400 and at 1,200 blocks.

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

**In the editor**

- Never write to the DOM of a block that does not change. Chrome reports an equal attribute or class write as a change, and Blok then routes it. Compare first. Select through `selectOnly`.
- Never read layout between writes. Read every size first, then write. In a loop, use `readThenWrite` from `src/components/utils/read-then-write.ts`. `getAnimations()` and `getComputedStyle()` count as reads: after a write each one styles the page again. The law is `read-write-loop-law.test.ts`; its list only shrinks. `getSelection()` also forces layout while nothing is selected: use `pageSelection()`.
- Never call `indexOf`, `filter` or `find` over all blocks once per block. Use `indexIn`, `childrenIn`, `knownChildren` and `nearestChildBefore` from `src/components/utils/block-structure.ts`, or build one `Map` before the loop.
- Never read a block's `contentIds` or the root order straight from the shared document on a write path. Use `OrderMirror`, and write order arrays only through it.
- Never add a listener per block that does work for every change. Check cheaply, then do the work once per task (`oncePerTask`).
- Work done per mouse move must only look near the pointer or between the two ends of a selection. Remember what does not change during the gesture; `structureStamp` says when a block moved. To find blocks at a height, use `blocksBetween`: never measure every holder.
- Never hang a `*` rule, or an inherited property such as `cursor`, off a mark on the editor root: setting the mark restyles every element. Mark the parts near the pointer, as `DragCursor` does.
- A `[mark] + [mark] > X` rule rechecks every `X` in later blocks when a marked block moves. Name something only marked blocks have.
- The browser lays out a whole text again on every letter. Long code is drawn in groups of lines (`src/tools/code/line-groups.ts`). Change a group's content, never add or remove a group for one edit: every group after it is styled again.
- Never put `content-visibility: auto` on something a document has many of, such as a table cell. The browser checks every such box on each frame of a scroll, lays out the ones that come and go, and looks up the pointer again. The law is `table-cell-boxes.spec.ts`.
- One plain pass over the blocks per action is fine. A DOM read or a second loop inside that pass is not.

**On the server** (Go, C# and Rust alike)

- Work per request must not grow with the square of the input. Cap nesting and size before parsing.
- A speed fix ships in all three, with the same limits.

**How to measure**

- Count work, do not time it, on a shared machine: `countWork` in `test/playwright/tests/helpers/work-count.ts`. It does not see time inside the browser (layout, `indexOf`), so take a CPU profile too.
- Measure before and after, with the same document. A speed change must not change the look, the saved data or the undo steps.
