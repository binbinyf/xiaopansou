const express = require("express");
const crypto = require("node:crypto");
const { all, get, run, batch } = require("../db");
const { ALLOWED_PLATFORMS, detectPlatform, parseCode } = require("../lib/netdisk");

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const SESSION_COOKIE = "xp_admin";
const SESSION_TTL_MS = 1000 * 60 * 60 * 8;

/**
 * 无状态会话：Serverless 环境无法保证请求落在同一实例，
 * 因此把用户名与过期时间用 HMAC 签名后放进 Cookie 自校验。
 */
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
if (!process.env.SESSION_SECRET) {
  console.warn("[warn] 未设置 SESSION_SECRET，每次冷启动会使已登录会话失效");
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  return `${body}.${mac}`;
}

function verify(token) {
  if (typeof token !== "string") return null;
  const idx = token.lastIndexOf(".");
  if (idx < 0) return null;
  const body = token.slice(0, idx);
  const mac = token.slice(idx + 1);
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return test.length === expected.length && crypto.timingSafeEqual(test, expected);
}

function requireAuth(req, res, next) {
  const payload = verify(req.cookies?.[SESSION_COOKIE]);
  if (!payload) return res.status(401).json({ error: "未登录或登录已过期" });
  req.admin = payload;
  next();
}

function setSessionCookie(res, username) {
  const token = sign({ username, exp: Date.now() + SESSION_TTL_MS });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_MS
  });
}

/* POST /api/admin/login */
router.post("/login", wrap(async (req, res) => {
  const { username = "", password = "" } = req.body || {};
  const admin = await get("SELECT * FROM admins WHERE username = ?", String(username).trim());
  if (!admin || !verifyPassword(String(password), admin.password_hash)) {
    return res.status(401).json({ error: "用户名或密码错误" });
  }
  setSessionCookie(res, admin.username);
  res.json({ data: { username: admin.username } });
}));

/* POST /api/admin/logout */
router.post("/logout", (req, res) => {
  res.clearCookie(SESSION_COOKIE);
  res.json({ ok: true });
});

/* GET /api/admin/me */
router.get("/me", requireAuth, (req, res) => {
  res.json({ data: { username: req.admin.username } });
});

/* POST /api/admin/password —— 修改密码 */
router.post("/password", requireAuth, wrap(async (req, res) => {
  const { old_password = "", new_password = "" } = req.body || {};
  if (String(new_password).length < 6) {
    return res.status(400).json({ error: "新密码至少 6 位" });
  }
  const admin = await get("SELECT * FROM admins WHERE username = ?", req.admin.username);
  if (!admin || !verifyPassword(String(old_password), admin.password_hash)) {
    return res.status(401).json({ error: "原密码不正确" });
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(new_password), salt, 64).toString("hex");
  await run("UPDATE admins SET password_hash = ? WHERE id = ?", `${salt}:${hash}`, admin.id);
  res.clearCookie(SESSION_COOKIE);
  res.json({ ok: true });
}));

/* ---------------- 链接管理 ---------------- */
router.get("/links", requireAuth, wrap(async (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  let rows = await all("SELECT * FROM netdisk_links ORDER BY created_at DESC, id DESC");
  if (q) {
    rows = rows.filter((r) =>
      [r.title, r.url, r.platform, r.category, r.tags, r.note, r.code]
        .some((v) => String(v || "").toLowerCase().includes(q))
    );
  }
  res.json({ data: rows, total: rows.length });
}));

function normalizeLink(body) {
  const url = String(body.url || "").trim();
  if (!url) return { error: "链接为必填项" };
  const platform = String(body.platform || "").trim() || detectPlatform(url);
  if (!ALLOWED_PLATFORMS.includes(platform)) return { error: "平台必须是夸克 / UC / 迅雷" };
  return {
    row: {
      title: String(body.title || "").trim() || "未命名资源",
      url,
      platform,
      code: String(body.code || "").trim() || parseCode(url),
      file_type: String(body.file_type || "").trim(),
      file_size: String(body.file_size || "").trim(),
      category: String(body.category || "").trim(),
      tags: String(body.tags || "").trim(),
      note: String(body.note || "").trim()
    }
  };
}

router.post("/links", requireAuth, wrap(async (req, res) => {
  const { error, row } = normalizeLink(req.body || {});
  if (error) return res.status(400).json({ error });
  if (await get("SELECT id FROM netdisk_links WHERE url = ?", row.url)) {
    return res.status(409).json({ error: "该链接已存在" });
  }
  const info = await run(
    `INSERT INTO netdisk_links (title, url, platform, code, file_type, file_size, category, tags, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    row.title, row.url, row.platform, row.code, row.file_type, row.file_size, row.category, row.tags, row.note
  );
  res.status(201).json({ data: { id: info.lastInsertRowid } });
}));

router.put("/links/:id", requireAuth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!(await get("SELECT id FROM netdisk_links WHERE id = ?", id))) {
    return res.status(404).json({ error: "链接不存在" });
  }
  const { error, row } = normalizeLink(req.body || {});
  if (error) return res.status(400).json({ error });
  if (await get("SELECT id FROM netdisk_links WHERE url = ? AND id <> ?", row.url, id)) {
    return res.status(409).json({ error: "该链接已被其他记录占用" });
  }
  await run(
    `UPDATE netdisk_links SET title=?, url=?, platform=?, code=?, file_type=?, file_size=?,
       category=?, tags=?, note=?, updated_at=datetime('now') WHERE id=?`,
    row.title, row.url, row.platform, row.code, row.file_type, row.file_size, row.category, row.tags, row.note, id
  );
  res.json({ data: { id } });
}));

router.delete("/links/:id", requireAuth, wrap(async (req, res) => {
  const info = await run("DELETE FROM netdisk_links WHERE id = ?", Number(req.params.id));
  if (!info.changes) return res.status(404).json({ error: "链接不存在" });
  res.json({ ok: true });
}));

/* 批量导入：每行「链接」或「名称,链接,提取码」 */
router.post("/links/import", requireAuth, wrap(async (req, res) => {
  const text = String((req.body || {}).text || "");
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const existing = new Set((await all("SELECT url FROM netdisk_links")).map((r) => r.url));

  const stmts = [];
  const skipped = [];

  for (const line of lines) {
    const parts = line.split(/[,，\t]/).map((p) => p.trim());
    const urlIdx = parts.findIndex((p) => /^https?:\/\//i.test(p));
    if (urlIdx < 0) { skipped.push({ line, reason: "未找到链接" }); continue; }

    const url = parts[urlIdx];
    const title = parts.slice(0, urlIdx).join(" ") || "未命名资源";
    const code = parts.slice(urlIdx + 1).find((p) => /^[a-zA-Z0-9]{4,6}$/.test(p)) || "";

    const platform = detectPlatform(url);
    if (!ALLOWED_PLATFORMS.includes(platform)) { skipped.push({ line, reason: "平台不支持" }); continue; }
    if (existing.has(url)) { skipped.push({ line, reason: "链接已存在" }); continue; }

    existing.add(url);
    stmts.push({
      sql: `INSERT INTO netdisk_links (title, url, platform, code, file_type, file_size, category, tags, note)
            VALUES (?, ?, ?, ?, '', '', '', '', '')`,
      args: [title, url, platform, code || parseCode(url)]
    });
  }

  if (stmts.length) await batch(stmts);
  res.json({ data: { added: stmts.length, skipped } });
}));

/* ---------------- 投稿审核 ---------------- */
router.get("/submissions", requireAuth, wrap(async (req, res) => {
  const status = String(req.query.status || "").trim();
  const rows = status
    ? await all("SELECT * FROM submissions WHERE status = ? ORDER BY created_at DESC, id DESC", status)
    : await all("SELECT * FROM submissions ORDER BY created_at DESC, id DESC");
  res.json({ data: rows, total: rows.length });
}));

router.post("/submissions/:id/review", requireAuth, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { action = "", reason = "" } = req.body || {};
  const sub = await get("SELECT * FROM submissions WHERE id = ?", id);
  if (!sub) return res.status(404).json({ error: "投稿不存在" });
  if (sub.status !== "pending") return res.status(409).json({ error: "该投稿已处理" });

  if (action === "approve") {
    if (await get("SELECT id FROM netdisk_links WHERE url = ?", sub.url)) {
      return res.status(409).json({ error: "链接库中已存在相同链接" });
    }
    await batch([
      {
        sql: `INSERT INTO netdisk_links (title, url, platform, code, file_type, file_size, category, tags, note)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [sub.title, sub.url, sub.platform, sub.code, sub.file_type, sub.file_size, sub.category, sub.tags, sub.note]
      },
      { sql: "UPDATE submissions SET status='approved' WHERE id=?", args: [id] }
    ]);
    return res.json({ data: { id, status: "approved" } });
  }

  if (action === "reject") {
    await run("UPDATE submissions SET status='rejected', reject_reason=? WHERE id=?", String(reason || "").trim(), id);
    return res.json({ data: { id, status: "rejected" } });
  }

  res.status(400).json({ error: "action 必须是 approve 或 reject" });
}));

router.delete("/submissions/:id", requireAuth, wrap(async (req, res) => {
  const info = await run("DELETE FROM submissions WHERE id = ?", Number(req.params.id));
  if (!info.changes) return res.status(404).json({ error: "投稿不存在" });
  res.json({ ok: true });
}));

/* ---------------- 数据看板 ---------------- */
router.get("/stats", requireAuth, wrap(async (req, res) => {
  const one = async (sql, ...p) => (await get(sql, ...p)).c;

  const [total, pending, approved, rejected, searches] = await Promise.all([
    one("SELECT COUNT(*) c FROM netdisk_links"),
    one("SELECT COUNT(*) c FROM submissions WHERE status='pending'"),
    one("SELECT COUNT(*) c FROM submissions WHERE status='approved'"),
    one("SELECT COUNT(*) c FROM submissions WHERE status='rejected'"),
    one("SELECT COUNT(*) c FROM search_logs")
  ]);

  const byPlatform = await all("SELECT platform, COUNT(*) c FROM netdisk_links GROUP BY platform ORDER BY c DESC");
  const hotKeywords = await all(
    `SELECT keyword, COUNT(*) c FROM search_logs
     GROUP BY keyword ORDER BY c DESC, MAX(created_at) DESC LIMIT 10`
  );
  const recent = await all(
    "SELECT id, title, platform, created_at FROM netdisk_links ORDER BY created_at DESC, id DESC LIMIT 8"
  );

  res.json({ data: { total, pending, approved, rejected, searches, byPlatform, hotKeywords, recent } });
}));

/* ---------------- 筛选项配置 ---------------- */
router.get("/options", requireAuth, wrap(async (req, res) => {
  res.json({ data: await all("SELECT * FROM filter_options ORDER BY kind, sort_order, id") });
}));

router.post("/options", requireAuth, wrap(async (req, res) => {
  const kind = String((req.body || {}).kind || "").trim();
  const label = String((req.body || {}).label || "").trim();
  if (!["type", "size"].includes(kind)) return res.status(400).json({ error: "kind 必须是 type 或 size" });
  if (!label) return res.status(400).json({ error: "标签不能为空" });
  if (await get("SELECT id FROM filter_options WHERE kind=? AND label=?", kind, label)) {
    return res.status(409).json({ error: "该标签已存在" });
  }
  const maxRow = await get("SELECT COALESCE(MAX(sort_order),-1) m FROM filter_options WHERE kind=?", kind);
  const info = await run(
    "INSERT INTO filter_options (kind, label, sort_order) VALUES (?, ?, ?)",
    kind, label, maxRow.m + 1
  );
  res.status(201).json({ data: { id: info.lastInsertRowid } });
}));

router.delete("/options/:id", requireAuth, wrap(async (req, res) => {
  const info = await run("DELETE FROM filter_options WHERE id = ?", Number(req.params.id));
  if (!info.changes) return res.status(404).json({ error: "选项不存在" });
  res.json({ ok: true });
}));

module.exports = router;
