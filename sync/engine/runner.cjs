const { GoogleDriveClient } = require("./google-drive.cjs");
const {
  LIMITS,
  normalizeUrl,
  parseXbel,
  serializeXbel,
  fromBrowserTree,
  fail,
} = require("./tree.cjs");
const {
  ROOT,
  copy,
  same,
  index,
  identify,
  merge,
  changes,
  guard,
} = require("./model.cjs");
const local = require("./local.cjs");
const embedded = require("./embedded.cjs");
const mapSettings = require("./map-settings.cjs");
const { normalizeRootTitles, protectRoot } = require("./root.cjs");
const { decodeBookmarks, encode, fingerprint, isPlainBookmarkFile } = require("./crypto.cjs");
const { validOptionalPassphrase } = require("../settings-profile.cjs");
function prepareRemote(input, previous) {
  const tree = copy(input),
    seen = new Set();
  tree.assignedIds = false;
  let high = Math.max(tree.highestId || 0, previous?.highestId || 0);
  function scan(folder) {
    for (const item of folder.children || []) {
      if (item.id !== undefined) {
        if (
          !/^-?\d+$/.test(String(item.id)) ||
          !Number.isSafeInteger(Number(item.id))
        )
          fail("SyncInvalidIds");
        if (String(item.id) !== String(Number(item.id)))
          tree.assignedIds = true;
        item.id = String(Number(item.id));
        if (item.id === "0" || seen.has(item.id)) fail("SyncDuplicateIds");
        seen.add(item.id);
        high = Math.max(high, Number(item.id));
      }
      if (item.kind === "folder") scan(item);
    }
  }
  scan(tree);
  if (!Number.isSafeInteger(high) || high < 0) fail("SyncInvalidIds");
  function assign(folder) {
    for (const item of folder.children || []) {
      if (item.id === undefined) {
        if (!Number.isSafeInteger(++high)) fail("SyncInvalidIds");
        item.id = String(high);
        tree.assignedIds = true;
      }
      if (item.kind === "folder") assign(item);
    }
  }
  assign(tree);
  tree.highestId = high;
  return tree;
}
function legacyBase(cache, hints, root) {
  if (!cache || String(cache.id) !== String(root)) return null;
  const used = new Set();
  function convert(folder) {
    return (folder.children || []).map((item) => {
      const id = hints[String(item.id)];
      if (
        id === undefined ||
        !/^-?\d+$/.test(String(id)) ||
        used.has(String(id))
      )
        fail("SyncMigrationMappings");
      used.add(String(id));
      const result = {
        kind: typeof item.url === "string" ? "bookmark" : "folder",
        id: String(id),
        title: String(item.title || ""),
      };
      if (result.kind === "bookmark") result.url = normalizeUrl(item.url);
      else result.children = convert(item);
      return result;
    });
  }
  return { kind: "folder", title: "", children: convert(cache) };
}
function locked(file) {
  if (!file.appProperties?.locked) return false;
  let value;
  try {
    value = JSON.parse(file.appProperties.locked);
  } catch {
    return true;
  }
  return (
    value !== false &&
    (!Number.isFinite(value) || Date.now() - value < 15 * 60 * 1000)
  );
}
function profileScope(profile, oauth) {
  // Category selection can change while the remote document stays the same.
  // Bookmark serialization options never change the settings document.
  if (profile.localRoot === "settings") return profile.type === "git"
    ? ["settings", "git", profile.bookmark_file, profile.url, profile.branch]
    : ["settings", "google-drive", profile.bookmark_file, profile.refreshToken, oauth.googleClientId];
  return profile.type === "git"
    ? [profile.localRoot, profile.bookmark_file, profile.url, profile.branch, profile.bookmark_file_type || "xbel"]
    : [profile.localRoot, profile.bookmark_file, profile.refreshToken, oauth.googleClientId];
}
function supportsOwnEngine(profile) {
  return (profile.type === "google-drive" || profile.type === "git");
}
async function synchronizeCore({
  api,
  id,
  profile,
  oauth,
  bookmarks,
  storage,
  settingsStorage,
  signal,
  legacy = {},
  client,
  owner,
  dryRun = false,
  progress = async () => {},
  validate = async () => {},
  acceptSettingsChange,
  updatedScope,
}) {
  if (!supportsOwnEngine(profile))
    fail("SyncUnsupportedProvider");
  const check = () => {
    if (signal?.aborted) fail("SyncCancelled");
  };
  const scope = await fingerprint(profileScope(profile, oauth));
  const git = profile.type === "git";
  const encryptionPassword = git ? profile.filePassphrase : profile.password;
  const parse = client?.parse || parseXbel;
  const serialize = client?.serialize || serializeXbel;
  let state = (await storage.load(id)) || { schema: 1, scope, backups: [] };
  if (state.schema !== 1) fail("SyncUnsupportedState");
  const scopeChanged = state.scope !== scope;
  if (scopeChanged) {
    if (state.journal) fail("SyncProfileChanged");
    state = {
      schema: 1,
      scope,
      backups: state.backups || [],
      leaseOwner: owner,
    };
  }
  client ||= new GoogleDriveClient({
    oauth,
    refreshToken: profile.refreshToken,
    signal,
  });
  if (profile.localRoot === "settings")
    return require("./settings.cjs").syncSettings({api,profile,id,client,storage,scope,signal,validate,acceptSettingsChange,updatedScope,progress,dryRun});
  if (git && !validOptionalPassphrase(encryptionPassword)) fail("UiInvalidConfig");
  const interrupted = state.journal;
  const file = await client.read(
    profile.bookmark_file,
    !dryRun && interrupted?.phase === "uploaded"
      ? { id: interrupted.fileId, content: interrupted.payload }
      : undefined
  );
  check();
  if (locked(file) && file.appProperties?.superSyncOwner !== owner)
    fail("SyncRemoteLocked");
  if (state.fileId && file.id !== state.fileId) fail("SyncRemoteReplaced");
  // Allow a first import from a plain file, but never silently accept a
  // replacement once this profile has confirmed an encrypted document.
  const previousRemote = state.backups?.[0];
  const encrypted = state.encrypted ?? (state.completedAt && previousRemote?.scope === scope &&
    previousRemote.remote?.content && !isPlainBookmarkFile(previousRemote.remote.content));
  if (encrypted && (!encryptionPassword || (file.exists && isPlainBookmarkFile(file.content)) ||
      isPlainBookmarkFile(interrupted?.payload)))
    fail("SyncEncryptionRequired");
  // Authenticate the checkpoint before any rebase can discard it. A failed
  // unlock must leave the original mapping and pending operations untouched.
  let interruptedText;
  if (interrupted && !dryRun) {
    const text = await decodeBookmarks(interrupted.payload, encryptionPassword, profile.bookmark_file);
    await embedded.verifyResume(interrupted, profile, text);
    interruptedText = text;
  }
  if (interrupted?.rejectedUrl && file.content === interrupted.payload)
    fail("SyncInvalidUrl");
  // Rebase a stale checkpoint only when no browser API operation is in doubt.
  // The expected local checkpoint is the merge base: using the remote target
  // here would mistake remote items not yet downloaded for local deletions.
  if (!dryRun && interrupted && !interrupted.pending &&
      interrupted.scope === scope &&
      interrupted.root === String(profile.localRoot) &&
      (interrupted.strategy === "default" || interrupted.rejectedUrl) &&
      (profile.strategy || "default") === interrupted.strategy) {
    const current = await local.read(bookmarks, interrupted.root, interrupted.mapSettings ? settingsStorage : undefined);
    const exactPayload = file.exists && file.id === interrupted.fileId &&
      file.content === interrupted.payload;
    const advancedAfterCommit = git && file.exists && !exactPayload && interrupted.gitCommit &&
      await client.contains(interrupted.gitCommit);
    const noGitPushAttempted = git && interrupted.phase === "planned" && !interrupted.gitCommit;
    const corrected = interrupted.rejectedUrl && interrupted.phase === "applying" &&
      file.exists && file.id === interrupted.fileId && !exactPayload;
    if (corrected || advancedAfterCommit || noGitPushAttempted || !same(current, interrupted.expectedLocal)) {
      const committed = exactPayload || advancedAfterCommit || corrected;
      const untouched = interrupted.phase === "planned" &&
        (interrupted.before.exists === false ? !file.exists :
          file.id === interrupted.before.id && file.content === interrupted.before.content);
      if (committed) {
        if (!isPlainBookmarkFile(interrupted.payload) && isPlainBookmarkFile(file.content))
          fail("SyncEncryptionRequired");
        function canonical(node) {
          const result = copy(node);
          if (node !== interrupted.expectedLocal) {
            const id = interrupted.mapping[node.id];
            if (id === undefined) fail("SyncRecoveryConflict");
            result.id = id;
          }
          if (node.children) result.children = node.children.map(canonical);
          return result;
        }
        state.tree = canonical(interrupted.expectedLocal);
        state.mapping = copy(interrupted.mapping);
        state.highestId = interrupted.highestId;
        state.fileId = interrupted.fileId;
        state.encrypted = !isPlainBookmarkFile(interrupted.payload);
      }
      if (committed || untouched || noGitPushAttempted) {
        // Persist the rebase before planning, so another interruption is safe.
        await validate();
        state.journal = null;
        await storage.save(id, copy(state));
      }
    }
  }
  const save = async (journal) => {
    await validate();
    await client.renewLease?.();
    state.journal = journal;
    await storage.save(id, copy(state));
  };
  if (!state.journal) {
    const session = profile.localRoot === "tabs" ? await bookmarks.prepareSession?.(id, state) : null;
    const before = await local.read(bookmarks, profile.localRoot, settingsStorage);
    check();
    const hints = scopeChanged ? {} : legacy.mapping || {};
    let knownHigh = state.highestId || 0;
    for (const value of Object.values(hints))
      if (Number.isSafeInteger(Number(value)))
        knownHigh = Math.max(knownHigh, Number(value));
    const document = embedded.split(file.exists
      ? await decodeBookmarks(file.content, encryptionPassword, profile.bookmark_file) : "");
    const remote = file.exists
      ? prepareRemote(
          mapSettings.parse(
            document.text,
            parse
          ),
          { ...state, highestId: knownHigh }
        )
      : { kind: "folder", title: "", children: [], highestId: 0 };
    const previous = session?.restored ? {...state, ...session.restored} : state.tree
      ? state
      : {
          tree: scopeChanged
            ? null
            : legacyBase(legacy.cache, hints, profile.localRoot),
          mapping: hints,
          highestId: remote.highestId,
        };
    const originalRemote = copy(remote);
    if (String(profile.localRoot) === "0") {
      normalizeRootTitles(remote, before, previous.mapping || hints);
      normalizeRootTitles(previous.tree, before, previous.mapping || hints);
    }
    const identified = identify(before, remote, previous, session?.restored ? {} : hints);
    const target = merge(
      previous.tree,
      identified.local,
      remote,
      profile.strategy || "default"
    );
    if (String(profile.localRoot) === "0") protectRoot(target, identified.local);
    if (Object.keys(index(target).nodes).length > LIMITS.nodes)
      fail("SyncTreeTooLarge");
    guard(identified.local, target, profile.failsafe !== false);
    guard(remote, target, profile.failsafe !== false);
    const localChanges = changes(identified.local, target),
      remoteChanges = changes(originalRemote, target);
    const preferences = await embedded.plan(api,profile,state,document.content,dryRun);
    const encryptExisting = Boolean(encryptionPassword && isPlainBookmarkFile(file.content));
    bookmarks.validateTarget?.(target, identified.local);
    if (dryRun)
      return {
        local: localChanges.total + (preferences.stats?.local || 0),
        server: remoteChanges.total + (preferences.stats?.server || 0) || Number(encryptExisting),
        initial: !previous.tree,
      };
    const rewriteTree = !file.exists || remoteChanges.total > 0 || remote.assignedIds;
    const serialized = embedded.append(rewriteTree
      ? mapSettings.append(serialize(target, identified.highestId), target)
      : document.text, preferences.content);
    // Persist generated IDs and encryption upgrades even if the semantic diff is empty.
    const needsRemote = rewriteTree || preferences.upload || encryptExisting;
    const outgoing = needsRemote && !preferences.upload && document.content && (!profile.includeSettings || profile.strategy === "slave")
      ? await embedded.scrub(serialized,profile) : serialized;
    const payload = needsRemote
      ? await encode(outgoing, encryptionPassword)
      : file.content;
    if (new TextEncoder().encode(payload).length > LIMITS.bytes)
      fail("SyncFileTooLarge");
    const createId = !file.exists ? await client.generateId() : null;
    const backup = {
      at: Date.now(),
      scope,
      local: before,
      remote: file.exists
        ? { id: file.id, content: file.content, revision: file.revision }
        : null,
    };
    state.migrationBackup ||= backup;
    state.backups = [backup, ...(state.backups || [])].slice(0, 2);
    await save({
      phase: "planned",
      ...(session?.token && {tabSession:session.token}),
      scope,
      owner,
      root: String(profile.localRoot),
      target,
      highestId: identified.highestId,
      mapping: identified.mapping,
      mapSettings: Boolean(settingsStorage),
      preferences: preferences.step,
      expectedLocal: before,
      pending: null,
      strategy: profile.strategy || "default",
      before: file.exists
        ? { id: file.id, content: file.content }
        : { exists: false },
      fileId: file.id || createId,
      payload,
      needsRemote,
      stats: { local: localChanges, remote: remoteChanges },
      createdAt: Date.now(),
    });
  }
  const journal = state.journal;
  const journalSettings = journal.mapSettings ? settingsStorage : undefined;
  if (journal.strategy !== (profile.strategy || "default"))
    fail("SyncRecoveryDirection");
  if (journal.scope !== scope || journal.root !== String(profile.localRoot))
    fail("SyncProfileChanged");
  if (!dryRun && journal.paused) {
    delete journal.paused;
    await save(journal);
  }
  if (dryRun)
    return {
      local: 1,
      server: journal.phase === "planned" ? 1 : 0,
      initial: false,
    };
  check();
  // A write may have committed before the worker stopped. Identify it by the
  // exact persisted payload and file ID, not by a retry that could duplicate it.
  const alreadyWritten =
    file.exists &&
    file.id === journal.fileId &&
    file.content === journal.payload;
  if (!alreadyWritten) {
    if (
      journal.phase !== "planned" ||
      (journal.before.exists === false
        ? file.exists
        : file.id !== journal.before.id ||
          file.content !== journal.before.content)
    )
      fail("SyncRecoveryConflict");
    if (!same(await local.read(bookmarks, journal.root, journalSettings), journal.expectedLocal))
      fail("SyncLocalTreeChanged");
    if (journal.needsRemote) {
      try {
        await validate();
        try { await embedded.verify(api, profile, journal.preferences, false); }
        catch (error) { await save(null); throw error; }
        if (journal === interrupted && interruptedText) {
          const clean = await embedded.scrub(interruptedText,profile);
          if (clean !== interruptedText) {
            journal.payload = await encode(clean,encryptionPassword);
            if (new TextEncoder().encode(journal.payload).length > LIMITS.bytes) fail("SyncFileTooLarge");
            delete journal.gitCommit;
            await save(journal);
          }
        }
        // An interrupted plaintext write may predate the password configured now.
        if (encryptionPassword && isPlainBookmarkFile(journal.payload)) {
          const payload = await encode(journal.payload, encryptionPassword);
          if (new TextEncoder().encode(payload).length > LIMITS.bytes) fail("SyncFileTooLarge");
          journal.payload = payload;
          delete journal.gitCommit;
          await save(journal);
        }
        await client.write(
          file,
          journal.payload,
          profile.bookmark_file,
          journal.fileId,
          git ? async (oid) => {
            check();
            journal.gitCommit = oid;
            await save(journal);
          } : undefined
        );
      } catch (error) {
        // Definitive precondition failures made no changes: allow a fresh plan.
        if (git && error.code === "SyncGitRevisionChanged") {
          await save(null);
        } else if (
          error.code === "SyncWritePrecondition" ||
          (error.status === 412 && error.requestStage === "upload")
        ) {
          const latest = await client
            .read(profile.bookmark_file)
            .catch(() => null);
          if (latest && latest.content !== journal.payload) {
            state.journal = null;
            await storage.save(id, state);
          }
        }
        throw error;
      }
      // Once Drive accepts the upload, a lagging read must only retry
      // verification. Persist that before reading the file again.
      journal.phase = "uploaded";
      await save(journal);
    } else fail("SyncRecoveryConflict");
  }
  if (git && !journal.gitCommit && file.revision) {
    journal.gitCommit = file.revision;
    await save(journal);
  }
  async function confirmRemote(expected) {
    const remote = await client.read(profile.bookmark_file, expected);
    if (remote.exists && remote.id === journal.fileId) {
      if (remote.content === journal.payload) return remote;
      // A later push can replace the payload after our commit was accepted.
      // Keep the checkpoint so the next Git attempt rebases from verified local progress.
      if (git && journal.strategy === "default" && !journal.pending &&
          journal.gitCommit && await client.contains(journal.gitCommit))
        fail("SyncGitRevisionChanged");
    }
    fail("SyncRecoveryConflict");
  }
  const confirmedRemote = await confirmRemote(journal.phase === "uploaded"
    ? { id: journal.fileId, content: journal.payload }
    : undefined);
  if (!dryRun && client.acquireLease && !client.lease)
    await client.acquireLease(confirmedRemote, owner);
  check();
  journal.phase = "applying";
  await save(journal);
  await progress(0.6);
  await local.apply({ bookmarks, settingsStorage: journalSettings, journal, save, signal, validate });
  check();
  await confirmRemote();
  const finalLocal = await local.read(bookmarks, journal.root, journalSettings);
  if (!same(finalLocal, journal.expectedLocal)) fail("SyncLocalTreeChanged");
  const verified = identify(finalLocal, journal.target, {
    tree: journal.target,
    mapping: journal.mapping,
    highestId: journal.highestId,
  });
  bookmarks.normalizeVerified?.(verified.local,journal.target);
  if (changes(verified.local, journal.target).total)
    fail("SyncLocalTreeChanged");
  // Bookmarks are verified. A concurrent settings edit must be replanned
  // against the previous settings base, without replaying the bookmark writes.
  let reload, preferencesError;
  try {
    reload = await embedded.finish(api,profile,state,journal.preferences,async () => {
      check();
      await validate();
    }, acceptSettingsChange);
  } catch (error) {
    if (!["SyncSettingsChanged","SyncSettingsConsent","SyncProfileChanged"].includes(error.code)) throw error;
    preferencesError = error;
  }
  if (journal.tabSession) state.tabSession = journal.tabSession;
  state.tree = journal.target;
  state.mapping = journal.mapping;
  state.highestId = journal.highestId;
  state.fileId = journal.fileId;
  state.encrypted = !isPlainBookmarkFile(journal.payload);
  state.scope = updatedScope?.() || scope;
  state.completedAt = Date.now();
  state.journal = null;
  state.history = [
    ...(state.history || []),
    { at: state.completedAt, status: "success", stats: journal.stats },
  ].slice(-30);
  await validate();
  await storage.save(id, state);
  if (preferencesError) throw preferencesError;
  await progress(1);
  return { ...journal.stats, resumed: alreadyWritten, ...(reload ? {reload:true} : {}) };
}
async function synchronizeDrive(input) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await synchronizeCore(input);
    } catch (error) {
      const { profile } = input;
      if (error.code !== "SyncLocalTreeChanged" || attempt >= 2 || input.dryRun ||
          ["tabs", "settings"].includes(profile.localRoot) ||
          (profile.strategy || "default") !== "default") throw error;
      if (input.signal?.aborted) fail("SyncCancelled");
      await input.validate?.();
      // Reuse the Drive lease. The core rechecks both snapshots before rebasing.
      const journal = (await input.storage.load(input.id))?.journal;
      if (!journal || journal.pending || journal.paused) throw error;
    }
  }
}
async function synchronize(input) {
  if (!supportsOwnEngine(input.profile) || (input.profile.localRoot === "settings" && !input.api)) fail("SyncUnsupportedProvider");
  if (input.profile.type === "git") {
    if (!input.client) fail("SyncUnsupportedProvider");
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          return await synchronizeCore(input);
        } catch (error) {
          if (attempt >= 2 || error.code !== "SyncGitRevisionChanged") throw error;
        }
      }
    } finally {
      await input.client.close?.();
    }
  }
  const client =
    input.client ||
    new GoogleDriveClient({
      oauth: input.oauth,
      refreshToken: input.profile.refreshToken,
      signal: input.signal,
    });
  if (input.dryRun || !client.acquireLease)
    return synchronizeDrive({ ...input, client });
  const scope = await fingerprint(profileScope(input.profile, input.oauth));
  const state = (await input.storage.load(input.id)) || {
    schema: 1,
    scope,
    backups: [],
  };
  if (state.journal && state.scope !== scope) fail("SyncProfileChanged");
  if (state.schema !== 1) fail("SyncUnsupportedState");
  const owner = state.leaseOwner || state.journal?.owner || crypto.randomUUID();
  await input.storage.save(input.id, { ...state, leaseOwner: owner });
  try {
    const file = await client.read(input.profile.bookmark_file);
    if (file.exists) await client.acquireLease(file, owner);
    return await synchronizeDrive({ ...input, client, owner });
  } finally {
    try {
      await client.releaseLease();
    } catch {
      /* Lease expiry protects a network-interrupted cleanup. */
    }
  }
}
module.exports = { synchronize, prepareRemote, legacyBase, profileScope, supportsOwnEngine };
