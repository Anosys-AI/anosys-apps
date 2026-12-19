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
var APP_VERSION = "0.4.0";
var BAR = "http://localhost/api/";
var MCP_URL = "https://console.anosys.ai/mcp";
var SCRIPT_URL = "https://console.anosys.ai/scripts/imp-latest.min.js";
var SUPPORT = "support@anosys.ai";
var INGEST_LAG_MS = 30000;   // wait this long after a window closes so late events land
var ROTATE_MS = 6000;
var VISITOR_SHOWS = 5;       // visitor cards shown after a refresh before the live view returns
var HISTORY_MAX = 100;
var BROWSE_IDLE_MS = 45000;
var LOADER_TITLE = "website visitor tracker by anosys.ai";
var LOADER_MIN_MS = 8000; // long enough for the title to scroll past once
var PARTY_SOUND = "shared/sounds/calendar_event_starts.snd";
var BEEP_SOUND = "shared/sounds/volume_change.snd"; // the bar's short stock click-beep

// ---------- skins ----------

// Colours tuned for an LED matrix: saturated, never darker than mid-grey (dark tones vanish on LEDs).
var DEFAULT_SKIN = "forest"; // also the default in appmeta/settings.json
var SKINS = {
  anosys: { human: "#34E39A", bot: "#FF8A3D", total: "#FFFFFF", time: "#A9B8CC", accent: "#FF3B47", text: "#FFFFFF", dim: "#8A9BB0",
    totalGrad: ["#FFFFFF", "#8FB4FF"], panel: ["#22306B", "#060A18"] },
  // The first release's look: plain colours on black, no shading.
  classic: { human: "#34E39A", bot: "#FF8A3D", total: "#FFFFFF", time: "#A9B8CC", accent: "#FF3B47", text: "#FFFFFF", dim: "#8A9BB0",
    totalGrad: ["#FFFFFF", "#FFFFFF"], panel: ["#1C2230", "#000000"], flat: true },
  aurora: { human: "#5EF2C6", bot: "#C792EA", total: "#82AAFF", time: "#82AAFF", accent: "#5EF2C6", text: "#E6EDF3", dim: "#7F8C98",
    totalGrad: ["#C9D8FF", "#7C6BFF"], panel: ["#1B3A5C", "#140B2E"] },
  sunset: { human: "#FFD166", bot: "#EF476F", total: "#FFFFFF", time: "#F78C6B", accent: "#EF476F", text: "#FFF4E6", dim: "#B08968",
    totalGrad: ["#FFFFFF", "#FFB066"], panel: ["#5A1E4A", "#1E0A06"] },
  ocean: { human: "#4CC9F0", bot: "#F72585", total: "#FFFFFF", time: "#4895EF", accent: "#4CC9F0", text: "#EAF4FF", dim: "#7A8FB0",
    totalGrad: ["#FFFFFF", "#4CC9F0"], panel: ["#0B3C66", "#050A20"] },
  amber: { human: "#FFB000", bot: "#FF6A00", total: "#FFD27A", time: "#CC8C00", accent: "#FFB000", text: "#FFD27A", dim: "#A87400",
    totalGrad: ["#FFE9B8", "#FF9A00"], panel: ["#402600", "#0C0600"] },
  mono: { human: "#FFFFFF", bot: "#9AA5B1", total: "#FFFFFF", time: "#9AA5B1", accent: "#FFFFFF", text: "#FFFFFF", dim: "#7B8794",
    totalGrad: ["#FFFFFF", "#8A949E"], panel: ["#2C3036", "#08090A"] },
  neon: { human: "#39FF14", bot: "#FF2BD6", total: "#FFFFFF", time: "#00E5FF", accent: "#FF2BD6", text: "#FFFFFF", dim: "#8C7BB5",
    totalGrad: ["#B8FFFF", "#00B7FF"], panel: ["#3A0B5E", "#0A0418"] },
  lava: { human: "#FFD23F", bot: "#FF3D1F", total: "#FFF1C9", time: "#FF8C42", accent: "#FF3D1F", text: "#FFF1E0", dim: "#B5764E",
    totalGrad: ["#FFF3B0", "#FF5A1F"], panel: ["#5C1206", "#120202"] },
  forest: { human: "#A3E635", bot: "#FBBF24", total: "#F7FEE7", time: "#6EE7B7", accent: "#A3E635", text: "#F7FEE7", dim: "#7FA38A",
    totalGrad: ["#F7FFE0", "#5BD66B"], panel: ["#0E4A2E", "#03120B"] },
  candy: { human: "#7CF5FF", bot: "#FF7AC6", total: "#FFFFFF", time: "#FFC1E3", accent: "#FF7AC6", text: "#FFF0F8", dim: "#B58AA8",
    totalGrad: ["#FFFFFF", "#FF8AD1"], panel: ["#5E1A52", "#170A2A"] },
  ice: { human: "#8BE9FF", bot: "#B4A5FF", total: "#FFFFFF", time: "#BFE3FF", accent: "#8BE9FF", text: "#F2FBFF", dim: "#8BA6B8",
    totalGrad: ["#FFFFFF", "#9BE4FF"], panel: ["#24566E", "#06141E"] },
  galaxy: { human: "#FFD86B", bot: "#9D7BFF", total: "#FFFFFF", time: "#C9B6FF", accent: "#FF6BD6", text: "#F6F0FF", dim: "#8E82B5",
    totalGrad: ["#FFE3F7", "#A86BFF"], panel: ["#2A1466", "#05031A"] },
};
var ERROR_COLOR = "#FF4D4D";

// "auto" follows the clock: a cool morning, a clear day, a warm evening, a dark night.
function skinName() {
  var s = (state.settings && state.settings.skin) || state.bootSkin || DEFAULT_SKIN;
  if (s !== "auto") return s;
  var h = new Date().getHours();
  return h < 5 ? "galaxy" : h < 11 ? "ice" : h < 17 ? "ocean" : h < 21 ? "sunset" : "galaxy";
}
function skin() { return SKINS[skinName()] || SKINS[DEFAULT_SKIN]; }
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
  stats: null,       // { at, chart }: chart first, then each domain
  party: null,       // { title, line, f }: a milestone being celebrated
  day: null,         // { hours, yest: 24 x {H, B} each, null until read, start, countedTo, n, H, B, domains: {root: {H, B}}, history: [...], ready }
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
    skin: typeof v.skin === "string" ? v.skin : DEFAULT_SKIN,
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

// Visits per local hour since yesterday's midnight, counted the same way; at most 2 rows an hour.
function hoursSql(startMs, endMs, spanMs) {
  return "SELECT hr, kind, COUNT(*) AS n FROM (SELECT CAST(FLOOR((MIN(UNIX_SECONDS(timestamp)) - " + Math.round(startMs / 1000) +
    ") / 3600) AS INT64) AS hr, IF(COUNTIF(src = 'j') = 0, 'B', MIN(kind)) AS kind FROM (" + hitsSql(startMs, endMs) + ") " +
    "GROUP BY visitor, " + bucket(spanMs) + ") GROUP BY hr, kind ORDER BY hr LIMIT 100";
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

function addTotals(day, rows) {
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

function addHistory(day, newestFirst) {
  day.history = newestFirst.concat(day.history).slice(0, HISTORY_MAX);
}

function blankHours() {
  var out = [];
  for (var i = 0; i < 24; i++) out.push({ H: 0, B: 0 });
  return out;
}
function sumHours(hours) {
  return hours.reduce(function (t, h) { return { H: t.H + h.H, B: t.B + h.B }; }, { H: 0, B: 0 });
}

// A fresh day. At midnight the day that just ended becomes "yesterday", so nothing has to be read again.
function newDay(dayStart) {
  var old = state.day;
  var day = { start: dayStart, countedTo: dayStart, n: 0, H: 0, B: 0, domains: {}, history: [], ready: false, hours: null, yest: null };
  if (old && old.ready && !old.stale && old.hours && old.countedTo === dayStart) {
    day.yest = old.hours;
    day.hours = blankHours();
    noteBest(old.n);
  }
  return day;
}

async function loadHours() {
  var day = state.day;
  var from = localMidnight(day.start - 3600000);
  var data = await mcpCallRetry(state.settings.apiKey, "query_readonly",
    { sql: hoursSql(from, day.countedTo, state.settings.minutes * 60000), maxRows: 100 }, "visits by hour", 3);
  var hours = blankHours(), yest = blankHours();
  ((data && data.rows) || []).forEach(function (r) {
    var ms = from + Number(r.hr) * 3600000;
    (ms >= day.start ? hours : yest)[new Date(ms).getHours()][r.kind === "B" ? "B" : "H"] += Number(r.n) || 0;
  });
  day.hours = hours;
  day.yest = yest;
  var y = sumHours(yest);
  noteBest(y.H + y.B);
}

// Today against yesterday up to the same time of day (within the current hour, yesterday is taken as evenly spread).
// null when yesterday had no visits by now, or isn't known.
function vsYesterday() {
  var day = state.day;
  if (!day || !day.yest) return null;
  var at = Math.min(24, (day.countedTo - day.start) / 3600000);
  var was = { H: 0, B: 0 };
  for (var i = 0; i < 24 && i < at; i++) {
    var part = Math.min(1, at - i);
    was.H += day.yest[i].H * part;
    was.B += day.yest[i].B * part;
  }
  var n = was.H + was.B;
  if (n < 1) return null;
  return { H: Math.round(was.H), B: Math.round(was.B), change: Math.round((100 * (day.n - n)) / n) };
}
function signedPct(v) { return (v > 0 ? "+" : "") + Math.min(999, v) + "%"; }

// The most visits in one finished day, remembered on the bar for the pixel it belongs to.
function bestDay() {
  try {
    var b = JSON.parse(localStorage.getItem("best_day") || "null");
    return b && state.pixel && b.key === state.pixel.key ? Number(b.n) || 0 : 0;
  } catch (e) {
    return 0;
  }
}
function noteBest(n) {
  if (state.settings.demo || !state.pixel || n <= bestDay()) return;
  try { localStorage.setItem("best_day", JSON.stringify({ key: state.pixel.key, n: n })); } catch (e) { log("localStorage", e); }
}

// Celebrate 100, 500, 1k, 5k, 10k ... visits in a day, and passing the best day so far (once there is a real one).
function checkMilestone(before, after) {
  if (state.mode !== "live") return;
  var best = bestDay();
  if (best >= 20 && before <= best && after > best) {
    state.party = { title: shortCount(after), line: "BEST DAY!", f: 0 };
    return;
  }
  var hit = 0;
  for (var m = 100; m <= after; m *= 10) {
    if (before < m) hit = m;
    if (before < m * 5 && m * 5 <= after) hit = m * 5;
  }
  if (hit) state.party = { title: shortCount(hit), line: shortCount(hit) + " visits!", f: 0 };
}

// Adds the window that just closed to today.
function countWindow(rows, w) {
  var day = state.day;
  var before = day.n;
  addTotals(day, rows);
  addHistory(day, rows);
  if (day.hours) rows.forEach(function (r) { day.hours[new Date(w.start).getHours()][r.kind === "B" ? "B" : "H"]++; });
  day.countedTo = w.end;
  checkMilestone(before, day.n);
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
  // A new day is put together aside and swapped in when it's complete, so the screen keeps the last numbers meanwhile.
  var day = state.day && state.day.start === dayStart && !state.day.stale ? state.day : newDay(dayStart);
  if (day.countedTo < w.start) {
    var from = day.countedTo;
    var label = hhmm(from) + "-" + hhmm(w.start);
    // A whole day can take Anosys longer than the bar waits for a reply; the answer is cached when it's done, so
    // a few patient retries get it.
    var totals = await mcpCallRetry(s.apiKey, "query_readonly", { sql: totalsSql(from, w.start, span), maxRows: 50 },
      "today's totals " + label, 5);
    var visits = await mcpCallRetry(s.apiKey, "query_readonly",
      { sql: visitsSql(from, w.start, span, HISTORY_MAX), maxRows: HISTORY_MAX }, "today's visits " + label, 5);
    day.hours = null; // read again, with the missed windows in it
    addTotals(day, (totals && totals.rows) || []);
    addHistory(day, parseVisits(visits && visits.rows));
    day.countedTo = w.start;
  }
  day.ready = true;
  state.day = day;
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

// Visits in the demo window starting at t: quiet at night, busiest in the afternoon.
function demoCount(t, i) {
  var h = new Date(t).getHours();
  return 1 + (i % 2) + Math.round(3 * Math.max(0, Math.sin(((h - 6) / 18) * Math.PI)));
}
// Counts by domain, kind and hour without building every visit.
function demoTally(fromMs, toMs, span, hours, totals) {
  for (var t = fromMs; t < toMs; t += span) {
    var i = Math.floor(t / span), n = demoCount(t, i);
    for (var k = 0; k < n; k++) {
      var v = DEMO_VISITS[(i * 3 + k) % DEMO_VISITS.length];
      hours[new Date(t).getHours()][v.kind]++;
      if (totals) totals.push({ domain: v.domain, kind: v.kind });
    }
  }
}

function demoVisits(fromMs, toMs, span) {
  var out = [];
  for (var t = toMs - span; t >= fromMs && out.length < HISTORY_MAX; t -= span) {
    // Two or three visits a window, picked from the samples by the window's own number, so each window always
    // shows the same visits.
    var i = Math.floor(t / span);
    for (var k = 0, n = demoCount(t, i); k < n; k++) {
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
  var day = state.day && state.day.start === dayStart && !state.day.stale ? state.day : newDay(dayStart);
  if (day.countedTo < w.start) {
    var past = demoVisits(day.countedTo, w.start, span);
    var tally = [];
    day.hours = blankHours();
    day.yest = blankHours();
    demoTally(localMidnight(dayStart - 3600000), dayStart, span, day.yest);
    // A somewhat quieter yesterday, so the comparison has something to show.
    day.yest.forEach(function (h) { h.H = Math.floor(h.H * 0.8); h.B = Math.floor(h.B * 0.8); });
    demoTally(dayStart, w.start, span, day.hours, tally);
    day.n = day.H = day.B = 0;
    day.domains = {};
    addTotals(day, tally);
    addHistory(day, past.slice(0, HISTORY_MAX));
    day.countedTo = w.start;
  }
  day.ready = true;
  state.day = day;
  var now = demoVisits(w.start, w.end, span);
  if (state.day.countedTo === w.start) {
    countWindow(now, w);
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
    countWindow(all, w);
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
    bar("POST", "audio/play", { application_name: APP_ID, stock_path: state.party ? PARTY_SOUND : BEEP_SOUND }).catch(function (e) { log("beep", e); });
  }
}

// ---------- drawing: shapes ----------

// A colour may also be a [top, bottom] pair: that key is then shaded row by row from one to the other.
var SHADE_KEYS = "ABCDEFGHIJKLMNOPQSTUVWXYZabcdefghijklmnopqstuvwxyz";
function shadeRows(rows, colors) {
  var flat = {}, used = 0, last = Math.max(1, rows.length - 1);
  var maps = rows.map(function () { return {}; });
  Object.keys(colors).forEach(function (k) {
    var c = colors[k];
    if (typeof c === "string") { flat[k] = c; return; }
    for (var r = 0; r < rows.length; r++) {
      if (rows[r].indexOf(k) < 0) continue;
      var key = SHADE_KEYS.charAt(used++);
      flat[key] = mix(c[0], c[1], r / last);
      maps[r][k] = key;
    }
  });
  return {
    colors: flat,
    rows: rows.map(function (row, r) {
      return row.split("").map(function (ch) { return maps[r][ch] || ch; }).join("");
    }),
  };
}

function xpm(id, display, x, y, rows, colors) {
  var shaded = shadeRows(rows, colors);
  rows = shaded.rows;
  colors = shaded.colors;
  var keys = Object.keys(colors);
  var head = "! XPM2\n" + rows[0].length + " " + rows.length + " " + (keys.length + 1) + " 1\n. c none\n";
  for (var i = 0; i < keys.length; i++) head += keys[i] + " c " + colors[keys[i]] + "\n";
  return { id: id, type: "xpmbitmap", display: display, x: x, y: y, data: head + rows.join("\n") + "\n" };
}

function hex6(c) { return c.slice(0, 7); }

// a at t = 0, b at t = 1.
function mix(a, b, t) {
  var out = "#";
  for (var i = 1; i < 7; i += 2) {
    var v = Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
    out += (v < 16 ? "0" : "") + v.toString(16);
  }
  return out;
}
// Lit from above: a light tint of the colour at the top, a deeper shade at the bottom.
function lit(c) { return skin().flat ? [hex6(c), hex6(c)] : [mix(hex6(c), "#FFFFFF", 0.55), dim(hex6(c), 0.8)]; }
function litAccent() { var c = hex6(skin().accent); return skin().flat ? [c, c] : [mix(c, "#FFFFFF", 0.2), dim(c, 0.75)]; } // keeps the brand red red
// Scrolling text can only be one colour, so on the panel it gets a lighter tint to stand out.
function onPanel(c) { return skin().flat ? c : mix(hex6(c), "#FFFFFF", 0.35) + "FF"; }

// The front screen's background: a dark glow, brighter at the top. Pushed first, so everything else is drawn over it.
function panel(colors) {
  if (skin().flat) colors = ["#000000", "#000000"];
  return { id: "bg", type: "rectangle", display: "front", x: 0, y: 0, width: 72, height: 16, radius: 2,
    fill: "gradient_v", fill_colors: [colors[0] + "FF", colors[1] + "FF"], border_width: 0 };
}
function kindPanel(v) { var c = hex6(kindColor(v)); return panel([dim(c, 0.34), dim(c, 0.05)]); }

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
  var g = Array.isArray(color) ? color : lit(color);
  return xpm(id, "front", left, y, b.rows, { "#": g, "+": [dim(g[0], 0.45), dim(g[1], 0.45)] });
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

// ---------- drawing: flags ----------

// 12x9 flags. One letter a colour (dark ones lifted so the LEDs show them), then a short recipe:
//   h:RWB stripes across    v:BWR stripes down    r:/c: one letter per row / column    t:BWR triangle B over stripes WR
//   x:BY cross Y on B (x:RWB with an inner cross)    o:WR disc    s:RY star    +Y after it: a small emblem
// or the nine rows themselves. A country that isn't here just has no flag.
var FLAG_COLORS = { R: "#FF2A2A", W: "#FFFFFF", B: "#2F6BFF", N: "#2444C8", G: "#14A84B", Y: "#FFD21F", K: "#484848", O: "#FF8A1F",
  L: "#6CC3FF", M: "#B81236" };
var R12 = "RRRRRRRRRRRR", W12 = "WWWWWWWWWWWW", G12 = "GGGGGGGGGGGG", N12 = "NNNNNNNNNNNN";
var FLAGS = {
  "United States": ["NWNWNRRRRRRR", "WNWNWWWWWWWW", "NWNWNRRRRRRR", "WNWNWWWWWWWW", "NWNWNRRRRRRR", W12, R12, W12, R12],
  "United Kingdom": ["WNNNWRRWNNNW", "NWNNWRRWNNWN", "NNWNWRRWNWNN", "WWWWWRRWWWWW", R12, "WWWWWRRWWWWW", "NNWNWRRWNWNN",
    "NWNNWRRWNNWN", "WNNNWRRWNNNW"],
  "Singapore": [R12, "RRWRWRRRRRRR", "RWRRRWRRRRRR", "RRWRWRRRRRRR", R12, W12, W12, W12, W12],
  "China": ["RRRRRRYRRRRR", "RRYRRRRYRRRR", "RYYYRRRYRRRR", "RRYRRRYRRRRR", R12, R12, R12, R12, R12],
  "Hong Kong": [R12, R12, "RRRRRWWRRRRR", "RRRRWWWWRRRR", "RRRRWRRWRRRR", "RRRRWWWWRRRR", "RRRRRWWRRRRR", R12, R12],
  "Macao": [G12, G12, "GGGGGWWGGGGG", "GGGWGWWGWGGG", "GGGWWWWWWGGG", "GGGGWWWWGGGG", G12, G12, G12],
  "Brazil": [G12, "GGGGGYYGGGGG", "GGGYYYYYYGGG", "GGYYYBBYYYGG", "GYYYBBBBYYYG", "GGYYYBBYYYGG", "GGGYYYYYYGGG", "GGGGGYYGGGGG", G12],
  "Canada": ["RRRWWWWWWRRR", "RRRWWWWWWRRR", "RRRWWRRWWRRR", "RRRWRRRRWRRR", "RRRWRRRRWRRR", "RRRWWRRWWRRR", "RRRWWRRWWRRR",
    "RRRWWWWWWRRR", "RRRWWWWWWRRR"],
  "Greece": ["BBWBBBBBBBBB", "BBWBBWWWWWWW", "WWWWWBBBBBBB", "BBWBBWWWWWWW", "BBWBBBBBBBBB", W12, "BBBBBBBBBBBB", W12, "BBBBBBBBBBBB"],
  "Australia": ["WNRNWNNNNNNN", "NWRWNNNNWNNN", "RRRRRNNNNNWN", "NWRWNNNWNNNN", "WNRNWNNNNNNN", N12, "NNWNNNNNWNNN", N12, N12],
  "New Zealand": ["WNRNWNNNNNNN", "NWRWNNNNRNNN", "RRRRRNNNNNRN", "NWRWNNNRNNNN", "WNRNWNNNNNNN", N12, "NNNNNNNNRNNN", N12, N12],
  "Switzerland": [R12, R12, "RRRRRWWRRRRR", "RRRRRWWRRRRR", "RRRWWWWWWRRR", "RRRRRWWRRRRR", "RRRRRWWRRRRR", R12, R12],
  "Turkey": [R12, R12, "RRRWWRRRRRRR", "RRWRRRRWRRRR", "RRWRRRWWRRRR", "RRWRRRRWRRRR", "RRRWWRRRRRRR", R12, R12],
  "Tunisia": [R12, R12, "RRRRRWWRRRRR", "RRRRWWWWRRRR", "RRRRWRRWRRRR", "RRRRWWWWRRRR", "RRRRRWWRRRRR", R12, R12],
  "Pakistan": ["WWWGGGGGGGGG", "WWWGGGGGGGGG", "WWWGGGWWGGGG", "WWWGGWGGGWGG", "WWWGGWGGGGGG", "WWWGGWGGWGGG", "WWWGGGWWGGGG",
    "WWWGGGGGGGGG", "WWWGGGGGGGGG"],
  "South Korea": [W12, "WKWWWWWWWWKW", "WWWWWRRWWWWW", "WWWWRRRRWWWW", "WWWWRRBBWWWW", "WWWWBBBBWWWW", "WWWWWBBWWWWW", "WKWWWWWWWWKW", W12],
  "South Africa": ["GGRRRRRRRRRR", "YGGRRRRRRRRR", "KYGGWWWWWWWW", "KKYGGGGGGGGG", "KKKYGGGGGGGG", "KKYGGGGGGGGG", "KYGGWWWWWWWW",
    "YGGBBBBBBBBB", "GGBBBBBBBBBB"],
  "Chile": ["BBBBWWWWWWWW", "BWWBWWWWWWWW", "BWWBWWWWWWWW", "BBBBWWWWWWWW", R12, R12, R12, R12, R12],
  "Taiwan": ["BBBBBBRRRRRR", "BBWWBBRRRRRR", "BBWWBBRRRRRR", "BBBBBBRRRRRR", R12, R12, R12, R12, R12],
  "Malaysia": ["NNNNNNRRRRRR", "NYYNYNWWWWWW", "NYNNNNRRRRRR", "NYYNYNWWWWWW", "NNNNNNRRRRRR", W12, R12, W12, R12],
  "Israel": [W12, "BBBBBBBBBBBB", W12, "WWWWWBBWWWWW", "WWWWBWWBWWWW", "WWWWWBBWWWWW", W12, "BBBBBBBBBBBB", W12],
  "Saudi Arabia": [G12, G12, "GGWGWWGWWGGG", "GGWWWGWWWGGG", G12, "GGWWWWWWWGGG", G12, G12, G12],
  "United Arab Emirates": ["RRRGGGGGGGGG", "RRRGGGGGGGGG", "RRRGGGGGGGGG", "RRRWWWWWWWWW", "RRRWWWWWWWWW", "RRRWWWWWWWWW",
    "RRRKKKKKKKKK", "RRRKKKKKKKKK", "RRRKKKKKKKKK"],
  "Dominican Republic": ["BBBBBWWRRRRR", "BBBBBWWRRRRR", "BBBBBWWRRRRR", "BBBBBWWRRRRR", W12, "RRRRRWWBBBBB", "RRRRRWWBBBBB",
    "RRRRRWWBBBBB", "RRRRRWWBBBBB"],
  "Portugal": ["GGGGGRRRRRRR", "GGGGGRRRRRRR", "GGGGGRRRRRRR", "GGGGYYRRRRRR", "GGGYRRYRRRRR", "GGGGYYRRRRRR", "GGGGGRRRRRRR",
    "GGGGGRRRRRRR", "GGGGGRRRRRRR"],
  "Georgia": ["WWWWWRRWWWWW", "WWRWWRRWWRWW", "WWWWWRRWWWWW", "WWWWWRRWWWWW", R12, "WWWWWRRWWWWW", "WWWWWRRWWWWW", "WWRWWRRWWRWW", "WWWWWRRWWWWW"],
  "Cyprus": [W12, W12, "WWWWWWWOOWWW", "WWWOOOOOWWWW", "WWWWOOOWWWWW", W12, "WWWWGWWGWWWW", "WWWWWGGWWWWW", W12],
  "Japan": "o:WR", "Bangladesh": "o:GR", "Kazakhstan": "o:LY", "Vietnam": "s:RY", "Morocco": "s:RG", "Albania": "s:RK",
  "France": "v:BWR", "Italy": "v:GWR", "Ireland": "v:GWO", "Belgium": "v:KYR", "Romania": "v:BYR", "Moldova": "v:BYR+O",
  "Mexico": "v:GWR+O", "Peru": "v:RWR", "Nigeria": "v:GWG", "Guatemala": "v:LWL+G", "Senegal": "v:GYR+G",
  "Germany": "h:KRY", "Netherlands": "h:RWB", "Luxembourg": "h:RWL", "Austria": "h:RWR", "Hungary": "h:RWG", "Bulgaria": "h:WGR",
  "Russia": "h:WBR", "Slovakia": "h:WBR+R", "Slovenia": "h:WBR", "Serbia": "h:RBW", "Croatia": "h:RWB+R", "Lithuania": "h:YGR",
  "Estonia": "h:BKW", "Armenia": "h:RBO", "India": "h:OWG+B", "Iraq": "h:RWK+G", "Egypt": "h:RWK+Y", "Iran": "h:GWR+R",
  "Argentina": "h:LWL+Y", "Bolivia": "h:RYG", "Venezuela": "h:YBR+W", "Nicaragua": "h:BWB+L", "Honduras": "h:LWL+B",
  "El Salvador": "h:BWB+G", "Ghana": "h:RYG+K", "Ethiopia": "h:GYR+B",
  "Spain": "r:RRYYYYYRR", "Poland": "r:WWWWWRRRR", "Ukraine": "r:BBBBBYYYY", "Indonesia": "r:RRRRRWWWW", "Latvia": "r:MMMMWMMMM",
  "Colombia": "r:YYYYYBBRR", "Ecuador": "r:YYYYYBBRR+N", "Thailand": "r:RWWNNNWWR", "Costa Rica": "r:BBWRRRWBB", "Kenya": "r:KKWRRRWGG+W",
  "Cabo Verde": "r:BBBBWRWBB",
  "Finland": "x:WB", "Sweden": "x:BY", "Denmark": "x:RW", "Norway": "x:RWN", "Iceland": "x:BWR",
  "Czechia": "t:BWR", "Philippines": "t:WBR", "Puerto Rico": "t:BRWRWR", "Cuba": "t:RBWBWB", "Jordan": "t:RKWG",
};
var FLAG_ALIAS = { "Türkiye": "Turkey", "Czech Republic": "Czechia", "Viet Nam": "Vietnam", "Cape Verde": "Cabo Verde", "Macau": "Macao",
  "USA": "United States", "Russian Federation": "Russia", "Republic of Korea": "South Korea", "UAE": "United Arab Emirates" };

function flagRows(country) {
  var name = String(country || "").replace(/^The /, "");
  name = Object.prototype.hasOwnProperty.call(FLAG_ALIAS, name) ? FLAG_ALIAS[name] : name;
  var f = Object.prototype.hasOwnProperty.call(FLAGS, name) ? FLAGS[name] : null;
  if (!f || typeof f !== "string") return f;
  var how = f.charAt(0);
  var parts = f.slice(2).split("+");
  var c = parts[0], rows = [];
  for (var y = 0; y < 9; y++) {
    var row = "";
    for (var x = 0; x < 12; x++) {
      var dx = Math.abs(x - 5.5), dy = Math.abs(y - 4);
      var ch = c.charAt(0);
      if (how === "h") ch = c.charAt(Math.floor((y * c.length) / 9));
      else if (how === "v") ch = c.charAt(Math.floor((x * c.length) / 12));
      else if (how === "r") ch = c.charAt(y);
      else if (how === "t") { if (x >= 5 - dy) ch = c.charAt(1 + Math.floor((y * (c.length - 1)) / 9)); }
      else if (how === "x") {
        if (dy <= 1 || (x >= 3 && x <= 5)) ch = c.charAt(1);
        if (c.length > 2 && (y === 4 || x === 4)) ch = c.charAt(2);
      } else if (how === "o") { if (dx * dx + dy * dy < 8) ch = c.charAt(1); }
      else if (how === "s") { if ((dy < 1 && dx < 3) || (dy < 2 && dx < 1) || (y === 5 && dx < 2) || (y === 6 && dx > 1 && dx < 2)) ch = c.charAt(1); }
      if (parts[1] && y === 4 && dx < 1) ch = parts[1];
      row += ch;
    }
    rows.push(row);
  }
  return rows;
}

function flagEl(v) {
  var rows = flagRows(v.country);
  if (!rows) return xpm("flag", "front", 0, 0, ["."], { "#": "#000000" }); // clears the previous card's flag
  var all = rows.join(""), colors = {};
  Object.keys(FLAG_COLORS).forEach(function (k) { if (all.indexOf(k) >= 0) colors[k] = FLAG_COLORS[k]; });
  return xpm("flag", "front", 4, 3, rows, colors);
}
function cardTextX(v) { return flagRows(v.country) ? 18 : 4; }

// ---------- drawing: screens ----------

var lastLayout = "";
var lastPayload = "";
var onScreen = {}; // ids drawn on top of the two backgrounds
function noteOnScreen(els) { els.forEach(function (e) { if (e.id !== "bg" && e.id !== "bgb") onScreen[e.id] = true; }); }

function inCard() {
  return state.mode === "live" && !state.error && state.visitors.length > 0 && state.shown < VISITOR_SHOWS;
}

function layoutKey() {
  if (state.mode === "live") {
    if (loading()) return "loader" + (state.lastError ? "-err" + state.lastError.at : "");
    if (state.setup) return "setup-" + state.setup;
    if (state.party) return "party";
    return "live" + (state.lastError ? "-err" + state.lastError.at : "") +
      (state.blockedUntil > Date.now() ? "-blocked" : state.error ? "-error" : inCard() ? "-card" : "") +
      (codeOnBack() ? "-code" : "") + (state.day && state.day.ready && clockFirst(state.day) ? "-clockfirst" : "");
  }
  return chartOn() ? "chart" : state.mode;
}

// The loader stays until today's numbers are in, so the live view never shows a misleading 0. A failed attempt
// shows on the back screen meanwhile; a lasting failure (state.error) ends the loader.
function loading() {
  return state.mode === "live" && !state.setup && (!state.day || !state.day.ready || Date.now() - state.started < LOADER_MIN_MS) &&
    !state.error;
}

// Loader: the Anosys mark and name; the dots fill while today's data loads.
// The Anosys mark with text scrolling past behind it: the text runs from under the mark, a patch of background hides it
// up to the mark's own right edge, row by row, and the mark goes on top.
function logoAndText(front, id, str, color) {
  front.push(panel(skin().panel));
  var line = scrollingText(id, str, color, 9, 63);
  line.text = "  " + line.text; // starts clear of the mark
  front.push(line);
  var w = MONO_SMALL[0].length + 1, patch = [];
  for (var r = 0; r < 15; r++) {
    var edge = MONO_SMALL[Math.min(r, MONO_SMALL.length - 1)].replace(/[.]+$/, "").length + 1;
    patch.push("#".repeat(edge) + ".".repeat(w - edge));
  }
  var p = skin().flat ? ["#000000", "#000000"] : skin().panel;
  front.push(xpm("patch", "front", 2, 1, patch, { "#": [mix(p[0], p[1], 1 / 15), p[1]] }));
  front.push(xpm("logo", "front", 2, 1, MONO_SMALL, { "#": skin().totalGrad, r: litAccent() }));
}

function drawLoader(front, back) {
  // The app's name scrolls once, out from behind the mark, while today's data loads.
  logoAndText(front, "name", LOADER_TITLE, "#FFFFFFFF");
  back.push(xpm("logo_back", "back", 4, 6, MONO_BIG, { "#": "#FFFFFF", "+": "#888888", r: "#AAAAAA" }));
  back.push(text("t1", "back", "Website visitor", { x: 50, y: 12, font: "normal", width: 80 }));
  back.push(text("t2", "back", "tracker by anosys.ai", { x: 50, y: 26, font: "normal", width: 80 }));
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
  logoAndText(front, "line", title, col("accent"));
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
  return xpm(id, "front", left, y, rows, { "#": lit(color) });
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
  front.push(xpm("ihum", "front", 0, 0, ICON_HUMAN, { "#": lit(skin().human) }));
  front.push(xpm("ibot", "front", 0, 9, ICON_BOT, { "#": lit(skin().bot) }));
  front.push(smallText("hum", hn, col("human"), 7, 0));
  front.push(smallText("bot", bn, col("bot"), 7, 9));
  return 7 + Math.max(smallWidth(hn), smallWidth(bn));
}

// Ahead of or behind yesterday at this time: a green or red arrow, a dash when level. Drawn empty when it isn't known
// or doesn't fit, so the one on screen goes away.
var TREND_W = 6; // the arrow and the gap before it
function trendEl(x) {
  var t = x === null ? null : vsYesterday();
  if (!t) return xpm("trend", "front", 0, 0, ["."], { "#": "#000000" });
  if (!t.change) return xpm("trend", "front", x, 7, ["#####"], { "#": hex6(col("dim")) });
  return t.change > 0 ? xpm("trend", "front", x, 5, ["..#..", ".###.", "#####", ".###.", ".###.", ".###."], { "#": lit("#2BE38A") })
    : xpm("trend", "front", x, 5, [".###.", ".###.", ".###.", "#####", ".###.", "..#.."], { "#": lit("#FF4455") });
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
      var tw = vsYesterday() && leftW + 2 + cw + TREND_W <= 72 ? TREND_W : 0;
      front.push(bigText("bigclock", shown, col("time"), leftW + 2 + Math.floor((72 - leftW - 2 - cw - tw) / 2), 1, "left"));
      front.push(trendEl(tw ? 67 : null));
      return;
    }
  }
  Array.prototype.push.apply(front, probe);
  var x0 = leftW + 2, x1 = 72 - 11 - 2;
  var room = x1 - x0;
  var big = bigRows(n);
  if (big.width <= room) {
    var trend = vsYesterday() && big.width + TREND_W <= room + 1 ? TREND_W : 0;
    var tx = x0 + Math.max(0, Math.floor((room - big.width - trend) / 2));
    front.push(bigText("total", n, skin().totalGrad, tx, 1, "left"));
    front.push(trendEl(trend ? tx + big.width + 1 : null));
  } else {
    // Not enough room for the big digits: the largest built-in font, centred.
    front.push(text("total", "front", n, { x: x0 + Math.floor(room / 2), y: 1, align: "top_mid",
      font: n.length * 7 <= room ? "extra_large" : "large", color: col("total") }));
    front.push(trendEl(null));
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
    front.push(kindPanel(v));
    // A 2-pixel bar in the visitor's colour, then place and page.
    front.push({ id: "kind", type: "rectangle", display: "front", x: 0, y: 1, width: 2, height: 14,
      fill: "gradient_v", fill_colors: lit(kindColor(v)).map(function (c) { return c + "FF"; }), border_width: 0 });
    var lx = cardTextX(v);
    front.push(flagEl(v));
    front.push(scrollingText("line", visitLine(v), onPanel(kindColor(v)), lx, 72 - lx));
  } else {
    front.push(panel(skin().panel));
    liveFront(front, day);
  }
  if (state.lastError) return drawErrorBack(back);
  if (codeOnBack()) return drawCodeBack(back);
  back.push(text("b0", "back", "Today  " + day.H + " human  " + day.B + " bot" +
    (vsYesterday() ? "  " + signedPct(vsYesterday().change) : ""), { font: "small", width: 128 }));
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
  front.push(v ? kindPanel(v) : panel(skin().panel));
  front.push(xpm("rew", "front", 0, 5, REWIND, { "#": litAccent() }));
  if (!v) {
    front.push(scrollingText("line", "no visits yet today", col("dim"), 9, 63));
    back.push(text("b0", "back", "No visits yet today", { font: "normal", width: 128 }));
    return;
  }
  front.push(scrollingText("line", hhmm(v.ms) + " " + visitLine(v), onPanel(kindColor(v)), 9, 63));
  drawBackDetails(back, v, (state.browse.i + 1) + " of " + state.day.history.length + "  " + hhmm(v.ms) + "  " + kindWord(v));
}

// One visit in full across the whole front.
function drawVisit(front, back) {
  var v = browseItem();
  if (!v) return drawBrowse(front, back);
  var full = hhmm(v.ms) + "  " + place(v) + "  " + v.paths.join(" > ") + (v.isp ? "  " + v.isp : "") + "  " + kindWord(v);
  front.push(kindPanel(v));
  front.push(scrollingText("detail", full, onPanel(kindColor(v)), 0, 72));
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

// Today by hour: a 2-pixel bar an hour, bots below and humans on top, as tall as the busiest hour. Hours still to come
// are a dim line.
function chartOn() { return !!(state.mode === "stats" && state.stats && state.stats.chart && state.day && state.day.hours); }

// In the chart's top right corner: a zig-zag line climbing to an arrowhead when today is ahead of yesterday at this time,
// the same upside down in red when it's behind. Nothing when level or not known.
var ZIGZAG = [
  "..........#####",
  "...........####",
  "....#.......###",
  "...###.....####",
  "..##.##...##..#",
  ".##...##.##....",
  "##.....###.....",
  "#.......#......",
];
var ZIGZAG_X = 57;
function zigzag() {
  var t = vsYesterday();
  if (!t || !t.change) return null;
  return t.change > 0 ? { rows: ZIGZAG, color: "#2BE38A" } : { rows: ZIGZAG.slice().reverse(), color: "#FF4455" };
}
// Rows free for a bar in this screen column, keeping one clear below the arrow.
function roomUnder(arrow, x) {
  for (var r = arrow ? arrow.rows.length - 1 : -1; r >= 0; r--) {
    if (arrow.rows[r].charAt(x - ZIGZAG_X) === "#") return 16 - r - 2;
  }
  return 16;
}

function drawChart(front, back) {
  var day = state.day, H = 16, arrow = zigzag();
  var last = Math.min(23, Math.floor((day.countedTo - 1 - day.start) / 3600000));
  var max = 0, top = 0;
  day.hours.forEach(function (h, i) { if (h.H + h.B > max) { max = h.H + h.B; top = i; } });
  max = Math.max(1, max);
  // Busy evening hours would run into the arrow: then every bar gets shorter, so they still compare.
  var tallest = H;
  day.hours.forEach(function (h, i) {
    var room = Math.min(roomUnder(arrow, i * 3), roomUnder(arrow, i * 3 + 1));
    while (tallest > 1 && Math.round(((h.H + h.B) / max) * tallest) > room) tallest--;
  });
  var rows = [];
  for (var y = 0; y < H; y++) {
    var up = H - 1 - y; // rows from the bottom
    var row = "";
    for (var i = 0; i < 24; i++) {
      var h = day.hours[i], n = h.H + h.B;
      var tall = n ? Math.max(1, Math.round((n / max) * tallest)) : 0;
      // Any humans at all get at least one row, or a busy bot hour would hide them.
      var hum = h.H ? Math.max(1, Math.min(tall, Math.round((h.H / n) * tall))) : 0;
      if (hum && h.B && tall < 2) tall = 2;
      var ch = up < tall - hum ? "+" : up < tall ? "#" : up === 0 ? (i > last ? "-" : "=") : ".";
      row += (i ? "." : "") + ch + ch;
    }
    rows.push(row);
  }
  front.push(panel(skin().panel));
  front.push(xpm("chart", "front", 0, 0, rows, { "#": lit(skin().human), "+": lit(skin().bot), "-": mix(skin().panel[0], "#FFFFFF", 0.15),
    "=": hex6(skin().dim) }));
  front.push(arrow ? xpm("zigzag", "front", ZIGZAG_X, 0, arrow.rows, { "#": lit(arrow.color) })
    : xpm("zigzag", "front", 0, 0, ["."], { "#": "#000000" }));
  var was = vsYesterday();
  var all = day.yest ? sumHours(day.yest) : null;
  var lines = [
    "Today       " + day.H + " human  " + day.B + " bot",
    was ? "Yest by now " + was.H + " human  " + was.B + " bot" : "No visits by now yesterday",
    was ? "Change      " + signedPct(was.change) : " ",
    all ? "Yest total  " + all.H + " human  " + all.B + " bot" : " ",
    day.n ? "Busiest     " + pad2(top) + ":00, " + max + " visits" : " ",
    bestDay() ? "Best day    " + bestDay() + " visits" : " ",
  ];
  back.push(text("c0", "back", "Today by hour", { font: "normal", width: 128 }));
  for (var r = 0; r < lines.length; r++) back.push(text("c" + (r + 1), "back", lines[r], { y: 16 + r * 10, font: "small", width: 128 }));
}

// A milestone: confetti bursting up behind the number, then the words.
// The bar takes a few tenths of a second to draw a frame, so the frame
// shown follows the clock and slow ones are skipped.
var PARTY_FRAMES = 44, PARTY_MS = 140;
function drawParty(front, back) {
  var p = state.party, t = p.f % 22;
  var grid = [];
  for (var y = 0; y < 16; y++) { grid.push([]); for (var x = 0; x < 72; x++) grid[y].push("."); }
  for (var i = 0; i < 40; i++) {
    // Scattered, but the same every time: each piece has its own sideways and upward speed.
    var rx = (Math.sin(i * 12.9898) * 43758.5453) % 1, ry = Math.abs((Math.sin(i * 78.233) * 24634.6345) % 1);
    var px = Math.round(36 + rx * 3.4 * t);
    var py = Math.round(15 - (1.2 + ry * 1.5) * t + 0.11 * t * t);
    if (px >= 0 && px < 72 && py >= 0 && py < 16) grid[py][px] = "abcd".charAt(i % 4);
  }
  front.push(panel(skin().panel));
  front.push(xpm("fx", "front", 0, 0, grid.map(function (r) { return r.join(""); }),
    { a: skin().human, b: skin().bot, c: skin().accent, d: "#FFE45C" }));
  var words = p.f >= PARTY_FRAMES / 2;
  front.push(words ? xpm("pnum", "front", 0, 0, ["."], { "#": "#000000" }) : bigText("pnum", p.title, skin().totalGrad, 36, 1, "center"));
  front.push(text("pline", "front", words ? p.line : " ", { x: 36, y: 1, font: "large", align: "top_mid", color: "#FFFFFFFF" }));
  back.push(text("p0", "back", p.line, { font: "normal", width: 128 }));
  back.push(text("p1", "back", state.day.H + " human  " + state.day.B + " bot today", { y: 20, font: "small", width: 128 }));
}
async function runParty() {
  var t0 = Date.now(), f = 0;
  while (f < PARTY_FRAMES && !turned && !state.stopped && state.mode === "live") {
    state.party.f = f;
    await draw();
    await nap(30);
    f = Math.floor((Date.now() - t0) / PARTY_MS);
  }
  state.party = null;
}

function drawStats(front, back) {
  if (chartOn()) return drawChart(front, back);
  front.push(panel(skin().panel));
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
  front.push(xpm("ih", "front", 0, 0, on ? ICON_HUMAN : none, { "#": lit(skin().human) }));
  front.push(on ? smallText("h", shortCount(p.H), col("human"), iw + 2, 0) : xpm("h", "front", 0, 0, none, { "#": "#000000" }));
  front.push(on ? smallText("hp", pct(p.H, t), col("human"), 72, 0, "right") : xpm("hp", "front", 0, 0, none, { "#": "#000000" }));
  front.push(xpm("ib", "front", 0, 9, on ? ICON_BOT : none, { "#": lit(skin().bot) }));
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
  var front, back, key;
  // Some screens end on a timer (the loader, a countdown). If that happens while the screen is being built, build it
  // again, so the elements always belong to the layout they are filed under.
  do {
    key = layoutKey();
    front = [];
    back = [];
    if (state.mode === "browse") drawBrowse(front, back);
    else if (state.mode === "visit") drawVisit(front, back);
    else if (state.mode === "stats") drawStats(front, back);
    else if (loading()) drawLoader(front, back);
    else if (state.setup) drawSetup(front, back);
    else if (state.party) drawParty(front, back);
    else drawLive(front, back);
  } while (key !== layoutKey());
  try {
    // Elements stay on screen until replaced, so clear when the layout changes. (Screens that follow each other
    // quickly, like the summary's cards, keep one layout and the same element ids, so they swap without a blank.)
    // The bar shows its own "Loading..." as soon as an app has nothing on a display, so the background stays and only
    // what was drawn on it goes.
    if (lastLayout !== key) {
      var gone = Object.keys(onScreen);
      if (!lastLayout) await bar("DELETE", "display/draw?application_name=" + APP_ID);
      else if (gone.length) await bar("DELETE", "display/draw", { application_name: APP_ID, element_ids: gone });
      onScreen = {};
      lastLayout = key;
      lastPayload = "";
    }
    // Sending the same elements again would restart any scrolling text, so only send what changed.
    if (!front.some(function (e) { return e.id === "bg"; })) front.unshift(panel(skin().panel));
    back.unshift({ id: "bgb", type: "rectangle", display: "back", x: 0, y: 0, width: 1, height: 1,
      fill: "solid", fill_colors: ["#000000FF"], border_width: 0 });
    var els = front.concat(back);
    var payload = JSON.stringify(els);
    if (payload !== lastPayload) {
      noteOnScreen(els);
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
      var ok = state.mode === "live" && !loading() && !state.setup && !state.party && !inCard() && !state.error && state.day && state.day.ready &&
        lastLayout === layoutKey();
      var els = [];
      if (ok) liveFront(els, state.day);
      if (ok) noteOnScreen(els);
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
    else { state.mode = "stats"; state.stats = { at: 0, chart: true }; state.browse = null; }
    poke();
  } else if (short && ev.key === "back") {
    if (state.mode === "visit") state.mode = "browse";
    else if (state.mode !== "live") goLive();
    else { state.stopped = true; setTimeout(unlisten, 10); }
    poke();
  }
});

// ---------- main loop ----------

function sameSite(a, b) {
  return a.demo === b.demo && a.apiKey === b.apiKey && a.pixelKey === b.pixelKey && a.createName === b.createName;
}

function sameSettings(a, b) {
  return a.demo === b.demo && a.apiKey === b.apiKey && a.pixelKey === b.pixelKey && a.createName === b.createName && a.minutes === b.minutes &&
    a.showBots === b.showBots && a.excludeIps.join(",") === b.excludeIps.join(",");
}

async function main() {
  var nextQuery = 0;
  var lastSettingsAt = 0;
  var hoursAt = 0; // when the visits by hour may be read (again)
  try { state.bootSkin = (await loadSettings()).skin; } catch (e) { log("settings", e); } // the loader in the right colours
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
          // What counts changed: read the day again, keeping the last numbers up meanwhile unless they are another site's.
          if (!sameSite(prev, state.settings)) state.day = null;
          else if (state.day) state.day.stale = true;
          state.visitors = [];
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
      } else if (state.day && state.day.ready && !state.day.hours && state.mode === "live" && now >= hoursAt) {
        // Once a day, right after the first refresh, so the chart is ready when Start is pressed. The app works without
        // it, so a failure only means trying later.
        startBlink();
        try { await loadHours(); } catch (e) { log("hours", e); hoursAt = Date.now() + 10 * 60000; }
        await stopBlink();
      }
    } catch (e) {
      log("loop", e);
    }
    turned = false;
    if (state.party) await runParty();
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
      await nap(chartOn() ? 8000 : !cur ? 3000 : state.stats.numbers ? 5000 : Math.max(2500, readMs(cur.label, 72) - 1500));
      if (chartOn() && !turned) state.stats.chart = false;
      else if (state.mode === "stats" && !turned && pages.length) {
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
      await nap(Math.max(ROTATE_MS, readMs(visitLine(cur), 72 - cardTextX(cur))));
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
