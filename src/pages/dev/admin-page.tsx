import { useState } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { HOLD_DAYS } from "@shared/sourceHold";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/cubby-ui/card";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { toast } from "@/components/ui/cubby-ui/toast/toast";
import { rawToBlobUrl } from "@/lib/github-urls";
import { externalSkillUrl } from "@/lib/skill-urls";
import { formatInstalls, plural, timeAgo } from "@/lib/utils";
import NotFound from "@/pages/not-found";
import type {
  AdminOverview,
  Decision,
  HeldSource,
  Health,
  LastSync,
} from "@/server/d1/admin";
import type { RequestedRepo } from "@/server/d1/skill-requests";

/**
 * The admin page. Cloudflare Access asks for a sign-in before it loads, and every call
 * below is checked again on the server (src/server/admin/api.ts), which is the real
 * boundary.
 */

class AdminError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(action: string, body?: unknown): Promise<T> {
  const response = await fetch(`/dev/api/${action}`, {
    ...(body !== undefined && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    // A session that ran out is answered with a redirect to the sign-in page.
    redirect: "manual",
  });
  if (response.type === "opaqueredirect")
    throw new AdminError(401, "Signed out");
  // An error page of Cloudflare's own isn't JSON.
  const answer = (await response.json().catch(() => null)) as
    (T & { error?: string }) | null;
  if (!response.ok || !answer) {
    throw new AdminError(
      response.status,
      answer?.error ?? "The server didn't answer properly",
    );
  }
  return answer;
}

const overviewQuery = queryOptions({
  queryKey: ["admin-overview"],
  queryFn: () => call<AdminOverview>("overview"),
  retry: (failures, e) => !(e instanceof AdminError) && failures < 2,
  // Nothing of it is left once the page is closed.
  gcTime: 0,
});

export function AdminPage() {
  const { data, error, refetch } = useQuery(overviewQuery);
  const status = error instanceof AdminError ? error.status : undefined;
  if (status === 403) return <NotFound />;

  return (
    <div className="mx-auto max-w-[68rem] space-y-8 px-4 pt-10 pb-8">
      <h1 className="text-display">Admin</h1>
      {error && (
        <div role="alert" className="space-y-3 text-sm">
          <p>
            {status === 401
              ? "Your sign-in has run out."
              : data
                ? "Couldn't refresh this page. What it shows may be old."
                : "Couldn't load this page."}
          </p>
          {status === 401 ? (
            <Button size="sm" onClick={() => window.location.reload()}>
              Sign in again
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => refetch()}>
              Try again
            </Button>
          )}
        </div>
      )}
      {data && status !== 401 && (
        <>
          <SyncCard lastSync={data.lastSync} />
          <RequestedRepos repos={data.requested} />
          <HeldSources overview={data} />
          <HealthNumbers health={data.health} />
        </>
      )}
      {!data && !error && (
        <div aria-busy="true" className="space-y-8">
          <Skeleton className="h-28 w-full rounded-lg" />
          <Skeleton className="h-40 w-full rounded-lg" />
          <Skeleton className="h-56 w-full rounded-lg" />
        </div>
      )}
    </div>
  );
}

function SyncCard({ lastSync }: { lastSync: LastSync | null }) {
  const queryClient = useQueryClient();
  const startedAt = lastSync?.startedAt ?? null;
  const start = useMutation<unknown, Error, number | null>({
    mutationFn: () => call("sync", {}),
    onSuccess: () =>
      toast.success({ title: "Sync started. It takes a few hours." }),
    onError: (e) => {
      toast.error({ title: e.message });
      void queryClient.invalidateQueries(overviewQuery);
    },
  });
  const isStarting = start.isSuccess && start.variables === startedAt;
  useQuery({
    ...overviewQuery,
    // The page has just loaded it.
    refetchOnMount: false,
    // Not for longer than a minute: each time counts the whole catalog.
    refetchInterval: () =>
      isStarting && Date.now() - start.submittedAt < 60_000 && 5000,
  });
  const failed = lastSync?.end?.failed ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Daily sync</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-4 text-sm">
        <div className="space-y-1">
          <p>{isStarting ? "Starting." : describeSync(lastSync)}</p>
          {failed.length > 0 && !isStarting && (
            <p className="text-danger-foreground">
              These parts gave up:{" "}
              {failed.map((part) => PART_NAMES[part] ?? part).join(", ")}. The
              next run tries again.
            </p>
          )}
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={
            lastSync?.state === "running" || start.isPending || isStarting
          }
          // The run on screen, to tell when the new one has taken its place.
          onClick={() => start.mutate(startedAt)}
        >
          Run sync now
        </Button>
      </CardContent>
    </Card>
  );
}

/** The ones whose own name doesn't say enough. */
const PART_NAMES: Record<string, string> = {
  walk: "reading the leaderboard (so its count is partial)",
  refresh: "looking up skills one by one",
};

function describeSync(sync: LastSync | null): string {
  if (!sync)
    return "No run has been recorded yet. One runs daily at 06:00 UTC.";
  if (!sync.end) {
    return sync.state === "running"
      ? `Started ${timeAgo(sync.startedAt)}, still running.`
      : `The run from ${timeAgo(sync.startedAt)} was cut off.`;
  }
  const { at, synced, refreshed } = sync.end;
  const count = (n: number) => n.toLocaleString("en-US");
  return `Finished ${timeAgo(at)}: ${count(synced)} skills from the leaderboard, ${count(refreshed)} looked up one by one.`;
}

function HealthNumbers({ health }: { health: Health }) {
  const numbers: [label: string, value: number, meaning: string][] = [
    ["Listed skills", health.listed, "What visitors can find"],
    ["Delisted", health.delisted, "Not on skills.sh for 30 days, or blocked"],
    ["Waiting for a file", health.waitingForFile, "Fetched in the next run"],
    ["File errors", health.contentErrors, "The last download failed"],
    ["No file found", health.noFile, "Looked for three times"],
    ["Waiting for an audit", health.waitingForAudit, "Asked in the next run"],
    [
      "Waiting for categories",
      health.waitingForCategories,
      "Tagged in the next run",
    ],
    [
      "Waiting for a vector",
      health.waitingForVector,
      "For similar skills and repo matching",
    ],
    [
      "Dropped by skills.sh",
      health.dropped,
      "Healthy, but unseen for 14 days. A few hundred is normal",
    ],
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Catalog</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {numbers.map(([label, value, meaning]) => (
            <div key={label}>
              <dt className="text-sm">{label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">
                {value.toLocaleString("en-US")}
              </dd>
              <dd className="text-xs text-muted-foreground">{meaning}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

/** Repos people asked for on /add. Skills only wait here the first time. */
function RequestedRepos({ repos }: { repos: RequestedRepo[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Asked for ({repos.length})</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          New repos people want listed. Nobody has audited these skills, so read
          their files first. Once you approve a repo its skills go up in a
          minute or so, and any more from it go straight in.
        </p>
        {repos.length === 0 ? (
          <p className="text-sm">Nothing is waiting for review.</p>
        ) : (
          <ul className="divide-y divide-border">
            {repos.map((repo) => (
              <RequestedRow key={repo.source} repo={repo} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function RequestedRow({ repo }: { repo: RequestedRepo }) {
  const { source, stars, accountCreated, requestedAt, skills } = repo;
  const { isBusy, decide } = useDecision("decide-request", source, {
    approved: `${source} approved. Its skills go up in a minute or so.`,
    rejected: `${source} turned down.`,
  });
  const facts = [
    stars === null ? null : plural(stars, "star"),
    accountCreated && `account from ${accountCreated}`,
    `asked ${timeAgo(requestedAt)}`,
  ].filter(Boolean);
  return (
    <li className="space-y-3 py-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <a
            href={`https://github.com/${source}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium break-all underline-offset-2 hover:underline"
          >
            {source}
          </a>
          <p className="text-xs text-muted-foreground">{facts.join(", ")}</p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={isBusy}
            aria-label={`Approve ${source}`}
            onClick={() => decide("approved")}
          >
            Approve
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={isBusy}
            aria-label={`Turn down ${source}`}
            onClick={() => decide("rejected")}
          >
            Turn down
          </Button>
        </div>
      </div>
      <ul className="space-y-2">
        {skills.map((skill) => (
          <li key={skill.skillId} className="flex items-baseline gap-4">
            <p className="min-w-0 flex-1">
              <span className="font-medium">{skill.skillId}</span>{" "}
              <span className="text-muted-foreground">{skill.description}</span>
            </p>
            <a
              href={rawToBlobUrl(skill.fileUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 underline underline-offset-2"
            >
              Read the file
              <span className="sr-only"> of {skill.skillId}</span>
            </a>
          </li>
        ))}
      </ul>
    </li>
  );
}

/** New sources the sync is holding back (shared/sourceHold.ts). */
function HeldSources({
  overview: { held, alreadyListed, hasMore },
}: {
  overview: AdminOverview;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Held sources ({held.length}
          {hasMore ? "+" : ""})
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          New sources that already had 500+ installs when we first saw them, or
          whose GitHub account is gone. They stay out of the catalog until you
          approve them, or for {HOLD_DAYS} days if you do nothing. Ones marked
          as a batch come from several accounts created on the same day, and
          stay out until you approve them.
        </p>
        {held.length === 0 ? (
          <p className="text-sm">Nothing is waiting for review.</p>
        ) : (
          <ul className="divide-y divide-border">
            {held.map((h) => (
              <HeldRow key={h.source} held={h} />
            ))}
          </ul>
        )}
        {alreadyListed.length > 0 && (
          <div className="space-y-1 border-t border-border pt-3 text-sm">
            <p>
              Already in the catalog, from accounts created on the same day as a
              batch. To take them down, block them (shared/blockedSources.ts).
            </p>
            <ul>
              {alreadyListed.map((s) => (
                <li key={s.source}>
                  <SourceLink {...s} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Approves or turns down one source. Approving a request can't be undone: its skills are
 *  up by then. */
function useDecision(
  action: "decide" | "decide-request",
  source: string,
  done: Record<Decision, string>,
) {
  const queryClient = useQueryClient();
  const [isBusy, setIsBusy] = useState(false);

  async function decide(decision: Decision, undo = false) {
    setIsBusy(true);
    try {
      await call(action, { source, decision, undo });
      if (!undo) {
        const canUndo = action === "decide" || decision === "rejected";
        const id = toast.success({
          title: done[decision],
          action: canUndo
            ? {
                label: "Undo",
                onClick: () => {
                  void decide(decision, true);
                  if (id) toast.dismiss(id);
                },
              }
            : undefined,
        });
      }
    } catch (e) {
      toast.error({
        title: `Couldn't save the decision for ${source}`,
        description: e instanceof AdminError ? e.message : undefined,
      });
    }
    // The row goes with the new list, so its buttons stay off until then.
    await queryClient.invalidateQueries(overviewQuery);
    setIsBusy(false);
  }
  return { isBusy, decide };
}

function HeldRow({ held }: { held: HeldSource }) {
  const { isBusy, decide } = useDecision("decide", held.source, {
    approved: `${held.source} approved. The next daily sync lists it.`,
    rejected: `${held.source} will stay hidden.`,
  });

  const note = held.sameDayBatch
    ? `. Batch: accounts created ${held.accountCreated}`
    : held.accountGone
      ? ". GitHub account is gone"
      : "";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0 text-sm">
        <SourceLink {...held} />
        <p className="text-xs text-muted-foreground">
          {held.skillId}, {formatInstalls(held.installs)} installs, held{" "}
          {timeAgo(held.heldAt)}
          {note}
        </p>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={isBusy}
          aria-label={`Approve ${held.source}`}
          onClick={() => decide("approved")}
        >
          Approve
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={isBusy}
          aria-label={`Keep ${held.source} hidden`}
          onClick={() => decide("rejected")}
        >
          Keep hidden
        </Button>
      </div>
    </li>
  );
}

function SourceLink({ source, skillId }: { source: string; skillId: string }) {
  return (
    <a
      href={externalSkillUrl(source, skillId)}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium break-all underline-offset-2 hover:underline"
    >
      {source}
    </a>
  );
}
