# CLAUDE.md

Project guidance for Claude Code (claude.ai/code) working with this repository.

---

## IMMEDIATE COMPLETION CHECKLIST

**STOP! Before saying "done" or "complete", verify ALL of the following:**

```
[ ] 1. Did I write tests FIRST, watch them FAIL, THEN write code? (IRON RULE)
        Bug fixes: also watch the fix PASS, then re-run the related tests.
[ ] 2. Did I reuse the shared part, or move the code to one? No copies (REUSE FIRST)
[ ] 3. `git pull` and `git push` succeeded
[ ] 4. `git status` shows "up to date with origin"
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

2. **Fix the failures you own** — Fix small ones directly. Use subagents only for large, independent groups of failures.

3. **Re-run the failing checks** — Do this after every fix is in. If new failures appear, repeat from step 1.

**No rationalizations:**
- "All failures are pre-existing" → VERIFY with `git diff`. Don't assume.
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

Before declaring done: run quality gates (`yarn lint` and the related tests), push, clean up local state, and hand off context. Run the checklist above.

Scope note: lint only the files you changed while iterating. The full-project `yarn lint` is the FINAL gate before done, and it is not optional here. NEVER run the full `yarn test` or the full E2E suite, not even as a final gate. It outlasts the shell limit. Pick the related tests on purpose: the tests of the changed modules, tests that import or name a changed symbol, and the law tests the change trips (`test/unit/styles` and `test/unit/architecture` for CSS or new `src/` files).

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

## Reuse First (Architectural Law)

**Everything in Blok is built once and used everywhere (USER, 2026-12-26).** This holds for solutions, components, styles, colors, sizes, motion, icons, texts, tests and server code. It is a hard requirement, like "Everything Is a Block".

1. **Look before you build.** Search for a part that does the job, starting with the map in `.claude/rules/reuse.md`. Say in the commit body which part you used or extended.
2. **Extend, do not copy.** If a part almost fits, give it an option or widen it. Never copy it and change the copy.
3. **Fix it where it lives.** A bug or a slow path in a shared part is fixed in that part. If the same fault can exist elsewhere, search for it and fix every place through one shared part in the same change.
4. **Two places need it: one shared part.** The second user moves the code to a shared module. Never write it a second time.
5. **A new part has a general name, a home next to its kind, and a line in the map.** Name who else must use it, or move them in the same change.
6. **Remove what a shared part replaces** in the same change. Two ways to do one thing is not done.

Two things that only look alike today but change for different reasons stay apart. Say why in the commit body.

`test/unit/architecture/copied-code-law.test.ts` fails on a function body or style rule that is a copy of one in another file. Its list of known copies only gets shorter.

## Commands

Scripts live in `package.json`. Two things it does not tell you:

- `yarn serve` starts the collaboration backend alongside the playground. Pass `--no-server` for the playground alone.
- Single test: `yarn test [file]`, `yarn test -t "pattern"`, or `yarn e2e [file] -g "pattern"`

## Releasing

Run `yarn release <version>`. Publish happens **before** git push. Full workflow and the release-notes rules: `/release:release`.

## Architecture

DOM nesting per block: `holder` → `contentElement` → `toolRenderedElement`

## Rules that load on demand

Detailed rules live in `.claude/rules/`. They load by themselves when you read or edit a matching file. Piped, recursive and multi-file shell reads do not load them, so read the file yourself before you work in its area. Older notes and code comments that say "CLAUDE.md" for one of these mean the rule file.

- **`reuse.md`**: the map of shared parts: what exists, where it lives, what to use it for. Look here before you write a helper, component, style, color or size.
- **`ui-look.md`**: colors, selected states, icon ink, hover, hints, menu geometry and gaps, corners, scrollbars, the block menu, speed. Never write a raw color, radius or menu number by hand; use the token. Never paint a selected state blue. Never fade an icon. Never show a pointer a hint instantly, nor on a focus that a press caused. Never let a native scrollbar show inside a rounded card. Never pair siblings with `+` or `~` where children change.
- **`selection.md`**: selection plate, highlights, flash, drag paint, selection keys and menu. A block never paints its own selection or highlight; core does.
- **`block-gaps.md`**: the space between blocks. Never write a gap by hand or put a vertical margin on a tool root.
- **`phone.md`**: the phone breakpoint, phone and finger sizes, touch gestures. Never write a phone size or a breakpoint by hand.
- **`tools-and-paste.md`**: container contracts, paste sanitizing, table cells, drag, child holders. Every attribute `onPaste` reads must be in `pasteConfig`, or data is lost with no error. Never add extra tags to `pasteConfig.tags`. Never write at or below a child's tool root, and never wrap a child holder.
- **`icons.md`**: drawing, sizing and registering icons. Read it before you add or change one.
- **`published-types.md`**: nothing under `types/` may import or re-export from `src/`.
- **`server.md`**: every backend feature ships in Go, C# and Rust, with tests.
- **`mutation-tests.md`**: when a live mutant deserves a test.
- **`speed.md`**: every action stays fast at 4,000 blocks. An action on one block never costs more in a long document. Never write to the DOM of a block that does not change. Never scan all blocks once per block. A new user action gets a row in the speed law. A speed fix is never local: find the same cause everywhere, and reuse the code or the idea.

A new block, menu, floating surface or icon is not done until it is in its law's registry and the law is green. The rule files name each one.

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

## Configuration

**DO NOT modify** without explicit request: `vite.config.mjs`, `vitest.config.ts`, `playwright.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `package.json`, `.env`
