import { readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { DEFAULT_GROUP_ID, type AuthenticatorDocumentV2, type AuthenticatorGroup, type OtpEntry } from "../../src/shared/types.js";
import { decryptJson, encryptJson, type Envelope } from "../security/crypto-store.js";
import { ensurePrivateDirectory, writePrivateFile } from "../security/permissions.js";

export class EncryptedFileStore {
  constructor(private readonly path: string, private readonly key: Buffer) {}
  async read(): Promise<AuthenticatorDocumentV2> {
    try {
      return normalizeDocument(decryptJson<unknown>(JSON.parse(await readFile(this.path, "utf8")) as Envelope, this.key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyDocument();
      throw new Error("store_read_failed");
    }
  }
  async write(document: AuthenticatorDocumentV2): Promise<void> {
    const safe = normalizeDocument(document);
    await ensurePrivateDirectory(dirname(this.path));
    await writePrivateFile(this.path, JSON.stringify(encryptJson(safe, this.key)));
  }
}

export const defaultGroup = (): AuthenticatorGroup => ({ id: DEFAULT_GROUP_ID, name: "默认分组", collapsed: false });
export const emptyDocument = (): AuthenticatorDocumentV2 => ({ version: 2, groups: [defaultGroup()], entries: [] });

function normalizeDocument(value: unknown): AuthenticatorDocumentV2 {
  if (Array.isArray(value)) return { version: 2, groups: [defaultGroup()], entries: value.map((entry) => normalizeEntry(entry, new Set([DEFAULT_GROUP_ID]), DEFAULT_GROUP_ID)) };
  if (!value || typeof value !== "object") throw new Error("invalid_document");
  const candidate = value as Partial<AuthenticatorDocumentV2>;
  if (candidate.version !== 2 || !Array.isArray(candidate.groups) || !Array.isArray(candidate.entries)) throw new Error("invalid_document");
  const groupIds = new Set<string>();
  const groups = candidate.groups.map((group) => {
    if (!group || typeof group.id !== "string" || !group.id.trim() || group.id.length > 256 || groupIds.has(group.id) || typeof group.name !== "string" || !group.name.trim() || group.name.length > 256 || typeof group.collapsed !== "boolean") throw new Error("invalid_document");
    groupIds.add(group.id);
    return { id: group.id, name: group.name, collapsed: group.collapsed };
  });
  const defaults = groups.filter((group) => group.id === DEFAULT_GROUP_ID && group.name === "默认分组");
  if (defaults.length !== 1) throw new Error("invalid_document");
  const entries = candidate.entries.map((entry) => normalizeEntry(entry, groupIds));
  return { version: 2, groups, entries };
}

function normalizeEntry(value: unknown, groupIds: Set<string>, fallbackGroupId?: string): OtpEntry {
  if (!value || typeof value !== "object") throw new Error("invalid_document");
  const entry = value as Partial<OtpEntry>; const groupId = fallbackGroupId ?? entry.groupId;
  if (typeof entry.id !== "string" || !entry.id || typeof entry.name !== "string" || typeof entry.issuer !== "string" || typeof entry.account !== "string" || typeof entry.secret !== "string" || !entry.secret || (entry.type !== "totp" && entry.type !== "hotp") || !["SHA1", "SHA256", "SHA512"].includes(entry.algorithm || "") || (entry.digits !== 6 && entry.digits !== 8) || typeof groupId !== "string" || !groupIds.has(groupId)) throw new Error("invalid_document");
  if (entry.period !== undefined && (!Number.isInteger(entry.period) || entry.period <= 0)) throw new Error("invalid_document");
  if (entry.counter !== undefined && (!Number.isInteger(entry.counter) || entry.counter < 0)) throw new Error("invalid_document");
  return { ...entry, groupId } as OtpEntry;
}
