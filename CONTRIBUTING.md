# Contributing

Thanks for taking an interest in SkillBundle.

## Before you open a pull request

- **Open an issue first** for anything bigger than a small fix, so we can agree on the approach before you spend time on it.
- Bug reports and feature ideas are welcome as issues on their own, no pull request needed.
- For security issues, follow [SECURITY.md](./SECURITY.md) instead of opening a public issue.

## Running it locally

The app runs on a small made-up catalog, with no accounts. Search needs a [Typesense](https://typesense.org) server and stays off without one, and repo matching only works deployed.

You need [pnpm](https://pnpm.io). Then:

```bash
pnpm install
# .env.example lists every value: copy its VITE_ block into
# .env.development.local and its last block into .env.local
pnpm dev:local               # the app, on a made-up catalog in a local database
```

Open [http://localhost:3200](http://localhost:3200). Plain `pnpm dev` reads our staging database, which needs access to our Cloudflare account. Every variable is listed in [docs/environment.md](./docs/environment.md).

The scheduled jobs are a second Worker in `jobs/`. `pnpm test:jobs` runs them against a local database.

## Checks

Run `pnpm format` before you commit, then `pnpm check`, which runs the format check, lint, typecheck, and unit tests. CI runs them on every pull request. So does the Playwright e2e suite, which also builds the app. On a fork's pull request the one test that needs search skips itself.

## Conventions

[AGENTS.md](./AGENTS.md) documents the architecture and the rules that are easy to break without noticing. Read the parts that touch your change.

By participating, you agree to follow the [Code of Conduct](./CODE_OF_CONDUCT.md).
