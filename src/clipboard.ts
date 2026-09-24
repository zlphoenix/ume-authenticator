export type ClipboardWriter = (text: string) => Promise<void>;

export async function copyCode(code: string, writeText: ClipboardWriter): Promise<boolean> {
  try {
    await writeText(code);
    return true;
  } catch {
    return false;
  }
}
