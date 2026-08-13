import { readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { OtpEntry } from "../../src/shared/types.js";
import { decryptJson, encryptJson, type Envelope } from "../security/crypto-store.js";
import { ensurePrivateDirectory, writePrivateFile } from "../security/permissions.js";

export class EncryptedFileStore {
  constructor(private readonly path: string, private readonly key: Buffer) {}
  async read(): Promise<OtpEntry[]> { try { return decryptJson<OtpEntry[]>(JSON.parse(await readFile(this.path, "utf8")) as Envelope, this.key); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw new Error("store_read_failed"); } }
  async write(entries: OtpEntry[]): Promise<void> { await ensurePrivateDirectory(dirname(this.path)); await writePrivateFile(this.path, JSON.stringify(encryptJson(entries, this.key))); }
}
