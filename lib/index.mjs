import { defineTool } from "@deepseek-ai/dsh-tools";
import { diskReport, findDuplicates, findFiles, searchFiles } from "./core.mjs";

export const name = "dsh-file-tools";
export const inject = ["tools"];

const RENDER = (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 2) }];

function safe(fn) {
  return async (args) => {
    try {
      return fn(args);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

export function apply(ctx) {
  ctx.tools.register(
    defineTool({
      name: "file_search",
      description:
        "Full-text search across common local folders (Code dir, Desktop, Downloads, the DSH workspace by default). " +
        "Searches text files only (skips binaries, .git, node_modules), returns file paths with matched lines and optional context. " +
        "Read-only, zero-dependency, local only. Use it instead of hand-written find/grep commands when looking for local files or code.",
      parameters: {
        query: {
          type: "string",
          description: "Keywords separated by spaces (Chinese punctuation also works as a separator). Case-insensitive substring match.",
          required: true,
        },
        paths: {
          type: "string",
          description: "Optional: comma/semicolon-separated directories to search instead of the defaults.",
        },
        ext: {
          type: "string",
          description: 'Optional: comma-separated extensions to include, e.g. "py,md" (default: common text extensions).',
        },
        limit: {
          type: "integer",
          description: "Max matched files returned, 1..100. Default 20.",
        },
        maxHitsPerFile: {
          type: "integer",
          description: "Max snippets per file, 1..20. Default 3.",
        },
        context: {
          type: "integer",
          description: "Context lines around each hit, 0..3. Default 0.",
        },
        encoding: {
          type: "string",
          description: 'Optional: force a text encoding, e.g. "gbk", "big5", "shift_jis". Default: auto-detect.',
        },
        maxFiles: {
          type: "integer",
          description: "Max files to scan (default 200000). Lower it to bound very large trees; the result reports hitScanLimit.",
        },
        followSymlinks: {
          type: "boolean",
          description: "Follow symlinked/junction directories (cycle-safe via realpath). Default false.",
        },
      },
      output: { schema: { type: "json" }, render: RENDER },
      execute: safe((args) =>
        searchFiles({
          query: args.query,
          paths: args.paths,
          ext: args.ext,
          limit: args.limit,
          maxHitsPerFile: args.maxHitsPerFile,
          context: args.context,
          encoding: args.encoding,
          maxFiles: args.maxFiles,
          followSymlinks: args.followSymlinks,
        }),
      ),
    }),
  );

  ctx.tools.register(
    defineTool({
      name: "find_files",
      description:
        "Find files by file name with glob patterns (* and ?), without reading their contents. " +
        "Multiple patterns can be comma/semicolon separated. Optional extension filter, modified-within-N-days filter and sorting. " +
        "Read-only, zero-dependency, local only.",
      parameters: {
        pattern: {
          type: "string",
          description: 'Required glob, e.g. "*.log", "报告*.docx", "2024-??.csv". Only * and ? are wildcards; multiple patterns separated by comma or semicolon.',
          required: true,
        },
        paths: {
          type: "string",
          description: "Optional: comma/semicolon-separated directories to search instead of the defaults.",
        },
        ext: {
          type: "string",
          description: 'Optional: comma-separated extensions to include, e.g. "py,md" (default: no extension filter).',
        },
        newerThanDays: {
          type: "integer",
          description: "Optional: only files modified within the last N days (0 or omitted = no time filter).",
        },
        limit: {
          type: "integer",
          description: "Max matched files returned, 1..500. Default 50.",
        },
        sort: {
          type: "string",
          description: 'Optional sort order: "mtime" (newest first, default), "name", or "size" (largest first).',
        },
        maxFiles: {
          type: "integer",
          description: "Max files to scan (default 200000). Lower it to bound very large trees; the result reports hitScanLimit.",
        },
        followSymlinks: {
          type: "boolean",
          description: "Follow symlinked/junction directories (cycle-safe via realpath). Default false.",
        },
      },
      output: { schema: { type: "json" }, render: RENDER },
      execute: safe((args) =>
        findFiles({
          pattern: args.pattern,
          paths: args.paths,
          ext: args.ext,
          newerThanDays: args.newerThanDays,
          limit: args.limit,
          sort: args.sort,
          maxFiles: args.maxFiles,
          followSymlinks: args.followSymlinks,
        }),
      ),
    }),
  );

  ctx.tools.register(
    defineTool({
      name: "disk_report",
      description:
        "Directory space report: counts files and total size under given directories, groups by extension, lists the largest files and the most recently modified ones. Read-only, local only. Skips .git/node_modules and hidden folders.",
      parameters: {
        paths: {
          type: "string",
          description: "Comma/semicolon-separated directories. Default: current working directory.",
        },
        topN: {
          type: "integer",
          description: "How many entries in each top list (extensions / largest / recent), 1..50. Default 10.",
        },
      },
      output: { schema: { type: "json" }, render: RENDER },
      execute: safe((args) => diskReport({ paths: args.paths, topN: args.topN })),
    }),
  );

  ctx.tools.register(
    defineTool({
      name: "find_duplicates",
      description:
        "Find duplicate files: group files by size, hash files of equal size (SHA-1), and return groups whose content is identical, ordered by wasted space. Read-only, local only. Useful before cleaning up disk space.",
      parameters: {
        paths: {
          type: "string",
          description: "Comma/semicolon-separated directories. Default: current working directory.",
        },
        minSize: {
          type: "integer",
          description: "Minimum file size in bytes to consider, default 1 (skip empty files).",
        },
        limit: {
          type: "integer",
          description: "Max duplicate groups returned, 1..500. Default 50.",
        },
      },
      output: { schema: { type: "json" }, render: RENDER },
      execute: safe((args) => findDuplicates({ paths: args.paths, minSize: args.minSize, limit: args.limit })),
    }),
  );
}
