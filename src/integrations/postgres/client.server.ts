// Plain-Postgres replacement for the old Supabase service-role client. Exposes the same
// `.from(table).select/update/insert/upsert().eq()...` chain shape the business-logic files
// (actions.server.ts, publish.server.ts, sweep.server.ts, channel-checks.server.ts, db.server.ts)
// already call, so the atomic claim, idempotency and retry logic in those files is untouched —
// only the client underneath changed, not the queries they build. New code should prefer plain
// drizzle-orm (see drizzle/schema.ts); this shim exists only to carry the existing call sites over
// byte-for-byte, not as a pattern to copy for new queries.
import postgres from "postgres";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

let _sql: postgres.Sql | undefined;
function sql(): postgres.Sql {
  if (!_sql) _sql = postgres(requiredEnv("DATABASE_URL"), { onnotice: () => {} });
  return _sql;
}

export type PgError = { message: string };
export type Shape = "list" | "single" | "maybeSingle";
type ResultData<T, S extends Shape> = S extends "single"
  ? T
  : S extends "maybeSingle"
    ? T | null
    : T[];
export type PgResult<T, S extends Shape = "list"> =
  { data: ResultData<T, S>; error: null } | { data: null; error: PgError };
// The internal run/select/update/insert/upsert/finishRows methods below build a result whose
// precise T/S the public, generic `then()` already types correctly for callers — duplicating
// that generic through every private helper buys no real safety, just noise.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- intentional, see above.
type AnyPgResult = PgResult<any, any>;

// postgres.js already serializes a plain JS object/array to JSON and a JS array to a Postgres
// array for its own parameters — JSON.stringify-ing it again here would double-encode it (proven
// with a smoke test against a live container: it stored a jsonb *string* holding escaped JSON
// text instead of a jsonb object). These casts just tell Postgres how to interpret an otherwise
// untyped parameter; the JS value crossing the wire needs no transformation of its own.
const JSONB_COLUMNS = new Set(["guardrail", "slots"]);
const TEXT_ARRAY_COLUMNS = new Set(["hashtags", "best_channels"]);

function castFor(column: string): string {
  if (JSONB_COLUMNS.has(column)) return "::jsonb";
  if (TEXT_ARRAY_COLUMNS.has(column)) return "::text[]";
  return "";
}

/** PostgREST's `.not(col, "in", "(a,b,c)")` and `.not("status", "in", "(draft,blocked,failed)")`
 * pass the list as this literal string shape instead of a real array. */
function parsePgListLiteral(raw: string): string[] {
  return raw
    .replace(/^\(/, "")
    .replace(/\)$/, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

// The only embedded-relationship selects this codebase ever uses are posts -> topics, by one of
// two aliases. Handling exactly these two, rather than a generic PostgREST embed parser, keeps
// this shim small and auditable.
type Embed = { asKey: "topic" | "topics"; cols: string[] } | null;
function parseSelect(cols: string): { columns: string[] | "*"; embed: Embed } {
  const topicMatch = /topic:topics\(([^)]*)\)/.exec(cols);
  const topicsMatch = /topics!inner\(([^)]*)\)/.exec(cols);
  const match = topicMatch ?? topicsMatch;
  if (!match) {
    const trimmed = cols.trim();
    return {
      columns: trimmed === "*" ? "*" : trimmed.split(",").map((c) => c.trim()),
      embed: null,
    };
  }
  const rest = cols
    .replace(match[0], "")
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c.length > 0 && c !== "*");
  const embedCols = (match[1] ?? "").split(",").map((c) => c.trim());
  return {
    columns: rest.length === 0 ? "*" : rest,
    embed: { asKey: topicMatch ? "topic" : "topics", cols: embedCols },
  };
}

type Filter = { col: string; sql: string; params: unknown[] };
type Op = "select" | "update" | "insert" | "upsert";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- intentional: see the `from()` comment below.
class QueryBuilder<T = any, S extends Shape = "list"> implements PromiseLike<PgResult<T, S>> {
  private mode: Op | null = null;
  private payload: Record<string, unknown> | null = null;
  private onConflictCols: string | null = null;
  private filters: Filter[] = [];
  private columns: string[] | "*" = "*";
  private embed: Embed = null;
  private orderClause: { col: string; ascending: boolean } | null = null;
  private limitN: number | null = null;
  private singleMode: "single" | "maybeSingle" | null = null;

  constructor(private table: string) {}

  select(cols: string): this {
    if (this.mode === null) {
      this.mode = "select";
      const parsed = parseSelect(cols);
      this.columns = parsed.columns;
      this.embed = parsed.embed;
    }
    // After update/insert/upsert, .select(...) is a no-op marker: every mutation already
    // RETURNING *s, and callers only ever read specific fields off the full row.
    return this;
  }
  update(payload: Record<string, unknown>): this {
    this.mode = "update";
    this.payload = payload;
    return this;
  }
  insert(payload: Record<string, unknown>): this {
    this.mode = "insert";
    this.payload = payload;
    return this;
  }
  upsert(payload: Record<string, unknown>, opts?: { onConflict?: string }): this {
    this.mode = "upsert";
    this.payload = payload;
    this.onConflictCols = opts?.onConflict ?? PRIMARY_KEYS[this.table] ?? "id";
    return this;
  }

  private col(name: string): string {
    if (name.includes(".")) {
      const [table, column] = name.split(".");
      return `"${table}"."${column}"`;
    }
    return `"${this.table}"."${name}"`;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ col: column, sql: `${this.col(column)} = $`, params: [value] });
    return this;
  }
  neq(column: string, value: unknown): this {
    this.filters.push({ col: column, sql: `${this.col(column)} != $`, params: [value] });
    return this;
  }
  gt(column: string, value: unknown): this {
    this.filters.push({ col: column, sql: `${this.col(column)} > $`, params: [value] });
    return this;
  }
  gte(column: string, value: unknown): this {
    this.filters.push({ col: column, sql: `${this.col(column)} >= $`, params: [value] });
    return this;
  }
  lt(column: string, value: unknown): this {
    this.filters.push({ col: column, sql: `${this.col(column)} < $`, params: [value] });
    return this;
  }
  lte(column: string, value: unknown): this {
    this.filters.push({ col: column, sql: `${this.col(column)} <= $`, params: [value] });
    return this;
  }
  in(column: string, values: readonly unknown[]): this {
    this.filters.push({ col: column, sql: `${this.col(column)} = ANY($)`, params: [values] });
    return this;
  }
  /** Only ever called with `null` in this codebase (`.is("external_id", null)`). */
  is(column: string, _value: null): this {
    this.filters.push({ col: column, sql: `${this.col(column)} IS NULL`, params: [] });
    return this;
  }
  not(column: string, operator: "is" | "in", value: unknown): this {
    if (operator === "is" && value === null) {
      this.filters.push({ col: column, sql: `${this.col(column)} IS NOT NULL`, params: [] });
    } else if (operator === "in" && typeof value === "string") {
      const list = parsePgListLiteral(value);
      this.filters.push({
        col: column,
        sql: `${this.col(column)} NOT IN (${list.map(() => "$").join(", ")})`,
        params: list,
      });
    }
    return this;
  }
  order(column: string, opts?: { ascending?: boolean }): this {
    this.orderClause = { col: column, ascending: opts?.ascending !== false };
    return this;
  }
  limit(n: number): this {
    this.limitN = n;
    return this;
  }
  single(): QueryBuilder<T, "single"> {
    this.singleMode = "single";
    return this as unknown as QueryBuilder<T, "single">;
  }
  maybeSingle(): QueryBuilder<T, "maybeSingle"> {
    this.singleMode = "maybeSingle";
    return this as unknown as QueryBuilder<T, "maybeSingle">;
  }

  private buildWhere(startAt: number): { text: string; params: unknown[] } {
    const params: unknown[] = [];
    const parts = this.filters.map((f) => {
      let i = startAt + params.length;
      const text = f.sql.replace(/\$/g, () => `$${++i}`);
      params.push(...f.params);
      return text;
    });
    return { text: parts.length > 0 ? `WHERE ${parts.join(" AND ")}` : "", params };
  }

  private async run(): Promise<AnyPgResult> {
    try {
      if (this.mode === "select" || this.mode === null) return await this.runSelect();
      if (this.mode === "update") return await this.runUpdate();
      if (this.mode === "insert") return await this.runInsert();
      return await this.runUpsert();
    } catch (error) {
      return {
        data: null,
        error: { message: error instanceof Error ? error.message : String(error) },
      };
    }
  }

  private async runSelect(): Promise<AnyPgResult> {
    const mainCols =
      this.columns === "*"
        ? `"${this.table}".*`
        : this.columns.map((c) => `"${this.table}"."${c}"`).join(", ");
    let join = "";
    let selectCols = mainCols;
    if (this.embed) {
      const kind = this.embed.asKey === "topics" ? "INNER" : "LEFT";
      join = `${kind} JOIN "topics" ON "${this.table}"."topic_id" = "topics"."id"`;
      const obj = this.embed.cols.map((c) => `'${c}', "topics"."${c}"`).join(", ");
      selectCols = `${mainCols}, jsonb_build_object(${obj}) AS __embed`;
    }
    const where = this.buildWhere(0);
    const order = this.orderClause
      ? `ORDER BY "${this.orderClause.col}" ${this.orderClause.ascending ? "ASC" : "DESC"}`
      : "";
    const limit = this.limitN !== null ? `LIMIT ${this.limitN}` : "";
    const text = `SELECT ${selectCols} FROM "${this.table}" ${join} ${where.text} ${order} ${limit}`;
    const rows = (await sql().unsafe(text, where.params as never)) as unknown as Record<
      string,
      unknown
    >[];
    const mapped = rows.map((r) => {
      if (!this.embed) return r;
      const { __embed, ...rest } = r as { __embed: Record<string, unknown> | null };
      return { ...rest, [this.embed.asKey]: __embed };
    });
    return this.finishRows(mapped);
  }

  private async runUpdate(): Promise<AnyPgResult> {
    const payload = this.payload ?? {};
    const entries = Object.entries(payload);
    const setParts = entries.map(([col], i) => `"${col}" = $${i + 1}${castFor(col)}`);
    const setParams = entries.map(([, val]) => val);
    const where = this.buildWhere(setParams.length);
    const text = `UPDATE "${this.table}" SET ${setParts.join(", ")} ${where.text} RETURNING *`;
    const rows = (await sql().unsafe(text, [
      ...setParams,
      ...where.params,
    ] as never)) as unknown as Record<string, unknown>[];
    return this.finishRows(rows);
  }

  private async runInsert(): Promise<AnyPgResult> {
    const payload = this.payload ?? {};
    const entries = Object.entries(payload);
    const cols = entries.map(([col]) => `"${col}"`).join(", ");
    const placeholders = entries.map(([col], i) => `$${i + 1}${castFor(col)}`).join(", ");
    const params = entries.map(([, val]) => val);
    const text = `INSERT INTO "${this.table}" (${cols}) VALUES (${placeholders}) RETURNING *`;
    const rows = (await sql().unsafe(text, params as never)) as unknown as Record<
      string,
      unknown
    >[];
    return this.finishRows(rows);
  }

  private async runUpsert(): Promise<AnyPgResult> {
    const payload = this.payload ?? {};
    const entries = Object.entries(payload);
    const cols = entries.map(([col]) => `"${col}"`).join(", ");
    const placeholders = entries.map(([col], i) => `$${i + 1}${castFor(col)}`).join(", ");
    const params = entries.map(([, val]) => val);
    const updateSet = entries.map(([col]) => `"${col}" = EXCLUDED."${col}"`).join(", ");
    const conflictCols = (this.onConflictCols ?? "id")
      .split(",")
      .map((c) => `"${c.trim()}"`)
      .join(", ");
    const text = `INSERT INTO "${this.table}" (${cols}) VALUES (${placeholders}) ON CONFLICT (${conflictCols}) DO UPDATE SET ${updateSet} RETURNING *`;
    const rows = (await sql().unsafe(text, params as never)) as unknown as Record<
      string,
      unknown
    >[];
    return this.finishRows(rows);
  }

  private finishRows(rows: Record<string, unknown>[]): AnyPgResult {
    if (this.singleMode === "single") {
      if (rows.length !== 1)
        return { data: null, error: { message: `Expected exactly one row, got ${rows.length}.` } };
      return { data: rows[0]!, error: null };
    }
    if (this.singleMode === "maybeSingle") {
      return { data: rows[0] ?? null, error: null };
    }
    return { data: rows, error: null };
  }

  then<TResult1 = PgResult<T, S>, TResult2 = never>(
    onfulfilled?: ((value: PgResult<T, S>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.run().then(onfulfilled as never, onrejected as never) as never;
  }
}

const PRIMARY_KEYS: Record<string, string> = { channel_status: "channel" };

export const pgAdmin = {
  // T defaults to `any`, not a `Record<string, unknown>`, on purpose: the 5 legacy files this
  // shim exists for (see the top-of-file comment) call `.from(table)` with no type argument at
  // all, the same as they did against Supabase's fully-inferred client. A `Record` default would
  // force every property read in those files into bracket notation or an `unknown` cast just to
  // satisfy the compiler, for no real safety gain — this shim cannot infer a precise row shape
  // per `.select(...)` string the way Supabase's generated types did. New code should pass an
  // explicit `T` (see src/lib/data.functions.ts) and get real type-checking back.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- intentional, see above.
  from<T = any>(table: string) {
    return new QueryBuilder<T>(table);
  },
};

/** For raw SQL that doesn't fit the chain shape above (auth, sessions — new Phase 3 code). */
export function rawSql(): postgres.Sql {
  return sql();
}
