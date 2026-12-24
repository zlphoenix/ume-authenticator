import { randomUUID } from "node:crypto";
import { link, readdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { ensurePrivateDirectory, removePrivateFile, writePrivateFile } from "../security/permissions.js";

export const aliasSchema = z.string().max(64).regex(/^[a-z0-9][a-z0-9_-]*$/);

export class McpGrants {
  constructor(private readonly directory: string) {}

  async list(): Promise<{ alias: string; entryId: string }[]> {
    let files: string[];
    try {
      files = await readdir(this.directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }

    const grants = await Promise.all(files.sort().map(async (file) => {
      if (!file.endsWith(".json")) return undefined;
      const parsed = aliasSchema.safeParse(file.slice(0, -5));
      if (!parsed.success) return undefined;
      const alias = parsed.data;
      const entryId = await this.get(alias);
      return entryId === undefined ? undefined : { alias, entryId };
    }));
    return grants.filter((grant) => grant !== undefined);
  }

  async get(alias: string): Promise<string | undefined> {
    const path = this.path(alias);
    try {
      const entryId: unknown = JSON.parse(await readFile(path, "utf8"));
      if (typeof entryId !== "string" || !entryId) throw new Error("invalid_mcp_grant");
      return entryId;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  async allow(alias: string, entryId: string) {
    const path = this.path(alias);
    await ensurePrivateDirectory(this.directory);
    await writePrivateFile(path, JSON.stringify(entryId));
  }

  async allowNew(alias: string, entryId: string): Promise<boolean> {
    const path = this.path(alias);
    const temporary = join(this.directory, `${randomUUID()}.grant-tmp`);
    await ensurePrivateDirectory(this.directory);
    try {
      await writePrivateFile(temporary, JSON.stringify(entryId));
      await link(temporary, path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return (await this.get(alias)) === entryId;
      throw error;
    } finally {
      await removePrivateFile(temporary);
    }
  }

  async revoke(alias: string): Promise<boolean> {
    try {
      await unlink(this.path(alias));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  }

  private path(alias: string) {
    return join(this.directory, `${aliasSchema.parse(alias)}.json`);
  }
}
