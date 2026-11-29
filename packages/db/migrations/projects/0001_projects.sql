-- projects/0001_projects
--
-- The projects module's table: a workspace's rows. Keys run from this module to the core and nowhere else (D-250); it
-- cascades with the workspace, and the workspace's purge names it all the same (`features/projects/module.ts`).

CREATE TABLE projects (
    id           UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title        TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The list: a workspace's rows, newest first.
CREATE INDEX idx_projects_workspace ON projects(workspace_id, id DESC);
