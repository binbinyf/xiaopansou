const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { createClient } = require("@libsql/client");

const DB_URL = process.env.TURSO_DATABASE_URL || `file:${path.join(__dirname, "app.db")}`;
const DB_TOKEN = process.env.TURSO_AUTH_TOKEN || undefined;

if (DB_URL.startsWith("file:")) {
  const dir = path.dirname(DB_URL.slice(5));
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const client = createClient({ url: DB_URL, authToken: DB_TOKEN });

/** 统一把 libsql 的 bigint 主键转成 number，前端与 JSON 才能正常处理 */
const num = (v) => (typeof v === "bigint" ? Number(v) : v);

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS netdisk_links (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    title       TEXT    NOT NULL,
    url         TEXT    NOT NULL,
    platform    TEXT    NOT NULL,
    code        TEXT    DEFAULT '',
    file_type   TEXT    DEFAULT '',
    file_size   TEXT    DEFAULT '',
    category    TEXT    DEFAULT '',
    tags        TEXT    DEFAULT '',
    note        TEXT    DEFAULT '',
    views       INTEGER DEFAULT 0,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS submissions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    title         TEXT    NOT NULL,
    url           TEXT    NOT NULL,
    platform      TEXT    NOT NULL,
    code          TEXT    DEFAULT '',
    file_type     TEXT    DEFAULT '',
    file_size     TEXT    DEFAULT '',
    category      TEXT    DEFAULT '',
    tags          TEXT    DEFAULT '',
    note          TEXT    DEFAULT '',
    status        TEXT    NOT NULL DEFAULT 'pending',
    reject_reason TEXT    DEFAULT '',
    customer_id   TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS search_logs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    keyword     TEXT    NOT NULL,
    customer_id TEXT    DEFAULT '',
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS filter_options (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    kind       TEXT    NOT NULL,
    label      TEXT    NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS admins (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    password_hash TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_links_platform ON netdisk_links(platform);
  CREATE INDEX IF NOT EXISTS idx_links_created  ON netdisk_links(created_at);
  CREATE INDEX IF NOT EXISTS idx_sub_status     ON submissions(status);
  CREATE INDEX IF NOT EXISTS idx_sub_customer   ON submissions(customer_id);
  CREATE INDEX IF NOT EXISTS idx_log_keyword    ON search_logs(keyword);
`;

async function initSchema() {
  await client.executeMultiple(SCHEMA);
}

const DEFAULT_TYPES = ["文档资料", "视频", "音频", "图片", "软件", "压缩包", "其他"];
const DEFAULT_SIZES = ["100M以下", "100M-1G", "1G-5G", "5G-20G", "20G以上"];

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString("hex")}`;
}

/**
 * 幂等的首次初始化：建表 + 补默认管理员与筛选项。
 * Vercel 等 Serverless 环境没有「启动时执行」的时机，因此首次请求时惰性触发。
 *
 * 注意：此处必须直接用 client，不能调用下面的 get/run/batch ——
 * 那些封装会 await ready()，与本函数构成自我等待死锁。
 */
let readyPromise = null;

function ready() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await client.executeMultiple(SCHEMA);

      const adminRs = await client.execute("SELECT COUNT(*) AS c FROM admins");
      if (!adminRs.rows[0].c) {
        await client.execute({
          sql: "INSERT INTO admins (username, password_hash) VALUES (?, ?)",
          args: [
            process.env.ADMIN_USERNAME || "admin",
            hashPassword(process.env.ADMIN_PASSWORD || "admin123")
          ]
        });
      }

      const optRs = await client.execute("SELECT COUNT(*) AS c FROM filter_options");
      if (!optRs.rows[0].c) {
        await client.batch(
          [
            ...DEFAULT_TYPES.map((label, i) => ({
              sql: "INSERT INTO filter_options (kind, label, sort_order) VALUES ('type', ?, ?)",
              args: [label, i]
            })),
            ...DEFAULT_SIZES.map((label, i) => ({
              sql: "INSERT INTO filter_options (kind, label, sort_order) VALUES ('size', ?, ?)",
              args: [label, i]
            }))
          ],
          "write"
        );
      }
    })().catch((e) => {
      // 失败后清空缓存，下次请求可重试
      readyPromise = null;
      throw e;
    });
  }
  return readyPromise;
}

/* ---- 查询辅助：让路由层写法保持简洁 ---- */
async function all(sql, ...args) {
  await ready();
  const rs = await client.execute({ sql, args });
  return rs.rows;
}

async function get(sql, ...args) {
  await ready();
  const rs = await client.execute({ sql, args });
  return rs.rows[0] || null;
}

async function run(sql, ...args) {
  await ready();
  const rs = await client.execute({ sql, args });
  return { changes: num(rs.rowsAffected), lastInsertRowid: num(rs.lastInsertRowid) };
}

/** 原子事务：任一语句失败则整体回滚 */
async function batch(stmts) {
  await ready();
  const rs = await client.batch(
    stmts.map((s) => ({ sql: s.sql, args: s.args || [] })),
    "write"
  );
  return rs.map((r) => ({ changes: num(r.rowsAffected), lastInsertRowid: num(r.lastInsertRowid) }));
}

module.exports = { client, initSchema, ready, all, get, run, batch, hashPassword, DB_URL };
