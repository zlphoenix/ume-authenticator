import type { OtpAlgorithm, OtpType } from "../../src/shared/types.js";

export type ParsedOtpEntry = {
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
};
