import { randomUUID } from "node:crypto";
import { HashAlgorithms, KeyEncodings } from "@otplib/core";
import { authenticator, hotp } from "otplib";
import { DEFAULT_GROUP_ID, type AuthenticatorDocumentV2, type AuthenticatorGroup, type EntryDto, type OtpEntry } from "../../src/shared/types.js";
import type { ParsedOtpEntry } from "../otp/types.js";
import { emptyDocument } from "../store/file-store.js";

export type EntryDisplayPatch = Partial<Pick<OtpEntry, "name" | "issuer" | "account">>;

export class AuthenticatorService {
  private documentState: AuthenticatorDocumentV2;
  constructor(entries: OtpEntry[] = []) { this.documentState = { ...emptyDocument(), entries: entries.map((entry) => ({ ...entry, groupId: entry.groupId || DEFAULT_GROUP_ID })) }; }

  load(document: AuthenticatorDocumentV2) { this.documentState = copyDocument(document); }
  listEntries(): EntryDto[] { return this.documentState.entries.map((entry) => this.dto(entry)); }
  getCurrentCodes(): EntryDto[] { return this.listEntries(); }
  getCurrentCode(id: string): EntryDto {
    const entries = this.documentState.entries.filter((entry) => entry.id === id);
    if (entries.length !== 1) throw new Error("entry_not_found");
    return this.dto(entries[0]);
  }
  getEntries() { return this.documentState.entries.map((entry) => ({ ...entry })); }
  document() { return copyDocument(this.documentState); }
  listGroups() { return this.documentState.groups.map((group) => ({ ...group })); }
  importEntries(entries: ParsedOtpEntry[], groupId = DEFAULT_GROUP_ID) {
    const group = this.requireGroup(groupId);
    if (!entries.length) throw new Error("empty_import");
    for (const entry of entries) this.documentState.entries.push({ ...entry, groupId });
    group.collapsed = false;
    return this.listEntries();
  }
  createGroup(name: string): AuthenticatorGroup { const group = { id: randomUUID(), name: validDisplay(name), collapsed: false }; this.documentState.groups.push(group); return { ...group }; }
  renameGroup(id: string, name: string): AuthenticatorGroup { if (id === DEFAULT_GROUP_ID) throw new Error("default_group_protected"); const group = this.requireGroup(id); group.name = validDisplay(name); return { ...group }; }
  deleteGroup(id: string) { if (id === DEFAULT_GROUP_ID) throw new Error("default_group_protected"); this.requireGroup(id); for (const entry of this.documentState.entries) if (entry.groupId === id) entry.groupId = DEFAULT_GROUP_ID; this.documentState.groups = this.documentState.groups.filter((group) => group.id !== id); }
  setGroupCollapsed(id: string, collapsed: boolean): AuthenticatorGroup { if (typeof collapsed !== "boolean") throw new Error("invalid_group"); const group = this.requireGroup(id); group.collapsed = collapsed; return { ...group }; }
  updateEntry(id: string, patch: EntryDisplayPatch): EntryDto { const entry = this.require(id); const fields: Array<keyof EntryDisplayPatch> = ["name", "issuer", "account"]; if (!fields.some((field) => patch[field] !== undefined)) throw new Error("invalid_entry"); const values = Object.fromEntries(fields.filter((field) => patch[field] !== undefined).map((field) => [field, validDisplay(patch[field] as string)])) as EntryDisplayPatch; Object.assign(entry, values); return this.dto(entry); }
  renameEntry(id: string, name: string) { return this.updateEntry(id, { name }); }
  moveEntry(id: string, groupId: string) { const entry = this.require(id); this.requireGroup(groupId); entry.groupId = groupId; return this.dto(entry); }
  deleteEntry(id: string) { this.require(id); this.documentState.entries = this.documentState.entries.filter((entry) => entry.id !== id); }
  private dto(entry: OtpEntry): EntryDto {
    const epoch = Date.now();
    const period = entry.period ?? 30;
    const algorithm = HashAlgorithms[entry.algorithm];
    const digits = entry.digits;
    // Imports prefer Base32 when the secret matches both supported encodings.
    const secret = /^[A-Z2-7]+=*$/i.test(entry.secret) ? authenticator.decode(entry.secret) : entry.secret;
    const generator = hotp.clone({ algorithm, digits, encoding: KeyEncodings.HEX });
    const counter = entry.type === "hotp" ? entry.counter ?? 0 : Math.floor(epoch / 1000 / period);
    const code = generator.generate(secret, counter);
    const remaining = entry.type === "hotp" ? 0 : period - (Math.floor(epoch / 1000) % period);
    const { secret: _secret, ...safe } = entry;
    return { ...safe, code, remaining };
  }
  private require(id: string) { const found = this.documentState.entries.find((entry) => entry.id === id); if (!found) throw new Error("entry_not_found"); return found; }
  private requireGroup(id: string) { const found = this.documentState.groups.find((group) => group.id === id); if (!found) throw new Error("group_not_found"); return found; }
}

function validDisplay(value: string) { const output = typeof value === "string" ? value.trim() : ""; if (!output || output.length > 256) throw new Error("invalid_entry"); return output; }
function copyDocument(document: AuthenticatorDocumentV2): AuthenticatorDocumentV2 { return { version: 2, groups: document.groups.map((group) => ({ ...group })), entries: document.entries.map((entry) => ({ ...entry })) }; }
