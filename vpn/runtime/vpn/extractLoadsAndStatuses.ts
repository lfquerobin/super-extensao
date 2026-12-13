import type { LogicalLoad } from "./Logical";

// Proton binary status v1 uses a 32-bit version followed by six-byte records.
export function extractLoadsAndStatuses(bytes: ArrayBuffer): LogicalLoad[] {
  if (bytes.byteLength < 4 || (bytes.byteLength - 4) % 6) return [];
  const view = new DataView(bytes);
  if (view.getUint32(0, true) !== 1) return [];
  const rows: LogicalLoad[] = [];
  for (let offset = 4; offset < bytes.byteLength; offset += 6) {
    const bits = view.getUint8(offset);
    const capacity = view.getFloat32(offset + 2, true);
    if (!Number.isFinite(capacity)) return [];
    rows.push({
      Load: view.getUint8(offset + 1),
      ServerCapacity: capacity,
      Enabled: Boolean(bits & 1),
      Visible: Boolean(bits & 2),
      AutoConnectable: Boolean(bits & 4),
    });
  }
  return rows;
}
