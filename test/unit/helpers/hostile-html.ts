/** Pieces that, joined at random, make split tags, odd attribute names, foreign content and script addresses. */
const PIECES = [
  '<', '>', '</', '/>', '<!--', '-->', '<![CDATA[', ']]>', '<?', '<!', '=', '"', "'", '`', ' ', '\n', '\t', '\f', '\r', '\0', '&', ';', '/',
  '<a ', '<A ', '<img ', '<svg>', '<svg ', '</svg>', '<math>', '<mtext>', '<mglyph ', '<use ', '<image ', '<animate ', '<foreignObject>',
  '<template>', '</template>', '<style>', '</style>', '<script ', '<textarea>', '</textarea>', '<title>', '<noscript>', '<iframe ', '<form ',
  '<table>', '<col ', '<td ', '<select>', '<option ', '<b>', '</b>', '<p ', '</p>', '<pre>\n\n', '</a>', '<br>', '<object ', '<button ', '<x-y ',
  'href', 'src', 'HREF', 'SrC', 'hr', 'ef', 's', 'rc', 'hReF=', 'src=', ' href="', ' src="', " src='", 'xlink:href=', 'xlink:HREF="', 'x:src=',
  'data-src=', 'srcset=', 'srcdoc=', 'action=', 'formaction=', 'poster=', 'data=', 'style="background:url(', 'on', 'onerror=', 'class="',
  '&#104;ref=', '&#x73;rc=', 'hr&#101;f=', 'h\0ref=', 'hr\nef=', 's\trc=', 'h\u200dref=', '\u017frc=', 'hre\ufb00=', '\u212a', '\ud800', 'é',
  'javascript:alert(1)', 'JaVaScRiPt:x', 'java\nscript:x', 'java&#10;script:x', '&#106;avascript:x', 'vbscript:x', 'data:text/html,x',
  'data:image/png;base64,AA', 'blob:x', 'https://example.com/', 'text', '1 < 2 && 3 > 2',
];

const TAGS = ['a', 'A', 'img', 'iframe', 'svg', 'use', 'image', 'math', 'x-y', 'form', 'object', 'b', 'mtext', 'template'];

const NAMES = [
  'href', 'HREF', 'src', 'sRc', 'xlink:href', 'XLINK:HREF', 'x:href', 'data-src', 'srcset', 'action', 'formaction', 'poster', 'data', 'style',
  'h\0ref', 'hr\nef', 's\trc', '&#104;ref', '\u017frc', '"href', 'href/', 'x/src', "x'href", 'on=href',
];

const VALUES = [
  'javascript:alert(1)', 'JaVaScRiPt:x', 'java\nscript:x', 'java&#10;script:x', '&#106;avascript:x', ' \u0001javascript:x', 'vbscript:x',
  'data:text/html,x', 'data:image/png;base64,AA', 'blob:x', 'https://example.com/?a=1&b=2', '', 'background:url(javascript:x)',
];

const QUOTES = ['"', "'", ''];

/** The marks of ordinary text, whole, split and wrongly nested. */
const INLINE_PIECES = [
  '<b>', '</b>', '<strong>', '</strong>', '<i>', '</i>', '<em>', '</em>', '<u>', '</u>', '<s>', '</s>', '<del>', '</del>', '<code>', '</code>',
  '<sub>', '</sub>', '<sup>', '</sup>', '<br>', '</br>', '<a>', '</a>', '<span>', '</span>', '<mark>', '</mark>', '<time>', '</time>',
  '<b class="x">', '<b style="color:red">', '<a href="https://example.com/">', '<a href="https://example.com/" target="_blank" rel="x">',
  '<a href="javascript:x">', '<a data-blok-page-id="p">', '<mark style="color: red;">', '<mark style="color:red;position:fixed">',
  '<mark style="background-color: transparent">', '<mark style="border:var(--a);color:red">', '<span data-blok-annotation="n">',
  '<span data-blok-equation="x&lt;y">', '<span data-blok-person="u">', '<time data-blok-date="2026-01-02">', '<time data-blok-date="bad">',
  '<img src="https://example.com/i.png" alt="a">', '<p>', '</p>', '<ul>', '<li>', '</li>', '</ul>', '<div>', '</div>', '<pre>\n', '</pre>', '<svg>', '</svg>',
  'text', ' ', '\n', '&amp;', '&lt;b&gt;', '&nbsp;', '\u00a0', '&#13;', '\r', '\0', '&#0;', '\ud800', 'é', '1 < 2', '<!-- c -->', '@', 'a', 'b',
];

const roll = (seed: number): (limit: number) => number => {
  const state = { at: seed };

  // Plain 32-bit steps, so every engine makes the same strings.
  return (limit) => {
    state.at = (Math.imul(state.at, 1664525) + 1013904223) >>> 0;

    return Math.floor((state.at / 4294967296) * limit);
  };
};

/**
 * Ordinary marked text, well and badly nested. The same on every run.
 * @param count - how many
 * @param seed - another seed gives other strings
 */
export const inlineHtml = (count: number, seed = 1): string[] => {
  const below = roll(seed);

  return Array.from({ length: count }, () => Array.from({ length: 1 + below(12) }, () => INLINE_PIECES[below(INLINE_PIECES.length)]).join(''));
};

/**
 * The same hostile strings on every run: half are pieces joined at random, half have an element with one attribute among the pieces.
 * @param count - how many
 * @param seed - another seed gives other strings
 */
export const hostileHtml = (count: number, seed = 1): string[] => {
  const below = roll(seed);
  const oneOf = (list: string[]): string => list[below(list.length)];
  const pieces = (most: number): string => Array.from({ length: below(most) }, () => oneOf(PIECES)).join('');
  const element = (): string => {
    const quote = oneOf(QUOTES);

    return `<${oneOf(TAGS)} ${oneOf(NAMES)}=${quote}${oneOf(VALUES)}${quote}>`;
  };

  return Array.from({ length: count }, (_, at) => at % 2 === 0 ? pieces(16) : `${pieces(4)}${element()}${pieces(5)}`);
};
