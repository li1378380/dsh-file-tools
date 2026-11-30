# Changelog

## 0.2.2 - 2026-11-30

- 补齐发布所需文件：`LICENSE`、`README.en.md`、`CHANGELOG.md`、`scripts/selfcheck.mjs`。
- `package.json`：新增 `scripts.selfcheck`；`files` 增加 `LICENSE`、`CHANGELOG.md`、`README.en.md`，让 npm 包里带上许可证与更新记录。
- 新增 `market/index.json`：格式 1 的插件索引，可用「发现 / 自定义插件索引」添加（见 README「插件索引」段）。
- 无功能变更。

## 0.2.1 - 2026-11-28

- README 增加「为什么装它」介绍段，说明三个工具各自解决什么场景。
- 版本号升到 0.2.1；功能与 0.2.0 相同。
- 测试：`node scripts/test.mjs` 全部通过。

## 0.2.0 - 2026-11-27

- 首个版本：一次装上三个只读文件工具。
  - `file_search`：常用目录全文搜索，跳过 `.git` / `node_modules` / 虚拟环境 / 二进制文件，返回文件、行号与上下文。
  - `disk_report`：目录空间报告，按扩展名分组、列出最大与最新文件。
  - `find_duplicates`：按大小分组 → 同大小算 SHA-1，按浪费空间排序返回重复组。
- 只读、零运行时依赖，Windows / macOS / Linux 通用。
