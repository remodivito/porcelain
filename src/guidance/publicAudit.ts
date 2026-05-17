import fs from "node:fs";
import path from "node:path";

export interface PublicAuditResult {
  ok: boolean;
  checked_files: number;
  failures: string[];
  warnings: string[];
}

const REQUIRED_FILES = [
  "README.md",
  "LICENSE",
  "docs/product-spec.md",
  "docs/case-study.md",
  "docs/architecture.md",
  "docs/responsible-use.md",
  "docs/profile-authoring.md",
  "docs/demo-script.md",
  "docs/retail-price-monitor-demo.md",
  "profiles/retail-price-monitor-demo/profile.md",
  "profiles/retail-price-monitor-demo/profile.json",
  "examples/synthetic/seed-prospects.csv",
  "examples/synthetic/mock-provider.cjs",
];

const SCAN_ROOTS = [
  "README.md",
  "docs",
  "examples",
  "goals",
  "profiles",
  "src",
  "lib",
  "prompts",
  "package.json",
];

const BANNED_PATTERNS: Array<[RegExp, string]> = [
  [/PRIVATE KEY|client_email|@gmail/i, "credential or private-email marker"],
];

function walkFiles(target: string): string[] {
  if (!fs.existsSync(target)) return [];
  const stat = fs.statSync(target);
  if (stat.isFile()) return [target];
  return fs.readdirSync(target, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(target, entry.name);
    if (entry.isDirectory()) return walkFiles(fullPath);
    return entry.isFile() ? [fullPath] : [];
  });
}

export function runPublicAudit(cwd = process.cwd()): PublicAuditResult {
  const failures: string[] = [];

  for (const required of REQUIRED_FILES) {
    if (!fs.existsSync(path.join(cwd, required))) failures.push(`Missing required public artifact: ${required}`);
  }

  const files = SCAN_ROOTS.flatMap((root) => walkFiles(path.join(cwd, root)))
    .filter((file) => !file.includes(`${path.sep}examples${path.sep}output${path.sep}`))
    .filter((file) => path.relative(cwd, file) !== path.join("src", "guidance", "publicAudit.ts"));

  for (const file of files) {
    const relative = path.relative(cwd, file);
    const text = fs.readFileSync(file, "utf8");
    for (const [pattern, label] of BANNED_PATTERNS) {
      if (pattern.test(text)) failures.push(`${relative}: contains ${label}`);
    }
  }

  return {
    ok: failures.length === 0,
    checked_files: files.length,
    failures,
    warnings: [
      "Publish from a fresh public repository or cleaned copy; do not upload private history.",
      "Remove ignored local runtime folders such as exports, secrets, node_modules, and .env before packaging.",
    ],
  };
}

export function renderPublicAudit(result: PublicAuditResult): string {
  return [
    result.ok ? "Public audit: OK" : "Public audit: FAILED",
    `Checked files: ${result.checked_files}`,
    ...(result.failures.length > 0 ? ["Failures:", ...result.failures.map((failure) => `- ${failure}`)] : []),
    "Warnings:",
    ...result.warnings.map((warning) => `- ${warning}`),
  ].join("\n");
}
