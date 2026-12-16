// The token is bound to the exact repository. Only ciphertext goes into
// storage.local. The non-extractable CryptoKey stays in extension IndexedDB.
type Sealed = { version: 1; iv: number[]; data: number[] };
const bytes = new TextEncoder();

async function deviceKey(create: boolean): Promise<CryptoKey> {
  const candidate = create ? await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  ) : undefined;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("super-github-vault", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("keys");
    request.onerror = () => reject(Error("Vault unavailable"));
    request.onblocked = () => reject(Error("Vault busy"));
    request.onsuccess = () => {
      const db = request.result;
      try {
        // Serialized transactions ensure two tabs never replace each other's key.
        const tx = db.transaction("keys", create ? "readwrite" : "readonly");
        const store = tx.objectStore("keys");
        const get = store.get("device");
        let key: CryptoKey | undefined;
        get.onsuccess = () => {
          key = get.result || candidate;
          if (!get.result && candidate) store.add(candidate, "device");
        };
        tx.oncomplete = () => key ? resolve(key) : reject(Error("Missing device key"));
        tx.onabort = () => reject(Error("Vault unavailable"));
      } catch { reject(Error("Vault unavailable")); }
      finally { db.close(); }
    };
  });
}

export async function sealToken(repo: string, token: string): Promise<Sealed> {
  if (!token || token.length > 4096) throw Error("Invalid token");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bytes.encode(repo) },
    await deviceKey(true), bytes.encode(token));
  return { version: 1, iv: Array.from(iv), data: Array.from(new Uint8Array(data)) };
}
export async function openToken(repo: string, value: Sealed) {
  if (value.version !== 1 || value.iv.length !== 12 || value.data.length > 16400) throw Error("Invalid record");
  const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(value.iv),
    additionalData: bytes.encode(repo) }, await deviceKey(false), new Uint8Array(value.data));
  return new TextDecoder().decode(data);
}
