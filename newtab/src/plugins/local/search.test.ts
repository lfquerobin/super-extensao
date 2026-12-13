import { destinations, navigate } from "./search";

describe("search and navigation", () => {
  test.each(destinations.map(row => row[0]))("encodes text with %s", id => {
    const output = new URL(navigate("a&b c", id));
    expect(output.protocol).toBe("https:");
    expect(output.search).toContain("a%26b%20c");
    expect(output.hostname).toBe(destinations.find(row => row[0] === id)![2].split("/")[0]);
  });
  test("uses a valid domain as a link and keeps other terms in the search parameter", () => {
    expect(navigate("example.com", "google")).toBe("https://example.com/");
    expect(navigate("https://example.test/a", "bing")).toBe("https://example.test/a");
    expect(navigate("javascript:void(0)", "unknown")).toBe("https://www.google.com/search?q=javascript%3Avoid(0)");
  });
});
