export function getCacheAge(cache?: {time: number}): number {
  const age = Date.now() - (cache?.time ?? NaN);
  return Number.isFinite(age) && age >= 0 ? age : Infinity;
}
