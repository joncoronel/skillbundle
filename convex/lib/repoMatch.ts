import {
  extractRepoSlug,
  matchesDemoRepo,
  repoMatchKey,
  REPO_UNREADABLE,
} from "../../src/lib/repo-match";
import {
  buildRepoFingerprint,
  fingerprintToEmbeddingInput,
  scanTree,
  type RepoFingerprint,
  type TreeScanResult,
} from "../github";
import { embedText } from "./embeddings";
import {
  fetchRepoMetadata,
  fetchRepoTree,
  NOT_MODIFIED,
  RATE_LIMITED,
} from "./github";
import {
  rankMatches,
  type GroupedRecommendation,
  type MatchCandidate,
} from "./repoRanking";

/**
 * Matches a public GitHub repo to skills: file list → fingerprint → embedding →
 * vector search → ranking. Convex (convex/recommendations.ts) and the site on D1
 * (src/server/d1/repo-match.ts) both run this, and differ only in the
 * `MatchBackend` they give it.
 */

export interface AnalyzeRepoResult {
  error: string | null;
  repoName: string;
  fingerprint: RepoFingerprint | null;
  recommendations: GroupedRecommendation[];
}

/** A repo's file list as last read. The ETag lets GitHub answer "unchanged" for free. */
export interface CachedTree {
  branch: string;
  etag: string;
  scan: TreeScanResult;
}

export interface CachedMatch {
  fingerprint: RepoFingerprint;
  embedding: number[];
  /** Null when the run that saved the rest never got to its ranking. */
  recommendations: GroupedRecommendation[] | null;
}

/** How long a match is reused for a repo that hasn't changed. */
export const MATCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** Storage, limits and vector search. `repo` is always lowercased "owner/repo". */
export interface MatchBackend {
  /** Throws the backend's own refusal when the visitor's daily allowance is spent.
   *  Consumes nothing. */
  checkAllowance(): Promise<void>;
  chargeAllowance(): Promise<void>;
  /** Charges one fresh attempt, or throws a refusal. */
  chargeAttempt(): Promise<void>;
  /** `match` is null once it is older than MATCH_CACHE_TTL_MS. */
  read(
    repo: string,
  ): Promise<{ tree: CachedTree | null; match: CachedMatch | null }>;
  /** Replaces what is stored. A null `tree` leaves the stored one alone. */
  save(
    repo: string,
    entry: {
      fingerprint: RepoFingerprint;
      embedding: number[];
      tree: CachedTree | null;
    },
  ): Promise<void>;
  saveRecommendations(
    repo: string,
    recommendations: GroupedRecommendation[],
  ): Promise<void>;
  /** The nearest listed skills, best first. */
  search(embedding: number[]): Promise<MatchCandidate[]>;
}

/**
 * One visitor's request. The demo repo is free: it neither needs nor uses the
 * allowance.
 *
 * The allowance counts runs that produced results. A limit has no refund, so it is
 * checked first and charged after; misses cost only the daily attempt budget.
 */
export async function matchRepo(
  repoUrl: string,
  backend: MatchBackend,
): Promise<AnalyzeRepoResult> {
  const parsed = extractRepoSlug(repoUrl);
  if (!parsed) {
    return {
      error: "Invalid GitHub URL",
      repoName: "",
      fingerprint: null,
      recommendations: [],
    };
  }
  // Lowercased once here because GitHub names are case-insensitive: a case
  // variant (`ShAdCn-Ui/Ui`) would otherwise miss the cache. The result keeps
  // the user's casing for display.
  const owner = parsed.owner.toLowerCase();
  const repo = parsed.repo.toLowerCase();

  const isDemo = matchesDemoRepo(owner, repo);
  if (!isDemo) await backend.checkAllowance();
  const { isFresh, ...result } = await analyze(owner, repo, backend);
  if (isFresh && !result.error && !isDemo) {
    // Losing a race to a parallel request is fine: the work is already done.
    await backend.chargeAllowance().catch(() => {});
  }
  return { ...result, repoName: `${parsed.owner}/${parsed.repo}` };
}

async function analyze(
  owner: string,
  repo: string,
  backend: MatchBackend,
): Promise<Omit<AnalyzeRepoResult, "repoName"> & { isFresh: boolean }> {
  const key = repoMatchKey(owner, repo);
  // Only the rebuild paths charge, so an answer from the cache is free.
  let isFresh = false;
  const charge = async () => {
    if (isFresh) return;
    await backend.chargeAttempt();
    isFresh = true;
  };
  const failed = (
    error: string,
    fingerprint: RepoFingerprint | null = null,
  ) => ({ error, fingerprint, recommendations: [], isFresh });

  // Always ask whether the repo has changed before trusting the cache. With a
  // GITHUB_TOKEN a 304 is free (it doesn't count against the 5,000 an hour), so
  // this costs ~100ms, and someone who just restructured their repo gets fresh
  // results at once.
  const cached = await backend.read(key);
  // Saved only with the fingerprint built from it. If its ETag were stored and the
  // run then failed, the next request would see a 304, trust the old fingerprint,
  // and serve stale results for a repo that changed.
  let tree = cached.tree;
  let hasChanged = !tree;
  if (tree) {
    const answer = await fetchRepoTree(owner, repo, [tree.branch], {
      etag: tree.etag,
    });
    // No answer, a rate limit included: go by the cache.
    if (answer && answer !== NOT_MODIFIED && answer !== RATE_LIMITED) {
      await charge();
      hasChanged = true;
      tree = {
        branch: answer.branch,
        etag: answer.etag ?? "",
        scan: scanTree(answer.entries),
      };
    }
  }

  let match = hasChanged ? null : cached.match;
  if (match?.recommendations) {
    const { fingerprint, recommendations } = match;
    return { error: null, fingerprint, recommendations, isFresh };
  }

  if (!match) {
    await charge();
    const meta = await fetchRepoMetadata(owner, repo);
    // These calls use the server's GitHub token, which may see repos a visitor
    // can't, so only a repo GitHub says is public is matched. No answer is a
    // refusal too: it can't tell us which it is.
    if (!meta || meta.private) return failed(REPO_UNREADABLE);

    if (!tree) {
      const answer = await fetchRepoTree(owner, repo, [
        ...new Set([meta.defaultBranch, "main", "master"]),
      ]);
      if (answer && answer !== NOT_MODIFIED && answer !== RATE_LIMITED) {
        tree = {
          branch: answer.branch,
          etag: answer.etag ?? "",
          scan: scanTree(answer.entries),
        };
      }
    }

    const fingerprint = await buildRepoFingerprint({
      owner,
      repo,
      branch: tree?.branch ?? meta.defaultBranch,
      description: meta.description ?? undefined,
      topics: meta.topics,
      configFiles: tree?.scan.configFiles ?? [],
      filesToFetch: tree
        ? [
            ...tree.scan.depFiles,
            ...tree.scan.workspacePackageJsonPaths,
            ...(tree.scan.readmePath ? [tree.scan.readmePath] : []),
          ]
        : FILES_WITHOUT_A_LIST,
    });
    if (
      fingerprint.packages.length === 0 &&
      fingerprint.configFiles.length === 0 &&
      !fingerprint.readmeExcerpt &&
      !fingerprint.description &&
      fingerprint.topics.length === 0
    ) {
      return failed(REPO_UNREADABLE);
    }

    let embedding: number[];
    try {
      // "query" is right for voyage-4-lite (10-11 of the top 12 on-stack in
      // the Oct 2026 bake-off, about the same as "document"). It was NOT for
      // voyage-code-4, whose query prompt sent a dependency list nowhere near
      // the skills it describes (a Next.js repo matched Aspire and Consul).
      // Re-check this if the model changes again.
      embedding = await embedText(
        fingerprintToEmbeddingInput(fingerprint),
        "query",
      );
    } catch (e) {
      console.error("Failed to embed repo fingerprint:", e);
      return failed(
        "Failed to analyze repository (embedding error)",
        fingerprint,
      );
    }
    match = { fingerprint, embedding, recommendations: null };
    await backend.save(key, {
      fingerprint,
      embedding,
      // Without an ETag there is nothing to ask GitHub about next time.
      tree: tree?.etag ? tree : null,
    });
  }

  const recommendations = rankMatches(
    match.fingerprint.packages,
    await backend.search(match.embedding),
  );
  // An empty answer isn't kept: it means the search had nothing to look in.
  if (recommendations.length > 0) {
    await backend.saveRecommendations(key, recommendations);
  }
  return {
    error: null,
    fingerprint: match.fingerprint,
    recommendations,
    isFresh,
  };
}

/** What to try when GitHub wouldn't list the repo's files. */
const FILES_WITHOUT_A_LIST = [
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "Dockerfile",
  "README.md",
  "readme.md",
  "README.MD",
  "Readme.md",
];
