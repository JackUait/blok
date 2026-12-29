import type { SanitizerConfig } from '../../types';
import type { TagConfig } from '../../types/configs/sanitizer-config';
import { isPureRule, pureRule } from './pure-sanitize-rules';
import { isSafeAttribute } from './sanitize-rules';

type AttributeMap = { [attr: string]: boolean | string };

const isAttributeMap = (rule: unknown): rule is AttributeMap =>
  typeof rule === 'object' && rule !== null && !Array.isArray(rule);

const isTagFunction = (rule: unknown): rule is (el: Element) => TagConfig => typeof rule === 'function';

/**
 * Composes a base sanitizer config from a list of per-tool configs using the
 * exact merge semantics of `BlockToolAdapter.baseSanitizeConfig`: a plain
 * later-wins `Object.assign` fold (inline tools first, then tunes). Function
 * rules are carried by reference; rules for the same tag are replaced, never
 * deep-merged.
 * @param configs - sanitize configs in composition order
 * @returns composed base sanitizer config
 */
export function composeBaseSanitizeConfig(configs: SanitizerConfig[]): SanitizerConfig {
  const baseConfig: SanitizerConfig = {};

  configs.forEach((config) => Object.assign(baseConfig, config));

  return baseConfig;
}

/** Blok's own markers: an inline tool never claims them, whatever its rule says. */
const isBlokAttribute = (name: string): boolean => name.toLowerCase().startsWith('data-blok-');

/**
 * The element's attributes an inline tool's rule claims: `true` claims the safe ones, as a bare `true` rule does.
 * Strings become `true`; the block's verdict is spread over this, so its forced strings and checks still win.
 */
const claimedBy = (claim: AttributeMap | true, element: Element): AttributeMap => Object.fromEntries(
  Array.from(element.attributes).flatMap(({ name, value }): Array<[string, true]> => {
    if (isBlokAttribute(name)) {
      return [];
    }
    if (claim === true) {
      return isSafeAttribute(name) ? [[name, true]] : [];
    }
    const attrRule = Object.hasOwn(claim, name) ? claim[name] : undefined;

    return attrRule === true || (typeof attrRule === 'string' && attrRule === value) ? [[name, true]] : [];
  })
);

/**
 * A block function rule with an inline tool's claim added.
 * A claim that lists attributes only takes an element that carries one of them, so a bare `<span>` still
 * gets the block's verdict (and unwraps). Where the block would unwrap, the claimed element is kept with
 * the claimed attributes only. Where both keep it, the block's verdict wins attribute by attribute.
 */
const combinedTagRule = (own: (el: Element) => TagConfig, claim: AttributeMap | true) => (element: Element): TagConfig => {
  const claimed = claimedBy(claim, element);
  const ownVerdict: TagConfig = own(element) ?? {};

  if ((claim !== true && Object.keys(claimed).length === 0) || ownVerdict === true) {
    return ownVerdict;
  }

  return ownVerdict === false ? claimed : { ...claimed, ...ownVerdict };
};

/**
 * A block object rule with an inline tool's attributes added. It stays an object, so a host global
 * sanitizer rule merges with it exactly as it did with the block's rule. The block's entries win.
 */
const mergedObjectRule = (own: AttributeMap, claim: AttributeMap): AttributeMap => ({
  ...Object.fromEntries(Object.entries(claim).filter(([name, rule]) => rule !== false && !isBlokAttribute(name))),
  ...own,
});

/** A combined rule is pure when every rule it asks is. */
const pureAs = (asked: unknown[], combined: (el: Element) => TagConfig): (el: Element) => TagConfig =>
  asked.every(isPureRule) ? pureRule(combined) : combined;

/** What an inline tool's rule claims on a shared tag: nothing for an attribute-less rule. */
const claimOf = (rule: unknown): AttributeMap | true | undefined => {
  if (rule === true) {
    return true;
  }

  return isAttributeMap(rule) && Object.values(rule).some(value => value !== false) ? rule : undefined;
};

const styleNamesOf = (element: Element): string[] => {
  const { style } = element as HTMLElement;

  return Array.from({ length: style.length }, (_, index) => style.item(index));
};

/**
 * Adds the styles the tool kept on its copy to the ones the block's rule kept.
 * @param original - names of the styles the element came with. A style the tool made up is not added:
 * the marker rule writes a see-through background, which must not reach the saved text.
 */
const addStyles = (element: HTMLElement, copy: HTMLElement, original: string[]): void => {
  const present = styleNamesOf(element);

  for (const name of original) {
    if (!present.includes(name) && copy.style.getPropertyValue(name) !== '') {
      element.style.setProperty(name, copy.style.getPropertyValue(name));
    }
  }
};

/**
 * A block function rule with an inline tool's function rule added. A function rule may prune the element
 * it gets, so the tool's rule runs on a copy. The copy has no children: copying them for every element of
 * a deep nest would be quadratic.
 */
const combinedFunctionRule = (own: (el: Element) => TagConfig, tool: (el: Element) => TagConfig) => (element: Element): TagConfig => {
  const copy = element.cloneNode(false) as HTMLElement;
  const claim = claimOf(tool(copy));
  const claimed = claim === undefined ? {} : claimedBy(claim, copy);
  const originalStyles = claimed.style === true ? styleNamesOf(element) : [];
  const ownVerdict: TagConfig = own(element) ?? {};

  if ((claim !== true && Object.keys(claimed).length === 0) || ownVerdict === true) {
    return ownVerdict;
  }

  const verdict: AttributeMap = ownVerdict === false ? {} : ownVerdict;

  // The tool may have cleaned a value on its copy, so the copy's value is the one it approved.
  for (const name of Object.keys(claimed)) {
    const approved = copy.getAttribute(name);

    if (verdict[name] === undefined && approved !== null && approved !== element.getAttribute(name)) {
      element.setAttribute(name, approved);
    }
  }
  if (claimed.style === true && verdict.style === true) {
    addStyles(element as HTMLElement, copy, originalStyles);
  }

  return { ...claimed, ...verdict };
};

/**
 * A block field's object rule with the inline tools' and tunes' rules added.
 * An own `true`/`false`, a base attribute-less rule, a base function on an own object, and a base `true` on an own
 * object keep the block's rule.
 * @param base - the composed inline-tool and tune rules
 * @param own - the block tool's rule for one field
 */
export function composeFieldSanitize<Rule extends Record<string, unknown>>(base: SanitizerConfig, own: Rule): SanitizerConfig & Rule {
  const composed: SanitizerConfig & Rule = Object.assign({}, base, own);

  for (const [tag, ownRule] of Object.entries(own)) {
    const baseRule: unknown = Object.hasOwn(base, tag) ? base[tag] : undefined;

    if (isTagFunction(baseRule) && isTagFunction(ownRule)) {
      Object.assign(composed, { [tag]: pureAs([ownRule, baseRule], combinedFunctionRule(ownRule, baseRule)) });
      continue;
    }

    const claim = claimOf(baseRule);

    if (claim !== undefined && isTagFunction(ownRule)) {
      Object.assign(composed, { [tag]: pureAs([ownRule], combinedTagRule(ownRule, claim)) });
    }
    // A `true` claim on a block object rule is not added: no object can say "every safe attribute".
    if (isAttributeMap(claim) && isAttributeMap(ownRule)) {
      Object.assign(composed, { [tag]: mergedObjectRule(ownRule, claim) });
    }
  }

  return composed;
}
