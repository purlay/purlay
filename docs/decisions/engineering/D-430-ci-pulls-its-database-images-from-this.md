# D-430. CI pulls its database images from this repository's registry, where a workflow copies their digests — amends D-411

**Decided (the owner, 2026-12-17, #1863).** Every job that starts PostgreSQL or Redis had compose pull the pinned images
from Docker Hub, anonymously, from runner addresses that thousands of other jobs share. On 2026-12-16 Docker Hub answered
`authentication required` and then `429 Too Many Requests` from `auth.docker.io/token` for over 25 minutes: 23 jobs of one
run (49902431243, attempts 2 to 4) failed at "start the database" before a test ran, and an immediate rerun failed the same
way. The limit is Docker Hub's, counted per address over hours: no wait inside a job outlasts it.

**What changed.**

- **`browser-image.yml` also copies the database images by digest** (its `databases` job, `bun run ci:images -- mirror`) to
  `ghcr.io/<repository>-postgres` and `-redis`, on a push to main that touches `docker-compose.yml` or the copy, and by hand.
  The pins are read from `docker-compose.yml`, the one place they are written; a copy that is there already is left alone;
  a copy whose digest is not the pinned one fails the job, as for the browser image (D-411).
- **Each job pulls them before `db:up:*`** (`bun run ci:images -- pull <services>`, the step "pull the database images",
  with the start step's own condition and `packages: read`): this repository's copy first, signed in with the job's token,
  two tries; then Docker Hub, signed in when the secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` are set and anonymously
  otherwise, four tries with waits of 15, 45 and 90 seconds. Each pull stops after a minute. A refusal answers at once, so
  an image Docker Hub keeps refusing costs about two and a half minutes; if every pull stalled instead, an image would cost
  eight and a half, and the step's own bound of six minutes ends it first. A copy the registry does not have, or will not let the job read
  (a fork's run, or a pin changed by a pull request that is not on main yet), goes to Docker Hub at once.
- **Compose starts the digest that was pulled**: the step writes a compose file naming the copies and points `COMPOSE_FILE`
  at it for the rest of the job, so `docker compose up` finds every image already there and pulls nothing. The pinned
  digest is the same from either registry, so where an image came from changes nothing about what runs.
- **Nothing local changes**: `bun run db:up` and the `db:up:*` scripts still pull from Docker Hub, or use the local cache.

**Rejected.**

- **Only a Docker Hub token**: it needs a secret only the owner can create, which a fork's run and a Dependabot run never
  get, and it still depends on Docker Hub; it is kept as the second source, used when it is set.
- **Only retrying with longer waits**: the refusal lasted over 25 minutes; waiting that long in every job costs more than
  the failure did.
- **Pulling the copy and leaving compose's reference as it is**: whether Docker matches a digest pulled under another
  name depends on its image store, and where it does not, compose pulls from Docker Hub again, which is the failure.
- **A workflow of its own for the copy**: a run by hand of a branch's version needs a file that is on main already, and
  `browser-image.yml` copies by digest already.

**Cost of reversing.** At once and without a commit: the repository variable `CI_DB_MIRROR=off` makes every pull step go
straight to Docker Hub's pins (`gh variable set CI_DB_MIRROR --body off`; delete the variable to undo). For good: revert
the merge commit, or delete the `databases` job, `scripts/ci-images.ts` and the pull steps: compose pulls from Docker
Hub as before D-430. Deleting `browser-image.yml`, as D-411's reversal says, now removes this copy too. The two packages
left in the registry can be deleted by hand.
