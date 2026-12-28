/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as audits from "../audits.js";
import type * as bindAudit from "../bindAudit.js";
import type * as blockedSources from "../blockedSources.js";
import type * as crons from "../crons.js";
import type * as curated from "../curated.js";
import type * as curatedRefresh from "../curatedRefresh.js";
import type * as devSeed from "../devSeed.js";
import type * as devStats from "../devStats.js";
import type * as duplicates from "../duplicates.js";
import type * as freshness from "../freshness.js";
import type * as githubCache from "../githubCache.js";
import type * as githubOnly from "../githubOnly.js";
import type * as githubOnlyAudit from "../githubOnlyAudit.js";
import type * as heldSources from "../heldSources.js";
import type * as leaderboards from "../leaderboards.js";
import type * as lib_aiFloor from "../lib/aiFloor.js";
import type * as lib_appDay from "../lib/appDay.js";
import type * as lib_auditVerdict from "../lib/auditVerdict.js";
import type * as lib_blockedRepos from "../lib/blockedRepos.js";
import type * as lib_blockedSources from "../lib/blockedSources.js";
import type * as lib_categories from "../lib/categories.js";
import type * as lib_categoryDefinitions from "../lib/categoryDefinitions.js";
import type * as lib_detailRefresh from "../lib/detailRefresh.js";
import type * as lib_devOnly from "../lib/devOnly.js";
import type * as lib_discoveryPlacement from "../lib/discoveryPlacement.js";
import type * as lib_embeddings from "../lib/embeddings.js";
import type * as lib_github from "../lib/github.js";
import type * as lib_jev from "../lib/jev.js";
import type * as lib_matchLimits from "../lib/matchLimits.js";
import type * as lib_pageRevalidation from "../lib/pageRevalidation.js";
import type * as lib_pagination from "../lib/pagination.js";
import type * as lib_postAdd from "../lib/postAdd.js";
import type * as lib_readText from "../lib/readText.js";
import type * as lib_relayToken from "../lib/relayToken.js";
import type * as lib_repoFingerprint from "../lib/repoFingerprint.js";
import type * as lib_repoMatch from "../lib/repoMatch.js";
import type * as lib_repoRanking from "../lib/repoRanking.js";
import type * as lib_resolvePlacement from "../lib/resolvePlacement.js";
import type * as lib_revalidate from "../lib/revalidate.js";
import type * as lib_sharedSecret from "../lib/sharedSecret.js";
import type * as lib_skillHealth from "../lib/skillHealth.js";
import type * as lib_skillMatch from "../lib/skillMatch.js";
import type * as lib_skillMd from "../lib/skillMd.js";
import type * as lib_skillsApi from "../lib/skillsApi.js";
import type * as lib_skillsAuth from "../lib/skillsAuth.js";
import type * as lib_slugDecision from "../lib/slugDecision.js";
import type * as lib_source from "../lib/source.js";
import type * as lib_sourceHold from "../lib/sourceHold.js";
import type * as lib_syncPaused from "../lib/syncPaused.js";
import type * as lib_typesense from "../lib/typesense.js";
import type * as lib_versionFiles from "../lib/versionFiles.js";
import type * as lib_wellKnownProbe from "../lib/wellKnownProbe.js";
import type * as pageRevalidation from "../pageRevalidation.js";
import type * as rateLimits from "../rateLimits.js";
import type * as recommendations from "../recommendations.js";
import type * as reconcile from "../reconcile.js";
import type * as skillVersions from "../skillVersions.js";
import type * as skills from "../skills.js";
import type * as skillsAuth from "../skillsAuth.js";
import type * as tags from "../tags.js";
import type * as typesense from "../typesense.js";
import type * as wellKnown from "../wellKnown.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  audits: typeof audits;
  bindAudit: typeof bindAudit;
  blockedSources: typeof blockedSources;
  crons: typeof crons;
  curated: typeof curated;
  curatedRefresh: typeof curatedRefresh;
  devSeed: typeof devSeed;
  devStats: typeof devStats;
  duplicates: typeof duplicates;
  freshness: typeof freshness;
  githubCache: typeof githubCache;
  githubOnly: typeof githubOnly;
  githubOnlyAudit: typeof githubOnlyAudit;
  heldSources: typeof heldSources;
  leaderboards: typeof leaderboards;
  "lib/aiFloor": typeof lib_aiFloor;
  "lib/appDay": typeof lib_appDay;
  "lib/auditVerdict": typeof lib_auditVerdict;
  "lib/blockedRepos": typeof lib_blockedRepos;
  "lib/blockedSources": typeof lib_blockedSources;
  "lib/categories": typeof lib_categories;
  "lib/categoryDefinitions": typeof lib_categoryDefinitions;
  "lib/detailRefresh": typeof lib_detailRefresh;
  "lib/devOnly": typeof lib_devOnly;
  "lib/discoveryPlacement": typeof lib_discoveryPlacement;
  "lib/embeddings": typeof lib_embeddings;
  "lib/github": typeof lib_github;
  "lib/jev": typeof lib_jev;
  "lib/matchLimits": typeof lib_matchLimits;
  "lib/pageRevalidation": typeof lib_pageRevalidation;
  "lib/pagination": typeof lib_pagination;
  "lib/postAdd": typeof lib_postAdd;
  "lib/readText": typeof lib_readText;
  "lib/relayToken": typeof lib_relayToken;
  "lib/repoFingerprint": typeof lib_repoFingerprint;
  "lib/repoMatch": typeof lib_repoMatch;
  "lib/repoRanking": typeof lib_repoRanking;
  "lib/resolvePlacement": typeof lib_resolvePlacement;
  "lib/revalidate": typeof lib_revalidate;
  "lib/sharedSecret": typeof lib_sharedSecret;
  "lib/skillHealth": typeof lib_skillHealth;
  "lib/skillMatch": typeof lib_skillMatch;
  "lib/skillMd": typeof lib_skillMd;
  "lib/skillsApi": typeof lib_skillsApi;
  "lib/skillsAuth": typeof lib_skillsAuth;
  "lib/slugDecision": typeof lib_slugDecision;
  "lib/source": typeof lib_source;
  "lib/sourceHold": typeof lib_sourceHold;
  "lib/syncPaused": typeof lib_syncPaused;
  "lib/typesense": typeof lib_typesense;
  "lib/versionFiles": typeof lib_versionFiles;
  "lib/wellKnownProbe": typeof lib_wellKnownProbe;
  pageRevalidation: typeof pageRevalidation;
  rateLimits: typeof rateLimits;
  recommendations: typeof recommendations;
  reconcile: typeof reconcile;
  skillVersions: typeof skillVersions;
  skills: typeof skills;
  skillsAuth: typeof skillsAuth;
  tags: typeof tags;
  typesense: typeof typesense;
  wellKnown: typeof wellKnown;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
