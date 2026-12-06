-- purlay: no-transaction
-- projects/0013_projects_comment_count
--
-- How many comments an item has, on the item's row (design §6.26): what a list's row and a board's card show beside the title,
-- read with the rest of the project's snapshot. Kept on the row rather than counted with each read because the snapshot's
-- validator is a hash of its rows' own columns (`snapshot.ts`): a count joined in would leave a new comment out of the hash and
-- answer `304` over it. A person's comments are counted; a finishing reason (`override_reason`) is not, as the item's limit
-- does not count it. Written by every comment made or deleted, under the item's row the write holds already.
--
-- `work_items` holds every item a workspace ever made, so this follows `DATA.md` §5: outside the migrator's transaction, the
-- column added with a constant default (no rewrite), the backfill in batches by the key that commit, the check added NOT VALID
-- after it and validated as a statement of its own. Every step finds nothing left to do when the file runs again: the
-- backfill sets each item's count to what its comments are, which is the same the second time.

SET lock_timeout = '10s';

ALTER TABLE work_items ADD COLUMN IF NOT EXISTS comment_count INTEGER NOT NULL DEFAULT 0;

-- The items that have comments, a batch at a time in the order of their ids, each batch starting where the last ended.
DO $$
DECLARE
    last_id UUID := '00000000-0000-0000-0000-000000000000';
    batch_end UUID;
BEGIN
    LOOP
        SELECT item_id INTO batch_end
          FROM (SELECT DISTINCT item_id FROM work_item_comments WHERE item_id > last_id ORDER BY item_id LIMIT 5000) AS batch
         ORDER BY item_id DESC LIMIT 1;
        EXIT WHEN batch_end IS NULL;
        -- The batch's items held first, as a comment's write holds its item before it writes (`lockItemForFollowers`): a
        -- comment written meanwhile is counted here, or after, by its own write, and never lost between the two.
        PERFORM 1 FROM work_items
         WHERE id IN (SELECT DISTINCT item_id FROM work_item_comments WHERE item_id > last_id AND item_id <= batch_end)
         ORDER BY id FOR UPDATE;
        UPDATE work_items AS item
           SET comment_count = counted.comments
          FROM (SELECT item_id, count(*) FILTER (WHERE kind = 'comment')::INTEGER AS comments
                  FROM work_item_comments
                 WHERE item_id > last_id AND item_id <= batch_end
                 GROUP BY item_id) AS counted
         WHERE item.id = counted.item_id AND item.comment_count <> counted.comments;
        last_id := batch_end;
        COMMIT;
    END LOOP;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'work_items'::regclass AND conname = 'work_items_comment_count_range') THEN
        ALTER TABLE work_items ADD CONSTRAINT work_items_comment_count_range CHECK (comment_count >= 0) NOT VALID;
    END IF;
END $$;

ALTER TABLE work_items VALIDATE CONSTRAINT work_items_comment_count_range;
RESET lock_timeout;
