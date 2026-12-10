# Changelog

All notable changes to this project will be documented in this file.

## [3.0.3](https://github.com/JackUait/blok/compare/v3.0.2...v3.0.3) (2026-12-10)

### Features

- **Callout look** — Callouts match Notion's card, fills, border and block menu, in light and dark.
  - New `--blok-callout-<color>-bg` tokens set the fills, and `--blok-callout-padding-block` now defaults to 12px.
  - New callouts start with the colors and icon picked last. Loaded, pasted and API-inserted callouts keep their data.
  - Typing "/callout" also lists a "Callout · Turn into" row that turns the current line into a callout.
- **Deeper ink on colored fills** — Colored text on a filled callout or a colored table cell uses a deeper ink.
- **Table cell alignment** — The cell menu's Alignment submenu sets any of nine spots again, laid out three across.
- **Submenu columns** — A new optional `children.columns` lays a submenu's rows out in a grid, with arrow keys that move across it.
- **Drop line** — The drag drop line looks like Notion's, and column drops need a block with content.
  - A side drop inside a callout or toggle tints the container and keeps the bar clear of the icon and border.
- **Tabs block** — The first tab sits on the card's left edge.

### Bug Fixes

- **Callout toolbar** — Every block on a callout's first row shows the right toolbar, including a second column.
- **Color menu** — The color menu grows to fit instead of scrolling, and marks a callout's current colors.
- **"Hand it to Blok"** — The label reads as an action and fits one line in every language.
- **Code block** — The Copy button shows as an icon only.

### Maintenance

- **CI** — Clearer Production Readiness failures, a warm lint cache across release commits, sturdier Ubuntu mirrors, and a check for jobs close to their time limit.
- **Playground** — Opens in the browser's language, a one-row header, and a Mascots page.

## [3.0.2](https://github.com/JackUait/blok/compare/v3.0.1...v3.0.2) (2026-12-09)

### Bug Fixes

- **Clicks inside embeds** — Find no longer takes focus from an embedded frame mid-click, so Google Drive's "Open in new tab" opens the file again.
  - Cmd/Ctrl+F with the pointer still over a clicked frame opens the browser's find.

### Maintenance

- **CI** — Visual regression runs on Linux with fresh baselines, and a Storybook test waits for the editor before typing.

## [3.0.1](https://github.com/JackUait/blok/compare/v3.0.0...v3.0.1) (2026-12-08)

### Features

- **Blok in the Ask AI bar** — Blok, the character, now sits on the bar's top edge, and the bar has new default words.
  - The defaults for `assistant.label`, `assistant.placeholder` and `assistant.followUp` are now "Hand it to Blok", "What's the plan?" and "So, what next?" in all locales. Override them in `i18n.messages` to keep the old words.
  - Keep and Discard are icon buttons. Their words are their accessible names and hover hints.
  - In the inline toolbar, Blok stands beside the "Hand it to Blok" row, and a press on him no longer opens the bar.
- **`editor.agent.mcpConfig()`** — Exports the manifest and overrides files that make `blok-mcp` serve the tools this editor has.
- **Table cell alignment** — The cell menu has an Alignment row again, with Left, Center and Right, and shows the current side's icon.
- **Embed brand marks** — Twenty-five more embed providers show their own brand mark.
- **GIF videos** — A GIF turned into a video plays like the GIF it was, also while editing.
- **Spacer controls** — A spacer shows its controls while its block menu is open.
- **`mountChildBlocks` previous slot** — A new optional `previousSlot` argument reclaims child holders after a container replaces its slot.
- **Rust server on crates.io** — The Rust server ships as `blok-server`.
- **Blok logo** — The Blok logo replaces the old mascot in the README and docs.

### Bug Fixes

- **Table cells keep their content** — Paste, Tab, Enter, drag, typing over selected lines and API inserts no longer move cell text into the heading or under the table.
- **Table paste** — Pasted tables keep their caption, merged spans, nested and numbered lists, toggles, quoted tab-separated fields and separate lines.
- **Table copy** — Copied cells with a tab or line break are quoted in plain text, and toggles survive the HTML clipboard.
- **Table collaboration** — Concurrent row and column adds, deletes and undos between peers keep the grid and cell lines consistent.
- **Table undo** — Undo and redo of rows, inserted lines, `blocks.update` and Delete keep cell boxes and line order.
- **Table read-only** — Nested bullets, tables inside cells and blocks added while read-only show once and in the right cell.
- **Table controls** — The + bars follow the pointer after scrolls and drags, the selection box has square corners, merging down a column works, and full screen follows read-only.
- **Table converters** — The CLI keeps a table inside a list item or quote, converts Google Docs tables under plain Node, and keeps the heading row of a one-row Markdown table.
- **Tab across blocks** — Tab indents every block a text selection spans.
- **Database drawers** — A closed or destroyed drawer leaves no timer behind, and the views overflow menu paints its card again.
- **Collaboration keys** — A key held in a peer window is written before the next peer update.
- **Servers** — The observer-call deadline starts before the call, and the Go server no longer sends 100 Continue after reading ahead.
- **File preview** — The preview dialog opens without overshoot.
- **Tabs block** — The + button is gray at rest and black on hover.

### Maintenance

- **Release tooling** — Preflight reruns test files that failed under load, and the server release waits for a CI re-run when the tag's CI goes red.
- **Docs** — The Russian docs are removed from 3.0.0 on. Older versions keep them.
- **CI** — .NET tests run in three parts, E2E shard timings are refreshed, and fixtures are updated.

## [3.0.0](https://github.com/JackUait/blok/compare/v2.1.0...v3.0.0) (2026-12-04)

### Breaking Changes

- **Go module path** — The Go server and MCP packages now live under `github.com/JackUait/blok/packages/server/go/v3`.
  - Old: `.../packages/server/go/v2/...`. New: `.../packages/server/go/v3/...`.
  - Update your import paths, then run `go get github.com/JackUait/blok/packages/server/go/v3@v3.0.0`.
- **Enter on a focused control** — Enter, Backspace, Delete and "/" on a focused button, link or control inside a block now go to that control.
  - Old: Blok added or merged blocks and fired `config.onEnter` / `config.onSubmit`. New: the browser activates the control, and neither callback fires.
  - A custom tool that handles Enter on its own button in keydown now also gets the native click. Call `event.preventDefault()` there, or rely on the click.
- **macOS undo keys** — On macOS, undo and redo are Cmd+Z, Cmd+Shift+Z and Cmd+Y, as in Notion. Ctrl chords no longer undo or redo.
  - Old: Ctrl+Z, Ctrl+Shift+Z, Ctrl+Cmd+Z and Ctrl+Y undid or redid, and Cmd+Y reached tools. New: the Ctrl chords do nothing, and Blok takes Cmd+Y for redo.
  - A tool with a Cmd+Y shortcut no longer fires on macOS. Give it another key, or call `history.undo()` / `history.redo()` from your own handler.
- **Block menu actions keep blocks selected** — Turn into, Duplicate and tunes that close the block menu leave the result block-selected with no caret.
  - Old: the caret went back into the block. New: the block stays selected.
  - `api.toolbar.toggleBlockSettings(false)` called from inside the open menu also keeps the block selected.
  - A tune that needs the caret afterwards calls `api.caret.setToBlock()`.
- **Copied HTML** — Blok's copied `text/html` is now built from block data, not from the rendered page.
  - Lists copy as nested `ul`/`ol`/`li` with `checked` and `start`. Dividers, toggles and callouts copy as `hr`, `details` and `aside`.
  - Tables keep cell lists, colors and merges. Code keeps `data-blok-code-language` and `data-blok-code-filename`. Media blocks copy as links.
  - A copy inside one block writes clean inline html. Code that parses Blok's copied html must expect this markup.
- **Copied plain text** — Blok's copied `text/plain` keeps more of the structure.
  - A text selection across blocks copies as Markdown and also writes `application/x-blok`. Partly selected blocks keep their type.
  - A table cell range with merged cells writes one field per grid column. Covered slots are empty.
  - A page link or mention copies as `[Title](url)` when the host resolved the page. Before, it copied as "Page".
- **Read-only copy** — In read-only mode, a copy across blocks writes Blok's clipboard formats, and Cmd+A selects blocks.
  - Old: the clipboard got the browser's own HTML and text, and Cmd+A selected the whole page. New: semantic HTML, Markdown `text/plain` and `application/x-blok`.
  - Read Blok's HTML or the `application/x-blok` JSON instead of the browser's native HTML.
- **Pasted page ids** — A pasted page id stays a mention or page link only when the page is in the document or `resolve` returns it.
  - Old: any pasted page id became a live mention or page link. New: otherwise it pastes as plain text, or as a plain link when it had an href.
  - Give the page tool a `resolve` that returns the pages the user may see. Mentions copied from other documents then keep working.
- **Pasted HTML table headings** — A pasted HTML table gets a heading row only from `<thead>` or a first row of `<th>` cells.
  - Old: any table with two or more rows got a heading row or column. New: Blok's `data-blok-table-headings` mark still wins.
  - Turn the heading row on after pasting, or put `<thead>` or `<th>` in the source html.
- **`markdownToBlocks` nested lists** — `markdownToBlocks`, `markdownToBlocksWithReport` and the server's `markdownToBlocks` return nested lists as a tree.
  - Old: nested items came back flat with only `data.depth`. New: they carry `parent`, and their parent item lists them in `content`.
  - Set `parent` only on returned blocks that have none. When you filter the result, keep each item with its subtree.
- **Markdown image alt** — `markdownToBlocks` and Markdown paste turn `![A](url)` into `{ url, alt: 'A' }`, with no caption.
  - Old: `{ url, caption: 'A', alt: 'A' }`. New: there is no `caption`.
  - To keep the old look, copy `alt` into `caption` after import.
- **Callout Markdown export** — A callout exports as a GitHub alert, and its children follow inside the quote.
  - Old: `> 💡 body`. New: `> [!KIND]`, a blank `>` line, then the children. KIND is `NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION` or `CALLOUT`.
  - Read the marker instead of the emoji. `> [!CALLOUT]` now imports as a callout.
- **HTML attribute escaping** — `blocksToHtml`, `sanitizeHtmlFragment`, the other `@bloklabs/core/view` outputs and the server runtime now escape `<` and `>` in attribute values.
  - Old: `title="1 < 2"`. New: `title="1 &lt; 2"`. The parsed result is the same.
  - Update exact-string snapshots.
- **`ViewInlineElement` read on demand** — `ViewInlineElement.html` and `.text` are now computed on first read, not when the element is built.
  - A renderer that keeps the element and reads them later sees changes that later renderers made.
  - Read `html` and `text` inside the renderer, or copy them there.
- **Static view code markup** — With `classes: true`, the static view's code block puts its card classes on an inner div.
  - Old: the block root carried the border, radius, background and overflow. New: the root carries only `flex flex-col my-2`.
  - With `view.css` nothing changes on screen. Custom CSS aimed at the root's border or background must target its first child.
- **Table cell menu** — The table cell menu now offers only Color, Merge or Unmerge cells, and Clear contents.
  - Old: it also had Alignment and Copy. New: saved alignment still renders and agents can still set it. Copy stays on Cmd/Ctrl+C.
  - Hosts that relied on these rows need their own UI.
- **Table look** — Tables have a new look: taller rows, warm ink, square corners, new grips, and add bars 8px from the grid.
  - Old: `--blok-table-border` was `#d1d5db` and `--blok-radius-table` was `2px`. New: `#e6e5e3` and `0`.
  - The grip and add-bar tokens now apply in every theme. New tokens: `--blok-table-text`, `--blok-table-accent`, `--blok-table-grip-hover-border`.
  - To keep the old look, set the old token values on `:root`.
- **Presence faces** — Anonymous presence faces are full-colour ink drawings on a wash of the peer colour.
  - Old: `--blok-presence-glyph` was a one-colour mask on the full peer colour. New: it is a finished image painted over the whole face.
  - A host element with `data-blok-presence-glyph` must set `--blok-presence-color` and drop its own inline background.
  - A custom `--blok-presence-glyph` must be an image, not a mask.
- **Video `glow` option removed** — A playing video no longer paints a blurred glow behind the player.
  - Old: `glow: 'more' | 'less' | 'minimal' | 'none'` set the glow, and `'minimal'` was the default. New: there is never a glow, and the `VideoGlow` type is gone.
  - Delete `glow` from the Video tool config and drop any `VideoGlow` import. A leftover `glow` key is an error in TypeScript and is ignored in JS.
- **Heading levels outside `levels`** — A pasted or loaded heading whose level is not in `levels` now takes the nearest allowed level.
  - Old: it took the default level, so with `[2, 3]` level 1 became 3. New: level 1 becomes 2, and a tie goes to the deeper level.
  - Levels outside 1 to 6 still take the default level. Add every level you need to `levels`.
- **Heading and list style rows** — The heading and list block menus no longer change the level or style in place. Use Turn into instead.
  - Old: the items `header-level-1` to `header-level-6` (with `data-blok-header-level`) and `list-style-unordered`, `list-style-ordered` and `list-style-checklist`. New: none of them exist.
  - The list tool has no `renderSettings`, and it is gone from the `List` type. The list `styles` config now limits what Turn into offers.
  - `levelOverrides[n].name` no longer shows in the block menu. It still sets the placeholder.
- **Tabs in code blocks** — Tab, and Enter's auto-indent in a code block, now insert a tab character shown two columns wide.
  - Old: both inserted two spaces. New: they insert a tab. Shift+Tab removes one tab, or up to two spaces in older code.
  - Saved documents need no change. Code that processes code text should expect tabs.
- **File cards read their file** — A file card now draws an object from the file, so it reads the file when the card nears the screen.
  - Old: the card made no request. New: it reads the start of a text file, a whole Office file up to 20 MiB, and the ranges a PDF or video needs.
  - The card shows the size only for archives and unknown types. Read `data.size` to show it yourself.
  - Set `cardPreview: false` in the file tool config to keep the plain card and make no request.
- **PDF previews** — A PDF opens in Blok's own viewer, drawn by pdf.js, in place of the browser's viewer in an iframe. Older browsers keep the iframe.
  - Old: `iframe[data-role=file-preview-frame]`. New: `[data-role=file-preview-pdf]` with one `[data-role=file-preview-pdf-page]` per page.
  - A host with a strict CSP should allow `worker-src blob:`.
- **Removed media CSS variables** — Several tabs, image, video and audio variables are gone, and the audio player has new size defaults.
  - Removed: `--blok-tabs-band`, `--blok-tabs-inner-radius`, `--blok-image-frame-ring`, `--blok-image-frame-ring-strong`, `--blok-image-readout-bg`, `--blok-image-readout-fg`, `--blok-video-error-scanline`, `--blok-video-error-roll`, `--blok-video-error-split-red`, `--blok-video-error-split-cyan`, `--blok-audio-halo`, `--blok-audio-speed-pct`, `--blok-audio-flatline`, `--blok-audio-error-ink`, `--blok-audio-cover-glow`, every `--blok-audio-disc-*` and the image markup `--blok-markup-*` size variables.
  - Audio defaults: `--blok-audio-cover-size` is 44px (was 104px) and `--blok-audio-wave-height` is 120px (was 56px). Move `--blok-audio-bar-head` overrides to `--blok-audio-bar-played`.
  - Move `--blok-tabs-band` overrides to `--blok-tabs-sheet` or `--blok-tabs-edge`. For a short audio player, set `compact: true` on the block.
- **Media block look** — The file, image, video, audio, bookmark, tabs and unknown blocks, and the `:` emoji menu, have new markup and styles.
  - Changed hooks: the uploader has no tabs and carries `[data-mode="upload|link"]`. File uploading, file previews, the image editor, the player settings cards, bookmark cards and the stub block have new classes and data roles.
  - Still there: `[data-blok-media-empty-state]`, `[data-action="choose-file"]`, `[data-action="submit-url"]` and the bookmark's `data-blok-testid` values. Saved data is unchanged.
  - Restyle or re-select against the new hooks. To keep the old bookmark text sizes, set `style.fontSize.bookmark.title` to 14px and `description` to 12px.
- **Icon names end in 20** — Every 20-unit icon exported from `@bloklabs/core/icons` now carries a `20` suffix. The unsuffixed names are gone.
  - Old: `IconTrash`, `IconH1`, `IconPaintRoller`. New: `IconTrash20`, `IconH120`, `IconPaintRoller20`.
  - Add `20` to each imported icon name.
- **Unused icons removed** — Icons that nothing in Blok drew are no longer exported from `@bloklabs/core/icons`.
  - Removed: `IconInsertAbove`, `IconInsertBelow`, `IconInsertLeft`, `IconInsertRight`, `IconEmojiBall`, `IconEmojiBowl`, `IconEmojiGamepad`, `IconEmojiGlobe`, `IconEmojiHearts`, `IconEmojiSprout`, `IconEmojiUtensils`, `IconEmojiWink`, `IconCheckboxFilled`, `IconCrop`, `IconHeading`, `IconList`, `IconMultiSelect`, `IconPlacement`.
  - Copy the SVG string from 2.1.0, or use a close icon such as `IconH120`, `IconListBulleted20` or `IconCheckbox20`.
- **Menu widths** — Core, inline, table and media menus open at one fixed width per language. They no longer grow with their content.
  - Old: the toolbox was at least 220px and as wide as its widest row, the block menu at least 280px, and the convert menus 232px. New: in English the toolbox is 324px and the block menu 265px.
  - A long custom toolbox title or tune label ends in "..." instead of widening the menu.
  - A tool that needs a wider block menu sets `blockMenu.minWidth`. Nothing makes a menu narrower.
- **Block toolbar colors** — The "+" button and the drag handle read their own variables.
  - Old: icons took `--blok-text-secondary`, and hover took `--blok-bg-light`. New: `--blok-toolbar-icon` and `--blok-toolbar-hover-bg`.
  - A theme that recolored these controls through `--blok-text-secondary` must set the two new variables.
- **Block menu colors** — The block menu's rows no longer read `--blok-popover-item-label-text`.
  - Old: rows took `--blok-popover-item-label-text`. New: `--blok-block-menu-label`, `--blok-block-menu-hint` and `--blok-block-menu-field-bg`.
  - Restyle the block menu through the new variables.
- **Corner tokens** — Two radius defaults change, and the selection tint stops following the tool's frame.
  - Old: `--blok-radius-field` 8px and `--blok-radius-control-lg` 8px. New: 7px and 10px. Set them back on the editor root to keep the old corners.
  - The selected-block tint is a flat `--blok-radius-selection` (4px) on every block. It no longer follows a tool's `frameRadius`.
  - The loading skeleton's heading bar takes `--blok-radius-control` and no longer reads `--blok-skeleton-radius`. Target `[data-blok-skeleton-bar="heading"]` to restyle it.
- **Light-theme grays** — Menu row hover, the field fill and secondary text use lighter, warmer grays. The dark theme is unchanged.
  - Old: `--blok-item-hover-bg` and `--blok-item-focus-bg` were `rgba(55, 53, 47, 0.08)`. New: `rgba(55, 53, 47, 0.055)`.
  - Old: `--blok-gray-text`, `--blok-text-secondary` and `--blok-database-add-text` were `#646a79`. New: `#6b6a65`.
  - Set the old values in your own stylesheet to keep the old look.
- **Field focus ring** — A focused text field keeps its fill and shows a 2px ring inside its box, including after a click.
  - Old: a focused field took `--blok-popover-border` as its border and dropped its fill. New: a 2px ring in `--blok-focus-ring`.
  - Hosts that restyled field focus through `--blok-popover-border` should set `--blok-focus-ring`.
- **Escape on a submenu** — Escape on a nested menu puts focus back in the parent menu.
  - Old: focus landed on `<body>`. New: focus goes to the parent's search field if it has one, else to its item list.
  - A host that relied on `<body>` should read `document.activeElement`.
- **Inline toolbar submenus** — A tool's menu opens 4px under its own button and covers the tools below it.
  - Old: the inline toolbar's default `children.placement` was `'below'`. New: `'over'`, a new placement value.
  - A custom inline tool that wants the old spot sets `children: { placement: 'below' }`.
- **Equation and superscript in a ⋯ menu** — The inline toolbar ends with a ⋯ button that holds Equation, Superscript and Subscript.
  - Old: grid buttons with `data-blok-item-name` `"equation"` and `"sup-sub"`. New: click `"more"`, then the row.
  - Shortcuts work as before. Tests that clicked those buttons must open ⋯ first.
- **Ask AI character** — Blok, a rounded square with eyes, replaces the rose in the Ask AI bar and in the toolbar's Ask AI row.
  - Old: `[data-blok-assistant-icon]` held the rose, a `[data-blok-assistant-light]` path, and the `blok-assistant-rose`, `blok-assistant-light`, `blok-assistant-bloom*` and `blok-ask-ai-light-in` keyframes. New: `svg[data-blok-character]`, whose value is its state.
  - Drop rules that target the removed attribute or keyframes.
  - Recolor with `color` on `[data-blok-assistant-icon]`, and the working hues with `--blok-ai-hue-1` to `--blok-ai-hue-4`.
- **Find bar strings** — An editable editor's find field and counter read new i18n keys. With no match, only the close button shows.
  - Old: `find.placeholder` ("Find in page") and `find.noResults` ("No results"). New: `find.findOrReplace` ("Find or replace…") and `find.notFound` ("Not found").
  - A read-only editor keeps `find.placeholder`. If you override the old keys, override the new ones too.
  - With no match, the options, Previous, Next and Replace buttons are hidden.
- **Find bar markup** — Replace is a loop button next to the close. Its panel opens down with the replace field, Replace all and Replace.
  - Old: a split button `data-blok-find-split`, with `data-blok-find-replace-menu` (test id `find-replace-menu`) holding Replace all. New: a Replace all button with test id `find-replace-all`.
  - Old: `data-blok-find-lens`, `data-blok-find-lens-box`, `data-blok-find-lens-arrive` and `find-lens` test ids. New: matches are drawn in `data-blok-find-marks`.
  - The find fields no longer carry `data-blok-field`. Point selectors at the new hooks.
- **Find bar tokens** — The bar is taller with gray icons, and matches are yellow marker strokes.
  - Old: `--blok-find-control-size` 28px, with icons in `--blok-text-primary`. New: 34px and `--blok-find-icon`. Set both back to keep the old size and ink.
  - `--blok-find-lens-ring`, `--blok-find-empty-bg` and `--blok-find-empty-border` are removed. Delete them from your theme.
  - `--blok-find-match-active-bg` is now solid, with text in `--blok-find-match-active-text`. A theme with a see-through active fill should set that text color too.
- **Link card** — Recent links are plain rows with a link sign, and the typed-address row has no Enter mark.
  - Old: favicon or letter tiles (`data-link-recent-tile`, `data-link-recent-monogram`, `data-link-recent-row`, `data-link-recent-title`). New: rows with no picture. A stored favicon is ignored.
  - Old: the row ended with an Enter mark, `data-link-suggestion-enter-hint`. New: no mark and no line above the row.
  - The error region now holds `[data-link-error-title]` and `[data-link-error-reason]`. Read the title from `[data-link-error-title]`.
- **Editor chrome look** — Menus, cards, pickers and the block toolbar take Notion's measured look. Hosts with CSS overrides or screenshot tests will notice.
  - Every menu has 28px rows on 4px plates, a 12px content edge and labels starting at 40px. Restyle spacing through the `--blok-menu-*` tokens.
  - Corners follow one set of rules: cards 10, the inline toolbar card 14, dialogs 12, fields 7, checkboxes 1.5, the tabs frame 16.
  - The color picker lists named colors in two columns. Background fills are rounded and reach a little past the text. Icons are redrawn, and labels are no longer in capitals.
- **CLI Node version** — `@bloklabs/cli` now uses jsdom 31 and needs a newer Node.
  - Old: Node `^20.19.0 || ^22.13.0 || >=24.0.0`. New: Node `^22.22.2 || ^24.15.0 || >=26.0.0`.
  - Upgrade Node to 22.22.2+, 24.15+ or 26+ before you install the CLI.
- **Video tokens in `view.css`** — `@bloklabs/core/view.css` no longer defines the `--blok-video-*` custom properties.
  - Old: importing `view.css` set them on the theme root. New: it does not. The editor's own CSS still defines them.
  - If your host reads a `--blok-video-*` value from `view.css` alone, define it in your own stylesheet.
- **Emoji picker build chunk** — `dist/tool-entries/tool-callout-emoji-picker.mjs` is gone, so a Paragraph-only import no longer ships the emoji picker.
  - Old: the file could be reached through the `./dist/*` export. New: it does not exist.
  - Import `preloadEmojiData` from `@bloklabs/core/tools`.
- **MCP option checks** — `@bloklabs/mcp` and the C# `AddBlokMcp` now refuse bad `schema`, `pageTitles`, `handleIdleMs` and `maxHandlesPerPrincipal` values at startup.
  - Old: `schema: 'bogus'` threw a raw TypeError, and `handleIdleMs: 0`, negatives and `maxHandlesPerPrincipal: 0` were accepted. New: each throws an error naming the option.
  - C#: a zero, negative or fractional `HandleIdleTimeout`, a `MaxHandlesPerPrincipal` of 0 or less, or a bad `Schema` makes `AddBlokMcp` throw `InvalidOperationException`.
  - Pass an allowed value, or a positive whole number, or leave the option out for its default.
- **MCP nesting limit** — Every MCP build refuses JSON nested deeper than 48 levels of objects and arrays.
  - Old: `@bloklabs/mcp` took any depth. New: deeper arguments get `INVALID_ARGS`, and so does a batch or undo that would nest the document deeper.
  - A stored or endpoint document deeper than 48 levels is refused with `SOURCE_UNAVAILABLE`.
  - Flatten deeply nested block data before `blok-mcp` opens it.
- **Lone surrogates in MCP** — `@bloklabs/mcp` reads a lone UTF-16 surrogate as U+FFFD, as the C#, Go and Rust builds do.
  - Old: a document kept `"\ud800"` and a save wrote the escape back. New: it saves U+FFFD as UTF-8, so the file and its version hash change.
  - A request id holding a lone surrogate is echoed with U+FFFD. Clients must match answers by that form.
- **`blok-mcp --http` port** — The Node, C# and Go builds refuse an `--http` port that is not plain digits from 0 to 65535, and exit 1.
  - Old: Node read `0x10` as 16 and `1e3` as 1000. C# and Go took values like `" 0"` or `"000001"`. New: all of these exit 1.
  - A failed bind prints Node's one-line `Cannot listen on ...` message and exits 1. Scripts matching the old text must update.
  - Pass a plain port. In Node the bind error keeps its `code`, so a retry on `EADDRINUSE` still works.
- **Doc endpoint header encoding** — The Go and C# servers send the `--doc-endpoint-auth` value and `Blok-Doc-Version` as Latin-1, and refuse what Node's fetch refuses.
  - Old: Go sent U+0080 to U+00FF as UTF-8 bytes, and C# refused them. New: both send them as one Latin-1 byte each.
  - A control character other than tab, or one past U+00FF, now fails with "cannot be sent as a header" and the room cannot load or save.
  - Use ASCII credentials and versions, or decode the header as Latin-1.

### Features

- **Open as full page** — An inline database has a ⤢ button between Search and Settings, and an "Open as full page" row in its view tab menu.
  - A click fills the editor with the database and a 32px title. The URL gets `#<databaseId>?full`, so Back returns and a reload opens it again.
  - Nothing in the document changes: no undo step, no save, nothing for peers.
  - A host with its own routing can pass `openFullPage({ databaseId, viewId })` in the database config. Blok then calls it instead.
- **Database dashboard view** — Add view now offers Dashboard, after Chart. A dashboard shows chart, number, table and list widgets in rows.
  - "Add widget" picks the kind. Each widget's ⋯ menu has Edit view, Duplicate and Delete. Drag a widget's header to move it within a row or to another row.
  - A widget is a view with `dashboardViewId`, so it gets no tab. Deleting or duplicating a dashboard takes its widgets along. Copy and paste keep the link.
  - The toolbar shows only ⤢ and View settings on a dashboard. Agents add widgets with `database.addView` and `dashboardViewId`.
  - An editor from before this release shows widget views as extra tabs.
- **Page cover** — A page can have a cover above its title, an image or one of Blok's gallery fills. Turn it on with `pageTitle: { cover: true }`. It is off by default.
  - "Add cover" shows over the title on hover. The cover's Change opens Gallery, Upload (through your image uploader) and Link. Reposition drags an image up or down and saves the position.
  - It is saved as `OutputData.cover`, `{ type: 'image', url, position? }` or `{ type: 'gallery', id, position? }`, also when the flag is off. `title.cover.get()` and `set()` read and write it, and `onCoverChange` hears every change.
  - The agent sets it with `doc.setCover`. The Go, C# and Rust servers store it, seed it and restore it with a version.
  - A server older than this release refuses an agent's or host's cover write and drops a cover it is sent.
- **Database description** — A full-page database can have a description under its title: `DatabaseData.description`, inline HTML. "Add description" shows over the page title on hover, then "Hide description". Clearing the line removes it. An inline database keeps it but does not show it.
  - A block tool can put its own buttons in that row with the new optional `pageHeaderActions()` method. Only the page's first block is asked.
- **MCP tools on your own MCP server** — Serve Blok's `blok_*` tools and prompts on an MCP server you build, next to your own tools.
  - Node `createBlok`, C# `WithBlok`, Go `blokmcp.Embed` and Rust `BlokTools`. Your server keeps its name, instructions, transport and sign-in.
  - It needs a per-document check (`authorize`), as over HTTP. Anonymous callers are refused unless you name an anonymous principal.
  - A host tool or prompt with a Blok name is refused, never silently replaced.
- **MCP host document source** — Load and save stored documents through your own code instead of `files` or `endpoint`.
  - Node `source: { kind: 'custom', source }`, C# `BlokMcpOptions.DocumentSource`, Go `Options.DocumentSource`, Rust `Hooks::source`.
  - `load` answers JSON text and a version. `save` gets the version it must match, or `null` for a new document.
  - Each call gets the caller that opened the handle. Throw the source error type to answer `DOCUMENT_CHANGED`, `SOURCE_UNAVAILABLE`, `FORBIDDEN` or `INVALID_ARGS`.
- **MCP host page creator** — Your app makes each new sub-page document an agent inserts, for example as its own article.
  - Library: `createPage` in Node, `BlokMcpOptions.PageCreator` in C#, `Options.CreatePage` in Go, `Hooks::page_creator` in Rust. CLI: `--create-page <url>`, a webhook.
  - Works only with `--page-titles page-map` and a stored `--source`. With `--sync-url` the server refuses to start.
  - Blok then skips `--authorize` for the new id and saves nothing there. An answer of `null` refuses with `FORBIDDEN`.
- **MCP shared handle store** — Stored handles can live in one store, so any process can serve any call for them.
  - Library: `handleStore` in Node, `BlokMcpOptions.HandleStore` in C#, `Options.HandleStore` in Go, `Hooks::handle_store` in Rust. CLI: `--handle-store memory|files:<dir>`, default `memory`.
  - `files:<dir>` shares handles between processes on one machine. It refuses to start on Windows.
  - Your store must count and add per principal in one atomic step, and fence each lease by its token.
  - A stored record that cannot be read answers `UNKNOWN_HANDLE`. A call that arrives after shutdown began answers `SOURCE_UNAVAILABLE` "The server is shutting down."
  - Shutdown never waits for a sweep of the store. A sweep that runs past 30 seconds is logged, and the next one may start.
  - `--handle-store files:<dir>` makes its directory only after every other start check passed.
- **MCP errors on a host server** — An unexpected error in a tool call or a prompt request on a host's MCP server answers `-32603` "Blok could not run this call." and goes to the log in full.
  - Its text never reaches the client. Blok's own protocol errors pass as they are.
  - In Node, `attach` refuses a host that lists its own tools without `callTool`, or its own prompts without `getPrompt`.
- **Rust MCP server** — Blok's MCP server now ships on crates.io as `blok-mcp`, at the same version as `@bloklabs/mcp`.
  - Install it with `cargo install blok-mcp` (Rust 1.99 or later).
  - Embed it with `cargo add blok-mcp`, then run it in your process with `blok_mcp::Embedded`.
  - A host serving it through `Embedded::http` must cap the request body at 4 MiB itself and answer 413.
- **Turn a database into a page** — An inline database's block menu offers "Turn into page", and a database page link offers "Turn into inline database".
  - Both show only when `databasePages` is set. The reverse also needs `loadDocument`.
  - Each move is one undo step and keeps block ids. Rows move in a database backend; they are never deleted or recreated.
  - "Turn into inline database" changes nothing unless the page holds exactly one full-page database.
  - Add `canMoveInto(pageId)` to refuse a page before "Turn into inline database" reads it. Only `true` lets it move in.
- **Block menu lead items and selecting a new block** — Tools can put their own block menu items before Turn into, and `insertAt` can select the block it adds.
  - Set `blockMenu.lead` to the names of the items that come first in a titled menu.
  - Pass `select: true` in `InsertAtOptions` to leave the new block selected alone.
- **Minimize the database toolbar** — A » button minimizes the view toolbar to « and settings, and the state is saved with the view.
  - It saves as the optional `toolbarMinimized` view field. Older data reads as not minimized.
  - The agent view schema lists it, and `DatabaseViewSettingKey` includes it.
  - » also closes an open toolbar search.
- **Database title menu** — The title "⋯" menu adds Edit layout and a Hide title or Show title toggle.
  - Hide title sets the saved `hideDataSourceTitles`. A full-page database shows no title toggle.
- **Add advanced filter** — The Filter picker ends with an "Add advanced filter" row, and the Filter and Sort search fields keep their height.
  - New strings `tools.database.filterAddAdvanced`, `tools.database.filterByPlaceholder` and `tools.database.sortByPlaceholder` are in every locale.
- **Table size grid** — The table size card has a "Pick on grid" button that swaps the steppers for a 10 × 10 grid.
  - Point and click a cell, or use the arrow keys and Enter. "Type numbers" goes back to the steppers for bigger tables.
  - The card reopens in the last mode, kept per viewer in `localStorage` under `blok:table:size-mode`.
  - New strings `tools.table.pickOnGrid` and `tools.table.typeNumbers` are in every locale.
- **Full-screen table close** — Closing a full-screen table fades the sheet out, then fades the table in on the page.
- **Upload panels** — Image, video, audio and file upload panels no longer list accepted formats. The size limit still shows when set.
- **Row grip icon** — `IconRowGrip20` is a new exported icon, the two-column grip that database table and list rows use.
- **Move to** — The block menu's Move to sends blocks into a database row's page. A database row's Move to sends the row to any page.
  - Block Move to works on one block or a selection. It is one undo step. New key `blockSettings.moveTo`.
  - Picking a page for a row sends the row's body to the page tool's `create` as a plain page.
  - New optional `PageConfig.children(pageId)` lists a Workspace page tree in the picker. `null` asks for the top pages.
- **Undo steps like Notion** — A typing step now takes every key within about 708 ms of its first key. Undo and redo restore the earlier selection.
  - Undo and redo bring back the caret, range or block selection that was there when the step was made.
  - Fast Enter, Shift+Enter and Backspace merges join the typing step. Enter in a code block counts as typing.
- **Screen reader announcements** — Undo, redo, conversions and block deletes are now announced, as in Notion.
  - "Undone", "Redone", "Nothing to undo" and "Nothing to redo" are announced for key presses. `blok.history.undo()` stays silent.
  - Turn into, Markdown shortcuts and list conversions announce "Converted to …". Deletes announce "N blocks deleted".
  - New keys `a11y.undone`, `a11y.redone`, `a11y.nothingToUndo`, `a11y.nothingToRedo`, `a11y.convertedTo`, `a11y.blocksConvertedTo_*` and `a11y.blocksDeleted_*`.
- **Em dash shortcut** — A typed `--` becomes an em dash. One undo brings back the `--`.
  - The divider shortcut also accepts an em dash followed by a hyphen. Inline code, code blocks and paste keep `--`.
- **Moved to Trash toast** — Deleting a sub-page block shows a one-line "Moved to Trash" toast with Restore. Restore undoes that delete.
  - A host notifier gets this toast too. The new notifier option `compact` gives the one-line look.
- **Block menu hooks** — Block tools have new optional hooks for the block menu.
  - `confirmDelete(blockIds)` asks before Delete from the menu or the keys. `false` keeps the block.
  - `contentBlockIds()` adds Duplicate with content and Duplicate without content. `isLocked()` removes Duplicate, Move to and Delete, and blocks key deletes and drops.
  - `blockMenu.trashToast: false` drops the Trash toast. `toggleBlockSettings` takes `at: { x, y }` to open the menu at a point.
- **Clipboard and selection hooks** — Tools can write their own clipboard HTML and keep their own selection through undo.
  - `clipboardHtml(data, config)` sets a block's copied HTML. `api.blocks.copy(event, ids)` writes blocks to a copy event.
  - A tool marks its own selection with `data-blok-tool-selection`. Undo hands it back to the tool's `restoreHistorySelection`.
  - `dispatchChange({ edit: false })` records a change without stamping last-edited. A keyboard owner can dispatch `blok-keyboard-owner-edge` to hand an arrow back.
- **Paste** — Paste now recognises tables, media URLs, links to known pages and separator lines in pasted text.
  - Plain tab-separated text with two or more matching rows becomes a table.
  - The paste menu for an image, video or audio URL offers that media block.
  - A link that `pageIdFromHref` maps to a page becomes that page's mention. A lone `---` line in plain text becomes a divider.
- **"/" Link to page** — After "/" Link to page, you type the search in the block. The list shows every page.
  - `ToolboxPickContext` has a new optional `search(placeholder, onQuery)`.
- **`foldUpdates`** — `@bloklabs/core/view` exports `foldUpdates(rows, { gapMs })`, which folds history change rows into feed entries.
- **Trashed pages** — The page tool keeps `PageData.trashed` on load, save and `setData`. `PageTrashed` is exported.
- **Wide tables scroll** — A top-level table, board or database table scrolls across the whole editor width. A wide table shows a fade and a scroll thumb.
  - On desktop the thumb shows while the table scrolls. On a phone it always shows.
  - New tokens `--blok-table-thumb` and `--blok-table-thumb-active`.
- **Unmerge cells** — Unmerge cells shows when a selection holds any merged cell. It unmerges them all in one undo step.
  - `tools.table.splitCell` now reads "Unmerge cells".
- **Deleted database properties** — A deleted property waits in `deletedProperties` until it is restored or deleted for good.
  - Agents get `database.restoreProperty` and `database.deletePropertyPermanently`. `database.deleteProperty` now keeps the definition.
  - A permanent delete strips each row's value in one undo step. `DeletedPropertyDefinition` is exported.
- **Database comment mentions and files** — A comment can mention a person, a page or a date, and can carry attached files.
  - Saved as the optional `mentions` and `attachments` fields. `DatabaseCommentMention` and `DatabaseCommentAttachment` are exported.
  - Attach file shows only when the host's uploader takes files.
- **Pinned board groups** — Settings › Group can pin a board group. Pinned groups are listed after the columns.
  - A pinned group's row opens its rows in a modal, which can open the database as a full page.
  - Saved as the view's optional `pinnedGroups`.
- **Database view options** — Each view type gets new layout options.
  - Calendar has Wrap page titles. List has Directly edit page name (`directTitleEdit`).
  - Feed marks edited posts "(edited)" and can hide the author byline (`showAuthorByline`).
  - A sub-group band can show its page count and pick a calculation. Saved as `subGroupSettings.showAggregation` and `subGroupCalculation`.
- **Database form builder** — The form builder has a title, a description, a Form icon and a Form cover. Only Preview submits.
  - Saved as `form.title`, `form.description`, `FormSettings.icon` and `FormSettings.cover`. The agent schema lists them.
  - Questions are renamed in the card, reordered by drag, and added with a "+" between cards.
- **Database settings and menus** — View settings adds Edit properties and Manage data sources. The block menu adds Duplicate without content and Open in new tab.
  - Manage data sources lists sources and linked databases, and can add or link a source.
  - Picked board and gallery cards open a Cmd/Ctrl+/ action menu.
  - Locked shows a button with Unlock for me and Unlock for everyone. A locked database's block menu keeps only its open rows and Copy link.
- **Side peek push** — How far the page moves aside for a side peek is set by `peekPush` in the database config, in px or `'all'`.
  - The default is 320. The page keeps its width, slides aside, and pans to show the part under the peek.
  - A row page cover can be repositioned. Saved as the row's optional `coverPosition`.
- **New database view defaults** — New views now start with the settings Notion uses.
  - A new table view stores `wrapCells: true`. Saved views with no value still read as off.
  - A new Board or Calendar adds the Status or Date property it needs. A new Timeline adds its Date.
  - Grouping by Select, Status or any re-picked property turns Hide empty groups on.
- **Database copy and Markdown** — Databases copy and export with their titles and rows.
  - Markdown export writes the bold title, then a GFM table of rows and property values. A paste gives back a table, not a database.
  - Copied HTML has the title in bold, one paragraph per row title, then each row's page body.
  - Grid copy keeps people, files, places and rich text. Cmd+C on picked board cards and list rows copies the rows.
- **PDF viewer** — PDFs open in a page view with a password prompt, page thumbnails, find with Cmd/Ctrl+F, pinch zoom from 50% to 200%, and safe links.
  - A remote PDF loads through the new `fetchPreview(url, { signal })` hook, then the url itself, then `previewEndpoint`.
  - The `server` shorthand fills `previewEndpoint` with a Blok server's `/file-bytes` route.
  - pdf.js cmaps, fonts and image decoders ship with Blok. `pdfAssetsUrl` is optional and only makes CMYK and ICC colours exact.
- **File previews** — Word previews get pages and zoom. Excel and CSV open as a spreadsheet grid with Sum, Average and Count. PowerPoint shows a stage with a filmstrip.
  - Code files get indent guides, a minimap and a status bar with Wrap lines and Copy.
  - Log files get levels and filters. Rendered Markdown gets an outline rail.
  - The preview header shows the file's type badge and name, with Download and Open in new tab.
- **File card objects** — A file card shows an object made from the file: a PDF's first page, a code tab, a spreadsheet's cells, a filmstrip or a record.
  - The card's second line shows a count of pages, lines, sheets, slides, files or rows, in the reader's plural form.
- **Note inline tool** — Select text and press Note to attach a short note with an optional caption. Readers see it in a card on hover.
  - It is opt-in: exported as `Annotation`, registered as `annotation`, and not in the default inline tools.
  - It saves as the rich-text mark `annotation` with `text` and an optional `subtitle`. The Go, C# and Rust servers keep it.
  - Markdown export writes each note as a footnote.
- **Audio player** — The player draws a ridgeline you click to seek, and a Compact setting makes it one row with a wire to seek on.
  - Compact saves as the new `compact` field. The new optional `motion` field holds motion worked out when the file is decoded.
  - A track with no artwork shows an ink drop that moves with the audio.
  - Click the speed number to type any speed from 0.1x to 3x.
- **Video player** — The player is redrawn on Blok's menu paper. Under 400px wide it swaps the control bar for a capsule.
  - A video now resizes down to 124px tall, or 180px wide if that comes first.
  - The settings card holds a speed wire with five presets, plus Loop. A small player opens its settings inside the frame.
  - In read-only mode, right-click offers Loop, Copy link, Copy link at the current time and Playback statistics.
- **Media upload states** — The image, video, audio and file blocks share one empty surface, with "Choose…" and "From a link" and no tabs.
  - While a file uploads, the same surface shows the file name, the percent, a thin bar and a cancel cross.
  - Audio, file and video error cards have a title and a second line that says what to do. Text from `onUploadError` shows as that line.
- **Bookmark link field** — An empty bookmark is a link field. Type or paste a link and press Enter. A bare domain counts.
  - The card is built from its cover, which fades into a blurred copy. A link with no cover takes its favicon's colour.
- **Embed idle deck** — Before you type a link, the embed window shows a shuffling deck of what a link can become. Provider logos are tiles in the brand's colour.
- **Tabs on the side** — The tabs block can show its tabs in a column on the side. Pick this in the block menu.
  - It saves as `data.layout: 'side'`. Tabs on top save nothing. `TabsTool.setLayout({ layout })` sets it from code.
  - `blocksToHtml` marks it with `data-blok-tabs-layout="side"`, and `htmlToBlocks` reads it back.
  - Pull a tab away from the strip to lift every tab as one card and drop it on a tray.
- **Code block folder tab** — The language and filename sit in a tab on the card's top edge. A breadcrumb names the code around the caret.
  - The language picker groups languages by family under pinned labels. Popover items take `isSticky` to pin to the list top.
- **Emoji picker** — The icon picker has search, named category chips, a Recent row, a ten-across grid and a stage that names the emoji.
  - Skin tone is a dial of six tones. A picked callout or page icon lands with a random animation.
  - While you search, the `:` menu keeps its category bar for long results and shows short results in best-match order.
- **Unknown block** — A block with no tool shows a dashed, hatched row with its type in words, like "Column list". `--blok-stub-hatch` colours the lines.
- **Image editor** — The image editor is one side panel with Crop, Light, Markup and Looks, plus a line that compares the original and the edit.
  - Markup tools stand in a tray, and each tool keeps its own width.
  - The image toolbar sits in the top corner and shows more buttons as the picture grows.
- **Pasted image URL uploads** — An uploader can add `shouldUploadUrl(url, ctx)` to choose whether a pasted image url is uploaded or kept as it is.
  - `ctx` says how the url came in and whether it had Blok's copy mark. Any page can forge that mark.
  - A pasted `data:` url always goes through the type and size checks.
- **Icons for each size** — Every icon has a 16-unit drawing, exported as `Icon<Name>16`, next to its 20-unit `Icon<Name>20`.
  - Use the 16 at 16px, and the 20 at 20px or 24px.
  - New icons: `IconBlockAdd20`, `IconBlockHandle20`, `IconMoveTo20`, `IconPageLink20`, `IconLockOpen20`, `IconReplaceLoop20`, `IconCrossSmall20`, `IconArrowUpSmall20`, `IconAnnotation20`, `IconForm20`, `IconViewDashboard20`, `IconTabsSide20`, `IconPinSlash20`, `IconClearContents20`, `IconClearContentsFilled20`, `IconArrowRightLine20`, `IconTableCellMenuDots20`, `IconTableGripDots20` and the `IconEmojiNav*20` set, each with its `16` twin.
- **Block menu class and width** — A tool can add a class or a minimum width to its block menu.
  - `blockMenu.class` is added to the menu. `blockMenu.minWidth` is a floor over Blok's own width.
- **Popover item options** — Custom menus get more control over placement, focus and scrolling.
  - `isSticky` on an html item pins it while the rows scroll under it.
  - `children.fromButton` opens a dropdown from the item's button. `children.escapeFocusesRow` puts focus on the item after Escape.
  - Mark an item's own scroll area with `data-blok-popover-scroller` to give it Blok's scrollbar.
- **Link field searches pages** — When the page tool's config has `search` and `href`, the link field lists the host's pages and links to `href(pageId)`.
  - The field then reads the new key `tools.link.addLinkOrPage`. Otherwise `tools.link.addLink` reads "Paste link or search headings".
  - A picked page is an ordinary link. No page id is saved.
- **Typed link labels** — The row under a typed address names the kind of link and says why an address is refused.
  - New keys `tools.link.webPage`, `tools.link.phoneNumber`, `tools.link.invalidSpaces`, `tools.link.invalidUnsafe` and `tools.link.invalidKind`.
  - A site with a port, like `localhost:3000`, gets `http://` like any bare site.
- **Notion wording** — English menu strings match Notion's. The keys stay the same.
  - `popover.search` reads "Search actions…" and `popover.convertTo` reads "Turn into".
  - The drag handle hint reads "Click or ⌘/ to open menu", and `blockSettings.clickToOpenMenu` reads "Click to open menu".
- **History at a time and changes by range** — The sync server can find the version at a given time and list edits across versions for a time range.
  - `GET /sync/{doc}/history/at?time=` answers 302 to the point, or the point as JSON with `Accept: application/json`.
  - `GET /sync/{doc}/history/changes?from=&to=&before=` lists edits newest first. A cut answer names `olderEnd`, so you can page back.
  - `detail=properties` breaks down database row properties, schema and views. `block=<id>` narrows the answer to one block.
- **Record notes and stamp authority** — The server can record who made each change, a person or an agent, and stamp edits itself.
  - Register a notes store: C# `UseCollabRecordNotes<T>`, Go `Options.CollabRecordNotes`. Versions then carry `actorKinds` and change rows carry `actors`.
  - `GET .../history?by=actor` also starts a new version when the actor changes.
  - `CollabStampAuthority` is off by default. When it is on, `/edit` inserts and updates get stamps from the server.
- **Restore guards and preview** — A host can require confirmation before a restore changes sharing, unlocks a locked database or reshapes one.
  - `CollabEnforceRestoreGuards` is off by default. When it is on, the server answers 409 `confirmation_required` until `X-Blok-Restore-Confirm` names every guard.
  - `POST .../restore/preview` plans a restore and writes nothing. An older server answers it with 404.
  - `databases=keep` on a restore or a preview leaves every database block and its rows as they are now.
- **Restore trashes later pages** — With `CollabRestoreTrashesPages`, a restore marks a sub-page added after the restored point as trashed and keeps it. Off by default.
- **History hooks** — Three optional hooks let a host decide who reads history, how far back they see, and which lineages are held.
  - C#: `CanReadHistoryAsync`, `HistoryWindowAsync` and `IsHistoryHeldAsync` on `IBlokAuthorization`. Go: `HistoryReadAuthorizer`, `HistoryWindower` and `HistoryHolder`.
  - A point outside the window answers 404 `retention`. Deleting a held lineage answers 409 `held`.
  - The in-process agent asks the same hooks.
- **Change signals and audit events** — The activity observer can get change signals and audit events for each document, without any content.
  - C#: `OnChangesAsync` and `OnEventAsync` on `ICollabActivityObserver`. Go: `ChangeObserver` and `AuditObserver`.
  - Set the window with `CollabChangeSignalWindow`. The default is 60 seconds and the maximum is one day.
  - Signals can be lost. Catch up with `/history/changes` and `olderEnd`.
- **Agent restore preview** — The new `history.previewRestore` command shows what a restore would change and writes nothing.
  - Your `versionHistory` needs `previewRestore`. `blok-mcp` live handles get it from the server's preview route.
  - A read-only handle answers `COMMAND_UNAVAILABLE`. Open the document with `write: true`.
- **PDF bytes route** — The Go and C# servers can serve PDF bytes to the file preview through `GET /file-bytes?url=`.
  - Turn it on with `--file-bytes` (`FileBytesEnabled`). It is off by default. `--file-bytes-max-bytes` sets the size limit, which defaults to 100 MiB.
  - `--files-cors` (`FilesCors` in C#, `FilesCORS` in Go) sends CORS headers on stored local files.
- **.NET 11 packages** — The `Blok.Server`, `Blok.Server.AspNetCore`, `Blok.Server.Mcp` and `Blok.Mcp` NuGet packages now target `net10.0` and `net11.0`.
  - The npm binary and the image still run on .NET 10.

### Bug Fixes

- **MCP page creator webhook** — In Node, `--create-page` reads at most 64 KiB of the answer. A 200 answer that is not JSON is logged with the start of its body.
- **MCP failed saves** — In the C# and Rust builds, a stored save that fails no longer keeps the unsaved edits or their undo step in memory.
- **MCP orphaned pages** — The C#, Go and Rust builds list the pages a failed batch made in `error.details.orphaned`, wherever the batch stopped before writing its parent.
  - A page the parent document still links is left out.
  - A parent save the source refuses still lists nothing.
- **MCP stored handle identity** — In the Go and C# builds, a stored handle now acts for the client that opened it, as in Node.
  - Go: every batch writes as the opener's actor. Before, a later call wrote as its own client.
  - C#: pages a batch makes or renames are opened as the opener. Before, they were opened as the current caller.
- **Refused writes** — A write the collaboration room refused is no longer sent again by the next connection, in the editor or in `blok-mcp`.
  - The editor drops its offline copy at a refusal, so a reload cannot bring the write back.
  - Agent undo and redo after the room's copy is swapped in act on the live document. This holds in the Node, C# and Go builds.
- **MCP saved batches** — The C# and Go `blok-mcp` build a batch's answer before saving it. A failed answer no longer leaves a saved write behind.
  - Before, the client saw an error for a saved write, so a retry applied it twice.
  - In Go, a failed export after a batch no longer holds back later local writes.
- **MCP shutdown and stdin** — The C# and Go `blok-mcp` save a write read just before stdin ends, or one cancelled while in flight.
  - C# also saves a write read just before SIGTERM, and its shutdown waits for a call that has not returned yet.
- **MCP outbound headers** — The C# and Go `blok-mcp` refuse header values with CR, LF or NUL. In C#, a token or version could add header lines.
  - Outer spaces and tabs are trimmed first, as Node's fetch does. U+0080 to U+00FF go out as Latin-1.
  - The C# server's doc endpoint client also drops outer spaces and tabs.
- **MCP live restore and tickets** — In Go, a live restore sends `If-Match`, so it never overwrites a peer's newer edit.
  - In Go, a ticket refused for version history ends the live room, and a restore whose ticket fails is not retryable.
  - In C#, a refused ticket fails the history command, as in Node.
- **MCP protocol parity** — The C# and Go `blok-mcp` answer stdio and HTTP requests as `@bloklabs/mcp` does.
  - Go no longer exits on a malformed stdio line. Go and C# skip it, and Go answers calls sent before `initialize`.
  - HTTP errors use Node's status codes and JSON-RPC bodies. C# answers a refused Origin with 403 before asking for a token.
  - Batch answers go out as each request ends. Tool text carries emoji and line separators raw, not as escapes.
- **MCP text and numbers** — The C# `blok-mcp` reads a lone surrogate as U+FFFD instead of failing every read, and a repeated key takes its last value.
  - Go opens a document holding `1e400` and saves it as `null`. C# and Go read `1e400` in arguments as Infinity.
  - A Go document over the time or size limit now says so, without engine internals.
- **Collaboration servers** — The Go and C# servers retry a failed eviction save on their own, and make no room once a drain has begun.
  - The C# server keeps the close frame of a refused WebSocket frame on the wire, and holds the user's slot while that socket lingers.
- **Database drags** — Table column and board group drags move only the header, and the others slide aside.
  - Pressing a row handle selects the row, closes the add-property menu, and no longer selects text across the page.
  - A cancelled fill-handle drag fills nothing, and a cell that opens no editor no longer leaves the table stuck.
- **Database side peek** — The side peek slides in and out, and a click on the page outside the database closes it.
  - The third Escape from a cell editor closes it. Open in full page slides it out first.
  - Row steps and the page header row show while the pointer is anywhere over the peek. Next page shows its shortcut on hover.
- **Database views** — Database popovers open and close with motion, and Filter and Sort panels stay inside the window.
  - Toolbar icons are larger and show their names on hover. The one-view title row folds its toolbar instead of covering the title.
  - Gallery cards, long list titles, row "+" and grip, and the full row page title now match Notion's layout.
- **Database timeline and calendar** — Hiding or showing the timeline table leaves the days in place, and a bar cut by the chart's end shows a → chip.
  - A hovered bar marks its days and shows a connector. Calendar day numbers fade when the month changes.
- **Full-row database page** — The block handle no longer floats at the top of a database row opened as a full page.
- **Table column drags at the edge** — Holding a column drag at either window edge adds or removes columns at one steady pace, in full screen too.
- **Full-screen table** — Close lands on the table's new size, and the add-row bar matches the table width.
  - The table scroller no longer bounces past its ends on a fast sideways scroll.
- **Table cancel and teardown** — A cancelled touch press selects no cell, and a resizer torn down mid-drag puts the old widths back.
  - The size card's − and + buttons have their own centred chips.
- **Cancelled uploads** — Image, video, audio and file blocks ignore an upload failure that arrives after Cancel or a new pick.
  - Cancel and Replace stop a running GIF or video conversion. A stale conversion no longer replaces a newer image.
- **Pointer cancel in media** — A cancelled pointer no longer leaves the audio waveform seeking or the video scrub stuck.
  - A second press on a video no longer jumps playback to 2x after release.
  - The image lightbox closes on the first backdrop click after a cancelled drag.
- **Tool cleanup on destroy** — Audio, code, file and spacer blocks free their listeners, timers and previews on `editor.destroy()`.
  - Turning on read-only ends an open code filename edit and keeps the typed name.
- **Ordered lists** — A list item turned numbered or bulleted now renumbers its siblings correctly.
- **Selection outside the window** — A text press or cross-block drag released outside the window now ends on the next move.
- **Undo steps** — A move inside a tool transaction no longer splits one action into two undo steps.
- **Menus and cards** — A popover leaves confirmation mode when the confirmed action throws, and a submenu opened during the menu's entrance stays on its row.
  - The link hover card stays when the pointer comes back to the link. Opening "/" twice leaves no stray pill.
- **Destroyed editor** — A late async block render or emoji menu open no longer acts on an editor that was destroyed.
- **Framework adapters** — React, Vue and Angular blocks no longer dispatch a change after removal, or render into a destroyed editor.
  - Vue and Angular render data that changed before the editor was ready.
  - Angular tears down an editor whose boot failed.
- **Paste over a selection** — A paste with blocks selected replaces them, as typing over them does.
  - A paste over selected blocks inside a toggle or cell stays there.
  - A Blok copy that holds a table replaces the empty paragraph it is pasted into.
- **Paste structure** — Pasted lists, toggles, tables and code keep their structure.
  - Nested list items from html or Markdown keep their nesting. A list inside a pasted toggle or callout becomes list items.
  - A collapsed toggle pastes collapsed. Code pastes into code as code. A Blok table pasted as html keeps its headings and widths.
  - Text copied inside a block pastes literally. Blocks copied out of a container stay in the container they are pasted into.
- **Pasted clipboard data is checked** — A block whose tool is missing pastes as a stub instead of stopping the paste. Forged clipboard data is cleaned.
  - A stub's payload and pasted tune data go through the sanitizer. Only the tunes the tool enables are kept.
  - A forged image mark keeps only an http(s) or relative `src`. A pasted link's href goes through the safe-URL check.
- **Table cells** — Enter, paste and `blocks.insertAt` inside a cell now keep the new block in that cell.
  - Before, read-only, merges and row or column deletes could drop such a block or save it at the root.
  - A `<br>` inside an attribute value no longer splits cell content. Plain text pasted into a cell keeps `<` and `&` as text.
  - Delete on a cell range keeps the range selected, and undo and redo bring it back. Header row and Header column switch in place.
- **Undo** — Undo no longer scrolls to a moved block's temporary spot. Undoing toggle conversions keeps the toggle's depth and children.
  - Undo and redo keep a text selection that spans two blocks. An undo key press closes the slash menu first.
  - Undo and redo in the page title bring back the caret. `undoStep()` with an open database cell draft keeps the draft.
- **Keyboard and selection** — Shift+Arrow, Shift+Home and Shift+End extend a text selection into the next or previous block. A second Cmd+A selects every block.
  - Tab and Shift+Tab keep the caret. Tab into a closed toggle opens it.
  - Tab out of a block's last control no longer moves the block.
- **Copy** — A copy of a database row's whole page body no longer carries the row, and Delete no longer removes the row.
  - A range across columns copies and cuts the column layout. A read-only copy keeps only the selected text of the first and last blocks.
- **HTML and view parsing** — The html parser and the view converter now run in linear time on deeply nested or crafted input.
  - The parser includes the tree-building fixes from parse5 8.1.1. Lone surrogates are kept, as the spec says.
- **Locales** — `loadLocale` refuses codes that are not locales. Long menu labels are shorter in many languages so they fit their menus.
- **Database menus** — Database menus, panels and cell editors use the shared menu geometry, and their widths come from a per-language table.
  - Confirm dialogs close with motion. Delete in the Delete property dialog now deletes the property.
  - `tools.database.filterRuleCount` is now `tools.database.filterRuleCount_one` and `_other`. `tools.database.templateEmptyPage` is removed.
- **Database filters and colour rules** — Advanced filter rules are edited inline with flyout pickers. Filter chips name their operator.
  - The Date filter accepts typed days and says "Invalid date". The Status filter lists its groups.
  - Conditional colour rules start by property type, paint with the solid swatch fill, and reorder by a handle. The first matching rule wins.
- **Database timeline** — Each timeline zoom matches Notion's scale. Day zoom moves bars in 15-minute steps and draws timed bars at their time.
  - The today line follows the clock. The timeline keeps its scroll after a drop, a new row or a change in the peek.
  - The timeline panel's + New makes an undated row, and clicking a title edits it in place.
- **Database drag scrolling** — A dragged card or row scrolls the page near an edge at Notion's speeds, and the dropped item is selected.
  - A Status board column moves only within its status group. A card dropped on a sorted board snaps to its sorted place.
  - Escape cancels a table column drag, and any drag while a block has focus.
- **Database keyboard and focus** — Tab walks boards, calendars and row pages in drawn order. Home and End work in Text, Number and Phone cells on macOS.
  - Cmd+Arrow and Cmd+Shift+Arrow on a table cell run to the table's edge. Escape closes one menu layer at a time.
  - Enter on a focused header or view button clicks it.
- **Database undo** — Typed filter text undoes in Notion's steps. A sort change is one undo step, and a view switch is not an undo step.
  - Moving a row no longer marks it edited. Undo selects the restored row or card.
- **Database locking and delete** — Backspace and Delete on a selected database ask first. A selected locked database ignores Backspace, Cmd+D and drops.
  - Cmd+D titles a database copy " (1)".
- **Database tables** — Frozen columns cast a shadow while the table scrolls. Table columns stay at least 100px wide.
  - OPEN shows only its icon when the title cell is narrow. Wrapped rows are 57px and 78px tall for two and three lines.
  - Each group of a grouped table has its own header row. A calculation footer shows only once a calculation is set.
- **GIF to WebM** — A GIF converted to WebM now plays in Safari and in Chrome on a Mac.
- **Code blocks** — Line numbers stay beside wrapped lines in Safari, and picking a language keeps the caret in the code.
  - The header controls stay shown while the language picker is open. Editing the filename no longer changes its box.
- **Numbered lists past 3999** — A nested numbered list past 3999 shows decimal numbers. A huge start number no longer hangs the editor.
- **Heading and toggle keys** — Backspace at a heading's start merges it into a text block above at its level, in one undo step. Enter in the middle of a heading or quote leaves the rest as text.
  - Enter at the end of an open toggle title adds its first child. Backspace at the start of a toggle title turns it into text and keeps its children.
- **Audio title and author** — Title and author save plain text, so they no longer offer the inline toolbar or format shortcuts.
  - Any field marked `data-blok-plain-text` gets the same treatment.
  - The placeholders read "Title" and "Author". Searching "podcast", "voice" or "recording" finds the audio block.
- **Video caption** — Leaving an empty caption you never set no longer adds an undo step.
- **Link card on media** — Hovering a file card or an embed's open-original button no longer opens the link card.
- **Menu size and scrolling** — The block menu and Turn into grow to fit their rows. They no longer scroll at 400px and 520px.
  - A menu opened from a fixed trigger stays in place while the page scrolls.
  - Rows end before the scrollbar thumb, and the thumb stays out of the card's rounded corners.
- **Link field** — In the link field opened with Cmd+K, arrow keys move through the list instead of closing the field.
  - Applying a link keeps the linked text selected, so undo and redo keep the same range.
  - A pasted address with spaces at its ends is no longer refused.
- **Find bar scroll** — Opening the options menu right after Next or Previous no longer cuts the scroll to the match short.
- **Block colors** — A saved `textColor` or `backgroundColor` that is not a plain word is ignored, so it cannot write CSS.
- **Repeated no-op writes in history** — When the editor reloads, the empty write it resends no longer adds a new history record each time.
- **Restoring a damaged version** — `history.restore` now fails with `TOOL_ACTION_FAILED` on a version that `history.read` cannot read, and asks nothing first.
  - This covers a missing, empty or repeated block id, and a parent cycle. Before, the person could approve one copy of a block while the other copy was written.
- **`#` in request targets** — The Go server answers 400 to a request target that holds a raw `#`, as the C# server does. An escaped `%23` still routes.
- **MCP answer order** — The Go `blok-mcp` answers a ping or a list request before it reads the next stdio line, so answers keep their order.
- **MCP cancel before request** — The C# `blok-mcp` no longer waits 45 seconds at the end of stdin when a cancel arrives before the request it names.
- **Go toolchain** — The Go server builds with Go 1.27.4, which fixes `net/http` advisory GO-2026-6859.

## [2.1.0](https://github.com/JackUait/blok/compare/v2.0.0...v2.1.0) (2026-11-07)

### Breaking Changes

- **MCP uploader errors** — When the host uploader throws, `@bloklabs/mcp` no longer shows the agent the error's own text.
  - Old: the agent saw "A prepare step failed: <error.message>". New: it sees "The upload failed." with code `TOOL_ACTION_FAILED`, and the full error goes to stderr.
  - To show the agent a message, throw an error with a string `agentMessage` property.
  - Blok's own size and type refusals keep their messages.

### Features

- **MCP server for C# and Go** — Blok's MCP server now ships as .NET and Go builds, with the same six tools, flags and environment variables as `@bloklabs/mcp`.
  - C#: `dotnet tool install -g Blok.Mcp`, or add `Blok.Server.Mcp` and call `builder.Services.AddBlokMcp(...)` and `app.MapBlokMcp("/mcp")`.
  - Go: `go install github.com/JackUait/blok/packages/server/go/v3/cmd/blok-mcp@latest`, embed it with `blokmcp.New`, or take a `blok-mcp-go_<os>_<arch>` archive.
  - Both join live sync rooms, undo the agent's own steps and take an uploader hook. A shared conformance suite checks them against Node.
- **Close all notifications** — With three or more notification cards stacked, a "+N Close all" pill above the deck closes every card at once.
  - Set its label with `dismissAllText` on `NotifierOptions`. The `notifier.dismissAll` string is translated in every locale.

### Bug Fixes

- **Tab sync join** — A tab that joins while another tab is still taking the lead no longer stays solo and saves over the others.
- **Image failure cards** — Image failure cards close when the editor is destroyed, so they no longer stay up after a single-page app leaves the page.
- **Collaboration resend** — An operation still in flight is no longer sent a second time inside the residual diff.
- **Non-ASCII MCP tickets** — `@bloklabs/mcp` accepts host-minted tickets whose document id or agent name is outside ASCII.
- **MCP shutdown** — A tool call in flight at SIGTERM or SIGINT now gets its answer before `blok-mcp` exits.
- **MCP handles** — `blok_close` frees the handle even when access was revoked.
- **MCP page writes** — A page write whose acknowledgement is lost now succeeds with `durable: false` and `pending: true`, instead of "It was not saved".
- **Agent undo** — A comment batch no longer adds an undo step, and an undo or redo with nothing to replay no longer asks about locked databases.

### Maintenance

- **Server runtime** — The runtime bundled in `Blok.Server` and the Go server now runs MCP calls, page writes and uploads, and takes base64 uploads past 3 MiB.

## [2.0.0](https://github.com/JackUait/blok/compare/v1.16.1...v2.0.0) (2026-11-06)

### Breaking Changes

- **Markdown extension options** — Markdown import uses Blok's own parser, so micromark and mdast extensions no longer plug in.
  - `MarkdownImportConfig` loses `extensions` and `mdastExtensions`. Map custom syntax through `toolMap` or `onUnknownNode`, or post-process the blocks.
  - Nodes passed to `toolMap` and `onUnknownNode` are typed as `MarkdownNode` and no longer carry `position`, `spread` or `data`.
  - Code typed with `@types/mdast` must switch to `MarkdownNode` and `MarkdownTree.*` from `@bloklabs/core/markdown`, and narrow on `node.type` first.
- **Generic embed source** — A generic embed frames only its absolute `https://` `source`, and saves it in canonical form.
  - `data.embed` is no longer framed or checked against `allowedEmbedOrigins` for a generic embed. Set `source` to the URL to frame.
  - Values like `https:host.com` or `https:/path` are no longer links anywhere. A saved embed with one renders inert, so store absolute `https://` URLs.
  - A generic embed saves `source` and `embed` canonical, so `https://Example.com` is saved as `https://example.com/`.
- **Blob URLs without an uploader** — With no uploader, risky files get a `text/plain` blob URL, and SVG images get a `data:` URL.
  - Old: the `blob:` URL in `data.url` kept the file's type (HTML, SVG, XML, zip, Office). New: it is `text/plain`. Read the type from the block's `mimeType`.
  - An SVG image's `data.url` is a `data:image/svg+xml;base64,...` URL up to 256 KB. Larger SVGs do not show, so configure an uploader.
  - Markdown and HTML import and `blocksToHtml` now keep `data:image/svg+xml` images. Filter them in `transformUrl` if your pipeline must not see them.
- **`resolveBlokObjectUrl` file types** — The `@bloklabs/presets` resolver no longer returns a blob that keeps a risky stored file's type.
  - Files outside the safe list come back as a `text/plain` blob. Read the type from the block's `mimeType`, not from the blob.
  - An SVG stored as an image comes back as a `data:` URL up to 256 KB. Larger ones do not show.
  - SVG files stored before this release have no saved kind, so they come back as `text/plain`. Upload them again to show them.
- **Page title and icon in the write-back** — The collaboration service now reads and writes the page's top-level `title` and `icon`.
  - The room seeds from the host record's `title` and `icon`. The PUT body and `GET /sync/{doc}/state` carry them when the page has them.
  - A host field named `title` or `icon` with another meaning is overwritten. Rename it, and rename pages through the editor.
- **HTML sanitizer output** — Blok's own cleaner replaces html-janitor, and `api.sanitizer.clean()`, a host `sanitizer` config and `sanitizeHtmlFragment()` remove more.
  - `on*` attributes are always removed, even under a `true` rule or a function rule. Attach event listeners in code.
  - `srcdoc` is always removed, and so are `javascript:`, `vbscript:` and `data:` URLs in attributes such as `action` or `xlink:href`.
  - `<script>` and `<style>` inside `<svg>` or `<math>` are removed with their content, whatever the config allows.
- **Embeds in the read-only view** — `blocksToHtml`, `blocksToViewNodes` and `<BlokView>` frame only registry embeds, sandboxed, with the src passed through `transformUrl`.
  - Old: any https `data.embed` became an `<iframe>` with no sandbox. New: the src is rebuilt from `data.source`, with a `sandbox` and a referrer policy.
  - Other embeds, and script-widget services such as X, render as a link to their source.
  - `transformUrl` now sees the frame src. A result off the provider's origin gets the strict generic sandbox, and one not absolute `https://` renders a link.
- **Generic embed frames** — Generic embeds now load only after the reader clicks, inside a strict sandbox, and never frame the host's own site.
  - A placeholder with a load button shows first. Set `linkPaste.genericEmbedClickToLoad: false` to load at once.
  - The frame gets `allow-scripts allow-forms allow-popups`, no `allow` list, no referrer and no cookies. Sites that need sign-in, storage or fullscreen stop working.
  - An embed of the page host, a `hostAliases` entry, or a subdomain or parent domain of either renders as a link card.
- **Registry embed popups** — Only video and audio players keep `allow-popups-to-escape-sandbox`, so other providers' popups stay sandboxed.
  - Popups from CodePen, Figma, Google Docs and other non-player providers inherit the frame's sandbox. Some provider pages may refuse to load there.
  - Drop `allow-popups-to-escape-sandbox` from tests or CSP checks that match a non-player embed's sandbox string.
- **Embed host lists** — `allowedEmbedOrigins` and `hostAliases` entries written as origins, with ports, spaces or Unicode now take effect.
  - Old: `https://good.com`, `good.com:8443` or `bücher.de` matched nothing. New: they match that host, and a port allows only that port.
  - Review both lists and remove entries you did not mean to be live.
- **PDF preview** — The file tool's preview no longer frames remote PDFs. They show an "Open in new tab" link instead.
  - Only `blob:` PDFs are framed. For inline previews of remote files, have your uploader return a `blob:` URL.
  - A strict CSP may need `blob:` in `connect-src`, since the preview reads the blob with `fetch`.
- **Code highlighting on the host page** — Blok no longer loads Prism, so it no longer sets `window.Prism` or highlights the host page's code.
  - `<code class="language-*">` outside the editor stays plain. Load your own highlighter if your page relied on it.
  - Highlighting inside Blok keeps the `.token.*` classes and `--blok-code-*` variables.
- **Undo inside keyboard-owner subtrees** — Undo and redo now reach the document from inside `data-blok-keyboard-owner`.
  - Old: Blok ignored Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z and Ctrl+Y there. New: they undo or redo after the event bubbles.
  - A tool that handles these keys itself must call `event.preventDefault()`. Text inputs and contenteditables keep their native undo.
- **`blocks.convert()` data overrides** — Data overrides passed to `blocks.convert()` now go through the same sanitizing as `insert` and `update`.
  - Old: overrides entered the block as given. New: the tool and global sanitizer rules and unsafe URL stripping apply.
  - Widen the target tool's sanitize rules or the global `sanitizer` config to keep extra markup.
- **`api.tooltip.onHover` on press** — Pressing a hover trigger now hides its hint and cancels a pending one.
  - To keep a hint shown during a press, call `api.tooltip.show()` and `hide()` yourself instead of `onHover`.
- **Selection tint** — A selected block is now one translucent tint drawn over its content, not a fill under it.
  - The light `--blok-selection` default is `rgba(35, 131, 226, 0.14)`, was `#e1f2ff`. An opaque override now hides text, so use a translucent colour.
  - The content wrapper no longer gets the `bg-selection` class. Style `[data-blok-selected="true"]` instead.
- **Default font and theme colours** — Several CSS variable defaults now follow Notion's look. Set a variable to its old value to keep the old look.
  - `--blok-font-sans` is the system font stack, not Inter. Set it, or `style.fontFamilySans`, to the old stack to keep Inter.
  - The dark `--blok-bg-primary` is `#191919`, was `#1d1d1c`.
  - `--blok-tooltip-bg`, `--blok-tooltip-font`, `--shadow-tooltip` and `--blok-image-lightbox-shortcut-fg` have new defaults, and the toolbox preview card follows them.
- **Host check on the standalone server** — In `--auth none` and `proxy` modes, `@bloklabs/server` answers 421 unless the Host is loopback or a configured name.
  - It covers every route except `/health`, local files and the sync socket. Allowed names come from `--allow-origin` and `--public-url`.
  - Behind a proxy that forwards your public Host, add that origin to `--allow-origin`, or make the proxy send a loopback Host.
  - In-process `AddBlokServer` apps are unchanged unless they call `UseLoopbackHostCheck()`.
- **Bare LF line ends on the standalone server** — The standalone server refuses requests whose request line or headers end in a bare LF.
  - It answers an empty 400 and closes the connection. Send CRLF line ends, as HTTP/1.1 requires.
- **Outbound fetches from `/unfurl` and `/upload-by-url`** — `Blok.Server` refuses more outbound URLs and charges each redirect to the rate limit.
  - A URL with a raw control character anywhere is refused. Trim and strip control characters, and escape one that belongs in the URL.
  - A redirect from https to http is no longer followed. Link to the final http URL directly.
  - Each redirect hop counts against the caller's limit. Raise `--rate-limit` (`RateLimitPerMinute`) if real traffic now gets 429.
- **`/unfurl` image and favicon** — `GET /unfurl` returns only `image.url` and `favicon` values a browser can load safely, else the next candidate.
  - Only https URLs with a public, plain host and no control character, raw or escaped, are returned.
  - A dropped candidate gives way to the next one, so a dropped icon falls back to `/favicon.ico`.
  - Hosts come back as punycode. A client that needs an http image or favicon must fetch or proxy it itself.
- **Collaboration edit limits** — `POST /sync/{doc}/edit` refuses oversized and unreadable text up front.
  - A rich text HTML string over 32768 characters gets 413. Send that text as segments, or split it across blocks.
  - A body whose text is not valid Unicode gets 422, not 500. Treat it as final and fix the request instead of retrying.
- **JSON reading in the C# document converter** — `Blok.Server` reads repeated keys and lone surrogates the way `JSON.parse` and the Go server do.
  - A repeated key takes its last value, and a lone surrogate reads as U+FFFD. Send documents without repeated keys.
  - `LooksLikeADocument` and `ValidateAsync` return false for any repeated key, even one inside a block that used to pass. De-duplicate keys first.
  - Other operations throw `BlokDocumentConversionException`, not a raw `JsonException` or `InvalidOperationException`. Catch only that exception.
- **Upload file names in code-page charsets** — `POST /upload` ignores a `filename*` in a code-page charset such as windows-1252.
  - Send `filename*` as utf-8, or send a plain `filename` too. A part with only such a `filename*` is not a file.

### Features

- **Ask AI assistant** — Set `agent.assistant` with your model and users get an Ask AI bar that writes and edits the document, showing edits as they stream.
  - It opens with Mod+J, Space in an empty block, the inline toolbar's Ask AI row, `editor.agent.ask()` or `editor.agent.openAssistant()`.
  - Use `actions` for the buttons under the field, `thinking` for a level picker, and `tools` for host tools such as web search.
  - Use `allowMediaUrl` to choose which image and media URLs an agent may write, so document text cannot leak out through a URL.
- **Model adapters** — `agentModel({ provider, model, send, stream })` from `@bloklabs/core/agent-models` connects Ask AI to Anthropic, OpenAI, Gemini and many OpenAI-compatible services.
  - You name the provider and the adapter picks the API it serves. Your backend keeps the API key.
  - `webSearch` turns on the provider's own web search, where it has one.
  - Pass `stream` to show edits live as the model writes them.
- **Agent API (`editor.agent`)** — Run your own LLM loop on the open document. Users see agent edits live, can stop them, and undo each batch in one step.
  - `editor.agent.tools({ format })` and `guidance()` give the tool definitions and system prompt. `begin()` opens a turn and `call()` runs a tool call.
  - Set `agent.overrides` to hide tools or actions from agents, or to add guidance for one tool.
  - Blocks an agent writes name the person in `createdBy` and `lastEditedBy`, and the agent in `createdWith` and `lastEditedWith`.
- **MCP server (`@bloklabs/mcp`)** — Outside agents, such as Claude Desktop, read and edit Blok documents, either live in a sync room or as stored documents.
  - Run `npx @bloklabs/mcp --source files:./docs`, or join live rooms with `--sync-url`.
  - Serve it over HTTP with `--http` and `--auth oauth`, and decide who opens what with `--authorize`.
  - Ask AI's built-in skills are offered as MCP prompts. Embed it with `createBlokMcpServer` to pass `uploads`.
- **What agents can do** — Ask AI, `editor.agent`, MCP and the backends share one command set: blocks, rich text, Markdown, HTML paste, comments, databases and uploads.
  - `history.undo` and `history.redo` take back only the agent's own batches. With `agent.versionHistory`, agents also list, read and restore versions.
  - Give the page tool `loadDocument` and `saveDocument` so agents can read and write sub-pages.
  - Unlocking a locked database, changing form sharing or passing a button's confirmation needs a person's yes, through `approve` or MCP elicitation.
- **Agents on the backend** — The C# server (`IBlokAgentExecutor`) and the Go server (`blokagent`) run agent batches on stored documents and in live rooms.
  - C# agents create sub-pages through `IBlokPageCreator`.
  - Agent comments are on by default. Turn them off with `BuiltInComments = false` (C#) or `comments: false` / `--no-comments` (MCP).
- **"Send message to agent" button action** — A database button can send a message to Ask AI. The person who presses it reads and confirms the message first.
- **Database views** — Databases now draw `table`, `gallery`, `calendar`, `timeline`, `chart`, `feed`, `form` and `map` views beside `board` and `list`.
  - Saved filters and sorts now apply, with filter groups, relative dates, grouping, color rules and calculations.
  - A person's filter and sort edits stay their own until Save for everyone; set `viewState` to store them.
  - The map view draws with MapLibre GL only once you set `map.styleUrl`.
- **Database property types** — Rows can hold `status`, `email`, `phone`, `person`, `files`, `createdTime`, `lastEditedTime`, `createdBy`, `lastEditedBy`, `uniqueId`, `relation`, `rollup`, `formula`, `button`, `place` and `verification` values.
  - Formulas follow Notion's Formula 2.0 language, with an editor, help, examples and a live preview.
  - Changing a property's type converts every existing value.
  - Set `people` for the person picker and `relations` for related databases in other documents.
- **Database row pages** — Open a row in a side peek, a center peek or as a full page, with its properties above an editable body.
  - A row's body is now its own child blocks, not a blob in a `richText` property.
  - Row pages get icons, covers, templates, comments, a layout builder and backlinks through `backlinks`.
  - Set `rowPages.navigate` to show a row's full page in your own page area.
- **Full-page databases** — The "/" menu's "Database - Full page" makes a sub-page that holds one database.
  - Turn it on with `databasePages: true` in the page tool's config; your `create` must store the given `document`.
  - The database inside is saved with `fullPage: true` and uses the page title as its title.
- **New database panel** — Inserting a database opens a panel with Suggested and More templates, Import CSV and linking an existing source.
  - The "/" Database entry now starts a table, not a board.
  - Set `ai.setupDatabase` to add a prompt box that builds the database from a description.
  - Pasting a CSV or TSV table offers "Convert to database".
- **Linked views and data sources** — A database can show another database's rows with its own views, or hold a second data source.
  - Set `linkedSources` to list and load databases from other documents.
  - The source is saved as `source` on the linked block; its rows are never copied in.
- **Database import and export** — Import CSV and Merge with CSV map each column to a type, and `exportCsv()` returns the database as CSV.
  - HTML, Markdown and plain-text exports now write each row once, with its title and page body.
  - `blocksToHtml` wraps a database in `<section data-blok-database>` and each row in `<section data-blok-database-row>`.
- **Database host hooks** — New optional config hands work to your app: `automations`, `buttons`, `forms`, `templates`, `reminders`, `comments`, `permissions`, `favorites`, `calendar` and `ai.autofill`.
  - Without a `comments` hook, row comments are saved in the document as `database-comment` blocks.
  - Registering `database` now also registers `database-row` and `database-comment`.
  - Set `adapter.viewRowOrder: true` to give each view its own manual row order.
- **Page title and icon** — An editable page title with an optional icon above the first block, saved with the document and driven from code through `blok.title`.
  - Turn it on with `pageTitle: true` or a `TitleConfig` (`holder`, `placeholder`, `icon`, `onChange`, `onIconChange`). It is off by default.
  - `blok.title` has `get`, `set`, `focus`, `mount` and `icon`; pass `{ record: false }` to skip the undo step.
  - `extractTexts` and `injectTexts` take `{ title: true }` to translate the title along with the blocks.
- **"@" menu and page picker** — Typing "@" opens a page menu at once, with recent pages, sections, a loading state, page paths and an empty state.
  - The menu asks `search('')` for recent pages, so answer an empty query with recents.
  - `createFromMention: true` adds a New page section; `create` then gets `title` and `parentId` in `PageCreateInit`.
  - `PageSearchResult.path` shows the page's path under its row; `resolve`'s `path` and `icon` win when set.
- **"/" Link to page** — The toolbox gets a "Link to page" entry that opens the page picker with a search field and inserts a `page-link` block.
  - It shows only when the `page-link` tool's config has `search`.
  - `blocks.insert` and agents insert `page-link` as before; only toolbox picks open the picker.
- **Draft and creating states for pages** — Pages can show a gray "Draft" badge, and a new page block shows "Creating page…" while the host's `create` runs.
  - Set `status: 'draft'` on `PageInfo` or `PageSearchResult` to show the badge on page blocks, mentions and picker rows.
  - The badge and the busy state are styling only; saved data does not change.
- **In-house file preview engines** — Word, PowerPoint, Excel and zip previews now run on Blok's own read-only engines, hardened against hostile files.
  - PowerPoint previews keep fonts embedded in the deck and draw charts as SVG.
  - One broken Excel sheet no longer hides the others.
  - Code file previews show line numbers and wrap long lines.
- **`diffOutputData`** — Compare two saved documents by block id and get the added, removed, changed and moved blocks, without a DOM.
  - Rich text that says the same thing in HTML or segments counts as equal.
  - Pass `richTextFields` to list rich-text fields for your own tools.
- **Table full screen** — Open any table in a full-screen view from its corner button or the table menu, and resize it from the header.
  - Escape, the close button or a click on the backdrop closes it.
  - The header's size card adds or removes rows and columns, but keeps the ones with content.
  - Theme it with `--blok-table-fullscreen-backdrop` and `--blok-table-fullscreen-shadow`.
- **Faster big tables and documents** — Large tables open, grow, resize and scroll much faster, and typing and undo do less work in long documents.
  - Off-screen table cells skip style and layout until they first scroll into view.
  - Holding the add-row or add-column bar at the screen edge keeps adding and scrolls along.
- **`blocks.create` and parent-aware inserts** — `blocks.create(type, options)` adds a block the way a toolbox pick does, and `blocks.insert` takes a `parentId`.
  - `blocks.create` waits for the tool's `prepareInsert`, and inserts nothing if it rejects.
  - React, Vue and Angular `useBlocks` get `create(spec)`.
  - `blocks.insert` and `insertMany` write children straight under their parent instead of the root.
- **Block creation stamps** — Each block records `createdAt` and `createdBy` once, when it is created, and saves them with the document.
  - `BlockAPI` gains `createdAt`, `createdBy`, `lastEditedAt` and `lastEditedBy` getters.
  - `equalsOutputData` ignores the stamps, like the edit metadata.
- **New tool levers** — Tools can ask the user for data after a toolbox pick, stay out of page content, or bring the tools they need; `prepareInsert` gets the picked entry's data.
  - `static pickInsert(config, context, data)` runs after a toolbox pick; a rejection inserts nothing.
  - `static isAnnotation = true` keeps a block saved but out of find, copy, exports and keyboard moves.
  - `static companionTools` registers the block tools a tool cannot work without.
- **Generic embed controls** — Hosts can block or pre-check generic embeds, and editors can drag a generic embed's height.
  - `linkPaste.blockedEmbedOrigins` lists hosts that never get a generic embed.
  - `linkPaste.checkEmbed(url)` lets your backend refuse a URL; a refused link becomes a bookmark.
- **Popover options for tool menus** — Tool menus get new popover options for value labels, submenus, placement and close animation.
  - Items take `valueLabel` and `children.clickOnly`, `children.placement: 'under'`, `children.moreButton`, `children.searchPlaceholder`.
  - A row with a submenu may also have its own `onActivate`.
  - Popovers take `offset` and `animateClose`.
- **Menu and hint polish** — The "/" menu, bookmarks and the selection lasso behave more like Notion, and hints use a tighter box that wraps.
  - The "/" menu labels results "Filtered results" and ends with a "Close menu esc" row.
  - A bookmark whose cover fails to load shows a page sketch instead of a broken image.
  - The lasso scrolls faster the longer it holds the screen edge.
- **Lighter bundles** — Apps download less up front, and a bundler drops the tools an app never imports.
  - Paste, find, the emoji picker, the "@" picker and several stylesheets load on first use.
  - Images below the fold load lazily; video and audio fetch only near the viewport.
- **New icons** — `@bloklabs/core/icons` exports many new icons, such as `IconTimeline`, `IconSidebarRight`, `IconChevronDoubleRight`, `IconTicket` and `IconCurrency`.
- **Go server** — A Go build of the server serves the same routes as the C# one, as a Go module or a static binary.
  - Import `github.com/JackUait/blok/packages/server/go/v3`: `blokserver` for the routes, `blokdocs` for conversion, `blokagent` for agent batches.
  - Release archives `blok-server-go_<os>_<arch>` cover macOS, Linux and Windows on amd64 and arm64, with `checksums-go.txt`.
  - Pass `--collab` for live collaboration; it shares the C# server's collaboration directory.
- **Go server inside your own app** — Mount `blokserver` behind your own auth, journal and activity log.
  - `Server.HandlerWithAuth(prefix, auth)` keeps `/health` and CORS preflights open, like `RequireAuthorization()` in C#.
  - Set `Options.CollabOperationStore` and `Options.CollabActivityObserver` to plug in your own store and observer.
  - An embedded `Handler` caps request bodies as Kestrel does, unless you set `WithRequestBodyLimit`.
- **Version history** — A journal-backed document keeps its past: list versions, read one, see its edits, restore it or delete old history.
  - Routes live under `/sync/{doc}/history`; `restore` needs `Blok-Idempotency-Key` and accepts `If-Match`.
  - History begins with this release; journal generations finished before it are not listed.
  - Your own journal keeps history only if it also implements `ICollabOperationHistoryStore`.
- **Frame check** — `GET /frame-check?url=…&embedder=…` tells your editor whether a page can be shown in a frame, plus safe oEmbed details.
  - `verdict` is `allowed`, `blocked`, `insecure` or `unknown`; use it as a UI hint, not a security check.
  - It is open whenever `/unfurl` is, and `--no-unfurl` or `UnfurlDisabled` closes both.
  - `oembed` holds only `title`, `provider_name`, an `https` `thumbnail_url`, `width` and `height`.

### Bug Fixes

- **Read-only databases** — A read-only board no longer turns editable after a redraw, and its view tabs can no longer be renamed or dragged.
- **Grouped lists** — Adding a row to a grouped list no longer throws before the backend hears about it.
- **Untitled cards** — Renaming an untitled board card no longer fills in the placeholder as its title.
- **Empty group values** — Rows with no value in the grouped property now show in a "No <property>" column instead of disappearing.
- **Multi-select grouping** — Grouping by a multi-select now shows each row under every option it has, instead of hiding every row.
- **Deleting a board column** — Deleting a column keeps its rows and clears their value; adapters now get `updateRow` instead of `deleteRow`.
- **Saves from newer clients** — Saving a database keeps unknown keys a newer client wrote, and database motion honours reduced motion.
- **Deleting a database** — Deleting or replacing a database block now deletes its rows too, instead of dropping them into the document.
- **Backend deletes** — Deleting rows through Backspace, selection delete, cut or block delete now sends `deleteRow` to the adapter.
- **Blocks inside a database** — Tab, drops and `api.blocks.moveTo` no longer nest ordinary blocks among a database's rows.
- **Lost text after an out-of-order collaboration update** — An update that arrives before the one it depends on no longer cuts off the rest of a text.
- **Empty Yjs items** — A C# room document holding a length-0 item keeps saving and rejects bad writes, as yjs does.
- **Malformed text in sync frames** — A sync frame with text that is not valid Unicode is dropped instead of closing the socket.
- **Slow edits on long conjunct runs** — An edit to text with a long run of joined consonants now takes linear time.
- **Per-user connection cap** — A signed-in user with an empty name is now capped by its id, not let through uncapped.
- **Collaboration host logs** — Room warnings can no longer be forged by a crafted document id, and nothing is dropped at shutdown.
  - Control characters in a warning line are escaped.
  - The C# host now prints warnings from its working-set stores and journal.
  - The shutdown drain waits for every activity record, even after your logger throws.
- **Document conversion in C#** — Calls end at their timeout, nest to the same depth every time and report odd script errors as `Unknown`.
  - A call waiting on a promise that never settles now fails `TimedOut` and frees its engine.
  - Each call runs on its own large stack, so deep outlines convert on any thread.
  - Sorting text that holds a lone surrogate no longer fails the call.
- **Non-ASCII allowed origin** — An allowed origin with non-ASCII characters now gets 403 instead of an empty 500.
- **UTF-7 upload file names** — An upload with `filename*=utf-7''…` uses the plain `filename` instead of answering 500.
- **Outbound fetches** — `/unfurl` and `/upload-by-url` refuse two more internal address ranges, and slow downloads no longer hold up link previews.
  - The Azure WireServer address and SIIT `::ffff:0:a.b.c.d` addresses are refused.
  - `/upload-by-url` gets its own pool of four fetches, apart from `/unfurl`.
  - With a rate limit on, one caller runs at most two fetches at once in each pool.
- **Docker image CVE** — The image upgrades its Ubuntu packages to clear CVE-2026-109518 in apt.
- **Presence marks before their stylesheet** — Carets, name flags and selection shades no longer push text around when `presence.css` loads late or fails.
- Word previews no longer run scripts hidden in a `.docx` file.
- PowerPoint previews no longer load images or CSS from other hosts, and deck links go through Blok's URL check.
- Crafted Word, PowerPoint and Excel files can no longer freeze the tab or use gigabytes of memory.
- PowerPoint previews no longer show English placeholder text, and draw decks with odd slide sizes or table spans correctly.
- PowerPoint shape and picture links work from the keyboard, and pictures get alt text from the deck.
- A file named like `x.constructor` is no longer previewed as code, and a preview that fails to load shows its error instead of spinning.
- `transformUrl` now rewrites each URL once in `blocksToHtml` and `BlokView`, not once per revisit.
- `sanitizeHtmlFragment` and `htmlToBlocks` no longer overflow the stack on deeply nested or very wide HTML, and run in linear time.
- An exported embed link uses the stored `service` as its text only when the URL matches that service.
- A mention of a missing page says "Page not found", and page link titles keep only their underline under a host CSS reset.
- In read-only mode the find field keeps its place in the find bar.
- The table of contents no longer flashes gray on page load, and an empty block keeps its height through the loading skeleton.
- One Escape now closes one layer for buttons inside blocks and for the image and embed align menus.
- Two quick Cmd/Ctrl+Z presses undo two steps, and Cmd/Ctrl+Z in one editor's empty field no longer undoes another editor.
- A `once` event listener no longer makes the next listener miss the event.
- Submenus with no room on the right open on the other side, a nested close-on-activate item closes the whole menu, and arrow keys skip hidden items.
- Popover shortcut labels are escaped, so markup in saved data cannot reach the page.
- A replaced or dismissed toast goes away even when the page turns off animations.
- The block handle follows the content column when the page changes width, and a tool's toolbar anchor wins over a hovered list row.
- Lasso and text drag selection keep following the pointer while the page or a scroll box scrolls.
- "/" search no longer shows unrelated blocks for loose letter matches.
- Hints close when their trigger leaves the page, respect a side `gap`, and never cover their trigger's open submenu.
- A custom inline tool's sanitizer rule now adds to a block's rule for a shared tag instead of being replaced.
- The sanitizer keeps cleaning a `<constructor>` tag and fields named `constructor` or `toString`, and no longer crashes on a mark inside MathML.
- Tab no longer nests a block after a field moved the caret out, and navigation-mode arrows skip hidden blocks.
- Right-clicking text inside a block shows the browser's own menu.
- The table "+" drag follows the pointer, and hidden column grips no longer make the page scroll sideways.
- `inlineToolbar.close()` keeps the toolbar closed, and destroyed blocks destroy their tunes, so a destroyed editor no longer leaks.
- Generic embeds take their render kind from the registry, respect `allowedEmbedOrigins` in the URL input, and keep `embed` equal to `source`.
- Embeds tolerate odd saved data, keep frame sizes in bounds, and cannot take focus on their own.
- Markdown export no longer runs `onerror` handlers from stored images, and handles huge lists in table cells.
- GIF to WebM conversion works again in the ESM build, and video variants copy only codecs every browser plays.
- C++ and Scala code highlights on first load, and the math tool links the stylesheet of the bundled KaTeX.
- The link hover card keeps Blok's font on any page, and its URL no longer clips letter tails.

### Maintenance

- **Own HTML parser** — Blok reads and writes HTML with its own spec-following parser instead of parse5.
- **Own HTML cleaner** — Blok's own cleaner replaces html-janitor and DOMPurify.
- **Own Markdown parser** — Markdown import, paste and preview no longer use the micromark and mdast-util packages.
- **Own syntax highlighter** — Code blocks, file previews and `markdownToHtml` highlight with an in-house engine instead of prismjs.
- **In-house file previews** — Word and PowerPoint previews and zip reading no longer use docx-preview, @aiden0z/pptx-renderer or jszip; slide charts draw as SVG.
- **Fewer bundled packages** — In-house code replaces lib0, fractional-indexing and webm-muxer.
- **Mermaid 12.2.0 and Mediabunny 1.64.0** — The bundled diagram renderer moves from 12.0.0 and the video library from 1.61.0.
- **Build output** — The dist stays within ES2020, CDN bundles lay out RTL editors correctly, and `sideEffects` now lists the files that need it.
- **NuGet dependencies** — `Blok.Server` now depends on AngleSharp 1.9.0 and Jint 4.17.0.

## [1.16.1](https://github.com/JackUait/blok/compare/v1.16.0...v1.16.1) (2026-10-07)

### Bug Fixes

- **Markdown export failed on large image URLs** — `ToMarkdownAsync` in `Blok.Server` no longer fails on an image data URL of 2 MiB or more (#151).
  - Articles with pasted screenshots export again. The Markdown output is unchanged.

## [1.16.0](https://github.com/JackUait/blok/compare/v1.15.2...v1.16.0) (2026-10-07)

### Breaking Changes

- **Saved rich text is segments** — Rich fields in every host save now hold a `RichText` segment array instead of an HTML string.
  - Covers `save()`, `onSave`, `BlockAPI.save()`, `onChange` saves, `getBlockData()` and `importMarkdown()`, also with `collaboration` and `dataModel: 'legacy'`. `getBlockData()` returns a new `.data` object each call.
  - Input still accepts HTML. Read a field with `richTextToHtml`, and convert stored documents with `migrateToRichText` from `@bloklabs/core/migrate`.
  - `ParagraphData` and its siblings now type `text` as `RichText`. Tool subclasses use the new `ParagraphToolData` and siblings, with `text: string`.
- **HTML and Markdown importers return segments** — `htmlToBlocks`, `markdownToBlocks`, their `WithReport` forms and the .NET `FromHtmlAsync` and `FromMarkdownAsync` return rich `data.text` as segments.
  - Old: `"a <b>b</b>"`. New: `[{ text: 'a ' }, { text: 'b', marks: { bold: true } }]`.
  - Pass the output to the editor or the view as is, or read a field as HTML with `richTextToHtml`.
- **Collaboration speaks format 2** — Rooms store rich text as formatted text, so the editor and the sync server must upgrade together.
  - The client ends a format-1 room with `unsupported-format`, drops format-1 offline copies and never sends format-1 outbox rows.
  - Blok.Server migrates a format-1 room once on open, under a new lineage. A third-party sync server must announce format 2 and mint a new lineage at epoch + 1 when it migrates.
  - The write-back PUT to your document endpoint now carries segments. List custom rich fields in `--rich-text-fields` or `options.RichTextFields`.
- **Saved output keeps content it used to drop** — Some documents now save blocks that earlier versions lost.
  - With `dataModel: 'legacy'`, a legacy list keeps every item and saves in the `'auto'` shape: one list block per root item, checklists as `style: 'checklist'`.
  - A table child that no cell names, with content, now saves at the root after its table. Empty ones are still removed.
  - Video Loop Off now saves `loop: false`. Treat `false` as off instead of checking for a missing `loop`.
- **Tab sync is on by default** — Tabs of one browser showing the same document now share one live copy, and only the leader tab saves.
  - Only the tab the user works in calls `onSave` and writes through `persistence`. Set `tabSync: false` to keep the old per-tab saving.
  - `save()` output now carries a top-level `id`, the document record id. Allow the new key if you compare `OutputData` strictly.
  - Locale, theme mode and width now follow across tabs. Set `tabSync: { settings: false }` to keep them per tab.
- **Toggle open state is no longer saved** — Toggles and toggle headings keep their open state per browser, and load collapsed by default.
  - `isOpen` is no longer read from input, written by `save()`, or part of `ToggleData` and `HeaderData`.
  - Expanding or collapsing no longer fires a document change.
- **Blocks API keeps the tree in order** — Placement calls now give a block the parent its position implies, and loaded data is reordered depth-first.
  - `blocks.insert()` at an index inside a container makes the block that container's child. Insert after the whole subtree, or call `setBlockParent(id, null)` afterwards.
  - `blocks.setBlockParent()` moves the block and its subtree to the end of the new parent's subtree, or just after the subtree it left. Re-read indexes after reparenting. `blocks.insertInsideParent()` clamps its index into the parent's subtree.
  - `Block.isEmpty` is true for empty toggles, toggle headings, list items, checklist items and code blocks, and false for any block with children.
- **Two API calls now refuse instead of acting** — `blocks.convert()` can reject, and undo or redo do nothing while read-only.
  - `blocks.convert()` rejects when a peer is editing the block, where it used to resolve and could overwrite their text. Await it and handle the rejection, or retry later.
  - `history.undo()` and `history.redo()` are no-ops in read-only mode. Call `readOnly.set(false)` first.
- **Markdown and HTML output changed** — Exports keep line breaks, table cells, quote captions and legacy blocks, so their text differs.
  - Markdown writes `<br>` as a hard break, escapes `\*`, `\[`, `\#` and `\<`, writes equations as `$…$` and adds `:---:` alignment. Use `markdownToBlocks` instead of custom regexes.
  - `importMarkdown` reads GitHub alerts (`> [!NOTE]`) as `callout` blocks, not `quote`. A host without the callout tool should map them.
  - Legacy `warning`, `linkTool`, `raw`, `attaches` and `toggleList` blocks now render in `/view`. A legacy quote caption exports as an attribution line inside the quote. Update snapshot tests and warning-text matches.
- **HTML table import reads more structure** — `htmlToBlocks` reads cell colors, placement and widths, and treats a heading column more strictly.
  - Rows that all start with `<th>`, without `<thead>`, now import a heading column only, not also a heading row.
  - Cells carry `color`, `textColor` and `placement` from inline style. `blocksToHtml` can write `data-blok-col-widths` and `data-blok-stretched`.
- **Loading skeleton is on by default** — The editor shows a skeleton while `persistence.load()` runs or until the first collaboration sync.
  - When `load()` takes over 150 ms, `isReady`, `onReady` and autofocus resolve after the skeleton hands off, up to about 0.9 s later.
  - The wrapper carries `aria-busy` and an overlay child while loading.
  - Pass `loader: false` to keep the old timing and blank boot.
- **Blok owns Cmd/Ctrl+F** — Cmd/Ctrl+F inside an editor opens Blok's find bar, not the browser's.
  - This also applies on the page body when the page has one editor.
  - Pass `find: false` to keep the browser's find.
- **Hints wait for hover** — `api.tooltip.show` and `api.tooltip.onHover` never show a hint at once, and focus no longer opens one.
  - The default delay is 500 ms, and any delay below 300 ms becomes 300 ms.
  - For an always-visible label, render it yourself and set an `aria-label` for keyboard users.
- **`contentAlign` follows the reading direction** — In an RTL editor, `'left'` and `'right'` now mean the start and end of the line.
  - The default `'left'` now puts an RTL content column on the right. LTR editors are unchanged.
  - To keep the old placement in RTL, swap `'left'` and `'right'`.
- **Gray selected states and one focus ring** — Default token values changed so selected and active states are gray and focus rings use one blue token.
  - Now gray: `--blok-icon-active-bg`, `--blok-popover-icon-active-bg`, `--blok-item-focus-bg`, `--blok-item-focus-shadow` and `--blok-database-card-border-active`. `--blok-icon-active-text` is primary ink, and `--blok-audio-bar-head` no longer mixes in the accent.
  - Focus rings are 2px `--blok-focus-ring`, and `--blok-video-focus-ring` defaults to it. The light `--blok-table-heading-bg` is `#f7f6f3`, not `#f9fafb`.
  - `--blok-search-input-bg`, `--blok-search-input-border` and `--blok-search-input-focus-border` no longer style search fields; override `--blok-item-hover-bg` and `--blok-popover-border`. Set the old values in `style.tokens` to keep the old look.
- **Old radius tokens and `IconMarker` removed** — The unordered radius scale, `--blok-audio-radius` and the `IconMarker` icon are gone.
  - `--blok-radius-xs` → `--blok-radius-4`, `-md` → `--blok-radius-control`, `-lg` → `--blok-radius-12`, `-xl` → `--blok-radius-16`, `-md-plus` → `--blok-radius-8`, `-hairline` → `--blok-radius-notch`, `-none` → `0`, `-sm` → a role token.
  - Replace `--blok-audio-radius` with `--blok-radius-block` or `--blok-radius-control`.
  - Replace `IconMarker` from `@bloklabs/core/icons` with `IconPaintRoller`.
- **Mermaid 12 renders code-block diagrams** — Mermaid previews use ELK layout and mermaid 12's new look, so diagrams change layout and color.
  - Previews need Safari 17.4+, Chrome 117+ or Firefox 119+. Older browsers show an error instead of the diagram.
  - Saved data is unchanged, and there is no option yet to restore the old look.
- **`defineBlokSchema` uses the editor's inline tool order** — Inline sanitizer rules now compose in canonical editor order, not `inlineToolbar` or registration order.
  - If two inline tools have conflicting rules, check which one wins now.
- **Blok.Server contract changes** — Custom `IBlokDocumentConverter` implementations need new members, and `/edit` reads `If-Match`.
  - Implement `GetPageIndexAsync`, `RemapPageDocumentAsync` and the page-aware `ToHtmlAsync` and `ToMarkdownAsync` overloads, for example by forwarding to `BlokDocuments.Create()`.
  - `POST /sync/{doc}/edit` with an `If-Match` header now gets 400, 412 or 428 instead of 204. Leave it out unless you want the precondition.
  - Collaboration document IDs with literal or encoded backslashes are rejected. Rename them first.

### Features

- **Page block** — A `Page` block points at a sub-page your app owns, showing its icon and title and opening it through your host.
  - Configure `create`, `resolve`, `href` and `open` to connect it to your pages.
  - `create` may return `{ pageId }` to use your backend's id instead of Blok's.
  - Pass `rename`, `setIcon` and `peek` to show Rename, Edit icon and side peek in the block menu.
- **Tabs block** — A Notion-style `tabs` block holds `tab` children, each with a title, optional emoji and its own child blocks.
  - Drop a block onto a tab's pill to move it into that tab.
  - The open tab is per-editor UI state and is never saved.
  - Markdown, HTML, plain text and Notion paste all handle tabs.
- **Table of contents block** — A `table_of_contents` block lists the page's headings live, indented by depth, with click and keyboard jumps.
  - `blocksToHtml` renders it as a `<nav>` of links to the saved headings.
- **Find and replace** — Cmd/Ctrl+F opens a Notion-style find bar with match case, whole word and Replace / Replace all.
  - Matching ignores case, accents, curly quotes and dash kinds.
  - Replacements preview in the text before you apply them.
  - Set `find: { placement, offset }` to choose where the bar sits.
- **Live sync between browser tabs** — Tabs of one browser showing the same document stay in sync live, with no server.
  - Set `documentId` when your app copies documents or serves every document at one path.
- **Loading skeleton** — Placeholder rows show while `persistence.load()` or the first collaboration sync is pending, then hand off to the real blocks.
  - Choose the rows with `loader: { skeleton }` and the wait before showing with `loader: { delay }`.
- **Image darkroom** — The image editor now crops, rotates, flips, straightens, adjusts brightness, contrast and saturation, and applies filters.
  - Every edit is non-destructive: saved as data and applied when the image is drawn.
  - Filters come with a strength slider.
  - `filters` in the image config picks, orders or adds looks, and `[]` hides the Filters tab.
- **Image markup** — A Markup tab draws on photos with a pen and highlighter, adds text, and places shapes.
  - Marks turn and mirror with the photo.
  - Marks are saved in `data.markup`.
- **Failed image notices** — Blok tells the user when an image fails to upload or load, and before they leave with lost uploads.
  - Each failed image gets its own toast card with Retry and Show.
  - `onImageFailure` reports failures to your app.
  - `confirmLeave()` shows a Retry / Show / Stay / Leave anyway banner and resolves to a boolean.
- **Media format variants** — Uploaded images and videos can be converted into several formats in the background and rendered best-first.
  - Turn it on with `media: { formats: { image, video } }`.
  - Video conversion needs `mediabunny: () => import('mediabunny')`, which you install yourself.
  - Pass `convert` to use your own converter instead.
- **Upload error handling** — Image, video, audio and file tools take `onUploadError` to change what a failed upload shows.
  - Return a string to show your own message, or `false` to return the block to its empty state.
  - A rejection from your own uploader now reaches the handler as `UPLOAD_FAILED` with the original error in `cause`.
- **Code block redesign** — Code blocks gain an optional filename, a highlighted active line, a labelled Copy button and a language picker.
  - The picker suggests the detected and recent languages and recolors the code as you browse.
  - The new `filename` field is written to Markdown as a `title="name"` attribute on the code fence.
- **Toolbox hover previews** — Hovering or arrowing to a toolbox entry shows a small animated drawing of the block with a one-line caption.
  - Custom tools can opt in with `toolbox.preview`, typed by the exported `ToolboxPreviewConfig`.
- **Concurrent typing in collaboration** — Two people typing in the same paragraph now merge their text instead of one losing a burst.
  - Database row titles typed at once also merge.
  - A collaborator's selected text is now shaded, not drawn as a lone caret.
- **Host values in undo history** — `history.track(key, onChange)` keeps a value your app owns, like a page title, in Blok's undo history.
  - Cmd+Z walks back through host and block edits in order.
  - Collaborators share the value, and it is not part of `save()`.
- **Personal block state** — `api.viewState` stores per-browser block state that is never saved in the document.
  - Toggles and toggle headings keep their open state here, so each reader's choice stays theirs.
- **Sibling-relative block placement** — `blocks.insertAt` and `blocks.moveTo` place blocks by parent and sibling instead of a flat index.
  - Positions are `'start'`, `'end'`, `{ before }` or `{ after }`.
  - A bad place throws `BlockPlacementError` and changes nothing.
  - Block events carry `parentId`, `previousSiblingId` and an `origin` of `'local'`, `'tab'` or `'remote'`.
- **Rich text migration tool** — `@bloklabs/core/migrate` converts stored HTML documents to rich-text segments offline, in Node with no DOM.
  - Use `migrateToRichText`, `richTextToHtml` and `richTextToPlainText`.
  - `onLossy` reports markup it could not map.
- **Smarter link field** — An empty link field lists your three most recent links, the page's headings, and the link kinds it accepts.
  - Picking a heading links `#<block id>`, which survives a heading rename.
  - Set `link.unfurl` to show page titles for recent links, or let `server` fill it in.
- **Paste improvements** — Pasted links and spreadsheets keep more of what you meant.
  - A URL pasted over selected text links that text instead of making a bookmark.
  - Excel cell bold, fills, colors and alignment survive paste.
  - List your own site's other hostnames in `linkPaste.hostAliases` so their links skip "Create bookmark".
- **Notion-style formatting menus** — The inline toolbar is a Notion grid card, and text and background colors share one panel.
  - "Turn into" is a plain list with a checkmark on the current type, and now works on callouts.
  - Click an inline equation to edit it in a one-row menu with a live chip.
- **Bookmark and embed redesign** — Bookmarks frame their cover in a leaning browser window with a favicon address pill.
  - Embed empty states draw each provider kind and morph as you type a link.
  - Embeds and the link paste menu show brand marks for covered providers.
- **Media empty and error states** — Empty uploaders show a live preview of the block, and failures now look like the media they replace.
  - Failed video and audio cards offer a file picker to try again.
  - The video settings card shows speed, a speed ruler and a loop switch in one pane.
  - Right-click on page, bookmark, embed, file, image and video blocks opens their block menu.
- **Table alignment picker** — Cell alignment picks from nine positions with a live preview of the cell.
  - Every row and column now has a stable id, so concurrent moves and deletes land on the right column.
- **Right-to-left export** — `blocksToHtml` and `BlokView` take `direction: 'ltr' | 'rtl'` and stamp each block with its own text direction.
- **Server and .NET** — The Blok server and `Blok.Server` gain page-aware exports, cross-page moves and C# ticket minting.
  - `BlokTicket.Create` mints ticket passes in C#.
  - `--collab-journal` adds durable `/edit` receipts for cross-page moves.
  - `--rich-text-fields` lists custom rich-text fields for the standalone host.
- **Tool author levers** — New block tool statics replace per-tool workarounds.
  - `isLayout` and `deletesChildren` describe layout containers.
  - `frameRadius` rounds the selection fill to the block's frame.
  - `prepareInsert` lets a toolbox insert wait for data, and `copyAsLink` makes a copy carry a link.

### Bug Fixes

- **`insertMany` and `insertMarkdown` deleted the rest of the document** — Both replaced the whole shared document with the batch, so every other block vanished on the next load and for every peer.
  - The screen and `save()` still showed the old blocks, so nothing looked wrong until a reload.
- **Undo deleted a block someone else had typed in** — Undoing your own insert removed the block with the other person's sentence inside it, on both screens.
  - Your own characters still go; theirs and the block stay.
- **A peer's edit swallowed the character you had just typed** — A keystroke landing while a peer's change was applied to the same block was dropped on both sides, nested blocks included.
- **Two people filling one table cell lost a block** — Each person's cell block list overwrote the other's, leaving one block orphaned and unreachable.
- **A full save deleted a key the other person had just added** — A key a peer added during the save window, such as an image caption, was removed locally and then on their screen.
- **Two peers opening an empty document lost a whole paragraph** — Both created the first block with the same id, and one person's typing was overwritten.
  - Two peers who open the same empty document at the same moment now get two empty paragraphs.
- **Every collaborative boot added another copy of a table's cells** — Converted legacy cells reached the shared document but the table's references did not, so each boot converted them again.
- **A peer's edit threw your caret to the start of the block** — Any remote update to the block you were typing in rebuilt its content and lost your selection.
- **Tools stayed half-dead after a collaborative boot** — Blocks rendered read-only until the first sync never wired their editing when they turned editable.
  - Checklist ticks were not saved, code Tab and highlighting did nothing, and toggle placeholders and the database title stopped responding.
- **The last edit before `destroy()` never reached `onSave`** — An edit inside the final save window was dropped on teardown, on an i18n repaint and when read-only turned on.
  - `onSave`, `persistence.save`, Vue `update:data` and the Angular outputs can now fire once after `destroy()` or unmount returns.
  - With only synchronous tools, the final `onSave` now runs inside `destroy()`. `onSave` can also fire once as read-only turns on.
  - Angular `[(ngModel)]` still misses the final save when any tool saves asynchronously.
- **Merged table cells lost styling and content** — Merge, split, row and column operations dropped header styling, cell colours and alignment, and load deleted blocks left in covered cells.
- **Merging table cells misbehaved across the menu, reload and undo** — The menu offered Merge instead of Split, block order in a merged cell changed on reload, and undoing a split left a ghost paragraph.
  - Malformed merge data is now repaired the same way in the editor, read-only mode and the view renderers.
- **Pasting into an existing table dropped everything around it** — Only the pasted table was read; Excel, Google Sheets, LibreOffice and Word formatting was also lost.
  - The surrounding content now lands after the table, in order, as one undo step.
- **Pasted text lost its line breaks** — Inline paste glued `<br>` lines together, and `<div>`-per-line HTML from Notion, Word, Gmail, Slack and Google Docs became one run.
- **Copying out of Blok lost bold, block breaks and code lines** — Other apps received plain text for bold, merged blocks into one run, and collapsed code lines.
  - Marker colours are now written as the light preset colour, since Blok's CSS variables cannot resolve elsewhere.
- **Stored marks and plain text were stripped on load** — Toggles lost bold and underline, `sup` and `sub` vanished when that inline tool was off, and media URLs were HTML-escaped.
  - Signed URLs containing `&` broke because they were saved as `&amp;`.
- **Legacy callout titles and table cell lists were lost on load** — A callout's `title` was never read and the first save erased it, and lists inside legacy cells were flattened.
- **Converting text into a callout or a code block lost its lines** — Line breaks and bold were stripped, and literal `<b>` in code turned into real bold.
- **Host data from `blocks.insert` reached the page unsanitized** — `insert`, `insertAt`, `insertMany`, `update` and `insertInsideParent` let handler attributes and `javascript:` links reach the DOM and peers.
- **Markdown export could write a script link** — `href`, image `src` and block URLs were written raw, so `javascript:` and crafted URLs became live links in unsanitized renderers.
- **Undoing moves pulled blocks into a toggle** — Cmd+Shift+Up/Down moved blocks by a stale index, and undo restored a deleted block in the wrong place.
  - A keyboard move is now one undo step.
- **One table gesture took several undos and left phantom cells** — Add-row and add-column drags split into extra steps, and added cells survived undo.
- **Toggles vanished, stuck or became columns when dragged** — A block dropped below a collapsed toggle holding an open one was swallowed and hidden.
- **Text nested under a toggle child escaped the toggle** — Collapsing the toggle left it visible, and inside a callout it rendered outside the box.
  - React, Vue and Angular containers mount these nested lines too.
- **Backspace could not merge a block that starts with bold, italic or a link** — After Enter inside bold, the two halves could never be joined again.
- **An image's "…" menu deleted a different block** — The menu opened for the block holding the caret, so Delete removed that block instead of the image.
- **A submenu stayed open after the pointer left** — Its row stayed highlighted forever, and inline toolbar submenus slid under a fixed host header.
- **An RTL editor laid out left-to-right in production** — The build lowered logical CSS into rules keyed on the page's `lang`, so an RTL editor on an English page broke.
- **RTL editing put controls and keys on the wrong side** — Block controls covered the text, drag-to-nest nested almost every drop, and arrows stuck at block edges.
  - Popovers and submenus now open toward the inline end with mirrored chevrons and keys.
- **`Blok.Server` dropped edits held only in the working copy** — A host-supplied journal or S3 working copy lost them when the journal started.
  - `Blok-Doc-Lineage`, `Blok-Doc-Sequence` and `ETag` are now exposed to browsers for `If-Match` retries.

### Maintenance

- **Yjs 13.6.33 and lib0 0.2.119, deduplicated** — The bundled collaboration runtime moves up a patch and ships a single lib0 copy instead of two.
- **KaTeX 0.18.10** — The bundled math renderer moves from 0.18.5.
- **music-metadata 12** — The bundled audio title and artist reader moves up a major version.
- **Office previews update `docx-preview` and `@aiden0z/pptx-renderer`** — Word previews use 0.4.1 and PowerPoint previews use 1.3.0.
- **`Blok.Server` takes AngleSharp 1.8.3 and Jint 4.16.4** — The NuGet package's HTML parser and JavaScript runtime move up a patch.

## [1.15.2](https://github.com/JackUait/blok/compare/v1.15.1...v1.15.2) (2026-09-17)

### Features

- **A server can tell a Blok document from any other JSON** — `BlokDocuments.LooksLikeADocument` answers from the parse alone, with no engine and no instance.
  - `ValidateAsync` answered the same question only after walking every block, 294 ms on a 2000-block document.
  - It never throws, `null` included, and promises nothing about whether the blocks are readable.
- **Imported HTML keeps an image's width and alignment** — `FromHtmlAsync` now fills the `ImageData` fields it already declared but never wrote.
  - Percentage widths, and float, margin or align alignment, land in the block.
  - A px width is skipped, because the container it was measured against is not in the HTML.

### Bug Fixes

- **Escape out of a cross-block selection lost the selection** — A `selectionchange` still queued from the drag reopened the inline toolbar, so the second Escape closed it again instead of selecting the blocks.
  - Re-selecting the same text, or pressing a formatting shortcut, still brings the toolbar back.
- **The Markdown exporter dropped four constructs without reporting them** — A quote caption, an image's presentation fields, inline colour and highlight, and a table's merges, heading column and cell colours.
  - An image wrote its caption into the `![…]` alt slot, hiding the author's alt text; the slot now carries `data.alt`.
  - Only non-default values are reported, so an ordinary document still reports nothing.
- **HTML import lost media inside single-field containers** — A blockquote, a `<summary>` or a `<figcaption>` swallowed an image with no warning, and a `<caption>` was never read at all.
  - The image now follows as a block of its own, inside the toggle for a summary.
  - A table caption leads the table as a paragraph, reported as the downgrade it is.
- **An image inside a code block vanished on import** — `<pre>` built its text from text nodes only, so the image left no block and no warning.
- **Legacy CMS bullets became one list per item** — `@bloklabs/core/preprocess` read the newline between two block elements as a break in the bullet run.
- **The version-override extension could leave a page unarmed** — Every status poll re-registered both content scripts, and a re-registration during the arming reload lost the payload.
  - The badge showed ON while the page still ran its own Blok.

### Maintenance

- **`Blok.Server` stops flowing BouncyCastle's compile assets** — No public member takes or returns a BouncyCastle type, so no host needs it to compile.
  - A host that compiled against a BouncyCastle type through this package must now reference it directly.
  - macOS still loads it at runtime, because `SslStream` there drops `X509ChainPolicy.DisableCertificateDownloads`.

## [1.15.1](https://github.com/JackUait/blok/compare/v1.15.0...v1.15.1) (2026-09-16)

### Bug Fixes

- **HTML import lost an image wrapped in an inline element** — A Google Docs export wraps every image in a sized `span`, and the sanitizer dropped it with no warning.
  - Across eight legacy fixtures, 116 of 116 images now import, up from 93.
  - An image a list item carries in its text survives too.
  - An `<a href>` around an image is reported as degraded, because the image block has no link field.
- **An empty list item failed the whole import** — `<ul><li></li></ul>` threw, and a .NET caller saw "This is not a usable Blok document" blaming the input.
  - An item holding only a nested list, a `<br>`, whitespace or a linked image failed the same way.
- **An element dropped from inside a paragraph was never reported** — An `<iframe>`, `<video>`, `<form>` or unknown tag inside a `<p>` vanished in silence.
  - The same tag between two paragraphs already warned.
  - Block content inside a heading now converts through its own handler.
- **Sibling-nested lists and heading images were dropped** — `<ol><li>A</li><ol>…</ol></ol>`, the shape Word and old CMSes emit, lost every item of the inner list.
  - Those items import one depth level in, where a browser renders them.
  - `<h2>Title<img></h2>` keeps the image, now split into a block of its own.

## [1.15.0](https://github.com/JackUait/blok/compare/v1.14.0...v1.15.0) (2026-09-16)

### Breaking Changes

- **`IBlokDocumentConverter` gains three methods** — Anyone implementing the interface must add `FromHtmlAsync`, `ValidateAsync` and `ToPlainTextWithReportAsync`.
  - Callers are unaffected. In practice this touches a test double.
  - There are no default implementations, because the only possible defaults would be silently wrong.
- **A server timeout under 100 ms or an allocation budget under 8 MiB is rejected** — `Create` and `AddBlokDocuments` throw `ArgumentOutOfRangeException` at the call.
  - Both floors sit below the measured failure points, so no value that worked now fails.
  - A host catching `InvalidOperationException` around construction no longer catches it.

### Features

- **HTML converts into blocks** — `FromHtmlAsync` gives `ToHtmlAsync` an inverse, so a host importing legacy content needs no parser of its own.
  - Covers headings, lists with depth and start, tables with colspan and rowspan, images, `details` as a toggle, code with its language, and inline marks.
  - What it cannot represent is reported as a warning rather than dropped quietly, and the text always survives.
- **A server can say what a document is without converting it** — `ValidateAsync` answers yes or no, and `ToPlainTextWithReportAsync` reports what the reader did not recognise.
  - A non-document is settled from the JSON in .NET, so no engine is spent on it.
  - `ToPlainTextAsync` is untouched, since `''` stays the right answer for a preview caller.
- **The legacy CMS HTML cleaner ships as `@bloklabs/core/preprocess`** — Standard DOM throughout, in both the string and the in-place form.
- **Three reachable-only-by-copying surfaces are published** — `matchEmbedService` and `buildEmbedUrl` from `./tools`, `USE_BLOK_CONFIG_KEYS` from the React adapter, and the four block mutation-type constants.
  - A stored link now migrates to exactly what a live paste produces.
  - The mutation-type constants had no runtime binding, so importing one type-checked and then resolved to `undefined`.

### Bug Fixes

- **A table put every cell's blocks into the first cell when the editor booted detached** — Every framework adapter mounts on a detached holder, where the anti-stealing veto went silent.
  - Users saw one cell holding every value and the rest empty, on every reload.
  - A container now claims a holder that descends from it, not only one that is connected.
- **A pasted table cell carried an invisible background** — Word, Google Docs and legacy CMS HTML stamp the page background onto every `td`.
  - Near-white mapped to the grey preset, and white or transparent persisted into saved data.
  - A genuine light grey still maps to the preset.
- **The view renderer lost children declared only by `content[]`** — A toggle's child rendered as a sibling in HTML, Markdown and plain text alike.
  - A `content[]` entry naming a block the document does not carry is now reported as a dropped construct.
  - Markdown import reports a URL it refuses instead of silently losing the image or the link target.
- **A paragraph holding only an image was deleted as an empty spacer** — The legacy importer and the paste pipeline share one emptiness predicate now.
  - `<p>&nbsp;</p>` from Word or Summernote no longer arrives as a blank block.
- **Reduced motion did not reach navigation scrolling** — `scrollToBlock`, the boot-time deep-link scroll and keyboard block navigation now skip the glide.

### Maintenance

- **A flaky CI attempt no longer strands a release tag** — The mirror gate polls until CI is green or the hour is up.
  - v1.14.0 never reached the mirror, because the gate exited on the first terminal conclusion.

## [1.14.0](https://github.com/JackUait/blok/compare/v1.13.0...v1.14.0) (2026-09-16)

### Breaking Changes

- **`collaboration:status` reports participants, not peers** — One entry per person instead of one per connection, and the editor draws no presence stack.
  - Each participant carries `lastActiveAt`, `clientIds` and the verified `userId`. `clientIds[0]` is the old `clientId`.
  - `CollaborationPeer` is removed. `user.name`, `user.color` and `blockId` carry over unchanged.
  - `[data-blok-presence-stack]`, `[data-blok-presence-avatar]` and `[data-blok-presence-overflow]` are gone. Draw your own stack from `participants`.
- **Offline collaboration requires `collaboration.offlineScope`** — The local copy belongs to a person now, not to the browser.
  - Pass a stable, opaque id for the signed-in account, such as `offlineScope: currentUser.id`.
  - Never pass anything that rotates. A ticket or a session id mints a new partition on every refresh.
  - `collaboration: { doc, offline: true }` without a scope rejects the editor's ready promise.
- **A host `onSave` no longer replaces the `persistence` save queue** — The two compose, so an endpoint configured under `persistence` is finally called.
  - Vue's `v-model:data` and Angular's `[formControl]` synthesize an `onSave`, so those adapters reached no endpoint at all before.
  - `api.handlers.set()` no longer overwrites the queue, which used to kill autosave for the rest of the session.
- **19 duplicate icon exports are gone from `@bloklabs/core/icons`** — Every icon is one drawing on a 20-unit canvas with a 1.25 stroke.
  - Import the survivor: `IconMoveUp` to `IconArrowUp`, `IconZoomIn` to `IconPlus`, `IconCloseThick` to `IconCross`, `IconLinkCopy` to `IconLink`.
  - The image-only aliases (`IconCropImage`, `IconCaptionImage`, `IconImageAlignLeft` and the rest) drop the `Image` suffix.
  - Survivors are 20x20 intrinsic where several removed icons were 14x14, so size them in CSS rather than relying on the intrinsic box.
- **Asset deletion is paired with the uploader that stored the asset** — A tool-level uploader's assets are no longer deleted through the editor-level one.
  - Add `delete(url, ctx)` to `tools.<image|audio|video|file>.config.uploader`, now typed, or its assets are never swept.
  - The `server` shorthand and the file tool's `endpoints` shorthand are unaffected.
- **A block's `lastEditedBy` needs `config.user.id`** — An edit made while `config.user` is unset now removes the previous author instead of leaving it.
  - Under collaboration, `config.user.id` is published to the room whenever `collaboration.user.name` is set.
  - Pass an opaque per-document token if an internal account key must not travel to peers.
  - A name a peer publishes about itself is unauthenticated, so it fills in only where `resolveUser` had nothing.
- **Server conversions throw `BlokDocumentConversionException`** — The JavaScript engine's own exception types no longer leave any `IBlokDocumentConverter` method.
  - Catch it and branch on its `Reason`. `OperationCanceledException` is unchanged.
  - `ToPlainTextAsync` takes `includeHiddenText` before the token, so a positional caller must name the token.
  - The allocation budget is 512 MiB and configurable, where 64 MiB failed on a 700 KB article.
- **Readers see the text a media block carries but does not show** — `blocksToPlainText` takes `includeHiddenText`, off by default.
  - An image's alt text, a media url, an embed source and a bookmark description can now reach a search index.
  - A quote's legacy `caption` is read by both readers unconditionally, so `extractTexts` yields one more string for such a document.
  - Re-extract before injecting, or the count check fails.
- **`markdownToBlocks` imports a standalone image as an `image` block** — It returned a paragraph carrying a raw `<img>` string.
  - Reference-style links and images resolve against their definitions instead of importing as nothing.
  - A legacy `toggleList` or `columns` reports `action: 'degraded'` where it wrongly said `'dropped'`, so match on `action`, not on the detail string.

### Features

- **Emoji from the keyboard** — Typing `:` opens a picker inline, ranked by shortcode and then by keyword.
  - A closing colon commits an exact shortcode, and the insert is one undo step.
  - `inlineEmoji: false` turns the trigger off. The callout tool's icon picker uses the same component.
  - The picker has category icons, a tone switch, search, grid navigation and section jumps.
- **Collaboration says who is here and when they were last active** — `participants` replaces `peers`, with a verified identity per person.
  - The room broadcasts verified identities, and each peer publishes an activity stamp about once a minute.
  - A block's settings menu names whoever actually edited it last.
  - Peers without a name draw as anonymous space silhouettes rather than a question mark.
- **The convert menu groups headings into families** — A tab strip replaces one long list, with number strips for the levels.
  - Menu items outside the selected family stay hidden until you pick their tab.
  - The heading level is exposed on the menu item, so a host building its own menu can read it.
- **The block menus are laid out as one system** — The inline toolbar is a single row, and the block menus are tiled with section separators.
  - Inline tools sit in a canonical order, whichever way they were registered.
  - The colour picker is split into Text and Background tabs.
- **A host can watch collaboration activity from the server** — `Blok.Server` hands room activity to an observer you register.
  - HTTP edits and resets are journalled, so an edit that cannot be proven fails closed.
  - A member's presence is withdrawn when its tab leaves without saying goodbye.
- **The API reference reads in Russian** — Every reference page is translated, not just the landing pages.

### Bug Fixes

- **Autosave lost edits, wedged, and deleted live assets** — Six defects in the save queue and the orphan sweep, each with a regression test written first.
  - The sweep deleted assets the live document still referenced, because an upload resolves before the payload naming it arrives.
  - A destroyed editor kept saving, deleting and reporting errors into an unmounted host.
  - `onError` never fired while the user kept typing, so a dead endpoint produced 75 rejections and no report.
- **A reload lost block positions, table text and undo under collaboration** — The document is a projection of the shared state now, not a save receipt.
  - A prune-only flush is treated as normalisation rather than as an edit, so it no longer races a peer's write.
  - A stale-lineage sweep is no longer reported to the host as a server rejection.
- **The Markdown exporter destroyed what it exported** — Conversion mutated the blocks it was handed.
  - Currency amounts no longer parse as maths, and a dropped footnote is reported rather than silently lost.
- **Focus rings appeared on mouse gestures** — The keyboard-only gate did not reach, and where it did it stranded keyboard users.
  - The popover's focus cursor is drawn only for keyboard navigation.
  - A tabbable inside a hidden ancestor is skipped.
- **A submenu closed while the keyboard was inside it** — The pointer grace period now stands down for a submenu the keyboard owns.
- **The toolbar's left-edge shield killed the plus button** — The shield swallowed the click it was meant to protect.
  - The inline toolbar anchors to the selected text, keeps itself up for an unchanged selection, and no longer flickers on click.
- **A stored callout with no body rendered empty** — The body paragraph is seeded on load, and the emoji trigger is rewired when read-only is turned off.
- **Legacy documents read wrong in the view renderer** — Containment resolves from a container's `content[]`, and a legacy embed's URL is read.
  - A table child that no cell references is indexed rather than dropped.

### Maintenance

- **Mutation testing runs against the whole source tree** — A ratchet now fails the build, measured against a baseline built in batches.
  - A run is scoped by who imports a file rather than by what the file is named, and a reported mutant can be applied to its source by hand.
  - A sweep survives SIGKILL, reaps the workers a timeout leaves behind, and refuses to apply a mutant to a file that has drifted.
- **`blok-sync.v2` drains live** — Writes are envelope-only, acknowledged by exact id, and quarantined on rejection.
  - Checkpoints publish on a committed-operation threshold, and a failed quarantine no longer loops the drain forever.
  - The v1 client is still what a browser negotiates. Do not build on the v2 frames yet.
- **A release refuses to cut a tag whose workflows lack their secrets** — The mirror gate and the delivery check are real checks now, not placeholders.
- **Icons have a written house spec** — `src/components/icons/README.md` records the canvas, the stroke and the shared frames, pinned by relationship tests.
  - The playground gallery previews every icon at 16, 20 and 24 px.

## [1.13.0](https://github.com/JackUait/blok/compare/v1.12.0...v1.13.0) (2026-09-03)

### Features

- **Live collaboration** — Real-time multiplayer editing, turned on with `collaboration: { doc }`.
  - Editors on the same `doc` see each other's edits, carets and avatars, named by `collaboration.user`.
  - `offline: true` survives a reload by writing document content to browser storage.
  - Every tool must support read-only, because a collaboration editor boots read-only.
- **`persistence`, `server` and `ticket`** — The document wiring that used to be yours to write.
  - `persistence: { load, save }` loads on mount and saves as the document changes, against your endpoint.
  - Saves are queued, never parallel, and only the newest pending document is sent.
  - `server` fills in the uploader and preview endpoints. `ticket` names the endpoint minting an access pass.
- **Documents convert outside the browser** — `Blok.Server` runs the editor's own serializer in-process.
  - `AddBlokDocuments()` registers it, and `AddBlokServer` already includes it.
  - `IBlokDocumentConverter` gives Markdown, HTML and plain text out, and Markdown in.
  - Markdown cannot express every block, so both directions report what changed.
- **Translate a document without handing a model its JSON** — `extractTexts` and `injectTexts` move the prose past a model.
  - The model never sees the structure, so it cannot drop ids or reorder blocks.
  - URLs, file names and code blocks are left out of the list.
  - A list whose length does not match the document throws rather than misplacing a translation.
- **Markdown out of a saved document** — `blocksToMarkdown` is the synchronous, DOM-free twin of `markdownToBlocks`.
  - Headings become `#`, lists `-` or `1.`, and tables GFM pipe grids.
  - `blocksToMarkdownWithReport` also names every construct dropped or emitted lossily.
  - Markup written into Markdown comes back as literal text, since Blok has no raw-HTML block.
- **A heading keeps the anchor its links point at** — `HeaderData.anchor` renders as the heading's `id`.
  - It is captured from a pasted heading's own `id`, so in-document links survive a paste and a save.
  - `restoreHeadingAnchors` repairs documents already imported without it.
  - That pass reports every fragment it refused as `no-match` or `ambiguous`, rather than guessing.
- **An uploader can delete what it stored** — `delete?(url, ctx)` is a third optional method on `BlokUploader`.
  - Blok sweeps the assets this session uploaded and then stopped using.
  - With the method absent nothing is ever deleted, which is what happened until now.
  - `UploaderConfig.headers` may now be a function, so a short-lived pass is minted per request.
- **Change a live document from outside the browser** — `POST /sync/{doc}/edit` and `/reset` work over HTTP.
  - An edit inserts, updates or removes blocks, all-or-nothing, and reaches every open tab.
  - A reset reloads the document from your endpoint and tells every tab to pick it up.
  - Both require a pass with `write: true` naming that document.

### Bug Fixes

- **Pasted HTML ran before anything sanitized it** — A pasted `<img src=x onerror=…>` executed before `clean()` saw it.
  - Clipboard HTML was parsed into an element owned by the live document, which still loads resources.
  - Untrusted parses now use a document with no browsing context.
  - The URL scheme check moved inside `clean()`, so a pasted `javascript:` link is no longer clickable.
- **A long article could not be converted at all** — An article that died on the server's engine now converts in milliseconds.
  - Both serializers reallocated the whole accumulated document for every block.
  - `blocksToHtml` also sent every inline field through a sanitizer that parsed twice.
  - Measured on the real engine: 600 KB went from failing outright to 7 ms.
- **A legacy document's nested content read as empty** — Plain text, Markdown and HTML all dropped a legacy block's children.
  - Documents written before nesting moved to `parent` and `content` keep their children inside `data`.
  - Those shapes are now expanded once, in the document model, so every reader sees them.
  - One unreadable block is skipped and reported, rather than costing the caller the whole article.
- **Markdown export lost the fence language and the nesting** — Code fences exported unlabelled, and Tab-nested paragraphs exported as code.
  - Four leading spaces after a blank line is an indented code block, so that indent survives only inside a list item.
  - A container rendered only its direct children, so a list inside a toggle lost every level below the first.
  - Lossy conversions now report what changed, instead of reading as "nothing was lost".
- **The caret did not survive a read-only round trip** — Entering read-only remembers where the caret stood, and leaving it puts it back.
  - It holds on both the in-place toggle and the save, clear and render path.
  - The restore declines when the user focused something else, or when the block is gone.
  - A collaboration status blip that changes nothing no longer kills a live caret.
- **A link to somewhere on the same page opened a new tab** — A bare `#fragment` reopened the whole document instead of moving inside it.
  - So did the absolute URL that "Copy link to block" hands out.
  - A fragment now scrolls, an identical URL does nothing, and a query-only difference navigates in place.
  - Following a link is reading, so the handler no longer unbinds in read-only.

### Maintenance

- **The server runs its own Yjs engine** — Nothing it ships carries native code any more.
  - YDotNet and the native build matrix are replaced by a managed C# implementation.
  - Each wave was verified against a shared Yjs oracle rather than against itself.
  - A service account with no home directory now needs no configuration.
- **`blok-sync.v2` is on the wire, and deliberately not spoken yet** — The service negotiates it, and the client still offers only v1.
  - The operation, acknowledgement and rejection codecs exist on both sides against pinned fixtures.
  - An operation id is settled and journalled before anyone can see the write.
  - Do not build on the v2 frames until the client negotiates them.
- **The documentation site was one step from being indexed as its error state** — A crawl recorded the homepage's only `<h1>` as "Application Error".
  - A component drew with `Math.random()` during render, so React 19 discarded the server HTML.
  - Docs had also not deployed for three days, blocked by a script demanding impossible release assets.
  - A post-deploy smoke test now asserts what the host actually serves.
- **`yarn serve` starts the collaboration backend** — The dev playground boots the sync service beside it.
  - Multiplayer is exercised locally by default.
  - Pass `--no-server` to run the playground alone.
- **Gates and dependencies** — The .NET solution keeps three test layers plus conformance and package smoke tests.
  - CI requires 80% line and branch coverage on merged production code.
  - It audits NuGet packages, scans for secrets, scans the built image, and analyzes C# with CodeQL.
  - Mutation testing runs on the diff alone, carrying surviving mutants between commits.

## [1.12.0](https://github.com/JackUait/blok/compare/v1.11.0...v1.12.0) (2026-08-26)

### Features

- **`@bloklabs/server` is one C# implementation now, in two forms** — The Go service that shipped in 1.11.0 is ASP.NET Core.
  - `Blok.Server.AspNetCore` runs the same handlers inside an app you already have, with no second process.
  - `npx @bloklabs/server` and `ghcr.io/jackuait/blok-server` still deliver the standalone host.
  - Routes, flags and every response wire are unchanged, pinned by a 58-case conformance suite.
- **Answers pasted from ChatGPT and Gemini keep their structure** — A pasted formula used to arrive as roughly 870 layout spans.
  - Math is replaced by the `<span data-latex>` the equation tool already whitelists.
  - A code block collapses to one `<pre><code>`, and its language rides as `data-blok-code-language`.
  - There is deliberately no Claude branch: its share pages sit behind a bot check.

### Bug Fixes

- **Markdown copied out of an AI answer lost half its structure** — A code fence nested under a list item vanished without trace.
  - Nested content is emitted as sibling blocks, and later items carry `start` so markers do not restart at 1.
  - Fence languages are normalized through one module that knows the aliases models emit.
  - Bold, inline code and strikethrough inside a list item now survive a save.

### Maintenance

- **The Go implementation is gone, and the tag ships the C# one** — It was removed only after the dual-target conformance gate passed unwaived.
  - The tag workflow packs both NuGet packages and proves them from an isolated feed.
  - It smoke-tests the archive and the container image before publishing anything.
  - The NuGet credential is minted over OIDC immediately before the push.
- **Two gates that only CI could see** — The `dotnet format` check was red on `main` from the day it landed.
  - The repository carried no `.editorconfig`, so the tool fell back to four-space indentation.
  - That produced 12689 whitespace complaints, and every step after it never ran.
  - The .NET tree now carries its own config, so a laptop and a runner agree.

## [1.11.0](https://github.com/JackUait/blok/compare/v1.10.1...v1.11.0) (2026-08-23)

### Features

- **`@bloklabs/presets`** — Ready-made uploaders, so `config.uploader` is no longer something every project writes.
  - `supabaseStorage`, `presignedStorage`, `cloudinaryStorage`, `fetchStorage` and `indexedDBStorage`.
  - Zero runtime dependencies: a vendor client is passed in, never imported, so your own auth session applies.
  - `BlokUploader`, `UploadContext` and `UploadedAsset` are now exported from `@bloklabs/core`.
- **`@bloklabs/server`** — A sidecar handling file uploads and link previews, so you write no backend for either.
  - `POST /upload`, `POST /upload-by-url` and `GET /unfurl`, run through npx or the container image.
  - Uploaded bytes land in a local directory or any S3-compatible bucket.
  - Access modes `none`, `proxy` and `ticket` are enforced by startup interlocks rather than warnings.
- **Cross-block text selection** — Dragging across blocks selects the characters under the pointer, not whole blocks.
  - Copy, cut, typing, Enter, paste and the mark engine all split the range per editing host.
  - It works in Firefox, which Notion's own implementation does not.
  - Escape promotes the text selection to a selection of the same blocks.
- **Block controls on either side** — `config.toolbarPosition: 'left' | 'right'` moves the plus button and drag handle.
  - It is live through `toolbar.setPosition()`, and the reserved gutter width moves with it.
  - Logical tokens throughout, so RTL mirrors for free.
  - Before this, the only lever was hiding the controls entirely with `hideToolbar`.
- **Dev override seam** — Every `@bloklabs/core` entry consults `globalThis.__BLOK_DEV_OVERRIDE__` before its bundled implementation.
  - It is a passive, in-realm read: nothing is fetched, evaluated or resolved from a URL.
  - The editor root carries `data-blok-version`, so what is running is inspectable.
  - To drop the branch from your bundle, alias the newly exported `./dist/*` subpath.

### Bug Fixes

- **`onChange` fired late, or not at all** — Sustained typing produced zero calls until the user paused.
  - Every mutation restarted the 400 ms window, which now opens on the first change and never extends.
  - `onChange` leads the window on the next microtask, and the rest coalesces into one trailing call.
  - `onSave` keeps the trailing edge only, since serializing the document is too expensive to front-run.
- **Selection beside a nested block** — A lasso drawn beside a nested table selected the whole toggle section.
  - Selection now resolves which block owns a row through the same rule the toolbar uses.
  - A fast drag no longer drops every row above the first throttled mousemove.
  - One keystroke inside a nested block no longer runs the pipeline once per ancestor.
- **Empty-block placeholders displaced the caret** — An empty paragraph painted its caret 315 px to the right.
  - A placeholder in normal flow consumes real inline advance at the start of the line box.
  - Placeholders now paint their text while claiming zero advance.
  - Media captions stay in normal flow, since a zero-width box would spill a centred caption sideways.
- **A bookmark that could not be previewed** — It showed an error after the paste, and an ordinary card after a reload.
  - The error state never reached saved data.
  - A failed preview now degrades to a plain link on both paths.
  - Roughly 30% of sites publish no preview data, so this is the ordinary case rather than a fault.
- **Audio player card** — Descenders in the title and artist lines were sliced flat.
  - `text-overflow: ellipsis` forces `overflow: hidden`, which clips at the padding box.
  - At a line height of exactly 1, that box is shorter than the font's content area.
  - Both lines now use the line-height token the file-name row already carries.

### Maintenance

- **Release and CI wiring** — Nothing here iterates workspaces, so a package missing from a list drops out silently.
  - Both new packages are registered across all seven lists, from version lockstep to the publish gate.
  - The server's binaries and image ship from a tag-triggered workflow, not from a maintainer's laptop.
  - A compiler-API law fingerprints every type `@bloklabs/presets` hand-copies into its declaration.
- **Docs** — New `/presets` and `/server` pages, linked from the navigation and localized in both languages.
  - `/server` leads with the path that runs no service at all, and states its limits on the page.
  - A new page documents the dev override seam, its threat model and its opt-out.
  - `SECURITY.md` commits to acknowledging a report within five business days.

## [1.10.1](https://github.com/JackUait/blok/compare/v1.10.0...v1.10.1) (2026-08-20)

### Features

- **Toggle heading adoption** — "Turn into → Toggle heading" now adopts the heading's section, matching Notion.
  - Every sibling up to the next heading of equal or higher rank becomes a child of the new toggle.
  - A heading inside a column adopts only within that column.
  - The adoption runs inside a move transaction, so undo restores the section.
- **Toggle disclosure arrows** — The arrows now read as clickable.
  - The hover pill used to appear only once the pointer was already inside the 28 px square.
  - The chevron scales with its title's font size, so heading arrows grow with their level.
  - A localized Expand or Collapse tooltip is read from the state-synced `aria-label`.

### Bug Fixes

- **Nested block menus** — A block inside a toggle could never show its own menu.
  - A nested table's menu also jumped away the moment the pointer crossed onto the cell padding.
  - Hover and touch now share one resolver where the deepest block under the pointer owns the toolbar.
  - Hover detection stands down entirely over the toolbar.
- **Accessible names for icon-only controls** — The entire inline toolbar was nameless to a screen reader.
  - A hint wired via `aria-describedby` describes a control but never names it.
  - An icon-only popover item now takes its name from its hint title, which repairs every one of them.
  - Colour swatches, captions and the embed iframe are named too, with no new i18n keys.
- **List and popover semantics** — Every list item in the editor was an orphan.
  - Items declared `role="listitem"` but nothing declared the list, so the wrapper now carries `role="list"`.
  - Toolbox section headers were separators inside a listbox, and are now presentational.
  - A popover is stamped as a menu only when it actually has menu items.
- **Table and database semantics** — Add-row, add-column and the row and column grips were pointer-only.
  - They are now named, focusable buttons with keyboard activation.
  - Heading cells expose `columnheader` and `rowheader`, matching the `<th>` the view renderer emits.
  - The header toggle is a real `role="switch"`, and database view tabs are a real tablist.
- **Escape no longer strands focus** — Escape pressed inside the toolbar left focus on `<body>`.
  - The document handler stopped propagation in the capture phase, so the caret could never be restored.
  - It now stands down for targets inside the toolbar.
  - Modal dialogs return focus to the element that opened them, which fixes focus loss on WebKit.
- **Contrast** — The grey text token cleared AA by 0.05 on white, so it failed on every tinted surface.
  - It is darkened, along with links and embed text, and inline code becomes its own token.
  - The Prism dark palette was dead: every rule was gated on a class nothing in Blok sets.
  - Database column pills move onto a dedicated on-pill colour.

### Maintenance

- **Accessibility suite** — Two copy-pasted axe scans became a layered suite on Chromium, Firefox and WebKit.
  - It scans all 20 block tools in edit and read-only, plus the editor chrome.
  - No rule is waived, and every scan is preceded by a visibility assertion.
  - Two defects stay pinned with reasons, including the inline toolbar stranding focus.

## [1.10.0](https://github.com/JackUait/blok/compare/v1.9.0...v1.10.0) (2026-08-07)

### Features

- **Framework adapters** — `useBlocks` takes `{ within: blockId }`, so a container re-renders only for its own subtree.
  - Unscoped, a page of N containers turned one keystroke into N re-renders.
  - `childContentAttributes` applies per-child decoration on each child's content wrapper.
  - `toolbarAnchorRef` and `ctx.setToolbarAnchor` answer `getToolbarAnchorElement` from inside the component tree.
- **View** — `renderLatex` and `createLatexRenderer` are exported from `@bloklabs/core/view`.
  - The KaTeX chunk was already bundled, but hosts were told to add `katex` themselves.
  - Both apply the options Blok trusts for untrusted input, including `trust: false`.
  - `createLatexRenderer()` awaits the load once and hands back a synchronous renderer.

### Bug Fixes

- **`insertChild({ caret })`** — The caret was permanently lost for a portal-rendered child.
  - A React, Vue or Angular child returns an empty host and commits its editable a frame later.
  - The block was not yet focusable, so the caret helper cleared the selection instead.
  - Placement now re-applies once the child's holder produces an input, one-shot.

### Maintenance

- **Adapter parity** — The per-child decoration pass was triplicated across the adapters and is now one implementation.
  - Three architecture laws pin the new surface.
  - The view entry gained an export-to-declaration drift check.

## [1.9.0](https://github.com/JackUait/blok/compare/v1.8.0...v1.9.0) (2026-08-06)

### Features

- **Container tools** — Five things a container block used to hand-roll are now declared. `static childTools = { allow?, deny? }` lets any container state which tools may be its direct children, enforced by core on insert (a disallowed tool is demoted to `allow[0]`, so Enter always produces a block), on a cross-boundary move (refused) and in the toolbox (hidden) — the selective, insert-aware counterpart to `ownsChildren`, and the generic form of the Table-only `restrictedTools`. `data-blok-keyboard-owner` marks a subtree whose keyboard belongs to the tool: block-level and editor-level keydown/input handling stand down inside it, tag-agnostically, replacing per-key `stopPropagation` handlers. `BlockAPI.insertChild` gained an `options` argument with the same vocabulary as the adapters' `useBlocks` insert (focus, caret, id, tunes, replace), threaded through `insertInsideParent`.
- **Inline tools** — `InlineToolConstructable.hydrate(root)` is a declared contract, called by `Block` after render, after an in-place `setData` and after `onPaste`. Whatever a hook writes is marked `data-blok-mutation-free`, so re-rendering derived markup is not an edit.
- **View** — `blocksToHtml` and `<BlokView>` accept `inlineRenderers`: tag-keyed, post-sanitize, output inserted verbatim — the inline counterpart of `renderers`. A DOM-free render can plug in `katex.renderToString` or a mention chip without Blok shipping either.
- **Block tree** — `{ blocks: [...] }` is now a spec node (`BlockRunSpec`), valid at the root or as a child of a tree node. A migration holding an already-flat saved document can splice it verbatim: ids are kept, only un-parented blocks are re-parented onto the enclosing node, and only those join its `content`. Passing a pre-flat block as a tree node throws instead of silently dropping its parent/content links.

### Bug Fixes

- **Inline equations** — A KaTeX span's markup is derived from `data-latex`, and the sanitizer dropped its tags while keeping their text, so `E=mc^2` was persisted as `E=mc2E=mc^2E=mc2`. What was supposed to hide that — re-rendering on load — never ran: `EquationInlineTool.hydrate()` had zero call sites repo-wide, so equations went inert on every reload, in the editor and not just in the view. The sanitizer rule now rewrites an equation span's content back to its source on both the DOM and the parse5 pipeline, so new saves are clean and a load heals documents that already carry residue. `htmlTextContent` reads a mark's source, so previews, outline and search stop reading rendered fragments.
- **`onChange` arming** — The documented "handler presence arms the change pipeline" contract was false: core defaulted `onChange` to a no-op unconditionally, so the gate could never disarm and all three adapters' careful handler-presence omission was pointless. Hosts were passing dummy handlers to arm a pipeline that was already armed — and an `onSave` one also forces a full serialization per change batch. The injection is gone, so the contract holds as written.
- **Published types** — `types/data-attributes.d.ts` was hand-transcribed and had drifted: 17 attributes missing (including `nestedBlocks`, the container slot every nesting tool's stylesheet targets) and one phantom key the runtime never had. It is now generated from source and any drift fails an architecture test. The React `BlokViewProps` was also missing `classes`.

### Maintenance

- **Dependencies** — postcss, brace-expansion, fast-uri, ip-address and undici bumped across the root and docs workspaces.

## [1.8.0](https://github.com/JackUait/blok/compare/v1.7.0...v1.8.0) (2026-08-06)

### Features

- **Superscript / subscript** — A new inline tool takes the tenth slot in the inline toolbar, bound to ⌘/Ctrl+Period and ⌘/Ctrl+Comma. The two modes are mutually exclusive, so applying one clears the other. Shipped with glyphs drawn into the shared inline-toolbar type system, translations in all 69 locales, and docs.
- **Toolbox** — Slash-menu entries are grouped under labeled sections, so a long tool list is scannable instead of a flat run of items. Each entry declares its own section.
- **Tool contract** — Blocks carry creation provenance (`user`/`load`/`api`/`paste`/`convert`/`replay`/`probe`), so a container can tell an author's gesture apart from a document load, a refetch or an undo replay. Enter's container-escape became a per-tool declaration instead of a hardcoded list of Blok's own tool names, so a custom container keeps Enter inside itself without an editor-global `onEnter` hook. `insertInsideParent` and `BlockAPI.insertChild` take an optional tool name, making an appended typed child one atomic operation and one undo entry.
- **Framework adapters** — The React, Vue and Angular block spec gained a general statics passthrough (toolbar anchor, `ownsChildren`, `conversionConfig`, the new Enter policy), an api handle, child-tree reactivity, per-child decoration, and an `onMounted` signal backed by a `block:childrenMounted` event. Handler presence is runtime-settable through `api.handlers.set()`, so passing `onEnter` at all no longer permanently decides Enter's semantics.
- **Editor** — A new opt-in `captureClicksBelowEditor` places the caret in the last block when the host clicks empty space below the editor. Off by default; registered as a config key in the React and Vue adapters too.
- **Link** — The link field sizes itself to its content, capped at the previous fixed width, and its create, error and edit states were polished.

### Bug Fixes

- **Nesting** — `setBlockParent` no longer lets a container on the block's own ancestor or descendant chain veto a reparent; an enclosing container claiming a holder used to leave model and DOM permanently divergent (Enter inside a callout nested in another container), and a descendant doing the same nested every appended child inside its predecessor. `mountChildBlocks` now reclaims a holder stranded in any ancestor container, re-mounts it at its model position rather than last, and preserves the caret across the adoption. Depth indentation moved from an inline margin with a hardcoded exemption list to a depth multiplier resolved through `--blok-block-indent-step`, so a container tool declines the indent with ordinary CSS and no `!important`.
- **Block API** — Every handed-out `BlockAPI` is live, so `getChildren()` can no longer answer `[]` for a populated container and `setParent`/`insertChild`/`moveChild` can no longer silently no-op. `api.blocks.update()` prefers a tool's in-place `setData` when there are no tunes to apply, so it stops composing a replacement block that destroyed the previous one's portal and left the holder permanently empty.
- **Inline toolbar** — `destroy()` threw and aborted `blok.destroy()`, leaking listeners in every module torn down after it: `hide()` emits `Closed` synchronously, the handler then ran `close()`, which nulled the popover mid-teardown. The reference is now detached before hiding.
- **Popover** — Control-less HTML items (the new toolbox section headers) are no longer keyboard focus stops, so a `role="presentation"` header can't steal initial focus, shift every Arrow/Tab, or be pointed at by `aria-activedescendant`. Sibling active states refresh after an item is activated, and clicking the item that opened a popover now does nothing instead of reopening it.
- **List** — Tab/Shift+Tab moved the model but not the render: both handlers wrote depth into the tool's live data before calling `api.blocks.update`, whose in-place diff then saw no change, so `save()` and the DOM silently disagreed.
- **Events and data** — Keydown from a native form control a tool renders is no longer claimed by the editor. The toolbox merge and the `save()` extraction stop mutating tool-owned objects, so a toolbox entry carrying data no longer throws on a frozen `save()` result. A load is not an edit: a block arriving without a timestamp is no longer stamped at construction, so a save round-trip equals the document it came from.
- **Adapters** — The portal registries reject a teardown from a superseded instance, so a same-id re-register survives a late destroy; Vue additionally defined one wrapper component per tool *type*, so a re-register patched the superseded instance and rendered stale data — the wrapper is now per block instance. A React element toolbox icon serializes instead of rendering as `[object Object]`, and the imperative handle keeps the controlled baseline in sync so restoring a draft after `clear()` is no longer swallowed as an echo.
- **Styles** — The icon stroke is scoped to Blok's own icon markup instead of every path in the subtree. The column floor moved to `--blok-column-min-width` in CSS, and the static-gutter attribute plus the block-padding tokens are now declared.

### Maintenance

- **Build** — `scripts/build-angular.mjs` derived its adapters contract from a hand-copied list that silently drifted whenever a staged module gained an import; it now derives it from `src/adapters.ts`, and the staging law test walks the same graph so drift fails at test time instead of build time.
- **Tests** — 23 red e2e tests were root-caused rather than weakened: three were real product bugs (fixed above) and four were stale specs asserting behaviour that later commits deliberately changed. A leaked 600ms language-detection debounce in the code-tool unit tests was also cancelled, removing a load-dependent flake.

## [1.7.0](https://github.com/JackUait/blok/compare/v1.6.2...v1.7.0) (2026-08-04)

### Features

- **Embed** — A stored generic embed the host hasn't allowed to be framed now renders as a clickable link card instead of the inert "No embed link" state, so the URL stays visible in both read and edit views and can never be silently lost. A new `linkPaste.allowedEmbedOrigins` hostname/wildcard trust list gives hosts fine-grained control as a middle ground before the all-or-nothing `allowGenericEmbed` flag. Tampered stored data stays fully inert, and no new iframe paths are introduced.

### Bug Fixes

- **Editor** — Queries for a block's first editable element now skip mutation-free markers such as a list item's bullet span, closing the remaining "marker ghost" sites where Enter could write an item's own HTML into the bullet and the toolbar centred on the marker's box instead of the text. An architecture test now enforces the guard on every `contenteditable` selector in the codebase.

## [1.6.2](https://github.com/JackUait/blok/compare/v1.6.1...v1.6.2) (2026-08-02)

### Bug Fixes

- **Callout** — Enter can leave the panel again. Previously it could only ever add another line inside, so every press stamped one more empty paragraph into the callout; those blanks are saved with the document, and the callout reloaded with its text pinned to the top of a panel padded out by invisible lines. Behaviour now matches Notion: Enter adds a line inside, Enter on an empty last line steps out. A callout nested in a column hands that block to the column rather than the document root, the exit block is saved in the position it renders in, and the whole exit is a single undo/redo step. Toggles and columns keep their existing behaviour.

## [1.6.1](https://github.com/JackUait/blok/compare/v1.6.0...v1.6.1) (2026-08-02)

### Bug Fixes

- **Callout** — The panel's vertical inset now reads its own `--blok-callout-padding-block` token (flat 5px default) instead of riding `--blok-block-padding-top/-bottom`, so a host's compact-rhythm override no longer collapses the callout card onto its text. The emoji button deliberately keeps reading the rhythm tokens so the glyph tracks the first text line under any rhythm a host sets. Defaults render byte-identically; hosts that wanted squashed callouts opt back in via `--blok-callout-padding-block: 0`.

### Maintenance

- **Docs** — 151 verified inaccuracies root-caused and fixed across the docs site, a new guide explains how to set per-block font sizes correctly, and the docs test suite now resolves Blok's public members through the TypeScript compiler instead of a regex.

## [1.6.0](https://github.com/JackUait/blok/compare/v1.5.0...v1.6.0) (2026-08-01)

### Features

- **Font size** — `config.style.fontSize` now carries one entry per text scenario in every text-bearing block (paragraph, headings, quote, callout, code, toggle, list, checklist, table cells, captions, bookmark cards). Each entry writes that block's `--blok-*-font-size` custom property, so the same knob is reachable through `style.tokens`, `editor.tokens.set()` and plain CSS. An unconfigured editor renders byte-identically to before.
- **API** — `beginTransaction`/`endTransaction` group operations spanning a pointer gesture into a single undo entry, for cases where the synchronous `transact(fn)` cannot reach across async boundaries.
- **Table corner drag** — The bottom-right corner now behaves the way Notion documents it: the grid tracks the pointer through live geometry instead of a unit frozen at pointerdown, a Notion-style grip replaces the old 8px dot, hovering it explains the gesture, appended columns are full width, and the whole gesture commits as one undo entry.
- **Table auto-scroll** — Holding the corner at the scroll container's edge or in the viewport's top/bottom band scrolls and grows the table as it goes. Growth follows the pointer — 8px/s for every pixel held past the edge — rather than a fixed clock.
- **Table selection** — Dragging a row or column grip paints the entire dragged range instead of boxing only the focused cell.
- **Playground** — A text-size slider (80%–150%) scales every `style.fontSize` scenario from its own CSS default.

### Bug Fixes

- **Table** — An inward corner drag stops at the first trailing row or column that holds content instead of deleting typed cells; the handle is anchored to the grid rather than the wrapper, so it no longer drifts inside the table as it grows; a caret click no longer leaves the corner handle and "+" buttons dead until the user clicks outside; clicking inside a merged cell boxes only that cell, and expanding a selection reaches merge origins, not just spans; a stale `pointercancel` listener no longer accumulates per completed drag.
- **Styles** — Callout emoji and list markers stay aligned with their text as the font size scales, and the bookmark card's padding, line boxes, gaps and favicon scale with the card's own type. `fontSize.callout` now wins over `fontSize.paragraph` in the callout body.
- **Types** — The public `Blok` class exposes its full API surface.

## [1.5.0](https://github.com/JackUait/blok/compare/v1.4.5...v1.5.0) (2026-07-27)

### Features

- **View renderer** — `@bloklabs/core/view` now reaches visual parity with the read-only editor: every core block (paragraph, header, quote, list, checklist, code, callout, toggle, divider, spacer) renders from single-sourced class modules shared with the editor, `view.css` is generated from those modules, and a soft isolation root plus reproduced block scaffolding keep the output pixel-equal. A class-parity gate and a view↔read-only visual parity gate now run in CI, and the playground gains a side-by-side Blok View comparison panel.
- **Paste** — Google Docs layout tables are now recognized: multi-row two-column tables carrying photos convert into column blocks, and single-column layout tables unwrap into their content instead of arriving as one-cell tables.
- **Inline toolbar** — The convert menu now opens sideways with its trigger marked selected, and the convert row is styled as the card's header.
- **Callout** — A newly picked emoji jumps into the old one's place, and the emoji picker opens instantly without waiting on its dataset to download.
- **Tools** — `data-blok-tool` is now stamped on code, callout, divider and spacer roots.
- **Docs** — The docs site advertises its markdown mirrors and declares Content-Signal; the published `@bloklabs/core/icons` subpath is documented; the README is restructured around benefits, facts and a runnable example.

### Bug Fixes

- **Security** — Stored `javascript:` XSS closed on two sinks: media download hrefs are scheme-gated, and stored embed renders are gated on the provider registry rather than a bare `https:` check.
- **Drag & Drop** — Drops on the seam between two blocks now resolve instead of dead-ending; the drop indicator no longer promises a nesting the drop would refuse; side-drops are gated on the columns tool actually being registered.
- **Columns** — The drop animation no longer balloons the row while a block lands.
- **Code** — In read-only mode the language label renders as plain text and the language dropdown toggle is hidden; the copy button keeps the same height in its "Copied!" state.
- **Toolbar** — Multiple editors on one page now show one set of block controls instead of stacking duplicates; the slash-search caret is sized to the input, not the block.
- **Tooltip** — A bubble is never parked in the viewport corner when its anchor stops rendering.
- **List** — The checklist checkbox is centred on its text at any font size.
- **Embed** — Provider popups (e.g. "open in app") can escape the iframe sandbox again.
- **Audio** — Cover art uploads are routed to the image pipeline instead of the audio endpoint.
- **Shortcuts** — `BACKSLASH`/`SLASH` render as `\` and `/` in shortcut hints.
- **Dependencies** — All 40 open Dependabot alerts remediated at their root causes.

## [1.4.5](https://github.com/JackUait/blok/compare/v1.4.4...v1.4.5) (2026-07-25)

### Features

- **Migrate** — The legacy-format interpreter is now extensible from the host: `rules` entries are matched before the built-in grammar (so they can override it) while reusing container recursion, orphan re-parenting and 1:N splits; expanders may consume following siblings via `{ blocks, consumed }`; and passing `generateId` makes migration pure, so a document migrates to an equal result twice. Adds `migrate(data, options)` composing the data-rule and grammar passes in the correct order, `matchLegacyRule()` for per-block matching, and a `report` carrying `lossyFields`/`errors` instead of console-only warnings. Editor.js list v2 `meta` fields (`start`, `checked`) are now read.

### Bug Fixes

- **Migrate** — `config.migrations` now runs before format analysis, so `dataModel: 'auto'` inspects post-migration blocks instead of collapsing the document back to its legacy shape on save.
- **Types** — `typesVersions` now maps the `migrate` subpath, fixing TS2307 for consumers on `moduleResolution: "node"`.

## [1.4.4](https://github.com/JackUait/blok/compare/v1.4.3...v1.4.4) (2026-07-25)

### Features

- **Migrate** — Hosts can now declare per-block-type migration rules from the outside to upgrade stored blocks from an old data shape to a new one without editing the tool class. Rules are applied at load (after each tool's own `upgradeData`) and also exposed as a standalone `migrateOutputData` via `@bloklabs/core/migrate` for offline batch upgrades. Available on all three framework adapters.

## [1.4.3](https://github.com/JackUait/blok/compare/v1.4.2...v1.4.3) (2026-07-24)

### Features

- **API** — The output-data helpers are promoted to a stable entry point, alongside new document-query utilities.
- **Types** — Named config aliases and a `BlokData` interface adapter.
- **Tools** — Type-safe tool authoring helpers, plus an explicit paste priority.
- **View** — Root-caused view gaps #29–#33 and #35 from the hr-platform/KB audit.
- **i18n** — Root-caused i18n audit gaps #36–#41.
- **Migrate / Tools / Paste** — Root-caused hr-platform/KB gaps #50–#53.

### Bug Fixes

- **Controlled editor** — Five audit findings root-caused, followed by findings #7 and #9 (and the missing test for #8).
- **Marks / Paste** — Four inline-tool and sanitizer audit findings root-caused.
- **Build (Angular)** — `toRenderableData` is exported from the staged adapters-contract.
- **Types** — Widened the `exports` cast so the string-valued `./view.css` entry type-checks.

### Maintenance

- i18n message files are named by locale.
- Repaired the test/build drift that blocked the release preflight.

## [1.4.2](https://github.com/JackUait/blok/compare/v1.4.1...v1.4.2) (2026-07-23)

### Bug Fixes

- **Markdown** — Typing a list marker (`- `, `1. `) inside a heading no longer converts the heading into a list; it stays a heading.

## [1.4.1](https://github.com/JackUait/blok/compare/v1.4.0...v1.4.1) (2026-07-23)

### Bug Fixes

- **Editor** — Enter now honours the IME composition and Shift contract; added an `onError` channel; `data-blok-tool` is opt-in.
- **Sanitize** — Redundant inline markup is now collapsed on every path that stores HTML.
- **Video** — Unplayable sources are surfaced to the user instead of rendering a black player.
- **View** — Added a `classList` facade so `MarkSpec` inline tools render correctly in `BlokView`.
- **i18n** — Localized video stats and database overflow, added `tr()` interpolation, and completed locale audits across Yiddish, Vietnamese, Traditional and Simplified Chinese, Urdu, Ukrainian, Uyghur, Turkish, Thai, Telugu, Tamil, Swahili, Serbian, Albanian and Slovenian.

## [1.4.0](https://github.com/JackUait/blok/compare/v1.3.0...v1.4.0) (2026-07-23)

### Features

- **Marks** — New range-aware `api.marks` inline-formatting engine, with the built-in bold/italic/underline/strikethrough tools migrated onto it. Exposes `MarkSpec` identity/family/transparent semantics for authoring custom inline tools.
- **View renderer** — New synchronous, DOM-free view renderer published at `@bloklabs/core/view` (`defineBlokSchema` + a central dispatcher, plus a React `BlokView`), for rendering stored block content without booting a full editor.
- **i18n** — New runtime `editor.i18n.update()` API that makes `config.i18n` live and repaints already-rendered block DOM, wired reactively through all three adapters.
- **Config** — Reactive contract for `readOnly`, `hideToolbar` and `inlineToolbar`: setting them after construction now takes effect live across the React, Vue and Angular adapters (with sanitize-cache invalidation on `inlineToolbar`).
- **Readiness** — Scoped, reactive editor readiness: `whenAllReady({ within, settleOn })`, `readyState`/`subscribeReady`, and a `useBlokReady` hook in all three adapters.
- **Docs** — The documentation site is now crawlable (prerendered metadata, sitemap, AI mirrors) and carries Google Analytics coverage across pages.
- **Playground** — Dev settings panel gains a language picker and an RTL toggle.

### Bug Fixes

- **Marks** — Fixed the trailing-whitespace extension eating later content when a mark ended on a boundary.
- **Styles** — Surface background tokens (`--blok-bg-light/-secondary/-tertiary`) are now a test-enforced public contract; the gutter stays put in plain read-only so `readOnly` flips no longer shift layout.
- **Types** — `MarkSpec` is now imported into the main declaration entry so it resolves for consumers.
- **Docs** — Russian pages are headed by their localized H1; `@bloklabs/core/view` resolves in the docs build and React fixtures.
- **Release** — The Angular README is now staged into the directory npm packs.
- **i18n** — Locale audits completed across Slovak, Sinhala, Sindhi, Russian, Romanian, Portuguese, Pashto, Polish, Punjabi, Norwegian, Dutch, Nepali, Burmese, Malay, Marathi, Mongolian, Malayalam, Macedonian, Latvian, Lithuanian, Lao, Sorani, Korean and Kannada.

### Maintenance

- Migrated the docs site to React Router framework mode.
- Renamed the default branch from `master` to `main`.
- Completed npm metadata across the package family and hardened the view/reactive-contract law tests.

## [1.3.0](https://github.com/JackUait/blok/compare/v1.2.6...v1.3.0) (2026-07-21)

### Features

- **API** — New public `editor.tokens` getter/setter for runtime `--blok-*` theme tokens, with replace semantics and pre-ready buffering (like `theme`/`width`/`placeholder`). Wired reactively through all three adapters: React `style.tokens`, Vue `style.tokens`, Angular `[styleTokens]`. `--blok-content-max-width` is now honored by database centring and toolbar control placement.
- **Tools** — Custom-tool authoring fixes: `tools.update(name, { toolbox })` now flips a tool's toolbox entry at runtime (permission-style insert gating no longer requires recreating the editor), including its insertion shortcut; React `createReactBlock` accepts a `viewComponent` rendered while the editor is read-only; React toolbox icons may be React elements; `commit()` echo idempotency is now a documented public contract.
- **Embed** — Google Docs/Sheets/Slides/Forms/Drive embeds render at a user-adjustable pixel height with a bottom resize handle (200–2000px), persisted to `data.height`. Aspect-ratio media providers (YouTube, Vimeo, …) are unchanged.

### Bug Fixes

- **CDN bundles** — `dist/blok.iife.js` and `dist/blok.umd.js` shipped **zero** generated Tailwind utilities since the v3→v4 migration, so every unpkg/jsDelivr consumer loaded an unstyled editor. Both configs now run the Tailwind plugin (+34KB gzip each), guarded by a dist-level assertion.
- **Adapters** — Five root causes from a downstream audit: a stale controlled-`data` echo no longer clobbers the caret (bounded echo window instead of last-payload-only dedup); `equalsOutputData` compares block ids only when both sides carry one; React inline tools accept a `titleKey` for localization; the zero-specificity gutter default is a test-enforced public contract.
- **Dependencies** — Seven phantom dependencies (bare imports resolving only via hoisting, including `@testing-library/jest-dom` used by the global unit setup) are now declared, with a law test preventing new ones.
- **i18n** — Review passes completing Armenian, Croatian, Dhivehi, Filipino, Georgian, Gujarati, Hebrew, Hungarian, Indonesian, Japanese, Kannada and Khmer, plus tool interpolation variable forwarding.

### Maintenance

- Upgraded to Node 26, Angular 22 and TypeScript 6, then root-caused six defects the upgrade shipped green — most importantly the entire `unit-angular` vitest project loading zero tests (a fake green), and the docs test suite missing the Node 26 webstorage guard.
- Local E2E suite runtime cut from ~47.5 min to ~10 min (parallel/skip-when-fresh `build:test`, shared page per worker), plus broad E2E stabilization.
- Fixed ESLint cache poisoning that replayed stale errors in CI lint runs.

## [1.2.6](https://github.com/JackUait/blok/compare/v1.2.5...v1.2.6) (2026-07-20)

### Features

- **Paste** — Google Docs tables used as fake column layouts (every row has exactly 2 or 3 cells) now paste as real column layouts instead of table blocks. Genuine tables (4+ columns, ragged rows, single column, Google Sheets, nested tables) still paste as tables.
- **API** — Four first-class capabilities replacing host workarounds: a `style.nativeSelection` config opt-out for the forced `::selection` repaint, public `--blok-block-padding-top/-bottom/-inline` tokens for compact read-only rendering, a static `Blok.whenAllReady()` collective-readiness aggregate, and `createReactInlineTool` in the React adapter with a full inline-tool `destroy()` lifecycle.

### Bug Fixes

- **Data integrity** — Three silent data-loss defects fixed: code containing `<` was corrupted on render and save (`if (a<b)` became `if (a`), empty code blocks were dropped on save, and a document whose only block was `/` saved as empty. Tools can now declare a field as literal text via a `PLAINTEXT` sanitizer rule.
- **Caret** — Highlighting a non-focusable block now blurs stale input focus, so Chromium can no longer restore the current block from a stale collapsed range.
- **i18n** — Locale audit corrections across dozens of locales, including Dutch color labels and shared toggle guidance.

## [1.2.5](https://github.com/JackUait/blok/compare/v1.2.4...v1.2.5) (2026-07-20)

### Features

- **i18n** — New Taiwan Traditional Chinese locale (`zh-TW`) with its own emoji dictionary, bringing the corpus to 69 locale variants. A full audit pass over every shipped locale corrected terminology and localized previously hardcoded runtime strings (media captions, database defaults, emoji category scopes, recent color labels, action search, move announcements), with hardened locale validation.
- **Theming** — New `style.tokens` config lets each editor instance pass `--blok-*` token overrides that also reach body-mounted UI (popovers, menus). The edit-mode gutter now defaults to 56px and is owned by Blok, checklists get a dedicated padding token (falling back to the list token), `hideToolbar` config now actually hides the toolbar and collapses the gutter, and `--blok-placeholder-color` is a public hook.
- **Inline toolbar** — Restructured as a card with a convert row plus a five-column tool grid, including a new clear-format tool and redrawn toggle-heading icons.
- **Color** — Text and background tunes merged into a single Color submenu; the color picker gained a Recently Used section remembering the last 5 colors; slash-menu color command titles are localized.
- **Table** — Compact/comfortable text-size switch, grouped with density under a text-size submenu.
- **Header** — Heading level converts are grouped under a heading submenu in block settings.
- **Image** — Overlay controls use discrete size tiers (full/medium/compact) instead of fluid scaling, keeping them legible at small widths.
- **Data compatibility** — Editor.js-shaped data is accepted losslessly: null-tolerant `LooseOutputData` inputs, public `equalsOutputData`/`isEmptyOutputData` utilities, echo-safe `blocks.render()` (re-rendering identical data is a no-op), and a synchronous `isRendered` flag.

### Bug Fixes

- **Popovers** — Block-settings menu placement fixes: the menu centers on the six-dots handle, stays attached to it near viewport edges, never touches the screen border, and submenus always open to the right and appear only when hovering the trigger or the submenu itself; page scroll is locked while the menu is open.
- **Editor** — Toggle-heading level conversion no longer strands child blocks in a detached DOM (silent data loss); a save-time invariant gate now rejects stranded holders outright.
- **Adapters/Core** — Six consumer runtime workarounds root-caused and fixed in core, types, and adapters.
- **UI** — Inputs show a single focus indicator (no double border), and the popover search icon was removed.
- **Accessibility** — Move and duplicate announcements are count-neutral and carry correct totals; search results announcements keep their context.

### Maintenance

- **CI** — Shorter critical path (parallel build start, faster lint), with contract tests enforcing the workflow shape.
- **Tests** — Animation-frame APIs polyfilled for jsdom environments; extreme-position e2e sweeps guard menu placement at screen edges.

## [1.2.4](https://github.com/JackUait/blok/compare/v1.2.3...v1.2.4) (2026-07-18)

### Bug Fixes

- **i18n** — Capitalized `toolNames` keys (e.g. `toolNames.TestTool`) resolve again in the toolbox: the lookup now tries the raw tool name first, then the capitalized key, restoring the published contract that 1.2.3's raw-name lookup silently dropped. An empty toolbox title no longer short-circuits the fallback chain and renders a blank slash-menu item — it is treated as absent and falls back to the capitalized tool name.

### Maintenance

- **CI** — The docs site now deploys only on package releases, and the deploy is gated by a verifier that checks the published packages (tied to the release version family) before the site goes live.

## [1.2.3](https://github.com/JackUait/blok/compare/v1.2.2...v1.2.3) (2026-07-18)

### Features

- **Theming** — More host customization hooks: heading tokens (keyed off `data-blok-heading-level`) and embed tokens, a `--blok-list-gap` token for list spacing, and palette tokens declared at zero specificity via `:where()` so host overrides always win. `--blok-content-max-width` is now authoritative when the editor is in `width: 'full'` mode.
- **Read-only** — The editor wrapper is stamped with `data-blok-readonly` as a public styling hook, and the block-controls gutter auto-collapses in read-only mode so content uses the full column.
- **Adapters** — The three React-integration workarounds were removed by fixing their root causes in core.

### Bug Fixes

- **i18n** — Custom tool titles now localize via `toolNames.<toolName>` dictionary keys.
- **Image** — GIF→video auto-conversion is skipped when no video tool is registered, instead of failing the upload.

### Maintenance

- **Build** — `dist/` output is now minified and JSON data is emitted as `JSON.parse` strings, cutting published bundle weight.
- **Docs** — Documented the theming hooks, `data-blok-readonly` attribute, `contentAlign`, `toolbox: false` gating, the GIF guard, the `readOnly` object form, and `toolNames` keys.

## [1.2.2](https://github.com/JackUait/blok/compare/v1.2.1...v1.2.2) (2026-07-17)

### Features

- **Theming** — New public `--blok-*` custom properties let host apps customize editor layout without reaching into internals: `--blok-content-max-width` (content column cap), `--blok-editor-gutter-start`/`--blok-editor-gutter-end` (space reserved for the floating block controls, RTL-correct), `--blok-list-padding-start` (list indent), and `--blok-search-input-placeholder` (popover search placeholder color). Defaults preserve current behavior; documented in the docs-site Styles API section.
- **React** — First-class block authoring: `createReactBlock` renders block tools authored as React components through a shared portal host inside the host app's React tree, so app-level context (providers, themes, stores) reaches block components directly — no more `createRoot` per block or context bridges. Every function in a tool's config (including nested ones like `uploader.uploadByFile`) is now re-bound to the latest render's closure, so inline closures work without freezing identities or recreating the editor.

### Bug Fixes

- **Floating UI** — A hardening sweep across every floating surface: popovers anchored inside nested scroll containers no longer drift or detach on scroll (snapshot anchors, virtual selection anchors, and fixed-position menus all track correctly); tooltips dismiss on nested scroll; the emoji picker and link hover card follow moving anchors; root boundary calculation is normalized for scrolled and 100vh host bodies. An architecture test now enforces that all floating UI goes through the central positioning module.
- **Renderer** — Stored block data is now sanitized on render with the same per-tool sanitize config the Saver applies, closing stored-HTML injection for legacy data that never round-tripped through save (e.g. a raw `<iframe width>` baked into paragraph text overflowing its column). Fixed-width iframes/embeds are additionally capped at `max-width: 100%`.
- **Link** — The hover card now requires actual pointer motion before opening, so it no longer opens when a link merely renders or scrolls under a stationary cursor.

### Maintenance

- **Release** — Preflight (eslint ∥ tsc ∥ vitest) and build pipelines were parallelized (~2× faster wall clock), with per-step timeouts so a hung build can no longer stall a release. GitHub Packages mirror tarballs now rewrite `@bloklabs/core` specifiers in every shipped file (previously react/vue `types/index.d.ts` still referenced the npm scope, breaking consumer `tsc` on GHP-only installs).

## [1.2.1](https://github.com/JackUait/blok/compare/v1.2.0...v1.2.1) (2026-07-16)

### Features

- **Image** — Images now display at the full width of the article by default. Previously an image without an explicit size preset rendered at the medium (520px) preset; the default is now the `full` preset. Images with an explicitly saved `size` are unaffected.

### Bug Fixes

- **Popover** — The search input's focus ring was clipped along its bottom edge by the context label's opaque background painting over it; the search wrapper now renders in the positioned paint layer so the full ring is visible. The gap between the search field and the context label was also widened slightly.

## [1.2.0](https://github.com/JackUait/blok/compare/v1.1.1...v1.2.0) (2026-07-16)

### Features

- **Media** — Playback speed and loop preferences now persist across audio and video blocks. They are stored in `localStorage` under shared per-media-type keys (`blok:audio:rate`/`loop`, `blok:video:rate`/`loop`), joining the existing shared volume and per-source position keys, and are restored when a player attaches — without dirtying block data.

### Bug Fixes

- **Quote** — Saving a quote block no longer strips `href`/`target`/`rel` from links (leaving dead anchors in stored content) or unwraps bold/italic marks. Quote now uses the same inline-text sanitize rules as paragraph and header, so links, formatting, and color styles survive save and conversion.
- **Audio** — OneDrive share links from SPO-migrated accounts (the new `/u/c/<cid>` form) can't be resolved anonymously and produced a silently dead player; they now surface a clear "needs an uploader backend" error instead.
- **Toolbar** — The plus button and drag handle no longer stay stuck at the wrong offset after the slash-command popover opens or closes; the toolbar repositions on toolbox open/close instead of relying on a resize side effect.
- **Toolbox** — Opening the toolbox silenced the current block's mutation watching and never re-armed it, leaving the block permanently deaf to later content changes until re-render. Watching is now re-armed on both close paths, and the toolbar follows any inner-geometry change that doesn't resize the block holder.

### Maintenance

- **CI** — The build artifact now ships the extracted `packages/*/dist` adapter bundles alongside `dist/`, fixing downstream unit and E2E jobs; `yarn.lock` was synced to the `^1.1.1` core peer range.
- **Docs** — README and the docs site updated for the `@bloklabs/*` package family; the rename notice was subsequently dropped from the README.

## [1.1.1](https://github.com/JackUait/blok/compare/v1.1.0...v1.1.1) (2026-07-15)

### ⚠ BREAKING CHANGES — the `@bloklabs/*` scope rebrand

The package family moved from the personal `@jackuait` scope to the dedicated `@blok` npm scope, and the framework adapters became standalone packages:

| Old | New |
| --- | --- |
| `@jackuait/blok` | `@bloklabs/core` |
| `@jackuait/blok/react` | `@bloklabs/react` |
| `@jackuait/blok/vue` | `@bloklabs/vue` |
| `@jackuait/blok/angular` / `@jackuait/blok-angular` | `@bloklabs/angular` |
| `@jackuait/blok-cli` | `@bloklabs/cli` |
| `@jackuait/blok/tools` (and other subpaths) | `@bloklabs/core/tools` (unchanged subpaths) |

- **`@bloklabs/core` has zero peer dependencies.** The react/react-dom/vue optional peers are gone — installs no longer warn about frameworks you don't use, and the GitHub Packages `peerDependenciesMeta`-stripping bug (which forced Yarn Berry consumers to add a `packageExtensions` workaround) no longer applies. Delete that `.yarnrc.yml` entry after upgrading.
- **Adapters declare hard, accurate peers**: each requires its framework plus `@bloklabs/core` at the matching version.
- **GitHub Packages mirrors**: `@dodopizza/blok` remains the core mirror; adapters mirror as `@dodopizza/blok-react`, `@dodopizza/blok-vue`, `@dodopizza/blok-angular`; the CLI stays `@dodopizza/blok-cli`.
- **Migration**: the bundled codemod (`npx -p @bloklabs/core migrate-from-editorjs`) now also rewrites legacy `@jackuait/*` import specifiers and `package.json` dependency keys to the new names.

## [1.1.0](https://github.com/JackUait/blok/compare/v1.0.0...v1.1.0) (2026-07-15)

### Features

- **Audio** — Share links from seven more services — Dropbox, OneDrive, GitHub, GitLab, Hugging Face, Google Cloud Storage, and Internet Archive — are recognized and rewritten to their direct-content form, so they play in the browser with no backend. Google Drive share links (hotlink-blocked server-side) are normalized and routed through the consumer's `uploadByUrl` backend, with a Drive-specific error message when none is configured. The error state gets a styled callout with a retry button.
- **Read-only** — `readOnly` now accepts an object form: `{ hideControls: true }` enables read-only mode and suppresses the toolbar, block settings, and inline toolbar. Exposed via `isControlsHidden`, normalized across the React, Vue, and Angular adapters, and `ReadOnlyModeConfig` is exported from the types root.
- **Image** — `compress: { format: 'avif' }` now produces real AVIF via WebCodecs when the canvas encoder cannot, and a new `fallbackFormat` option (e.g. `'webp'`) covers browsers with no AV1 encoder instead of silently uploading the original bytes.

### Bug Fixes

- **Audio** — Audio inserted by URL is now enriched like uploads: waveform, title/artist metadata, and cover art, failing soft to a plain scrubber when the host blocks the CORS fetch.
- **Table** — Undo inside a table no longer duplicates cell blocks into invisible ghosts that reappear under the table after save; blocks placed at the top of a cell no longer drift to the bottom or become orphans on save. The Saver gains save-boundary guards for cell membership and cell block order (throw in dev/test, repair the emitted output in production).
- **Tooltip** — The tooltip bubble is click-transparent, so it never swallows clicks on controls it covers (e.g. color-picker swatches under a bottom-row tooltip).
- **Popover** — Nested popovers no longer collapse to their padding in WebKit; the marker color picker rendered as a 12px sliver in Safari.
- **Styles** — Body-mounted UI (link hover card, notifier toasts, drag previews) now carries the scope attribute, so its styles survive in consumer apps; a new architecture test enforces the invariant for every `document.body` mount.
- **Angular** — The ng-packagr build stages the readonly-config module, fixing a CI-only TS2307; an architecture test now walks the adapter's import graph to catch unstaged modules.

### Maintenance

- **Playground** — Gallery empty states run the real tool per state (with per-state tool config) instead of static mockups, including a live Google Drive error demo.
- **Tests** — Adversarial table undo probes (merge undo, insert undo/redo), tooltip click-transparency lifecycle guards, and an exhaustive swatch hit-test sweep.

## [1.0.0](https://github.com/JackUait/blok/compare/v0.25.0...v1.0.0) (2026-07-14)

First stable release. The public API, block-tool contract, and framework adapters (React, Vue, Angular) are now considered stable and follow semantic versioning going forward.

### Features

- **Header** — Toggle headings are now offered at all six levels, staying in sync 1:1 with regular headings.

### Bug Fixes

- **Migration** — The legacy Editor.js grammar is now authored as ESM so consumer dev servers can load blok's source graph without a build step.
- **Columns** — Blocks inserted via the plus button no longer save at the bottom of the column; saved order now matches the on-screen (WYSIWYG) order.
- **Styles** — Injected utilities are scoped so a host application's CSS reset can't flatten the editor.

### Maintenance

- **Migration** — Single-source `LEGACY_GRAMMAR` shared by both the runtime and the codemod; the codemod's source rewrite is now AST-guided (via the consumer's `@babel/parser`) to avoid mangling comments, strings, and unrelated identifiers.
- **CI** — Root-caused CI failures: scoped-utility drift on body-mounted UI, lint, and test flake fixes (webkit paste timing, six-level toggle-heading counts).

## [0.25.0](https://github.com/JackUait/blok/compare/v0.24.3...v0.25.0) (2026-07-13)

### Features

- **Spacer** — New adjustable-height spacer block. Drag either edge to resize (dual-edge grips), with a text-block-height floor, snap-to-sibling and snap-to-column alignment guidelines, an on-edge capsule resize pill, and accent hover cues. Fully invisible in read-only/published renders.
- **Image** — Uploads are now automatically compressed and re-encoded (`compress`, on by default), with opt-in smaller output formats. In-cell images gain a resize floor and fluid chrome via container queries.
- **Toolbar** — `Cmd`/`Ctrl+Slash` opens the block menu in read-only mode.

### Bug Fixes

- **Table** — Large batch of Notion-parity fixes: paste-header handling, the cell color picker, the cell menu, arrow-key navigation between cells, and column width reset. The cell box now follows the caret (instead of the pointer) and the resize handle no longer forces overflow. Focus stays inside a cell when its content is deleted, the caret stays put after clearing a multi-cell selection, multi-line cell selections merge into one rounded shape, drag-selecting several lines within a single cell works, and list items scale to the cell font instead of outsizing sibling paragraphs.
- **Columns** — Stranded resize separators left behind by removing a column no longer render as a phantom column.
- **Core** — Never Tab-indent a block into a tool-owned container.
- **Toolbox** — Keep plus-button blocks on a table out of its cells, and anchor fuzzy search at word boundaries.
- **Selection** — Stop hijacking intra-line text drags inside table cells.
- **Embed** — Validate stored URLs at render time (stored-XSS guard).
- **List** — Keep bullet markers non-editable so Enter never ghosts an item.
- **Toolbar** — Read-only drag-handle refinements: announce it as a menu button, show a pointer cursor, and drop the `⌘/` and "Drag to move" hint lines; no read-only handle appears beside blocks that paint nothing.
- **Tunes** — Hide the copy-link shortcut hint in read-only mode.
- **Styles** — Right `contentAlign` no longer collapses into centering, and preflight resets are scoped to `@layer base` so Blok's own utilities win.
- **React** — Guard against stale `dist` exports and a `StrictMode` readiness race.

## [0.24.3](https://github.com/JackUait/blok/compare/v0.24.2...v0.24.3) (2026-07-10)

### Features

- **Header** — Opt-in `anchorIds` config derives stable heading anchor ids from heading text.

### Bug Fixes

- **Link** — Pad the edit-menu input wrapper so the focus ring isn't clipped, and enlarge the remove-link (trash) icon.

### Maintenance

- **CI** — Fetch mirror tags before pushing to avoid creating over an existing tag.

## [0.24.2](https://github.com/JackUait/blok/compare/v0.24.1...v0.24.2) (2026-07-09)

### Features

- **Link** — New `link.transform` config, a superset of `transformHref`: consumers can set per-anchor `href`/`target`/`rel` plus extra attributes (`class`/`title`/`data-*`) without post-processing the rendered DOM. Applies consistently across every anchor path (render, paste, and hand-created links); omitted fields fall back to existing defaults (including the same-page `_self` rule) and extra attributes never clobber the managed `href`/`target`/`rel`.

### Bug Fixes

- **Columns** — Keep the inter-column gutter in read-only/published renders. The gap was previously produced entirely by the (no-op in read-only) resize handles, so read-only columns rendered flush; the gutter is now decoupled from the resizers.
- **Link** — Center the hover card under the pointer (shifting near viewport edges) with a fixed gap to the link, and stop the block toolbar leaking through the card when hovering top-layer chrome.
- **Notifier** — Fix top-layer placement so the toast stays in its corner (no UA Canvas box or top-left jump), remove the in-pill dismiss cross (auto-dismiss/Escape still close it), and tighten the pill's vertical padding.

## [0.24.1](https://github.com/JackUait/blok/compare/v0.24.0...v0.24.1) (2026-07-09)

### Bug Fixes

- **Types** — Fixed a publishing defect (introduced in 0.24.0) where importing `@dodopizza/blok/react` — or `@dodopizza/blok/markdown` — made a consumer's TypeScript compiler follow the published declarations into raw `src/` implementation, producing spurious errors about unresolved `micromark-util-types` / `@types/mdast` (`TS2307`) and implicit `any` (`TS7006`). The public `types/*.d.ts` surface is now self-contained and no longer re-exports from `src/`.

### Maintenance

- **Types** — Mechanically enforce that no published `types/*.d.ts` re-exports or imports from `src/`, and generate the self-contained icon declarations from source (`scripts/generate-icons-dts.mjs`).

## [0.24.0](https://github.com/JackUait/blok/compare/v0.23.5...v0.24.0) (2026-07-09)

### Features

- **Vue** — New first-class `@jackuait/blok/vue` adapter: `BlokEditor` component, `useBlok`, and `provideBlok`, plus `createVueBlock`/`useBlocks` for authoring custom blocks and driving the block tree from Vue. Custom Vue blocks support read-only in-place toggling.
- **Angular** — New first-class `@jackuait/blok/angular` adapter shipped as an Angular Package Format build (ng-packagr): the editor component/directive, a block portal registry, the `BLOK_BLOCK_CONTEXT` render-context token, `createAngularBlock` authoring, and the reactive `injectBlocks` block-tree API.
- **React** — New `useBlocks` hook exported from `@jackuait/blok/react`: a reactive block-tree API with reads, `insert` (position + append-to-parent, explicit id, tunes, `replace`), `move` (before/after/toIndex), `nest`/`unnest`/`remove`/`transact`, `insertMany`, atomic `insertTree` for nested subtrees, and additive `insertMarkdown`. Block-creation semantics are hardened across hierarchy edges with compile-time drift guards against the core API.
- **Adapters** — Closed React/Vue/Angular parity gaps across component paths and escape hatches; shared one blocks-api core so Vue's `useBlocks` reaches React parity, and extracted shared `fillDefaults`/`PropSchema` helpers. Custom-block authoring is now first-class on the public API surface.
- **Accessibility** — Five-wave overhaul adapting shadcn/ui interaction patterns to Blok's UI primitives: dismissal-layer/popover teardown/scroll-lock/announcer foundations, an anchored-positioning engine and shared modal `Dialog`, keyboard reachability for toolbars/menus/radios/rename, and assistive-tech feedback parity across selection, drag, menus, and arrival.
- **Link** — Clickable links with a hover card in both edit and read-only modes (with enter/leave animation), an edit mode featuring a title field and remove-link action, refined hover-card chrome, blocking of unsafe-scheme navigation, and a consistent same-page/anchor-link rule that opens such links in the same window across all link-creation paths.
- **Blocks** — Structural `parentId` nesting: any block can now be nested inside any list (flat per-block indent), with list keyboard nesting and drag/serialization migrated onto the structural block tree.
- **Keyboard** — `Cmd+Left`/`Cmd+Right` navigate between blocks at block edges; `Backspace` at the start of a nested block removes one indent level; mixed-list `Tab` indents both kinds; and numerous Notion-parity `Tab`/arrow/Delete/Backspace fixes.
- **Paste** — Paste-without-formatting (`Cmd`/`Ctrl+Shift+V`); recovery of buildin/Notion toggles and soft breaks from lossy GFM HTML fallback.
- **Inline** — Link-markdown auto-format and a link-paste menu; shortcut-triggered Link/Equation/Marker now open a standalone menu positioned right under the selection.
- **Popover** — Custom cross-platform scrollbar that hides the classic OS bar while keeping a stable gutter; reel-like edge distortion replacing the scroll haze.
- **Convert** — Shared `buildConvertMenuEntries` with `titleKey` resolution, used by both block settings and the inline "Turn into" menu (which now lists the full text family), guarded by parity E2E.
- **Image** — Configurable auto-retry on image load failure (default 5).

### Bug Fixes

- **CRDT/Yjs** — Undo/redo no longer yanks the caret to the top of the document; the caret restores to the correct position, `split()` inherits full tool data (correct heading undo caret), redo moves the caret to the new block on an Enter split, and five further Yjs sync gaps in tools and modules were closed.
- **List** — Closed dozens of Notion-parity divergences across convert, keyboard, drag, selection, and copy/paste; source ordered lists renumber when an item is dragged away; bullet glyphs refresh on depth change.
- **Text/Header** — Fixed 30+ Notion-parity bugs by root cause (slash+space, duplicate pulse, indent toolbar, caret offset preservation on turn-into, and more).
- **Table** — Preserve merged cells and lists when pasting external tables, and keep list markup when copying cells out to external apps.
- **Paste** — Preserve lists and quote-ness in pasted blockquotes; pasted links use the default link color; the link menu shows on non-empty blocks without erasing content; closed remaining sanitizer/merge data-loss gaps found by an audit.
- **Blocks** — Re-parent a merged block's children onto the survivor instead of orphaning them; release toggle children as siblings when turning a toggle into text; fire the tool `moved()` hook on `setBlockParent`; never write split text into a mutation-free decoration.
- **Columns** — Match Notion's inter-column gutter spacing; restore DOM order when undoing column creation.
- **Drag** — List-item drop line tucks under the text with a marker lead-in; depth changes apply on same-slot drops; non-list blocks stop previewing nested drops they can't reach.
- **Selection** — Fake highlight matches the native selection color and stays visible while a menu input is focused; `Cmd+A` container-scoped staging.
- **Marker** — Reset `<mark>` background so colored text never shows the browser's yellow highlight.
- **Toggle** — Arrow container stays a constant 28px square and pins to the first line for multi-line toggle/heading.
- **Styles** — Reserve a scrollbar gutter on all scrollable components and keep it in nested inline-toolbar menus; auto-hide scrollbars system-style while keeping the gutter.

### Maintenance

- **Paste** — Mechanically enforce the paste attribute law and the paste stamp law via architecture tests.
- **Tests** — Repaired all CI-matrix E2E shards; added regression coverage across list keyboard shortcuts, columns undo order, popover scrollbar spec, and adapter integration/e2e.
- **Lint** — Resolved all 69 root ESLint problems at the root cause.

## [0.23.5](https://github.com/JackUait/blok/compare/v0.23.4...v0.23.5) (2026-06-25)

### Features

- **Core** — The `link` config (`{ target, rel, transformHref }`) now also applies on the **render** and **paste** paths, not just the interactive link tool. Anchors coming from stored block HTML (rendered via `blocks.render()`) and `<a>` arriving through the clipboard now get the configured `target`/`rel` forced and `transformHref` applied to their href — so consumers no longer need to post-process the rendered or pasted DOM. Because the render path rewrites live anchors whose href round-trips into saved data, `transformHref` must be idempotent.
- **Core** — New `onBeforeRender(blocks) => blocks` config transforms the blocks array before every render (the initial render and each `blocks.render()`), letting you run app-specific data migrations inside Blok instead of pre-processing the data yourself. It runs on the raw saved blocks before format analysis, so it can also inject blocks into an empty document.
- **Core** — New `onAfterRender(api)` config fires after a render completes and the blocks are in the DOM (initial render and every `blocks.render()`), for post-render side effects such as scroll restoration — distinct from the once-only `onReady`.
- **Core** — A stable `data-blok-rendered` attribute (exposed as `DATA_ATTR.rendered`) is now set on the editor wrapper when a render batch finishes inserting blocks, and removed while a re-render is in flight — a DOM-level render-readiness gate that complements the existing `blocks:rendered` event.
- **Block Tunes** — A custom tune's `render(context)` now receives an optional `BlockTuneRenderContext` whose `getPopoverElement()` returns the host tune popover element (`[data-blok-popover]`), so tunes can anchor sub-menus or portals inside Blok's popover without reaching into the DOM via `closest(...)`. The element resolves once the popover mounts (it is `null` synchronously during `render()`).
- **React** — `<BlokEditor>`/`useBlok` now accept `onBeforeRender` and `onAfterRender`. Both are attached only when provided and are ref-stable, so updating the callbacks never recreates the editor.

## [0.23.4](https://github.com/JackUait/blok/compare/v0.23.3...v0.23.4) (2026-06-25)

### Features

- **Core** — New `onSave(data, api)` config delivers the full serialized `OutputData` (debounced via the existing change-batch window) whenever content changes — the "output half" of a controlled editor. Pair it with the `data` config to mirror editor state into your own store with a single callback instead of calling `saver.save()` by hand. Only user-driven changes trigger it; programmatic `render()` does not (the change observer is disabled during render), so a controlled round-trip won't recurse. Available to all consumers, not just React.
- **React** — `<BlokEditor>`/`useBlok` now accept `onSave`, making `<BlokEditor data={data} onSave={setData} />` a true controlled component to pair with the reactive `data` prop from 0.23.3. The callback is ref-stable (never recreates the editor) and attached only when provided. Echoing the payload straight back via `onSave={setData}` is caret-stable: the adapter records the editor's own emitted output as the content baseline, so the round-trip deep-equal–dedupes to a no-op (no re-render, no caret reset) while genuine external `data` changes still render in place.

## [0.23.3](https://github.com/JackUait/blok/compare/v0.23.2...v0.23.3) (2026-06-25)

### Features

- **React** — The `<BlokEditor>`/`useBlok` `data` prop is now reactive: passing new content re-renders the editor in place via `editor.render()` instead of being read only once at creation. Identical content is de-duplicated (deep-equality) so the caret is never clobbered, rapid changes are serialized, and a freshly-seeded editor is not double-rendered.
- **Core** — New typed render events: `blocks:rendered` (payload `{ count }`) fires when a batch finishes rendering, and `block:rendered` (payload `{ blockId }`) fires per block. The runtime event-name constants `BlocksRendered`/`BlockRendered` are exported, so consumers can react to rendering instead of polling the DOM. The public `Events` API is now typed against an event/payload map while still accepting arbitrary string events.
- **Core** — New `link` config (`{ target, rel, transformHref }`) lets consumers configure the anchors the link tool creates instead of post-processing the DOM. Defaults (`_blank`/`nofollow`) are preserved, configured values now survive save, and URL validation/allowlisting is unchanged.
- **Paste** — New `onBeforePaste(html) => string | null` config hook transforms (or drops) raw clipboard HTML before Blok preprocessing; returning `null` falls back to plain-text paste.
- **API** — New `editor.tools.update(name, config)` shallow-merges a tool's config in place — e.g. swap an uploader — without recreating the editor.

### Maintenance

- **Tests** — Exported stable `TEST_ID` constants (plus button, settings toggler, block wrapper) wired into the editor chrome via `data-blok-testid`, so consumers no longer query internal selectors.

## [0.23.2](https://github.com/JackUait/blok/compare/v0.23.1...v0.23.2) (2026-06-25)

### Maintenance

- **Docs** — Documented two React-adapter caveats. `<BlokEditor>` must not be wrapped in `styled()` or any HOC that reserves the `theme` prop: styled-components claims `theme` for its own `ThemeProvider`, so it never reaches the editor and theme sync silently breaks — render it directly and style the container via `className`. And `deps` values must be referentially stable (each value compared individually, not the array wrapper), otherwise the editor is recreated on every render. Both caveats now appear in the README, the docs site, and the `BlokEditor`/`useBlok` JSDoc and published type declarations.

## [0.23.1](https://github.com/JackUait/blok/compare/v0.23.0...v0.23.1) (2026-06-25)

### Features

- **Core** — A new `editor.placeholder` runtime API (`get`/`set`) lets consumers read and change the empty-paragraph placeholder on a live editor, mirroring the existing `width` API. Updates apply to existing blocks and to blocks created afterwards.
- **React** — `<BlokEditor>` now accepts a reactive `placeholder` prop (backed by the new core API) that updates the editor in place without recreating it, and forwards all standard `<div>` attributes — `id`, `aria-*`, `data-*`, and the like — to the editor container.

## [0.23.0](https://github.com/JackUait/blok/compare/v0.22.0...v0.23.0) (2026-06-24)

### Features

- **React** — A blessed `<BlokEditor>` component is now the recommended way to embed Blok in React. It forwards a typed ref to the live editor instance, takes an uncontrolled `data` seed, and reactively syncs `readOnly`, `autofocus`, `theme`, and `width` props without recreating the editor. Its `onReady` callback fires after the ref commits, so consumers can safely call `ref.current` from inside it. The lower-level `useBlok` hook plus `BlokContent` remain available as an escape hatch.

### Maintenance

- **React** — `useBlok` now reactively syncs `theme` and `width` prop changes to the editor instance, mirroring the existing `readOnly`/`autofocus` pattern.
- **Docs** — The demo wrapper now dogfoods `BlokEditor`, and the README React section documents the recommended `BlokEditor` path, the uncontrolled `data` contract, reactive props, and the `useBlok` + `BlokContent` escape hatch.
- **Tests** — Added e2e coverage for save-via-ref and live prop toggles, a published-vs-source type-drift guard, and `data-blok-testid`-based locators.

## [0.22.0](https://github.com/JackUait/blok/compare/v0.21.1...v0.22.0) (2026-06-24)

### Features

- **Paste** — Content copied from buildin.ai now imports as native Blok blocks at full fidelity. buildin's clipboard carries a lossless `text/next-space-blocks` JSON payload beside a lossy Markdown/HTML twin; Blok previously fell back to the twin, where tables collapsed to literal `|pipes|`, media degraded to links, and callouts, toggles, columns, to-dos, and code language flattened away. A new handler decodes the JSON directly, reconstructing the same native blocks as a Blok→Blok paste — paragraphs, to-dos, H1–H4, tables (grid + parented cells), bulleted/numbered lists, toggles, dividers, quotes, callouts (emoji + colour), code (with language), equations, toggle-headings, column lists, and image/video/audio/file/embed-bookmark media. (Inline marks — bold/italic/link/colour — are a documented follow-up.)

### Bug Fixes

- **Paste** — Callout body and colour now survive import from both Notion and buildin.ai. Blok's callout stores its body in child blocks, so the inline title/body text the parsers emitted as `data.text` was silently discarded — the callout is now emitted (colours only) plus a child paragraph carrying its text. Out-of-palette callout colours (e.g. buildin's British `grey`, or any name outside Blok's 9-colour preset) previously produced an undefined CSS variable that dropped both the background and the border; colours now normalize through Blok's preset palette (`grey`→`gray`; unknown names clamp to null).

## [0.21.1](https://github.com/JackUait/blok/compare/v0.21.0...v0.21.1) (2026-06-24)

### Features

- **Media** — Image, video, audio, and file blocks can now be restricted to upload-only or link-only via configuration, so consumers can offer a single source instead of always exposing both.

### Maintenance

- **Media** — Deduped `MediaSource` into a single shared type across the media tools.
- **Docs** — Documented the audio block tool, and added upload-only and link-only empty states to the playground gallery.

## [0.21.0](https://github.com/JackUait/blok/compare/v0.20.0...v0.21.0) (2026-06-23)

### Bug Fixes

- **Paste** — Rich clipboards (Notion and similar) ship both a faithful HTML payload and a lossy Markdown twin. Routing now prefers the HTML handler, so pasted images, links, and structure the Markdown twin drops are preserved.
- **Paste** — Notion content keeps its document order: nested children no longer render above their parents (only table cells stay children-first, since the table tool resolves cell ids on insert). Internal references that previously vanished — sub-pages, linked databases / collection views, and inline page mentions — now paste as Notion bookmarks/links instead of being dropped or leaking the raw "‣" glyph, and uploaded media whose binary isn't on the clipboard becomes a Notion-link bookmark carrying the filename rather than a bare filename paragraph.
- **Paste** — Pasted external Notion audio now shows its title (the player reads `data.title`, which was left blank), and a malformed inline date annotation no longer leaks the raw "‣" placeholder glyph.

### Maintenance

- **Tests** — Added regression coverage for HTML-over-Markdown routing, document-order preservation, internal-reference rescue, pasted audio titles, and date-glyph handling.

## [0.20.0](https://github.com/JackUait/blok/compare/v0.19.2...v0.20.0) (2026-06-22)

### Features

- **Paste** — Content copied from Notion now migrates as native blocks with full state preserved. When Notion's lossless clipboard JSON is present it is used directly (the high-fidelity path), with an HTML fallback for sources that only expose markup. Inline equations and page mentions are mapped to their Blok equivalents.
- **Audio** — Custom cover art. A cover picker (file upload or image URL) opens from an editable overlay button on the player; covers can be set, replaced, or removed (via a "Remove cover" block setting), with an animated picker open, a sliding Upload/Link tab transition, a themed surface that matches the player, and i18n across all locales. Audio blocks with no cover now show an inertial spinning-vinyl turntable placeholder instead of an empty panel.

### Bug Fixes

- **Audio** — Repaired the transport controls and the video-style playback-speed menu, which now stays open after picking a preset. The volume bar fill is fixed so a muted track reads differently from a full one, and the playing waveform pulses smoothly without gouging its dots. The caption toggle stays on the compositor, and the cover picker no longer jumps height on tab swap, gets an explicit width so the URL field isn't cramped, and revokes leaked cover blobs on a destroy race.
- **Table** — Pinned the top toolbar anchor flush to the table edge.

### Maintenance

- **Tests** — Added unit and e2e coverage for custom cover set/remove and for real Notion page-mention arity, and cleared the lint/type violations the cover-art work introduced.

## [0.19.2](https://github.com/JackUait/blok/compare/v0.19.1...v0.19.2) (2026-06-20)

### ⚠ BREAKING CHANGES

- **Types** — `OutputBlockData`'s `data` field is now typed `Record<string, unknown>` instead of `any` (matching `BlockToolData` and `SavedData`). Reading a property off a saved block's `data` — e.g. on `save()` output — now yields `unknown` rather than `any`, so code that indexes into `block.data` may need a cast or type guard. This is a type-only change with no runtime effect.

### Bug Fixes

- **Types** — Published `.d.ts` declarations are now self-contained and no longer re-export raw `src/*.ts`. A bare `import { Blok } from '@jackuait/blok'` previously dragged editor source into the consumer's TypeScript program (through `tooltip` and `popover` → `flipper`), surfacing internal type errors under strict consumer flags such as `noUncheckedIndexedAccess`. The `tooltip` and `popover` declarations now inline their public types, so consuming the package no longer type-checks Blok's internals. (The opt-in `/markdown` subpath is unchanged.)
- **Types** — The published declarations are now internally consistent under `skipLibCheck: false`. Fixed an incorrect `BlockToolData` import path in the `database`/`header`/`list` tool declarations (which also produced spurious "incorrectly extends `BlockTool`" errors), added a missing `InlineToolConstructable`/`InlineToolConstructorOptions` import in the type entry, and removed phantom `Dictionary`/`DictValue` re-exports.

### Maintenance

- **Dependencies** — Moved `nanoid` to `devDependencies`; it is bundled into every dist artifact and was never a runtime external.

## [0.19.1](https://github.com/JackUait/blok/compare/v0.19.0...v0.19.1) (2026-06-20)

### Features

- **Types** — `isReady` now resolves with the fully-initialized `Blok` instance (was `Promise<void>`), so `const editor = await blok.isReady` yields a ready, fully-typed editor without a cast. New exported `PendingBlok` type describes the surface available synchronously after `new Blok()` and before `isReady` resolves (`isReady`, `destroy`, `theme`, `width`) — type a reference held during that window as `PendingBlok` instead of widening to `Partial<Blok>`, then await `isReady` to narrow it to the full API. `new Blok()` still returns the full `Blok`, so existing usage is unaffected.

## [0.19.0](https://github.com/JackUait/blok/compare/v0.18.0...v0.19.0) (2026-06-20)

### Features

- **Width** — New public `width` API on the editor instance: `instance.width.get()`, `set('full' | 'narrow')`, and `toggle()` switch the content layout between `'narrow'` (the default, constrained to `--max-width-content`) and `'full'` (the content `max-width` is removed so it fills its container). It mirrors the `theme` API, including buffering a `set()` call made before the editor is ready and replaying it once the editor is initialized.

### Bug Fixes

- **Types** — Declare the `history` API on the exported `Blok` instance type. `history` (`clear()`, `undo()`/`redo()`, `canUndo()`/`canRedo()`) was already available at runtime; consumers no longer need to cast the instance to reach it.

## [0.18.0](https://github.com/JackUait/blok/compare/v0.17.0...v0.18.0) (2026-06-19)

### Features

- **Audio** — New native Audio block tool. Now-playing card with cover art (lazy `music-metadata` extraction), a waveform canvas with click/drag seek, transport controls (play/pause, volume, playback speed, loop, keyboard shortcuts, persisted preferences), file and URL upload, paste handling routed away from the File block, read-only support, and i18n across all locales. The player card is a full-bleed redesign — a tall cover panel (music-note placeholder when there is no art), a hero waveform scrubber with rounded bars, a slim transport bar, and motion polish.
- **Media** — Image, video, and audio blocks now accept any file of their media family (`image/*`, `video/*`, `audio/*`) by default. Restrict the accepted types through the existing `types` config, which now accepts both exact MIME types (`image/png`) and family wildcards (`image/*`).

### Bug Fixes

- **Types** — Export `File`, `Audio`, and `Video` (and their data/config/uploader types) and add the `file`/`audio`/`video` keys to `defaultBlockTools` from the `@jackuait/blok/tools` types entry. The runtime already exported these tools; consumers no longer need a local ambient type shim to import them.

### Maintenance

- **Playground** — Audio block states in the block-states gallery (real ID3-tagged track and a "No cover art" state) plus an e2e harness for insert/upload/play/seek.

## [0.17.0](https://github.com/JackUait/blok/compare/v0.16.1...v0.17.0) (2026-06-19)

### Features

- **Video** — New native Video block with a custom Airbnb-style player, brought to YouTube parity: full keyboard control (`j`/`l`/`k`, `0`–`9`, `Home`/`End`, frame-step, volume, speed), a scrubber with buffered range, hover frame-preview tooltip and mini progress bar, an in-player gear menu (Notion-style playback speed with glide, loop, ambient-glow intensity), and view modes — picture-in-picture, a FLIP-morphed theater/cinema mode, and a fade-in ambient glow. Player polish includes click-to-toggle play/pause, a centre play/pause burst, press-and-hold for 2× playback, arrow-key ±5s seek with side indicators, idle auto-hide, buffer spinner, time-remaining toggle, right-click menu, stats overlay and persisted preferences.
- **Video** — Custom fullscreen surface with a top caption bar, a "Hide controls" tune for a control-free player, and GIF-style autoplay/loop tunes.
- **Image** — Auto-convert dropped, pasted and remote-URL GIFs into a looping Video block via WebCodecs + webm-muxer, gated by the `convertGifToVideo` config (default on); the original GIF is kept on CORS failure, with a "Converting…" label shown during conversion.
- **Media** — 30MB default upload limit with per-type `maxSize` configuration and human-readable too-large errors.

### Bug Fixes

- **Paste** — URL paste always prompts now; the previous auto-embed behaviour has been removed. **Breaking:** consumers relying on silent auto-embed must opt in through the paste menu.
- **Video** — Reserve the aspect ratio before metadata loads to prevent squeeze-on-load, centre and letterbox the fullscreen player, strip editor chrome in fullscreen, and hide the bottom mini progress bar while fullscreen.
- **Video** — Exit theater mode reliably on Escape via a capture-phase listener with a smooth deferred dismiss, and drive the scrubber fill with `requestAnimationFrame` for smooth playback tracking.

### Maintenance

- **Build** — Move `webm-muxer` to devDependencies so it is bundled rather than treated as an external runtime dependency.
- **README** — Replace the logo with the optimized noodle mascot.
- **Playground** — Use real self-hosted videos in the block-states gallery.

## [0.16.0](https://github.com/JackUait/blok/compare/v0.15.1...v0.16.0) (2026-06-16)

### Features

- **File** — New File block tool. Tabbed empty state with upload (validation, progress bar, cancel), URL and drag-and-drop; per-type icon and tint; editable filename; consumer upload endpoints and download card. Rich preview modal dispatched by kind: PDF (top-layer modal with open-in-new-tab), Office (docx/xlsx/pptx via lazy renderers, xlsx parsed through JSZip), and text/code/markdown — including advanced markdown (math, footnotes, references, alerts, anchors, safe block-level raw HTML) with an animated Rendered ⇄ Raw toggle. Read-only support, i18n in every locale, and Storybook stories.
- **Embed** — Generic embed: frame arbitrary URLs through a gated resolver, offered in the paste menu behind the `linkPaste.allowGenericEmbed` flag with an `api.config` accessor. Replace the source via an empty-state URL bar and an overlay more-menu item.
- **Migration** — Complete Editor.js block-type coverage plus a drop-in UMD build; adapt legacy Editor.js inline tools and `linkTool` data.
- **Playground** — Block-states selector as a fixed left side menu; real docx/xlsx/pptx, code and text samples for the File block; richer quarterly-budget sheet; File block wired into the editor demo.

### Bug Fixes

- **Table** — Resolve merged-cell coordinate bugs; preserve merges on load; split overlapped merges on paste so no destination data is dropped; keep empty cells editable on the read-only→edit toggle; harden input, clipboard and move-guard handling.
- **File** — Unbreak pptx preview; vertically center the preview modal; stop wrong-colour strips and toggle flicker during preview transitions; block `javascript:` URLs in download hrefs.
- **Build** — Make the published install self-contained (ship `src`, keep markdown and nanoid as runtime deps) so bundlephobia can build; green the self-contained-install and css-token audits.

### Maintenance

- **Refactor** — Extract table visual-subsystem orchestration into `TableSubsystems`; split `BlockOperations` into focused worker classes; share the media uploader empty state across the image and file tools.
- **Code** — Cover every Prism token in both the light and dark themes.
- **Lint** — Resolve all lint errors by root cause and mute advisory-only rules.
- **Docs** — Refresh the README tool list and entry points; add a File block tool reference entry.

## [0.15.1](https://github.com/JackUait/blok/compare/v0.15.0...v0.15.1) (2026-06-13)

### Bug Fixes

- **Types** — Declare `Embed` and `Bookmark` (and their `defaultBlockTools` entries) in the published `@jackuait/blok/tools` types. The runtime exported them in 0.15.0 but the `.d.ts` did not, so `import { Embed, Bookmark }` failed to typecheck.

## [0.15.0](https://github.com/JackUait/blok/compare/v0.14.1...v0.15.0) (2026-06-12)

### Features

- **Link Paste** — Pasting a URL now offers a Notion-style menu to keep it as a link, or convert it into a Bookmark card or rich Embed block. The pasted link shows immediately with the menu anchored at its end, and menu labels name the detected link type via provider metadata.
- **Embed** — Worldwide embed registry covering ~115 services across video, audio, social, documents, design and developer domains, including Google published docs/forms and draw.io. Per-source minimum resize widths keep each provider's iframe legible, and fixed-width providers hug their content with figure, handles and toolbar.
- **Bookmark** — Notion-parity bookmark card with a dev unfurl endpoint; crawler-UA retry recovers metadata from bot-blocked sites.
- **Playground** — Smooth cross-fade theme switching via View Transitions, plus an Airbnb-style neutral redesign.

### Bug Fixes

- **Embed** — Preserve the live iframe across every editor action: caption and alignment toggles now apply in place instead of reloading the player. Selection highlight hugs the figure dimensions.
- **Drag & Drop** — FLIP-animate the column drop moment and slim the vertical drop bar to read like the horizontal line.
- **Security** — Harden URL-scheme filtering and neutralize XSS gaps in markdown paste, the inline link tool, and the paste/render pipeline.
- **Tools** — Implement `setReadOnly` on embed, bookmark and column tools so read-only toggles in place without a full re-render.
- **Icons** — Unify the icon set on the 20×20 / 1.25 house spec; refine heading family, quote, caption, pencil, cells, toggles, and numbered-list glyphs.
- **CI** — Pin Node 24.14.1 to dodge a Playwright install hang; share Playwright setup to stop Storybook browser install hanging; repair 6 failing CI specs (5 stale expectations, 1 real drop-indicator regression).

### Maintenance

- **Dependencies** — Resolve all 52 open Dependabot alerts; bump brace-expansion, ws, smol-toml.
- **Tests** — Embed/bookmark/link stories with screenshot baselines, wave-2 embed visual-regression baselines, verified real sample URLs replacing fixtures, refreshed `main.css` golden snapshot.
- **Docs & Playground** — Embed, bookmark and link entries in tools data and the editor demo.

## [0.14.1](https://github.com/JackUait/blok/compare/v0.14.0...v0.14.1) (2026-06-08)

### Features

- **Tools** — Register the Columns tool with a single `Columns` group key. Tool-group "provides" manifests expand into their underlying block tools during `prepare()`, so consumers add one key instead of wiring each block.

### Bug Fixes

- **Tools** — Export `Columns` from public types for single-key registration; keep `defaultBlockTools` settings-only so the group key forwards settings without re-registering.

## [0.14.0](https://github.com/JackUait/blok/compare/v0.13.2...v0.14.0) (2026-06-05)

### Features

- **Columns** — New side-by-side layout tool (#67). Create 2–5 column presets from the toolbox, or drag a block beside another to spawn a column. Drop anywhere left/right of a block to make a new column, or into a column body to stack inside it. Columns nest, auto-unwrap when emptied, and stack vertically on narrow viewports.
- **Columns** — "Turn into columns" command wraps a multi-block selection into a column layout, available from the Convert-to menu.
- **Columns** — Hover-revealed resize separators between columns: drag to resize, keyboard-resizable with ARIA slider semantics, double-click a divider to equalize widths.
- **Columns** — Horizontal arrow keys traverse between sibling columns; new columns animate in Notion-style.
- **Inline Toolbar** — Appears instantly on selection release, no animation delay.

### Bug Fixes

- **Inline Toolbar** — Removed entry animation that delayed appearance.

### Maintenance

- **i18n** — Column resize aria-labels and turn-into-columns strings across all locales.
- **CI** — Repair unit tests, e2e merge, and mirror push on master; mirror push works for both branch and tag events.
- **Tests** — Exhaustive block-in-column compatibility suite, live-drag lifecycle specs for every block type, multi-select block-settings header i18n regression.
- **Playground** — Columns example in the editor demo and block-states gallery.

## [0.13.2](https://github.com/JackUait/blok/compare/v0.13.1...v0.13.2) (2026-05-30)

### Bug Fixes

- **Read-Only** — Collapse the empty bottom click-to-add zone to 0px in read-only mode and restore the configured min-height when editing

## [0.13.1](https://github.com/JackUait/blok/compare/v0.13.0...v0.13.1) (2026-05-29)

### Features

- **Image** — Auto-retry failed image loads with loading overlay; distinguish upload-failed vs broken-image error states; predict loading-placeholder dimensions from URL, SVG, and cache; pipe upload progress to bar (#41)
- **Codemod** — Default migrated images to `size: 'full'` and inherit the stretched flag into migrated image size
- **Block Link** — Highlight pulse on hash-link arrival
- **Read-Only** — Show copy-link menu on block hover
- **Playground** — Add loading image state demo in block-states gallery

### Bug Fixes

- **Image** — Force full width and compact overlay for short images; reuse looping-arrows glyph for replace icon
- **Paste** — Keep Google Docs images inside tables and stop double-bolding headings; prevent default page background collapsing to gray preset
- **Table** — Recover migrated cell text detached by a pre-fix save
- **Toolbar** — Align plus/drag handle with content lane for stretched blocks
- **Block Settings** — Anchor popover to trigger instead of (0,0); translate popover context label
- **Database** — Center block toolbar on the title line

### Maintenance

- **i18n** — Translate strings identical to English across 25 locales
- **Lint** — Resolve all ESLint and tsc problems
- **Image** — Move inline upload-failed SVG to icons module
- **Tests** — Cover migrated cell content surviving load→save round-trip; fix CSS guard test failures from image loading shimmer

## [0.12.0](https://github.com/JackUait/blok/compare/v0.11.1...v0.12.0) (2026-04-22)

### Features

- **Image** — New image block tool (#66): drag-drop/URL/file upload, captions, alt text via inline popover, resize handles with symmetric growth, edge-pinned aspect-ratio resize, crop editor (rect/circle/oval) in modal, fullscreen lightbox with wheel/pinch zoom, drag-to-pan, rubber-band, alignment popover (left/center/right), block settings entries (size/download/copy-url), three-dots overflow menu for narrow images, empty/uploading/error states with unified card design, light-theme crop editor, legacy editor.js shape migration
- **Code** — Migrate from Shiki to Prism.js for syntax highlighting with lazy grammar loading and class-based applier; add auto-indent and bracket expansion on Enter; add Mermaid highlighting with One Dark/Light palette; gutter line-number click focuses the line
- **Fonts** — Bundle @fontsource fonts via generator script; new `fontFamilySans/Serif/Mono/Handwriting` config fields with CSS variable injection; `font-display: swap` for body text
- **Popover** — Render above all elements via CSS Top Layer; nested-submenu viewport clamping on both axes; close transition via ghost clone; tighter item sizing; end-of-list padding hidden on empty search; simpler animations
- **Toolbar** — Hide plus and dots buttons while toolbox is open; place block settings popover left of the dots button
- **Toolbox** — Nowrap pill with tighter radius and unified plus/slash search styling
- **Playground** — Icon gallery lightbox; block states gallery tab; settings panel shortcuts; hide header on scroll; logotype image example
- **CSS Variables** — Tokenize radii, spacing, icon sizes, border widths, z-index ladder, duration/easing, typography; extract direct `rgba` literals to palette tokens; migrate `@apply` arbitrary hex values; split `actions-icon`/`divider` vars; add audit test and visual regression baselines
- **Database** — Match Notion card shadow and radius on kanban cards; showcase all 10 column color variants
- **Block Settings** — Add shortcut keys to i18n with regression tests
- **Icons** — Migrate inline SVGs to shared icon layer

### Bug Fixes

- **Inline Toolbar** — Tighten item padding and radius; suppress toolbar inside code blocks; apply symmetric top/bottom padding
- **Code** — Pin caret color so it does not inherit Prism token colors; restore trailing `<br>` after highlight so Enter works once; refresh gutter/highlight after native paste; focus line end when clicking empty strip of short lines; scope inline-code styling to not leak into code block; support `contenteditable="plaintext-only"` and preserve view mode on undo; correct syntax highlighting offset calculation
- **Toolbar** — Reposition + / ⋮⋮ live while hovered block resizes; disable pointer-events on every actions descendant for left-edge blocks; keep slash search in inserted block after plus button
- **Popover** — Distinguish synthesized hover from real hover; hide context label while searching; keep block settings menu visible and attached to dots trigger
- **Block Manager** — Skip cross-container auto-heal inside move group
- **Tooltip** — Anchor wrapper with `position: fixed` to survive page scroll; render above popover and survive UA stylesheet
- **Fonts** — Add error handling for font load failures

### Maintenance

- **Styles** — Split `main.css` into 11 concern-files
- **License** — Add fork attribution and NOTICE file
- **Build** — Replace shiki with prismjs
- **Tests** — Fix 60+ unit + E2E failures across the suite; add Prism integration test for all highlightable languages
- **Chore** — Untrack `.vscode`; remove stale root files; add favicon to dev playground; drop `.editorconfig`

## [0.11.1](https://github.com/JackUait/blok/compare/v0.11.0...v0.11.1) (2026-04-16)

### Features

- **Bundles** — Ship CJS (`require()`) and IIFE (`<script>` tag / CDN) bundles alongside ESM; add `"main"`, `"browser"`, `"unpkg"`, and `"jsdelivr"` fields to `package.json`

### Maintenance

- **README** — Add installation section documenting ESM, CJS, and CDN usage

## [0.10.9](https://github.com/JackUait/blok/compare/v0.10.8...v0.10.9) (2026-04-14)

### Features

- **Toggle** — Gray arrow icon when toggle body is empty

### Bug Fixes

- **Drag** — Eliminate "wrong block dropped" with multi-layer stale-block defense; block paste, undo/redo, and move shortcuts during active drag; integrate drag-reparent with undo as a single step
- **Hierarchy** — Reject dangling parentId at universal chokepoint; reconcile remote Yjs reparents; close remaining container drift vectors; exempt Yjs remote sync from dangling parent throw
- **Paste** — Inherit container parent on replace-insert and x-blok root paste; harden container paste ejection across all container block types
- **Callout** — Restore plus button and drag handle; stop paste from ejecting children via stale contentIds; prevent Enter from inserting new block inside callout
- **Undo** — Collapse multi-block paste and alt-drag duplicate into one undo group; eliminate spurious entries from metadata-only writes
- **Toolbar** — Keep drag handle visible when editing inside table cell
- **Insert** — Universally protect all Enter paths from nested-block leak
- **Table** — Tighten list item spacing inside table cells
- **Yjs** — Map 'no-capture' origin to local to prevent mid-op sync clobbering tool state

### Maintenance

- **Yjs** — Make `DocumentStore.ydoc` private; enforce local origin whitelist with exhaustive mapper
- **CI** — Shard E2E tests via reusable workflow; add merge-reports job; run spec-file coverage validator on every PR; remove size-limit bundle size check

## [0.10.8](https://github.com/JackUait/blok/compare/v0.10.7...v0.10.8) (2026-04-13)

### Bug Fixes

- **Table** — Normalize flat-array table child parents at every entry point
- **Data Model** — Recursively expand legacy nested toggleList/callout bodies

## [0.10.7](https://github.com/JackUait/blok/compare/v0.10.6...v0.10.7) (2026-04-13)

### Bug Fixes

- **Theme** — Prevent nested editor instances from overriding parent theme on prepare

## [0.10.6](https://github.com/JackUait/blok/compare/v0.10.5...v0.10.6) (2026-04-12)

### Features

- **Config** — Replace `user.name` with `user.id` + `resolveUser` callback for multi-editor identity tracking
- **Keyboard** — Del shortcut for block delete; markdown shortcuts for quote (`"` + space) and code (`` ``` `` + space) blocks

### Bug Fixes

- **i18n** — Use Blok locale for date formatting with full month names; strip trailing abbreviation suffixes for ru/uk locales
- **Popover** — Display scroll haze instantly on open instead of fading in

### Maintenance

- **Deps** — Add lodash-es resolution to pin ^4.18.0

## [0.10.5](https://github.com/JackUait/blok/compare/v0.10.4...v0.10.5) (2026-04-11)

### Features

- **Database** — DatabaseView rendering layer with kanban board DOM

### Bug Fixes

- **i18n** — Localize hardcoded "Last edited" strings in block settings footer; add missing translations across 67 locales
- **Theme** — Expose theme API before `isReady` to prevent dark theme race condition

### Maintenance

- **Lint** — Resolve all 226 lint issues across source and test files
- **CI** — Enable Corepack before setup-node to resolve Yarn version mismatch; remove dead version-check job
- **Tests** — Resolve 119 failing tests across E2E, unit, and docs suites

## [0.10.4](https://github.com/JackUait/blok/compare/v0.10.3...v0.10.4) (2026-04-11)

### Features

- **Database** — Kanban board view with drag-and-drop cards and columns, card drawer with nested editor, inline title editing, list view with collapsible sections, multi-view tabs with drag reorder, property-based data model, column controls, backend sync, and read-only mode ([#60](https://github.com/JackUait/blok/pull/60))
- **Copy block link** — `CopyLinkTune` block tune with Cmd+Ctrl+L shortcut and automatic scroll-to-block on URL hash load ([#64](https://github.com/JackUait/blok/pull/64))
- **Block edit metadata** — Track `lastEditedAt`/`lastEditedBy` on every block mutation with Yjs sync, saved output inclusion, and block settings footer display; new `user` config option
- **Popover** — Scroll haze indicators on popover lists
- **Shortcut keys** — Render shortcut keys as SVG icons with readable tooltip on hover

### Bug Fixes

- **Inline tools** — Preserve trailing nbsp through format/unformat cycles; preserve trailing spaces when applying inline formatting; extend trailing-whitespace range detection; unwrap whitespace-only bold ancestors when un-bolding partial selection
- **Block** — Default `lastEditedAt` to `Date.now()` so footer always shows; preserve user-provided block IDs and deduplicate on render; validate block ID format in constructor
- **Paste** — Prevent new table block when pasting into table cell with lost focus; handle hsl/hsla color formats
- **Scroll to block** — Guard `decodeURIComponent` against malformed URL hash; encode block ID in URL hash
- **Theme** — Prevent nested editor from resetting parent theme

## [0.10.3](https://github.com/JackUait/blok/compare/v0.10.2...v0.10.3) (2026-04-09)

### Bug Fixes

- **Table** — Guard `addBlockToCell` and `setCellBlocks` against writing into covered (merged) cells; resolve paste target and copy source coordinates from model attributes instead of DOM visual position; fix overlay/pill missing and wrong merge/split button after rect expansion; expand selection rect to include full spans of merged cells; use logical cell coordinates in `getCellPosition`; don't intercept copy/cut when user has text selected in a single cell; `reindexCoordinates` assigns model coordinates instead of DOM physical indices; center row grip on merged cell using `getBoundingClientRect`
- **Toolbar** — Correct `marginLeft` for nested blocks and popover position when scrolled; restore focus to originally-typed block after plus+Escape
- **Toolbox** — Position popover at caret when inside nested blocks (toggle/callout)
- **Keyboard** — Prevent text-jumping by preserving focus on toolbar interactions

## [0.10.0](https://github.com/JackUait/blok/compare/v0.5.0...v0.10.0) (2026-04-08)

### Features

- **Code block** — New `CodeTool` with syntax highlighting (via Shiki), line numbers toggle, language selector popover, copy button, wrap toggle, and preview tab for KaTeX/Mermaid rendering ([#61](https://github.com/JackUait/blok/pull/61))
- **Inline code** — New `InlineCodeTool` with CMD+E shortcut
- **Quote block** — Notion-style quote block with size options submenu
- **Divider block** — Horizontal rule block with `---` markdown shortcut
- **Callout block** — Callout block with emoji picker and skin tone persistence ([#59](https://github.com/JackUait/blok/pull/59))
- **Toggle list** — Collapsible toggle list block with drag & drop support inside toggles ([#46](https://github.com/JackUait/blok/pull/46), [#52](https://github.com/JackUait/blok/pull/52))
- **Toggle headings** — Toggle heading blocks with markdown shortcuts (`>#`, `>##`, `>###`) and body placeholder
- **Marker inline tool** — Color text/background inline tool with color picker and dark mode support
- **Underline & Strikethrough** — New inline tools with CMD+U and CMD+SHIFT+S shortcuts
- **Table enhancements** — Cell color picker, cell placement picker, HTML `<table>` rendering, corner drag, Tab/Arrow escape from cells, and cross-table block protection ([#38](https://github.com/JackUait/blok/pull/38), [#45](https://github.com/JackUait/blok/pull/45), [#63](https://github.com/JackUait/blok/pull/63))
- **Markdown import** — `importMarkdown()` API method and paste handler with GFM support including math (KaTeX) extensions
- **React adapter** — `useBlok` hook and `BlokContent` component for React integration ([#55](https://github.com/JackUait/blok/pull/55))
- **Read-only toggle** — Seamless in-place `readonly` mode toggle with scroll position preservation ([#62](https://github.com/JackUait/blok/pull/62))
- **Editor width API** — `editor.width` namespace with `WidthManager` module and `config.width` options
- **Content alignment** — `config.style.contentAlign` option for global block content alignment
- **Font family config** — `config.style.fontFamily` option for editor and popover typography
- **Theme API** — `ThemeAPI` module for programmatic dark/light theme control
- **Fuzzy toolbox search** — Ranked fuzzy search in slash menu with animated filtering ([#51](https://github.com/JackUait/blok/pull/51))
- **Toolbox plus button** — Opens blocks menu directly without inserting `/`
- **Link suggestion chip** — URL type detection chip in inline toolbar
- **Google Docs paste** — Expand `<details>` tags into toggle blocks with parent-child wiring
- **blok-cli package** — New `@jackuait/blok-cli` package with `convert` (HTML→JSON) and `convert-gdocs` commands
- **i18n search terms** — Multilingual toolbox search via `searchTermKeys` across all 68 locales

### Bug Fixes

- **Drag & drop** — Toggle hierarchy, ghost preview, subtree depth preservation, and spring-load auto-expand for closed toggles
- **Toolbar** — Drag handle reachability, left-edge overflow, and actions not intercepting toggle arrow clicks
- **Inline toolbar** — Cross-block selection positioning, background element cleanup on close
- **Table** — Cross-table block stealing, undo/redo focus, cell selection border persistence, and arrow key navigation between blocks
- **Marker** — Partial selection color removal, dark theme palette, and active color display on toolbar button
- **Toggle** — Backspace/Delete boundary crossing, undo atomicity for Enter, children DOM nesting, and collapse in read-only mode
- **List** — Tab indent for multi-selected items, depth reduction cascade on outdent, and bullet marker pinning
- **Paste** — Table cell content appearing outside table, marker formatting preservation, and math formula detection

## [0.5.0](https://github.com/JackUait/blok/compare/v0.4.1-beta.5...v0.5.0) (2026-01-23)

### Features

- **CRDT-based undo/redo** — The undo/redo system now uses Conflict-Free Replicated Data Type principles for better conflict resolution and history tracking ([#33](https://github.com/JackUait/blok/pull/33)) ([98477264](https://github.com/JackUait/blok/commit/984772642af711dcbe23d06f14ed77c003012ecc))

### Bug Fixes

- **toolbar hover behavior after cross-block selection** — The inline toolbar now resets its positioning state when extending selections across multiple blocks ([#35](https://github.com/JackUait/blok/pull/35)) ([122a50fc](https://github.com/JackUait/blok/commit/122a50fcdabee2e7003c8f464701ecc35e4fc9af))
- **PatternPasteEvent for internal cut/paste** — Internal cut and paste operations now emit PatternPasteEvent, so external code can react to all clipboard actions ([d98fd369](https://github.com/JackUait/blok/commit/d98fd36951cd5824d728ddb006572d071f6e8650))

## [0.4.1-beta.5](https://github.com/JackUait/blok/compare/v0.4.1-beta.4...v0.4.1-beta.5) (2025-12-07)

### Bug Fixes

- **Tailwind CSS conflicts** — Fixed CSS conflicts that caused external plugins to break by isolating Tailwind's style precedence ([ee68032](https://github.com/JackUait/blok/commit/ee68032720482dbfba6cf9d3cf3602a6df755226))

### Features

- **data-blok-header-level attribute** — Headers in the formatting popover now include a `data-blok-header-level` attribute for styling and testing hooks ([d27a758](https://github.com/JackUait/blok/commit/d27a7587803342279a10cbd7fdd317c984119fcd))

## [0.4.1-beta.4](https://github.com/JackUait/blok/compare/v0.4.1-beta.3...v0.4.1-beta.4) (2025-12-07)

### Refactoring

- **revert React migration** — Rolled back the internal React migration to maintain vanilla JavaScript architecture ([#16](https://github.com/JackUait/blok/pull/16)) ([558e620](https://github.com/JackUait/blok/commit/558e6201e1bd2fff6c333827be5cf149551fed3b))

## [0.4.1-beta.3](https://github.com/JackUait/blok/compare/v0.4.1-beta.2...v0.4.1-beta.3) (2025-12-06)

### Features

- **undo/redo** — Added keyboard shortcuts (Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z) for editing history navigation ([#15](https://github.com/JackUait/blok/pull/15)) ([207a4c1](https://github.com/JackUait/blok/commit/207a4c1fd3d5b65fb97c07e41b0e8933c60ee9ce))

## [0.4.1-beta.2](https://github.com/JackUait/blok/compare/v0.4.1-beta.1...v0.4.1-beta.2) (2025-12-05)

### Refactoring

- **migrate internals to React** — Changed the internal component architecture to React (later rolled back in beta.4) ([#14](https://github.com/JackUait/blok/pull/14)) ([ea36157](https://github.com/JackUait/blok/commit/ea3615702597d971171e377e938ee549185b220c))

## [0.4.1-beta.0](https://github.com/JackUait/blok/compare/v0.3.1-beta.0...v0.4.1-beta.0) (2025-12-16)

### Features

- **RTL language support** — Added translations for Hebrew, Persian, Urdu, Yiddish, Pashto, Sindhi, Uyghur, Kurdish, and Dhivehi with right-to-left layout ([28191fd](https://github.com/JackUait/blok/commit/28191fd786d9e3ea2fffa4bd32cf99018b60e0cd))
- **Eastern European languages** — Added Czech, Romanian, and Hungarian translations ([8be8c17](https://github.com/JackUait/blok/commit/8be8c177a174606fb6821f7877180fe2439b13b0))
- **Southeast Asian languages** — Added Thai, Ukrainian, and Greek translations ([24584fe](https://github.com/JackUait/blok/commit/24584feae996f743824686c76cd8dcf376eadbbe))
- **South Asian languages** — Added Hindi, Bengali, Indonesian, and Vietnamese translations ([e696674](https://github.com/JackUait/blok/commit/e6966745b799ca3d0d71b4c6e2594b0f983a226c))
- **Turkic languages** — Added Turkish and Azerbaijani translations ([ce381f6](https://github.com/JackUait/blok/commit/ce381f615c74b989b86866a3f4a21d56b241bb1f))
- **Arabic** — Added Arabic translation with RTL support ([c2bd2c4](https://github.com/JackUait/blok/commit/c2bd2c4b358dfc8d21b5b2085341a8a1e7d90e94))
- **Northern European languages** — Added Dutch, Polish, and Swedish translations ([5a7898e](https://github.com/JackUait/blok/commit/5a7898eec0ff19bc37176e0267611a0ae0cf82ec))
- **Korean, Japanese, Italian, Portuguese, German, French, Spanish** — Added translations ([fb0f0d5](https://github.com/JackUait/blok/commit/fb0f0d5b542437e2d21ebe95f866ddad57858f60) [f71fa79](https://github.com/JackUait/blok/commit/f71fa79eb85e260acae624c89f4faa389be92b86) [f74790e](https://github.com/JackUait/blok/commit/f74790e4d40ab04f591084e7b39116e2e73ad92a) [94f5bde](https://github.com/JackUait/blok/commit/94f5bde875875ec416c34a7e5915118cb1208baf) [1f48c73](https://github.com/JackUait/blok/commit/1f48c73f7482e72e551347cb2220d89825829693) [8d954f5](https://github.com/JackUait/blok/commit/8d954f51ebd2c298f4f8914efca65480e0833290) [f06f55b](https://github.com/JackUait/blok/commit/f06f55b2f247d2067525a09b696b55efcdb18a29))
- **Armenian, Chinese, Russian** — Added translations ([a891b61](https://github.com/JackUait/blok/commit/a891b6124657ad645d900e6048e52b8a5ea9fd42) [173f44b](https://github.com/JackUait/blok/commit/173f44bb06feba5db15f139a0b8e3600ecff481a) [fc19d28](https://github.com/JackUait/blok/commit/fc19d288fc4f70b90319f809700eca3a27c21bfc))
- **rename checklist to to-do list** — Changed terminology from "checklist" to "to-do list" ([931e53c](https://github.com/JackUait/blok/commit/931e53c0f7273f397a22c03ef2f4da4b83bf80c1))
- **drag & drop** — Rewrote the drag and drop system for smoother interactions ([#26](https://github.com/JackUait/blok/pull/26)) ([b5e48e1](https://github.com/JackUait/blok/commit/b5e48e199cb848df040b8f27f62091b3fe9edea6))
- **flat data model** — Changed from nested to flat structure using `parentId` and `contentIds` references ([#24](https://github.com/JackUait/blok/pull/24)) ([931e678](https://github.com/JackUait/blok/commit/931e678bde948b453a784e788641d80298633826))
- **lists: flat data model** — List items now use the flat data structure ([#25](https://github.com/JackUait/blok/pull/25)) ([4a259b4](https://github.com/JackUait/blok/commit/4a259b46e0f958a7975b5e2b43a97b5f752660e2))
- **keyboard navigation** — Added keyboard shortcuts for editing without the mouse ([#22](https://github.com/JackUait/blok/pull/22)) ([a01e2ba](https://github.com/JackUait/blok/commit/a01e2ba1b2aab46ec42b69e1ebc465e588569626))
- **list tools** — Added numbered lists, ordered (nested) lists, and to-do lists with checkboxes ([#21](https://github.com/JackUait/blok/pull/21)) ([6625fe5](https://github.com/JackUait/blok/commit/6625fe536086e8e0249d7b151c6d65c08d55c64a))
- **paragraph tool: custom configuration** — The paragraph tool supports custom configuration for placeholder text and styling ([#20](https://github.com/JackUait/blok/pull/20)) ([30b3a05](https://github.com/JackUait/blok/commit/30b3a056dc73eb921f1dc3ad583bbef0f0c82878))
- **header tool: custom configuration** — The header tool supports custom configuration for levels and placeholder text ([#19](https://github.com/JackUait/blok/pull/19)) ([74a8f72](https://github.com/JackUait/blok/commit/74a8f72b2b21bd8f0b27ecf56c90c9c206771837))
- **navigation mode** — Added arrow key navigation through blocks, separate from text editing ([#18](https://github.com/JackUait/blok/pull/18)) ([0c7dd77](https://github.com/JackUait/blok/commit/0c7dd772343f4ec7ac22df4e62a9bc068d5bda2c))
- **UX improvements** — Focus management, cursor positioning, and block interactions ([#17](https://github.com/JackUait/blok/pull/17)) ([8a37c4d](https://github.com/JackUait/blok/commit/8a37c4dd7a2ddd418e640e2bd4777e6282b3be13))

### Bug Fixes

- **translation keys: camelCase** — Converted all translation keys to camelCase ([f8858ea](https://github.com/JackUait/blok/commit/f8858eaea9dfbf370891f65f63947327a5d8fc4e))
- **translation key parsing** — Fixed nested translation key parsing ([ed114f8](https://github.com/JackUait/blok/commit/ed114f817bf9609c8fe0fa312ba80154ad758118))
- **remove redundant translation keys** — Cleaned up duplicate and unused translation keys ([142252c](https://github.com/JackUait/blok/commit/142252c0512fd4209c2e641ebe1217902191f5cb))
- **fix Russian translation** — Corrected a missing word in the Russian translation ([4c7eb8b](https://github.com/JackUait/blok/commit/4c7eb8b1e43c3dfd20062aa78e2d61c91eb41e0f))
- **fake selection display** — Fixed how fake (visual-only) selections render ([#23](https://github.com/JackUait/blok/pull/23)) ([b303aea](https://github.com/JackUait/blok/commit/b303aea0727faaddc9d3c28a8bb145f0889bed73))
- **close inline toolbar on outside click** — The inline toolbar now closes when clicking outside the editor ([0117d14](https://github.com/JackUait/blok/commit/0117d1455652a67594f9acaf91ff94223a69d265))
- **toolbar centering** — Fixed toolbar positioning to stay centered regardless of content width ([888bb1f](https://github.com/JackUait/blok/commit/888bb1f378dc90e5aecb817439dc82120d029f77))

## [0.4.1](https://github.com/JackUait/blok/compare/v0.3.1-beta.0...v0.4.1) (2025-12-16)

> This release is identical to 0.4.1-beta.0, promoted to stable status after thorough testing.

## [0.3.1-beta.0](https://github.com/JackUait/blok/compare/v0.3.0...v0.3.1-beta.0) (2025-12-03)

### Chores

- **codemod improvements** — Better pattern matching and safer transformations for the Editor.js migration ([#13](https://github.com/JackUait/blok/pull/13)) ([3514c5b](https://github.com/JackUait/blok/commit/3514c5b34072bdc2788bd934822e1ba9de85f7d4))

## [0.3.0](https://github.com/JackUait/blok/compare/v0.2.0...v0.3.0) (2025-12-02)

### Features

- **bundle paragraph and header tools** — These tools are now included by default in the core bundle ([fbf30d5](https://github.com/JackUait/blok/commit/fbf30d57403d3a3c8c0fea7f8d808327d0fcec91))

## [0.2.0](https://github.com/JackUait/blok/compare/v0.1.5...v0.2.0) (2025-12-02)

### Features

- **drag & drop** — Block reordering via the block handle (☰) icon ([e37fe12](https://github.com/JackUait/blok/commit/e37fe12fbd45ec41cd7b5023cc00f05d84b52c35))

### Bug Fixes

- **remove debug logging** — Cleaned up console.log statements and resolved performance bottlenecks ([e1bd5a17](https://github.com/JackUait/blok/commit/e1bd5a17e13a95ed880ca8f51d581e0b0cfe5d70))

### Styling

- **rebrand to Blok** — Updated logos, color schemes, and documentation ([#6](https://github.com/JackUait/blok/pull/6)) ([28a253dc](https://github.com/JackUait/blok/commit/28a253dc6524f74e8855688efcf3c93d9d3d0587))

## [0.1.5](https://github.com/JackUait/blok/compare/v0.1.4...v0.1.5) (2025-11-24)

### Refactoring

- **ESLint configuration** — Fixed ESLint setup ([9f3accba](https://github.com/JackUait/blok/commit/9f3accba9b18a4ff1983a75a423e632b33b8d4ec))

## [0.1.0](https://github.com/JackUait/blok/releases/tag/v0.1.0) (2025-11-24)

### Initial Release

- **fork from Editor.js** — Blok forked from Editor.js, preserving the block-based editing architecture
- **initial feature set** — Block management, inline formatting, slash toolbox, and plugin system
