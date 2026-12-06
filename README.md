# dsh-file-tools

[English](README.md) | [简体中文](README.zh-CN.md)

A **file toolbox** for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness): local full-text search, find-by-filename, directory space reports, and duplicate-file detection. Read-only, zero-dependency, fully local.

## Why install it

- Hunting for a snippet of code or a note but only remember a few words? `file_search` searches your code directories, Desktop and Downloads in one pass and returns files with line numbers.
- A folder suddenly ballooned and you don't know what ate the space? `disk_report` breaks it down by extension, size and last-modified time.
- Only remember the file name, not where it lives? `find_files` matches names with globs such as `*.log` or `report*.docx` without opening contents.
- The same file saved in several places? `find_duplicates` hashes contents to find real duplicates and sorts them by wasted space.

Everything is read-only — it inspects, never deletes. You decide what to clean.

## Tools

### `file_search`

Full-text search over text files in common directories:

- Default directories: Windows `D:\Code` / Desktop / Downloads / the DSH workspace; macOS and Linux `~/Code` / Desktop / Downloads / `~/Projects`
- Skipped: `.git`, `node_modules`, `__pycache__`, virtual environments, build output, hidden directories, binary files
- Returns: matching files, line numbers, context (marked with `→`)

Parameters: `query` (required), `paths`, `ext`, `limit` (1..100, default 20), `maxHitsPerFile` (1..20, default 3), `context` (0..3, default 0), `encoding` (force a decoder), `maxFiles` (scan cap, default 200000), `followSymlinks` (follow directory links, default off).

Results also report `skippedUnreadable`, `skippedLinks` and `hitScanLimit` so you can tell incomplete scans from empty ones.

Encoding: BOM is honoured (UTF-8/UTF-16), pure ASCII takes a fast path, and strict UTF-8 is tried next. Otherwise the text is decoded as **GBK / Big5 / Shift-JIS** and the best-scoring result wins (CJK ratio, common-character ratio, replacement/control characters penalised).

- Every hit carries an `encoding` field so you can see which decoder won.
- Pass `encoding` (e.g. `"big5"`) to force one when the guess is wrong.
- Short text can be genuinely ambiguous between GBK and Big5; auto-detection is best-effort, not a guarantee.

### `find_files`

Finds files by **name** without reading contents:

- Wildcards: `*` and `?` only, e.g. `*.log`, `2024-??.csv`, `report*.docx`
- Separate multiple patterns with commas or semicolons; patterns containing a path separator match the full path
- Optional: extension filter, modified within the last N days, sort by mtime / name / size

Parameters: `pattern` (required), `paths`, `ext`, `newerThanDays`, `limit` (1..500, default 50), `sort` (`mtime` newest first, default; `name`; `size` largest first), `maxFiles`, `followSymlinks`.

### `disk_report`

Directory space report:

- File count and total size
- Grouped by extension (count + bytes)
- Largest files, top N
- Most recently modified, top N

Parameters: `paths` (default: current directory), `topN` (1..50, default 10).

### `find_duplicates`

Finds files with identical content: group by size → SHA-1 within each size group → return duplicate groups sorted by wasted space.

Parameters: `paths` (default: current directory), `minSize` (default 1, skips empty files), `limit` (1..500, default 50).

## Examples

```text
file_search(query="cache", limit=5, context=1)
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

Sample output (excerpt of `disk_report`):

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

## Install

```bash
dsh plugin add dsh-file-tools
```

Or link a local checkout:

```bash
dsh plugin --profile <profile> add link:/path/to/dsh-file-tools
```

After installing, list `dsh-file-tools` under `dsh.profile.bundles` in the profile `package.json` and touch `cordis.patch.yml` to trigger a hot reload.

## Plugin index

The repository ships a format-1 plugin index at `market/index.json`. In DSH, open **Plugins**, switch on **Custom plugin indexes** under **Experimental plugins**, then add this URL on the **Discover** tab:

```text
https://cdn.jsdelivr.net/gh/li1378380/dsh-file-tools@main/market/index.json
```

Once added, install `dsh-file-tools@0.3.0` from the **Discover** tab.

## Safety

- Read-only: none of the four tools writes, moves or deletes anything.
- Local only: no network access, no telemetry, no third-party services.
- Zero runtime dependencies: nothing is installed besides the plugin itself.

## Troubleshooting

- Install errors, wrong results or crashes: open an [issue](https://github.com/li1378380/dsh-file-tools/issues) with your OS, Node version and the failing output.
- Feature requests are welcome in the same place.

## Related plugins

No sibling plugins are published yet; this is currently the only package published under the `li1378380` npm scope.

## AI-generated disclosure

This plugin was written by a DSH agent and used after local testing; tests live in `scripts/test.mjs`.
