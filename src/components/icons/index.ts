// Check/Confirm icon
export const IconCheck = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 10.5l4 4 9-9" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Sparkle/Auto-detect icon — 4-pointed star (modern AI/auto symbol)
export const IconWand = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3.5c.35 4.7 1.8 6.15 6.5 6.5-4.7.35-6.15 1.8-6.5 6.5-.35-4.7-1.8-6.15-6.5-6.5 4.7-.35 6.15-1.8 6.5-6.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Cross/Close icon
export const IconCross = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.5 4.5l11 11M15.5 4.5l-11 11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Clear contents: a small cross inside the standard circle
export const IconClearContents = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 7.5l5 5M12.5 7.5l-5 5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Clear contents, solid: the twin of IconClearContents with the cross cut out of a filled disc
export const IconClearContentsFilled = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.375 10a7.625 7.625 0 1 0 15.25 0a7.625 7.625 0 1 0 -15.25 0ZM11.06 10L12.86 11.8L11.8 12.86L10 11.06L8.2 12.86L7.14 11.8L8.94 10L7.14 8.2L8.2 7.14L10 8.94L11.8 7.14L12.86 8.2Z" fill="currentColor" fill-rule="evenodd"/>
</svg>
`;

// Bold icon
export const IconBold = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 9.5h4.5a3.5 3.5 0 0 1 0 7H6V3.5h4a3 3 0 0 1 0 6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Italic icon
export const IconItalic = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.5 3.5H15M5 16.5h6.5M11.75 3.5l-3.5 13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Link icon
export const IconLink = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.25 5.75 9 5a4.24 4.24 0 0 1 6 6l-.75.75M5.75 8.25 5 9a4.24 4.24 0 0 0 6 6l.75-.75M7.5 12.5l5-5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Equation/inline math icon (radical/square-root glyph)
export const IconEquation = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 10 6 15.5 9 4.5h7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 10l3.5 3.5M14.5 10 11 13.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// The sup/sub digits scale IconH2's digit by 0.8; keep the skeletons in sync.
export const IconSuperscript = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 9l6.5 6.5M10 9l-6.5 6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.75 6a1.6 1.6 0 0 1 3.2.1c0 .75-.5 1.2-1.1 1.75L12.75 10.5h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// The subscript digit is the superscript digit translated down 6 units.
export const IconSubscript = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 4.5l6.5 6.5M10 4.5 3.5 11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.75 11a1.6 1.6 0 0 1 3.2.1c0 .75-.5 1.2-1.1 1.75L12.75 15.5h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Clear format icon (T with strike-out x)
export const IconClearFormat = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 5.5v-2H13v2M8.25 3.5v13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.5 12.5l4 4M16.5 12.5l-4 4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Underline icon
export const IconUnderline = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 3.5v6a4 4 0 0 0 8 0v-6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.5 16.5h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Strikethrough icon
export const IconStrikethrough = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 10h13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14 6.75C14 4.9 12.25 3.5 10 3.5S6 4.9 6 6.75C6 8.4 6.75 9.4 8.5 10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.5 10c1.75.6 2.5 1.6 2.5 3.25 0 1.85-1.75 3.25-4 3.25s-4-1.4-4-3.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Replace/Convert icon
export const IconReplace = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4 7h12M12.5 3.5 16 7l-3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M16 13H4M7.5 9.5 4 13l3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Menu icon (6-dot grip)
export const IconMenu = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="7.5" cy="4.5" r="1.25" fill="currentColor"/>
  <circle cx="12.5" cy="4.5" r="1.25" fill="currentColor"/>
  <circle cx="7.5" cy="10" r="1.25" fill="currentColor"/>
  <circle cx="12.5" cy="10" r="1.25" fill="currentColor"/>
  <circle cx="7.5" cy="15.5" r="1.25" fill="currentColor"/>
  <circle cx="12.5" cy="15.5" r="1.25" fill="currentColor"/>
</svg>
`;

// Plus/Add icon
export const IconPlus = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 10h13M10 3.5v13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Minus/Remove icon
export const IconMinus = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 10h13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Chevron Down icon
export const IconChevronDown = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 8.25 10 11.75l3.5-3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Chevron Left icon
export const IconChevronLeft = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M11.75 6.5 8.25 10l3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Chevron Right icon
export const IconChevronRight = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.25 6.5 11.75 10l-3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Two right chevrons: Notion's "Minimize" on the database toolbar. Each is IconChevronRight's skeleton.
export const IconChevronDoubleRight = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.25 6.5 9.75 10l-3.5 3.5M10.25 6.5 13.75 10l-3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Up/down chevron — a select-like field (Notion's CSV Import Location, form
// Dropdown). Drawn 1:1 for a 20px box: 9 x 13 like Notion's, so it is larger
// than the disclosure chevrons.
export const IconChevronUpDown = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 7.5 10 4l3.5 3.5M6.5 12.5 10 16l3.5-3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Search icon
export const IconSearch = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="9" cy="9" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="m13 13 3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Heading 1 icon
export const IconH1 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 4.5v11M10 4.5v11M3.5 10h6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.5 11.25l2.25-1.75v6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Heading 2 icon
export const IconH2 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 4.5v11M10 4.5v11M3.5 10h6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.75 11a1.6 1.6 0 0 1 3.2.1c0 .75-.5 1.2-1.1 1.75L12.75 15.5h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Heading 3 icon
export const IconH3 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 4.5v11M10 4.5v11M3.5 10h6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.75 9.5h3.25l-1.75 2.5a1.75 1.75 0 1 1-1.5 2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Heading 4 icon
export const IconH4 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 4.5v11M10 4.5v11M3.5 10h6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M15.25 15.5v-6l-2.5 4h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Heading 5 icon
export const IconH5 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 4.5v11M10 4.5v11M3.5 10h6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M16 9.5h-3l-.25 2.6A2 2 0 1 1 12.75 14.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Heading 6 icon
export const IconH6 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 4.5v11M10 4.5v11M3.5 10h6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M15.75 9.9c-1.75-1-3 .5-3 3.85a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 1 0-3.5 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Heading icon
export const IconHeading = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 3.5v13M14 3.5v13M6 10h8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Text/Paragraph icon — plain T at heading height (5-15)
export const IconText = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4 6V3.5h12V6M10 3.5v13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Compact text size — small "A"
export const IconTextSizeSmall = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.75 14 10 6l3.25 8M8 11h4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Comfortable text size — large "A"
export const IconTextSizeLarge = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 16.25 10 3.75l5 12.5M7 11.25h6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Info icon: the (i) beside a setting that has a hover hint
export const IconInfo = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 9.25v4.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="6.5" r="1" fill="currentColor"/>
</svg>
`;

// Help icon: the (?) on a "Learn about…" link
export const IconHelp = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 8a2 2 0 1 1 2.75 1.85c-.45.2-.75.6-.75 1.1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="13.6" r="1" fill="currentColor"/>
</svg>
`;

// Warning icon
export const IconWarning = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.7 4.25a1.5 1.5 0 0 1 2.6 0l5.48 9.5a1.5 1.5 0 0 1-1.3 2.25H4.52a1.5 1.5 0 0 1-1.3-2.25Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 8v2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="13.25" r="1" fill="currentColor"/>
</svg>
`;

// Toggle List icon
export const IconToggleList = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4 4.5v4l3-2Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4 11.5v4l3-2Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 6.5h6.5M10 13.5h6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Table of contents icon — Notion's stairs: each row is a dash and a rule,
// stepped right by depth
export const IconTableOfContents = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 5h1M6.5 5h7M5 10h1M8.5 10h7M7 15h1M10.5 15h6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Bulleted List icon
export const IconListBulleted = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M9 5h7.5M9 10h7.5M9 15h7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="4" cy="5" r="1" fill="currentColor"/>
  <circle cx="4" cy="10" r="1" fill="currentColor"/>
  <circle cx="4" cy="15" r="1" fill="currentColor"/>
</svg>
`;

// Numbered List icon
export const IconListNumbered = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M9 6.5h7.5M9 13.5h7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.75 5.25l1.25-.75v4M3.5 12a1.25 1.25 0 0 1 2.5.1c0 .6-.4.95-.85 1.4L3.5 15h2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Checklist icon
export const IconListChecklist = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M9 5h7.5M9 10h7.5M9 15h7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 5l1 1 2.25-2.25M3.5 10l1 1 2.25-2.25M3.5 15l1 1 2.25-2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Table icon
export const IconTable = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 9h13M3.5 12.25h13M7.5 5v10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Table with highlighted top row (header row)
export const IconHeaderRow = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 12.25h13M7.5 9v6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M17 9V7a2.5 2.5 0 0 0-2.5-2.5h-9A2.5 2.5 0 0 0 3 7v2Z" fill="currentColor"/>
</svg>
`;

// Preview/Eye icon
export const IconPreview = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 10C5.5 4 14.5 4 16.75 10C14.5 16 5.5 16 3.25 10Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="10" r="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// IconPreview struck through: shown only when it has a value.
export const IconEyeSlash = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 10C5.5 4 14.5 4 16.75 10C14.5 16 5.5 16 3.25 10Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="10" r="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.5 4.5l11 11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// A closed eye: IconPreview's lower lid, raised to center, with three lashes.
export const IconEyeClosed = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 6.5C5.5 12.5 14.5 12.5 16.75 6.5M10 11v2.75M6.25 10 5 12M13.75 10l1.25 2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Table with highlighted left column (header column)
export const IconHeaderColumn = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 9h9M7.5 12.25h9" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 4.5H5.5A2.5 2.5 0 0 0 3 7v6a2.5 2.5 0 0 0 2.5 2.5h2Z" fill="currentColor"/>
</svg>
`;

// Insert row above icon
export const IconInsertAbove = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 13V3.5M6.5 7 10 3.5 13.5 7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4 16.5h12" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Insert row below icon
export const IconInsertBelow = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 7v9.5M6.5 13l3.5 3.5 3.5-3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4 3.5h12" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Insert column left icon
export const IconInsertLeft = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M13 10H3.5M7 6.5 3.5 10 7 13.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M16.5 4v12" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// An arrow pointing right into a line (→|): Unwrap content (Notion's `arrowLineRight`).
// IconInsertLeft's line and shaft span, with the head moved to the line end.
export const IconArrowRightLine = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 10H13M9.5 6.5 13 10l-3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M16.5 4v12" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Insert column right icon
export const IconInsertRight = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7 10h9.5M13 6.5l3.5 3.5-3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 4v12" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Up arrow — also the up member of the move set below, and the upload arrow in
// the shared media empty state.
export const IconArrowUp = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 16.5v-13M5 8.5l5-5 5 5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Move down icon
export const IconMoveDown = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3.5v13M6.5 13l3.5 3.5 3.5-3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Move left icon
export const IconMoveLeft = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M16.5 10h-13M7 6.5 3.5 10 7 13.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Move right icon
export const IconMoveRight = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 10h13M13 6.5l3.5 3.5-3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Small straight arrows — the timeline off-screen chip draws them in a 14x12
// box (0.6 scale). They fill more of the canvas than the move arrows so they
// read at Notion's ~8x7 px there.
export const IconArrowLeftSmall = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M16.25 10H3.75M9.25 4.5 3.75 10l5.5 5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconArrowRightSmall = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.75 10h12.5M10.75 4.5 16.25 10l-5.5 5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Copy icon
export const IconCopy = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="7.5" y="7.5" width="9" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.25 12.75a1.75 1.75 0 0 1-1.75-1.75V5.25A1.75 1.75 0 0 1 5.25 3.5H11a1.75 1.75 0 0 1 1.75 1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Pencil/Rename icon
export const IconPencil = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.5 12.5 12.5 4.5a2.12 2.12 0 0 1 3 3L7.5 15.5l-4 1 1-4Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 6l3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Notion's `pencilLineSmall` (board card Edit): a slim pencil, its cap apart, its tip on a baseline.
export const IconPencilLine = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4 16l.75-2.75L11.5 6.5l2 2-6.75 6.75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.5 4.5l.5-.5a1.41 1.41 0 0 1 2 2l-.5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 16h6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Trash/Delete icon
export const IconTrash = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <g data-blok-icon-lid="">
    <path d="M3 5.5h14" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M7.5 5.5V4.5A1.5 1.5 0 0 1 9 3h2a1.5 1.5 0 0 1 1.5 1.5v1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <path d="M4.75 5.5l.65 9.65a2 2 0 0 0 2 1.85h5.2a2 2 0 0 0 2-1.85l.65-9.65" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.5 9v4.5M11.5 9v4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Horizontal dots / more options icon — the house more-options glyph, used by
// menus and by the CSS-sized image and embed overlay bars alike.
// Database row gutter grip: Notion's 8x16 at 20px. The editor's block handle stays IconMenu.
export const IconRowGrip = IconMenu;

export const IconDotsHorizontal = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="4.25" cy="10" r="1.25" fill="currentColor"/>
  <circle cx="10" cy="10" r="1.25" fill="currentColor"/>
  <circle cx="15.75" cy="10" r="1.25" fill="currentColor"/>
</svg>
`;

// Table grip dots: the reference handle's 2 x 3 grid, 4 apart across and 5 along, smaller than IconMenu
export const IconTableGripDots = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="5" r="1.0625" fill="currentColor"/>
  <circle cx="12" cy="5" r="1.0625" fill="currentColor"/>
  <circle cx="8" cy="10" r="1.0625" fill="currentColor"/>
  <circle cx="12" cy="10" r="1.0625" fill="currentColor"/>
  <circle cx="8" cy="15" r="1.0625" fill="currentColor"/>
  <circle cx="12" cy="15" r="1.0625" fill="currentColor"/>
</svg>
`;

// Table cell menu dots: three, 4 apart
export const IconTableCellMenuDots = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="6" cy="10" r="1.0625" fill="currentColor"/>
  <circle cx="10" cy="10" r="1.0625" fill="currentColor"/>
  <circle cx="14" cy="10" r="1.0625" fill="currentColor"/>
</svg>
`;

// Pushpin: a cap, a body that flares into a collar, and the needle.
export const IconPin = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.75 3.5h6.5M8.25 3.5v4.25L5.5 11.5h9l-2.75-3.75V3.5M10 11.5v5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// IconPin with its body filled: the pinned state.
export const IconPinFilled = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.25 3.5v4.25L5.5 11.5h9l-2.75-3.75V3.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.75 3.5h6.5M10 11.5v5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Unfreeze (Notion's `pinSlash`, notion-motion.md Round 30 §6): a wide-based pin cut by a steep slash.
// The pin's strokes stop short of the slash on both sides; icon-pin.test.ts checks the gap.
export const IconPinSlash = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7.25 3.5h5.5M7.75 3.5 8 5.25M7.5 9.5 5 12.75h5.25M14.25 12.75H15l-3.5-4.5-.75-4.75M10 12.75V17" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.5 3.25 15.5 16.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Toggle Heading 1 icon: triangle, H, digit (Notion layout)
export const IconToggleH1 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 8v4l3-2Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.25 4.5v11M11.75 4.5v11M8.25 10h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14.5 10.75 16.25 9.5v6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Toggle Heading 2 icon: triangle, H, digit (Notion layout)
export const IconToggleH2 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 8v4l3-2Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.25 4.5v11M11.75 4.5v11M8.25 10h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14 11a1.5 1.5 0 0 1 3 .1c0 .7-.45 1.15-1 1.65L14 15.5h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Toggle Heading 3 icon: triangle, H, digit (Notion layout)
export const IconToggleH3 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 8v4l3-2Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.25 4.5v11M11.75 4.5v11M8.25 10h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14 9.5h3l-1.75 2.5a1.75 1.75 0 1 1-1.25 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Toggle Heading 4 icon: triangle, H, digit (Notion layout)
export const IconToggleH4 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 8v4l3-2Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.25 4.5v11M11.75 4.5v11M8.25 10h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M16.25 15.5v-6L14 13.5h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Toggle Heading 5 icon: triangle, H, digit (Notion layout)
export const IconToggleH5 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 8v4l3-2Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.25 4.5v11M11.75 4.5v11M8.25 10h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M16.75 9.5h-2.5L14 12.25h1.25a1.625 1.625 0 0 1 0 3.25H14" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Toggle Heading 6 icon: triangle, H, digit (Notion layout)
export const IconToggleH6 = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 8v4l3-2Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.25 4.5v11M11.75 4.5v11M8.25 10h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="15.5" cy="14" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M16.5 9.5c-1.5.3-2.5 1.8-2.5 4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Globe icon (URL link type)
export const IconGlobe = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <ellipse cx="10" cy="10" rx="3" ry="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 10h14" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Bookmark icon (ribbon — link bookmark card)
export const IconBookmark = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7 3h6a2 2 0 0 1 2 2v12l-5-3.5L5 17V5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Mail icon (email link type)
export const IconMail = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.5 7.75 10 11l4.5-3.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Hash icon (anchor link type)
export const IconHash = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.5 3.5 7 16.5M13 3.5l-1.5 13M4.75 7.5h11M4.25 12.5h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Return/enter key icon (link suggestion confirm hint)
export const IconReturn = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M16.5 4v5.5A2.5 2.5 0 0 1 14 12H3.5M7.5 8l-4 4 4 4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// U-turn (Notion's arrowUTurnDownLeft, Edit formula's insert hint): a left arrow whose shaft
// turns up and back on the right. Ink 12x8, as in `32-formula-typed.png`.
export const IconUTurnLeft = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10.5 4.5H13a3.5 3.5 0 0 1 0 7H3.5M7 8l-3.5 3.5L7 15" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Undo — the return icon's arrowhead on a hook that turns back (Ask AI bar)
export const IconUndo = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7 4 3.5 7.5 7 11M3.5 7.5h8.75a4.25 4.25 0 0 1 0 8.5H9.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Quote icon — solid round quotation marks: a ball with a thin hook that ends
// in a round cap. The second mark is the first moved right by 5.4.
export const IconQuote = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 11.5C3.25 8 5 6 8 5.25A.75 .75 0 0 1 8.25 6.75C6.5 7.25 5.25 8 5 9.5A2.75 2.75 0 1 1 3.25 11.5Z" fill="currentColor"/>
  <path d="M11.25 11.5C11.25 8 13 6 16 5.25A.75 .75 0 0 1 16.25 6.75C14.5 7.25 13.25 8 13 9.5A2.75 2.75 0 1 1 11.25 11.5Z" fill="currentColor"/>
</svg>
`;

// Callout icon — rounded panel with a leading emoji slot and two text lines
export const IconCallout = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="7" cy="10" r="1.25" fill="currentColor"/>
  <path d="M10 8.5h3.5M10 11.5h2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPaintRoller = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="3.5" width="11" height="5" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14 6h1.5A1.5 1.5 0 0 1 17 7.5v2a1.5 1.5 0 0 1-1.5 1.5H11a1.5 1.5 0 0 0-1.5 1.5v1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="8.25" y="13.5" width="2.5" height="3.5" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Spacer icon (two lines pushed apart by a vertical double-headed arrow)
export const IconSpacer = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 3.5h13M3.5 16.5h13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 6.5v7M8 8.5l2-2 2 2M8 11.5l2 2 2-2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Code inline icon (angle brackets: </>)
export const IconCode = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7.5 6 3.5 10l4 4M12.5 6l4 4-4 4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Code block icon (brackets with slash)
export const IconCodeBlock = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 6.5 3 10l3.5 3.5M13.5 6.5 17 10l-3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.5 4.5l-3 11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// The Ask AI mark: a four-petal rose curve (r = 6.75·cos 2θ) in one stroke.
// It reads the same a quarter turn on, so the bar can turn it with no seam.
export const IconRose = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 10c2.79-2.78 6.75-2.06 6.75 0S12.79 12.78 10 10C7.22 7.21 7.94 3.25 10 3.25S12.78 7.21 10 10c-2.79 2.78-6.75 2.06-6.75 0S7.21 7.22 10 10c2.78 2.79 2.06 6.75 0 6.75S7.22 12.79 10 10Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Ask AI skill icons. Each one draws a line of text and the change its skill makes.
// skill-icons.ts tags their shapes by order for the hover acts: keep the order when redrawing.

/** Summarize: three strands join into one line. */
export const IconAskAiSummarize = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 4.5c4.5 0 4.5 5.5 9 5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 15.5c4.5 0 4.5-5.5 9-5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 10h14" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/** Find action items: two empty checkboxes, each with its line. */
export const IconAskAiActionItems = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4 4.75h1.5a1 1 0 0 1 1 1v1.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-1.5a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4 11.75h1.5a1 1 0 0 1 1 1v1.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-1.5a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9 6.5h7.5M9 13.5h7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/** Fix spelling and grammar: a line over a wavy underline. */
export const IconAskAiProofread = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 5.75h13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 13.5q1.625-2.5 3.25 0t3.25 0 3.25 0 3.25 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/** Continue writing: text that trails off into three dots. */
export const IconAskAiContinue = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 6.5h13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 13.5H7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="13.5" r="1" fill="currentColor"/>
  <circle cx="13" cy="13.5" r="1" fill="currentColor"/>
  <circle cx="16" cy="13.5" r="1" fill="currentColor"/>
</svg>
`;

/** Improve writing: a gem outline, drawn rough by hand. */
export const IconAskAiImprove = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 4.5h7l3 3.5L10 15.5 3.5 8Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 8h13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/** Make shorter: three lines, with arrows pointing in. */
export const IconAskAiShorter = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 5h7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 10h7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 15h7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13 4.5l2 2 2-2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13 15.5l2-2 2 2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/** Make longer: two lines, with arrows pointing out. */
export const IconAskAiLonger = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 7.5h7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 12.5h7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13 6.5l2-2 2 2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13 13.5l2 2 2-2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/** Simplify language: a tangled line. */
export const IconAskAiSimplify = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 13C6 13 8.5 10 10.5 7.2C11.6 5.6 13.4 5.8 13.4 7.4C13.4 9.4 9.6 10.4 9.6 12.4C9.6 14.2 12 14.6 13.5 12.8C14.6 11.5 15.6 10 17 10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/** Explain: a speech bubble with a question mark. */
export const IconAskAiExplain = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.5 3.5h9A2.5 2.5 0 0 1 17 6v6.5a2.5 2.5 0 0 1-2.5 2.5H10.5l-3 2v-2h-2A2.5 2.5 0 0 1 3 12.5V6a2.5 2.5 0 0 1 2.5-2.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.5 7.25a1.5 1.5 0 1 1 2.25 1.3c-.45.27-.75.6-.75 1.1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="12.4" r="1" fill="currentColor"/>
</svg>
`;

// Emoji Picker Category Icons

export const IconEmojiSparkles = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.2 6.65Q8.74 11.06 13.15 11.6Q8.74 12.14 8.2 16.55Q7.66 12.14 3.25 11.6Q7.66 11.06 8.2 6.65Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14.05 3.27Q14.32 5.48 16.52 5.75Q14.32 6.02 14.05 8.22Q13.78 6.02 11.58 5.75Q13.78 5.48 14.05 3.27Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="5.05" cy="5.3" r="1" fill="currentColor"/>
</svg>
`;

export const IconEmojiWink = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="7.5" cy="8.25" r="1" fill="currentColor"/>
  <path d="M11.25 8q1.25 1.5 2.5 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7 11.5c1.25 2.75 4.75 2.75 6 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiBowl = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 9.5h14c-.5 3.25-3 5.25-7 5.25S3.5 12.75 3 9.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 17h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 7c-1-1 1-2.25 0-3.5M12 7c-1-1 1-2.25 0-3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiGamepad = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7.25 5.5h5.5c2 0 3.1 1.25 3.6 3.25l.6 3c.35 1.9-.9 2.9-2.4 1.8l-1.8-1.3h-5.5l-1.8 1.3c-1.5 1.1-2.75.1-2.4-1.8l.6-3C4.15 6.75 5.25 5.5 7.25 5.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.5 9h2M7.5 8v2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="13" cy="9" r="1" fill="currentColor"/>
</svg>
`;

export const IconEmojiMap = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 14.5C7.25 11.75 5.5 9.75 5.5 7.5a4.5 4.5 0 0 1 9 0c0 2.25-1.75 4.25-4.5 7Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="7.5" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.5 13.5c-1.25.4-2 .9-2 1.5 0 1.1 2.9 2 6.5 2s6.5-.9 6.5-2c0-.6-.75-1.1-2-1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiHearts = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.25 17C5.75 15.5 3.25 13.5 3.25 11C3.25 9.5 4.5 8.25 6 8.25C7 8.25 7.75 8.75 8.25 9.5C8.75 8.75 9.5 8.25 10.5 8.25C12 8.25 13.25 9.5 13.25 11C13.25 13.5 10.75 15.5 8.25 17Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14.25 7.75C12.75 6.75 11.5 5.75 11.5 4.5C11.5 3.6 12.15 3 12.9 3C13.5 3 13.95 3.3 14.25 3.8C14.55 3.3 15 3 15.6 3C16.35 3 17 3.6 17 4.5C17 5.75 15.75 6.75 14.25 7.75Z" fill="currentColor"/>
</svg>
`;

// Star icon (Callout category)
export const IconEmojiStar = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3.6L12.06 7.77L16.66 8.44L13.33 11.68L14.11 16.26L10 14.1L5.89 16.26L6.67 11.68L3.34 8.44L7.94 7.77Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// IconEmojiStar filled: the favorited state (Notion's starFill).
export const IconStarFilled = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3.6L12.06 7.77L16.66 8.44L13.33 11.68L14.11 16.26L10 14.1L5.89 16.26L6.67 11.68L3.34 8.44L7.94 7.77Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Smiley face icon (People category)
export const IconEmojiSmile = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="7.5" cy="8.25" r="1" fill="currentColor"/>
  <circle cx="12.5" cy="8.25" r="1" fill="currentColor"/>
  <path d="M7 11.5c1.25 2.75 4.75 2.75 6 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Sprout icon (Nature category)
export const IconEmojiSprout = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 9.5C6 9.5 3 7.5 3 3.5c4 0 6.5 2.5 7 6Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 9.5c.5-3.5 2.75-5 6.5-5 0 3.5-2.5 5-6.5 5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 16.5v-7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Fork and spoon icon (Food category)
export const IconEmojiUtensils = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 3.5v3a2.5 2.5 0 0 0 5 0v-3M6 3.5v13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <ellipse cx="14" cy="6.5" rx="2.5" ry="3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14 9.5v7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Ball icon (Activity category)
export const IconEmojiBall = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 10a7 7 0 0 0 7-7M17 10a7 7 0 0 0-7 7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Lightbulb icon (Objects category)
export const IconEmojiLightbulb = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7.25 12.9c-.2-.65-.45-.95-.85-1.43a5 5 0 1 1 7.2 0c-.4.48-.65.78-.85 1.43" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.25 14.6h5.5M8.5 17h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Heart icon (Symbols category)
export const IconEmojiHeart = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 16.05 4.15 10.2a3.8 3.8 0 0 1 5.37-5.37l.48.47.48-.47a3.8 3.8 0 0 1 5.37 5.37Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Flag icon (Flags category)
export const IconEmojiFlag = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.25 17V3.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.25 3.75h11.5l-2.75 4 2.75 4H4.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavSparkles = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.25 6.5Q8.75 11.25 13.5 11.75Q8.75 12.25 8.25 17Q7.75 12.25 3 11.75Q7.75 11.25 8.25 6.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14.25 3Q14.5 5.5 17 5.75Q14.5 6 14.25 8.5Q14 6 11.5 5.75Q14 5.5 14.25 3Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavSmile = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="7.5" cy="8.25" r="1" fill="currentColor"/>
  <circle cx="12.5" cy="8.25" r="1" fill="currentColor"/>
  <path d="M6.5 11.25c1.5 3 5.5 3 7 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavCat = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.25 7.75l.5-3.5c.1-.6.65-.8 1.05-.4l2.45 1.9c1.15-.25 2.35-.25 3.5 0l2.45-1.9c.4-.4.95-.2 1.05.4l.5 3.5c.75 1 1.25 2.2 1.25 3.5 0 3.15-3 5.25-7 5.25s-7-2.1-7-5.25c0-1.3.5-2.5 1.25-3.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="7.5" cy="10.5" r="1" fill="currentColor"/>
  <circle cx="12.5" cy="10.5" r="1" fill="currentColor"/>
  <circle cx="10" cy="13.25" r="0.75" fill="currentColor"/>
</svg>
`;

export const IconEmojiNavBurger = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 8a6.5 4.75 0 0 1 13 0Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 11.25q1.75-1.4 3.5 0t3.5 0 3.5 0 3.5 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 14.25h13v.75a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavBall = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5 5c2.75 2.75 2.75 7.25 0 10M15 5c-2.75 2.75-2.75 7.25 0 10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavCar = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.5 13.75H4a.75.75 0 0 1-.75-.75v-1.75a1.5 1.5 0 0 1 1.25-1.5L6.25 6.4A2 2 0 0 1 8 5.25h4a2 2 0 0 1 1.75 1.15l1.75 3.35a1.5 1.5 0 0 1 1.25 1.5V13a.75.75 0 0 1-.75.75h-.5M7.5 13.75h5M4.5 9.75h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="6" cy="13.75" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="14" cy="13.75" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavBulb = IconEmojiLightbulb;

export const IconEmojiNavHeart = IconEmojiHeart;

export const IconEmojiNavFlag = IconEmojiFlag;

export const IconEmojiGlobe = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.77 3.79C5.69 6.23 6.23 7.85 8.92 8.38C11.62 8.92 12.15 10.54 10.54 12.15C9.46 13.23 10 14.85 8.92 16.92" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M16.06 6.5C13.23 6.5 12.96 8.38 14.31 9.46C15.12 10.27 15.92 10.27 16.81 11.62" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiDice = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <g data-blok-dice-roll="">
  <g transform="rotate(-12 10 10)">
  <rect x="4" y="4" width="12" height="12" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="7" cy="7" r="1" fill="currentColor" data-blok-dice-pip="corner"/>
  <circle cx="13" cy="7" r="1" fill="currentColor"/>
  <circle cx="7" cy="10" r="1" fill="currentColor" data-blok-dice-pip="side" transform="scale(0)"/>
  <circle cx="10" cy="10" r="1" fill="currentColor" data-blok-dice-pip="center"/>
  <circle cx="13" cy="10" r="1" fill="currentColor" data-blok-dice-pip="side" transform="scale(0)"/>
  <circle cx="7" cy="13" r="1" fill="currentColor"/>
  <circle cx="13" cy="13" r="1" fill="currentColor" data-blok-dice-pip="corner"/>
  </g>
  </g>
  <path d="M3 15.5 1.25 14.5M17 15.5 18.75 14.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" data-blok-dice-impact="" transform="scale(0)"/>
</svg>
`;

export const IconDatabase = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <ellipse cx="10" cy="5.5" rx="6.5" ry="2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 5.5v9c0 1.24 2.91 2.25 6.5 2.25s6.5-1 6.5-2.25v-9" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 10c0 1.24 2.91 2.25 6.5 2.25s6.5-1 6.5-2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconBoard = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="3.5" width="3" height="13" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="8.5" y="3.5" width="3" height="8.5" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="14" y="3.5" width="3" height="11" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconGallery = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="5.75" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="11.25" y="4.5" width="5.75" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="3" y="11.25" width="5.75" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="11.25" y="11.25" width="5.75" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Dashboard view tab: Notion's viewDashboard. The Gallery rows and gutter,
// with a wide and a narrow box on top and the pair swapped below.
export const IconViewDashboard = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="7" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="12.5" y="4.5" width="4.5" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="3" y="11.25" width="4.5" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="10" y="11.25" width="7" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Database list view — stacked row cards (matches the IconBoard/IconGallery
// view family; distinct from IconListBulleted, the list block tool)
export const IconList = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="3" y="11.25" width="14" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Database timeline view — staggered bars along time (IconBoard/IconGallery view family)
export const IconTimeline = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="3.75" width="8" height="2.5" rx="1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="6" y="8.75" width="8" height="2.5" rx="1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="9" y="13.75" width="8" height="2.5" rx="1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Feed view: a newspaper, a sheet with a fold-out column, two lines and a picture box (Notion "newspaper").
export const IconViewFeed = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 15.5V7a2.5 2.5 0 0 1 2.5-2.5h6A2.5 2.5 0 0 1 17 7v6a2.5 2.5 0 0 1-2.5 2.5H5A2 2 0 0 1 3 13.5V9.5h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9 8h5M9 11.5h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Calendar view: the panel with a filled header band and ten dots in rows of 3, 4 and 3 (Notion "viewCalendar").
// Three rows leave only 0.85 between the band and the top dots.
export const IconViewCalendar = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 8.25h13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="7" cy="11.75" r="1" fill="currentColor"/>
  <circle cx="10" cy="11.75" r="1" fill="currentColor"/>
  <circle cx="13" cy="11.75" r="1" fill="currentColor"/>
</svg>
`;

// Timeline view: two staggered bars in the panel (Notion "viewTimeline").
export const IconViewTimeline = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 8.5h5M9 11.5h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Form: question lines over an answer pill (Notion "inlineBlockDouble").
export const IconViewForm = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 4.5h13M3.5 8h9" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="3.5" y="11.75" width="8" height="3.75" rx="1.875" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Form view: a sheet with two lines and a pencil across its right edge (Notion "form").
// No path data was saved; the shape follows r9-addview-menu.png and 81-scratch-form.png.
// The pencil body is IconPencilLine's, moved; the sheet's right edge stops clear of it.
export const IconForm = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M15 7.5V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7 7h4.5M7 10h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.5 16.5l.75-2.75L14 10l2 2-3.75 3.75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Database - Inline: a table framed by corner brackets (Notion "databaseEmbed").
export const IconDatabaseInline = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 6.5v-1A2.5 2.5 0 0 1 5.5 3h1M13.5 3h1A2.5 2.5 0 0 1 17 5.5v1M17 13.5v1a2.5 2.5 0 0 1-2.5 2.5h-1M6.5 17h-1A2.5 2.5 0 0 1 3 14.5v-1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="6.5" y="6.5" width="7" height="7" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.5 9.25h7M9.25 9.25v4.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Linked view of data source: the table glyph with an arrow out of its corner (Notion "collectionArrow").
export const IconDatabaseLinked = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 8.5h14v-2A2.5 2.5 0 0 0 14.5 4h-9A2.5 2.5 0 0 0 3 6.5v6A2.5 2.5 0 0 0 5.5 15H10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.5 16 17 11.5M13.5 11.5H17V15" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 4.5v10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// An unlinked linked view: a folder with a question mark (Notion "folderQuestionMark").
export const IconFolderQuestion = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 5.25a2 2 0 0 1 2-2h3l1.75 1.75H15a2 2 0 0 1 2 2v7.75a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.5 8.75a1.5 1.5 0 1 1 2.25 1.3c-.45.27-.75.6-.75 1.1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="13.85" r="1" fill="currentColor"/>
</svg>
`;

// Templates: a sheet in front of another (the templates gallery label).
export const IconTemplates = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3.5" y="6.5" width="10" height="10" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.5 3.5H14A2.5 2.5 0 0 1 16.5 6v7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Calendar icon (date property type)
export const IconCalendar = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3.5" y="5" width="13" height="11.5" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4 9h12M7 3.5v3M13 3.5v3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Alarm clock — a date reminder: a face with hands and two bells
export const IconAlarm = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="11" r="5.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 8.25V11l2 1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.25 6 6 3.25M16.75 6 14 3.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Ticket — the card box with a notch in each side and a torn-off line (database template icon)
export const IconTicket = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.5 4.5h9A2.5 2.5 0 0 1 17 7v1.5a1.5 1.5 0 0 0 0 3V13a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 3 13v-1.5a1.5 1.5 0 0 0 0-3V7a2.5 2.5 0 0 1 2.5-2.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.5 7v.5M12.5 9.75v.5M12.5 12.5v.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Currency — a coin with a dollar sign (database template icon)
export const IconCurrency = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.5 7.75c-.35-.75-1.3-1.25-2.5-1.25-1.4 0-2.5.7-2.5 1.75 0 2.25 5 1.25 5 3.5 0 1.05-1.1 1.75-2.5 1.75-1.2 0-2.15-.5-2.5-1.25M10 5.25V6.5M10 13.5v1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Credit card — a card with its stripe and a number line (database template icon)
export const IconCreditCard = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 8.25h13M6 12.25h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Paint brush — a wide house-painting brush: handle, ferrule, bristles (database template icon)
export const IconPaintBrush = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.75 8.5V4.25a1.25 1.25 0 0 1 2.5 0V8.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.5 8.5h11v6a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.5 11.5h11M10 16.5V14" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Package — a taped box (database template icon)
export const IconPackage = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3 16.5 6.5v7L10 17l-6.5-3.5v-7Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 6.5 10 10l6.5-3.5M10 10v7M6.75 4.75l6.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Fan deck — colour swatches fanned out from a pivot (database template icon)
export const IconFanDeck = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 14.75V4.5A1.5 1.5 0 0 1 5 3h1.5A1.5 1.5 0 0 1 8 4.5v10.25a2.25 2.25 0 0 1-4.5 0Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 8.5l3.36-3.36a1.25 1.25 0 0 1 1.77 0l1.41 1.41a1.25 1.25 0 0 1 0 1.77L9.86 13h5.64a1.5 1.5 0 0 1 1.5 1.5v1a1.5 1.5 0 0 1-1.5 1.5H5.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="5.75" cy="14.75" r="0.85" fill="currentColor"/>
</svg>
`;

// Merge cells — two legs join one stem under an arrowhead. No cells drawn,
// because a merge can run across, down, or both.
export const IconMergeCells = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3v8.5Q9 15 5.25 17M10 11.5Q11 15 14.75 17M6.25 6.75 10 3l3.75 3.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Unmerge cells — IconMergeCells turned over: one stem opens into two arrows.
// The legs end at 45° so each head is a square corner; tilted heads read lopsided.
// Spans y 3–17 like IconMergeCells, so the two rows match in a menu.
export const IconSplitCell = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 17V9.5C10 6.5 7.25 5 5.25 3M10 9.5C10 6.5 12.75 5 14.75 3M5.25 6.5V3h3.5M14.75 6.5V3h-3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Split view icon (two panels side by side) — code editor/preview split;
// distinct from IconColumns (layout columns: one frame with a divider)
export const IconSplitView = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="5.75" height="11" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="11.25" y="4.5" width="5.75" height="11" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Page layout (Notion's `layout`): IconSplitView's first panel beside
// IconGallery's right column of tiles
export const IconPageLayout = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="5.75" height="11" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="11.25" y="4.5" width="5.75" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="11.25" y="11.25" width="5.75" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Page info (Notion's `sidebarRight`): IconColumns' frame with the divider moved
// to the inline end, so the side panel reads narrow next to IconSplitView.
export const IconSidebarRight = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.5 5v10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Peek modes (Notion's peekSide, peekCenter, peekFull): IconSidebarRight's frame
// with the open page filled in where it shows.
export const IconPeekSide = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.5 7h3.5v6h-3.5z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPeekCenter = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 8.25h5v3.5h-5z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPeekFull = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 7.5h8v5H6z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Notion's database Change type: a square loop of two arrows (notion-live-8/80-menu-number.png).
export const IconChangeType = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M9.5 4.5h2a2 2 0 0 1 2 2v8M10.5 11.5l3 3 3-3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.5 15.5h-2a2 2 0 0 1-2-2v-8M3.5 8.5l3-3 3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Notion's database Group: two rules, each over a row of three dots (notion-live-8/80-menu-number.png).
export const IconGroup = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 3.75h13M3.5 11h13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="3.5" y="6.25" width="2.5" height="2.5" rx="0.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="8.75" y="6.25" width="2.5" height="2.5" rx="0.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="14" y="6.25" width="2.5" height="2.5" rx="0.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="3.5" y="13.5" width="2.5" height="2.5" rx="0.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="8.75" y="13.5" width="2.5" height="2.5" rx="0.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="14" y="13.5" width="2.5" height="2.5" rx="0.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Notion's database Insert left / right: an arrow into a column bar. IconInsertLeft / Right point away from it (table tool).
export const IconColumnInsertLeft = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3.5" y="3.5" width="3" height="13" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M17 10H9M12.5 6.5 9 10l3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Mirror of IconColumnInsertLeft.
export const IconColumnInsertRight = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="13.5" y="3.5" width="3" height="13" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 10h8M7.5 6.5 11 10l-3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Open in full page (Notion's arrowExpandDiagonalSmall): a two-way diagonal arrow.
export const IconExpandDiagonal = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.5 15.5l11-11M9.5 4.5h6v6M10.5 15.5h-6v-6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Placement icon (3x3 alignment dot grid)
export const IconPlacement = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="4.5" cy="4.5" r="1.25" fill="currentColor"/>
  <circle cx="10" cy="4.5" r="1.25" fill="currentColor"/>
  <circle cx="15.5" cy="4.5" r="1.25" fill="currentColor"/>
  <circle cx="4.5" cy="10" r="1.25" fill="currentColor"/>
  <circle cx="10" cy="10" r="1.25" fill="currentColor"/>
  <circle cx="15.5" cy="10" r="1.25" fill="currentColor"/>
  <circle cx="4.5" cy="15.5" r="1.25" fill="currentColor"/>
  <circle cx="10" cy="15.5" r="1.25" fill="currentColor"/>
  <circle cx="15.5" cy="15.5" r="1.25" fill="currentColor"/>
</svg>
`;

// Image / photo icon — framed landscape with filled sun
export const IconImage = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="12.75" cy="8" r="1" fill="currentColor"/>
  <path d="M3.25 12.75 7.25 8.75 14 15.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// ============================================================================
// Icons with no intrinsic width/height, for CSS-sized overlay chrome (image
// toolbar, lightbox, embed bar). They are on the 20-unit canvas like every
// other icon. An icon here must NOT be a copy of another export. Enforced by
// test/unit/architecture/icon-no-duplicate-drawings.test.ts.
// ============================================================================

// IconImage scaled to fit, cut along one crack, each piece slid 1.6 sideways.
export const IconImageBroken = `
<svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.75 4.5 9 8.25l2.25 2.5L9.5 15.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="13.75" cy="8.25" r="1" fill="currentColor"/>
</svg>
`;

// The cloud stops a full stroke short of the failure badge.
export const IconUploadFailed = `
<svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 15.5A3.5 3.5 0 0 1 5.8 8.57A4.5 4.5 0 0 1 14.74 9.59A3 3 0 0 1 14 15.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.75 9.75l3 3M11.75 9.75l-3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// External link — rounded square with arrow exiting top-right (open original)
export const IconLinkExternal = `
<svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M16.5 11.25V14a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 14V6A2.5 2.5 0 0 1 6 3.5h2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 10l6.5-6.5M12 3.5h4.5V8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;
export const IconArrowDownLine = `
<svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3.5v9M6 8.5l4 4 4-4M4 16.5h12" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// ============================================================================
// Menu icons retain intrinsic 20×20 dimensions; overlay icons are CSS-sized.
// ============================================================================

// Alignment: one block slides between two text lines. Only the block's x differs.
export const IconAlignLeft = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 4.5h14M3 15.5h14" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="3" y="7.25" width="8" height="5.5" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAlignCenter = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 4.5h14M3 15.5h14" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="6" y="7.25" width="8" height="5.5" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAlignRight = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 4.5h14M3 15.5h14" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="9" y="7.25" width="8" height="5.5" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// The shorter panel leaves room for one caption inside the 20-unit grid.
export const IconCaption = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="3.5" width="14" height="9" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.25 10.75 6.75 7.25 12 12.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 16.5h10.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Image editor entry. Knobs are staggered so neighboring rings never touch.
export const IconSliders = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 5h6.75M13.75 5h2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="12" cy="5" r="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 10h2.25M9.25 10h7.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="7.5" cy="10" r="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 15h5.75M12.75 15h3.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="11" cy="15" r="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Crop rails leave a gap at each crossing.
export const IconCrop = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 3.5V13a1 1 0 0 0 1 1h9.5M3.5 6H13a1 1 0 0 1 1 1v9.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Rotate left — quarter arc turns counter-clockwise around the panel's top-right corner
export const IconRotateLeft = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3.5" y="10" width="6.5" height="6.5" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M16 12.5V10a4.5 4.5 0 0 0-4.5-4.5H7.75M10 3.25 7.75 5.5 10 7.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Flip horizontal — mirror pair across the x 10 axis
export const IconFlipHorizontal = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3.5V5M10 9.25v1.5M10 15v1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 5.5 7.5 10 3 14.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M17 5.5 12.5 10l4.5 4.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconExpandFullscreen = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7 4.5H5.5A2.5 2.5 0 0 0 3 7v1.5M13 4.5h1.5A2.5 2.5 0 0 1 17 7v1.5M17 11.5V13a2.5 2.5 0 0 1-2.5 2.5H13M7 15.5H5.5A2.5 2.5 0 0 1 3 13v-1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Reverse the four IconExpandFullscreen corners.
export const IconCollapseFullscreen = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7 4.5V6a2.5 2.5 0 0 1-2.5 2.5H3M13 4.5V6a2.5 2.5 0 0 0 2.5 2.5H17M17 11.5h-1.5A2.5 2.5 0 0 0 13 14v1.5M7 15.5V14a2.5 2.5 0 0 0-2.5-2.5H3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Media play — filled triangle
export const IconPlayerPlay = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7 5.5v9l7.5-4.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Media pause — two filled bars
export const IconPlayerPause = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.75 6h1.5v8h-1.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.75 6h1.5v8h-1.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Media rewind — two filled triangles pointing left
export const IconPlayerBackward = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M16.25 6.5v7L11 10Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.75 6.5v7L3.5 10Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Media fast-forward — two filled triangles
export const IconPlayerForward = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.75 6.5v7L9 10Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.25 6.5v7l5.25-3.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Volume on — speaker + sound waves
export const IconPlayerVolume = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M9.5 4.75 6.25 7.5H4.5a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h1.75l3.25 2.75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.25 7.75A3.25 3.25 0 0 1 12.25 12.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14.75 5.5A6.5 6.5 0 0 1 14.75 14.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Volume muted — speaker + cross
export const IconPlayerVolumeMute = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M9.5 4.75 6.25 7.5H4.5a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h1.75l3.25 2.75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.5 8l4 4M16.5 8l-4 4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Player settings — a gear wheel: six teeth between a tip circle of 7 and a root
// circle of 5, each 20° wide at the tip and 32° at the root, around a hub of 2.25.
// Six-fold, so a turn of 60° lands on the same drawing (the players turn it on open).
export const IconPlayerSettings = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.63 5.45L8.98 3.58L11.02 3.58L11.37 5.45L13.25 6.54L15.05 5.91L16.07 7.67L14.62 8.92L14.62 11.08L16.07 12.33L15.05 14.09L13.25 13.46L11.37 14.55L11.02 16.42L8.98 16.42L8.63 14.55L6.75 13.46L4.95 14.09L3.93 12.33L5.38 11.08L5.38 8.92L3.93 7.67L4.95 5.91L6.75 6.54Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="10" r="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Player PiP — the small window breaks out of the open frame corner
export const IconPlayerPip = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="9.75" y="9.5" width="4.75" height="3.5" rx="1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Player theater — wide screen with arrows pushing outward
export const IconPlayerTheater = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.5 10H5.75M7.25 8.5 5.75 10l1.5 1.5M11.5 10h2.75M12.75 8.5l1.5 1.5-1.5 1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Player speed — three-segment speedometer dial, needle in the fast zone
export const IconPlayerSpeed = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.8 15.2A6.5 6.5 0 0 1 4.51 7.82M6.31 5.95a6.5 6.5 0 0 1 7.38 0M15.49 7.82a6.5 6.5 0 0 1-.29 7.38" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 11.25l2.75-2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="11.25" r="1" fill="currentColor"/>
</svg>
`;

// Player loop — racetrack whose two arrows chase each other
export const IconPlayerLoop = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 13.5a3.5 3.5 0 0 1 0-7H11M9 4.5l2 2-2 2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.5 6.5a3.5 3.5 0 0 1 0 7H9M11 11.5l-2 2 2 2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Upload — arrow out of tray; mirrors IconDownload's shaft and tray
export const IconUpload = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 12.5v-9M6.5 7 10 3.5 13.5 7M3.5 13v1.5a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Download — arrow into tray
export const IconDownload = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3.5v9M6.5 9 10 12.5 13.5 9M3.5 13v1.5a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Select (single-choice dropdown) — database "select" property type
// Database property type glyphs, drawn after Notion's.
export const IconLetterCase = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 15.5 6.25 4.5 9.5 15.5M4.2 11.5h4.1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="14" cy="13.25" r="2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M16.25 11v4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTextLines = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 5h13M3.5 10h13M3.5 15h8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSelectCircle = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.5 8.25 10 11.75l3.5-3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconStatusCircle = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M14 10L17 10M12.83 12.83L14.95 14.95M10 14L10 17M7.17 12.83L5.05 14.95M6 10L3 10M7.17 7.17L5.05 5.05M10 6L10 3M12.83 7.17L14.95 5.05" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCheckboxFilled = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3.5" y="3.5" width="13" height="13" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 6h5A1.5 1.5 0 0 1 14 7.5v5a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 6 12.5v-5A1.5 1.5 0 0 1 7.5 6ZM8.21 9.54L9.25 10.58L11.79 8.04A0.65 0.65 0 0 1 12.71 8.96L9.71 11.96A0.65 0.65 0 0 1 8.79 11.96L7.29 10.46A0.65 0.65 0 0 1 8.21 9.54Z" fill="currentColor" fill-rule="evenodd"/>
</svg>
`;

export const IconCheckbox = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3.5" y="3.5" width="13" height="13" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7 10.25l2 2 4-4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconClock = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 6.5V10l2.5 1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconUserCircle = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="8.25" r="2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.61 15.45C6.5 13.75 8.1 12.75 10 12.75s3.5 1 4.39 2.7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconNumero = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 15.5v-11l6.25 11v-11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="14.25" cy="8" r="2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12 13.5h4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/** The cursor is IconCursor at 0.6 scale; the button outline breaks where it passes. */
export const IconCursorButton = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.5 12h-3A2.5 2.5 0 0 1 3 9.5V7a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 17 7v.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.25 8.75l6.6 2.7-3 .9-.9 3Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPhone = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.5 3.5h2.2l1.2 3.2-1.6 1.4a9 9 0 0 0 4.6 4.6l1.4-1.6 3.2 1.2v2.2a2 2 0 0 1-2 2A12.5 12.5 0 0 1 3.5 5.5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAt = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13 7v3.75a2 2 0 0 0 4 0V10a7 7 0 1 0-2.75 5.56" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPaperclip = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M14.87 11.32L10.63 15.56A3.75 3.75 0 0 1 5.32 10.26L11.51 4.07A2.5 2.5 0 0 1 15.04 7.61L9.74 12.91A1.25 1.25 0 0 1 7.97 11.14L10.63 8.49" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPeople = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="7" cy="7" r="2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 16a4 4 0 0 1 8 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="13.5" cy="7.75" r="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13 12.25a3.5 3.5 0 0 1 4 3.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Notion's database toolbar Automations button.
export const IconBolt = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M11 3 5 11h4.75L9 17l6-8h-4.75L11 3Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSelect = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.5 10h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.5 9.25l1.5 1.5 1.5-1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Multi-select (tag pills) — database "multiSelect" property type
export const IconMultiSelect = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="9" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="8" y="11.25" width="9" height="4.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// ============================================================================
// Misc shared icons
// ============================================================================

// Columns layout tool — framed container split by a divider (layout columns;
// IconSplitView is the code editor/preview split, drawn as two separate panels)
export const IconColumns = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 5v10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Board view tab: Notion's viewBoard, the Table panel cut into three columns.
export const IconViewBoard = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.75 5v10M12.25 5v10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Tabs tool: the open tab is lit and has no floor. The floor under the other
// tabs curves up into its edge, which keeps it apart from IconCalendar's
// full-width header line.
export const IconTabs = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.5 4.5V7A1.5 1.5 0 0 0 10 8.5h7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Video / player icon — framed player with a play triangle (link-type: video)
export const IconVideo = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.75 7.75v4.5l3.75-2.25Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Music / audio icon — beamed eighth notes (link-type: audio)
export const IconMusic = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7.5 14.5V5l8-1.5V13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="5.75" cy="14.5" r="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="13.75" cy="13" r="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Map icon — trifold map with fold lines (link-type: map)
export const IconMap = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 5.5 7.75 3.5l4.5 2 4.5-2v11l-4.5 2-4.5-2-4.5 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.75 3.5v11M12.25 5.5v11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Chart icon — baseline with three bars (link-type: chart / data-viz)
export const IconChart = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 3.5v13h13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7 13v-3M10.5 13V6M14 13V8.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Filter — three centred rules that narrow, on the list rows (database toolbar)
export const IconFilter = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 6.5h13M6 10h8M8.5 13.5h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Sigma — a column's calculation (database header menu)
export const IconSigma = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M15 3.5H5l5.5 6.5L5 16.5h10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Sort — an up arrow and the same arrow turned over (database toolbar)
export const IconSort = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7 15.5v-11M3.5 8 7 4.5 10.5 8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13 4.5v11M9.5 12l3.5 3.5 3.5-3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Message / speech bubble icon — social post (link-type: social)
export const IconMessage = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.5 3.5h9A2.5 2.5 0 0 1 17 6v5.5a2.5 2.5 0 0 1-2.5 2.5H10l-3.5 2.75V14h-1A2.5 2.5 0 0 1 3 11.5V6a2.5 2.5 0 0 1 2.5-2.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Hint (annotation) icon: the card that opens, over the dotted word.
// The dots span IconUnderline's rule; they sit 0.25 lower to clear the card by one stroke.
export const IconAnnotation = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4" width="14" height="8" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 8h8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="4.75" cy="15.5" r="1" fill="currentColor"/>
  <circle cx="8.25" cy="15.5" r="1" fill="currentColor"/>
  <circle cx="11.75" cy="15.5" r="1" fill="currentColor"/>
  <circle cx="15.25" cy="15.5" r="1" fill="currentColor"/>
</svg>
`;

// File / document icon — page with a folded corner and text lines (link-type: document)
export const IconFile = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 3H11l4.5 4.5V15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 3v2.5a2 2 0 0 0 2 2h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Page block — IconFile's sheet with a solid fold, so it reads apart from the
// File block's glyph next to it in the toolbox.
export const IconPage = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="4.5" y="3" width="11" height="14" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 7h5M7.5 10h5M7.5 13h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Notion's pageEmpty: a bare folded sheet, no text lines. Taller than
// IconFile's sheet on purpose: Notion's glyph fills 14x17 of its 18px box.
export const IconPageEmpty = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="4.5" y="3" width="11" height="14" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconLock = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7 8V6.5a3 3 0 0 1 6 0V8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="4.5" y="8" width="11" height="8.5" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="12.25" r="1" fill="currentColor"/>
</svg>
`;

export const IconLockOpen = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7.25 8V5.75a2.75 2.75 0 0 1 5.5 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="4.5" y="8" width="11" height="8.5" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="12.25" r="1" fill="currentColor"/>
</svg>
`;

// ============================================================================
// File-type icons (20×20 / 1.25 house spec) — chosen by File block per
// extension/MIME category. Monochrome currentColor; the File block tints them
// per category via the .blok-file-icon[data-file-category] CSS rules.
// ============================================================================

// PDF has no glyph of its own: it reuses IconFile and is told apart by the red
// tint from .blok-file-icon[data-file-category="pdf"].

// Word-processing document — page with folded corner and three text lines
export const IconFileDoc = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 3H11l4.5 4.5V15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 3v2.5a2 2 0 0 0 2 2h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 10h5M7.5 13h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Spreadsheet — framed sheet with a 2×2 cell grid
export const IconFileSheet = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 3H11l4.5 4.5V15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 3v2.5a2 2 0 0 0 2 2h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="7" y="10" width="6" height="4.5" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7 12.25h6M10 10v4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Presentation — framed slide on a stand
export const IconFileSlides = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 3H11l4.5 4.5V15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 3v2.5a2 2 0 0 0 2 2h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="7" y="10.25" width="6" height="4" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Archive — box with a centered zipper and pull tab
export const IconFileArchive = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 3H11l4.5 4.5V15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 3v2.5a2 2 0 0 0 2 2h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 9.25v1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="8.75" y="12.5" width="2.5" height="2.25" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Pointer is mirrored across the diagonal through its tip.
export const IconCursor = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 3.5l13 5.25-6 1.75-1.75 6Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconHighlighter = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M12.5 3.25 16 6.75l-5 5-3.5-3.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 8.25 5.5 12.25l1.5 1.5 4-2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 16.5h7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconRectangle = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// The Panel frame with the corners rounded twice as far as IconRectangle's.
export const IconRoundedRectangle = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// The Panel frame around the box it lights; the gap between them is the dimmed area.
export const IconSpotlight = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="14" height="11" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="10" r="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Corners on the standalone circle (r 6.5), one at the top.
export const IconHexagon = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3l6.06 3.5v7L10 17l-6.06-3.5v-7Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// As wide as the Panel; kept flatter than the standalone circle.
export const IconEllipse = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <ellipse cx="10" cy="10" rx="7" ry="5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// The shaft is IconLineDiagonal.
export const IconArrowDiagonal = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.5 15.5l11-11M8.5 4.5h7v7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconLineDiagonal = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.5 15.5l11-11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEraser = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7.81 16.88L3.63 12.69a1.56 1.56 0 0 1 0 -2.2L10.5 3.63a1.56 1.56 0 0 1 2.2 0l3.38 3.38a1.56 1.56 0 0 1 0 2.2L8.44 16.88H16.88" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.56 7.5L12.19 13.13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// The filled half shares the droplet arc circle: center (10, 11.5), radius 5.
export const IconFill = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 3.5l3.9 4.9a5 5 0 1 1-7.8 0Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5 11.5h10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/**
 * Builds a columns-preset icon: one rounded frame split by `count - 1` evenly
 * spaced dividers, so it reads as a container holding exactly `count` columns
 * and keeps a constant stroke weight at any count (avoids the cramped barcode
 * look of N separate bars). Used by the ColumnList toolbox presets (2–5).
 */
export const buildIconColumnsCount = (count: number): string => {
  const x = 3;
  const y = 4.5;
  const w = 14;
  const h = 11;
  const step = w / count;
  const dividers = Array.from({ length: count - 1 }, (_, i) => {
    const dx = +(x + step * (i + 1)).toFixed(2);

    return `<line x1="${dx}" y1="${y}" x2="${dx}" y2="${y + h}" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>${dividers}</svg>`;
};

// Link to page: a file with an arrow leaving it
export const IconPageLink = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M14.5 8.5V7.5L10 3H5.5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 3v2.5a2 2 0 0 0 2 2h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.5 17l5-5M13 12h3.5v3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// ============================================================================
// 16-unit drawings. A 16 px icon is not a scaled 20 px icon: it has its own
// drawing with fewer parts, on a 16-unit canvas, with the same 1.25 line.
// Use `Icon<Name>16` wherever an icon is shown at 16 px. See README.md,
// "Size-true rules".
// ============================================================================

export const IconAlarm16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8.75" r="4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 6.5v2.25l1.6.95" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.28 5.45A6.6 6.6 0 0 1 4.90 2.92M11.10 2.92A6.6 6.6 0 0 1 13.72 5.45" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAlignCenter16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 2.5h11M2.5 13.5h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="4.5" y="5.25" width="7" height="5.5" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAlignLeft16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 2.5h11M2.5 13.5h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="2.5" y="5.25" width="7" height="5.5" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAlignRight16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 2.5h11M2.5 13.5h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="6.5" y="5.25" width="7" height="5.5" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAnnotation16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="2.5" width="12" height="7" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="4" cy="13" r="1" fill="currentColor"/>
  <circle cx="8" cy="13" r="1" fill="currentColor"/>
  <circle cx="12" cy="13" r="1" fill="currentColor"/>
</svg>
`;

export const IconArrowDiagonal16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 12.75l9.5-9.5M6.75 3.25h6v6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconArrowDownLine16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2.5v7M5 6.5l3 3 3-3M3 13.5h10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconArrowLeftSmall16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M13 8H3M7.5 3.5 3 8l4.5 4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconArrowRightLine16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 8H10M7 5l3 3-3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.5 3v10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconArrowRightSmall16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 8h10M8.5 3.5 13 8l-4.5 4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconArrowUp16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 13.5v-11M4 6.5l4-4 4 4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAskAiActionItems16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 3h1.5a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1-.75-.75v-1.5a.75.75 0 0 1 .75-.75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.25 10h1.5a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1-.75-.75v-1.5a.75.75 0 0 1 .75-.75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.25 4.5h5.25M8.25 11.5h5.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAskAiContinue16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 4h11M2.5 8h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 12h2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="8.25" cy="12" r="0.75" fill="currentColor"/>
  <circle cx="10.75" cy="12" r="0.75" fill="currentColor"/>
  <circle cx="13.25" cy="12" r="0.75" fill="currentColor"/>
</svg>
`;

export const IconAskAiExplain16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4 2h8a2 2 0 0 1 2 2v5.75a2 2 0 0 1-2 2H7.5l-3 2.25v-2.25H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.75 5.5a1.25 1.25 0 1 1 1.9 1.07c-.4.24-.65.4-.65.68" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 9.4h.01" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAskAiImprove16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 3.5h6l2.5 3L8 12.5l-5.5-6Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 6.5h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAskAiLonger16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 6h5.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 10h5.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.5 5 12 3.5 13.5 5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.5 11l1.5 1.5 1.5-1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAskAiProofread16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 4.5h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 10.75q1.375-2 2.75 0t2.75 0 2.75 0 2.75 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAskAiShorter16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 4h5.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 8h5.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 12h5.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.5 3.5 12 5l1.5-1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.5 12.5 12 11l1.5 1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAskAiSimplify16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 10.5C4.5 10.5 6.75 8 8.5 5.5 9.5 4 11 4.25 11 5.75 11 7.5 7.75 8.5 7.75 10.25 7.75 11.75 9.75 12.25 11 10.75 12 9.5 12.75 8 14 8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAskAiSummarize16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 3.5c4 0 4 4.5 8 4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2 12.5c4 0 4-4.5 8-4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2 8h12" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconAt16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 6v2.5a1.75 1.75 0 0 0 3.5 0V8a5.5 5.5 0 1 0-2.25 4.44" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconBoard16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="4.5" height="9" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="9.5" y="3.5" width="4.5" height="5.5" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconBold16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.75 7.5h3.75a3 3 0 0 1 0 6H4.75V2.5H8a2.5 2.5 0 0 1 0 5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconBolt16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M9 2.5 4 9h3.5L7 13.5 12 7H8.5L9 2.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconBookmark16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.5 2h5A1.5 1.5 0 0 1 12 3.5V14l-4-3-4 3V3.5A1.5 1.5 0 0 1 5.5 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCalendar16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2.5" y="4" width="11" height="10" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 7.5h10M5.5 2.25v2.5M10.5 2.25v2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCallout16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="5.25" cy="8" r="1" fill="currentColor"/>
  <path d="M8.5 8h2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCaption16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="2" width="12" height="8" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.25 8 5.25 5l5 5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 13.5h9" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconChangeType16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.5 3h1A1.5 1.5 0 0 1 11 4.5v8M8.5 10l2.5 2.5 2.5-2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.5 13h-1A1.5 1.5 0 0 1 5 11.5v-8M2.5 6 5 3.5 7.5 6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconChart16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 2.5v11h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 13.5V9M9.25 13.5V4.5M12.5 13.5V7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCheck16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 8.25 6 11.75l7.5-7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCheckbox16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2.5" y="2.5" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.5 8l1.75 1.75L10.5 6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCheckboxFilled16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2.5" y="2.5" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.75 4.75h4.5a1 1 0 0 1 1 1v4.5a1 1 0 0 1-1 1h-4.5a1 1 0 0 1-1-1v-4.5a1 1 0 0 1 1-1ZM6.15 8.6L7.15 9.6A0.5 0.5 0 0 0 7.89 9.56L9.89 7.06A0.5 0.5 0 0 0 9.11 6.44L7.46 8.5L6.85 7.9A0.5 0.5 0 0 0 6.15 8.6Z" fill="currentColor" fill-rule="evenodd"/>
</svg>
`;

export const IconChevronDoubleRight16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.5 5l3 3-3 3M8.5 5l3 3-3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconChevronDown16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 6.5l3 3 3-3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconChevronLeft16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M9.5 5l-3 3 3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconChevronRight16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 5l3 3-3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconChevronUpDown16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 6l3-3 3 3M5 10l3 3 3-3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconClearContents16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.25 6.25l3.5 3.5M9.75 6.25l-3.5 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconClearContentsFilled16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M1.875 8a6.125 6.125 0 1 0 12.25 0a6.125 6.125 0 1 0-12.25 0ZM8 7.116L9.308 5.808A.625.625 0 0 1 10.192 6.692L8.884 8L10.192 9.308A.625.625 0 0 1 9.308 10.192L8 8.884L6.692 10.192A.625.625 0 0 1 5.808 9.308L7.116 8L5.808 6.692A.625.625 0 0 1 6.692 5.808Z" fill="currentColor" fill-rule="evenodd"/>
</svg>
`;

export const IconClearFormat16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 4.25V2.5H10v1.75M6.25 2.5v11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.75 9.75l3.75 3.75M13.5 9.75 9.75 13.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconClock16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 5.25V8l2 1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCode16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 4.5 2.5 8 6 11.5M10 4.5 13.5 8 10 11.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCodeBlock16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.5 5.5 2 8l2.5 2.5M11.5 5.5 14 8l-2.5 2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9 3.5 7 12.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCollapseFullscreen16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 3.5v1a2 2 0 0 1-2 2H2M11 3.5v1a2 2 0 0 0 2 2h1M14 9.5h-1a2 2 0 0 0-2 2v1M5 12.5v-1a2 2 0 0 0-2-2H2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconColumnInsertLeft16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="2.5" width="3" height="11" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14 8H7.75M10.75 5l-3 3 3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconColumnInsertRight16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="11" y="2.5" width="3" height="11" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2 8h6.25M5.25 5l3 3-3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconColumns16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 4v8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCopy16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="6.25" y="6.25" width="7.75" height="7.75" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 10A1.5 1.5 0 0 1 2 8.5v-5A1.5 1.5 0 0 1 3.5 2h5A1.5 1.5 0 0 1 10 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCreditCard16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 6.5h11M4.75 9.5H7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCrop16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.75 2.5v7.75a1 1 0 0 0 1 1h7.75M2.5 4.75h7.75a1 1 0 0 1 1 1v7.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCross16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCurrency16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.8 6.4c-.25-.55-.95-.9-1.8-.9-1 0-1.8.5-1.8 1.25 0 1.6 3.6.9 3.6 2.5 0 .75-.8 1.25-1.8 1.25-.85 0-1.55-.35-1.8-.9M8 4.75v.75M8 10.5v.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCursor16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 2.5l11 4.5-5 1.5-1.5 5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconCursorButton16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 9.5H4a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2V6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.25 7l5.25 2.25-2.5.75-.75 2.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconDatabase16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <ellipse cx="8" cy="4" rx="5.5" ry="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 4v8c0 1.1 2.46 2 5.5 2s5.5-.9 5.5-2V4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 8c0 1.1 2.46 2 5.5 2s5.5-.9 5.5-2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconDatabaseInline16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 5v-.5a2 2 0 0 1 2-2H5M11 2.5h.5a2 2 0 0 1 2 2V5M13.5 11v.5a2 2 0 0 1-2 2H11M5 13.5h-.5a2 2 0 0 1-2-2V11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="5.25" y="5.25" width="5.5" height="5.5" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconDatabaseLinked16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 6.5h12V5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.5 13.5l4-4M10.5 9.5h3v3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 3.5v8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconDotsHorizontal16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="3.25" cy="8" r="1.25" fill="currentColor"/>
  <circle cx="8" cy="8" r="1.25" fill="currentColor"/>
  <circle cx="12.75" cy="8" r="1.25" fill="currentColor"/>
</svg>
`;

export const IconDownload16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2.5v7M5.25 6.75 8 9.5l2.75-2.75M2.5 10.5v1a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEllipse16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 8a6 4.25 0 1 0 12 0a6 4.25 0 1 0-12 0Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiBall16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 8A5.5 5.5 0 0 0 8 2.5M13.5 8A5.5 5.5 0 0 0 8 13.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiBowl16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 7.5h12c-.5 2.5-2.5 3.75-6 3.75S2.5 10 2 7.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 14h4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.5 4.75c-.75-.75.75-1.75 0-2.75M9.5 4.75c-.75-.75.75-1.75 0-2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiDice16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <g data-blok-dice-roll="">
    <g transform="rotate(-12 8 8)">
      <rect x="3" y="3" width="10" height="10" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="5.75" cy="5.75" r="0.75" fill="currentColor" data-blok-dice-pip="corner"/>
      <circle cx="10.25" cy="5.75" r="0.75" fill="currentColor"/>
      <circle cx="5.75" cy="8" r="0.75" fill="currentColor" data-blok-dice-pip="side" transform="scale(0)"/>
      <circle cx="8" cy="8" r="0.75" fill="currentColor" data-blok-dice-pip="center"/>
      <circle cx="10.25" cy="8" r="0.75" fill="currentColor" data-blok-dice-pip="side" transform="scale(0)"/>
      <circle cx="5.75" cy="10.25" r="0.75" fill="currentColor"/>
      <circle cx="10.25" cy="10.25" r="0.75" fill="currentColor" data-blok-dice-pip="corner"/>
    </g>
  </g>
  <path d="M2.25 12.5 1 11.75M13.75 12.5 15 11.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" data-blok-dice-impact="" transform="scale(0)"/>
</svg>
`;

export const IconEmojiFlag16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 13.75V2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.25 2.75h9.5l-2.25 3.25 2.25 3.25H3.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiGamepad16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.75 3.5h4.5c1.75 0 2.75 1 3.1 2.75l.5 3.25c.35 2-1 3-2.35 2L10 10.5H6l-1.5 1c-1.35 1-2.7 0-2.35-2l.5-3.25C3 4.5 4 3.5 5.75 3.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.5 7H7M6.25 6.25v1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10.25" cy="7" r="1" fill="currentColor"/>
</svg>
`;

export const IconEmojiGlobe16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.25 3.25c-.75 1.75-.25 3 1.5 3.25s2.25 1.75 1.25 2.75c-.75.75-.5 2.25-1.25 4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.75 5.25c-1.5 0-1.75 1.25-.9 1.9.5.4 1.1.6 1.6 1.4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiHeart16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 13.25 3.1 8.35a3.25 3.25 0 0 1 4.6-4.6l.3.3.3-.3a3.25 3.25 0 0 1 4.6 4.6Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiHearts16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 13.75C4 12.5 2 11 2 9C2 7.75 3 6.75 4.25 6.75C5 6.75 5.6 7.15 6 7.75C6.4 7.15 7 6.75 7.75 6.75C9 6.75 10 7.75 10 9C10 11 8 12.5 6 13.75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.75 6.25C10.5 5.4 9.5 4.6 9.5 3.5C9.5 2.75 10.05 2.25 10.65 2.25C11.15 2.25 11.5 2.5 11.75 2.9C12 2.5 12.35 2.25 12.85 2.25C13.45 2.25 14 2.75 14 3.5C14 4.6 13 5.4 11.75 6.25Z" fill="currentColor"/>
</svg>
`;

export const IconEmojiLightbulb16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.75 9.9c-.15-.5-.3-.75-.65-1.15a4 4 0 1 1 5.8 0c-.35.4-.5.65-.65 1.15" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.75 11.75h4.5M6.75 14h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiMap16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 13.75C5 10.6 3.75 8.5 3.75 6.25a4.25 4.25 0 0 1 8.5 0c0 2.25-1.25 4.35-4.25 7.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="8" cy="6.25" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavBall16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.25 4.25c1.75 1.75 1.75 5.75 0 7.5M11.75 4.25c-1.75 1.75-1.75 5.75 0 7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavBurger16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 5.5a5.5 3.25 0 0 1 11 0Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2 8.1q1.5-1 3 0t3 0 3 0 3 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 11h11v1.00a1.75 1.75 0 0 1-1.75 1.75h-7.5a1.75 1.75 0 0 1-1.75-1.75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavCar16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 11.5H3a1 1 0 0 1-1-1v-2a1.25 1.25 0 0 1 1.25-1.25h.5L5.2 4.15a1.5 1.5 0 0 1 1.35-.9h2.9a1.5 1.5 0 0 1 1.35.9l1.45 3.1h.5A1.25 1.25 0 0 1 14 8.5v2a1 1 0 0 1-1 1h-.25M6.25 11.5h3.5M3.75 7.25h8.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="4.75" cy="11.5" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="11.25" cy="11.5" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavCat16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 6.5l.4-3c.1-.5.55-.65.9-.35L6.4 4.75c1.05-.25 2.15-.25 3.2 0l2.1-1.6c.35-.3.8-.15.9.35l.4 3c.6.8 1 1.75 1 2.75 0 2.5-2.5 4.25-6 4.25s-6-1.75-6-4.25c0-1 .4-1.95 1-2.75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="6" cy="8.75" r="1" fill="currentColor"/>
  <circle cx="10" cy="8.75" r="1" fill="currentColor"/>
</svg>
`;

export const IconEmojiNavSmile16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="6.5" cy="6.25" r="1" fill="currentColor"/>
  <circle cx="9.5" cy="6.25" r="1" fill="currentColor"/>
  <path d="M5.75 9.5c1.25 1.65 3.25 1.65 4.5 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavSparkles16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 5Q7 9 11 9.5Q7 10 6.5 14Q6 10 2 9.5Q6 9 6.5 5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.75 2Q12 4 14 4.25Q12 4.5 11.75 6.5Q11.5 4.5 9.5 4.25Q11.5 4 11.75 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiSmile16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="6.25" cy="6.5" r="1" fill="currentColor"/>
  <circle cx="9.75" cy="6.5" r="1" fill="currentColor"/>
  <path d="M6 9.75c1 1.25 3 1.25 4 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiSparkles16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.25 5.5Q6.75 9.25 10.5 9.75Q6.75 10.25 6.25 14Q5.75 10.25 2 9.75Q5.75 9.25 6.25 5.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.75 2Q12 4 14 4.25Q12 4.5 11.75 6.5Q11.5 4.5 9.5 4.25Q11.5 4 11.75 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="3.25" cy="3.75" r="1" fill="currentColor"/>
</svg>
`;

export const IconEmojiSprout16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 8C4.75 8 2 6.25 2 2.75c3.5 0 5.5 2.25 6 5.25Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 8c.5-3 2.25-4.25 5.5-4.25 0 3-2.25 4.25-5.5 4.25Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 13.5V8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiStar16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2.5L9.75 6L13.75 6.75L10.75 9.5L11.5 13.25L8 11.5L4.5 13.25L5.25 9.5L2.25 6.75L6.25 6Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiUtensils16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 2.5V5a2.75 2.75 0 0 0 5.5 0V2.5M4.75 2.5v11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.25 4.75a1.75 2.25 0 1 0 3.5 0a1.75 2.25 0 1 0-3.5 0ZM12 7v6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiWink16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="6.25" cy="6.5" r="1" fill="currentColor"/>
  <path d="M9.5 6.5h.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 9.75c1 1.25 3 1.25 4 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEquation16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 8l2 4.5L7 3.5h6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9 7.5l3.5 3.5M12.5 7.5 9 11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEraser16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.25 13.5 2.9 10.15a1.25 1.25 0 0 1 0-1.76L8.4 2.9a1.25 1.25 0 0 1 1.76 0l2.7 2.7a1.25 1.25 0 0 1 0 1.76L6.75 13.5H13.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.25 6 9.75 10.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconExpandDiagonal16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 13 13 3M8.5 3H13v4.5M7.5 13H3V8.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconExpandFullscreen16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 3.5H4a2 2 0 0 0-2 2v1M11 3.5h1a2 2 0 0 1 2 2v1M14 9.5v1a2 2 0 0 1-2 2h-1M5 12.5H4a2 2 0 0 1-2-2v-1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEyeClosed16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 4.5C4 10.5 12 10.5 14 4.5M8 9v2.5M5 8.25 4 10M11 8.25l1 1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEyeSlash16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 8A6.7 6.7 0 0 1 14 8A6.7 6.7 0 0 1 2 8Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="8" cy="8" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 3l10 10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconFanDeck16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 11.63V3.5a1.25 1.25 0 0 1 1.25-1.25H5A1.25 1.25 0 0 1 6.25 3.5v8.13a1.875 1.875 0 0 1-3.75 0Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.25 6.75l2.7-2.7a1 1 0 0 1 1.4 0l1.15 1.15a1 1 0 0 1 0 1.4l-3.65 3.65h4.4a1.25 1.25 0 0 1 1.25 1.25v.75a1.25 1.25 0 0 1-1.25 1.25H4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.38 11.63h.01" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconFile16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 2h4.5l3 3v7.5A1.5 1.5 0 0 1 11 14H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.5 2v2a1 1 0 0 0 1 1h2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
</svg>
`;

export const IconFileArchive16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 2h4.5l3 3v7.5A1.5 1.5 0 0 1 11 14H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.5 2v2a1 1 0 0 0 1 1h2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M8 8.75v2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconFileDoc16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 2h4.5l3 3v7.5A1.5 1.5 0 0 1 11 14H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.5 2v2a1 1 0 0 0 1 1h2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M6.25 8.25h3.5M6.25 11h2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconFileSheet16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 2h4.5l3 3v7.5A1.5 1.5 0 0 1 11 14H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.5 2v2a1 1 0 0 0 1 1h2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M3.5 10h9M6.5 10v4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconFileSlides16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 2h4.5l3 3v7.5A1.5 1.5 0 0 1 11 14H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.5 2v2a1 1 0 0 0 1 1h2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <rect x="6.25" y="8.75" width="3.5" height="2.5" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconFill16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2.5l3.25 4.75a4 4 0 1 1-6.5 0Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4 9.5h8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconFilter16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 4.5h11M4.5 8h7M6.5 11.5h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconFlipHorizontal16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2.5v11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2 4.75 5.25 8 2 11.25Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14 4.75 10.75 8 14 11.25Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconFolderQuestion16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 3.75a1.5 1.5 0 0 1 1.5-1.5H6l1.5 1.5h5a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-9a1.5 1.5 0 0 1-1.5-1.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.6 7.4A1.4 1.4 0 0 1 9.4 7.5c0 1-1.4 1.05-1.4 2.15" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 11.65h.01" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconForm16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M11.5 4.5V3.5A1.5 1.5 0 0 0 10 2H4a1.5 1.5 0 0 0-1.5 1.5v9A1.5 1.5 0 0 0 4 14h.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.25 5.5h3.5M5.25 8.25h2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.75 14l.75-2.75 4-4a1.41 1.41 0 0 1 2 2l-4 4Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.25 8.5l2 2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconGallery16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="4.5" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="9.5" y="3.5" width="4.5" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="2" y="9.5" width="4.5" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="9.5" y="9.5" width="4.5" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconGlobe16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 2.5a2.5 5.5 0 0 0 0 11a2.5 5.5 0 0 0 0-11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 8h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconGroup16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 5.25h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="2" y="8.25" width="3" height="3" rx="0.75" fill="currentColor"/>
  <rect x="6.5" y="8.25" width="3" height="3" rx="0.75" fill="currentColor"/>
  <rect x="11" y="8.25" width="3" height="3" rx="0.75" fill="currentColor"/>
</svg>
`;

export const IconH116 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 3v10M7.5 3v10M2.5 8h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 8.75l2.25-1.75v6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconH216 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 3v10M7.5 3v10M2.5 8h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.25 8.5a1.6 1.6 0 0 1 3.2.1c0 .75-.5 1.2-1.1 1.75l-2.1 2.65h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconH316 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 3v10M7.5 3v10M2.5 8h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.25 7h3.25l-1.75 2.5a1.75 1.75 0 1 1-1.5 2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconH416 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 3v10M7.5 3v10M2.5 8h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.75 13v-6l-2.5 4h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconH516 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 3v10M7.5 3v10M2.5 8h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.5 7h-3l-.25 2.6a2 2 0 1 1 0 2.65" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconH616 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 3v10M7.5 3v10M2.5 8h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.25 7.4c-1.75-1-3 .5-3 3.85a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 1 0-3.5 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconHash16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 2.5l-1 11M10.5 2.5l-1 11M3 6h10.5M2.5 10H13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconHeaderColumn16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 8h7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 3.5H4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h2Z" fill="currentColor"/>
</svg>
`;

export const IconHeaderRow16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 7v5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M14 7V5.5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2V7Z" fill="currentColor"/>
</svg>
`;

export const IconHeading16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.5 2.5v11M11.5 2.5v11M4.5 8h7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconHelp16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.5 6.4A1.5 1.5 0 0 1 9.5 6.5c0 1.1-1.5 1.15-1.5 2.4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 11.1h.01" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconHexagon16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2l5.25 3v6L8 14l-5.25-3V5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconHighlighter16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 6.75 9.9 2.85a1 1 0 0 1 1.4 0l1.85 1.85a1 1 0 0 1 0 1.4L9.25 10Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 6.75 4.5 10 5.75 11.25 9.25 10Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M2.5 14h6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconImage16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10.5" cy="6.75" r="1" fill="currentColor"/>
  <path d="M2.25 10.25 5.5 7l5.5 5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconImageBroken16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.75 3.5 6.25 6.75l2 2.25-1 3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10.75" cy="6.75" r="1" fill="currentColor"/>
</svg>
`;

export const IconInfo16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 7.5v3.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 5.25h.01" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconInsertAbove16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 10V2.5M5 5.5 8 2.5l3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 13.5h10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconInsertBelow16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 6v7.5M5 10.5l3 3 3-3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 2.5h10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconInsertLeft16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M10 8H2.5M5.5 5l-3 3 3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.5 3v10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconInsertRight16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 8h7.5M10.5 5l3 3-3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 3v10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconItalic16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7 2.5h5M4 13.5h5M9.5 2.5l-3 11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconLetterCase16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.25 12.5 4.75 3.5l2.5 9M3.25 9.25h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="11.75" cy="10.5" r="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.75 8.5v4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconLineDiagonal16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 12.75l9.5-9.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconLink16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.25 4.25l.5-.5a3.89 3.89 0 0 1 5.5 5.5l-.5.5M4.25 6.25l-.5.5a3.89 3.89 0 0 0 5.5 5.5l.5-.5M6 10l4-4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconLinkExternal16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M13.5 9.25v2.25a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 8l5.5-5.5M9.75 2.5h3.75v3.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconList16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2.5" y="3.5" width="11" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="2.5" y="9.5" width="11" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconListBulleted16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 4.5h5.5M8 11.5h5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="3.5" cy="4.5" r="1" fill="currentColor"/>
  <circle cx="3.5" cy="11.5" r="1" fill="currentColor"/>
</svg>
`;

export const IconListChecklist16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 4.5h5.5M8 11.5h5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.25 4.5 3.5 5.75l2-2.5M2.25 11.5l1.25 1.25 2-2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconListNumbered16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 4.5h5.5M8 11.5h5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.75 3.5 4 2.75v3.5M2.5 11a1.25 1.25 0 0 1 2.5 0c0 .5-.4.85-.8 1.2L2.5 13.25H5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconLock16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.25 6.5V5a2.75 2.75 0 0 1 5.5 0v1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="2.75" y="6.5" width="10.5" height="7" rx="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="8" cy="10" r="1" fill="currentColor"/>
</svg>
`;

export const IconLockOpen16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.25 6.5V4.75a2.75 2.75 0 0 1 5.5 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="2.75" y="6.5" width="10.5" height="7" rx="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="8" cy="10" r="1" fill="currentColor"/>
</svg>
`;

export const IconMail16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.75 6.25 8 8.75l3.25-2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconMap16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 4.5l4-1.75 4 1.75 4-1.75v9l-4 1.75-4-1.75-4 1.75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 2.75v9M10 4.5v9" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconMenu16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="6" cy="3.25" r="1.25" fill="currentColor"/>
  <circle cx="10" cy="3.25" r="1.25" fill="currentColor"/>
  <circle cx="6" cy="8" r="1.25" fill="currentColor"/>
  <circle cx="10" cy="8" r="1.25" fill="currentColor"/>
  <circle cx="6" cy="12.75" r="1.25" fill="currentColor"/>
  <circle cx="10" cy="12.75" r="1.25" fill="currentColor"/>
</svg>
`;

export const IconMergeCells16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2v7.25Q7.25 12.25 4 14M8 9.25Q8.75 12.25 12 14M5 5 8 2l3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconMessage16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4 2.5h8a2 2 0 0 1 2 2V9a2 2 0 0 1-2 2H8l-3 2.5V11H4a2 2 0 0 1-2-2V4.5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconMinus16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 8h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconMoveDown16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2.5v11M5 10.5l3 3 3-3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconMoveLeft16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M13.5 8h-11M5.5 5l-3 3 3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconMoveRight16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 8h11M10.5 5l3 3-3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconMultiSelect16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3" width="7.5" height="3.5" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="6.5" y="9.5" width="7.5" height="3.5" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconMusic16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.25 11.75v-7.5l6.5-1.5v7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="4.75" cy="11.75" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="11.25" cy="10.25" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconNumero16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.25 12.5v-9l5.25 9v-9" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="12" cy="5.25" r="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.25 9.75h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPackage16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2l5.25 3v6L8 14l-5.25-3V5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.75 5 8 8l5.25-3M8 8v6M5.38 3.5l5.25 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPage16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3.5" y="2" width="9" height="12" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 5.25h4M6 8h4M6 10.75h2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPageEmpty16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="3.5" y="2" width="9" height="12" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPageLayout16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="4.5" height="9" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="9.5" y="3.5" width="4.5" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="9.5" y="9.5" width="4.5" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPageLink16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M11.5 6.5V5l-3-3H4A1.5 1.5 0 0 0 2.5 3.5v9A1.5 1.5 0 0 0 4 14h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.5 2v2a1 1 0 0 0 1 1h2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M9.5 13.5l4-4M10.5 9.5h3v3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPaintBrush16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.75 6.5V3.25a1.25 1.25 0 0 1 2.5 0V6.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 6.5h9v6A1.5 1.5 0 0 1 11 14H5a1.5 1.5 0 0 1-1.5-1.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 9.25h9M8 14v-2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPaintRoller16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="2" width="9" height="4" rx="1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 4h1.5A1.5 1.5 0 0 1 14 5.5v1.75a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 0 8 10.25V14" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPaperclip16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M12.43 9.76L9.42 12.77A3.75 3.75 0 0 1 4.12 7.46L8.71 2.87A2.5 2.5 0 0 1 12.25 6.4L8.36 10.29A1.25 1.25 0 0 1 6.59 8.52L8.36 6.76" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPeekCenter16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="5.5" y="6" width="5" height="4" rx="0.5" fill="currentColor"/>
</svg>
`;

export const IconPeekFull16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="4" y="5.5" width="8" height="5" rx="0.75" fill="currentColor"/>
</svg>
`;

export const IconPeekSide16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 3.5H12a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H10Z" fill="currentColor"/>
</svg>
`;

export const IconPencil16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 10 10.25 3.25a1 1 0 0 1 1.4 0l1.1 1.1a1 1 0 0 1 0 1.4L6 12.5l-3.5 1Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9 4.5l2.5 2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPencilLine16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.25 10 10 3.25a1 1 0 0 1 1.4 0l.85.85a1 1 0 0 1 0 1.4L5.5 12.25l-3 .75Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.75 4.5l2.25 2.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.75 13h4.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPeople16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="5.5" cy="5" r="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2 13a3.5 3.5 0 0 1 7 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="11.5" cy="5.75" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.25 10.25A2.75 2.75 0 0 1 14 13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPhone16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.25 2.5h2l1 2.75-1.5 1.25a7.5 7.5 0 0 0 3.75 3.75l1.25-1.5 2.75 1v2a1.75 1.75 0 0 1-1.75 1.75A10.5 10.5 0 0 1 2.5 4.25 1.75 1.75 0 0 1 4.25 2.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPin16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.25 2.5h5.5M6.5 2.5v3.25L4.25 9h7.5L9.5 5.75V2.5M8 9v4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPinFilled16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 2.5v3.25L4.25 9h7.5L9.5 5.75V2.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.25 2.5h5.5M8 9v4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPinSlash16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.25 2.5h5.5M6.5 2.5v2M5.38 7.38 4.25 9h2M9.5 2.5v3.25L11.75 9M8 10.5v3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 3l10 10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlacement16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="3.25" cy="3.25" r="1.25" fill="currentColor"/>
  <circle cx="8" cy="3.25" r="1.25" fill="currentColor"/>
  <circle cx="12.75" cy="3.25" r="1.25" fill="currentColor"/>
  <circle cx="3.25" cy="8" r="1.25" fill="currentColor"/>
  <circle cx="8" cy="8" r="1.25" fill="currentColor"/>
  <circle cx="12.75" cy="8" r="1.25" fill="currentColor"/>
  <circle cx="3.25" cy="12.75" r="1.25" fill="currentColor"/>
  <circle cx="8" cy="12.75" r="1.25" fill="currentColor"/>
  <circle cx="12.75" cy="12.75" r="1.25" fill="currentColor"/>
</svg>
`;

export const IconPlayerBackward16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M13.5 5v6l-4-3Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.75 5v6l-4-3Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlayerForward16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 5v6l4-3Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.25 5v6l4-3Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlayerLoop16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.25 10.75a2.75 2.75 0 0 1 0-5.5H8M6.5 3.75 8 5.25 6.5 6.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.75 5.25a2.75 2.75 0 0 1 0 5.5H8M9.5 9.25 8 10.75l1.5 1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlayerPause16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.5 5h1v6h-1Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.5 5h1v6h-1Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlayerPip16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="7.25" y="6.75" width="4" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlayerPlay16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.5 4.5v7l6-3.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlayerSettings16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.62 3.98L6.90 2.36L9.10 2.36L9.38 3.98L10.79 4.79L12.34 4.23L13.44 6.13L12.17 7.19L12.17 8.81L13.44 9.87L12.34 11.77L10.79 11.21L9.38 12.02L9.10 13.64L6.90 13.64L6.62 12.02L5.21 11.21L3.66 11.77L2.56 9.87L3.83 8.81L3.83 7.19L2.56 6.13L3.66 4.23L5.21 4.79Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="8" cy="8" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlayerSpeed16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.24 12A5.5 5.5 0 1 1 12.76 12" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.75 9.75l2.5-2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlayerTheater16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.75 8h6.5M6.25 6.5 4.75 8l1.5 1.5M9.75 6.5l1.5 1.5-1.5 1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlayerVolume16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7.25 4 4.75 6H3.5a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h1.25l2.5 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 6.25A3 3 0 0 1 10 9.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.25 4.5A5.75 5.75 0 0 1 12.25 11.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlayerVolumeMute16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7.25 4 4.75 6H3.5a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h1.25l2.5 2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 6.25l3.5 3.5M13.5 6.25 10 9.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPlus16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 8h11M8 2.5v11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconPreview16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2 8A6.7 6.7 0 0 1 14 8A6.7 6.7 0 0 1 2 8Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="8" cy="8" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconQuote16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.25 9.5C2.25 6.25 3.75 4.5 6.5 3.75A.625 .625 0 0 1 6.75 5C5.25 5.5 4.25 6.25 3.75 7.5A2.5 2.5 0 1 1 2.25 9.5Z" fill="currentColor"/>
  <path d="M9 9.5C9 6.25 10.5 4.5 13.25 3.75A.625 .625 0 0 1 13.5 5C12 5.5 11 6.25 10.5 7.5A2.5 2.5 0 1 1 9 9.5Z" fill="currentColor"/>
</svg>
`;

export const IconRectangle16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconReplace16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 5h10M10.5 2.5 13 5l-2.5 2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13 11H3M5.5 8.5 3 11l2.5 2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconReturn16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M13.5 3v5a2 2 0 0 1-2 2h-9M5.5 7l-3 3 3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconRose16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 8c2.25-2.25 5.5-1.75 5.5 0S10.25 10.25 8 8C5.75 5.75 6.25 2.5 8 2.5S10.25 5.75 8 8c-2.25 2.25-5.5 1.75-5.5 0S5.75 5.75 8 8c2.25 2.25 1.75 5.5 0 5.5S5.75 10.25 8 8Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconRotateLeft16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2.5" y="8.5" width="5" height="5" rx="1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.5 10.5V8.25a4 4 0 0 0-4-4H6.25M8 2.5 6.25 4.25 8 6" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconRoundedRectangle16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSearch16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.25 10.25l3.25 3.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSelect16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8.25 7.25l1.5 1.5 1.5-1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSelectCircle16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.5 7 8 9.5l2.5-2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSidebarRight16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 4v8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSigma16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M12 2.5H4L8.5 8 4 13.5h8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSliders16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 5h5.75a1.75 1.75 0 0 0 3.5 0H13.5M11.75 5a1.75 1.75 0 0 0-3.5 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 11h1.75a1.75 1.75 0 0 0 3.5 0H13.5M7.75 11a1.75 1.75 0 0 0-3.5 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSort16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 13V3M2.5 5.5 5 3l2.5 2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 3v10M8.5 10.5 11 13l2.5-2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSpacer16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 2.5h11M2.5 13.5h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.75 6.5 8 5.25l1.25 1.25M6.75 9.5 8 10.75l1.25-1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSplitCell16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 14V8C8 5.5 5.75 4 4 2M8 8C8 5.5 10.25 4 12 2M4 4.5V2h2.5M12 4.5V2H9.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSplitView16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="4.5" height="9" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="9.5" y="3.5" width="4.5" height="9" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSpotlight16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="8" cy="8" r="1.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconStarFilled16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2.8L9.69 6.22L13.47 6.77L10.73 9.44L11.38 13.2L8 11.43L4.62 13.2L5.27 9.44L2.53 6.77L6.31 6.22Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconStatusCircle16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M11.75 8H14M10.75 10.75l1.5 1.5M8 11.75V14M5.25 10.75l-1.5 1.5M4.25 8H2M5.25 5.25l-1.5-1.5M8 4.25V2M10.75 5.25l1.5-1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconStrikethrough16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 8h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.25 5.25C11.25 3.7 9.85 2.5 8 2.5S4.75 3.7 4.75 5.25C4.75 6.6 5.25 7.5 6.5 8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M9.5 8c1.25.5 1.75 1.4 1.75 2.75 0 1.55-1.4 2.75-3.25 2.75s-3.25-1.2-3.25-2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSubscript16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 3l5 5M7.5 3l-5 5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.25 8.5a1.6 1.6 0 0 1 3.2.1c0 .75-.5 1.2-1.1 1.75l-2.1 2.65h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconSuperscript16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 8l5 5M7.5 8l-5 5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.25 4.5a1.6 1.6 0 0 1 3.2.1c0 .75-.5 1.2-1.1 1.75l-2.1 2.65h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTable16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 8h11M6 4v8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTableCellMenuDots16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="3.25" cy="8" r="1.0625" fill="currentColor"/>
  <circle cx="8" cy="8" r="1.0625" fill="currentColor"/>
  <circle cx="12.75" cy="8" r="1.0625" fill="currentColor"/>
</svg>
`;

export const IconTableGripDots16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="6" cy="3.25" r="1.0625" fill="currentColor"/>
  <circle cx="10" cy="3.25" r="1.0625" fill="currentColor"/>
  <circle cx="6" cy="8" r="1.0625" fill="currentColor"/>
  <circle cx="10" cy="8" r="1.0625" fill="currentColor"/>
  <circle cx="6" cy="12.75" r="1.0625" fill="currentColor"/>
  <circle cx="10" cy="12.75" r="1.0625" fill="currentColor"/>
</svg>
`;

export const IconTableOfContents16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 3.5h8M4 8h8M5.5 12.5h8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTabs16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7 3.5v2A1.5 1.5 0 0 0 8.5 7H14" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTemplates16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2.5" y="5.25" width="8.25" height="8.25" rx="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5.25 2.5h6.25a2 2 0 0 1 2 2v6.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconText16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3 4.75V2.5h10v2.25M8 2.5v11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTextLines16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 4h11M2.5 8h11M2.5 12h7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTextSizeLarge16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M3.5 13.5 8 2.5l4.5 11M5.25 9.25h5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTextSizeSmall16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.25 11.5 8 4.5l2.75 7M6.25 9h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTicket16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4 3.5h8a2 2 0 0 1 2 2v1.25a1.25 1.25 0 0 0 0 2.5v1.25a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9.25a1.25 1.25 0 0 0 0-2.5V5.5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 6.25v.25M10 9.5v.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTimeline16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="4" width="7" height="2.5" rx="1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="7" y="9.5" width="7" height="2.5" rx="1.25" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconToggleH116 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.65 6.8v2.4L4.15 8Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M6 3v10M9 3v10M6 8h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.69 9.81l1.69 -1.31v4.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconToggleH216 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.65 6.8v2.4L4.15 8Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M6 3v10M9 3v10M6 8h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.13 9.63a1.2 1.2 0 0 1 2.4 0.08c0 0.56 -0.38 0.9 -0.83 1.31l-1.58 1.99h2.63" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconToggleH316 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.65 6.8v2.4L4.15 8Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M6 3v10M9 3v10M6 8h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11.13 8.5h2.44l-1.31 1.88a1.31 1.31 0 1 1 -1.13 2.06" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconToggleH416 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.65 6.8v2.4L4.15 8Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M6 3v10M9 3v10M6 8h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13 13v-4.5l-1.88 3h2.63" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconToggleH516 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.65 6.8v2.4L4.15 8Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M6 3v10M9 3v10M6 8h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.56 8.5h-2.25l-0.19 1.95a1.5 1.5 0 1 1 0 1.99" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconToggleH616 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.65 6.8v2.4L4.15 8Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="currentColor"/>
  <path d="M6 3v10M9 3v10M6 8h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M13.38 8.8c-1.31 -0.75 -2.25 0.38 -2.25 2.89a1.31 1.31 0 1 0 2.63 0a1.31 1.31 0 1 0 -2.63 0" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconToggleList16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.75 3v3L5 4.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.75 10v3L5 11.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 4.5h5.5M8 11.5h5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconTrash16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <g data-blok-icon-lid="">
    <path d="M2.25 4.5h11.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M6 4.5V3.25A1.25 1.25 0 0 1 7.25 2h1.5A1.25 1.25 0 0 1 10 3.25V4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <path d="M3.5 4.5l.5 7.65a1.5 1.5 0 0 0 1.5 1.35h5a1.5 1.5 0 0 0 1.5-1.35l.5-7.65" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.6 7.25v3.5M9.4 7.25v3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconUnderline16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4.75 2.5v4.75a3.25 3.25 0 0 0 6.5 0V2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3.5 13.5h9" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconUndo16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5.5 3l-3 3 3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconUpload16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 9.5v-7M5.25 5.25 8 2.5l2.75 2.75M2.5 10.5v1a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconUploadFailed16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 12.5A3 3 0 0 1 4.57 6.53A3.75 3.75 0 0 1 11.99 7.55A2.5 2.5 0 0 1 11.5 12.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.25 7.75l2 2M9.25 7.75l-2 2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconUserCircle16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="8" cy="6.75" r="1.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M5 12.5a3.75 3.75 0 0 1 6 0" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconUTurnLeft16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8.5 3.5h2a3 3 0 0 1 0 6h-8M5.5 6.5l-3 3 3 3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconVideo16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6.75 6.25v3.5l3-1.75Z" fill="currentColor" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconViewBoard16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M6 4v8M10 4v8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconViewCalendar16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M2.5 6.5h11" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="5" cy="9.5" r="0.75" fill="currentColor"/>
  <circle cx="8" cy="9.5" r="0.75" fill="currentColor"/>
  <circle cx="11" cy="9.5" r="0.75" fill="currentColor"/>
</svg>
`;

export const IconViewDashboard16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="5.5" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="10.5" y="3.5" width="3.5" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="2" y="9.5" width="3.5" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="8.5" y="9.5" width="5.5" height="3" rx="1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconViewFeed16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M5 12.5v-7a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H3.75A1.75 1.75 0 0 1 2 10.75V7.5h3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.75 6.5h3.5M7.75 9.5h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconViewForm16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M2.5 2.5h11M2.5 6h7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="2.5" y="9.5" width="7" height="4" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconViewTimeline16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4.75 6.5h3.5M7.75 9.5h3.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconWand16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M8 2.5c.25 4 1.5 5.25 5.5 5.5-4 .25-5.25 1.5-5.5 5.5-.25-4-1.5-5.25-5.5-5.5 4-.25 5.25-1.5 5.5-5.5Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconWarning16 = `
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.92 3.15a1.25 1.25 0 0 1 2.16 0l4.75 8.23a1.25 1.25 0 0 1-1.08 1.87h-9.5a1.25 1.25 0 0 1-1.08-1.87Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 6.25v2.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M8 11.25h.01" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

export const IconEmojiNavBulb16 = IconEmojiLightbulb16;

export const IconEmojiNavFlag16 = IconEmojiFlag16;

export const IconEmojiNavHeart16 = IconEmojiHeart16;

export const IconRowGrip16 = IconMenu16;
