#!/usr/bin/env bash
# Move a stack's database from PostgreSQL 18 to 19 (#2309, D-510). For the operator, step by step:
# docs/runbooks/postgres-19.md.
#
#   scripts/move-postgres.sh rehearse   <project>                  # the site stays up; says how long a move takes
#   scripts/move-postgres.sh move       <project> [--backup DIR]   # the api and the scheduler are stopped
#   scripts/move-postgres.sh check      <project>                  # after 19 was started
#
# <project> is the Compose project (`docker compose ls`). --backup names a directory scripts/backup.sh wrote; a
# Dockhand stack needs none, since its own `backup` service has the dumps.
#
# The way: 18 is dumped and restored into a new volume, <project>_postgres-19-data, by the official image of 19.
# **18 is only read**: in one read-only transaction whose snapshot the dump shares, so what 18 held is compared with
# what 19 holds, row for row, even while the site writes (rehearse). Its volume is mounted for one file, read-only.
#
# **A run that ends early leaves 18 as it was and can be started again.** It removes the container and the volume it
# made. One that was killed cannot, so 19 is filled in a directory called `partial`, which takes its real name as
# the last act: the image refuses to start beside a `partial` one. A volume a kill left empty is refused by the stack
# files, which let no server make a database on a moved volume. The next run removes either. A finished 19 is never
# removed here: the command for it is printed.
#
# **The copy counts for as long as 18 has not been started again.** The move ends by stopping 18 and keeps the
# checksum of its pg_control beside the copy, a file PostgreSQL rewrites at every start; `check` compares. It sees that
# 18 was started, not whether somebody wrote: a start alone also asks for a new move.
#
# Environment: BACKUP_MAX_AGE_MINUTES (120), how old the backup a move asks for may be.
set -euo pipefail

RUNBOOK="docs/runbooks/postgres-19.md"
OLD_MAJOR=18
NEW_MAJOR=19
# The one place that names the image of 19; the move prints it for the stack's environment.
IMAGE=postgres:19-alpine@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8
LABEL="com.purlay.move-postgres"
MOUNT=/var/lib/postgresql
PARTIAL="$MOUNT/partial"
WORK="$PARTIAL/move"
# Beside a finished copy: the volume of 18, and how its pg_control read when the move stopped it.
MARK="$MOUNT/moved"
START_SECONDS=120

die() { echo "move-postgres: $*" >&2; exit 1; }
step() { echo "==> $*"; }

USAGE="usage: move-postgres.sh rehearse|move|check <project> | move <project> --backup <dir>"
MODE="${1:-}"
PROJECT="${2:-}"
case "$MODE" in rehearse | move | check) ;; *) die "$USAGE" ;; esac
[[ "$PROJECT" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || die "name the Compose project, as 'docker compose ls' shows it. $USAGE"
shift 2
BACKUP=""
if [ "$MODE" = move ] && [ "${1:-}" = --backup ]; then
  [ -d "${2:-}" ] || die "--backup needs the directory scripts/backup.sh printed"
  BACKUP="$(cd "$2" && pwd)"
  shift 2
fi
[ $# = 0 ] || die "$USAGE"
BACKUP_MAX_AGE_MINUTES="${BACKUP_MAX_AGE_MINUTES:-120}"
[[ "$BACKUP_MAX_AGE_MINUTES" =~ ^[1-9][0-9]{0,5}$ ]] || die "BACKUP_MAX_AGE_MINUTES must be a whole number of minutes"

TARGET="${PROJECT}_postgres-$NEW_MAJOR-data"
REHEARSAL="${PROJECT}_postgres-$NEW_MAJOR-rehearsal"
NAME="$PROJECT-move-postgres"

# ── the stack ────────────────────────────────────────────────────────────────────────────────────
docker info >/dev/null 2>&1 || die "Docker does not answer. Run this on the server, as somebody who may use Docker"

running() { # <service>: the containers of it that run, one-off ones too
  docker ps --no-trunc --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.service=$1" --format '{{.ID}}'
}
SERVER="$(running postgres)"
[[ "$SERVER" =~ ^[0-9a-f]+$ ]] || die "the project $PROJECT has no running postgres container, or more than one. 'docker compose ls' shows the projects. If PostgreSQL is stopped, start it alone first: a move that was cut off at its end leaves it so"

setting_of() { # <variable>: as the server's container was given it
  docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$SERVER" | sed -n "s/^$1=//p"
}
POSTGRES_USER="$(setting_of POSTGRES_USER)"
POSTGRES_DB="$(setting_of POSTGRES_DB)"
POSTGRES_PASSWORD="$(setting_of POSTGRES_PASSWORD)"
POSTGRES_INITDB_ARGS="$(setting_of POSTGRES_INITDB_ARGS)"
[ -n "$POSTGRES_USER" ] && [ -n "$POSTGRES_DB" ] && [ -n "$POSTGRES_PASSWORD" ] \
  || die "the postgres container was not made by a Purlay stack file: POSTGRES_USER, POSTGRES_DB or POSTGRES_PASSWORD is not set in it"
# Handed to containers by name alone, so the password is in no command line.
PGPASSWORD="$POSTGRES_PASSWORD"
export POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD POSTGRES_INITDB_ARGS PGPASSWORD

ask() { # <container> <sql>
  docker exec "$1" psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -Atqc "$2"
}
major() { echo $(($(ask "$1" 'show server_version_num') / 10000)); }
MAJOR="$(major "$SERVER")" || die "the database does not answer"

# A Docker that does not answer must never read as "there is no such volume" or "nothing runs".
has_volume() {
  local volumes
  volumes="$(docker volume ls --quiet)" || die "Docker did not list its volumes"
  grep -Fx -- "$1" <<<"$volumes" >/dev/null
}

# The volume a server has its data on; nothing for a directory of the host.
volume_of() {
  docker inspect --format '{{range .Mounts}}{{if eq .Destination "'"$MOUNT"'"}}{{.Name}}{{end}}{{end}}' "$1"
}
# Where a stopped 18 stands. PostgreSQL rewrites this file at every start and stop, so the same sum is a server that was
# not started since, which nothing else says for certain: counters are lost in a crash and autovacuum moves the others.
position() { # <volume of 18>
  docker run --rm --network none --volume "$1:/old:ro" --entrypoint sha256sum "$IMAGE" \
    "/old/$OLD_MAJOR/docker/global/pg_control" | cut -c 1-64
}

BROKEN_INDEXES="select indexrelid::regclass from pg_index where not indisvalid or not indisready"
STALE_COLLATIONS="select collname from pg_collation where collversion is distinct from pg_collation_actual_version(oid)
  union all select datname from pg_database where datname = current_database()
    and datcollversion is distinct from pg_database_collation_actual_version(oid)"

# ── check: what runs after the switch ────────────────────────────────────────────────────────────
if [ "$MODE" = check ]; then
  FAILED=0
  verdict() { # <what is wrong, or nothing> <what is right>
    if [ -n "$1" ]; then echo "  WRONG  $1" >&2; FAILED=1; else echo "  ok     $2"; fi
  }
  step "checking $PROJECT"
  if [ "$MAJOR" != "$NEW_MAJOR" ]; then
    if has_volume "$TARGET"; then
      die "the stack runs PostgreSQL $MAJOR on its old data, so the copy in $TARGET is out of date. If the site was already open on $NEW_MAJOR and you did not mean to go back, stop the api and the scheduler NOW: what people write goes to the old database. Then see $RUNBOOK, \"If something is wrong\""
    fi
    die "the stack runs PostgreSQL $MAJOR; there is no move to check"
  fi
  echo "  ok     PostgreSQL $(ask "$SERVER" 'show server_version')"
  mounted="$(volume_of "$SERVER")"
  [ "$mounted" = "$TARGET" ] && wrong="" || wrong="the database is on the volume '$mounted', not on $TARGET"
  verdict "$wrong" "the data is on $TARGET"
  old_volume="" stood="" right="$OLD_MAJOR has not been started since the copy was made"
  if mark="$(docker exec "$SERVER" cat "$MARK" 2>/dev/null)"; then read -r old_volume stood <<<"$mark"; fi
  if [ -z "$stood" ]; then
    wrong="this volume holds no finished move"
  elif ! has_volume "$old_volume"; then
    wrong="" right="the data of $OLD_MAJOR was deleted, so there is nothing to compare the copy with"
  else
    now="$(position "$old_volume")" || die "could not read where PostgreSQL $OLD_MAJOR stands, on $old_volume"
    [ "$now" = "$stood" ] && wrong="" || wrong="PostgreSQL $OLD_MAJOR has been started since the copy was made: what people wrote there is not here. Go back to $OLD_MAJOR and move again"
  fi
  verdict "$wrong" "$right"
  found="$(ask "$SERVER" "$BROKEN_INDEXES")"
  verdict "${found:+an index is not usable: $found}" "every index is valid"
  found="$(ask "$SERVER" "$STALE_COLLATIONS")"
  verdict "${found:+a collation has another version than the indexes were built with: $found}" "collation versions agree"
  found="$(ask "$SERVER" 'select count(*) from kysely_migration' 2>/dev/null)" || found=0
  [ "$found" -gt 0 ] && wrong="" || wrong="the database records no migration"
  verdict "$wrong" "$found migrations recorded"
  if [ "$(ask "$SERVER" 'show archive_mode')" != off ]; then
    found="$(ask "$SERVER" "select last_failed_wal from pg_stat_archiver where last_failed_time > coalesce(last_archived_time, '-infinity')")"
    verdict "${found:+WAL archiving fails at $found: 19 needs an archive directory of its own}" "WAL archiving works"
  fi
  APPLICATION="$(running api)$(running scheduler)"
  for service in api scheduler; do
    [ -n "$APPLICATION" ] || break
    id="$(running "$service")"
    if [ -z "$id" ]; then
      verdict "$service does not run" ""
      continue
    fi
    # The API's own check asks /health/ready: every migration recorded, the database as it must be.
    health="$(docker inspect --format '{{with .State.Health}}{{.Status}}{{end}}' "$id")"
    [ "$health" != unhealthy ] && { [ "$service" != api ] || [ "$health" = healthy ]; } && wrong="" \
      || wrong="$service is '$health'; if it has just started, check again in a minute"
    verdict "$wrong" "$service runs ($health)"
  done
  keeper="$(running backup)"
  if [ -n "$keeper" ]; then
    client="$(docker exec "$keeper" pg_dump --version)"
    [[ "$client" == *" $NEW_MAJOR."* ]] && wrong="" || wrong="the backup service has $client and cannot dump $NEW_MAJOR: deploy the whole stack file"
    verdict "$wrong" "the backup service has the client of $NEW_MAJOR"
  fi
  [ "$FAILED" = 0 ] || die "see $RUNBOOK, \"If something is wrong\""
  if [ -n "$APPLICATION" ]; then
    echo "all is well"
  else
    echo "the database is good, and the application is still stopped: open the site ($RUNBOOK, \"Open the site\"), then check once more"
  fi
  exit 0
fi

# ── what has to be true before anything is made ──────────────────────────────────────────────────
[ "$MAJOR" = "$OLD_MAJOR" ] || die "the stack runs PostgreSQL $MAJOR and this moves $OLD_MAJOR to $NEW_MAJOR; nothing was done"

MADE=0
STOPPED=0
cleanup() {
  local status=$?
  trap - EXIT
  trap '' INT TERM HUP
  if [ "$STOPPED" = 1 ]; then
    docker start "$SERVER" >/dev/null || echo "move-postgres: PostgreSQL $OLD_MAJOR is stopped and did not start again; start it as you start the stack" >&2
  fi
  if [ "$MADE" = 1 ]; then
    docker rm --force "$NAME" >/dev/null 2>&1 || true
    docker volume rm "$VOLUME" >/dev/null 2>&1 \
      || echo "move-postgres: could not remove the unfinished volume $VOLUME; the next run will" >&2
  fi
  if [ "$status" != 0 ]; then
    if [ "$MODE" = move ]; then
      echo "NOT MOVED. PostgreSQL $OLD_MAJOR and its data are as they were. Start the api and the scheduler again, or put right what is said above and run the same command again" >&2
    else
      echo "The rehearsal did not finish. The site is as it was; put right what is said above and rehearse again" >&2
    fi
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

no_application() {
  local service found others
  for service in api scheduler; do
    found="$(running "$service")" || die "Docker did not list the containers"
    [ -z "$found" ] || die "$service runs. Stop the api and the scheduler, and turn off whatever starts them again (updates, timers)"
  done
  # pg_dump is the backup service's, and only reads.
  others="$(ask "$SERVER" "select string_agg(distinct coalesce(nullif(application_name, ''), 'unnamed') || ' from ' || coalesce(host(client_addr), 'the container'), ', ')
    from pg_stat_activity where backend_type = 'client backend' and datname = current_database()
      and pid <> pg_backend_pid() and application_name <> 'pg_dump'")"
  [ -z "$others" ] || die "somebody is still connected to the database: $others. Close it first"
}
# Rows written since the server's statistics began: the same number twice is a database nobody wrote to.
written() { ask "$SERVER" 'select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) from pg_stat_user_tables'; }

docker image inspect "$IMAGE" >/dev/null 2>&1 || { step "pulling $IMAGE"; docker pull --quiet "$IMAGE" >/dev/null; }

remove_unfinished() { # <volume>
  local state
  has_volume "$1" || return 0
  [ "$(docker volume inspect --format '{{index .Labels "'"$LABEL"'"}}' "$1")" = "$NEW_MAJOR" ] \
    || die "a volume $1 is there that this script did not make; it is left alone. Look at what it is, and rename or remove it"
  state="$(docker run --rm --volume "$1:/volume:ro" --entrypoint sh "$IMAGE" -c \
    "if [ -e /volume/$NEW_MAJOR/docker/PG_VERSION ]; then echo finished; else echo unfinished; fi")"
  case "$state" in
    unfinished)
      echo "removing $1, which an earlier run left unfinished"
      docker volume rm "$1" >/dev/null
      ;;
    finished) die "$1 already holds a finished move, and it is out of date: $OLD_MAJOR has been started since. Delete it and run this again. If the site was open on $NEW_MAJOR, that deletes what people wrote there:
  docker volume rm $1" ;;
    *) die "could not read $1" ;;
  esac
}

# Whatever its state: a run that is about to start its server, or is finishing, has a container that does not run.
state="$(docker ps --all --filter "name=^/$NAME\$" --format '{{.State}}')"
[ -z "$state" ] || die "another run is at work, or one was cut off and left its container. When nobody is running it: docker rm --force $NAME"
remove_unfinished "$REHEARSAL"

OLD_VOLUME="$(volume_of "$SERVER")"
[ -n "$OLD_VOLUME" ] || die "the data of $OLD_MAJOR is not on a volume of Docker, as the stack files have it"

VOLUME="$REHEARSAL"
if [ "$MODE" = move ]; then
  VOLUME="$TARGET"
  remove_unfinished "$TARGET"

  step "the application is stopped"
  no_application
  WRITTEN="$(written)"

  step "a backup, not older than $BACKUP_MAX_AGE_MINUTES minutes, that reads back whole"
  # Freshness is the time in the backup's name, which a copy keeps. The sum is the one written with the backup.
  # shellcheck disable=SC2016 # expanded by the container's shell
  JUDGE='set -eu
    oldest="$(date -u -d "@$(($(date +%s) - $1 * 60))" +%Y%m%dT%H%M%SZ)"
    refuse() { echo "$1" >&2; exit 1; }
    judge() { # <file> <name with the time> <sha256>
      stamp="${2#purlay-}"; stamp="${stamp%.dump}"
      expr "$stamp" : "[0-9]\{8\}T[0-9]\{6\}Z\$" >/dev/null || refuse "$2 does not say when it was made"
      [ "$(printf "%s\n%s\n" "$oldest" "$stamp" | sort | head -n 1)" = "$oldest" ] || refuse "the newest backup, $2, is too old"
      [ "$(sha256sum "$1" | cut -c 1-64)" = "$3" ] || return 1
      pg_restore --file=/dev/null "$1" || refuse "$2 cannot be read to its end"
      pg_restore --list "$1" | grep " TABLE DATA public kysely_migration " >/dev/null || refuse "$2 is no backup of Purlay"
      echo "  $2"
    }'
  if [ -n "$BACKUP" ]; then
    # shellcheck disable=SC2016
    docker run --rm --network none --volume "$BACKUP:/backup:ro" --entrypoint sh "$IMAGE" -c "$JUDGE"'
      [ -f /backup/database.dump ] && [ -f /backup/SHA256SUMS ] || refuse "$2 is no directory of scripts/backup.sh"
      judge /backup/database.dump "$2" "$(sed -n "s|^\([0-9a-f]\{64\}\) [ *]\./database.dump\$|\1|p" /backup/SHA256SUMS)" \
        || refuse "$2 does not match its SHA256SUMS"' judge "$BACKUP_MAX_AGE_MINUTES" "$(basename "$BACKUP")" \
      || die "the backup will not do. Take one now with scripts/backup.sh and name it with --backup"
  else
    KEEPER="$(running backup)"
    [ -n "$KEEPER" ] || die "this stack has no running backup service: take a backup with scripts/backup.sh and name it with --backup"
    # The two newest: the service may be between renaming a dump and writing its receipt.
    # shellcheck disable=SC2016
    docker run --rm --network none --volumes-from "$KEEPER:ro" --entrypoint sh "$IMAGE" -c "$JUDGE"'
      sum="$(sed -n "s/.*\"databaseSha256\":\"\([0-9a-f]\{64\}\)\".*/\1/p" /status/backup.json)"
      for dump in $(ls -1 /backups/purlay-*.dump | sort -r | head -n 2); do
        judge "$dump" "$(basename "$dump")" "$sum" && exit 0
      done
      refuse "no recent dump matches its receipt"' judge "$BACKUP_MAX_AGE_MINUTES" \
      || die "the backup will not do. Restart the backup container, which takes one at once, wait for 'backup: wrote' in its log, and run this again"
  fi
fi

# ── a server of 19, in a volume of its own ───────────────────────────────────────────────────────
NETWORK="$(docker inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$SERVER" | head -n 1)"
SERVER_NAME="$(docker inspect --format '{{.Name}}' "$SERVER")"
SERVER_NAME="${SERVER_NAME#/}"
MEMORY="$(docker inspect --format '{{.HostConfig.Memory}}' "$SERVER")"
STARTED=$SECONDS

# The container's name is the lock: a second run at the same moment cannot take it, and has made nothing yet.
docker create --name "$NAME" --network "$NETWORK" --memory "$MEMORY" --shm-size 256m \
  --mount "type=volume,source=$VOLUME,target=$MOUNT,volume-label=$LABEL=$NEW_MAJOR" \
  --env POSTGRES_USER --env POSTGRES_DB --env POSTGRES_PASSWORD --env POSTGRES_INITDB_ARGS \
  --env "PGDATA=$PARTIAL/docker" "$IMAGE" >/dev/null || die "could not make the container $NAME"
MADE=1

step "room on the disk"
OLD_BYTES="$(ask "$SERVER" 'select pg_database_size(current_database())')"
# The dump and the new database are at most as large as the old one, each; 1 GiB is the log 19 writes meanwhile.
NEEDED_MB=$((OLD_BYTES * 2 / 1048576 + 1024))
FREE_MB="$(docker run --rm --volume "$VOLUME:/volume:ro" --entrypoint df "$IMAGE" -Pm /volume | awk 'NR == 2 { print $4 }')"
[[ "$FREE_MB" =~ ^[0-9]+$ ]] || die "could not read how much room the disk of Docker's volumes has"
[ "$FREE_MB" -ge "$NEEDED_MB" ] || die "the disk of Docker's volumes has $FREE_MB MB free and the move needs $NEEDED_MB MB, for a database of $((OLD_BYTES / 1048576)) MB. Make room first"
echo "  $FREE_MB MB free, $NEEDED_MB MB needed"

step "starting PostgreSQL $NEW_MAJOR beside $OLD_MAJOR"
docker start "$NAME" >/dev/null
waited=0
# Over TCP: while it initialises itself the image's server listens on its socket alone.
until docker exec "$NAME" pg_isready --quiet --host 127.0.0.1 2>/dev/null; do
  if [ "$(docker inspect --format '{{.State.Running}}' "$NAME")" != true ] || [ "$waited" -ge "$START_SECONDS" ]; then
    docker logs --tail 30 "$NAME" >&2
    die "PostgreSQL $NEW_MAJOR did not start; its log is above"
  fi
  sleep 1
  waited=$((waited + 1))
done
[ "$(major "$NAME")" = "$NEW_MAJOR" ] || die "$IMAGE is not PostgreSQL $NEW_MAJOR"

# A dump of one database is not the whole server. A stack has nothing else; an operator may have added it.
LEFT="$(ask "$SERVER" "select 'the database ' || datname from pg_database where not datistemplate and datname not in ('postgres', current_database())
  union all select 'the role ' || rolname || ', and what it may do' from pg_roles where rolname !~ '^pg_' and rolname <> current_user
  union all select 'the setting ' || array_to_string(setconfig, ', ') || ' of a role or a database' from pg_db_role_setting")"
# The settings in files of the server itself, by hand or by ALTER SYSTEM: those a new server does not have as well.
file_settings() { ask "$1" "select 'the server setting ' || name || ' = ' || coalesce(setting, '') from pg_file_settings"; }
NEW_SETTINGS="$(file_settings "$NAME")"
OLD_SETTINGS="$(file_settings "$SERVER")"
LEFT="$LEFT"$'\n'"$(grep -Fxv -e "$NEW_SETTINGS" <<<"$OLD_SETTINGS" || true)"
LEFT="$(sed '/^$/d' <<<"$LEFT")"
if [ -n "$LEFT" ]; then
  echo "NOTE: only the site's database is moved. These stay on $OLD_MAJOR, and are yours to make again on $NEW_MAJOR if you need them:"
  printf '%s\n' "$LEFT" | sed 's/^/  - /'
fi
if [ "$(ask "$SERVER" 'show archive_mode')" != off ]; then
  echo "NOTE: this stack archives its WAL. $NEW_MAJOR needs an empty archive directory and a new base backup ($RUNBOOK, \"If you archive WAL\")"
fi

# What a database holds, a line for each thing: every table's rows and a sum over all of them that sees a changed
# value, then the sequences, how many large objects there are, and the names of all that is built on the tables. Columns
# the database computes itself are left out: 19 computes them again.
# What a default, a function or an index *says* is not compared: pg_restore runs each statement of the dump and stops at
# the first that fails, which stands for it. The text cannot be compared, since even 18 prints a restored CHECK otherwise.
contents() {
  cat <<'SQL'
set timezone = 'UTC';
set datestyle = 'ISO, YMD';
set intervalstyle = 'postgres';
set extra_float_digits = 1;
select format('select %L, count(*), coalesce(sum((''x'' || left(md5(row(%s)::text), 16))::bit(64)::bigint::numeric), 0) from %I.%I',
         'table ' || n.nspname || '.' || c.relname,
         string_agg(quote_ident(a.attname), ', ' order by a.attnum), n.nspname, c.relname)
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
 where c.relkind = 'r' and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
 group by n.nspname, c.relname
\gexec
with ours as (
  select oid, nspname from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema'
), theirs as (
  select classid, objid from pg_depend where deptype = 'e'
)
select 'sequence ' || schemaname || '.' || sequencename, coalesce(last_value::text, 'unused') from pg_sequences
union all
select 'large objects', count(*)::text from pg_largeobject_metadata
union all
select 'extension ' || extname, '' from pg_extension
union all
select 'index ' || i.indexrelid::regclass, 'unique ' || i.indisunique
  from pg_index i join pg_class c on c.oid = i.indrelid join ours on ours.oid = c.relnamespace where i.indisvalid
union all
select 'constraint ' || c.conrelid::regclass || '.' || c.conname, c.contype::text || ' valid ' || c.convalidated
  from pg_constraint c join ours on ours.oid = c.connamespace where c.conrelid <> 0
union all
select 'trigger ' || t.tgrelid::regclass || '.' || t.tgname, 'enabled ' || t.tgenabled::text
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join ours on ours.oid = c.relnamespace where not t.tgisinternal
union all
select 'function ' || p.oid::regprocedure, '' from pg_proc p join ours on ours.oid = p.pronamespace
 where not exists (select from theirs where classid = 'pg_proc'::regclass and objid = p.oid)
union all
select 'type ' || t.oid::regtype, coalesce((select string_agg(enumlabel, ',' order by enumsortorder) from pg_enum where enumtypid = t.oid), '')
  from pg_type t join ours on ours.oid = t.typnamespace where t.typtype in ('e', 'd')
union all
select 'view ' || c.oid::regclass, md5(pg_get_viewdef(c.oid)) from pg_class c join ours on ours.oid = c.relnamespace where c.relkind in ('v', 'm');
SQL
}

step "dumping $OLD_MAJOR and reading what it holds, at one moment"
docker exec "$NAME" mkdir -p "$WORK"
{
  cat <<SQL
begin isolation level repeatable read, read only;
set local idle_in_transaction_session_timeout = 0;
set local statement_timeout = 0;
select pg_export_snapshot() as snapshot \\gset
\\setenv MOVE_SNAPSHOT :snapshot
\\! pg_dump --host="\$MOVE_HOST" --username="\$POSTGRES_USER" --dbname="\$POSTGRES_DB" --snapshot="\$MOVE_SNAPSHOT" --format=custom --no-owner --no-acl --file=$WORK/purlay.dump </dev/null
\\if :SHELL_ERROR
do 'begin raise exception ''pg_dump failed''; end';
\\endif
SQL
  contents
  echo 'commit;'
} | docker exec --interactive --env PGPASSWORD --env "MOVE_HOST=$SERVER_NAME" "$NAME" \
  psql -X --host="$SERVER_NAME" --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" -v ON_ERROR_STOP=1 -Atq --output="$WORK/old" \
  || die "PostgreSQL $OLD_MAJOR could not be dumped; the reason is above"
DUMP_BYTES="$(docker exec "$NAME" stat -c %s "$WORK/purlay.dump")"
DUMPED=$SECONDS
echo "  $((DUMP_BYTES / 1048576)) MB in $((DUMPED - STARTED)) s"

step "restoring into $NEW_MAJOR; it builds every index itself"
JOBS="$(docker exec "$NAME" nproc)"
[ "$JOBS" -le 4 ] || JOBS=4
if ! ERRORS="$(docker exec "$NAME" pg_restore --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --no-owner --no-acl --exit-on-error \
  --jobs="$JOBS" "$WORK/purlay.dump" 2>&1)"; then
  printf '%s\n' "$ERRORS" >&2
  die "the restore failed; the reason is above. If it is \"could not create unique index\", two names that $OLD_MAJOR tells apart are one to $NEW_MAJOR's newer Unicode rules (D-509): the DETAIL line shows them. Start the application on $OLD_MAJOR, rename one of the two, and run this again"
fi
docker exec "$NAME" vacuumdb --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --analyze-only --jobs="$JOBS" --quiet
RESTORED=$SECONDS
echo "  in $((RESTORED - DUMPED)) s"

step "comparing the two, table for table"
contents | docker exec --interactive "$NAME" psql -X --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" -v ON_ERROR_STOP=1 -Atq --output="$WORK/new"
docker exec --env LC_ALL=C "$NAME" sh -c "cd $WORK && sort old >old.sorted && sort new >new.sorted && diff old.sorted new.sorted" >&2 \
  || die "$NEW_MAJOR does not hold what $OLD_MAJOR holds; the lines above are the difference (- $OLD_MAJOR, + $NEW_MAJOR)"
COUNTS="$(docker exec "$NAME" awk -F'|' '/^table / { tables++; rows += $2 } /^table public.kysely_migration\|/ { migrations = $2 } END { printf "%d tables, %d rows, %d migrations", tables, rows, migrations }' "$WORK/new")"
[[ "$COUNTS" != *" 0 migrations" ]] || die "the database records no migration, so it is not Purlay's"
FOUND="$(ask "$NAME" "$BROKEN_INDEXES")"
[ -z "$FOUND" ] || die "an index is not usable on $NEW_MAJOR: $FOUND"
FOUND="$(ask "$NAME" "$STALE_COLLATIONS")"
[ -z "$FOUND" ] || die "a collation has another version than its indexes were built with: $FOUND"
COLLATE="select pg_encoding_to_char(encoding) || ' ' || datcollate || ' ' || datctype from pg_database where datname = current_database()"
[ "$(ask "$NAME" "$COLLATE")" = "$(ask "$SERVER" "$COLLATE")" ] || die "the new database has another encoding or collation than the old one"
echo "  equal: $COUNTS"
NEW_BYTES="$(ask "$NAME" 'select pg_database_size(current_database())')"

if [ "$MODE" = move ]; then
  step "finishing"
  docker exec "$NAME" rm -r "$WORK"
  docker stop -t 600 "$NAME" >/dev/null
  [ "$(docker inspect --format '{{.State.ExitCode}}' "$NAME")" = 0 ] || die "PostgreSQL $NEW_MAJOR did not stop cleanly"

  step "nobody wrote to $OLD_MAJOR meanwhile; it is stopped, so nobody will"
  no_application
  [ "$(written)" = "$WRITTEN" ] || die "something wrote to $OLD_MAJOR while it was copied, so the copy is not the last word. Find what it was (an update that started the api?) and run this again"
  STOPPED=1
  docker stop -t 600 "$SERVER" >/dev/null
  [ "$(docker inspect --format '{{.State.ExitCode}}' "$SERVER")" = 0 ] || die "PostgreSQL $OLD_MAJOR did not stop cleanly"
  STOOD="$(position "$OLD_VOLUME")"
  [[ "$STOOD" =~ ^[0-9a-f]{64}$ ]] || die "could not read where PostgreSQL $OLD_MAJOR stands, on $OLD_VOLUME"

  docker run --rm --volume "$VOLUME:$MOUNT" --entrypoint sh "$IMAGE" -c \
    "echo '$OLD_VOLUME $STOOD' >$MARK && sync && mv $PARTIAL $MOUNT/$NEW_MAJOR && sync"
  STOPPED=0
  MADE=0
  # The container goes last: while it is there no other run begins.
  docker rm "$NAME" >/dev/null || echo "move-postgres: could not remove the container $NAME; it holds nothing and can go" >&2
fi

SIZES="$((OLD_BYTES / 1048576)) MB on $OLD_MAJOR, a dump of $((DUMP_BYTES / 1048576)) MB, $((NEW_BYTES / 1048576)) MB on $NEW_MAJOR"
if [ "$MODE" = move ]; then
  echo "MOVED in $((SECONDS - STARTED)) s: $SIZES"
  cat <<EOF
The data is ready in $VOLUME, and PostgreSQL $OLD_MAJOR is stopped. The site stays down until you switch: put these two
lines into the stack's environment, and go on with $RUNBOOK, "Switch". Then: scripts/move-postgres.sh check $PROJECT

  POSTGRES_IMAGE=$IMAGE
  POSTGRES_VOLUME=${TARGET#"${PROJECT}_"}

To stop here instead, start the stack as it was. From that moment this copy is out of date: delete it, and move again
when you are ready. docker volume rm $TARGET
EOF
else
  echo "REHEARSED in $((SECONDS - STARTED)) s: $SIZES"
  echo "Expect the site to be down that long and the few minutes the other steps take. Nothing was kept, and the site was not touched"
fi
