/** Shorter blocks save less than their name and quotes cost. */
const LONG_BLOCK = /\{([^{}]{1000,})\}/g;

/**
 * JS source of a string expression equal to `css`, with each long declaration
 * block that repeats written once. The color tokens need the same block under
 * several media queries and themes, and CSS has no way to share it.
 * @param {string} css - the finished sheet
 * @returns {{ constants: string, expression: string }}
 */
export const shareRepeatedRules = (css) => {
  const blocks = [...css.matchAll(LONG_BLOCK)].map(([, block]) => block);
  const repeated = [...new Set(blocks.filter((block, index) => blocks.indexOf(block) !== index))];
  const constants = repeated.map((block, index) => `const block${index} = ${JSON.stringify(block)};\n`).join('');
  const pieces = repeated.reduce(
    (parts, block, index) => parts.flatMap((part) => (part.name === undefined
      ? part.text.split(block).flatMap((text, at) => (at === 0 ? [{ text }] : [{ name: `block${index}` }, { text }]))
      : [part])),
    [{ text: css }],
  );

  return { constants, expression: pieces.map(({ name, text }) => name ?? JSON.stringify(text)).join(' + ') };
};
