import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { userInfo } from "node:os";

const SERVICE = "ume-authenticator";
const ACCOUNT = process.env.USER || userInfo().username;

export interface KeychainRunner {
  (args: string[]): Promise<{ stdout: string; stderr: string }>;
}

const defaultRunner: KeychainRunner = async (args) => {
  const child = execFile("/usr/bin/security", args);
  let stdout = ""; let stderr = "";
  child.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
  child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
  const code = await new Promise<number>((resolve, reject) => { child.once("error", reject); child.once("close", (value: number | null) => resolve(value ?? 1)); });
  if (code !== 0) throw new Error(`keychain_command_failed:${code}:${stderr.slice(0, 80)}`);
  return { stdout, stderr };
};

export class KeychainStore {
  constructor(private readonly runner: KeychainRunner = defaultRunner) {}

  async getDataKey(): Promise<Buffer> {
    const result = await this.runner(["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"]);
    const value = Buffer.from(result.stdout.trim(), "base64");
    if (value.length !== 32) throw new Error("invalid_keychain_key");
    return value;
  }

  async getOrCreateDataKey(): Promise<Buffer> {
    try {
      return await this.getDataKey();
    } catch {
      const value = randomBytes(32);
      await this.runner(["add-generic-password", "-U", "-s", SERVICE, "-a", ACCOUNT, "-w", value.toString("base64")]);
      return value;
    }
  }

  async deleteDataKey(): Promise<void> {
    try { await this.runner(["delete-generic-password", "-s", SERVICE, "-a", ACCOUNT]); } catch { /* already absent */ }
  }
}
