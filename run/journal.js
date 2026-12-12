import { roll } from "./roll.js";
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { Dispatch } from "./handover.js";
import { requireThat } from "./route.js";
function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function persist(dir) {
  mkdirSync(dir, { recursive: true });
  let file = join(dir, "manifest.json");
  return {
    read() {
      try {
        return JSON.parse(readFileSync(file, "utf8"));
      } catch (e) {
        if (e.code === "ENOENT") return null;
        throw e;
      }
    },
    write(value) {
      writeFileSync(file + ".next", JSON.stringify(value), { flush: true });
      renameSync(file + ".next", file);
    },
  };
}
export function recover(route, log) {
  const app = new Dispatch(route);
  if (log) {
    requireThat(log.route === digest(route), "站次表与存档不一致");
    requireThat(
      Array.isArray(log.events) && log.hash === digest(log.events),
      "交接日志损坏",
    );
    for (let op of log.events) {
      const result = app.accept(op);
      requireThat(!result.retry, "存档含重复事件");
    }
    app.bay.audit();
  }
  return app;
}
export function snapshot(app) {
  return {
    route: digest(app.route),
    events: structuredClone(app.events),
    hash: digest(app.events),
  };
}
export class Office {
  constructor(route, storage) {
    this.storage = storage;
    this.run = recover(route, storage.read());
  }
  execute(command) {
    const candidate = recover(this.run.route, snapshot(this.run));
    let receipt = candidate.accept(command);
    if (!receipt.retry) {
      this.storage.write(snapshot(candidate));
      this.run = candidate;
    }
    return receipt;
  }
  query({ op, id, data }) {
    switch (op) {
      case "roll":
        return roll(this.run, id, data);
      case "summary":
        return this.run.summary();
      case "quote":
        return this.run.quote(data);
      case "manifest":
        return this.run.manifest(id);
      case "ticket":
        return this.run.lookup(id);
      case "balance":
        return { rows: this.run.bay.table(), audit: this.run.bay.audit() };
      default:
        throw Error("未知查询");
    }
  }
}
