export type PmUser = {
  Name: string;
  Locale?: {Locale:string | null; HasRegisteredLocale:boolean};
};
export type PmUserResult = {User: PmUser};
export function isPmUserResult(value:unknown): value is PmUserResult {
  return typeof (value as PmUserResult)?.User?.Name === "string";
}
