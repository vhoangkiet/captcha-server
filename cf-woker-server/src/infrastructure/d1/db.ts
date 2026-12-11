// D1 helper utilities.
export function db(envDb: D1Database): D1Database {
  return envDb;
}

export async function all<T>(stmt: D1PreparedStatement): Promise<T[]> {
  const res = await stmt.all<T>();
  return (res.results ?? []) as T[];
}

export async function first<T>(stmt: D1PreparedStatement): Promise<T | null> {
  const r = await stmt.first<T>();
  return r ?? null;
}

export function toBool(v: unknown): boolean {
  return v === 1 || v === true || v === "1";
}
