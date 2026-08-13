import { randomBytes, timingSafeEqual } from "node:crypto";

export class SessionManager {
  private token: Buffer | null = null;
  private lastActivity = 0;
  constructor(private readonly timeoutMs = 10 * 60_000) {}
  unlock() { this.token = randomBytes(32); this.lastActivity = Date.now(); return this.token.toString("base64url"); }
  isValid(value: string | undefined) { if (!this.token || !value) return false; if (Date.now() - this.lastActivity > this.timeoutMs) { this.lock(); return false; } const candidate = Buffer.from(value, "base64url"); if (candidate.length !== this.token.length || !timingSafeEqual(candidate, this.token)) return false; this.lastActivity = Date.now(); return true; }
  lock() { this.token?.fill(0); this.token = null; this.lastActivity = 0; }
}
