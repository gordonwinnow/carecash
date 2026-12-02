# Review in layers · 多層防線

How we keep quality when agents write most of the code. The same playbook is in every Gordon
project (carecash, first-things, memwell, twoclass); copy this file into a new one, then rewrite
the last section, "In this project", for it.

Source: "How the Claude Code team does code review" (Addy Osmani, x.com/addyosmani/status/2114604912520921136),
via 敏捷三叔公's summary 〈人工 Code Review 撐不住了：Claude Code 團隊的七層防線〉. Added 2 Dec 2026 at Gordon's request.

## The idea

Agents write most of our code, and nobody can read every line. "Did a person read it?" is only
a stand-in for what we want to know: **what could go wrong with this change, and which check
catches it: an automated one or a person?**

So review is not one gate after the PR opens. It runs while the code is written, like a spell
checker: most changes have been reviewed and fixed by an agent at least once before a person
sees them. Every layer below lets some bugs through; few bugs get through all seven. Quality
comes from layers plus a fast undo, not from one gate.

## The seven layers

1. **Prove it before you ask.** Run the tests, the type check and the build, and for a screen,
   look at it (a screenshot at the sizes we support). Put the evidence in the commit, PR or
   reply: the commands and what they printed, the screenshot. "Here is the result", never just
   "done". This is the biggest lever (the Claude Code team estimates 2 to 3 times the quality).
2. **AI review while writing.** Before pushing or opening a PR, review the diff with
   `/code-review` and fix what it confirms. Several reviewers look in parallel and only findings
   that are confirmed survive; style opinions are dropped.
3. **Security review.** A change that touches sign-in, permissions, secrets, personal data or
   money also gets `/security-review`. An open finding blocks the merge until it is fixed or a
   person accepts it in writing.
4. **Automated checks.** Lint, types, tests and the build run on every push (CI) and must be
   green.
5. **A person approves by risk.** Judge the risk of the *change*, not who wrote it. These always
   need a person (Gordon unless the project names someone else), and an agent's approval never
   counts: money, payments, balances or billing; sign-in and permissions; personal data; messages
   to real users; changing or deleting existing data (migrations); CI, deploy, release and store
   build settings; anything that updates itself on people's devices.
6. **Release in stages.** A preview or the demo first, then ourselves, then everyone. Risky
   features ship behind a switch (a feature flag or setting) that starts off.
7. **Undo fast.** Small commits, each undone with one `git revert`. A switch turns a feature off
   without a deploy. Know how you would roll back before you ship.

## Reviews must converge

One PR once went more than 50 rounds overnight between an agent author and an agent reviewer;
about 59% of what was flagged had been there since round one, so every round just dug up more
old bugs. Rules for every review loop, ours included:

- **Three rounds at most.** After the third review-and-fix round, stop patching: rethink the
  approach, or ask.
- **After round one, review only the new diff.** Old bugs found along the way go to their own
  card or issue, not into this change.
- **Name a class of bug once** ("every handler here misses the organisation filter"), not each
  place it occurs, round after round.
- **Never repeat a finding** already reported, fixed or declined.

## Incidents become tests

Every bug that reached people (a revert, a hotfix, a broken page) gets two things, without
blame: a regression test that would have caught it, and a row in the "Incidents" table below
saying what slipped through and which layer should have caught it. Reviewers are checked against
that list, so an incident is not only discussed but becomes a test case.

## What people still do

- Decide whether it should be built at all.
- Make the architecture decisions.
- Audit high-risk code (layer 5).
- Check the evidence. If you cannot say what these checks would miss, don't just give a 👍.
- Own it: **you land it, you own it.** Whoever merges a change fixes it if it breaks, whoever
  typed it. That is fair because changes are small, everything can be undone, and a post-mortem
  looks at the system, not the person.

## Watch the cost

A person's time cuts both ways: saving review time and then spending more on fixing bugs only
moves the cost. The guardrails are the **revert rate** (reverts and hotfixes per merged change)
and **incidents per month**. If either goes up, put more review back where it slipped.

For an agent, the short version: show the evidence; `/code-review` before pushing (and
`/security-review` for sign-in, permissions, data or money); at most three review rounds, only
the new diff after the first; high-risk changes wait for a person; every change revertable; an
incident gets a test and a row below.

## In this project: CareCash

| Layer | What we have | Gap, and the next step |
|---|---|---|
| 1 Evidence | `npm run typecheck`; `npm run build` | No tests at all. Next: Playwright smoke tests for add money, confirm, add expense and the money-left number, run against the guest demo |
| 2 AI review | Nothing standard before this | `/code-review` on the change before pushing to `main`; the three-round rule above |
| 3 Security review | Pay & health visibility is checked on the server, photo URLs included | `/security-review` for sign-in, invites, who sees what (employers only, a caretaker changes only her own), photos, `OWNER_EMAILS`, `FEEDBACK_TOKEN` and `METRICS_TOKEN` |
| 4 Automated checks | `deploy.yml` deploys every push to `main`; the Docker build runs `next build`, which type-checks | No lint or test before the deploy: a push goes straight to production |
| 5 A person by risk | Not written down before this | Gordon reviews: the money-left math, confirm and reconfirm flows, edits and deletes in the change history, salary and health privacy, push notifications to real families, invites, sign-in, the demo-deletion job, `fly.toml` and the volume |
| 6 Stages | The guest demo | No staging or flags: every push reaches every family |
| 7 Undo | `git revert` and redeploy; daily volume snapshots (5 kept) and Litestream for the database | Data written by a bad release stays after a revert |

**Guardrail baseline** (November 2026, `main`): 75 commits, 0 reverts.

### Incidents

Newest first. Add a row for every revert, hotfix or broken screen that reached people.

| Date | What happened | Should have been caught by | Test or check added |
|---|---|---|---|
| | None recorded yet | | |
