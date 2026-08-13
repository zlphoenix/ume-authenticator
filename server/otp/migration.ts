import type { ParsedOtpEntry } from "./types.js";
import { validateEntry } from "./parse.js";

function readVarint(bytes: Uint8Array, offset: number): [number, number] {
  let value = 0; let shift = 0;
  while (offset < bytes.length && shift < 35) {
    const part = bytes[offset++]; value |= (part & 0x7f) << shift;
    if (!(part & 0x80)) return [value, offset]; shift += 7;
  }
  throw new Error("invalid_migration_varint");
}

function decodeBase64(value: string): Uint8Array {
  const raw = decodeURIComponent(new URL(value).searchParams.get("data") || "");
  return Uint8Array.from(Buffer.from(raw, "base64"));
}

export function parseMigrationUri(input: string): ParsedOtpEntry[] {
  if (!input.startsWith("otpauth-migration://")) throw new Error("invalid_migration_scheme");
  const bytes = decodeBase64(input);
  const result: ParsedOtpEntry[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const [tag, next] = readVarint(bytes, offset); offset = next;
    const field = tag >> 3; const wire = tag & 7;
    if (field !== 1 || wire !== 2) throw new Error("invalid_migration_payload");
    const [length, afterLength] = readVarint(bytes, offset); offset = afterLength;
    const entry = bytes.slice(offset, offset + length); offset += length;
    if (entry.length !== length) throw new Error("invalid_migration_length");
    result.push(parseMigrationEntry(entry));
  }
  return result;
}

function parseMigrationEntry(bytes: Uint8Array): ParsedOtpEntry {
  let offset = 0; const strings: string[] = []; const enums: number[] = [];
  while (offset < bytes.length) {
    const [tag, next] = readVarint(bytes, offset); offset = next;
    const field = tag >> 3; const wire = tag & 7;
    if (wire === 2) { const [length, after] = readVarint(bytes, offset); offset = after; strings[field] = Buffer.from(bytes.slice(offset, offset + length)).toString("utf8"); offset += length; }
    else if (wire === 0) { const [value, after] = readVarint(bytes, offset); offset = after; enums[field] = value; }
    else throw new Error("invalid_migration_field");
  }
  const secret = Buffer.from(strings[1] || "", "binary").toString("base64").replace(/=+$/, "");
  const type = enums[6] === 1 ? "hotp" : "totp";
  return validateEntry({ name: strings[2] || strings[3] || "Imported account", issuer: strings[3] || "", account: strings[2] || "", secret, type, algorithm: (["SHA1", "SHA1", "SHA256", "SHA512"][enums[4] || 1] || "SHA1") as "SHA1" | "SHA256" | "SHA512", digits: (enums[5] === 2 ? 8 : 6) as 6 | 8, period: 30, counter: enums[7] || 0 });
}
