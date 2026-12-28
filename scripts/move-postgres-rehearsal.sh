#!/usr/bin/env bash
# Rehearse the move from PostgreSQL 18 to 19 and the way back, from nothing (#2309, D-510).
#
#   scripts/move-postgres-rehearsal.sh [api-image]      # default: builds ./Dockerfile as purlay-api:rehearsal
#
# Two throwaway stacks, filled with the restore rehearsal's awkward data. The production one is taken through
# docs/runbooks/postgres-19.md: rehearsed with the site up, refused for every reason a move is refused for,
# interrupted, moved, left for a day on 18, moved again, switched with the two lines the script prints, checked while
# closed, opened, written to, taken back to 18, and moved again. The Dockhand one is moved the same way. After every step that must not touch 18, scripts/compare-databases.sh says that it
# did not: that comparison shares nothing with the one the move makes itself.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE="${1:-}"
WORK="$(mktemp -d)"
export COMPOSE_PROJECT_NAME="purlay-move-$$"
export ENV_FILE="$WORK/stack.env"
export COMPOSE_FILE="$PWD/docker-compose.production.yml"
VOLUME="${COMPOSE_PROJECT_NAME}_postgres-19-data"

tear_down() {
  docker rm --force "$COMPOSE_PROJECT_NAME-move-postgres" >/dev/null 2>&1 || true
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" down --volumes --remove-orphans >/dev/null 2>&1 || true
  # External to the stack, so `down` leaves it.
  docker volume rm "$VOLUME" "${COMPOSE_PROJECT_NAME}_postgres-19-rehearsal" >/dev/null 2>&1 || true
}
cleanup() {
  status=$?
  tear_down
  rm -rf "$WORK"
  [ "$status" = 0 ] && echo "rehearsal passed" || echo "REHEARSAL FAILED (exit $status)" >&2
}
trap cleanup EXIT

if [ -z "$IMAGE" ]; then
  IMAGE="purlay-api:rehearsal"
  docker build -q -t "$IMAGE" . >/dev/null
fi

cat >"$ENV_FILE" <<EOF
PURLAY_IMAGE=$IMAGE
APP_URL=https://rehearsal.example.test
PURLAY_HTTP_BIND=127.0.0.1
PURLAY_HTTP_PORT=18190
POSTGRES_PASSWORD=$(openssl rand -hex 16)
GARAGE_RPC_SECRET=$(openssl rand -hex 32)
GARAGE_ADMIN_TOKEN=$(openssl rand -hex 32)
S3_ACCESS_KEY_ID=GK$(openssl rand -hex 12)
S3_SECRET_ACCESS_KEY=$(openssl rand -hex 32)
ENCRYPTION_KEY=$(openssl rand -base64 32)
GITHUB_CLIENT_ID=rehearsal
GITHUB_CLIENT_SECRET=rehearsal
EOF

# shellcheck source=scripts/ops-common.sh
. scripts/ops-common.sh

fail() { echo "$*" >&2; exit 1; }
result() {
  echo "$*"
  if [ -n "${REHEARSAL_RESULT_FILE:-}" ]; then echo "- $*" >>"$REHEARSAL_RESULT_FILE"; fi
}
sql() { compose exec -T postgres psql -U purlay -d purlay -v ON_ERROR_STOP=1 -Atq -c "$1"; }
move() { scripts/move-postgres.sh "$1" "$COMPOSE_PROJECT_NAME" "${@:2}"; }
# The operator's two edits of the environment: the lines the script itself prints or names, in, and out again.
switch_to_19() {
  sed -n 's/^IMAGE=/POSTGRES_IMAGE=/p' scripts/move-postgres.sh >>"$ENV_FILE"
  echo POSTGRES_VOLUME=postgres-19-data >>"$ENV_FILE"
}
back_to_18() {
  grep -v '^POSTGRES_\(IMAGE\|VOLUME\)=' "$ENV_FILE" >"$ENV_FILE.new"
  mv "$ENV_FILE.new" "$ENV_FILE"
}
refuses_to_run() { # <what the log of postgres says>: the stack with the two lines, on a volume no move finished
  switch_to_19
  compose up -d --no-deps postgres
  local tries=0
  until docker logs "$(compose ps -a -q postgres)" 2>&1 | grep -F -- "$1" >/dev/null; do
    tries=$((tries + 1))
    [ "$tries" -lt 60 ] || { compose logs postgres >&2; fail "19 did not refuse with '$1'"; }
    sleep 1
  done
  refused 'postgres' compose up -d --wait --wait-timeout 20 postgres
  back_to_18
  compose up -d --wait postgres
  runs 18
}
refused() { # <what the refusal says> <command...>
  local says="$1"
  shift
  if "$@" >"$WORK/refused.out" 2>&1; then
    cat "$WORK/refused.out" >&2
    fail "this went ahead and should have been refused with '$says': $*"
  fi
  grep -F -- "$says" "$WORK/refused.out" >/dev/null || { cat "$WORK/refused.out" >&2; fail "refused, but not with '$says': $*"; }
  echo "  refused: $says"
}
nothing_left() {
  [ -z "$(docker ps -a -q --filter "name=$COMPOSE_PROJECT_NAME-move-postgres")" ] || fail "a container was left behind"
  [ -z "$(docker volume ls -q --filter "name=${COMPOSE_PROJECT_NAME}_postgres-19")" ] || fail "a volume was left behind"
}
untouched() { # the running server holds exactly what 18 held before anything was tried
  scripts/compare-databases.sh --against "$WORK/18.txt" purlay >"$WORK/compare.out" || { cat "$WORK/compare.out" >&2; fail "$1"; }
}
runs() { # <major>
  [ "$(sql 'show server_version_num' | cut -c 1-2)" = "$1" ] || fail "the stack does not run PostgreSQL $1"
}
# The API asked now, not its last health check: it may have been healthy on the server before.
answers() {
  local tries=0
  until compose exec -T api /usr/local/bin/bun -e "fetch('http://127.0.0.1:3001/health/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"; do
    tries=$((tries + 1))
    [ "$tries" -lt 60 ] || { compose logs --tail 50 api >&2; fail "the application does not answer"; }
    sleep 1
  done
}
# How letters fold and split: what search and the channel names stand on (D-40, D-105, D-509).
LETTERS="select show_trgm(purlay_fold('Işık İSTANBUL ığüşöç ÇĞÖŞÜ ẞß Ωσς')), purlay_channel_name_key('Işık-İSTANBUL-ığüşöç-Ωσς')"
fill() {
  compose up -d --wait api
  runs 18
  compose exec -T postgres psql -U purlay -d purlay -v ON_ERROR_STOP=1 -q <docs/spikes/backup-restore.seed.sql >/dev/null
}

echo "== a production stack on 18, filled, with the site up"
fill
compose up -d --no-deps scheduler

echo "== rehearse while it runs: equal, and nothing is left"
move rehearse | tee "$WORK/rehearse.out"
if grep -F 'stay on 18' "$WORK/rehearse.out" >/dev/null; then fail "a stack as published has something to leave behind"; fi
result "PostgreSQL 18 to 19, $(sed -n 's/^REHEARSED/rehearsed/p' "$WORK/rehearse.out")"
nothing_left

echo "== a move is refused while the site is up"
refused 'api runs' move move
compose stop api scheduler

echo "== two channel names 19 takes for one stop the restore, and say what to do (D-509)"
BACKUP="$(scripts/backup.sh "$WORK/backups" | tail -n 1)"
DEFINITION="$(sql "select pg_get_functiondef('purlay_channel_name_key(text)'::regprocedure)")"
sql "create or replace function purlay_channel_name_key(name text) returns text language sql immutable strict parallel safe return name collate \"C\""
sql "insert into channels (workspace_id, name, created_by) select workspaces.id, pair.name, created_by from workspaces cross join (values ('Özet-çift'), ('özet-çift')) as pair(name) where slug = 'ws-1'"
sql "$DEFINITION"
refused 'could not create unique index' move move --backup "$BACKUP"
grep -F 'rename one of the two' "$WORK/refused.out" >/dev/null || fail "it does not say what to do"
nothing_left
sql "update channels set name = 'özet-iki' where name = 'özet-çift'"

scripts/compare-databases.sh --snapshot purlay >"$WORK/18.txt"
sql "$LETTERS" >"$WORK/letters.18"

echo "== a move without a good backup, or with somebody connected, is refused"
refused 'take a backup with scripts/backup.sh' move move
OLD_BACKUP="$WORK/old/purlay-20260101T000000Z"
mkdir "$WORK/old"
cp -R "$BACKUP" "$OLD_BACKUP"
refused 'is too old' move move --backup "$OLD_BACKUP"
BAD_BACKUP="$WORK/bad/$(basename "$BACKUP")"
mkdir "$WORK/bad"
cp -R "$BACKUP" "$BAD_BACKUP"
head -c $(($(wc -c <"$BACKUP/database.dump") / 2)) "$BACKUP/database.dump" >"$BAD_BACKUP/database.dump"
refused 'does not match its SHA256SUMS' move move --backup "$BAD_BACKUP"
write_checksums "$BAD_BACKUP"
refused 'cannot be read to its end' move move --backup "$BAD_BACKUP"
compose exec -T -d -e PGAPPNAME=visitor postgres psql -U purlay -d purlay -c 'select pg_sleep(600)'
until [ "$(sql "select count(*) from pg_stat_activity where application_name = 'visitor'")" = 1 ]; do sleep 1; done
refused 'visitor from the container' move move --backup "$BACKUP"
sql "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'visitor'" >/dev/null
nothing_left

echo "== 19 deployed without a move does not start"
switch_to_19
refused 'not found' compose up -d --wait postgres
back_to_18
compose up -d --wait postgres
untouched "18 changed under refused moves"

interrupt() { # <signal>: a move that is stopped once its own server is up
  scripts/move-postgres.sh move "$COMPOSE_PROJECT_NAME" --backup "$BACKUP" >"$WORK/interrupted.out" 2>&1 &
  local pid=$! tries=0
  until docker exec "$COMPOSE_PROJECT_NAME-move-postgres" pg_isready -q -h 127.0.0.1 2>/dev/null; do
    tries=$((tries + 1))
    [ "$tries" -lt 600 ] && kill -0 "$pid" 2>/dev/null || { cat "$WORK/interrupted.out" >&2; fail "the move ended before it could be interrupted"; }
    sleep 0.1
  done
  kill "-$1" "$pid"
  if wait "$pid"; then fail "a move survived SIG$1"; fi
}
echo "== told to stop half way, it cleans up"
interrupt TERM
grep -F 'NOT MOVED' "$WORK/interrupted.out" >/dev/null || { cat "$WORK/interrupted.out" >&2; fail "it does not say that nothing moved"; }
nothing_left

echo "== killed half way, what it left cannot be mistaken for a move, and the next run goes over it"
interrupt KILL
refused 'one was cut off' move move --backup "$BACKUP"
docker rm --force "$COMPOSE_PROJECT_NAME-move-postgres" >/dev/null
refuses_to_run /var/lib/postgresql/partial/docker
untouched "18 changed under an interrupted move"

echo "== cut off before 19 had made anything: an empty volume, which opens no empty site"
docker volume rm "$VOLUME" >/dev/null
docker volume create --label com.purlay.move-postgres=19 "$VOLUME" >/dev/null
refuses_to_run this-volume-holds-no-moved-database
untouched "18 changed under a volume nobody filled"

echo "== the move"
move move --backup "$BACKUP" | tee "$WORK/move.out"
grep -F 'left unfinished' "$WORK/move.out" >/dev/null || fail "the unfinished volume was not cleared"
[ -z "$(compose ps -q postgres)" ] || fail "18 still runs after the move"
result "PostgreSQL 18 to 19, $(sed -n 's/^MOVED/moved/p' "$WORK/move.out")"

echo "== stopped here for a day: 18 is started and written to, and the copy of the day before is refused"
compose up -d --wait postgres
runs 18
untouched "the move changed 18"
compose up -d --wait api
sql "insert into channels (workspace_id, name, created_by) select id, 'written-after-the-move', created_by from workspaces where slug = 'ws-1'"
compose stop api
refused 'out of date' move check
refused 'it is out of date' move move --backup "$BACKUP"
switch_to_19
compose up -d --wait --wait-timeout 300 postgres
runs 19
refused '18 has been started since the copy was made' move check
back_to_18
compose up -d --wait postgres
runs 18
[ "$(sql "select count(*) from channels where name = 'written-after-the-move'")" = 1 ] || fail "what was written on 18 after the move is gone"
docker volume rm "$VOLUME" >/dev/null
BACKUP="$(scripts/backup.sh "$WORK/backups" | tail -n 1)"
scripts/compare-databases.sh --snapshot purlay >"$WORK/18.txt"
move move --backup "$BACKUP" | tee "$WORK/move.out"
grep '^  POSTGRES_' "$WORK/move.out" | sed 's/^  //' >"$WORK/lines"
switch_to_19
tail -n 2 "$ENV_FILE" | diff "$WORK/lines" - || fail "the script prints other lines than these"

echo "== the switch: the database alone, checked while the site is closed"
compose up -d --wait --wait-timeout 300 postgres
runs 19
move check | tee "$WORK/check.out"
grep -F 'the database is good' "$WORK/check.out" >/dev/null || fail "the check says nothing of the database alone"
[ -z "$(compose ps -q api)$(compose ps -q scheduler)" ] || fail "the application runs before the check"
untouched "19 does not hold what 18 held"
sql "$LETTERS" | diff "$WORK/letters.18" - || fail "19 folds or splits letters another way than 18"

echo "== opened"
compose up -d --wait api
compose up -d --no-deps scheduler
move check | tee "$WORK/check.out"
grep -F 'all is well' "$WORK/check.out" >/dev/null || fail "the check does not end with all is well"
scripts/backup.sh "$WORK/backups-19" >/dev/null
WRITE_ON_19="insert into channels (workspace_id, name, created_by) select id, 'written-on-19', created_by from workspaces where slug = 'ws-1'"
sql "$WRITE_ON_19"

echo "== 18 is where the stack left it, though 19 was written to"
# The application is stopped for the comparison alone: it goes on with its background work on either server.
compose stop api scheduler
back_to_18
compose up -d --wait postgres
runs 18
untouched "18 is not what it was when the stack left it"

echo "== a second move goes over a finished one only when that was deleted by hand"
refused 'it is out of date' move move --backup "$BACKUP"
docker volume rm "$VOLUME" >/dev/null
move move --backup "$BACKUP" >/dev/null
switch_to_19
compose up -d --wait api
compose up -d --no-deps scheduler
move check
refused 'the stack runs PostgreSQL 19' move move --backup "$BACKUP"

echo "== the way back as an operator takes it: the two lines out and one command, with 19 written to"
sql "$WRITE_ON_19"
BACK_STARTED=$SECONDS
back_to_18
compose up -d --wait api
answers
result "PostgreSQL 19 back to 18, until the application answered: $((SECONDS - BACK_STARTED)) s"
runs 18
[ "$(sql "select count(*) from channels where name = 'written-on-19'")" = 0 ] || fail "a row written on 19 is on 18"
refused 'the stack runs PostgreSQL 18 on its old data' move check
tear_down

echo "== a new server for a backup of 19 names the image and an empty volume line, and makes its own database; without the line it is refused"
switch_to_19
grep -v '^POSTGRES_VOLUME=' "$ENV_FILE" >"$ENV_FILE.new" && mv "$ENV_FILE.new" "$ENV_FILE"
refused 'POSTGRES_IMAGE is set without it' compose up -d --wait postgres
echo POSTGRES_VOLUME= >>"$ENV_FILE"
compose up -d --wait postgres
runs 19
back_to_18
tear_down

echo "== a Dockhand stack: its own dump is the backup, and the whole stack is deployed behind a closed proxy"
export COMPOSE_FILE="$PWD/docker-compose.dockhand.yml"
export COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME-d"
VOLUME="${COMPOSE_PROJECT_NAME}_postgres-19-data"
fill
compose stop api
compose up -d --no-deps backup
wait_for_dump() { # <how many the log has to tell of>
  local tries=0
  until [ "$(compose logs --no-log-prefix backup | grep -c '^backup: wrote' || true)" -ge "$1" ]; do
    tries=$((tries + 1))
    [ "$tries" -lt 60 ] || { compose logs backup >&2; fail "the backup service wrote no dump"; }
    sleep 1
  done
}
wait_for_dump 1
scripts/compare-databases.sh --snapshot purlay >"$WORK/18.txt"
move move
switch_to_19
compose up -d --wait postgres
untouched "19 does not hold what the Dockhand stack's 18 held"
compose up -d --wait api
compose up -d --no-deps scheduler backup
runs 19
wait_for_dump 1
move check
back_to_18
compose stop api scheduler
compose up -d --wait postgres
runs 18
untouched "the Dockhand stack's 18 is not what it was"
compose up -d --wait api
