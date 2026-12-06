import { existsSync, readFileSync } from "node:fs";

const required = [
  "package.json",
  "cordis.patch.yml",
  "lib/index.mjs",
  "lib/core.mjs",
  "README.md",
  "README.zh-CN.md",
  "LICENSE",
  "CHANGELOG.md",
  "market/index.json",
];

let failures = 0;
function check(name, cond) {
  if (cond) console.log(`ok   ${name}`);
  else {
    failures += 1;
    console.error(`FAIL ${name}`);
  }
}

for (const f of required) check(`file ${f}`, existsSync(f));

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
check("name is dsh-file-tools", pkg.name === "dsh-file-tools");
check("version semver", /^\d+\.\d+\.\d+/.test(pkg.version));
check("license MIT", pkg.license === "MIT");
check("type module", pkg.type === "module");
check("main file exists", existsSync(pkg.main.replace(/^\.\//, "")));
check("files includes lib", Array.isArray(pkg.files) && pkg.files.includes("lib"));
check("files includes cordis.patch.yml", pkg.files?.includes("cordis.patch.yml"));
check("files includes LICENSE", pkg.files?.includes("LICENSE"));
check("dsh.bundle.patch", pkg.dsh?.bundle?.patch === "./cordis.patch.yml");
check("keywords >= 3", Array.isArray(pkg.keywords) && pkg.keywords.length >= 3);
check("engines.dsh declared", typeof pkg.engines?.dsh === "string" && pkg.engines.dsh.length > 0);
check("peer dsh-tools declared", typeof pkg.peerDependencies?.["@deepseek-ai/dsh-tools"] === "string");
check("homepage set", typeof pkg.homepage === "string" && pkg.homepage.includes("github.com"));
check("repository set", typeof pkg.repository?.url === "string");

const index = readFileSync("lib/index.mjs", "utf8");
check("apply exported", /export function apply\(ctx/.test(index));
check("defineTool used", /defineTool/.test(index));
for (const tool of ["file_search", "find_files", "disk_report", "find_duplicates"]) {
  check(`tool ${tool} registered`, index.includes(`"${tool}"`) || index.includes(`'${tool}'`));
}

const readme = readFileSync("README.md", "utf8");
check("README(EN) has Install", readme.includes("## Install"));
check("README(EN) has Tools", readme.includes("## Tools"));
check("README(EN) has Examples", readme.includes("## Examples"));
check("README(EN) has Troubleshooting", readme.includes("## Troubleshooting"));
check("README(EN) length > 2000", readme.length > 2000);
check("README(EN) has language switch", readme.includes("README.zh-CN.md"));

const readmeZh = readFileSync("README.zh-CN.md", "utf8");
check("README(zh) has 安装", readmeZh.includes("## 安装"));
check("README(zh) has 工具", readmeZh.includes("## 工具"));
check("README(zh) has 示例", readmeZh.includes("## 示例"));
check("README(zh) has 反馈指引", readmeZh.includes("## 遇到问题怎么办"));
check("README(zh) has language switch", readmeZh.includes("README.md"));

const market = JSON.parse(readFileSync("market/index.json", "utf8"));
check("market format is 1", market.format === 1);
check("market lists this package", market.plugins?.some((p) => p.name === pkg.name));
check("market version matches package", market.plugins?.[0]?.versions?.[0]?.version === pkg.version);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
