---
paths:
  - 'src/components/icons/**'
  - 'test/unit/components/icons/**'
  - 'types/icons.d.ts'
  - 'index.html'
---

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

The dev playground (`index.html`) has a `iconGroups` object that groups icons into named categories for the `/icons` gallery tab. **This list is manually maintained.**

**Rule: whenever you add a new icon to `src/components/icons/index.ts`, you MUST also add its export name to the appropriate group in `iconGroups` in `index.html`. Place it in the most fitting existing category, or create a new named category if none fits.**

**Rule: after adding/renaming/removing an icon, run `node scripts/generate-icons-dts.mjs` to regenerate the published `types/icons.d.ts` (self-contained declaration; see the Published-types law under Types). `test/unit/architecture/published-types-no-src-refs.test.ts` fails until it's in sync.**
