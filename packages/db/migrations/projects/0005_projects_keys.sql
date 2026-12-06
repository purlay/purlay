-- purlay: no-transaction
-- projects/0005_projects_keys
--
-- An item's keys to its place (D-364, design §6.2), and the validation of the shape check `0003` added. `work_items`
-- holds every item a workspace ever made, so each key is added NOT VALID, which takes its lock for an instant and holds
-- new writes, and validated as a statement of its own, which reads the items while writers go on (D-86, `DATA.md` §5).
-- Outside the migrator's transaction so the lock of an add is not held through a validation; every add is skipped
-- when the key is there, so a run that was cut off is run again.
--
--   * The project's key cascades: deleting a project deletes its items.
--   * A type and a status are named with the project, so an item cannot hold another project's. Their keys take the
--     default action, so a project's cascade passes (its items go in the same statement), and the service refuses to
--     remove a type or a status an item still uses.
--   * A parent is named with the project too, so it is in the same project; deleting a container deletes its children.
--     The key needs the unique index on `(project_id, id)` that `0004` built.

SET lock_timeout = '10s';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_project_id_fkey'
    ) THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_project_id_fkey
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE NOT VALID;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass
            AND conname = 'work_items_project_id_type_id_fkey'
    ) THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_project_id_type_id_fkey
            FOREIGN KEY (project_id, type_id) REFERENCES project_types(project_id, id) NOT VALID;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass
            AND conname = 'work_items_project_id_status_id_fkey'
    ) THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_project_id_status_id_fkey
            FOREIGN KEY (project_id, status_id) REFERENCES project_statuses(project_id, id) NOT VALID;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass
            AND conname = 'work_items_project_id_parent_id_fkey'
    ) THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_project_id_parent_id_fkey
            FOREIGN KEY (project_id, parent_id) REFERENCES work_items(project_id, id) ON DELETE CASCADE NOT VALID;
    END IF;
END $$;

ALTER TABLE work_items VALIDATE CONSTRAINT work_items_project_shape;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_project_id_fkey;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_project_id_type_id_fkey;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_project_id_status_id_fkey;
ALTER TABLE work_items VALIDATE CONSTRAINT work_items_project_id_parent_id_fkey;
RESET lock_timeout;
