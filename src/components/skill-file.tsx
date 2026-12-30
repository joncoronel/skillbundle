import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowUpRight01Icon,
} from "@hugeicons/core-free-icons";
import type { SkillDetail, SkillVersion } from "@/lib/catalog-types";
import {
  diffViewerQuery,
  FileHistory,
  type AskedChange,
} from "@/components/file-history";
import { versionDiffQueryOptions } from "@/components/skill-history-diff-query";
import { MarkdownContent } from "@/components/markdown-content";
import { SLAB } from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/cubby-ui/dropdown-menu";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/cubby-ui/toggle-group";
import type { PreHighlightedCode } from "@/lib/code-key";
import { FLOATING, FLOATING_LEVEL } from "@/lib/floating";
import { rawToBlobUrl } from "@/lib/github-urls";
import { extractOutline, normalizeOutline } from "@/lib/markdown-outline";
import { SKILL_VERSION_LIMIT } from "@/lib/skill-copies";
import { cn, formatDate, plural } from "@/lib/utils";

/** Longer files are folded. A guess from the text, so the server can make it too. */
const FOLD_OVER = 2800;

/**
 * The SKILL.md, which is what the page is about, and how it has changed: one sheet with a
 * switch between the two.
 *
 * `#history` opens the changes. It's where the old Changes tab's address leads.
 */
export function SkillFile({
  skill,
  versions,
  asked,
  highlighted,
}: {
  skill: SkillDetail;
  /** Newest first. */
  versions: SkillVersion[];
  /** A change to show, from the chart's marks. */
  asked: AskedChange | null;
  highlighted?: PreHighlightedCode;
}) {
  const [showsChanges, setShowsChanges] = useState(false);
  const [answered, setAnswered] = useState(asked);
  if (asked !== answered) {
    setAnswered(asked);
    setShowsChanges(true);
  }
  const [isOpen, setOpen] = useState((skill.content?.length ?? 0) <= FOLD_OVER);
  const open = useCallback(() => setOpen(true), []);
  const queryClient = useQueryClient();
  const changes = versions.length - 1;

  useEffect(() => {
    const openFor = () => {
      if (location.hash === "#history" && changes > 0) setShowsChanges(true);
    };
    openFor();
    addEventListener("hashchange", openFor);
    return () => removeEventListener("hashchange", openFor);
  }, [changes]);

  const { skillMdUrl } = skill;
  const outline = useMemo(
    () =>
      skill.content ? normalizeOutline(extractOutline(skill.content)) : [],
    [skill.content],
  );

  return (
    <section
      id="file"
      aria-labelledby="file-title"
      className={cn(SLAB, "min-w-0 scroll-mt-26 p-5 sm:p-6")}
    >
      <div
        id="history"
        className="mb-5 flex min-h-8 scroll-mt-32 flex-wrap items-center justify-between gap-x-6 gap-y-3"
      >
        <h2 id="file-title" className={changes > 0 ? "sr-only" : "text-title"}>
          The skill file
        </h2>
        {changes > 0 ? (
          <ToggleGroup
            aria-label="What to show"
            size="sm"
            value={[showsChanges ? "changes" : "file"]}
            onValueChange={(next: string[]) => {
              if (next[0]) setShowsChanges(next[0] === "changes");
            }}
          >
            <ToggleGroupItem value="file">The skill file</ToggleGroupItem>
            <ToggleGroupItem
              value="changes"
              // There by the time it's pressed.
              onPointerEnter={() => {
                void queryClient.prefetchQuery(diffViewerQuery);
                void queryClient.prefetchQuery(
                  versionDiffQueryOptions({
                    from: versions[1],
                    to: versions[0],
                  }),
                );
              }}
            >
              {versions.length >= SKILL_VERSION_LIMIT
                ? `${changes}+ changes`
                : plural(changes, "change")}
            </ToggleGroupItem>
          </ToggleGroup>
        ) : (
          versions.length > 0 && (
            <p className="order-last w-full text-sm text-muted-foreground">
              No changes since we first saw it on{" "}
              {formatDate(versions[0].changedAt)}.
            </p>
          )
        )}
        {showsChanges ? (
          <p className="text-sm text-muted-foreground">
            Since {formatDate(versions[changes].changedAt)}
          </p>
        ) : (
          <div className="flex gap-2">
            {outline.length > 2 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="secondary"
                      size="sm"
                      trailingIcon={
                        <HugeiconsIcon
                          icon={ArrowDown01Icon}
                          strokeWidth={2.2}
                          className="size-3.5"
                        />
                      }
                    />
                  }
                >
                  Jump to
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  level={FLOATING_LEVEL}
                  className={cn("max-h-96 max-w-80 overflow-y-auto", FLOATING)}
                >
                  {outline.map((heading) => (
                    <DropdownMenuItem
                      key={heading.id}
                      onClick={() => {
                        setOpen(true);
                        // After the menu has given the focus back.
                        setTimeout(() => {
                          document
                            .getElementById(heading.id)
                            ?.scrollIntoView({ block: "start" });
                        }, 60);
                      }}
                    >
                      <span
                        className="truncate"
                        style={{
                          paddingLeft: `${(heading.level - 1) * 0.875}rem`,
                        }}
                      >
                        {heading.title}
                      </span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {skillMdUrl && (
              <Button
                variant="secondary"
                size="sm"
                nativeButton={false}
                render={
                  <a
                    href={rawToBlobUrl(skillMdUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
                trailingIcon={
                  <HugeiconsIcon
                    icon={ArrowUpRight01Icon}
                    strokeWidth={2.2}
                    className="size-3.5"
                  />
                }
              >
                Source
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Hidden and not taken away, so it's still open where it was. */}
      <div hidden={showsChanges}>
        <Document
          skill={skill}
          highlighted={highlighted}
          isOpen={isOpen}
          onOpen={open}
        />
      </div>
      {showsChanges && (
        <div className="transition-[opacity,translate] duration-250 ease-out-cubic motion-reduce:transition-none starting:translate-y-2 starting:opacity-0">
          <FileHistory versions={versions} asked={asked} />
        </div>
      )}
    </section>
  );
}

/**
 * The file as it is. All of it is in the page, for search engines and for finding text,
 * but a long one is folded until it's asked for: it can be twenty screens, and there is
 * more page under it.
 */
const Document = memo(function Document({
  skill: { content, skillMdUrl },
  highlighted,
  isOpen,
  onOpen,
}: {
  skill: SkillDetail;
  highlighted?: PreHighlightedCode;
  isOpen: boolean;
  onOpen: () => void;
}) {
  const text = useRef<HTMLDivElement>(null);
  // A link to one of its headings opens it, from here or from another site.
  useEffect(() => {
    const openFor = () => {
      const target = document.getElementById(location.hash.slice(1));
      if (!target || !text.current?.contains(target)) return;
      onOpen();
      requestAnimationFrame(() => target.scrollIntoView());
    };
    openFor();
    addEventListener("hashchange", openFor);
    return () => removeEventListener("hashchange", openFor);
  }, [onOpen]);

  return (
    <>
      {content ? (
        <>
          <div
            ref={text}
            // Tabbing to a link in the folded part would scroll it into a window with
            // no way back, so that opens it.
            onFocus={(e) => {
              if (e.target.matches(":focus-visible")) onOpen();
            }}
            className={cn(
              !isOpen &&
                "max-h-[30rem] overflow-hidden mask-[linear-gradient(#000_70%,transparent)]",
            )}
          >
            <MarkdownContent
              preHighlighted={highlighted}
              baseUrl={skillMdUrl ?? null}
              headingIds
              measured
            >
              {content}
            </MarkdownContent>
          </div>
          {!isOpen && (
            <div className="mt-2 flex justify-center">
              <Button variant="secondary" onClick={onOpen}>
                Show the whole file
              </Button>
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          We couldn’t read a SKILL.md for this skill.
        </p>
      )}
    </>
  );
});
