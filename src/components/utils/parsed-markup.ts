import { parseUntrustedHtml } from './inert-html';

/**
 * Tags whose elements parse back the same wherever they sit in each other.
 * Nothing else may join without a proof: `p`, `li`, table parts, `pre`, `nobr`,
 * `template` and anything in SVG or MathML can parse back as another tree,
 * and that is how cleaned markup turns live again (mutation XSS).
 */
const STEADY_TAGS = new Set(['A', 'B', 'BR', 'CODE', 'DEL', 'EM', 'I', 'MARK', 'S', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U']);

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const STEADY_ATTRIBUTE_NAME = /^[a-z][a-z0-9-]*$/;
// The parser rewrites CR and NUL. A lone surrogate is not trusted either.
const UNSTEADY_TEXT = /[\r\0\ud800-\udfff]/;
// Parsers cut long texts into several nodes and stop nesting at a depth of their own.
const MOST_TEXT = 32_768;
const MOST_DEPTH = 100;

const isSteadyText = (text: string): boolean => text.length <= MOST_TEXT && !UNSTEADY_TEXT.test(text);

const isSteadyElement = (element: Element, styles: ReadonlyMap<Element, string>): boolean =>
  element.namespaceURI === HTML_NAMESPACE
  && STEADY_TAGS.has(element.nodeName)
  && (element.nodeName !== 'BR' || element.firstChild === null)
  && Array.from(element.attributes).every(({ name, value, namespaceURI }) => namespaceURI === null
    && STEADY_ATTRIBUTE_NAME.test(name)
    && name !== 'is'
    && isSteadyText(value)
    // Written by script, a style can hold what its own text does not parse to.
    && (name !== 'style' || styles.get(element) === value));

const areSteady = (parent: Node, styles: ReadonlyMap<Element, string>, depth: number, inLink: boolean): boolean =>
  depth <= MOST_DEPTH && Array.from(parent.childNodes).every((node) => {
    if (node instanceof Text) {
      return isSteadyText(node.data);
    }

    return node instanceof Element
      && isSteadyElement(node, styles)
      // A link in a link closes the outer one.
      && !(inLink && node.nodeName === 'A')
      && areSteady(node, styles, depth + 1, inLink || node.nodeName === 'A');
  });

/**
 * One text on its way through several steps that each read its tree. It is
 * parsed once, and again only after a step whose tree might not parse back
 * the same: every step sees what a parse of its own would give.
 */
export class ParsedMarkup {
  /** The tree {@link text} parses to, when it is at hand. */
  private tree: HTMLElement | null = null;
  /** Null while only the tree has the last changes. */
  private html: string | null;
  private styles = new Map<Element, string>();
  /** An element parsed with `is` is written out with it even after the attribute is gone, and nothing on it tells. */
  private hasIs = false;

  constructor(html: string) {
    this.html = html;
  }

  /** The parsed text. Call {@link settle} after a change to it. */
  public get root(): HTMLElement {
    if (this.tree === null) {
      this.tree = parseUntrustedHtml(this.text);
      this.styles = new Map(Array.from(this.tree.querySelectorAll('[style]')).map((element) => [element, element.getAttribute('style') ?? '']));
      this.hasIs = this.tree.querySelector('[is]') !== null;
    }

    return this.tree;
  }

  public get text(): string {
    if (this.html === null) {
      this.html = this.tree?.innerHTML ?? '';
    }

    return this.html;
  }

  public get hasElements(): boolean {
    return this.html === null ? this.root.firstElementChild !== null : this.html.includes('<');
  }

  /** Whether {@link root} costs no parse. */
  public get isParsed(): boolean {
    return this.tree !== null;
  }

  /** Call after a step that changed the tree. */
  public settle(): void {
    const { root } = this;

    // The parser makes one text node of neighbors, and none of an empty text.
    root.normalize();
    this.html = null;

    if (this.hasIs || !areSteady(root, this.styles, 0, false)) {
      this.html = root.innerHTML;
      this.tree = null;
    }
  }
}
