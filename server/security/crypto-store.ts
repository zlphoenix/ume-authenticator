import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export interface Envelope { format: "ume-authenticator/v1"; cipher: "aes-256-gcm"; nonce: string; tag: string; ciphertext: string; }

export function encryptJson(value: unknown, key: Buffer): Envelope {
  if (key.length !== 32) throw new Error("invalid_data_key");
  const nonce = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { format: "ume-authenticator/v1", cipher: "aes-256-gcm", nonce: nonce.toString("base64"), tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64") };
}

export function decryptJson<T>(envelope: Envelope, key: Buffer): T {
  if (key.length !== 32 || envelope.format !== "ume-authenticator/v1" || envelope.cipher !== "aes-256-gcm") throw new Error("invalid_envelope");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.nonce, "base64"));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final()]).toString("utf8")) as T;
}
