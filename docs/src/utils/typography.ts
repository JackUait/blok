/** The non-breaking space character (U+00A0). */
const NBSP = ' ';

/**
 * English short words (articles, prepositions, conjunctions) that read badly when
 * left dangling at the end of a line. We glue them to the word that follows.
 */
const EN_SHORT_WORDS = [
  'a', 'an', 'the',
  'to', 'of', 'in', 'on', 'at', 'by', 'as', 'is', 'it', 'or', 'no', 'so', 'if', 'we',
  'and', 'but', 'for', 'nor', 'yet', 'per', 'via',
];

/** Build a case-insensitive alternation, longest first so e.g. "an" wins over "a". */
const alternation = (words: string[]): string =>
  [...words].sort((a, b) => b.length - a.length).join('|');

/**
 * Insert non-breaking spaces into a piece of prose so short words, numbers and
 * dashes don't get stranded at the end of a line: a curated set of short function
 * words, numbers and em dashes bind to their neighbours. Already-present
 * non-breaking spaces are left untouched.
 */
export const applyTypography = (text: string): string => {
  if (!text) {
    return text;
  }

  let result = text;

  // Shared: a non-breaking space goes BEFORE an em dash so it can't open a line.
  result = result.replace(/ +(—)/g, `${NBSP}$1`);

  // Short function words attach to the word that follows them.
  const shorts = alternation(EN_SHORT_WORDS);
  result = result.replace(new RegExp(`(?<=^|\\s)(${shorts}) +`, 'gi'), `$1${NBSP}`);

  // Shared: a number binds to the unit/word that follows it.
  result = result.replace(/(\d) +(?=\S)/g, `$1${NBSP}`);

  return result;
};
