/**
 * The space every built-in block keeps above and below what it shows (CLAUDE.md "Block gap rules").
 * Between two blocks the spaces add up. `measured` numbers come from Notion (2026-12-11);
 * `assumed` ones are for blocks Notion has no match for, or that were not measured, and say why.
 * block-gap-coverage-law.test.ts fails when a tool has no entry here.
 * test/playwright/tests/ui/block-gap-law.spec.ts checks each one between two paragraphs.
 */
export interface BlockSpaces {
  above: number;
  below: number;
  source: 'measured' | 'assumed';
  /** For `assumed`: why these numbers. */
  reason?: string;
}

export const BLOCK_SPACES: Record<string, BlockSpaces> = {
  paragraph: { above: 10.5, below: 10.5, source: 'measured' },
  // The fixture is a level 2 heading. Levels 1 and 3 are in the pair matrix.
  header: { above: 29.5, below: 9.7, source: 'measured' },
  list: { above: 10.5, below: 10.5, source: 'measured' },
  toggle: { above: 10.5, below: 10.5, source: 'measured' },
  quote: { above: 8, below: 8, source: 'measured' },
  callout: { above: 8, below: 8, source: 'measured' },
  code: { above: 8, below: 8, source: 'measured' },
  math: { above: 8, below: 8, source: 'measured' },
  divider: { above: 6, below: 6, source: 'measured' },
  table: { above: 16, below: 32, source: 'measured' },
  image: { above: 8, below: 8, source: 'measured' },
  bookmark: { above: 8, below: 8, source: 'measured' },
  table_of_contents: { above: 14.5, below: 15.4, source: 'measured' },
  // Notion (2026-12-14), to the crumbs' 19.2px line box: 20.298 under a paragraph's line, 20.502 over the next.
  breadcrumb: { above: 12.298, below: 12.502, source: 'measured' },
  // Notion measured a link to page; its pairs are in the matrix (a paragraph's line to it: 16.702).
  // A sub-page is the same 40px block (notion-live), but with no arrow its foot is the title box's, 3.1px higher.
  page: { above: 8.702, below: 9.1, source: 'assumed', reason: 'Notion\'s sub-page block is 40 tall like its link to page; with no arrow its foot is the title box, 3.1px above the row\'s.' },
  video: { above: 8, below: 8, source: 'measured' },
  audio: { above: 8, below: 8, source: 'measured' },
  file: { above: 9, below: 9, source: 'measured' },
  embed: { above: 8, below: 8, source: 'assumed', reason: 'Notion never loaded the sample embed. Media blocks keep 8.' },
  // Notion (2026-12-14): 5.9 above the title's 28px text box (--blok-gap-database-above). This fixture reads
  // the title's 31.2px line box, 1.6 higher. Below is the table view's own room; Notion's empty table
  // matched it, this two-row one was not measured. database-gap.spec.ts checks every view.
  database: { above: 4.3, below: 21, source: 'measured' },
  tabs: { above: 8, below: 8, source: 'assumed', reason: 'Notion has no tabs block. A framed card, like a callout.' },
  stub: { above: 8, below: 8, source: 'assumed', reason: 'The placeholder for an unknown block is a framed card, like a callout.' },
  spacer: { above: 0, below: 0, source: 'assumed', reason: 'A spacer is empty room: its own height is the space between its neighbours.' },
};

/** Tools that never sit in the flow on their own. Each says why. */
export const SPACES_EXEMPTIONS: Record<string, string> = {
  column_list: 'Its 12px padding and gutter are checked pair by pair in the gap law (COL).',
  column: 'A part of a column list; its blocks keep their own spaces.',
  tab: 'A part of a tabs block; its blocks keep their own spaces.',
  'database-row': 'A row lives only inside its database view.',
  'database-comment': 'An annotation drawn by its database, never page content.',
};
