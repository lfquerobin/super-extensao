const strict = require("node:assert/strict");

// React attaches its component graph to DOM nodes. Passing a mismatched node
// to assert.equal can make the failure formatter traverse the entire graph.
// Keep the identity check, but never put a live node in the diagnostic.
const isNode = value => typeof value?.nodeType === "number" && typeof value.nodeName === "string";
function describe(value) {
  if (!isNode(value)) return value == null ? String(value) : typeof value;
  const id = value.getAttribute?.("data-bookmark-id") ?? value.id;
  return value.nodeName + (id ? "#" + id.slice(0, 64) : "");
}

function equal(actual, expected, message) {
  if (Object.is(actual, expected)) return;
  if (!isNode(actual) && !isNode(expected)) return strict.equal(actual, expected, message);
  strict.fail(message ?? `DOM identity mismatch: received ${describe(actual)}, expected ${describe(expected)}`);
}

module.exports = { ...strict, equal };
