const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, "licenses.json");

const DURATIONS = {
  PERM: null,
  "30D": 30 * 86400,
  "7D": 7 * 86400,
  "3D": 3 * 86400,
  "2D": 2 * 86400,
};

function loadDb() {
  if (!fs.existsSync(DB_FILE)) {
    const empty = { keys: {} };
    fs.writeFileSync(DB_FILE, JSON.stringify(empty, null, 2));
    return empty;
  }
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}

function saveDb(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

app.get("/", (req, res) => {
  res.json({ ok: true, service: "ZBN-HUB License API" });
});

app.get("/verify", (req, res) => {
  const key = String(req.query.key || "").trim();
  const userId = String(req.query.userId || "").trim();

  if (!key || !userId) {
    return res.json({ valid: false, reason: "Missing key or userId" });
  }

  const db = loadDb();
  const entry = db.keys && db.keys[key];

  if (!entry) {
    return res.json({ valid: false, reason: "Invalid Key" });
  }

  if (entry.usedBy && String(entry.usedBy) !== userId) {
    return res.json({ valid: false, reason: "Key already used by another user!" });
  }

  const now = Math.floor(Date.now() / 1000);

  if (!entry.usedBy) {
    entry.usedBy = userId;
    entry.activatedAt = now;
    saveDb(db);
  }

  const plan = String(entry.plan || "PERM").toUpperCase();
  const limit = DURATIONS[plan];

  if (!limit) {
    return res.json({ valid: true, planLabel: "Permanent" });
  }

  const expiresAt = Number(entry.activatedAt || now) + limit;
  const remaining = expiresAt - now;

  if (remaining <= 0) {
    return res.json({ valid: false, reason: "Key Expired" });
  }

  const days = Math.floor(remaining / 86400);
  const hours = Math.floor((remaining % 86400) / 3600);

  return res.json({
    valid: true,
    planLabel: `${plan} (${days}d ${hours}h left)`,
  });
});

app.listen(PORT, () => {
  console.log("Server running on port", PORT);
});
