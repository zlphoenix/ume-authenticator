import { expect, test } from "vitest";
import packageJson from "../../package.json" with { type: "json" };

test("project exposes secure development scripts", () => {
  expect(packageJson.scripts.dev).toContain("vite");
  expect(packageJson.scripts.server).toContain("tsx");
  expect(packageJson.scripts.test).toContain("vitest");
});
