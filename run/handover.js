import { Bay } from "./bay.js";
import { requireThat, amount, code, label } from "./route.js";
export class Dispatch {
  constructor(route) {
    this.route = route;
    this.bay = new Bay(route);
    this.index = 0;
    this.station = this.route.stops[0];
    this.closed = false;
    this.rows = new Map();
    this.events = [];
    this.done = new Map();
  }
  get version() {
    return this.events.length;
  }
  accept(action) {
    requireThat(action && typeof action === "object", "缺少来件");
    const key = code(action.key);
    const signature = JSON.stringify(action);
    if (this.done.has(key)) {
      let existing = this.done.get(key);
      requireThat(existing.signature === signature, "重复编号内容不同");
      return { ...existing.receipt, retry: true };
    }
    requireThat(!this.closed, "班次已结束");
    requireThat(action.version === this.version, "站务记录已更新，请重读");
    let result = this.apply(action);
    const receipt = {
      version: this.version + 1,
      retry: false,
      id: action.id || result.id,
      status: result.status,
      station: this.station.id,
    };
    this.events.push(structuredClone(action));
    this.done.set(key, { signature, receipt });
    return { ...receipt };
  }
  apply(a) {
    switch (a.op) {
      case "book":
        return this.book(a.data);
      case "load":
        return this.load(a);
      case "cancel":
        return this.cancel(a);
      case "deliver":
        return this.deliver(a);
      case "depart":
        return this.depart(a);
      default:
        throw Error("未知交接动作");
    }
  }
  quote(data) {
    requireThat(!this.closed, "班次已结束");
    let order = this.route.offer(data);
    requireThat(this.route.number(order.from) >= this.index, "交寄站已过");
    return { order, ...this.bay.check(order) };
  }
  book(data) {
    let { order } = this.quote(data);
    requireThat(!this.rows.has(order.id), "运单编号已用");
    this.bay.reserve(order);
    let record = { ...order, status: "booked" };
    this.rows.set(record.id, record);
    return record;
  }
  cancel({ id, reason }) {
    const row = this.rows.get(code(id));
    requireThat(row?.status === "booked", "仅可取消未装运件");
    const why = label(reason);
    this.bay.change(id, "void");
    Object.assign(row, { status: "cancelled", reason: why });
    return row;
  }
  due() {
    return Array.from(this.rows.values()).filter(
      (r) => r.to === this.station.id && r.status === "loaded",
    );
  }
  atStop(a) {
    requireThat(a.station === this.station.id, "当前站次不符");
  }
  load(a) {
    this.atStop(a);
    const row = this.rows.get(code(a.id));
    requireThat(
      row?.status === "booked" && row.from === a.station,
      "本站无此待装件",
    );
    requireThat(!this.due().length, "请先卸清本站到件");
    requireThat(row.kg === a.kg && row.bins === a.bins, "称重或箱数不符");
    const seal = code(a.seal);
    requireThat(
      !Array.from(this.rows.values()).some((r) => r.seal === seal),
      "封签已使用",
    );
    this.bay.change(row.id, "loaded");
    Object.assign(row, { status: "loaded", seal });
    return row;
  }
  deliver(a) {
    this.atStop(a);
    const row = this.rows.get(code(a.id));
    requireThat(
      row?.status === "loaded" && row.to === a.station,
      "本站无此待卸件",
    );
    requireThat(row.seal === a.seal, "请核对封签");
    const receiver = label(a.receiver);
    this.bay.change(row.id, "delivered");
    Object.assign(row, { status: "delivered", receiver });
    return row;
  }
  depart(a) {
    this.atStop(a);
    requireThat(this.due().length === 0, "本站还有到件");
    const waiting = Array.from(this.rows.values()).filter(
      (r) => r.from === a.station && r.status === "booked",
    );
    requireThat(!waiting.length, "本站尚有待装件");
    if (this.index === this.route.stops.length - 1) {
      this.closed = true;
      return { status: "finished", id: a.station };
    }
    this.index++;
    this.station = this.route.stops[this.index];
    return { status: "arrived", id: this.station.id };
  }
  manifest(id = this.station.id) {
    const index = this.route.number(id);
    const all = Array.from(this.rows.values());
    return structuredClone({
      station: this.route.stops[index],
      active: !this.closed && index === this.index,
      collection: all.filter((r) => r.from === id),
      arrival: all.filter((r) => r.to === id),
      through: all.filter(
        (r) =>
          this.route.number(r.from) < index &&
          this.route.number(r.to) > index &&
          r.status !== "cancelled",
      ),
      next: this.bay.table()[index] ?? null,
    });
  }
  summary() {
    return {
      route: this.route.id,
      stops: structuredClone(this.route.stops),
      active: this.station.id,
      version: this.version,
      closed: this.closed,
      totals: this.statistics(),
    };
  }
  statistics() {
    const totals = {};
    for (let r of this.rows.values()) {
      let entry = (totals[r.status] ??= { kg: 0, bins: 0, count: 0 });
      entry.count++;
      entry.kg += r.kg;
      entry.bins += r.bins;
    }
    return totals;
  }
  lookup(id) {
    const row = this.rows.get(code(id));
    requireThat(row, "没有这张运单");
    return structuredClone({
      row,
      path: this.route.path(row.from, row.to),
      history: this.events.filter((e) => (e.data?.id ?? e.id) === id),
    });
  }
}
