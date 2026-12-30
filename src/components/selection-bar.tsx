import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Cancel01Icon,
  Copy01Icon,
  GitCompareIcon,
  ArrowUp01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  Collapsible,
  CollapsibleContent,
} from "@/components/ui/cubby-ui/collapsible";
import { Sheet, SheetContent } from "@/components/ui/cubby-ui/sheet";
import { TextMorph } from "@/components/ui/cubby-ui/text-morph/text-morph";
import { useSelectionActions, useSelectedSkills } from "@/lib/selection";
import { compareHref } from "@/lib/compare";
import { useBlockedSources } from "@/hooks/use-blocked-sources";
import { buildSelectionInstallCommand } from "@/lib/install-commands";
import { useWellKnownIndexes } from "@/hooks/use-well-known-indexes";
import { toast } from "@/components/ui/cubby-ui/toast/toast";
import { cn } from "@/lib/utils";

export function SelectionBar() {
  const selectedSkills = useSelectedSkills();
  const { clearAll, removeSkill, replaceSelection } = useSelectionActions();
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // A selection can hold well-known skills, whose command depends on what
  // their domain publishes. Without this the builder falls back to its empty
  // default and writes nothing for them.
  const { indexes: wellKnown, pending: wellKnownPending } =
    useWellKnownIndexes(selectedSkills);
  // The selection is kept in this browser, so it can outlive a block.
  const {
    blocked,
    pending: blockedPending,
    failed: blockedCheckFailed,
  } = useBlockedSources(selectedSkills);

  // Hold the sheet closed until two painted frames after mount. On reload
  // with a stored selection, the open would otherwise land inside the brief
  // window where next-themes' disableTransitionOnChange globally suppresses
  // transitions while applying the theme class at hydration — the enter
  // slide gets eaten and the bar pops in. Two rAFs clear both the hydration
  // commit and the theme snippet removal, so the open always animates.
  const [enterReady, setEnterReady] = useState(false);
  useEffect(() => {
    let second: number;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setEnterReady(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  const count = selectedSkills.length;
  const visible = enterReady && count > 0;
  const isOpen = expanded && visible;
  const canCompare = count >= 2 && count <= 3;

  useEffect(() => {
    if (!isOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setExpanded(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  async function handleCopy() {
    if (blockedCheckFailed) {
      toast({
        title: "Couldn't check these skills",
        description:
          "We check for skills we've taken down before copying. Reload the page and try again.",
      });
      return;
    }
    const left = selectedSkills.filter((s) => blocked.includes(s.source));
    const text = buildSelectionInstallCommand(
      selectedSkills.filter((s) => !blocked.includes(s.source)),
      wellKnown,
    );
    if (left.length > 0) {
      toast({
        title: `Left out ${left.length} blocked skill${left.length !== 1 ? "s" : ""}`,
        description: `We took down ${[...new Set(left.map((s) => s.source))].join(", ")} as harmful or unsuitable. Remove ${left.length !== 1 ? "them" : "it"} from your agent if you installed ${left.length !== 1 ? "them" : "it"}.`,
      });
      if (text === "") return;
    }
    // Nothing in this selection has a command. Say so instead of flipping the
    // button to "Copied!" over an empty clipboard.
    if (text === "") {
      toast({
        title: "No install command",
        description:
          "These skills' sources don't publish a skills index the CLI can read.",
      });
      return;
    }
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  // Clearing is destructive (a curated selection can be dozens of skills) and
  // the bar offers no confirmation step — so it's undoable instead. The toast
  // restores the exact snapshot taken before the clear.
  function handleClearAll() {
    const cleared = selectedSkills;
    clearAll();
    const id = toast({
      title: `Cleared ${cleared.length} skill${cleared.length !== 1 ? "s" : ""}`,
      action: {
        label: "Undo",
        onClick: () => {
          replaceSelection(cleared);
          if (id) toast.dismiss(id);
        },
      },
    });
  }

  return (
    <Sheet
      open={visible}
      modal={false}
      // `open` is controlled by selection count, so Base UI's own dismissal
      // (Escape) can't actually close the sheet — but it still swallows the
      // Escape keydown before the window listener below sees it when focus
      // is inside the popup. Route that close request to the tray collapse
      // instead, which is what Escape should mean for a status bar.
      onOpenChange={(open) => {
        if (!open) setExpanded(false);
      }}
    >
      <SheetContent
        side="bottom"
        variant="default"
        showCloseButton={false}
        // SiteFooter pads itself while a marked bar is open, so its last
        // row can scroll clear of this one (see site-footer.tsx).
        data-floating-bar=""
        data-scene="bar"
        // A non-modal status surface must never take focus: stealing it on
        // open breaks Space-Space-Space row selection (the sheet mounts on
        // the first selection) and on reload-with-stored-selection it would
        // yank focus before the user has done anything. Same on close —
        // leave focus where the user has it.
        initialFocus={false}
        finalFocus={false}
        className={cn(
          "flex flex-col overflow-hidden",
          // Mobile: the `default` (flush) variant already provides a
          // full-width bottom drawer with the directional (upward) surface
          // shadow + top inner-edge rim — no overrides needed.
          // sm+: lift into a centered, rounded floating pill with the
          // all-around solidSurface shadow (4-edge rim). The sm:dark: shadow
          // override is needed to outrank the flush variant's dark: shadow.
          // One fixed width: sized to its content, the pill jumped wider the
          // moment the list opened, and again as skills came and went.
          "sm:inset-x-auto sm:right-auto sm:bottom-5 sm:left-1/2 sm:w-96 sm:-translate-x-1/2 sm:rounded-slab sm:shadow-lift sm:after:shadow-none sm:data-ending-style:translate-y-[calc(100%+1rem)] sm:data-starting-style:translate-y-[calc(100%+1rem)] sm:dark:shadow-lift",
          // @starting-style mirror of the enter transforms: Base UI's
          // data-starting-style only animates opens it orchestrates between
          // painted frames — when the bar mounts already-open (selection
          // loading from localStorage right after hydration), there is no
          // prior frame and it pops in. @starting-style animates the
          // element's *insertion* itself, so that case slides in too.
          //
          // Keep these as `translate-y-*`, do NOT rewrite them as a literal
          // `[translate:...]` the way crossfade.tsx does. That file has no
          // horizontal transform, so a literal is equivalent there. Here
          // `sm:-translate-x-1/2` above sets `--tw-translate-x`, and the two
          // axes compose through the shared vars: a literal y would drop the
          // centering for the starting frame and the bar would slide up from
          // half its width off-centre. Hardcoding `-50%` into the literal
          // would work and would silently disagree the day the centering
          // changes.
          "starting:translate-y-full sm:starting:translate-y-[calc(100%+1rem)]",
        )}
      >
        <Collapsible open={isOpen}>
          <CollapsibleContent
            id="selection-tray"
            className="ease-[cubic-bezier(.32,.72,0,1)]!"
          >
            <ul className="max-h-[40vh] overflow-y-auto overscroll-contain p-2.5 pb-0 sm:max-h-72">
              {selectedSkills.map((skill) => (
                <li
                  key={`${skill.source}/${skill.skillId}`}
                  className="flex items-center gap-3 rounded-lg py-1.5 pr-1.5 pl-3 text-sm hover:bg-surface-hover"
                >
                  <div className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{skill.name}</span>
                    <span className="ml-2 text-muted-foreground">
                      {skill.source}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeSkill(skill.source, skill.skillId)}
                    aria-label={`Remove ${skill.name} from selection`}
                    className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <HugeiconsIcon
                      icon={Cancel01Icon}
                      strokeWidth={2}
                      className="size-3.5"
                    />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-2 px-3 py-2 sm:px-4">
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClearAll}
                className="text-muted-foreground"
              >
                Clear all
              </Button>
              {/* Compare stays rendered outside its 2–3 range — a button
                    that silently vanishes at the 4th selection makes the
                    constraint impossible to learn. Disabled buttons can't
                    show tooltips (pointer-events-none), so the rule is
                    stated as visible text instead. */}
              {!canCompare && (
                <span className="ml-auto text-xs whitespace-nowrap text-muted-foreground">
                  Needs two or three
                </span>
              )}
              <Button
                variant="secondary"
                size="sm"
                className={cn(canCompare && "ml-auto")}
                disabled={!canCompare}
                onClick={() => {
                  void navigate({
                    href: compareHref(
                      selectedSkills.map((s) => ({
                        source: s.source,
                        skillId: s.skillId,
                      })),
                    ),
                  });
                }}
                leadingIcon={
                  <HugeiconsIcon
                    icon={GitCompareIcon}
                    strokeWidth={2}
                    className="size-3.5"
                  />
                }
              >
                Compare
              </Button>
            </div>
          </CollapsibleContent>
        </Collapsible>

        <div className="flex items-center gap-2 p-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={isOpen}
            aria-controls="selection-tray"
            className="flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg pr-3 pl-1.5 text-left transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring sm:min-w-44"
          >
            {/* Grows a little each time one is added. */}
            <span
              key={count}
              className="grid h-8 min-w-8 shrink-0 place-items-center rounded-full bg-yolk px-2 text-sm font-bold text-yolk-foreground tabular-nums transition-[scale] duration-300 ease-[cubic-bezier(.34,1.6,.5,1)] motion-safe:starting:scale-70"
            >
              {count}
            </span>
            <span className="truncate text-sm font-semibold">
              {count === 1 ? "skill" : "skills"} in your list
            </span>
            <HugeiconsIcon
              icon={ArrowUp01Icon}
              strokeWidth={2.2}
              className={cn(
                "ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-300 motion-reduce:transition-none",
                isOpen && "rotate-180",
              )}
            />
          </button>
          <Button
            disabled={wellKnownPending || blockedPending}
            onClick={handleCopy}
            className="h-11 rounded-lg px-4 sm:not-pointer-coarse:h-11"
            leadingIcon={
              <HugeiconsIcon
                icon={copied ? Tick02Icon : Copy01Icon}
                strokeWidth={2.4}
              />
            }
          >
            <TextMorph value={copied ? "Copied" : "Copy install"} />
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
