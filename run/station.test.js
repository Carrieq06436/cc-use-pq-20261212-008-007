import test from "node:test";
import assert from "node:assert/strict";
import { localRun } from "./route.js";
import { Dispatch } from "./handover.js";
import { roll } from "./roll.js";
const data = {
  id: "M",
  goods: "桃子",
  kg: 13,
  bins: 1,
  from: "S00",
  to: "S01",
  mode: "chill",
  ready: 360,
  deadline: 400,
};
const load = { id: "M", seal: "S-123", kg: 13, bins: 1 };
const unload = { id: "M", seal: "S-123", receiver: "  南门  " };
function step(run, op, input = {}) {
  return run.accept({
    op,
    station: run.station.id,
    key: "T" + run.version,
    version: run.version,
    ...input,
  });
}
function start() {
  let run = new Dispatch(localRun());
  step(run, "book", { data });
  return run;
}
test("预留和交接失败不消耗版本", () => {
  let run = start();
  assert.throws(() => step(run, "depart"), /待装/);
  assert.throws(() => step(run, "load", { ...load, station: "S02" }), /不符/);
  assert.throws(() => step(run, "load", { ...load, kg: 12 }), /称重/);
  assert.throws(() => step(run, "load", { ...load, bins: 12 }), /箱数/);
  assert.throws(() => step(run, "load", { ...load, seal: "*" }), /编号/);
  assert.throws(() => step(run, "book", { data }), /编号已用/);
  assert.equal(run.version, 1);
  assert.equal(run.rows.get("M").status, "booked");
  assert.equal(run.bay.held[0].chilled, 1);
  let receipt = step(run, "load", load);
  assert.equal(receipt.version, 2);
  assert.equal(receipt.status, "loaded");
  assert.equal(run.bay.held[0].chilled, 0);
});
test("两终端提交旧版与同号重发必须分清", () => {
  let run = start();
  const action = structuredClone(run.events[0]);
  const receipt = run.accept(action);
  assert.equal(receipt.retry, true);
  assert.equal(receipt.version, 1);
  assert.equal(run.events.length, 1);
  assert.throws(() => run.accept({ ...action, key: "OTHER" }), /更新/);
  assert.throws(
    () => run.accept({ ...action, data: { ...data, kg: 12 } }),
    /内容不同/,
  );
  step(run, "load", load);
  step(run, "depart");
  assert.equal(run.accept(action).station, "S00");
  assert.equal(run.station.id, "S01");
  assert.equal(run.version, 3);
});
test("先卸后装，重验封签，清站后下一段实装接续", () => {
  let run = start();
  let onward = { ...data, id: "N", from: "S01", to: "S04", deadline: 480 };
  step(run, "book", { data: onward });
  step(run, "load", load);
  step(run, "depart");
  let next = { ...load, id: "N" };
  assert.equal(run.due()[0].id, "M");
  assert.throws(() => step(run, "load", next), /先卸/);
  assert.throws(() => step(run, "depart"), /还有到件/);
  assert.throws(() => step(run, "deliver", { ...unload, seal: "WRONG" }), /封签/);
  assert.throws(() => step(run, "deliver", { ...unload, receiver: " " }), /名称/);
  assert.equal(run.lookup("M").row.status, "loaded");
  step(run, "deliver", unload);
  assert.equal(run.rows.get("M").receiver, "南门");
  assert.throws(() => step(run, "load", next), /封签已使用/);
  step(run, "load", { ...next, seal: "FRESH" });
  step(run, "depart");
  assert.equal(run.manifest().through[0].id, "N");
  assert.equal(run.bay.audit()[1].actual[0], "N");
  assert.equal(run.lookup("M").history.length, 3);
  assert.deepEqual(run.statistics(), {
    loaded: { kg: 13, bins: 1, count: 1 },
    delivered: { kg: 13, bins: 1, count: 1 },
  });
});
test("退单限待装，保留原因，发车后不接错站单", () => {
  let run = start();
  assert.throws(() => step(run, "cancel", { id: "M", reason: "" }), /名称/);
  step(run, "cancel", { id: "M", reason: "来不及" });
  assert.equal(run.lookup("M").row.reason, "来不及");
  assert.equal(run.bay.table()[0].remaining.chilled, 6);
  assert.equal(run.bay.orders.get("M").stage, "void");
  assert.throws(
    () => step(run, "cancel", { id: "M", reason: "重复" }),
    /仅可取消/,
  );
  step(run, "depart");
  assert.throws(() => run.quote(data), /已过/);
  assert.equal(run.manifest("S00").active, false);
  assert.equal(run.manifest("S01").active, true);
  assert.equal(run.manifest("S01").arrival[0].status, "cancelled");
});
test("每站都要清，收班仍可查旧单和确认重发", () => {
  let run = start();
  step(run, "load", load);
  assert.throws(
    () => step(run, "cancel", { id: "M", reason: "撤回" }),
    /仅可取消/,
  );
  step(run, "depart");
  step(run, "deliver", unload);
  while (!run.closed) step(run, "depart");
  assert.equal(run.station.id, "S22");
  assert.equal(run.manifest().next, null);
  assert.equal(run.manifest().active, false);
  assert.equal(run.accept(run.events.at(-1)).status, "finished");
  assert.throws(() => step(run, "depart"), /结束/);
  assert.throws(() => run.quote(data), /结束/);
  assert.equal(run.lookup("M").row.status, "delivered");
  assert.throws(() => run.lookup("XXX"), /没有/);
});
test("实点只算首扫，错温区与额外件分开列", () => {
  let run = start();
  let scan = { ...load, mode: "chill" };
  let draft = roll(run, "S00", []);
  assert.equal(draft.ok, false);
  assert.deepEqual(draft.problems.waiting, ["M"]);
  step(run, "load", load);
  assert.deepEqual(roll(run, "S00", []).problems.miss, ["M"]);
  let bad = roll(run, "S00", [
    { ...scan, mode: "ambient" },
    scan,
    { ...scan, seal: "EX", kg: 410 },
  ]);
  assert.deepEqual(bad.problems.mismatch[0].fields, ["mode"]);
  assert.deepEqual(bad.problems.extra, ["EX"]);
  assert.deepEqual(bad.problems.duplicate, ["S-123"]);
  assert.deepEqual(bad.problems.exceeded, ["kg"]);
  assert.equal(bad.confirmed.kg, 0);
  assert.equal(bad.scanned.kg, 423);
  assert.equal(bad.scanned.chilled, 1);
  assert.equal(run.version, 2);
  let ok = roll(run, "S00", [scan]);
  assert.equal(ok.ok, true);
  assert.equal(ok.confirmed.chilled, 1);
  assert.deepEqual(ok.matched, ["M"]);
  step(run, "depart");
  assert.throws(() => roll(run, "S00", [scan]), /当前/);
  let retained = roll(run, "S01", [scan]);
  assert.deepEqual(retained.problems.retained, [load.seal]);
  assert.deepEqual(retained.problems.unloaded, ["M"]);
  assert.equal(retained.ok, false);
  step(run, "deliver", unload);
  assert.equal(roll(run, "S01", []).ok, true);
});
