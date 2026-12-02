# CareCash

What the app does, how it runs, how to deploy it and its secrets: [README.md](README.md). The
growth plan and weekly log: `growth/`.

## Review in layers

Every change passes the seven layers in [docs/REVIEW.md](docs/REVIEW.md) (the same playbook in
all of Gordon's projects). A push to `main` deploys straight to every family, so:

- Show the evidence: `npm run typecheck` and `npm run build` with what they printed, and the
  screen looked at on a phone-sized window. Never just "done".
- Run `/code-review` on the change before pushing; `/security-review` too for sign-in, invites,
  who sees what, photos, owner and token checks. An open security finding blocks the push.
- At most three review-and-fix rounds; after the first, review only the new diff; name a class of
  bug once; never repeat a finding.
- Gordon reviews before it ships: the money-left math, confirm flows, edits and deletes, salary
  and health privacy, notifications to real families, sign-in, the demo-deletion job, `fly.toml`
  and the volume.
- You land it, you own it: a revert or hotfix gets a regression test and a row in REVIEW.md's
  incidents table.
