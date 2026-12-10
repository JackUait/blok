/**
 * How a callout paints its colors. Shared by the tool and Ask AI's live preview.
 *
 * The border is always 1px, clear on a filled card, so a filled and an
 * uncolored callout are the same size, as in Notion.
 */
export interface CalloutColorStyle {
  color: string;
  backgroundColor: string;
  border: string;
}

/** Fills are callout tokens, not the marker presets: Notion's callout set differs. */
export const calloutFill = (name: string): string => `var(--blok-callout-${name}-bg)`;

export const calloutColorStyle = (textColor: string | null, backgroundColor: string | null): CalloutColorStyle => ({
  color: textColor === null ? '' : `var(--blok-color-${textColor}-text)`,
  backgroundColor: backgroundColor === null ? '' : calloutFill(backgroundColor),
  border: backgroundColor === null ? '1px solid var(--blok-callout-default-border)' : '1px solid transparent',
});
