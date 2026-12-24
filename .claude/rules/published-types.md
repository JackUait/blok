---
paths:
  - 'types/**'
  - 'src/components/constants/data-attributes.ts'
---

## Types

**Published-types law**: `types/*.d.ts` is the hand-authored public type surface (the build emits only JS bundles — no `.d.ts` generation), so `exports` points every subpath's `types` at a file under `types/`. NO file under `types/` may re-export/import from a module that resolves into `src/`. A consumer's `tsc` follows the declaration graph from `types/`, and a `../src/...` specifier drags raw implementation `.ts` into their program — which then needs packages blok never declares as runtime `dependencies` (transitive type-only deps like `micromark-util-types`/`@types/mdast`), exploding their build with TS2307/TS7006 (this is what shipped in 0.24.0 via `react.d.ts` → `markdown.d.ts` → `../src/markdown`). To expose a value implemented in `src/`, hand-author its signature in `types/` (see `types/markdown.d.ts`) or generate a self-contained declaration (see `types/icons.d.ts` + `scripts/generate-icons-dts.mjs`) — never re-export from `../src/`. Mechanically enforced by `test/unit/architecture/published-types-no-src-refs.test.ts`.

**Hand-transcription drifts — generate instead**: every published declaration that MIRRORS a `src/` value (rather than describing a hand-authored API) must be generated + drift-tested, because transcription silently rots. `types/data-attributes.d.ts` proved it: 17 of DATA_ATTR's ~110 attributes were missing from the published type — including `nestedBlocks` (`data-blok-nested-blocks`), the container slot every nesting tool's stylesheet targets — plus one phantom key the runtime never had. Consumers typing `DATA_ATTR.nestedBlocks` got TS2339 and hard-coded the raw string. **Rule: after adding/renaming/removing a data attribute in `src/components/constants/data-attributes.ts`, run `node scripts/generate-data-attributes-dts.mjs`.** `test/unit/architecture/published-types-no-src-refs.test.ts` fails on any key/value drift.
