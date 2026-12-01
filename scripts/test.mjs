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

// 边界
check("目录不存在报错", core.diskReport({ paths: [join(tmp, "nope")] }).ok === false);
const real = core.diskReport({ paths: ["D:\\Code"], topN: 5 });
check("真实目录报告", real.ok && real.files > 0, { files: real.files, size: real.totalSize });

console.log(`\n${failures === 0 ? "ALL PASS" : `${failures} FAILED`}`);
rmSync(tmp, { recursive: true, force: true });
process.exitCode = failures === 0 ? 0 : 1;
