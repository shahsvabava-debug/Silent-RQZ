const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const KEYS_URL =
  process.env.KEYS_URL ||
  "https://raw.githubusercontent.com/shahsvabava-debug/hossam-Hm511/refs/heads/main/hoosam-king";
const BIND_FILE = path.join(__dirname, "bound_keys.json");

function loadBindings() {
  try {
    if (fs.existsSync(BIND_FILE)) {
      return JSON.parse(fs.readFileSync(BIND_FILE, "utf8"));
    }
  } catch {}
  return {};
}

function saveBindings(data) {
  fs.writeFileSync(BIND_FILE, JSON.stringify(data, null, 2));
}

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === "GET" && reqUrl.pathname === "/") {
    return sendJson(res, 200, { ok: true, service: "Hossam Render Key API" });
  }

  if (req.method === "GET" && reqUrl.pathname === "/keys") {
    try {
      const r = await fetch(KEYS_URL, { cache: "no-store" });
      const text = r.ok ? await r.text() : "";
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end(text);
    } catch {
      return sendJson(res, 500, { ok: false, reason: "Fetch Failed" });
    }
  }

  if (req.method === "GET" && reqUrl.pathname === "/servers") {
    const placeId = reqUrl.searchParams.get("placeId") || "";
    if (!placeId) return sendJson(res, 200, { data: [] });
    try {
      const r = await fetch(
        `https://games.roblox.com/v1/games/${placeId}/servers/Public?sortOrder=Desc&limit=100`
      );
      const json = r.ok ? await r.json() : { data: [] };
      return sendJson(res, 200, { data: Array.isArray(json.data) ? json.data : [] });
    } catch {
      return sendJson(res, 200, { data: [] });
    }
  }

  if (req.method === "POST" && reqUrl.pathname === "/verify") {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", async () => {
      let body;
      try {
        body = JSON.parse(raw || "{}");
      } catch {
        return sendJson(res, 400, { valid: false, reason: "Wrong Key" });
      }

      const key = String(body.key || "").trim().toUpperCase();
      const userId = String(body.userId || "").trim();
      if (!key || !userId) {
        return sendJson(res, 200, { valid: false, reason: "Wrong Key" });
      }

      let text = "";
      try {
        const ghRes = await fetch(KEYS_URL, { cache: "no-store" });
        text = ghRes.ok ? await ghRes.text() : "";
      } catch {
        return sendJson(res, 500, { valid: false, reason: "Worker Error" });
      }

      const allowed = new Set(
        text
          .split(/\r?\n/)
          .map((l) => l.trim().toUpperCase())
          .filter((l) => l && !l.startsWith("#"))
          .map((l) => l.split(":")[0].trim())
      );

      if (!allowed.has(key)) {
        return sendJson(res, 200, { valid: false, reason: "Wrong Key" });
      }

      const bindings = loadBindings();
      if (!bindings[key]) {
        bindings[key] = userId;
        saveBindings(bindings);
        return sendJson(res, 200, { valid: true, reason: "Key Bound" });
      }

      if (String(bindings[key]) === userId) {
        return sendJson(res, 200, { valid: true, reason: "Key Accepted" });
      }

      return sendJson(res, 200, { valid: false, reason: "Account Mismatch" });
    });
    return;
  }

  return sendJson(res, 404, { valid: false, reason: "Not Found" });
});

server.listen(PORT, () => {
  console.log(`Hossam Render Key API running on ${PORT}`);
});
