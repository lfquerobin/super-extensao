export type Sealed = { version: 1; iv: number[]; data: number[] };

export function deviceVault(name: string, database?: IDBFactory): {
  seal(scope: string, text: string): Promise<Sealed>;
  open(scope: string, value: Sealed): Promise<string>;
};
