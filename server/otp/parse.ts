import { randomUUID } from "node:crypto";
import type { OtpAlgorithm, OtpType } from "../../src/shared/types.js";
import { parseMigrationUri } from "./migration.js";
import type { ParsedOtpEntry } from "./types.js";

const algorithms = new Set<OtpAlgorithm>(["SHA1", "SHA256", "SHA512"]);
const base32 = /^[A-Z2-7]+=*$/i;
const hex = /^[0-9a-f]+$/i;

function bounded(value: string, field: string, max = 256): string {
  if (!value || value.length > max) throw new Error(`invalid_${field}`);
  return value;
}

export function validateEntry(entry: Omit<ParsedOtpEntry, "id"> & { id?: string }): ParsedOtpEntry {
  const secret = entry.secret.replace(/\s/g, "").toUpperCase();
  if (secret.length < 8 || (!base32.test(secret) && !hex.test(secret))) throw new Error("invalid_secret");
  if (!algorithms.has(entry.algorithm)) throw new Error("invalid_algorithm");
  if (entry.digits !== 6 && entry.digits !== 8) throw new Error("invalid_digits");
  if (entry.type !== "totp" && entry.type !== "hotp") throw new Error("invalid_type");
  if (entry.type === "totp" && (entry.period === undefined || !Number.isInteger(entry.period) || entry.period <= 0 || entry.period > 300)) throw new Error("invalid_period");
  if (entry.type === "hotp" && (entry.counter === undefined || !Number.isInteger(entry.counter) || entry.counter < 0)) throw new Error("invalid_counter");
  return {
    id: entry.id ?? randomUUID(), name: bounded(entry.name || entry.issuer || entry.account, "name"),
    issuer: bounded(entry.issuer || "", "issuer"), account: bounded(entry.account || "", "account"),
    secret, type: entry.type, algorithm: entry.algorithm, digits: entry.digits,
    ...(entry.type === "totp" ? { period: entry.period } : { counter: entry.counter }),
  };
}

export function parseOtpAuthUri(input: string): ParsedOtpEntry {
  if (!input.startsWith("otpauth://")) throw new Error("invalid_scheme");
  let url: URL;
  try { url = new URL(input); } catch { throw new Error("invalid_uri"); }
  const type = url.hostname.toLowerCase() as OtpType;
  const rawLabel = decodeURIComponent(url.pathname.slice(1));
  const split = rawLabel.indexOf(":");
  const issuerFromLabel = split >= 0 ? rawLabel.slice(0, split) : "";
  const account = split >= 0 ? rawLabel.slice(split + 1) : rawLabel;
  const issuer = url.searchParams.get("issuer") || issuerFromLabel;
  const algorithm = (url.searchParams.get("algorithm") || "SHA1").toUpperCase() as OtpAlgorithm;
  const digits = Number(url.searchParams.get("digits") || "6") as 6 | 8;
  const secret = url.searchParams.get("secret") || "";
  const period = Number(url.searchParams.get("period") || "30");
  const counter = Number(url.searchParams.get("counter") || "0");
  return validateEntry({ name: issuer || account, issuer, account, secret, type, algorithm, digits, period, counter });
}

export function parseImportText(input: string): ParsedOtpEntry[] {
  const lines = input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const result: ParsedOtpEntry[] = [];
  for (const line of lines) {
    if (line.startsWith("otpauth-migration://")) result.push(...parseMigrationUri(line));
    else if (line.startsWith("otpauth://")) result.push(parseOtpAuthUri(line));
    else throw new Error("unsupported_import");
  }
  return result;
}
