import { expect, test } from "vitest";
import { SessionManager } from "../../server/authenticator/session.js";

test("expires idle sessions", () => { const sessions = new SessionManager(1); const token = sessions.unlock(); expect(sessions.isValid(token)).toBe(true); return new Promise((resolve) => setTimeout(() => { expect(sessions.isValid(token)).toBe(false); resolve(undefined); }, 5)); });
