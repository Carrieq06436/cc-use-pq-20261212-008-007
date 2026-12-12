import test from "node:test";
import assert from "node:assert/strict";
import { Office } from "./journal.js";
import { localRun } from "./route.js";
test("往返同名站分开办，换机恢复时在车凭据和历史载量仍可复查", () => {
  let saved;
  const storage = { read: () => saved, write: (data) => (saved = data) };
  let office = new Office(localRun(), storage);
  const send = (op, extra = {}) =>
    office.execute({
      op,
      ...extra,
      station: office.run.station.id,
      version: office.run.version,
      key: "ORDER-" + office.run.version,
    });
  const data = {
    goods: "寄存包",
    id: "OUT",
    from: "S01",
    to: "S21",
    ready: 388,
    deadline: 948,
    bins: 5,
    kg: 220,
    mode: "chill",
  };
  send("book", { data });
  send("book", {
    data: { ...data, id: "IN", from: "S21", to: "S22", deadline: 976 },
  });
  const first = office.query({ op: "manifest", id: "S01" });
  assert.equal(first.arrival.length, 0);
  assert.equal(first.collection[0].id, "OUT");
  const returning = office.query({ op: "manifest", id: "S21" });
  assert.equal(returning.arrival[0].id, "OUT");
  assert.equal(returning.collection[0].id, "IN");
  assert.equal(first.station.name, returning.station.name);
  send("depart");
  let scan = { id: "OUT", kg: 220, bins: 5, seal: "LID9" };
  send("load", scan);
  for (let i = 1; i < 21; i++) {
    const pos = office.run.station.id;
    let report = office.query({
      op: "roll",
      id: pos,
      data: [{ ...scan, mode: "chill" }],
    });
    assert.equal(report.ok, true);
    assert.deepEqual(report.matched, ["OUT"]);
    assert.equal(office.run.bay.loaded[i].kg, 220);
    assert.equal(office.run.bay.held[i].kg, 0);
    send("depart");
    office = new Office(localRun(), storage);
    assert.equal(office.run.index, i + 1);
    assert.equal(office.run.rows.get("OUT").seal, "LID9");
  }
  assert.throws(() => send("depart"), /到件/);
  let back = { ...scan, id: "IN", seal: "LID10" };
  assert.throws(() => send("load", back), /先卸/);
  send("deliver", { id: "OUT", seal: "LID9", receiver: "桥西店" });
  assert.throws(() => send("depart"), /待装/);
  send("load", back);
  const view = office.query({ op: "balance" });
  assert.deepEqual(view.audit[20].actual, ["OUT"]);
  assert.deepEqual(view.audit[21].actual, ["IN"]);
  assert.equal(view.rows[21].remaining.chilled, 0);
  send("depart");
  send("deliver", { id: "IN", seal: "LID10", receiver: "配送站" });
  assert.equal(send("depart").status, "finished");
  office = new Office(localRun(), storage);
  assert.equal(office.run.closed, true);
  assert.deepEqual(office.run.statistics().delivered, {
    count: 2,
    kg: 440,
    bins: 10,
  });
  assert.equal(office.run.lookup("OUT").path.length, 20);
  assert.equal(office.run.lookup("IN").path.length, 1);
  let summary = office.query({ op: "summary" });
  summary.stops[1].name = "其他站";
  assert.equal(office.run.route.stops[1].name, "桥西");
});
