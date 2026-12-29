### Fixed

- **Server** — a workspace for which a background task fails no longer keeps every workspace after it from that task; the failure is logged with the workspace and counted in `purlay_worker_failures_total`, and the pass goes on, #2788 (D-289)
