const {test}=require("node:test");
const assert=require("node:assert/strict");
const {checkOrigins,product}=require("../scripts/check-origins.cjs");
test("installed code, imports and locked dependencies exclude upstream extension packages",()=>{
  for(const item of ["floccus","../vendor/tabliss-source/entry.js","https://github.com/kuuloa-llc/auto-clear-history-on-exit.git","@proton/proton-vpn-browser-extension"]) assert.match(item,product);
  for(const item of ["isomorphic-git","https://account.proton.me","newtab/engine/catalog.ts"]) assert.doesNotMatch(item,product);
  checkOrigins();
});
