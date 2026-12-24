export function dedupeByKey<T>(
  items: readonly T[],
  getKey: (item: T) => string | null | undefined
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (item === null || item === undefined) continue;
    const key = getKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export function dedupeById<T extends { id: string }>(items: readonly T[]): T[] {
  return dedupeByKey(items, (item) => item?.id);
}
