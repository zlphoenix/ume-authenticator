import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { ensurePrivateDirectory, writePrivateFile } from "../security/permissions.js";

const hash = (value: string) => createHash("sha256").update(value).digest();

export class McpHttpToken {
  constructor(private readonly path: string) {}

  async rotate(): Promise<string> {
    const value = randomBytes(32).toString("base64url");
    await ensurePrivateDirectory(dirname(this.path));
    await writePrivateFile(this.path, `${hash(value).toString("hex")}\n`);
    return value;
  }

  async accepts(authorization: string | undefined): Promise<boolean> {
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? "");
    if (!match) return false;

    let record: string;
    try {
      record = (await readFile(this.path, "utf8")).trim();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }

    return /^[a-f0-9]{64}$/.test(record) && timingSafeEqual(Buffer.from(record, "hex"), hash(match[1]));
  }
}
