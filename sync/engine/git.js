import GitAdapter from "@sync-engine/adapters/Git";
import Html, { parseByString } from "@sync-engine/serializers/Html";
import { Bookmark, Folder, ItemLocation } from "@sync-engine/Tree";
import { RemoteFileChangedError, MissingPermissionsError } from "../../vendor/floccus-source/src/errors/Error";
import { LIMITS, fail, normalizeUrl, parseXbel, serializeXbel } from "./tree.cjs";

function parseHtml(content) {
  if (!/^\s*<!DOCTYPE NETSCAPE-Bookmark-file-1>/i.test(content))
    fail("SyncInvalidFile");
  if (new TextEncoder().encode(content).length > LIMITS.bytes)
    fail("SyncFileTooLarge");
  let count = 0;
  function convert(items, depth) {
    if (depth > LIMITS.depth) fail("SyncTreeTooLarge");
    return items.map(item => {
      if (++count > LIMITS.nodes) fail("SyncTreeTooLarge");
      const data = { id: item.id, title: item.title };
      return item instanceof Folder
        ? { ...data, kind: "folder", children: convert(item.children, depth + 1) }
        : { ...data, kind: "bookmark", url: normalizeUrl(item.url) };
    });
  }
  try {
    return {
      kind: "folder",
      title: "",
      children: convert(parseByString(content), 1),
      highestId: Number(content.match(/<!---?\s*highestId\s*:\s*(\d+)\s*:/)?.[1] || 0),
    };
  } catch (error) {
    if (error.code) throw error;
    fail("SyncInvalidFile");
  }
}

function serializeHtml(tree, highestId) {
  function convert(item) {
    const data = { id: item.id, title: item.title, location: ItemLocation.SERVER };
    return item.kind === "folder"
      ? new Folder({ ...data, children: item.children.map(convert) })
      : new Bookmark({ ...data, url: item.url });
  }
  return '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n' +
    `<!--- highestId :${highestId}: for Floccus bookmark sync browser extension -->\n` +
    Html.serialize(convert(tree));
}

export function createGitClient(profile, signal) {
  const config = { ...GitAdapter.getDefaultValues(), ...profile };
  const id = config.bookmark_file;
  if (typeof id !== "string" || id.split("/").some(part => !part || /^(?:\.{1,2}|\.git)$/i.test(part) || part.includes("\\")))
    fail("SyncGitInvalidPath");
  if (config.bookmark_file_type !== "xbel" && config.bookmark_file_type !== "html")
    fail("SyncInvalidFile");
  const adapter = new GitAdapter(config);

  async function request(task) {
    if (signal?.aborted) fail("SyncCancelled");
    try {
      return await task();
    } catch (error) {
      if (error instanceof RemoteFileChangedError) fail("SyncGitRevisionChanged");
      if (error instanceof MissingPermissionsError) fail("SyncGitPermissions");
      if (error.code?.startsWith?.("Sync")) throw error;
      fail("SyncGitRequestFailed");
    }
  }
  const html = config.bookmark_file_type === "html";
  return {
    parse: html ? parseHtml : parseXbel,
    serialize: html ? serializeHtml : serializeXbel,
    async read() {
      const { content, revision } = await request(() => adapter.readSnapshot());
      return content === null ? { exists: false, revision } : { exists: true, id, content, revision };
    },
    async generateId() { return id; },
    write(file, payload, _name, _id, record) {
      return request(() => adapter.writeSnapshot(file.revision, payload, record));
    },
    contains: oid => request(() => adapter.snapshotContains(oid)),
    close: () => adapter.cleanupIndexedDB(),
  };
}
