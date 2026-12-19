import { deviceVault, type Sealed } from "../../../../../credential-vault.cjs";

const vault = () => deviceVault("super-github-vault", globalThis.indexedDB);

export async function sealToken(repo: string, token: string): Promise<Sealed> {
  if (!token || token.length > 4096) throw Error("Invalid token");
  return vault().seal(repo, token);
}

export async function openToken(repo: string, value: Sealed): Promise<string> {
  if (value.data.length > 16400) throw Error("Invalid record");
  return vault().open(repo, value);
}
