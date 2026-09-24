import type { EntryDto } from "./shared/types.js";

export function advanceCountdown(entries: EntryDto[], elapsedSeconds = 1) {
  let refreshNeeded = false;
  const next = entries.map((entry) => {
    if (entry.type === "hotp") return entry;
    const remaining = Math.max(0, entry.remaining - elapsedSeconds);
    if (entry.remaining > 0 && remaining === 0) refreshNeeded = true;
    return { ...entry, remaining };
  });
  return { entries: next, refreshNeeded };
}
