"use strict";

// Dynamic blocker, two page redirects and the session allowance. Count the
// session rule conservatively even on browsers with separate regex quotas.
const reserved = 4;
function planGuard(config) {
  if (!config || config.blockDirectOnFailure !== false || config.enabled === false) return [];
  const mode = config.mode || "exclude";
  const include = mode === "include";
  const domains = new Map();
  function add(domain, tree) {
    if (!/^[a-z0-9._\-\[\]:]+$/i.test(domain)) throw Error("VpnInvalidRoutingRules");
    const key = domain.toLowerCase();
    domains.set(key, Boolean(tree || domains.get(key)));
  }
  for (const site of config.value) {
    if ((site.mode || "exclude") === mode) add(site.domain, site.withSubDomains);
  }
  if (domains.size > 1000) throw Error("VpnRoutingCapacity");
  if (include) {
    add("protonvpn.net", true);
    add("api.protonvpn.ch", false);
  }
  // Keep exact names separate from suffixes. Bound each alternation so the
  // compiled RE2 program stays small, then check the actual browser below.
  const plan = [];
  if (include) plan.push({id:0, regex:"^(https?|wss?)://"});
  for (const tree of [false,true]) {
    let names = "";
    function flush() {
      if (!names) return;
      const host = (tree ? "([a-z0-9_-]+\\.)*" : "") + "(" + names + ")" +
        (include ? "\\.?" : "") + "(:[0-9]+)?(/|$)";
      plan.push({id:include ? 880001 : 0, regex:"^(https?|wss?)://" + host});
      if (include) {
        plan.push({id:880004,regex:"^https?://" + host});
        plan.push({id:880005,regex:"^https?://" + host + ".*"});
      }
      names = "";
    }
    for (const [domain, subdomains] of domains) {
      if (tree !== subdomains) continue;
      const escaped = domain.replace(/[.\[\]]/g,"\\$&");
      if (names.length + escaped.length + 1 > 64) flush();
      names += (names ? "|" : "") + escaped;
    }
    flush();
  }
  if (reserved + plan.length > 1000) throw Error("VpnRoutingCapacity");
  return plan;
}

async function validateGuard(config, dnr) {
  const plan = planGuard(config);
  if (!plan.length || !dnr) return;
  const other = await dnr.getDynamicRules();
  const used = other.filter(({id,condition}) => condition.regexFilter &&
    ![880001,880004,880005].includes(id) && !(id >= 881000 && id <= 884000)).length;
  if (reserved + plan.length + used > (dnr.MAX_NUMBER_OF_REGEX_RULES || 1000))
    throw Error("VpnRoutingCapacity");
  for (let offset=0; offset<plan.length; offset+=32) {
    const results = await Promise.all(plan.slice(offset,offset+32).map(({id,regex}) =>
      dnr.isRegexSupported({regex, isCaseSensitive:false, requireCapturing:id===880005})));
    if (results.some(result => !result.isSupported)) throw Error("VpnRoutingCapacity");
  }
}
module.exports = {planGuard, validateGuard};
