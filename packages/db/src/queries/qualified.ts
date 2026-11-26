import { getTableName, sql, type AnyColumn, type SQL } from 'drizzle-orm';

/**
 * A column of the outer query, written with its table's name, for use inside a
 * subquery. Drizzle writes a column of a query without joins as its bare name
 * (`"id"`), and inside `(select … from payments p where p.document_id = "id")`
 * Postgres reads that as the subquery's own `p.id`: the sum is then of nothing,
 * and every invoice in the list read as unpaid.
 */
export function qualified(column: AnyColumn): SQL {
  return sql`${sql.identifier(getTableName(column.table))}.${sql.identifier(column.name)}`;
}
