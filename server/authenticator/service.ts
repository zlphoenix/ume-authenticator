import { authenticator, hotp } from "otplib";
import type { EntryDto, OtpEntry } from "../../src/shared/types.js";
import type { ParsedOtpEntry } from "../otp/types.js";

export class AuthenticatorService {
  constructor(private entries: OtpEntry[] = []) {}
  loadEntries(entries: OtpEntry[]) { this.entries = entries; }
  listEntries(): EntryDto[] { return this.entries.map((entry) => this.dto(entry)); }
  importEntries(entries: ParsedOtpEntry[]) { for (const entry of entries) this.entries.push({ ...entry, name: entry.name }); return this.listEntries(); }
  renameEntry(id: string, name: string) { const entry = this.require(id); entry.name = name.trim().slice(0, 256); return this.dto(entry); }
  deleteEntry(id: string) { this.entries = this.entries.filter((entry) => entry.id !== id); }
  getEntries() { return this.entries; }
  getCurrentCodes(): EntryDto[] { return this.entries.map((entry) => this.dto(entry)); }
  private dto(entry: OtpEntry): EntryDto { const now = Math.floor(Date.now() / 1000); const period = entry.period ?? 30; const code = entry.type === "hotp" ? hotp.generate(entry.secret, entry.counter ?? 0) : authenticator.generate(entry.secret); const { secret: _secret, ...safe } = entry; return { ...safe, code, remaining: entry.type === "hotp" ? 0 : period - (now % period) }; }
  private require(id: string) { const found = this.entries.find((entry) => entry.id === id); if (!found) throw new Error("entry_not_found"); return found; }
}
