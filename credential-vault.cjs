// A non-exportable key is shared by extension pages and the service worker.
const encoder = new TextEncoder();

function deviceVault(name, database = globalThis.indexedDB) {
  let pendingKey;
  async function key(create) {
    const candidate = create && await crypto.subtle.generateKey(
      {name:"AES-GCM", length:256}, false, ["encrypt", "decrypt"]
    );
    return new Promise((resolve,reject) => {
      const failed = () => reject(Error("Vault unavailable"));
      const request = database.open(name,1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore("keys");
      request.onerror = failed;
      request.onblocked = () => { blocked = true; failed(); };
      request.onsuccess = () => {
        const db = request.result;
        try {
          if (blocked) return;
          const tx = db.transaction("keys",create ? "readwrite" : "readonly");
          const store = tx.objectStore("keys");
          const get = store.get("device");
          let result;
          get.onsuccess = () => {
            result = get.result || candidate;
            if (!get.result && candidate) store.add(candidate,"device");
          };
          tx.oncomplete = () => result ? resolve(result) : failed();
          tx.onabort = failed;
        } catch { failed(); }
        finally { db.close(); }
      };
    });
  }
  function getKey(create) {
    return pendingKey ||= key(create).catch(error => {
      pendingKey = undefined;
      throw error;
    });
  }
  async function seal(scope, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      {name:"AES-GCM",iv,additionalData:encoder.encode(scope)},await getKey(true),encoder.encode(text)
    );
    return {version:1,iv:Array.from(iv),data:Array.from(new Uint8Array(data))};
  }
  async function open(scope, value) {
    if (value?.version!==1 || value.iv?.length!==12 || !Array.isArray(value.data)) throw Error("Invalid vault record");
    const data = await crypto.subtle.decrypt(
      {name:"AES-GCM",iv:new Uint8Array(value.iv),additionalData:encoder.encode(scope)},
      await getKey(false),new Uint8Array(value.data)
    );
    return new TextDecoder("utf-8",{fatal:true}).decode(data);
  }
  return {seal,open};
}

module.exports = {deviceVault};
