// Window numbers and Chromium IDs are session-local. Prefer the largest
// overlap of URL multisets, consuming each previous container at most once.
function leaves(folder) {
  return folder.children.flatMap(item => item.children || [item]);
}
function containers(current, previous) {
  const owners = new Map(), pairs = [];
  for (const folder of previous) {
    for (const {url} of leaves(folder)) {
      if (!owners.has(url)) owners.set(url, new Map());
      const counts = owners.get(url);
      counts.set(folder, (counts.get(folder) || 0) + 1);
    }
  }
  for (const folder of current) {
    const scores = new Map(), seen = new Map();
    for (const {url} of leaves(folder)) {
      const count = (seen.get(url) || 0) + 1;
      seen.set(url, count);
      for (const [old, total] of owners.get(url) || []) {
        if (count <= total) scores.set(old, (scores.get(old) || 0) + 1);
      }
    }
    for (const [old, score] of scores) pairs.push({folder, old, score});
  }
  const matches = new Map(), used = new Set();
  for (const {folder, old} of pairs.sort((a,b) => b.score - a.score)) {
    if (matches.has(folder) || used.has(old)) continue;
    matches.set(folder, old);
    used.add(old);
  }
  return matches;
}

function rematch(current, previous) {
  const mapping = {}, matched = new Set();
  function link(item, old) {
    mapping[item.id] = old.id;
    matched.add(old.id);
  }
  function matchChildren(folder, old) {
    link(folder, old);
    const byUrl = new Map();
    for (const item of old.children) {
      if (!item.url) continue;
      if (!byUrl.has(item.url)) byUrl.set(item.url, []);
      byUrl.get(item.url).push(item);
    }
    for (const queue of byUrl.values()) queue.reverse();
    for (const item of folder.children) {
      const tab = byUrl.get(item.url)?.pop();
      if (tab) link(item, tab);
    }
  }
  const groups = win => win.children.filter(item => item.children);
  for (const [win, old] of containers(current.children, previous.children)) {
    matchChildren(win, old);
    for (const [group, prior] of containers(groups(win), groups(old)))
      matchChildren(group, prior);
  }
  // Missing during restore is unknown, not a local deletion. Remote-only
  // records will come back through the ordinary merge and journal.
  function retain(node) {
    return node.children ? {...node, children:node.children.filter(item => matched.has(item.id)).map(retain)} : node;
  }
  // Do not attach an unrelated window to an old "Window 0" by title.
  const unmatchedFolders = new Set();
  for (const win of previous.children) {
    for (const folder of [win, ...groups(win)])
      if (!matched.has(folder.id)) unmatchedFolders.add(folder.id);
  }
  return {mapping, tree:retain(previous), unmatchedFolders};
}

async function sessionId(api, id) {
  const area = api.storage?.session;
  if (!area) return;
  const key = "superSync:tabSession:" + id;
  const stored = (await area.get(key))[key];
  if (stored) return stored;
  const token = crypto.randomUUID();
  await area.set({[key]:token});
  return token;
}
module.exports = {rematch, sessionId};
