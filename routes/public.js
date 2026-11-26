const express = require("express");
const { all, get, run } = require("../db");
const { detectPlatform, parseCode, parseSize, ALLOWED_PLATFORMS } = require("../lib/netdisk");

const router = express.Router();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* GET /api/links —— 顾客端链接库，支持筛选 */
router.get("/links", wrap(async (req, res) => {
  const { q = "", platform = "", type = "", size = "" } = req.query;
  const where = [];
  const args = [];

  if (platform && platform !== "全部") {
    where.push("platform = ?");
    args.push(platform);
  }
  if (type && type !== "全部") {
    where.push("file_type = ?");
    args.push(type);
  }
  if (size && size !== "全部") {
    where.push("file_size = ?");
    args.push(size);
  }

  let rows = await all(
    `SELECT * FROM netdisk_links
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY created_at DESC, id DESC LIMIT 2000`,
    ...args
  );

  const kw = String(q).trim().toLowerCase();
  if (kw) {
    const fields = ["title", "url", "platform", "category", "tags", "note", "code", "file_type", "file_size"];
    rows = rows.filter((r) => fields.some((f) => String(r[f] || "").toLowerCase().includes(kw)));
  }

  res.json({ data: rows, total: rows.length });
}));

/* GET /api/options —— 筛选项配置 */
router.get("/options", wrap(async (req, res) => {
  const rows = await all("SELECT kind, label FROM filter_options ORDER BY sort_order ASC, id ASC");
  res.json({
    types: rows.filter((r) => r.kind === "type").map((r) => r.label),
    sizes: rows.filter((r) => r.kind === "size").map((r) => r.label)
  });
}));

/* POST /api/submissions —— 顾客投稿 */
router.post("/submissions", wrap(async (req, res) => {
  const body = req.body || {};
  const customerId = String(body.customer_id || "").trim();
  if (!customerId) return res.status(400).json({ error: "缺少客户标识" });

  const url = String(body.url || "").trim();
  if (!url) return res.status(400).json({ error: "链接为必填项" });
  if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: "链接格式不正确" });

  const platform = String(body.platform || "").trim() || detectPlatform(url);
  if (!ALLOWED_PLATFORMS.includes(platform)) {
    return res.status(400).json({ error: "只收夸克、UC、迅雷三家" });
  }

  let size = String(body.file_size || "").trim();
  if (!size) size = parseSize(`${body.title || ""} ${url} ${body.note || ""}`);
  if (!size) return res.status(400).json({ error: "请选择文件大小" });

  if (await get("SELECT id FROM netdisk_links WHERE url = ?", url)) {
    return res.status(409).json({ error: "这个链接已经在库里了" });
  }
  if (await get("SELECT id FROM submissions WHERE url = ? AND status = 'pending'", url)) {
    return res.status(409).json({ error: "这个链接已在审核队列中" });
  }

  let title = String(body.title || "").trim();
  if (!title) {
    const id = (url.match(/[a-zA-Z0-9]{8,}/g) || []).pop() || Date.now().toString(36);
    title = "待补充 " + id.slice(0, 8);
  }

  const info = await run(
    `INSERT INTO submissions
       (title, url, platform, code, file_type, file_size, category, tags, note, status, customer_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    title,
    url,
    platform,
    String(body.code || "").trim() || parseCode(url),
    String(body.file_type || "").trim(),
    size,
    String(body.category || "").trim() || "未分类",
    String(body.tags || "").trim(),
    String(body.note || "").trim(),
    customerId
  );

  res.status(201).json({ data: { id: info.lastInsertRowid, status: "pending" } });
}));

/* GET /api/submissions?customer_id= —— 我的投稿 */
router.get("/submissions", wrap(async (req, res) => {
  const customerId = String(req.query.customer_id || "").trim();
  if (!customerId) return res.status(400).json({ error: "缺少客户标识" });
  const rows = await all(
    `SELECT * FROM submissions WHERE customer_id = ?
     ORDER BY created_at DESC, id DESC LIMIT 200`,
    customerId
  );
  res.json({ data: rows });
}));

/* POST /api/search-logs —— 搜索埋点 */
router.post("/search-logs", wrap(async (req, res) => {
  const keyword = String((req.body || {}).keyword || "").trim();
  if (!keyword) return res.status(204).end();
  await run(
    "INSERT INTO search_logs (keyword, customer_id) VALUES (?, ?)",
    keyword.slice(0, 100),
    String((req.body || {}).customer_id || "").slice(0, 100)
  );
  res.status(201).json({ ok: true });
}));

module.exports = router;
