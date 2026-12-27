import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { HOLD_DAYS } from "@convex/lib/sourceHold";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "@/components/ui/cubby-ui/card";
import { Button } from "@/components/ui/cubby-ui/button";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { toast } from "@/components/ui/cubby-ui/toast/toast";
import { externalSkillUrl } from "@/lib/skill-urls";
import { formatInstalls, timeAgo } from "@/lib/utils";

type Decision = "approved" | "rejected" | "held";

/** New sources the sync is holding back (convex/lib/sourceHold.ts). */
export function HeldSourcesPanel({ admin }: { admin: boolean | undefined }) {
  const { data, error } = useQuery({
    ...convexQuery(api.heldSources.listHeld, {}),
    enabled: !!admin,
  });
  const held = data?.sources;
  const alreadyListed = data?.alreadyListed ?? [];
  const decide = useMutation(api.heldSources.decide);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  async function onDecide(source: string, decision: Decision) {
    setBusy((prev) => new Set(prev).add(source));
    try {
      await decide({ source, decision });
      if (decision === "held") return;
      const id = toast.success({
        title:
          decision === "approved"
            ? `${source} approved. The next daily sync lists it.`
            : `${source} will stay hidden.`,
        action: {
          label: "Undo",
          onClick: () => {
            void onDecide(source, "held");
            if (id) toast.dismiss(id);
          },
        },
      });
    } catch {
      toast.error({ title: `Couldn't save the decision for ${source}` });
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(source);
        return next;
      });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Held Sources
          {held ? ` (${held.length}${data.hasMore ? "+" : ""})` : ""}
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
        {error ? (
          <p className="text-sm text-danger-foreground">
            Couldn&apos;t load held sources.
          </p>
        ) : !held ? (
          <Skeleton className="h-16 w-full rounded-lg" />
        ) : held.length === 0 ? (
          <p className="text-sm">Nothing is waiting for review.</p>
        ) : (
          <ul className="divide-y divide-border">
            {held.map((h) => (
              <li
                key={h.source}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0 text-sm">
                  <a
                    href={externalSkillUrl(h.source, h.skillId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium break-all underline-offset-2 hover:underline"
                  >
                    {h.source}
                  </a>
                  <p className="text-xs text-muted-foreground">
                    {h.skillId}, {formatInstalls(h.installs)} installs, held{" "}
                    {timeAgo(h.heldAt)}
                    {h.sameDayBatch
                      ? `. Batch: accounts created ${h.accountCreated}`
                      : h.accountGone
                        ? ". GitHub account is gone"
                        : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy.has(h.source)}
                    aria-label={`Approve ${h.source}`}
                    onClick={() => onDecide(h.source, "approved")}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy.has(h.source)}
                    aria-label={`Keep ${h.source} hidden`}
                    onClick={() => onDecide(h.source, "rejected")}
                  >
                    Keep hidden
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {alreadyListed.length > 0 && (
          <div className="space-y-1 border-t border-border pt-3 text-sm">
            <p>
              Already in the catalog, from accounts created on the same day as a
              batch. To take them down, add them to blockedSources.ts.
            </p>
            <ul>
              {alreadyListed.map((s) => (
                <li key={s.source}>
                  <a
                    href={externalSkillUrl(s.source, s.skillId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium break-all underline-offset-2 hover:underline"
                  >
                    {s.source}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
