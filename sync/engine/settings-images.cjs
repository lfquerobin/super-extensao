"use strict";

// Only arrays of uploaded photos are portable. Other cache entries stay local.
const backgroundKey = "tabliss/config/background";
const maxBytes = 6 * 1024 * 1024;
const maxFiles = 256;
const validId = id => typeof id === "string" && /^[\w.-]{1,128}$/.test(id) &&
  !["__proto__","prototype","constructor"].includes(id);

function fail(code = "SyncInvalidImages") {
  throw Object.assign(new Error(code), {code});
}

function galleryId(background) {
  if (background?.key !== "background/image") return;
  const {id} = background;
  if (!validId(id))
    fail();
  return id;
}

async function activeId(api) {
  return galleryId((await api.storage.sync.get(backgroundKey))[backgroundKey]);
}

function checkList(photos) {
  if (!Array.isArray(photos) || photos.length > maxFiles) fail();
  for (const photo of photos) if (!(photo instanceof Blob)) fail();
}

// A single transaction protects non-gallery data if an id collides with another
// cache entry. An empty photo selection is a valid, explicit deletion.
async function gallery(api, id, replacement) {
  const factory = api.indexedDB || globalThis.indexedDB;
  if (!factory) fail("SyncStorageFailed");
  return new Promise((resolve, reject) => {
    const open = factory.open("tabliss/cache", 1);
    const error = () => reject(Object.assign(new Error("SyncStorageFailed"), {code:"SyncStorageFailed"}));
    let blocked = false;
    open.onblocked = () => { blocked = true; error(); };
    open.onerror = error;
    open.onupgradeneeded = () => open.result.createObjectStore("changes");
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (blocked) return;
        const tx = db.transaction("changes", replacement ? "readwrite" : "readonly");
        const store = tx.objectStore("changes");
        const request = store.get(id);
        tx.onabort = error;
        tx.oncomplete = () => resolve(request.result ?? []);
        request.onsuccess = () => {
          try {
            if (request.result !== undefined) checkList(request.result);
            if (replacement) {
              if (replacement.length) store.put(replacement, id);
              else store.delete(id);
            }
          } catch (e) {
            tx.abort();
            reject(e);
          }
        };
      } catch {
        error();
      } finally {
        db.close();
      }
    };
  });
}

// With only layout sync enabled, a new background id must not strand existing
// local uploads. Preserve the old id as well until the new layout has committed.
async function copyGallery(api, before, after) {
  const from = galleryId(before), to = galleryId(after);
  if (!from || !to || from === to) return;
  const photos = await gallery(api, from);
  if (photos.length) await gallery(api, to, photos);
}

const signatures = {
  png: bytes => bytes.startsWith("\x89PNG\r\n\x1A\n"),
  jpeg: bytes => bytes.startsWith("\xFF\xD8\xFF"),
  gif: bytes => /^GIF8[79]a/.test(bytes),
  webp: bytes => bytes.startsWith("RIFF") && bytes.slice(8, 12) === "WEBP",
  bmp: bytes => bytes.startsWith("BM"),
  avif: bytes => /^ftypavi[fs]/.test(bytes.slice(4, 12)),
};

function decode(images, createBlobs) {
  if (!images || typeof images !== "object" || Array.isArray(images) ||
      Object.keys(images).some(key => key !== "gallery" && key !== "stored")) fail();
  if (!Object.hasOwn(images, "gallery")) return [];
  const {gallery: entries} = images;
  if (!Array.isArray(entries) || !entries.length || entries.length > maxFiles) fail();
  const photos = [];
  let total = 0;
  for (const entry of entries) {
    if (typeof entry !== "string" || entry.length > maxBytes * 4 / 3 + 32) fail();
    const prefix = /^data:image\/(png|jpeg|gif|webp|bmp|avif);base64,/.exec(entry);
    if (!prefix) fail();
    const encoded = entry.slice(prefix[0].length);
    let bytes;
    try { bytes = atob(encoded); } catch { fail(); }
    total += bytes.length;
    if (total > maxBytes || !signatures[prefix[1]](bytes) || btoa(bytes) !== encoded) fail();
    if (createBlobs) {
      const raw = new Uint8Array(bytes.length);
      for (let i = 0; i < bytes.length; i++) raw[i] = bytes.charCodeAt(i);
      photos.push(new Blob([raw], {type: "image/" + prefix[1]}));
    }
  }
  return photos;
}

function storedGalleries(api, active, replacement) {
  const factory = api.indexedDB || globalThis.indexedDB;
  if (!factory) fail("SyncStorageFailed");
  return new Promise((resolve,reject) => {
    const open = factory.open("tabliss/cache",1);
    const error = () => reject(Object.assign(Error("SyncStorageFailed"),{code:"SyncStorageFailed"}));
    let blocked = false;
    open.onerror = error;
    open.onblocked = () => { blocked = true; error(); };
    open.onupgradeneeded = () => open.result.createObjectStore("changes");
    open.onsuccess = () => {
      const db = open.result, result = {};
      try {
        if (blocked) return;
        const tx = db.transaction("changes",replacement ? "readwrite" : "readonly"), store = tx.objectStore("changes");
        const cursor = store.openCursor();
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) {
            if (replacement) for (const id of Object.keys(replacement)) {
              if (!Object.hasOwn(result,id)) store.add(replacement[id],id);
            }
            return;
          }
          const {key:id,value} = row;
          const uploaded = Array.isArray(value) && (value.length || (replacement && Object.hasOwn(replacement,id))) &&
            value.every(photo=>photo instanceof Blob);
          if (validId(id) && id!==active && uploaded) {
            result[id] = value;
            if (replacement) {
              if (Object.hasOwn(replacement,id)) row.update(replacement[id]);
              else row.delete();
            }
          } else if (replacement && Object.hasOwn(replacement,id)) {
            tx.abort();
            return;
          }
          row.continue();
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = error;
      } catch { error(); }
      finally { db.close(); }
    };
  });
}

function decodeStored(images, createBlobs) {
  if (!Object.hasOwn(images,"stored")) return;
  const stored = images.stored;
  if (!stored || typeof stored!=="object" || Array.isArray(stored) || Object.keys(stored).length > maxFiles) fail();
  let encoded = (images.gallery || []).reduce((sum,item)=>sum+item.length,0);
  const result = {};
  for (const [id,entries] of Object.entries(stored)) {
    if (!validId(id)) fail();
    result[id] = decode({gallery:entries},createBlobs);
    encoded += entries.reduce((sum,item)=>sum+item.length,0);
    if (encoded > maxBytes * 4 / 3) fail();
  }
  return result;
}

function validate(data) {
  if (Object.hasOwn(data, "images")) {
    decode(data.images,false);
    decodeStored(data.images,false);
  }
}

async function encodeGallery(photos) {
  checkList(photos);
  if (photos.reduce((size, photo) => size + photo.size, 0) > maxBytes) fail();
  const entries = [];
  for (const photo of photos) {
    const bytes = new Uint8Array(await photo.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192)
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    entries.push("data:" + photo.type + ";base64," + btoa(binary));
  }
  return entries;
}

async function read(api, categories) {
  if (!categories.includes("images")) return {};
  const id = await activeId(api);
  const photos = id ? await gallery(api, id) : [];
  const images = photos.length ? {gallery:await encodeGallery(photos)} : {};
  if (api.indexedDB || globalThis.indexedDB) {
    const stored = await storedGalleries(api,id);
    const entries = Object.entries(stored).filter(([,items])=>items.length);
    images.stored = Object.fromEntries(await Promise.all(entries.map(async ([key,items])=>[key,await encodeGallery(items)])));
  }
  const result = {images};
  validate(result);
  return result;
}

async function apply(api, data) {
  if (!Object.hasOwn(data, "images")) return;
  const photos = decode(data.images, true);
  const stored = decodeStored(data.images,true);
  const id = await activeId(api);
  if (id && stored && Object.hasOwn(stored,id)) fail();
  if (id) await gallery(api, id, photos);
  else if (photos.length) fail();
  if (stored) await storedGalleries(api,id,stored);
}

function matches(changes, area) {
  return (area === "local" && Object.hasOwn(changes, "superNewtab:galleryRevision")) ||
    (area === "sync" && Object.hasOwn(changes, backgroundKey));
}

module.exports = {read, apply, validate, matches, copyGallery};
