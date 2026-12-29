---
paths:
  - 'src/**'
  - 'index.html'
  - 'test/playwright/**'
  - 'test/unit/styles/**'
  - 'test/unit/architecture/**'
---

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

### Hover
A block never takes a hover fill, shadow or outline (Notion). Hovering a block shows only its gutter (+ and ⋮⋮) and its own controls.

- A part that acts like a row or button takes `--blok-fill-hover-overlay`: a page or page-link row, a file row, a contents row, a breadcrumb crumb, the toggle arrow, an unchecked to-do box.
- A page mention takes `--blok-fill-mention-hover-overlay` plus a 3px spread of it. Date mentions, equations, inline code, list markers and plain links take no fill.
- No focus ring on a block. An empty line shows its placeholder only while focused.
- Only the innermost block's controls show; an outer block's + and ⋮⋮ hide while a part inside shows its own (USER 2026-12-15). A part with its own + and ⋮⋮ carries `data-blok-own-controls` (`DATA_ATTR.ownControls`); `gutter-controls-innermost-law.spec.ts` hovers each case.
- After a drop the gutter sits beside the block now under the resting pointer, or nowhere: `Toolbar.settleAt(point)`. After an undo, a redo, a lasso, a file drop or a closed block menu it stays hidden until the pointer moves: `Toolbar.hideUntilPointerMoves()`. Escape from the block menu gives focus back to the ⋮⋮, so there it hides by opacity only (`keepFocusable`), and after a menu a key opened it stays in sight. A new gesture calls one of the two, never `moveAndOpen` (Notion, 2026-12-28; `gutter-at-rest.spec.ts`).
- A drag inside a tool hides the gutter with `holdGutter()` and lets go with `releaseGutter()` (`src/components/utils/gutter-hold.ts`). Pass the pointer to bring the gutter back at once (cards); pass nothing to wait for a move (table columns, the board's box).
- `test/playwright/tests/ui/hover-paint-law.spec.ts` hovers every tool. `test/unit/architecture/hover-paint-coverage-law.test.ts` fails when a block tool is missing from its registry (`test/playwright/fixtures/hover-paint-fixtures.ts`).
- Kept on purpose: the toggle arrow tints when the pointer is anywhere on the title row (USER, 2026-08-19), and the spacer's dashed outline (exempt in the law).

### Hints show on hover after a wait, and on keyboard focus at once
A pointer NEVER gets a hint (tooltip) instantly: it rests on the control first. A focus that a press caused shows none, because a click would open the hint at once. Tab shows it with no wait, as in Notion (USER, 2026-12-24).

- Use `onHover` or `show` from `src/components/utils/tooltip.ts`. They wait `HINT_DELAY`, 180ms, as Notion does (USER, 2026-12-24): long enough that a pointer passing by opens nothing, short enough to feel ready. A shorter `delay` from a host is raised to it. A hint leaves 60ms after the pointer. There is no warm window, so moving to the next trigger waits again.
- The plus button and the block handle wait `PASSING_HINT_DELAY`, 330ms (USER, 2026-12-24): the pointer crosses them on its way to the text. Nothing else does.
- A view tab waits `TAB_HINT_DELAY`, 510ms: its name already shows. The table's add bars and its corner pass `atOnce` and wait for nothing: they show only near the pointer, so reaching one is on purpose (USER, 2026-12-24).
- These are the only hint times. A call site passes no number and no constant of its own, not for leaving either.
- `showReadout` skips the wait. Use it only for live feedback during a gesture, like the table's `3×4` size readout while dragging. Never use it for a hover hint.
- `onHover` also handles the keyboard: a call site adds no `focus`/`focusin` listener of its own. The hint follows the same switch as the focus ring (`isKeyboardModality`), so ring and hint come together.
- **It goes away** when the pointer or the focus leaves, on a press by pointer or key, and on Escape, which leaves the focus where it is. Other keys leave it. It stays away while a menu it is not part of is open, and when the window gets the focus back.
- A hover card (`surface: true`) is not a hint and does not open on focus.
- A hint is a description for screen readers only when it says more than the control's name.
- Hover cards with their own timer follow the same rule: the toolbox preview card (`src/components/ui/toolbox-preview.ts`) and the link hover card. No warm window. One exception (USER, 2026-10-07): an open toolbox preview card moves to the next row and swaps its drawing at once, and stays open over a section label; only its first open waits.
- One exception (USER, 2026-12-14): the breadcrumb navigator (`src/components/breadcrumbs/navigator.ts`) is a menu, not a hint. As in Notion, a crumb's menu opens 115ms after hover, a row's children 110ms, and every card closes 200ms after the pointer leaves.
- `test/unit/architecture/hint-delay-law.test.ts` enforces this. A new `showReadout` user goes in its `READOUT_USERS` with a reason. The playground's Hints page (`/design-system/hints`) shows both waits live.

### Where a hint stands
As in Notion (USER, 2026-12-24: the same places and cases).

- **Distance:** 6px from its control, everywhere. It is the default, so a call passes no `gap`. It keeps 4px clear of the window's edges, and goes to the other side when there is no room.
- **Above:** tools on a block, the selection toolbar, comments, and everything in a database: its tools, cells, cards, counts and group buttons.
- **Below:** bars at the top of a page or window, the plus button and the block handle, the table's add bars, view tabs and pickers.
- **Beside:** rows of a menu or picker, and the name of a property. On the start side for a property.
- **Lined up:** centred on the control. View tabs, column heads and the emoji picker's groups line up at the start edge.
- **Text:** starts at the start edge, also when it has two lines. The first line says what the control does, the second its key. Wraps at 300px, never cut.
- **Who gets one:** every button that is only an icon, a control that does two things (press and drag), an option in a table cell, and a value on a card.
- **Who never does:** menu rows and controls that show their word, unless the hint adds something. The toggle arrow, a to-do's checkbox, a callout's icon, and the selection toolbar's block type and "⋯". They still have a name for screen readers.
- `test/unit/architecture/hint-place-law.test.ts` holds the side of every file that shows hints, and the few distances that differ, each with its reason.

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
- A hint is not a card: its corner is 6 at any height, `--blok-radius-control` (USER, 2026-12-24). Hover cards and menus stay 10. The law knows it as the `hint` role.
- Phone: a sheet from the bottom is 12 at its two top corners and 0 at the foot. A run of its rows is one card, 10 at its ends, and a tile of the insert sheet is 10.
- Phone: the bar of tools over the keyboard is 10, and so are the tools of selected text that take its place.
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
- **No sibling combinators** (`A + B`, `A ~ B`) on anything whose children change. Once MathML has rendered, one child insert restyles the whole parent. Stamp an attribute instead (`data-blok-follows`, `data-blok-popover-item-after-separator`). In a fixed group, never start the pair at a bare tag or `*`: after a theme change `[a] > button + button` restyles every button on the page when a child leaves the middle of the editor. Write `[a] > button:not(:first-child)`. The same goes for counting (`:nth-child()`, `:first-of-type` and kin): never on a bare `*` or `div`, and never with a step after it (`[a]:nth-child(2) [b]`). Let the builder mark the element or give it its place as `--i`. Guard: `test/unit/styles/sibling-subject-invalidation-law.test.ts`.
- **No inherited property or custom property written on a container** to restyle its children (`pointer-events`, `color`, `--x`). Write the physical property on the element that needs it. The same for the marks core writes on a block (`data-blok-depth`, `data-blok-place`…): name the element that reads the value, or register it with `inherits: false`. Guard: `test/unit/styles/holder-mark-inheritance-law.test.ts`.
- **Do not re-insert an element to move it.** `appendChild` of an attached node drops the computed style of its whole subtree. Keeping a top-layer popover in place starts its `overlay` transition, so suppress the transition around the promote (see `promote()` in `popover-desktop.ts`).
- **Build hidden things lazily, and stop their loops.** A hidden preview keeps its rAF and `timeupdate` work running; box reads inside them force layout.
- **No write that changes nothing.** Skip a DOM write when the value is the same.
- **`A:hover B` needs a rare subject.** B must name a class, an id, a tag other than div/span/svg, or an attribute every row does not carry. Chrome shares one `:hover` set across rules, so a bare `B` restyles everything under a hovered menu.

Guards: `test/unit/styles/modality-gate-invalidation-law.test.ts`, `test/unit/architecture/hover-ancestor-feature-law.test.ts`, and the E2E `*-restyle.spec.ts` files in `test/playwright/tests/ui/` (keyboard/mouse switch, Enter after a click, block insert, "/" menu, inline toolbar). A new menu, toolbar or per-keystroke path gets a budget in one of those specs.
