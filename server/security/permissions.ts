import { chmod, mkdir, open, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";

export async function ensurePrivateDirectory(path: string) { await mkdir(path, { recursive: true, mode: 0o700 }); await chmod(path, 0o700); }
export async function writePrivateFile(path: string, data: string) {
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`; await writeFile(temporary, data, { mode: 0o600 }); await chmod(temporary, 0o600);
  const handle = await open(temporary, "r+"); await handle.sync(); await handle.close(); await rename(temporary, path); await chmod(path, 0o600);
}
export async function removePrivateFile(path: string) { try { await unlink(path); } catch { /* absent */ } }
export { dirname };
