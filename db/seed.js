const crypto = require("node:crypto");
const { initSchema, all, get, run, batch, DB_URL } = require("./index");

const FILE_TYPES = ["文档资料", "视频", "音频", "图片", "软件", "压缩包", "其他"];
const FILE_SIZES = ["100M以下", "100M-1G", "1G-5G", "5G-20G", "20G以上"];

const SAMPLE_LINKS = [
  ["2024 考研数学全程班（张宇）", "https://pan.quark.cn/s/a1b2c3d4e5f6", "夸克网盘", "k7m2", "视频", "20G以上", "学习资料", "考研,数学,张宇", "含基础班+强化班+冲刺班全套视频，配套讲义 PDF。"],
  ["Adobe 全家桶 2024 中文破解版", "https://pan.quark.cn/s/b2c3d4e5f6a1", "夸克网盘", "", "软件", "5G-20G", "软件工具", "Adobe,设计,PS", "PS/AI/PR/AE 等 12 款，Windows 版本，附安装教程。"],
  ["豆瓣电影 Top250 高清合集", "https://pan.quark.cn/s/c3d4e5f6a1b2", "夸克网盘", "d9x4", "视频", "20G以上", "影视资源", "电影,高清,合集", "1080P 蓝光压制，中英双字，按年份分文件夹整理。"],
  ["三体全集有声书（广播剧版）", "https://drive.uc.cn/s/d4e5f6a1b2c3", "UC网盘", "", "音频", "1G-5G", "有声读物", "三体,科幻,有声书", "共 78 集 MP3，320kbps，配音质量很高。"],
  ["2024 公务员考试行测题库", "https://drive.uc.cn/s/e5f6a1b2c3d4", "UC网盘", "p3n8", "文档资料", "100M-1G", "学习资料", "公考,行测,题库", "近十年真题 + 模拟卷，含答案解析 Word 版。"],
  ["Windows 11 专业版原版镜像", "https://pan.xunlei.com/s/f6a1b2c3d4e5", "迅雷网盘", "", "软件", "5G-20G", "系统镜像", "Windows,系统,镜像", "微软官方 MSDN 原版，含 SHA256 校验值。"],
  ["PPT 模板 5000 套精品合集", "https://pan.quark.cn/s/a2b3c4d5e6f7", "夸克网盘", "t5y7", "文档资料", "5G-20G", "办公素材", "PPT,模板,办公", "商务/教育/科技多风格，全部可编辑。"],
  ["Photoshop 笔刷素材包 2 万款", "https://pan.quark.cn/s/b3c4d5e6f7a2", "夸克网盘", "", "其他", "1G-5G", "设计素材", "PS,笔刷,素材", "分类整理：人像/风景/纹理/水墨等。"],
  ["李宏毅机器学习课程 2024", "https://drive.uc.cn/s/c4d5e6f7a2b3", "UC网盘", "m8k3", "视频", "5G-20G", "学习资料", "AI,机器学习,课程", "台大李宏毅老师课程录像 + 课件 PDF。"],
  ["周杰伦无损音乐全集", "https://pan.xunlei.com/s/d5e6f7a2b3c4", "迅雷网盘", "", "音频", "1G-5G", "音乐", "周杰伦,无损,FLAC", "14 张专辑 FLAC 无损，含歌词与封面。"],
  ["剪映专业版教程合集", "https://pan.quark.cn/s/e6f7a2b3c4d5", "夸克网盘", "", "视频", "100M-1G", "学习资料", "剪映,视频剪辑,教程", "从入门到进阶 60 节课，含素材练习包。"],
  ["国家地理杂志 2010-2024 合集", "https://drive.uc.cn/s/f7a2b3c4d5e6", "UC网盘", "z2q9", "文档资料", "20G以上", "电子书", "国家地理,杂志,PDF", "高清扫描版 PDF，按年份分卷。"],
  ["C4D 三维建模入门到精通", "https://pan.xunlei.com/s/a3b4c5d6e7f8", "迅雷网盘", "w4e6", "视频", "5G-20G", "学习资料", "C4D,三维,建模", "含工程文件与材质贴图库。"],
  ["儿童绘本电子版 1000 册", "https://pan.quark.cn/s/b4c5d6e7f8a3", "夸克网盘", "", "文档资料", "5G-20G", "教育资源", "绘本,儿童,早教", "3-8 岁适读，PDF 高清版，中英双语。"],
  ["摄影后期 Lightroom 预设 800 款", "https://drive.uc.cn/s/c5d6e7f8a3b4", "UC网盘", "", "其他", "100M-1G", "设计素材", "摄影,LR,预设", "人像/风光/胶片/日系多种风格。"],
  ["程序员必读电子书 300 本", "https://pan.xunlei.com/s/d6e7f8a3b4c5", "迅雷网盘", "r7t2", "文档资料", "1G-5G", "电子书", "编程,电子书,技术", "涵盖前后端、算法、架构、运维，EPUB+PDF。"],
  ["健身训练计划视频教程", "https://pan.quark.cn/s/e7f8a3b4c5d6", "夸克网盘", "", "视频", "1G-5G", "生活", "健身,增肌,减脂", "含饮食计划表与动作要领讲解。"],
  ["AE 特效模板 1200 套", "https://pan.quark.cn/s/f8a3b4c5d6e7", "夸克网盘", "y3u5", "其他", "5G-20G", "设计素材", "AE,特效,模板", "片头/转场/文字动画，支持 AE 2020+。"],
  ["高中物理全套网课（人教版）", "https://drive.uc.cn/s/a4b5c6d7e8f9", "UC网盘", "", "视频", "20G以上", "学习资料", "高中,物理,网课", "必修+选修全覆盖，含课后习题讲解。"],
  ["Windows 常用软件安装包合集", "https://pan.xunlei.com/s/b5c6d7e8f9a4", "迅雷网盘", "", "软件", "100M-1G", "软件工具", "Windows,软件,工具", "Office、解压、播放器等 50 款常用工具。"]
];

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString("hex")}`;
}

async function seed({ force = false } = {}) {
  await initSchema();
  console.log(`[db] ${DB_URL.startsWith("file:") ? "本地文件" : "Turso 远程"} · ${DB_URL.replace(/authToken.*/, "")}`);

  const optCount = await get("SELECT COUNT(*) AS c FROM filter_options");
  if (optCount.c === 0 || force) {
    const stmts = [];
    if (force) stmts.push({ sql: "DELETE FROM filter_options" });
    FILE_TYPES.forEach((label, i) => stmts.push({ sql: "INSERT INTO filter_options (kind, label, sort_order) VALUES ('type', ?, ?)", args: [label, i] }));
    FILE_SIZES.forEach((label, i) => stmts.push({ sql: "INSERT INTO filter_options (kind, label, sort_order) VALUES ('size', ?, ?)", args: [label, i] }));
    await batch(stmts);
    console.log(`[seed] filter_options: ${FILE_TYPES.length + FILE_SIZES.length} 条`);
  } else {
    console.log(`[seed] filter_options 已有 ${optCount.c} 条，跳过`);
  }

  const adminCount = await get("SELECT COUNT(*) AS c FROM admins");
  if (adminCount.c === 0) {
    const password = process.env.ADMIN_PASSWORD || "admin123";
    await run("INSERT INTO admins (username, password_hash) VALUES (?, ?)", process.env.ADMIN_USERNAME || "admin", hashPassword(password));
    console.log(`[seed] 管理员账号 ${process.env.ADMIN_USERNAME || "admin"} / ${password}`);
    if (password === "admin123") console.log("[seed] ⚠ 使用默认密码，上线前请务必修改");
  } else {
    console.log("[seed] 管理员账号已存在，跳过");
  }

  const linkCount = await get("SELECT COUNT(*) AS c FROM netdisk_links");
  if (linkCount.c === 0) {
    const stmts = SAMPLE_LINKS.map((row, i) => ({
      sql: `INSERT INTO netdisk_links
              (title, url, platform, code, file_type, file_size, category, tags, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`,
      args: [...row, `-${(SAMPLE_LINKS.length - i) * 7} hours`]
    }));
    await batch(stmts);
    console.log(`[seed] netdisk_links: ${SAMPLE_LINKS.length} 条示例数据`);
  } else {
    console.log(`[seed] netdisk_links 已有 ${linkCount.c} 条，跳过`);
  }

  const subCount = await get("SELECT COUNT(*) AS c FROM submissions");
  if (subCount.c === 0) {
    await batch([
      {
        sql: `INSERT INTO submissions
                (title, url, platform, code, file_type, file_size, category, tags, note, status, customer_id)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: ["待审核 · 剪辑素材大礼包", "https://pan.quark.cn/s/zz11yy22xx33", "夸克网盘", "", "其他", "5G-20G", "设计素材", "", "转场、音效、LUT 全套素材。", "pending", "c_demo_seed_01"]
      },
      {
        sql: `INSERT INTO submissions
                (title, url, platform, code, file_type, file_size, category, tags, note, status, customer_id)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: ["待审核 · 日语五十音课程", "https://drive.uc.cn/s/qq44ww55ee66", "UC网盘", "j5k9", "视频", "1G-5G", "学习资料", "", "零基础入门，共 24 课。", "pending", "c_demo_seed_02"]
      }
    ]);
    console.log("[seed] submissions: 2 条待审示例");
  } else {
    console.log(`[seed] submissions 已有 ${subCount.c} 条，跳过`);
  }
}

module.exports = { seed, hashPassword, SAMPLE_LINKS, FILE_TYPES, FILE_SIZES };

if (require.main === module) {
  seed({ force: process.argv.includes("--force") })
    .then(() => { console.log("[db] 初始化完成"); process.exit(0); })
    .catch((e) => { console.error("[db] 初始化失败：", e); process.exit(1); });
}
