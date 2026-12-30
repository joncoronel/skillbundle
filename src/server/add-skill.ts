import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import type { AddResult, FoundRepo } from "@/lib/add-skill";
import { findSkills, requestSkills } from "@/lib/run-add-skill";
import { getTurnstileToken, TurnstileCancelled } from "@/lib/turnstile";
import { visitorKey, visitorSecret } from "@/lib/visitor-key";
import { database } from "./d1/bindings";
import { startListing } from "./start-listing";
import { verifyTurnstile } from "./turnstile";

/**
 * Adding a skill (/add). POST server functions, so nothing is cached. Bots are screened
 * and visitors are counted as in ./repo-match.ts, which says why the IP comes from
 * CF-Connecting-IP.
 */

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** What a request has to pass before anything is spent on it. */
async function admit(token: string) {
  const ip = getRequestHeader("cf-connecting-ip")?.trim();
  const secret = visitorSecret();
  const check = await verifyTurnstile(token || null, ip, "add_skill");
  if (!secret || check === "unavailable") {
    if (!secret) console.error("add skill: REPO_MATCH_SECRET is not set");
    return "Adding skills isn’t available right now. Try again later.";
  }
  if (check === "refused")
    return "This request looked automated. Please try again.";
  return { db: database(), visitor: visitorKey(ip || "unknown", secret) };
}

const findSkillsFn = createServerFn({ method: "POST" })
  // Public, so the input is untrusted.
  .validator((input: { link: string; token: string | null }) => ({
    link: text(input?.link),
    token: text(input?.token),
  }))
  .handler(async ({ data }): Promise<AddResult<FoundRepo>> => {
    const admitted = await admit(data.token);
    if (typeof admitted === "string") return { ok: false, message: admitted };
    return findSkills(data.link, admitted);
  });

const requestSkillsFn = createServerFn({ method: "POST" })
  .validator(
    (input: { link: string; paths: string[]; token: string | null }) => ({
      link: text(input?.link),
      paths: Array.isArray(input?.paths) ? input.paths.map(text) : [],
      token: text(input?.token),
    }),
  )
  .handler(async ({ data }): Promise<AddResult<{ isKnown: boolean }>> => {
    const admitted = await admit(data.token);
    if (typeof admitted === "string") return { ok: false, message: admitted };
    return requestSkills(data, {
      ...admitted,
      startListing: () => startListing(env.ADD_REQUESTED),
    });
  });

/** Gets a bot-check token in the browser first. Nothing is sent when that is cancelled. */
async function checked<T>(
  send: (token: string | null) => Promise<AddResult<T>>,
): Promise<AddResult<T>> {
  let token: string | null;
  try {
    token = await getTurnstileToken("add_skill");
  } catch (e) {
    if (!(e instanceof TurnstileCancelled)) throw e;
    return { ok: false, message: "Check cancelled.", cancelled: true };
  }
  return send(token);
}

export const findRepoSkills = (link: string) =>
  checked((token) => findSkillsFn({ data: { link, token } }));

export const askForSkills = (link: string, paths: string[]) =>
  checked((token) => requestSkillsFn({ data: { link, paths, token } }));
