# Restore runbook

How CareCash's data is backed up, how to check the backups are healthy, and how to get data back.
Live carecash.me holds real families' data: **every step marked "CEO approves" changes production or copies
its data off Fly, and waits for the CEO's yes.** Everything else is read-only or runs on a laptop.

## WARNINGS: read these first

> **1. A scratch app with the bucket secrets and the normal image writes into the PRODUCTION bucket.**
> The image's `start.sh` runs `litestream replicate` whenever `BUCKET_NAME` is set, streaming that machine's
> database to the bucket path `db/`, and the app copies every photo on its volume into `photos/` at start.
> A scratch app built from this image and given the production secrets therefore writes into production backups.
> Reading the production bucket with `litestream restore -o <other file>` is fine (restore only reads).
> Anything that **runs the app or `replicate`** must use a **different bucket, or a different `path:`** in its
> Litestream config, and must not have the production `BUCKET_NAME`/`AWS_*` secrets.

> **2. A plain `litestream restore` takes the generation updated most recently, and that can be an empty database.**
> If a machine ever boots on an empty volume without restoring (e.g. `BUCKET_NAME` missing for one boot, or a
> restore that was skipped), it starts serving an empty `app.db`, and Litestream streams it as a **new generation**.
> From then on a plain `restore` (and so `start.sh` on the next empty volume) restores that empty database.
> Pick the generation yourself:
> ```sh
> # 1. List generations: each id, its lag, and the time range it covers. The real data is the long one ending
> #    just before the bad boot; the empty one starts at that boot.
> litestream generations -config /etc/litestream.yml /data/app.db
> # 2. Restore that generation into a separate file (latest point in it, or add -timestamp 2026-12-16T09:00:00Z)
> litestream restore -config /etc/litestream.yml -generation <generation-id> -o /tmp/app.db /data/app.db
> ```
> Then check `/tmp/app.db` and move it into place as in (c), which needs the CEO's yes. If you see the app empty
> after a boot, stop it quickly (**CEO approves**): every minute it runs, the empty generation stays the newest.

## What is backed up

| What | Where | How often | Kept | Loses at most |
|---|---|---|---|---|
| Database `/data/app.db` | Tigris bucket (`BUCKET_NAME` secret), prefix `db/`, by Litestream 0.3.13 (`litestream.yml`) | every change, streamed within ~1 s; full snapshot daily (`snapshot-interval: 24h`) | 7 days (`retention: 168h`): restore to any moment in the last week | ~1 s |
| Receipt photos `/data/uploads/*` | same bucket, prefix `photos/` (`src/lib/photos.ts`) | copied once on upload; anything missing is copied at each server start | not pruned | none once copied |
| Whole volume `carecash_data` (db + photos) | Fly volume snapshots | daily | 5 snapshots | up to ~24 h |

How it runs (`Dockerfile`, `start.sh`): the image copies `litestream.yml` to **`/etc/litestream.yml`**. At boot,
when `BUCKET_NAME` is set, `start.sh` runs

```sh
litestream restore -config /etc/litestream.yml -if-db-not-exists -if-replica-exists /data/app.db
exec litestream replicate -config /etc/litestream.yml -exec "node_modules/.bin/next start -p 3000"
```

So: a volume that already has `app.db` boots as is; an empty volume is filled from the bucket first; then
Litestream runs the app as its child and streams every change. Litestream keeps its own bookkeeping next to the
database in `/data/.app.db-litestream/`. Photos the volume lacks are fetched back from the bucket the first time
someone opens them (`readPhoto`).

If `BUCKET_NAME` is missing, `start.sh` prints "No backup bucket set" and runs **without restore and without
backup**. On an empty volume that means an empty app.

## Check backup health (read-only)

Run from a laptop with `flyctl` signed in. None of these write anything.

```sh
fly status -a carecash                                  # one machine, started
fly secrets list -a carecash                            # names only: BUCKET_NAME, AWS_* must be listed
fly logs -a carecash --no-tail | grep -i litestream     # look for errors; startup prints the replica it streams to

# What the bucket holds (reads the bucket, changes nothing):
fly ssh console -a carecash -C "litestream generations -config /etc/litestream.yml /data/app.db"
fly ssh console -a carecash -C "litestream snapshots   -config /etc/litestream.yml /data/app.db"
fly ssh console -a carecash -C "litestream wal         -config /etc/litestream.yml /data/app.db"

fly volumes list -a carecash                            # the carecash_data volume id (vol_...)
fly volumes snapshots list <vol-id>                     # daily, newest within ~24 h, 5 kept
```

Healthy looks like: `generations` lists a generation whose `lag` is seconds (not hours) and whose end time is
recent; `snapshots` has one within the last 24 h and goes back up to 7 days; `wal` shows segments from the last
few minutes of activity; the volume has a snapshot from the last day.
If `litestream ...` says the bucket is empty or the config has no bucket, the `-C` session may not have the
secrets in its environment: run `fly ssh console -a carecash`, then the same command at the prompt.

## Restore paths

### (a) The machine restarts and keeps its volume

Nothing to do. `app.db` exists, so the restore step is skipped (`-if-db-not-exists`) and replication carries on.
Litestream may start a new *generation* (a fresh full copy in the bucket) if its bookkeeping no longer matches the
database; that is normal. Afterwards run the health checks above.

### (b) The volume is lost: new volume, boot restores from the bucket

Use when the volume is gone or unusable. The bucket is the best source: it loses at most a second.

1. Read-only: confirm the bucket has the data (`generations` / `snapshots` above; if the machine is down, see (c)
   for reading the bucket from elsewhere). Note the generation and its end time.
2. Read-only: `fly secrets list -a carecash` shows `BUCKET_NAME` and the `AWS_*` names. **If they are missing, stop
   here**: without them the machine boots an empty database and starts serving it.
3. **CEO approves.** Create the new volume in the same region and name:
   `fly volumes create carecash_data -r nrt -s 1 -a carecash`
4. **CEO approves.** Get one machine onto it: if the old machine is gone, `fly deploy --remote-only --ha=false -a carecash`
   creates one with the volume mounted at `/data`; if the old machine still exists on the dead volume, destroy it
   first (`fly machine destroy <id> -a carecash`), then deploy. Keep `--ha=false`: one machine only.
5. Watch the boot: `fly logs -a carecash`. The restore lines come from `litestream restore` before the app starts.
6. Check: sign in as the owner account, open a family, see recent entries; `fly ssh console -a carecash -C "ls -la /data"`
   shows `app.db`; health checks above show a generation with small lag. Photos come back from the bucket as they
   are opened.

Caution: the boot restore picks the generation **updated most recently**. If the bucket's newest generation is an
empty one (see WARNING 2), the new volume gets the empty database. Check `generations` in step 1 first; if the
newest one is wrong, restore by `-generation` as shown in WARNING 2.

### (c) Point-in-time restore of a bad release's data: to a scratch copy, never straight over prod

Use when a release wrote wrong data. Restore the database **as it was just before the release** into a separate
file, compare, then repair only what is wrong.

1. Find the moment: the deploy time from `fly releases -a carecash` (UTC), minus a minute.
2. **CEO approves** (reads real families' data). Restore into a temp file on the production machine, beside the live
   database but outside the volume. The live `/data/app.db` is not touched:
   ```sh
   fly ssh console -a carecash -C "litestream restore -config /etc/litestream.yml -timestamp 2026-12-16T09:00:00Z -o /tmp/pitr.db /data/app.db"
   ```
   The image has no `sqlite3`; query with Node from `/app`:
   `fly ssh console -a carecash -C "node -e \"const D=require('better-sqlite3');const d=new D('/tmp/pitr.db',{readonly:true});console.log(d.prepare('select count(*) n from expense').get())\""`
3. Alternative, **CEO approves** (copies real data to a laptop): restore on a laptop with a copy of `litestream.yml`
   whose `path` is a local file and whose bucket keys are a read-only key if one exists, using
   `litestream restore -config local.yml -timestamp ... -o ./pitr.db <path in the config>`. Delete the copy when done.
4. A scratch Fly app is fine for the same `restore -o` command only. See WARNING 1: if the scratch app runs the
   app or `replicate`, give it a different bucket or `path:`, never the production secrets with the normal image.
5. Compare `/tmp/pitr.db` with the live database and write the repair as SQL (a few rows, in a transaction).
6. **CEO approves** (production data change). Take a volume snapshot first (`fly volumes snapshots create <vol-id>`),
   then apply the repair on the live database. Delete `/tmp/pitr.db` afterwards.

Replacing the whole live database with the old copy loses every change since that moment, for every family.
Prefer the row-level repair. If a full rollback is still the call (**CEO approves**): snapshot the volume, stop the
app from writing (e.g. `fly machine update <id> --command "sleep infinity"`; check the flag with
`fly machine update --help`), move `/data/app.db*` and `/data/.app.db-litestream` aside, put the restored file at
`/data/app.db`, then start the normal command again (`fly deploy --ha=false`). Litestream starts a new generation.
This path has not been drilled.

### (d) Restore from a Fly volume snapshot

Use when the bucket is unusable, or the volume as a whole (db and photos together) is wanted as of a day.
It loses up to ~24 h of changes, so prefer (b) when the bucket is healthy.

1. Read-only: `fly volumes list -a carecash`, then `fly volumes snapshots list <vol-id>`; pick the snapshot id (`vs_...`).
2. **CEO approves.** New volume from it, same name and region, at least the snapshot's size:
   `fly volumes create carecash_data --snapshot-id <vs-id> -r nrt -s 1 -a carecash`
3. **CEO approves.** Move the app onto it: `fly machine clone <machine-id> --attach-volume <new-vol-id>:/data -a carecash`,
   check the new machine, then `fly machine destroy <old-machine-id> -a carecash`. Keep the old volume until the new
   one is checked; there must be one machine running at the end.
4. The snapshot has `app.db`, so boot skips the bucket restore. Check the health commands: Litestream should begin
   streaming from the snapshot's state (normally as a new generation).

## Drill results

**Drill A passed, 2026-12-24** (Mac mini "Uni", Litestream v0.3.13 darwin-arm64, the server's version, downloaded from
the GitHub release on the CEO's yes; main at aef8ed2 plus this branch). `scripts/restore-drill.sh` with a file replica
in a temp folder and a throwaway database; the real bucket was never touched. Paths (b), (c) and (d) above are still
undrilled.

- **Drill A (passed):** empty volume and empty replica, started the way `start.sh` does; signed up a test user and
  saved an expense through `/api/save`; waited 5 s, stopped; started again on a new, empty volume. Result:
  `before: users=1 expenses=1` → `after: users=1 expenses=1`, "PASS". Restore step 40 ms; the app answered 293 ms
  after the restore began (a ~400 KB database, so this says nothing about a large one).
  The replica held one generation: one snapshot and one WAL segment (`generations/<id>/snapshots/00000000.snapshot.lz4`,
  `wal/00000000_00000000.wal.lz4`). Log: `restoring snapshot` → `restoring wal files` → `applied wal` → `renaming database
  from temporary location`, then `replicate` started on the restored file.
- **Drill B (answered by the same run):** with the lazy database open (#48, merged), an empty volume and an empty
  replica: Litestream logs `initialized db` before the file exists, and when the app's first request creates it,
  the first sync writes `sync: new generation … reason="no generation exists"` and a snapshot within about 1 s. So a
  brand-new volume is backed up without a restart.
- The script now starts the second run on a new empty folder instead of deleting the first, so the drill deletes
  nothing. Homebrew's formula is 0.5.21 (a different replica format); use the 0.3.13 release binary for drills.
- Seen while preparing (2026-12-17, main at 496c55a): `npm run build` with `DATA_DIR` set to a new empty folder
  failed once with `SQLITE_BUSY` at `journal_mode = WAL` ("Failed to collect page data for /api/feedback"), then
  passed on retry. That is the build-time race PR #48 fixes; it does not affect a running server.
