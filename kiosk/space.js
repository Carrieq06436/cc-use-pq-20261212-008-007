import { make, select, button } from "./elements.js";
const units = { kg: "重量", bins: "箱位", chilled: "冷藏位" };
function measure(leg, key) {
  const block = make("div");
  let label = units[key] + " " + leg.remaining[key] + " / " + leg.capacity[key];
  let meter = make("meter");
  meter.max = leg.capacity[key] || 1;
  meter.value = leg.remaining[key];
  meter.setAttribute("aria-label", label);
  meter.low = meter.max * 0.25;
  meter.high = meter.max * 0.6;
  meter.optimum = meter.max;
  block.append(make(leg.remaining[key] ? "b" : "strong", label), meter);
  block.append(
    make("small", "预留 " + leg.held[key] + " · 实装 " + leg.loaded[key]),
  );
  return block;
}
function report(row, audit) {
  let line = make("article");
  line.dataset.leg = row.from;
  let bar = make("div", undefined, "grid");
  for (let key in units) bar.append(measure(row, key));
  const info = make("details");
  info.append(
    make("summary", "查对运单 " + audit.orders.length),
    make("p", audit.orders.join("、") || "无占用"),
    make("p", "实装记录 " + (audit.actual.join("、") || "无")),
  );
  line.append(make("h3", row.from + " → " + row.to), bar, info);
  return line;
}
export async function show({ root, summary, query }) {
  let { rows, audit } = await query({ op: "balance" });
  const panel = make("div");
  let form = make("div", undefined, "actions");
  let dimension = select(form, "dimension", "先看余量最少的区间", [
    ["", "行车次序"],
    ...Object.entries(units),
  ]);
  let only = false;
  function draw() {
    let active = summary.stops.findIndex((s) => s.id === summary.active);
    let key = dimension.value;
    const visible = rows
      .map((row, i) => ({ row, i }))
      .filter(({ i }) => !only || (!summary.closed && i >= active));
    if (key) visible.sort((a, b) => a.row.remaining[key] - b.row.remaining[key]);
    panel.replaceChildren(...visible.map(({ row, i }) => report(row, audit[i])));
    if (!visible.length) panel.append(make("p", "无剩余区间"));
  }
  dimension.onchange = draw;
  let toggle = button("只看未发车", () => {
    only = !only;
    toggle.textContent = only ? "看全程" : "只看未发车";
    draw();
  });
  form.append(toggle);
  root.append(make("h2", "分段余量 / 额定值"), form, panel);
  draw();
}
