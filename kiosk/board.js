import { make, station, button, statuses } from "./elements.js";
const get = (id) => document.getElementById(id);
let summary,
  selected,
  view,
  token = 0,
  busy = false;
const panes = {
  check: () => import("./check.js"),
  counter: () => import("./counter.js"),
  steward: () => import("./steward.js"),
  trace: () => import("./trace.js"),
  space: () => import("./space.js"),
};
async function call(input, write = false) {
  let response = await fetch(write ? "/post" : "/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  let result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
function tell(text) {
  get("note").textContent = text;
}
function refreshHeader() {
  get("current").textContent = summary.closed
    ? "已收班"
    : "当前 " + summary.active + " · 第 " + summary.version + " 版";
  get("route").textContent = summary.route;
  get("summary").textContent =
    Object.entries(summary.totals)
      .map(
        ([key, counts]) =>
          statuses[key] + " " + counts.count + " 单 / " + counts.kg + " 千克",
      )
      .join("　") || "暂无货物";
  get("stops").replaceChildren(
    ...summary.stops.map((row) => {
      let b = button(station(row), () => {
        if (busy) return;
        selected = row.id;
        open("steward");
      });
      b.dataset.stop = row.id;
      if (row.id === summary.active) b.classList.add("here");
      b.setAttribute("aria-pressed", row.id === selected);
      return b;
    }),
  );
  get("stops")
    .querySelector("[aria-pressed=true]")
    ?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
async function reload(message = "") {
  if (busy) return;
  const expected = ++token;
  get("desk").replaceChildren();
  try {
    let { value } = await call({ op: "summary" });
    if (token !== expected) return;
    summary = value;
    selected = value.active;
    refreshHeader();
    tell(message);
    if (view) await open(view, message);
  } catch (error) {
    if (token === expected) tell(error.message);
  }
}
async function open(name, message = "") {
  if (busy || !summary) return;
  view = name;
  const stamp = ++token;
  const active = () => stamp === token;
  const warn = (message) => {
    if (active()) tell(message);
  };
  const perform = async (fn) => {
    try {
      return await fn();
    } catch (error) {
      warn(error.message);
    }
  };
  tell(message);
  refreshHeader();
  const desk = get("desk");
  desk.replaceChildren();
  for (let b of document.querySelectorAll("[data-view]"))
    b.setAttribute("aria-pressed", b.dataset.view === name);
  const query = async (input) => {
    let { value, version } = await call(input);
    if (version !== summary.version) throw Error("站务记录已更新，请重读");
    if (!active()) throw Error("已换站");
    return value;
  };
  const commit = async (action) => {
    if (busy || !active()) return;
    busy = true;
    const payload = {
      ...action,
      station: selected,
      key: crypto.randomUUID().toUpperCase(),
      version: summary.version,
    };
    try {
      let response;
      try {
        response = await call(payload, true);
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        response = await call(payload, true);
      }
      let { value } = response;
      busy = false;
      await reload(
        value.id +
          " " +
          statuses[value.status] +
          " · 第 " +
          value.version +
          " 版",
      );
    } catch (error) {
      busy = false;
      warn(error.message);
    }
  };
  await perform(async () => {
    let mod = await panes[name]();
    if (!active()) return;
    const root = make("div");
    await mod.show({
      root,
      selected,
      summary,
      query,
      commit,
      perform,
      warn,
      active,
    });
    if (active()) {
      root.dataset.panel = name;
      desk.replaceChildren(root);
    }
  });
}
for (let b of document.querySelectorAll("[data-view]"))
  b.onclick = () => open(b.dataset.view);
get("refresh").onclick = () => reload();
reload();
