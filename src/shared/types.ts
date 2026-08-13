export type OtpType = "totp" | "hotp";
export type OtpAlgorithm = "SHA1" | "SHA256" | "SHA512";

export interface OtpEntry {
  id: string;
  name: string;
  issuer: string;
  account: string;
  secret: string;
  type: OtpType;
  algorithm: OtpAlgorithm;
  digits: 6 | 8;
  period?: number;
  counter?: number;
}

export interface EntryDto extends Omit<OtpEntry, "secret"> {
  code: string;
  remaining: number;
}
