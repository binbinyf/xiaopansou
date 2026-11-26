# 小盘库 · 网盘资料搜索与投稿平台

复刻自参考站 `customer.html`，包含顾客端与管理端，深色青色调，1:1 还原原站视觉与交互。

支持本地 SQLite 与 Turso 云数据库双模式，可一键部署到 Vercel。

## 快速开始（本地）

```bash
npm install
npm run db:init      # 建表 + 写入示例数据（只需执行一次）
npm start
```

启动后访问：

| 页面 | 地址 |
|---|---|
| 顾客端 | http://localhost:3300/customer.html |
| 管理端 | http://localhost:3300/admin.html |

默认管理员账号：`admin` / `admin123`（登录后请在右上角「🔑 改密码」修改）

本地默认使用 `db/app.db` 文件，**无需任何环境变量**即可跑起来。

### 可选：本地固定会话密钥

不配置也能用，但每次重启服务会让管理端登录失效（本地开发通常无感）。想避免的话：

```bash
# 复制模板
copy .env.example .env      # macOS/Linux: cp .env.example .env
```

在 `.env` 里填上：

```
SESSION_SECRET=随便一串长字符
```

本项目不依赖 `dotenv`，`.env` 文件不会自动加载。Node 20.6+ 可用 `--env-file` 直接读取：

```bash
node --env-file=.env server.js
```

其他注入方式：

```bash
# Windows PowerShell
$env:SESSION_SECRET="你的密钥"; npm start

# Windows cmd
set SESSION_SECRET=你的密钥 && npm start

# macOS / Linux
SESSION_SECRET=你的密钥 npm start
```

> Vercel 上不使用 `.env` 文件，环境变量在项目设置里配置，详见下方部署章节。

## 技术栈

- **运行时**：Node.js ≥ 20
- **服务**：Express 5
- **数据库**：`@libsql/client` —— 本地走 `file:` 文件，线上走 Turso
- **前端**：原生 HTML/CSS/JS 单文件，无构建步骤

本地与线上**同一套代码**，仅靠 `TURSO_DATABASE_URL` 前缀区分：

| 环境 | 连接串 |
|---|---|
| 本地 | 未设置 → 自动 `file:db/app.db` |
| 线上 | `libsql://xxx.turso.io` |

## 目录结构

```
.
├── app.js                 # Express 应用（路由 + 中间件），Vercel 与本地共用
├── server.js              # 本地开发入口（含静态托管）
├── api/
│   └── index.js           # Vercel Serverless 入口
├── db/
│   ├── index.js           # libsql 客户端封装（all/get/run/batch）
│   ├── seed.js            # 建表 + 初始化数据（可独立执行）
│   └── app.db             # 本地 SQLite 文件（自动生成）
├── lib/
│   └── netdisk.js         # 平台识别、提取码解析、大小归类
├── routes/
│   ├── public.js          # 顾客端 API
│   └── admin.js           # 管理端 API（含鉴权与审核流程）
├── scripts/
│   └── migrate-to-turso.js # 本地数据迁移到 Turso（幂等，可重复执行）
├── public/
│   ├── index.html         # 重定向到顾客端
│   ├── customer.html      # 顾客端
│   └── admin.html         # 管理端
├── .env.example           # 环境变量模板
└── vercel.json            # Vercel 配置
```

## 顾客端功能

- **即时搜索**：输入即筛，关键词高亮，搜索框下拉最多 8 条建议，点击直接复制
- **三级筛选**：网盘 / 类型 / 大小，chip 叠加生效
- **双布局切换**：无关键词时卡片网格；有关键词时紧凑结果列表
- **复制链接**：有提取码时格式为 `链接 提取码:xxxx`
- **批量操作**：勾选、全选当前结果、批量复制（每行一条）
- **投稿**：链接失焦自动识别平台与提取码，从文案自动解析文件大小；服务端校验平台白名单与重复链接
- **我的投稿**：待审核 / 已通过 / 已拒绝状态，被拒时显示原因
- 移动端 760px 断点单列适配

## 管理端功能

- **密码登录**：scrypt 加盐哈希 + HMAC 签名 Cookie（无状态，Serverless 友好）
- **数据概览**：链接总数、待审、已通过、已拒绝、搜索次数
- **链接库**：搜索、新增、编辑、删除、批量导入
- **投稿审核**：通过时事务写入链接库，拒绝可填原因
- **数据看板**：热门搜索 Top 10、最近入库、平台分布
- **筛选项配置**：动态增删「文件类型」「文件大小」标签，顾客端实时生效

## 部署到 Vercel + Turso

整体流程：

```
建 Turso 库 → 拿连接信息 → 初始化表与数据 → 推到 Git → Vercel 导入 → 配环境变量 → 验证
```

前置条件：Turso 账号、Vercel 账号、GitHub 仓库（用网页导入时需要）、本地 Node ≥ 20。

### 1. 创建 Turso 数据库

#### 方式一：网页控制台（推荐，无需装 CLI）

1. 打开 [turso.tech](https://turso.tech) 注册并登录
2. 点 **Create Database**
   - Name：`xiaopansou`
   - Region：选离用户最近的，国内用户建议 `aws-ap-northeast-1`（东京）或 `aws-ap-southeast-1`（新加坡）
3. 进入数据库详情页，复制 **Database URL**，形如 `libsql://xiaopansou-xxx.turso.io`
4. 点 **Create Token** 生成访问令牌，复制保存

> ⚠️ Token 只在创建时完整显示一次，关掉弹窗就看不到了。没保存就再建一个。

#### 方式二：CLI

```bash
npm i -g turso

turso auth signup                              # 已有账号用 turso auth login
turso db create xiaopansou --location aws-ap-northeast-1
turso db show xiaopansou --url                 # 输出 libsql:// 地址
turso db tokens create xiaopansou              # 输出 token
```

#### 免费版额度

| 项目 | 额度 |
|---|---|
| 数据库数量 | 500 个 |
| 总存储 | 9 GB |
| 每月读取 | 10 亿行 |
| 每月写入 | 2500 万行 |

本项目的量级远低于上限，正常使用不会产生费用。

### 2. 初始化远端数据库

在**本地**执行，通过环境变量把脚本指向 Turso。

**Windows（cmd）**

```bash
set TURSO_DATABASE_URL=libsql://xiaopansou-xxx.turso.io
set TURSO_AUTH_TOKEN=eyJhbGciOi...
```

**macOS / Linux / Git Bash**

```bash
export TURSO_DATABASE_URL="libsql://xiaopansou-xxx.turso.io"
export TURSO_AUTH_TOKEN="eyJhbGciOi..."
```

#### 方式 A：把本地数据一起迁过去（推荐）

```bash
node scripts/migrate-to-turso.js
```

输出示例：

```
源: file:E:\WB-Project\xiaopansou\db\app.db
目标: libsql://xiaopansou-xxx.turso.io

[ok] 远端建表完成

[ok] netdisk_links: 迁移 20 条，跳过 0 条
[ok] submissions: 迁移 2 条，跳过 0 条
[ok] filter_options: 迁移 12 条，跳过 0 条
[ok] admins: 迁移 1 条，跳过 1 条

迁移完成，共写入 35 条
```

脚本按业务唯一键（`url` / `label` / `username`）去重，**可重复执行**，不会产生重复数据。重复执行时全部显示「跳过」。

#### 方式 B：线上从空库开始

```bash
# 只建表，不写示例数据
node -e "require('./db').initSchema().then(()=>{console.log('建表完成');process.exit(0)})"

# 或者建表 + 写入 20 条示例链接与筛选项
node db/seed.js
```

`db/seed.js` 的管理员账号取 `ADMIN_USERNAME` / `ADMIN_PASSWORD` 环境变量，未设置则用 `admin` / `admin123`。

### 3. 把代码推到 Git

```bash
git init
git add .
git commit -m "feat: 小盘库初版"
git branch -M main
git remote add origin https://github.com/<你的用户名>/xiaopansou.git
git push -u origin main
```

确认 `.gitignore` 已排除敏感与临时文件：

```
node_modules/
db/app.db
db/app.db-wal
db/app.db-shm
.vercel
.env
.env.local
```

> `db/app.db` 是本地的 SQLite 文件，不需要上传，线上读的是 Turso。

### 4. 部署到 Vercel

#### 方式一：网页导入（推荐）

1. 打开 [vercel.com/new](https://vercel.com/new)
2. **Import Git Repository** → 选中刚推的仓库
3. 构建配置保持默认即可，项目已带 `vercel.json`：
   - Framework Preset：`Other`
   - Build Command：留空
   - Output Directory：留空
   - Install Command：`npm install`
4. 展开 **Environment Variables**，按下表填入 4 个变量
5. 点 **Deploy**，等待约 1 分钟

#### 方式二：CLI

```bash
npm i -g vercel

vercel login
vercel              # 首次部署，按提示确认项目名与目录
vercel --prod       # 发布到生产环境
```

CLI 方式下环境变量用命令添加，或部署后到控制台补：

```bash
vercel env add TURSO_DATABASE_URL production
vercel env add TURSO_AUTH_TOKEN production
vercel env add SESSION_SECRET production
vercel --prod
```

### 5. 环境变量

在 Vercel 项目 → **Settings** → **Environment Variables** 添加：

| 变量 | 必填 | 说明 |
|---|---|---|
| `TURSO_DATABASE_URL` | ✅ | Turso 的 `libsql://` 地址 |
| `TURSO_AUTH_TOKEN` | ✅ | Turso 访问令牌 |
| `SESSION_SECRET` | ✅ | 会话签名密钥，见下方说明 |
| `ADMIN_USERNAME` | ❌ | 初始管理员用户名，默认 `admin` |
| `ADMIN_PASSWORD` | ❌ | 初始管理员密码，默认 `admin123` |
| `TURSO_...` 其他 | — | 无需设置 |

每个变量勾选 **Production**（需要预览环境也生效就一并勾 **Preview**）。

生成 `SESSION_SECRET`：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

输出形如 `a3f8...`（64 位十六进制），整串粘贴即可。

> **为什么 `SESSION_SECRET` 必填**
>
> Serverless 每次请求可能落在不同实例上，会话不能存在进程内存里。本项目的登录态是把「用户名 + 过期时间」用 HMAC-SHA256 签名后放进 Cookie，由服务端自行验签。
>
> - 密钥一致 → 任何实例都能验证，登录态稳定
> - 密钥缺失 → 每次冷启动随机生成，用户会被随机踢下线
>
> 这个变量同时起安全作用：密钥泄露等于任何人都能伪造管理员 Cookie。

> **改了环境变量必须重新部署**。Vercel 不会自动把新变量注入已构建的部署，需在 Deployments 页面点 **Redeploy**，或本地再执行 `vercel --prod`。

### 6. 部署后验证

先做接口探测：

```bash
# 应返回筛选项 JSON
curl https://<你的域名>/api/options

# 应返回链接列表
curl "https://<你的域名>/api/links?q=%E8%80%83%E7%A0%94"
```

再逐项确认：

| 检查项 | 预期 |
|---|---|
| 访问 `/` | 自动跳转到顾客端 |
| 顾客端能看到链接 | 说明 Turso 连接成功 |
| 搜索关键词 | 有结果且高亮正常 |
| 提交一条投稿 | 提示「投稿成功，等待审核」 |
| 管理端登录 | 用 `ADMIN_PASSWORD` 的密码登录成功 |
| 刷新页面后仍登录 | 证明签名 Cookie 生效 |
| 审核通过一条投稿 | 顾客端立刻能搜到 |
| 重启后数据仍在 | 证明写的是 Turso，不是临时文件 |

最后一项尤其关键：Vercel 函数文件系统只读，只有 `/tmp` 可写且不持久。如果发现投稿「成功」但刷新就消失，说明 `TURSO_DATABASE_URL` 没生效，程序退回了本地 `file:` 模式。

### 7. 日常更新

```bash
git add .
git commit -m "update"
git push
```

推到 `main` 分支后 Vercel 自动构建部署。改动只涉及前端或接口逻辑时无需额外操作。

**如果改了表结构**（新增字段、加表），需要重新对 Turso 执行一次建表：

```bash
node -e "require('./db').initSchema().then(()=>{console.log('ok');process.exit(0)})"
```

`initSchema` 用的是 `CREATE TABLE IF NOT EXISTS`，不会删除已有数据，但**不会自动加列**。新增字段需手动执行 `ALTER TABLE`，例如：

```bash
turso db shell xiaopansou "ALTER TABLE netdisk_links ADD COLUMN source TEXT DEFAULT ''"
```

### 8. 绑定自定义域名

1. Vercel 项目 → **Settings** → **Domains** → 添加域名
2. 按提示到域名服务商配置：
   - 根域名 `example.com` → `A` 记录指向 `76.76.21.21`
   - 子域名 `www.example.com` → `CNAME` 指向 `cname.vercel-dns.com`
3. 等待 DNS 生效（通常几分钟），Vercel 会自动签发 HTTPS 证书

### 9. 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| 登录后立刻掉线 | `SESSION_SECRET` 未设置，或每次部署值不同 | 设置固定值后 Redeploy |
| 接口 500，日志报 `LibsqlError` | Token 错误、过期，或库已被删除 | 重新 `turso db tokens create` 并更新变量 |
| 报 `URL_INVALID` | 连接串格式不对 | 必须是 `libsql://` 开头，不能带空格或引号 |
| 投稿成功但刷新消失 | 环境变量没生效，退回了本地文件模式 | 检查变量拼写，Redeploy 后重试 |
| 静态页 404 | `public/` 目录没提交到仓库 | 确认 `public/customer.html` 等在 Git 中 |
| 函数超时 | 查询慢或冷启动叠加 | `vercel.json` 已设 30s；仍超时需检查索引是否生效 |
| 管理端密码不对 | `ADMIN_PASSWORD` 只在首次初始化生效 | 已存在管理员时该变量被忽略，需在后台「改密码」 |
| 中文搜索无结果 | 请求未做 URL 编码 | 用 `curl -G --data-urlencode` 或浏览器访问 |

### 10. 备份与恢复

导出整个库为 SQL：

```bash
turso db dump xiaopansou > backup.sql
```

导出为 SQLite 文件：

```bash
turso db shell xiaopansou ".backup backup.db"
```

恢复：

```bash
turso db shell xiaopansou < backup.sql
```

建议在批量导入或大规模修改前先备份一次。

### 11. 成本提示

Vercel **Hobby（免费）套餐仅限个人非商业用途**。如果这个小站要商用（挂广告、收费、企业对外提供服务），需升级到 Pro。Turso 免费版对商用无限制，额度也足够本项目使用。

## 批量导入格式

每行一条，逗号分隔，名称与提取码可省略：

```
考研数学全程班,https://pan.quark.cn/s/abc123,k7m2
https://drive.uc.cn/s/def456
PS 笔刷素材,https://pan.quark.cn/s/ghi789
```

平台自动识别，仅支持夸克 / UC / 迅雷，重复链接自动跳过。

## API 一览

### 顾客端

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/links` | 链接列表，支持 `q` / `platform` / `type` / `size` |
| GET | `/api/options` | 筛选项配置 |
| POST | `/api/submissions` | 投稿 |
| GET | `/api/submissions?customer_id=` | 我的投稿 |
| POST | `/api/search-logs` | 搜索埋点 |

### 管理端（需登录）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/admin/login` / `logout` | 登录 / 登出 |
| GET | `/api/admin/me` | 当前登录态 |
| POST | `/api/admin/password` | 修改密码 |
| GET/POST/PUT/DELETE | `/api/admin/links` | 链接增删改查 |
| POST | `/api/admin/links/import` | 批量导入 |
| GET | `/api/admin/submissions` | 投稿列表，支持 `status` |
| POST | `/api/admin/submissions/:id/review` | 审核，`action=approve\|reject` |
| DELETE | `/api/admin/submissions/:id` | 删除投稿记录 |
| GET | `/api/admin/stats` | 看板数据 |
| GET/POST/DELETE | `/api/admin/options` | 筛选项配置 |

## 命令

| 命令 | 说明 |
|---|---|
| `npm start` | 本地启动（自动建表） |
| `npm run dev` | 本地启动 + 文件变更自动重启 |
| `npm run db:init` | 建表并初始化数据（幂等，已存在则跳过） |
| `npm run db:reset` | 清空筛选项后重新写入；链接、投稿、管理员已存在时仍跳过 |
| `node scripts/migrate-to-turso.js` | 把本地数据迁移到 Turso（需先设 `TURSO_*` 环境变量） |

## 注意事项

- **顾客身份**：由浏览器 `localStorage` 生成 `c_xxx`，用于「我的投稿」归属，清除浏览器数据后会重新生成
- **数据库备份**：Turso 侧可用 `turso db dump`；本地直接复制 `db/app.db` 即可
- **重置本地数据**：删除 `db/app.db*` 后重新 `npm run db:init`
- **冷启动**：Vercel 函数首次请求会有几百毫秒延迟，属正常现象
