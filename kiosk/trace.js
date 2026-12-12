import { make, field, submit, ticket } from "./elements.js";
const verbs = { book: "预留", load: "装车", deliver: "交付", cancel: "撤单" };
function entry(event) {
  let block = make("li");
  block.append(make("b", "第 " + (event.version + 1) + " 版 " + verbs[event.op]));
  if (event.station) block.append(make("span", " · 经办站 " + event.station));
  if (event.seal) block.append(make("div", "核验封签 " + event.seal));
  block.append(make("small", "流水 " + event.key));
  return block;
}
export function show({ root, query, commit, perform }) {
  let form = make("form");
  let details = make("section");
  field(form, "id", "输入运单号");
  let serial = 0;
  form.oninput = () => {
    serial++;
    details.replaceChildren();
  };
  submit(form, "查询记录", ({ id }) =>
    perform(async () => {
      let request = ++serial;
      details.replaceChildren();
      const { row, path, history } = await query({ op: "ticket", id });
      if (request !== serial) return;
      let card = ticket(row);
      let list = make("ol");
      list.append(...history.map(entry));
      card.append(
        make(
          "p",
          "途经 " +
            path
              .map((leg) => leg.from)
              .concat(row.to)
              .join(" → "),
        ),
        list,
      );
      if (row.status === "booked") {
        let { cancel } = await import("./steward.js");
        card.append(cancel(row, commit));
      }
      if (request === serial) details.append(card);
    }),
  );
  root.append(form, details);
}
