import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Office, persist } from "./run/journal.js";
import { localRun } from "./run/route.js";
const root = new URL("./public/", import.meta.url);
function bundle() {
  const manifest = JSON.parse(readFileSync(new URL("resources.json", root)));
  const index = new Map();
  for (let [path, record] of Object.entries(manifest)) {
    let body = readFileSync(new URL(record.key + ".br", root));
    if (body.length !== record.bytes) throw Error("文件不完整 " + path);
    let type = path.endsWith(".css")
      ? "text/css"
      : path.endsWith(".js")
        ? "text/javascript"
        : "text/html";
    index.set(path, { body, type });
  }
  return index;
}
async function incoming(req) {
  let buffers = [],
    length = 0;
  for await (let buffer of req) {
    length += buffer.byteLength;
    if (length > 16384) throw Error("请求过长");
    buffers.push(buffer);
  }
  let action = JSON.parse(Buffer.concat(buffers));
  if (!action || typeof action !== "object" || Array.isArray(action))
    throw Error("请求格式错误");
  return action;
}
function respond(res, status, data) {
  let text = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(text);
}
export function stationServer(office) {
  let index = bundle();
  return createServer(async (req, res) => {
    const path = req.url.split("?")[0];
    if (req.method === "GET") {
      let asset = index.get(path === "/" ? "/index.html" : path);
      if (!asset) return respond(res, 404, { error: "资源不存在" });
      res.writeHead(200, {
        "Content-Type": asset.type + "; charset=utf-8",
        "Content-Length": asset.body.length,
        "Content-Encoding": "br",
        "Cache-Control": "no-cache",
      });
      res.end(asset.body);
      return;
    }
    if (req.method !== "POST" || !["/read", "/post"].includes(path))
      return respond(res, 405, { error: "不支持的操作" });
    try {
      const input = await incoming(req);
      let value = path === "/read" ? office.query(input) : office.execute(input);
      respond(res, 200, { value, version: office.run.version });
    } catch (error) {
      respond(res, 409, { error: error.message, version: office.run.version });
    }
  });
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const app = new Office(
    localRun(),
    persist(process.env.LINE_HOME || ".station"),
  );
  const port = Number(process.env.PORT || 8163);
  stationServer(app).listen(port, "127.0.0.1", () =>
    console.log("站务台 http://127.0.0.1:" + port),
  );
}
