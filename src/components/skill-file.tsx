import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowUpRight01Icon,
} from "@hugeicons/core-free-icons";
import type { SkillDetail } from "@/lib/catalog-types";
import { MarkdownContent } from "@/components/markdown-content";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/cubby-ui/dropdown-menu";
import type { PreHighlightedCode } from "@/lib/code-key";
import { rawToBlobUrl } from "@/lib/github-urls";
import { extractOutline, normalizeOutline } from "@/lib/markdown-outline";
import { cn } from "@/lib/utils";

/** Longer files are folded. A guess from the text, so the server can make it too. */
const FOLD_OVER = 2800;

/**
 * The SKILL.md. All of it is in the page, for search engines and for finding text, but a
 * long one is folded until it's asked for: it can be twenty screens, and there is more
 * page under it.
 */
export function SkillFile({
  skill,
  highlighted,
}: {
  skill: SkillDetail;
  highlighted?: PreHighlightedCode;
}) {
  const { content, skillMdUrl } = skill;
  const canFold = (content?.length ?? 0) > FOLD_OVER;
  const [isOpen, setOpen] = useState(!canFold);
  const text = useRef<HTMLDivElement>(null);

  // A link to one of its headings opens it, from here or from another site.
  useEffect(() => {
    const openFor = () => {
      const target = document.getElementById(location.hash.slice(1));
      if (!target || !text.current?.contains(target)) return;
      setOpen(true);
      requestAnimationFrame(() => target.scrollIntoView());
    };
    openFor();
    addEventListener("hashchange", openFor);
    return () => removeEventListener("hashchange", openFor);
  }, []);

  const outline = content ? normalizeOutline(extractOutline(content)) : [];
  return (
    <>
      <div className="-mt-2 mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="max-w-[52ch] text-sm text-muted-foreground">
          This is what your agent reads. It was written by the skill’s author.
        </p>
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
                className="max-h-96 max-w-80 overflow-y-auto"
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
      </div>
      {content ? (
        <>
          <div
            ref={text}
            // Tabbing to a link in the folded part would scroll it into a window with
            // no way back, so that opens it.
            onFocus={(e) => {
              if (e.target.matches(":focus-visible")) setOpen(true);
            }}
            className={cn(
              !isOpen &&
                "max-h-[36rem] overflow-hidden mask-[linear-gradient(#000_70%,transparent)]",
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
              <Button variant="secondary" onClick={() => setOpen(true)}>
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
}
