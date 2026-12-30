import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { parseAsString, useQueryState } from "nuqs";
import { HugeiconsIcon } from "@hugeicons/react";
import { GithubIcon } from "@hugeicons/core-free-icons";
import Link from "@/components/link";
import { PageFrame, PageHeader } from "@/components/page";
import { Peep } from "@/components/peep";
import { PLUS_TICK, PlusTick, SLAB } from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { useHydrated } from "@/hooks/use-hydrated";
import { FLOATING } from "@/lib/floating";
import {
  folderInLink,
  isInFolder,
  MAX_PER_REQUEST,
  type AddResult,
  type FoundRepo,
} from "@/lib/add-skill";
import type { PageMeta } from "@/lib/page-head";
import { rawToBlobUrl } from "@/lib/github-urls";
import { extractRepoSlug } from "@/lib/repo-match";
import { changeStep } from "@/lib/scene";
import { skillHref } from "@/lib/skill-urls";
import { cn, plural } from "@/lib/utils";
import { askForSkills, findRepoSkills } from "@/server/add-skill";

export const metadata: PageMeta = {
  title: "Add a skill - Skillpeep",
  description:
    "Published a skill for AI coding agents on GitHub? Paste the repo’s link to have it listed.",
  path: "/add",
};

/** What's under the link. Nothing is how it works, or what went wrong. */
type Step =
  | null
  | { at: "reading" }
  | { at: "found"; id: number; repo: FoundRepo; link: string };

/** Turns a refusal into an error, with its message for the visitor. Null when they
 *  cancelled the bot check. */
async function resultOf<T>(answer: Promise<AddResult<T>>): Promise<T | null> {
  const given = await answer;
  if (given.ok) return given.result;
  if (given.cancelled) return null;
  throw new Error(given.message);
}

/**
 * Adding a skill: a link to a GitHub repo, then which of its skills. A page and not a
 * drawer, so that it has an address to link to and to come back to: the same link says
 * later how far its skills have got.
 */
export default function AddPage() {
  const [asked, setAsked] = useQueryState(
    "repo",
    parseAsString.withDefault(""),
  );
  // Another repo in the address, from the header's search or the Back button, starts the
  // page over. The one just sent from here is in it already.
  const [visit, setVisit] = useState({ asked, sent: asked, id: 0 });
  if (asked !== visit.asked)
    setVisit({
      asked,
      sent: asked,
      id: asked === visit.sent ? visit.id : visit.id + 1,
    });
  return (
    <AddSkill
      key={visit.id}
      asked={asked}
      onAsk={(url) => {
        setVisit((now) => ({ ...now, sent: url }));
        void setAsked(url);
      }}
    />
  );
}

function AddSkill({
  asked,
  onAsk,
}: {
  asked: string;
  onAsk: (url: string) => void;
}) {
  const [link, setLink] = useState(asked);
  const isHydrated = useHydrated();
  const [step, setStep] = useState<Step>(null);
  const find = useMutation({
    mutationFn: (url: string) => resultOf(findRepoSkills(url)),
  });
  const [isWrong, setIsWrong] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    // Without the query: a private file's Raw link has a token in it, and this goes in the
    // address.
    const url = rawToBlobUrl(link.trim().split("?")[0]!);
    const isRepo = extractRepoSlug(url) !== null;
    setIsWrong(!isRepo);
    if (!isRepo) return;
    onAsk(url);
    changeStep(() => setStep({ at: "reading" }));
    // Here and not in `useMutation`, which would run them after the visitor has left.
    find.mutate(url, {
      onSuccess: (repo) =>
        changeStep(() =>
          setStep(repo && { at: "found", id: Date.now(), repo, link: url }),
        ),
      onError: () => changeStep(() => setStep(null)),
    });
  }

  const problem = isWrong
    ? "That isn’t a link to a GitHub repo. It should look like github.com/owner/repo."
    : find.error
      ? find.error.message
      : null;

  return (
    <PageFrame>
      <div className="mx-auto max-w-[44rem]">
        <PageHeader title="Add a skill">
          Published one on GitHub? Paste its link and pick what to list. Skills
          that are on skills.sh show up here by themselves.
        </PageHeader>
        <form
          onSubmit={submit}
          className={cn(
            SLAB,
            "flex h-16 items-center gap-3 pr-2 pl-5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground/80",
          )}
        >
          <HugeiconsIcon
            icon={GithubIcon}
            strokeWidth={2}
            className="size-5.5 shrink-0"
          />
          <input
            aria-label="Link to the GitHub repo"
            aria-invalid={problem ? true : undefined}
            aria-describedby="add-problem"
            placeholder="github.com/owner/repo"
            enterKeyHint="go"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
              setIsWrong(false);
            }}
            className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
          />
          <Button
            type="submit"
            disabled={!isHydrated || find.isPending || link.trim() === ""}
            className="h-12 rounded-[1.125rem] px-5 text-base font-semibold sm:not-pointer-coarse:h-12"
          >
            Find<span className="max-sm:sr-only"> skills</span>
          </Button>
        </form>
        <p
          id="add-problem"
          role="alert"
          className="mt-3 px-3 text-sm text-danger-foreground empty:hidden"
        >
          {problem}
        </p>
        <p role="status" className="sr-only">
          {step?.at === "reading"
            ? "Reading the repo"
            : step &&
              `${plural(step.repo.skills.length, "skill")} found in ${step.repo.fullName}`}
        </p>
        <div className="mt-8" aria-busy={find.isPending}>
          {step?.at === "reading" ? (
            <Reading />
          ) : step ? (
            <Found
              // A new look at a repo starts over.
              key={step.id}
              repo={step.repo}
              link={step.link}
            />
          ) : (
            !problem && <HowItWorks />
          )}
        </div>
      </div>
    </PageFrame>
  );
}

function HowItWorks() {
  return (
    <ol
      data-scene="sheet-words"
      className="grid gap-5 px-3 text-sm sm:grid-cols-3"
    >
      {[
        ["Paste a link", "To a public repo, or to one skill’s folder in it."],
        [
          "Pick the skills",
          "Each needs a SKILL.md with a name and description.",
        ],
        [
          "We look at new repos",
          "Once. After that, more skills from the repo go straight in.",
        ],
      ].map(([title, text], i) => (
        <li key={title}>
          <p className="font-semibold">
            <span className="mr-1.5 text-muted-foreground">{i + 1}</span>
            {title}
          </p>
          <p className="mt-1 text-muted-foreground">{text}</p>
        </li>
      ))}
    </ol>
  );
}

function Reading() {
  return (
    <>
      <div data-scene="sheet-words" className="mb-3 flex items-end gap-3 px-3">
        <Peep isReading className="h-7" />
        <p className="text-sm">Reading the repo</p>
      </div>
      <div
        data-scene="sheet"
        aria-hidden="true"
        className={cn(SLAB, "space-y-7 p-6")}
      >
        {["w-40", "w-32", "w-48"].map((width) => (
          <div key={width} className="space-y-2.5">
            <Skeleton className={cn("h-4", width)} />
            <Skeleton className="h-3.5 w-4/5" />
          </div>
        ))}
      </div>
    </>
  );
}

function Found({ repo, link }: { repo: FoundRepo; link: string }) {
  const { fullName, source, skills, hasMore } = repo;
  const open = skills.filter((s) => s.state === "new");
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => {
    // The one they pointed at, or the only one there is.
    const folder = folderInLink(link);
    const meant = open.filter((s) => isInFolder(s.path, folder));
    return new Set(
      (meant.length > 0 ? meant : open.length === 1 ? open : [])
        .slice(0, MAX_PER_REQUEST)
        .map((s) => s.path),
    );
  });
  const [sent, setSent] = useState<{ isKnown: boolean } | null>(null);
  const ask = useMutation({
    mutationFn: () => resultOf(askForSkills(link, [...picked])),
  });
  // Until the next step is on screen, too.
  const isSending = ask.isPending || Boolean(ask.data);
  const isKnown = sent?.isKnown ?? repo.standing === "known";
  const isFull = picked.size >= MAX_PER_REQUEST;

  if (skills.length === 0)
    return (
      <div data-scene="sheet" className={cn(SLAB, "px-6 py-12 text-center")}>
        <p className="text-title">No skills found in {fullName}</p>
        <p className="mx-auto mt-2 max-w-[46ch] text-sm text-muted-foreground">
          A skill is a folder with a SKILL.md that starts with a name and a
          description. If yours are deep in the repo, paste a link to their
          folder.
        </p>
      </div>
    );

  if (sent)
    return (
      <div
        data-scene="sheet"
        className={cn(SLAB, "scroll-mt-24 px-6 py-12 text-center")}
      >
        {/* Comes up once the sheet has nearly settled. */}
        <div className="overflow-clip pt-2 [--peep-pop-delay:220ms]">
          <Peep happy className="peep-pop mx-auto h-11" />
        </div>
        {/* The button that was pressed is gone, so the answer takes its focus, and is
            read out for it. */}
        <h2
          ref={focus}
          tabIndex={-1}
          aria-describedby="add-sent"
          className="mt-5 text-title outline-none"
        >
          {isKnown ? "Added" : "Sent for review"}
        </h2>
        <p
          id="add-sent"
          className="mx-auto mt-2 max-w-[46ch] text-sm text-balance text-muted-foreground"
        >
          {isKnown
            ? `${plural(picked.size, "skill")} from ${fullName} will be listed in a minute or so.`
            : `${fullName} is new here, so we’ll check it before listing the ${picked.size === 1 ? "skill" : `${picked.size} skills`} you picked. To see if ${picked.size === 1 ? "it’s" : "they’re"} listed yet, paste the link here again.`}
        </p>
      </div>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        ask.mutate(undefined, {
          onSuccess: (answer) => answer && changeStep(() => setSent(answer)),
        });
      }}
    >
      <div data-scene="sheet-words" className="mb-3 px-3 text-sm">
        <h2 className="font-semibold">
          {plural(skills.length, "skill")} in {fullName}
        </h2>
        <p className="text-muted-foreground">{STANDING[repo.standing]}</p>
      </div>
      <ul data-scene="sheet" className={cn(SLAB, "scroll-mt-24 p-2")}>
        {skills.map((skill) => (
          <li key={skill.path}>
            <SkillChoice
              skill={skill}
              source={source}
              isWaiting={repo.standing !== "known"}
              isPicked={picked.has(skill.path)}
              isFull={isFull}
              onToggle={() =>
                setPicked((now) => {
                  const next = new Set(now);
                  if (!next.delete(skill.path)) next.add(skill.path);
                  return next;
                })
              }
            />
          </li>
        ))}
      </ul>
      {hasMore && (
        <p className="mt-3 px-3 text-sm text-muted-foreground">
          There are more in this repo. Paste a link to a folder to see the ones
          in it.
        </p>
      )}
      {open.length > 0 && (
        // In view the whole way down a long list, and over your list's bar when that's open.
        <div
          className={cn(
            FLOATING,
            "sticky bottom-5 z-10 mt-4 flex items-center justify-between gap-4 rounded-slab p-2.5 pl-6 [body:has([data-floating-bar][data-open])_&]:bottom-28",
          )}
        >
          <p className="text-sm text-muted-foreground">
            {isFull
              ? `${MAX_PER_REQUEST} at a time is the most.`
              : picked.size === 0
                ? "Pick the skills to add"
                : `${picked.size} picked`}
          </p>
          <Button
            type="submit"
            size="lg"
            disabled={picked.size === 0 || isSending}
            className="h-11 rounded-lg px-5 font-semibold sm:not-pointer-coarse:h-11"
          >
            {isSending
              ? "Sending"
              : isKnown
                ? "Add to Skillpeep"
                : "Send for review"}
          </Button>
        </div>
      )}
      <p
        role="alert"
        className="mt-3 px-3 text-sm text-danger-foreground empty:hidden"
      >
        {ask.error?.message}
      </p>
    </form>
  );
}

const focus = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

const STANDING: Record<FoundRepo["standing"], string> = {
  new: "This repo is new here, so we look at it once before listing its skills.",
  waiting:
    "We haven’t looked at this repo yet. What you add now waits along with it.",
  known: "We know this repo, so its skills go straight in.",
};

function SkillChoice({
  skill,
  source,
  isWaiting,
  isPicked,
  isFull,
  onToggle,
}: {
  skill: FoundRepo["skills"][number];
  source: string;
  isWaiting: boolean;
  isPicked: boolean;
  isFull: boolean;
  onToggle: () => void;
}) {
  const about = (
    <span className="min-w-0 flex-1">
      <span className="block truncate font-semibold">{skill.name}</span>
      <span className="line-clamp-2 text-sm text-muted-foreground">
        {skill.description}
      </span>
    </span>
  );
  const row = "flex items-center gap-4 rounded-[1.125rem] px-4 py-3";
  if (skill.state !== "new")
    return (
      <div className={row}>
        {about}
        <span className="shrink-0 text-sm">
          {skill.state === "listed" ? (
            <Link
              href={skillHref(skill.listedUnder ?? source, skill.skillId)}
              className="font-medium underline underline-offset-3"
            >
              Listed
            </Link>
          ) : (
            <span className="text-muted-foreground">
              {isWaiting ? "Waiting for us" : "Being added"}
            </span>
          )}
        </span>
      </div>
    );
  const isDisabled = isFull && !isPicked;
  return (
    <label
      className={cn(
        row,
        "relative has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring",
        isDisabled ? "opacity-45" : "cursor-pointer hover:bg-muted/70",
      )}
    >
      <input
        type="checkbox"
        checked={isPicked}
        disabled={isDisabled}
        onChange={onToggle}
        className="pointer-events-none absolute size-px opacity-0"
      />
      {about}
      <span
        aria-hidden="true"
        className={cn(PLUS_TICK, isPicked && "bg-yolk text-yolk-foreground")}
      >
        <PlusTick isOn={isPicked} />
      </span>
    </label>
  );
}
