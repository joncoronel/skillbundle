import { GitHubNoAnswerError } from "../../convex/lib/github";

/** D1 takes 2 MB in a value. The biggest SKILL.md so far is half of that. */
export const MAX_FILE_BYTES = 1_900_000;
const TIMEOUT_MS = 30_000;

/**
 * Asks raw.githubusercontent.com for a file. Null when it isn't there. Throws
 * GitHubNoAnswerError when GitHub couldn't say, which must not be taken for a
 * missing file.
 */
async function ask(url: string, method: "GET" | "HEAD") {
  let res: Response;
  try {
    res = await fetch(url, { method, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw new GitHubNoAnswerError(`No answer for ${url}: ${e}`);
  }
  if (res.ok) return res;
  await res.body?.cancel();
  if (res.status === 429 || res.status === 408 || res.status >= 500) {
    throw new GitHubNoAnswerError(
      `${res.status} for ${url}`,
      res.status === 429,
    );
  }
  return null;
}

export const rawFileExists = async (url: string) =>
  (await ask(url, "HEAD")) !== null;

/**
 * Reads a file, or null when there is none or it is too big. It stops at the
 * limit: a file can be 100 MB, and a Worker that runs out of memory loses every
 * other file in the step.
 */
export async function readRawFile(url: string): Promise<string | null> {
  const res = await ask(url, "GET");
  if (!res) return null;
  if (!res.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_FILE_BYTES) return null; // leaving the loop cancels the rest
      chunks.push(chunk);
    }
  } catch (e) {
    throw new GitHubNoAnswerError(`Cut off reading ${url}: ${e}`);
  }
  return new Blob(chunks).text();
}
