import type { ParsedOtpEntry } from "./types.js";
import { validateEntry } from "./parse.js";

function readVarint(bytes: Uint8Array, offset: number): [number, number] {
  let value = 0; let shift = 0;
  while (offset < bytes.length && shift < 35) {
    const part = bytes[offset++]; value += (part & 0x7f) * (2 ** shift);
    if (!(part & 0x80)) return [value, offset]; shift += 7;
  }
  throw new Error("invalid_migration_varint");
}

function decodeBase64(value: string): Uint8Array {
  // URLSearchParams interprets literal Base64 "+" as a form-encoded space.
  const raw = decodeURIComponent(new URL(value.replaceAll("+", "%2B")).searchParams.get("data") || "");
  return Uint8Array.from(Buffer.from(raw, "base64"));
}

function encodeBase32(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let output = "";
  let value = 0;
  let bits = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

function checkedOffset(offset: number, length: number, total: number): number {
  const next = offset + length;
  if (!Number.isSafeInteger(next) || next > total) throw new Error("invalid_migration_length");
  return next;
}

export function parseMigrationUri(input: string): ParsedOtpEntry[] {
  if (!input.startsWith("otpauth-migration://")) throw new Error("invalid_migration_scheme");
  const bytes = decodeBase64(input);
  const result: ParsedOtpEntry[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const [tag, next] = readVarint(bytes, offset); offset = next;
    const field = tag >> 3; const wire = tag & 7;
    if (field === 1 && wire === 2) {
      const [length, afterLength] = readVarint(bytes, offset); offset = afterLength;
      const entry = bytes.slice(offset, offset + length); offset += length;
      if (entry.length !== length) throw new Error("invalid_migration_length");
      result.push(parseMigrationEntry(entry));
      continue;
    }
    if (wire === 0) { [, offset] = readVarint(bytes, offset); continue; }
    if (wire === 1) { offset = checkedOffset(offset, 8, bytes.length); continue; }
    if (wire === 2) { const [length, afterLength] = readVarint(bytes, offset); offset = checkedOffset(afterLength, length, bytes.length); continue; }
    if (wire === 5) { offset = checkedOffset(offset, 4, bytes.length); continue; }
    throw new Error("invalid_migration_payload");
  }
  if (!result.length) throw new Error("invalid_migration_payload");
  return result;
}

function parseMigrationEntry(bytes: Uint8Array): ParsedOtpEntry {
  let offset = 0; const strings: string[] = []; const enums: number[] = []; let rawSecret: Uint8Array | undefined;
  while (offset < bytes.length) {
    const [tag, next] = readVarint(bytes, offset); offset = next;
    const field = tag >> 3; const wire = tag & 7;
    if (wire === 2) {
      const [length, after] = readVarint(bytes, offset); offset = after;
      const value = bytes.slice(offset, offset + length);
      if (value.length !== length) throw new Error("invalid_migration_length");
      if (field === 1) rawSecret = value;
      else strings[field] = Buffer.from(value).toString("utf8");
      offset += length;
    }
    else if (wire === 0) { const [value, after] = readVarint(bytes, offset); offset = after; enums[field] = value; }
    else throw new Error("invalid_migration_field");
  }
  const secret = encodeBase32(rawSecret || new Uint8Array());
  const type = enums[6] === 1 ? "hotp" : "totp";
  return validateEntry({ name: strings[2] || strings[3] || "Imported account", issuer: strings[3] || "", account: strings[2] || "", secret, type, algorithm: (["SHA1", "SHA1", "SHA256", "SHA512"][enums[4] || 1] || "SHA1") as "SHA1" | "SHA256" | "SHA512", digits: (enums[5] === 2 ? 8 : 6) as 6 | 8, period: 30, counter: enums[7] || 0 });
}
