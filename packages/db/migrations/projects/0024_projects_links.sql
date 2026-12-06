-- projects/0024_projects_links
--
-- Links between items (plan G2, design §6.12, §6.18, §6.29, the owner's approval of 2026-12-04): one item blocks another, or two
-- are related. One table made in this release, so nothing is in it yet and its indexes are built here in the migrator's
-- transaction.
--
--   * `blocks`: `source_id` blocks `target_id`, which cannot reach a done status while the source is open (the API's rule). A
--     `relates` pair is stored one way, the smaller id first, so the pair has one spelling.
--   * One link per pair of items, whatever the kind and the direction: "A blocks B" beside "B blocks A" is a cycle, and a pair
--     both related and blocking says one thing twice. The unique index on the pair's least and greatest id holds it.
--   * An item never links to itself. Both ends name their item with the item's workspace, by the unique (workspace_id, id) of
--     `0007`, so a link between two workspaces is unrepresentable; a link goes with either of its items.
--   * `created_by` outlives an account as NULL; an erased account is soft-deleted, so it keeps naming the anonymised account.
--   * `(source_id, kind)` and `(target_id, kind)` serve the wait graph's walk and an item's two lists; `(workspace_id)` the
--     per-workspace count under the workspace's row and the purge.
--
-- Undone by a later migration, never by editing this one. The links go with the table; nothing else reads them.
--
--   DROP TABLE IF EXISTS work_item_links;
--   DROP TYPE IF EXISTS work_item_link_kind;

SET LOCAL lock_timeout = '10s';

CREATE TYPE work_item_link_kind AS ENUM ('blocks', 'relates');

CREATE TABLE work_item_links (
    id           UUID PRIMARY KEY,                      -- UUIDv7 made by the application
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    kind         work_item_link_kind NOT NULL,
    source_id    UUID NOT NULL,
    target_id    UUID NOT NULL,
    created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT work_item_links_not_self CHECK (source_id <> target_id),
    CONSTRAINT work_item_links_related_ordered CHECK (kind = 'blocks' OR source_id < target_id),
    CONSTRAINT work_item_links_source_fkey
        FOREIGN KEY (workspace_id, source_id) REFERENCES work_items(workspace_id, id) ON DELETE CASCADE,
    CONSTRAINT work_item_links_target_fkey
        FOREIGN KEY (workspace_id, target_id) REFERENCES work_items(workspace_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX uq_work_item_links_pair
    ON work_item_links(LEAST(source_id, target_id), GREATEST(source_id, target_id));
CREATE INDEX idx_work_item_links_source ON work_item_links(source_id, kind);
CREATE INDEX idx_work_item_links_target ON work_item_links(target_id, kind);
CREATE INDEX idx_work_item_links_workspace ON work_item_links(workspace_id);
CREATE INDEX idx_work_item_links_created_by ON work_item_links(created_by) WHERE created_by IS NOT NULL;
