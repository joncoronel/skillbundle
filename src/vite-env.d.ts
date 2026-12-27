/// <reference types="vite/client" />

// The public values the app reads, from the mode's env file (see the env
// notes in vite.config.mts). A build fails if one the code uses is unset, so
// they are typed as always present.
interface ImportMetaEnv {
  readonly VITE_SITE_URL: string;
  readonly VITE_CONVEX_URL: string;
  /** Which database the pages read (src/lib/backend.ts). */
  readonly VITE_BACKEND: "convex" | "d1";
  readonly VITE_CLERK_PUBLISHABLE_KEY: string;
  readonly VITE_TURNSTILE_SITE_KEY: string;
  // Empty outside production: analytics is off there.
  readonly VITE_OPENPANEL_CLIENT_ID?: string;
  // Empty outside production when search isn't configured (CI).
  readonly VITE_TYPESENSE_HOST?: string;
  readonly VITE_TYPESENSE_SEARCH_KEY?: string;
  readonly VITE_TYPESENSE_COLLECTION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
