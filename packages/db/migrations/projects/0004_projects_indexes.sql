-- purlay: no-transaction
-- projects/0004_projects_indexes
--
-- The indexes an item's place is read by (D-364, design §6.2), and the find's trigram index of a project's name.
-- `work_items` holds every item a workspace ever made, so each is built CONCURRENTLY, outside the migrator's
-- transaction (D-86, `DATA.md` §5), and each drop comes first so a build that was cut off, which leaves an invalid
-- index of its name behind, is built again when the file runs again.
--
--   * `(project_id, id)` is unique so that the item's keys (`0005`) can name a parent of the same project: a key needs a
--     unique index on the columns it references, which is why the keys are a file of their own after this one.
--   * My work: a person's open items in a workspace, by due date. The overview and the board: a project's items by state
--     and due date. The calendar: a project's items by due date. A container's children by their parent; and a type or a
--     status in use, which the service asks before it removes one. Most items sit in no project, so the four indexes of a
--     place hold only the items that have one.
--   * The find reads a project's name as it reads an item's title (`projects/0002`): the trigram index of the folded name,
--     in a workspace.

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_project_item;
CREATE UNIQUE INDEX CONCURRENTLY idx_work_items_project_item ON work_items(project_id, id);

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_my_work;
CREATE INDEX CONCURRENTLY idx_work_items_my_work ON work_items(workspace_id, assignee_id, state, due_on, id);

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_project_state;
CREATE INDEX CONCURRENTLY idx_work_items_project_state ON work_items(project_id, state, due_on)
    WHERE project_id IS NOT NULL;

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_project_due;
CREATE INDEX CONCURRENTLY idx_work_items_project_due ON work_items(project_id, due_on, id)
    WHERE project_id IS NOT NULL;

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_parent;
CREATE INDEX CONCURRENTLY idx_work_items_parent ON work_items(parent_id) WHERE parent_id IS NOT NULL;

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_type;
CREATE INDEX CONCURRENTLY idx_work_items_type ON work_items(type_id) WHERE type_id IS NOT NULL;

DROP INDEX CONCURRENTLY IF EXISTS idx_work_items_status;
CREATE INDEX CONCURRENTLY idx_work_items_status ON work_items(status_id) WHERE status_id IS NOT NULL;

DROP INDEX CONCURRENTLY IF EXISTS idx_projects_search_name;
CREATE INDEX CONCURRENTLY idx_projects_search_name
    ON projects USING gin (workspace_id, purlay_fold(name) gin_trgm_ops);
