export function selectCliRows<T>(rows: T[], requestedRows?: number): T[] {
  if (!requestedRows || requestedRows < 1) return rows;
  return rows.slice(0, requestedRows);
}
