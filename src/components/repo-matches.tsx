import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import type { AnalyzeRepoResult } from "@shared/repoMatch";
import { useExplorerState } from "@/components/explorer-state";
import Link from "@/components/link";
import { Peep } from "@/components/peep";
import { EmptyList, SkillList } from "@/components/skill-list";
import {
  SkillRowsSkeleton,
  SLAB,
  type SkillData,
} from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/cubby-ui/collapsible";
import { Toggle } from "@/components/ui/cubby-ui/toggle";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/cubby-ui/toggle-group";
import { track } from "@/lib/analytics";
import {
  ANON_DAILY_ANALYSES,
  ANON_LIMIT,
  CHECK_CANCELLED,
  EXAMPLE_REPO_SLUG,
  EXAMPLE_REPO_URL,
  extractRepoSlug,
  matchesDemoRepo,
  REPO_UNREADABLE,
  repoMatchQueryKey,
  type MatchCode,
} from "@/lib/repo-match";
import { cn, plural } from "@/lib/utils";
import { analyzeRepo } from "@/server/repo-match";

/** A refusal from the server, with a message for the visitor. */
class RepoMatchError extends Error {
  constructor(
    readonly code: MatchCode,
    message: string,
  ) {
    super(message);
  }
}

type GroupedRecommendation = AnalyzeRepoResult["recommendations"][number];

// Fingerprint languages arrive lowercased from the GitHub API mapping;
// display-case the common ones (fallback: capitalize the first letter).
const LANGUAGE_DISPLAY: Record<string, string> = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  css: "CSS",
  html: "HTML",
  php: "PHP",
  "c#": "C#",
  "c++": "C++",
};
function displayLanguage(lang: string) {
  return (
    LANGUAGE_DISPLAY[lang.toLowerCase()] ??
    lang.charAt(0).toUpperCase() + lang.slice(1)
  );
}

/** Skills that fit a GitHub repo, for the link in the address. */
export function RepoMatches() {
  const { repoUrl, setParams } = useExplorerState();
  const url = repoUrl.trim();
  const slug = extractRepoSlug(url);
  const isExample = slug !== null && matchesDemoRepo(slug.owner, slug.repo);

  const { data, isPending, isFetching, error, refetch } =
    useQuery<AnalyzeRepoResult>({
      queryKey: repoMatchQueryKey(url),
      queryFn: async () => {
        // The link itself is never sent: it can name a private repo.
        track("repo_match_run", { demo: isExample });
        const res = await analyzeRepo(url);
        // They backed out of the bot check, so nothing was sent.
        if (!res.ok && res.code === CHECK_CANCELLED) setParams({ repoUrl: "" });
        if (!res.ok) throw new RepoMatchError(res.code, res.message);
        return res.result;
      },
      enabled: slug !== null,
      staleTime: 10 * 60_000,
      gcTime: 10 * 60_000,
      retry: false,
    });

  const tryExample = (
    <Button
      variant="secondary"
      onClick={() => setParams({ repoUrl: EXAMPLE_REPO_URL })}
    >
      Try it with {EXAMPLE_REPO_SLUG}
    </Button>
  );

  // A run can also come back with an error in it, and a retry keeps that data.
  if (slug && (isPending || (isFetching && data?.error))) {
    return (
      <div className="pt-6" aria-busy="true">
        <Heading title={`Reading ${slug.owner}/${slug.repo}`} isReading>
          <p role="status">
            Looking at its languages and packages. This takes a few seconds.
          </p>
        </Heading>
        <SkillRowsSkeleton rows={6} />
      </div>
    );
  }

  const code = error instanceof RepoMatchError ? error.code : undefined;
  if (code === ANON_LIMIT) {
    return (
      <div className="pt-6" role="alert">
        <EmptyList title="That’s today’s repo matches used up">
          <p>
            You can match {ANON_DAILY_ANALYSES} new repos a day. Try this one
            again tomorrow. The example is always free.
          </p>
          {tryExample}
        </EmptyList>
      </div>
    );
  }

  const problem = !url
    ? null
    : !slug
      ? "That isn’t a link to a GitHub repo"
      : error
        ? error.message || "That didn’t work"
        : (data?.error ?? null);
  if (problem) {
    const isAboutLink =
      !slug || code === "invalid_url" || data?.error === REPO_UNREADABLE;
    return (
      <div className="pt-6" role="alert">
        <EmptyList title={problem}>
          {isAboutLink && (
            <p>
              It should look like github.com/vercel/next.js, and the repo has to
              be public.
            </p>
          )}
          {slug && (
            <Button variant="secondary" onClick={() => void refetch()}>
              Try again
            </Button>
          )}
        </EmptyList>
      </div>
    );
  }
  if (!data)
    return (
      <div className="pt-6">
        <EmptyList title="Find skills that fit your repo">
          <p>
            Paste a GitHub link in the search box. It reads the languages and
            packages, and finds skills for them.
          </p>
          {tryExample}
        </EmptyList>
      </div>
    );
  return <Matches result={data} isExample={isExample} />;
}

function Heading({
  title,
  isReading,
  children,
}: {
  title: string;
  isReading?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex items-end gap-4 px-2 sm:px-3">
      {isReading && <Peep isReading className="mb-1 h-8" />}
      <div className="min-w-0">
        <h1 className="truncate text-title">{title}</h1>
        <div className="mt-0.5 text-sm text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}

/** The most installed of a group's copies, which "Most installed" goes by. */
const topInstalls = (group: GroupedRecommendation) =>
  Math.max(...group.variants.map((v) => v.installs));

function Matches({
  result,
  isExample,
}: {
  result: AnalyzeRepoResult;
  isExample: boolean;
}) {
  const [officialOnly, setOfficialOnly] = useState(false);
  const [sort, setSort] = useState<"match" | "installs">("match");
  const { recommendations: all, fingerprint, repoName } = result;

  if (all.length === 0)
    return (
      <div className="pt-6">
        <EmptyList title={`Nothing fits ${repoName} yet`}>
          <p>Try a search for one of the tools it uses.</p>
        </EmptyList>
      </div>
    );

  const kept = officialOnly
    ? all.filter((g) => g.variants.some((v) => v.curatedOwner))
    : all;
  const groups =
    sort === "installs"
      ? kept.toSorted((a, b) => topInstalls(b) - topInstalls(a))
      : kept;
  const languages = fingerprint?.languages.map(displayLanguage) ?? [];
  const facts = [
    languages.slice(0, 4).join(", "),
    fingerprint?.packages.length
      ? `${plural(fingerprint.packages.length, "package")} read`
      : "",
  ].filter(Boolean);

  // Neighbours with one copy each share a slab. A skill published by several people is
  // its own, and opens to all of them.
  const blocks: (SkillData[] | GroupedRecommendation)[] = [];
  for (const group of groups) {
    if (group.variantCount > 1) {
      blocks.push(group);
      continue;
    }
    const skill = { ...group.variants[0], name: group.name };
    const last = blocks.at(-1);
    if (Array.isArray(last)) last.push(skill);
    else blocks.push([skill]);
  }

  return (
    <div className="pt-6">
      <Heading title={`Skills that fit ${repoName}`}>
        <p>
          {facts.join(". ") || "Matched by what the repo contains"}.{" "}
          <Link
            href={`/add?repo=github.com/${repoName}`}
            className="underline underline-offset-3 hover:text-foreground"
          >
            Add its own skills
          </Link>
        </p>
      </Heading>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-2 sm:px-3">
        <p role="status" className="text-sm text-muted-foreground tabular-nums">
          {officialOnly
            ? `${groups.length} of ${plural(all.length, "match", "matches")}`
            : plural(all.length, "match", "matches")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Toggle
            size="sm"
            variant="soft"
            pressed={officialOnly}
            onPressedChange={setOfficialOnly}
          >
            Official
          </Toggle>
          <ToggleGroup
            aria-label="Order"
            size="sm"
            value={[sort]}
            onValueChange={(next: string[]) => {
              if (next[0]) setSort(next[0] as typeof sort);
            }}
          >
            <ToggleGroupItem value="match">Best fit</ToggleGroupItem>
            <ToggleGroupItem value="installs">Most installed</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>
      {groups.length === 0 ? (
        <EmptyList title="None of them are official">
          <Button variant="secondary" onClick={() => setOfficialOnly(false)}>
            Show all {all.length}
          </Button>
        </EmptyList>
      ) : (
        <div className="grid gap-3">
          {blocks.map((block) =>
            Array.isArray(block) ? (
              <SkillList
                key={`${block[0].source}/${block[0].skillId}`}
                skills={block}
              />
            ) : (
              <SameName key={block.name} group={block} />
            ),
          )}
        </div>
      )}
      {isExample && (
        <p className="mt-5 px-3 text-sm text-muted-foreground">
          This is the {EXAMPLE_REPO_SLUG} example. Paste a link to your own repo
          to match it.
        </p>
      )}
    </div>
  );
}

function SameName({ group }: { group: GroupedRecommendation }) {
  const more = group.variantCount - group.variants.length;
  return (
    <Collapsible className={cn(SLAB, "border-0 p-0")}>
      <CollapsibleTrigger className="group/same w-full border-0 bg-transparent px-6 py-5 text-left hover:bg-transparent">
        <span className="flex w-full items-center gap-4">
          <span className="min-w-0 truncate text-[1.0625rem] font-semibold">
            {group.name}
          </span>
          <span className="ml-auto text-sm whitespace-nowrap text-muted-foreground">
            From {group.variantCount} publishers
          </span>
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            strokeWidth={2.2}
            className="size-4.5 shrink-0 transition-transform duration-200 group-data-panel-open/same:rotate-180"
          />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="*:shadow-none">
          <SkillList
            skills={group.variants.map((v) => ({ ...v, name: group.name }))}
            footer={
              more > 0 && (
                <p className="px-5 py-3 text-sm text-muted-foreground">
                  And {more} more with this name.
                </p>
              )
            }
          />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
