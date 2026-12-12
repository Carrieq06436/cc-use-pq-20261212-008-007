import { make, field, button, submit, select } from "./elements.js";
const reasons = {
  duplicate: "重复扫描",
  extra: "无在车记录",
  miss: "缺少运单",
  mismatch: "规格不符",
  retained: "到件仍在车",
  exceeded: "实测超额",
  waiting: "尚未装车",
  unloaded: "未交付",
};
const measures = { kg: "重量", bins: "箱数", mode: "温区", chilled: "冷位" };
function message(name, entry) {
  if (name === "mismatch")
    return (
      entry.id +
      " / " +
      entry.seal +
      " " +
      entry.fields.map((k) => measures[k]).join("、")
    );
  return name === "exceeded" ? measures[entry] : entry;
}
function totals(title, row) {
  return make(
    "div",
    title + " " + row.kg + " 千克，" + row.bins + " 箱，冷位 " + row.chilled,
  );
}
function results(report, answer) {
  answer.replaceChildren(make("h3", report.ok ? "账实相符" : "需复核"));
  answer.append(totals("实点（同签只计首次）", report.scanned));
  answer.append(totals("已核对", report.confirmed));
  for (let [key, issues] of Object.entries(report.problems)) {
    if (issues.length)
      answer.append(
        make(
          "p",
          reasons[key] + " " + issues.map((e) => message(key, e)).join("，"),
        ),
      );
  }
  if (report.matched.length)
    answer.append(make("p", "相符运单 " + report.matched.join("、")));
}
export function show({ root, selected, summary, query, perform }) {
  if (summary.closed || selected !== summary.active) {
    root.append(make("h2", "请切回当前站次点货"));
    return;
  }
  const scans = [];
  const form = make("form");
  const list = make("ol");
  const body = make("article");
  let revision = 0;
  const seal = field(form, "seal", "封签");
  field(form, "kg", "实测千克", "", "number");
  field(form, "bins", "实点箱数", "", "number");
  select(form, "mode", "温区", [
    ["ambient", "常温"],
    ["chill", "冷藏"],
  ]);
  function render() {
    revision++;
    body.replaceChildren();
    list.replaceChildren(
      ...scans.map((scan, i) => {
        let item = make(
          "li",
          scan.seal +
            " " +
            scan.kg +
            " 千克 / " +
            scan.bins +
            " 箱 " +
            (scan.mode === "chill" ? "冷藏" : "常温"),
        );
        item.append(
          button("移除此条", () => {
            scans.splice(i, 1);
            render();
          }),
        );
        return item;
      }),
    );
  }
  submit(form, "记下一件", (data) => {
    scans.push(data);
    form.reset();
    seal.focus();
    render();
  });
  let verify = button("核对在车货", () =>
    perform(async () => {
      let current = revision;
      let report = await query({ op: "roll", id: selected, data: scans });
      if (current === revision) results(report, body);
    }),
  );
  root.append(
    make("h2", selected + " · 在车盘点"),
    make("p", "按实物逐件登记。换页、读新班表会清空这份草单。"),
    form,
    list,
    verify,
    body,
  );
}
