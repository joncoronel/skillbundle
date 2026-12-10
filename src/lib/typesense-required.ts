import "@tanstack/react-start/server-only";
import { isTypesenseConfigured } from "~/lib/search/typesense";

/**
 * Whether the `/skills` loaders should query Typesense.
 *
 * Missing Typesense values are fatal only in production, and there the build
 * already refuses them: vite.config.mts's `everyPublicValueSet` stops a
 * `--mode production` build that lacks any of the three. Staging and dev
 * builds may run without them (`OPTIONAL_OUTSIDE_PRODUCTION`): CI has no
 * Typesense secrets, fork PRs never get them, and a fresh clone has none. There
 * the loaders return empty and the two `/skills` e2e specs skip.
 *
 * On Next this module also threw at module scope on a production deployment,
 * because the category pages prerendered and an empty build would have
 * shipped. The build-time check replaced that; a runtime throw here could only
 * ever fire on a staging build, which is where empty is meant to be allowed.
 */
export const TYPESENSE_AVAILABLE = isTypesenseConfigured();
