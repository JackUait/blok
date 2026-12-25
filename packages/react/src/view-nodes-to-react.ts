/**
 * ViewNode → React element mapping for the synchronous view bindings.
 * Real elements via `createElement` recursion — never `dangerouslySetInnerHTML`.
 */
import { createElement } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { ViewNode } from '@bloklabs/core/view';

/** HTML void elements — must never receive children. */
const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

/**
 * Presence-valued HTML attributes mapped to boolean React props. `checked`
 * is handled separately (→ `defaultChecked`, so React does not treat the
 * input as controlled).
 */
const BOOLEAN_ATTRIBUTES = new Set([
  'disabled', 'open', 'controls', 'autoplay', 'loop', 'muted', 'required',
  'multiple', 'playsinline', 'reversed', 'hidden', 'default', 'novalidate',
  'allowfullscreen', 'itemscope',
]);

/** React keeps these for itself: as props they would throw, move an element or fill it. */
const RESERVED_NAMES = new Set(['key', 'ref', 'children']);

/** HTML attribute name → React prop name (beyond the identity mapping). */
const ATTRIBUTE_NAME_MAP: Record<string, string> = {
  class: 'className',
  for: 'htmlFor',
  colspan: 'colSpan',
  rowspan: 'rowSpan',
  tabindex: 'tabIndex',
  readonly: 'readOnly',
  srcset: 'srcSet',
  srclang: 'srcLang',
  datetime: 'dateTime',
  autoplay: 'autoPlay',
  playsinline: 'playsInline',
  novalidate: 'noValidate',
  allowfullscreen: 'allowFullScreen',
  crossorigin: 'crossOrigin',
  referrerpolicy: 'referrerPolicy',
  contenteditable: 'contentEditable',
  spellcheck: 'spellCheck',
  maxlength: 'maxLength',
  minlength: 'minLength',
  usemap: 'useMap',
  itemscope: 'itemScope',
};

/**
 * React names SVG attributes in camelCase (`stroke-width` → `strokeWidth`) and
 * warns on the raw form. Only inside `<svg>`: elsewhere a hyphenated name (a
 * custom element's attribute) must reach the DOM as written.
 * @param name - SVG attribute name
 */
const svgPropName = (name: string): string => (
  name.startsWith('aria-') || name.startsWith('data-')
    ? name
    : name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
);

/**
 * Split a `style` text into declarations. A `;` inside quotes or brackets
 * belongs to its value, as in `url(data:image/png;base64,…)`.
 * @param css - style attribute text
 */
const splitDeclarations = (css: string): string[] => {
  const declarations: string[] = [];
  const at = { start: 0, depth: 0, quote: '', escaped: false };

  for (const [index, char] of css.split('').entries()) {
    if (at.escaped) {
      at.escaped = false;
    } else if (char === '\\') {
      at.escaped = true;
    } else if (at.quote !== '') {
      at.quote = char === at.quote ? '' : at.quote;
    } else if (char === '"' || char === "'") {
      at.quote = char;
    } else if (char === '(') {
      at.depth += 1;
    } else if (char === ')') {
      at.depth = Math.max(0, at.depth - 1);
    } else if (char === ';' && at.depth === 0) {
      declarations.push(css.slice(at.start, index));
      at.start = index + 1;
    }
  }

  return [...declarations, css.slice(at.start)];
};

/**
 * Convert a sanitized `style` attribute string to a React style object
 * (React only accepts object styles). Custom properties keep their raw name;
 * everything else is camelCased. `!important` is dropped: React cannot set it,
 * and the browser ignores a style object value that carries it.
 * @param css - style attribute text
 */
const styleStringToObject = (css: string): CSSProperties => {
  const style: Record<string, string> = {};

  for (const declaration of splitDeclarations(css)) {
    const separator = declaration.indexOf(':');

    if (separator === -1) {
      continue;
    }

    const property = declaration.slice(0, separator).trim();
    const value = declaration.slice(separator + 1).replace(/!\s*important\s*$/i, '').trim();

    if (property === '' || value === '') {
      continue;
    }

    const key = property.startsWith('--')
      ? property
      : property.toLowerCase().replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

    style[key] = value;
  }

  return style;
};

/**
 * The React key of an element. Some attributes count only at the start, so a
 * change of them needs a new element: `defaultChecked`, and the `sandbox` of a
 * loaded iframe.
 * @param tag - the element's tag name
 * @param attrs - sanitized attributes from the view tree
 * @param index - sibling index
 */
const elementKey = (tag: string, attrs: Record<string, string>, index: number): string | number => {
  if (tag === 'iframe') {
    return `${index}:${JSON.stringify(attrs)}`;
  }

  return tag === 'input' && 'checked' in attrs ? `${index}:checked` : index;
};

/**
 * Map one ViewNode attribute record to React props.
 * @param tag - the element's tag name
 * @param attrs - sanitized attributes from the view tree
 * @param key - sibling index used as the React key
 * @param inSvg - whether the element sits in an `<svg>` subtree
 */
const attrsToProps = (tag: string, attrs: Record<string, string>, key: number, inSvg: boolean): Record<string, unknown> => {
  const props: Record<string, unknown> = { key: elementKey(tag, attrs, key) };

  for (const [name, value] of Object.entries(attrs)) {
    if (RESERVED_NAMES.has(name)) {
      continue;
    }

    if (name === 'style') {
      props.style = styleStringToObject(value);
      continue;
    }

    if (name === 'checked') {
      props.defaultChecked = true;
      continue;
    }

    // HTML gives textarea and select no `value` attribute; React would act on one.
    if (name === 'value' && (tag === 'textarea' || tag === 'select')) {
      continue;
    }

    if (name === 'value' && tag === 'input') {
      props.defaultValue = value;
      continue;
    }

    if (BOOLEAN_ATTRIBUTES.has(name)) {
      props[ATTRIBUTE_NAME_MAP[name] ?? name] = true;
      continue;
    }

    props[ATTRIBUTE_NAME_MAP[name] ?? (inSvg ? svgPropName(name) : name)] = value;
  }

  return props;
};

/**
 * Map a list of ViewNodes to React nodes. Element keys come from the sibling
 * index (the tree is static per render).
 * @param nodes - view tree siblings
 * @param inSvg - whether the siblings sit in an `<svg>` subtree
 */
export const viewNodesToReact = (nodes: ViewNode[], inSvg = false): ReactNode[] => {
  return nodes.map((node, index): ReactNode => {
    if ('text' in node) {
      return node.text;
    }

    const svg = inSvg || node.tag === 'svg';
    const props = attrsToProps(node.tag, node.attrs, index, svg);

    if (VOID_ELEMENTS.has(node.tag) || node.children.length === 0) {
      return createElement(node.tag, props);
    }

    return createElement(node.tag, props, ...viewNodesToReact(node.children, svg));
  });
};
