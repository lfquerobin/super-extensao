import { vpnText } from "./translate";

// Only the text field belongs in a notification. Never stringify the response.
export function getErrorAsString(error: unknown): string {
  if (typeof error === "string") return error;
  const data = error as { Error?: unknown; message?: unknown } | null;
  const detail = data?.Error || data?.message;
  if (typeof detail === "string") return detail;
  if (detail instanceof Error) return detail.message;
  return vpnText("failure");
}
