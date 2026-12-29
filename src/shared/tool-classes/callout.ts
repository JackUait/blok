/**
 * Callout's static presentational classes for its wrapper — the single source of
 * truth for both `src/tools/callout/dom-builder.ts` and the view emitter.
 *
 * NOTE: these do NOT vary with `data.color`. Callout colours are applied as
 * inline styles / data attributes by the shared block-colour helper, not as
 * classes, so one static list covers every colour.
 *
 * `EMOJI_BUTTON_STYLES` stays in the tool — it styles a real `<button>` that a
 * static view does not render.
 */
export const CALLOUT_WRAPPER_CLASSES: readonly string[] = [
  /**
   * Host font-size hook (`config.style.fontSize.callout`). Set on the wrapper
   * so the callout's child blocks inherit it — they carry `inherit`-fallback
   * size utilities of their own.
   *
   * This is the ONLY place the callout scale may be applied. The child
   * paragraph used to re-declare the same token (see main.css), which squared
   * any relative value: at `calc(1em * 1.5)` the body text rendered 36px
   * against a 24px wrapper, so the emoji sized off the wrapper fell off the
   * text's centre line. The paragraph fallback moved here with it, keeping the
   * documented callout → paragraph → inherit precedence in one declaration.
   */
  'text-[length:var(--blok-callout-font-size,var(--blok-paragraph-font-size,inherit))]',
  'rounded-(--blok-radius-block)',
  /** Notion's card starts on the page text's edge, not the block's. */
  'mx-[var(--blok-block-padding-inline,2px)]',
  /**
   * Notion's card: 12px inside a 1px border on every side. The border is
   * painted by the tool (clear on a filled card), so every card is the same size.
   */
  'px-3',
  /**
   * The panel's own box inset — deliberately NOT the `--blok-block-padding-*`
   * rhythm tokens. The documented rhythm override (compact read-only
   * rendering) must tighten the space between blocks without collapsing the
   * callout card onto its text, and the emoji button inside must keep riding
   * the rhythm tokens with the child text — one token cannot express both
   * values. Flat 12px default, Notion's inset: falling back to the rhythm token would restore
   * the coupling this exists to break.
   */
  'pt-[var(--blok-callout-padding-block,12px)]',
  'pb-[var(--blok-callout-padding-block,12px)]',
  'flex',
  'items-start',
  /** Emoji box to text column: Notion's 6px, so the text starts 45px in. */
  'gap-1.5',
  'relative',
];

/** Classes on the container holding a callout's child blocks. */
export const CALLOUT_CHILDREN_CLASSES: readonly string[] = ['flex-1', 'min-w-0', 'pe-1.5'];
