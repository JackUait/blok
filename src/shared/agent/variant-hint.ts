import type { JsonSchema, PlannerToolEntry, SchemaValidator } from './types';

export interface VariantMatch {
  tool: string;
  data: Record<string, unknown>;
}

type VariantSource = Pick<PlannerToolEntry, 'name' | 'data' | 'variants'>;

const squash = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

const rulesOf = new WeakMap<JsonSchema, JsonSchema>();

/**
 * A schema's per-field rules without root rules like `required`, which do not apply to partial writes.
 * One object per schema, so a validator that knows a schema by its identity checks it once.
 */
export const fieldRules = (schema: JsonSchema): JsonSchema => {
  const rules = rulesOf.get(schema) ?? Object.fromEntries(Object.entries(schema).filter(([key]) =>
    key === 'properties' || key === 'patternProperties' || key === 'additionalProperties'));

  rulesOf.set(schema, rules);

  return rules;
};

/**
 * Variants whose name, title or a data value matches an unregistered type name ("checklist" is a list style).
 * Variants whose data the schema refuses are left out, so a hint never leads into DATA_REJECTED.
 */
export const matchVariants = (
  name: string,
  entries: Iterable<VariantSource>,
  validate: SchemaValidator
): VariantMatch[] => {
  const wanted = squash(name);
  const found = new Map<string, VariantMatch>();
  const named = (value: unknown): boolean => typeof value === 'string' && wanted !== '' && squash(value) === wanted;

  for (const entry of entries) {
    (entry.variants ?? [])
      .filter(variant => [variant.name, variant.title, ...Object.values(variant.data)].some(named))
      .filter(variant => Object.keys(variant.data).length > 0 && validate(fieldRules(entry.data), variant.data).length === 0)
      .forEach(variant => found.set(JSON.stringify([entry.name, variant.data]), { tool: entry.name, data: variant.data }));
  }

  return [...found.values()];
};

/** The sentence that follows "No block tool X …", or '' when nothing matches. */
export const variantSentence = (name: string, matches: readonly VariantMatch[]): string =>
  matches.length === 0
    ? ''
    : ` "${name}" is a variant: use ${matches.map(match => `type "${match.tool}" with data ${JSON.stringify(match.data)}`).join(', or ')}.`;

/**
 * " Did you mean …?" for a name that is a tool's menu title without its number
 * ("heading" for "Heading 1", "columns" for "2 columns"), or '' when none is.
 */
export const titleSentence = (name: string, entries: Iterable<VariantSource & { title?: string }>): string => {
  const wanted = squash(name);
  const found: string[] = [];

  for (const entry of entries) {
    const title = [entry.title, ...(entry.variants ?? []).map(variant => variant.title)]
      .find(candidate => candidate !== undefined && wanted !== '' && squash(candidate).replace(/[0-9]/g, '') === wanted);

    if (title !== undefined) {
      found.push(`"${entry.name}" (${title})`);
    }
  }

  return found.length === 0 ? '' : ` Did you mean ${found.join(', or ')}?`;
};
