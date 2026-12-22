const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { columnWindow } = require("./helpers/load-ts.cjs")(path.resolve(__dirname, "../newtab/src/plugins/widgets/bookmarkMap/mapLayout.ts"));
test('windowed bookmark columns preserve row order, inclusive edges, offscreen focus and drag', () => {
  let seed = 131;
  const random = n => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) % n);
  for (const count of [0, 48, 49, 100, 1000, 10000]) {
    const rows = Array.from({ length: count }, (_, index) => ({ y: index * 38 - 382.65 }));
    for (let run = 0; run < 250; ++run) {
      const min = count && run % 5 === 0 ? rows[random(count)].y : random(count * 42 + 3000) - 1800;
      const max = min + random(80) * 38;
      const retained = new Set([{ y: rows[0]?.y ?? 0 }]);
      if (count) for (let i = random(12); i > 0; --i) retained.add(rows[random(count)]);
      const expected = count <= 48 ? rows : rows.filter(row => row.y >= min && row.y <= max || retained.has(row));
      const actual = columnWindow(rows, min, max, retained);
      assert.equal(actual.length, expected.length);
      actual.forEach((point, i) => assert.equal(point, expected[i]));
    }
  }
});
