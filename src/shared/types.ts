export type OtpType = "totp" | "hotp";
export type OtpAlgorithm = "SHA1" | "SHA256" | "SHA512";

export const DEFAULT_GROUP_ID = "default";

export interface AuthenticatorGroup {
  id: string;
  name: string;
  collapsed: boolean;
}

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
  groupId: string;
}

export interface AuthenticatorDocumentV2 {
  version: 2;
  groups: AuthenticatorGroup[];
  entries: OtpEntry[];
}

export interface EntryDto extends Omit<OtpEntry, "secret"> {
  code: string;
  remaining: number;
}
