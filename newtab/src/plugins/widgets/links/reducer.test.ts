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
    expect(reordered.map(item => item.name)).toEqual(["Second", "Third", "First"]);
    expect(move(reordered, 2, 0)).toEqual(links);
    expect(JSON.stringify(links)).toBe(copy);
  });
  test.each([[-1, 0], [0, 5]])("out of range move %i to %i is ignored", (from, to) => {
    expect(move(links, from, to)).toBe(links);
  });
  test.each(["https://example.test/", "mailto:test@example.test", "chrome://settings/"])("accepts %s", value => {
    expect(destination(value)?.href).toBe(value);
  });
  test.each(["", "javascript:void(0)", "data:text/plain,example"])("rejects %s", value => {
    expect(destination(value)).toBeNull();
  });
});
