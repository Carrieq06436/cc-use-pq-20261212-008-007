import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { brotliCompressSync } from "node:zlib";
import { createHash } from "node:crypto";
const folder = new URL("./public/", import.meta.url);
mkdirSync(folder, { recursive: true });
const entries = [
  "board.js",
  "check.js",
  "counter.js",
  "steward.js",
  "trace.js",
  "space.js",
  "elements.js",
  "index.html",
  "ticket.css",
];
const records = {};
for (let file of entries) {
  let source = readFileSync(new URL("kiosk/" + file, import.meta.url));
  let body = brotliCompressSync(source);
  let key = createHash("sha256").update(body).digest("hex");
  writeFileSync(new URL(key + ".br", folder), body);
  const imports = [];
  if (file.endsWith(".js")) {
    for (let [, link] of source
      .toString()
      .matchAll(/["']\.\/([\w.-]+\.js)["']/g)) {
      if (!entries.includes(link)) throw Error("未打包 " + link);
      imports.push(link);
    }
  }
  records["/" + file] = {
    key,
    bytes: body.length,
    source: source.length,
    imports,
  };
}
writeFileSync(new URL("resources.json", folder), JSON.stringify(records));
console.table(records);
