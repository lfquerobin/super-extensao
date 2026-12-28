const { test } = require('node:test');
const assert = require('node:assert/strict');
const { synchronize } = require('../sync/engine/runner.cjs');
const { serializeXbel, parseXbel } = require('../sync/engine/tree.cjs');
const { index, merge, changes, identify } = require('../sync/engine/model.cjs');
const { encode, decode } = require('../sync/engine/crypto.cjs');
const { apply } = require('../sync/engine/local.cjs');
const mapSettings = require('../sync/engine/map-settings.cjs');
const clone = value => JSON.parse(JSON.stringify(value));
const bookmark = (id, title, url = 'https://' + title + '.test') => ({ kind: 'bookmark', id, title, url: new URL(url).href });
const folder = (id, title, children = []) => ({ kind: 'folder', id, title, children });
const root = children => folder('root', '', children);
function device(initial) {
  let tree = clone(initial), nextId = 100;
  const calls = [];
  function get(id, node = tree) { if (node.id === id) return node; for (const child of node.children || []) { const found = get(id, child); if (found) return found; } }
  function parent(id, node = tree) { if (node.children?.some(child => child.id === id)) return node; for (const child of node.children || []) { const found = parent(id, child); if (found) return found; } }
  const api = {
    async getSubTree(id) { return get(id) ? [clone(get(id))] : []; },
    async create(data) { calls.push(['create', clone(data)]); const item = data.url === undefined ? folder(String(++nextId), data.title) : bookmark(String(++nextId), data.title, data.url); get(data.parentId).children.splice(data.index, 0, item); return clone(item); },
    async update(id, data) { calls.push(['update', id, data]); Object.assign(get(id), data); return clone(get(id)); },
    async move(id, data) { calls.push(['move', id, data]); const item = get(id), old = parent(id); old.children.splice(old.children.indexOf(item), 1); get(data.parentId).children.splice(data.index, 0, item); return clone(item); },
    async remove(id) { calls.push(['remove', id]); const item = get(id); if (item.children?.length) throw Error('Folder not empty'); const old = parent(id); old.children.splice(old.children.indexOf(item), 1); },
  };
  return { api, calls, get tree() { return tree; }, edit(fn) { fn(tree); } };
}
function drive(initial, options = {}) {
  let file = initial ? { exists: true, id: 'file', content: serializeXbel(initial, 20), revision: '1' } : { exists: false, content: null };
  const calls = [];
  return {
    calls,
    async read() { return clone(file); },
    async generateId() { return 'new-file'; },
    async write(before, content, name, id) {
      calls.push({ before, content, name, id });
      if (before.content !== file.content) throw Object.assign(Error('SyncRemoteFileChanged'), { code: 'SyncRemoteFileChanged' });
      file = { exists: true, id: before.id || id, content, revision: String(Number(file.revision || 0) + 1) };
      if (options.afterWrite) await options.afterWrite();
      return clone(file);
    },
    edit(fn) { const tree = parseXbel(file.content); fn(tree); file.content = serializeXbel(tree, 30); file.revision = String(Number(file.revision) + 1); },
    get file() { return file; },
  };
}
function setup(localTree, remoteTree, extra = {}) {
  const d = device(localTree), remote = drive(remoteTree, extra), data = {}, writes = [];
  const storage = { async load(id) { return clone(data[id] || null); }, async save(id, value) { data[id] = clone(value); writes.push(clone(value)); if (extra.onSave) await extra.onSave(value); } };
  const args = { id: 'profile', profile: { type: 'google-drive', localRoot: localTree.id, bookmark_file: 'bookmarks.xbel', refreshToken: 'private', failsafe: true }, oauth: { googleClientId: 'id' }, bookmarks: d.api, storage, client: remote };
  return { d, remote, data, writes, args, run: overrides => synchronize({ ...args, ...overrides }) };
}
function content(tree) { return tree.children.map(node => ({ kind: node.kind, title: node.title, ...(node.kind === 'bookmark' ? { url: node.url } : { children: content(node) }) })); }
for (const type of ['git','google-drive']) {
  test(type+' refuses plaintext replacement after an encrypted sync, even if the password was removed',async()=>{
    const f=setup(folder('1','Local',[bookmark('2','one')]),root([]));
    const profile={...f.args.profile,type,...(type==='git'
      ? {url:'https://git.test/repo.git',branch:'main',filePassphrase:'file password'}
      : {password:'file password'})};
    await f.run({profile});
    const previous=clone(f.data.profile);
    f.remote.file.content=serializeXbel(root([bookmark('5','foreign')]),5);
    for (const dryRun of [true,false]) for (const retain of [true,false]) {
      const changed=retain?profile:{...profile,password:'',filePassphrase:''};
      await assert.rejects(f.run({profile:changed,dryRun}),/SyncEncryptionRequired/);
      assert.deepEqual(f.data.profile,previous);
      assert.equal(f.remote.calls.length,1);
      assert.equal(f.d.calls.length,0);
    }
  });
}
test('a rejected URL is not retried until corrected and an earlier download is retained',async()=>{
  const f=setup(folder('1','Local'),root([bookmark('2','one'),bookmark('3','two')]));
  const create=f.d.api.create;
  let attempts=0;
  f.d.api.create=async data=>{
    if(data.url==='https://two.test/') {attempts++;throw Error('Invalid URL.');}
    return create(data);
  };
  await assert.rejects(f.run(),/SyncInvalidUrl/);
  assert.equal(f.data.profile.journal.paused,true);
  await assert.rejects(f.run(),/SyncInvalidUrl/);
  assert.equal(attempts,1);
  f.remote.edit(tree=>tree.children[1].url='https://fixed.test/');
  await f.run();
  assert.deepEqual(f.d.tree.children.map(x=>x.url),['https://one.test/','https://fixed.test/']);
  assert.equal(f.d.calls.length,2);
});
test('wrong password cannot discard a checkpoint when local edits require a rebase',async()=>{
  let interrupted=false;
  const f=setup(folder('1','Local',[bookmark('2','one')]),root([]),{afterWrite(){
    if (!interrupted) {interrupted=true;throw Error('lost confirmation');}
  }});
  const profile={...f.args.profile,password:'original'};
  await assert.rejects(f.run({profile}),/lost confirmation/);
  const checkpoint=clone(f.data.profile);
  f.d.edit(tree=>tree.children.push(bookmark('3','two')));
  await assert.rejects(f.run({profile:{...profile,password:'wrong'}}),/SyncDecryptionFailed/);
  assert.deepEqual(f.data.profile,checkpoint);
  await f.run({profile});
  assert.equal(f.data.profile.journal,null);
});
function mapStorage(values = {}) {
  return {
    values,
    async getKeys() { return Object.keys(values); },
    async get(keys) { return Object.fromEntries(keys.map(key => [key, values[key]])); },
    async set(updates) { Object.assign(values, updates); },
  };
}

test("folder styles and opening counts sync by canonical ID, including independent edits", async () => {
  const a=setup(root([folder('folder-a','Work',[bookmark('item-a','same')])]),null);
  const b=setup(folder('receiver',''),null);
  const styles='superBookmarkMap/folderStyles', counts='superBookmarkMap/openCounts';
  const aSettings=mapStorage({[styles]:{'folder-a':{icon:'star',color:'Blue'}},[counts]:{'item-a':2}});
  const bSettings=mapStorage();
  await a.run({settingsStorage:aSettings});
  await b.run({settingsStorage:bSettings,client:a.remote});
  const [received]=b.d.tree.children, [item]=received.children;
  assert.deepEqual(bSettings.values[styles][received.id],{icon:'star',color:'Blue'});
  assert.equal(bSettings.values[counts][item.id],2);
  aSettings.values[styles]['folder-a'].color='Pink';
  bSettings.values[styles][received.id].icon='heart';
  aSettings.values[counts]['item-a']=3;
  bSettings.values[counts][item.id]=4;
  await a.run({settingsStorage:aSettings});
  await b.run({settingsStorage:bSettings,client:a.remote});
  await a.run({settingsStorage:aSettings});
  assert.deepEqual(aSettings.values[styles]['folder-a'],{icon:'heart',color:'Pink'});
  assert.equal(aSettings.values[counts]['item-a'],5);
  assert.equal(bSettings.values[counts][item.id],5);
});

for (const type of ['google-drive', 'git']) {
  test(`${type} synchronizes map preferences by ID, including resets and identical bookmarks`, async () => {
    const a = setup(root([folder('a', 'Folder', [bookmark('one', 'same'), bookmark('two', 'same')]), folder('b', 'Destination')]), null);
    const b = setup(folder('receiver', ''), null);
    const aSettings = mapStorage({
      'superBookmarkMap/order/root': 'folder',
      'superBookmarkMap/order/a': 'recursive',
      'superBookmarkMap/private/one': true,
      'superBookmarkMap/private/b': true,
      'superBookmarkMap/appearance/blur': 14,
    });
    const bSettings = mapStorage({ 'superBookmarkMap/appearance/blur': 4 });
    const client = type === 'git' ? {
      ...a.remote,
      async write(before, payload, name, id, record) {
        await record('new-commit');
        return a.remote.write(before, payload, name, id);
      },
      async contains() { return false; },
    } : a.remote;
    const run = (device, settingsStorage, extra = {}) => device.run({
      client, settingsStorage,
      profile: {
        ...device.args.profile, type,
        url: 'https://git.test/repo.git', branch: 'main',
        ...(type === 'google-drive' ? { password: 'encrypted map' } : {}),
        ...extra,
      },
    });
    await run(a, aSettings);
    if (type === 'google-drive') {
      assert.doesNotMatch(client.file.content, /bookmark-map|recursive/);
      const plain = await decode(client.file.content, 'encrypted map', a.args.profile.bookmark_file);
      assert.match(plain, /bookmark-map v1/);
    }
    await run(b, bSettings);
    const [received, destination] = b.d.tree.children;
    const [one, two] = received.children;
    assert.equal(bSettings.values['superBookmarkMap/order/receiver'], 'folder');
    assert.equal(bSettings.values['superBookmarkMap/order/' + received.id], 'recursive');
    assert.equal(bSettings.values['superBookmarkMap/private/' + one.id], true);
    assert.equal(bSettings.values['superBookmarkMap/private/' + two.id], undefined);
    assert.equal(bSettings.values['superBookmarkMap/private/' + destination.id], true);
    assert.equal(bSettings.values['superBookmarkMap/appearance/blur'], 4);

    // Move and rename one occurrence, and reset the other preference on a different device.
    await b.d.api.move(one.id, { parentId: destination.id, index: 0 });
    await b.d.api.update(one.id, { title: 'Renamed' });
    await aSettings.set({ 'superBookmarkMap/order/a': 'manual' });
    await run(b, bSettings);
    await run(a, aSettings);
    await run(b, bSettings);
    assert.deepEqual(a.d.tree.children[1].children, [bookmark('one', 'Renamed', 'https://same.test/')]);
    assert.equal(aSettings.values['superBookmarkMap/private/one'], true);
    assert.equal(bSettings.values['superBookmarkMap/order/' + received.id], 'manual');

    // Verify-only detects a change to preferences without touching bookmarks or files.
    delete bSettings.values['superBookmarkMap/private/' + one.id];
    const writes = a.remote.calls.length;
    assert.deepEqual(await b.run({
      profile: { ...b.args.profile, type, url: 'https://git.test/repo.git', branch: 'main',
        ...(type === 'google-drive' ? { password: 'encrypted map' } : {}) },
      client, settingsStorage: bSettings, dryRun: true,
    }), { local: 0, server: 1, initial: false });
    assert.equal(a.remote.calls.length, writes);
    await run(b, bSettings, { strategy: 'overwrite' });
    await run(a, aSettings, { strategy: 'slave' });
    assert.equal(aSettings.values['superBookmarkMap/private/one'], false);
    const settled = a.remote.calls.length;
    await run(a, aSettings);
    await run(b, bSettings);
    assert.equal(a.remote.calls.length, settled);
  });
}

test('a preference checkpoint recovers when local storage commits but loses the response', async () => {
  const a = setup(root([bookmark('a', 'same')]), null);
  const b = setup(root([bookmark('b', 'same')]), null);
  const aSettings = mapStorage({ 'superBookmarkMap/private/a': true });
  const bSettings = mapStorage();
  await a.run({ settingsStorage: aSettings });
  const save = bSettings.set;
  let writes = 0;
  bSettings.set = async (values) => {
    writes++;
    await save(values);
    throw Error('storage response lost');
  };
  const run = () => b.run({ client: a.remote, settingsStorage: bSettings });
  await assert.rejects(run, { code: 'SyncLocalWriteFailed' });
  assert.equal(b.data.profile.journal.pending.type, 'settings');
  await run();
  assert.equal(writes, 1);
  assert.equal(bSettings.values['superBookmarkMap/private/b'], true);
  assert.equal(b.d.calls.length, 0);
  assert.equal(b.data.profile.journal, null);
});

test('a failed preference response never overwrites an unrelated local edit during recovery', async () => {
  const a = setup(root([bookmark('a', 'one'), bookmark('b', 'two')]), null);
  const b = setup(root([bookmark('c', 'one'), bookmark('d', 'two')]), null);
  const aSettings = mapStorage({ 'superBookmarkMap/private/a': true });
  const bSettings = mapStorage();
  await a.run({ settingsStorage: aSettings });
  const save = bSettings.set;
  let writes = 0;
  bSettings.set = async (values) => {
    writes++;
    await save(values);
    bSettings.values['superBookmarkMap/private/d'] = true;
    throw Error('storage response lost');
  };
  const run = () => b.run({ client: a.remote, settingsStorage: bSettings });
  await assert.rejects(run, { code: 'SyncLocalWriteFailed' });
  await run();
  assert.equal(writes, 1);
  await a.run({ settingsStorage: aSettings });
  assert.equal(aSettings.values['superBookmarkMap/private/b'], true);
});

test('map settings merge independently and reject competing changes to the same policy', () => {
  const base = root([folder('1', 'Folder')]);
  const left = clone(base), right = clone(base);
  left.children[0].openPrivately = true;
  right.children[0].orderMode = 'folder';
  const merged = merge(base, left, right).children[0];
  assert.equal(merged.openPrivately, true);
  assert.equal(merged.orderMode, 'folder');
  left.children[0].orderMode = 'recursive';
  assert.throws(() => merge(base, left, right), { code: 'SyncConflict' });
});

test('the HTML trailer leaves the bookmark document intact and rejects invalid metadata', () => {
  const html = '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><DT><A ID="1" HREF="https://same.test/">same</A></DL>';
  const tree = root([bookmark('1', 'same')]);
  tree.children[0].openPrivately = true;
  const text = mapSettings.append(html, tree);
  const parse = content => {
    assert.equal(content, html);
    return root([bookmark('1', 'same')]);
  };
  assert.deepEqual(mapSettings.parse(text, parse), tree);
  assert.throws(() => mapSettings.parse(text.replace('true,null', 'true,"recursive"'), parse), { code: 'SyncInvalidFile' });
  assert.throws(() => mapSettings.parse(text.replace('map v1', 'map v2'), parse), { code: 'SyncInvalidFile' });
});
test('Git replans after a competing push and reports a same-field conflict without writing', async () => {
  const f = setup(root([bookmark('a', 'seed')]), root([bookmark('1', 'seed')]));
  const profile = { ...f.args.profile, type: 'git', url: 'https://git.test/repo.git', branch: 'main', password: 'git credential' };
  let compete;
  const client = {
    ...f.remote,
    async write(before, payload, name, id, record) {
      await record('candidate');
      if (compete) {
        compete();
        compete = undefined;
        throw Object.assign(Error('branch changed'), { code: 'SyncGitRevisionChanged' });
      }
      return f.remote.write(before, payload, name, id);
    },
    async contains() { return false; },
  };
  const run = () => f.run({ profile, client });
  await run();
  f.d.edit(tree => { tree.children[0].title = 'local'; });
  compete = () => f.remote.edit(tree => { tree.children[0].url = 'https://remote.test/'; });
  await run();
  assert.equal(f.d.tree.children[0].title, 'local');
  assert.equal(f.d.tree.children[0].url, 'https://remote.test/');

  f.d.edit(tree => { tree.children[0].title = 'left'; });
  compete = () => f.remote.edit(tree => { tree.children[0].title = 'right'; });
  const pushes = f.remote.calls.length;
  await assert.rejects(run, { code: 'SyncConflict' });
  assert.equal(f.remote.calls.length, pushes);
  assert.equal(f.d.tree.children[0].title, 'left');
  assert.equal(parseXbel(f.remote.file.content).children[0].title, 'right');
});

test('Git recognizes a recorded push after the response is lost and another writer advances the branch', async () => {
  const f = setup(root([bookmark('a', 'seed')]), root([bookmark('1', 'seed')]));
  const profile = { ...f.args.profile, type: 'git', url: 'https://git.test/repo.git', branch: 'main' };
  let loseResponse = true;
  const client = {
    ...f.remote,
    async write(before, payload, name, id, record) {
      await record('accepted');
      await f.remote.write(before, payload, name, id);
      if (loseResponse) {
        loseResponse = false;
        f.remote.edit(tree => tree.children.push(bookmark('30', 'other')));
        throw Object.assign(Error('connection lost'), { code: 'SyncGitRequestFailed' });
      }
    },
    async contains(oid) { return oid === 'accepted'; },
  };
  const run = () => f.run({ profile, client });
  await run();
  f.d.edit(tree => tree.children.push(bookmark('b', 'mine')));
  await assert.rejects(run, { code: 'SyncGitRequestFailed' });
  assert.equal(f.data.profile.journal.gitCommit, 'accepted');
  await run();
  assert.equal(f.remote.calls.length, 1);
  assert.deepEqual(f.d.tree.children.map(item => item.title), ['seed', 'mine', 'other']);
  assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
});

for (const stage of ['after upload', 'after local apply']) {
  test(`encrypted Git sync retries when another device advances the file ${stage}`, async () => {
    const f = setup(root([bookmark('a', 'seed')]), root([bookmark('1', 'remote-seed')]));
    const password = 'test Git encryption password';
    const profile = { ...f.args.profile, type: 'git', url: 'https://git.test/repo.git', branch: 'main', filePassphrase: password };
    let advanced = false;
    const client = {
      ...f.remote,
      async read() {
        const phase = f.data.profile?.journal?.phase;
        if (!advanced && phase === (stage === 'after upload' ? 'uploaded' : 'applying')) {
          advanced = true;
          assert.equal(f.d.calls.length, stage === 'after upload' ? 0 : 1);
          const previous = await f.remote.read();
          const tree = parseXbel(await decode(previous.content, password, profile.bookmark_file));
          tree.children.push(bookmark('30', 'other-device'));
          f.remote.file.content = await encode(serializeXbel(tree, 30), password);
          f.remote.file.revision = '3';
        }
        return f.remote.read();
      },
      async write(before, payload, name, id, record) {
        await record('accepted');
        return f.remote.write(before, payload, name, id);
      },
      async contains(oid) { return advanced && oid === 'accepted'; },
    };
    await f.run({ profile, client });
    assert.ok(advanced);
    assert.equal(f.remote.calls.length, 1);
    assert.equal(f.data.profile.journal, null);
    assert.deepEqual(f.d.tree.children.map(item => item.title).sort(), ['other-device', 'remote-seed', 'seed']);
  });
}

test('Drive treats the Edge rewrite of a Chromium bookmark as the same address', async () => {
  const f = setup(root([bookmark('a', 'Settings', 'edge://settings/privacy')]),
    root([bookmark('1', 'Settings', 'chrome://settings/privacy')]));
  await f.run();
  await f.run();
  assert.equal(f.d.tree.children.length, 1);
  assert.equal(f.d.calls.length, 0);
  assert.equal(parseXbel(f.remote.file.content).children[0].url, 'chrome://settings/privacy');
});
test('first synchronization merges both sides, preserves IDs and backs up before writing', async () => {
  const f = setup(root([bookmark('a', 'local')]), root([bookmark('1', 'remote')]));
  await f.run();
  assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
  assert.equal(f.d.tree.children.length, 2);
  assert.equal(f.data.profile.migrationBackup.local.children[0].id, 'a');
  assert.equal(f.data.profile.migrationBackup.remote.id, 'file');
  assert.ok(f.writes[0].journal && f.writes[0].backups.length);
  const calls = f.d.calls.length, uploads = f.remote.calls.length;
  await f.run();
  assert.equal(f.d.calls.length, calls); assert.equal(f.remote.calls.length, uploads);
});
test('a new file is created once and local duplicates remain separate occurrences', async () => {
  const f = setup(root([bookmark('a', 'same'), bookmark('b', 'same')]), null);
  await f.run(); await f.run();
  assert.equal(f.remote.calls.length, 1);
  assert.equal(parseXbel(f.remote.file.content).children.length, 2);
  assert.notEqual(parseXbel(f.remote.file.content).children[0].id, parseXbel(f.remote.file.content).children[1].id);
});
test('edits, moves, reorders and small deletions propagate in both directions', async () => {
  const items = Array.from({ length: 8 }, (_, i) => bookmark(String(i + 1), 'item' + i));
  const f = setup(root([folder('f', 'Folder', items.map((item, n) => ({ ...item, id: 'l' + n })))]), root([folder('20', 'Folder', items)]));
  await f.run();
  f.d.edit(tree => { const list = tree.children[0].children; list[0].title = 'changed'; tree.children.push(list.splice(1, 1)[0]); list.splice(2, 1); list.reverse(); });
  await f.run();
  assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
  f.remote.edit(tree => { tree.children[0].title = 'Renamed'; tree.children[0].children[0].url = 'https://edited.test'; });
  await f.run();
  assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
});
test('disjoint concurrent edits merge and same-field conflicts stop before any write', async () => {
  const f = setup(root([bookmark('local', 'one')]), root([bookmark('1', 'one')]));
  await f.run(); f.d.edit(tree => { tree.children[0].title = 'local title'; });
  f.remote.edit(tree => { tree.children[0].url = 'https://remote.test'; });
  await f.run();
  assert.equal(f.d.tree.children[0].url, 'https://remote.test/');
  f.d.edit(tree => { tree.children[0].title = 'left'; }); f.remote.edit(tree => { tree.children[0].title = 'right'; });
  const calls = f.remote.calls.length;
  await assert.rejects(f.run, /SyncConflict/); assert.equal(f.remote.calls.length, calls);
});
test('deletion-versus-edit and concurrently added children in a deleted folder are conflicts', () => {
  const base = root([folder('1', 'folder', [bookmark('2', 'a')])]);
  const left = root([]), right = clone(base); right.children[0].children[0].title = 'edit';
  assert.throws(() => merge(base, left, right), /SyncConflict/);
  const added = clone(base); added.children[0].children.push(bookmark('3', 'new'));
  assert.throws(() => merge(base, left, added), /SyncConflict/);
});
test('conflicting orders and folder cycles cannot become a destructive plan', () => {
  const base = root([bookmark('1', 'a'), bookmark('2', 'b'), bookmark('3', 'c')]);
  const left = root([base.children[1], base.children[0], base.children[2]]), right = root([base.children[0], base.children[2], base.children[1]]);
  assert.throws(() => merge(base, left, right), /SyncOrderConflict/);
  const b = root([folder('1', 'A'), folder('2', 'B')]);
  const l = root([folder('2', 'B', [folder('1', 'A')])]), r = root([folder('1', 'A', [folder('2', 'B')])]);
  assert.throws(() => merge(b, l, r), /SyncFolderCycle/);
});
test('deleting all bookmarks is blocked even on a one-item folder', async () => {
  const f = setup(root([bookmark('local', 'one')]), root([bookmark('1', 'one')]));
  await f.run(); f.d.edit(tree => { tree.children = []; });
  await assert.rejects(f.run, /SyncDeletionGuard/);
  assert.equal(parseXbel(f.remote.file.content).children.length, 1);
});
test('explicit upload/download use the requested source and still honor deletion guards', async () => {
  const up = setup(root([bookmark('a', 'local')]), root([bookmark('1', 'remote')]));
  await up.run({ profile: { ...up.args.profile, strategy: 'overwrite', failsafe: false } });
  assert.deepEqual(content(up.d.tree), content(parseXbel(up.remote.file.content)));
  assert.equal(up.d.tree.children[0].title, 'local');
  const down = setup(root([bookmark('a', 'local')]), root([bookmark('1', 'remote')]));
  await down.run({ profile: { ...down.args.profile, strategy: 'slave', failsafe: false } });
  assert.equal(down.d.tree.children[0].title, 'remote');
  assert.equal(down.remote.calls.length, 0);
});
test('legacy IDs and cache migrate without duplicating an edited bookmark', async () => {
  const f = setup(root([bookmark('local', 'edited')]), root([bookmark('1', 'one')]));
  await f.run({ legacy: { cache: { id: 'root', title: '', children: [{ id: 'local', title: 'one', url: 'https://one.test' }] }, mapping: { local: '1' } } });
  assert.equal(parseXbel(f.remote.file.content).children.length, 1);
  assert.equal(f.d.tree.children[0].id, 'local');
  assert.equal(parseXbel(f.remote.file.content).children[0].id, '1');
});
test('a committed upload followed by failure resumes without another upload', async () => {
  let fail = true;
  const f = setup(root([bookmark('a', 'local')]), root([bookmark('1', 'remote')]), { afterWrite() { if (fail) { fail = false; throw Error('network stopped after upload'); } } });
  await assert.rejects(f.run);
  assert.ok(f.data.profile.journal);
  await f.run();
  assert.equal(f.remote.calls.length, 1); assert.equal(f.data.profile.journal, null);
  assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
});
test('creation followed by a checkpoint failure resumes without duplicating the bookmark', async () => {
  let failed = false;
  const f = setup(root([]), root([bookmark('1', 'remote')]), { onSave(state) {
    if (state.journal?.pending?.result && !failed) { failed = true; throw Error('worker interrupted'); }
  } });
  await assert.rejects(f.run);
  await f.run();
  assert.equal(f.d.calls.filter(([kind]) => kind === 'create').length, 1);
  assert.equal(f.d.tree.children.length, 1);
});
test('local edits after an interrupted download rebase without losing remote items', async () => {
  let fail = true;
  const f = setup(root([]), root([bookmark('1', 'remote')]), { onSave(state) { if (state.journal?.phase === 'applying' && fail) { fail = false; throw Error('pause'); } } });
  await assert.rejects(f.run); f.d.edit(tree => tree.children.push(bookmark('user', 'user')));
  await f.run();
  assert.deepEqual(new Set(f.d.tree.children.map(item => item.title)), new Set(['user', 'remote']));
  assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
  assert.equal(f.data.profile.journal, null);
});
test('folder parent inversion moves children out before nesting the former parent', async () => {
  const f = setup(root([folder('a', 'A', [folder('b', 'B')])]), root([folder('1', 'A', [folder('2', 'B')])]));
  await f.run(); f.remote.edit(tree => { tree.children = [folder('2', 'B', [folder('1', 'A')])]; });
  await f.run(); assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
});
test('encryption remains enabled and its envelope can be read back', async () => {
  const xml = serializeXbel(root([bookmark('1', 'secret')]), 1);
  const encrypted = await encode(xml, 'test password');
  assert.ok(!encrypted.includes('secret'));
  assert.equal(await decode(encrypted, 'test password', 'bookmarks.xbel'), xml);
  await assert.rejects(() => decode(encrypted, 'wrong', 'bookmarks.xbel'), /SyncDecryptionFailed/);
});
const { GoogleDriveClient } = require('../sync/engine/google-drive.cjs');
const { createHash } = require('node:crypto');
function httpDrive(initial, config = {}) {
  let file = initial ? { id: 'file', content: serializeXbel(initial, 20), props: {}, version: 1 } : null;
  let previousFile, visibleFile, staleListings = 0;
  const calls = [];
  const meta = (snapshot = file) => ({ id: snapshot.id, name: 'bookmarks.xbel', version: String(snapshot.version), size: String(Buffer.byteLength(snapshot.content)), md5Checksum: createHash('md5').update(snapshot.content).digest('hex'), appProperties: snapshot.props });
  const etag = () => '"etag-' + file.version + '"';
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
  const fetchImpl = async (url, init) => {
    const method = init.method || 'GET'; calls.push({ url, method, headers: init.headers, body: init.body });
    if (url.includes('oauth2.googleapis.com')) return json({ access_token: 'secret-access' });
    if (url.includes('generateIds')) return json({ ids: ['generated-id'] });
    if (method === 'GET' && url.includes('/drive/v2/files/')) return json({ id: file.id, etag: config.noEtag ? undefined : etag(), fileSize: meta().size, md5Checksum: meta().md5Checksum, properties: Object.entries(file.props).map(([key, value]) => ({ key, value, visibility: 'PRIVATE' })) });
    if (method === 'PATCH') {
      if (init.headers['If-Match'] !== etag()) return json({}, 412);
      file.props = Object.fromEntries(JSON.parse(init.body).properties.map(({ key, value }) => [key, value])); file.version++;
      return json({ id: file.id });
    }
    if (method === 'PUT') {
      if (config.stale) { file.content = serializeXbel(root([bookmark('9', 'concurrent')]), 20); file.version++; config.stale = false; }
      if (init.headers['If-Match'] !== etag()) return json({}, 412);
      previousFile = { ...file };
      staleListings = config.staleListingsAfterUpload || 0;
      file.content = init.body; file.version++;
      if (config.afterPut) config.afterPut();
      return json({ id: file.id });
    }
    if (method === 'POST') {
      const boundary = init.headers['Content-Type'].split('boundary=')[1];
      const parts = init.body.split('--' + boundary);
      const metadata = JSON.parse(parts[1].split('\r\n\r\n')[1].trim());
      if (file) return json({}, 409);
      const content = parts[2].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '');
      previousFile = null;
      staleListings = config.staleListingsAfterUpload || 0;
      file = { id: metadata.id, content, props: {}, version: 1 };
      return json(meta());
    }
    if (/\/files\?/.test(url)) {
      visibleFile = file;
      if (staleListings > 0) {
        staleListings--;
        visibleFile = previousFile;
      }
      return json({ files: visibleFile ? [meta(visibleFile)] : [] });
    }
    if (url.includes('alt=media')) return new Response(visibleFile.content);
    return json(meta(visibleFile));
  };
  return { fetchImpl, calls, get file() { return file; } };
}
test('production Drive transport uses conditional lock/upload/release and verifies the resulting bytes', async () => {
  const f = setup(root([bookmark('local', 'local')]), null);
  const drive = httpDrive(root([bookmark('1', 'remote')]));
  const client = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl });
  await f.run({ client });
  assert.equal(drive.calls.filter(call => call.method === 'PUT').length, 1);
  assert.ok(drive.calls.filter(call => ['PUT', 'PATCH'].includes(call.method)).every(call => /^"etag-/.test(call.headers['If-Match'])));
  assert.equal(drive.file.props.locked, 'false');
  assert.deepEqual(content(f.d.tree), content(parseXbel(drive.file.content)));
  assert.ok(!JSON.stringify(f.data).includes('secret'));
});
test('a stale production Drive ETag never overwrites concurrent data or applies a stale local plan', async () => {
  const f = setup(root([bookmark('local', 'local')]), null), config = { stale: true };
  const drive = httpDrive(root([bookmark('1', 'remote')]), config);
  const client = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl });
  await assert.rejects(() => f.run({ client }), { code: 'SyncRemoteFileChanged', status: 412 });
  assert.equal(drive.calls.filter(call => call.method === 'PUT').length, 1);
  assert.equal(f.d.calls.length, 0);
  assert.equal(parseXbel(drive.file.content).children[0].title, 'concurrent');
  assert.equal(drive.file.props.locked, 'false');
});
test('no ETag means no fallback to unconditional writing', async () => {
  const f = setup(root([bookmark('local', 'local')]), null);
  const drive = httpDrive(root([bookmark('1', 'remote')]), { noEtag: true });
  const client = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl });
  await assert.rejects(() => f.run({ client }), /SyncWritePrecondition/);
  assert.equal(drive.calls.filter(call => ['POST', 'PUT', 'PATCH'].includes(call.method) && !call.url.includes('oauth2')).length, 0);
});
test('production transport creates with a persisted generated ID and does not create a second file on retry', async () => {
  const f = setup(root([bookmark('local', 'local')]), null), drive = httpDrive(null);
  const client = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl });
  await f.run({ client });
  await f.run({ client });
  assert.equal(drive.calls.filter(call => call.method === 'POST' && call.url.includes('/upload/')).length, 1);
  assert.equal(f.data.profile.fileId, 'generated-id');
});
test('adding a favorite survives a stale read after upload without writing twice', async () => {
  const f = setup(root([bookmark('existing', 'existing')]), null);
  const drive = httpDrive(root([bookmark('1', 'existing')]), { staleListingsAfterUpload: 1 });
  const client = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl });
  await f.run({ client });
  const previousUploads = drive.calls.filter(call => call.method === 'PUT').length;
  f.d.edit(tree => tree.children.push(bookmark('local', 'local')));
  await f.run({ client });
  assert.equal(drive.calls.filter(call => call.method === 'PUT').length, previousUploads + 1);
  assert.equal(f.data.profile.journal, null);
  assert.deepEqual(content(f.d.tree), content(parseXbel(drive.file.content)));
});
test('when a created file remains invisible the next run resumes verification without recreating it', async () => {
  const f = setup(root([bookmark('local', 'local')]), null);
  const drive = httpDrive(null, { staleListingsAfterUpload: 5 });
  const client = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl });
  await assert.rejects(() => f.run({ client }), { code: 'SyncRemoteFileChanged', requestStage: 'download' });
  assert.equal(f.data.profile.journal.phase, 'uploaded');
  assert.equal(f.data.profile.journal.fileId, 'generated-id');
  assert.equal(f.d.calls.length, 0);
  const resumed = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl });
  await f.run({ client: resumed });
  assert.equal(drive.calls.filter(call => call.method === 'POST' && call.url.includes('/upload/')).length, 1);
  assert.equal(drive.calls.filter(call => call.url.includes('/generateIds')).length, 1);
  assert.equal(f.data.profile.journal, null);
  assert.equal(f.data.profile.fileId, 'generated-id');
});
test('cancellation after a remote upload preserves the journal and releases the lease', async () => {
  const f = setup(root([bookmark('local', 'local')]), null), abort = new AbortController();
  const drive = httpDrive(root([bookmark('1', 'remote')]), { afterPut() { abort.abort(); } });
  const client = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl, signal: abort.signal });
  await assert.rejects(() => f.run({ client, signal: abort.signal }), /SyncCancelled/);
  assert.ok(f.data.profile.journal);
  assert.equal(drive.file.props.locked, 'false');
  assert.equal(f.d.calls.length, 0);
  const resumed = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl });
  await f.run({ client: resumed });
  assert.equal(drive.calls.filter(call => call.method === 'PUT').length, 1);
});
test('every persisted local checkpoint recovers after interruption before or after its storage commit', async () => {
  function scenario() {
    const items = Array.from({ length: 7 }, (_, i) => bookmark(String(i + 1), 'v' + i));
    return setup(root([folder('f', 'Folder', items.map((item, n) => ({ ...item, id: 'l' + n })))]), root([folder('20', 'Folder', items)]));
  }
  function edit(f) {
    f.d.edit(tree => { tree.children.push(tree.children[0].children.splice(0, 1)[0]); });
    f.remote.edit(tree => { tree.children[0].children[0].title = 'renamed'; tree.children[0].children.splice(1, 1); tree.children[0].children.push(bookmark('99', 'new')); tree.children[0].children.reverse(); });
  }
  const probe = scenario(); await probe.run(); edit(probe);
  const saves = probe.writes.length; await probe.run(); const checkpoints = probe.writes.length - saves;
  for (const when of ['before', 'after']) for (let interruption = 1; interruption <= checkpoints; interruption++) {
    const f = scenario(); await f.run(); edit(f);
    const save = f.args.storage.save; let count = 0, failed = false;
    f.args.storage.save = async (id, value) => {
      count++; const hit = count === interruption;
      if (hit && when === 'before') { failed = true; throw Error('power off'); }
      await save(id, value);
      if (hit && when === 'after') { failed = true; throw Error('power off'); }
    };
    await f.run().catch(() => {}); f.args.storage.save = save;
    await f.run();
    assert.equal(failed, true, when + ' checkpoint ' + interruption);
    assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)), when + ' checkpoint ' + interruption);
    assert.equal(f.d.calls.filter(([type]) => type === 'create').length, 1);
  }
});
test('encrypted profiles synchronize through the production transport without uploading plaintext', async () => {
  const f = setup(root([bookmark('local', 'local')]), null), drive = httpDrive(null);
  const client = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl });
  const profile = { ...f.args.profile, password: 'password' };
  const settingsStorage = mapStorage({ 'superBookmarkMap/private/local': true });
  await f.run({ client, profile, settingsStorage });
  assert.ok(!drive.file.content.includes('local.test'));
  assert.doesNotMatch(drive.file.content, /bookmark-map/);
  const plain = await decode(drive.file.content, profile.password, profile.bookmark_file);
  const [syncedBookmark] = mapSettings.parse(plain, parseXbel).children;
  assert.equal(syncedBookmark.title, 'local');
  assert.equal(syncedBookmark.openPrivately, true);
  const resumed = new GoogleDriveClient({ oauth: f.args.oauth, refreshToken: 'secret', fetchImpl: drive.fetchImpl });
  await f.run({ client: resumed, profile, settingsStorage });
  assert.equal(drive.calls.filter(call => call.method === 'POST' && call.url.includes('/upload/')).length, 1);
});
test('legacy XBEL header and metadata round-trip without loading external DTDs', () => {
  const text = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xbel PUBLIC "+//IDN python.org//DTD XML Bookmark Exchange Language 1.0//EN//XML" "http://pyxml.sourceforge.net/topics/dtds/xbel.dtd">\n<xbel version="1.0"><bookmark id="1" href="https://x.test"><title>A &amp; B</title><desc>Keep me</desc><info><metadata owner="example">data</metadata></info></bookmark></xbel>';
  const parsed = parseXbel(text), serialized = serializeXbel(parsed, 10), again = parseXbel(serialized);
  assert.equal(again.children[0].title, 'A & B');
  assert.match(serialized, /Keep me/); assert.match(serialized, /owner="example"/);
  assert.throws(() => parseXbel('<!DOCTYPE xbel SYSTEM "https://evil.test"><xbel/>'), /SyncUnsupportedXml/);
});
test('independent crypto remains compatible with the existing AES-GCM envelope', async () => {
  const { pbkdf2Sync, createCipheriv, createDecipheriv } = require('node:crypto');
  const password = 'test password', salt = 'bookmarks.xbel', text = '<xbel/>', iv = Buffer.alloc(16, 7);
  const key = pbkdf2Sync(password, salt, 250000, 32, 'sha256');
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const payload = Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
  assert.equal(await decode(payload, password, salt), text);
  const encoded = JSON.parse(await encode(text, password)), bytes = Buffer.from(encoded.ciphertext, 'base64');
  const ownKey = pbkdf2Sync(password, encoded.salt, 250000, 32, 'sha256');
  const decrypt = createDecipheriv('aes-256-gcm', ownKey, bytes.subarray(0, 16)); decrypt.setAuthTag(bytes.subarray(-16));
  assert.equal(Buffer.concat([decrypt.update(bytes.subarray(16, -16)), decrypt.final()]).toString('utf8'), text);
});
test('two devices converge through shared file IDs across alternating concurrent changes', async () => {
  const common = root([bookmark('1', 'one')]), remote = drive(common);
  const a = setup(root([bookmark('a', 'one')]), common), b = setup(root([bookmark('b', 'one')]), common);
  await a.run({ client: remote }); await b.run({ client: remote });
  a.d.edit(tree => tree.children.push(bookmark('a2', 'two')));
  b.d.edit(tree => tree.children.push(bookmark('b2', 'three')));
  await a.run({ client: remote }); await b.run({ client: remote }); await a.run({ client: remote });
  assert.deepEqual(content(a.d.tree), content(b.d.tree));
  assert.equal(a.d.tree.children.length, 3);
  const uploads = remote.calls.length; await b.run({ client: remote });
  assert.equal(remote.calls.length, uploads);
});
test('expired journal directions and changed profiles never apply an old plan to a new scope', async () => {
  let once = true;
  const f = setup(root([]), root([bookmark('1', 'one')]), { onSave(state) { if (once && state.journal?.phase === 'applying') { once = false; throw Error('interrupted'); } } });
  await assert.rejects(f.run);
  f.data.profile.journal.paused = true;
  await assert.rejects(() => f.run({ profile: { ...f.args.profile, strategy: 'slave' } }), /SyncRecoveryDirection/);
  assert.equal(f.data.profile.journal.paused, true);
  await assert.rejects(() => f.run({ profile: { ...f.args.profile, bookmark_file: 'other.xbel' } }), /SyncProfileChanged/);
  assert.equal(f.d.calls.length, 0);
});
test('reauthorizing a profile starts a conservative merge instead of applying mappings from a different scope', async () => {
  const f = setup(root([bookmark('local', 'one')]), root([bookmark('1', 'one')]));
  await f.run(); f.remote.edit(tree => { tree.children = [bookmark('8', 'other-account')]; });
  await f.run({ profile: { ...f.args.profile, refreshToken: 'different-account' }, legacy: { cache: { id: 'root', title: '', children: [{ id: 'local', title: 'one', url: 'https://one.test' }] }, mapping: { local: '1' } } });
  assert.equal(f.d.tree.children.length, 2);
  assert.deepEqual(new Set(f.d.tree.children.map(item => item.title)), new Set(['one', 'other-account']));
});
test('managed bookmarks are rejected before content writes', async () => {
  const managed = setup(root([{ ...bookmark('m', 'managed'), unmodifiable: 'managed' }]), root([]));
  await assert.rejects(managed.run, /SyncManagedBookmarks/);
  assert.equal(managed.remote.calls.length, 0);
});
test('an explicit resume clears the paused marker before continuing its journal', async () => {
  let first = true;
  const f = setup(root([]), root([bookmark('1', 'one')]), { onSave(state) { if (first && state.journal?.phase === 'applying') { first = false; throw Error('pause'); } } });
  await assert.rejects(f.run);
  f.data.profile.journal.paused = true;
  const save = f.args.storage.save; let cleared = false;
  f.args.storage.save = async (id, state) => { if (state.journal && !state.journal.paused) cleared = true; await save(id, state); };
  await f.run(); assert.equal(cleared, true); assert.equal(f.data.profile.journal, null);
});

function browserRoot() {
  return folder('0', '', [
    { ...folder('1', 'Barra de favoritos', [bookmark('a', 'local')]), folderType: 'bookmarks-bar' },
    { ...folder('2', 'Outros favoritos'), folderType: 'other' },
  ]);
}
function protectNativeRoot(f) {
  for (const method of ['create', 'update', 'move', 'remove']) {
    const original = f.d.api[method];
    f.d.api[method] = async (id, data) => {
      if (method === 'create') assert.notEqual(id.parentId, '0', 'cannot create under browser root');
      else {
        assert.ok(!['0', '1', '2'].includes(id), 'cannot mutate permanent folders');
        if (method === 'move') assert.notEqual(data.parentId, '0');
      }
      return original(id, data);
    };
  }
}
test('browser root uploads contents without changing permanent native folders and is idempotent', async () => {
  const f = setup(browserRoot(), null); protectNativeRoot(f);
  await f.run(); await f.run();
  const remote = parseXbel(f.remote.file.content);
  assert.deepEqual(remote.children.map(n => n.title), ['Bookmarks Bar', 'Other Bookmarks']);
  assert.equal(remote.children[0].children[0].title, 'local');
  assert.equal(f.remote.calls.length, 1); assert.equal(f.d.calls.length, 0);
  assert.equal(f.d.tree.children[0].title, 'Barra de favoritos');
});
test('legacy root profile migrates mappings and cache without duplicating system folders', async () => {
  const before = browserRoot();
  const remote = root([folder('10', 'Bookmarks Bar', [bookmark('11', 'local')]), folder('12', 'Other Bookmarks', [bookmark('13', 'remote')])]);
  const f = setup(before, remote); protectNativeRoot(f);
  await f.run({ legacy: { cache: { ...before, children: [{ ...before.children[0], title: 'Bookmarks Bar' }, { ...before.children[1], title: 'Other Bookmarks' }] }, mapping: { '1': '10', '2': '12', a: '11' } } });
  assert.equal(f.d.tree.children[1].children[0].title, 'remote');
  assert.equal(parseXbel(f.remote.file.content).children.length, 2);
  assert.equal(f.remote.calls.length, 0);
});
test('remote root reorders and renames do not mutate browser folders; contents still synchronize', async () => {
  const f = setup(browserRoot(), null); protectNativeRoot(f); await f.run();
  f.remote.edit(tree => { tree.children.reverse(); tree.children[1].title = 'Renamed'; tree.children[0].children.push(bookmark('90', 'added')); });
  await f.run();
  assert.equal(f.d.tree.children[1].children[0].title, 'added');
  assert.deepEqual(parseXbel(f.remote.file.content).children.map(n => n.title), ['Bookmarks Bar', 'Other Bookmarks']);
  assert.equal(f.d.tree.children[0].title, 'Barra de favoritos');
});
test('remote ordinary top-level items are placed inside Other Bookmarks', async () => {
  const f = setup(browserRoot(), root([folder('20', 'Imported', [bookmark('21', 'remote')])])); protectNativeRoot(f);
  await f.run(); await f.run();
  assert.equal(f.d.tree.children[1].children[0].title, 'Imported');
  assert.equal(f.d.tree.children[1].children[0].children[0].title, 'remote');
  assert.equal(f.remote.calls.length, 1);
});
test('download preserves native root folders even if absent remotely', async () => {
  const f = setup(browserRoot(), root([folder('20', 'Other Bookmarks', [bookmark('21', 'remote')])])); protectNativeRoot(f);
  await f.run({ profile: { ...f.args.profile, strategy: 'slave', failsafe: false } });
  assert.equal(f.d.tree.children.length, 2);
  assert.equal(f.d.tree.children[0].children.length, 0);
  assert.equal(f.d.tree.children[1].children[0].title, 'remote');
});
test('moving a permanent root folder remotely stops before any content writes', async () => {
  const f = setup(browserRoot(), null); protectNativeRoot(f); await f.run();
  f.remote.edit(tree => tree.children[1].children.push(tree.children.splice(0, 1)[0]));
  const writes = f.remote.calls.length;
  await assert.rejects(f.run, /SyncRootLayoutChanged/);
  assert.equal(f.remote.calls.length, writes); assert.equal(f.d.calls.length, 0);
});
test('root contents recover after an interrupted create without duplicating native folders or bookmarks', async () => {
  let interrupted = false;
  const f = setup(browserRoot(), root([folder('20', 'Other Bookmarks', [bookmark('21', 'remote')])]), {
    onSave(state) {
      if (!interrupted && state.journal?.pending?.result) { interrupted = true; throw Error('worker stopped'); }
    },
  });
  protectNativeRoot(f);
  await assert.rejects(f.run, /SyncLocalWriteFailed/); await f.run();
  assert.equal(f.d.tree.children.length, 2);
  assert.equal(f.d.tree.children[1].children.length, 1);
  assert.equal(f.remote.calls.length, 1);
  assert.equal(f.data.profile.journal, null);
});
test('older Chromium root caches with localized titles retain existing remote identities', async () => {
  const before = browserRoot(); before.children.forEach(item => delete item.folderType);
  const f = setup(before, root([folder('10', 'Barra de favoritos', [bookmark('11', 'local')]), folder('12', 'Outros favoritos')]));
  protectNativeRoot(f);
  await f.run({ legacy: { cache: before, mapping: { '1': '10', '2': '12', a: '11' } } });
  await f.run();
  assert.equal(f.d.calls.length, 0);
  const remote = parseXbel(f.remote.file.content);
  assert.deepEqual(remote.children.map(item => [item.id, item.title]), [['10', 'Bookmarks Bar'], ['12', 'Other Bookmarks']]);
  assert.equal(f.remote.calls.length, 1);
});

test('Drive retries a local edit after upload under one lease without duplicating downloads', async () => {
  let leases = 0, releases = 0;
  const f = setup(root([bookmark('a', 'local')]), root([bookmark('1', 'remote')]), {
    afterWrite() {
      if (f.remote.calls.length === 1) f.d.edit(tree => tree.children[0].title = 'edited');
    },
  });
  f.remote.acquireLease = async () => { leases++; f.remote.lease = true; };
  f.remote.releaseLease = async () => { releases++; };
  await f.run();
  assert.equal(leases, 1);
  assert.equal(releases, 1);
  assert.deepEqual(f.d.tree.children.map(item => item.title).sort(), ['edited', 'remote']);
  assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
  assert.equal(f.data.profile.journal, null);
});

test('continuous edits stop Drive retries without uploading a stale snapshot', async () => {
  let edits = 0;
  const f = setup(root([bookmark('a', 'local')]), null, {
    onSave(state) {
      if (state.journal?.phase === 'planned') f.d.edit(tree => tree.children[0].title = String(++edits));
    },
  });
  await assert.rejects(f.run, /SyncLocalTreeChanged/);
  assert.equal(edits, 3);
  assert.equal(f.remote.calls.length, 0);
  assert.equal(f.d.tree.children[0].title, '3');
});

test('local changes before upload discard the stale plan and converge on the same retry', async () => {
  let once = true;
  const f = setup(root([bookmark('a', 'local')]), root([bookmark('1', 'remote')]), {
    onSave(state) {
      if (once && state.journal?.phase === 'planned') {
        once = false;
        f.d.edit(tree => tree.children[0].title = 'edited');
      }
    },
  });
  await f.run();
  assert.equal(f.remote.calls.length, 1);
  assert.deepEqual(new Set(f.d.tree.children.map(item => item.title)), new Set(['edited', 'remote']));
  assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
  const uploads = f.remote.calls.length;
  await f.run();
  assert.equal(f.remote.calls.length, uploads);
});
test('a committed upload and later local edits preserve both sides during recovery', async () => {
  let once = true;
  const f = setup(root([bookmark('a', 'local')]), root([bookmark('1', 'remote')]), {
    afterWrite() { if (once) { once = false; throw Error('lost response'); } },
  });
  await assert.rejects(f.run);
  f.d.edit(tree => tree.children[0].title = 'edited');
  await f.run();
  assert.deepEqual(new Set(f.d.tree.children.map(item => item.title)), new Set(['edited', 'remote']));
  assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
  assert.equal(f.d.calls.filter(([type]) => type === 'create').length, 1);
});
test('recovery after a partial download preserves a user deletion and remaining remote operations', async () => {
  const items = Array.from({ length: 8 }, (_, i) => bookmark(String(i + 1), 'item' + i));
  const f = setup(root(items.map((item, i) => ({ ...item, id: 'l' + i }))), root(items));
  await f.run();
  f.remote.edit(tree => {
    tree.children[0].title = 'remote edit';
    tree.children.splice(1, 1);
    tree.children.push(bookmark('99', 'new remote', 'https://new.test'));
  });
  const save = f.args.storage.save;
  let once = true;
  f.args.storage.save = async (id, state) => {
    await save(id, state);
    if (once && state.journal?.phase === 'applying' && !state.journal.pending && f.d.calls.length) {
      once = false;
      throw Error('checkpoint interrupted');
    }
  };
  await assert.rejects(f.run);
  f.args.storage.save = save;
  f.d.edit(tree => { tree.children = tree.children.filter(item => item.id !== 'l2'); });
  await f.run();
  assert.deepEqual(content(f.d.tree), content(parseXbel(f.remote.file.content)));
  assert.ok(!f.d.tree.children.some(item => ['item1', 'item2'].includes(item.title)));
  assert.ok(f.d.tree.children.some(item => item.title === 'new remote'));
});
test('a changed remote file or ambiguous pending operation cannot be automatically rebased', async () => {
  let once = true;
  const f = setup(root([]), root([bookmark('1', 'remote')]), { onSave(state) {
    if (once && state.journal?.phase === 'applying') { once = false; throw Error('pause'); }
  } });
  await assert.rejects(f.run);
  f.d.edit(tree => tree.children.push(bookmark('user', 'user')));
  f.remote.edit(tree => tree.children.push(bookmark('99', 'other device', 'https://other.test')));
  await assert.rejects(f.run, /SyncRecoveryConflict/);
  assert.equal(f.d.calls.length, 0);
  assert.ok(f.data.profile.journal);
  const pending = setup(root([]), root([bookmark('1', 'remote')]));
  const save = pending.args.storage.save;
  pending.args.storage.save = async (id, state) => {
    await save(id, state);
    if (state.journal?.pending) throw Error('pending operation');
  };
  await assert.rejects(pending.run);
  pending.args.storage.save = save;
  pending.d.edit(tree => tree.children.push(bookmark('user', 'user')));
  await assert.rejects(pending.run, /SyncRecoveryConflict/);
  assert.equal(pending.d.calls.length, 0);
});

test('replanning preserves same-field conflicts and preview leaves the checkpoint intact', async () => {
  const f = setup(root([bookmark('a', 'one')]), root([bookmark('1', 'one')]));
  await f.run();
  f.remote.edit(tree => { tree.children[0].title = 'remote-title'; });
  const save = f.args.storage.save;
  let once = true;
  f.args.storage.save = async (id, state) => {
    await save(id, state);
    if (once && state.journal?.phase === 'applying') { once = false; throw Error('pause'); }
  };
  await assert.rejects(f.run);
  f.args.storage.save = save;
  f.d.edit(tree => { tree.children[0].title = 'local-title'; });
  const checkpoint = clone(f.data.profile);
  await f.run({ dryRun: true });
  assert.deepEqual(f.data.profile, checkpoint);
  const uploads = f.remote.calls.length;
  await assert.rejects(f.run, /SyncConflict/);
  assert.equal(f.remote.calls.length, uploads);
  assert.equal(f.d.tree.children[0].title, 'local-title');
  assert.equal(parseXbel(f.remote.file.content).children[0].title, 'remote-title');
});

test('a local edit or cancellation during validation prevents an outdated bookmark write', async () => {
  for (const cancel of [false, true]) {
    const d = device(root([bookmark('a', 'original')]));
    const target = root([bookmark('1', 'original')]);
    target.children[0].title = 'remote';
    const journal = {root:'root', expectedLocal:clone(d.tree), target, mapping:{a:'1'}};
    const controller = new AbortController();
    const run = () => apply({
      bookmarks:d.api, journal, signal:controller.signal, save:async () => {},
      validate:async () => {
        await Promise.resolve();
        if (cancel) controller.abort();
        else d.edit(tree => { tree.children[0].title = 'edited locally'; });
      },
    });
    await assert.rejects(run, {code:cancel ? 'SyncCancelled' : 'SyncRecoveryConflict'});
    assert.equal(d.tree.children[0].title, cancel ? 'original' : 'edited locally');
    assert.deepEqual(d.calls, []);
  }
});

for (const type of ['google-drive','git','git-html']) {
  test(type+' embeds settings in an existing bookmark file, preserves both layers and recovers after lost confirmation',async()=>{
    const a=setup(root([bookmark('one','seed')]),null);
    const b=setup(folder('receiver',''),null);
    const git=type!=='google-drive';
    const {parseHtml,serializeHtml}=require('../sync/engine/html.cjs');
    const client=git?{...a.remote,...(type==='git-html'?{parse:parseHtml,serialize:serializeHtml}:{}),
      async write(before,payload,name,id,record) {
        await record('commit');
        return a.remote.write(before,payload,name,id);
      },async contains(){return false;}
    }:a.remote;
    const password='existing-drive-password';
    const name=type==='git-html'?'team/favorites.html':'bookmarks.xbel';
    const left=mapStorage({theme:'light','superBookmarkMap/private/one':true});
    const right=mapStorage({});
    const run=(d,extra={},dryRun=false)=>{
      const local=d===a?left:right;
      return d.run({client,dryRun,api:{storage:{local,sync:mapStorage()}},settingsStorage:local,
        profile:{...d.args.profile,type:git?'git':type,bookmark_file:name,
          ...(git?{url:'https://repo.test',branch:'main',password:'git-token',passphrase:password}:{password}),
          includeSettings:true,settingsCategories:['appearance'],...extra}});
    };
    const read=()=>decode(a.remote.file.content,git?undefined:password,name);
    await run(a,{includeSettings:false});
    const original=a.remote.file.id;
    assert.doesNotMatch(await read(),/SuperExtensao settings/);
    const count=client.calls.length;
    assert.equal((await run(a,{},true)).server,1);
    assert.equal(client.calls.length,count);
    a.d.edit(tree=>tree.children[0].title='changed');
    await run(a);
    assert.equal(client.calls.length,count+1);
    assert.ok(client.calls.every(call=>call.name===name));
    assert.equal(a.remote.file.id,original);
    assert.match(await read(),/SuperExtensao bookmark-map v1/);
    assert.match(await read(),/SuperExtensao settings v1/);
    assert.doesNotMatch(await read(),/appearance|light|git-token/);
    await assert.rejects(run(b,{passphrase:'wrong-encryption-password'}),/SyncDecryptionFailed/);
    assert.equal(b.d.tree.children.length,0);
    await run(b);
    assert.equal(right.values.theme,'light');
    assert.equal(b.d.tree.children[0].title,'changed');
    assert.equal(right.values['superBookmarkMap/private/'+b.d.tree.children[0].id],true);
    right.values.theme='system';
    const write=client.write.bind(client);
    client.write=async(...args)=>{await write(...args);throw Error('offline');};
    await assert.rejects(run(b),/offline/);
    client.write=write;
    const n=client.calls.length;
    await run(b);
    assert.equal(client.calls.length,n);
    await run(a);
    assert.equal(left.values.theme,'system');
    const {split}=require('../sync/engine/embedded.cjs');
    const prior=split(await read()).content;
    a.d.edit(tree=>tree.children[0].title='updated');
    await run(a,{includeSettings:false});
    assert.equal(split(await read()).content,prior);
    await run(b);
    assert.equal(b.d.tree.children[0].title,'updated');
    assert.equal(right.values.theme,'system');
    assert.ok(a.data.profile.embedded.backups.length);
    const selected = {settingsCategories:['appearance','reading']};
    const position = 'bm.github.owner/repo:position:chapter';
    left.values[position] = {block:1,anchor:42,character:10,offset:25,inset:1};
    await run(a,selected);
    await run(b,selected);
    right.values[position] = {...right.values[position],offset:40,inset:2};
    const stable = client.calls.length;
    await run(b,selected);
    assert.equal(client.calls.length,stable);
    assert.equal(right.values[position].offset,40);
    await run(b);
    left.values[position] = {...left.values[position],character:20,offset:55};
    await run(a,selected);
    await run(b,selected);
    assert.equal(right.values[position].character,20);
    const last = 'bm.github.owner/repo:last';
    left.values[last] = 'private-chapter-a.md';
    right.values[last] = 'private-chapter-b.md';
    left.values[position] = {block:4,anchor:72,offset:3};
    right.values[position] = {block:6,anchor:80,offset:4};
    await run(a,selected);
    const priorConflict = a.remote.file.content;
    await assert.rejects(run(b,{...selected,passphrase:'wrong-encryption-password'}),/SyncDecryptionFailed/);
    assert.equal(a.remote.file.content,priorConflict);
    assert.equal(right.values[last],'private-chapter-b.md');
    await run(b,selected);
    await run(a,selected);
    assert.equal(right.values[last],left.values[last]);
    assert.equal(left.values[position].block,6);
    assert.deepEqual(left.values[position],right.values[position]);
    assert.doesNotMatch(a.remote.file.content,/private-chapter|owner\/repo|existing-drive-password/);
    assert.doesNotMatch(await read(),/private-chapter|owner\/repo/);
    const converged = a.remote.file.content;
    await run(b,selected);
    assert.equal(a.remote.file.content,converged);
  });
}
