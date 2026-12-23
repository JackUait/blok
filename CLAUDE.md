# CLAUDE.md

Project guidance for Claude Code (claude.ai/code) working with this repository.

---

## IMMEDIATE COMPLETION CHECKLIST

**STOP! Before saying "done" or "complete", verify ALL of the following:**

```
[ ] 1. Did I write tests FIRST, watch them FAIL, THEN write code? (IRON RULE)
        Bug fixes: also watch the fix PASS, then re-run the full suite.
[ ] 2. `git pull` and `git push` succeeded
[ ] 3. `git status` shows "up to date with origin"
```

**If ANY box is unchecked:** Work is NOT complete. Do it NOW.

**No rationalizations:**
- "Chat is too long" → INVALID. You're reading them right now.
- "User is in a hurry" → INVALID. Half-done work wastes MORE time later.
- "It's just a small change" → INVALID. Small changes break things too.
- "I'll do it in next session" → INVALID. That leaves work stranded.
- "Tests already cover it" → INVALID. Write test FIRST, watch it FAIL.
- "I already manually verified it works" → INVALID. Tests first.
- "The push can wait, user can do it" → INVALID. Push before declaring done.

### Failure Recovery Protocol

**When pre-commit hook, tests, lint, build, or any verification fails:**

1. **Determine session blame FIRST** — Run `git diff --name-only` to get files changed in this session. Check if the failing files overlap with your changed files.
   - **Failures in files you changed** → Your responsibility. Proceed to step 2.
   - **Failures ONLY in files you did NOT change** → Pre-existing. You MAY skip with `--no-verify` for this commit only. Log which failures were skipped and why in the commit message.

2. **Deploy parallel subagents** — For failures you own, launch one `Task` tool agent per failure category (e.g., one for lint fixes, one for test fixes). Do NOT fix failures sequentially in the main context — subagents are faster and preserve context.

3. **Re-run full verification** — After all subagents complete, re-run the failing checks. If new failures appear, repeat from step 1.

**No rationalizations:**
- "I'll fix it manually instead of using subagents" → INVALID. Subagents are faster and preserve main context.
- "All failures are pre-existing" → VERIFY with `git diff`. Don't assume.
- "Subagents are overkill for one error" → Use them anyway. Consistency matters.
- "I'll just use --no-verify" → ONLY allowed after git diff proves failures are pre-existing.

**This checklist is ALWAYS executed. NO MATTER how long the chat is.**

### Stash Discipline

**If you ever run `git stash` (for any reason — isolating a commit, avoiding a pull conflict, trying out a reset), you MUST restore every stashed change before ending the session.**

1. After the operation that required the stash, run `git stash pop` (or `git stash apply` + `git stash drop`).
2. Run `git status` and `git diff` to verify every file the user had modified is back in the working tree.
3. If `git checkout HEAD -- <file>` was used to reset a mixed-WIP file, the WIP hunks in that file are NOT in any stash — you must re-apply them from a saved patch/diff before finishing.
4. Never leave WIP in `git stash list` at end of session. The user's uncommitted work is sacred.

**No rationalizations:**
- "The WIP was breaking a test" → INVALID. Restore it anyway. The user owns it.
- "I'll restore it in the next session" → INVALID. Do it now.
- "Only the files I stashed got back, the rest is fine" → INVALID. `git checkout HEAD -- <file>` wipes WIP silently. Verify with `git diff` against the pre-session baseline.

---

## Landing the Plane (Session Completion)

Before declaring done: run quality gates (`yarn lint`, `yarn test`), push, clean up local state, and hand off context. Run the checklist above.

Scope note: lint and test only the files you changed while iterating. The full-project `yarn lint` and `yarn test` are the FINAL gate before done, and they are not optional here — the scoped run has blind spots.

## Breaking Changes

Blok is a published library. The user decides the version bump and the release notes.

**The one test:** after upgrading, must a consumer change their code, config, or stored data to keep things working? Yes → breaking. No → not breaking, however big the change looks. If you cannot name the line of consumer code that stops working, it is not breaking.

**Breaking:**
- Removing or renaming an exported symbol, an icon export, a public type in `types/`, or a config key.
- Changing a type so code that compiled before no longer compiles.
- Changing a tool's saved JSON shape, or how existing saved data loads.
- Changing what a public API method accepts or returns (e.g. `markdownToBlocks` returning a different shape).
- Removing or renaming a `DATA_ATTR` key or a `--blok-*` CSS variable. Changing a variable's value is not breaking.
- Changing a config default so the same config turns a feature on or off, or changes saved data.
- Raising the minimum Node version, a peer dependency range, or the Go module path.

**Not breaking** (ordinary `feat`/`fix`, no label, no notice):
- Any change to the look: a redesign, layout, spacing, colours, corners, shadows, icon drawings, motion, menu geometry.
- UI wording.
- Adding, moving, or removing controls in Blok's own menus, toolbars, and cards (e.g. moving an item into a ⋯ menu), unless a config key or API controlled them.
- Keyboard or focus behaviour inside Blok's own UI.
- A fix that makes output correct: clipboard HTML/text, export output, paste results.
- DOM structure and class names. They are not a public API; only `DATA_ATTR` keys and `--blok-*` variables are.
- Bundle splitting, lazy loading, and performance, as long as every export still resolves.
- Internals under `src/` with no published surface, tests, docs wording.

A big visible change still belongs in the release notes. Say so in the commit body. Do not label it `BREAKING` for that.

When unsure, ask the user before labelling. Do not label to be safe: a false `BREAKING` forces a major version bump.

**When a change IS breaking:**
- **Tell the user, in the reply, at the moment you make the change.** Say what breaks, who it breaks for, and what the migration is. Do not bury it in a list. If a compatible route exists, offer it first.
- **Label the commit.** Put `BREAKING` in the subject and a `BREAKING CHANGE:` line in the body giving the old behaviour, the new behaviour, and the migration step.

**Also does not count: a surface that never shipped.** If the thing you are changing was itself added after the last published release, no consumer can be on it, so changing or removing it is ordinary work — no `BREAKING` label, no notification. Check before labelling: `git tag --sort=-v:refname | head -1` for the last release, then `git log <tag>..HEAD -- <file>` to see whether the surface predates it.

## Project Overview

Blok is a headless, block-based rich text editor (similar to Notion). Content is JSON blocks, not HTML.

## Everything Is a Block (Architectural Law)

**Every content entity in Blok MUST be a block.** This is not a guideline — it is the foundational architectural constraint. Blocks are the universal primitive.

### The Rules

1. **A database is a block.** It implements `BlockTool`, lives in the block tree, and stores schema + view configs in its `data`.
2. **A database row is a block.** Each row is a `database-row` block that is a child of the database block (via `parentId`/`contentIds`). Its `data.properties` stores column values conforming to the parent database's schema.
3. **A page is a block with children.** Any block with `contentIds` can act as a "page." Opening a database row means navigating into that block's children.
4. **Properties are NOT blocks.** Structured column values (status, priority, dates) are metadata stored in the block's `data` field — never as separate blocks.
5. **Page body IS blocks.** Rich content inside a row/page is stored as child blocks via `contentIds`.

### When Adding New Features

Before designing any new feature, ask: **"Is this a block?"** If it represents content, data, or a container — it MUST be a block. Examples:

- Adding a calendar view? The calendar is a view config on a database block. Rows are still row blocks.
- Adding comments? Each comment thread could be a block.
- Adding a table of contents? It's a block that reads sibling blocks.
- Adding embeds? Each embed is a block.

### What This Means in Practice

- **No internal data models that shadow the block tree.** If something looks like it should be a block (has an ID, stores data, can be nested), make it a block.
- **Use `parentId`/`contentIds` for containment.** Don't reinvent hierarchy inside a tool's data blob.
- **The Saver/Renderer pipeline handles serialization.** Don't build custom save/load for entities that should be blocks.
- **Block operations (insert, move, delete) are the API.** Don't build parallel CRUD for non-block entities.

## Commands

Scripts live in `package.json`. Two things it does not tell you:

- `yarn serve` starts the collaboration backend alongside the playground. Pass `--no-server` for the playground alone.
- Single test: `yarn test [file]`, `yarn test -t "pattern"`, or `yarn e2e [file] -g "pattern"`

## Releasing

Run `yarn release <version>`. Publish happens **before** git push. Full workflow and the release-notes rules: `/release:release`.

## Backend: Go, C# and Rust

Every backend feature in `packages/server` is written three times: in Go (`packages/server/go`), in C# (`packages/server/dotnet`) and in Rust (`packages/server/rust`).

- Parity is proven by the shared conformance suite. Run it against all three: `node scripts/test-server-conformance.mjs --target csharp`, `--target go` and `--target rust`.
- All three test suites read the same fixtures under `test/unit/server-conformance/fixtures`.
- A backend change is not done until all three servers have it, with tests.
- `test/unit/architecture/server-go-parity-law.test.ts` fails if CI stops running any target.
- The Rust server ships on crates.io as `blok-server`, the Rust MCP server as `blok-mcp`. `packages/server/rust/README.md` has its layout, rules and publishing steps.

## Architecture

DOM nesting per block: `holder` → `contentElement` → `toolRenderedElement`

## Tools

**Toolbox**: Triggered by "/" in empty paragraph or clicking + button. Uses Popover component.

**Container contracts are DECLARED, not re-implemented per tool.** Before adding tool-side defensive code, check whether core already has the lever — and if it does not, add the generic lever rather than the workaround:

- `static childTools = { allow?, deny? }` — which tools may be DIRECT children. Core demotes a disallowed tool on insert (to `allow[0]`, so Enter-at-the-end-of-a-child makes another child), refuses a cross-boundary move that would carry one in, and hides them in the toolbox. This is the selective, insert-aware counterpart to `ownsChildren` (all-or-nothing, move-only), and the generic form of the Table tool's `restrictedTools` (whose enforcement is hard-wired to `isInsideTableCell`). A container that declares it does NOT need to filter `child.name` in render, style around a foreign child, or migrate strays. Enforcement lives in `src/components/utils/child-tools.ts`.
- `static acceptsChildren = false` — the block NEVER has children (a `page`, whose body lives in another document; exports skip its children). `childTools` cannot say this: an empty `allow` means "no restriction". Core refuses every path: Tab/Shift+Tab never nest into it or hand it siblings, an insert or `moveTo` naming it as parent throws `BlockPlacementError`, `setBlockParent` onto it is a warned no-op, flat moves into it are clamped, drops never nest under it. Check it via `acceptsChildren()` in `src/components/utils/child-tools.ts` (`isChildToolAllowed` already folds it in).
- `data-blok-keyboard-owner` — marks a subtree whose keyboard belongs to the tool. Blok's block-level AND editor-level keydown/input handling stand down entirely inside it. Core's native-`<input>` exemption is only the STRUCTURAL keys (Enter/Backspace/Delete and "/"); Escape/Tab/arrows deliberately stay Blok's ("how a user leaves a field"), which is right for a one-line title and wrong for a field with its own keyboard semantics. Use the attribute instead of per-key `stopPropagation` handlers. One exception: undo and redo (macOS: Cmd+Z, Cmd+Shift+Z, Cmd+Y; elsewhere: Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y — one source, `historyKeyOf` in `src/components/utils/history-keys.ts`) still reach Blok's history after the event bubbles. A subtree that wants the key calls `preventDefault`. Text inputs and contenteditables inside keep their native undo. So a view does not forward undo itself.

**Paste attribute law**: before a tool's `onPaste` receives `event.detail.data`, the Paste module sanitizes it with html-janitor using ONLY the attribute whitelist from the tool's `pasteConfig` tags (e.g. `{ TD: { style: true, colspan: true, rowspan: true } }`). Every attribute that `onPaste` (or any helper it calls) reads from the pasted element or its descendants MUST be whitelisted there — a missing entry means the sanitizer silently strips it and data is lost with no error (this is how pasted merged table cells were flattened for months). When adding an attribute read to any paste handler, add it to `pasteConfig` in the same change AND add a test that pastes HTML carrying that attribute through the real sanitizer.

The law applies to **tags and downstream parsing too**, not just attributes:

- **Descendant tags a paste handler reads must survive sanitization.** But NEVER whitelist them by adding extra tags to `pasteConfig.tags` — that map doubles as the tag→tool substitution registry, so adding `P`/`UL`/`LI` to the table's `pasteConfig` would make standalone pasted paragraphs/lists substitute into table blocks. Instead: structural tags (`ul`/`ol`/`li`, table tags…) survive via `SAFE_STRUCTURAL_TAGS`; their meaningful attributes via `STRUCTURAL_TAG_ATTRIBUTES` (`src/components/modules/paste/constants.ts`); table-cell-specific extras (img, checkbox input) via `sanitizeTable` in `sanitizer-config.ts`.
- **Stamps must survive too (the write side).** Paste pre-passes stamp metadata onto pasted DOM (`preprocessNestedLists` stamps `aria-level`/`data-list-style` on `li`); any stamped attribute outside `STRUCTURAL_TAG_ATTRIBUTES` / some tool's `pasteConfig` is silently stripped before onPaste — core code destroying what core code just wrote. Mechanically enforced by `test/unit/architecture/paste-stamp-law.test.ts` (scans every `setAttribute` in the paste module; exemptions need reasons).
- **Sanitizer survival is not enough — the consumer must parse the structure.** Table cells store content as an HTML string; anything that turns that string into blocks MUST go through `parseCellContentToBlocks` (`src/tools/table/table-cell-paste.ts`), and anything serializing cell blocks back into that string MUST use `serializeCellBlocksToHtml` (same file). Ad-hoc `<br>`-splitting or `.join(' ')` of block texts silently destroys lists in cells — that exact pattern existed in FIVE places (initializeCells, buildCellPayloadFromTd, buildCellContent, insertSingleCellPayloadInline, buildClipboardHtml) and each one flattened lists on a different copy/paste path — including the COPY direction (Blok → external apps), not just paste. If you add a new cell-content path, reuse those two functions and add a paste test carrying a nested list through it. This rule is mechanically enforced by `test/unit/architecture/table-cell-content-law.test.ts` (static scan for `<br>`-split / `<br>`-join / space-join fingerprints across all table + cell-handler files, exemptions require reasons, mutation-verified).

**Drag & Drop**: Pointer-based (not HTML5 drag API) from ☰ icon. See `src/components/modules/dragManager.ts`.

**Child-holder decoration law**: a container block MAY write attributes/classes/styles onto a child's **holder** and onto the child's `[data-blok-element-content]` wrapper. It MUST NOT write at or below the child's **tool root**, and it MUST NOT wrap a child holder in an element of its own.

- *Why the writes are inert* (two independent gates, at two different layers): for the CHILD block, `isMutationBelongsToElement` (`src/components/utils/mutations.ts`) drops an `attributes` record whose target is the holder — the holder is the child tool element's ANCESTOR, and the childList escape hatch does not apply — so `MutationHandler.watch()` never even calls `onMutation`. For the CONTAINER, the record does pass that filter, but `shouldFireUpdate` (`src/components/block/mutation-handler.ts`) finds the container's own `data-blok-mutation-free` host as the nearest such ancestor and `contains(self)` is true, so it is scored mutation-free. Core relies on this itself: `reindentSubtree` writes `style.marginLeft` + `data-blok-depth` on every nested holder on every reparent. Pinned by `test/unit/components/block/mutation-handler.test.ts` → `MutationHandler — parent writes on a child holder`, which drives the event bus for the child (the filter) and `handleMutation` for the container (the suppression) — calling `handleMutation` for BOTH would "prove" the opposite, because the child-side guarantee does not live in `shouldFireUpdate`.
- *Why no wrappers*: `hierarchy.setBlockParent` finds a holder's next sibling with `b.holder.parentElement === newContainer` and otherwise appends at the container's end, `mountChildBlocks` assumes the same, and `caret.ts` decides "same DOM container" by comparing sibling `holder.parentElement` by identity. A per-child wrapper corrupts reparent ordering and makes every sibling pair look cross-container.
- This is what the framework adapters' declarative per-child channel is built on — `<BlockChildren childAttributes>` (React/Vue) and `ctx.mountChildren(host, childAttributes)` (Angular).

**Block selection paint law**: a selected block shows ONE translucent plate drawn OVER it: the `::after` of its `[data-blok-element-content]`, in `main.css`, and no second plate on a block inside a selected block. Never paint selection as a fill under a tool, and never re-tint a tool's own parts. A fill under a tool is hidden by the tool's own opaque surfaces (code card, callout, bookmark), and a fill on nested blocks stacks. Selection CSS may reach only the selected block's own tool, with `>` steps from the holder.
- **Box** (Notion's halo, USER 2026-12-15). The holder box 2px in on top and bottom; the content box 4px out on each side, so 6px past the text. A heading's plate covers its space above.
- **List items and toggles**: an edge next to a list sibling is 1px in. Else 0px if the parent is a list item or toggle. Else 2px.
- **Overlaps**: where a holder's margin pulls it over the holder above, both plates stop at the middle of the overlap.
- **Flat children** (`data-blok-depth`): a selected parent and its children are one plate. The pieces meet with square corners, and each spans the parent's column. Delete and copy take the children too, so Escape or the handle on a parent paints them.
- A table's plate is the grid a user sees. A line in a table cell keeps its own box.
- **Plate parts**: a block made of separate parts marks its tool root `data-blok-plate-parts` and each part `data-blok-plate-part` (one level of nesting allowed). Core then draws one plate per part, 2px inside it, and none over the whole block. The database uses it: one plate on its title row and one on its view, as in Notion.
- Colour `--blok-blue-fill-selection-overlay`, `rgba(35,131,226,0.14)` in both themes. Corner: corner rule 7.
- **Framed tools**: a tool with a rounded frame declares `static frameRadius` and marks its root `data-blok-frame-spans` while the frame spans the column. A frame sits on the text edge, `--blok-frame-inset` inside the content box.
- **Pictures and players** (image, video, embed; USER, 2026-12-15): the plate covers the picture with its caption, not the row: the frame plus 6 on every side. `hugPlate` (`src/components/utils/plate-hug.ts`) makes that box a hugging plate part (`data-blok-plate-hug`). A tool that keeps the flat 4 over its card marks its root `data-blok-plate-flat`.
- **Motion**: fades in 200ms ease and out 200ms ease. A deselected block's content keeps `data-blok-plate="out"` for the fade, then drops it, so idle blocks have no layer. Reduced motion: no fade.
- The marks come from `src/components/utils/block-neighbors.ts` (`data-blok-plate-*`, `data-blok-precedes`). Never pair holders with `+` or `~`.
- `test/unit/architecture/selected-paint-own-block-law.test.ts` scans every stylesheet and TS class string.
- `test/playwright/tests/ui/selection-plate-geometry-law.spec.ts` checks every plate's box to 0.5px, at the top level and in every container, plus list gaps, the flat-children join, clipping and the fade.
- `test/playwright/tests/ui/selection-paint-matrix.spec.ts` checks pixels: every tool, at the top level and inside every container, light and dark, must show exactly one tint.
- `test/unit/architecture/selection-paint-coverage-law.test.ts` fails when a built-in tool, or an opt-in one `src/tools` exports, is missing from that matrix's fixture table (`test/playwright/fixtures/selection-paint-fixtures.ts`).
- A flash is the plate shown for 750ms, then faded out. `flashBlock` (`src/components/utils/flash-block.ts`) sets `data-blok-flash` on the content element, like the plate marks, and the plate's own `::after` rule draws it, so a flash never gets a look of its own. A jump that selects shows only the selection, never a flash.

## Code Conventions

### Avoid Over-Engineering
- Don't add features beyond what's asked
- Don't create helpers for one-time operations
- Three similar lines > premature abstraction
- Only comment where logic isn't self-evident

### Color tokens
Every color comes from a token. Blok uses Notion's system: 424 of Notion's 755 tokens, each with light, dark and high contrast values. The tier of each, with the reason, is in `scripts/notion-token-tiers.json`.

- Names read `--blok-[color]-[part]-[strength]-[state]-[overlay]`. Pick by job: find the job in `src/styles/COLOR-TOKENS.md`, take its token. A colored part takes the same role in its color.
- Never write a raw color outside the token sheets. `test/unit/architecture/raw-color-law.test.ts` fails on a new hex, `rgb()`, `hsl()` or `oklch()` in a CSS declaration or a Tailwind `[...]` class. Its per-file budget only goes down. A new token sheet goes in its `TOKEN_SHEETS`.
- A hover or press is computed from the part's token, not a new token. See-through fill: alpha ×1.5 (press ×2). Solid fill: lightness 5 toward contrast (press 10). Write it with `--blok-hover-dir` (-1 light, +1 dark) and `--blok-hover-mult` (1, or 3 in high contrast), e.g. `hsl(from var(--blok-x) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 5) / alpha)`. Rows hover to Notion's `--blok-fill-hover-overlay`.
- High contrast: `data-blok-contrast="high"|"normal"` on `<html>`; absent follows `prefers-contrast: more`.
- A standing user decision beats Notion (switch on stays blue, warm grays, no blue selected states, …). The list is in `COLOR-TOKENS.md`. It is kept as a value override of a Notion token (`scripts/notion-color-overrides.json`) or a Blok-own token (`scripts/blok-own-color-tokens.json`), never a component token.
- Every color token is a Notion token or a Blok-own token. `test/unit/architecture/color-token-naming-law.test.ts` fails on any other `--blok-*` color, and on a read of a token that does not exist. A value set per element at runtime is a private `--_blok-*` variable, not a token. Old names and their replacements: `src/styles/COLOR-TOKEN-MIGRATION.md`.
- `data-blok-theme-scope="light"|"dark"` (`DATA_ATTR.themeScope`) keeps a subtree in one theme on any page: the image editor, lightbox and video overlays are dark.
- Every token has a "when to use it" sentence in `scripts/design-token-uses.json`, rebuilt by `scripts/generate-design-token-uses.mjs`. `test/unit/architecture/design-token-uses-law.test.ts` fails when a token in `scripts/design-tokens.json` has none.

### No blue selected states
A selected, current, or active item is NEVER blue: no blue fill, no blue text, no blue icon. Mark it the Notion way, with a checkmark or primary ink on a neutral surface (`--blok-text`, `--blok-fill-hover-overlay` at most). Blue stays for links and focus rings only.

- Selected states take a neutral plate (`--blok-fill-strong-overlay`, or `--blok-fill-hover-overlay` for a row) and primary ink (`--blok-text`, `--blok-icon`). `test/unit/styles/selected-state-neutral.test.ts` fails if a blue value comes back. Paint new selected states with these tokens, not a local color.
- When you add a selected state, add a test asserting it has no fill and the same ink as an unselected row.
- A database menu row with keyboard focus shows the blue focus ring (USER, 2026-11-23). It is a focus ring, not a selected state. Its selected or current marking stays neutral.

### Icon ink follows the color tokens
An icon is NEVER faded (USER, 2026-12-01). It is drawn in a solid colour, in every state and on every surface. Which solid colour comes from the color token rules (USER, 2026-12-15), not from a rule of its own.

- Take the icon's ink from the job table in `src/styles/COLOR-TOKENS.md`: most icons (chevrons, page icons, close, toolbar) `--blok-icon-soft`; quieter ones (toggles, option icons, expand arrows) `--blok-icon-faint`; strong ones (property icons, logo) `--blok-icon`; disabled `--blok-icon-off`; accent `--blok-icon-accent`. A standing user decision in that file beats the table (find bar `--blok-icon-find`). The toolbar's + and ⋮⋮ are `--blok-icon-faint`.
- Never a see-through ink: no `opacity` below 1 on an icon or the button that holds it, no `rgba(...)` with alpha, no `color-mix(..., transparent)`, no `-overlay` token.
- Mark a selected icon with the neutral plate behind it (`--blok-fill-strong-overlay`), not with a brighter or bluer ink.

### Highlight rules
Every highlight on a block is one of these kinds, measured from Notion (USER, 2026-12-15). Each kind has one look. It holds for every block, now and in future. A block gets the look from core; it never paints its own.

1. **Selection plate**: says "this block is selected". One blue plate over the block. Box, colour and motion are in the Block selection paint law above.
2. **Flash**: says "look here" when a jump does not select. It is the plate, shown for 750ms (`flashBlock`). A jump that selects (a link to a block, `scrollToBlock`) shows only the selection. Undo shows nothing.
3. **Lasso rectangle**: the plate's colour, a 1px clear border, square corners, drawn over the plates. The gutter hides while it runs.
4. **Text selection**: `--blok-blue-fill-text-selection-overlay`, `rgba(35,131,226,0.28)` in both themes. The fake selection a menu keeps is gray (USER 2026-12-15): Notion's `--blok-gray-fill-soft-overlay`, `rgba(42,28,0,0.07)` light and `rgba(255,255,235,0.1)` dark.
5. **Hover**: see Hover below. A block never takes a hover paint; only its row-like parts do.
6. **Drag** (USER, 2026-12-15): as in Notion. The ghost is a clone of the block box at 0.4 that keeps the spot it was grabbed at under the pointer, with no offset; Blok's "+N" children badge stays on every ghost; a table's ghost is its grid alone, and an inline database's its view alone (`data-blok-drag-ghost` marks the part). A touch drag starts after a 500ms press; its ghost is 0.25. The dragged blocks stay in place at full ink, with their plates hidden. Every drop paint spans the block box: the content box plus 6px on each side. A nested block box ends 6px further in on the inline-end side per level (line and halo), and in a column it stops at the content on a side that faces another column.
   - The drop line is 4px of `--blok-blue-line-drop` (`rgba(35,131,226,0.43)`), the block box wide, just outside the holder's top or bottom edge (a line over a block sits there only for a container's first block; any other top slot is the line under the block above, on the seam), with a 2px notch in the page colour at its start. It fades in over 200ms, and out over 200ms when the drag ends. Under a table it spans the grid.
   - The side bar is 4px wide, its outer edge 8px out of the block box, as tall as the holder (or the column row). Beside a table it hugs the grid: as tall as the grid, 8px out of it. Between two columns it sits 8px out of the next column's box.
   - The drop halo has the selection plate's box. On a list row it is the row's box 2px in, whatever its neighbours; over a list row with nested rows it is their box 2px in, 2px above the line, as Notion's.
   - A drop into a block (an empty toggle of any kind, open or closed, or an empty tab) fills the block box with the plate's colour (`--blok-blue-fill-selection-overlay`), square, and draws nothing else: no line, no side bar, no tint. The top of a toggle's title still drops above it.
   - A side drop tints its container (`--blok-blue-fill-hover-overlay`), as Blok always did. After a drop the moved blocks are selected; a touch drop leaves nothing selected, as Notion's phone does.
   - A table row or column drag is Notion's own: its source empties but keeps its borders and fill, the ghost is a 0.9 page-color card with a 2px blue frame and the blue grip, and the 3px square line sits inside the hovered row on the edge facing the drag, drawn over the ghost.
   - The line, its hint lines, the fill and the bar fade in over 200ms. Each shallower depth the drop could also take shows one more line, stacked.
   - Under the last child of open toggles, each level's line takes x from its start to its end, all on the last row's bottom, stacked with every shallower line inside the outermost toggle. The outermost toggle's level holds from 2px into its box; only the gutter, or a pointer below the last row nearer the outermost toggle's bottom than the row's, drops after the outermost toggle, and that line never stacks (`toggleChain.ts`). When a toggle follows and closes up on it (Notion's box ends on the last row), the line after the toggle stacks too, and the toggle's level starts at its own line. A toggle heading keeps its rows below the last row, and past its inside shows the line after it up to its box's end.
   - Under a list row with a non-list block below, or with nothing below on the page, the child slot line sits 6px above the root line, with no stacked lines; its halo is the holder 2px in, so the line sits in its last 4px. The line nearer the pointer wins; on a tie the upper one. The child line takes x from 30px left of its start to its end (`raisedChildSlot.ts`). The last row of a callout is raised too; the last row of a toggle stacks its child line with the toggle's line. Inside a toggle, callout or quote the depths count from its children's slot, so a block nests under a list item there as on the page.
   - A drop inside a container gives it a halo (`--blok-blue-fill-hover-overlay`) 2px inside its block box.
   - The cursor is `grabbing` over the editor while a block is dragged.
7. **Rules for kinds Blok does not draw yet**, so a new feature starts from them: comments are yellow `rgb(255,203,0)` (rest 0.12 fill + 2px underline at 0.35; hovered or open 0.24 + solid underline; resolved nothing). A synced block shows a 2px `#f3ddcb` (dark `#53361f`) border, corner 6, only while the caret is in it. A database table cell range is Notion's (research/live-db-views-1.md): each cell in the range takes the 0.07 blue fill (`--blok-database-table-cell-fill`), the anchor cell an inset 2px ring (`--blok-database-table-cell-ring`, `--blok-blue-line-accent`; Notion measured `rgb(39,131,222) 0 0 0 2px inset`) with corner 2, and a range of several cells a 1px box. The fill handle is ringed in the same blue. A simple table's cell range is a 2px blue ring, corner 2, no fill. Box-selected board cards and a selected list row take the `--blok-selection` plate, 2px in.

- Every value lives in a token in `src/styles/colors.css`. Never write a highlight colour by hand.
- Notion's numbers and the evidence: `~/Packages/.blok-undo/highlight-lab/rules.md`. The playground's Design System → Highlights page shows each kind live.
- A new block is not done until it is in the selection paint fixtures and the hover paint fixtures, and both specs are green.
- A new block is also not done until it meets "Block selection behaviour" below.

### Block selection behaviour
What a block selection does, measured from Notion (selection lab, `~/Packages/.blok-undo/selection-lab/RULES.md`; ids below are its ids). This is what main does today. The playground's Design System → Selection page shows it on real blocks.

**Ways in.** Escape in a block's text selects that block; from a text range, every block it covers. A ⋮⋮ click selects the block and opens its menu; on a block already in the set the set stays. A lasso drawn from beside the text, or from a column's empty area, where it takes the column list. Shift+Up/Down at the very start or end of a text selects blocks (USER F2, 2026-11-10). Shift+click makes a range; Cmd+Shift+click adds or removes one block. Cmd+A from a caret goes text, then the block (USER, 2026-11-12, three stages kept 2026-12-15). A click beside a narrow picture selects it; a click on the picture opens the preview (USER, 2026-12-15). An arrow from a caret onto a block with no text selects it on the way past (Notion skips it, E30). A drop, Cmd+D, a paste and a link to a block select what they made or found.

**The table ladder** (C6, as Notion). Escape from a caret in a table cell selects the cell: a blue ring, no caret, no block selected. Escape again selects its row, again the table as a block, again clears. A container takes Escape from a caret in its children with `onNavigationEscape`, asked nearest first after every menu had its turn (`navigationMode.ts`). The cell and row rungs are the table's own (`TableCellSelection`, steps in `table-cell-ladder.ts`) and never leave the table: on a cell, arrows and Tab move it, Shift+arrows grow it, Backspace empties it, Enter or a letter puts the caret at its end; on a row, Up/Down move it, Shift+Up/Down grow it, Backspace deletes it (one undo step; the row above is selected), Enter, Tab, Left and Right do nothing. A cell's line is still selected by Cmd+A.
**Ways in.** Escape in a block's text selects that block; from a text range, every block it covers. A ⋮⋮ click selects the block and opens its menu; on a block already in the set the set stays. A click on a block's box off its text line selects the block, with no caret (E2): the space above or below, the side band out to the plate's edge, a list marker, the quote bar, the divider line; on a block already in the set the set stays (E20). A press there that moves 6px drags the block (Q3). A lasso drawn from outside every block box, or from a column's empty area, where it takes every block of the column list (Notion takes the list itself; that waits on Q1). Shift+Up/Down at the very start or end of a text selects blocks (USER F2, 2026-11-10). Shift+click makes a range; Cmd+Shift+click adds or removes one block. Cmd+A from a caret goes text, then the block (USER, 2026-11-12, three stages kept 2026-12-15). A click beside a narrow picture selects it; a click on the picture opens the preview (USER, 2026-12-15). An arrow from a caret onto a block with no text selects it on the way past (Notion skips it, E30). A drop, Cmd+D, a paste and a link to a block select what they made or found.
**Ways in.** Escape in a block's text selects that block; from a text range, every block it covers. A ⋮⋮ click selects the block and opens its menu; on a block already in the set the set stays. A lasso drawn from beside the text, or from a column's empty area, where it takes every block of the column list (Notion takes the list itself; that waits on Q1). Shift+Up/Down at the very start or end of a text selects blocks (USER F2, 2026-11-10). Shift+click makes a range; Cmd+Shift+click adds or removes one block. Cmd+A from a caret goes text, then the block (USER, 2026-11-12, three stages kept 2026-12-15). A click beside a narrow picture selects it; a click on the picture opens the preview (USER, 2026-12-15). An arrow from a caret onto a block with no text selects it on the way past (Notion skips it, E30). A drop, Cmd+D, a paste and a link to a block select what they made or found.

**One action table** (`blockSelectionKeys.ts`, code in `selection-key-actions.ts`, `selection-format.ts`, `selection-extend.ts`). A key on a selection runs the first action whose shortcut matches and whose checks pass; a key no action takes does nothing. The result depends only on the set, never on how it was made (K1). An action acts on the top-most selected blocks only: a selected parent counts once, with its children (K0). Copy, cut, paste, Cmd+D, the move keys, Ctrl+Cmd+L, Cmd+Shift+P, Cmd+/ and Cmd+Alt+T have their own listeners. Cmd is Ctrl on Windows and Linux.

- A letter or "/": nothing. Space: one block with a full-screen view opens it (`onNavigationFullScreen`), else nothing; outside a text field the page still scrolls. (Q5 is still open; this is what is built.)
- Enter on the first block: its `onNavigationEnter` if it acts (equation editor); else the caret at the end of its own text (code: the start; a toggle: its title); else a new empty line after it and its children.
- Shift+Enter: nothing. Enter, Backspace, Delete and Tab do nothing where editing is off.
- Cmd+Enter: the first block that acts decides. To-dos flip together, toggles open or close together, else its `onNavigationActivate` (open a page, a preview). Cmd+Shift+Enter: that action as "new tab".
- Backspace/Delete: every selected block goes, one undo step. A database asks first, a page goes to Trash with a toast, a locked block stays. Nothing is selected after; the next arrow selects the block before.
- Escape: clears the selection, no caret. The next arrow selects the block it left.
- Up/Down: the next block that shows, from the pivot (the moving end); stays at the page edges. A database's table or list view is walked row by row: Up from the block below picks its last shown row, Down from the selected database its first, as its own row pick ("1 selected"); past the first row the database is selected, past the last the block after it (`onNavigationStep`). Other views stay one block. Alt+Up/Down: next sibling. Cmd+Up/Down: first or last top-level block. Left: an open toggle closes, else the parent. Right: a closed toggle opens, else the first child. Columns and tabs are stepped through.
- Backspace/Delete: every selected block goes, one undo step. A database asks first, a page goes to Trash with a toast, a locked block stays. Nothing is selected after; the next arrow selects the block before (or after); with neither, Up selects the last top-level block and Down the first (K13).
- Escape: clears the selection, no caret. The next arrow selects the block it left; if that block is gone, Up selects the last top-level block and Down the first (K13).
- Up/Down: the next block that shows, from the pivot (the moving end); stays at the page edges. Alt+Up/Down: next sibling. Cmd+Up/Down: first or last top-level block. Left: an open toggle closes, else the parent. Right: a closed toggle opens, else the first child. Columns and tabs are stepped through.
- Shift+Up/Down: grow or shrink at the pivot. Down never steps into children; Up from a first child takes the parent. Not in a table cell.
- Up/Down: the next block that shows, from the pivot (the moving end); stays at the page edges. A column or a tab is never selected; Up from a column's first block selects the column list. Alt+Up/Down: next sibling. Cmd+Up/Down: first or last top-level block. Left: an open toggle closes, else the parent. Right: a closed toggle opens, else the first child. Columns and tabs are stepped through.
- Shift+Up/Down: grow or shrink at the pivot. Down never steps into children; Up from a first child takes the parent (from a column's first block, the column list). Not in a table cell.
- Cmd+Shift+Up/Down: the set moves one drop slot; container edges are slots, a closed toggle is hopped (`selection-move.ts`, one undo step).
- Tab nests each block under the block above; Shift+Tab moves it out after its parent.
- Cmd+A: the next stage, whatever made the selection: subtree, container, every block.
- Cmd+D: copies after the last selected block become the selection (Cmd+Shift+D: a database without rows). Cmd+C copies, read-only too; Cmd+X cuts; Cmd+V pastes after the last selected block and selects the paste.
- Ctrl+Cmd+L: one selected block copies its link, with a toast; several do nothing. Cmd+Shift+P: Move to. Cmd+/: the block menu.
- Cmd+Alt+digit (Windows: Ctrl+Shift+digit): 0 text, 1–6 H1–H6, 7 toggle, 8 code; 9 waits on the page tool's import. Cmd+Shift+5/6/7: bulleted, numbered, to-do. Every root must turn, or nothing happens; a callout stops it (no unwrap yet). A selected column list rides along unchanged, in the keys and the menu. Cmd+Shift+H: the last used color, again to remove. Cmd+B/I/U/Shift+S: the mark over every block's whole text. All one undo step; the set stays selected.
- Cmd+Alt+T: opens or closes every toggle on the page, selection or not.
- Read-only (L1–L3): the keys reach the same table through a document listener (`BlockSelection`), as the keyboard controller is off there. Arrows, Shift+Up/Down, Escape and Cmd+A select as on an editable page. Every edit key does nothing; Cmd+C copies; Cmd+Enter opens a toggle but never checks a to-do. The ⋮⋮ menu offers only Copy link (Q10 keeps it). `selection-read-only-law.spec.ts` presses each key.

**A column list is a block** (C5, Q1). Its padding shows its own ⋮⋮, its menu is titled "Columns", and one plate covers both columns. Left from a block in a column selects it. A column is never selected. Deleting a column's blocks removes that column; the other columns' blocks stay, and a list left with one column dissolves into its blocks (C3). The whole list goes only when it is selected itself.

**The menu frame** (⋮⋮, right click, Cmd+/): Search actions… on top, then the title line (the kind, or "N blocks"), then Turn into ›, Color › where every block takes it, the tool's own rows, then Copy link, Duplicate, Move to, Delete. `blockMenu.rows` orders the tool's rows; past five, Turn into and Color counted, the rest go under More options ›. `blockMenu.lead` rows come before Turn into. `blockMenu.titleKey` names the title when toolbox entries do not.

**A new block must declare** a row in `test/playwright/fixtures/selection-behaviour-fixtures.ts` (clicks, parts, Enter, Cmd+Enter, Space, menu title and first group), plus `onNavigationEnter`, `onNavigationActivate`, `onNavigationFullScreen`, `onNavigationStep` (rows it draws itself) and `blockMenu.rows`/`titleKey` where it has them. `selection-behaviour-coverage-law.test.ts` fails without the row. `selection-entry-law.spec.ts` clicks it, `selection-keys-law.spec.ts` presses its keys, `selection-origin-law.spec.ts` checks every origin gives the same result, `selection-menu-law.spec.ts` opens its menu. A `pending` RULES id runs as `test.fail()`; delete it when you fix the case, never add one to hide a failure.
**A new block must declare** a row in `test/playwright/fixtures/selection-behaviour-fixtures.ts` (clicks, parts, Enter, Cmd+Enter, Space, menu title and first group), plus `onNavigationEnter`, `onNavigationActivate`, `onNavigationEscape`, `onNavigationFullScreen` and `blockMenu.rows`/`titleKey` where it has them. `selection-behaviour-coverage-law.test.ts` fails without the row. `selection-entry-law.spec.ts` clicks it, `selection-keys-law.spec.ts` presses its keys, `selection-origin-law.spec.ts` checks every origin gives the same result, `selection-menu-law.spec.ts` opens its menu. A `pending` RULES id runs as `test.fail()`; delete it when you fix the case, never add one to hide a failure.
**Click layers** (`src/components/utils/click-layer.ts`, one resolver for every press handler). The text line is each own input's content box plus 2px; the rest of the holder, across the content box plus the plate's 4px, is the box. Never move padding to change it. A part that acts (link, button, field, iframe, `data-blok-own-click`) keeps its click. `static clickSelects = false` makes the box inert: table, database and page; a layout block (`isLayout`) never selects. Shift+click and Cmd+Shift+click keep their own paths. On a read-only page a box click still selects, and no press drags (DragController refuses it, at the start and at the drop). A tool never selects its own block (`tool-click-select-law.test.ts`). The two defaults are one switch each: `CLICK_SELECTS_BY_DEFAULT` (Q2, `tools/block.ts`) and `BOX_PRESS_DRAGS` (Q3, `rectangleSelection.ts`).

**A new block must declare** a row in `test/playwright/fixtures/selection-behaviour-fixtures.ts` (clicks, parts, Enter, Cmd+Enter, Space, menu title and first group), plus `onNavigationEnter`, `onNavigationActivate`, `onNavigationFullScreen` and `blockMenu.rows`/`titleKey` where it has them. `selection-behaviour-coverage-law.test.ts` fails without the row. `selection-entry-law.spec.ts` clicks it, `selection-keys-law.spec.ts` presses its keys, `selection-origin-law.spec.ts` checks every origin gives the same result, `selection-menu-law.spec.ts` opens its menu. A `pending` RULES id runs as `test.fail()`; delete it when you fix the case, never add one to hide a failure.

**Pending** (not built; do not document them as built):
- E2: a click on a block's box off its text line selects it. Built only around pictures, video and the breadcrumb.
- E9–E12: the divider line, list marker and quote bar select; a table and a database never select on a click.
- K7: Enter opens a file's, embed's or bookmark's input and does nothing on a database (today it adds a line). K3, K9: Space and Cmd+Enter on an embed.
- Containers: Q1 column list as a unit, Q8 the table Escape ladder. Q9: database rows of board, gallery, calendar and timeline views by arrow, and a row's own "Page" menu.
- Containers: Q1 column list as a unit, Q9 database rows by arrow. C6: Cmd+/ on a selected cell or row opens the table menu, and a selected row shows its grip.
- Containers: Q8 the table Escape ladder, Q9 database rows by arrow.
- Q2–Q7, Q10, Q11 wait on the user: box clicks for third-party tools, drag vs lasso, text-edge Shift+arrow, typing, Tab children, the digit map, read-only menus, Ask AI in the menu.
- Containers: Q1 column list as a unit, Q8 the table Escape ladder, Q9 database rows by arrow.
- Q2–Q7, Q10, Q11 wait on the user: box clicks for third-party tools, drag vs lasso, text-edge Shift+arrow, typing, Tab children, the digit map, whether read-only keeps the ⋮⋮ menu, Ask AI in the menu.
- Q4–Q7, Q10, Q11 wait on the user: text-edge Shift+arrow, typing, Tab children, the digit map, read-only menus, Ask AI in the menu.
- Q2–Q7, Q10, Q11 wait on the user: box clicks for third-party tools, drag vs lasso, text-edge Shift+arrow, typing, Tab children, the digit map, read-only menus, Ask AI in the menu.

### Hover
A block never takes a hover fill, shadow or outline (Notion). Hovering a block shows only its gutter (+ and ⋮⋮) and its own controls.

- A part that acts like a row or button takes `--blok-fill-hover-overlay`: a page or page-link row, a file row, a contents row, a breadcrumb crumb, the toggle arrow, an unchecked to-do box.
- A page mention takes `--blok-fill-mention-hover-overlay` plus a 3px spread of it. Date mentions, equations, inline code, list markers and plain links take no fill.
- No focus ring on a block. An empty line shows its placeholder only while focused.
- Only the innermost block's controls show; an outer block's + and ⋮⋮ hide while a part inside shows its own (USER 2026-12-15). A part with its own + and ⋮⋮ carries `data-blok-own-controls` (`DATA_ATTR.ownControls`); `gutter-controls-innermost-law.spec.ts` hovers each case.
- `test/playwright/tests/ui/hover-paint-law.spec.ts` hovers every tool. `test/unit/architecture/hover-paint-coverage-law.test.ts` fails when a block tool is missing from its registry (`test/playwright/fixtures/hover-paint-fixtures.ts`).
- Kept on purpose: the toggle arrow tints when the pointer is anywhere on the title row (USER, 2026-08-19), and the spacer's dashed outline (exempt in the law).

### Hints show on hover only, after a delay
A hint (tooltip) NEVER shows instantly. It shows only when the pointer hovers its trigger, and only after a delay. Focus never shows a hint, because a click focuses its target and the hint would pop up at once.

- Use `onHover` or `show` from `src/components/utils/tooltip.ts`. They wait `HINT_DELAY` (500ms) by default. They raise any shorter `delay` to `MIN_HINT_DELAY` (300ms). There is no warm window, so moving to the next trigger waits again.
- `showReadout` skips the wait. Use it only for live feedback during a gesture, like the table's `3×4` size readout while dragging. Never use it for a hover hint.
- Do not add a `focus`/`focusin` listener that shows a hint, and do not pass a `delay` below the minimum.
- Hover cards with their own timer follow the same rule: the toolbox preview card (`src/components/ui/toolbox-preview.ts`) and the link hover card. No warm window. One exception (USER, 2026-10-07): an open toolbox preview card moves to the next row and swaps its drawing at once, and stays open over a section label; only its first open waits.
- One exception (USER, 2026-12-14): the breadcrumb navigator (`src/components/breadcrumbs/navigator.ts`) is a menu, not a hint. As in Notion, a crumb's menu opens 115ms after hover, a row's children 110ms, and every card closes 200ms after the pointer leaves.
- `test/unit/architecture/hint-delay-law.test.ts` enforces this. A new `showReadout` user goes in its `READOUT_USERS` with a reason.

### Menu geometry mantra
Every menu has the same bones: **4 · 12 · 40 · 28**. Measured from Notion's menus (USER, 2026-12-01). It holds for every menu, card, picker and panel that lists rows, now and in future. Desktop only: a phone keeps its taller touch rows.

1. **4 — the plate.** A row's hover plate sits 4px in from the card's left and right. The first and last plate sit 4px from the card's top and bottom when nothing else (a field, a footer) is there.
2. **12 — the content edge.** Everything that is not a plate sits 12px in from the card, on both sides: the search field, section labels, divider lines, footer notes, the icon box's left side, and the right end of shortcuts, "›", "✓" and switches.
3. **40 — the label.** A label starts 40px in: 4 plate + 8 padding + 20 icon box + 8 gap. A row with no icon starts its text on 12.
4. **28 — the row.** A plate is 28px tall. Plates sit 1px apart. A two-line row grows; its label stays on 40.
5. **Lines** run from 12 to 12, never to the card's edge. A plain line keeps 4px clear of the plates above and below; a line that starts a labeled group follows the gap rules below.
6. **The search field** sits 12px from the card's top and sides and is 28px tall. Its text starts 6px inside it, at 18. A glyph, if any, takes that spot and the text follows it.
7. **Boxes, not ink.** Line up boxes, not drawings: a label sits on the icon box's left edge, wherever the drawing inside starts. A "›" box ends on 12; its ink ends a few px short of a shortcut's text, and that is right.

- One exception (USER, 2026-12-14): in the breadcrumb's "…" list, a nested page's row starts with Notion's "↳", so its icon sits on 38 and its label on 66.
- The numbers live in one place: the `--blok-menu-*` tokens at the top of `src/styles/popover-animation.css`. Never write 4, 12, 28 or 40 by hand in a menu rule.
- `test/playwright/tests/ui/menu-geometry-law.spec.ts` opens every menu and checks each number to 0.5px. `test/unit/architecture/menu-geometry-coverage-law.test.ts` fails when a file that builds a menu is not in that spec's registry (`test/playwright/fixtures/menu-geometry-surfaces.ts`, plus one file per area in `test/playwright/fixtures/menu-geometry/`). A new menu is not done until it is there and green. Its `PENDING` list is debt: register a menu and remove its line; never add one.

### Menu gap rules
The space between a menu's parts follows nine rules (USER, 2026-12-04), measured live from 15 Notion menus. They hold for every menu, card, picker and panel, now and in future. Text gaps run to the text itself, not to its line box.

1. Rows sit 1px apart.
2. A plain line has 4px above and below. The first row is 4px from the top, the last 4px from the bottom.
3. A section label at the top of a menu starts 10px down.
4. A section label sits 9px above its first row.
5. A labeled group after another group starts with a line: 9px from the last row to the line, 12px from the line to the label.
6. A search field: 12px to the first row, 18px to a section label.
7. A name field (property, view or option name): 8px to the first row. A cell editor's top field: 10px to its label.
8. Footer notes: 13px below the line, 6px under their title, then 4px apart, 13px above the bottom.
9. The view settings panel and its pages: 11px from a row to a line, then 8px to a row or 16px to a label.

- The numbers live in the `--blok-menu-*` and `--blok-panel-*` gap tokens in `src/styles/popover-animation.css`. Never write them by hand. A label's margin must subtract its half-leading, so the text, not the box, lands on the number.
- `test/playwright/fixtures/menu-gap-check.ts` reads a menu top to bottom and checks each rule; `menu-geometry-law.spec.ts` runs it on every registered menu. A menu's `gaps` option says `mode: 'panel'` or names a gap Notion itself sets differently (`allow`, with the measurement).
- Notes and the measuring harness: `~/Packages/.blok-undo/gap-lab/` (`gap-rules.md`, `notion-live/`).

### Block gap rules
The space between blocks follows Notion (USER, 2026-12-11), measured pair by pair, on the page and inside containers. It holds for every block, now and in future.

1. **Spaces add up.** Every block keeps a space above and a space below what it shows (its text line, a card's edge, a line, a picture). The gap between two blocks is the first one's space below plus the next one's space above. Never a margin on a tool's root: margins collapse.
2. **The spaces**, above / below: paragraph, list items, toggle 10.5 / 10.5; heading 1 33.5 / 10; heading 2 and toggle heading 29.5 / 9.7; heading 3 25 / 9.5; quote, callout, code, image, video, audio, bookmark, embed 8 / 8; file 9 / 9; divider 6 / 6; table 16 / 32; contents 14.5 / 15.4; page link 9.1 / 6; a column list has 12px padding.
   An inline equation, inline code or a page mention never makes its line taller (USER, 2026-12-14). A tall one overhangs the line, as in Notion.
   A database (USER, 2026-12-14) keeps 5.9 above its title text. Below depends on the view: numbers run text to text. An empty list's New page text sits 17.11 under the title text; with rows, the first row's text sits 18.11 under it, rows 15 apart, New page 14 under the last row. The New page text sits 21.5 over the next paragraph's text. A board keeps 16 under its columns. A calendar keeps no room under its last week: 11 to the next paragraph's text. A table's body rows are 38 apart, text top to text top; a table and a timeline keep their own room below.
   A gallery card's preview is 16:9 of the card's width, and its name starts 11px in (USER, 2026-12-14).
3. **Neighbours close up.** Two list items (bullet, numbered, to-do, toggle) sit 11px apart, at every level. Two page links sit 5px apart.
4. **Containers.** Inside a container the pairs are the page's pairs. A toggle's first child sits 4.5px under the title line, and 6px more follows its last child. A quote's first child sits 2.5px under the quote's text line, plus its own space (USER, 2026-12-14). A heading first in a callout or a column has no extra space above.
   An open, empty toggle heading's hint sits 11px under the heading, and 28px above the next line (USER, 2026-12-14). That is where a lone child's line would sit.
5. **Nesting** (USER, 2026-12-14). Measured in Notion with every kind of child, one to three levels deep. It holds for any block with children: paragraph, list item, toggle, toggle heading, quote, callout.
   - A first child sits 6px closer to its parent than the same pair on the page.
   - After a last child, each level it closes adds 6px. Stepping out of three levels adds 18.
   - The 6px sits inside the parent's box. A quote bar or callout card grows by it; the gap after the container stays the same.
   - Under a list item or a toggle, a list item or toggle child closes up like rule 3 (11px). A page link first child sits 10px closer. A last child that is a list item, toggle or page link adds nothing.
   - A page link block is 40px tall, 6px above and below its 28px row. As a first child it takes the room a toggle first child takes, with no correction (Notion recheck, 2026-12-16).
   - Under a paragraph or toggle heading a first child never closes up, even a list item.
   - A list item pairs with its tree neighbour: the sibling above it, or its parent if it is the first child. Not with the last line of that sibling's children.
   - A column list nests like any other child (USER, 2026-12-14). Under a paragraph or list item it starts one indent step in and keeps its 46px gutter. Its own blocks keep their own spaces.
6. **Side to side.** The text column is 8px into Notion's 720 block and 704 wide, as in Notion (USER, 2026-12-15): the content box is 708 (`--max-width-content`) and text sits 2px inside it. The ⋮⋮ handle ends 18px before the text. List text starts 30px in, and each nested level adds 32. A numbered item keeps its text at 30 whatever its number: 10. and 100. hang out to the left (USER, 2026-12-14). Toggle children start 2px past the title text. The quote bar sits on the text edge, with the text 22px past it. A callout's card starts on the text edge (USER, 2026-12-14). A callout's text starts 45px in; its emoji is 16.8px, in a 20x26 box 16.59px in. A picture is 704px wide; an upload narrower than that keeps its own width, never under 10% (`ImageData.width`). A paragraph's child starts 30px in per level (USER, 2026-12-14), set by `--blok-block-indent-step`. Dragging sideways steps by the same indent the block will land at (USER, 2026-12-14).
7. **Captions.** An empty caption takes no room until the caption button opens it. Caption text sits 7.5px under the picture.
   - Video, audio, embed and file captions follow Notion too (USER, 2026-12-14). The caption's line starts 5.95px under the frame or card. The audio caption sits under the card, not inside it.
   - From the caption's line to the next paragraph's line: video 22.255, audio and embed 22.45, file 14.45.
8. **Fills** (USER, 2026-12-14). A block fill reaches 2px past its text line on every side; it never moves a gap. Across, it keeps a paragraph's edges, so a toggle's fill covers its arrow. A list item (bullet, numbered, to-do) can take a fill too (USER, 2026-12-14). Its fill covers the marker or checkbox and moves in with the level. A bullet or number fill starts 2px left of the marker. A to-do fill starts 6px left of its box: the box sits 4px in from the text edge, and the fill keeps the paragraph's edge, 2px left of that edge. Two filled blocks stay two plates. `[data-blok-block-fill]` in `main.css`; `block-fill.spec.ts` reads the pixels.

- The numbers live in the `--blok-gap-*` tokens at the top of `src/styles/block-gaps.css`. The space sits in the block holder's padding. Never write a gap by hand in a tool.
- Never pair two holders with a sibling selector (`A + B`): Chrome then restyles every following block when one is added or moved (a 40x8 table mount went from 20k to 109k styles). `src/components/utils/block-neighbors.ts` marks a holder with `data-blok-follows`; key a neighbour rule on that.
- `test/playwright/tests/ui/block-gap-law.spec.ts` checks every one of the 361 pairs against Notion's measurement within 0.02px (Chrome's 1/64px step), on the page and inside a toggle, a toggle heading, a callout, a quote and a column. Text counts as its whole line box, so the check holds in any font and browser. It also checks every other block between two paragraphs, the image caption, and the nesting rule: every kind as a first and last child (a column list too, with its indent), three levels deep, list items under each parent, every kind as a quote's first child, and Tab/Shift+Tab.
- Paragraph and list item children are flat holders with a `data-blok-depth`. `src/components/utils/block-neighbors.ts` reads the tree from those depths and marks each holder (`data-blok-follows`, `data-blok-nest-out`). The count is an attribute, never a custom property: a custom property inherits, so a change on a container restyles its whole subtree. Inside a column or a tab the depths are not a tree, so nesting gaps are left out there, as Blok draws no nesting inside them. A column list itself takes its tree depth, like any other child; only its columns and their blocks are flush (`updateBlockIndentation` in `hierarchy.ts`).
- `test/unit/architecture/block-gap-law.test.ts` fails when a tool root gets a vertical margin, or when a block tool has no entry in `test/playwright/fixtures/block-gaps/spaces.ts`. A new block is not done until it has its spaces there and the spec is green.
- The playground's Spacing page shows every rule on real blocks.
- Notes and the measuring harness: `~/Packages/.blok-undo/gap2/` (`gap-rules.md`).

### Corner rules
Every rounded thing in Blok, now and in future, takes its corner from these rules (USER, 2026-12-01). Measured from Notion. Desktop and phone alike.

1. **Cards are 10.** Menus, popovers, panels, pickers and hover cards. The inline text toolbar's own card is 14; its submenus are 10. Modal dialogs are 12. A floating toolbar or bar is not a card: it takes rule 3 (Notion's 28px code-block toolbar is 6).
2. **Nested rows and controls share a centre.** A row or a control (short side 34px or less) near a rounded parent's edge is `max(4, min(own, parent − gap))`, measured from the parent's padding edge: rows 4px inside a 10 card are 6. Larger parts keep their own corner (Notion's board card sits 8px inside its column and is still 10), unless they sit flush against the parent's edge, where they take the parent's inner corner. The parent publishes `--blok-radius-inner`.
3. **Otherwise the short side decides.** Up to 20px → 4. 21–34px → 6. 35px and up → 10. Menu rows stay 6 at any height.
4. **Fields are 7** at any height (a 6 fill inside a 1px line).
5. **Pills stay pills**: chips, status labels, switches, avatars, colour dots. A button is never a pill; it takes rule 3.
6. **Blocks are 10** (code, bookmark, callout, board cards, media). The tabs block frame is 16.
7. **The selection plate shares a centre with the block's frame** (USER, 2026-12-15). Over a rounded frame (card, picture, player), the plate's corner is the frame's corner plus the gap between them, 6: a 10 frame gets 16, the tabs' 16 gets 22. A picture or player's plate hugs it at any width, so its corner is always frame + 6. A table's plate is its grid, so 0. Every other plate is 4. Bookmark and audio keep 4, as in Notion (USER, 2026-12-15).
8. **Checkboxes are 1.5.**
9. **Like parts share one corner.** Repeated parts of the same kind and size in one card (tiles, tabs, a row's buttons) all take the smallest corner any of them gets, so a grid never rounds its edge tiles differently.

- The values live in role tokens in `src/styles/colors.css` (`--blok-radius-surface`, `-inline-card`, `-dialog`, `-field`, `-control-sm/-control/-control-lg`, `-block`, `-tabs`, `-selection`, `-checkbox`, `-pill`). Never write a radius by hand; `radius-law.test.ts` bans it.
- `test/playwright/tests/ui/rounding-law.spec.ts` opens every surface in `test/playwright/fixtures/rounding-surfaces.ts` and judges every rounded element in it, at rest and with every hover, focus and selected style on. `rounding-blocks-law.spec.ts` does the same for every block tool. The rules are one pure function, `test/playwright/fixtures/rounding-rules.ts`, unit-tested in `rounding-rules.test.ts`.
- `test/unit/architecture/rounding-coverage-law.test.ts` fails when a file that builds a floating surface is not in that registry. A new surface is not done until it is there and green.
- The law cannot tell a button from a chip, so it accepts any pill. Rule 5 for buttons is on you.
- One exception (USER, 2026-12-14): a block's background fill is 3 (`--blok-radius-block-fill`) at any height. Notion's is 6, but the user wants it less round. The law knows it as the `block-fill` role.

### A scrollbar never runs into a rounded corner
A scroll area that fills a rounded card puts the ends of its scrollbar under the card's corner curves, and the curve clips them (USER, 2026-12-01). The bar stops where the straight edge stops.

- Do not let a native scrollbar show inside a rounded card. Use Blok's own thumb, `ScrollThumb` in `src/components/utils/scroll-thumb.ts`: pass it the scroll area and the card, and its track stops short of each corner the list reaches into. The card must be positioned.
- Inside a popover, mark the scroll area `data-blok-popover-scroller` instead. The popover's thumb follows it.
- Do not write a second thumb, and do not fix a corner with padding picked by eye.
- `test/unit/architecture/scrollbar-corner-law.test.ts` lists every scroll area in `src/` with a verdict. A new `overflow: auto` fails it until you add the area with its verdict. Its `broken` entries are debt: fix one, move it to `thumb`, lower `BROKEN_BUDGET`. Never add one.

### One block menu, one look
Every block's ⋮⋮ menu is the same component with the same look (USER, 2026-11-30). A tool may change its items and their behaviour (a Trash prompt, a lead group). It never gets a look of its own: no `blockMenu.class` restyle, no `minWidth`, no `:not(...)` carve-out from the shared look in `src/styles/popover-animation.css`.

- Its spacing is the menu geometry mantra above, like every other menu.
- `test/unit/styles/database-table-menus-css.test.ts` fails if a stylesheet names `blok-database-block-menu`. `database-menus-look.spec.ts` checks the database menu matches a paragraph's menu, style for style.



### Every action is instant
A key, click or menu step must feel instant (USER, 2026-12-13). The usual cause of lag is Chrome restyling far more elements than changed. Rules:

- **Measure in the user's engine too.** The user runs Arc, which is Chromium 157. E2E runs Chromium 159, where some selectors are cheap that cost a whole-page restyle in 157. Check a perf fix in Chrome for Testing 157 as well (`npx @puppeteer/browsers install chrome@157.0.8103`, Playwright `executablePath`).
- **Count restyled elements, not milliseconds.** Use `countStyled` from `test/playwright/tests/helpers/style-trace.ts`. Milliseconds swing with machine load; element counts do not.
- **Never flip state on `<html>`, `<body>` or a big host that many rules hang off.** `data-blok-modality` changes on every key and click. A focus rule gated on it must put `:where([data-blok-focus-mark])` on its subject; `input-modality.ts` sets that mark on the focused element only.
- **No sibling combinators** (`A + B`, `A ~ B`) on anything whose children change. Once MathML has rendered, one child insert restyles the whole parent. Stamp an attribute instead (`data-blok-follows`, `data-blok-popover-item-after-separator`).
- **No inherited property or custom property written on a container** to restyle its children (`pointer-events`, `color`, `--x`). Write the physical property on the element that needs it.
- **Do not re-insert an element to move it.** `appendChild` of an attached node drops the computed style of its whole subtree. Keeping a top-layer popover in place starts its `overlay` transition, so suppress the transition around the promote (see `promote()` in `popover-desktop.ts`).
- **Build hidden things lazily, and stop their loops.** A hidden preview keeps its rAF and `timeupdate` work running; box reads inside them force layout.
- **No write that changes nothing.** Skip a DOM write when the value is the same.
- **`A:hover B` needs a rare subject.** B must name a class, an id, a tag other than div/span/svg, or an attribute every row does not carry. Chrome shares one `:hover` set across rules, so a bare `B` restyles everything under a hovered menu.

Guards: `test/unit/styles/modality-gate-invalidation-law.test.ts`, `test/unit/architecture/hover-ancestor-feature-law.test.ts`, and the E2E `*-restyle.spec.ts` files in `test/playwright/tests/ui/` (keyboard/mouse switch, Enter after a click, block insert, "/" menu, inline toolbar). A new menu, toolbar or per-keystroke path gets a budget in one of those specs.

## Testing

### Critical Rules (Violations = Wrong Work)

**E2E:**
- Build runs automatically before tests - no manual step needed
- NEVER use CSS class selectors → use semantic locators or `data-blok-testid`
- NEVER forget async/await → Playwright is async
- NEVER assume immediate availability → use waitFor or auto-waiting

**Unit:**
- NEVER use `@ts-ignore`, `any`, or `!` → use proper type guards
- ALWAYS call `vi.clearAllMocks()` in beforeEach
- NEVER mock what you're testing → mock dependencies only
- ALWAYS restore mocks in afterEach (`vi.restoreAllMocks()`)

**Architecture:**
- Test behavior through public APIs, NOT private methods
- Test event emissions with proper data
- NEVER bypass the module system

**Bugs:**
- ALWAYS write regression test BEFORE fixing
- Test MUST fail first (otherwise it's not a regression)
- NEVER fix without test coverage

### Patterns

**Mocking modules**: copy the pattern in `test/unit/blok.test.ts`.

**Factory fixtures**: copy the pattern in `test/unit/components/modules/blockManager.test.ts`.

**E2E locators** (priority order):
1. Role-based: `page.getByRole('button', { name: 'Submit' })`
2. Text-based: `page.getByText('Hello World')`
3. Test ID: `page.getByTestId('block-settings')` (uses `data-blok-testid`)
4. NEVER: CSS class selectors

**Custom tools** in E2E: inject the class source as a string via `classCode`, not as a module import.

### Mutation tests — when to write one

A live mutant is a question, not a task: **"if I break this line, does any user-visible behaviour change?"** Write a test only when that question has a real answer. Blok's baseline has tens of thousands of live mutants; chasing the number is not the goal and never was.

**Write the test when the mutant maps to a real defect:**

- **Boundaries and operators in geometry, indices and coordinates** — `<` vs `<=`, `i + 1` vs `i`, `Math.max` vs `Math.min`. These are almost never equivalent, and a live one is usually a real off-by-one.
- **Silent-data-loss paths** — sanitizers, paste handlers, table cell content, saved-data serialization, hierarchy/reparent. A break here does not throw; it ships and corrupts a consumer's document.
- **Code that already regressed once.** A live mutant next to an existing regression test means that test asserts the wrong thing.
- **Conditions that gate visible UI** — show/hide, enabled/disabled, early returns.

**Do NOT write the test when:**

- **The mutant is equivalent.** No honest test can kill it. Mark it and move on — NEVER bend an assertion until it goes green.
- **It is only for the percentage.** A test written to kill a mutant rather than to describe behaviour is a test on the implementation. It breaks on the next refactor and protects nothing.
- **The target is logging, a dev-only gate, or a type-only surface.** `import type` is erased at runtime, so a type-only importer can never kill anything.
- **The mutant is `NoCoverage`.** That does NOT mean "untested" — it usually means the run never reached it. Find out why first.

**How to write it.** The test describes the user-facing scenario the mutant would break, not the mutant. **The assertion about the defect goes FIRST** — otherwise an earlier, unrelated assertion fails and "kills" the mutant without ever checking the thing the test exists for.

**When to run.** Not a per-commit gate. `yarn mutate` (see `scripts/mutation-scope.mjs`, `stryker.config.json`) is a periodic audit, scoped to the area you changed.

## Configuration

**DO NOT modify** without explicit request: `vite.config.mjs`, `vitest.config.ts`, `playwright.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `package.json`, `.env`

## Types

**Published-types law**: `types/*.d.ts` is the hand-authored public type surface (the build emits only JS bundles — no `.d.ts` generation), so `exports` points every subpath's `types` at a file under `types/`. NO file under `types/` may re-export/import from a module that resolves into `src/`. A consumer's `tsc` follows the declaration graph from `types/`, and a `../src/...` specifier drags raw implementation `.ts` into their program — which then needs packages blok never declares as runtime `dependencies` (transitive type-only deps like `micromark-util-types`/`@types/mdast`), exploding their build with TS2307/TS7006 (this is what shipped in 0.24.0 via `react.d.ts` → `markdown.d.ts` → `../src/markdown`). To expose a value implemented in `src/`, hand-author its signature in `types/` (see `types/markdown.d.ts`) or generate a self-contained declaration (see `types/icons.d.ts` + `scripts/generate-icons-dts.mjs`) — never re-export from `../src/`. Mechanically enforced by `test/unit/architecture/published-types-no-src-refs.test.ts`.

**Hand-transcription drifts — generate instead**: every published declaration that MIRRORS a `src/` value (rather than describing a hand-authored API) must be generated + drift-tested, because transcription silently rots. `types/data-attributes.d.ts` proved it: 17 of DATA_ATTR's ~110 attributes were missing from the published type — including `nestedBlocks` (`data-blok-nested-blocks`), the container slot every nesting tool's stylesheet targets — plus one phantom key the runtime never had. Consumers typing `DATA_ATTR.nestedBlocks` got TS2339 and hard-coded the raw string. **Rule: after adding/renaming/removing a data attribute in `src/components/constants/data-attributes.ts`, run `node scripts/generate-data-attributes-dts.mjs`.** `test/unit/architecture/published-types-no-src-refs.test.ts` fails on any key/value drift.

## Icons

All icons live in `src/components/icons/index.ts` as exported SVG string constants.

**Read `src/components/icons/README.md` before drawing or changing an icon.** Blok Line uses shared geometry, not just matching stroke widths. Check the family at 16, 20 and 24 px in `/icons`; add a relationship test so future drawings cannot drift.

**Kin parts (USER, 2026-12-11).** Icons that share a part draw it the same: one frame, one chevron, one dot size, one digit. Reuse the part; do not redraw it.

- Reuse means code, not copied text: shared parts are constants and builders (`chevron()`, `cross()`, `dot()`) at the top of `src/components/icons/index.ts`. `icon-shared-parts-law.test.ts` fails on a copied part.

- Every icon sits in one meaning group, and its shared parts sit in kin groups, in `test/unit/components/icons/icon-kin.json`.
- `icon-kin-law.test.ts` fails when a member drifts more than 0.05 from its group's reference, or when a part nearly matches a group it is not in.
- A part that must differ is listed as `kept` with the reason. Never widen the tolerance to make a drift pass.
- The README's "Kin parts" section has the steps.

**Size-true rules (USER, 2026-11-30).** An icon looks the same weight and size as its neighbours everywhere. The README's "Size-true rules" section is the contract. In short:

- An icon is shown at 16, 20 or 24 px only. Never set a size in between in CSS.
- One exception (USER, 2026-12-16): the page icon on page rows, page links and mentions fills its box like Notion's.
- The line is 1.25 px at every size. Never scale a drawing to another size.
- A 16 px icon has its own drawing on a 16-unit canvas: at most three features, strokes at least 1.5 clear apart.
- A full-size drawing fills its box, sits on the centre, shares its family's frame, and stays inside the ink budget.

The dev playground (`index.html`) has a `iconGroups` object (around line 909) that groups icons into named categories for the `/icons` gallery tab. **This list is manually maintained.**

**Rule: whenever you add a new icon to `src/components/icons/index.ts`, you MUST also add its export name to the appropriate group in `iconGroups` in `index.html`. Place it in the most fitting existing category, or create a new named category if none fits.**

**Rule: after adding/renaming/removing an icon, run `node scripts/generate-icons-dts.mjs` to regenerate the published `types/icons.d.ts` (self-contained declaration; see the Published-types law under Types). `test/unit/architecture/published-types-no-src-refs.test.ts` fails until it's in sync.**
