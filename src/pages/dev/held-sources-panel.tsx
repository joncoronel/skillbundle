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

/** New sources the sync is holding back (convex/lib/sourceHold.ts). */
export function HeldSourcesPanel({ admin }: { admin: boolean | undefined }) {
  const { data: held, error } = useQuery({
    ...convexQuery(api.heldSources.listHeld, {}),
    enabled: !!admin,
  });
  const decide = useMutation(api.heldSources.decide);
  const [busy, setBusy] = useState<string | null>(null);

  async function onDecide(source: string, approve: boolean) {
    setBusy(source);
    try {
      await decide({ source, approve });
      toast.success({
        title: approve
          ? `${source} approved. The next daily sync lists it.`
          : `${source} will stay hidden.`,
      });
    } catch {
      toast.error({ title: `Couldn't save the decision for ${source}` });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Held Sources{held ? ` (${held.length})` : ""}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          New sources that already had 500+ installs when we first saw them.
          They stay out of the catalog until you approve them, or for{" "}
          {HOLD_DAYS} days if you do nothing.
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
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === h.source}
                    aria-label={`Approve ${h.source}`}
                    onClick={() => onDecide(h.source, true)}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === h.source}
                    aria-label={`Keep ${h.source} hidden`}
                    onClick={() => onDecide(h.source, false)}
                  >
                    Keep hidden
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
