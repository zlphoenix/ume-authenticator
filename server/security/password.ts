import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { dirname } from "node:path";
import { ensurePrivateDirectory, writePrivateFile } from "./permissions.js";

const scrypt = promisify(scryptCallback);
type PasswordRecord = { format: "ume-authenticator/password-v1"; salt: string; verifier: string };

export class PasswordVerifier {
  constructor(private readonly path: string) {}
  async verifyOrInitialize(password: string): Promise<boolean> {
    if (!password || password.length < 8) return false;
    let record: PasswordRecord | undefined;
    try { record = JSON.parse(await readFile(this.path, "utf8")) as PasswordRecord; } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("password_record_unreadable"); }
    if (!record) {
      const salt = randomBytes(16); const verifier = await this.derive(password, salt);
      await ensurePrivateDirectory(dirname(this.path));
      await writePrivateFile(this.path, JSON.stringify({ format: "ume-authenticator/password-v1", salt: salt.toString("base64"), verifier: verifier.toString("base64") } satisfies PasswordRecord));
      return true;
    }
    if (record.format !== "ume-authenticator/password-v1") return false;
    const expected = Buffer.from(record.verifier, "base64"); const actual = await this.derive(password, Buffer.from(record.salt, "base64"));
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
  private async derive(password: string, salt: Buffer) { return Buffer.from(await scrypt(password, salt, 32) as Buffer); }
}
