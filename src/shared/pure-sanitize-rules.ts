import type { SanitizerConfig } from '../../types';

/** Function rules whose answer depends only on the element they get. */
const pureRules = new WeakSet<(element: Element) => unknown>();

/** Marks one of Blok's own function rules. Never a host's: it may read anything. */
export const pureRule = <Rule extends (element: Element) => unknown>(rule: Rule): Rule => {
  pureRules.add(rule);

  return rule;
};

/** An object rule may hold a function per attribute, so it is as pure as what it holds. */
export const isPureRule = (rule: unknown): boolean => {
  if (typeof rule === 'function') {
    return pureRules.has(rule as (element: Element) => unknown);
  }

  return typeof rule !== 'object' || rule === null || Object.values(rule).every(isPureRule);
};

/** Whether the same text always cleans to the same text under these rules. */
export const arePureRules = (rules: SanitizerConfig): boolean => Object.values(rules).every(isPureRule);
