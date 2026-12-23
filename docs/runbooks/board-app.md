# Runbook: the GitHub App that writes the project board

`board.yml` keeps the organization's board (https://github.com/orgs/purlay/projects/1) in step with the work: it adds every open
issue the board does not hold and writes each card's Status (D-313, D-474). A workflow's own `GITHUB_TOKEN` belongs to the
repository and does not see the project (asked on 2026-12-23, GitHub answered `Could not resolve to a ProjectV2 with the number 1`),
so the board's calls, and no other, use a token of a GitHub App that belongs to the organization. The workflow asks for one at every
run, and it is revoked when the job ends. Until the App is set up the step is skipped and somebody runs `bun run queue -- --apply`.

Why an App and not a person's token: it does not expire, it stays when a person leaves, and it has an hourly allowance of its
own, so the board and the people do not use up each other's.

## Setting it up, once, by an owner of the organization

The names of the buttons are those of GitHub's documentation on 2026-12-23. Where GitHub has two names for one place, both are here.

**Make the App**

1. Open https://github.com/organizations/purlay/settings/apps/new.
2. In **GitHub App name**, write `purlay-board`. If GitHub says the name is taken, write another, such as `purlay-board-writer`:
   nothing depends on it.
3. In **Homepage URL**, write `https://github.com/purlay/purlay`.
4. Under **Webhook**, clear the box **Active**.
5. Under **Repository permissions**, set **Issues** to **Read-only**. GitHub sets **Metadata** by itself; leave the rest at **No access**.
6. Under **Organization permissions**, set **Projects** to **Read and write**. Leave the rest at **No access**.
7. Under **Where can this GitHub App be installed?**, choose **Only on this account**.
8. Press **Create GitHub App**. The App's settings open.

**Take its ID and its key**

9. Copy the **Client ID** and keep it for step 16. It is on that page, or under **Credentials**. It looks like `Iv23liAbCdEfGhIjKlMn`;
   the **App ID**, which is only digits, is not the one.
10. In the left menu press **Credentials**, then **Key pairs**. If there is no **Credentials**, stay on the page and go down to
    **Private keys**.
11. Press **New key**. On the older page the button is **Generate a private key**. A file is downloaded, with a name like
    `purlay-board.2026-12-23.private-key.pem`. It is a password: send it to nobody.

**Install it**

12. In the left menu press **Install App**.
13. Press **Install** beside `purlay`.
14. Choose **Only select repositories**, and pick `purlay/purlay` in the list. Press **Install**.

**Give both to the repository**

This part is done in the Terminal, with GitHub's `gh` command installed and signed in as somebody who administers the repository.

15. Run `gh auth status`. It has to say `Logged in to github.com`; if it does not, run `gh auth login` first.
16. Run this, with your Client ID in place of the example:

    ```
    gh variable set BOARD_APP_CLIENT_ID --repo purlay/purlay --body Iv23liAbCdEfGhIjKlMn
    ```

17. Run this, with your file's name in place of the example:

    ```
    gh secret set BOARD_APP_PRIVATE_KEY --repo purlay/purlay < ~/Downloads/purlay-board.2026-12-23.private-key.pem
    ```

**See it work**

18. Open https://github.com/purlay/purlay/actions/workflows/board.yml.
19. Press **Run workflow**, and the green **Run workflow** in the box that opens.
20. After a minute, reload the page and open the run at the top of the list. Beside **stages** there has to be a green tick.
21. Press **stages**, then the line **Write the stages to the board**. It ends with `board updated: 3 items`; any number is right, 0 too.
    If the line is grey and skipped, the key did not arrive: do step 17 again.
22. Delete the downloaded `.pem` file, and empty the Trash. GitHub has what it needs, and a lost key is replaced by a new one.

## What it may do

Change the organization's projects, and read the issues of this repository, which anybody can. Nothing else. Anybody who can push a
branch here could make a workflow use the key, as with any repository secret; a pull request from a fork is given no secret, and the
job runs the default branch's code only.

## When it stops

A run that is red at **A token for the board** could not get one. The Client ID or the key is wrong or was deleted: do steps 9 to 11
and 15 to 17 again. Or the App is not installed on the repository: do steps 12 to 14.

`Could not resolve to a ProjectV2` at **Write the stages to the board** is an App without the Projects permission. Set it as in step 6,
under **Permissions & events** in the App's settings; the organization then has to accept the change under its **Installed GitHub Apps**.

Nothing is lost meanwhile: the stages are derived again on every run.
