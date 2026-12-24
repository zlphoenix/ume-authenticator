import { homedir } from "node:os";
import { join } from "node:path";

export function authenticatorDataDir() {
  return join(homedir(), "Library/Application Support/ume-authenticator/v1");
}
