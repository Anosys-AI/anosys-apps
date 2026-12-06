// Runs app/scripts/main.js in Node against the real Anosys endpoint with a fake bar, and prints what it would draw.
// The MCP key is read from ~/.config/anosys-apps/busy-bar/mcp-key; the pixel key is the second argument, or
// PIXEL_KEY in ~/.config/anosys-apps/busy-bar/local.env.
// usage: node tools/simulate.mjs [minutes] [pixel-key]
//   SIM_KEYS="encoder:-1,ok,start"  press buttons after each full draw
//   SIM_COUNTS="humans,bots"         pretend today had this many visits (layout check)
//   SIM_FAIL=429|500|timeout          pretend Anosys failed
import { readFileSync } from "node:fs";
import os from "node:os";
import vm from "node:vm";

const minutes = Number(process.argv[2] || 5);
// Pixel key to read (argv[3]); "" to see the setup screens. API_KEY="" to see the no-key screen.
const localEnv = (() => {
  try {
    return Object.fromEntries(readFileSync(os.homedir() + "/.config/anosys-apps/busy-bar/local.env", "utf8")
      .split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  } catch { return {}; }
})();
const pixelKey = process.argv[3] ?? localEnv.PIXEL_KEY ?? "";
const apiKey = readFileSync(os.homedir() + "/.config/anosys-apps/busy-bar/mcp-key", "utf8").trim();
const realFetch = globalThis.fetch;
let draws = 0;
// SIM_KEYS="encoder:-1,ok,start": after each full draw, press the next key (then print the next draw).
const keys = (process.env.SIM_KEYS || "").split(",").filter(Boolean);
let listener = null;

async function fakeFetch(url, opts = {}) {
  if (!url.startsWith("http://localhost/api/")) {
    // SIM_FAIL=429|500|timeout: pretend Anosys failed, to see the error screens.
    if (process.env.SIM_FAIL === "timeout") throw new TypeError("Inactivity timeout");
    if (process.env.SIM_FAIL) return new Response('{"error":true,"code":"SIMULATED","message":"simulated failure"}',
      { status: Number(process.env.SIM_FAIL), headers: { "retry-after": "120" } });
    return realFetch(url, opts);
  }
  const path = url.slice("http://localhost/api/".length);
  let body = "{}";
  if (path.startsWith("apps/settings")) {
    body = JSON.stringify({ version: 2, values: {
      api_key: process.env.API_KEY ?? apiKey, pixel_key: pixelKey, create_pixel: process.env.CREATE ?? "",
      show_code: process.env.SHOW_CODE === "1", skin: process.env.SKIN || "anosys", layout: process.env.LAYOUT || "auto", interval_min: minutes, show_bots: true,
      beep: false, demo: process.env.DEMO === "1", exclude_ips: process.env.EXCLUDE ?? localEnv.EXCLUDE_IPS ?? "" } });
  } else if (path === "display/draw" && opts.method === "POST") {
    const req = JSON.parse(opts.body);
    if (req.elements.length < 3) return new Response("{}", { status: 200 }); // an animation frame
    if (!process.env.SIM_LOADER && req.elements.some((e) => e.id === "name")) return new Response("{}", { status: 200 }); // loader
    for (const disp of ["front", "back"]) {
      console.log(`--- ${disp}`);
      for (const el of req.elements.filter((e) => e.display === disp))
        console.log(`  [${el.id} ${el.font} x${el.x} y${el.y} ${el.color}] ${el.text}`);
    }
    for (const el of req.elements) if (!/^[\x20-\x7E]+$/.test(el.text)) console.log("NON-ASCII:", el.id);
    if (++draws > keys.length) process.exit(0);
    const [key, delta] = keys[draws - 1].split(":");
    console.log(`=== press ${key}${delta ? " " + delta : ""}`);
    setTimeout(() => listener({ key, action: "short", delta: Number(delta || 0) }), 10);
  }
  return new Response(body, { status: 200 });
}

const ctx = vm.createContext({
  fetch: fakeFetch, console, setTimeout, clearTimeout, Date, Math, JSON, Promise, Error, String, Response,
  listen: (_name, fn) => { listener = fn; return () => {}; },
  localStorage: { getItem: () => null, setItem: () => {} },
  Object, Number, RegExp,
});
vm.runInContext(readFileSync(new URL("../app/scripts/main.js", import.meta.url), "utf8"), ctx);
// SIM_COUNTS="humans,bots": pretend today had this many visits, to check the layout with big numbers.
if (process.env.SIM_COUNTS) {
  const [h, b] = process.env.SIM_COUNTS.split(",").map(Number);
  const t = setInterval(() => {
    const day = vm.runInContext("state.day", ctx);
    if (day && day.ready) { day.H = h; day.B = b; day.n = h + b; day.domains = { "anosys.ai": { H: h, B: b } }; clearInterval(t); }
  }, 5);
}
