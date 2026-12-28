import { test } from "node:test";
import assert from "node:assert/strict";
import * as DB from "./db";

test("database init", () => {
  DB.init();
});

test("database put", () => {
  const db = DB.init();
  DB.put(db, "test", "test");
});

test("database get", () => {
  const db = DB.init();
  DB.put(db, "test", "test");
  assert.equal(DB.get(db, "test"), "test");
});

test("database prefix", () => {
  const db = DB.init();
  DB.put(db, "prefix/a", "a");
  DB.put(db, "prefix/b", "b");
  DB.put(db, "ignore", "c");
  const result = Array.from(DB.prefix(db, "prefix/"));
  assert.equal(result.length, 2);
  assert.deepEqual(new Map(result), new Map([["prefix/a", "a"], ["prefix/b", "b"]]));
});

test("database del", () => {
  const db = DB.init();
  DB.put(db, "test", "test");
  DB.del(db, "test");
  assert.equal(DB.get(db, "test"), undefined);
});

test("database listen", () => {
  const db = DB.init();
  const calls: DB.Change[] = [];
  const fn = (change: DB.Change) => calls.push(change);
  DB.listen(db, fn);
  DB.put(db, "test", "test");
  assert.deepEqual(calls, [["test", "test"]]);
});

test("database listen unsubscribe", () => {
  const db = DB.init();
  const calls: DB.Change[] = [];
  const fn = (change: DB.Change) => calls.push(change);
  const unsub = DB.listen(db, fn);
  unsub();
  DB.put(db, "test", "test");
  assert.deepEqual(calls, []);
});

test("database default data", () => {
  const db = DB.init({ test: "test" });
  assert.equal(DB.get(db, "test"), "test");
});

test("database atomic writes flush", () => {
  const db = DB.init();
  DB.atomic(db, (trx) => {
    DB.put(trx, "test", "test");
  });
  assert.equal(DB.get(db, "test"), "test");
});

test("database atomic writes do not flush on error", () => {
  const db = DB.init();
  assert.throws(() =>
    DB.atomic(db, (trx) => {
      DB.put(trx, "test", "test");
      throw null;
    }),
  );
  assert.equal(DB.get(db, "test"), undefined);
});

test("database atomic flushes deletes", () => {
  const db = DB.init();
  DB.put(db, "test", "test");
  DB.atomic(db, (trx) => {
    DB.del(trx, "test");
  });
  assert.equal(DB.get(db, "test"), undefined);
});

test("database atom prefix search", () => {
  const db = DB.init();
  DB.put(db, "prefix/a", "a");
  DB.atomic(db, (trx) => {
    DB.put(trx, "prefix/b", "b");
    const result = Array.from(DB.prefix(trx, "prefix/"));
    assert.equal(result.length, 2);
    assert.deepEqual(new Map(result), new Map([["prefix/a", "a"], ["prefix/b", "b"]]));
  });
});

test("database atomic prefix search duplicate", () => {
  const db = DB.init();
  DB.put(db, "test", "test");
  DB.atomic(db, (trx) => {
    DB.put(trx, "test", "atomic");
    const result = Array.from(DB.prefix(trx, "t"));
    assert.deepEqual(result, [["test", "atomic"]]);
  });
});
