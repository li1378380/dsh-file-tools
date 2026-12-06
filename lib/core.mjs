import { createHash } from "node:crypto";
import { createReadStream, existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { homedir } from "node:os";

const SKIP_DIRS = new Set([
  ".git", "node_modules", "__pycache__", ".venv", "venv",
  "dist", "build", ".cache", ".dsh", ".dsh-file-attachment",
]);

const MAX_FILES = 200000;

const isWindows = process.platform === "win32";

/** 默认搜索目录：Windows 用 D:\Code，其他平台用 ~/Code；桌面/下载/工作区跨平台通用。 */
export const DEFAULT_PATHS = isWindows
  ? [
      "D:\\Code",
      join(homedir(), "Desktop"),
      join(homedir(), "Downloads"),
      join(homedir(), "Documents", "deepseek-harness", "default-workspace"),
    ]
  : [
      join(homedir(), "Code"),
      join(homedir(), "Desktop"),
      join(homedir(), "Downloads"),
      join(homedir(), "Projects"),
    ];

const TEXT_EXT = new Set([
  ".py", ".md", ".txt", ".json", ".html", ".htm", ".css", ".js", ".mjs", ".cjs",
  ".ts", ".log", ".ini", ".yml", ".yaml", ".csv", ".ps1", ".bat", ".cmd",
  ".sql", ".sh", ".xml", ".toml", ".cfg", ".conf",
]);

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const LINE_CAP = 400;

function clip(value, max = LINE_CAP) {
  const s = String(value ?? "");
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function fmtBytes(n) {
  if (!Number.isFinite(n) || n < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

function clamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function splitDirs(paths) {
  return (Array.isArray(paths) ? paths : [paths])
    .flatMap((p) => (typeof p === "string" ? p.split(/[;；,，]/) : []))
    .map((p) => p.trim())
    .filter(Boolean);
}

/* ---------- 目录遍历 ---------- */

/**
 * 遍历目录收集文件条目（跳过隐藏目录与常见依赖目录）。
 * @param {string} root
 * @param {{ maxFiles?: number, followSymlinks?: boolean, stats?: object }} [options]
 *   stats 会被就地填充：skippedUnreadable（stat 失败数）、hitLimit（是否撞到上限）、
 *   skippedLinks（未跟随的链接目录数）。
 * @returns {{path: string, ext: string, size: number, mtime: number}[]}
 */
export function collectFiles(root, { maxFiles = MAX_FILES, followSymlinks = false, stats = {} } = {}) {
  const out = [];
  const stack = [root];
  const visited = new Set();
  stats.skippedUnreadable = stats.skippedUnreadable || 0;
  stats.skippedLinks = stats.skippedLinks || 0;
  stats.hitLimit = false;

  while (stack.length > 0 && out.length < maxFiles) {
    const dir = stack.pop();
    if (followSymlinks) {
      // 跟随链接时用真实路径去重，避免 A→B→A 的环
      let real;
      try {
        real = realpathSync(dir);
      } catch {
        stats.skippedUnreadable += 1;
        continue;
      }
      if (visited.has(real)) continue;
      visited.add(real);
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      stats.skippedUnreadable += 1;
      continue;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      const isRealDir = entry.isDirectory();
      const isLink = entry.isSymbolicLink();
      if (isLink && !followSymlinks) {
        stats.skippedLinks += 1;
        continue;
      }
      if (isRealDir || isLink) {
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        if (isLink && followSymlinks) {
          try {
            if (!statSync(full).isDirectory()) continue;
          } catch {
            stats.skippedUnreadable += 1;
            continue;
          }
        }
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          const st = statSync(full);
          out.push({
            path: full,
            ext: extname(entry.name).toLowerCase() || "(no-ext)",
            size: st.size,
            mtime: st.mtimeMs,
          });
        } catch {
          stats.skippedUnreadable += 1;
        }
        if (out.length >= maxFiles) break;
      }
    }
  }
  // 撞到上限就标记为「可能被截断」：同一个目录里可能还有没扫到的文件
  if (out.length >= maxFiles) stats.hitLimit = true;
  return out;
}

/* ---------- 全文搜索 ---------- */

/** 非 ASCII 字节占比：用于判断「编码选错影响很小」的文件。 */
function nonAsciiRatio(buffer) {
  if (buffer.length === 0) return 0;
  let n = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    if (buffer[i] > 0x7f) n += 1;
  }
  return n / buffer.length;
}

/** 纯 ASCII 快速判定：这类文件不需要编码探测。 */
function isAsciiOnly(buffer) {
  for (let i = 0; i < buffer.length; i += 1) {
    if (buffer[i] > 0x7f) return false;
  }
  return true;
}

/** UTF-16 文本会带 0x00 字节，先看 BOM 再判二进制，避免把 UTF-16 文件当二进制跳过。 */
function looksBinary(buffer) {
  if (buffer.length >= 2) {
    if (buffer[0] === 0xff && buffer[1] === 0xfe) return false;
    if (buffer[0] === 0xfe && buffer[1] === 0xff) return false;
  }
  const probe = buffer.subarray(0, Math.min(4096, buffer.length));
  return probe.includes(0);
}

/** 常见汉字（含少量日文常用字），用于给候选编码打分。 */
const COMMON_CJK = new Set(
  "的一是了我不人在他有这个上们来到时大地为子中你说生国年着就那和要她出也得里后自以会家可下而过天去能对小多然于心学么之都好看起发当没成只如事把还用第样道想作种开美总从无情己面最女但现前些所同日手又行意动方期它头经长儿回位分爱老因很给名法间斯知世什两次使身者被高已亲其进此话常与活正感日本語人大学生年時分",
);

/** 给解码结果打分：汉字/常用字加分，替换字符与控制字符大幅扣分。 */
function scoreDecoded(text) {
  let total = 0;
  let ideograph = 0;
  let common = 0;
  let bad = 0;
  let ctrl = 0;
  const sample = text.length > 4000 ? text.slice(0, 4000) : text;
  for (const ch of sample) {
    const c = ch.codePointAt(0);
    total += 1;
    if (c === 0xfffd) {
      bad += 1;
      continue;
    }
    if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) {
      ctrl += 1;
      continue;
    }
    if (c >= 0x4e00 && c <= 0x9fff) ideograph += 1;
    if (COMMON_CJK.has(ch)) common += 1;
  }
  if (total === 0) return 0;
  return (ideograph / total) * 2 + (common / total) * 3 - (bad / total) * 20 - (ctrl / total) * 10;
}

/** 非 UTF-8 时的候选编码；gb18030 是 GBK 超集，先用 GBK 覆盖大多数中文文件。 */
const FALLBACK_ENCODINGS = ["gbk", "big5", "shift_jis"];

/**
 * 把字节解码成文本。顺序：BOM → ASCII → 严格 UTF-8 → 候选编码打分选优。
 * @param {Buffer} buffer
 * @param {string} [forcedEncoding] 用户显式指定的编码，优先级最高（失败则回退自动）
 * @returns {{ text: string, encoding: string }}
 */
export function decodeText(buffer, forcedEncoding) {
  if (forcedEncoding) {
    try {
      const text = new TextDecoder(forcedEncoding).decode(buffer);
      return { text, encoding: forcedEncoding };
    } catch {
      // 指定编码不可用就继续自动判断
    }
  }
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { text: buffer.subarray(3).toString("utf8"), encoding: "utf-8(bom)" };
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { text: buffer.subarray(2).toString("utf16le"), encoding: "utf-16le" };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const body = buffer.subarray(2);
    const even = body.length - (body.length % 2);
    const swapped = Buffer.from(body.subarray(0, even));
    try {
      swapped.swap16();
      return { text: swapped.toString("utf16le"), encoding: "utf-16be" };
    } catch {
      return { text: buffer.toString("utf8"), encoding: "utf-8" };
    }
  }
  if (isAsciiOnly(buffer)) return { text: buffer.toString("utf8"), encoding: "ascii" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(buffer), encoding: "utf-8" };
  } catch {
    // 不是合法 UTF-8：在候选编码里按分数选最优，分数相同优先 GBK（中文 Windows 最常见）
  }

  // 先试 GBK：中文 Windows 上最常见；得分够好就直接用，省掉其余候选的解码开销
  let gbkText = null;
  try {
    gbkText = new TextDecoder("gbk").decode(buffer);
  } catch {
    // 宿主不支持 GBK 时继续走其余候选
  }
  // 高分直接采信；另外「非 ASCII 占比很低」的文件（大量英文 + 少量中文）编码影响很小，也直接采信
  if (gbkText !== null) {
    const highScore = scoreDecoded(gbkText) >= 3;
    const sparse = !gbkText.includes("\uFFFD") && nonAsciiRatio(buffer) < 0.1;
    if (highScore || sparse) return { text: gbkText, encoding: "gbk" };
  }

  let best = { text: buffer.toString("utf8"), encoding: "utf-8", score: -Infinity };
  for (const enc of FALLBACK_ENCODINGS) {
    let text;
    try {
      text = enc === "gbk" && gbkText !== null ? gbkText : new TextDecoder(enc).decode(buffer);
    } catch {
      continue;
    }
    const score = scoreDecoded(text);
    if (score > best.score) best = { text, encoding: enc, score };
  }
  return { text: best.text, encoding: best.encoding };
}

/** @returns {{ok: true, text: string, encoding: string} | {ok: false, reason: "binary"|"too-large"|"unreadable"}} */
function readText(file, forcedEncoding) {
  try {
    const st = statSync(file);
    if (st.size > MAX_FILE_BYTES) return { ok: false, reason: "too-large" };
    const buffer = readFileSync(file);
    if (looksBinary(buffer)) return { ok: false, reason: "binary" };
    const { text, encoding } = decodeText(buffer, forcedEncoding);
    return { ok: true, text, encoding };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}

export function splitTerms(query) {
  return String(query ?? "")
    .replace(/[，,、;；:：]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * 在本地常见目录里全文搜索文本文件（只读）。
 */
export function searchFiles({
  query,
  paths,
  ext,
  limit = 20,
  maxHitsPerFile = 3,
  context = 0,
  encoding,
  maxFiles = MAX_FILES,
  followSymlinks = false,
} = {}) {
  const startedAt = Date.now();
  const q = String(query ?? "").trim();
  if (!q) return { ok: false, error: "query must not be empty / query 不能为空" };

  const terms = splitTerms(q).map((t) => t.toLowerCase());
  if (terms.length === 0) return { ok: false, error: "no usable keywords in query / query 中没有可用关键词" };

  const dirs = splitDirs(paths).length > 0 ? splitDirs(paths) : DEFAULT_PATHS;
  const existing = dirs.filter((d) => existsSync(d));
  if (existing.length === 0) {
    return { ok: false, error: `directories not found / 目录都不存在: ${dirs.join(", ")}` };
  }

  const extSet = typeof ext === "string" && ext.trim()
    ? new Set(ext.split(/[;,，]/).map((e) => {
        const s = e.trim().toLowerCase();
        return s.startsWith(".") ? s : `.${s}`;
      }))
    : TEXT_EXT;

  const lim = clamp(limit, 1, 100, 20);
  const maxHits = clamp(maxHitsPerFile, 1, 20, 3);
  const ctx = clamp(context, 0, 3, 0);

  const scanStats = { skippedUnreadable: 0, skippedLinks: 0, hitLimit: false };
  const files = [];
  for (const dir of existing) {
    const stats = {};
    for (const f of collectFiles(dir, { maxFiles, followSymlinks, stats })) {
      if (!extSet.has(f.ext)) continue;
      files.push(f.path);
    }
    scanStats.skippedUnreadable += stats.skippedUnreadable || 0;
    scanStats.skippedLinks += stats.skippedLinks || 0;
    scanStats.hitLimit = scanStats.hitLimit || Boolean(stats.hitLimit);
  }

  const results = [];
  let scanned = 0;
  for (const file of files) {
    const read = readText(file, encoding);
    if (!read.ok) {
      if (read.reason === "unreadable") scanStats.skippedUnreadable += 1;
      continue;
    }
    const text = read.text;
    scanned += 1;
    const lines = text.split(/\r?\n/);
    const lower = text.toLowerCase();
    if (!terms.every((t) => lower.includes(t))) continue;

    const hits = [];
    for (let i = 0; i < lines.length && hits.length < maxHits; i += 1) {
      const lineLower = lines[i].toLowerCase();
      if (!terms.some((t) => lineLower.includes(t))) continue;
      const from = Math.max(0, i - ctx);
      const to = Math.min(lines.length - 1, i + ctx);
      const snippet = [];
      for (let j = from; j <= to; j += 1) {
        const marker = j === i ? "→" : " ";
        snippet.push(`${marker} ${String(j + 1).padStart(4, " ")} | ${clip(lines[j])}`);
      }
      hits.push({ line: i + 1, snippet: snippet.join("\n") });
    }

    if (hits.length > 0) results.push({ path: file, encoding: read.encoding, hits });
  }

  results.sort((a, b) => b.hits.length - a.hits.length);
  const matched = results.length;
  const top = results.slice(0, lim);
  const payload = {
    ok: true,
    query: q,
    terms,
    dirs: existing,
    scannedFiles: scanned,
    matchedFiles: matched,
    returned: top.length,
    truncated: matched > top.length,
    encoding: encoding || "auto",
    skippedUnreadable: scanStats.skippedUnreadable,
    skippedLinks: scanStats.skippedLinks,
    hitScanLimit: scanStats.hitLimit,
    maxFiles,
    elapsedMs: Date.now() - startedAt,
    results: top,
  };
  if (matched === 0) payload.hint = "no match / 没有命中: try a shorter keyword, or point paths at another directory.";
  return payload;
}

/* ---------- 按文件名查找 ---------- */

/** glob → 正则：只认 * 与 ?，其余字符按字面处理。 */
function globToRegExp(glob) {
  const body = String(glob)
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp("^" + body + "$", isWindows ? "i" : "");
}

/**
 * 按文件名（通配符）查找文件（只读）。
 * 支持 * 和 ?，多个模式用逗号/分号分隔；模式里带路径分隔符时匹配完整路径。
 */
export function findFiles({
  pattern,
  paths,
  ext,
  newerThanDays,
  limit = 50,
  sort = "mtime",
  maxFiles = MAX_FILES,
  followSymlinks = false,
} = {}) {
  const startedAt = Date.now();
  const pats = String(pattern ?? "")
    .split(/[;；,，]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (pats.length === 0) return { ok: false, error: 'pattern must not be empty / pattern 不能为空, e.g. "*.log" or "report*.docx"' };

  const dirs = splitDirs(paths).length > 0 ? splitDirs(paths) : DEFAULT_PATHS;
  const existing = dirs.filter((d) => existsSync(d));
  if (existing.length === 0) {
    return { ok: false, error: `directories not found / 目录都不存在: ${dirs.join(", ")}` };
  }

  const extSet = typeof ext === "string" && ext.trim()
    ? new Set(ext.split(/[;,，]/).map((e) => {
        const s = e.trim().toLowerCase();
        return s.startsWith(".") ? s : `.${s}`;
      }))
    : null;

  const matchers = pats.map((p) => {
    const onPath = /[\\/]/.test(p);
    const norm = p.replace(/\\/g, "/");
    return { re: globToRegExp(onPath ? norm : p), onPath };
  });

  const days = Number(newerThanDays);
  const hasDays = Number.isFinite(days) && days > 0;
  const since = hasDays ? Date.now() - days * 86400000 : 0;
  const lim = clamp(limit, 1, 500, 50);

  const scanStats = { skippedUnreadable: 0, skippedLinks: 0, hitLimit: false };
  const seen = new Set();
  const hits = [];
  let scanned = 0;
  for (const dir of existing) {
    const stats = {};
    const collected = collectFiles(dir, { maxFiles, followSymlinks, stats });
    scanStats.skippedUnreadable += stats.skippedUnreadable || 0;
    scanStats.skippedLinks += stats.skippedLinks || 0;
    scanStats.hitLimit = scanStats.hitLimit || Boolean(stats.hitLimit);
    for (const f of collected) {
      scanned += 1;
      if (extSet && !extSet.has(f.ext)) continue;
      if (hasDays && f.mtime < since) continue;
      const name = basename(f.path);
      const normPath = f.path.replace(/\\/g, "/");
      const matched = matchers.some((m) => (m.onPath ? m.re.test(normPath) : m.re.test(name)));
      if (!matched) continue;
      if (seen.has(f.path)) continue;
      seen.add(f.path);
      hits.push({ path: f.path, name, size: f.size, sizeText: fmtBytes(f.size), mtime: f.mtime });
    }
  }

  const mode = String(sort || "mtime").toLowerCase();
  hits.sort((a, b) => {
    if (mode === "name") return a.name.localeCompare(b.name);
    if (mode === "size") return b.size - a.size;
    return b.mtime - a.mtime;
  });

  const top = hits.slice(0, lim);
  const payload = {
    ok: true,
    patterns: pats,
    dirs: existing,
    scannedFiles: scanned,
    matchedFiles: hits.length,
    returned: top.length,
    truncated: hits.length > top.length,
    totalBytes: hits.reduce((s, f) => s + f.size, 0),
    skippedUnreadable: scanStats.skippedUnreadable,
    skippedLinks: scanStats.skippedLinks,
    hitScanLimit: scanStats.hitLimit,
    maxFiles,
    elapsedMs: Date.now() - startedAt,
    files: top.map((f) => ({
      path: f.path,
      size: f.size,
      sizeText: f.sizeText,
      mtime: new Date(f.mtime).toISOString(),
    })),
  };
  if (hits.length === 0) payload.hint = "no match / 没有命中: check the glob (only * and ? are wildcards), or point paths at another directory.";
  return payload;
}

/* ---------- 目录空间报告 ---------- */

export function diskReport({ paths, topN = 10 } = {}) {
  const startedAt = Date.now();
  const dirs = splitDirs(paths);
  const roots = dirs.length > 0 ? dirs.filter((d) => existsSync(d)) : ["."];
  if (roots.length === 0) return { ok: false, error: `directories not found / 目录都不存在: ${dirs.join(", ")}` };

  const n = clamp(topN, 1, 50, 10);
  const files = [];
  for (const root of roots) files.push(...collectFiles(root));

  const byExt = new Map();
  let totalBytes = 0;
  for (const f of files) {
    totalBytes += f.size;
    const cur = byExt.get(f.ext) ?? { count: 0, bytes: 0 };
    cur.count += 1;
    cur.bytes += f.size;
    byExt.set(f.ext, cur);
  }

  const extList = [...byExt.entries()]
    .map(([ext, v]) => ({ ext, count: v.count, bytes: v.bytes, size: fmtBytes(v.bytes) }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, n);

  const largest = [...files].sort((a, b) => b.size - a.size).slice(0, n)
    .map((f) => ({ path: f.path, size: fmtBytes(f.size), bytes: f.size, ext: f.ext }));

  const recent = [...files].sort((a, b) => b.mtime - a.mtime).slice(0, n)
    .map((f) => ({ path: f.path, size: fmtBytes(f.size), mtime: new Date(f.mtime).toISOString() }));

  return {
    ok: true,
    roots,
    files: files.length,
    totalBytes,
    totalSize: fmtBytes(totalBytes),
    byExt: extList,
    largest,
    recent,
    elapsedMs: Date.now() - startedAt,
  };
}

/* ---------- 重复文件查找 ---------- */

/** 流式哈希：大文件不整读进内存。 */
function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha1");
    const stream = createReadStream(file);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

export async function findDuplicates({ paths, minSize = 1, limit = 50 } = {}) {
  const startedAt = Date.now();
  const dirs = splitDirs(paths);
  const roots = dirs.length > 0 ? dirs.filter((d) => existsSync(d)) : ["."];
  if (roots.length === 0) return { ok: false, error: `directories not found / 目录都不存在: ${dirs.join(", ")}` };

  const min = clamp(minSize, 0, Number.MAX_SAFE_INTEGER, 1);
  const lim = clamp(limit, 1, 500, 50);

  const files = [];
  for (const root of roots) files.push(...collectFiles(root));

  const bySize = new Map();
  for (const f of files) {
    if (f.size < min) continue;
    const key = String(f.size);
    if (!bySize.has(key)) bySize.set(key, []);
    bySize.get(key).push(f);
  }

  const groups = [];
  let hashCount = 0;
  for (const [, bucket] of bySize) {
    if (bucket.length < 2) continue;
    const byHash = new Map();
    for (const f of bucket) {
      let h;
      try {
        h = await hashFile(f.path);
      } catch {
        continue;
      }
      hashCount += 1;
      if (!byHash.has(h)) byHash.set(h, []);
      byHash.get(h).push(f);
    }
    for (const [, same] of byHash) {
      if (same.length > 1) {
        groups.push({
          size: fmtBytes(same[0].size),
          bytes: same[0].size,
          files: same.map((f) => f.path),
          wastedBytes: same[0].size * (same.length - 1),
        });
      }
    }
  }

  groups.sort((a, b) => b.wastedBytes - a.wastedBytes);
  const returned = groups.slice(0, lim);
  const wastedTotal = groups.reduce((s, g) => s + g.wastedBytes, 0);
  return {
    ok: true,
    roots,
    scannedFiles: files.length,
    hashedFiles: hashCount,
    duplicateGroups: groups.length,
    returned: returned.length,
    totalWastedBytes: wastedTotal,
    totalWastedSize: fmtBytes(wastedTotal),
    groups: returned.map((g) => ({ ...g, wastedSize: fmtBytes(g.wastedBytes) })),
    elapsedMs: Date.now() - startedAt,
  };
}
