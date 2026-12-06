// Calls one Anosys MCP tool and prints the reply. Handy for trying queries before they go into the app.
// The key is read from ~/.config/anosys-apps/busy-bar/mcp-key.
// usage: node tools/mcp.mjs <tool> '<json args>'
import { readFileSync } from "node:fs";
import os from "node:os";
const key = readFileSync(os.homedir() + "/.config/anosys-apps/busy-bar/mcp-key", "utf8").trim();
const [tool, args = "{}"] = process.argv.slice(2);
const res = await fetch("https://console.anosys.ai/mcp", {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "x-api-key": key },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: JSON.parse(args) } }),
});
const text = await res.text();
const m = text.match(/^data: (.*)$/m);
let out = text;
try {
  const j = JSON.parse(m ? m[1] : text);
  out = j.result ? j.result.content.map((c) => c.text).join("\n") : JSON.stringify(j.error || j);
} catch {}
console.log(`HTTP ${res.status}\n${out}`);
