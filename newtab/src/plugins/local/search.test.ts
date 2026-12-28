import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { destinations, navigate } from "./search";

describe("search and navigation", () => {
  for (const [id] of destinations) test(`encodes text with ${id}`, () => {
    const output = new URL(navigate("a&b c", id));
    assert.equal(output.protocol, "https:");
    assert.ok(output.search.includes("a%26b%20c"));
    assert.equal(output.hostname, destinations.find(row => row[0] === id)![2].split("/")[0]);
  });
  test("uses a valid domain as a link and keeps other terms in the search parameter", () => {
    assert.equal(navigate("example.com", "google"), "https://example.com/");
    assert.equal(navigate("https://example.test/a", "bing"), "https://example.test/a");
    assert.equal(navigate("javascript:void(0)", "unknown"), "https://www.google.com/search?q=javascript%3Avoid(0)");
  });
});
