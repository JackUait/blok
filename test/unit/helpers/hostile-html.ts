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

/**
 * The same hostile strings on every run: half are pieces joined at random, half have an element with one attribute among the pieces.
 * @param count - how many
 * @param seed - another seed gives other strings
 */
export const hostileHtml = (count: number, seed = 1): string[] => {
  const state = { at: seed };
  // Plain 32-bit steps, so every engine makes the same strings.
  const below = (limit: number): number => {
    state.at = (Math.imul(state.at, 1664525) + 1013904223) >>> 0;

    return Math.floor((state.at / 4294967296) * limit);
  };
  const oneOf = (list: string[]): string => list[below(list.length)];
  const pieces = (most: number): string => Array.from({ length: below(most) }, () => oneOf(PIECES)).join('');
  const element = (): string => {
    const quote = oneOf(QUOTES);

    return `<${oneOf(TAGS)} ${oneOf(NAMES)}=${quote}${oneOf(VALUES)}${quote}>`;
  };

  return Array.from({ length: count }, (_, at) => at % 2 === 0 ? pieces(16) : `${pieces(4)}${element()}${pieces(5)}`);
};
