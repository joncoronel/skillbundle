import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach } from "vitest";
import type { Env } from "../src/env";

declare global {
  // The one way to type `env` in tests.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Cloudflare {
    interface Env extends JobsEnv {
      MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
      DAILY_SYNC: Workflow;
      CLEAR_PAGES: Workflow;
      HOURLY_LISTS: Workflow;
      REBUILD_SEARCH: Workflow;
      ADD_REQUESTED: Workflow;
    }
  }
  type JobsEnv = Env;
}

// Every test starts with an empty, migrated database.
beforeEach(async () => {
  await reset();
  await applyD1Migrations(env.DB, env.MIGRATIONS);
});
