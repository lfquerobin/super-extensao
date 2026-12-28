import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { destination, move } from "./types";

describe("editing old quick links", () => {
  const links = [
    { name: "First", url: "https://one.test", icon: "_favicon" },
    { name: "Second", url: "https://two.test", icon: "home" },
    { name: "Third", url: "https://three.test" },
  ];
  test("reordering is reversible and leaves labels, icons and source untouched", () => {
    const copy = JSON.stringify(links);
    const reordered = move(links, 0, 2);
    assert.deepEqual(reordered.map(item => item.name), ["Second", "Third", "First"]);
    assert.deepEqual(move(reordered, 2, 0), links);
    assert.equal(JSON.stringify(links), copy);
  });
  for (const [from, to] of [[-1, 0], [0, 5]]) test(`out of range move ${from} to ${to} is ignored`, () => {
    assert.equal(move(links, from, to), links);
  });
  for (const value of ["https://example.test/", "mailto:test@example.test", "chrome://settings/"]) test(`accepts ${value}`, () => {
    assert.equal(destination(value)?.href, value);
  });
  for (const value of ["", "javascript:void(0)", "data:text/plain,example"]) test(`rejects ${value}`, () => {
    assert.equal(destination(value), null);
  });
});
