// Google Drive connector. Credentials stay in memory.
const { LIMITS, fail } = require("./tree.cjs");
const { driveChecksum } = require("./drive-checksum.cjs");
const {responseCode}=require("./drive-diagnostics.cjs");
const API = "https://www.googleapis.com/drive/v3/files";
const CONSISTENCY_RETRY_DELAYS = [250, 750, 1500];
function remoteFileChanged(stage) {
  throw Object.assign(new Error("SyncRemoteFileChanged"), {
    code: "SyncRemoteFileChanged",
    requestStage: stage,
  });
}
function waitForRetry(delay, signal) {
  if (signal?.aborted) fail("SyncCancelled");
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, delay);
    function cancel() {
      clearTimeout(timer);
      reject(Object.assign(new Error("SyncCancelled"), { code: "SyncCancelled" }));
    }
    signal?.addEventListener("abort", cancel, { once: true });
  });
}
function requestStage(url, options = {}) {
  const address = new URL(url);
  if (address.hostname === "oauth2.googleapis.com") return "oauth";
  if (address.pathname.includes("/upload/")) return "upload";
  if (options.method === "PATCH") return "lock";
  if (address.pathname.endsWith("/generateIds")) return "createId";
  if (address.searchParams.get("alt") === "media") return "download";
  return address.pathname.endsWith("/files") ? "list" : "metadata";
}
class GoogleDriveReader {
  constructor({
    oauth,
    refreshToken,
    fetchImpl = globalThis.fetch.bind(globalThis),
    signal,
    timeout = 30000,
  }) {
    if (!oauth?.googleClientId || !refreshToken)
      throw Object.assign(Error("SyncGoogleAuthorizationRequired"),{code:"SyncGoogleAuthorizationRequired",
        requestStage:"oauth",authReason:!oauth?.googleClientId?"missingClient":"missingRefresh"});
    this.oauth = oauth;
    this.refreshToken = refreshToken;
    this.fetch = fetchImpl;
    this.signal = signal;
    this.timeout = timeout;
  }
  async request(url, options = {}) {
    const stage = requestStage(url, options);
    const abort = new AbortController();
    const cancel = () => abort.abort();
    if (this.signal?.aborted) fail("SyncCancelled");
    this.signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, this.timeout);
    try {
      const response = await this.fetch(url, {
        ...options,
        signal: abort.signal,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
      });
      const authReason = [400,401,403].includes(response.status) ? await responseCode(response) : undefined;
      const httpError = (code) => {
        const error = new Error(code);
        error.code = code;
        error.status = response.status;
        if (authReason) error.authReason=authReason;
        else if (code==="SyncGoogleAuthorizationRequired") error.authReason="rejected";
        throw error;
      };
      if (
        response.status === 401 ||
        (response.status === 400 &&
          url === "https://oauth2.googleapis.com/token")
      )
        httpError("SyncGoogleAuthorizationRequired");
      if (response.status === 429 || (response.status === 403 && response.headers.get("retry-after")))
        httpError("SyncGoogleRateLimited");
      if (response.status === 403) httpError("SyncGoogleAccessDenied");
      if (response.status === 412) httpError("SyncRemoteFileChanged");
      if (response.status === 409) httpError("SyncCreateConflict");
      if (!response.ok) httpError("SyncGoogleRequestFailed");
      // Read the body within the timeout and enforce limits before XML parsing.
      const declared = Number(response.headers.get("content-length"));
      if (declared > LIMITS.bytes) fail("SyncFileTooLarge");
      const stream = response.body?.getReader();
      if (!stream) {
        const text = await response.text();
        if (new TextEncoder().encode(text).length > LIMITS.bytes)
          fail("SyncFileTooLarge");
        return text;
      }
      const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: stage === "download" }),
        parts = [];
      let size = 0;
      try {
        while (true) {
          const { value, done } = await stream.read();
          if (done) break;
          size += value.byteLength;
          if (size > LIMITS.bytes) {
            await stream.cancel();
            fail("SyncFileTooLarge");
          }
          parts.push(decoder.decode(value, { stream: true }));
        }
        parts.push(decoder.decode());
        return parts.join("");
      } finally {
        stream.releaseLock();
      }
    } catch (error) {
      let result = error;
      if (this.signal?.aborted) result = Object.assign(new Error("SyncCancelled"), { code: "SyncCancelled" });
      else if (abort.signal.aborted) result = Object.assign(new Error("SyncRequestTimedOut"), { code: "SyncRequestTimedOut" });
      else if (typeof error.code !== "string" || !error.code.startsWith("Sync")) {
        result = Object.assign(new Error("SyncGoogleNetworkFailed"), { code: "SyncGoogleNetworkFailed" });
        // Browser exception messages can include URLs or request data. Keep only
        // a fixed exception category; never copy the message/body into logs.
        if (["TypeError", "NetworkError", "SecurityError", "AbortError"].includes(error.name))
          result.reason = error.name;
      }
      result.requestStage = stage;
      throw result;
    } finally {
      clearTimeout(timer);
      this.signal?.removeEventListener("abort", cancel);
    }
  }
  async json(url, options) {
    try {
      const value = JSON.parse(await this.request(url, options));
      if (!value || typeof value !== "object" || Array.isArray(value))
        fail("SyncInvalidResponse");
      return value;
    } catch (error) {
      if (error.code) throw error;
      fail("SyncInvalidResponse");
    }
  }
  async read(name, expected) {
    for (let attempt = 0; ; attempt++) {
      try {
        const file = await this.#readSnapshot(name);
        if (expected && (file.id !== expected.id || file.content !== expected.content))
          remoteFileChanged("download");
        return file;
      } catch (error) {
        // Only a disagreement between successful reads is safe to retry here.
        const delay = CONSISTENCY_RETRY_DELAYS[attempt];
        if (
          delay === undefined ||
          error.code !== "SyncRemoteFileChanged" ||
          error.status !== undefined
        )
          throw error;
        await waitForRetry(delay, this.signal);
      }
    }
  }
  async #readSnapshot(name) {
    if (typeof name !== "string" || !name.trim() || name.includes("/"))
      fail("SyncInvalidFileName");
    if (!this.headers) {
      const body = new URLSearchParams({
        client_id: this.oauth.googleClientId,
        refresh_token: this.refreshToken,
        grant_type: "refresh_token",
      });
      if (this.oauth.googleClientSecret)
        body.set("client_secret", this.oauth.googleClientSecret);
      const token = await this.json("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      if (typeof token.access_token !== "string" || !token.access_token)
        throw Object.assign(Error("SyncGoogleAuthorizationRequired"),{code:"SyncGoogleAuthorizationRequired",
          requestStage:"oauth",authReason:"missingAccess"});
      this.headers = { Authorization: "Bearer " + token.access_token };
    }
    const headers = this.headers;
    const fields =
      "id,name,size,version,modifiedTime,md5Checksum,appProperties";
    const query =
      "trashed = false and mimeType != 'application/vnd.google-apps.folder' and name = '" +
      name.replace(/[\\']/g, "\\$&") +
      "'";
    const files = [];
    let pageToken;
    for (let page = 0; page < 10; page++) {
      const params = new URLSearchParams({
        q: query,
        pageSize: "100",
        fields: "nextPageToken,files(" + fields + ")",
      });
      if (pageToken) params.set("pageToken", pageToken);
      const list = await this.json(API + "?" + params, { headers });
      if (!Array.isArray(list.files)) fail("SyncInvalidResponse");
      files.push(...list.files);
      if (files.length > 1) fail("SyncAmbiguousDriveFile");
      pageToken = list.nextPageToken;
      if (!pageToken) break;
    }
    if (pageToken) fail("SyncGoogleRequestFailed");
    if (!files.length) return { exists: false, content: null };
    const file = files[0];
    if (
      !file || typeof file.id !== "string" ||
      file.name !== name ||
      (file.md5Checksum !== undefined && (typeof file.md5Checksum !== "string" ||
        !/^[a-f0-9]{32}$/i.test(file.md5Checksum))) ||
      !file.id ||
      !file.version ||
      !/^\d+$/.test(String(file.size))
    )
      fail("SyncInvalidResponse");
    if (Number(file.size) > LIMITS.bytes) fail("SyncFileTooLarge");
    const url = API + "/" + encodeURIComponent(file.id);
    const content = await this.request(url + "?alt=media", { headers });
    const bytes = new TextEncoder().encode(content);
    if (bytes.length !== Number(file.size) ||
        (file.md5Checksum && driveChecksum(bytes) !== file.md5Checksum.toLowerCase()))
      remoteFileChanged("download");
    const after = await this.json(url + "?fields=" + fields, { headers });
    if (
      after.id !== file.id || after.name !== file.name ||
      String(after.version) !== String(file.version) ||
      String(after.size) !== String(file.size) ||
      after.md5Checksum !== file.md5Checksum
    )
      remoteFileChanged("metadata");
    return {
      exists: true,
      content,
      revision: String(after.version),
      id: file.id,
      size: file.size,
      md5Checksum: file.md5Checksum,
      appProperties: after.appProperties || file.appProperties || {},
    };
  }
}
module.exports = { GoogleDriveReader };

// Writes require the Drive v2 resource ETag. Never downgrade to an
// unconditional upload if a precondition is absent or rejected.
class GoogleDriveClient extends GoogleDriveReader {
  async write(file, content, name, createId) {
    const headers = this.headers;
    if (!headers) fail("SyncGoogleAuthorizationRequired");
    if (file.exists) {
      const meta = await this.json(
        "https://www.googleapis.com/drive/v2/files/" +
          encodeURIComponent(file.id) +
          "?fields=id,etag,fileSize,md5Checksum",
        { headers }
      );
      if (
        meta.id !== file.id || !meta.etag ||
        !meta.md5Checksum ||
        meta.md5Checksum !== file.md5Checksum ||
        String(meta.fileSize) !== String(file.size)
      )
        fail("SyncWritePrecondition");
      await this.request(
        "https://www.googleapis.com/upload/drive/v2/files/" +
          encodeURIComponent(file.id) +
          "?uploadType=media",
        {
          method: "PUT",
          headers: {
            ...headers,
            "Content-Type": "application/octet-stream",
            "If-Match": meta.etag,
          },
          body: content,
        }
      );
    } else {
      if (!createId) fail("SyncWritePrecondition");
      const boundary = "super_sync_" + createId.replace(/[^a-zA-Z0-9]/g, "");
      const body =
        "--" +
        boundary +
        "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
        JSON.stringify({
          id: createId,
          name,
          mimeType: "application/octet-stream",
        }) +
        "\r\n--" +
        boundary +
        "\r\nContent-Type: application/octet-stream\r\n\r\n" +
        content +
        "\r\n--" +
        boundary +
        "--";
      await this.request(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
        {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": "multipart/related; boundary=" + boundary,
          },
          body,
        }
      );
    }
  }
  async generateId() {
    const data = await this.json(
      "https://www.googleapis.com/drive/v3/files/generateIds?count=1&space=drive",
      { headers: this.headers }
    );
    if (!Array.isArray(data.ids) || typeof data.ids[0] !== "string")
      fail("SyncInvalidResponse");
    return data.ids[0];
  }
}
module.exports.GoogleDriveClient = GoogleDriveClient;
GoogleDriveClient.prototype.acquireLease = async function (file, owner) {
  const url =
    "https://www.googleapis.com/drive/v2/files/" + encodeURIComponent(file.id);
  const meta = await this.json(url + "?fields=id,etag,properties", {
    headers: this.headers,
  });
  const properties = meta.properties || [];
  const value = (key) =>
    properties.find(
      (item) => item.key === key && (item.visibility || "PRIVATE") === "PRIVATE"
    )?.value;
  const lock = value("locked");
  if (lock && lock !== "false" && value("superSyncOwner") !== owner) {
    let time;
    try {
      time = JSON.parse(lock);
    } catch {
      time = null;
    }
    if (!Number.isFinite(time) || Date.now() - time < 15 * 60 * 1000)
      fail("SyncRemoteLocked");
  }
  if (meta.id !== file.id || !meta.etag) fail("SyncWritePrecondition");
  const next = properties
    .filter(
      (item) =>
        !(
          (item.visibility || "PRIVATE") === "PRIVATE" &&
          ["locked", "superSyncOwner"].includes(item.key)
        )
    )
    .map(({ key, value, visibility = "PRIVATE" }) => ({
      key,
      value,
      visibility,
    }));
  next.push(
    { key: "locked", value: String(Date.now()), visibility: "PRIVATE" },
    { key: "superSyncOwner", value: owner, visibility: "PRIVATE" }
  );
  await this.request(url, {
    method: "PATCH",
    headers: {
      ...this.headers,
      "Content-Type": "application/json",
      "If-Match": meta.etag,
    },
    body: JSON.stringify({ properties: next }),
  });
  this.lease = { id: file.id, owner, renewedAt: Date.now() };
};
GoogleDriveClient.prototype.renewLease = async function () {
  if (this.lease && Date.now() - this.lease.renewedAt > 60000)
    await this.acquireLease({ id: this.lease.id }, this.lease.owner);
};
GoogleDriveClient.prototype.releaseLease = async function () {
  if (!this.lease) return;
  const lease = this.lease;
  // Cleanup must remain possible after cancellation of the sync request.
  const cleanup = new GoogleDriveClient({
    oauth: this.oauth,
    refreshToken: this.refreshToken,
    fetchImpl: this.fetch,
    timeout: 10000,
  });
  cleanup.headers = this.headers;
  try {
    const url =
      "https://www.googleapis.com/drive/v2/files/" +
      encodeURIComponent(lease.id);
    const meta = await cleanup.json(url + "?fields=id,etag,properties", {
      headers: cleanup.headers,
    });
    if (
      meta.id !== lease.id || !meta.etag ||
      !(meta.properties || []).some(
        (item) =>
          item.key === "superSyncOwner" &&
          item.value === lease.owner &&
          (item.visibility || "PRIVATE") === "PRIVATE"
      )
    )
      return;
    const properties = meta.properties.map(
      ({ key, value, visibility = "PRIVATE" }) => ({
        key,
        value: visibility === "PRIVATE" && key === "locked" ? "false" : value,
        visibility,
      })
    );
    await cleanup.request(url, {
      method: "PATCH",
      headers: {
        ...cleanup.headers,
        "Content-Type": "application/json",
        "If-Match": meta.etag,
      },
      body: JSON.stringify({ properties }),
    });
  } finally {
    this.lease = null;
  }
};
