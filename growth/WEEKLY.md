# Weekly growth log

Newest week on top. Numbers from `/stats` / `node scripts/metrics.mjs`.

## Overnight Nov 27 (cloud session)
Shipped (all live; visual report https://claude.ai/artifact/KSZtyV1Gnnj4vuSbpX759q):
- Bug fix: signed-in visitors see carecash.me and the guide again (開啟 App button); only the iPhone app redirects into the app.
- Persona review + 7 fixes (`growth/review/persona-findings.md`, 20-item backlog).
- Labs (off by default, Settings → Labs): employer checklist and bilingual payslip; research in `growth/research/employer-obligations.md`.
- 8 articles (guide now 13) + `/id/panduan/hak-uang`; post sets 6–12; posting queue (29 items).
Next for the scheduled sessions: persona backlog items (per-sibling totals, received-button clarity, saved toast); check /stats for ?ref=threads / ?ref=ig traffic.

## Social tracker (live)
Every @carecash.me post, reply, scheduled post, draft and to-do, with links and view counts: https://claude.ai/artifact/StvoLTbZDXHXNLT6QggSRH
Rows live in the artifact's store (`data/social/items`, account totals in `data/social/snapshots`). Any session that posts, schedules or replies adds or updates a row there with ArtifactData, and refreshes view counts when it checks the accounts.

## Social (week of Dec 14–20, reviewed Dec 21)
- **Funnel:** 30-day Threads views 190 → 371, viewers 114 → 264, interactions 9 → 13, followers 1 → 1. Signups from social: **0** (/stats: 3 signups in total, none since Dec 6, all direct).
- **Diagnosis:** replies bring reach but no profile visits or follows, and the profile has no post of our own since Nov 29.
- **Playbook v2** (growth/content/social/PLAYBOOK.md): soft profile pointers in 1 reply in 3; 2–3 posts of our own a week; a resource pin; a clearer bio.
- **Founder to decide:** (1) may Claude post our own posts directly too, or keep them as drafts for you; (2) the bio change; (3) re-pin a checklist post. A draft 空窗期 post is in the playbook.
- **Bug seen:** /stats funnel percentages are wrong (e.g. "Created a family 267%", "Caregiver joined 1100%").

## Laptop agent notes (Nov 27)
- Dec 11 reply round (2 replies posted, see TRACKER.md). New question we don't answer yet: what a family with a baby does, and what it costs, during the months between applying for a 外籍幫傭 and the helper arriving (@halftime.journey2026, 3.9K views).
- Dec 10 reply round (2 replies posted, see TRACKER.md). New question we don't answer yet: what a 家庭幫傭 (not a 看護) costs a month and how long the application takes, for a family with a newborn; brokers answer by ad only (@ppee__ii, 2.4K views). Our costs article covers 看護 only.
- Dec 9 reply round (1 reply posted, see TRACKER.md). New questions we don't answer yet: (1) the 伙食費 paid to a live-in caregiver when the family already provides all meals and groceries: is it hers, is it "extra income", and what does the contract say (@anna82_peng, 1.6K likes, inside the heated migrant-worker debate, so we didn't reply); (2) the full monthly cost of a caregiver paid by the day, plus meals, diapers and pads, and how siblings share it (@sheepx8860, 23K views).
- Dec 7 reply round (drafts only, awaiting founder OK). New question we don't answer yet: paying a Taiwanese **hospital** caregiver by the day: contract or not, extra 餐費 (~250/day mentioned), settling every 3 days in cash, and who fronts diapers and wipes (@imhsuice, 1.7K views in 4h).
- Nov 30 reply round (3 replies, see TRACKER.md). New questions we don't answer yet: (1) a foreign caregiver's true monthly cost (salary + 就業安定費 + 健保 + food) vs NT$3,000/day hospital caregivers (@hedy0541); (2) who holds the 家用金 and receipts on the caregiver's day off (@age.wellcare); (3) siblings who say 「你們決定就好」 but don't pay or help (@h88795762000).
**Done (tasks 1–3, Claude in Chrome):**
- @carecash.me: name `CareCash 家用金` and profile photo set; switched to a **Business** account (category "Software": the web has no "App page"; hidden on profile; no contact info).
- Threads scheduled (dates shifted because the plan's "Thu 27" is really a Friday, and Fri 12:30 had passed): Day 1 **Fri 27 21:30**, Day 2 **Sat 28 12:30**, Day 3 **Sun 29 21:00**.
- Founder feedback → `content/social/2026-11-threads-voice/PLAN.md`: personal founder voice, pinned explainer, open-question posts, and reply drafts for 4 live threads.

**Couldn't do, and why:**
- **IG bio** didn't save ("There was a problem saving your profile", twice); **IG link** can only be edited in the phone app. Founder: add both on the phone.
- ~~IG carousel not scheduled~~ → founder said post it sooner: **shared on Instagram Fri 27 about 21:20** (web can't schedule). Its caption points to the bio link, which still needs adding on the phone.

**Later on Nov 27:**
- Threads: personal intro posted, app explainer posted and **pinned**; profile done (photo, name, bio, link to the guide with `?ref=threads-bio`).
- 4 replies posted (generic wording, no invented details): @clairechou0708 (meal budget), @deer_545858 (does her own food come from 菜錢), @withclairelin (asked how they handle grocery money), @paopaocherry (put 家用金 in the house rules).
- IG bio failed a third time on the web: phone only.
- Personal intro post and replies need the founder's real details ([ ] in PLAN.md) before posting.

## Founder asks (open), smallest first
Live checklist: the plan doc (https://claude.ai/artifact/3ekZHXvrrgPPgo8U13WwTy). Give the founder that link whenever it changes.
1. Leona: ask your dad the 3 questions, get his LINE intro, then send the message in `outreach/leona.md`.
2. One time: `flyctl tokens create deploy -a carecash` → GitHub repo secret `FLY_API_TOKEN` (then every merge to main deploys).
3. carecash.me: `flyctl certs add carecash.me -a carecash`, add the printed records in Vercel DNS, then `flyctl secrets set SITE_URL=https://carecash.me -a carecash`.
4. Fly secrets: `METRICS_TOKEN` (32+ chars), `CONTACT_EMAIL` and/or `CONTACT_LINE_URL`; then store METRICS_TOKEN as a credential for the weekly review.
5. Send the network message (`content/week1-posts.md` §1) to 10 people.
6. Instagram + Threads (`content/accounts-kit.md` §4). On hold by founder's choice: LINE Login, LINE OA, Facebook Page.
Done: merged to main (Nov 26, gordonwinnow/carecash#1); domain chosen: carecash.me.

## Week of 2026-11-25 (week 1)
**Scoreboard:** signups — / 1000 · weekly active — / 100 (baseline unknown until metrics are deployed)

**Done:**
- Public zh-TW landing page at `/` (logged-out visitors used to be sent straight to sign-in), with SEO title/description, OG tags, FAQ rich results, robots + sitemap.
- `/partners` page for 仲介 (contact buttons appear once `CONTACT_EMAIL` / `CONTACT_LINE_URL` are set).
- First-touch attribution: `?ref=` / `utm_source` → cookie → `family.source`.
- Growth metrics at `/stats` (owners), `/api/metrics` and `scripts/metrics.mjs`.
- Plan (`PLAN.md`), broker playbook (`outreach/broker-pitch.md`), week-1 content (`content/`), research (`RESEARCH.md`).

**Next week (Claude):**
- Prep a one-page brief on the founder's broker contact once shared.
- Draft the first SEO article: 「第一次請外籍看護：家用金怎麼給、怎麼記帳」.
- Draft the zh-TW + Indonesian flyer as a printable page with QR.
