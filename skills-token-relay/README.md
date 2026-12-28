# skills-token-relay

One Vercel Function, `POST /api/skills-token`, that hands the jobs Worker a Vercel
OIDC token for the skills.sh API. Why it exists is in `api/skills-token.ts`; how it is
used is in `shared/relayToken.ts` and `jobs/src/skills-auth.ts`.

It deploys to the Vercel project the Next app used (`skillbundle`, team
`jon-dev`), because skills.sh checks the token's team and project. Nothing
else runs on Vercel, and the project has no Git connection, so it deploys
only by hand.

## Deploy

```
pnpm deploy:relay
```

The first time on a machine, link the folder (writes the gitignored
`skills-token-relay/.vercel/`):

```
vercel link --cwd skills-token-relay --project skillbundle --scope jon-dev
```

## Settings it needs

- Vercel project: **OIDC Federation** on (Settings → Security), and
  `SKILLS_TOKEN_SECRET` set for Production.
- The jobs Worker (`jobs/`): the URL is in `jobs/cloudflare.config.ts`, and
  `SKILLS_TOKEN_SECRET` is a secret of each deployed copy, staging included.

To change the secret, change it in all of these. One that is left out falls back to
the API key.

If it fails, the jobs fall back to `SKILLS_SH_API_KEY`. The daily sync's result says how
many leaderboard pages were read that way (`walk.pagesOnKey`, 0 when the relay works).
