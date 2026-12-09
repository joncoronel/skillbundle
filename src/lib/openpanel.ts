import { OpenPanel } from "@openpanel/web";

/**
 * Analytics, as OpenPanel's React docs set it up (openpanel.dev/docs/sdks/
 * react): one `OpenPanel` instance from `@openpanel/web`, shared by the app.
 * There is no TanStack SDK, and React apps don't need one. The SDK is part of
 * the app's own JavaScript, so unlike Next's script tag there is no separate
 * file for an ad blocker to match.
 *
 * - Events go through this site's proxy (`apiUrl`, src/routes/api/op/$.ts),
 *   which OpenPanel's ad-blocker docs recommend.
 * - The constructor does nothing on the server (`isServer()`), so creating it
 *   at module level is safe in a server render. `src/providers.tsx` imports
 *   this module so it starts on every page.
 * - Same options as app/layout.tsx on Next: screen views only. The SDK turns
 *   on only the tracking options passed in.
 * - Production builds with a client id only, as on Next, and only on the
 *   site's own host (VITE_SITE_URL). The production Worker also serves
 *   preview.skillbundle.dev, which OpenPanel refuses ("Invalid cors or
 *   secret": the project allows skillbundle.dev), and preview and test visits
 *   don't belong in the numbers anyway. Elsewhere there is no instance and
 *   `track()` does nothing. Not `disabled: true`: that queues events in
 *   memory rather than dropping them.
 */
const clientId = import.meta.env.VITE_OPENPANEL_CLIENT_ID;
const onSiteHost =
  typeof window !== "undefined" &&
  window.location.host === new URL(import.meta.env.VITE_SITE_URL).host;

export const op =
  import.meta.env.PROD && clientId && onSiteHost
    ? new OpenPanel({ clientId, apiUrl: "/api/op", trackScreenViews: true })
    : null;
