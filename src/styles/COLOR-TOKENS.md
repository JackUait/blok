# Color tokens

How Blok's color tokens work, and how to pick one. Blok uses Notion's color system. Notion has 755 tokens. Each token has one tier in `scripts/notion-token-tiers.json`, with the reason:

- `blok` (424): in Blok's CSS and on the playground's Design System → Colors page. Blok uses them now, needs them for a part it has, needs them for a planned feature (comments, synced blocks), or may need them.
- `dropped` (331): not in Blok. Notion app screens Blok does not have, teal (Blok does not offer it), Notion's old palette scale, and duplicates of another token.

Every token in Blok has a light, dark and high contrast value. To move a token into Blok, set its tier to `blok` and run `node scripts/generate-notion-colors.mjs`. A token Blok code reads must be `blok`; `test/unit/styles/notion-colors.test.ts` fails otherwise.

- Every token: `scripts/design-tokens.json` (name, Notion path, Notion CSS name, class, all four values, the Blok tokens that point at it, and `use`).
- When to use each token: `scripts/design-token-uses.json`. Rebuild it with `node scripts/generate-design-token-uses.mjs <notion-tokens-lab dir>`.
- The research behind these rules: `~/Packages/.blok-undo/notion-tokens-lab` (`lab/index.html`, `lab/rules.json`, `usage.json`, `ramp-rules.json`).

## Names

A Blok name reads `--blok-[color]-[part]-[strength]-[state]-[overlay]`.

- **No color word** means neutral: `--blok-text` is Notion's plain `text.primary`.
- **A color word** names that color, gray included: `--blok-blue-text`. The ten colors are gray, brown, orange, yellow, green, teal, blue, purple, pink and red.
- **Parts:** `text`, `icon`, `line` (borders and dividers), `fill` (backgrounds), `shadow`.
- **Ink strength** (text and icon): nothing = main, `soft`, `faint`, `off` (disabled), `accent`.
- **Fills:** `page`, `raised`, `soft`, `strong`, `hover`, `accent`, `accent-soft`.
- **Lines:** `line`, `line-soft`, `line-strong`, `line-accent`.
- **`on-accent`** goes on a solid accent fill. It is Notion's "inverse".
- **`-overlay`** is the see-through version, to lay over any surface. It is Notion's "Translucent".
- **States:** `-hover`, `-pressed`.
- **Scales:** `--blok-blue-1` … `--blok-blue-17`, light to dark. Notion's older scale keeps its steps: `--blok-palette-blue-500`.
- Whole words only, no abbreviations. Transparency is not part of the name.

### How a Blok name maps to Notion

Notion's full name is a path in its theme: `[color].[part].[role]`, e.g. `blue.text.primary`. Then come the older `palette.<color>.<step>` and component names like `tableRowHoveredBackground`.

- Notion's CSS name cuts every word of the path to its first 3 letters: `blue.text.primary` → `bluTexPri`. This holds for 749 of 755.
- Notion's prefix says only where the color is see-through:
  - `--c-`: solid in both themes (409 tokens).
  - `--ca-`: see-through in both (207).
  - `--cl-`: see-through in light only (76).
  - `--cd-`: see-through in dark only (63).
- `lab/plain-names.json` holds the full Notion → Blok map. All 755 Blok names are unique.

| Notion | Blok |
| --- | --- |
| `text.primary` (`--c-texPri`) | `--blok-text` |
| `text.secondary` | `--blok-text-soft` |
| `text.tertiary` | `--blok-text-faint` |
| `text.disabled` | `--blok-text-off` |
| `text.inversePrimary` | `--blok-text-on-accent` |
| `background.primary` | `--blok-fill-page` |
| `background.interactiveTranslucent` | `--blok-fill-hover-overlay` |
| `border.strong` | `--blok-line-strong` |
| `blue.background.tertiaryTranslucent` | `--blok-blue-fill-strong-overlay` |
| `palette.blue.500` | `--blok-palette-blue-500` |

## How the colors are built

Notion ships all 755 as plain hex values. No token refers to another.

- **Scales.** Each of the 10 colors has one scale of 17 steps, the same for light and dark. Step n has the same OKLCH lightness in every color (L 1.00, .98, .97, .95, .91, .86, … down to .24). The hue is the color's own.
- **Roles.** Every `<color>.<role>` token points at one step of its color's scale. The step is the same for all 10 colors, and different in dark. The table lists the step most colors use (from `ramp-rules.json`):

  | Role | Light | Dark |
  | --- | --- | --- |
  | `background.elevated` (raised) | 1 | 15 |
  | `background.primary` (page) | 2 | 17 |
  | `background.interactive` (hover) | 3 | 16 |
  | `background.secondary` (soft) | 4 | 14 |
  | `background.tertiary` (strong) | 5 | 12 |
  | `background.accentSecondary` (accent-soft) | 9 | 9 |
  | `background.accentPrimary`, `text/icon/border.accentPrimary` | 10 | 10 |
  | `text.primary`, `icon.primary` | 13 | 4 |
  | `text.secondary` | 11 | 11 |
  | `text.tertiary` | 8 | 12 |
  | `text.disabled`, `icon.disabled` | 7 | 13 |
  | `text.inversePrimary`, `icon.inversePrimary` | 2 | 2 |
  | `text.inverseSecondary`, `icon.inverseSecondary` | 6 | 6 |
  | `icon.secondary` | 11 | 8 |
  | `icon.tertiary` | 8 | 11 |
  | `border.secondary` (line-soft) | 4 | 15 |
  | `border.primary` (line) | 5 | 14 |
  | `border.strong` (line-strong) | 6 | 12 |
  | `border.inversePrimary` (line-on-accent) | 12 | 12 |

  A few colors sit one step off (for example `icon.secondary` in dark). `ramp-rules.json` has the exact counts.
- **Neutral roles** (no color word) are gray in hue but have their own steps. `--blok-text` is gray step 15 in light; `--blok-gray-text` is step 13.
- **Translucent.** Each `-overlay` token is its solid twin written as transparency over the page background. Use it when the surface under it can vary.
- **Aliases.** Some tokens have the same value as another in both themes. Example: the four `accentPrimary` tokens of a color are one value, and `icon.primary` equals `text.primary`. Pick the one whose name says your part.
- **Palette.** `--blok-palette-*` and `--blok-select-light-gray-*` are Notion's older raw scales. Component colors point at them. A new part takes a role token instead.
- **Standalone.** Component colors with their own values: shadows, glass, focus rings, pills, marketplace and home cards.
- **Counts by class:** base 325, alias 149, translucent 87, standalone 194.

### High contrast

- Every token has a high contrast value, in light and dark. A token takes Notion's own value where Notion has one (384 tokens). The other 371 get one from the contrast rule (`scripts/lib/contrast-rule.mjs`). For some, the rule keeps the normal value, such as a page fill.
- `hcSource` in `scripts/design-tokens.json` says where each value came from: `notion` or `derived`. `scripts/notion-colors.json` keeps only Notion's values, so a derived value never feeds the rule.
- A Blok-own token takes the high contrast values written in `scripts/blok-own-color-tokens.json`, or the contrast rule's when none are written.
- A component never declares a color of its own, so it never needs a high contrast twin: it reads tokens, and they carry their own high contrast values.
- The switch is the `data-blok-contrast` attribute on `<html>`: `"high"` or `"normal"`.
- With no attribute, Blok follows `@media (prefers-contrast: more)`.
- The config key is `contrast?: 'auto' | 'high' | 'normal'` (default `'auto'`). It works like `data-blok-theme`.

## How to use them

Find the job, take its token. Each job below is what Notion paints with that token. The evidence (paint counts, Notion code keys) is in `lab/rules.json`.

| Job | Token |
| --- | --- |
| Main text: content, titles, selected tab, current item | `--blok-text` |
| Supporting text: descriptions, sidebar labels, text beside an icon | `--blok-text-soft` (in Blok: `--blok-text-secondary`, see below) |
| Quiet text: metadata, captions, section labels, search placeholder | `--blok-text-faint` |
| Disabled controls, separators | `--blok-text-off` |
| Placeholder in an editable field | `--blok-text-off-overlay` |
| Text on a solid dark or accent fill (tooltip, primary button) | `--blok-text-on-accent` |
| Second line or shortcut hint in a tooltip | `--blok-text-on-accent-soft` |
| Accent text | `--blok-text-accent` |
| Most icons: chevrons, page icons, close, toolbar | `--blok-icon-soft` |
| Quieter icons: toggles, option icons, expand arrows | `--blok-icon-faint` |
| Strong icons: property icons, logo | `--blok-icon` |
| Disabled icons | `--blok-icon-off` |
| Accent icons: toggle arrows in headings, status dots | `--blok-icon-accent` |
| Page and app canvas, inputs, cards on a gray area | `--blok-fill-page` |
| Sidebar, database surface, popover paper, headers | `--blok-fill-soft` |
| Badges, pills, skeletons, drag handle | `--blok-fill-strong` |
| Raised surfaces: cards, popups, buttons | `--blok-fill-raised` |
| Tooltips and other dark surfaces | `--blok-fill-accent` |
| Hover on a row, menu item, sidebar item, tab; the current sidebar item | `--blok-fill-hover-overlay` |
| Hover on a neutral button or card | `--blok-fill-soft-overlay` |
| Press on a neutral button, skeleton shimmer | `--blok-fill-strong-overlay` |
| Card and input outlines, database grid | `--blok-line` |
| Table cell lines | `--blok-line-soft-overlay` |
| Section dividers, sidebar edge, table header row | `--blok-line-soft` |
| Control outlines: buttons, search field, select | `--blok-line-overlay` |
| Breadcrumb separator, quote bar, strong dividers | `--blok-line-strong` |
| Scrollbar thumb and track, radio circle | `--blok-line-strong-overlay` |
| Database freeze divider: the gray line after the frozen columns, at rest and while dragged | `--blok-palette-gray-200` |
| Popups and menus | `--blok-shadow-outline-lg` |
| Tooltips, page cards | `--blok-shadow-outline-md` |
| Small cards, grouped buttons, text inputs | `--blok-shadow-outline-sm` |
| Modal dialogs | `--blok-shadow-outline-scrim` |
| Selected or raised item without a ring | `--blok-shadow-base-sm` |

What each color means:

| Meaning | Token |
| --- | --- |
| Error, destructive action, stop | `--blok-red-text-accent`; small text on a menu row: `--blok-red-text-destructive` |
| Warning, pending | `--blok-yellow-fill-page` |
| Success, connected | `--blok-green-text-accent` |
| Link, primary action, selection, focus | `--blok-blue-text-accent` (in Blok: not for selection, see below) |
| Light warning, type error, temporary filter | `--blok-orange-text-soft` |
| Automation, code, paused | `--blok-purple-text-soft` |

Inside a colored part (a tag, a board column, a colored button), swap the color word for the part's color. These hold for all 10 colors:

| Job | Token (blue shown) |
| --- | --- |
| Tag text | `--blok-blue-text` |
| Tag fill; press on a colored button | `--blok-blue-fill-strong-overlay` |
| Hover on a colored button | `--blok-blue-fill-soft-overlay` |
| Board column fill | `--blok-blue-fill-page-overlay` |
| Board card on a colored column | `--blok-blue-fill-raised` |
| Number bar and ring | `--blok-blue-icon-accent` |

Selection is blue in Notion's system: a selected option or active chip outline is `--blok-blue-line-accent`. Blok does not follow that: a selected or current item is never blue (see below).

## Overrides, Blok-own tokens and theme scopes

- **Override**: a standing decision that changes a Notion token's value for its whole job. `scripts/notion-color-overrides.json`, with the reason. Notion's value stays in `scripts/design-tokens.json` under `override`.
- **Blok-own token**: a job Notion has no token for, or a decision that cannot change a shared token. `scripts/blok-own-color-tokens.json`, with the reason and all four values. Its name follows the pattern with a job word: `--blok-[color]-[part]-[job]-[state]-[overlay]`, e.g. `--blok-blue-fill-selection-overlay`, `--blok-red-text-destructive`, `--blok-<color>-text-deep`.
- **Private variable**: a value set per element at runtime (a file's hue, a pen color, a presence color) is `--_blok-*`, not a token. Its default reads a token.
- **Theme scope**: `data-blok-theme-scope="dark"` or `"light"` on an element keeps its subtree in that theme on any page, high contrast included. The image editor, the lightbox and the video's overlays are dark. A control over a picture takes the theme of the picture under it.
- All of them come from `node scripts/generate-notion-colors.mjs`, which also writes the Tailwind keys (`src/styles/color-theme.css`): every token has the class named after it, e.g. `text-text-soft`, `bg-fill-hover-overlay`.
- Names removed in the rename, and what replaced each: `src/styles/COLOR-TOKEN-MIGRATION.md`.

## A part Notion does not have

1. Name the part's job in plain words: "quiet label", "hover on a row", "card outline".
2. Find that job in the tables above. Take its token.
3. If the part is colored, take the same role in the part's color: `--blok-<color>-...`.
4. No job fits? Read `scripts/design-token-uses.json`. Every token has a sentence there.
5. A hover or press is not a new token. Write it from the part's own token with the hover formula (see Hover and press).
6. Never write a raw color. `test/unit/architecture/raw-color-law.test.ts` fails on a new hex, `rgb()`, `hsl()` or `oklch()` in a CSS declaration or a Tailwind `[...]` class outside the token sheets. It does not see named colors, Tailwind palette classes (`bg-red-500`) or colors set from TS (`el.style.color = ...`). Those are still banned; the law just cannot catch them yet.
7. Prefer a role token over a palette step or a component color. Component tokens (pills, marketplace, home cards) belong to Notion's app; use one only for that exact part.

## Hover and press

Notion stores few hover colors. Most hovers are computed from the part's own color by one function in Notion's code. The facts below come from that function (module 133251 in Notion's JS) and from the live hover sweep (the lab's `hover-n/` and `lab/hover.json`).

### The function

Notion's `adjust({ color, hoveredAdjustmentFactor = 1, pressedAdjustmentFactor = 2 })` returns `{ hovered, pressed }`. `factor` is 1 for hover and 2 for press.

- **See-through color:** raise the alpha. `rgb(from C r g b / calc(alpha * (1 + 0.5 * mult * factor)))`. Hover is alpha ×1.5, press ×2.
- **Solid color:** move the lightness by 5. `hsl(from C h s calc(l + dir * mult * 5 * factor) / alpha)`. Hover moves 5, press 10.
- **Direction (`dir`):** -1 in light (darker), +1 in dark (lighter). So a solid hover always moves toward more contrast. A part may force "lighten" or "darken".
- **Multiplier (`mult`):** 1 normally, 3 in high contrast. High contrast makes hover alpha ×2.5 and press ×4; a solid hover moves 15 and press 30.
- **"Use color as hovered":** some parts (41 in Notion's code) set the multiplier to 0. They do not change on hover, except in high contrast.
- Other overrides seen in Notion's code: press factor 1 (9 parts), hover factor 0.5 (3), "lighten" (5), hover 2 and press 4 (1).

### What Notion does, measured

Counts are hover changes in the live sweep.

- **Rows** (menu items, sidebar items, tabs, list rows): 5359. They fill with `background.interactiveTranslucent`, a stored token, not the function. The current sidebar item has the same fill at rest.
- **See-through button fills** hover by the alpha ×1.5 formula: 103 neutral (`background.interactiveTranslucent`), 14 (`background.secondaryTranslucent`), 10 blue (`blue.background.secondaryTranslucent`).
- **Solid blue button:** 75 + 51. Lightness -5 in light, +5 in dark.
- **Icon buttons** (close sidebar, add reaction): 77 `gray.background.secondaryTranslucent`, 79 gray `interactiveTranslucent`.
- **Stored button hovers:** 61 `buttonHoveredBackground` (dialog Close and Cancel), 26 `whiteButtonHoveredBackground`, 58 `assistantCornerButtonBackgroundHovered`.
- **Destructive row** (Delete): 39. Its ink turns `red.text.accentPrimary` on hover.
- **Links and titles:** 42. Ink goes from `text.secondary` to `text.primary`. A colored link's ink goes to `<color>.text.accentPrimary`.
- **Cards** (marketplace, home): the line and fill move to the card color's hover tokens. A neutral card gets a `border.primary` line and a `background.secondary` or `tertiary` fill.
- **Icons in a hovered row** keep their icon token in most cases.

- **Inherited ink:** 680 changes had no rule of their own. The text took its color from a hovered parent, so the parent's rule covers them.
- **Not Notion tokens:** a few hover colors come from third-party widgets, for example the date picker's own blue (`--rdp-accent-color`). Do not copy them.

Full sweep: 235 screens, 4273 controls hovered, light and dark. Of the 115 hover, press and interactive tokens:
- 25 were seen painting a hover.
- 41 are press states. The sweep does not click, because a click can trigger Notion actions. Use the press rule: the hover step ×2.
- 17 are the per-color `<color>.background.interactive` tiers and their overlays. No free Notion screen paints them. Use them for the hover of a part filled with that color's `soft` fill.
- The rest are marketplace pills, home cards and AI chat buttons in other colors. They follow rule 5.
Per-token status: `~/Packages/.blok-undo/notion-tokens-lab/hover-status.json`.

### Blok rules

1. A row-like item (menu row, list row, sidebar item, tab) hovers to `--blok-fill-hover-overlay`, as in Notion. Press is the same color with the alpha ×2.
2. A control with its own fill hovers by the function. A see-through fill: alpha ×1.5, press ×2. A solid fill: lightness 5 toward contrast, press 10. Never add a new hover token for it.
3. High contrast multiplies the step by 3.
4. A text link's ink goes one strength up on hover (`soft` to main). A destructive row's ink is `--blok-red-text-destructive`, at rest and on hover (see the contrast floor below).
5. A colored part (pill, card) hovers inside its own color, with that color's hover tokens.
6. A control that uses its color as hovered does not change on hover, except in high contrast.

### Writing a hover in CSS

Two helpers carry the direction and the multiplier. They are set with the theme and contrast switches:

- `--blok-hover-dir`: -1 in light, +1 in dark.
- `--blok-hover-mult`: 1 normally, 3 in high contrast.

See-through fill:

```css
.part:hover { background: rgb(from var(--blok-x) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult)))); }
.part:active { background: rgb(from var(--blok-x) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2))); }
```

Solid fill:

```css
.part:hover { background: hsl(from var(--blok-x) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 5) / alpha); }
.part:active { background: hsl(from var(--blok-x) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 10) / alpha); }
```

A part that uses its color as hovered writes `((var(--blok-hover-mult) - 1) * 1.5)` in place of `var(--blok-hover-mult)`. That is 0 normally and 3 in high contrast, as in Notion.

These are relative colors from a token, so the raw-color law allows them.

## A standing user decision beats Notion

When a user decision and Notion disagree, the decision wins. These stand today:

- **Selected and current items are not blue, but links and focus rings are.**
- **Switch on stays blue.** A switch's on track is `--blok-blue-fill-switch`, blue in both themes.
- **Warm grays.** Secondary text is `#6b6a65`: `--blok-text-soft` takes it in light (an override). Rows hover to Notion's `--blok-fill-hover-overlay`, a warm gray itself. `test/unit/styles/warm-gray-light.test.ts`.
- **No blue selected states.** A selected or current item is never blue. Use a neutral plate (`--blok-fill-strong-overlay`, or `--blok-fill-hover-overlay` for a row) and primary ink (`--blok-text`, `--blok-icon`). `test/unit/styles/selected-state-neutral.test.ts`.
- **Icons are never half-transparent.** No `-overlay` token and no alpha color as an icon's ink. The ink itself is the icon token for the job in the table above (USER, 2026-12-15).
- **Toolbar ink is an exact Notion copy.** The block toolbar's + and drag handle use `--blok-icon-faint` (`#ada9a3`).
- **Find bar icons** use `--blok-icon-find`, one solid gray in both themes.
- **Callout deep ink.** Text on a filled callout or a colored table cell uses `--blok-<name>-text-deep`. `test/unit/styles/callout-deep-ink.test.ts`.
- **The code card stays as it is.** Do not restyle it to Notion's. It reads `--blok-fill-code`, `--blok-line-code` and `--blok-text-code-<role>`.
- **Held table add bar.** A held add-row or add-column bar moves the lightness of `--blok-fill-raised` by 20/3, not the press rule's 10: Notion's 238 on white (USER, 2026-12-21). `test/unit/styles/table-card-look.test.ts`.
- **Field focus ring.** Every keyboard focus ring reads `--blok-blue-line-focus` (`#2383e2` light, `#4c9fff` dark). `test/unit/styles/focus-ring-token.test.ts`.

A new decision goes in this list, with its test.

## Text keeps 4.5:1 contrast

Small text must keep a 4.5:1 contrast with its fill, even where Notion's token is paler. Keep Blok's darker value then.

- **Destructive menu text** stays `#c93636` light and `#fb5d5d` dark (`--blok-red-text-destructive`). Notion's `--blok-red-text-accent` (`#e56458`) is 3.3:1 on white.
- **Text on a blue button** stays white: `--blok-blue-text-on-accent` takes `#ffffff` (an override). Notion's `--blok-text-on-accent` (`#f0efed`) is 3.4:1 on `#2383e2`.
- **Filled buttons with white text** keep a darker fill: `--blok-blue-fill-button` (the database New button) and `--blok-red-fill-button` (the Delete confirmation row).
- **Quiet text** (`--blok-text-faint`) takes `#706f6c` light and `#9b9a97` dark (an override). Notion's `#a19e99` is 2.6:1 on white. `#706f6c` still keeps 4.5:1 on a hovered row.
- `test/unit/styles/notion-colors.test.ts` pins the first two.

## Tests

- `test/unit/architecture/design-token-uses-law.test.ts`: every token in `scripts/design-tokens.json` has a use, and the measured jobs stay in it.
- `test/unit/architecture/color-token-naming-law.test.ts`: every `--blok-*` color is a Notion token or a Blok-own token, every own token follows the naming, and no part reads a token that does not exist.
- `test/unit/styles/notion-color-overrides.test.ts`: the overrides, the own tokens and the theme scopes are in the generated sheet.
- `test/unit/architecture/raw-color-law.test.ts`: no new raw color in CSS declarations or Tailwind `[...]` classes outside the token sheets (`colors.css`, `notion-colors.css`, `tokens.css`). Today's literals are a budget per file that only goes down. A new token sheet must be added to its `TOKEN_SHEETS`.
