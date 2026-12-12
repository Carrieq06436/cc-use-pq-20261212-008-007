import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localRun } from "./route.js";
import { Office, snapshot, persist, recover } from "./journal.js";
const book = {
  key: "REQ",
  op: "book",
  version: 0,
  data: {
    from: "S00",
    to: "S02",
    id: "A9",
    mode: "ambient",
    kg: 20,
    bins: 2,
    ready: 330,
    deadline: 430,
    goods: "家电",
  },
};
const scan = {
  key: "SEAL",
  op: "load",
  station: "S00",
  version: 1,
  id: "A9",
  kg: 20,
  bins: 2,
  seal: "ABC",
};
test("写盘失败不发布新班表，重试成功后旧请求有原凭证", () => {
  let writes = 0;
  let log;
  const store = {
    read: () => log,
    write: (data) => {
      writes++;
      if (writes === 2) throw Error("介质满");
      log = data;
    },
  };
  let office = new Office(localRun(), store);
  let first = office.execute(book);
  assert.equal(first.retry, false);
  assert.equal(office.query({ op: "summary" }).version, 1);
  assert.throws(() => office.execute(scan), /介质满/);
  assert.equal(office.run.version, 1);
  assert.equal(office.query({ op: "ticket", id: "A9" }).row.status, "booked");
  assert.equal(office.query({ op: "balance" }).rows[1].loaded.kg, 0);
  assert.equal(log.events.length, 1);
  let retry = office.execute(scan);
  assert.equal(retry.version, 2);
  assert.equal(writes, 3);
  let after = new Office(localRun(), store);
  assert.equal(after.execute(scan).retry, true);
  assert.equal(writes, 3);
  assert.equal(after.query({ op: "manifest" }).collection[0].status, "loaded");
  assert.equal(after.query({ op: "balance" }).rows[1].held.bins, 0);
  assert.equal(
    after.query({ op: "roll", id: "S00", data: [{ ...scan, mode: "ambient" }] })
      .ok,
    true,
  );
  assert.deepEqual(after.query({ op: "balance" }).audit[1].actual, ["A9"]);
});
test("校验站次表与日志，在恢复时重查业务约束", () => {
  let run = recover(localRun(), null);
  run.accept(book);
  run.accept(scan);
  let route = localRun();
  route.stops[3].arrival++;
  assert.throws(() => recover(route, snapshot(run)), /站次表/);
  let tampered = snapshot(run);
  tampered.events[1].kg = 999;
  assert.throws(() => recover(localRun(), tampered), /日志损坏/);
  assert.equal(run.events[1].kg, 20);
  run.events.push(run.events[0]);
  assert.throws(() => recover(localRun(), snapshot(run)), /重复事件/);
  run.events.pop();
  run.events[1].kg = 23;
  assert.throws(() => recover(localRun(), snapshot(run)), /称重/);
});
test("新存档不读半写文件，已损坏的正本不当空班", (t) => {
  let dir = mkdtempSync(join(tmpdir(), "line-"));
  t.after(() => rmSync(dir, { recursive: true }));
  let store = persist(dir);
  assert.equal(store.read(), null);
  let office = new Office(localRun(), store);
  let proposal = office.query({ op: "quote", data: book.data });
  assert.equal(proposal.ok, true);
  assert.equal(store.read(), null);
  office.execute(book);
  writeFileSync(join(dir, "manifest.json.next"), "{");
  let restored = new Office(localRun(), persist(dir));
  assert.equal(restored.run.version, 1);
  assert.equal(restored.execute(book).retry, true);
  restored.execute(scan);
  let second = new Office(localRun(), store);
  assert.equal(second.run.bay.loaded[0].kg, 20);
  assert.deepEqual(second.run.events, [book, scan]);
  writeFileSync(join(dir, "manifest.json"), "[");
  assert.throws(() => new Office(localRun(), store), SyntaxError);
});
test("不同请求占用同一版只落一笔，查询副本不可改写运单", () => {
  let log;
  let office = new Office(localRun(), {
    read: () => log,
    write: (r) => (log = r),
  });
  let other = { ...book, key: "ALT", data: { ...book.data, id: "B" } };
  office.execute(book);
  assert.throws(() => office.execute(other), /更新/);
  assert.equal(log.events.length, 1);
  let read = office.query({ op: "ticket", id: "A9" });
  read.row.kg = 300;
  read.history[0].data.goods = "新货";
  let manifest = office.query({ op: "manifest", id: "S01" });
  manifest.through[0].goods = "改动";
  assert.equal(office.run.rows.get("A9").kg, 20);
  assert.equal(office.run.events[0].data.goods, "家电");
  assert.equal(office.run.rows.get("A9").goods, "家电");
  assert.throws(() => office.query({ op: "history" }), /未知/);
});
