const {test} = require('node:test');
const assert = require('node:assert/strict');
const load = require('./helpers/load-ts.cjs');

class Bookmark {
  constructor(data) { Object.assign(this, data); }
  copy() { return new Bookmark(this); }
}
class Folder {
  constructor(data) { Object.assign(this, data); }
  createIndex() {}
  findBookmark(id) {
    for (const item of this.children) {
      if (item instanceof Bookmark && String(item.id) === String(id)) return item;
      if (item instanceof Folder) {
        const match = item.findBookmark(id);
        if (match) return match;
      }
    }
  }
}

function fixture() {
  const tabs = [
    {id:1, windowId:8, index:0, pinned:true, url:'https://pinned.test/current'},
    {id:2, windowId:8, index:1, pinned:true, url:'chrome-extension://local/spare-tab.html?window=8'},
    {id:3, windowId:8, index:2, url:'https://editable.test/'},
  ];
  const writes = [];
  const browser = {
    runtime:{getURL:path => 'chrome-extension://local/' + path}, windows:{}, tabGroups:{query:async () => []},
    tabs:{query:async () => tabs, get:async id => tabs.find(tab => tab.id === id),
      update:async (id, settings) => writes.push(['update', id, settings.url]),
      remove:async ids => writes.push(['remove', ...[].concat(ids)]),
      onUpdated:{addListener(){}, removeListener(){}}},
  };
  const {default:LocalTabs} = load('vendor/floccus-source/src/lib/LocalTabs.ts', {
    self:{location:{protocol:'chrome-extension:'}}, setTimeout:callback => callback(),
  }, {
    './browser-api':{__esModule:true, default:browser}, './Logger':{__esModule:true, default:{log(){}}},
    'p-queue':{__esModule:true, default:class { add(task) { return task(); } }},
    'lodash/uniq':{__esModule:true, default:items => [...new Set(items)]},
    './Tree':{Bookmark, Folder, ItemLocation:{LOCAL:'Local'}},
    '../errors/Error':{UnsupportedItemError:class extends Error {}},
  });
  return {resource:new LocalTabs({}), writes};
}

test('ignoring pinned tabs preserves previously synced entries and omits the reserve tab', async () => {
  const {resource, writes} = fixture();
  resource.configureTabSync(true);
  assert.equal((await resource.getBookmarksTree()).findBookmark(1), undefined);
  resource.configureTabSync(true, new Folder({children:[new Bookmark({id:1,
    parentId:'window-8', url:'https://pinned.test/previous'})]}));
  const tree = await resource.getBookmarksTree();
  assert.equal(tree.findBookmark(1).url, 'https://pinned.test/previous');
  assert.equal(tree.findBookmark(2), undefined);
  assert.equal(tree.findBookmark(3).url, 'https://editable.test/');
  await resource.updateBookmark({id:1, parentId:'window-8', url:'https://elsewhere.test/'});
  await resource.removeBookmark({id:1, parentId:'window-8'});
  await resource.removeFolder({id:'window-8', parentId:'tabs'});
  assert.deepEqual(writes, [['remove',3]]);
});

test('updating an unchanged tab URL does not reload the page', async () => {
  const {resource, writes} = fixture();
  await resource.updateBookmark({id:3, parentId:'flattened-1', url:'https://editable.test/'});
  assert.deepEqual(writes, []);
  await resource.updateBookmark({id:3, parentId:'flattened-1', url:'https://changed.test/'});
  assert.deepEqual(writes, [['update',3,'https://changed.test/']]);
});
