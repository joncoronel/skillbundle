import type { Metadata } from "~/lib/page-metadata";
import { Suspense } from "react";
import {
  CustomSettingsPage,
  CustomSettingsPageView,
} from "@/components/auth/settings/custom-settings-page";

// The page is the same for everyone: the route's `beforeLoad` sends signed-out
// visitors to sign-in (src/lib/auth-gates.tsx), and all tab content is
// client-rendered (Clerk hooks, Convex queries, and the sessions server
// function fetched from the Security tab). CustomSettingsPage reads the tab
// search param (nuqs). That read suspended during Next's prerender; here the
// nuqs adapter reads the URL synchronously, so the boundary never suspends.
// Its fallback renders the identical default state (Profile tab, whose
// content shows its own skeleton until Clerk loads).

export const metadata: Metadata = {
  title: "Account Settings",
};

export default function SettingsPage() {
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

      <Suspense fallback={<CustomSettingsPageView activeTab="profile" />}>
        <CustomSettingsPage />
      </Suspense>
    </div>
  );
}
