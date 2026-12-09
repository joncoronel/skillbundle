# skills-token-relay

One Vercel Function, `POST /api/skills-token`, that hands Convex a Vercel OIDC
token for the skills.sh API. Why it exists is in `api/skills-token.ts`; how
Convex uses it is in `convex/lib/skillsAuth.ts`.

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
- Production Convex: `SKILLS_TOKEN_URL` = this deployment's production URL
  plus `/api/skills-token`, and `SKILLS_TOKEN_SECRET` with the same value as
  on Vercel.

If it fails, Convex falls back to `SKILLS_SH_API_KEY` and /dev shows "Legacy
API key". Check the relay with the cron's own call:

```
npx convex run --prod skillsAuth:refreshToken
```
