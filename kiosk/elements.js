export function make(tag, content, cls) {
  let el = document.createElement(tag);
  if (content !== undefined) el.textContent = content;
  if (cls) el.className = cls;
  return el;
}
export function button(text, action) {
  const b = make("button", text);
  b.type = "button";
  b.onclick = action;
  return b;
}
export function field(form, name, caption, value = "", type = "text") {
  let wrapper = make("label", caption);
  let control = make("input");
  control.required = true;
  control.name = name;
  control.type = type;
  if (type === "number") control.min = 0;
  control.value = value;
  wrapper.append(control);
  form.append(wrapper);
  return control;
}
export function select(form, name, caption, options, value) {
  const parent = make("label", caption);
  let box = make("select");
  box.name = name;
  box.required = true;
  for (let [code, text] of options) box.add(new Option(text, code));
  if (value !== undefined) box.value = value;
  parent.append(box);
  form.append(parent);
  return box;
}
export function submit(form, caption, action) {
  const send = make("button", caption);
  form.append(send);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (send.disabled) return;
    send.disabled = true;
    try {
      const record = Object.fromEntries(new FormData(form));
      for (let field of form.querySelectorAll("[type=number]"))
        record[field.name] = field.valueAsNumber;
      await action(record);
    } finally {
      send.disabled = false;
    }
  };
  return send;
}
export function clock(minutes) {
  return [Math.floor(minutes / 60), minutes % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
export const statuses = {
  loaded: "在车",
  booked: "已留舱",
  cancelled: "已取消",
  delivered: "已签收",
  arrived: "到站",
  finished: "已收班",
};
export function station(row) {
  return (
    row.id +
    " " +
    row.name +
    " " +
    clock(row.arrival) +
    "–" +
    clock(row.departure)
  );
}
export function ticket(row) {
  let item = make("article");
  item.dataset.ticket = row.id;
  item.append(
    make("b", row.id + " · " + row.goods + " · " + statuses[row.status]),
  );
  item.append(
    make(
      "div",
      row.from +
        " → " +
        row.to +
        " / " +
        row.kg +
        " 千克 · " +
        row.bins +
        " 箱 " +
        (row.mode === "chill" ? "冷藏" : "常温"),
    ),
  );
  if (row.seal) item.append(make("small", "封签 " + row.seal));
  if (row.receiver) item.append(make("p", "签收 " + row.receiver));
  if (row.reason) item.append(make("p", "取消原因 " + row.reason));
  return item;
}
