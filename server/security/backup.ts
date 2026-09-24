import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import type { AuthenticatorDocumentV2 } from "../../src/shared/types.js";

const scrypt = promisify(scryptCallback);
export interface BackupEnvelope { format: "ume-authenticator/backup-v1"; cipher: "aes-256-gcm"; salt: string; nonce: string; tag: string; payload: string; }

export async function encryptBackup(document: AuthenticatorDocumentV2, password: string): Promise<BackupEnvelope> {
  const derived = await deriveKey(password);
  const nonce = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", derived.value, nonce);
  const payload = Buffer.concat([cipher.update(JSON.stringify(document), "utf8"), cipher.final()]);
  return { format: "ume-authenticator/backup-v1", cipher: "aes-256-gcm", salt: derived.salt.toString("base64"), nonce: nonce.toString("base64"), tag: cipher.getAuthTag().toString("base64"), payload: payload.toString("base64") };
}

export async function decryptBackup(envelope: BackupEnvelope, password: string): Promise<AuthenticatorDocumentV2> {
  if (!envelope || envelope.format !== "ume-authenticator/backup-v1" || envelope.cipher !== "aes-256-gcm") throw new Error("invalid_backup");
  const key = await deriveKey(password, Buffer.from(envelope.salt, "base64")); const decipher = createDecipheriv("aes-256-gcm", key.value, Buffer.from(envelope.nonce, "base64"));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  try { return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.payload, "base64")), decipher.final()]).toString("utf8")) as AuthenticatorDocumentV2; } catch { throw new Error("invalid_backup_password"); }
}

async function deriveKey(password: string, salt = randomBytes(16)) { if (typeof password !== "string" || password.length < 8) throw new Error("invalid_backup_password"); return { value: Buffer.from(await scrypt(password, salt, 32) as Buffer), salt }; }
