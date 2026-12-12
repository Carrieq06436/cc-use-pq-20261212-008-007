import test from "node:test";
import assert from "node:assert/strict";
import { localRun, Route, time } from "./route.js";
import { Bay, units } from "./bay.js";
const route = localRun();
const parcel = {
  id: "CF",
  from: "S00",
  to: "S04",
  ready: 370,
  deadline: 472,
  mode: "chill",
  kg: 40,
  bins: 3,
  goods: "  莲藕 ",
};
test("同一乡镇按车次前后区分", () => {
  assert.equal(route.stops.length, 23);
  assert.equal(route.stops[21].name, route.stops[1].name);
  assert.equal(route.interval("S01", "S21")[1], 21);
  assert.equal(route.path("S01", "S21").length, 20);
  assert.equal(route.path("S21", "S22")[0].to, "S22");
  assert.throws(() => route.path("S21", "S01"), /停靠/);
  assert.throws(() => route.interval("S01", "S01"), /顺序/);
  assert.throws(() => route.number("S91"), /不在/);
  assert.equal(time(route.stops[1].departure), "06:38");
});
test("班表需有序且标识稳定", () => {
  let copy = structuredClone(route);
  copy.stops[7].id = "S00";
  assert.throws(() => new Route(copy), /重复/);
  copy.stops[7].id = "S07";
  copy.stops[7].arrival = copy.stops[6].departure;
  assert.throws(() => new Route(copy), /范围/);
  copy.stops[7].arrival = route.stops[7].arrival;
  copy.stops[4].capacity.chilled = 25;
  assert.throws(() => new Route(copy), /范围/);
  assert.throws(() => new Route({ id: "B", stops: [route.stops[1]] }), /数量/);
});
test("恰好发车备妥且准点抵达仍能收件", () => {
  let offered = route.offer(parcel);
  assert.equal(offered.goods, "莲藕");
  assert.equal(parcel.goods, "  莲藕 ");
  assert.deepEqual(units(offered), { kg: 40, bins: 3, chilled: 3 });
  assert.throws(() => route.offer({ ...parcel, ready: 371 }), /来不及/);
  assert.throws(() => route.offer({ ...parcel, deadline: 471 }), /太晚/);
  assert.throws(() => route.offer({ ...parcel, mode: "freeze" }), /温区/);
  assert.throws(() => route.offer({ ...parcel, kg: 4.3 }), /范围/);
  assert.throws(() => route.offer({ ...parcel, bins: 0 }), /范围/);
  assert.throws(() => route.offer({ ...parcel, id: "X X" }), /编号/);
  assert.throws(() => route.offer({ ...parcel, goods: " " }), /名称/);
});
test("全程余量来自不同区间，不得仅按净重", () => {
  const bay = new Bay(route);
  const q = route.offer(parcel);
  const first = bay.check(q);
  assert.equal(first.ok, true);
  assert.deepEqual(first.free, { kg: 360, bins: 22, chilled: 5 });
  bay.reserve(q);
  const again = bay.check(q);
  assert.equal(again.ok, false);
  assert.equal(again.first, 1);
  assert.deepEqual(
    again.constraints.map((x) => x.from),
    ["S01", "S03"],
  );
  assert.deepEqual(again.constraints[0].short, { chilled: 1 });
  assert.throws(() => bay.reserve({ ...q, id: "OTHER" }), /余量不足 S01/);
  assert.equal(bay.orders.size, 1);
  assert.equal(bay.balance(0).chilled, 3);
  assert.equal(bay.balance(1).chilled, 2);
  assert.equal(bay.balance(4).chilled, 6);
});
test("普通件也消耗总箱位，复核同时报告重量与箱数", () => {
  const bay = new Bay(route);
  bay.reserve(route.offer({ ...parcel, mode: "ambient", kg: 360, bins: 22 }));
  let report = bay.check(route.offer(parcel));
  assert.equal(report.free.chilled, 5);
  assert.equal(report.free.kg, 0);
  assert.deepEqual(report.constraints[2].short, { kg: 20, bins: 3 });
  assert.deepEqual(report.constraints[3].short, { kg: 40, bins: 1 });
  assert.equal(bay.balance(2).bins, 0);
  assert.equal(bay.balance(3).kg, 0);
  assert.equal(bay.audit()[4].orders.length, 0);
});
test("同站卸完释放下一段，同封签历史不消掉", () => {
  let bay = new Bay(route);
  const first = route.offer({ ...parcel, bins: 5 });
  const second = route.offer({
    ...parcel,
    id: "NEW",
    bins: 6,
    from: "S04",
    to: "S05",
    deadline: 600,
  });
  bay.reserve(first);
  bay.reserve(second);
  assert.equal(bay.balance(4).chilled, 0);
  bay.change(first.id, "loaded");
  assert.equal(bay.held[2].bins, 0);
  assert.equal(bay.loaded[2].bins, 5);
  assert.equal(bay.balance(1).chilled, 0);
  assert.throws(() => bay.change(first.id, "void"), /不能/);
  bay.change(first.id, "delivered");
  assert.deepEqual(bay.audit()[3].actual, ["CF"]);
  assert.deepEqual(bay.audit()[4].actual, []);
  assert.throws(() => bay.change(first.id, "delivered"), /尚未/);
  bay.change(second.id, "void");
  assert.equal(bay.balance(4).chilled, 6);
  assert.throws(() => bay.reserve(second), /已预留/);
});
test("发出的分段副本不回写，账实偏差可以查出站次", () => {
  let bay = new Bay(route);
  let book = route.offer(parcel);
  bay.reserve(book);
  let rows = bay.table();
  rows[0].held.kg = 0;
  rows[1].remaining.bins = 90;
  book.kg = 999;
  assert.equal(bay.balance(0).kg, 380);
  assert.equal(bay.balance(1).bins, 20);
  bay.audit();
  bay.held[2].kg++;
  assert.throws(() => bay.audit(), /配额不平 S02/);
  bay.held[2].kg--;
  bay.loaded[3].kg++;
  assert.throws(() => bay.audit(), /实装不平 S03/);
});
test("逐段对照往返全程多批预留、撤回、实装", () => {
  const bay = new Bay(route);
  let accepted = [];
  for (let i = 0; i < 80; i++) {
    let a = (i * 7) % 22;
    let b = Math.min(22, a + 1 + (i % 6));
    let q = route.offer({
      ...parcel,
      id: "X" + i,
      from: route.stops[a].id,
      to: route.stops[b].id,
      deadline: 1440,
      mode: i % 3 ? "ambient" : "chill",
    });
    if (!bay.check(q).ok) continue;
    bay.reserve(q);
    let state = i % 5 === 0 ? "void" : i % 2 ? "loaded" : "booked";
    if (state !== "booked") bay.change(q.id, state);
    if (state !== "void") accepted.push({ q, a, b, state });
  }
  assert.ok(accepted.length > 35);
  for (let [i, row] of bay.table().entries()) {
    let crossing = accepted.filter((x) => x.a <= i && x.b > i);
    assert.equal(row.remaining.kg, row.capacity.kg - crossing.length * 40);
    assert.equal(
      row.loaded.bins,
      crossing.filter((x) => x.state === "loaded").length * 3,
    );
    assert.equal(
      row.remaining.chilled,
      row.capacity.chilled -
        crossing.filter((x) => x.q.mode === "chill").length * 3,
    );
    assert.deepEqual(
      bay.audit()[i].orders,
      crossing.map((x) => x.q.id),
    );
  }
});
