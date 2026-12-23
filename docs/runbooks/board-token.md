# Runbook: the token that writes the project board

`board.yml` keeps the Status of the organization's board (https://github.com/orgs/purlay/projects/1) in step with the work
(D-313, D-474). A workflow's own `GITHUB_TOKEN` belongs to the repository and has no access to projects (GitHub's documentation);
asked for ours on 2026-12-23 with `issues: write`, GitHub answered `Could not resolve to a ProjectV2 with the number 1`. So the board's calls, and no other, use a
secret named `BOARD_TOKEN`. Without it the step is skipped and somebody runs `bun run queue -- --apply` by hand.

## What it may do

A fine-grained personal access token with one permission. Issues and pull requests are read with the workflow's own token.

| Setting | Value |
|---|---|
| Resource owner | `purlay` |
| Repository access | Public repositories (read-only) |
| Repository permissions | none |
| Organization permissions | **Projects: Read and write**, nothing else |
| Expiration | a year at most; put the date in a calendar |

It can change the organization's projects and nothing in the repository. Anybody who can push a branch here could make a
workflow use it, as with any repository secret; a pull request from a fork is given no secrets.

Never store what `gh auth token` prints: that is a person's whole access to every repository.

## Setting it, or replacing one that expired

1. GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token, with the
   table above.
2. `gh secret set BOARD_TOKEN --repo purlay/purlay`, and paste the token at the prompt, so it is in no shell history.
3. Assign an issue to yourself, or take one with `bun run claim`. In the `board` run that starts, "Write the stages to the
   board" ends with `board updated: … items`. The first run writes the Status of every card that does not show it yet.

A run that is red at that step says why in its log. `Could not resolve to a ProjectV2` is a token that lacks the permission
or is waiting for the organization's approval; `Bad credentials` is one that expired. Nothing is lost meanwhile: the
stages are derived again on every run.
