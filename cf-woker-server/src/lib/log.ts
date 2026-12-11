export function logInfo(msg: string, meta?: Record<string, unknown>): void {
  if (meta) console.log(msg, JSON.stringify(meta));
  else console.log(msg);
}

export function logError(msg: string, err?: unknown): void {
  console.log(msg, err instanceof Error ? err.message : err);
}
