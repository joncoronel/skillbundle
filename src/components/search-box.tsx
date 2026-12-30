import { useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Autocomplete } from "@base-ui/react/autocomplete";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight02Icon,
  Cancel01Icon,
  GithubIcon,
  Search01Icon,
  UserIcon,
} from "@hugeicons/core-free-icons";
import { Peep } from "@/components/peep";
import { OfficialMark } from "@/components/official-mark";
import { useExplorerState } from "@/components/explorer-state";
import { Spinner } from "@/components/ui/spinner";
import { Kbd } from "@/components/ui/cubby-ui/kbd";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  deriveInputLoading,
  searchResultCache,
  useDebouncedQueryValue,
} from "@/hooks/use-debounced-query-value";
import { FLOATING } from "@/lib/floating";
import { focusSearch, useHomeScene } from "@/lib/home-scene";
import { extractRepoSlug } from "@/lib/repo-match";
import { renderHighlight } from "@/lib/search/highlight";
import { isKnown, type PublisherHit } from "@/lib/search/publishers";
import { searchSuggestions, type SkillHit } from "@/lib/search/typesense";
import { ownerHref, skillHref } from "@/lib/skill-urls";
import { cn, formatInstalls, plural } from "@/lib/utils";

/** A pasted GitHub link asks for a repo match. A bare `owner/repo` could as well be a
 *  search for a publisher, so that one is only offered. */
const isRepoLink = (text: string) =>
  /github\.com/i.test(text) && extractRepoSlug(text) !== null;

type Suggestion =
  | { kind: "skill"; id: string; hit: SkillHit }
  | { kind: "publisher"; id: string; publisher: PublisherHit }
  | { kind: "repo"; id: "repo"; repo: string }
  /** The way to add one that isn't here, always last. */
  | { kind: "add"; id: "add"; repo: string | null; isOnly: boolean };

const suggestionsKey = (query: string) => ["search-suggestions", query];

/** The best few matches for what's typed, for the list under the box. */
function useSuggestions(text: string, enabled: boolean) {
  const wanted = enabled && !isRepoLink(text) ? text : "";
  const query = useDebouncedQueryValue(wanted, suggestionsKey);
  const result = useQuery({
    queryKey: suggestionsKey(query),
    queryFn: ({ signal }) => searchSuggestions(query, signal),
    enabled: query !== "",
    initialData: query === "" ? { hits: [], publishers: [] } : undefined,
    ...searchResultCache(query),
  });
  const found = wanted.trim() === "" ? undefined : result.data;
  const publishers = (found?.publishers ?? []).map((publisher) => ({
    kind: "publisher" as const,
    // A skill's has a slash in it, so these can't be the same.
    id: publisher.owner,
    publisher,
  }));
  const slug = enabled ? extractRepoSlug(text) : null;
  const repo = slug && `${slug.owner}/${slug.repo}`;
  const items: Suggestion[] = [
    ...(repo ? [{ kind: "repo" as const, id: "repo" as const, repo }] : []),
    ...publishers.filter((p) => isKnown(p.publisher)),
    ...(found?.hits ?? []).map((hit) => ({
      kind: "skill" as const,
      id: `${hit.source}/${hit.skillId}`,
      hit,
    })),
    ...publishers.filter((p) => !isKnown(p.publisher)),
  ];
  // Once the answer is in, or it would say there's nothing before looking.
  if (repo || (found && query !== ""))
    items.push({ kind: "add", id: "add", repo, isOnly: items.length === 0 });
  return {
    items,
    loading: deriveInputLoading(wanted.trim(), query, result),
  };
}

/**
 * The search box, one object in two places: big in the middle of the home page, and in
 * the header everywhere else. `src/lib/scene.ts` glides it from one to the other.
 *
 * Over results it filters them as you type. Anywhere else it suggests skills and
 * publishers, and Enter goes to the results. A GitHub link gets skills matched to that repo instead.
 */
export function SearchBox({
  size,
  className,
}: {
  size: "hero" | "bar";
  className?: string;
}) {
  const navigate = useNavigate();
  const { textQuery, repoUrl, isRepo, setParams } = useExplorerState();
  const { isHome, inResults, heroGone, toResults, toHero, stayInResults } =
    useHomeScene();
  const isHero = size === "hero";
  const isLive = inResults;

  const current = isLive ? (isRepo ? repoUrl : textQuery) : "";
  const [draft, setDraft] = useState(current);
  const [seen, setSeen] = useState(current);
  // The address changed from somewhere else: back, a category, the example repo.
  if (current !== seen) {
    setSeen(current);
    if (current !== draft) setDraft(current);
  }

  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [aiming, setAiming] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const { items, loading } = useSuggestions(draft, !isLive);

  function go(text: string, asRepo = isRepoLink(text)) {
    setOpen(false);
    const query = text.trim();
    const next = asRepo
      ? { mode: "repo" as const, repoUrl: query, textQuery: "" }
      : { mode: "text" as const, repoUrl: "", textQuery: query };
    if (isLive) setParams(next);
    else if (isHome) toResults(next);
    else
      void navigate({
        to: "/",
        search: (asRepo
          ? { mode: "repo", repo: query }
          : query
            ? { q: query }
            : {}) as never,
      });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    go(draft);
  }

  function type(text: string) {
    setDraft(text);
    if (!isLive) return;
    stayInResults();
    if (isRepoLink(text)) return;
    // A repo's link is edited in peace until Enter, or until it's gone.
    if (isRepo && text !== "") return;
    setSeen(text);
    setParams({ mode: "text", repoUrl: "", textQuery: text });
  }

  const repoLink = isRepoLink(draft);
  // Where Peep looks: along the text as it's typed, or at the button about to be used.
  const look = aiming
    ? ([0.9, 1] as const)
    : focused || draft
      ? ([-1 + Math.min(draft.length / 34, 1) * 1.7, 1] as const)
      : ([-0.15, 0.1] as const);

  return (
    <div className={cn("relative", className)}>
      {isHero && (
        <div
          data-scene="peep"
          className="flex h-10 items-end justify-end overflow-hidden pr-24 sm:h-12 sm:pr-32"
        >
          <Peep isBehindEdge look={look} className="h-9 sm:h-11" />
        </div>
      )}
      <Autocomplete.Root
        items={items}
        value={draft}
        mode="none"
        itemToStringValue={(item: Suggestion) => item.id}
        onValueChange={(value, details) => {
          // Picking one goes there. It doesn't fill in the box.
          if (details.reason !== "item-press") type(value);
        }}
        open={open && !isLive && items.length > 0}
        onOpenChange={(next) => setOpen(next)}
      >
        <form
          ref={box}
          role="search"
          onSubmit={submit}
          data-scene={isHero && heroGone ? undefined : "search"}
          // No transition on the shadow: it's off while the box travels (globals.css),
          // and would fade back in from nothing on landing.
          className={cn(
            "relative flex w-full items-center bg-surface-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground/80",
            isHero
              ? "h-16 gap-3 rounded-[1.375rem] pr-2 pl-5 shadow-lift sm:h-19 sm:gap-4 sm:rounded-slab sm:pr-2.5 sm:pl-6.5"
              : "h-11 gap-2.5 rounded-2xl pr-1.5 pl-4 shadow-slab",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "grid shrink-0 place-items-center *:[grid-area:1/1]",
              isHero ? "size-6" : "size-4.5",
            )}
          >
            {loading ? (
              <Spinner size="xs" className="size-full" />
            ) : (
              <HugeiconsIcon
                key={repoLink ? "repo" : "search"}
                icon={repoLink ? GithubIcon : Search01Icon}
                strokeWidth={2.2}
                className="size-full transition-[opacity,scale] duration-200 motion-reduce:transition-none starting:scale-50 starting:opacity-0"
              />
            )}
          </span>
          <Autocomplete.Input
            data-search-input=""
            aria-label="Search skills and publishers, or paste a GitHub repo"
            aria-busy={loading || undefined}
            placeholder={
              isHero ? "Skills, publishers or a repo" : "Skills or publishers"
            }
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && isLive && draft === "") toHero();
            }}
            className={cn(
              // 16px at least, or iOS zooms the page in.
              "h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground",
              isHero && "sm:text-xl",
            )}
          />
          {draft ? (
            <Button
              variant="ghost"
              size={isHero ? "icon_lg" : "icon_sm"}
              aria-label="Clear search"
              className={cn(isHero && "rounded-full")}
              onClick={() => {
                type("");
                focusSearch();
              }}
            >
              <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2.2} />
            </Button>
          ) : (
            // Not in the big box, which nobody needs a shortcut to find.
            !isHero && (
              <Kbd className="mr-1.5 max-sm:hidden pointer-coarse:hidden">
                /
              </Kbd>
            )
          )}
          {isHero ? (
            <Button
              type="submit"
              data-scene={heroGone ? undefined : "go"}
              onPointerEnter={() => setAiming(true)}
              onPointerLeave={() => setAiming(false)}
              onFocus={() => setAiming(true)}
              onBlur={() => setAiming(false)}
              // Its corners are the box's less the gap between them, so the two curves
              // run side by side.
              className="h-12 rounded-[0.875rem] px-3.5 text-base font-semibold sm:h-14 sm:rounded-[1rem] sm:px-7 sm:text-lg sm:not-pointer-coarse:h-14"
            >
              <span className="max-sm:sr-only">
                {repoLink ? "Match" : "Search"}
              </span>
              <HugeiconsIcon
                icon={ArrowRight02Icon}
                strokeWidth={2.4}
                className="size-5 sm:hidden"
              />
            </Button>
          ) : (
            // Where the big box's button comes from and goes to (globals.css).
            <span
              aria-hidden="true"
              data-scene="go"
              className="pointer-events-none absolute inset-y-1.5 right-1.5 w-12"
            />
          )}
        </form>

        <Autocomplete.Portal>
          <Autocomplete.Positioner
            anchor={box}
            sideOffset={8}
            // Below the box and shorter if it must be, or it covers the headline on a
            // laptop. On touch it may go above: the keyboard can take all the room below.
            collisionAvoidance={
              open && matchMedia("(pointer: fine)").matches
                ? { side: "none" }
                : undefined
            }
            className="z-50 w-(--anchor-width) outline-none"
          >
            <Autocomplete.Popup
              className={cn(
                FLOATING,
                "origin-top rounded-slab p-2 transition-[opacity,translate] duration-150 ease-out-cubic outline-none data-ending-style:opacity-0 data-starting-style:-translate-y-1 data-starting-style:opacity-0 motion-reduce:transition-none",
              )}
            >
              <Autocomplete.List className="max-h-[min(26rem,calc(var(--available-height)-1rem))] scroll-pb-12 overflow-y-auto">
                {(item: Suggestion) => (
                  <Autocomplete.Item
                    key={item.id}
                    value={item}
                    onClick={() => {
                      if (item.kind === "repo") {
                        go(`https://github.com/${item.repo}`, true);
                        return;
                      }
                      setOpen(false);
                      void navigate({
                        href:
                          item.kind === "add"
                            ? item.repo
                              ? `/add?repo=github.com/${item.repo}`
                              : "/add"
                            : item.kind === "publisher"
                              ? ownerHref(item.publisher.owner)
                              : skillHref(item.hit.source, item.hit.skillId),
                      });
                    }}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-[1.125rem] px-4 py-2.5 text-left outline-none data-highlighted:bg-muted",
                      // In view however far the list scrolls.
                      item.kind === "add" &&
                        "sticky bottom-0 bg-surface-5 py-3",
                      item.kind === "add" &&
                        !item.isOnly &&
                        "rounded-t-none before:absolute before:inset-x-4 before:top-0 before:h-px before:bg-border",
                    )}
                  >
                    {item.kind === "repo" ? (
                      <>
                        <HugeiconsIcon
                          icon={GithubIcon}
                          strokeWidth={2}
                          className="size-4.5 shrink-0"
                        />
                        <span className="min-w-0 truncate text-sm">
                          Find skills that fit{" "}
                          <span className="font-semibold">{item.repo}</span>
                        </span>
                      </>
                    ) : item.kind === "add" ? (
                      <span className="min-w-0 truncate text-sm text-muted-foreground">
                        {item.repo
                          ? "Is it yours? "
                          : item.isOnly
                            ? "Nothing matches. "
                            : "Not here? "}
                        <span className="font-medium text-foreground">
                          {item.repo ? "Add its skills" : "Add a skill"}
                        </span>
                      </span>
                    ) : item.kind === "publisher" ? (
                      <PublisherLine publisher={item.publisher} />
                    ) : (
                      <>
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-2">
                            <span className="truncate font-semibold sm:shrink-0">
                              {item.hit.nameHighlight
                                ? renderHighlight(item.hit.nameHighlight)
                                : item.hit.name}
                            </span>
                            <span className="truncate text-sm text-muted-foreground">
                              {item.hit.source}
                            </span>
                          </span>
                          {item.hit.description && (
                            <span className="block truncate text-sm text-muted-foreground max-sm:hidden">
                              {item.hit.description}
                            </span>
                          )}
                        </span>
                        <span className="text-sm font-medium tabular-nums">
                          {formatInstalls(item.hit.installs)}
                        </span>
                      </>
                    )}
                  </Autocomplete.Item>
                )}
              </Autocomplete.List>
            </Autocomplete.Popup>
          </Autocomplete.Positioner>
        </Autocomplete.Portal>
      </Autocomplete.Root>
    </div>
  );
}

/** A publisher among the suggestions, which are mostly skills: so it says what it is. */
function PublisherLine({ publisher }: { publisher: PublisherHit }) {
  return (
    <>
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground/7">
        <HugeiconsIcon icon={UserIcon} strokeWidth={2} className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-semibold">
            {publisher.highlight
              ? renderHighlight(publisher.highlight)
              : publisher.owner}
          </span>
          {publisher.isOfficial && <OfficialMark owner={publisher.owner} />}
        </span>
        <span className="text-sm text-muted-foreground">Publisher</span>
      </span>
      <span className="text-sm text-muted-foreground tabular-nums">
        {plural(publisher.skillCount, "skill")}
      </span>
    </>
  );
}
