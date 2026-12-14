// Every screen update must use distinct element ids. Firmware 1.6.2 rejects a whole /api/display/draw request when two
// elements share an id (even one on the front and one on the back) with 400 "Unspecified request error".
//
// Runs the app against a fake bar that answers like 1.6.2, for the loading screen, the setup screen and the live
// screen, and fails if any draw was rejected.
// usage: node tools/test-unique-ids.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SCALE = 20;
const src = readFileSync(new URL("../src/scripts/main.js", import.meta.url), "utf8");

async function run(label, values, mcpDelayMs) {
  const draws = [];
  const rejected = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  async function fakeFetch(url, opts = {}) {
    if (url.startsWith("http://localhost/api/")) {
      const path = url.slice("http://localhost/api/".length);
      if (path.startsWith("apps/settings")) return json({ version: 3, values });
      if (path === "display/draw" && opts.method === "POST") {
        const ids = JSON.parse(opts.body).elements.map((e) => e.id);
        draws.push(ids);
        const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
        if (dup.length) {
          rejected.push(dup[0]);
          return json({ error: "Unspecified request error" }, 400);
        }
      }
      return json({});
    }
    if (url.startsWith("https://console.anosys.ai/mcp")) {
      await new Promise((r) => setTimeout(r, mcpDelayMs / SCALE));
      const req = JSON.parse(opts.body);
      const text = JSON.stringify({ rows: [] });
      return new Response("event: message\ndata: " + JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { content: [{ type: "text", text }] } }) + "\n",
        { status: 200, headers: { "content-type": "text/event-stream" } });
    }
    return json({});
  }
  const ctx = vm.createContext({
    fetch: fakeFetch, console: { log() {}, error() {} }, Date, Math, JSON, Promise, Error, String, Object, Number, RegExp,
    Response, setTimeout: (fn, ms) => setTimeout(fn, (ms || 0) / SCALE), clearTimeout,
    listen: () => () => {}, localStorage: { getItem: () => null, setItem: () => {} },
  });
  vm.runInContext(src.replace(/\nmain\(\);\s*$/, "\n"), ctx);
  vm.runInContext("main()", ctx).catch(() => {});
  await new Promise((r) => setTimeout(r, 1500));
  console.log(`${rejected.length ? "FAIL" : "PASS"}  ${label}: ${draws.length} draws` +
    (rejected.length ? `, ${rejected.length} rejected (duplicate id "${rejected[0]}")` : ""));
  return rejected.length === 0 && draws.length > 0;
}

const base = { api_key: "test", pixel_key: "0/a/test", skin: "anosys", layout: "auto", interval_min: 5, show_bots: true,
  beep: false, demo: false, exclude_ips: "", xray_key: "" };
const ok = [
  await run("loading screen (slow Anosys)", base, 60000),
  await run("setup screen (no key)", { ...base, api_key: "" }, 0),
  await run("live screen", base, 0),
].every(Boolean);
process.exit(ok ? 0 : 1);
