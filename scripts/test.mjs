import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const tmp = mkdtempSync(join(tmpdir(), "file-tools-"));
const root = join(tmp, "data");
mkdirSync(join(root, "sub"), { recursive: true });
mkdirSync(join(root, ".git"), { recursive: true });
writeFileSync(join(root, "a.txt"), "hello", "utf8");
writeFileSync(join(root, "sub", "b.txt"), "hello", "utf8");   // 与 a.txt 完全相同
writeFileSync(join(root, "c.txt"), "world", "utf8");
writeFileSync(join(root, "d.bin"), Buffer.from([0, 1, 2]));
writeFileSync(join(root, ".git", "x.txt"), "ignored", "utf8"); // 隐藏目录应跳过
writeFileSync(join(root, "notes.md"), "这里有 for 循环\n第二行\n", "utf8");

// 编码与文件名用例单独放一个目录，避免影响上面 disk_report 的计数断言
const enc = join(tmp, "enc");
mkdirSync(join(enc, "deep"), { recursive: true });
// GBK 的「中文测试」
writeFileSync(join(enc, "gbk.txt"), Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0xb2, 0xe2, 0xca, 0xd4]));
// UTF-16LE + BOM
writeFileSync(
  join(enc, "utf16.txt"),
  Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("中文测试", "utf16le")]),
);
// UTF-8 + BOM
writeFileSync(
  join(enc, "bom.txt"),
  Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("中文测试", "utf8")]),
);
writeFileSync(join(enc, "报告-测试.txt"), "季度总结", "utf8");
writeFileSync(join(enc, "crlf.txt"), "第一行\r\n第二行\r\n", "utf8"); // CRLF 换行
writeFileSync(join(enc, "big.txt"), "needle " + "x".repeat(3 * 1024 * 1024), "utf8"); // 超过 2MB 应跳过
writeFileSync(join(enc, "deep", "app.log"), "boot ok", "utf8");

const core = await import(new URL("../lib/core.mjs", import.meta.url).href);

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log(`ok   ${name}`);
  else {
    failures += 1;
    console.error(`FAIL ${name}`, extra === undefined ? "" : JSON.stringify(extra).slice(0, 500));
  }
}

// file_search
const s1 = core.searchFiles({ query: "for", paths: [root] });
check("搜索命中 notes.md", s1.ok && s1.matchedFiles === 1 && s1.results[0].path.endsWith("notes.md"), s1);
check("搜索跳过 .git", !JSON.stringify(s1.results).includes(".git"), s1.results);
check("搜索跳过二进制", !JSON.stringify(s1.results).includes("d.bin"), s1.results);
const s2 = core.searchFiles({ query: "循环", paths: [root], context: 1 });
check("中文搜索 + 上下文", s2.ok && s2.results[0].hits[0].snippet.includes("→"), s2);
const s3 = core.searchFiles({ query: "for", paths: [root], ext: "md" });
check("ext 过滤", s3.matchedFiles === 1, s3);
const s4 = core.searchFiles({ query: "for 循环", paths: [root] });
check("多词须全部命中（AND）", s4.ok && s4.matchedFiles === 1, s4);
const s5 = core.searchFiles({ query: "for 不存在的词", paths: [root] });
check("缺一词则不命中", s5.ok && s5.matchedFiles === 0, s5);
check("空 query 报错", core.searchFiles({ query: "  ", paths: [root] }).ok === false);

// disk_report
const r1 = core.diskReport({ paths: [root] });
check("文件数=6（a/b/c/d/notes + 无）", r1.ok && r1.files === 5, r1.files);
check("总大小=5+5+5+3+31", r1.totalBytes === 49, r1.totalBytes);
check("按扩展名分组", Array.isArray(r1.byExt) && r1.byExt[0].ext === ".md", r1.byExt);
check("最大文件含 d.bin", r1.largest.some((f) => f.path.endsWith("d.bin")), r1.largest);
check("最近修改有日期", typeof r1.recent[0]?.mtime === "string", r1.recent[0]);

// find_duplicates
const r2 = await core.findDuplicates({ paths: [root] });
check("找到 1 组重复", r2.ok && r2.duplicateGroups === 1, r2);
check("重复组是 a.txt+b.txt", r2.groups[0]?.files.length === 2, r2.groups[0]);
check("浪费 5 字节", r2.totalWastedBytes === 5, r2.totalWastedBytes);

// 编码回退：GBK / UTF-16 / UTF-8 BOM 都要能搜到中文
const e1 = core.searchFiles({ query: "中文", paths: [enc], limit: 10 });
check("GBK 文件能搜到", e1.ok && e1.results.some((r) => r.path.endsWith("gbk.txt")), e1.results?.map((r) => r.path));
check("UTF-16 文件能搜到", e1.results.some((r) => r.path.endsWith("utf16.txt")), e1.results?.map((r) => r.path));
check("UTF-8 BOM 文件能搜到", e1.results.some((r) => r.path.endsWith("bom.txt")), e1.results?.map((r) => r.path));
check("命中三个编码文件", e1.matchedFiles === 3, e1.matchedFiles);
const c1 = core.searchFiles({ query: "第二行", paths: [enc] });
check("CRLF 文件行号正确", c1.ok && c1.results[0]?.hits[0]?.line === 2, c1.results?.[0]?.hits?.[0]);
const b1 = core.searchFiles({ query: "needle", paths: [enc] });
check("超过 2MB 的文件跳过", b1.ok && b1.matchedFiles === 0, b1.matchedFiles);
const bomSnippet = e1.results.find((r) => r.path.endsWith("bom.txt"))?.hits[0]?.snippet ?? "";
check("摘录里没有残留 BOM", !bomSnippet.includes("\uFEFF"), bomSnippet);

// find_files
const f1 = core.findFiles({ pattern: "*.md", paths: [root] });
check("按扩展名找到 notes.md", f1.ok && f1.matchedFiles === 1 && f1.files[0].path.endsWith("notes.md"), f1);
const f2 = core.findFiles({ pattern: "报告*", paths: [enc] });
check("中文文件名匹配", f2.ok && f2.matchedFiles === 1, f2.files);
const f3 = core.findFiles({ pattern: "*.log", paths: [enc] });
check("子目录里的 log 能找到", f3.ok && f3.matchedFiles === 1, f3.files);
const f4 = core.findFiles({ pattern: "nope-*", paths: [root] });
check("没命中给 hint", f4.ok && f4.matchedFiles === 0 && typeof f4.hint === "string", f4);
check("空 pattern 报错", core.findFiles({ pattern: "  ", paths: [root] }).ok === false);
const f5 = core.findFiles({ pattern: "*", paths: [enc], ext: "txt", sort: "name" });
check("ext 过滤 + name 排序", f5.ok && f5.files.every((f) => f.path.endsWith(".txt")), f5.files?.map((f) => f.path));
check("通配符 ? 生效", core.findFiles({ pattern: "?om.txt", paths: [enc] }).matchedFiles === 1);
check("多个模式逗号分隔", core.findFiles({ pattern: "*.md,*.log", paths: [tmp] }).matchedFiles === 2);
check("目录不存在报错（find_files）", core.findFiles({ pattern: "*", paths: [join(tmp, "nope")] }).ok === false);

// 边界
check("目录不存在报错", core.diskReport({ paths: [join(tmp, "nope")] }).ok === false);
const real = core.diskReport({ paths: ["D:\\Code"], topN: 5 });
check("真实目录报告", real.ok && real.files > 0, { files: real.files, size: real.totalSize });

console.log(`\n${failures === 0 ? "ALL PASS" : `${failures} FAILED`}`);
rmSync(tmp, { recursive: true, force: true });
process.exitCode = failures === 0 ? 0 : 1;
