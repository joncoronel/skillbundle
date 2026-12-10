import type { PageMeta } from "@/lib/page-head";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

/**
 * Nested under `/sign-in` rather than sitting at `/reset-password`:
 * `src/server/robots.ts` disallows the `/sign-in/` prefix, so this is excluded
 * from crawling without a new rule, and `src/lib/sitemap-entries.ts` already
 * reserves `sign-in` against the `/[org]` catch-all. A root-level
 * `/reset-password` would have needed both edits.
 */
export const metadata: PageMeta = {
  title: "Reset password",
  noindex: true,
};

export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}
