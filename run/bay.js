import { requireThat, amount } from "./route.js";
const keys = ["kg", "bins", "chilled"];
export function units(order) {
  return {
    kg: order.kg,
    bins: order.bins,
    chilled: order.mode === "chill" ? order.bins : 0,
  };
}
function zero() {
  return { kg: 0, bins: 0, chilled: 0 };
}
export class Bay {
  constructor(route) {
    this.route = route;
    this.legs = route.path(route.stops[0].id, route.stops.at(-1).id);
    this.held = this.legs.map(zero);
    this.loaded = this.legs.map(zero);
    this.orders = new Map();
  }
  check(order) {
    const [start, end] = this.route.interval(order.from, order.to);
    let first = null;
    let free = { kg: Infinity, bins: Infinity, chilled: Infinity };
    const demand = units(order);
    let constraints = [];
    for (let i = start; i < end; i++) {
      const residual = this.balance(i);
      let short = {};
      for (let unit of keys) {
        free[unit] = Math.min(free[unit], residual[unit]);
        if (residual[unit] < demand[unit])
          short[unit] = demand[unit] - residual[unit];
      }
      if (Object.keys(short).length) {
        first ??= i;
        constraints.push({
          leg: i,
          from: this.legs[i].from,
          to: this.legs[i].to,
          short,
        });
      }
    }
    return { ok: first === null, first, free, constraints };
  }
  balance(i) {
    const row = this.legs[amount(i, 0, this.legs.length - 1)];
    return Object.fromEntries(
      keys.map((key) => [
        key,
        row.capacity[key] - this.held[i][key] - this.loaded[i][key],
      ]),
    );
  }
  reserve(order) {
    requireThat(!this.orders.has(order.id), "运单已预留");
    const report = this.check(order);
    requireThat(report.ok, "余量不足 " + report.constraints[0]?.from);
    let [a, b] = this.route.interval(order.from, order.to);
    this.orders.set(order.id, { order: { ...order }, stage: "booked", a, b });
    let values = units(order);
    for (let i = a; i < b; i++) for (let k of keys) this.held[i][k] += values[k];
  }
  change(id, stage) {
    let entry = this.orders.get(id);
    requireThat(entry, "运单没有预留");
    const { order, a, b } = entry;
    let quantities = units(order);
    if (stage === "delivered") {
      requireThat(entry.stage === "loaded", "尚未装车");
      entry.stage = stage;
      return;
    }
    requireThat(
      entry.stage === "booked" && ["void", "loaded"].includes(stage),
      "当前运单不能变更",
    );
    for (let i = a; i < b; i++)
      for (let k of keys) {
        this.held[i][k] -= quantities[k];
        if (stage === "loaded") this.loaded[i][k] += quantities[k];
      }
    entry.stage = stage;
  }
  table() {
    return this.legs.map((leg, i) => ({
      ...leg,
      held: { ...this.held[i] },
      loaded: { ...this.loaded[i] },
      remaining: this.balance(i),
    }));
  }
  audit() {
    let entries = [...this.orders.values()];
    return this.legs.map((leg, index) => {
      const crossing = entries.filter(
        (e) => e.a <= index && index < e.b && e.stage !== "void",
      );
      const actual = crossing.filter((e) => e.stage !== "booked");
      for (let name of keys) {
        const sum = (rows) =>
          rows.reduce((total, entry) => total + units(entry.order)[name], 0);
        requireThat(
          sum(actual) === this.loaded[index][name],
          "实装不平 " + leg.from,
        );
        requireThat(
          sum(crossing) + this.balance(index)[name] === leg.capacity[name],
          "配额不平 " + leg.from,
        );
        requireThat(this.balance(index)[name] >= 0, "超载 " + leg.from);
      }
      return {
        leg: leg.from,
        orders: crossing.map((e) => e.order.id),
        actual: actual.map((e) => e.order.id),
      };
    });
  }
}
