// Website Visitors Tracker for the BUSY Bar: live visitors to one website, from an Anosys web pixel.
//
// Setup happens in the app's settings (Bar web page > Apps): an Anosys MCP key, then either the pixel key from the
// Anosys console or a name for a new pixel, which the app creates through the MCP.
//
// Live: today's humans, bots and total (cumulative since local midnight), with a small clock. When a refresh finds
// visitors, each one is shown for a moment: where from, and the page visited.
// Wheel: step back through today's last 100 visits; round button: that visit in full.
// Horizontal bar: today's humans and bots per root domain the pixel is on.
//
// Every N minutes (default 5) the app asks Anosys for exactly one clock-aligned N-minute window. Today's totals and
// the last 100 visits are read once at start (midnight to now), then moved on by each window.
//
// Plain ES2017 on purpose (no ?. or ??): the bar runs JerryScript.

var APP_ID = "ai.anosys.visitors";
var APP_VERSION = "0.3.3";
var BAR = "http://localhost/api/";
var MCP_URL = "https://console.anosys.ai/mcp";
var SCRIPT_URL = "https://console.anosys.ai/scripts/imp-latest.min.js";
var SUPPORT = "support@anosys.ai";
var INGEST_LAG_MS = 30000;   // wait this long after a window closes so late events land
var ROTATE_MS = 6000;
var VISITOR_SHOWS = 5;       // visitor cards shown after a refresh before the live view returns
var HISTORY_MAX = 100;
var BROWSE_IDLE_MS = 45000;
var LOADER_TITLE = "website visitor tracker (by anosys)";
var LOADER_MIN_MS = 8000; // long enough for the title to scroll past once
var BEEP_SOUND = "shared/sounds/volume_change.snd"; // the bar's short stock click-beep

// ---------- skins ----------

// Colours tuned for an LED matrix: saturated, never darker than mid-grey (dark tones vanish on LEDs).
var SKINS = {
  anosys: { human: "#34E39A", bot: "#FF8A3D", total: "#FFFFFF", time: "#A9B8CC", accent: "#FF3B47", text: "#FFFFFF", dim: "#8A9BB0" },
  aurora: { human: "#5EF2C6", bot: "#C792EA", total: "#82AAFF", time: "#82AAFF", accent: "#5EF2C6", text: "#E6EDF3", dim: "#7F8C98" },
  sunset: { human: "#FFD166", bot: "#EF476F", total: "#FFFFFF", time: "#F78C6B", accent: "#EF476F", text: "#FFF4E6", dim: "#B08968" },
  ocean: { human: "#4CC9F0", bot: "#F72585", total: "#FFFFFF", time: "#4895EF", accent: "#4CC9F0", text: "#EAF4FF", dim: "#7A8FB0" },
  amber: { human: "#FFB000", bot: "#FF6A00", total: "#FFD27A", time: "#CC8C00", accent: "#FFB000", text: "#FFD27A", dim: "#A87400" },
  mono: { human: "#FFFFFF", bot: "#9AA5B1", total: "#FFFFFF", time: "#9AA5B1", accent: "#FFFFFF", text: "#FFFFFF", dim: "#7B8794" },
};
var ERROR_COLOR = "#FF4D4D";

function skin() { return SKINS[(state.settings && state.settings.skin) || "anosys"] || SKINS.anosys; }
function col(name) { return skin()[name] + "FF"; } // #RRGGBBAA for text

var state = {
  stopped: false,
  started: Date.now(),
  settings: null,
  pixel: null,       // { hash, type, pid, table, key, name? } once known
  setup: "",         // "" when ready, else "key" | "pixel" | "creating" | "create-failed"
  visitors: [],      // the latest window's visitors
  index: 0,
  shown: 0,
  windowLabel: "",
  error: "",
  lastError: null,
  blockedUntil: 0,
  failures: 0,
  busy: false,       // a query is running (the accent mark blinks)
  mode: "live",      // live | browse | visit | stats
  browse: null,      // { i, until }: position in today's history (0 = newest)
  stats: null,       // { at }
  day: null,         // { start, countedTo, n, H, B, domains: {root: {H, B}}, history: [...], ready }
};

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, Math.max(0, ms)); });
}

function log(msg, err) {
  console.error(APP_ID + ": " + msg + (err ? ": " + errText(err) : ""));
}

function errText(e) { return e && e.message ? e.message : String(e); }

// The last failed call, shown on the back screen until the next successful refresh: where it went, with what, and
// what came back.
function noteError(kind, endpoint, params, status, response) {
  state.lastError = { at: Date.now(), kind: kind, endpoint: endpoint, params: params, status: status, response: response };
  log("error " + endpoint + " -> " + (status || "no response") + ": " + response);
}

// ---------- bar API ----------

async function bar(method, path, body) {
  var opts = { method: method };
  if (body !== undefined) {
    opts.headers = { "Content-Type": "application/json" };
    opts.body = JSON.stringify(body);
  }
  var res, text;
  try {
    res = await fetch(BAR + path, opts);
    text = await res.text();
  } catch (e) {
    noteError("bar", method + " localhost/api/" + path, body ? JSON.stringify(body).slice(0, 160) : "", 0, errText(e));
    throw e;
  }
  if (!res.ok) {
    noteError("bar", method + " localhost/api/" + path, body ? JSON.stringify(body).slice(0, 160) : "", res.status, text.slice(0, 200));
    throw new Error(method + " " + path + " -> " + res.status + " " + text.slice(0, 120));
  }
  return text ? JSON.parse(text) : null;
}

// ---------- settings ----------

// "1.2.3.4, 5.6.7.8" -> ["1.2.3.4", "5.6.7.8"]; anything that isn't an IPv4/IPv6 address is dropped, so the
// list can go straight into SQL.
function parseIps(str) {
  return String(str || "").split(/[\s,;]+/).filter(function (ip) { return /^[0-9a-fA-F:.]{3,45}$/.test(ip); });
}

// Accepts the pixel key ("<32 hex>/<type>/<id>") on its own or anywhere inside a pasted <script> tag.
function parsePixelKey(str) {
  var m = /([0-9a-f]{32})\/([a-z]{1,3})\/([0-9a-z]{6,32})/i.exec(String(str || ""));
  if (!m) return null;
  var hash = m[1].toLowerCase(), type = m[2].toLowerCase(), pid = m[3].toLowerCase();
  return { hash: hash, type: type, pid: pid, key: hash + "/" + type + "/" + pid, table: "anosys_" + type + "_" + pid };
}

// Friendly pixel name rules from Anosys: 3-64 of a-z, 0-9, spaces and dashes.
function cleanPixelName(str) {
  return String(str || "").toLowerCase().replace(/[^a-z0-9 -]+/g, "-").replace(/^[ -]+|[ -]+$/g, "").slice(0, 64);
}

async function loadSettings() {
  var doc = await bar("GET", "apps/settings?app_id=" + APP_ID);
  var v = (doc && doc.values) || {};
  return {
    apiKey: typeof v.api_key === "string" ? v.api_key.trim() : "",
    pixelKey: typeof v.pixel_key === "string" ? v.pixel_key : "",
    createName: cleanPixelName(v.create_pixel),
    showCode: v.show_code === true,
    skin: typeof v.skin === "string" ? v.skin : "anosys",
    layout: typeof v.layout === "string" ? v.layout : "auto",
    minutes: typeof v.interval_min === "number" ? Math.max(5, Math.min(60, v.interval_min)) : 5,
    showBots: v.show_bots !== false,
    beep: v.beep !== false,
    excludeIps: parseIps(v.exclude_ips),
    demo: v.demo === true,
  };
}

// The app can't change its own settings, so a pixel it created is remembered here.
function storedPixel() {
  try {
    var raw = localStorage.getItem("created_pixel");
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}
function storePixel(p) {
  try { localStorage.setItem("created_pixel", JSON.stringify(p)); } catch (e) { log("localStorage", e); }
}

// ---------- text helpers ----------

// Printable ASCII only (the bar's fonts are ASCII bitmaps).
var ACCENTS = {
  "á": "a", "à": "a", "â": "a", "ä": "a", "ã": "a", "å": "a", "ç": "c", "é": "e", "è": "e", "ê": "e", "ë": "e",
  "í": "i", "ì": "i", "î": "i", "ï": "i", "ñ": "n", "ó": "o", "ò": "o", "ô": "o", "ö": "o", "õ": "o", "ø": "o",
  "ú": "u", "ù": "u", "û": "u", "ü": "u", "ý": "y", "ÿ": "y", "ß": "ss", "ş": "s", "ğ": "g", "ı": "i", "ł": "l",
  "Á": "A", "É": "E", "Í": "I", "Ó": "O", "Ö": "O", "Ú": "U", "Ü": "U", "Ç": "C", "Ş": "S", "İ": "I", "Ñ": "N",
};
function ascii(s) {
  var out = "";
  s = String(s == null ? "" : s);
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    var code = s.charCodeAt(i);
    if (code >= 32 && code <= 126) out += ch;
    else if (ACCENTS[ch]) out += ACCENTS[ch];
  }
  return out.replace(/\s+/g, " ").trim();
}

function text(id, display, str, opts) {
  var el = {
    id: id,
    type: "text",
    display: display,
    text: ascii(str) || " ",
    font: opts.font || "small",
    color: opts.color || col("text"),
    x: opts.x || 0,
    y: opts.y || 0,
    align: opts.align || "top_left",
  };
  if (opts.width) el.width = opts.width;
  if (opts.scroll) {
    el.scroll_rate = 1400;
    el.scroll_start_delay = 800;
    el.scroll_repeat_delay = 1500;
  }
  return el;
}

function pad2(n) { return (n < 10 ? "0" : "") + n; }
function sqlTs(ms) {
  var d = new Date(ms);
  return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()) + " " +
    pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes()) + ":00+00";
}
function hhmm(ms) {
  var d = new Date(ms);
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}
// 950, 1.2k, 12k, 123k, 1.2M, 12M ... at most four characters.
function shortCount(n) {
  n = Math.max(0, Math.round(n || 0));
  if (n < 1000) return String(n);
  var units = [[1e9, "B"], [1e6, "M"], [1e3, "k"]];
  for (var i = 0; i < units.length; i++) {
    if (n >= units[i][0]) {
      var v = n / units[i][0];
      var t = v < 10 ? (Math.floor(v * 10) / 10).toString() : String(Math.floor(v));
      if (t.length > 3) t = String(Math.floor(v)); // 999.9k -> 999k
      return t + units[i][1];
    }
  }
  return String(n);
}
function pct(n, total) { return total ? Math.round((100 * n) / total) + "%" : "0%"; }

// "/news/blog/2026/02/03/what-is-ai-observability/" -> "/what-is-ai-observability" (keeps the meaningful end).
function prunePath(path, max) {
  var p = String(path || "/").replace(/\/+$/, "") || "/";
  if (p.length <= max) return p;
  var last = p.slice(p.lastIndexOf("/"));
  return last.length + 3 <= max ? ".." + last : last.slice(0, max - 2) + "..";
}

// ---------- Anosys MCP ----------

function httpError(message, status, retryAfterMs) {
  var e = new Error(message);
  e.status = status;
  e.retryAfterMs = retryAfterMs;
  return e;
}

var rpcId = 1;
async function mcpCall(apiKey, tool, args, what) {
  var endpoint = "POST console.anosys.ai/mcp";
  // The SQL itself is thousands of characters; show what it asks for instead.
  var st = state.settings || {};
  var params = tool + (what ? " " + what : "") +
    (args && args.sql && state.pixel ? ", table " + state.pixel.table : "") +
    (args && args.maxRows ? ", max " + args.maxRows + " rows" : "") +
    (args && args.name ? ", name " + args.name : "") +
    (args && args.sql && st.excludeIps && st.excludeIps.length ? ", excl " + st.excludeIps.join(" ") : "");
  var res;
  try {
    res = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "x-api-key": apiKey,
        // Lets Anosys count installs and versions from its own logs; nothing else is sent.
        "X-Client": "busy-bar-visitors/" + APP_VERSION,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method: "tools/call", params: { name: tool, arguments: args } }),
    });
  } catch (e) {
    noteError("anosys", endpoint, params, 0, "no response: " + errText(e));
    throw e;
  }
  var body;
  try {
    body = await res.text();
  } catch (e) {
    noteError("anosys", endpoint, params, res.status, "reply cut off: " + errText(e));
    throw e;
  }
  if (!res.ok) noteError("anosys", endpoint, params, res.status, body.slice(0, 300));
  if (res.status === 401 || res.status === 403) throw httpError("key refused", res.status, 0);
  if (res.status === 429) {
    // Anosys blocks an IP for a while after repeated 401s; Retry-After says how long.
    var wait = Number(res.headers.get("retry-after")) || 900;
    throw httpError("busy, retry in " + Math.ceil(wait / 60) + " min", 429, wait * 1000);
  }
  if (!res.ok) throw httpError("HTTP " + res.status, res.status, 0);
  // Streamable HTTP answers as server-sent events: take the last "data:" line.
  var payload = body;
  var lines = body.split("\n");
  for (var i = lines.length - 1; i >= 0; i--) {
    if (lines[i].indexOf("data:") === 0) { payload = lines[i].slice(5); break; }
  }
  var msg;
  try { msg = JSON.parse(payload); } catch (e) {
    noteError("anosys", endpoint, params, res.status, "unreadable reply: " + body.slice(0, 200));
    throw e;
  }
  if (msg.error) {
    noteError("anosys", endpoint, params, res.status, JSON.stringify(msg.error).slice(0, 300));
    throw new Error(msg.error.message || "MCP error");
  }
  var content = (msg.result && msg.result.content) || [];
  var out = "";
  for (var j = 0; j < content.length; j++) if (content[j].type === "text") out += content[j].text;
  var data;
  try { data = JSON.parse(out); } catch (e) {
    noteError("anosys", endpoint, params, res.status, out.slice(0, 300));
    throw new Error(out.slice(0, 80) || "unreadable result");
  }
  if (data && data.error) {
    noteError("anosys", endpoint, params, res.status, (data.code ? data.code + ": " : "") + (data.message || "failed"));
    var err = new Error(data.code || data.message || "failed");
    err.code = data.code;
    err.detail = data.message;
    throw err;
  }
  return data;
}

// The bar's HTTP client gives up on a quiet connection ("Inactivity timeout") after a few seconds, and an uncached
// query can take 4 s or more. The server still finishes and caches the result for 10 minutes, so an identical retry
// usually comes back at once.
async function mcpCallRetry(apiKey, tool, args, what, attempts) {
  var last;
  for (var attempt = 0; attempt < (attempts || 2); attempt++) {
    try {
      return await mcpCall(apiKey, tool, args, what);
    } catch (e) {
      last = e;
      // Never repeat a refused key (each refusal counts toward an IP block), a rate limit, or a tool error.
      if (e && ((e.status && e.status !== 408 && e.status < 500) || e.code)) throw e;
      log("query attempt " + (attempt + 1), e);
      await sleep(4000 + attempt * 2000);
    }
  }
  throw last;
}

// ---------- the pixel ----------

// Works out which pixel to read: the key pasted in settings, else one the app created earlier, else creates one
// when a name is given. Sets state.setup to what is still missing.
async function resolvePixel() {
  var s = state.settings;
  if (s.demo) {
    state.setup = "";
    state.pixel = { key: "00000000000000000000000000000000/a/demo00000000", table: "demo", fresh: false };
    return;
  }
  if (!s.apiKey) { state.setup = "key"; state.pixel = null; return; }
  var pasted = parsePixelKey(s.pixelKey);
  if (pasted) { state.pixel = pasted; state.setup = ""; return; }
  var made = storedPixel();
  if (made && made.key && (!s.createName || made.name === s.createName)) {
    state.pixel = parsePixelKey(made.key);
    state.pixel.name = made.name;
    state.setup = "";
    return;
  }
  if (!s.createName) { state.setup = "pixel"; state.pixel = null; return; }
  if (state.setup === "create-failed" && state.createTried === s.createName) return; // don't retry until the name changes
  state.setup = "creating";
  state.createTried = s.createName;
  try {
    // createApiKey returns the channel key, which carries the workspace hash the tracking code needs.
    var r = await mcpCall(s.apiKey, "create_pixel", { name: s.createName, type: "a", createApiKey: true }, "new website pixel");
    var ch = r && r.channelKey ? String(r.channelKey).split("_") : [];
    var px = r && r.pixel;
    if (!px || ch.length < 3) throw new Error("no channel key in the reply");
    var key = ch[0] + "/" + px.typeId + "/" + px.pixelId;
    storePixel({ name: s.createName, key: key });
    state.pixel = parsePixelKey(key);
    state.pixel.name = s.createName;
    state.pixel.fresh = true; // show the tracking code until the first visit arrives
    state.setup = "";
  } catch (e) {
    state.setup = "create-failed";
    state.createError = e && e.code === "PIXEL_LIMIT_REACHED" ? "pixel limit reached on your plan"
      : e && (e.status === 401 || e.status === 403 || /scope|forbidden|permission/i.test(errText(e)))
        ? "key is read-only: create the pixel at console.anosys.ai and paste its key, or use a read+write MCP key"
        : errText(e);
  }
}

function trackingCode() {
  return '<script async src="' + SCRIPT_URL + '" data-anosys-key="' + state.pixel.key + '"></script>';
}

// ---------- queries ----------

// Heuristic, like the Console's traffic classification: a visit counts as a bot when the browser reports
// automation (webdriver), the user agent claims to be a crawler or script, or the IP belongs to a hosting provider.
var BOT_UA = "(bot([^a-z]|$)|crawler|spider|slurp|headless|phantomjs|python-requests|curl/|wget/|go-http-client|facebookexternalhit|bingpreview|lighthouse)";
var DATACENTER = "(^|[^a-z])(amazon|aws|microsoft|azure|google cloud|google llc|cloudflare|hetzner|digital ?ocean|ovh|linode|akamai|oracle|alibaba|aliyun|tencent|vultr|choopa|constant company|scaleway|contabo|hostroyale|leaseweb|m247|datapacket|liteserver|logicweb|huawei|hosting|data ?cent(er|re)|vps)([^a-z]|$)";

function excludeSql() {
  var ips = (state.settings && state.settings.excludeIps) || [];
  return ips.length ? "AND COALESCE(event_source_ipv4, '') NOT IN ('" + ips.join("', '") + "') " : "";
}

// One row per tracked hit. JS page views carry the page URL in cvs2 (path in cvs3); image-pixel hits (no JavaScript,
// cvs1 empty, most bots) carry it in cvs198. The SQL checker rejects backslashes, hence [.] instead of \.
function hitsSql(startMs, endMs) {
  var url = "IF(cvs1 = 'pv', COALESCE(cvs2, http_referer), COALESCE(cvs198, http_referer))";
  var host = "REGEXP_REPLACE(LOWER(REGEXP_EXTRACT(" + url + ", '^https?://([^/:?#]+)')), '^www[.]', '')";
  return "SELECT timestamp, " +
    // A person is their IP plus browser (the tracker's own id differs per site).
    "COALESCE(CONCAT(event_source_ipv4, '|', COALESCE(cvs11, http_user_agent, '')), NULLIF(cvs15, ''), event_id) AS visitor, " +
    "IF(cvs1 = 'pv', 'j', 'i') AS src, " +
    "COALESCE(REGEXP_EXTRACT(" + host + ", '([^.]+[.][^.]+)$'), " + host + ", 'unknown') AS domain, " +
    "COALESCE(REGEXP_EXTRACT(" + url + ", '^https?://[^/]+(/[^?#]*)'), IF(cvs1 = 'pv', cvs3, NULL), '/') AS path, " +
    "COALESCE(ip_city, '') AS city, COALESCE(ip_country, '') AS country, " +
    "COALESCE(ip_isp, ip_organization, ip_asn_name, '') AS isp, " +
    "IF(cvb12 IS TRUE " +
    "OR REGEXP_CONTAINS(LOWER(COALESCE(cvs11, http_user_agent, '')), '" + BOT_UA + "') " +
    "OR REGEXP_CONTAINS(LOWER(CONCAT(COALESCE(ip_isp, ''), ' ', COALESCE(ip_organization, ''), ' ', " +
    "COALESCE(ip_asn_name, ''), ' ', COALESCE(ip_asn_domain, ''))), '" + DATACENTER + "'), 'B', 'H') AS kind " +
    "FROM " + state.pixel.table + " " +
    "WHERE timestamp >= TIMESTAMP '" + sqlTs(startMs) + "' AND timestamp < TIMESTAMP '" + sqlTs(endMs) + "' " + excludeSql() +
    "AND (cvs1 = 'pv' OR (cvs1 IS NULL AND NULLIF(TRIM(cvs52), '') IS NULL))";
}

function bucket(spanMs) { return "CAST(FLOOR(UNIX_SECONDS(timestamp) / " + Math.round(spanMs / 1000) + ") AS INT64)"; }

// One row per visitor per window: pages in order (sorted on the bar: the SQL checker rejects ORDER BY inside
// aggregates), latest time, domain, place, ISP, and bot if any hit looked automated or the visitor never ran the JS
// tracker. Newest first.
function visitsSql(startMs, endMs, spanMs, limit) {
  return "SELECT UNIX_MILLIS(MAX(timestamp)) AS ms, ANY_VALUE(domain) AS domain, " +
    "STRING_AGG(CONCAT(CAST(UNIX_MILLIS(timestamp) AS STRING), '|', src, '|', path), '~') AS pages, " +
    "ANY_VALUE(city) AS city, ANY_VALUE(country) AS country, ANY_VALUE(isp) AS isp, " +
    "IF(COUNTIF(src = 'j') = 0, 'B', MIN(kind)) AS kind FROM (" + hitsSql(startMs, endMs) + ") " +
    "GROUP BY visitor, " + bucket(spanMs) + " ORDER BY ms DESC LIMIT " + limit;
}

// Today's humans and bots per root domain, counted the same way (one per visitor per window).
function totalsSql(startMs, endMs, spanMs) {
  return "SELECT domain, kind, COUNT(*) AS n FROM (SELECT ANY_VALUE(domain) AS domain, " +
    "IF(COUNTIF(src = 'j') = 0, 'B', MIN(kind)) AS kind FROM (" + hitsSql(startMs, endMs) + ") " +
    "GROUP BY visitor, " + bucket(spanMs) + ") GROUP BY domain, kind";
}

function parseVisits(rows) {
  return (rows || []).map(function (r) {
    var all = String(r.pages || "").split("~").map(function (x) {
      var parts = x.split("|");
      return { ms: Number(parts[0]), src: parts[1], path: parts.slice(2).join("|") };
    }).sort(function (p, q) { return p.ms - q.ms; });
    // A browser with JavaScript also hits the image pixel: keep its JS page views only.
    var js = all.filter(function (x) { return x.src === "j"; });
    var list = js.length ? js : all;
    r.ms = Number(r.ms);
    r.paths = list.map(function (x) { return x.path; });
    r.path = r.paths.length ? r.paths[r.paths.length - 1] : "/";
    return r;
  });
}

function localMidnight(ms) {
  var d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function addTotals(rows) {
  var day = state.day;
  rows.forEach(function (r) {
    var dom = r.domain || "unknown";
    var k = r.kind === "B" ? "B" : "H";
    var n = r.n === undefined ? 1 : Number(r.n) || 0;
    if (!day.domains[dom]) day.domains[dom] = { H: 0, B: 0 };
    day.domains[dom][k] += n;
    day[k] += n;
    day.n += n;
  });
}

function addHistory(newestFirst) {
  state.day.history = newestFirst.concat(state.day.history).slice(0, HISTORY_MAX);
}

function windowFor() {
  var span = state.settings.minutes * 60000;
  var end = Math.floor((Date.now() - INGEST_LAG_MS) / span) * span;
  return { start: end - span, end: end };
}

// Today's totals and last 100 visits: read from Anosys at start, after midnight, after a settings change, or to fill
// missed windows; otherwise each live window adds its own visitors.
async function catchUpDay(w) {
  var s = state.settings;
  var span = s.minutes * 60000;
  var dayStart = localMidnight(w.start);
  if (!state.day || state.day.start !== dayStart) {
    state.day = { start: dayStart, countedTo: dayStart, n: 0, H: 0, B: 0, domains: {}, history: [], ready: false };
  }
  if (state.day.countedTo < w.start) {
    var from = state.day.countedTo;
    var label = hhmm(from) + "-" + hhmm(w.start);
    // A whole day can take Anosys longer than the bar waits for a reply; the answer is cached when it's done, so
    // a few patient retries get it.
    var totals = await mcpCallRetry(s.apiKey, "query_readonly", { sql: totalsSql(from, w.start, span), maxRows: 50 },
      "today's totals " + label, 5);
    var visits = await mcpCallRetry(s.apiKey, "query_readonly",
      { sql: visitsSql(from, w.start, span, HISTORY_MAX), maxRows: HISTORY_MAX }, "today's visits " + label, 5);
    addTotals((totals && totals.rows) || []);
    addHistory(parseVisits(visits && visits.rows));
    state.day.countedTo = w.start;
  }
  state.day.ready = true;
}

// ---------- demo mode ----------

// Sample visits for trying the app without an Anosys account (and for screenshots): a made-up site with a few
// humans and the usual crawlers. Nothing is sent anywhere.
var DEMO_VISITS = [
  { city: "Lisbon", country: "Portugal", isp: "MEO", kind: "H", path: "/pricing", domain: "example.com" },
  { city: "Ashburn", country: "United States", isp: "Amazon.com, Inc.", kind: "B", path: "/", domain: "example.com" },
  { city: "Austin", country: "United States", isp: "Spectrum", kind: "H", path: "/docs/getting-started", domain: "example.com" },
  { city: "Singapore", country: "Singapore", isp: "DigitalOcean, LLC", kind: "B", path: "/sitemap.xml", domain: "example.com" },
  { city: "Berlin", country: "Germany", isp: "Deutsche Telekom", kind: "H", path: "/blog/launch-week", domain: "example.com" },
  { city: "Boardman", country: "United States", isp: "Amazon.com, Inc.", kind: "B", path: "/docs/api", domain: "example.com" },
  { city: "Tokyo", country: "Japan", isp: "NTT", kind: "H", path: "/", domain: "example.dev" },
  { city: "Council Bluffs", country: "United States", isp: "Google LLC", kind: "B", path: "/robots.txt", domain: "example.dev" },
];

function demoVisits(fromMs, toMs, span) {
  var out = [];
  for (var t = toMs - span; t >= fromMs && out.length < HISTORY_MAX; t -= span) {
    // Two or three visits a window, picked from the samples by the window's own number, so each window always
    // shows the same visits.
    var i = Math.floor(t / span);
    for (var k = 0; k < 2 + (i % 2); k++) {
      var v = DEMO_VISITS[(i * 3 + k) % DEMO_VISITS.length];
      out.push({ ms: t + span - (k + 1) * 61000, domain: v.domain, city: v.city, country: v.country, isp: v.isp,
        kind: v.kind, paths: [v.path], path: v.path });
    }
  }
  return out;
}

async function refreshDemo() {
  var s = state.settings;
  var span = s.minutes * 60000;
  var w = windowFor();
  var dayStart = localMidnight(w.start);
  if (!state.day || state.day.start !== dayStart) {
    state.day = { start: dayStart, countedTo: dayStart, n: 0, H: 0, B: 0, domains: {}, history: [], ready: false };
  }
  if (state.day.countedTo < w.start) {
    var past = demoVisits(state.day.countedTo, w.start, span);
    addTotals(past);
    addHistory(past.slice(0, HISTORY_MAX));
    state.day.countedTo = w.start;
  }
  state.day.ready = true;
  var now = demoVisits(w.start, w.end, span);
  if (state.day.countedTo === w.start) {
    addTotals(now);
    addHistory(now);
    state.day.countedTo = w.end;
  }
  state.visitors = now.filter(function (r) { return s.showBots || r.kind !== "B"; });
  state.index = 0;
  state.shown = 0;
  state.windowLabel = hhmm(w.start) + "-" + hhmm(w.end);
  state.error = "";
  state.lastError = null;
}

async function refresh() {
  var s = state.settings;
  if (s.demo) return refreshDemo();
  var w = windowFor();
  await catchUpDay(w);
  var data = await mcpCallRetry(s.apiKey, "query_readonly",
    { sql: visitsSql(w.start, w.end, s.minutes * 60000, 40), maxRows: 40 }, "window " + hhmm(w.start) + "-" + hhmm(w.end));
  var all = parseVisits(data && data.rows);
  if (state.day.countedTo === w.start) {
    addTotals(all);
    addHistory(all);
    state.day.countedTo = w.end;
    if (state.browse) state.browse.i += all.length; // keep the same visit on screen while browsing
  }
  if (all.length && state.pixel) state.pixel.fresh = false;
  state.visitors = all.filter(function (r) { return s.showBots || r.kind !== "B"; });
  state.index = 0;
  state.shown = 0;
  state.windowLabel = hhmm(w.start) + "-" + hhmm(w.end);
  state.error = "";
  state.blockedUntil = 0;
  state.lastError = null;
  if (s.beep && state.visitors.length) {
    bar("POST", "audio/play", { application_name: APP_ID, stock_path: BEEP_SOUND }).catch(function (e) { log("beep", e); });
  }
}

// ---------- drawing: shapes ----------

function xpm(id, display, x, y, rows, colors) {
  var keys = Object.keys(colors);
  var head = "! XPM2\n" + rows[0].length + " " + rows.length + " " + (keys.length + 1) + " 1\n. c none\n";
  for (var i = 0; i < keys.length; i++) head += keys[i] + " c " + colors[keys[i]] + "\n";
  return { id: id, type: "xpmbitmap", display: display, x: x, y: y, data: head + rows.join("\n") + "\n" };
}

function hex6(c) { return c.slice(0, 7); }

// Anosys monogram, 16x13: the outer A and the red triangle inside.
var MONO_SMALL = [
  ".......##.......",
  "......####......",
  "......####......",
  ".....##..##.....",
  ".....##..##.....",
  "....##....##....",
  "....##.rr.##....",
  "...##.rrrr.##...",
  "...##.rrrr.##...",
  "..##.rrrrrr.##..",
  "..##........##..",
  ".##..........##.",
  ".##..........##.",
];

// The same mark at 38 rows for the back screen, from the brand file.
var MONO_BIG = [
  "...................++...................",
  "..................+##+..................",
  "..................####..................",
  ".................+####+.................",
  "................+######+................",
  "................########................",
  "...............+########+...............",
  "...............##########+..............",
  "..............+###########..............",
  ".............+############+.............",
  ".............######++######.............",
  "............+#####+..+#####+............",
  "...........+######....######+...........",
  "...........######+....+######...........",
  "..........+######......######+..........",
  "..........######+......+######..........",
  ".........+######........######+.........",
  ".........######+...rr...+######.........",
  "........+######....rr....######+........",
  "........######+...rrrr...+######........",
  ".......+#####+...rrrrrr...+#####+.......",
  "......+######....rrrrrr....######+......",
  "......######+...rrrrrrrr...+######......",
  ".....+######....rrrrrrrr....######+.....",
  ".....######+...rrrrrrrrrr...+######.....",
  "....+######....rrrrrrrrrr....######+....",
  "....######+...rrrrrrrrrrrr...+######....",
  "...+######....rrrrrrrrrrrr....######+...",
  "...######+...rrrrrrrrrrrrrr...+######...",
  "..+#####+.....................+#####+...",
  "..######.......................######...",
  ".+######.......................######+..",
  ".######+.......................+######..",
  "+######.........................######+.",
];

// Small rewind mark (two left-pointing triangles), 7x5.
var REWIND = ["..#...#", ".##..##", "###.###", ".##..##", "..#...#"];

// Big digits: 8x14, 2-pixel strokes, rounded corners; "+" is a dimmed tone that softens the curves.
var DIGITS = {
  "0": [".+####+.", "+######+", "##+..+##", "##....##", "##....##", "##....##", "##....##", "##....##", "##....##", "##....##", "##....##", "##+..+##", "+######+", ".+####+."],
  "1": ["...+##..", "..+###..", ".+####..", ".##+##..", "....##..", "....##..", "....##..", "....##..", "....##..", "....##..", "....##..", "....##..", "..######", "..######"],
  "2": [".+####+.", "+######+", "##+..+##", "......##", "......##", ".....+##", "....+##+", "...+##+.", "..+##+..", ".+##+...", "+##+....", "##+.....", "########", "########"],
  "3": [".+####+.", "+######+", "##+..+##", "......##", "......##", ".....+##", "...####+", "...####+", ".....+##", "......##", "......##", "##+..+##", "+######+", ".+####+."],
  "4": ["....+##.", "...+###.", "..+####.", ".+##+##.", "+##+.##.", "##+..##.", "##...##.", "########", "########", ".....##.", ".....##.", ".....##.", ".....##.", ".....##."],
  "5": ["########", "########", "##......", "##......", "##+###+.", "#######+", "+....+##", "......##", "......##", "......##", "......##", "##+..+##", "+######+", ".+####+."],
  "6": [".+####+.", "+######+", "##+..+##", "##......", "##......", "##+###+.", "#######+", "##+..+##", "##....##", "##....##", "##....##", "##+..+##", "+######+", ".+####+."],
  "7": ["########", "########", "......##", ".....+##", ".....##+", "....+##.", "....##+.", "...+##..", "...##+..", "...##...", "...##...", "...##...", "...##...", "...##..."],
  "8": [".+####+.", "+######+", "##+..+##", "##....##", "##+..+##", "+######+", "+######+", "##+..+##", "##....##", "##....##", "##....##", "##+..+##", "+######+", ".+####+."],
  "9": [".+####+.", "+######+", "##+..+##", "##....##", "##....##", "##....##", "##+..+##", "+#######", ".+###+##", "......##", "......##", "##+..+##", "+######+", ".+####+."],
  ".": ["..", "..", "..", "..", "..", "..", "..", "..", "..", "..", "..", "..", "##", "##"],
  "k": ["##......", "##......", "##......", "##......", "##...+##", "##..+##+", "##.+##+.", "##+##+..", "#####+..", "##+###..", "##.+##+.", "##..+##+", "##...+##", "##....##"],
  ":": ["..", "..", "..", "..", "##", "##", "..", "..", "##", "##", "..", "..", "..", ".."],
  " ": ["..", "..", "..", "..", "..", "..", "..", "..", "..", "..", "..", "..", "..", ".."],
  "M": ["##....##", "###..###", "########", "##+##+##", "##.##.##", "##.++.##", "##....##", "##....##", "##....##", "##....##", "##....##", "##....##", "##....##", "##....##"],
  "B": ["######+.", "#######+", "##...+##", "##....##", "##...+##", "#######+", "#######+", "##...+##", "##....##", "##....##", "##....##", "##...+##", "#######+", "######+."],
};

function dim(hex, f) {
  var out = "#";
  for (var i = 1; i < 7; i += 2) {
    var v = Math.round(parseInt(hex.slice(i, i + 2), 16) * f);
    out += (v < 16 ? "0" : "") + v.toString(16);
  }
  return out;
}

// { rows, width } of str in the big digits.
function bigRows(str) {
  var rows = [];
  for (var r = 0; r < 14; r++) rows.push("");
  for (var i = 0; i < str.length; i++) {
    var g = DIGITS[str.charAt(i)];
    if (!g) continue;
    for (var r2 = 0; r2 < 14; r2++) rows[r2] += (rows[r2] ? ".." : "") + g[r2];
  }
  return { rows: rows, width: rows[0].length };
}

function bigText(id, str, color, x, y, align) {
  var b = bigRows(str);
  var left = align === "center" ? x - Math.floor(b.width / 2) : align === "right" ? x - b.width : x;
  return xpm(id, "front", left, y, b.rows, { "#": hex6(color), "+": dim(hex6(color), 0.45) });
}

// Measured on the bar: "large" is about 6.4 px per character and fits the 16 px front in one line.
var LARGE_PX = 6.4;
var SCROLL_PX_PER_MIN = 2400; // 40 px/s
var SCROLL_START_MS = 1200;

function scrollingText(id, str, color, x, width) {
  var el = text(id, "front", str, { x: x, y: 1, font: "large", color: color, width: width });
  if (ascii(str).length * LARGE_PX > width) {
    el.scroll_rate = SCROLL_PX_PER_MIN;
    el.scroll_start_delay = SCROLL_START_MS;
    el.scroll_repeat_delay = 1500;
  }
  return el;
}

// How long a line needs to be read once: the start delay, the scroll, and a beat at the end.
function readMs(str, width) {
  var over = ascii(str).length * LARGE_PX - width;
  return over <= 0 ? 4000 : SCROLL_START_MS + (over / SCROLL_PX_PER_MIN) * 60000 + 2000;
}

function place(v) {
  var parts = [];
  if (v.city) parts.push(v.city);
  if (v.country) parts.push(v.country);
  return parts.join(", ");
}
function kindWord(v) { return v.kind === "B" ? "bot" : "human"; }
function kindColor(v) { return v.kind === "B" ? col("bot") : col("human"); }
function visitLine(v) { return (v.city || v.country || "Unknown") + "  " + prunePath(v.path, 28); }

// Wraps text to the back screen's width in "small" (32 characters a line).
function wrap(str, width) {
  var out = [];
  for (var i = 0; i < str.length; i += width) out.push(str.slice(i, i + width));
  return out;
}

// ---------- drawing: screens ----------

var lastLayout = "";
var lastPayload = "";

function inCard() {
  return state.mode === "live" && !state.error && state.visitors.length > 0 && state.shown < VISITOR_SHOWS;
}

function layoutKey() {
  if (state.mode === "live") {
    if (loading()) return "loader" + (state.lastError ? "-err" + state.lastError.at : "");
    if (state.setup) return "setup-" + state.setup;
    return "live" + (state.lastError ? "-err" + state.lastError.at : "") +
      (state.blockedUntil > Date.now() ? "-blocked" : state.error ? "-error" : inCard() ? "-card" : "") +
      (codeOnBack() ? "-code" : "") + (state.day && state.day.ready && clockFirst(state.day) ? "-clockfirst" : "");
  }
  return state.mode;
}

// The loader stays until today's numbers are in, so the live view never shows a misleading 0. A failed attempt
// shows on the back screen meanwhile; a lasting failure (state.error) ends the loader.
function loading() {
  return state.mode === "live" && !state.setup && (!state.day || !state.day.ready || Date.now() - state.started < LOADER_MIN_MS) &&
    !state.error;
}

// Loader: the Anosys mark and name; the dots fill while today's data loads.
function drawLoader(front, back) {
  front.push(xpm("logo", "front", 2, 1, MONO_SMALL, { "#": "#FFFFFF", r: hex6(skin().accent) }));
  // The app's name scrolls once beside the mark while today's data loads.
  front.push(scrollingText("name", LOADER_TITLE, "#FFFFFFFF", 20, 52));
  back.push(xpm("logo_back", "back", 4, 6, MONO_BIG, { "#": "#FFFFFF", "+": "#888888", r: "#AAAAAA" }));
  back.push(text("t1", "back", "Website visitor", { x: 50, y: 12, font: "normal", width: 80 }));
  back.push(text("t2", "back", "tracker (by Anosys)", { x: 50, y: 26, font: "normal", width: 80 }));
  back.push(text("t3", "back", "loading today...", { x: 50, y: 50, font: "small", width: 80 }));
}

// Setup steps when the key or the pixel is missing. The Bar's web page (Apps > Website Visitors Tracker > Settings) is
// where everything is typed in.
function drawSetup(front, back) {
  var s = state.setup;
  var lines, title;
  if (s === "key") {
    title = "Set up: see the back screen";
    lines = ["1 Free account:", "  console.anosys.ai", "2 Profile > MCP Keys > New", "3 Bar web page > Apps >", "  Website Visitors Tracker >", "  Settings, paste the key", "", "Help: " + SUPPORT];
  } else if (s === "creating") {
    title = "Creating your pixel...";
    lines = ["Creating a website pixel", "named:", state.settings.createName];
  } else if (s === "create-failed") {
    title = "Pixel not created";
    lines = ["Could not create the pixel:"].concat(wrap(state.createError || "error", 32)).concat(["Or paste a Pixel key", "Help: " + SUPPORT]);
  } else {
    title = "Add your website";
    lines = ["In the app settings:", "A Paste your Pixel key from", "console.anosys.ai > Collect", "B Or type a name in", "'Create pixel' (needs a", "read+write MCP key; or make", "the pixel in the console)"];
  }
  front.push(xpm("logo", "front", 0, 1, MONO_SMALL, { "#": "#FFFFFF", r: hex6(skin().accent) }));
  front.push(scrollingText("line", title, col("accent"), 19, 53));
  for (var i = 0; i < lines.length && i < 8; i++) {
    back.push(text("s" + i, "back", lines[i], { y: i * 10, font: "small", width: 128 }));
  }
}

function codeOnBack() {
  return !!(state.pixel && (state.settings.showCode || state.pixel.fresh) && !state.lastError);
}

// The tracking code, for the <head> of the website.
function drawCodeBack(back) {
  back.push(text("c0", "back", "Add to your site's <head>:", { font: "small", width: 128 }));
  var lines = wrap(trackingCode(), 32);
  for (var i = 0; i < lines.length && i < 7; i++) {
    back.push(text("c" + (i + 1), "back", lines[i], { y: 10 + i * 10, font: "small", width: 128 }));
  }
}

// The back screen while the last call failed: when, which endpoint, with what, and the reply. Long lines scroll.
function drawErrorBack(back) {
  var e = state.lastError;
  var lines = [
    "ERROR " + hhmm(e.at) + (state.failures ? "  fails: " + state.failures : "") +
      (state.blockedUntil > Date.now() ? "  retry " + Math.ceil((state.blockedUntil - Date.now()) / 60000) + "m" : ""),
    e.endpoint,
    e.params || "(no parameters)",
    e.status ? "HTTP " + e.status : "no HTTP status",
    e.response || "(empty reply)",
    "Help: " + SUPPORT,
  ];
  for (var k = 0; k < lines.length; k++) {
    back.push(text("e" + k, "back", lines[k], { y: Math.min(k * 14, 72), font: k ? "small" : "normal", width: 128, scroll: k > 0 }));
  }
}

function drawBackDetails(back, v, head) {
  back.push(text("b0", "back", head, { font: "normal", width: 128 }));
  var lines = [
    (v.paths.length > 1 ? v.paths.length + " pages: " : "") + v.paths.join(" > "),
    place(v) || "location unknown",
    v.isp || "ISP unknown",
    v.domain || "",
  ];
  for (var k = 0; k < lines.length; k++) {
    back.push(text("b" + (k + 1), "back", lines[k] || " ", { y: 15 + k * 13, font: "normal", width: 128, scroll: true }));
  }
}

// Measured on the bar: "condensed" is about 5 px a character and 7 px tall (at y=-2 and y=7 it sits on rows 0-6
// and 9-15), the most readable size that fits two rows.
var COND_PX = 5;

// A 5x7 pixel font for numbers, drawn by the app (the bar's own 7 px font has an odd 4 and narrow digits).
var SMALL = {
  "0": [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
  "k": ["#...", "#...", "#..#", "#.#.", "##..", "#.#.", "#..#"],
  "M": ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  "B": ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  ".": [".", ".", ".", ".", ".", ".", "#"],
  "%": ["##...", "##..#", "...#.", "..#..", ".#...", "#..##", "...##"],
  " ": ["..", "..", "..", "..", "..", "..", ".."],
};

function smallRows(str) {
  var rows = ["", "", "", "", "", "", ""];
  for (var i = 0; i < str.length; i++) {
    var g = SMALL[str.charAt(i)];
    if (!g) continue;
    for (var r = 0; r < 7; r++) rows[r] += (rows[r] ? "." : "") + g[r];
  }
  if (!rows[0]) for (var e = 0; e < 7; e++) rows[e] = ".";
  return rows;
}
function smallWidth(str) { return smallRows(str)[0].length; }

// Numbers in the 5x7 font; y 0 is the top row, 9 the bottom row. align "right" puts the right edge at x.
function smallText(id, str, color, x, y, align) {
  var rows = smallRows(str);
  var left = align === "right" ? x - rows[0].length : x;
  return xpm(id, "front", left, y, rows, { "#": hex6(color) });
}

// The clock as hours over minutes on the right edge (11 px wide). Steady: the clock-first layout's colon is what
// blinks while Anosys is being queried.
function clockEls() {
  var d = new Date();
  return [
    smallText("hh", pad2(d.getHours()), col("time"), 72, 0, "right"),
    smallText("mm", pad2(d.getMinutes()), col("time"), 72, 9, "right"),
  ];
}

// Humans over bots on the left, the total as large as fits in the middle, the clock on the right. Every width is
// worked out from the strings, so 7 or 7,000,000 visits both fit.
// Clock first: humans over bots on the left, then the time in big digits. Used when the Layout setting asks for it,
// or on "auto" while today's total is under 100 (a quiet site), and only while the counts leave room for the clock.
var CLOCK_FIRST_BELOW = 100;
function clockFirst(day) {
  var l = state.settings.layout;
  return l === "clock" || (l === "auto" && day.n < CLOCK_FIRST_BELOW);
}

// Human and bot icons, 7 rows tall to sit beside the 7-row digits: a figure, and a narrow robot head with antennas
// and eyes.
var ICON_HUMAN = [".###.", ".###.", "..#..", "#####", "..#..", ".#.#.", "#...#"];
var ICON_BOT = ["#...#", ".#.#.", "#####", "#...#", "##.##", "#...#", "#####"];

// Humans over bots on the left, each an icon and a number. Returns the width used.
function countLabels(front, day) {
  var hn = shortCount(day.H), bn = shortCount(day.B);
  front.push(xpm("ihum", "front", 0, 0, ICON_HUMAN, { "#": hex6(skin().human) }));
  front.push(xpm("ibot", "front", 0, 9, ICON_BOT, { "#": hex6(skin().bot) }));
  front.push(smallText("hum", hn, col("human"), 7, 0));
  front.push(smallText("bot", bn, col("bot"), 7, 9));
  return 7 + Math.max(smallWidth(hn), smallWidth(bn));
}

function liveFront(front, day) {
  var n = shortCount(day.n);
  var probe = [];
  var leftW = countLabels(probe, day);
  if (clockFirst(day)) {
    var t = hhmm(Date.now());
    var cw = bigRows(t).width; // 42 px
    if (leftW + 2 + cw <= 72) {
      Array.prototype.push.apply(front, probe);
      // The colon blinks while Anosys is being queried.
      var shown = state.busy && !blinkOn() ? t.replace(":", " ") : t;
      front.push(bigText("bigclock", shown, col("time"), leftW + 2 + Math.floor((72 - leftW - 2 - cw) / 2), 1, "left"));
      return;
    }
  }
  Array.prototype.push.apply(front, probe);
  var x0 = leftW + 2, x1 = 72 - 11 - 2;
  var room = x1 - x0;
  var big = bigRows(n);
  if (big.width <= room) {
    front.push(bigText("total", n, col("total"), x0 + Math.floor((room - big.width) / 2), 1, "left"));
  } else {
    // Not enough room for the big digits: the largest built-in font, centred.
    front.push(text("total", "front", n, { x: x0 + Math.floor(room / 2), y: 1, align: "top_mid",
      font: n.length * 7 <= room ? "extra_large" : "large", color: col("total") }));
  }
  var ck = clockEls();
  front.push(ck[0], ck[1]);
}

// Live: today's humans (top) and bots (bottom) on the left, the total in big digits, the time and the Anosys mark on
// the right. After a refresh with visitors, each visitor gets a card: where from and the page visited.
function drawLive(front, back) {
  var day = state.day;
  if (state.blockedUntil > Date.now()) {
    var left = state.blockedUntil - Date.now();
    front.push(text("err1", "front", "Anosys busy", { x: 0, y: -2, font: "condensed", color: ERROR_COLOR + "FF" }));
    front.push(text("err2", "front", "retry " + Math.floor(left / 60000) + ":" + pad2(Math.floor((left % 60000) / 1000)),
      { x: 0, y: 7, font: "condensed", color: col("dim") }));
  } else if (state.error) {
    front.push(scrollingText("line", state.error, ERROR_COLOR + "FF", 0, 72));
  } else if (inCard()) {
    var v = state.visitors[state.index % state.visitors.length];
    // A 2-pixel bar in the visitor's colour, then place and page.
    front.push({ id: "kind", type: "rectangle", display: "front", x: 0, y: 1, width: 2, height: 14,
      fill: "solid", fill_colors: [kindColor(v)], border_width: 0 });
    front.push(scrollingText("line", visitLine(v), kindColor(v), 4, 68));
  } else {
    liveFront(front, day);
  }
  if (state.lastError) return drawErrorBack(back);
  if (codeOnBack()) return drawCodeBack(back);
  back.push(text("b0", "back", "Today  " + day.H + " human  " + day.B + " bot", { font: "small", width: 128 }));
  var vs = day.history;
  for (var r = 0; r < 7; r++) {
    var row = vs[r];
    var str = row ? hhmm(row.ms) + " " + (row.kind === "B" ? "B " : "H ") + (row.city || row.country || "?") + " " + prunePath(row.path, 20) : " ";
    back.push(text("b" + (r + 1), "back", str, { y: 10 + r * 10, font: "small", width: 128 }));
  }
}

var blinkStart = 0;
function blinkOn() { return Math.floor((Date.now() - blinkStart) / 400) % 2 === 0; }

// Browse: today's last visits, newest first, across the whole front behind a rewind mark. The back screen has the
// full record.
function browseItem() {
  var h = state.day ? state.day.history : [];
  if (!state.browse || !h.length) return null;
  state.browse.i = Math.max(0, Math.min(h.length - 1, state.browse.i));
  return h[state.browse.i];
}

function drawBrowse(front, back) {
  var v = browseItem();
  front.push(xpm("rew", "front", 0, 5, REWIND, { "#": hex6(skin().accent) }));
  if (!v) {
    front.push(scrollingText("line", "no visits yet today", col("dim"), 9, 63));
    back.push(text("b0", "back", "No visits yet today", { font: "normal", width: 128 }));
    return;
  }
  front.push(scrollingText("line", hhmm(v.ms) + " " + visitLine(v), kindColor(v), 9, 63));
  drawBackDetails(back, v, (state.browse.i + 1) + " of " + state.day.history.length + "  " + hhmm(v.ms) + "  " + kindWord(v));
}

// One visit in full across the whole front.
function drawVisit(front, back) {
  var v = browseItem();
  if (!v) return drawBrowse(front, back);
  var full = hhmm(v.ms) + "  " + place(v) + "  " + v.paths.join(" > ") + (v.isp ? "  " + v.isp : "") + "  " + kindWord(v);
  front.push(scrollingText("detail", full, kindColor(v), 0, 72));
  drawBackDetails(back, v, (state.browse.i + 1) + " of " + state.day.history.length + "  " + hhmm(v.ms) + "  " + kindWord(v));
}

// Today by root domain: the domain on top, humans and bots with their share below; all domains on the back.
function statsPages() {
  var day = state.day;
  if (!day) return [];
  var out = Object.keys(day.domains).map(function (d) { return { label: d, H: day.domains[d].H, B: day.domains[d].B }; })
    .sort(function (a, b) { return (b.H + b.B) - (a.H + a.B); });
  if (out.length > 1) out.push({ label: "All sites", H: day.H, B: day.B, total: true });
  return out;
}

function drawStats(front, back) {
  var pages = statsPages();
  if (!state.day || !state.day.ready) {
    front.push(scrollingText("line", "counting today...", col("dim"), 0, 72));
    return;
  }
  if (!pages.length) {
    front.push(scrollingText("line", "no visits yet today", col("dim"), 0, 72));
    return;
  }
  var p = pages[state.stats.at % pages.length];
  var t = p.H + p.B;
  // Both cards use the same elements (the unused ones drawn empty), so switching between them replaces elements in
  // place instead of clearing the screen.
  var iw = 5;
  var on = !!state.stats.numbers;
  var none = ["."];
  // Card 1: the site's name on its own, in the large font.
  front.push(on ? text("dom", "front", " ", { x: 0, y: 1, font: "large" })
    : scrollingText("dom", p.label, p.total ? col("total") : col("text"), 0, 72));
  // Card 2: humans on the top row and bots on the bottom: icon and count on the left, share on the right.
  front.push(xpm("ih", "front", 0, 0, on ? ICON_HUMAN : none, { "#": hex6(skin().human) }));
  front.push(on ? smallText("h", shortCount(p.H), col("human"), iw + 2, 0) : xpm("h", "front", 0, 0, none, { "#": "#000000" }));
  front.push(on ? smallText("hp", pct(p.H, t), col("human"), 72, 0, "right") : xpm("hp", "front", 0, 0, none, { "#": "#000000" }));
  front.push(xpm("ib", "front", 0, 9, on ? ICON_BOT : none, { "#": hex6(skin().bot) }));
  front.push(on ? smallText("b", shortCount(p.B), col("bot"), iw + 2, 9) : xpm("b", "front", 0, 0, none, { "#": "#000000" }));
  front.push(on ? smallText("bp", pct(p.B, t), col("bot"), 72, 9, "right") : xpm("bp", "front", 0, 0, none, { "#": "#000000" }));
  back.push(text("hd0", "back", "Today", { font: "normal", width: 60 }));
  back.push(text("hd1", "back", "human", { x: 62, y: 3, font: "small", color: col("human") }));
  back.push(text("hd2", "back", "bot", { x: 98, y: 3, font: "small", color: col("bot") }));
  for (var r = 0; r < pages.length && r < 5; r++) {
    var q = pages[r];
    var qt = q.H + q.B;
    var y = 16 + r * 13;
    back.push(text("s" + r, "back", q.label, { y: y, font: "small", width: 60 }));
    back.push(text("h" + r, "back", q.H + " " + pct(q.H, qt), { x: 62, y: y, font: "small", width: 34 }));
    back.push(text("t" + r, "back", q.B + " " + pct(q.B, qt), { x: 98, y: y, font: "small", width: 30 }));
  }
}

async function draw() {
  var front = [];
  var back = [];
  if (state.mode === "browse") drawBrowse(front, back);
  else if (state.mode === "visit") drawVisit(front, back);
  else if (state.mode === "stats") drawStats(front, back);
  else if (loading()) drawLoader(front, back);
  else if (state.setup) drawSetup(front, back);
  else drawLive(front, back);
  try {
    // Elements stay on screen until replaced, so clear when the layout changes.
    var key = layoutKey();
    // Elements stay on screen until replaced, so clear when the layout changes. (Screens that follow each other
    // quickly, like the summary's cards, keep one layout and the same element ids, so they swap without a blank.)
    if (lastLayout !== key) {
      await bar("DELETE", "display/draw?application_name=" + APP_ID);
      lastLayout = key;
      lastPayload = "";
    }
    // Sending the same elements again would restart any scrolling text, so only send what changed.
    var els = front.concat(back);
    var payload = JSON.stringify(els);
    if (els.length && payload !== lastPayload) {
      await bar("POST", "display/draw", { application_name: APP_ID, elements: els });
      lastPayload = payload;
    }
  } catch (e) {
    log("draw", e);
  }
}

// While a query runs, blink the accent mark (live view only).
var blinking = false;
var blinkDone = Promise.resolve();
function startBlink() {
  state.busy = true;
  blinkStart = Date.now();
  if (blinking) return;
  blinking = true;
  blinkDone = new Promise(function (resolve) {
    function tick() {
      if (!blinking) { resolve(); return; }
      // Only touch the screen when the live view is what's already on it; otherwise (e.g. the loader is still
      // showing) these elements would land on top of another screen.
      var ok = state.mode === "live" && !loading() && !state.setup && !inCard() && !state.error && state.day && state.day.ready &&
        lastLayout === layoutKey();
      var els = [];
      if (ok) liveFront(els, state.day);
      if (ok) lastPayload = ""; // the screen now differs from the last full draw
      var p = ok ? bar("POST", "display/draw", { application_name: APP_ID, elements: els }) : Promise.resolve();
      p.catch(function () {}).then(function () { setTimeout(tick, 400); });
    }
    setTimeout(tick, 400);
  });
}
function stopBlink() {
  state.busy = false;
  blinking = false;
  return blinkDone;
}

// ---------- input ----------

var wake = null;
var turned = false; // input arrived: don't also auto-advance
function nap(ms) {
  return new Promise(function (resolve) {
    var t = setTimeout(function () { wake = null; resolve(); }, Math.max(0, ms));
    wake = function () { clearTimeout(t); wake = null; resolve(); };
  });
}
function poke() { turned = true; if (wake) wake(); }

function goLive() {
  state.mode = "live";
  state.browse = null;
  state.stats = null;
}

// Wheel: browse today's last visits (left = older, right = newer; past the newest returns to live).
// Round button (ok): the browsed visit in full, and back.
// Horizontal bar (start): today by domain; again to leave.
// Back: one step out; from live it quits.
var unlisten = listen("input", function (ev) {
  if (state.stopped || !ev) return;
  var short = ev.action === "short";
  if (ev.key === "encoder") {
    var step = ev.delta > 0 ? 1 : ev.delta < 0 ? -1 : 0;
    if (!step || state.setup) return;
    if (state.mode === "browse" || state.mode === "visit") {
      state.browse.i -= step;
      if (state.browse.i < 0) goLive();
    } else if (step < 0) {
      state.mode = "browse";
      state.browse = { i: 0 };
      state.stats = null;
    }
    if (state.browse) state.browse.until = Date.now() + BROWSE_IDLE_MS;
    poke();
  } else if (short && ev.key === "ok") {
    if (state.mode === "browse") state.mode = "visit";
    else if (state.mode === "visit") state.mode = "browse";
    if (state.browse) state.browse.until = Date.now() + BROWSE_IDLE_MS;
    poke();
  } else if (short && ev.key === "start") {
    if (state.setup) return;
    if (state.mode === "stats") goLive();
    else { state.mode = "stats"; state.stats = { at: 0 }; state.browse = null; }
    poke();
  } else if (short && ev.key === "back") {
    if (state.mode === "visit") state.mode = "browse";
    else if (state.mode !== "live") goLive();
    else { state.stopped = true; setTimeout(unlisten, 10); }
    poke();
  }
});

// ---------- main loop ----------

function sameSettings(a, b) {
  return a.demo === b.demo && a.apiKey === b.apiKey && a.pixelKey === b.pixelKey && a.createName === b.createName && a.minutes === b.minutes &&
    a.showBots === b.showBots && a.excludeIps.join(",") === b.excludeIps.join(",");
}

async function main() {
  var nextQuery = 0;
  var lastSettingsAt = 0;
  await draw(); // the loader, straight away
  while (!state.stopped) {
    var now = Date.now();
    try {
      if (!state.settings || now - lastSettingsAt > 30000) {
        var prev = state.settings;
        state.settings = await loadSettings();
        lastSettingsAt = now;
        if (prev && !sameSettings(prev, state.settings)) {
          nextQuery = 0;
          state.day = null; // what counts changed: read the day again
          state.visitors = [];
          state.started = Date.now();
        }
        await resolvePixel();
      }
      if (state.browse && now > state.browse.until) goLive();
      if (state.setup) {
        nextQuery = 0;
      } else if (now >= nextQuery) {
        try {
          startBlink();
          await refresh();
          state.failures = 0;
        } catch (e) {
          state.failures = (state.failures || 0) + 1;
          state.backoffMs = e && e.retryAfterMs ? e.retryAfterMs + 5000
            : e && (e.status === 401 || e.status === 403) ? 15 * 60000
            : Math.min(15 * 60000, 2 * 60000 * state.failures);
          // A 429 means Anosys has blocked this network for a while: count down to the next try.
          state.blockedUntil = e && e.status === 429 ? Date.now() + state.backoffMs : 0;
          log("query", e);
          // Keep the last good data through a blip; say something when it keeps failing or the key is refused.
          if (e && (e.status === 401 || e.status === 403 || e.status === 429) || state.failures >= 3) {
            state.error = "Anosys: " + errText(e);
          }
        }
        await stopBlink();
        var span = state.settings.minutes * 60000;
        // Next run just after the next window closes; after a failure wait longer each time (2, 4, 6 ... up to
        // 15 min), or as long as Anosys asks.
        nextQuery = state.failures ? Date.now() + state.backoffMs : windowFor().end + span + INGEST_LAG_MS;
      }
    } catch (e) {
      log("loop", e);
    }
    await draw();

    if (loading()) {
      await nap(400);
    } else if (state.setup) {
      await nap(state.setup === "creating" ? 1000 : 10000);
    } else if (state.mode === "browse" || state.mode === "visit") {
      // Stay on the chosen visit; wake on input, for the idle timeout, or for the next refresh.
      await nap(Math.max(500, Math.min(state.browse.until, nextQuery) - Date.now()));
    } else if (state.mode === "stats") {
      var pages = statsPages();
      var cur = pages.length ? pages[state.stats.at % pages.length] : null;
      await nap(!cur ? 3000 : state.stats.numbers ? 5000 : Math.max(2500, readMs(cur.label, 72) - 1500));
      if (state.mode === "stats" && !turned && pages.length) {
        // Each domain: its name, then its numbers. One pass through every domain and the total, then back to live.
        if (!state.stats.numbers) state.stats.numbers = true;
        else {
          state.stats.numbers = false;
          state.stats.at++;
          if (state.stats.at >= pages.length) goLive();
        }
      }
    } else if (state.blockedUntil > Date.now()) {
      await nap(1000);
    } else if (inCard()) {
      var cur = state.visitors[state.index % state.visitors.length];
      await nap(Math.max(ROTATE_MS, readMs(visitLine(cur), 68)));
      if (state.mode === "live" && !turned) {
        state.index = (state.index + 1) % state.visitors.length;
        state.shown++;
      }
    } else {
      await nap(Math.min(ROTATE_MS, Math.max(500, nextQuery - Date.now())));
    }
    turned = false;
  }
  try { await bar("DELETE", "display/draw?application_name=" + APP_ID); } catch (e) { /* app is leaving */ }
}

main();
