// Poll in Node so an unresolved Promise in a page predicate cannot count as success.
module.exports = async function waitForBrowser(page, predicate, arg, timeout=30000) {
  const end = Date.now() + timeout;
  do {
    if (await page.evaluate(predicate, arg)) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  } while (Date.now() < end);
  throw Error("Browser state did not settle: " + predicate.toString());
};
