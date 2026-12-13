import type { loadAllFeatures } from "./loadAllFeatures";
export type AllFeatures = Awaited<ReturnType<typeof loadAllFeatures>>;
