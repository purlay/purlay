## What this changes

<!-- One paragraph. What is different afterwards, not what you typed. -->

Closes #

## Verification

<!-- The commands you ran and what they answered. Evidence, then assertion — never claim a pass without it. -->

```

```

## Failure modes

<!-- CONTRIBUTING.md §6.9. One line each: the test that covers it, or why it cannot apply.
     CI refuses a change to apps/ or packages/ that leaves one empty; anything else may delete this section. -->

- **Refused input:** 
- **Authority:** 
- **Concurrency:** 
- **Partial failure:** 
- **Network and time:** 
- **Volume:** 

## Checklist

CI decides whether typecheck, lint, the tests, the enforcement demonstration and the document
check pass — they are required status checks and this pull request cannot merge without them.
Repeating them here as boxes to tick would be theatre. What is left is what only a person can
confirm:

- [ ] Documentation updated **in this change** — a non-obvious choice is a numbered decision in
      `docs/decisions/` (`bun run decision:new`) with what was rejected and why
- [ ] The minimal delta the issue required; no unrelated refactor rode along
- [ ] Contracts live in `@purlay/types`; no ad-hoc shape declared inside an app
- [ ] **No rule was loosened to make this pass** — no new lint exception, no widened budget, no
      waived violation. If one was genuinely unavoidable it is linked to an issue (D-48)
- [ ] If this is notable, its entry is a file `docs/changelog/unreleased/<branch>.md` (`changes.md` says the shape)
- [ ] The commit messages carry no tool name (`CONTRIBUTING.md` §8)

## New runtime dependency?

<!-- Name each and say why, or write "none": CI refuses a new one without its reason. Web standards and Bun
     built-ins are preferred. -->

none
