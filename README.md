# dsh-file-tools

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 用的**文件工具箱**：本地全文搜索、按文件名查找、目录空间报告、重复文件查找。只读、零依赖、纯本地。

## 为什么装它

- 想找一段代码或笔记，只记得几个字？`file_search` 在代码目录、桌面、下载里一次搜完，直接告诉你文件和行号
- 某个目录突然变大了，不知道谁吃的？`disk_report` 按类型、大小、最近修改给你列清楚
- 只记得文件叫什么、不知道扔哪了？`find_files` 用 `*.log`、`报告*.docx` 这样的通配符按名字找，不用打开内容
- 同一个文件存了好几份，白白占空间？`find_duplicates` 按内容哈希找出真重复，按浪费空间排序

全部只读——只查不删，清理前你自己拍板。

## 工具

### `file_search`
在常用目录里全文搜索文本文件：

- 默认目录：Windows `D:\Code` / 桌面 / 下载 / DSH 工作区；macOS/Linux `~/Code` / 桌面 / 下载 / `~/Projects`
- 跳过：`.git`、`node_modules`、`__pycache__`、虚拟环境、构建产物、隐藏目录、二进制文件
- 返回：命中文件、行号、上下文（带 `→` 标记）

参数：`query`（必填）、`paths`、`ext`、`limit`（1..100，默认 20）、`maxHitsPerFile`（1..20，默认 3）、`context`（0..3，默认 0）。

多个关键词时要求**全部出现在同一文件**（AND 语义），例如 `for 循环` 只命中同时含两个词的文件。

编码：自动识别 UTF-8（含 BOM）与 UTF-16LE/BE；不是 UTF-8 的文本会回退按 GBK 解码，所以中文 Windows 上那些老的 GBK txt / 日志也能搜到。

> 已知限制：如果文件是 Big5、Shift-JIS 这类既非 UTF-8 也非 GBK 的编码，可能解出乱码——这类文件建议先用 `file`/`uchardet` 确认编码。

### `find_files`
按**文件名**找文件，不读内容：

- 通配符只支持 `*`（任意长度）和 `?`（单个字符），例如 `*.log`、`2024-??.csv`、`报告*.docx`
- 多个模式用逗号或分号分隔；模式里带路径分隔符时匹配完整路径
- 可选：扩展名过滤、只找最近 N 天改过的、按修改时间 / 名称 / 大小排序

参数：`pattern`（必填）、`paths`、`ext`、`newerThanDays`、`limit`（1..500，默认 50）、`sort`（`mtime` 最新优先，默认；`name`；`size` 最大优先）。

### `disk_report`
目录空间报告：

- 文件数与总大小
- 按扩展名分组（数量 + 体积）
- 最大的文件 top N
- 最近修改 top N

参数：`paths`（默认当前目录）、`topN`（1..50，默认 10）。

### `find_duplicates`
查找内容完全相同的文件：按大小分组 → 同大小算 SHA-1 → 返回重复组（按浪费空间排序）。

参数：`paths`（默认当前目录）、`minSize`（默认 1，跳过空文件）、`limit`（1..500，默认 50）。

## 示例

```text
file_search(query="循环", limit=5, context=1)
```

```text
find_files(pattern="*.log", newerThanDays=7, limit=20)
```

```text
disk_report(paths="D:\\Code", topN=10)
```

```text
find_duplicates(paths="D:\\Code;D:\\Docs", minSize=1024)
```

返回示例（disk_report 节选）：

```json
{
  "ok": true,
  "files": 124,
  "totalSize": "3.2 MB",
  "byExt": [
    { "ext": ".py", "count": 60, "bytes": 2100000, "size": "2.0 MB" }
  ],
  "largest": [{ "path": "D:\\Code\\learning-dashboard.html", "size": "20.5 KB" }]
}
```

## 安装

```bash
dsh plugin add dsh-file-tools
```

或本地 link：

```bash
dsh plugin --profile <profile> add link:/path/to/dsh-file-tools
```

装好后把 `dsh-file-tools` 加进 profile `package.json` 的 `dsh.profile.bundles`，改一下 `cordis.patch.yml` 触发热加载。

## 插件索引

本仓库自带一份格式 1 的插件索引：`market/index.json`。在 DSH 里打开 **插件**，在**实验性插件**下开启**自定义插件索引**，然后在**发现**标签页添加这个地址：

```text
https://cdn.jsdelivr.net/gh/li1378380/dsh-file-tools@main/market/index.json
```

添加后即可在「发现」里看到本插件、一键安装 `dsh-file-tools@0.2.3`。

## 安全说明

- **只读**：四个工具都不写入、不移动、不删除任何文件
- **纯本地**：不联网、不上报、不调用第三方服务
- **零依赖**：装插件不会额外拉任何运行时依赖

## 遇到问题怎么办

- 装不上 / 报错 / 结果不对：去 [Issues](https://github.com/li1378380/dsh-file-tools/issues) 提一条，附上系统、Node 版本和出错时的那段输出。
- 想加什么工具：同样在 Issues 里说，别客气。

## 相关插件

目前 `li1378380` 名下只发布了这一个包，暂无同系列插件。

## AI 生成声明

本插件由 DSH agent 编写，经本地测试后使用；测试见 `scripts/test.mjs`。
