---
paths:
  - 'src/**'
  - 'index.html'
  - 'test/playwright/**'
  - 'test/unit/styles/**'
---

## Phones and fingers

1. **Two questions, never one.** A small window: `mobile:`, `@media (max-width: 650px)`, `isMobileScreen()`. A finger: `@media (hover: none)`, with `(pointer: coarse)` for typed text. A tablet has a finger and a wide window: it gets the desktop layout and the finger sizes.
2. **One breakpoint.** `MOBILE_SCREEN_BREAKPOINT` in `src/components/utils/constants.ts`: 650 is a phone, 651 is not. `phone-breakpoint-law.test.ts` guards it.
3. **Sizes are tokens** in `src/styles/phone-tokens.css`, each with its job beside it. `phone-token-law.test.ts` fails on a size written by hand. The playground's Mobile page shows them.
4. **A desktop number never changes for a phone.**
5. **Hover shows nothing that a finger needs.** Without hover it is always shown.
6. **A tap acts, a long press lifts, a finger that moves first scrolls, a second finger ends a drag.** `src/components/utils/touch-hold.ts` is the only long press.
7. **The page never scrolls sideways, and zoom is never locked.**
8. **Emulation does not prove a real phone.** Say which were tried.
9. **Files, bookmarks and audio keep Blok's own drawings on a phone** (USER, 2026-12-24). Do not redraw them after another app.
10. **By touch the tools of text stand in one bar over the keyboard** (`mobile-bar.ts`). The tools of selected text take its place. A phone held by a finger (`isPhoneTouch()`, the same query in CSS) shows no + and no handle beside any block (USER, 2026-12-28). A small window with a mouse keeps both and has no bar.
11. **Every block has its menu by a still hold of 500 ms.** A table cell gives the table, the text line of a callout the callout. Text has it through the bar too, a block with no text through a button on it, a divider or spacer through a tap, columns through a row in the menu of a block inside.
12. **Before and after any block a new one can be added by touch,** also beside a locked one: the + of the bar, or "Insert above" and "Insert below" in the menu.
