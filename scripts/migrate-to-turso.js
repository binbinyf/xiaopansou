/**
 * 把本地 SQLite 数据迁移到 Turso。
 *
 * 用法：
 *   1. 先在 .env 或环境变量里配好 TURSO_DATABASE_URL 与 TURSO_AUTH_TOKEN
 *   2. node scripts/migrate-to-turso.js
 *
 * 特性：
 *   - 自动建表（幂等）
 *   - 逐表比对，已存在的记录跳过（按业务唯一键判断，不会重复写入）
 *   - 每 100 条一批，避免单次请求过大
 */
const path = require("node:path");
const { createClient } = require("@libsql/client");

const LOCAL_URL = `file:${path.join(__dirname, "..", "db", "app.db")}`;
const REMOTE_URL = process.env.TURSO_DATABASE_URL;
const REMOTE_TOKEN = process.env.TURSO_AUTH_TOKEN;

if (!REMOTE_URL) {
  console.error("请先设置 TURSO_DATABASE_URL（形如 libsql://xxx.turso.io）");
  process.exit(1);
}
if (REMOTE_URL.startsWith("libsql://") && !REMOTE_TOKEN) {
  console.error("连接 Turso 需要 TURSO_AUTH_TOKEN");
  process.exit(1);
}
if (REMOTE_URL.startsWith("file:")) {
  console.warn("[提示] 目标为本地文件，仅用于演练，不会写入 Turso\n");
}

const local = createClient({ url: LOCAL_URL });
const remote = createClient({ url: REMOTE_URL, authToken: REMOTE_TOKEN });

const CHUNK = 100;

async function tableExists(client, name) {
  const rs = await client.execute({
    sql: "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
    args: [name]
  });
  return rs.rows.length > 0;
}

async function copyTable(name, { columns, conflictKey }) {
  if (!(await tableExists(local, name))) {
    console.log(`[skip] ${name} 本地不存在`);
    return { copied: 0, skipped: 0 };
  }

  const src = (await local.execute(`SELECT * FROM ${name} ORDER BY id`)).rows;
  if (!src.length) {
    console.log(`[skip] ${name} 本地无数据`);
    return { copied: 0, skipped: 0 };
  }

  const existing = new Set(
    (await remote.execute(`SELECT ${conflictKey} AS k FROM ${name}`)).rows.map((r) => String(r.k))
  );

  const toInsert = src.filter((r) => !existing.has(String(r[conflictKey])));
  const skipped = src.length - toInsert.length;

  for (let i = 0; i < toInsert.length; i += CHUNK) {
    const slice = toInsert.slice(i, i + CHUNK);
    await remote.batch(
      slice.map((row) => ({
        sql: `INSERT INTO ${name} (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`,
        args: columns.map((c) => (row[c] === undefined ? null : row[c]))
      })),
      "write"
    );
  }

  console.log(`[ok] ${name}: 迁移 ${toInsert.length} 条，跳过 ${skipped} 条`);
  return { copied: toInsert.length, skipped };
}

(async () => {
  console.log(`源: ${LOCAL_URL}`);
  console.log(`目标: ${REMOTE_URL}\n`);

  // 1. 建表
  const { initSchema } = require("../db");
  // initSchema 用的是本地连接，这里对远端单独执行同一份 DDL
  const schema = require("node:fs").readFileSync(path.join(__dirname, "..", "db", "index.js"), "utf8");
  const m = schema.match(/const SCHEMA = `([\s\S]*?)`;/);
  if (!m) throw new Error("无法从 db/index.js 提取 SCHEMA");
  await remote.executeMultiple(m[1]);
  console.log("[ok] 远端建表完成\n");

  // 2. 逐表迁移（按业务唯一键去重）
  const results = [];
  results.push(await copyTable("netdisk_links", {
    columns: ["id", "title", "url", "platform", "code", "file_type", "file_size", "category", "tags", "note", "views", "created_at", "updated_at"],
    conflictKey: "url"
  }));
  results.push(await copyTable("submissions", {
    columns: ["id", "title", "url", "platform", "code", "file_type", "file_size", "category", "tags", "note", "status", "reject_reason", "customer_id", "created_at"],
    conflictKey: "url"
  }));
  results.push(await copyTable("filter_options", {
    columns: ["id", "kind", "label", "sort_order"],
    conflictKey: "label"
  }));
  results.push(await copyTable("admins", {
    columns: ["id", "username", "password_hash", "created_at"],
    conflictKey: "username"
  }));

  const total = results.reduce((a, b) => a + b.copied, 0);
  console.log(`\n迁移完成，共写入 ${total} 条`);

  local.close();
  remote.close();
})().catch((e) => {
  console.error("\n迁移失败：", e.message);
  process.exit(1);
});
