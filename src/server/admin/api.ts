import {
  decideHeldSource,
  getAdminOverview,
  getLastSync,
  isDecision,
  type SyncRuns,
} from "../d1/admin";
import type { Database } from "../d1/database";
import { decideRequest } from "../d1/skill-requests";
import { startListing } from "../start-listing";
import { isAdmin, type AccessConfig } from "./access";

export type AdminDeps = {
  access: AccessConfig;
  db: Database | undefined;
  sync: SyncRuns | undefined;
  /** Lists what was approved. Without it the daily sync does. */
  adding?: Pick<SyncRuns, "create">;
  /** Only `pnpm dev`: there is no Access on localhost. */
  isLocal?: boolean;
};

const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Cloudflare-CDN-Cache-Control": "no-store",
    },
  });

/** Everything under this address is for the admin. src/server.ts sends it all here, so
 *  one check covers every action. */
export const ADMIN_API = "/dev/api/";

export async function handleAdmin(
  request: Request,
  { access, db, sync, adding, isLocal = false }: AdminDeps,
): Promise<Response> {
  if (!isLocal && !(await isAdmin(request, access))) {
    return json({ error: "Not an admin" }, 403);
  }
  const url = new URL(request.url);
  // The sign-in is a cookie, so another site's page could make the admin's browser send
  // a POST. A browser always says where one comes from.
  if (
    request.method !== "GET" &&
    request.headers.get("origin") !== url.origin
  ) {
    return json({ error: "Wrong origin" }, 403);
  }
  if (!db) return json({ error: "This build has no database" }, 503);

  switch (`${request.method} ${url.pathname.slice(ADMIN_API.length)}`) {
    case "GET overview":
      return json(await getAdminOverview(db, sync));
    // A source the sync held back, or a repo someone asked for.
    case "POST decide":
    case "POST decide-request": {
      const body = (await request.json().catch(() => null)) as {
        source?: unknown;
        decision?: unknown;
        undo?: unknown;
      } | null;
      if (typeof body?.source !== "string" || !isDecision(body.decision)) {
        return json({ error: "Invalid input" }, 400);
      }
      const isRequest = url.pathname.endsWith("-request");
      const decide = isRequest ? decideRequest : decideHeldSource;
      const isSaved = await decide(db, body.source, body.decision, {
        undo: body.undo === true,
      });
      if (isSaved && isRequest && body.decision === "approved")
        await startListing(adding);
      return isSaved
        ? json({ ok: true })
        : json({ error: "It changed since this page loaded" }, 409);
    }
    case "POST sync": {
      if (!sync) return json({ error: "There is no sync to start here" }, 503);
      const lastSync = await getLastSync(db, sync);
      if (lastSync?.state === "running") {
        return json({ error: "A sync is already running" }, 409);
      }
      try {
        // Named by the minute, so a double click starts one.
        await sync.create({
          id: `manual-${new Date().toISOString().slice(0, 16).replace(/\D/g, "")}`,
        });
      } catch (e) {
        console.error("admin: could not start a sync", e);
        return json({ error: "Couldn't start a sync" }, 502);
      }
      return json({ ok: true });
    }
    default:
      return json({ error: "Not found" }, 404);
  }
}
