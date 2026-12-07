export interface AutoSaveState<T> {
  saving: boolean;
  error: unknown;
  value?: T;
}

export interface AutoSave<T> {
  set(value: T): Promise<void>;
  retry(): Promise<void>;
  flush(): Promise<void>;
  readonly error: unknown;
}

export function createAutoSave<T>(options: {
  write(value: T): Promise<unknown>;
  onState?(state: AutoSaveState<T>): void;
}): AutoSave<T>;
