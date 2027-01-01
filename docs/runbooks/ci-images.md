# Runbook: the database images of CI

Every CI job that starts PostgreSQL or Redis pulls the images pinned in `docker-compose.yml` from this repository's
registry first, and from Docker Hub only when that has not got them (D-430, after D-411 for the browser image). Docker Hub
refuses anonymous pulls from the runners' shared addresses for long stretches: on 2026-12-16, 23 jobs of one run failed
for over 25 minutes on `429 Too Many Requests` (#1863).

## Where the images come from

- `browser-image.yml`'s `databases` job copies each pin by digest to `ghcr.io/<repository>-postgres` and
  `ghcr.io/<repository>-redis` (`bun run ci:images -- mirror`). It runs on a push to main that touches
  `docker-compose.yml` or the copy, and by hand: `gh workflow run browser-image.yml`.
- The step "pull the database images" (`bun run ci:images -- pull <services>`) says which registry served each image, one
  line per service: `postgres: ghcr.io/…@sha256:…` is the copy, `postgres: postgres:18-alpine@sha256:…` is Docker Hub. When
  it took the copy, the job's later `docker compose` commands read the compose file it wrote (`COMPOSE_FILE`).

## What still comes from Docker Hub

A job that builds nothing with a BuildKit of its own sets `driver: docker` on its buildx setup step, so it pulls no
BuildKit image (#1867); `scripts/ci-images.test.ts` holds that. Still pulled anonymously: in `image`'s `build`
and `publish`, BuildKit, the Dockerfile's syntax frontend and `oven/bun` bases, and the smoke test's PostgreSQL; in the
restore and move rehearsals, the same bases and frontend and what their compose stacks start.

## When the step fails

- **`… could not be pulled from this repository's registry or Docker Hub`**: the copy was not there (or not readable) and
  Docker Hub refused four times. Look at the lines above it. `manifest unknown` from `ghcr.io` means the pin changed and the
  copy has not been made yet: run `gh workflow run browser-image.yml` on main (or wait for the push that changed the pin),
  then rerun only the red jobs. `denied` means the job cannot read the package: see the owner's steps below.
- A red infra job is rerun after a pause, per the flake policy; never the whole run.

## A pull request that changes a pin

The copy is made on a push to main, so a new digest is not in this repository's registry until then. The pull request's
own runs, its merge-queue run and the first run on main after the merge all pull the new digest from Docker Hub (signed in
if the secrets are set), and fail with it when it is rate-limiting. To spare them, fill the copy before the pull request
runs, from its branch:

```sh
gh workflow run browser-image.yml --ref <branch>   # the branch's own pins, by digest, as on main
gh run watch "$(gh run list --workflow browser-image.yml --branch <branch> --limit 1 --json databaseId --jq '.[0].databaseId')"
```

The run copies what the branch's `docker-compose.yml` pins and refuses a copy of another digest, so a pin that never
merges leaves an unused digest behind, and the tag on it; nothing reads the tag, every pull names the digest. This is how D-430's own pull request filled the copy before its CI ran.

## The copy is broken

When this repository's registry is down or serves something wrong, switch the copy off for every job at once, without a
commit:

```sh
gh variable set CI_DB_MIRROR --body off   # every pull step goes straight to Docker Hub's pins and says so
gh variable delete CI_DB_MIRROR           # back to the copy first
```

Jobs then depend on Docker Hub's anonymous (or signed-in) pulls again, with its waits between tries. To remove the copy
altogether, revert the merge commit that added it (D-430, *Cost of reversing*).

## The owner's steps

These need an organisation owner; nothing else in the repository changes for them.

1. **Packages readable by the jobs.** The packages `purlay-postgres` and `purlay-redis` are created by the first run of the
   `databases` job, with the job's token, and are then linked to this repository, so its workflows may read them. Check it
   under the organisation's *Packages → purlay-postgres → Package settings → Manage Actions access* (the repository listed,
   role *Read*). Making both packages public is optional: a fork's pull request could then read them too, where it now
   goes to Docker Hub.
2. **Optional: a read-only Docker Hub token**, used when the copy cannot be read and by the copy itself. On Docker Hub,
   *Account settings → Personal access tokens → Generate new token*, access *Public Repo Read-only*. Then, in this
   repository:

   ```sh
   gh secret set DOCKERHUB_USERNAME   # the Docker Hub account name
   gh secret set DOCKERHUB_TOKEN      # the token
   ```

   Without them every Docker Hub pull is anonymous; with them a sign-in that fails is reported and the pull goes on
   anonymously.
