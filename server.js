/**
 * 本地开发入口。
 * Vercel 上不会用到这个文件，请求由 api/index.js 处理，静态文件由 Vercel 直接托管。
 */
const path = require("node:path");
const express = require("express");
const app = require("./app");
const { ready, DB_URL } = require("./db");

const PORT = process.env.PORT || 3300;

app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

(async () => {
  try {
    await ready();
    console.log(`[db] 就绪 · ${DB_URL.startsWith("file:") ? "本地文件" : "Turso 远程"}`);
  } catch (e) {
    console.error("[db] 初始化失败：", e.message);
    process.exit(1);
  }

  const server = app.listen(PORT, () => {
    console.log(`\n  小盘库已启动`);
    console.log(`  顾客端  http://localhost:${PORT}/customer.html`);
    console.log(`  管理端  http://localhost:${PORT}/admin.html\n`);
  });

  const shutdown = () => server.close(() => process.exit(0));
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
})();
