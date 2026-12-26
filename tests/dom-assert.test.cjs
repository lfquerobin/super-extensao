const test = require("node:test");
const assert = require("node:assert/strict");
const dom = require("./helpers/dom-assert.cjs");

test("map assertions compare node identity without inspecting React properties", () => {
  let reads = 0;
  const node = {
    nodeType: 1, nodeName: "BUTTON", id: "bookmark",
    get __reactFiber() { reads++; throw Error("Unexpected traversal"); },
  };
  dom.equal(node, node);
  for (const [actual, expected] of [[node, null], [null, node], [node, Object.create(node)]]) {
    assert.throws(() => dom.equal(actual, expected), error => {
      assert.match(error.message, /DOM identity mismatch.*BUTTON#bookmark/);
      assert.ok(error.message.length < 200);
      assert.notEqual(error.actual, node);
      assert.notEqual(error.expected, node);
      return true;
    });
  }
  assert.equal(reads, 0);
  dom.equal(NaN, NaN);
  assert.throws(() => dom.equal(0, -0), {code:"ERR_ASSERTION"});
});
