import { execaCommand } from "execa";

import { extractJSONObject } from "../../lib/porcelain/json.ts";

export interface CommandProviderOptions {
  command?: string;
  timeoutMs?: number;
}

export interface CommandProviderResult {
  data: Record<string, unknown>;
  inputTokens: number;
  outputTokens: number;
  stderr: string;
}

function providerTimeoutMs(explicit?: number): number {
  if (explicit !== undefined) return explicit;
  const configured = Number.parseInt(process.env.PORCELAIN_PROVIDER_TIMEOUT_MS ?? "", 10);
  return Number.isFinite(configured) && configured > 0 ? configured : 120000;
}

export async function callCommandProvider(prompt: string, options: CommandProviderOptions = {}): Promise<CommandProviderResult> {
  const command = options.command ?? process.env.PORCELAIN_LLM_COMMAND;
  if (!command?.trim()) {
    throw new Error("Missing command provider command. Set PORCELAIN_LLM_COMMAND or pass --command.");
  }

  try {
    const result = await execaCommand(command, {
      input: prompt,
      shell: true,
      timeout: providerTimeoutMs(options.timeoutMs),
    });
    return {
      data: extractJSONObject(result.stdout),
      inputTokens: 0,
      outputTokens: 0,
      stderr: result.stderr,
    };
  } catch (err) {
    const error = err as Error & { stderr?: string; shortMessage?: string };
    const detail = [error.shortMessage, error.stderr].filter(Boolean).join("\n");
    throw new Error(detail || error.message);
  }
}
