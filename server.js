const express = require("express");
const path = require("path");
const fs = require("fs");
const sqlite3 = require("sqlite3").verbose();

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
const DB_PATH = path.join(DATA_DIR, "nedaccess_funeral.sqlite");

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

app.use(express.json({ limit: "15mb" }));
app.use(express.static(__dirname));

const db = new sqlite3.Database(DB_PATH);

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS funeral_submissions (
      id TEXT PRIMARY KEY,
      product_key TEXT NOT NULL,
      workflow_state TEXT NOT NULL,
      payload TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
});

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) reject(err);
      else resolve({ changes: this.changes, lastID: this.lastID });
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, database: "nedaccess_funeral.sqlite" });
});

app.post("/api/submissions", async (req, res) => {
  try {
    const body = req.body || {};
    const id = body.id;
    if (!id) return res.status(400).json({ error: "Missing id" });

    const now = new Date().toISOString();
    const payload = JSON.stringify(body);
    const productKey = body.productKey || "funeral_cover_tcs";
    const workflowState = body.state || "SUBMITTED";

    await run(
      `INSERT INTO funeral_submissions (id, product_key, workflow_state, payload, synced_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         product_key = excluded.product_key,
         workflow_state = excluded.workflow_state,
         payload = excluded.payload,
         synced_at = excluded.synced_at,
         updated_at = excluded.updated_at`,
      [id, productKey, workflowState, payload, now, body.createdAt || now, body.updatedAt || now]
    );

    res.json({ ok: true, id, syncedAt: now });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Save failed" });
  }
});

app.get("/api/submissions", async (_req, res) => {
  try {
    const rows = await all(
      `SELECT id, product_key, workflow_state, payload, synced_at, created_at, updated_at
       FROM funeral_submissions ORDER BY updated_at DESC LIMIT 200`
    );
    const items = rows.map((row) => {
      let payload = {};
      try {
        payload = JSON.parse(row.payload);
      } catch (_) {}
      const data = payload.data || {};
      const setup = data.setup_plan || {};
      const review = data.review_quote || {};
      const payment = data.payment || {};
      const dependants = data.dependants?.items || [];
      return {
        id: row.id,
        product_key: row.product_key,
        workflow_state: row.workflow_state,
        synced_at: row.synced_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
        summary: {
          cover_plan: setup.cover_plan || null,
          self_cover_amount: setup.self_cover_amount ?? review.self_cover_amount_view ?? null,
          total_premium: review.total_premium ?? null,
          dependants_count: dependants.length,
          account_holder: payment.account_holder || null,
          bank: payment.bank || null,
          accept_tcs: review.accept_tcs === true,
        },
      };
    });
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/submissions/stats", async (_req, res) => {
  try {
    const rows = await all(
      `SELECT workflow_state, COUNT(*) AS count FROM funeral_submissions GROUP BY workflow_state`
    );
    const total = rows.reduce((sum, r) => sum + r.count, 0);
    res.json({ total, by_state: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/submissions/:id", async (req, res) => {
  try {
    const rows = await all(`SELECT * FROM funeral_submissions WHERE id = ?`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    const row = rows[0];
    res.json({ ...row, payload: JSON.parse(row.payload) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`NedAccess Funeral server running at http://localhost:${PORT}`);
  console.log(`SQLite database: ${DB_PATH}`);
});
