export type Env = {
  DB: D1Database;
  /** Raw SKILL.md files under `versions/<hash>`, and an import's parts. */
  FILES: R2Bucket;
  /** One vector per embedded skill, under its id. */
  VECTORS: Vectorize;
  SKILLS_SH_API_KEY: string;
  /** Read as `process.env.GITHUB_TOKEN` by convex/lib/github.ts. */
  GITHUB_TOKEN: string;
  /** Read as `process.env` by convex/lib/embeddings.ts. */
  VOYAGE_API_KEY: string;
  /** Read as `process.env` by convex/lib/jev.ts. */
  TYPESAFE_API_KEY: string;
};
