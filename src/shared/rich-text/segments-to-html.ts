import { COLOR_PRESETS, colorVarName } from '../color-presets';
import { PAGE_REFERENCE_ATTR, PAGE_REFERENCE_FALLBACK } from '../page-reference';
import { EQUATION_SOURCE_ATTR } from '../equation-mark';
import { ANNOTATION_ATTR, ANNOTATION_SUBTITLE_ATTR } from '../annotation-mark';
import { canonicalizeSegments, isTextSegment } from './html-to-segments';
import type { RichText, RichTextMarks, RichTextSegment } from '../../../types/rich-text';

const PRESET_NAMES = new Set(COLOR_PRESETS.map(preset => preset.name));

// Most text holds none of these; one scan is cheaper than three replaces.
const NEEDS_ESCAPE = /[&<>]/;

/** What {@link segmentsToHtml} may write in another way. */
const CHANGES_IN_HTML = /[&<>\n]/;

const escapeText = (value: string): string => (NEEDS_ESCAPE.test(value)
  ? value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  : value);

const escapeAttr = (value: string): string => escapeText(value).replace(/"/g, '&quot;');

const cssColor = (value: string, mode: 'text' | 'bg'): string =>
  PRESET_NAMES.has(value) ? colorVarName(value, mode) : value;

/** Tag and attribute names are written raw, so anything else could break out of the tag. */
const isSafeName = (name: string): boolean => /^[a-z][a-z0-9-]*$/i.test(name);

const attrs = (pairs: Record<string, string | undefined>): string =>
  Object.keys(pairs)
    .sort()
    .filter(name => pairs[name] !== undefined && isSafeName(name))
    .map(name => ` ${name}="${escapeAttr(pairs[name] as string)}"`)
    .join('');

interface Wrapper {
  /** Value the runs are grouped by; `undefined` = no wrapper. */
  read(marks: RichTextMarks): unknown;
  open(value: unknown): string;
  close: string;
}

const simple = (key: keyof RichTextMarks, tag: string): Wrapper => ({
  read: marks => marks[key],
  open: () => `<${tag}>`,
  close: `</${tag}>`,
});

/** Outermost first. The order is part of the canonical HTML: changing it changes saved output. */
const FIXED_WRAPPERS: Wrapper[] = [
  {
    // First, so a link or bold inside a hint never splits it into several spans.
    read: marks => marks.annotation,
    open: value => {
      const annotation = value as NonNullable<RichTextMarks['annotation']>;

      return `<span${attrs({ [ANNOTATION_ATTR]: annotation.text, [ANNOTATION_SUBTITLE_ATTR]: annotation.subtitle })}>`;
    },
    close: '</span>',
  },
  {
    read: marks => marks.link,
    open: value => {
      const link = value as NonNullable<RichTextMarks['link']>;

      return `<a${attrs({ href: link.href, target: link.target, rel: link.rel })}>`;
    },
    close: '</a>',
  },
  {
    read: marks => (marks.color === undefined && marks.background === undefined
      ? undefined
      : { color: marks.color, background: marks.background }),
    open: (value) => {
      const { color, background } = value as { color?: string; background?: string };
      const style = [
        color === undefined ? '' : `color: ${cssColor(color, 'text')};`,
        background === undefined ? '' : `background-color: ${cssColor(background, 'bg')};`,
      ].filter(Boolean).join(' ');

      return `<mark style="${escapeAttr(style)}">`;
    },
    close: '</mark>',
  },
  simple('highlight', 'mark'),
  simple('bold', 'strong'),
  simple('italic', 'i'),
  simple('underline', 'u'),
  simple('strikethrough', 's'),
  simple('code', 'code'),
  simple('sup', 'sup'),
  simple('sub', 'sub'),
];

const customWrapper = (key: `tag:${string}`): Wrapper => {
  const tag = key.slice('tag:'.length);

  return {
    read: marks => marks[key],
    open: value => `<${tag}${attrs(value as Record<string, string>)}>`,
    close: `</${tag}>`,
  };
};

const sortKeys = (value: unknown): unknown => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }

  const record = value as Record<string, unknown>;

  return Object.fromEntries(Object.keys(record).sort().map(key => [key, sortKeys(record[key])]));
};

/** Key order must not matter, or equal marks split into two wrappers. */
const stableKey = (value: unknown): string => {
  if (value === undefined || value === true) {
    return String(value);
  }

  return JSON.stringify(sortKeys(value)) ?? 'undefined';
};

const leaf = (segment: RichTextSegment): string => {
  if (isTextSegment(segment)) {
    const text = escapeText(segment.text);

    return text.includes('\n') ? text.replace(/\n/g, '<br>') : text;
  }

  const { embed } = segment;

  if ('equation' in embed) {
    const source = escapeText(embed.equation.expression);

    return `<span ${EQUATION_SOURCE_ATTR}="${escapeAttr(embed.equation.expression)}">${source}</span>`;
  }

  if ('page' in embed) {
    return `<a ${PAGE_REFERENCE_ATTR}="${escapeAttr(embed.page.id)}">${PAGE_REFERENCE_FALLBACK}</a>`;
  }

  return embed.html;
};

interface Group {
  value: unknown;
  key: string;
  runs: RichTextSegment[];
}

const NO_MARKS: RichTextMarks = {};

const groupRuns = (segments: RichTextSegment[], wrapper: Wrapper): Group[] => {
  const groups: Group[] = [];

  for (const segment of segments) {
    const value = wrapper.read(segment.marks ?? NO_MARKS);
    const key = stableKey(value);
    const last = groups[groups.length - 1];

    if (last !== undefined && last.key === key) {
      last.runs.push(segment);
    } else {
      groups.push({ value, key, runs: [segment] });
    }
  }

  return groups;
};

/** One run needs no grouping: each wrapper it has a mark for goes around it, innermost first. */
const renderRun = (segment: RichTextSegment, wrappers: Wrapper[], depth: number): string => {
  const marks = segment.marks;

  if (marks === undefined) {
    return leaf(segment);
  }

  return wrappers.reduceRight((inner, wrapper, at) => {
    const value = at < depth ? undefined : wrapper.read(marks);

    return value === undefined ? inner : `${wrapper.open(value)}${inner}${wrapper.close}`;
  }, leaf(segment));
};

const render = (segments: RichTextSegment[], wrappers: Wrapper[], depth: number): string => {
  if (segments.length === 1) {
    return renderRun(segments[0], wrappers, depth);
  }
  if (depth === wrappers.length) {
    return segments.map(leaf).join('');
  }

  const wrapper = wrappers[depth];
  const parts: string[] = [];

  for (const { value, runs } of groupRuns(segments, wrapper)) {
    const inner = render(runs, wrappers, depth + 1);

    parts.push(value === undefined ? inner : `${wrapper.open(value)}${inner}${wrapper.close}`);
  }

  return parts.join('');
};

const isUsed = (wrapper: Wrapper, marked: RichTextMarks[]): boolean => {
  for (const marks of marked) {
    if (wrapper.read(marks) !== undefined) {
      return true;
    }
  }

  return false;
};

const isCustomKey = (key: string): key is `tag:${string}` =>
  key.startsWith('tag:') && isSafeName(key.slice('tag:'.length));

/**
 * The HTML of a field that is one unmarked text run, as most are: what
 * `isRichText` and {@link segmentsToHtml} give together, without either's walk.
 * Undefined for any other value.
 */
export const plainRunHtml = (value: readonly unknown[]): string | undefined => {
  const run = value.length === 1 ? value[0] : undefined;

  if (typeof run !== 'object' || run === null || Array.isArray(run) || !('text' in run) || typeof run.text !== 'string') {
    return undefined;
  }

  return CHANGES_IN_HTML.test(run.text) || Object.keys(run).length !== 1 ? undefined : run.text;
};

/** The one unmarked run most fields are: `leaf` alone writes it. A typed trailing break needs more. */
const plainRun = (input: RichText): RichTextSegment | undefined => {
  // A peer can store any value, so the run may be no object at all.
  const run: RichTextSegment | null | undefined = input[0];

  return input.length === 1 && run && typeof run === 'object' && isTextSegment(run) && run.marks === undefined && !run.text.endsWith('\n') ? run : undefined;
};

/**
 * HTML with the same text as {@link segmentsToHtml}, without the marks: one read
 * for text parses nothing. Undefined when the tags can change the text: an embed,
 * a mark that writes its own tag, a malformed run, a carriage return the parser
 * would join with the next run's newline.
 * @param input - segments
 */
export const segmentsToUnmarkedHtml = (input: RichText): string | undefined => {
  const parts: string[] = [];

  for (const run of input as Array<RichTextSegment | null>) {
    if (run === null || typeof run !== 'object' || !isTextSegment(run) || run.text.includes('\r') || Object.keys(run.marks ?? NO_MARKS).some(key => key.startsWith('tag:'))) {
      return undefined;
    }
    parts.push(run.text);
  }

  const text = escapeText(parts.join(''));

  // A newline reads as itself. A typed trailing one is written twice, as in segmentsToHtml.
  return text.endsWith('\n') ? `${text}\n` : text;
};

/**
 * Rich text → the inline HTML Blok tools store internally.
 * @param input - segments
 */
export const segmentsToHtml = (input: RichText): string => {
  const plain = plainRun(input);

  if (plain !== undefined) {
    return leaf(plain);
  }

  const rich = canonicalizeSegments(input);
  const marked = rich.flatMap(({ marks }) => marks ?? []);
  const customKeys = new Set(marked.flatMap(marks => Object.keys(marks)).filter(isCustomKey));
  const wrappers = customKeys.size === 0 ? FIXED_WRAPPERS : [...FIXED_WRAPPERS, ...[...customKeys].sort().map(customWrapper)];
  // A wrapper no run has a mark for changes nothing, and costs a pass over every run.
  const html = render(rich, wrappers.filter(wrapper => isUsed(wrapper, marked)), 0);
  // Read after canonicalizing: an empty run after "a\n" must not hide the typed break.
  const last = rich[rich.length - 1];

  // A lone trailing <br> in a contenteditable shows no line; a typed trailing break needs a second one.
  return last !== undefined && isTextSegment(last) && last.text.endsWith('\n') ? `${html}<br>` : html;
};
