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
10. **By touch the tools of text stand in one bar over the keyboard** (`mobile-bar.ts`). The tools of selected text take its place. In a small window with no mouse, no buttons stand beside a block with text. With a mouse connected (`any-hover: hover`) they stay.
11. **Every block has a way to its menu by touch.** Text: the bar. A block with no text: a button on it. A divider or spacer: a tap. Columns: a row in the menu of a block inside. Any other keeps + and the handle. `mobile-block-buttons.spec.ts` lists the blocks that hold blocks.
