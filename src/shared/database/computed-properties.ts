import { compileFormula, evaluateFormula, formulaDateToStored, formulaValueToText, passBudget } from './formula';
import type { CompileResult, EvaluationBudget, FormulaErrorCode, FormulaErrorParams, FormulaType, FormulaValue } from './formula';
import { propertyFormulaValue } from './formula/properties';
import type { TextContext } from './formula/values';
import { isDate, isRef } from './formula/types';
import { MIXED_FORMULA, NUMBER_LIST_ROLLUP, PAGE_LIST_ROLLUP, readPropertyValue } from './value-helpers';
import { relationIdsOf } from './relation-values';
import { computeRollup, isNumberList, isPageList, rollupHasFormat, rollupResultType } from './rollup';
import { deepEqual } from '../deep-equal';
import type { DatabaseRow, NumberDisplay, PropertyDefinition, PropertyValue } from './types';

/** A database in this document, as another database reads it. */
export interface DatabaseSource {
  schema: PropertyDefinition[];
  /** Rows with their own computed values already filled in. */
  rows: DatabaseRow[];
  /** The property a computed property of that database shows as. */
  valueProperty?: (property: PropertyDefinition) => PropertyDefinition;
}

export interface ComputeContext {
  /** This database's block id: a relation to it is a self-relation. */
  databaseId: string;
  now: Date;
  timeZone?: string;
  /** Another database block in this document, or undefined when there is none. */
  resolveDatabase?: (databaseId: string) => DatabaseSource | undefined;
  /** The host's people directory: a person turned into text prints its name, as the CSV export does. */
  people?: ReadonlyArray<{ id: string; name: string }>;
}

/** Why a formula shows no value. Text comes from i18n where it is shown. */
export type FormulaProblem =
  | { kind: 'error'; code: FormulaErrorCode; params: FormulaErrorParams }
  | { kind: 'limit' };

/** H-err: "Formulas can only reference other formulas 15 layers deep". */
const MAX_FORMULA_DEPTH = 15;

const COMPUTED: ReadonlySet<string> = new Set(['formula', 'rollup', 'relation']);

const CLOCK = /\b(?:now|today)\s*\(/;

const failure = (code: 'circularReference' | 'tooDeep', name: string): CompileResult => ({
  ok: false,
  error: {
    code,
    params: { name },
    message: code === 'tooDeep' ? 'Formulas can reference other formulas only 15 levels deep' : `"${name}" refers back to itself`,
    start: 0,
    end: 0,
  },
});

/** The property type that holds a formula result of this type. */
const shapeOfFormula = (type: FormulaType, property: PropertyDefinition): PropertyDefinition => {
  const base = { id: property.id, name: property.name, position: property.position };
  const element = type.kind === 'list' ? type.of : type;

  if (type.kind === 'number') return { ...base, type: 'number', ...(property.number !== undefined ? { number: property.number } : {}) };
  if (type.kind === 'boolean') return { ...base, type: 'checkbox' };
  if (type.kind === 'date') return { ...base, type: 'date', ...(property.date !== undefined ? { date: property.date } : {}) };
  if (element.kind === 'person') return { ...base, type: 'person' };
  if (element.kind === 'page') {
    return { ...base, type: 'relation', ...(element.databaseId !== undefined ? { relation: { targetDatabaseId: element.databaseId } } : {}) };
  }

  // Branches of different types: shown as text, but its numbers sort as numbers (research/35 §17).
  if (type.kind === 'any') return Object.assign({ ...base, type: 'text' as const }, { [MIXED_FORMULA]: true });

  return { ...base, type: 'text' };
};

/** A formula result in the stored shape of the property type that shows it. */
const storeFormulaValue = (value: FormulaValue, shape: PropertyDefinition, context: TextContext): PropertyValue => {
  if (shape.type === 'number') return typeof value === 'number' ? value : null;
  if (shape.type === 'checkbox') return value === true;
  if (shape.type === 'date') return isDate(value) ? formulaDateToStored(value, context.timeZone) : null;
  if (shape.type === 'person' || shape.type === 'relation') {
    const items = Array.isArray(value) ? value : [value];

    return items.filter(isRef).map((ref) => ({ id: ref.id }));
  }

  return formulaValueToText(value, context);
};

/** A Count or Percent rollup's display: its own Show as settings over the result's format. */
const withoutFormat = (own: NumberDisplay | undefined, shape: NumberDisplay | undefined): NumberDisplay | undefined => {
  const { format: _format, decimals: _decimals, ...rest } = own ?? {};
  const number = { ...rest, ...shape };

  return Object.keys(number).length === 0 ? undefined : number;
};

const signatureOf = (schema: PropertyDefinition[]): string =>
  JSON.stringify(schema.map((p) => [p.id, p.name, p.type, p.formula, p.relation, p.rollup]));

/** `filled` holds the fields of `row` and its computed values. Lists and records count as the same only when they are the same objects. */
const sameFields = ({ computed: _computed, ...filled }: DatabaseRow, row: DatabaseRow): boolean => {
  const own = Object.entries(filled);

  return own.length === Object.keys(row).length && own.every(([key, value]) => Reflect.get(row, key) === value);
};

type IndexedSource = { source: DatabaseSource; byId: Map<string, DatabaseRow> };

/** Of two rows with one id, the first counts. */
const indexSource = (source: DatabaseSource): IndexedSource => {
  const byId = new Map<string, DatabaseRow>();

  source.rows.forEach((row) => {
    const { id } = row;

    if (!byId.has(id)) byId.set(id, row);
  });

  return { source, byId };
};

/**
 * Formula, rollup and relation values, worked out from the row blocks on
 * every sync. Nothing here is written to a row: the values live in
 * `row.computed`, which `readPropertyValue` prefers. A row whose inputs did
 * not change keeps its computed record, so its formulas are not run again.
 */
export class ComputedProperties {
  private schema: PropertyDefinition[] = [];
  private ctx: ComputeContext;
  private readonly compiled = new Map<string, CompileResult>();
  /** Per row: the inputs signature and the computed record it gave. */
  private readonly memo = new Map<string, { key: string; clock: string; computed: Record<string, PropertyValue>; limited: string[]; row: DatabaseRow }>();
  /** The last apply: its input rows by id, its output, and what else its answers came from. */
  private last: { input: Map<string, DatabaseRow>; output: Map<string, DatabaseRow>; shared: string; ownOnly: boolean } | null = null;
  /** Per apply: values worked out so far, and the ones being worked out (cycle guard). */
  private values = new Map<string, PropertyValue>();
  private raw = new Map<string, FormulaValue>();
  /** `rowId\0propertyId` of formulas that hit a cap of formula/limits.ts, or read one that did. */
  private limits = new Set<string>();
  /** Per apply: the formula work all rows may spend together. */
  private pass: EvaluationBudget = passBudget();
  private readonly busy = new Set<string>();
  private rows = new Map<string, DatabaseRow>();
  private reverse = new Map<string, Map<string, string[]>>();
  /** Only while `apply` runs: each database read once, its rows by id. Later reads must see live rows. */
  private sources: Map<string, IndexedSource | undefined> | null = null;

  private readonly person = (id: string): { name: string } | undefined => this.ctx.people?.find((p) => p.id === id);

  constructor(databaseId: string) {
    this.ctx = { databaseId, now: new Date(0) };
  }

  /**
   * Rows with `computed` filled. The schema has no computed property: rows come back as they are.
   * A row whose inputs did not change comes back as the same object, so a view can tell what to draw again.
   */
  apply(schema: PropertyDefinition[], rows: DatabaseRow[], ctx: ComputeContext): DatabaseRow[] {
    this.schema = schema;
    // The memo key has no people: a new directory (it loads late) recomputes every row.
    if (ctx.people !== this.ctx.people) {
      this.memo.clear();
      this.last = null;
    }
    this.ctx = ctx;
    const computedProps = schema.filter((p) => COMPUTED.has(p.type));

    if (computedProps.length === 0) {
      this.memo.clear();
      this.last = null;

      return rows;
    }
    this.values = new Map();
    this.raw = new Map();
    this.limits = new Set();
    this.pass = passBudget();
    this.rows = new Map(rows.map((r) => [r.id, r]));
    this.reverse = this.buildReverse(schema, rows);
    this.sources = new Map();
    try {
      return this.computeRows(schema, computedProps, rows, ctx);
    } finally {
      this.sources = null;
    }
  }

  private computeRows(schema: PropertyDefinition[], computedProps: PropertyDefinition[], rows: DatabaseRow[], ctx: ComputeContext): DatabaseRow[] {
    const schemaKey = signatureOf(schema);
    const clock = computedProps.some((p) => p.type === 'formula' && CLOCK.test(p.formula?.expression ?? '')) ? String(ctx.now.getTime()) : '';
    const external = JSON.stringify(computedProps
      .filter((p) => p.type !== 'formula')
      .map((p) => this.externalSignature(p)));

    const drawn = JSON.stringify([schemaKey, external]);
    const shared = `${clock} ${drawn}`;
    const ownOnly = computedProps.every((p) => p.type !== 'relation' || p.relation === undefined || p.relation.targetDatabaseId === ctx.databaseId);
    // Another database can change with no change here, so its rows are always compared.
    const stale = this.last?.shared === shared && this.last.ownOnly && ownOnly ? this.staleRows(this.last.input, computedProps) : null;
    const output = new Map<string, DatabaseRow>();

    for (const row of rows) {
      const known = stale === null || stale.has(row.id) ? undefined : this.last?.output.get(row.id);

      if (known !== undefined) this.keepLimits(row.id);
      output.set(row.id, known ?? this.computeRow(row, drawn, clock, computedProps));
    }
    this.last = { input: this.rows, output, shared, ownOnly };

    return rows.map((row) => output.get(row.id) ?? row);
  }

  private keepLimits(rowId: string): void {
    this.memo.get(rowId)?.limited.forEach((id) => this.limits.add(`${rowId}\u0000${id}`));
  }

  private computeRow(row: DatabaseRow, drawn: string, clock: string, computedProps: PropertyDefinition[]): DatabaseRow {
    const key = JSON.stringify([drawn, row.properties, row.meta ?? null, this.relatedSignature(row, computedProps)]);
    const hit = this.memo.get(row.id);

    if (hit !== undefined && hit.key === key && hit.clock === clock) {
      this.keepLimits(row.id);
      if (sameFields(hit.row, row)) return hit.row;
      hit.row = { ...row, computed: hit.computed };

      return hit.row;
    }
    const computed = Object.fromEntries(computedProps.map((p) => [p.id, this.valueFor(row.id, p)]));
    const limited = computedProps.filter((p) => this.limited(row.id, p.id)).map((p) => p.id);
    // Only the clock moved and every value stayed: the views need not draw the row again.
    const shown = hit?.key === key && sameFields(hit.row, row) && deepEqual([hit.limited, hit.computed], [limited, computed]) ? hit.row : { ...row, computed };

    this.memo.set(row.id, { key, clock, computed, limited, row: shown });

    return shown;
  }

  /** The rows that differ from the last apply, and every row that reads one of them through a relation. */
  private staleRows(before: ReadonlyMap<string, DatabaseRow>, computedProps: PropertyDefinition[]): Set<string> {
    const changed = new Set([
      ...[...this.rows].filter(([id, row]) => before.get(id) !== row).map(([id]) => id),
      ...[...before.keys()].filter((id) => !this.rows.has(id)),
    ]);

    if (changed.size === 0) return changed;
    const relations = computedProps.filter((p) => p.type === 'relation').map((p) => p.id);
    const pointsAt = (row: DatabaseRow | undefined): string[] => (row === undefined ? [] : relations.flatMap((id) => relationIdsOf(row.properties[id])));

    // A one-way relation shows on both ends: the rows a changed row points at, or did, read it too.
    return new Set([
      ...changed,
      ...[...changed].flatMap((id) => [...pointsAt(before.get(id)), ...pointsAt(this.rows.get(id))]),
      ...[...this.rows.values()].filter((row) => pointsAt(row).some((id) => changed.has(id))).map((row) => row.id),
    ]);
  }

  /**
   * The formula hit a cap of formula/limits.ts on this row, or read one that
   * did. Its value is null: show it as unavailable, never as a value.
   */
  limited(rowId: string, propertyId: string): boolean {
    return this.limits.has(`${rowId}\u0000${propertyId}`);
  }

  /** Why a formula cell has no value: a compile error or a limit. A blank formula has none. */
  problem(rowId: string, property: PropertyDefinition): FormulaProblem | undefined {
    if (property.type !== 'formula' || (property.formula?.expression ?? '').trim() === '') return undefined;
    const compiled = this.compile(property, this.schema);

    if (!compiled.ok) return { kind: 'error', code: compiled.error.code, params: compiled.error.params };

    return this.limited(rowId, property.id) ? { kind: 'limit' } : undefined;
  }

  /**
   * The property a computed one displays, filters, sorts, groups and
   * calculates as: its result type. Any other property is itself.
   */
  valueProperty(property: PropertyDefinition): PropertyDefinition {
    if (property.type === 'formula') {
      const compiled = this.compile(property, this.schema);

      return compiled.ok ? shapeOfFormula(compiled.resultType, property) : { ...property, type: 'text' };
    }
    if (property.type === 'rollup') {
      const target = this.rollupTarget(property);
      const settings = property.rollup;

      if (target === undefined || settings === undefined || target.type === 'rollup') return { ...property, type: 'text' };
      const shape = rollupResultType(settings.function, target);

      // A Show original or Show unique of a Number marks itself by carrying `number` (notion-spec-2 §13, §14.5); other lists drop any left behind.
      if (isNumberList(settings.function, target)) return Object.assign({ ...property, ...shape, number: property.number ?? {} }, { [NUMBER_LIST_ROLLUP]: true });
      if (shape.type !== 'number') {
        const { number: _stale, ...rest } = property;
        const via = isPageList(settings.function, target) ? this.schema.find((p) => p.id === settings.relationPropertyId)?.relation : undefined;

        const shown = { ...rest, ...shape, config: shape.config ?? property.config, ...(via !== undefined ? { relation: via } : {}) };

        return isPageList(settings.function, target) ? Object.assign(shown, { [PAGE_LIST_ROLLUP]: true }) : shown;
      }
      const number = rollupHasFormat(settings.function) ? property.number ?? shape.number : withoutFormat(property.number, shape.number);
      const { number: _own, ...rest } = property;

      return { ...rest, ...shape, ...(number !== undefined ? { number } : {}), config: shape.config ?? property.config };
    }

    return property;
  }

  /** Compiles a formula property against a schema, refusing cycles and chains deeper than 15. */
  compile(property: PropertyDefinition, schema: PropertyDefinition[], stack: string[] = []): CompileResult {
    const expression = property.formula?.expression ?? '';

    if (stack.includes(property.id)) return failure('circularReference', property.name);
    if (stack.length > MAX_FORMULA_DEPTH) return failure('tooDeep', property.name);
    const key = `${property.id}\u0000${expression}\u0000${signatureOf(schema)}\u0000${stack.length}`;
    const cached = stack.length === 0 ? this.compiled.get(key) : undefined;

    if (cached !== undefined) return cached;
    const inner = [...stack, property.id];
    const result = compileFormula(expression, schema, {
      related: (databaseId) => this.source(databaseId)?.schema,
      typeOf: (ref) => this.formulaTypeOf(ref, schema, inner),
    });

    if (stack.length === 0) this.compiled.set(key, result);

    return result;
  }

  private formulaTypeOf(ref: PropertyDefinition, schema: PropertyDefinition[], stack: string[]): FormulaType | { error: { code: 'circularReference' | 'tooDeep'; params: { name: string }; message: string } } | undefined {
    if (ref.type === 'formula') {
      const result = this.compile(ref, schema, stack);

      if (result.ok) return result.resultType;

      return result.error.code === 'circularReference' || result.error.code === 'tooDeep'
        ? { error: { code: result.error.code, params: { name: ref.name }, message: result.error.message } }
        : undefined;
    }
    if (ref.type === 'rollup') {
      const shown = this.valueProperty(ref);

      return propertyFormulaValueType(shown);
    }

    return undefined;
  }

  private source(databaseId: string): DatabaseSource | undefined {
    return this.sources === null ? this.readSource(databaseId) : this.indexed(databaseId)?.source;
  }

  private indexed(databaseId: string): IndexedSource | undefined {
    if (this.sources?.has(databaseId) === true) return this.sources.get(databaseId);
    const source = this.readSource(databaseId);
    const indexed = source === undefined ? undefined : indexSource(source);

    this.sources?.set(databaseId, indexed);

    return indexed;
  }

  private readSource(databaseId: string): DatabaseSource | undefined {
    if (databaseId === this.ctx.databaseId) {
      return { schema: this.schema, rows: [...this.rows.values()], valueProperty: (p) => this.valueProperty(p) };
    }

    return this.ctx.resolveDatabase?.(databaseId);
  }

  /** The rollup's target; a formula target as its result. */
  private rollupTarget(property: PropertyDefinition): PropertyDefinition | undefined {
    const settings = property.rollup;
    const relation = this.schema.find((p) => p.id === settings?.relationPropertyId);
    const databaseId = relation?.relation?.targetDatabaseId;
    const source = databaseId === undefined ? undefined : this.source(databaseId);
    const target = source?.schema.find((p) => p.id === settings?.targetPropertyId);

    if (target === undefined) return undefined;

    return target.type === 'formula' ? source?.valueProperty?.(target) ?? target : target;
  }

  /** Self-relations without a synced property show both ways: who points at each row. */
  private buildReverse(schema: PropertyDefinition[], rows: DatabaseRow[]): Map<string, Map<string, string[]>> {
    const reverse = new Map<string, Map<string, string[]>>();

    for (const property of schema) {
      const settings = property.relation;

      if (property.type !== 'relation' || settings?.targetDatabaseId !== this.ctx.databaseId || settings.twoWay === true) continue;
      const pointers = new Map<string, string[]>();

      rows.forEach((row) => relationIdsOf(row.properties[property.id]).forEach((id) => {
        const known = pointers.get(id);

        if (known === undefined) pointers.set(id, [row.id]);
        else known.push(row.id);
      }));
      reverse.set(property.id, pointers);
    }

    return reverse;
  }

  /** Related row ids that exist, in stored order, then the rows pointing back on a one-way self-relation. */
  private relatedIds(rowId: string, property: PropertyDefinition): string[] {
    const row = this.rows.get(rowId);
    const databaseId = property.relation?.targetDatabaseId;
    const stored = relationIdsOf(row?.properties[property.id]);
    const back = this.reverse.get(property.id)?.get(rowId) ?? [];
    const ids = [...new Set([...stored, ...back])];

    if (property.relation?.targetDocumentId !== undefined || databaseId === undefined) return ids;
    if (ids.length === 0) return ids;
    const target = this.indexed(databaseId);

    return target === undefined ? ids : ids.filter((id) => target.byId.has(id));
  }

  private relatedSignature(row: DatabaseRow, computedProps: PropertyDefinition[]): unknown {
    return computedProps
      .filter((p) => p.type === 'relation')
      .map((p) => {
        const ids = this.relatedIds(row.id, p);
        const source = p.relation === undefined || ids.length === 0 ? undefined : this.indexed(p.relation.targetDatabaseId);

        return ids.map((id) => {
          const target = source?.byId.get(id);

          return [id, target?.properties ?? null, target?.computed ?? null, target?.icon ?? null];
        });
      });
  }

  /** What a rollup or relation reads outside its own row: the target database's schema. */
  private externalSignature(property: PropertyDefinition): unknown {
    const relation = property.type === 'relation' ? property : this.schema.find((p) => p.id === property.rollup?.relationPropertyId);
    const databaseId = relation?.relation?.targetDatabaseId;

    if (databaseId === undefined || databaseId === this.ctx.databaseId) return null;

    return signatureOf(this.source(databaseId)?.schema ?? []);
  }

  private valueFor(rowId: string, property: PropertyDefinition): PropertyValue {
    const key = `${rowId}\u0000${property.id}`;

    if (this.values.has(key)) return this.values.get(key) ?? null;
    if (this.busy.has(key)) return null;
    this.busy.add(key);
    try {
      const value = this.compute(rowId, property);

      this.values.set(key, value);

      return value;
    } finally {
      this.busy.delete(key);
    }
  }

  private compute(rowId: string, property: PropertyDefinition): PropertyValue {
    if (property.type === 'relation') return this.relatedIds(rowId, property).map((id) => ({ id }));
    if (property.type === 'rollup') return this.rollup(rowId, property);
    const value = this.formulaRaw(rowId, property);

    if (this.limited(rowId, property.id)) return null;

    return value === undefined ? null : storeFormulaValue(value, this.valueProperty(property), { timeZone: this.ctx.timeZone, people: this.person });
  }

  private rollup(rowId: string, property: PropertyDefinition): PropertyValue {
    const settings = property.rollup;
    const relation = this.schema.find((p) => p.id === settings?.relationPropertyId);
    const databaseId = relation?.relation?.targetDatabaseId;
    const indexed = databaseId === undefined ? undefined : this.indexed(databaseId);
    const source = indexed?.source;
    const target = source?.schema.find((p) => p.id === settings?.targetPropertyId);

    // Rollup of a rollup: H-rr says no, "this could create unintended loops".
    if (settings === undefined || relation === undefined || indexed === undefined || source === undefined || target === undefined || target.type === 'rollup') return null;
    const self = databaseId === this.ctx.databaseId;
    const ids = this.relatedIds(rowId, relation);

    // Each page keeps its title, so a text filter or a search on the rollup still reads the names (database-query `pageTitles`).
    if (isPageList(settings.function, target)) {
      return ids.map((id) => {
        const page = indexed.byId.get(id);
        const name = page === undefined ? undefined : readPropertyValue(page, target);

        return { id, title: typeof name === 'string' ? name : '' };
      });
    }
    const values = ids.map((id) => {
      if (self && COMPUTED.has(target.type)) return this.valueFor(id, target);
      const row = indexed.byId.get(id);

      return row === undefined ? undefined : readPropertyValue(row, target);
    });
    const shown = target.type === 'formula' ? source.valueProperty?.(target) ?? target : target;

    return computeRollup(settings.function, values, shown);
  }

  private formulaRaw(rowId: string, property: PropertyDefinition): FormulaValue | undefined {
    const key = `${rowId}\u0000${property.id}`;

    if (this.raw.has(key)) return this.raw.get(key);
    const compiled = this.compile(property, this.schema);
    const row = this.rows.get(rowId);

    if (!compiled.ok || row === undefined) return undefined;
    const tz = this.ctx.timeZone;
    const value = evaluateFormula(compiled.formula, row, {
      now: this.ctx.now,
      timeZone: tz,
      schema: this.schema,
      people: this.person,
      propValue: (ref) => {
        if (ref.type === 'formula') {
          const read = this.busy.has(`${rowId}\u0000${ref.id}`) ? null : this.formulaRawGuarded(rowId, ref);

          if (this.limited(rowId, ref.id)) this.limits.add(key);

          return read;
        }
        if (ref.type === 'rollup' || ref.type === 'relation') return propertyFormulaValue(this.valueProperty(ref), this.valueFor(rowId, ref), tz);

        return undefined;
      },
      related: (databaseId) => this.source(databaseId)?.schema,
      onLimit: () => this.limits.add(key),
      pass: this.pass,
      relatedValue: (databaseId, relatedRowId, ref) => {
        if (databaseId === this.ctx.databaseId && COMPUTED.has(ref.type)) return this.valueFor(relatedRowId, ref);
        const relatedRow = this.indexed(databaseId)?.byId.get(relatedRowId);

        return relatedRow === undefined ? undefined : readPropertyValue(relatedRow, ref);
      },
    });

    this.raw.set(key, value);

    return value;
  }

  private formulaRawGuarded(rowId: string, property: PropertyDefinition): FormulaValue {
    const key = `${rowId}\u0000${property.id}`;

    this.busy.add(key);
    try {
      return this.formulaRaw(rowId, property) ?? null;
    } finally {
      this.busy.delete(key);
    }
  }
}

/** The formula type a computed property's shown value reads as. */
const propertyFormulaValueType = (shown: PropertyDefinition): FormulaType | undefined => {
  const listed: Record<string, FormulaType> = {
    number: { kind: 'number' },
    date: { kind: 'date' },
    checkbox: { kind: 'boolean' },
    text: { kind: 'text' },
    multiSelect: { kind: 'list', of: { kind: 'text' } },
    person: { kind: 'list', of: { kind: 'person' } },
    files: { kind: 'list', of: { kind: 'text' } },
  };

  if (shown.type === 'relation') {
    const databaseId = shown.relation?.targetDatabaseId;

    return { kind: 'list', of: databaseId === undefined ? { kind: 'page' } : { kind: 'page', databaseId } };
  }

  return listed[shown.type];
};
