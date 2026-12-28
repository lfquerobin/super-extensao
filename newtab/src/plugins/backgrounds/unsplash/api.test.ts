import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { calculateWidth } from "./api";

describe("unsplash/api", () => {
  test("should calculate width for screen", () => {
    assert.equal(calculateWidth(), 1920);
    assert.equal(calculateWidth(1920), 1920);
    assert.equal(calculateWidth(2000), 2160);
    assert.equal(calculateWidth(5000), 3840);
  });

  test("should consider pixel ratio", () => {
    assert.equal(calculateWidth(1000, 2), 2160);
  });
});
