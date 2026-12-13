export interface AsyncState {
  kind?: string; text?: string; detail?: string; retry?: string; action?: string; disabled?: boolean;
  progress?: number | null;
}
export function asyncStateMarkup(state?: AsyncState): string;
export function savePresentation(
  state: {saving?: boolean; error?: string; invalid?: string; saved?: boolean; dirty?: boolean},
  labels: {saving: string; saved: string; idle: string}
): {text: string; role: "alert" | "status"; retry: boolean};
export function statePresentation(kind: string): {className: string; role: "alert" | "status"; busy: boolean};
export function progressValue(value: unknown): number | undefined;
export function applyStatePresentation(host: HTMLElement, kind: string): void;
