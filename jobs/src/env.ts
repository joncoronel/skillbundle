export type Env = {
  DB: D1Database;
  /** Raw SKILL.md files under `versions/<hash>`, and an import's parts. */
  FILES: R2Bucket;
  /** One vector per embedded skill, under its id. */
  VECTORS: Vectorize;
  SKILLS_SH_API_KEY: string;
};
