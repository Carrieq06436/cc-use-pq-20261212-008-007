export function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}
export function amount(n, low, high) {
  requireThat(
    Number.isSafeInteger(n) && n >= low && n <= high,
    "数量超出范围 " + low + " 至 " + high,
  );
  return n;
}
export function code(id) {
  requireThat(typeof id === "string" && /^[A-Z0-9-]{1,40}$/.test(id), "编号无效");
  return id;
}
export function label(value) {
  requireThat(
    typeof value === "string" && value.trim() && value.length <= 60,
    "名称无效",
  );
  return value.trim();
}
export function time(minutes) {
  return [Math.floor(minutes / 60), minutes % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
export class Route {
  constructor({ id, stops }) {
    this.id = code(id);
    requireThat(
      Array.isArray(stops) && stops.length >= 2 && stops.length <= 100,
      "站点数量不正确",
    );
    let seen = new Set();
    let prior = -1;
    this.stops = stops.map((row, i) => {
      const { name, arrival, departure, capacity } = row;
      let id = code(row.id);
      requireThat(!seen.has(id), "站次编号重复");
      seen.add(id);
      amount(arrival, prior + 1, 1439);
      amount(departure, arrival, 1439);
      prior = departure;
      let limit = null;
      if (i < stops.length - 1) {
        limit = {
          kg: amount(capacity.kg, 1, 5000),
          bins: amount(capacity.bins, 1, 200),
          chilled: amount(capacity.chilled, 0, capacity.bins),
        };
      }
      return { id, name: label(name), arrival, departure, capacity: limit };
    });
  }
  number(id) {
    const index = this.stops.findIndex((s) => s.id === id);
    requireThat(index >= 0, "本站次不在班表中");
    return index;
  }
  interval(from, to) {
    let a = this.number(from),
      b = this.number(to);
    requireThat(a < b, "按实际停靠顺序选择上下站");
    return [a, b];
  }
  path(from, to) {
    const [a, b] = this.interval(from, to);
    return this.stops.slice(a, b).map((s, i) => ({
      from: s.id,
      to: this.stops[a + i + 1].id,
      capacity: { ...s.capacity },
    }));
  }
  offer(data) {
    const { from, to } = data;
    const [a, b] = this.interval(from, to);
    let ready = amount(data.ready, 0, 1439);
    let deadline = amount(data.deadline, ready + 1, 1440);
    requireThat(ready <= this.stops[a].departure, "来不及交寄");
    requireThat(this.stops[b].arrival <= deadline, "到达时间太晚");
    requireThat(["ambient", "chill"].includes(data.mode), "不支持的温区");
    return {
      id: code(data.id),
      goods: label(data.goods),
      from,
      to,
      ready,
      deadline,
      kg: amount(data.kg, 1, 5000),
      bins: amount(data.bins, 1, 200),
      mode: data.mode,
    };
  }
}
export function localRun() {
  const towns = [
    "县配送站",
    "桥西",
    "桃源村",
    "石桥集",
    "河东",
    "新埠",
    "荷塘",
    "山口",
    "丰收场",
    "南街",
    "大集",
    "镇中心",
  ];
  let stops = [...towns, ...towns.slice(0, -1).reverse()].map((name, i) => ({
    id: "S" + String(i).padStart(2, "0"),
    name,
    arrival: 360 + i * 28,
    departure: 370 + i * 28,
    capacity: {
      kg: 420 - 20 * (i % 4),
      bins: 24 - (i % 3),
      chilled: 6 - (i % 2),
    },
  }));
  return new Route({ id: "HX-07", stops });
}
