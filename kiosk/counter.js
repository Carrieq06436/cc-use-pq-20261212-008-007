import {
  make,
  field,
  select,
  station,
  submit,
  button,
  clock,
} from "./elements.js";
const descriptions = { kg: "千克", bins: "箱位", chilled: "冷位" };
function detail(units) {
  return Object.entries(units)
    .map(([k, value]) => value + " " + descriptions[k])
    .join("、");
}
function showQuote(result, box) {
  const { order, free, ok, constraints } = result;
  box.replaceChildren(
    make("h3", order.goods + " " + order.from + " → " + order.to),
  );
  box.append(
    make(
      "p",
      clock(order.ready) + " 备妥，最晚 " + clock(order.deadline) + " 到达",
    ),
  );
  box.append(make("div", "全程可用 " + detail(free)));
  if (!ok) {
    for (let leg of constraints) {
      box.append(
        make("strong", leg.from + "–" + leg.to + " 缺 " + detail(leg.short)),
        make("br"),
      );
    }
  } else box.append(make("p", "可接单，请核对实物后预留"));
}
export function show({ root, selected, summary, query, commit, perform }) {
  const choices = summary.stops.slice(
    summary.stops.findIndex((s) => s.id === summary.active),
  );
  if (summary.closed || choices.length < 2) {
    root.append(make("p", "本班没有可交寄站次"));
    return;
  }
  let start = choices.find((s) => s.id === selected);
  if (!start || start === choices.at(-1)) start = choices[0];
  const form = make("form");
  const report = make("article");
  field(form, "id", "运单号");
  field(form, "goods", "品名");
  const options = choices.map((s) => [s.id, station(s)]);
  let from = select(form, "from", "交寄", options.slice(0, -1), start.id);
  let to = select(form, "to", "接收", options.slice(1));
  const ready = field(form, "ready", "备妥（当天分钟）", 0, "number");
  const deadline = field(
    form,
    "deadline",
    "最晚到达（当天分钟）",
    1440,
    "number",
  );
  const suggest = () => {
    let i = choices.findIndex((s) => s.id === from.value);
    for (let option of to.options)
      option.disabled = choices.findIndex((s) => s.id === option.value) <= i;
    to.value = choices[i + 1].id;
    ready.value = choices[i].arrival;
    deadline.value = choices[i + 1].arrival;
  };
  from.onchange = suggest;
  to.onchange = () =>
    (deadline.value = choices.find((s) => s.id === to.value).arrival);
  suggest();
  field(form, "kg", "重量（千克）", 10, "number");
  field(form, "bins", "箱数", 1, "number");
  select(form, "mode", "运输方式", [
    ["ambient", "常温"],
    ["chill", "冷藏"],
  ]);
  let draft = 0;
  form.oninput = () => {
    draft++;
    report.replaceChildren();
  };
  submit(form, "试配舱位", (data) =>
    perform(async () => {
      let revision = ++draft;
      report.replaceChildren();
      let quoted = await query({ op: "quote", data });
      if (revision !== draft) return;
      showQuote(quoted, report);
      if (quoted.ok)
        report.append(
          button("确认预留", () => {
            if (draft === revision) return commit({ op: "book", data });
          }),
        );
    }),
  );
  root.append(make("h2", "收件试配"), form, report);
}
