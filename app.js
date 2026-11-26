const path = require("node:path");
const express = require("express");

const app = express();
app.use(express.json({ limit: "1mb" }));

// 轻量 cookie 解析，避免额外依赖
app.use((req, res, next) => {
  const raw = req.headers.cookie;
  req.cookies = {};
  if (raw) {
    for (const part of raw.split(";")) {
      const idx = part.indexOf("=");
      if (idx < 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) {
        try { req.cookies[k] = decodeURIComponent(v); }
        catch { req.cookies[k] = v; }
      }
    }
  }
  next();
});

app.use("/api", require("./routes/public"));
app.use("/api/admin", require("./routes/admin"));

app.use("/api", (req, res) => res.status(404).json({ error: "接口不存在" }));

app.use((err, req, res, next) => {
  console.error("[error]", err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: err.message || "服务器内部错误" });
});

module.exports = app;
