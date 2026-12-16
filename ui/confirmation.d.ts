export interface ConfirmationOptions {
  locale?: string; title?: string; confirmLabel?: string; cancelLabel?: string;
  confirmAction?: string; cancelAction?: string;
  details?: {summary: string; items: string[]}[];
}
export function confirmAction(document: Document, message: string, options?: ConfirmationOptions): Promise<boolean>;
export function cancelConfirmation(document: Document): void;
