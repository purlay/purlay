# D-411. The pinned browser image is pulled from this repository's registry, where a workflow copies its digest — amends D-304

*Amended by D-430: `browser-image.yml` also copies the database images CI starts; deleting it removes both copies.*

**Decided (the owner, 2026-12-14: "tarayıcı imajı takılmasının kök nedenini çöz … kesin çözülsün").** The browser legs of `ci`
start from the maker's pinned image (D-304), pulled from `mcr.microsoft.com`.

**Measured.** Of 686 browser and WebKit legs in the last 40 `ci` runs, 658 pulled and started the image in under 40 seconds
(about 25 on most), and 28 (4 %) took over 100 seconds, up to 613: nothing between. The slow ones are stalls, not slow
transfers: a stalled connection stayed stalled for a second attempt on the same runner, 12 of the 28 failed the leg after the
step timeout or after D-409's three attempts, and one in four of the release's runs in a row lost a leg to it. Each lost leg
is a rerun, and a merge-queue run that loses one drops the pull request out of the queue, a full new run (about 25 minutes).

**Decision.**

- **`browser-image.yml` copies the image by digest** to `ghcr.io/<repository>-browser`, on a push to main that touches the
  action that pins it, and by hand. The pin is read from the action, the one place it is written; a copy that is there
  already is left alone; the copy's digest must be the pinned one or the job fails, so the mirror never serves an image that
  was not the one tested. The copy is the registry's own (`imagetools create`): nothing is pulled to the runner.
- **The action pulls the mirror first**, signed in with the job's token (`packages: read` on the browser and WebKit jobs),
  two tries of 60 seconds each, and then the maker's registry, two tries of 60 seconds: at worst four minutes where one
  stalled pull spent ten. A run with no repository or token (a fork's), a sign-in that fails and a mirror that does not have
  the digest yet go straight to the maker's. The container starts the digest that was pulled, so which registry served it
  changes nothing about what runs.

**Rejected.**

- **Caching the image in `actions/cache`:** a two-gigabyte entry in a cache that evicts at ten, restored by a step as likely to
  stall; the registry sits on the same network as the runners and needs none of that.
- **A third retry, or a longer timeout:** a stall that lasts is not shortened by waiting; the 4 % would still cost minutes.
- **Building our own image:** the maker's digest also pins the system libraries and fonts the visual goldens rely on (D-304).

**Cost of reversing.** Delete `browser-image.yml` and the mirror branch of the action: the action pulls the maker's image as
before D-411. The package it leaves in the registry can be deleted by hand.
