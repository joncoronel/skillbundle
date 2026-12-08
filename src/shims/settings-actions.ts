import type { BackendSession } from "@/components/auth/settings/sessions-tab";
import { getSessionsFn, revokeSessionFn } from "../server/settings";

// `@/app/(main)/settings/actions` (Next server actions) on Workers: the same
// two functions, same call shape, so the settings components import them
// unchanged through the alias in vite.config.mts. Each sends the signed-in
// user's Clerk session token along, which src/server/settings.ts verifies.

type ClerkGlobal = {
  session?: { getToken: () => Promise<string | null> } | null;
};

async function sessionToken(): Promise<string> {
  const clerk = (globalThis as { Clerk?: ClerkGlobal }).Clerk;
  const token = await clerk?.session?.getToken();
  if (!token) throw new Error("Not authenticated");
  return token;
}

export async function getSessions(): Promise<BackendSession[]> {
  return getSessionsFn({ data: { token: await sessionToken() } });
}

export async function revokeSession(sessionId: string): Promise<void> {
  await revokeSessionFn({ data: { token: await sessionToken(), sessionId } });
}
