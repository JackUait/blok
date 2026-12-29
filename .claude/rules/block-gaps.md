---
paths:
  - 'src/**'
  - 'index.html'
  - 'test/playwright/**'
  - 'test/unit/styles/**'
  - 'test/unit/architecture/**'
---

### Block gap rules
The space between blocks follows Notion (USER, 2026-12-11), measured pair by pair, on the page and inside containers. It holds for every block, now and in future.

1. **Spaces add up.** Every block keeps a space above and a space below what it shows (its text line, a card's edge, a line, a picture). The gap between two blocks is the first one's space below plus the next one's space above. Never a margin on a tool's root: margins collapse.
2. **The spaces**, above / below: paragraph, list items, toggle 10.5 / 10.5; heading 1 33.5 / 10; heading 2 and toggle heading 29.5 / 9.7; heading 3 25 / 9.5; quote, callout, code, image, video, audio, bookmark, embed 8 / 8; file 9 / 9; divider 6 / 6; table 16 / 32; contents 14.5 / 15.4; page link 9.1 / 6; a column list has 12px padding.
   An inline equation, inline code or a page mention never makes its line taller (USER, 2026-12-14). A tall one overhangs the line, as in Notion.
   A database (USER, 2026-12-14) keeps 5.9 above its title text. Below depends on the view: numbers run text to text. An empty list's New page text sits 17.11 under the title text; with rows, the first row's text sits 18.11 under it, rows 15 apart, New page 14 under the last row. The New page text sits 21.5 over the next paragraph's text. A board keeps 16 under its columns. A calendar keeps no room under its last week: 11 to the next paragraph's text. A table's body rows are 38 apart, text top to text top; a table and a timeline keep their own room below.
   Phone: a database's table rows are 45 and its timeline rows 44, a week of its calendar is 60, and a list row holds the name on one line with the values under it.
   A gallery card's preview is 16:9 of the card's width, and its name starts 11px in (USER, 2026-12-14).
   Phone: a level 4 heading keeps 21 above, 4 less than on a desktop. Heading sizes on a phone, levels 1 to 4: 24, 20, 18.72, 17.6.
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
   - A column list nests like any other child (USER, 2026-12-14). Under a paragraph or list item it starts one indent step in and keeps its gutter. Its own blocks keep their own spaces.
6. **Side to side.** The text column is 8px into Notion's 720 block and 704 wide, as in Notion (USER, 2026-12-15): the content box is 708 (`--max-width-content`) and text sits 2px inside it. The ⋮⋮ handle ends 18px before the text. List text starts 30px in, and each nested level adds 32. A numbered item keeps its text at 30 whatever its number: 10. and 100. hang out to the left (USER, 2026-12-14). Toggle children start 2px past the title text. A nested block ends 6px further in per level, as Notion's 720, 682, 644 boxes: a wrapping slot pads its end (a callout's child ends 21px in, a quote's 22), a flat child's holder takes `margin-inline-end`. The quote bar sits on the text edge, with the text 22px past it. A callout's card starts on the text edge (USER, 2026-12-14). A callout's text starts 45px in; its emoji is 16.8px, in a 20x26 box 16.59px in. A picture is 704px wide; an upload narrower than that keeps its own width, never under 10% (`ImageData.width`). A paragraph's child starts 30px in per level (USER, 2026-12-14), set by `--blok-block-indent-step`. Dragging sideways steps by the same indent the block will land at (USER, 2026-12-14).
   - Columns: 46px between two column boxes, as in Notion, with the text 8px into each box. The box is the content plus 6px on each side, so `--blok-column-gutter` is 58px (content to content). Saved ratios do not change.
   - Phone: 24 on both sides of the editor (`--blok-phone-gutter`), so text starts 26 from the window and ends 26 before it.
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
