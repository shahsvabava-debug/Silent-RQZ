const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const STATE_FILE = "/tmp/used_keys_state.json";

const DURATIONS = {
  PERM: null,
  "30D": 30 * 86400,
  "7D": 7 * 86400,
  "3D": 3 * 86400,
  "2D": 2 * 86400,
  "1D": 1 * 86400,
};

function findKeyFiles(dir, depth = 0, found = []) {
  if (depth > 2 || !fs.existsSync(dir)) return found;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name.startsWith(".git")) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findKeyFiles(fullPath, depth + 1, found);
    } else if (
      entry.name === "keys" ||
      entry.name === "keys.txt" ||
      entry.name.toLowerCase().includes("key")
    ) {
      found.push(fullPath);
    }
  }
  return found;
}

function detectPlanFromKeyName(keyName) {
  const up = keyName.toUpperCase();
  if (up.includes("-30D-") || up.endsWith("-30D")) return "30D";
  if (up.includes("-7D-") || up.endsWith("-7D")) return "7D";
  if (up.includes("-3D-") || up.endsWith("-3D")) return "3D";
  if (up.includes("-2D-") || up.endsWith("-2D")) return "2D";
  if (up.includes("-1D-") || up.endsWith("-1D")) return "1D";
  return "PERM";
}

function loadKeysMap() {
  const map = {};
  const files = findKeyFiles(__dirname);

  for (const filePath of files) {
    let raw = "";
    try {
      raw = fs.readFileSync(filePath, "utf8");
    } catch {
      continue;
    }

    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const clean = line.trim();
      if (!clean || clean.startsWith("#") || clean.startsWith("//")) continue;

      const parts = clean.split(":");
      const firstPart = String(parts[0] || "").trim();
      const explicitPlan = parts[1] ? String(parts[1]).trim().toUpperCase() : null;
      const modePart = parts[2] ? String(parts[2]).trim().toUpperCase() : "";

      const tokenMatch = firstPart.match(/[A-Za-z0-9_-]{6,}/);
      const keyToken = tokenMatch ? tokenMatch[0] : firstPart;

      if (keyToken && keyToken.length >= 6) {
        const plan =
          explicitPlan && DURATIONS.hasOwnProperty(explicitPlan)
            ? explicitPlan
            : detectPlanFromKeyName(keyToken);

        const isShared =
          modePart === "ALL" ||
          modePart === "PUBLIC" ||
          keyToken.toUpperCase().includes("-ALL-");

        map[keyToken] = {
          plan,
          shared: isShared,
          maxUsers: isShared ? 10000 : 1,
        };
      }
    }
  }

  return map;
}

function loadState() {
  if (!fs.existsSync(STATE_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {};
  }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

app.get("/", (req, res) => {
  const keysMap = loadKeysMap();
  res.json({
    ok: true,
    service: "ZBN-HUB License API",
    loadedKeysCount: Object.keys(keysMap).length,
  });
});

app.get("/verify", (req, res) => {
  const key = String(req.query.key || "").trim();
  const userId = String(req.query.userId || "").trim();

  if (!key || !userId) {
    return res.json({ valid: false, reason: "Missing key or userId" });
  }

  const keysMap = loadKeysMap();
  const keyCfg = keysMap[key];

  if (!keyCfg) {
    return res.json({ valid: false, reason: "Invalid Key" });
  }

  const state = loadState();
  let record = state[key];
  const now = Math.floor(Date.now() / 1000);

  if (!record) {
    record = {
      activatedAt: now,
      usedBy: keyCfg.shared ? null : userId,
      users: keyCfg.shared ? [userId] : [userId],
    };
    state[key] = record;
    saveState(state);
  } else {
    if (!record.activatedAt) {
      record.activatedAt = now;
    }
    if (!Array.isArray(record.users)) {
      record.users = record.usedBy ? [String(record.usedBy)] : [];
    }

    if (!keyCfg.shared) {
      if (record.usedBy && String(record.usedBy) !== userId) {
        return res.json({ valid: false, reason: "Key already used by another user!" });
      }
      if (!record.usedBy) {
        record.usedBy = userId;
      }
      if (!record.users.includes(userId)) {
        record.users.push(userId);
      }
      saveState(state);
    } else {
      if (!record.users.includes(userId)) {
        if (record.users.length >= keyCfg.maxUsers) {
          return res.json({ valid: false, reason: "Key max users reached (10000)" });
        }
        record.users.push(userId);
        saveState(state);
      }
    }
  }

  const plan = keyCfg.plan;
  const limit = DURATIONS[plan];

  if (!limit) {
    return res.json({
      valid: true,
      planLabel: keyCfg.shared ? `Permanent (ALL • ${record.users.length}/10000)` : "Permanent",
    });
  }

  const activatedAt = Number(record.activatedAt || now);
  const remaining = activatedAt + limit - now;

  if (remaining <= 0) {
    return res.json({ valid: false, reason: "Key Expired (1D)" });
  }

  const hours = Math.floor(remaining / 3600);
  const mins = Math.floor((remaining % 3600) / 60);

  return res.json({
    valid: true,
    planLabel: keyCfg.shared
      ? `1D ALL (${hours}h ${mins}m left • ${record.users.length}/10000)`
      : `${plan} (${hours}h ${mins}m left)`,
  });
});

app.listen(PORT, () => {
  console.log("Server running on port", PORT);
});
