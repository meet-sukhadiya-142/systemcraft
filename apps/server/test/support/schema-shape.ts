// Contract check 13 (CONTRACTS §10): the §9 DDL and the Drizzle migrations must build the same schema. Shapes leave
// out object names PostgreSQL or drizzle-kit generate (constraint and constraint-index names) and schema qualifiers.

const BOOKKEEPING_TABLE = '__drizzle_migrations';

/** The first ```sql block of CONTRACTS §9, given the text of CONTRACTS.md. */
export function section9Ddl(markdown: string): string {
  const start = markdown.search(/^## 9\. /m);
  const end = markdown.search(/^## 10\. /m);
  if (start < 0 || end < start) {
    throw new Error('CONTRACTS.md has no §9 followed by §10');
  }
  const block = /```sql\n([\s\S]*?)\n```/.exec(markdown.slice(start, end));
  if (block?.[1] === undefined) {
    throw new Error('CONTRACTS §9 has no sql block');
  }
  return block[1];
}

export type SchemaQueryable = {
  query<R>(text: string, values?: unknown[]): Promise<{ rows: R[] }>;
};

export type SchemaShape = {
  tables: string[];
  columns: string[];
  constraints: string[];
  indexes: string[];
  foreignKeyNames: string[];
};

function unqualified(text: string, schema: string): string {
  return text.replaceAll(`"${schema}".`, '').replaceAll(`${schema}.`, '');
}

export async function schemaShape(client: SchemaQueryable, schema: string): Promise<SchemaShape> {
  const tables = await client.query<{ name: string }>(
    `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relkind = 'r' AND c.relname <> $2`,
    [schema, BOOKKEEPING_TABLE],
  );
  const columns = await client.query<{
    tbl: string;
    col: string;
    type: string;
    notnull: boolean;
    dflt: string | null;
  }>(
    `SELECT c.relname AS tbl, a.attname AS col, format_type(a.atttypid, a.atttypmod) AS type,
            a.attnotnull AS notnull, pg_get_expr(d.adbin, d.adrelid) AS dflt
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE n.nspname = $1 AND c.relkind = 'r' AND c.relname <> $2 AND a.attnum > 0 AND NOT a.attisdropped`,
    [schema, BOOKKEEPING_TABLE],
  );
  const constraints = await client.query<{ tbl: string; name: string; type: string; def: string }>(
    `SELECT c.relname AS tbl, con.conname AS name, con.contype AS type, pg_get_constraintdef(con.oid) AS def
       FROM pg_constraint con
       JOIN pg_class c ON c.oid = con.conrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname <> $2`,
    [schema, BOOKKEEPING_TABLE],
  );
  const indexes = await client.query<{ tbl: string; name: string; def: string }>(
    `SELECT t.relname AS tbl, i.relname AS name, pg_get_indexdef(i.oid) AS def
       FROM pg_index x
       JOIN pg_class i ON i.oid = x.indexrelid
       JOIN pg_class t ON t.oid = x.indrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = $1 AND t.relname <> $2
        AND NOT EXISTS (SELECT 1 FROM pg_constraint con WHERE con.conindid = x.indexrelid)`,
    [schema, BOOKKEEPING_TABLE],
  );
  const sorted = (values: string[]) => [...values].sort();
  return {
    tables: sorted(tables.rows.map((row) => row.name)),
    columns: sorted(
      columns.rows.map(
        (row) =>
          `${row.tbl}.${row.col} ${row.type}${row.notnull ? ' NOT NULL' : ''}` +
          (row.dflt === null ? '' : ` DEFAULT ${unqualified(row.dflt, schema)}`),
      ),
    ),
    constraints: sorted(
      constraints.rows.map((row) => `${row.tbl} ${row.type} ${unqualified(row.def, schema)}`),
    ),
    indexes: sorted(indexes.rows.map((row) => `${row.tbl} ${unqualified(row.def, schema)}`)),
    foreignKeyNames: sorted(
      constraints.rows.filter((row) => row.type === 'f').map((row) => row.name),
    ),
  };
}
