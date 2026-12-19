// The chart, the comparison with yesterday, milestones, the auto skin and the flags, on a fixed clock with made-up data.
// usage: node tools/test-features.mjs [elements.json]   (also writes the front screens' elements, for previews)
process.env.TZ = "America/Los_Angeles";
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../src/scripts/main.js", import.meta.url), "utf8").replace(/\nmain\(\);\s*$/, "\n");
let now = new Date(2026, 11, 18, 14, 30, 40).getTime();
class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
const store = {};
let rows = [];
const ctx = vm.createContext({
  fetch: async (url, o) => url.includes("/mcp")
    ? new Response("data: " + JSON.stringify({ result: { content: [{ type: "text", text: JSON.stringify({ rows }) }] } }), { status: 200 })
    : new Response("{}", { status: 200 }),
  console: { log() {}, error: console.error }, Date: FakeDate, Math, JSON, Promise, Error, String, Object, Number, RegExp, Array, Response,
  setTimeout, clearTimeout, listen: () => () => {},
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
});
vm.runInContext(src, ctx);
const run = (code) => vm.runInContext(code, ctx);
let ok = true;
function check(name, got, want) {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  ok = ok && pass;
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
}
const shots = {};
function screen(name, code) {
  const els = JSON.parse(run(`(function () { var front = [], back = []; ${code}; return JSON.stringify(front.concat(back)); })()`));
  const ids = els.map((e) => e.id);
  check(name + ": ids are unique", ids.filter((id, i) => ids.indexOf(id) !== i), []);
  for (const e of els.filter((x) => x.type === "xpmbitmap")) {
    const L = e.data.split("\n"); const [w, h, n] = L[1].split(" ").map(Number);
    const keys = new Set(L.slice(2, 2 + n).map((l) => l[0]));
    const px = L.slice(2 + n, 2 + n + h);
    if (px.length !== h || px.some((r) => r.length !== w || [...r].some((c) => !keys.has(c)))) check(`${name}: ${e.id} is a valid bitmap`, false, true);
  }
  shots[name] = els.filter((e) => e.display === "front");
  return els;
}

run(`state.settings = { skin: "anosys", layout: "total", minutes: 5, apiKey: "k", excludeIps: [], showBots: true };
  state.pixel = { key: "k1", table: "t" }; state.started = 0;
  state.day = newDay(localMidnight(Date.now())); state.day.ready = true; state.day.countedTo = windowFor().end;`);
check("the last window ends at 14:30", run("hhmm(state.day.countedTo)"), "14:30");

// Yesterday: 10 visits an hour (4 human). Today: a hump, humans a third.
rows = [];
for (let h = 0; h < 24; h++) rows.push({ hr: h, kind: "H", n: 4 }, { hr: h, kind: "B", n: 6 });
for (let h = 0; h <= 14; h++) rows.push({ hr: 24 + h, kind: "H", n: h }, { hr: 24 + h, kind: "B", n: String(2 * h) });
await run("loadHours()");
run("var t = sumHours(state.day.hours); state.day.H = t.H; state.day.B = t.B; state.day.n = t.H + t.B; state.day.domains = { 'a.com': { H: t.H, B: t.B } };");
check("hours land on the right day and hour", run("[state.day.hours[14], state.day.hours[15], state.day.yest[23]]"), [{ H: 14, B: 28 }, { H: 0, B: 0 }, { H: 4, B: 6 }]);
check("yesterday by 14:30 is 14.5 hours of it", run("vsYesterday()"), { H: 58, B: 87, change: Math.round((100 * (315 - 145)) / 145) });
check("yesterday's total is the best day so far", run("bestDay()"), 240);

// Milestones
const party = (a, b) => { run(`state.party = null; checkMilestone(${a}, ${b})`); return run("state.party && state.party.line"); };
check("99 -> 101", party(99, 101), "100 visits!");
check("101 -> 120", party(101, 120), null);
check("480 -> 520", party(480, 520), "500 visits!");
check("990 -> 1003", party(990, 1003), "1k visits!");
check("239 -> 241 passes the best day", party(239, 241), "BEST DAY!");
check("241 -> 245 does not again", party(241, 245), null);
run("state.mode = 'browse'"); check("not while browsing", party(99, 101), null); run("state.mode = 'live'; state.party = null");

// Midnight: today becomes yesterday without a query
run("var keep = state.day; state.day.countedTo = state.day.start + 86400000; var next = newDay(state.day.countedTo)");
check("at midnight today becomes yesterday", run("[next.yest === keep.hours, next.n, sumHours(next.hours)]"), [true, 0, { H: 0, B: 0 }]);
run("state.day = keep; state.day.countedTo = windowFor().end");

// Screens
run("state.stats = { at: 0, chart: true }");
run("state.mode = 'stats'"); check("the chart comes first", run("layoutKey()"), "chart");
const pixels = (els, id) => {
  const e = els.find((x) => x.id === id), L = e.data.split("\n"), [, h, n] = L[1].split(" ").map(Number), on = new Set();
  L.slice(2 + n, 2 + n + h).forEach((r, y) => [...r].forEach((c, x) => { if (c !== ".") on.add((e.x + x) + "," + (e.y + y)); }));
  return on;
};
// Bars never reach the arrow: at least one clear pixel under it.
const clearOfArrow = (els) => {
  const bars = pixels(els, "chart");
  return [...pixels(els, "zigzag")].every((p) => { const [x, y] = p.split(",").map(Number); return !bars.has(p) && !bars.has(x + "," + (y + 1)); });
};
let chart = screen("chart", "drawStats(front, back)");
// Rows the arrow covers at the screen's right edge, where its head is.
const tip = (els) => { const r = [...pixels(els, "zigzag")].filter((p) => p.startsWith("71,")).map((p) => +p.split(",")[1]); return [Math.min(...r), Math.max(...r)]; };
check("ahead of yesterday: the arrow ends at the top", [tip(chart), clearOfArrow(chart)], [[0, 4], true]);
run("var quiet = state.day.hours, atNow = state.day.countedTo; state.day.hours = quiet.map(function (h, i) { return i > 16 ? { H: 20, B: 30 + i } : h; }); state.day.countedTo = state.day.start + 86399000");
run("state.day.n = 900"); chart = screen("chart-evening-up", "drawStats(front, back)");
check("busy evening, ahead: bars stay clear of the arrow", [tip(chart), clearOfArrow(chart)], [[0, 4], true]);
run("state.day.n = 100"); chart = screen("chart-evening-down", "drawStats(front, back)");
check("busy evening, behind: the arrow falls, bars stay clear", [tip(chart), clearOfArrow(chart)], [[3, 7], true]);
run("state.day.n = vsYesterday().H + vsYesterday().B"); chart = screen("chart-level", "drawStats(front, back)");
check("level with yesterday: no arrow", pixels(chart, "zigzag").size, 0);
run("state.day.hours = quiet; state.day.countedTo = atNow; state.day.n = state.day.H + state.day.B");
run("state.mode = 'live'");
screen("live-up", "drawLive(front, back)");
run("state.day.yest.forEach(function (h) { h.H *= 5; h.B *= 5; })");
screen("live-down", "drawLive(front, back)");
run("state.settings.layout = 'clock'; state.day.H = 8; state.day.B = 72; state.day.n = 80"); screen("clock-down", "drawLive(front, back)");
for (const f of [3, 8, 14]) { run(`state.party = { title: '100', line: '100 visits!', f: ${f} }`); screen("party-" + f, "drawParty(front, back)"); }
run("state.party = null; state.visitors = [{ kind: 'H', city: 'Athens', country: 'Greece', path: '/' }, { kind: 'B', city: 'X', country: 'Atlantis', path: '/' }]; state.shown = 0");
run("state.index = 0"); const a = screen("card-flag", "drawLive(front, back)");
run("state.index = 1"); const b = screen("card-noflag", "drawLive(front, back)");
check("a card without a flag still clears the last one", [a, b].map((e) => e.some((x) => x.id === "flag")), [true, true]);

// Flags
const bad = JSON.parse(run(`JSON.stringify(Object.keys(FLAGS).filter(function (k) { var r = flagRows(k);
  return r.length !== 9 || r.some(function (x) { return x.length !== 12 || x.split("").some(function (c) { return !FLAG_COLORS[c]; }); }); }))`));
check("every flag is 12 x 9 in known colours", bad, []);
check("names as Anosys writes them", run("[!!flagRows('The Netherlands'), !!flagRows('Türkiye'), flagRows(''), flagRows('constructor')]"), [true, true, null, null]);

// A settings change or a failed read keeps the last numbers up instead of going back to the loader
run("state.mode = 'live'; state.started = 0; state.settings.skin = 'anosys'; var shown = state.day; state.day.stale = true");
rows = null; // Anosys answers with nothing usable for now
run("var realCall = mcpCallRetry; mcpCallRetry = function () { return Promise.reject(new Error('timeout')); }");
await run("catchUpDay(windowFor()).catch(function () {})");
check("a failed re-read keeps today's numbers, without the loader", run("[state.day === shown, loading()]"), [true, false]);
run("mcpCallRetry = realCall"); rows = [{ domain: "a.com", kind: "H", n: 3 }];
await run("catchUpDay(windowFor())");
check("a good one replaces them", run("[state.day === shown, state.day.H, loading()]"), [false, 3, false]);

// Default skin: the same in the app and in its settings page
const field = JSON.parse(readFileSync(new URL("../src/appmeta/settings.json", import.meta.url), "utf8")).fields.skin;
check("forest is the default skin", [run("DEFAULT_SKIN"), field.default, field.options.some((o) => o.value === field.default), run("(function () { var s = state.settings; state.settings = null; var n = skinName(); state.settings = s; return n; })()")], ["forest", "forest", true, "forest"]);

// Auto skin
run("state.settings.skin = 'auto'");
const at = (h) => { now = new Date(2026, 11, 18, h, 0, 0).getTime(); return run("skinName()"); };
check("auto skin", [3, 7, 13, 19, 22].map(at), ["galaxy", "ice", "ocean", "sunset", "galaxy"]);

if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ shots, flags: JSON.parse(run(
  "JSON.stringify(Object.keys(FLAGS).map(function (k) { return [k, flagRows(k).map(function (r) { return r.split('').map(function (c) { return FLAG_COLORS[c]; }); })]; }))")) }));
process.exit(ok ? 0 : 1);
