import { code, amount, requireThat } from "./route.js";
import { units } from "./bay.js";
function add(total, box) {
  for (let key in total) total[key] += box[key];
}
function empty() {
  return { kg: 0, bins: 0, chilled: 0 };
}
function validate(row) {
  const seal = code(row.seal);
  const kg = amount(row.kg, 1, 5000);
  const bins = amount(row.bins, 1, 200);
  requireThat(["ambient", "chill"].includes(row.mode), "封签温区错误");
  return { seal, kg, bins, mode: row.mode };
}
export function roll(run, station, scans) {
  requireThat(station === run.station.id && !run.closed, "非当前交接站");
  requireThat(Array.isArray(scans) && scans.length <= 400, "扫描清单无效");
  const planned = Array.from(run.rows.values()).filter(
    (row) => row.status === "loaded" && row.to !== station,
  );
  const expected = new Map(planned.map((row) => [row.seal, row]));
  const unloaded = run.due();
  const due = new Set(unloaded.map((r) => r.seal));
  const miss = [];
  const extra = [];
  const duplicate = [];
  const mismatch = [];
  const retained = [];
  const matched = [];
  const scanned = empty();
  const confirmed = empty();
  const seen = new Set();
  for (const input of scans) {
    const item = validate(input);
    const seal = item.seal;
    if (seen.has(seal)) {
      duplicate.push(seal);
      continue;
    }
    seen.add(seal);
    add(scanned, units(item));
    if (due.has(seal)) {
      retained.push(seal);
      continue;
    }
    const row = expected.get(seal);
    if (!row) {
      extra.push(seal);
      continue;
    }
    const fields = ["kg", "bins", "mode"].filter(
      (name) => row[name] !== item[name],
    );
    if (fields.length) {
      mismatch.push({
        id: row.id,
        seal,
        fields,
        recorded: units(row),
        actual: units(item),
      });
      continue;
    }
    matched.push(row.id);
    add(confirmed, units(row));
  }
  for (let row of planned) if (!seen.has(row.seal)) miss.push(row.id);
  let waiting = Array.from(run.rows.values()).filter(
    (row) => row.status === "booked" && row.from === station,
  );
  const capacity = run.station.capacity || empty();
  const exceeded = Object.keys(capacity).filter(
    (key) => capacity[key] < scanned[key],
  );
  let problems = {
    duplicate,
    extra,
    miss,
    mismatch,
    retained,
    exceeded,
    waiting: waiting.map((r) => r.id),
    unloaded: unloaded.map((r) => r.id),
  };
  return {
    station,
    version: run.version,
    scanned,
    confirmed,
    matched,
    problems,
    ok: Object.values(problems).every((list) => list.length === 0),
  };
}
