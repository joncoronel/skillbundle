export type Env = {
  DB: D1Database;
  /** Raw SKILL.md files under `versions/<hash>`, and an import's parts. */
  FILES: R2Bucket;
  /** One vector per embedded skill, under its id. */
  VECTORS: Vectorize;
  /** Our relay on Vercel, which signs us in to skills.sh. Both are read as
   *  `process.env` by convex/lib/relayToken.ts. */
  SKILLS_TOKEN_URL: string;
  SKILLS_TOKEN_SECRET: string;
  /** For when the relay fails (skills-auth.ts). */
  SKILLS_SH_API_KEY: string;
  /** Read as `process.env.GITHUB_TOKEN` by convex/lib/github.ts. */
  GITHUB_TOKEN: string;
  /** Read as `process.env` by convex/lib/embeddings.ts. */
  VOYAGE_API_KEY: string;
  /** Read as `process.env` by convex/lib/jev.ts. */
  TYPESAFE_API_KEY: string;
  /** "on" lets it change the search index and the site's cached pages (live.ts). */
  LIVE_EFFECTS: string;
  /** The rest are read as `process.env` by convex/lib/typesense.ts and
   *  convex/lib/revalidate.ts, and needed only when LIVE_EFFECTS is on. */
  TYPESENSE_HOST: string;
  TYPESENSE_ADMIN_API_KEY: string;
  TYPESENSE_COLLECTION: string;
  SITE_REVALIDATE_URL: string;
  REVALIDATE_SECRET: string;
};
