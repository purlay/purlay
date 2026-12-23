# Runbook: the GitHub App that writes the project board

`board.yml` keeps the organization's board (https://github.com/orgs/purlay/projects/1) in step with the work: it adds every open
issue the board does not hold and writes each card's Status (D-313, D-474). A workflow's own `GITHUB_TOKEN` belongs to the
repository and does not see the project (asked on 2026-12-23, GitHub answered `Could not resolve to a ProjectV2 with the number 1`),
so the board's calls, and no other, use a token of a GitHub App that belongs to the organization. The workflow asks for one at every
run, and it is revoked when the job ends. Until the App is set up the step is skipped and somebody runs `bun run queue -- --apply`.

Why an App and not a person's token: it does not expire, it stays when a person leaves, and it has an hourly allowance of its
own, so the board and the people do not use up each other's.

## Setting it up, once, by an owner of the organization

1. Open https://github.com/organizations/purlay/settings/apps/new.
2. **GitHub App name:** `purlay-board`. **Homepage URL:** `https://github.com/purlay/purlay`.
3. Under **Webhook**, clear **Active**.
4. Under **Permissions**, set these two and leave every other at **No access**:
   - **Repository permissions** → **Issues** → **Read-only** (GitHub sets **Metadata** to read-only by itself);
   - **Organization permissions** → **Projects** → **Read and write**.
5. **Where can this GitHub App be installed?** → **Only on this account**. Press **Create GitHub App**.
6. On the page that opens, copy the **Client ID**. Under **Private keys**, press **Generate a private key**: a `.pem` file is
   downloaded.
7. In the left menu press **Install App**, then **Install** beside `purlay`. Choose **Only select repositories**, pick
   `purlay/purlay`, and press **Install**.
8. In a terminal, with the copied ID and the downloaded file's path:

   ```
   gh variable set BOARD_APP_CLIENT_ID --repo purlay/purlay --body <client ID>
   gh secret set BOARD_APP_PRIVATE_KEY --repo purlay/purlay < <path of the .pem file>
   ```

9. Delete the `.pem` file: GitHub keeps no copy, and a new one is made with step 6 when it is needed.
10. Look at it work: `gh workflow run board.yml --repo purlay/purlay`, then the run's step "Write the stages to the board". It ends
    with `board updated: … items`.

## What it may do

Change the organization's projects, and read the issues of this repository, which anybody can. Nothing else. Anybody who can push a
branch here could make a workflow use the key, as with any repository secret; a pull request from a fork is given no secret, and the
job runs the default branch's code only.

## When it stops

A run that is red at "A token for the board" could not get one: the App is not installed on the repository, or the key was deleted
in the App's settings; do steps 6 to 8 again. `Could not resolve to a ProjectV2` at the next step is an App without the Projects
permission; after adding it, the organization has to accept the change under its **Installed GitHub Apps**. Nothing is lost
meanwhile: the stages are derived again on every run.
