const PF_RULES = [
  [/quark\.cn|quark\.com/i, "夸克网盘"],
  [/drive\.uc\.cn|cloud\.uc\.cn|uc\.cn/i, "UC网盘"],
  [/xunlei\.com|xunlei\.cn/i, "迅雷网盘"]
];

const ALLOWED_PLATFORMS = ["夸克网盘", "UC网盘", "迅雷网盘"];

function detectPlatform(url = "") {
  for (const [re, name] of PF_RULES) if (re.test(url)) return name;
  return "";
}

function parseCode(text = "") {
  let m = String(text).match(/(?:提取码|密码|code|pwd)[^a-zA-Z0-9]{0,4}([a-zA-Z0-9]{4,6})/i);
  if (m) return m[1];
  m = String(text).match(/[?&]pwd=([a-zA-Z0-9]{4,6})/i);
  return m ? m[1] : "";
}

function parseSize(text = "") {
  if (!text) return "";
  const m = String(text).match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB|G\b|M\b)/i);
  if (!m) return "";
  let n = parseFloat(m[1]);
  const u = m[2].toUpperCase();
  if (u.startsWith("T")) n *= 1024;
  else if (u.startsWith("M")) n /= 1024;
  else if (u.startsWith("K")) n /= 1024 * 1024;
  if (n < 0.1) return "100M以下";
  if (n < 1) return "100M-1G";
  if (n < 5) return "1G-5G";
  if (n < 20) return "5G-20G";
  return "20G以上";
}

module.exports = { detectPlatform, parseCode, parseSize, ALLOWED_PLATFORMS };
