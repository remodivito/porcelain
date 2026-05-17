import type { ModelId, Provider } from "../../lib/types.ts";
import { callCommandProvider } from "./command.ts";

export interface ProviderCallOptions {
  provider: Provider;
  model: ModelId;
  prompt: string;
  command?: string;
}

export interface ProviderCallResult {
  data: Record<string, unknown>;
  inputTokens: number;
  outputTokens: number;
  stderr?: string;
}

export async function callProvider(options: ProviderCallOptions): Promise<ProviderCallResult> {
  if (options.provider !== "command") throw new Error("Porcelain only supports the command provider.");
  return callCommandProvider(options.prompt, { command: options.command });
}
