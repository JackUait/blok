
/**
 * Blok Sanitizer
 *
 * Clears HTML from taint tags
 * @version 2.0.0
 * @example
 *
 * clean(yourTaintString, yourConfig);
 *
 * {@link SanitizerConfig}
 */


/**
 * @typedef {object} SanitizerConfig
 * @property {object} tags - define tags restrictions
 * @example
 *
 * tags : {
 *     p: true,
 *     a: {
 *       href: true,
 *       rel: "nofollow",
 *       target: "_blank"
 *     }
 * }
 */

import type { BlockToolData, SanitizerConfig, SanitizerRule } from '../../../types';
import type { TagConfig, ToolSanitizerConfig } from '../../../types/configs/sanitizer-config';
import type { SavedData } from '../../../types/data-formats';
import { protectPageReferenceAnchor } from '../../shared/page-reference';
import { cleanHtml, isMarkupFree, type CleanerTags } from './html-cleaner';
import { createInertDiv, parseUntrustedHtml } from './inert-html';
import type { LastRunMemo } from './last-run-memo';
import { isSafeAttribute, PLAINTEXT } from '../../shared/sanitize-rules';
import {
  cloneSanitizerConfig,
  cloneTagConfig,
  createRuleMerger,
  isPlaintextRule,
  isRule,
  MAX_SANITIZE_DEPTH,
  walkSanitize,
  type DeepData,
  type DeepSanitizerRule,
  type RuleMerger,
  type StringCleaner,
} from '../../shared/sanitize-walk';
import { arePureRules } from '../../shared/pure-sanitize-rules';
import { hasUnsafeUrlProtocol, isScriptCarryingAttribute, mayHoldUrlAttribute } from '../../shared/url-policy';
import { deepMerge, isBoolean, isEmpty, isFunction, isObject, isString } from '../utils';
import { normalizeInlineMarkupHtml, renameLegacyBoldHtml } from './inline-normalization';

/**
 * Re-exported from the pure shared module so existing imports keep working;
 * see {@link module:src/shared/sanitize-rules} for the definitions.
 */
export { isSafeAttribute, PLAINTEXT };

/**
 * Sanitize Blocks
 *
 * Enumerate blocks and clean data
 * @param blocksData - blocks' data to sanitize
 * @param sanitizeConfig — sanitize config to use or function to get config for Tool
 * @param globalSanitizer — global sanitizer config defined on blok level
 * @param cleaner - {@link createTextCleaner}, shared by calls that clean one document
 */
export const sanitizeBlocks = (
  blocksData: Array<Pick<SavedData, 'data' | 'tool'>>,
  sanitizeConfig: SanitizerConfig | ToolSanitizerConfig | ((toolName: string) => SanitizerConfig | ToolSanitizerConfig | undefined),
  globalSanitizer: SanitizerConfig = {},
  cleaner: StringCleaner = createTextCleaner()
): Array<Pick<SavedData, 'data' | 'tool'>> => {
  return blocksData.map((block) => {
    const toolConfig = isFunction(sanitizeConfig) ? sanitizeConfig(block.tool) : sanitizeConfig;
    const rules: DeepSanitizerRule = (toolConfig ?? {}) as SanitizerConfig;

    if (isObject(rules) && isEmpty(rules) && isEmpty(globalSanitizer)) {
      /**
       * Tag allowlisting is opt-in per tool, but URL hardening is not: this
       * path carries forged `application/x-blok` clipboard JSON, and a tool
       * that declares no sanitize config still renders `data.text`.
       * Never hands the caller's object back by reference either.
       */
      return { ...block,
        data: stripUnsafeUrlsDeep(block.data) };
    }

    return {
      ...block,
      data: walkSanitize(block.data, rules, globalSanitizer, cleaner) as BlockToolData,
    };
  });
};
/**
 * Cleans string from unwanted tags
 * Method allows to use default config
 * @param {string} taintString - taint string
 * @param {SanitizerConfig} customConfig - allowed tags
 * @returns {string} clean HTML
 */
export const clean = (taintString: string, customConfig: SanitizerConfig = {}): string => {
  /**
   * PLAINTEXT is a field-level directive, not a tag rule. Drop such entries at
   * the boundary so a config carrying one never reaches the cleaner.
   */
  const tags: CleanerTags = Object.fromEntries(
    Object.entries(customConfig).filter((entry): entry is [string, Exclude<SanitizerRule, 'plaintext'>] => !isPlaintextRule(entry[1]))
  );
  const anchorRule = tags.a;

  if (anchorRule !== undefined && anchorRule !== false) {
    tags.a = protectPageReferenceAnchor(anchorRule as TagConfig | ((el: Element) => TagConfig));
  }

  /**
   * The cleaner allowlists the `href`/`src` ATTRIBUTE and never looks at its
   * value, so an allowlisted anchor keeps whatever scheme it carried. The
   * scheme pass belongs here rather than at each call site: `clean()` is the
   * public sanitizer (`api.sanitizer.clean`) and every caller that forgot it
   * shipped a live `javascript:` link.
   */
  return stripUnsafeUrls(cleanHtml(taintString, tags));
};

/**
 * Whether a tag config keeps the tag at all.
 * @param config - tag allowlist
 */
const allowsTag = (config: SanitizerConfig) => (tag: string): boolean => config[tag] !== undefined && config[tag] !== false;

/**
 * Clean primitive value
 * @param {string} taintString - string to clean
 * @param {SanitizerConfig|boolean} rule - sanitizer rule
 * @param {SanitizerConfig} globalRules - global sanitizer config
 * @param mergeRules - merges the two
 * @returns {string}
 */
const cleanOneItem = (
  taintString: string,
  rule: DeepSanitizerRule,
  globalRules: SanitizerConfig,
  mergeRules: RuleMerger
): string => {
  /**
   * Plaintext fields are not markup — parsing them is what corrupts them.
   * Bypasses the global sanitizer too: a host-level config must not be able
   * to mangle a field the tool declared as literal text.
   */
  // Nothing to clean: every step below returns such text unchanged. Skips
  // building the rules for each table cell's block id.
  if (isPlaintextRule(rule) || isMarkupFree(taintString)) {
    return taintString;
  }

  const effectiveRule = mergeRules(rule, globalRules);

  if (effectiveRule) {
    const cleaned = clean(renameLegacyBoldHtml(taintString, allowsTag(effectiveRule)), effectiveRule);

    return normalizeInlineMarkupHtml(applyAttributeOverrides(cleaned, effectiveRule));
  }

  if (!isEmpty(globalRules)) {
    const cleaned = clean(renameLegacyBoldHtml(taintString, allowsTag(globalRules)), globalRules);

    return normalizeInlineMarkupHtml(applyAttributeOverrides(cleaned, globalRules));
  }

  return normalizeInlineMarkupHtml(stripUnsafeUrls(taintString));
};

/**
 * Cleans the texts of one run, merging the rules of each field once. Make a new
 * one per run, with one set of global rules.
 * @param memo - texts cleaned before under the same rules. Not asked where a rule of the host could answer anew
 */
export const createTextCleaner = (memo?: LastRunMemo<string>): StringCleaner => {
  const mergeRules = createRuleMerger();
  const pure = new Map<DeepSanitizerRule, boolean>();
  const isPure = (rule: DeepSanitizerRule): boolean => {
    const known = pure.get(rule) ?? (isObject(rule) && arePureRules(rule as SanitizerConfig));

    pure.set(rule, known);

    return known;
  };

  return (text, rule, globalRules) => memo === undefined || isMarkupFree(text) || !isEmpty(globalRules) || !isPure(rule)
    ? cleanOneItem(text, rule, globalRules, mergeRules)
    : memo.get(rule, text, () => cleanOneItem(text, rule, globalRules, mergeRules));
};

/**
 * Remove `href`/`src` values whose scheme can execute (`javascript:`, `data:`).
 *
 * `clean()` already applies this. Exported for the paths that harden URLs
 * WITHOUT tag allowlisting — stored block data whose tool declares no sanitize
 * config (see {@link stripUnsafeUrlsDeep}).
 * @param value - HTML to harden
 * @returns the HTML with executable-scheme URL attributes removed
 */
export const stripUnsafeUrls = (value: string): string => {
  if (!mayHoldUrlAttribute(value)) {
    return value;
  }

  // Needs a DOM, like clean(). Headless code uses stripUnsafeUrlsFragment
  // in src/view/sanitize.ts.
  // A detached <div> of an inert document: the same context the cleaner and
  // a block's innerHTML parse in. A <template> parses a leading <col> in
  // column-group mode and drops every later tag, so it would miss them.
  const root = createInertDiv();

  root.innerHTML = value;

  // By localName: `[href]` and getAttribute('href') miss xlink:href, which
  // the parser puts in the XLink namespace, and an SVG link still follows it.
  const unsafe = Array.from(root.querySelectorAll('*'))
    .flatMap((element) => Array.from(element.attributes)
      .filter(({ localName, value }) => (localName === 'href' || localName === 'src') && hasUnsafeUrlProtocol(value, localName))
      .map((attribute) => ({ element,
        attribute })));

  /**
   * The innerHTML round-trip is a parser, not a transform: it entity-encodes
   * bare `<`/`&` and silently deletes text that looks like a stray end tag.
   * That destroys plaintext fields (code, captions) which legitimately carry
   * those characters. Only pay the round-trip when an attribute actually
   * needs stripping — otherwise the input is returned byte-identical.
   */
  if (unsafe.length === 0) {
    return value;
  }

  unsafe.forEach(({ element, attribute }) => element.removeAttributeNode(attribute));

  return root.innerHTML;
};

/**
 * Applies the URL-scheme safety pass to every string in block data, rebuilding
 * containers along the way. Used by the render path so scheme hardening never
 * depends on the tool declaring a sanitize config (tag allowlisting stays
 * opt-in per tool), and so caller-owned data is never retained by reference.
 * @param data - stored block data
 */
export const stripUnsafeUrlsDeep = (
  data: BlockToolData,
  rules?: SanitizerConfig | ToolSanitizerConfig
): BlockToolData => {
  return stripUnsafeUrlsDeepValue(data, rules) as BlockToolData;
};

const stripUnsafeUrlsDeepValue = (value: DeepData, rules?: DeepSanitizerRule, depth = 0): DeepData => {
  if (depth > MAX_SANITIZE_DEPTH) {
    return null;
  }

  if (Array.isArray(value)) {
    return value.map((item) => stripUnsafeUrlsDeepValue(item, rules, depth + 1));
  }

  if (isObject(value)) {
    const result: Record<string, unknown> = {};
    const rulesRecord = isObject(rules) ? (rules as Record<string, DeepSanitizerRule>) : undefined;

    Object.entries(value).forEach(([key, item]) => {
      const ruleCandidate = rulesRecord !== undefined && Object.hasOwn(rulesRecord, key) ? rulesRecord[key] : undefined;
      const ruleForItem = ruleCandidate !== undefined && isRule(ruleCandidate) ? ruleCandidate : rules;

      result[key] = stripUnsafeUrlsDeepValue(item as DeepData, ruleForItem, depth + 1);
    });

    return result;
  }

  if (isString(value)) {
    /**
     * A PLAINTEXT field carries no URLs to harden — it carries source text
     * that may merely look like markup. Running the pass would re-introduce
     * the corruption this sentinel exists to prevent.
     */
    return isPlaintextRule(rules as DeepSanitizerRule) ? value : stripUnsafeUrls(value);
  }

  return value;
};

/**
 *
 * @param {SanitizerConfig} globalConfig - base global sanitizer config
 * @param {...SanitizerConfig[]} configs - additional sanitizer configs to compose
 */
export const composeSanitizerConfig = (
  globalConfig: SanitizerConfig,
  ...configs: SanitizerConfig[]
): SanitizerConfig => {
  if (isEmpty(globalConfig)) {
    return Object.assign({}, ...configs) as SanitizerConfig;
  }

  const base = cloneSanitizerConfig(globalConfig);

  configs.forEach((config) => {
    if (!config) {
      return;
    }

    for (const tag in config) {
      if (!Object.prototype.hasOwnProperty.call(config, tag)) {
        continue;
      }

      const sourceValue = config[tag];

      /**
       * If the tag doesn't exist in base, skip it to respect the base config
       */
      if (!Object.prototype.hasOwnProperty.call(base, tag)) {
        continue;
      }

      const targetValue = base[tag];

      if (isFunction(sourceValue)) {
        base[tag] = sourceValue;

        continue;
      }

      if (sourceValue === true && isFunction(targetValue)) {
        continue;
      }

      if (sourceValue === true) {
        const targetIsPlainObject = isObject(targetValue) && !isFunction(targetValue);

        base[tag] = targetIsPlainObject
          ? deepMerge({}, targetValue as SanitizerConfig)
          : cloneTagConfig(sourceValue);

        continue;
      }

      if (isObject(sourceValue) && isObject(targetValue)) {
        base[tag] = deepMerge({}, targetValue as SanitizerConfig, sourceValue as SanitizerConfig);

        continue;
      }

      base[tag] = cloneTagConfig(sourceValue);
    }
  });

  return base;
};

const applyAttributeOverrides = (html: string, rules: SanitizerConfig): string => {
  if (typeof document === 'undefined' || !html || html.indexOf('<') === -1) {
    return html;
  }

  const entries = Object.entries(rules).filter(([, value]) => isFunction(value));

  if (entries.length === 0) {
    return html;
  }

  // A <div>, as the cleaner parsed it: a <template> parses a leading <col> in
  // column-group mode and drops every later tag with its text.
  const root = parseUntrustedHtml(html);

  entries.forEach(([tag, rule]) => {
    const elements = root.querySelectorAll(tag);

    elements.forEach((element) => {
      const ruleResult = (rule as (el: Element) => SanitizerRule)(element);

      if (isBoolean(ruleResult) || isFunction(ruleResult) || ruleResult == null) {
        return;
      }

      for (const [attr, attrRule] of Object.entries(ruleResult)) {
        if (attrRule === false) {
          element.removeAttribute(attr);

          continue;
        }

        if (attrRule === true) {
          continue;
        }

        // A forced value is written after every check, so it gets the same one.
        if (isString(attrRule) && !isScriptCarryingAttribute(attr, attrRule)) {
          element.setAttribute(attr, attrRule);
        }
      }
    });
  });

  return root.innerHTML;
};
