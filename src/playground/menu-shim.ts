/**
 * A small in-browser stand-in for Playwright's Page and Locator, so the Menus page can run the
 * menu geometry registry's openers (test/playwright/fixtures/menu-geometry/) inside a frame.
 *
 * It covers only what those openers call. Events are synthetic (untrusted), and CSS :hover never
 * applies, so an opener that needs real OS input fails here with a clear error.
 */

type Matcher = string | RegExp;

interface ShimOptions {
  /** How long an action waits for its element, in ms. */
  timeout?: number;
  /** Every text an English label may show as, the English one included. */
  translate?: (text: string) => string[];
  /** Whether ControlOrMeta means Meta. Blok decides it from the user agent, so this does too. */
  mac?: boolean;
}

interface Box { x: number; y: number; width: number; height: number }

interface ClickOptions { button?: 'left' | 'right'; position?: { x: number; y: number }; force?: boolean }

interface RoleOptions { name?: Matcher; exact?: boolean }

interface FilterOptions { has?: ShimLocator; hasText?: Matcher }

type Step = (elements: Element[]) => Element[];

const POLL_MS = 20;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const nextFrame = (): Promise<void> => new Promise((resolve) => {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => resolve());
  } else {
    setTimeout(resolve, 16);
  }
});

const boxKey = (element: Element): string => {
  const rect = element.getBoundingClientRect();

  return `${rect.x},${rect.y},${rect.width},${rect.height}`;
};

/** Playwright's "stable": the same box on two frames in a row. */
const waitForStable = async (element: Element, deadline: number, previous = boxKey(element)): Promise<void> => {
  if (Date.now() > deadline) {
    return;
  }
  await nextFrame();
  const current = boxKey(element);

  if (current !== previous) {
    await waitForStable(element, deadline, current);
  }
};

/** The element and every element above it. */
const ancestors = (element: Element | null): Element[] => (element === null ? [] : [element, ...ancestors(element.parentElement)]);

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim();

const isMac = (): boolean => navigator.userAgent.toLowerCase().includes('mac');

/** Playwright's visible: a non-empty box and not visibility:hidden. */
const isVisible = (element: Element): boolean => {
  const rect = element.getBoundingClientRect();

  return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden';
};

/** Hidden from the accessibility tree: aria-hidden, display:none on the way up, or visibility:hidden. */
const isHiddenForAria = (element: Element): boolean => getComputedStyle(element).visibility === 'hidden'
  || ancestors(element).some((node) => node.getAttribute('aria-hidden') === 'true' || getComputedStyle(node).display === 'none');

/** Splits a selector list on its top-level commas. */
const splitSelectorList = (selector: string): string[] => {
  const parts: string[] = [];
  const scan = { depth: 0, quote: '', start: 0 };

  [...selector].forEach((char, i) => {
    if (scan.quote !== '') {
      scan.quote = char === scan.quote ? '' : scan.quote;
    } else if (char === '"' || char === '\'') {
      scan.quote = char;
    } else if (char === '(' || char === '[') {
      scan.depth++;
    } else if (char === ')' || char === ']') {
      scan.depth--;
    } else if (char === ',' && scan.depth === 0) {
      parts.push(selector.slice(scan.start, i).trim());
      scan.start = i + 1;
    }
  });
  parts.push(selector.slice(scan.start).trim());

  return parts;
};

/** Only a trailing :visible is supported: every opener writes it last. */
const queryAll = (root: ParentNode, selector: string): Element[] => {
  const found = new Set<Element>();

  splitSelectorList(selector).forEach((part) => {
    const visibleOnly = part.endsWith(':visible');
    const css = visibleOnly ? part.slice(0, -':visible'.length) : part;

    if (css.includes(':visible')) {
      throw new Error(`The menu shim supports :visible only at the end of a selector: ${part}`);
    }
    root.querySelectorAll(css).forEach((element) => {
      if (!visibleOnly || isVisible(element)) {
        found.add(element);
      }
    });
  });

  return inDocumentOrder([...found]);
};

const inDocumentOrder = (elements: Element[]): Element[] => elements.sort((a, b) => {
  if (a === b) {
    return 0;
  }

  return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
});

const unique = (elements: Element[]): Element[] => inDocumentOrder([...new Set(elements)]);

const IMPLICIT_ROLES: Array<[string, string]> = [
  ['button, input[type="button"], input[type="submit"], input[type="reset"]', 'button'],
  ['a[href]', 'link'],
  ['textarea, input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="url"]', 'textbox'],
  ['input[type="checkbox"]', 'checkbox'],
  ['input[type="radio"]', 'radio'],
  ['li', 'listitem'],
  ['ul, ol', 'list'],
  ['th:not([scope="row"])', 'columnheader'],
  ['td', 'cell'],
  ['dialog', 'dialog'],
  ['option', 'option'],
  ['h1, h2, h3, h4, h5, h6', 'heading'],
];

const roleOf = (element: Element): string | null => {
  const explicit = element.getAttribute('role')?.trim().split(/\s+/)[0];

  if (explicit !== undefined && explicit !== '') {
    return explicit;
  }

  return IMPLICIT_ROLES.find(([selector]) => element.matches(selector))?.[1] ?? null;
};

/** Roles whose name comes from their text when nothing labels them. */
const NAME_FROM_CONTENT = new Set([
  'button', 'link', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'tab', 'columnheader', 'rowheader',
  'cell', 'gridcell', 'heading', 'checkbox', 'radio', 'switch', 'treeitem', 'row', 'tooltip',
]);

/** Text without aria-hidden parts, as the accessibility tree reads it. */
const contentText = (node: Node): string => {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? '';
  }
  if (!(node instanceof Element) || node.getAttribute('aria-hidden') === 'true') {
    return '';
  }

  return [...node.childNodes].map(contentText).join('');
};

const accessibleName = (element: Element): string => {
  const labelledBy = element.getAttribute('aria-labelledby');

  if (labelledBy !== null) {
    const text = labelledBy.split(/\s+/).map((id) => element.ownerDocument.getElementById(id)?.textContent ?? '').join(' ');

    if (normalize(text) !== '') {
      return normalize(text);
    }
  }
  const label = element.getAttribute('aria-label');

  if (label !== null && normalize(label) !== '') {
    return normalize(label);
  }
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const labelText = [...(element.labels ?? [])].map((l) => l.textContent ?? '').join(' ');

    if (normalize(labelText) !== '') {
      return normalize(labelText);
    }
  }
  const role = roleOf(element);

  if (role !== null && NAME_FROM_CONTENT.has(role)) {
    const text = normalize(contentText(element));

    if (text !== '') {
      return text;
    }
  }

  return normalize(element.getAttribute('title') ?? element.getAttribute('placeholder') ?? '');
};

/** Playwright's text matching: a string is any-case substring, or whole text with exact; a RegExp tests. */
const textMatches = (text: string, matcher: Matcher, exact: boolean): boolean => {
  if (matcher instanceof RegExp) {
    return matcher.test(text);
  }

  return exact ? text === normalize(matcher) : text.toLowerCase().includes(normalize(matcher).toLowerCase());
};

const describeMatcher = (matcher: Matcher): string => (matcher instanceof RegExp ? String(matcher) : `'${matcher}'`);

const SKIP_TEXT = new Set(['SCRIPT', 'STYLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE']);

const HOVER_ATTR = 'data-blok-shim-hover';
const hoverSheets = new WeakSet<CSSStyleSheet>();

type RuleOwner = CSSStyleSheet | CSSGroupingRule | CSSStyleRule;

const insertHoverCopy = (owner: RuleOwner, rule: CSSStyleRule, index: number): void => {
  try {
    owner.insertRule(rule.cssText.replace(rule.selectorText, rule.selectorText.replaceAll(':hover', `[${HOVER_ATTR}]`)), index);
  } catch {
    // A selector the engine cannot reparse stays without hover.
  }
};

/** Copies each :hover rule as an attribute rule right after it, so hover() can switch it on. */
const copyHoverRules = (list: CSSRuleList, owner: RuleOwner): void => {
  [...list].map((rule, index) => ({ rule, index })).reverse().forEach(({ rule, index }) => {
    if (rule instanceof CSSStyleRule && rule.selectorText.includes(':hover')) {
      insertHoverCopy(owner, rule, index + 1);
    }
    // jsdom's CSSStyleRule has no cssRules.
    if ((rule instanceof CSSGroupingRule || rule instanceof CSSStyleRule) && (rule.cssRules as CSSRuleList | undefined) !== undefined) {
      copyHoverRules(rule.cssRules, rule);
    }
  });
};

const emulateHover = (): void => {
  [...document.styleSheets].forEach((sheet) => {
    if (hoverSheets.has(sheet)) {
      return;
    }
    hoverSheets.add(sheet);
    try {
      copyHoverRules(sheet.cssRules, sheet);
    } catch {
      // A cross-origin sheet cannot be read.
    }
  });
};

const markHovered = (element: Element | null): void => {
  document.querySelectorAll(`[${HOVER_ATTR}]`).forEach((node) => node.removeAttribute(HOVER_ATTR));
  emulateHover();
  ancestors(element).forEach((node) => node.setAttribute(HOVER_ATTR, ''));
};

const FOCUSABLE = 'input, textarea, select, button, a[href], [tabindex], [contenteditable]:not([contenteditable="false"])';

const caretAt = (x: number, y: number): Range | null => {
  const position = typeof document.caretPositionFromPoint === 'function' ? document.caretPositionFromPoint(x, y) : null;

  if (position === null) {
    return null;
  }
  const range = document.createRange();

  range.setStart(position.offsetNode, position.offset);

  return range;
};

/** What a real mousedown does by default: focus the nearest focusable element and put the caret under the pointer. */
const focusUnder = (target: Element, x: number, y: number): void => {
  const focusable = target.closest(FOCUSABLE);

  if (focusable instanceof HTMLElement) {
    focusable.focus({ preventScroll: true });
  } else if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
  const range = caretAt(x, y);
  const selection = document.getSelection();

  // Only text in an editable host takes the caret; a button or other chrome keeps the selection.
  if (range !== null && selection !== null && focusable instanceof HTMLElement && focusable.isContentEditable) {
    selection.removeAllRanges();
    selection.addRange(range);
  }
};

/** The mouse: what it is over, and the events a move or a press sends. */
class Pointer {
  public hovered: Element | null = null;

  /** Out/leave to what it left, over/enter to what it reached, then move. */
  public move(target: Element | null, x: number, y: number): void {
    const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    const previous = this.hovered;

    if (target !== previous) {
      const before = ancestors(previous);
      const after = ancestors(target);
      const left = before.filter((node) => !after.includes(node));
      const entered = after.filter((node) => !before.includes(node)).reverse();

      previous?.dispatchEvent(new PointerEvent('pointerout', { ...init, relatedTarget: target }));
      left.forEach((node) => node.dispatchEvent(new PointerEvent('pointerleave', { ...init, bubbles: false, relatedTarget: target })));
      previous?.dispatchEvent(new MouseEvent('mouseout', { ...init, relatedTarget: target }));
      left.forEach((node) => node.dispatchEvent(new MouseEvent('mouseleave', { ...init, bubbles: false, relatedTarget: target })));
      target?.dispatchEvent(new PointerEvent('pointerover', { ...init, relatedTarget: previous }));
      entered.forEach((node) => node.dispatchEvent(new PointerEvent('pointerenter', { ...init, bubbles: false, relatedTarget: previous })));
      target?.dispatchEvent(new MouseEvent('mouseover', { ...init, relatedTarget: previous }));
      entered.forEach((node) => node.dispatchEvent(new MouseEvent('mouseenter', { ...init, bubbles: false, relatedTarget: previous })));
      this.hovered = target;
      markHovered(target);
    }
    target?.dispatchEvent(new PointerEvent('pointermove', init));
    target?.dispatchEvent(new MouseEvent('mousemove', init));
  }

  public press(target: Element, x: number, y: number, button: 'left' | 'right'): void {
    const code = button === 'right' ? 2 : 0;
    const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: code, pointerId: 1, pointerType: 'mouse', isPrimary: true };

    this.move(target, x, y);
    // A prevented pointerdown suppresses the mouse events that follow it, but not click.
    const mouse = target.dispatchEvent(new PointerEvent('pointerdown', { ...init, buttons: code === 2 ? 2 : 1 }));

    if (mouse && target.dispatchEvent(new MouseEvent('mousedown', { ...init, buttons: code === 2 ? 2 : 1, detail: 1 }))) {
      focusUnder(target, x, y);
    }
    target.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
    if (mouse) {
      target.dispatchEvent(new MouseEvent('mouseup', { ...init, buttons: 0, detail: 1 }));
    }
    target.dispatchEvent(new MouseEvent(button === 'right' ? 'contextmenu' : 'click', { ...init, buttons: 0, detail: 1 }));
  }
}

/** Inserts text the way typing does, with beforeinput and input; jsdom lacks execCommand, so inputs fall back to value. */
const insertText = (text: string): void => {
  const active = document.activeElement;
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- the only way to insert text that fires beforeinput and input like typing.
  const inserted = typeof document.execCommand === 'function' && document.execCommand('insertText', false, text);

  if (!inserted && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) {
    const start = active.selectionStart ?? active.value.length;
    const end = active.selectionEnd ?? active.value.length;

    active.value = active.value.slice(0, start) + text + active.value.slice(end);
    active.setSelectionRange(start + text.length, start + text.length);
    active.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
  }
};

const SHIFTED_CODES: Record<string, string> = { '@': 'Digit2', '!': 'Digit1', '#': 'Digit3', '?': 'Slash', ':': 'Semicolon' };
const PUNCTUATION_CODES: Record<string, string> = { '/': 'Slash', '.': 'Period', ',': 'Comma', ' ': 'Space', '-': 'Minus', ';': 'Semicolon', '\'': 'Quote' };
const MODIFIER_CODES: Record<string, string> = { Meta: 'MetaLeft', Control: 'ControlLeft', Alt: 'AltLeft', Shift: 'ShiftLeft' };

/** Playwright key names to a key and a code: "KeyJ", "f", "Enter", "@". */
const keyAndCode = (name: string): { key: string; code: string } => {
  if (/^Key[A-Z]$/.test(name)) {
    return { key: name.slice(3).toLowerCase(), code: name };
  }
  if (/^Digit\d$/.test(name)) {
    return { key: name.slice(5), code: name };
  }
  if (name.length === 1) {
    if (/[a-z]/i.test(name)) {
      return { key: name, code: `Key${name.toUpperCase()}` };
    }
    if (/\d/.test(name)) {
      return { key: name, code: `Digit${name}` };
    }

    return { key: name, code: SHIFTED_CODES[name] ?? PUNCTUATION_CODES[name] ?? '' };
  }

  return { key: name, code: name };
};

export class ShimLocator {
  constructor(
    private readonly page: ShimPage,
    private readonly steps: Step[],
    private readonly description: string
  ) {}

  /** Every element the locator matches now, searched from `roots` (the document by default). */
  public resolve(roots: Element[] | null = null): Element[] {
    const start: Element[] = roots ?? [document.documentElement];

    return this.steps.reduce((elements, step) => step(elements), start);
  }

  private chain(step: Step, description: string): ShimLocator {
    return new ShimLocator(this.page, [...this.steps, step], `${this.description}.${description}`);
  }

  public locator(selector: string): ShimLocator {
    return this.chain((elements) => unique(elements.flatMap((element) => queryAll(element, selector))), `locator('${selector}')`);
  }

  public getByTestId(id: string): ShimLocator {
    return this.chain(
      (elements) => unique(elements.flatMap((element) => queryAll(element, `[data-blok-testid="${CSS.escape(id)}"]`))),
      `getByTestId('${id}')`
    );
  }

  public getByText(text: Matcher, options: { exact?: boolean } = {}): ShimLocator {
    const variants = this.page.variants(text);
    const exact = options.exact === true;
    const own = (element: Element): string => normalize(element.textContent ?? '');
    const matches = (element: Element): boolean => !SKIP_TEXT.has(element.tagName) && variants.some((variant) => textMatches(own(element), variant, exact));

    return this.chain((elements) => unique(elements.flatMap((root) => [...root.querySelectorAll('*')]
      .filter((element) => matches(element) && ![...element.children].some(matches)))), `getByText(${describeMatcher(text)})`);
  }

  public getByRole(role: string, options: RoleOptions = {}): ShimLocator {
    const { name } = options;
    const variants = name === undefined ? [] : this.page.variants(name);
    const exact = options.exact === true;

    return this.chain((elements) => unique(elements.flatMap((root) => [...root.querySelectorAll('*')].filter((element) => roleOf(element) === role
      && !isHiddenForAria(element)
      && (name === undefined || variants.some((variant) => textMatches(accessibleName(element), variant, exact)))))),
    `getByRole('${role}'${name === undefined ? '' : `, { name: ${describeMatcher(name)} }`})`);
  }

  public filter(options: FilterOptions): ShimLocator {
    const { has, hasText } = options;
    const variants = hasText === undefined ? [] : this.page.variants(hasText);

    return this.chain((elements) => elements.filter((element) => (has === undefined || has.resolve([element]).length > 0)
      && (hasText === undefined || variants.some((variant) => textMatches(normalize(element.textContent ?? ''), variant, false)))), 'filter()');
  }

  public first(): ShimLocator {
    return this.chain((elements) => elements.slice(0, 1), 'first()');
  }

  public last(): ShimLocator {
    return this.chain((elements) => elements.slice(-1), 'last()');
  }

  public nth(index: number): ShimLocator {
    return this.chain((elements) => elements.slice(index, index + 1), `nth(${index})`);
  }

  public count(): Promise<number> {
    return Promise.resolve(this.resolve().length);
  }

  /** Waits for exactly one element that passes `ready`, as Playwright's strict actions do. */
  private async one(what: string, ready: (element: Element) => boolean): Promise<Element> {
    const deadline = Date.now() + this.page.timeout;

    for (;;) {
      const found = this.resolve();

      if (found.length > 1) {
        throw new Error(`strict mode violation: ${this.description} matched ${found.length} elements`);
      }
      if (found.length === 1 && ready(found[0])) {
        return found[0];
      }
      if (Date.now() > deadline) {
        throw new Error(`Timed out ${this.page.timeout}ms waiting for ${this.description} to be ${what}`);
      }
      await sleep(POLL_MS);
    }
  }

  public async waitFor(): Promise<void> {
    await this.one('visible', isVisible);
  }

  public async evaluate<R, A>(fn: (element: Element, arg: A) => R | Promise<R>, arg?: A): Promise<R> {
    const element = await this.one('attached', () => true);

    return fn(element, structuredClone(arg) as A);
  }

  public async boundingBox(): Promise<Box | null> {
    const element = await this.one('attached', () => true);
    const rect = element.getBoundingClientRect();

    return rect.width === 0 && rect.height === 0 ? null : { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }

  /** Scrolls the element in, then finds the point to act on and checks nothing else covers it. */
  private async point(position: { x: number; y: number } | undefined, force: boolean): Promise<{ element: Element; x: number; y: number }> {
    const deadline = Date.now() + this.page.timeout;

    for (;;) {
      const element = await this.one('visible', force ? () => true : isVisible);

      if (!force) {
        await waitForStable(element, deadline);
      }
      const aim = (): { x: number; y: number; hit: Element | null } => {
        const rect = element.getBoundingClientRect();
        const x = rect.left + (position?.x ?? rect.width / 2);
        const y = rect.top + (position?.y ?? rect.height / 2);

        return { x, y, hit: document.elementFromPoint(x, y) };
      };
      const lands = (hit: Element | null): boolean => hit !== null && (hit === element || element.contains(hit));
      const scrolled = (): ReturnType<typeof aim> => {
        // Playwright scrolls every action's target in first; a clipped cell needs its scroller moved too.
        element.scrollIntoView?.({ block: 'center', inline: 'center' });

        return aim();
      };
      const first = aim();
      const { x, y, hit } = force || lands(first.hit) ? first : scrolled();

      if (force || lands(hit)) {
        return { element: force ? element : hit ?? element, x, y };
      }
      if (Date.now() > deadline) {
        throw new Error(`${hit?.outerHTML.slice(0, 80) ?? 'nothing'} intercepts pointer events at ${this.description}`);
      }
      await sleep(POLL_MS);
    }
  }

  public async hover(options: { force?: boolean } = {}): Promise<void> {
    const { element, x, y } = await this.point(undefined, options.force === true);

    this.page.pointer.move(element, x, y);
  }

  public async click(options: ClickOptions = {}): Promise<void> {
    const { element, x, y } = await this.point(options.position, options.force === true);

    this.page.pointer.press(element, x, y, options.button ?? 'left');
  }

  public async fill(value: string): Promise<void> {
    const element = await this.one('visible', isVisible);

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      element.focus();
      element.select();
    } else if (element instanceof HTMLElement && element.isContentEditable) {
      element.focus();
      const range = document.createRange();

      range.selectNodeContents(element);
      document.getSelection()?.removeAllRanges();
      document.getSelection()?.addRange(range);
    } else {
      throw new Error(`${this.description} is not an input, textarea or contenteditable`);
    }
    insertText(value);
  }
}

export class ShimPage {
  public readonly timeout: number;
  public readonly pointer = new Pointer();
  private readonly translate: (text: string) => string[];
  private readonly mac: boolean;

  constructor(options: ShimOptions = {}) {
    this.timeout = options.timeout ?? 5000;
    this.translate = options.translate ?? ((text) => [text]);
    this.mac = options.mac ?? isMac();
  }

  /** A string label and every text it shows as in the page's language. */
  public variants(matcher: Matcher): Matcher[] {
    if (!(matcher instanceof RegExp)) {
      return [...new Set([...this.translate(matcher), matcher])];
    }
    // A RegExp of plain words, like /Comment/, also matches the words' translation anywhere in the text.
    if (!/^[\w ]+$/.test(matcher.source)) {
      return [matcher];
    }

    return [matcher, ...this.translate(matcher.source)
      .filter((text) => text !== matcher.source)
      .map((text) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matcher.flags))];
  }

  private root(): ShimLocator {
    return new ShimLocator(this, [], 'page');
  }

  public locator(selector: string): ShimLocator {
    return this.root().locator(selector);
  }

  public getByTestId(id: string): ShimLocator {
    return this.root().getByTestId(id);
  }

  public getByText(text: Matcher, options?: { exact?: boolean }): ShimLocator {
    return this.root().getByText(text, options);
  }

  public getByRole(role: string, options?: RoleOptions): ShimLocator {
    return this.root().getByRole(role, options);
  }

  public async evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
    return fn(structuredClone(arg) as A);
  }

  public async waitForFunction<R>(fn: () => R | Promise<R>): Promise<R> {
    const deadline = Date.now() + this.timeout;

    for (;;) {
      const value = await fn();

      if (value) {
        return value;
      }
      if (Date.now() > deadline) {
        throw new Error(`Timed out ${this.timeout}ms in waitForFunction`);
      }
      await sleep(POLL_MS);
    }
  }

  public readonly mouse = {
    move: async (x: number, y: number): Promise<void> => {
      this.pointer.move(document.elementFromPoint(x, y), x, y);
    },
    click: async (x: number, y: number): Promise<void> => {
      const target = document.elementFromPoint(x, y);

      if (target === null) {
        throw new Error(`mouse.click(${x}, ${y}) hit nothing`);
      }
      this.pointer.press(target, x, y, 'left');
    },
  };

  /** Playwright's ControlOrMeta is Meta on a Mac. */
  private modifier(part: string): string {
    if (part !== 'ControlOrMeta') {
      return part;
    }

    return this.mac ? 'Meta' : 'Control';
  }

  private sendKey(type: 'keydown' | 'keyup', key: string, code: string, modifiers: Set<string>): boolean {
    const target = document.activeElement ?? document.body;

    return target.dispatchEvent(new KeyboardEvent(type, {
      key,
      code,
      bubbles: true,
      cancelable: true,
      composed: true,
      metaKey: modifiers.has('Meta'),
      ctrlKey: modifiers.has('Control'),
      altKey: modifiers.has('Alt'),
      shiftKey: modifiers.has('Shift'),
    }));
  }

  public readonly keyboard = {
    press: async (combo: string): Promise<void> => {
      const parts = combo.split('+');
      const last = parts.pop() ?? '';
      const names = parts.map((part) => this.modifier(part));
      const held = new Set<string>();

      names.forEach((name) => {
        held.add(name);
        this.sendKey('keydown', name, MODIFIER_CODES[name] ?? name, held);
      });
      const { key, code } = keyAndCode(last);
      const typed = this.sendKey('keydown', key, code, held);

      if (typed && key.length === 1 && !held.has('Meta') && !held.has('Control') && !held.has('Alt')) {
        insertText(key);
      }
      this.sendKey('keyup', key, code, held);
      names.reverse().forEach((name) => {
        held.delete(name);
        this.sendKey('keyup', name, MODIFIER_CODES[name] ?? name, held);
      });
    },
    type: async (text: string): Promise<void> => {
      for (const char of text) {
        await this.keyboard.press(char);
      }
    },
  };
}

export const createShimPage = (options: ShimOptions = {}): ShimPage => new ShimPage(options);

/** An element and every element above it. */
const withAncestors = (element: Element | null): Element[] => (element === null ? [] : [element, ...withAncestors(element.parentElement)]);

/**
 * Inside a same-origin frame, focus() and scrollIntoView() also scroll the page that holds the
 * frame and the card that crops it. Openers do both, so without this every card that opens pulls
 * the Menus page back to itself and moves its own crop. A Playwright page is a top-level window,
 * where neither can happen.
 * @param win - the frame's window
 */
export const keepHostStill = (win: Window & typeof globalThis): void => {
  const htmlProto = win.HTMLElement.prototype;
  const elementProto = win.Element.prototype;
  const focus = htmlProto.focus;
  const scrollIntoView = elementProto.scrollIntoView;

  htmlProto.focus = function (this: HTMLElement, options?: FocusOptions): void {
    focus.call(this, { ...options, preventScroll: true });
  };
  elementProto.scrollIntoView = function (this: Element, options?: boolean | ScrollIntoViewOptions): void {
    const held = withAncestors(win.frameElement?.parentElement ?? null).map((element) => ({ element, top: element.scrollTop, left: element.scrollLeft }));

    scrollIntoView.call(this, options);
    held.forEach(({ element, top, left }) => {
      Object.assign(element, { scrollTop: top, scrollLeft: left });
    });
  };
};
