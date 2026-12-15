# Keyline

Blok's editor icons form one light line family, Keyline. Every icon is built
from the same few frames, so a circle icon, a square icon and a tall icon look
equally big. Design each icon for a menu at 20 px, not for a large
illustration. Keep silhouettes familiar and interiors open.

## Size-true rules

These rules are binding for every drawing.

Each icon has two exports:

- `Icon<Name>20` is the 20-unit drawing. Use it at 20 and 24 px.
- `Icon<Name>16` is the icon's own 16-unit drawing. Use it at 16 px.

Never show `Icon<Name>20` at 16 px, and never show `Icon<Name>16` at any other
size. `test/unit/components/icons/icon-size-true-drawings.test.ts` pins every
drawing to the approved set in `size-true-drawings.fixture.json`. To change a
drawing, change the fixture and the source together.

An icon must look the same weight and the same size as its neighbours, in
every menu and at every size. Seven rules make that hold.

1. **Three sizes.** An icon is shown at 16, 20 or 24 px and nothing else. Use
   16 for dense rows, chips and small toolbars, 20 for menus and toolbars, 24
   for large empty states. Never set a size in between in CSS.
   One exception (USER, 2026-12-16): the page icon on page rows, page links and mentions fills its box like Notion's (`pageGlyph` in `src/tools/page/icon-node.ts`).
2. **One line weight.** The line is 1.25 px at every size. A drawing is never
   scaled to another size, because scaling changes the weight of the line.
3. **A 16 px icon has its own drawing.** It is drawn on a 16-unit canvas with
   the same 1.25 stroke. It is the 20 drawing with detail removed and gaps
   opened, not a new idea. It has at most three features. A group of dots counts as one.
4. **Fill the box.** The ink of a full-size drawing spans 13.5 to 15.3 units on
   its longer side on the 20 canvas, and 11.5 to 13.3 on the 16 canvas. Chevrons,
   pause, play, the small text-size mark, the "Small" arrows, the thick close
   and the table's dot grips are small on purpose. So is the find bar's row:
   its arrow is 9 units wide on an 11-unit shaft, its small close spans 9
   units, as wide as the arrow, and its Replace loop is 12 units, a little
   more than the arrow. A diagonal mark is shorter:
   the cross spans 11 units of geometry (9 on the 16 canvas), and a diagonal
   arrow or line spans 11.5 (9.5 on the 16 canvas).
5. **Centre on the box.** The ink box sits on the centre of the canvas, within
   0.4 units. The play triangle keeps its nudge to the right.
6. **One frame per family.** Icons that stand for the same kind of thing share
   one frame and one construction. Every screen icon is the landscape panel.
   Every page and file is the folded sheet. Arrows share one head. Check a family in a
   row at true size, not one icon at a time.
7. **Ink budget.** A drawing covers at most 25% of the 20 canvas and 30% of
   the 16 canvas. A heavier one loses a detail. Filled twins and the table
   header bands are exempt. The cap only stops outliers; the gap rule is what
   keeps a small icon open.

### The 16 canvas

| Part | Rule |
| --- | --- |
| Canvas | `viewBox="0 0 16 16"`, width and height 16 |
| Stroke | 1.25 units, `currentColor`, round caps and joins |
| Live area | x/y 2–14; coordinates snap to 0.25, prefer .0 and .5 |
| Circle | Center (8, 8), radius 5.5 |
| Square | x 2.5, y 2.5, 11 × 11, radius 2 |
| Landscape panel | x 2, y 3.5, 12 × 9, radius 2 |
| Sheet | x 3.5, y 2, 9 × 12, radius 1.5, a solid fold to x 9.5, y 5 |
| Dots | Radius 1.25 when the dots are the whole icon. Accent dot radius 1 |
| Gaps | Separate strokes at least 1.5 clear apart (2.75 centre to centre) |

The wider gap is what forces the simpler drawing. Drop the second hill, the
sun dot, the extra row, the inner tick. Keep the one or two things that make
the icon recognisable.

### Why these rules exist

One 20-unit drawing used to be scaled to 17 different pixel sizes, from 12 to
24 px. Its line landed anywhere from 0.8 to 1.5 px, so the same family looked
thin in one toolbar and bold in the next. At 16 px the gaps closed and detail
clotted. About 50 drawings also filled less of the box than their neighbours.

## Construction

| Part | Rule |
| --- | --- |
| Standard canvas | `viewBox="0 0 20 20"`, width and height 20 |
| Stroke | 1.25 units, `currentColor`, round caps and joins |
| Live area | x/y 3–17; coordinates snap to 0.25 |
| Circle | Center (10, 10), radius 7 |
| Square | x 3.5, y 3.5, 13 × 13, radius 2.5 |
| Landscape panel | x 3, y 4.5, 14 × 11, radius 2.5 (table, image, callout, views, layouts) |
| Divider in a frame | Stops 0.5 short of the frame's edge at each end, so its round cap stays inside the frame's stroke |
| Sheet | x 4.5, y 3, 11 × 14, radius 2, with a folded corner (`M11 3v2.5a2 2 0 0 0 2 2h2.5`). Every page and every file, as in Notion. Its content sits under the fold: a page has two equal lines (y 11.75 and 14.25, x 7.25–12.75), a Word file three. An empty page is the bare sheet, an alias of `IconFile` |
| Inner content | Inside a panel: x 5.5–14.5, y 7–13. Small inner rects use radius 1.5 |
| Chevron | 3.5-unit arms at 90°, e.g. `M8.25 6.5 11.75 10l-3.5 3.5`; rotate or mirror the same skeleton |
| Disclosure triangle | The toggle's arrow, Notion's caret: on the 16 canvas corners 7.111 wide and 8.292 tall, tip at (11.937, 8), so the ink is 8.361 by 9.541. The 20 is the same shape 1.25 times larger, tip at (15.077, 10). Filled; an empty toggle removes the fill with CSS, so fill and stroke are both `currentColor` |
| Arrow | 13-unit shaft (x 3.5–16.5) with a 3.5-unit 90° head. Short arrows: an 8-unit shaft. The small arrow, used next to the small close, has an 11-unit shaft (y 4.5–15.5) and a 9-wide head with 4.5-unit arms. The timeline's small arrows are the exception: a 12.5-unit shaft and 5.5-unit head, so they still read in a 14 × 12 px box |
| Plus, cross | Plus and minus 13 long (3.5–16.5); cross 11 per axis (4.5–15.5). The small close, used next to the small arrows, is 9 per axis (5.5–14.5) |
| Dots | Accent dot radius 1. Radius 1.25 when the dots are the whole icon (more menu, block grip). The table's grip and cell-menu dots are 1.0625, 4 apart, as in the reference |
| Type | Lone letters (heading, text, underline) run from 3.5 to 16.5. An H with a numeral: cap 4, baseline 16, stems at x 3.5 and 9.5. Heading numerals sit in x 12.75–17, y 8.75–16 at the same 1.25 stroke |
| Toggle headings | A triangle as big as the toggle list's, at x 3–5.75, H stems at x 8 and 11.5, numerals in x 14–17, y 10.5–16. The numerals are shorter than a heading's, as in the 16 |
| Lists | Bulleted, checklist, numbered and toggle lists share two rows at y 5.75 and 14.25, rules from x 10 to 16.5. The numbered list's 1 and 2 are 5.5 tall (4.5 on the 16 canvas) |
| Digits | Open forms: no closed counter smaller than the line. The 4 is open at the top; its stem starts below the apex of its diagonal. The flag of the 5 stands clear of its bowl. The 2 runs from its bowl to its foot in one curve; the 3 is two bowls; the 6 is one swept stem into its bowl, with no hook |
| Digit bowl | The 2, 3, 5 and 6 of one icon share one bowl: radius 2 in a heading (1.75 on the 16 canvas), 1.5 in a toggle heading (1.31 on the 16 canvas). Superscript and subscript use the heading's 2 |
| Pencil | Every pencil is `IconPencil`'s: a 45° body, a flat cap with round corners, a band across the body. `IconPencilLine` is that pencil moved up 0.25, its tip on a baseline. The form's pencil is the same construction, small |
| Table | One row line at y 10 and a column at x 7.5, each 0.5 short of the frame. A header row or column is its band filled solid, as in the table menu |
| Gaps | Neighboring features at least 2.25 apart centre to centre (one stroke of clear space) |

These are key shapes. They do not mean every icon must sit in a box. A document
is tall, a screen is wide. A disclosure chevron is deliberately smaller than
a framed tool icon.

Use one path per continuous stroke. Do not draw a shared edge twice.

Solid fills are allowed only where they carry meaning: accent dots, play and
toggle triangles, the quote marks, the header band of the table header icons,
the pupil under the slash of the hidden eye, the small star of the sparkles,
and the filled state of a twin (star, pin, checkbox, the Clear contents disc). A filled twin is the same outline with `fill="currentColor"` added,
so both states are the same size. Never use a solid bar or panel for structure.
Do not use opacity tints, gradients, font glyphs, embedded images, or external
SVG references.

The quote marks are one filled shape each: a round bowl with a tail that
tapers to a point. Draw the bowl and the tail as one outline, so no seam shows
where they meet.

## Canvases and weight

- `Icon<Name>20`: 20-unit canvas, 1.25 stroke, intrinsic width and height 20.
- `Icon<Name>16`: 16-unit canvas, 1.25 stroke, intrinsic width and height 16.
- Four overlay icons (`IconImageBroken20`, `IconUploadFailed20`,
  `IconLinkExternal20`, `IconArrowDownLine20`) have no intrinsic width or height
  on their 20-unit drawing, because the overlay's CSS sizes them.
- The digit in a 16-unit toggle heading uses a 1.1 stroke. A triangle, an H
  and a digit share 16 units there, and the lighter digit stays open. Nothing
  else may use another weight.

Two names may be one drawing only as an alias (`export const IconRowGrip20 =
IconMenu20`), listed with a reason in
`test/unit/architecture/icon-no-duplicate-drawings.test.ts`.

Do not change a published icon's intrinsic dimensions to fix a drawing.
Adjust its geometry instead.

## Authoring

1. Find the closest relative in `index.ts`. If an existing icon already draws
   what you need, import that one. The same export may be used in as many
   places as it fits. A second name for one drawing is rejected by
   `test/unit/architecture/icon-no-duplicate-drawings.test.ts`. Otherwise reuse
   its frame, arrow, numeral, or circle before drawing a new one.
   Heading/toggle numerals follow the Digits rules. Script numerals are the
   heading's 2.
2. Draw the fewest features that clearly explain the action. Look at the
   result without its label. Neighboring icons must remain distinguishable.
3. Export an SVG string from `index.ts`, built from the shared parts at the
   top of the file where it has them (see "Kin parts"). Keep paint inside the
   SVG: `fill="none"`, explicit `stroke="currentColor"` on stroked shapes, and
   `fill="currentColor"` on solid accents.
4. Add `aria-hidden="true"` and `focusable="false"` to the root. The enclosing
   control supplies its accessible name.
5. Add the name to `iconGroups` in the playground's `index.html`.
6. Run `node scripts/generate-icons-dts.mjs` after adding, removing, or
   renaming an export. Never rename a public icon just to refresh its drawing.
7. Add a test for the relationship the new drawing relies on, such as matching
   frames, shared numeral geometry, or the gap between two outlines.
8. Place the icon in its kin groups. See "Kin parts" below.

## Kin parts

Icons share parts: frames, chevrons, arrowheads, dots, digits, the letter H.
A shared part is drawn the same in every icon that has it.
`test/unit/components/icons/icon-kin.json` lists every kin group, and
`icon-kin-law.test.ts` holds every icon to it.

When you add or change an icon:

1. Put its name in one meaning group in `icon-kin.json` (`meaning`). A
   meaning group holds icons for related ideas: arrows, files, the player.
   The law fails until every icon is in exactly one.
2. Find the kin groups its neighbors use, and reuse those parts. Draw them
   with the shared parts at the top of `index.ts`, never by copying text:
   - a part in the same place in another icon of the same size: interpolate its
     constant (`${LANDSCAPE_PANEL_20}`, `${LETTER_H_16}`). A part two icons now
     draw the same becomes a new constant;
   - a chevron, an arrowhead or a right-angle corner: `chevron(x, y, toward, arm)`;
   - an x: `cross(cx, cy, half)`;
   - a grip, accent or small dot: `dot(cx, cy, 'grip' | 'accent' | 'small')`.
   Mark every builder call `/*#__PURE__*/`, so an unused icon still drops out of
   the bundle. A 16 and a 20 drawing never share a constant.
3. A part that must differ goes in the group's `kept`, with the reason. A part
   that only looks alike goes in `unrelated`, with the reason.
4. A part that two icons now share gets a new group: `name`, `size`, `kind`,
   `reference`, `part` (where the reference draws it), and `members`.
5. Changing a reference part changes the whole group. Redraw every member in
   the same change.

| Kind | A member matches when |
| --- | --- |
| `shape` | its part has the reference's size and shape; it may move, turn or mirror. Members listed in `scaled` keep the shape at another size |
| `lines` | each reference line sits in exactly the same place |
| `dot` | its solid dot has the reference's radius |
| `glyph` | the strokes of one path, compared whole (the 4 is a bar and a stem) |

`icon-shared-parts-law.test.ts` holds the source to this: an element or stroke
that two icons of one size write the same must be a shared part, a shared
part is never pasted back as text, and no chevron, x or standard dot is
written by hand. The build splits each shared part into its own module
(`scripts/vite-plugin-split-icons.mjs`), so a chunk loads only what it draws.

A member may be off by at most 0.05 units. The law also fails on a near miss:
a part within 0.25 of a `shape` group's reference, or a dot within 0.15 of a
`dot` group's radius, in an icon the group does not list.

## Copies and couplings

Some drawings are copied or reached into outside this file. Change them
together:

- `src/shared/tool-classes/page.ts`: `PAGE_FALLBACK_ICON` equals `IconPage20`
  and `PAGE_LOCK_ICON` equals `IconLock20`. The Go server embeds them, so rebuild
  its runtime bundle and the documents fixture after a change.
- `src/styles/field.css` draws `IconSearch20` as a mask; `src/styles/checklist.css`
  draws `IconCheck16` at its own size.
- `src/components/utils/volume-icon.ts` rebuilds the two wave arcs of
  `IconPlayerVolume20`; keep them as two absolute arcs.
- `src/components/modules/assistant/skill-icons.ts` names each shape of the
  `IconAskAi*` icons in order and draws extra strokes on their grid.
- `src/styles/assistant.css` hides `IconCheck20` with a dash at least as long as
  its stroke.
- `src/tools/file/ui.ts` splits `IconDownload20` at its tray (`M3.5 13`).
- `src/tools/page-link/index.ts` cuts the link arrow out of the page icon with
  `IconArrowDiagonalSmall16` itself, its `stroke-width="1.25"` swapped for a wider line.
  Keep that attribute written once, as is.
- `IconPaintRoller20`'s first `rect` is the colour chip the marker tool fills.
- `IconTrash20` keeps `data-blok-icon-lid` and `IconEmojiDice20` keeps its
  `data-blok-dice-*` hooks for their animations.

## Review

Open `/icons` in the playground. Use the size controls to compare the whole
group at 16, 20 and 24 px. Then inspect individual icons in the lightbox.
Check light and dark backgrounds. Large previews help find rough curves.
Small previews decide whether the icon works.

Ask:

- Does it have the same apparent weight as its neighbors?
- Are openings still visible at 16 px?
- Do repeated parts match their relatives?
- Is its meaning clear without adding tiny decorative details?
- Do custom host colors work without relying on surrounding SVG CSS?

`test/unit/components/icons/icon-line-system.test.ts` checks every exported
icon's grid, paint and allowed stroke weights. The type, layout and media
tests check relationships within each family. Mechanical checks prevent
drift. They do not replace looking at the actual pixels.

This guide covers editor-owned icons. Host-supplied toolbox icons, brand
marks, keyboard keycaps and the docs site's separate React icons are not
rewritten or constrained by this contract.
