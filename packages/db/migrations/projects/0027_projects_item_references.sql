-- projects/0027_projects_item_references
--
-- Which items' descriptions and comments refer to another item (D-388): a reference `[WEB-12](purlay:item/<id>)` written in an
-- item's description or in a comment on it is a row here, so an item's "Mentioned in" is one index lookup. Derived: the body is
-- the source, and the write of a description or a comment keeps these rows equal to it in its own transaction. One table made in
-- this release, so nothing is in it yet and its indexes are built in the migrator's transaction.
--
--   * A row is a source and a target. The source is an item's description (`source_comment_id` NULL) or one of its comments; the
--     target is the item referred to. One row per source and target (`NULLS NOT DISTINCT`, so the description counts once).
--   * Both items name their workspace by the unique (workspace_id, id) of `0007`, so a reference between workspaces is
--     unrepresentable; a row goes with its source item, its comment or its target.
--   * `referenced_by` and `referenced_at` are who wrote the reference and when it was first written, which "Mentioned in" shows.
--     An erased account is soft-deleted, so it keeps naming the anonymised account; a hard-deleted one leaves NULL.
--   * `(workspace_id, target_id, referenced_at DESC, ...)` is an item's backlinks newest first, and serves the workspace's key and
--     the target's key; the unique index leads with the source, for the replacement when a body changes and the source's key.
--   * No backfill: no body written before this release can hold the address, which nothing would have made.
--
-- Projects 0027 was the roadmap's planning number for time (G3); whichever of the two is merged second takes the next number.
--
-- Undone by a later migration, never by editing this one. The rows are derived, so nothing is lost but the backlinks:
--
--   DROP TABLE IF EXISTS work_item_references;

SET LOCAL lock_timeout = '10s';

CREATE TABLE work_item_references (
    workspace_id      UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    target_id         UUID NOT NULL,
    source_item_id    UUID NOT NULL,
    source_comment_id UUID REFERENCES work_item_comments(id) ON DELETE CASCADE,
    referenced_by     UUID REFERENCES users(id) ON DELETE SET NULL,
    referenced_at     TIMESTAMPTZ NOT NULL,
    CONSTRAINT work_item_references_target_fkey
        FOREIGN KEY (workspace_id, target_id) REFERENCES work_items(workspace_id, id) ON DELETE CASCADE,
    CONSTRAINT work_item_references_source_fkey
        FOREIGN KEY (workspace_id, source_item_id) REFERENCES work_items(workspace_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX uq_work_item_references_source
    ON work_item_references (source_item_id, source_comment_id, target_id) NULLS NOT DISTINCT;
CREATE INDEX idx_work_item_references_target
    ON work_item_references (workspace_id, target_id, referenced_at DESC, source_item_id, source_comment_id);
CREATE INDEX idx_work_item_references_comment
    ON work_item_references (source_comment_id) WHERE source_comment_id IS NOT NULL;
CREATE INDEX idx_work_item_references_referenced_by
    ON work_item_references (referenced_by) WHERE referenced_by IS NOT NULL;
