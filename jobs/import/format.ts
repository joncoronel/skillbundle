// What the converter (convert.ts) writes and the loader (src/import-data.ts)
// reads. DELETE with both once production runs on D1 (plans/012, step 7).

/** Columns by table, in load order: a row's skill has to exist before it. */
export const COLUMNS = {
  skills: [
    "id",
    "source",
    "skill_id",
    "name",
    "description",
    "created_at",
    "origin",
    "installs",
    "counted_day",
    "install_rank",
    "trending_rank",
    "trending_installs",
    "hot_rank",
    "hot_change",
    "hot_installs_yesterday",
    "last_seen_at",
    "is_delisted",
    "is_duplicate",
    "is_github_only",
    "is_public_add",
    "curated_owner",
    "skill_md_url",
    "content_hash",
    "github_blob_sha",
    "content_fetched_at",
    "content_updated_at",
    "needs_discovery",
    "needs_content_fetch",
    "has_content_fetch_error",
    "discovery_fail_count",
    "content_fetch_fail_count",
    "needs_audit",
    "audit_fetched_at",
    "worst_audit_status",
    "worst_audit_risk_level",
    "needs_embedding",
    "has_embedding",
    "embedding_mode",
    "embedding_skip_reason",
    "needs_tagging",
    "tags",
    "tag_scores",
    "primary_category",
    "primary_category_confidence",
    "tags_model",
    "tags_version",
    "tagged_at",
    "tag_skip_reason",
    "needs_repo_resolution",
    "github_repo_id",
    "repo_live_name",
    "copy_count",
  ],
  skill_content: ["skill", "body"],
  install_history: ["skill", "day", "installs"],
  skill_versions: [
    "skill",
    "changed_at",
    "file_hash",
    "file_bytes",
    "content_hash",
    "previous_content_hash",
    "frontmatter_version",
    "previous_frontmatter_version",
    "description_before",
    "description_after",
    "description_changed",
    "content_changed",
    "is_baseline",
    "id",
  ],
  skill_audits: [
    "skill",
    "audits",
    "previous_worst_status",
    "previous_worst_risk_level",
    "worst_status_changed_at",
  ],
  held_sources: [
    "source",
    "status",
    "held_at",
    "decided_at",
    "skill_id",
    "installs",
    "account_created",
    "account_gone",
    "same_day_batch",
  ],
  curated_owners: ["owner", "skill_count", "repo_count"],
  well_known_indexes: [
    "source",
    "base_path",
    "index_url",
    "skill_names",
    "checked_at",
  ],
  repo_sweeps: ["repo", "branch", "etag", "swept_at"],
  repo_identities: ["repo", "repo_id", "live_name", "resolved_at"],
} as const;

export type Table = keyof typeof COLUMNS;
export type Row<T extends Table> = Record<
  (typeof COLUMNS)[T][number],
  string | number | null
>;

/** A raw SKILL.md: the SHA-256 of its bytes, and its id in Convex's storage. */
export type FileRow = { hash: string; convexId: string };
export type VectorRow = { id: string; values: number[] };

export type Kind = Table | "files" | "vectors";
export type Manifest = {
  /** Names this conversion, so a database is only ever loaded from one. */
  id: string;
  /** The Convex deployment that still serves the files. */
  convexUrl: string;
  parts: { key: string; kind: Kind; rows: number }[];
  totals: Partial<Record<Kind, number>>;
};
