### Changed

- **Operations** — The runbook of the upgrade to v0.21.0 carries its own commands for the backup and for going back, for both stacks, and what a rehearsal on data of v0.20.2 measured; `DEPLOY.md` empties the schema before it restores a dump, so that no newer table stays behind (D-86)
