import { make, field, station, submit, ticket, button } from "./elements.js";
function unloading(row, commit) {
  let form = make("form");
  field(form, "seal", "实物封签");
  field(form, "receiver", "签收人");
  submit(form, "核对卸货", (data) =>
    commit({ op: "deliver", id: row.id, ...data }),
  );
  return form;
}
function loading(row, commit) {
  let form = make("form");
  field(form, "seal", "新封签");
  field(form, "kg", "过秤千克", "", "number");
  field(form, "bins", "实装箱数", "", "number");
  submit(form, "装车", (data) => commit({ op: "load", id: row.id, ...data }));
  return form;
}
export function cancel(row, commit) {
  let form = make("form");
  field(form, "reason", "撤销原因");
  submit(form, "退单", (data) => commit({ op: "cancel", id: row.id, ...data }));
  return form;
}
export async function show({ root, selected, query, commit }) {
  const stop = await query({ op: "manifest", id: selected });
  const due = stop.arrival.filter((r) => r.status === "loaded");
  const waiting = stop.collection.filter((r) => r.status === "booked");
  root.dataset.place = selected;
  root.append(make("h2", station(stop.station)));
  if (!stop.active) root.append(make("p", "查看站次，仅当前站可交接"));
  else {
    let tip = due.length
      ? "先卸货 " + due.length + " 单"
      : waiting.length
        ? "待装 " + waiting.length + " 单"
        : "本站已清";
    root.append(make("b", tip));
    if (!due.length && !waiting.length)
      root.append(
        button(stop.next ? "发往下一站" : "收班", () => commit({ op: "depart" })),
      );
  }
  for (let [title, list] of [
    ["本站到件", stop.arrival],
    ["交寄", stop.collection],
    ["经停", stop.through],
  ]) {
    const group = make("section");
    group.append(make("h3", title + " · " + list.length));
    for (let row of list) {
      let card = ticket(row);
      if (stop.active && due.includes(row)) card.append(unloading(row, commit));
      if (stop.active && waiting.includes(row)) {
        if (!due.length) card.append(loading(row, commit));
        card.append(cancel(row, commit));
      }
      group.append(card);
    }
    root.append(group);
  }
}
