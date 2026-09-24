import { expect, test, vi } from "vitest";
import { copyCode } from "../../src/clipboard.js";

test("copies the current code through the provided clipboard writer", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  await expect(copyCode("491787", writeText)).resolves.toBe(true);
  expect(writeText).toHaveBeenCalledWith("491787");
});

test("reports clipboard failures without exposing the code", async () => {
  const writeText = vi.fn().mockRejectedValue(new Error("clipboard unavailable"));
  await expect(copyCode("491787", writeText)).resolves.toBe(false);
  expect(writeText).toHaveBeenCalledTimes(1);
});
