import { COLOR_PRESETS } from '../color-presets';
import { PAGE_REFERENCE_ATTR } from '../page-reference';
import { EQUATION_SOURCE_ATTR } from '../equation-mark';
import { ANNOTATION_ATTR, ANNOTATION_SUBTITLE_ATTR } from '../annotation-mark';
import type { InlineNode } from './inline-tree';
import { readEmbed } from './guards';
import { hasUnsafeUrlProtocol } from '../url-policy';
import type { RichText, RichTextAnnotation, RichTextLink, RichTextMarks, RichTextSegment, RichTextTextSegment } from '../../../types/rich-text';

const SIMPLE_MARKS: Record<string, keyof RichTextMarks> = {
  strong: 'bold', b: 'bold', em: 'italic', i: 'italic', u: 'underline',
  s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough',
  code: 'code', sup: 'sup', sub: 'sub',
};

/**
 * Block-level, void or replaced tags the run model cannot hold; kept verbatim as
 * an html embed. Explicit on purpose: a tag missing here is walked as a mark, so
 * a text-less one vanishes (that is right for an empty `<b></b>`).
 */
export const OPAQUE_TAGS = new Set([
  'img', 'p', 'ul', 'ol', 'li', 'div', 'table', 'hr',
  'input', 'video', 'audio', 'iframe', 'svg', 'math', 'canvas', 'object', 'embed', 'picture', 'wbr', 'source', 'track',
]);

const PRESET_VAR = /^var\(--blok-color-([a-z]+)-(text|bg)\)$/;
const PRESET_NAMES = new Set(COLOR_PRESETS.map(preset => preset.name));

/** Fixed key order: it keeps saved output stable, and the echo check compares it. */
const MARK_ORDER: Array<keyof RichTextMarks> = [
  'annotation', 'link', 'color', 'background', 'highlight', 'bold', 'italic', 'underline', 'strikethrough', 'code', 'sup', 'sub',
];

const readColor = (value: string | undefined, mode: 'text' | 'bg'): string | undefined => {
  if (value === undefined || value === '' || value === 'transparent') {
    return undefined;
  }

  const preset = PRESET_VAR.exec(value);

  return preset !== null && preset[2] === mode && PRESET_NAMES.has(preset[1]) ? preset[1] : value;
};

const parseStyle = (style: string): Record<string, string> => Object.fromEntries(
  style.split(';')
    .map(rule => rule.split(':'))
    .filter(parts => parts.length >= 2)
    .map(([prop, ...rest]) => [prop.trim().toLowerCase(), rest.join(':').trim()])
);

const sortedRecord = (record: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]]));

const BOOLEAN_MARKS = new Set<keyof RichTextMarks>(['highlight', 'bold', 'italic', 'underline', 'strikethrough', 'code', 'sup', 'sub']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Segments write a link `{ href, target, rel }`; Yjs stores the keys sorted.
 * The two orders differ on purpose: readers rebuild this one, and the echo
 * check and the C# export compare it. A link without a string href is dropped.
 */
const canonicalLink = (link: unknown): RichTextLink | undefined => {
  if (!isRecord(link) || typeof link.href !== 'string') {
    return undefined;
  }

  return {
    href: link.href,
    ...(typeof link.target === 'string' ? { target: link.target } : {}),
    ...(typeof link.rel === 'string' ? { rel: link.rel } : {}),
  };
};

const isFilled = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** `{ text, subtitle }` in that order. An annotation without a non-empty text is dropped. */
const canonicalAnnotation = (annotation: unknown): RichTextAnnotation | undefined => {
  if (!isRecord(annotation) || !isFilled(annotation.text)) {
    return undefined;
  }

  return {
    text: annotation.text,
    ...(isFilled(annotation.subtitle) ? { subtitle: annotation.subtitle } : {}),
  };
};

const stringEntries = (record: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(Object.entries(record).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));

/** Off marks are absent: `null` (a Yjs format removal) counts as `undefined`. */
const markValue = (key: string, value: unknown): unknown => {
  if (key === 'link') {
    return canonicalLink(value);
  }
  if (key === 'annotation') {
    return canonicalAnnotation(value);
  }
  if (BOOLEAN_MARKS.has(key as keyof RichTextMarks)) {
    // A host may write `bold: false`; only `true` is a mark.
    return value === true ? true : undefined;
  }
  if (value === null) {
    return undefined;
  }
  // A peer or host can store any value; a non-string attribute or colour would crash the writer.
  if (key === 'color' || key === 'background') {
    return typeof value === 'string' ? value : undefined;
  }
  if (key.startsWith('tag:')) {
    return isRecord(value) ? sortedRecord(stringEntries(value)) : undefined;
  }

  return value;
};

const orderMarks = (marks: RichTextMarks): RichTextMarks | undefined => {
  const record = marks as Record<string, unknown>;
  const unknownKeys = Object.keys(record).filter(name => !MARK_ORDER.includes(name as keyof RichTextMarks)).sort();
  const ordered: Record<string, unknown> = {};

  for (const key of [...MARK_ORDER, ...unknownKeys]) {
    const value = markValue(key, record[key]);

    if (value !== undefined) {
      ordered[key] = value;
    }
  }

  return Object.keys(ordered).length === 0 ? undefined : ordered as RichTextMarks;
};

/** One run's marks as `canonicalizeSegments` writes them; `{}` when none are on. */
export const canonicalMarks = (marks: Record<string, unknown> | undefined): Record<string, unknown> =>
  (orderMarks((marks ?? {}) as RichTextMarks) ?? {}) as Record<string, unknown>;

const withMarks = (segment: RichTextSegment, marks: unknown): RichTextSegment => {
  const ordered = isRecord(marks) ? orderMarks(marks as RichTextMarks) : undefined;

  return ordered === undefined ? segment : { ...segment, marks: ordered };
};

const readMarkStyle = (attrs: Record<string, string>, marks: RichTextMarks): RichTextMarks => {
  const style = parseStyle(attrs.style ?? '');
  const color = readColor(style.color, 'text');
  const background = readColor(style['background-color'], 'bg');
  const next: RichTextMarks = { ...marks };

  if (color !== undefined) {
    next.color = color;
  }
  if (background !== undefined) {
    next.background = background;
  }
  if (color === undefined && background === undefined) {
    next.highlight = true;
  }

  return next;
};

/**
 * Segments of the nodes in document order. An explicit stack, not recursion:
 * stored markup can nest deeper than the call stack.
 */
const walk = (roots: InlineNode[], rootMarks: RichTextMarks, out: RichTextSegment[]): void => {
  const stack: Array<{ nodes: InlineNode[]; index: number; marks: RichTextMarks }> = [ { nodes: roots, index: 0, marks: rootMarks } ];
  const descend = (nodes: InlineNode[], marks: RichTextMarks): void => {
    stack.push({ nodes, index: 0, marks });
  };

  while (stack.length > 0) {
    const level = stack[stack.length - 1];

    if (level.index === level.nodes.length) {
      stack.pop();
      continue;
    }

    const node = level.nodes[level.index++];
    const { marks } = level;

    if (node.kind === 'text') {
      // HTML renders a raw newline as a space; only <br> is a line break.
      // Match whole runs, then test for \n: `\s*\n\s*` backtracks to quadratic on a long run with no \n.
      out.push(withMarks({ text: node.value.replace(/[ \t\n\r\f]+/g, (run) => (run.includes('\n') ? ' ' : run)) }, marks));
      continue;
    }

    const { tag, attrs } = node;

    if (tag === 'br') {
      out.push(withMarks({ text: '\n' }, marks));
    } else if (SIMPLE_MARKS[tag] !== undefined) {
      descend(node.children, { ...marks, [SIMPLE_MARKS[tag]]: true });
    } else if (tag === 'a' && attrs[PAGE_REFERENCE_ATTR] !== undefined) {
      out.push(withMarks({ embed: { page: { id: attrs[PAGE_REFERENCE_ATTR] } } }, marks));
    } else if (tag === 'a' && attrs.href !== undefined && !hasUnsafeUrlProtocol(attrs.href, 'href')) {
      const link = { href: attrs.href, ...(attrs.target === undefined ? {} : { target: attrs.target }), ...(attrs.rel === undefined ? {} : { rel: attrs.rel }) };

      descend(node.children, { ...marks, link });
    } else if (tag === 'a') {
      // No usable href (the sanitizer's policy strips an unsafe one): keep the text, not a junk `tag:a` mark.
      descend(node.children, marks);
    } else if (tag === 'span' && isFilled(attrs[ANNOTATION_ATTR])) {
      descend(node.children, { ...marks, annotation: { text: attrs[ANNOTATION_ATTR], subtitle: attrs[ANNOTATION_SUBTITLE_ATTR] } });
    } else if (tag === 'span' && attrs[EQUATION_SOURCE_ATTR] !== undefined) {
      out.push(withMarks({ embed: { equation: { expression: attrs[EQUATION_SOURCE_ATTR] } } }, marks));
    } else if (tag === 'mark') {
      descend(node.children, readMarkStyle(attrs, marks));
    } else if (OPAQUE_TAGS.has(tag)) {
      out.push(withMarks({ embed: { html: node.outerHtml } }, marks));
    } else {
      descend(node.children, { ...marks, [`tag:${tag}`]: sortedRecord(attrs) });
    }
  }
};

const sortKeys = (value: unknown): unknown => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }

  const record = value as Record<string, unknown>;

  return Object.fromEntries(Object.keys(record).sort().map(key => [key, sortKeys(record[key])]));
};

/** Key order inside nested values (`tag:*` attrs, link) must not split equal marks. */
const sameMarks = (a: RichTextSegment, b: RichTextSegment): boolean =>
  JSON.stringify(sortKeys(a.marks ?? {})) === JSON.stringify(sortKeys(b.marks ?? {}));

// `'text' in` alone is true for a present-but-undefined key that an embed item may carry.
export const isTextSegment = (segment: RichTextSegment): segment is RichTextTextSegment =>
  'text' in segment && typeof segment.text === 'string';

/** The segment without its marks; `undefined` for an item no reader can show. */
const contentOf = (item: unknown): RichTextSegment | undefined => {
  if (!isRecord(item)) {
    return undefined;
  }
  if (typeof item.text === 'string') {
    return { text: item.text };
  }

  const embed = readEmbed(item.embed);

  return embed === undefined ? undefined : { embed };
};

/**
 * One spelling per document: marks in fixed order, empty marks and empty runs
 * dropped, adjacent runs with equal marks merged. Malformed items, embeds
 * and mark values are dropped, never thrown on. The echo check in
 * `blocks.render` compares this output, so it must be stable.
 * @param rich - segments in any spelling
 */
export const canonicalizeSegments = (rich: RichText): RichText => {
  const out: RichTextSegment[] = [];

  for (const raw of rich as unknown[]) {
    const content = contentOf(raw);

    if (content === undefined) {
      continue;
    }

    const segment = withMarks(content, (raw as { marks?: unknown }).marks);
    const previous = out[out.length - 1];

    if (isTextSegment(segment) && segment.text === '') {
      continue;
    }
    if (isTextSegment(segment) && previous !== undefined && isTextSegment(previous) && sameMarks(previous, segment)) {
      out[out.length - 1] = { ...previous, text: previous.text + segment.text };
      continue;
    }
    out.push(segment);
  }

  return out;
};

/** A lone trailing `<br>` is the contenteditable placeholder, not a typed line. */
const dropPlaceholderBreak = (rich: RichText): RichText => {
  const last = rich[rich.length - 1];

  if (last === undefined || !isTextSegment(last) || !last.text.endsWith('\n')) {
    return rich;
  }

  const text = last.text.slice(0, -1);

  return text === '' ? rich.slice(0, -1) : [...rich.slice(0, -1), { ...last, text }];
};

/**
 * Parsed inline HTML → canonical segments.
 * @param nodes - parser-neutral tree
 */
export const inlineTreeToSegments = (nodes: InlineNode[]): RichText => {
  const out: RichTextSegment[] = [];

  walk(nodes, {}, out);

  return dropPlaceholderBreak(canonicalizeSegments(out));
};
