import { useMemo, useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useNavigate } from "@tanstack/react-router";
import { api } from "@convex/_generated/api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogBody,
  DialogFooter,
  DialogClose,
  createDialogHandle,
} from "@/components/ui/cubby-ui/dialog";
import { Input } from "@/components/ui/cubby-ui/input";
import { Textarea } from "@/components/ui/cubby-ui/textarea";
import { Button } from "@/components/ui/cubby-ui/button";
import { useBundleActions, useSelectedSkills } from "@/lib/bundle-selection";
import { useLocalBundleActions, useLocalBundles } from "@/lib/local-bundles";
import { localBundleHref, localWatchedKeys } from "@/lib/local-bundles-core";
import { track } from "@/lib/analytics";
import { useUserPlan } from "@/hooks/use-user-plan";
import { UpgradeBanner } from "@/components/upgrade-banner";
import { toast } from "@/components/ui/cubby-ui/toast/toast";
import {
  FREE_WATCHED_SKILLS,
  MAX_BUNDLE_DESCRIPTION_LENGTH,
  MAX_BUNDLE_NAME_LENGTH,
  watchKey,
} from "@/lib/bundle-limits";

export type SaveBundleDialogHandle = ReturnType<typeof createDialogHandle>;

export function createSaveBundleDialogHandle(): SaveBundleDialogHandle {
  return createDialogHandle();
}

interface SaveBundleDialogProps {
  handle: SaveBundleDialogHandle;
}

export function SaveBundleDialog({ handle }: SaveBundleDialogProps) {
  const selectedSkills = useSelectedSkills();
  const { clearAll } = useBundleActions();
  const createBundle = useMutation(api.bundles.createBundle);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const { limits } = useUserPlan();
  // Skip the query until authenticated. countByUser returns 0 for anonymous
  // users, so subscribing while signed out is wasted work — and gating on auth
  // also drops the redundant unauthenticated re-run during the Clerk → Convex
  // token handoff. Mirrors useUserPlan and fork-bundle-button.
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const accountKeys = useQuery(
    api.bundles.listWatchedSkillKeys,
    isAuthenticated ? {} : "skip",
  );
  // Signed out, it saves to this browser under the free plan's limit.
  const local = !authLoading && !isAuthenticated;
  const localBundles = useLocalBundles();
  const localActions = useLocalBundleActions();
  const watchedKeys = local
    ? localBundles && Array.from(localWatchedKeys(localBundles))
    : accountKeys;
  const maxWatchedSkills = local
    ? FREE_WATCHED_SKILLS
    : limits?.maxWatchedSkills;
  const count = selectedSkills.length;
  // Union, not `watched >= max`. The server counts distinct skills across all
  // bundles and unions the incoming set in, so re-filing skills you already
  // watch is free — a bare count blocked at exactly the limit and showed an
  // upgrade banner in place of the form for an operation that would have
  // succeeded. Contradicted the plate's own row saying lists are unlimited.
  const atLimit = useMemo(() => {
    if (maxWatchedSkills === undefined || watchedKeys === undefined)
      return false;
    if (!Number.isFinite(maxWatchedSkills)) return false;
    const union = new Set(watchedKeys);
    for (const s of selectedSkills) union.add(watchKey(s));
    return union.size > maxWatchedSkills;
  }, [maxWatchedSkills, watchedKeys, selectedSkills]);

  const trimmedDescription = description.trim();
  const descriptionOverLimit =
    trimmedDescription.length > MAX_BUNDLE_DESCRIPTION_LENGTH;

  function finish(href: string) {
    // The activation event. `skillCount` only — never the bundle name or its
    // contents, which are the user's (see src/lib/analytics.ts).
    track("bundle_created", { skillCount: selectedSkills.length });

    clearAll();
    setName("");
    setDescription("");
    handle.close();
    void navigate({ href: href });
  }

  async function handleSave() {
    // Enter in the name field calls this too, and a disabled button does not
    // stop it, so guard what the button's `disabled` guards.
    if (
      saving ||
      atLimit ||
      !name.trim() ||
      count === 0 ||
      descriptionOverLimit ||
      authLoading
    )
      return;

    if (local) {
      const result = localActions.create({
        name: name.trim(),
        description:
          trimmedDescription.length > 0 ? trimmedDescription : undefined,
        skills: selectedSkills,
      });
      if (!result.ok) {
        toast.error({ title: "Cannot save bundle", description: result.error });
        return;
      }
      finish(localBundleHref(result.id));
      return;
    }

    setSaving(true);
    try {
      const result = await createBundle({
        name: name.trim(),
        description:
          trimmedDescription.length > 0 ? trimmedDescription : undefined,
        skills: selectedSkills.map(({ source, skillId }) => ({
          source,
          skillId,
        })),
      });

      finish(`/bundle/${result.urlId}`);
    } catch (error) {
      let message = "Failed to save bundle";
      if (error instanceof ConvexError && typeof error.data === "string") {
        message = error.data;
      } else if (error instanceof Error) {
        message = error.message;
      }
      toast.error({ title: "Cannot save bundle", description: message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog handle={handle}>
      <DialogContent variant="inset">
        <DialogHeader>
          <DialogTitle className="font-semibold">Save bundle</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {atLimit ? (
            <UpgradeBanner
              message={
                local
                  ? `Saving these would take this browser past the free plan's ${FREE_WATCHED_SKILLS} watched skills. Sign in and upgrade to Pro to watch as many as you like.`
                  : `Saving these would take you past the free plan's ${maxWatchedSkills ?? FREE_WATCHED_SKILLS} watched skills. Upgrade to Pro to watch as many as you like.`
              }
            />
          ) : (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="bundle-name"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Bundle name
                </label>
                <Input
                  id="bundle-name"
                  placeholder="My React stack"
                  value={name}
                  maxLength={MAX_BUNDLE_NAME_LENGTH}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSave();
                  }}
                />
              </div>
              <div>
                <label
                  htmlFor="bundle-description"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Description
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    Optional
                  </span>
                </label>
                <Textarea
                  id="bundle-description"
                  placeholder="What's this bundle for?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="min-h-20"
                  maxLength={MAX_BUNDLE_DESCRIPTION_LENGTH + 50}
                />
                <div className="mt-1 flex items-center justify-end text-xs text-muted-foreground tabular-nums">
                  <span
                    className={
                      descriptionOverLimit
                        ? "font-medium text-destructive"
                        : undefined
                    }
                  >
                    {trimmedDescription.length} /{" "}
                    {MAX_BUNDLE_DESCRIPTION_LENGTH}
                  </span>
                </div>
              </div>
              {/* No visibility control here. A bundle is created closed and
                  sharing is a switch on the bundle page — asking at creation
                  time made people decide before they had anything to decide
                  about. */}
              {local ? (
                <p className="text-sm text-muted-foreground">
                  {count} skill{count !== 1 ? "s" : ""} will be saved in this
                  browser. Sign in to share it or open it on another device; it
                  moves to your account when you do.
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {count} skill{count !== 1 ? "s" : ""} will be saved. Only you
                  can see this bundle until you share it.
                </p>
              )}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose
            render={
              <Button variant="outline" disabled={saving}>
                Cancel
              </Button>
            }
          />
          <Button
            variant="primary"
            onClick={handleSave}
            disabled={
              atLimit ||
              !name.trim() ||
              saving ||
              descriptionOverLimit ||
              authLoading
            }
            // Not `loading`: Button's loading state hides the label, and this
            // one says what is happening.
            aria-busy={saving || undefined}
            // Keeps focus on the button while it is disabled for the save, so
            // a failed save leaves the keyboard where it was.
            focusableWhenDisabled={saving}
          >
            {saving ? "Saving…" : "Save bundle"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
