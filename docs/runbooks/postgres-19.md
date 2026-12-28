# Runbook: moving a server from PostgreSQL 18 to 19

For the person who looks after one Purlay server. You need a shell on it, somebody who may use Docker there, and a quiet
hour. You do not need to know PostgreSQL.

**Nothing has to be done now.** Every server runs PostgreSQL 18, which is supported until November 2030, until somebody moves
it. Do this when a release's notes ask for it, or when you want to. The decision behind it is D-510.

## What happens

The database is copied out of 18 and into 19, on a volume of its own. The site is down while that runs. Then two lines in the
stack's environment say which of the two runs. The old volume is not deleted and nothing is written into it, so going back is
taking the two lines out again.

| | |
|---|---|
| How long the site is down | Step 1 measures the copy on your own data; add some minutes for the other steps |
| Free disk needed | Twice the size of the database and 1 GB; the script checks, and says both numbers |
| What going back costs | Until step 7: nothing. **From step 7 on: everything people wrote since** |
| Attachments | Not part of it: they are not in the database |

**If a command stops, it says why and what to do, and PostgreSQL 18 is as it was.** You can run the same command again. Closing
the shell stops it too: for a large database start it inside `tmux` or `screen`. Never run `docker volume prune -a` or
`docker system prune -a --volumes` between step 4 and step 8: the volume of 18 belongs to no container then, and would be deleted.

## Before you begin

**The stack file your server runs must name `POSTGRES_VOLUME`.** One that does not is from an older release, and takes no notice of
the two lines: update Purlay first. Run every command from a checkout of this repository at the version your server runs.

`<project>` is the name in the first column of `docker compose ls`: `purlay-production` for the production stack, the stack's name
in Dockhand. For the *production stack*, set this once in the shell you work in. If you deploy with `scripts/deploy.sh`, the two
files are `current/docker-compose.production.yml` and `production.env` in its directory. Add a `-f` for each override file you have.

```bash
export COMPOSE_FILE=/path/to/docker-compose.production.yml ENV_FILE=/path/to/production.env
COMPOSE="docker compose -f $COMPOSE_FILE --env-file $ENV_FILE"
$COMPOSE ps      # lists your running containers; if not, one of the two paths is wrong
grep POSTGRES_VOLUME "$COMPOSE_FILE"      # prints some lines; if not, update Purlay first
```

(In `zsh`, start `bash` first.)

## 1. Rehearse, days before

The site stays up. This makes the whole copy, compares it with the original, says how long it took, and deletes it. A second
database server runs meanwhile and may take as much memory as the first: choose a quiet hour.

```bash
scripts/move-postgres.sh rehearse <project>
```

It ends with `REHEARSED in … s`. That is about how long step 4 takes. If it lists things that "stay on 18" (another database,
another role, a setting you made), decide now whether you need them: they are not moved. Neither is a `pg_hba.conf` you changed
by hand, which it does not list.

## 2. Turn off what starts things by itself

- Dockhand: automatic updates of the containers, scheduled Git redeploys, deployment webhooks.
- The release timer, if you set one up: `systemctl --user stop purlay-release.timer`.

Leave them off until step 7.

## 3. Close the site and take a backup

Tell people first. From here on nobody can use the site until step 7. PostgreSQL stays up.

*Production stack:*

```bash
$COMPOSE stop api scheduler
scripts/backup.sh          # prints the directory it wrote, on its last line
```

*Dockhand:* in Nginx Proxy Manager, **disable the proxy host of the site** (the three dots beside it). Then stop the containers `api`
and `scheduler` in Dockhand, and restart `backup`: it takes a dump as it starts. Wait for `backup: wrote …` in its log.
The proxy host is what keeps people out in steps 5 and 6, since Dockhand starts the whole stack at once.

## 4. Move

```bash
scripts/move-postgres.sh move <project> --backup <the directory>    # production stack
scripts/move-postgres.sh move <project>                             # Dockhand
```

It refuses to begin while the application runs, without a backup younger than two hours that reads back whole, and without
room on the disk. Then it copies, compares the two, stops PostgreSQL 18, and ends with `MOVED in … s` and the two lines for
step 5.

**Go on with step 5 now, not tomorrow.** If you have to stop here, start the stack as it was: `$COMPOSE up -d --wait`, or start
`postgres`, then `api` and `scheduler` in Dockhand, and enable the proxy host. Nothing is lost. But from that moment **the copy is out of
date**: people write to 18 again, and what they write is not in it. Delete the copy with the `docker volume rm` that step 4
printed, and begin again at step 3 another day. Step 6 notices if you forget.

## 5. Switch

Put the two lines step 4 printed into the environment of the stack: the file `$ENV_FILE`, or in Dockhand the stack's
environment variables.

```
POSTGRES_IMAGE=postgres:19-alpine@sha256:…
POSTGRES_VOLUME=postgres-19-data
```

*Production stack:* start the database, and only the database.

```bash
$COMPOSE up -d --wait --wait-timeout 300 postgres
```

*Dockhand:* deploy the stack. The application starts too, behind the disabled proxy host.

The lines stay there. Every later start and every deploy reads them.

## 6. Check, while the site is still closed

```bash
scripts/move-postgres.sh check <project>
```

It must end with `the database is good` (*production stack*) or `all is well` (*Dockhand*). It looks whether 19 runs on the new volume,
whether 18 was started since the copy was made, whether every index is usable and every migration recorded, and, where the
application runs, whether it answers.

**If a line says `WRONG`, do not open the site.** Until now nobody has written to 19: going back loses nothing. (In Dockhand the
scheduler has been running: a reminder letter it sent now may be sent again.)

## 7. Open the site

**From here on, going back loses what people write.** Everything you want to be sure of, be sure of now.

*Production stack:*

```bash
$COMPOSE up -d --wait
scripts/move-postgres.sh check <project>      # now ends with: all is well
```

*Dockhand:* enable the proxy host in Nginx Proxy Manager.

At once, before the first people are back, look yourself: sign in, open a chat and a project, search for a word with `ı` or `ş`,
download a file. If something is wrong, going back now costs only the minutes since you opened. **If you see the setup screen, close the
site at once** as in step 3 and go back.

Then take a backup, or wait for the next `backup: wrote …`, and turn on what step 2 turned off. Do not deploy a release older than
the one you moved with: its stack file may not know the two lines, and would start 18.

## 8. Two weeks later

When you are sure, delete the old data. **There is no way back after this.** The two lines have to stay, also when you move the stack to
another file or tool. If either of the two lines is missing, the stack does not start. If both are, it starts an empty site, with its
setup screen open.

```bash
docker volume rm <project>_postgres-data
```

## Going back

**You lose everything people wrote since step 7**: messages, items, new accounts. The site is again what it was at step 3. What
was written on 19 stays in the volume `<project>_postgres-19-data`, but nothing here brings it into 18, whose tools cannot read a
newer server. So go back early or not at all; for a fault that is not the database's, going forward is usually the better way.
Files uploaded since step 7 stay in the object store, with nothing pointing at them. **Files deleted since step 7 are gone**: a message
or an item that is back on 18 may name an attachment that can no longer be opened.

1. Close the site, as in step 3.
2. Take the two lines, `POSTGRES_IMAGE` and `POSTGRES_VOLUME`, out of the stack's environment.
3. `$COMPOSE up -d --wait`, or in Dockhand: deploy, then enable the proxy host.

To move again later, the copy that is there has to go first, since it is older than what 18 now holds. The script refuses until you
delete it, and prints the command: `docker volume rm <project>_postgres-19-data`.

## If something is wrong

| What you see | What to do |
|---|---|
| `NOT MOVED` | Read the line above it. 18 is as it was: start `api` and `scheduler` and open the site, or put it right and run the command again |
| `could not create unique index` | Two channel names that 18 tells apart are one to 19, which knows newer Unicode rules (D-509). The line with `DETAIL` shows them. Open the site, rename one of the two channels, begin again at step 3 |
| `19 does not hold what 18 holds` | Not something you can put right. Open the site on 18 and report the lines it printed: they hold names and numbers, no data of yours |
| `another run is at work, or one was cut off` | If nobody else is running it, the script or the server was killed. Run the `docker rm --force …` it prints, then the same command again |
| `no running postgres container` after a move that was cut off | It was cut off after it had stopped 18. `$COMPOSE up -d --wait postgres`, or start `postgres` in Dockhand, and run the same command again |
| `external volume … not found` at step 5 | The two lines are there, but this stack was not moved. Take them out, start the stack, and do steps 3 and 4 |
| The log of `postgres` says `unrecognized option … this-volume-holds-no-moved-database`, or that it found data in `/var/lib/postgresql/partial/docker` | The move did not finish. Go back, and do steps 3 and 4 again |
| `check`: `18 has been started since the copy was made` | What people wrote there since is not in 19. While the site is closed: go back, delete the copy, do steps 3 and 4 again. If it was open on 19 already, both hold something the other does not, and you have to choose. Close the site while you think |
| `check`: `the stack runs PostgreSQL 18 on its old data` | Without the two lines, or with a stack file that does not know them. If the site was already open on 19, close it at once: people are writing to the old database, and you have to choose which of the two to keep. For 19, put the lines back (step 5); `check` will go on naming what 18 has and 19 has not |
| `check`: `the backup service has … and cannot dump 19` | The stack was not deployed whole after the two lines went in. Deploy it |
| `check`: `api is 'starting'` | Wait a minute and check again |

## If you archive WAL

Only for a production stack with `WAL_ARCHIVE=on`. 19 begins a history of its own and may not write into the old archive. In
step 5, also set `WAL_ARCHIVE_PATH` to an **empty** directory; in step 7, run `scripts/backup.sh`, which takes the base backup the
new archive starts from. Keep the old archive and the 18 backups for as long as you may want a moment before the move, and give
`scripts/restore-pitr.sh` the server they belong to with `--image`: for backups of 19, what `POSTGRES_IMAGE` says. To go back, set
`WAL_ARCHIVE_PATH` to the old directory again.

## Afterwards, on 19

- **Updates of 19 are yours.** `POSTGRES_IMAGE` names one exact version, and a release does not change it. `scripts/move-postgres.sh`
  names the version it was tested with, on the line `IMAGE=`: when a release brings a newer one, put it into `POSTGRES_IMAGE` and start
  the stack.
- **A new server for a backup of 19** needs `POSTGRES_IMAGE`, and the line `POSTGRES_VOLUME=` with nothing after it: no move has filled a
  volume there, so the new server makes its own empty database, into which you restore. Never write it so on a server that was moved.
- When a release runs 19 by itself, its notes say what becomes of the two lines.

## How it is proven

`scripts/move-postgres-rehearsal.sh` does this to two throwaway stacks every week in CI (the workflow `move-postgres`): the move,
everything it must refuse, a run told to stop and one that was killed, a copy that went out of date, the switch, writes on 19, the way
back, and a second move. The time and the sizes are in the summary of each run. Dockhand's own screens and Nginx Proxy Manager are not
part of it.
