# D-510. The next major PostgreSQL gets a volume of its own, by dump and restore

**Decided (the maintainer, on the owner's standing instruction, 2026-12-28).** PostgreSQL 19.0 is out (2026-11-19) and on Docker
Hub. A server has to be able to move to it, and back, in the hands of somebody who runs one small server and is no database
expert. The compose files promised a later `pg_upgrade --link`, which nobody had tried, and which has no way back once the new
server has started. Every published stack file stays on 18 with this; #2311 moves them.

**What changed.**

1. **One way: `scripts/move-postgres.sh`.** `rehearse` makes the whole copy while the site runs and says how long it took; `move`
   makes it for real; `check` judges the stack after the switch. The operator's page is [the runbook](../../runbooks/postgres-19.md). The
   switch is not the script's: the move prints two lines, `POSTGRES_IMAGE` and `POSTGRES_VOLUME`, for the stack's environment, and
   both published stack files read them. Unset, a stack resolves to exactly what it was. So every later start and deploy of a
   moved server is on 19 without anybody remembering it, on Dockhand as well, and the way back is taking the lines out.
2. **18 is only read,** in one read-only transaction, and stopped at the end. Its volume is mounted for one file, read-only (point 7). 19
   is filled in `<project>_postgres-19-data`. Going back loses what was written on 19.
3. **What 18 held is compared with what 19 holds:** for every table the number of rows and a sum over all of them that sees a changed
   value, both read in the snapshot the dump was taken in; the names of indexes, constraints, triggers, functions, types and
   extensions; how many large objects there are; then that every index is valid and every collation has the version its indexes were built with. The ledger of
   migrations is a table like any other, and is counted in the output. **What a default, a function or an index says is not compared:** `pg_restore --exit-on-error`, which runs every
   statement of the dump or stops, stands for it. Comparing `pg_dump --schema-only` of both was tried: the same schema restored from 18
   into 18 already differs, in how a CHECK is printed.
4. **Every index is built by the new server,** with its own ICU and C library. So nothing is left to `REINDEX`, which D-509 asks for
   when ICU changes. If the new rules make two channel names one, the restore stops, names them, and one is renamed on 18 first.
5. **Refused:** a running application or an open connection, a backup that is older than two hours, does not match its sum or does
   not read to its end, a disk with less than twice the database and 1 GiB free, a write to 18 during the copy.
6. **19 never starts on anything but a finished move.** The volume is external in the stack files, so Compose does not start without it.
   A copy is filled in a directory `partial`, renamed to `19` as the last act, and the image refuses to start beside it. A volume that
   was made and never filled (a kill, a power cut) is refused by the stack files: with `POSTGRES_VOLUME` set they give `initdb` an
   option it does not know, so no server makes an empty database there and opens the setup screen. `POSTGRES_IMAGE` without a `POSTGRES_VOLUME` line is refused by
   Compose; the line left empty is a new server, which makes its own database.
7. **A copy that went out of date is noticed.** The move ends by stopping 18, and keeps the checksum of its `pg_control` in the new volume.
   PostgreSQL rewrites that file at every start; `check` compares, and the runbook runs it before the site opens. It sees that 18 was
   started, not whether anybody wrote, so a start alone asks for a new move too. It cannot see a write between the last count of written
   rows and the stop, a moment later, by something that had not been connected before. Counters were rejected (a crash loses
   them), and so was the next transaction number (autovacuum moves it).
8. **`scripts/deploy.sh` refuses a release that would start another major** than the one that runs: the two lines lost from the
   environment file, or a release that is itself on another one. It refuses the same major on another volume than the running one too.
9. **The site opens last.** The runbook starts the database alone, or in Dockhand the stack behind a disabled proxy host, checks, and
   then opens. Until it opens, going back loses nothing; after that it loses everything written, and the step says so.
10. **Rehearsed weekly in CI,** with the official images: there, back and there again, for both stacks (`move-postgres.yml`). It is not
   a required check, and a pull request runs it only when it touches the move.

**Not moved:** other databases, other roles with their rights, and settings made by `ALTER ROLE`, `ALTER DATABASE` or `ALTER SYSTEM`
or by hand in `postgresql.conf`. A stack has none; the script lists the ones it finds. It does not look at `pg_hba.conf`; the runbook says so. The stack's own role is made anew with the password the stack file gives.

**For #2311.** The two issues that follow were written for a 19 directory beside the 18 one in the same volume, where the 19 image
itself stops on a server that was not moved. With a volume of its own that guard is gone from a stack file that lets Compose make
the volume. The published files must refuse such a server in another way before they move to 19, and say what becomes of the two lines.

**Rejected.**

- *`pg_upgrade`.* It needs the programs of both versions, which no official image has, so an image of our own to build, scan and
  publish for one evening. With `--link` the old data cannot be started again once 19 has run. Without it the copy takes the
  room ours does, and the indexes keep the order of the old ICU.
- *The new directory beside the old one, in the same volume.* One volume name for ever, and the image's own guard. But the new server
  then has the old data mounted and writable, and a full disk or a wrong `rm` meets both.
- *Logical replication.* Almost no downtime, but it writes to the old server, copies neither the schema nor what a sequence holds, and is
  the hardest of all to put right for somebody who has never seen it.
- *Dump piped straight into restore.* Less room, but no parallel index builds.
- *A second Compose file laid over the first, and a printed file for Dockhand.* The first form of this decision. Every command and deploy
  had to name it for ever, and one plain `up -d` went back to 18 on old data without a word.
- *The script switching the stack itself.* Dockhand would still hold the old environment and put it back at its next redeploy.

**Cost of reversing.** Before a server has moved: revert. After: the runbook's way back, or a dump of 19 to restore elsewhere on 19.
