// One screen must never be drawn on top of another. The loading screen ends on a timer, so the app can decide "loading"
// while it builds the screen and "live" a moment later. This test makes the timer run out exactly while the loading
// screen is being built, then checks that nothing of it is left once the live screen is up.
// usage: node tools/test-screen-change.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../src/scripts/main.js", import.meta.url), "utf8").replace(/\nmain\(\);\s*$/, "\n");
let ok = true;
for (const layout of ["clock", "total"]) {
  let now = 1.8e12;
  class FakeDate extends Date {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }
  let drawn = false, emptied = 0;
  const screen = new Map(); // what the bar shows: elements stay until replaced or cleared
  const fakeFetch = async (url, opts = {}) => {
    if (url.includes("display/draw")) {
      if (opts.method === "DELETE") {
        const ids = opts.body && JSON.parse(opts.body).element_ids;
        if (ids) ids.forEach((id) => screen.delete(id)); else screen.clear();
        // With nothing of the app's on a display, the bar shows its own "Loading..."; only right at the start is that fine.
        const shown = [...screen.values()].map((e) => e.display);
        if (drawn && !(shown.includes("front") && shown.includes("back"))) emptied++;
      }
      else { drawn = true; for (const e of JSON.parse(opts.body).elements) screen.set(e.id, e); }
    }
    return new Response("{}", { status: 200 });
  };
  const ctx = vm.createContext({
    fetch: fakeFetch, console: { log() {}, error() {} }, Date: FakeDate, Math, JSON, Promise, Error, String, Object, Number,
    RegExp, Array, Response, setTimeout, clearTimeout, listen: () => () => {},
    localStorage: { getItem: () => null, setItem: () => {} }, advance: (ms) => { now += ms; },
  });
  vm.runInContext(src, ctx);
  vm.runInContext(`
    state.settings = { skin: "anosys", layout: "${layout}", minutes: 5 };
    state.day = { n: 102, H: 41, B: 61, history: [], domains: {}, ready: true };
    state.started = Date.now() - LOADER_MIN_MS + 10;
    var realLoader = drawLoader;
    drawLoader = function (front, back) { realLoader(front, back); advance(20); };
  `, ctx);
  await vm.runInContext("draw().then(draw)", ctx);
  // Through every screen: none of them may leave a display empty on the way.
  await vm.runInContext(`(async function () {
    var keep = [state.mode, state.stats, state.browse];
    state.day.hours = blankHours(); state.day.countedTo = state.day.start = localMidnight(Date.now());
    state.mode = "stats"; state.stats = { at: 0, chart: true }; await draw();
    state.stats.chart = false; await draw();
    state.mode = "browse"; state.browse = { i: 0 }; await draw();
    state.mode = "live"; state.party = { title: "100", line: "100 visits!", f: 0 }; await draw(); state.party = null;
    state.error = "x"; await draw(); state.error = "";
    state.blockedUntil = Date.now() + 60000; await draw(); state.blockedUntil = 0;
    await draw();
  })()`, ctx);
  const left = ["logo", "name", "logo_back"].filter((id) => screen.has(id));
  const live = screen.has("ihum");
  const pass = live && !left.length && !emptied;
  ok = ok && pass;
  console.log(`${pass ? "PASS" : "FAIL"}  loading -> ${layout}: ` +
    (pass ? "only the live screen is shown" : `live ${live}, left over from loading: ${left.join(", ") || "nothing"}, emptied ${emptied} times`));
}
process.exit(ok ? 0 : 1);
