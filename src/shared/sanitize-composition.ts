import type { SanitizerConfig } from '../../types';
import type { TagConfig } from '../../types/configs/sanitizer-config';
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

/** What an inline tool's rule claims on a shared tag: nothing for an attribute-less rule. */
const claimOf = (rule: unknown): AttributeMap | true | undefined => {
  if (rule === true) {
    return true;
  }

  return isAttributeMap(rule) && Object.values(rule).some(value => value !== false) ? rule : undefined;
};

/** Makes `class` on the element the one the tool kept on its copy. */
const takeClasses = (element: Element, copy: Element): void => {
  for (const name of Array.from(element.classList)) {
    if (!copy.classList.contains(name)) {
      element.classList.remove(name);
    }
  }
};

/** Adds the styles the tool kept on its copy. The block's own styles stay only when its rule kept any. */
const takeStyles = (element: HTMLElement, copy: HTMLElement, blockKeepsStyle: boolean): void => {
  const namesOf = ({ style }: HTMLElement): string[] => Array.from({ length: style.length }, (_, index) => style.item(index));
  const kept = namesOf(copy);
  const present = namesOf(element);

  for (const name of present) {
    if (!blockKeepsStyle && !kept.includes(name)) {
      element.style.removeProperty(name);
    }
  }
  for (const name of kept) {
    if (!present.includes(name)) {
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
  const ownVerdict: TagConfig = own(element) ?? {};

  if ((claim !== true && Object.keys(claimed).length === 0) || ownVerdict === true) {
    return ownVerdict;
  }

  const verdict: AttributeMap = ownVerdict === false ? {} : ownVerdict;

  if (claimed.class === true && verdict.class === undefined) {
    takeClasses(element, copy);
  }
  if (claimed.style === true && typeof verdict.style !== 'string') {
    takeStyles(element as HTMLElement, copy, verdict.style === true);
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
      Object.assign(composed, { [tag]: combinedFunctionRule(ownRule, baseRule) });
      continue;
    }

    const claim = claimOf(baseRule);

    if (claim !== undefined && isTagFunction(ownRule)) {
      Object.assign(composed, { [tag]: combinedTagRule(ownRule, claim) });
    }
    // A `true` claim on a block object rule is not added: no object can say "every safe attribute".
    if (isAttributeMap(claim) && isAttributeMap(ownRule)) {
      Object.assign(composed, { [tag]: mergedObjectRule(ownRule, claim) });
    }
  }

  return composed;
}
