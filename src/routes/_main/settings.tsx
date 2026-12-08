import { createFileRoute } from "@tanstack/react-router";
import SettingsPage, { metadata } from "@/app/(main)/settings/page";
import { CustomSettingsPageView } from "@/components/auth/settings/custom-settings-page";
import { requireSignIn, SignedInOnly } from "~/lib/auth-gates";
import { headFromMetadata } from "~/lib/next-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

/**
 * Account settings (app/(main)/settings/page.tsx on Next, rendered as is).
 * Signed out goes to sign-in, as proxy.ts did. The session list and revoke
 * run through src/server/settings.ts, which verifies the Clerk token. The
 * shell is the same for everyone, so it's cached like other static pages.
 */
export const Route = createFileRoute("/_main/settings")({
  staticData: { authGuard: true },
  beforeLoad: requireSignIn,
  headers: () => staticPageCacheHeaders(),
  head: () => {
    const head = headFromMetadata(metadata);
    head.meta.push({ name: "robots", content: "noindex" });
    return head;
  },
  component: Settings,
});

function Settings() {
  return (
    <SignedInOnly fallback={<SettingsShell />}>
      <SettingsPage />
    </SignedInOnly>
  );
}

/** The page frame with the profile tab's static view, as the Next page's
 *  own Suspense fallback draws it. */
function SettingsShell() {
  return (
    <div className="mx-auto max-w-4xl px-4 pt-12 pb-20">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">
          Account Settings
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Manage your profile, security, and billing
        </p>
      </div>
      <CustomSettingsPageView activeTab="profile" />
    </div>
  );
}
