import { everyFits } from '../held-values';

export const SCHEMA_PROFILE_KEYWORDS: readonly string[] = [
  'type', 'enum', 'const', 'properties', 'required', 'additionalProperties', 'patternProperties',
  'items', 'oneOf', 'anyOf', 'allOf', 'if', 'then', 'minimum', 'maximum', 'exclusiveMinimum',
  'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern', 'deprecated', 'description',
  'default', 'examples',
];

export interface SchemaProblem {
  path: string;
  message: string;
}

type Schema = Readonly<Record<string, unknown>>;

const TYPES = ['string', 'number', 'integer', 'boolean', 'null', 'object', 'array'];
const SUBSCHEMA_MAPS = ['properties', 'patternProperties'];
const SUBSCHEMA_LISTS = ['oneOf', 'anyOf', 'allOf'];
const SUBSCHEMA_ONE = ['items', 'additionalProperties', 'if', 'then'];

const isArray = (value: unknown): value is unknown[] => Array.isArray(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

const pointer = (base: string, key: string | number): string =>
  `${base}/${String(key).replace(/~/g, '~0').replace(/\//g, '~1')}`;

const isJson = (value: unknown): boolean => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value);
  }

  if (isArray(value)) {
    const items: unknown[] = value;

    return [...items].every(isJson);
  }

  return isRecord(value) && Object.values(value).every(isJson);
};

const sameJson = (a: unknown, b: unknown): boolean => {
  if (a === b) {
    return true;
  }

  if (isArray(a) && isArray(b)) {
    const items: unknown[] = a;

    return items.length === b.length && items.every((item, index) => sameJson(item, b[index]));
  }

  if (!isRecord(a) || !isRecord(b)) {
    return false;
  }

  const keys = Object.keys(a);

  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && sameJson(a[key], b[key]));
};

const MAX_PATTERNS = 500;
const patterns = new Map<string, RegExp>();

/** Compiled once: a big batch checks one schema thousands of times. */
const patternOf = (source: string): RegExp => {
  const pattern = patterns.get(source) ?? new RegExp(source, 'u');

  // A host may keep making new schemas.
  if (patterns.size >= MAX_PATTERNS) {
    patterns.clear();
  }
  patterns.set(source, pattern);

  return pattern;
};

export const validPattern = (value: unknown): boolean => {
  if (typeof value !== 'string') {
    return false;
  }

  try {
    patternOf(value);

    return true;
  } catch {
    return false;
  }
};

const schemaMapError = (keyword: string, value: unknown, path: string): string | undefined => {
  const invalid = `invalid schema keyword at ${path}`;

  if (!isRecord(value)) {
    return invalid;
  }

  for (const [name, sub] of Object.entries(value)) {
    if (keyword === 'patternProperties' && !validPattern(name)) {
      return invalid;
    }

    const error = schemaError(sub, pointer(path, name));

    if (error !== undefined) {
      return error;
    }
  }

  return undefined;
};

const schemaListError = (value: unknown, path: string): string | undefined => {
  if (!isArray(value) || value.length === 0) {
    return `invalid schema keyword at ${path}`;
  }

  for (const [index, sub] of value.entries()) {
    const error = schemaError(sub, pointer(path, index));

    if (error !== undefined) {
      return error;
    }
  }

  return undefined;
};

const schemaKeywordError = (keyword: string, value: unknown, path: string): string | undefined => {
  const invalid = `invalid schema keyword at ${path}`;

  if (SUBSCHEMA_MAPS.includes(keyword)) {
    return schemaMapError(keyword, value, path);
  }

  if (SUBSCHEMA_LISTS.includes(keyword)) {
    return schemaListError(value, path);
  }

  if (SUBSCHEMA_ONE.includes(keyword)) {
    return keyword === 'additionalProperties' && typeof value === 'boolean' ? undefined : schemaError(value, path);
  }

  switch (keyword) {
    case 'type': {
      const types = isArray(value) ? [...value] : [value];

      if (types.length === 0 || new Set(types).size !== types.length ||
        !types.every(name => typeof name === 'string' && TYPES.includes(name))) {
        return invalid;
      }
      break;
    }
    case 'required': {
      if (!isArray(value)) {
        return invalid;
      }

      const names = [...value];

      if (!names.every(name => typeof name === 'string') || new Set(names).size !== names.length) {
        return invalid;
      }
      break;
    }
    case 'enum':
    case 'examples':
      if (!isArray(value) || !isJson(value)) {
        return invalid;
      }
      break;
    case 'const':
    case 'default':
      if (!isJson(value)) {
        return invalid;
      }
      break;
    case 'minimum':
    case 'maximum':
    case 'exclusiveMinimum':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return invalid;
      }
      break;
    case 'minLength':
    case 'maxLength':
    case 'minItems':
    case 'maxItems':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        return invalid;
      }
      break;
    case 'pattern':
      if (!validPattern(value)) {
        return invalid;
      }
      break;
    case 'description':
      if (typeof value !== 'string') {
        return invalid;
      }
      break;
    case 'deprecated':
      if (typeof value !== 'boolean') {
        return invalid;
      }
      break;
  }

  return undefined;
};

const schemaError = (schema: unknown, path = ''): string | undefined => {
  if (!isRecord(schema)) {
    return `expected a schema object at ${path || '/'}`;
  }

  for (const [keyword, value] of Object.entries(schema)) {
    const error = schemaKeywordError(keyword, value, pointer(path, keyword));

    if (error !== undefined) {
      return error;
    }
  }

  return undefined;
};

const typeOf = (value: unknown): string => {
  if (value === null) {
    return 'null';
  }

  if (Array.isArray(value)) {
    return 'array';
  }

  if (typeof value === 'number') {
    return Number.isInteger(value) ? 'integer' : 'number';
  }

  return typeof value;
};

const checkNumber = (schema: Schema, value: number, path: string, out: SchemaProblem[]): void => {
  if (typeof schema.minimum === 'number' && value < schema.minimum) {
    out.push({ path, message: `must be >= ${schema.minimum}` });
  }

  if (typeof schema.maximum === 'number' && value > schema.maximum) {
    out.push({ path, message: `must be <= ${schema.maximum}` });
  }

  if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) {
    out.push({ path, message: `must be > ${schema.exclusiveMinimum}` });
  }
};

// JSON Schema counts code points, not UTF-16 units. Not [...value]: one string per character
// runs a multi-MiB upload past the engines' memory budgets.
const codePoints = (value: string): number => {
  const pairs = value.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0;

  return value.length - pairs;
};

const checkString = (schema: Schema, value: string, path: string, out: SchemaProblem[]): void => {
  const counted = typeof schema.minLength === 'number' || typeof schema.maxLength === 'number';
  const length = counted ? codePoints(value) : 0;

  if (typeof schema.minLength === 'number' && length < schema.minLength) {
    out.push({ path, message: `must have at least ${schema.minLength} characters` });
  }

  if (typeof schema.maxLength === 'number' && length > schema.maxLength) {
    out.push({ path, message: `must have at most ${schema.maxLength} characters` });
  }

  if (typeof schema.pattern === 'string' && !patternOf(schema.pattern).test(value)) {
    out.push({ path, message: `must match ${schema.pattern}` });
  }
};

const checkArray = (schema: Schema, value: unknown[], path: string, out: SchemaProblem[]): void => {
  if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
    out.push({ path, message: `must have at least ${schema.minItems} items` });
  }

  if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
    out.push({ path, message: `must have at most ${schema.maxItems} items` });
  }

  const items = isRecord(schema.items) ? schema.items : {};

  value.forEach((item, index) => check(items, item, pointer(path, index), out));
};

const checkObject = (schema: Schema, value: Record<string, unknown>, path: string, out: SchemaProblem[]): void => {
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const keyPatterns = isRecord(schema.patternProperties) ? Object.entries(schema.patternProperties) : [];

  const required = isArray(schema.required) ? schema.required : [];

  for (const key of required) {
    if (typeof key === 'string' && !Object.prototype.hasOwnProperty.call(value, key)) {
      out.push({ path, message: `missing required field "${key}"` });
    }
  }

  for (const [key, item] of Object.entries(value)) {
    const at = pointer(path, key);
    const declared = Object.prototype.hasOwnProperty.call(properties, key);
    const sub = declared ? properties[key] : undefined;
    const matched = keyPatterns.filter(([pattern]) => patternOf(pattern).test(key));

    if (isRecord(sub)) {
      check(sub, item, at, out);
    }

    matched.forEach(([, patternSchema]) => {
      if (isRecord(patternSchema)) {
        check(patternSchema, item, at, out);
      }
    });

    if (declared || matched.length > 0) {
      continue;
    }

    if (schema.additionalProperties === false) {
      const accepted = Object.keys(properties);

      out.push({
        path: at,
        message: `unknown field "${key}"; ${accepted.length > 0 ? `accepted fields: ${accepted.join(', ')}` : 'this object takes no fields'}`,
      });
    } else {
      const additional = isRecord(schema.additionalProperties) ? schema.additionalProperties : {};

      check(additional, item, at, out);
    }
  }
};

const passes = (schema: Schema, value: unknown): boolean => {
  const problems: SchemaProblem[] = [];

  check(schema, value, '', problems);

  return problems.length === 0;
};

// Report the branches the value came close to, so the caller learns what to change.
const noBranchMatches = (candidates: Schema[], value: unknown, path: string): SchemaProblem[] => {
  const results = candidates.map(branch => {
    const problems: SchemaProblem[] = [];

    check(branch, value, path, problems);

    return problems;
  });
  const wrongType = ([only, ...rest]: SchemaProblem[]): boolean =>
    only !== undefined && rest.length === 0 && only.path === path && only.message.startsWith('expected ');
  const close = results.filter(problems => problems.length > 0 && !wrongType(problems));

  if (close.length === 0) {
    const types = [...new Set(candidates.flatMap(branch => (isArray(branch.type) ? branch.type : [branch.type])))]
      .filter((name): name is string => typeof name === 'string');

    return [{ path, message: types.length === 0 ? 'matches none of the allowed shapes' : `expected ${types.join(' or ')}, got ${typeOf(value)}` }];
  }

  if (close.length === 1) {
    return close[0];
  }

  const hints = close.slice(0, 4).map(([first]) => (first.path === path ? first.message : `${first.path.slice(path.length)}: ${first.message}`));

  return [{ path, message: `matches none of the allowed shapes: ${hints.join(', or ')}` }];
};

const check = (schema: Schema, value: unknown, path: string, out: SchemaProblem[]): void => {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    out.push({ path, message: 'must be a finite number' });

    return;
  }

  if (Object.prototype.hasOwnProperty.call(schema, 'type')) {
    const types: unknown[] = isArray(schema.type) ? schema.type : [schema.type];
    const actual = typeOf(value);

    if (!types.some(name => actual === name || (name === 'number' && actual === 'integer'))) {
      out.push({ path, message: `expected ${types.join(' or ')}, got ${actual}` });

      return;
    }
  }

  if (isArray(schema.enum) && !schema.enum.some((choice: unknown) => sameJson(choice, value))) {
    out.push({ path, message: 'must be one of the allowed values' });
  }

  if (Object.prototype.hasOwnProperty.call(schema, 'const') && !sameJson(schema.const, value)) {
    out.push({ path, message: 'must equal the constant value' });
  }

  if (typeof value === 'number') {
    checkNumber(schema, value, path, out);
  } else if (typeof value === 'string') {
    checkString(schema, value, path, out);
  } else if (isArray(value)) {
    checkArray(schema, value, path, out);
  } else if (isRecord(value)) {
    checkObject(schema, value, path, out);
  }

  const branches = (keyword: string): Schema[] => {
    const entries: unknown[] = isArray(schema[keyword]) ? schema[keyword] : [];

    return entries.filter(isRecord);
  };

  if (isArray(schema.oneOf)) {
    const matching = branches('oneOf').filter(branch => passes(branch, value)).length;

    if (matching > 1) {
      out.push({ path, message: 'matches more than one allowed shape' });
    } else if (matching === 0) {
      out.push(...noBranchMatches(branches('oneOf'), value, path));
    }
  }

  if (isArray(schema.anyOf) && !branches('anyOf').some(branch => passes(branch, value))) {
    out.push(...noBranchMatches(branches('anyOf'), value, path));
  }

  branches('allOf').forEach(branch => check(branch, value, path, out));

  if (isRecord(schema.if) && isRecord(schema.then) && passes(schema.if, value)) {
    check(schema.then, value, path, out);
  }
};

type Fits = (value: unknown) => boolean;

const own = (value: Record<string, unknown>, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key);

/** What typeOf may give for a value of these types. */
const typeNames = (types: readonly unknown[]): ReadonlySet<unknown> => new Set(types.includes('number') ? [...types, 'integer'] : types);

// Loops, not callbacks, from here on: a large table or database checks tens of thousands of values in one command.
const fitsArray = (schema: Schema): (value: unknown[]) => boolean => {
  const { minItems, maxItems } = schema;
  const item = fitsOf(isRecord(schema.items) ? schema.items : {});

  return (value) => {
    if ((typeof minItems === 'number' && value.length < minItems) || (typeof maxItems === 'number' && value.length > maxItems)) {
      return false;
    }

    return everyFits(value, item);
  };
};

const fitsObject = (schema: Schema): (value: Record<string, unknown>) => boolean => {
  const required = (isArray(schema.required) ? schema.required : []).filter((key): key is string => typeof key === 'string');
  const properties = new Map(Object.entries(isRecord(schema.properties) ? schema.properties : {})
    .map(([key, sub]): [string, Fits] => [key, isRecord(sub) ? fitsOf(sub) : () => true]));
  const keyPatterns = Object.entries(isRecord(schema.patternProperties) ? schema.patternProperties : {})
    .map(([source, sub]): [RegExp, Fits] => [patternOf(source), isRecord(sub) ? fitsOf(sub) : () => true]);
  const { additionalProperties } = schema;
  const additional: Fits = additionalProperties === false ? () => false : fitsOf(isRecord(additionalProperties) ? additionalProperties : {});

  // Apart, since a closure in the loop below costs every key a scope of its own.
  const fitsPatterns = (key: string, item: unknown): boolean => {
    const matched = keyPatterns.filter(([pattern]) => pattern.test(key));
    const rule = properties.get(key) ?? (matched.length === 0 ? additional : undefined);

    return (rule === undefined || rule(item)) && matched.every(([, fits]) => fits(item));
  };
  const fitsKey = keyPatterns.length > 0 ? fitsPatterns : (key: string, item: unknown): boolean => (properties.get(key) ?? additional)(item);

  return (value) => {
    for (const key of required) {
      if (!own(value, key)) {
        return false;
      }
    }
    for (const key of Object.keys(value)) {
      if (!fitsKey(key, value[key])) {
        return false;
      }
    }

    return true;
  };
};

const fitsBranches = (schema: Schema): Fits[] => {
  const branches = (keyword: string): Fits[] => {
    const entries: unknown[] = isArray(schema[keyword]) ? schema[keyword] : [];

    return entries.filter(isRecord).map(fitsOf);
  };
  const [one, any, all] = [branches('oneOf'), branches('anyOf'), branches('allOf')];
  const when = isRecord(schema.if) && isRecord(schema.then) ? { test: fitsOf(schema.if), then: fitsOf(schema.then) } : undefined;

  return [
    ...(isArray(schema.oneOf) ? [(value: unknown): boolean => one.filter(fits => fits(value)).length === 1] : []),
    ...(isArray(schema.anyOf) ? [(value: unknown): boolean => any.some(fits => fits(value))] : []),
    ...all,
    ...(when === undefined ? [] : [(value: unknown): boolean => !when.test(value) || when.then(value)]),
  ];
};

/** Whether `check` finds nothing, with the schema read once and no path or message built. A rule added to one goes in both. */
const fitsOf = (schema: Schema): Fits => {
  const names = own(schema, 'type') ? typeNames(isArray(schema.type) ? schema.type : [schema.type]) : undefined;
  const choices: unknown[] | undefined = isArray(schema.enum) ? schema.enum : undefined;
  const fixed = own(schema, 'const') ? { value: schema.const } : undefined;
  const ofArray = fitsArray.bind(null, schema);
  const ofObject = fitsObject.bind(null, schema);
  const made: { array?: ReturnType<typeof fitsArray>; object?: ReturnType<typeof fitsObject> } = {};
  const branches = fitsBranches(schema);
  const anyNumber = [schema.minimum, schema.maximum, schema.exclusiveMinimum].every(rule => typeof rule !== 'number');
  const anyString = [schema.minLength, schema.maxLength].every(rule => typeof rule !== 'number') && typeof schema.pattern !== 'string';
  const fitsNumber = (value: number): boolean => {
    const problems: SchemaProblem[] = [];

    checkNumber(schema, value, '', problems);

    return Number.isFinite(value) && problems.length === 0;
  };
  const { minLength, maxLength } = schema;
  // A character is one or two units, so most lengths need no counting.
  const surelyFits = (value: string): boolean => typeof schema.pattern !== 'string'
    && (typeof minLength !== 'number' || value.length >= 2 * minLength) && (typeof maxLength !== 'number' || value.length <= maxLength);
  const fitsString = (value: string): boolean => {
    const problems: SchemaProblem[] = [];

    checkString(schema, value, '', problems);

    return problems.length === 0;
  };
  const parts = (value: unknown): boolean => (isArray(value)
    ? (made.array ??= ofArray())(value)
    : !isRecord(value) || (made.object ??= ofObject())(value));

  return (value) => {
    if (names !== undefined && !names.has(typeOf(value))) {
      return false;
    }
    if (typeof value === 'number' && !(anyNumber && Number.isFinite(value)) && !fitsNumber(value)) {
      return false;
    }
    if (typeof value === 'string' && !anyString && !surelyFits(value) && !fitsString(value)) {
      return false;
    }
    if (choices !== undefined && !choices.some(choice => sameJson(choice, value))) {
      return false;
    }
    if ((fixed !== undefined && !sameJson(fixed.value, value)) || (typeof value === 'object' && !parts(value))) {
      return false;
    }

    // Most schemas have none, and a loop over nothing still costs an iterator.
    if (branches.length === 0) {
      return true;
    }
    for (const fits of branches) {
      if (!fits(value)) {
        return false;
      }
    }

    return true;
  };
};

const checkValue = (schema: Schema, value: unknown, error: string | undefined): SchemaProblem[] => {
  if (error !== undefined) {
    return [{ path: '', message: error }];
  }

  const out: SchemaProblem[] = [];

  check(schema, value, '', out);

  return out;
};

// Checks every branch of the schema before matching; unused invalid branches must also fail.
export const validateAgainst = (schema: Schema, value: unknown): SchemaProblem[] => checkValue(schema, value, schemaError(schema));

const readSchema = (schema: Schema): { error?: string; fits?: Fits } => {
  const error = schemaError(schema);

  return error === undefined ? { fits: fitsOf(schema) } : { error };
};

type Validate = (schema: Schema, value: unknown) => SchemaProblem[];

/** A validateAgainst that reads each schema once: use one for as long as no schema can change. */
export const fixedValidator = (): Validate => {
  const read = new WeakMap<Schema, ReturnType<typeof readSchema>>();

  return (schema, value) => {
    const checked = read.get(schema) ?? readSchema(schema);

    read.set(schema, checked);

    // The full check runs only for a value that does not fit: it names what is wrong.
    return checked.fits?.(value) === true ? [] : checkValue(schema, value, checked.error);
  };
};

/** validateAgainst for a schema that never changes, such as a contract's: it reads the schema itself once. */
export const validateAgainstFixed: Validate = fixedValidator();

const findUnknown = (schema: unknown, path: string): string[] => {
  if (!isRecord(schema)) {
    return [];
  }

  return Object.entries(schema).flatMap(([keyword, value]) => {
    const at = pointer(path, keyword);

    if (!SCHEMA_PROFILE_KEYWORDS.includes(keyword)) {
      return [at];
    }

    if (SUBSCHEMA_MAPS.includes(keyword) && isRecord(value)) {
      return Object.entries(value).flatMap(([name, sub]) => findUnknown(sub, pointer(at, name)));
    }

    if (SUBSCHEMA_LISTS.includes(keyword) && isArray(value)) {
      const branches: unknown[] = value;

      return branches.flatMap((sub, index) => findUnknown(sub, pointer(at, index)));
    }

    return SUBSCHEMA_ONE.includes(keyword) ? findUnknown(value, at) : [];
  });
};

export const unknownKeywords = (schema: unknown): string[] => findUnknown(schema, '');
