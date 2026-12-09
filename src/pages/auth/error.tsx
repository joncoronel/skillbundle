"use client";

import { RouteErrorBody } from "@/components/route-error-body";

/**
 * Error page body for the sign-in and sign-up flows: src/lib/route-errors.tsx
 * uses it for any route under `/_auth`. A throw during a Clerk render or an
 * SSO callback lands here, with a route back into the app, because that is
 * the one flow a user cannot skip.
 *
 * `retry` re-runs the route's loader; src/lib/route-errors.tsx says why.
 */
export default function AuthError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    // The landmark is supplied here, unlike src/pages/main-error.tsx, because
    // the two groups own it at different levels: src/pages/main-layout.tsx
    // wraps its children in one, while the auth pages get theirs from
    // `AuthFrame`, which this replaces.
    //
    // The auth layout (src/pages/auth/layout.tsx) renders no chrome at all,
    // just a full-height background, so an auth error has no header, no brand
    // link and no nav — the only way out is this body's own "Back home" button.
    // Without the landmark there would be no main region either.
    //
    // Deliberately bare: `RouteErrorBody` owns `mx-auto max-w-2xl px-4 pt-24
    // pb-24`, and adding a box here nested `max-w-2xl` inside `max-w-2xl` — the
    // auth error's text column came out 608px against the main group's 640px,
    // so the one `<h1>` wrapped differently between the two boundaries. That is
    // the drift the shared component exists to prevent.
    <main>
      <RouteErrorBody
        error={error}
        retry={retry}
        description="Sign-in didn't load. It's usually temporary. Try again, or go back home."
      />
    </main>
  );
}
