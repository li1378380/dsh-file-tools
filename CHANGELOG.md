# Changelog

## 0.3.1 - 2026-12-17

- 兼容性：`engines.dsh` 与 `peerDependencies["@deepseek-ai/dsh-tools"]` 放宽到 `>=0.2.2-rc.1 <0.4.0-0`，支持 DSH 0.3.x（0.3.0 之前卡在 `<0.3.0-0`）。

## 0.3.0 - 2026-12-06

- 编码：非 UTF-8 文件改为多编码打分（GBK / Big5 / Shift-JIS），不再一律按 GBK 解，降低乱码误判。
- `file_search` 新增 `encoding` 参数，可强制指定编码；每条命中结果带 `encoding` 字段，说明这条是按什么编码解出来的。
- 扫描控制：两个搜索工具都新增 `maxFiles`（扫描上限，默认 200000）与 `followSymlinks`（跟随目录链接/ junction，默认关，用 realpath 防环）。
- 结果可观测：新增 `skippedUnreadable`（读不到而跳过的文件数）、`skippedLinks`（未跟随的链接数）、`hitScanLimit`（是否撞到扫描上限，结果可能不全）。
- 测试：新增编码（Big5/Shift-JIS）、显式编码、扫描上限、链接跟随与防环等 9 项。
- 国际化：`README.md` 改为英文（npm 页面默认显示这个），中文版移到 `README.zh-CN.md`，两边顶部都有语言切换；`package.json` 描述改为英文并补 `author`；工具返回的提示与错误统一改成中英双语；无扩展名文件的 `ext` 标记改为 `(no-ext)`。

## 0.2.3 - 2026-12-06

- 新增 `find_files`：按文件名（glob `*` / `?`）查找，支持多个模式、扩展名过滤、最近 N 天、按名称/大小/时间排序。只读、不读内容。
- `file_search` 支持非 UTF-8 文本：自动识别 UTF-8（含 BOM）与 UTF-16LE/BE，其余回退 GBK 解码，修复中文 Windows 上 GBK 日志搜不到的问题。
- 纯 ASCII 文件走快速路径，性能与 0.2.2 持平（实测 0.99x / 1.00x）。
- 修复：二进制判定先看 UTF-16 BOM，避免把 UTF-16 文本当二进制跳过。
- 测试新增 10 项编码与 `find_files` 用例；`engines.dsh` 上限放宽到 `<0.3.0-0`（原来卡在 `<0.2.3-0`，宿主一升级就装不上）。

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
