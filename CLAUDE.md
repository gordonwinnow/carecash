# CareCash

What the app does, how it runs, how to deploy it and its secrets: [README.md](README.md). The
growth plan and weekly log: `growth/`.

## Review in layers

Every change passes the seven layers in [docs/REVIEW.md](docs/REVIEW.md); its "In this project"
section says what Gordon approves before merge and lists the incidents. A push to `main` deploys
production to every family, so:

- Every change goes through a PR with a green CI check, tracker and `growth/` commits included.
  Never push to `main`.
  One exception until the Threads reply round moves off the Windows PC ("Duo"): its daily tracker
  commits to `growth/content/social/` may still go to `main` as before. The loop is unchanged until
  that cutover.
- `~/Coding/HQ/GUARDRAILS.md` overrides `growth/PLAN.md` §8 ("ship directly", "the founder reviews
  in production").
- Show the evidence (the commands below and what they printed; a screenshot at phone size for a
  screen), run `/code-review` on the diff, and `/security-review` for sign-in, invites, who sees
  what, money, personal data or secrets.

## Commands

```sh
npm ci              # install
npm run typecheck   # tsc (TypeScript 7)
npm run lint        # ESLint, eslint-config-next; 0 errors required, warnings are debt
npm run build       # next build
```

Run locally: copy `.env.example` to `.env.local` and fill in `BETTER_AUTH_URL` (the local
address) and `BETTER_AUTH_SECRET` (32+ random characters; `next start` refuses to run without it); `DATA_DIR`
defaults to `.data/`. Then `npm run dev` (port 3100), or `npm run build && npx next start -p 3101`
(the port `.claude/launch.json` uses).
