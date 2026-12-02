/**
 * The registry's openers click labels by their English text. In another language the same label
 * has another text, so each English text maps to the locale's texts for every key that has it.
 */

type Dictionary = Record<string, string>;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const PLACEHOLDER = /\{(\w+)\}/g;

/** "No place ({count})" → a pattern that captures count from "No place (1)". */
const templatePattern = (template: string): { pattern: RegExp; names: string[] } => {
  const names = [...template.matchAll(PLACEHOLDER)].map((match) => match[1]);
  const source = template.split(PLACEHOLDER).map((part, i) => (i % 2 === 1 ? '(.+?)' : escapeRegExp(part))).join('');

  return { pattern: new RegExp(`^${source}$`), names };
};

export const localeVariants = (english: Dictionary, locale: Dictionary): ((text: string) => string[]) => {
  const templates = Object.entries(english)
    .filter(([, value]) => /\{\w+\}/.test(value))
    .map(([key, value]) => ({ key, ...templatePattern(value) }));

  return (text) => {
    const found: string[] = [];

    Object.entries(english).forEach(([key, value]) => {
      if (value === text && locale[key] !== undefined) {
        found.push(locale[key]);
      }
    });
    templates.forEach(({ key, pattern, names }) => {
      const match = pattern.exec(text);
      const target = locale[key];

      if (match !== null && target !== undefined) {
        found.push(target.replace(PLACEHOLDER, (whole, name: string) => {
          const index = names.indexOf(name);

          return index === -1 ? whole : match[index + 1];
        }));
      }
    });

    return [...new Set([...found, text])];
  };
};
