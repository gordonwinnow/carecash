#!/bin/sh
# Passed on 2026-12-24 with Litestream v0.3.13, the server's version (docs/RUNBOOK-restore.md, "Drill results").
#
# Restore drill, run on a laptop: proves a wiped volume comes back from the Litestream backup.
# Uses a FILE replica in a temp folder, never the real bucket, and a throwaway database. No secrets needed.
#
#   npm ci && DATA_DIR=$(mktemp -d) npm run build      # once (a throwaway DATA_DIR keeps the build's db out of the drill)
#   sh scripts/restore-drill.sh                       # needs litestream 0.3.x, sqlite3, curl; .env.local with BETTER_AUTH_SECRET
#
# It follows start.sh: restore when the volume is empty, then `litestream replicate -exec "next start"`.
# Steps: start on an empty volume -> sign up a test user and add an expense through the app -> wait for the
# backup -> stop -> wipe the volume -> start again (restore runs) -> check the user and the expense are back.
set -eu

PORT="${PORT:-3105}"
WORK="${WORK:-$(mktemp -d -t carecash-drill)}"
VOL="$WORK/volume"          # stands in for the Fly volume (/data)
REPLICA="$WORK/replica"     # stands in for the bucket
CFG="$WORK/litestream.yml"
LOG="$WORK/run.log"
APP="node_modules/.bin/next start -p $PORT"
BASE="http://localhost:$PORT"
EMAIL="drill-$(date +%s)@example.test"

command -v litestream >/dev/null || { echo "litestream not installed" >&2; exit 1; }
[ -d .next ] || { echo "Build first: DATA_DIR=\$(mktemp -d) npm run build" >&2; exit 1; }
mkdir -p "$VOL" "$REPLICA"

# Same settings as litestream.yml, but the replica is a folder
cat > "$CFG" <<EOF
dbs:
  - path: $VOL/app.db
    replicas:
      - type: file
        path: $REPLICA
        snapshot-interval: 24h
        retention: 168h
EOF

now_ms() { python3 -c 'import time; print(int(time.time()*1000))'; }

# start.sh, with this drill's config and volume
start() {
  t0=$(now_ms)
  litestream restore -config "$CFG" -if-db-not-exists -if-replica-exists "$VOL/app.db" >>"$LOG" 2>&1
  t1=$(now_ms)
  DATA_DIR="$VOL" litestream replicate -config "$CFG" -exec "$APP" >>"$LOG" 2>&1 &
  PID=$!
  until curl -fs -o /dev/null "$BASE/manifest.webmanifest"; do sleep 0.2; done
  t2=$(now_ms)
  echo "  restore step: $((t1 - t0)) ms; until the app answers: $((t2 - t0)) ms"
}

stop() {
  kill -TERM "$PID" 2>/dev/null || true
  wait "$PID" 2>/dev/null || true
  # next start can outlive litestream; make sure the port is free
  pids=$(lsof -ti "tcp:$PORT" || true); [ -z "$pids" ] || kill $pids 2>/dev/null || true
  sleep 1
}

q() { sqlite3 "$VOL/app.db" "$1"; }

echo "Drill folder: $WORK"
echo "1. Start on an empty volume"
start

echo "2. Sign up a test user and add an expense through the app"
JAR="$WORK/cookies.txt"
curl -fs -c "$JAR" -H "Origin: $BASE" -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"drill-pass-123\",\"name\":\"Drill\"}" "$BASE/api/auth/sign-up/email" >/dev/null
USER_ID=$(q "select id from user where email = '$EMAIL'")
# A family for the user (the app does this through a server action; the rows are the same)
FID=drill-family MID=drill-member NOW=$(now_ms)
q "insert into family (id, name, created_at) values ('$FID', 'Drill family', $NOW);
   insert into member (id, family_id, user_id, role, name, created_at) values ('$MID', '$FID', '$USER_ID', 'admin', 'Drill', $NOW);"
curl -fs -b "$JAR" -H "Origin: $BASE" -F kind=expense -F amount=4321 -F category=food -F note=drill-expense \
  -F payer="$MID" "$BASE/api/save" >/dev/null
echo "  before: users=$(q "select count(*) from user where email = '$EMAIL'") expenses=$(q "select count(*) from expense where note = 'drill-expense'")"

echo "3. Wait for the backup, then stop"
sleep 5
stop
echo "  replica: $(find "$REPLICA" -type f | wc -l | tr -d ' ') files"

echo "4. Start again on a new, empty volume (restore runs)"
# A fresh folder stands in for the wiped volume, so the drill deletes nothing
VOL="$WORK/volume-restored"; mkdir -p "$VOL"
sed "s|path: $WORK/volume/app.db|path: $VOL/app.db|" "$CFG" > "$CFG.2" && CFG="$CFG.2"
start
USERS=$(q "select count(*) from user where email = '$EMAIL'")
EXPENSES=$(q "select count(*) from expense where note = 'drill-expense' and amount = 4321")
echo "  after:  users=$USERS expenses=$EXPENSES"
stop

if [ "$USERS" = 1 ] && [ "$EXPENSES" = 1 ]; then echo "PASS: the user and the expense came back"; else echo "FAIL (log: $LOG)"; exit 1; fi
