/**
 * Reads a response as text, or null when it is longer than `maxBytes`. It stops at
 * the limit: `res.text()` holds all of it first, and a stranger's server decides how
 * much that is. Throws when the connection breaks off.
 */
export async function readTextUpTo(
  res: Response,
  maxBytes: number,
): Promise<string | null> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}
