import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { once } from "node:events";
import { localRun } from "./run/route.js";
import { Office } from "./run/journal.js";
import { stationServer } from "./line.js";
const { chromium } = createRequire(import.meta.url)(
  process.env.LINE_PLAYWRIGHT ||
    "/opt/ccusr/browser-runtime/node_modules/playwright",
);
function fixture() {
  let saved = null;
  const store = { read: () => saved, write: (value) => (saved = value) };
  const office = new Office(localRun(), store);
  let stops = office.run.route.stops;
  for (let i = 2; i < 22; i++)
    for (let k = 0; k < 15; k++) {
      let version = office.run.version;
      office.run.accept({
        key: "Q-" + version,
        version,
        op: "book",
        data: {
          id: "P-" + i + "-" + k,
          goods: k < 4 ? "鲜果" : "百货",
          from: stops[i].id,
          to: stops[i + 1].id,
          kg: 8 + k,
          bins: 1,
          mode: k < 4 ? "chill" : "ambient",
          ready: stops[i].arrival,
          deadline: stops[i + 1].arrival,
        },
      });
    }
  return { office, store };
}
async function measure(browser, address, width) {
  const context = await browser.newContext({ viewport: { width, height: 830 } });
  try {
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    await client.send("Emulation.setCPUThrottlingRate", { rate: 3 });
    const scripts = [];
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(4000);
    page.on("response", (response) => {
      if (response.request().resourceType() === "script") {
        let headers = response.headers();
        scripts.push({
          path: new URL(response.url()).pathname,
          bytes: Number(headers["content-length"]),
          coding: headers["content-encoding"],
        });
      }
    });
    await page.addInitScript(() => {
      window.metrics = { long: [], shift: [] };
      for (let [type, key] of [
        ["longtask", "long"],
        ["layout-shift", "shift"],
      ]) {
        new PerformanceObserver((batch) => {
          for (let item of batch.getEntries())
            window.metrics[key].push([
              item.startTime,
              item.duration,
              item.value,
              item.hadRecentInput,
            ]);
        }).observe({ type, buffered: true });
      }
    });
    let last = 0;
    let started = Date.now();
    let records = [];
    async function mark(name, maxKiB) {
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          ),
      );
      let requests = scripts.slice(last);
      let bytes = requests.reduce((v, item) => v + item.bytes, 0);
      let span = Date.now() - started;
      records.push({ name, bytes, span, requests });
      assert.ok(bytes <= maxKiB * 1024, name + " 超预算 " + bytes);
      assert.ok(requests.every((r) => r.coding === "br"));
      last = scripts.length;
      started = Date.now();
    }
    const click = (text) =>
      page.getByRole("button", { name: text, exact: true }).click();
    const type = async (fields) => {
      for (let [key, value] of Object.entries(fields))
        await page.locator("[name=" + key + "]").fill(String(value));
    };
    const see = async (text) =>
      page.getByText(text, { exact: false }).first().waitFor();
    await page.goto(address);
    await see("已留舱 300 单");
    assert.equal(await page.locator("nav button").count(), 23);
    assert.ok(
      scripts.every((s) => ["/board.js", "/elements.js"].includes(s.path)),
    );
    await mark("班表", 5);
    const other = await context.newPage();
    other.setDefaultTimeout(4000);
    await other.goto(address);
    await other.getByText("已留舱 300 单", { exact: false }).waitFor();
    await other.locator("[data-view=counter]").click();
    await other.locator("[name=id]").fill("RIVAL");
    await other.locator("[name=goods]").fill("同站货件");
    await other.getByText("试配舱位").click();
    await other.getByText("确认预留").waitFor();
    started = Date.now();
    await click("接单");
    await type({ id: "LOCAL", goods: "蔬菜", kg: 40, bins: 7 });
    await page.selectOption("[name=mode]", "chill");
    await click("试配舱位");
    await see("缺 1 冷位");
    assert.equal(await page.getByText("确认预留").count(), 0);
    await type({ bins: 3 });
    await click("试配舱位");
    await see("确认预留");
    await mark("试配", 2);
    await click("确认预留");
    await see("LOCAL 已留舱");
    await other.getByText("确认预留").click();
    await other.getByText("站务记录已更新，请重读").waitFor();
    await other.close();
    started = Date.now();
    await click("本站装卸");
    await type({ seal: "SEAL1", kg: 41, bins: 3 });
    await click("装车");
    await see("称重或箱数不符");
    await type({ kg: 40 });
    await click("装车");
    await see("LOCAL 在车");
    await mark("装车", 2);
    await click("在车盘点");
    await click("核对在车货");
    await see("缺少运单 LOCAL");
    await type({ seal: "SEAL1", kg: 40, bins: 3 });
    await page.selectOption("[name=mode]", "chill");
    await click("记下一件");
    await click("核对在车货");
    await see("账实相符");
    await mark("在车核对", 2);
    await click("本站装卸");
    await click("发往下一站");
    await see("先卸货 1 单");
    await type({ seal: "SEAL1", receiver: "桥西代收" });
    await click("核对卸货");
    await see("LOCAL 已签收");
    await mark("换站", 0);
    await click("逐段余量");
    await page.locator("[data-leg=S00]").waitFor();
    assert.equal(await page.locator("[data-leg]").count(), 22);
    await page.selectOption("[name=dimension]", "chilled");
    assert.match(
      await page.locator("[data-leg=S00]").innerText(),
      /冷藏位 3 \/ 6/,
    );
    await mark("全程核对", 2);
    await click("查运单");
    await type({ id: "LOCAL" });
    await click("查询记录");
    await see("签收 桥西代收");
    assert.equal(await page.locator("article li").count(), 3);
    await mark("追溯", 2);
    await page.evaluate(() => {
      for (let i of [11, 9, 4, 19, 22, 13, 20, 1])
        document.querySelectorAll("nav button")[i].click();
    });
    await page.locator("[data-place=S01]").waitFor();
    await see("签收 桥西代收");
    await mark("连续换站", 0);
    assert.deepEqual(errors, []);
    const metrics = await page.evaluate(() => ({
      ...window.metrics,
      timing: performance
        .getEntriesByType("resource")
        .filter((r) => r.name.endsWith(".js"))
        .map((r) => [r.name, r.startTime, r.responseEnd, r.encodedBodySize]),
      overflow: document.documentElement.scrollWidth > innerWidth,
    }));
    assert.equal(metrics.overflow, false);
    console.log(JSON.stringify({ width, records, metrics }));
  } finally {
    await context.close();
  }
}
const browser = await chromium.launch({ args: ["--no-sandbox"] });
try {
  console.log(browser.version());
  for (let width of [390, 1280, 390]) {
    const { office, store } = fixture();
    const server = stationServer(office);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      await measure(browser, "http://127.0.0.1:" + server.address().port, width);
      const restored = new Office(localRun(), store);
      assert.equal(restored.run.version, 304);
      assert.equal(restored.run.lookup("LOCAL").row.receiver, "桥西代收");
      assert.equal(restored.run.rows.has("RIVAL"), false);
    } finally {
      server.close();
    }
  }
} finally {
  await browser.close();
}
