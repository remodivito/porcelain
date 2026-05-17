import fs from "node:fs/promises";
import path from "node:path";

export interface DoctorOptions {
  goal?: string;
  sheets?: boolean;
  cwd?: string;
  env?: Record<string, string | undefined>;
}

export interface DoctorCheck {
  name: string;
  ok: boolean;
  message: string;
  fix?: string;
}

export interface DoctorResult {
  ok: boolean;
  checks: DoctorCheck[];
  fixes: string[];
  exitCode: number;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function addCheck(checks: DoctorCheck[], check: DoctorCheck): void {
  checks.push(check);
}

export async function runDoctor(options: DoctorOptions = {}): Promise<DoctorResult> {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const checks: DoctorCheck[] = [];

  const packageJson = await exists(path.join(cwd, "package.json"));
  addCheck(checks, {
    name: "package.json",
    ok: packageJson,
    message: packageJson ? "package.json found." : "package.json missing.",
    fix: "Run doctor from the Porcelain repository root.",
  });

  for (const file of ["query-packs/balanced.yaml", "src/cli/index.ts", "src/goals/seedLeads.ts", "src/goals/enrichExisting.ts", "docs/goals.md"]) {
    const ok = await exists(path.join(cwd, file));
    addCheck(checks, {
      name: file,
      ok,
      message: ok ? `${file} found.` : `${file} missing.`,
      fix: `Restore or create ${file}.`,
    });
  }

  if (options.sheets || options.goal === "enrich-existing") {
    const sheetId = Boolean(env.GOOGLE_SHEET_ID);
    addCheck(checks, {
      name: "GOOGLE_SHEET_ID",
      ok: sheetId,
      message: sheetId ? "Google Sheet ID configured." : "Google Sheet ID missing.",
      fix: "Set GOOGLE_SHEET_ID or pass --sheet-id.",
    });

    const credentialsPath = env.GOOGLE_SHEETS_CREDENTIALS_PATH ?? "./secrets/google-service-account.json";
    const credentials = await exists(path.isAbsolute(credentialsPath) ? credentialsPath : path.join(cwd, credentialsPath));
    addCheck(checks, {
      name: "Google Sheets credentials",
      ok: credentials,
      message: credentials ? "Google Sheets credentials file found." : "Google Sheets credentials file missing.",
      fix: "Set GOOGLE_SHEETS_CREDENTIALS_PATH to a service-account JSON file shared with the target sheet.",
    });
  }

  const fixes = checks.filter((check) => !check.ok && check.fix).map((check) => String(check.fix));
  return {
    ok: checks.every((check) => check.ok),
    checks,
    fixes,
    exitCode: checks.every((check) => check.ok) ? 0 : 1,
  };
}

export function renderDoctorResult(result: DoctorResult): string {
  return [
    result.ok ? "Porcelain doctor: ready" : "Porcelain doctor: not ready",
    "",
    ...result.checks.map((check) => `${check.ok ? "OK" : "FAIL"} ${check.name}: ${check.message}`),
    ...(result.fixes.length > 0 ? ["", "Fixes:", ...result.fixes.map((fix) => `- ${fix}`)] : []),
  ].join("\n");
}
